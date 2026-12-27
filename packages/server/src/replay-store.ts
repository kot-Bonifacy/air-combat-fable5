import { createReadStream, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isReplayable, type ReplaySummary } from '@air-combat/shared';
import { FightRecorder, RECORDING_EXTENSION, type RecordingInfo } from './fight-recording';
import type { GameRoom } from './game-room';

// Katalog nagrań na serwerze: lista powtórek gracza, kasowanie i limit miejsca. Obok każdego pliku walki leży mały opis, więc lista
// nie wymaga czytania całych nagrań. Opisy są w pamięci, a z dysku czyta się je tylko przy starcie serwera.

const INFO_EXTENSION = '.json';
/** Krócej trwającej walki, przerwanej bez wyniku, nie warto trzymać. */
export const MIN_RECORDING_S = 15;
export const DEFAULT_LIMIT_BYTES = 300 * 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;

interface StoredReplay {
  bytes: number;
  /** null = plik bez opisu (zabity serwer, nagranie sprzed T6): nikt go nie widzi, ale zajmuje miejsce. */
  info: RecordingInfo | null;
}

export class ReplayStore {
  /** Klucze zaczynają się datą, a `Map` trzyma kolejność dodania, czyli od najstarszego. */
  private readonly replays = new Map<string, StoredReplay>();
  private totalBytes = 0;

  constructor(
    private readonly dir: string,
    private readonly limitBytes = DEFAULT_LIMIT_BYTES,
    private readonly onInfo: (msg: string) => void = () => {},
  ) {
    this.guard(() => this.load());
  }

  /** Podpina do pokoju rejestrator, który sam odkłada tu skończone walki. */
  attach(room: GameRoom, terrainSeed: number): void {
    room.recorder = new FightRecorder({
      dir: this.dir,
      roomCode: room.code,
      terrainSeed,
      owners: () => room.connectedPilots(),
      onFinished: (id, info, bytes) => this.guard(() => this.add(id, info, bytes)),
      onInfo: this.onInfo,
    });
  }

  /** Powtórki gracza od najnowszej. */
  list(pilotId: string): ReplaySummary[] {
    const out: ReplaySummary[] = [];
    for (const [id, { info, bytes }] of this.replays) {
      const youId = info?.owners[pilotId];
      if (!info || youId === undefined) continue;
      const { startedAt, durationS, mode, pilots, winnerId, winningFaction, reason } = info;
      out.push({
        id, startedAt, durationS, mode, pilots, winnerId, winningFaction, reason, youId, bytes,
        playable: isReplayable(info),
      });
    }
    return out.reverse();
  }

  /** Zabiera powtórki z listy gracza; plik znika, gdy nie ma go już na liście nikt. Cudze i nieznane numery pomija. */
  remove(pilotId: string, ids: readonly string[]): void {
    for (const id of ids) {
      const info = this.owned(pilotId, id)?.info;
      if (!info) continue;
      delete info.owners[pilotId];
      this.guard(() => {
        if (Object.keys(info.owners).length === 0) this.drop(id);
        else this.writeInfo(id, info);
      });
    }
  }

  /** Plik powtórki po kawałku; null, gdy gracz takiej nie ma. */
  open(pilotId: string, id: string): { bytes: number; chunks: AsyncIterable<Buffer> } | null {
    const stored = this.owned(pilotId, id);
    if (!stored) return null;
    return {
      bytes: stored.bytes,
      chunks: createReadStream(this.pathOf(id), { highWaterMark: CHUNK_BYTES }),
    };
  }

  private owned(pilotId: string, id: string): StoredReplay | null {
    const stored = this.replays.get(id);
    return stored?.info && Object.hasOwn(stored.info.owners, pilotId) ? stored : null;
  }

  private add(id: string, info: RecordingInfo, bytes: number): void {
    this.replays.set(id, { bytes, info });
    this.totalBytes += bytes;
    if (info.reason === null && info.durationS < MIN_RECORDING_S) {
      this.drop(id);
      return;
    }
    this.writeInfo(id, info);
    this.prune();
  }

  /** Kasuje najstarsze, aż reszta zmieści się w limicie. */
  private prune(): void {
    for (const id of [...this.replays.keys()]) {
      if (this.totalBytes <= this.limitBytes) return;
      this.onInfo(`brak miejsca na nagrania, kasuję najstarsze: ${id}`);
      this.drop(id);
    }
  }

  private drop(id: string): void {
    this.totalBytes -= this.replays.get(id)?.bytes ?? 0;
    this.replays.delete(id);
    rmSync(this.pathOf(id), { force: true });
    rmSync(this.pathOf(id, INFO_EXTENSION), { force: true });
  }

  private load(): void {
    mkdirSync(this.dir, { recursive: true });
    for (const file of readdirSync(this.dir).sort()) {
      if (!file.endsWith(RECORDING_EXTENSION)) continue;
      const id = file.slice(0, -RECORDING_EXTENSION.length);
      const { size: bytes } = statSync(this.pathOf(id));
      this.replays.set(id, { bytes, info: this.readInfo(id) });
      this.totalBytes += bytes;
    }
    this.prune();
  }

  private readInfo(id: string): RecordingInfo | null {
    try {
      return JSON.parse(readFileSync(this.pathOf(id, INFO_EXTENSION), 'utf8')) as RecordingInfo;
    } catch {
      return null; // brak opisu albo urwany zapis
    }
  }

  private writeInfo(id: string, info: RecordingInfo): void {
    writeFileSync(this.pathOf(id, INFO_EXTENSION), JSON.stringify(info));
  }

  private pathOf(id: string, extension = RECORDING_EXTENSION): string {
    return join(this.dir, `${id}${extension}`);
  }

  /** Kłopot z dyskiem nie może wywrócić serwera gry. */
  private guard(work: () => void): void {
    try {
      work();
    } catch (err) {
      this.onInfo(`powtórki: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
