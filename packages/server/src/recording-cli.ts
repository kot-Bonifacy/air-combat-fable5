import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  PHYSICS_HZ,
  PLANE_TYPES,
  createGameMap,
  decodeSnapshot,
  planeLabelOf,
  readRecording,
  surfaceHeightM,
  type GameMap,
  type KillCause,
  type Recording,
  type RecordingHeader,
  type RoomPlayer,
  type StandingRow,
} from '@air-combat/shared';
import { reviewAce, totalReview, type AceLoss, type AceReview } from './ace-review';
import { RECORDING_EXTENSION } from './fight-recording';

// `npm run nagrania`: krótki opis każdej nagranej walki (docs/nagrywanie-walk.md).
// `npm run nagrania as`: walki asa z ludźmi, czyli bilans, celność i straty asa (docs/bot-as-v3.md, T7).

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

const maps = new Map<string, GameMap>();

function mapOf({ map, terrainSeed }: RecordingHeader): GameMap {
  const key = `${map} ${String(terrainSeed)}`;
  const known = maps.get(key) ?? createGameMap(map, terrainSeed);
  maps.set(key, known);
  return known;
}

function describe({ header, snapshots, events, controls }: Recording): string[] {
  const map = mapOf(header);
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
      own.lowestM = Math.min(own.lowestM, e.position.y - surfaceHeightM(map, e.position.x, e.position.z));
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

function percent(part: number, whole: number): string {
  return whole > 0 ? `${((100 * part) / whole).toFixed(1)} %` : 'brak';
}

function describeLoss(loss: AceLoss): string {
  const { first, by } = loss;
  const who = by ? ` ${loss.cause === 'air' ? 'przez' : 'po trafieniach od'}: ${by.nick} (${planeLabelOf(by.plane)})` : '';
  const line = `  ${clock(loss.atS)} as w ${planeLabelOf(loss.ace)} ${CAUSES[loss.cause]}${who}${loss.byWreck ? ', strzelał już wrak' : ''}`;
  if (!first) return line;
  const above = Math.round(first.shooterAboveM);
  return [
    line,
    `    pierwsze trafienie ${clock(first.atS)} ${first.side}, ${first.rangeM.toFixed(0)} m; as ${first.victimKmh.toFixed(0)} km/h, człowiek ${first.shooterKmh.toFixed(0)} km/h ` +
      `i ${String(Math.abs(above))} m ${above >= 0 ? 'wyżej' : 'niżej'}; trafień ${String(loss.hits)}, as ${loss.aceFiring ? 'też strzelał' : 'nie strzelał'}`,
    `    przez ostatnie 5 s przed nim na ogonie: człowiek ${loss.humanTailS.toFixed(1)} s, as ${loss.aceTailS.toFixed(1)} s`,
  ].join('\n');
}

function printTotals(r: AceReview): void {
  console.log(`Walki asa z ludźmi: ${String(r.fights)}`);
  if (r.fights === 0) return;
  const count = <T>(list: readonly T[], is: (item: T) => boolean): string => String(list.filter(is).length);
  console.log('\n| As : człowiek | człowiek strącony | as strącony |\n|---|---|---|');
  for (const ace of PLANE_TYPES) {
    for (const human of PLANE_TYPES) {
      const won = count(r.wins, (w) => w.ace === ace && w.human === human);
      const lost = count(r.losses, (l) => l.cause === 'air' && l.ace === ace && l.by?.plane === human);
      if (won !== '0' || lost !== '0') console.log(`| ${planeLabelOf(ace)} : ${planeLabelOf(human)} | ${won} | ${lost} |`);
    }
  }
  console.log(`| inne przyczyny | ${count(r.wins, (w) => w.cause !== 'air')} | ${count(r.losses, (l) => l.cause !== 'air')} |`);
  console.log(`\nCelność: as ${percent(r.aceHits, r.aceShots)}, człowiek ${percent(r.humanHits, r.humanShots)}`);
  console.log(`Bliżej niż 800 m: ${clock(r.contactS)}, z tego as na ogonie ${percent(r.aceTailS, r.contactS)}, człowiek na ogonie ${percent(r.humanTailS, r.contactS)}`);
  const sides = (['z przodu', 'z boku', 'z tyłu'] as const).map((side) => `${side} ${count(r.losses, (l) => l.cause === 'air' && l.first?.side === side)}`);
  console.log(`Strącony as dostał pierwsze trafienie: ${sides.join(', ')}`);
}

const aceOnly = process.argv[2] === 'as';
const reviews: AceReview[] = [];
const target = process.argv[aceOnly ? 3 : 2] ?? DEFAULT_DIR;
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
      const recording = readRecording(readFileSync(file));
      if (aceOnly) {
        const review = reviewAce(recording);
        reviews.push(review);
        console.log(review.fights === 0 ? '  bez walki asa z człowiekiem' : review.losses.map(describeLoss).join('\n') || '  as nie stracił samolotu');
      } else {
        console.log(describe(recording).join('\n'));
      }
    } catch (err) {
      console.log(`  nie da się odczytać: ${err instanceof Error ? err.message : String(err)}`);
    }
    console.log('');
  }
  if (aceOnly && reviews.length > 0) printTotals(totalReview(reviews));
} catch {
  console.error(`Nie ma katalogu ani pliku ${target}. Jak nagrywać: docs/nagrywanie-walk.md`);
  process.exitCode = 1;
}
