import type { DifficultyLevel } from '../ai/difficulty';
import { NetError } from '../errors';
import type { PlaneType } from '../planes/plane-type';
import type { MapName } from '../world/game-map';
import type { MatchMode } from '../world/team';
import { MSG_EVENT, PROTOCOL_VERSION, decodeEvents, type ControlMessage, type GameEvent, type MatchEndReason } from './protocol';

// Nagranie walki (docs/nagrywanie-walk.md): te same ramki, które serwer wysyła graczom, więc powtórkę czytają dekodery gry.
//
// Plik: 8 bajtów sygnatury, potem rekordy `u8 rodzaj | u32 długość (little-endian) | treść`. Pierwszy rekord to nagłówek JSON.
// Plik urwany w połowie rekordu (zabity serwer) czyta się do ostatniego całego.

/**
 * Wersja mechaniki, na której opiera się powtórka: teren, lotnisko, stanowiska ogniowe, lufy i strefy samolotów. Nagranie niesie
 * same położenia i zdarzenia, a resztę klient bierze z bieżącej gry, więc po zmianie którejś z tych rzeczy stare powtórki
 * pokazywałyby nieprawdę. Podbij numer, gdy każe `scripts/replay-version.test.ts`: lista zablokuje wtedy starsze nagrania.
 * Zmiana samego lotu (siły, opór, boty) powtórek nie psuje.
 */
export const REPLAY_VERSION = 1;

export interface RecordingHeader {
  /** Ramki czyta tylko dekoder tej samej wersji. */
  protocol: number;
  /** Brak w nagraniach sprzed `REPLAY_VERSION`. */
  replay?: number;
  map: MapName;
  terrainSeed: number;
  roomCode: string;
  startedAt: string;
}

/** Czy bieżąca gra odtworzy nagranie z takim nagłówkiem. */
export function isReplayable(header: Pick<RecordingHeader, 'protocol' | 'replay'>): boolean {
  return header.protocol === PROTOCOL_VERSION && header.replay === REPLAY_VERSION;
}

export interface ReplayPilot {
  id: number;
  nick: string;
  planeType: PlaneType;
  faction: number;
  isBot: boolean;
  botDifficulty?: DifficultyLevel;
  kills: number;
  assists: number;
  deaths: number;
}

/** Opis nagrania na liście powtórek; serwer zapisuje go przy końcu walki, obok pliku. */
export interface ReplaySummary {
  id: string;
  /** ISO 8601. */
  startedAt: string;
  durationS: number;
  mode: MatchMode;
  pilots: ReplayPilot[];
  winnerId: number | null;
  winningFaction: number | null;
  /** null = walka przerwana, zanim ktoś wygrał. */
  reason: MatchEndReason | null;
  /** Pilot, którym leciał gracz pytający o listę; null = tylko oglądał tę walkę. */
  youId: number | null;
  bytes: number;
  /** Nagranie z tej samej wersji gry (`isReplayable`). */
  playable: boolean;
}

const SIGNATURE = 'ACWALKA1';
export const RECORD_JSON = 1;
export const RECORD_FRAME = 2;
const RECORD_HEADER_BYTES = 5;
/** Nagrania sprzed map (do 2027-01-02) nie mają nazwy: powstały na wyspie. */
const MAPLESS_HEADER: Pick<RecordingHeader, 'map'> = { map: 'island' };

export function encodeRecord(kind: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(RECORD_HEADER_BYTES + body.byteLength);
  const view = new DataView(out.buffer);
  view.setUint8(0, kind);
  view.setUint32(1, body.byteLength, true);
  out.set(body, RECORD_HEADER_BYTES);
  return out;
}

export function encodeJsonRecord(value: unknown): Uint8Array {
  return encodeRecord(RECORD_JSON, new TextEncoder().encode(JSON.stringify(value)));
}

/** Początek pliku: sygnatura i nagłówek. */
export function encodeRecordingStart(header: RecordingHeader): Uint8Array {
  const signature = new TextEncoder().encode(SIGNATURE);
  const record = encodeJsonRecord(header);
  const out = new Uint8Array(signature.length + record.length);
  out.set(signature);
  out.set(record, signature.length);
  return out;
}

/** Coś, co przyszło tuż po snapshocie o numerze `at`. */
export interface AtSnapshot<T> {
  at: number;
  value: T;
}

export interface Recording {
  header: RecordingHeader;
  /** Nierozkodowane: kilkuminutowa walka to dziesiątki tysięcy samolotów, a naraz potrzebne są dwa sąsiednie snapshoty. */
  snapshots: { tick: number; view: DataView }[];
  events: AtSnapshot<GameEvent[]>[];
  controls: AtSnapshot<ControlMessage>[];
}

/** Tick snapshotu bez dekodowania całości. */
export function snapshotTick(view: DataView): number {
  return view.getUint32(1, true);
}

export function readRecording(file: Uint8Array): Recording {
  const utf8 = new TextDecoder();
  if (utf8.decode(file.subarray(0, SIGNATURE.length)) !== SIGNATURE) throw new NetError('to nie jest nagranie walki');
  const data = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let header: RecordingHeader | null = null;
  const snapshots: Recording['snapshots'] = [];
  const events: Recording['events'] = [];
  const controls: Recording['controls'] = [];
  let o = SIGNATURE.length;
  while (o + RECORD_HEADER_BYTES <= file.byteLength) {
    const kind = data.getUint8(o);
    const start = o + RECORD_HEADER_BYTES;
    const end = start + data.getUint32(o + 1, true);
    if (end > file.byteLength) break;
    o = end;
    const at = Math.max(0, snapshots.length - 1);
    if (kind === RECORD_JSON) {
      const value: unknown = JSON.parse(utf8.decode(file.subarray(start, end)));
      if (header) {
        controls.push({ at, value: value as ControlMessage });
        continue;
      }
      header = { ...MAPLESS_HEADER, ...(value as RecordingHeader) };
      if (header.protocol !== PROTOCOL_VERSION) {
        throw new NetError(`nagranie w protokole v${String(header.protocol)}, ta wersja czyta v${String(PROTOCOL_VERSION)}`);
      }
    } else if (kind === RECORD_FRAME) {
      const view = new DataView(file.buffer, file.byteOffset + start, end - start);
      if (view.getUint8(0) === MSG_EVENT) events.push({ at, value: decodeEvents(view) });
      else snapshots.push({ tick: snapshotTick(view), view });
    } else {
      throw new NetError(`nieznany rekord nagrania: ${String(kind)}`);
    }
  }
  if (!header) throw new NetError('nagranie bez nagłówka');
  return { header, snapshots, events, controls };
}
