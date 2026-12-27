import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  PHYSICS_HZ,
  createTerrain,
  decodeSnapshot,
  planeLabelOf,
  readRecording,
  surfaceHeightM,
  type KillCause,
  type Recording,
  type RoomPlayer,
  type StandingRow,
  type Terrain,
} from '@air-combat/shared';
import { RECORDING_EXTENSION } from './fight-recording';

// `npm run nagrania`: krótki opis każdej nagranej walki (docs/nagrywanie-walk.md).

const DEFAULT_DIR = 'nagrania';

const CAUSES: Record<KillCause, string> = {
  air: 'zestrzelony',
  ground: 'rozbity o ziemię',
  collision: 'zderzenie',
  flak: 'zestrzelony z ziemi',
  overheat: 'pożar przegrzanego silnika',
  structure: 'rozpad przy dużej prędkości',
};

interface PlaneNotes {
  shots: number;
  hits: number;
  lowestM: number;
}

function clock(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

const terrains = new Map<number, Terrain>();

function terrainOf(seed: number): Terrain {
  const known = terrains.get(seed) ?? createTerrain(seed);
  terrains.set(seed, known);
  return known;
}

function describe({ header, snapshots, events, controls }: Recording): string[] {
  const terrain = terrainOf(header.terrainSeed);
  const roster = new Map<number, RoomPlayer>();
  const notes = new Map<number, PlaneNotes>();
  const deaths: string[] = [];
  let ending = 'przerwana przed końcem';
  const firstTick = snapshots[0]?.tick ?? 0;
  const secondsAt = (at: number): number => ((snapshots[at]?.tick ?? firstTick) - firstTick) / PHYSICS_HZ;
  const notesOf = (id: number): PlaneNotes => {
    const known = notes.get(id) ?? { shots: 0, hits: 0, lowestM: Infinity };
    notes.set(id, known);
    return known;
  };
  const name = (id: number): string => roster.get(id)?.nick ?? `#${String(id)}`;
  const winner = (rows: readonly StandingRow[], faction: number | null, id: number | null): string =>
    rows
      .filter((r) => (faction !== null ? r.faction === faction : r.id === id))
      .map((r) => r.nick)
      .join(', ') || 'nikt';

  for (const { value: msg } of controls) {
    if (msg.t === 'roomUpdate') {
      for (const p of msg.players) roster.set(p.id, p);
    } else if (msg.t === 'matchEnded') {
      const { rows, winningFaction, winnerId, reason } = msg;
      ending = `wygrana: ${winner(rows, winningFaction, winnerId)}${reason === 'zone' ? ' (strefa)' : ''}`;
    }
  }
  for (const { view } of snapshots) {
    for (const e of decodeSnapshot(view).entities) {
      if (e.life !== 'alive' || e.onGround) continue;
      const own = notesOf(e.id);
      own.lowestM = Math.min(own.lowestM, e.position.y - surfaceHeightM(terrain, e.position.x, e.position.z));
    }
  }
  for (const { at, value } of events) {
    for (const ev of value) {
      if (ev.kind === 'muzzle') notesOf(ev.ownerId).shots += ev.groupShots[0] + ev.groupShots[1];
      // trafienie z ziemi ma strzelca spoza listy graczy
      else if (ev.kind === 'hit' && roster.has(ev.shooterId)) notesOf(ev.shooterId).hits++;
      else if (ev.kind === 'kill') {
        const by = ev.cause === 'air' ? ` przez: ${name(ev.killerId)}` : '';
        deaths.push(`  ${clock(secondsAt(at))} ${name(ev.victimId)}: ${CAUSES[ev.cause]}${by}`);
      }
    }
  }

  const lines = [`${new Date(header.startedAt).toLocaleString('pl-PL')}, ${clock(secondsAt(snapshots.length - 1))}, ${ending}`];
  for (const p of roster.values()) {
    const own = notesOf(p.id);
    const accuracy = own.shots > 0 ? ` (${((100 * own.hits) / own.shots).toFixed(1)} %)` : '';
    const lowest = Number.isFinite(own.lowestM) ? `, najniżej ${own.lowestM.toFixed(0)} m nad terenem` : '';
    lines.push(
      `  ${p.nick}, ${planeLabelOf(p.planeType)}${p.botDifficulty ? `, bot ${p.botDifficulty}` : ''}: ` +
        `strzały ${String(own.shots)}, trafienia ${String(own.hits)}${accuracy}${lowest}`,
    );
  }
  return [...lines, ...deaths];
}

const target = process.argv[2] ?? DEFAULT_DIR;
try {
  const files = statSync(target).isDirectory()
    ? readdirSync(target)
        .filter((f) => f.endsWith(RECORDING_EXTENSION))
        .sort()
        .map((f) => join(target, f))
    : [target];
  if (files.length === 0) console.log(`Brak nagrań w katalogu ${target}.`);
  for (const file of files) {
    console.log(file);
    try {
      console.log(describe(readRecording(readFileSync(file))).join('\n'));
    } catch (err) {
      console.log(`  nie da się odczytać: ${err instanceof Error ? err.message : String(err)}`);
    }
    console.log('');
  }
} catch {
  console.error(`Nie ma katalogu ani pliku ${target}. Jak nagrywać: docs/nagrywanie-walk.md`);
  process.exitCode = 1;
}
