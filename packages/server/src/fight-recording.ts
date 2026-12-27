import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MSG_EVENT,
  NetError,
  PROTOCOL_VERSION,
  SNAPSHOT_HZ,
  decodeEvents,
  decodeSnapshot,
  type ControlMessage,
  type GameEvent,
  type Snapshot,
} from '@air-combat/shared';
import type { RoomMember } from './game-room';

// Rejestrator walki (docs/bot-as-v3.md, T1): zapisuje to, co serwer i tak wysyła graczom, czyli snapshoty 30 Hz, zdarzenia walki
// (strzały, trafienia, zestrzelenia) i tabele. Powtórka może więc podać plik tym samym dekoderom, których używa gra.
//
// Plik: 8 bajtów sygnatury, potem rekordy `u8 rodzaj | u32 długość (little-endian) | treść`. Pierwszy rekord to nagłówek JSON.
// Plik urwany w połowie rekordu (zabity serwer) czyta się do ostatniego całego.

export const RECORDING_EXTENSION = '.walka';
const SIGNATURE = Buffer.from('ACWALKA1', 'latin1');
const RECORD_JSON = 1;
const RECORD_FRAME = 2;
const RECORD_HEADER_BYTES = 5;
/** Zapis na dysk co sekundę gry; plik nie zostaje otwarty, więc pokój może zniknąć w dowolnej chwili. */
const FLUSH_EVERY_SNAPSHOTS = SNAPSHOT_HZ;

export interface RecordingHeader {
  /** Ramki czyta tylko dekoder tej samej wersji. */
  protocol: number;
  /** Teren i stanowiska ogniowe odtwarza się z ziarna. */
  terrainSeed: number;
  roomCode: string;
  startedAt: string;
}

function record(kind: number, body: Uint8Array): Buffer {
  const out = Buffer.allocUnsafe(RECORD_HEADER_BYTES + body.byteLength);
  out.writeUInt8(kind, 0);
  out.writeUInt32LE(body.byteLength, 1);
  out.set(body, RECORD_HEADER_BYTES);
  return out;
}

function jsonRecord(value: unknown): Buffer {
  return record(RECORD_JSON, Buffer.from(JSON.stringify(value), 'utf8'));
}

/** `2026-12-27_18-05-09` w czasie lokalnym. */
function fileStamp(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `${day}_${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('-')}`;
}

/** Jeden plik na mecz. Podpięty do pokoju jako `room.recorder`, niczego w grze nie zmienia. */
export class FightRecorder implements RoomMember {
  private path: string | null = null;
  private pending: Buffer[] = [];
  private snapshots = 0;

  constructor(
    private readonly dir: string,
    private readonly roomCode: string,
    private readonly terrainSeed: number,
    private readonly onInfo: (msg: string) => void = () => {},
  ) {}

  sendControl(msg: ControlMessage): void {
    if (msg.t === 'matchStarted') this.begin();
    if (!this.path) return;
    // czat i reszta wiadomości lobby nie należą do walki
    if (msg.t === 'roomUpdate' || msg.t === 'standings' || msg.t === 'matchEnded') this.pending.push(jsonRecord(msg));
    if (msg.t === 'matchEnded' || (msg.t === 'roomUpdate' && msg.state !== 'playing')) this.finish();
  }

  sendSnapshotBytes(bytes: Uint8Array): void {
    if (!this.path) return;
    this.pending.push(record(RECORD_FRAME, bytes));
    if (bytes[0] !== MSG_EVENT && ++this.snapshots % FLUSH_EVERY_SNAPSHOTS === 0) this.flush();
  }

  private begin(): void {
    this.finish();
    const now = new Date();
    const header: RecordingHeader = {
      protocol: PROTOCOL_VERSION,
      terrainSeed: this.terrainSeed,
      roomCode: this.roomCode,
      startedAt: now.toISOString(),
    };
    const path = join(this.dir, `${fileStamp(now)}_${this.roomCode}${RECORDING_EXTENSION}`);
    this.guard(() => {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(path, Buffer.concat([SIGNATURE, jsonRecord(header)]));
      this.path = path;
      this.snapshots = 0;
      this.onInfo(`nagrywam walkę: ${path}`);
    });
  }

  private flush(): void {
    const { path } = this;
    if (!path || this.pending.length === 0) return;
    this.guard(() => appendFileSync(path, Buffer.concat(this.pending)));
    this.pending = [];
  }

  private finish(): void {
    this.flush();
    this.path = null;
    this.pending = [];
  }

  /** Pełny dysk albo brak praw nie może zatrzymać pętli gry: nagranie się urywa, mecz trwa. */
  private guard(write: () => void): void {
    try {
      write();
    } catch (err) {
      this.path = null;
      this.onInfo(`nagrywanie przerwane: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export type RecordedItem =
  | { kind: 'control'; message: ControlMessage }
  | { kind: 'snapshot'; snapshot: Snapshot }
  | { kind: 'events'; events: GameEvent[] };

export interface Recording {
  header: RecordingHeader;
  items: RecordedItem[];
}

export function readRecording(file: Uint8Array): Recording {
  const data = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (!data.subarray(0, SIGNATURE.length).equals(SIGNATURE)) throw new NetError('to nie jest nagranie walki');
  let header: RecordingHeader | null = null;
  const items: RecordedItem[] = [];
  let o = SIGNATURE.length;
  while (o + RECORD_HEADER_BYTES <= data.length) {
    const kind = data.readUInt8(o);
    const start = o + RECORD_HEADER_BYTES;
    const end = start + data.readUInt32LE(o + 1);
    if (end > data.length) break;
    o = end;
    if (kind === RECORD_JSON) {
      const value: unknown = JSON.parse(data.toString('utf8', start, end));
      if (header) {
        items.push({ kind: 'control', message: value as ControlMessage });
        continue;
      }
      header = value as RecordingHeader;
      if (header.protocol !== PROTOCOL_VERSION) {
        throw new NetError(`nagranie w protokole v${String(header.protocol)}, ta wersja czyta v${String(PROTOCOL_VERSION)}`);
      }
    } else if (kind === RECORD_FRAME) {
      const view = new DataView(data.buffer, data.byteOffset + start, end - start);
      if (view.getUint8(0) === MSG_EVENT) items.push({ kind: 'events', events: decodeEvents(view) });
      else items.push({ kind: 'snapshot', snapshot: decodeSnapshot(view) });
    } else {
      throw new NetError(`nieznany rekord nagrania: ${String(kind)}`);
    }
  }
  if (!header) throw new NetError('nagranie bez nagłówka');
  return { header, items };
}
