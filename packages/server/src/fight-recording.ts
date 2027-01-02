import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MSG_EVENT,
  PHYSICS_HZ,
  PROTOCOL_VERSION,
  RECORD_FRAME,
  REPLAY_VERSION,
  SNAPSHOT_HZ,
  encodeJsonRecord,
  encodeRecord,
  encodeRecordingStart,
  snapshotTick,
  type ControlMessage,
  type GameMap,
  type ReplayPilot,
  type ReplaySummary,
} from '@air-combat/shared';
import type { RoomMember } from './game-room';

// Rejestrator walki: zapisuje to, co serwer i tak wysyła graczom, czyli snapshoty 30 Hz, zdarzenia walki (strzały, trafienia,
// zestrzelenia) i tabele. Format opisuje `shared/net/recording.ts`.

export const RECORDING_EXTENSION = '.walka';
/** Zapis na dysk co sekundę gry; plik nie zostaje otwarty, więc pokój może zniknąć w dowolnej chwili. */
const FLUSH_EVERY_SNAPSHOTS = SNAPSHOT_HZ;

/** Opis skończonego nagrania: to, co widać na liście, i czyje ono jest. */
export interface RecordingInfo extends Omit<ReplaySummary, 'id' | 'youId' | 'bytes' | 'playable'> {
  protocol: number;
  replay: number;
  /** Klucz gracza (`Connection.pilotId`) → pilot, którym leciał; null = obserwator. */
  owners: Record<string, number | null>;
}

export interface RecorderOptions {
  dir: string;
  roomCode: string;
  map: Pick<GameMap, 'name' | 'seed'>;
  /** Ludzie połączeni z pokojem: klucz i numer pilota (obserwator: null). Pytane przy starcie i razem z tabelą wyników. */
  owners?: () => Iterable<readonly [pilotId: string, playerId: number | null]>;
  /** Plik jest już cały na dysku. */
  onFinished?: (id: string, info: RecordingInfo, bytes: number) => void;
  onInfo?: (msg: string) => void;
}

/** `2026-12-27_18-05-09` w czasie lokalnym; nazwy plików układają się od najstarszego. */
function fileStamp(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `${day}_${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('-')}`;
}

interface Take {
  id: string;
  path: string;
  bytes: number;
  info: RecordingInfo;
  pilots: Map<number, ReplayPilot>;
  firstTick: number;
  lastTick: number;
}

/** Jeden plik na mecz. Podpięty do pokoju jako `room.recorder`, niczego w grze nie zmienia. */
export class FightRecorder implements RoomMember {
  private take: Take | null = null;
  private pending: Uint8Array[] = [];
  private snapshots = 0;

  constructor(private readonly options: RecorderOptions) {}

  sendControl(msg: ControlMessage): void {
    if (msg.t === 'matchStarted') this.begin();
    const { take } = this;
    if (!take) return;
    // czat i reszta wiadomości lobby nie należą do walki
    if (msg.t === 'roomUpdate' || msg.t === 'standings' || msg.t === 'matchEnded') {
      this.pending.push(encodeJsonRecord(msg));
      this.note(take, msg);
    }
    if (msg.t === 'matchEnded' || (msg.t === 'roomUpdate' && msg.state !== 'playing')) this.finish();
  }

  sendSnapshotBytes(bytes: Uint8Array): void {
    const { take } = this;
    if (!take) return;
    this.pending.push(encodeRecord(RECORD_FRAME, bytes));
    if (bytes[0] === MSG_EVENT) return;
    take.lastTick = snapshotTick(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    if (take.firstTick < 0) take.firstTick = take.lastTick;
    if (++this.snapshots % FLUSH_EVERY_SNAPSHOTS === 0) this.flush();
  }

  /** Pokój znika albo serwer się zamyka: domyka plik trwającej walki. */
  close(): void {
    this.finish();
  }

  private begin(): void {
    this.finish();
    const { dir, roomCode, map } = this.options;
    const now = new Date();
    const startedAt = now.toISOString();
    const id = `${fileStamp(now)}_${roomCode}`;
    const path = join(dir, `${id}${RECORDING_EXTENSION}`);
    const start = encodeRecordingStart({
      protocol: PROTOCOL_VERSION,
      replay: REPLAY_VERSION,
      map: map.name,
      terrainSeed: map.seed,
      roomCode,
      startedAt,
    });
    this.guard(() => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, start);
      this.snapshots = 0;
      this.take = {
        id,
        path,
        bytes: start.byteLength,
        pilots: new Map(),
        firstTick: -1,
        lastTick: 0,
        info: {
          protocol: PROTOCOL_VERSION,
          replay: REPLAY_VERSION,
          startedAt,
          durationS: 0,
          mode: 'ffa',
          pilots: [],
          winnerId: null,
          winningFaction: null,
          reason: null,
          owners: {},
        },
      };
      this.noteOwners(this.take);
      this.options.onInfo?.(`nagrywam walkę: ${path}`);
    });
  }

  /** Zbiera opis do listy; pilot, który wyszedł w trakcie, zostaje z ostatnim znanym wynikiem. */
  private note({ info, pilots }: Take, msg: ControlMessage): void {
    if (msg.t === 'roomUpdate') {
      info.mode = msg.mode;
      for (const p of msg.players) {
        const { id, nick, planeType, faction, isBot, botDifficulty } = p;
        const { kills, assists, deaths } = pilots.get(id) ?? { kills: 0, assists: 0, deaths: 0 };
        pilots.set(id, { id, nick, planeType, faction, isBot, botDifficulty, kills, assists, deaths });
      }
    } else if (msg.t === 'standings' || msg.t === 'matchEnded') {
      for (const { id, kills, assists, deaths } of msg.rows) {
        const pilot = pilots.get(id);
        if (pilot) Object.assign(pilot, { kills, assists, deaths });
      }
      if (this.take) this.noteOwners(this.take);
    }
    if (msg.t === 'matchEnded') {
      info.winnerId = msg.winnerId;
      info.winningFaction = msg.winningFaction;
      info.reason = msg.reason;
    }
  }

  private noteOwners({ info }: Take): void {
    for (const [pilotId, playerId] of this.options.owners?.() ?? []) {
      // druga karta tej samej przeglądarki może oglądać własną walkę: liczy się pilot
      info.owners[pilotId] = playerId ?? info.owners[pilotId] ?? null;
    }
  }

  private flush(): void {
    const { take } = this;
    if (!take || this.pending.length === 0) return;
    const chunk = Buffer.concat(this.pending);
    this.pending = [];
    this.guard(() => {
      appendFileSync(take.path, chunk);
      take.bytes += chunk.byteLength;
    });
  }

  private finish(): void {
    this.flush();
    const { take } = this;
    this.take = null;
    this.pending = [];
    if (!take) return;
    const { info, pilots, firstTick, lastTick } = take;
    info.durationS = firstTick < 0 ? 0 : (lastTick - firstTick) / PHYSICS_HZ;
    info.pilots = [...pilots.values()];
    this.options.onFinished?.(take.id, info, take.bytes);
  }

  /** Pełny dysk albo brak praw nie może zatrzymać pętli gry: nagranie się urywa, mecz trwa. */
  private guard(write: () => void): void {
    try {
      write();
    } catch (err) {
      this.take = null;
      this.options.onInfo?.(`nagrywanie przerwane: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
