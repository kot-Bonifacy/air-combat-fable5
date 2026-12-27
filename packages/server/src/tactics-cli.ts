import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PLANE_TYPES, type BotDifficulty, type PlaneType } from '@air-combat/shared';
import { aceWith, frozenAce, frozenAceT3, frozenAceT4, frozenAceT5, withLevels } from './frozen-ace';
import {
  ENEMY_LEVELS,
  FIGHTS_PER_SEED,
  allFields,
  bootstrapDifference,
  measureDecisions,
  runSeed,
  seedDifferences,
  summarize,
  takeDecisionCost,
  timeLimitS,
  type Difference,
  type EnemyLevel,
  type FieldResults,
  type FieldSummary,
  type FightResult,
  type TacticsField,
} from './tactics-probe';
import { ZONE_ENEMIES, zoneWatchProbe } from './zone-watch-probe';

// `npm run taktyka`: tabele skuteczności asa i porównanie wariantów (docs/bot-as-v3.md, „Jak używać sondy”).

const USAGE = `Użycie:
  npm run taktyka tabela [wariant] [filtry]
  npm run taktyka porownaj <baza> <wariant> [kolejne warianty] [filtry]
  npm run taktyka strefa [warianty] [ziarna=1-6]    as pilnuje strefy, wróg nadlatuje rozpędzony

Wariant:  as            bieżące ustawienia z difficulty.json
          zamrozony     as z 2026-12-27
          po-t3, po-t4  as po etapie T3 albo T4 (same reguły)
          po-t5         as po T5 (z próbami manewrów)
          pole=liczba,pole=liczba   bieżący as ze zmienionymi polami, np. breakawayRangeM=0
Filtry:   ziarna=1-20   samolot=spitfire,bf109   wrog=zero   poziom=latwy,uparty
          ile=1,2       grupa=0 (albo 2,3)       klawiatura=0
          procesy=6         tabele=1 (przy porownaj: tabele wszystkich wariantów)`;

const PLANE_NAMES: Record<PlaneType, string> = { spitfire: 'Spitfire', bf109: 'Bf 109', zero: 'Zero' };
const LEVEL_NAMES: Record<EnemyLevel, string> = { latwy: 'łatwy', normalny: 'normalny', trudny: 'trudny', as: 'as', uparty: 'uparty', 'po-t3': 'as po T3' };
const KINDS = ['bots', 'group', 'keyboard'] as const;
const KIND_NAMES: Record<TacticsField['kind'], string> = { bots: 'boty', group: 'grupa', keyboard: 'klawiatura' };
/** Walk w polu tabeli z §3; wyniki przy innej liczbie ziaren przelicza się na tyle. */
const TABLE_FIGHTS = 80;

/** Progi z docs/bot-as-v3.md, §4. */
const MAX_FIELD_LOSS = 8;
const MAX_COST_RATIO = 1.25;

interface Setup {
  variants: BotDifficulty[];
  fields: TacticsField[];
}
interface Job {
  variant: number;
  field: number;
  seed: number;
}
interface JobDone {
  job: Job;
  fights: FightResult[];
  cost: { totalMs: number; count: number };
}

interface VariantResults {
  /** `[pole][ziarno][walka]` */
  fields: FieldResults[];
  decisionUs: number;
}

/** Proces roboczy: pierwsza wiadomość to ustawienia, każda następna to jedno ziarno jednego pola. */
function runWorker(): void {
  let setup: Setup | null = null;
  measureDecisions();
  process.on('message', (message: Setup | Job) => {
    if ('variants' in message) {
      setup = message;
      return;
    }
    const field = setup?.fields[message.field];
    const ace = setup?.variants[message.variant];
    if (!field || !ace) throw new Error('zadanie spoza zestawu');
    const fights = runSeed(field, message.seed, ace);
    process.send?.({ job: message, fights, cost: takeDecisionCost() } satisfies JobDone);
  });
}

async function runAll(setup: Setup, seeds: readonly number[], processes: number): Promise<VariantResults[]> {
  // warianty na zmianę, żeby obciążenie komputera tak samo wpływało na pomiar czasu decyzji
  const jobs: Job[] = seeds.flatMap((seed) =>
    setup.fields.flatMap((_, field) => setup.variants.map((_v, variant) => ({ variant, field, seed }))),
  );
  const results = setup.variants.map(() => setup.fields.map(() => seeds.map((): readonly FightResult[] => [])));
  const costs = setup.variants.map(() => ({ totalMs: 0, count: 0 }));
  const total = jobs.length;
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(processes, total) }, () =>
      new Promise<void>((resolve, reject) => {
        const child = fork(fileURLToPath(import.meta.url), ['proces']);
        const give = (): void => {
          const job = jobs[next++];
          if (job) child.send(job);
          else child.disconnect();
        };
        child.on('message', ({ job, fights, cost }: JobDone) => {
          const field = results[job.variant]?.[job.field];
          if (field) field[seeds.indexOf(job.seed)] = fights;
          const sum = costs[job.variant];
          if (sum) {
            sum.totalMs += cost.totalMs;
            sum.count += cost.count;
          }
          done++;
          if (process.stderr.isTTY && done % 50 === 0) process.stderr.write(`\r${String(Math.round((100 * done) / total))} %  `);
          give();
        });
        child.on('error', reject);
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`proces roboczy zakończył się kodem ${String(code)}`))));
        child.send(setup);
        give();
      }),
    ),
  );
  if (done !== total) throw new Error(`policzono ${String(done)} z ${String(total)} zadań`);
  if (process.stderr.isTTY) process.stderr.write('\r');
  return results.map((fields, v) => {
    const cost = costs[v] ?? { totalMs: 0, count: 0 };
    return { fields, decisionUs: (1000 * cost.totalMs) / Math.max(1, cost.count) };
  });
}

function groupName(field: TacticsField & { kind: 'group' }): string {
  return field.size === 3 ? '3 na 3, po jednym z typu :' : `2 × ${PLANE_NAMES[field.ace]} : 2 × ${PLANE_NAMES[field.enemy]}`;
}

function fieldName(field: TacticsField): string {
  if (field.kind === 'keyboard') return `${PLANE_NAMES[field.ace]} : cel ${field.maneuver}`;
  if (field.kind === 'group') return `${groupName(field)} ${LEVEL_NAMES[field.level]}`;
  return `${PLANE_NAMES[field.ace]} : ${field.enemies === 2 ? '2 × ' : ''}${PLANE_NAMES[field.enemy]} ${LEVEL_NAMES[field.level]}`;
}

function cell(s: FieldSummary): string {
  const time = s.medianWinS === null ? '' : ` (${s.medianWinS.toFixed(0)} s)`;
  return `${String(s.won)} / ${String(s.lost)} / ${String(s.unresolved)}${time}`;
}

function printTable(setup: Setup, results: VariantResults): void {
  const summaries = setup.fields.map((field, f) => ({ field, summary: summarize(results.fields[f] ?? [], timeLimitS(field)) }));
  for (const enemies of [1, 2] as const) {
    const rows = summaries.flatMap(({ field, summary }) =>
      field.kind === 'bots' && field.enemies === enemies ? [{ field, summary }] : [],
    );
    if (rows.length === 0) continue;
    const levels = ENEMY_LEVELS.filter((level) => rows.some((r) => r.field.level === level));
    console.log(`\n| ${enemies === 1 ? 'As : wróg' : 'As : dwóch wrogów'} | ${levels.map((l) => LEVEL_NAMES[l]).join(' | ')} |`);
    console.log(`|${'---|'.repeat(levels.length + 1)}`);
    for (const ace of PLANE_TYPES) {
      for (const enemy of PLANE_TYPES) {
        const own = rows.filter((r) => r.field.ace === ace && r.field.enemy === enemy);
        if (own.length === 0) continue;
        const cells = levels.map((level) => {
          const found = own.find((r) => r.field.level === level);
          return found ? cell(found.summary) : '';
        });
        console.log(`| ${PLANE_NAMES[ace]} : ${PLANE_NAMES[enemy]} | ${cells.join(' | ')} |`);
      }
    }
  }
  const groups = summaries.flatMap(({ field, summary }) => (field.kind === 'group' ? [{ field, summary }] : []));
  if (groups.length > 0) {
    const levels = ENEMY_LEVELS.filter((level) => groups.some((r) => r.field.level === level));
    console.log(`\n| W grupie: mniej strat / więcej / po równo | ${levels.map((l) => LEVEL_NAMES[l]).join(' | ')} |`);
    console.log(`|${'---|'.repeat(levels.length + 1)}`);
    for (const name of new Set(groups.map((r) => groupName(r.field)))) {
      const cells = levels.map((level) => {
        const found = groups.find((r) => r.field.level === level && groupName(r.field) === name);
        return found ? cell(found.summary) : '';
      });
      console.log(`| ${name} | ${cells.join(' | ')} |`);
    }
  }
  const keyboard = summaries.filter(({ field }) => field.kind === 'keyboard');
  if (keyboard.length > 0) console.log('\n| As : cel z klawiatury | wygrane / przegrane / bez rozstrzygnięcia |\n|---|---|');
  for (const { field, summary } of keyboard) console.log(`| ${fieldName(field)} | ${cell(summary)} |`);
}

/** Sumy całego wariantu: średni czas osobno dla botów, grup i celów z klawiatury, bo mają różne limity. */
function printTotals(name: string, setup: Setup, results: VariantResults): void {
  const parts = KINDS.flatMap((kind) => {
    const picked = setup.fields.flatMap((field, f) => (field.kind === kind ? [{ field, r: results.fields[f] ?? [] }] : []));
    const first = picked[0];
    if (!first) return [];
    const s = summarize(picked.flatMap((p) => p.r), timeLimitS(first.field));
    return [
      `${KIND_NAMES[kind]}: ${String(s.won)} / ${String(s.lost)} / ${String(s.unresolved)}, średnio ${s.meanTimeS.toFixed(1)} s, ` +
        `rozbicia ${String(s.crashed)}, zderzenia ${String(s.collided)}${s.errors > 0 ? `, BŁĘDY POKOJU ${String(s.errors)}` : ''}`,
    ];
  });
  console.log(`${name}: ${parts.join('; ')}; decyzja ${results.decisionUs.toFixed(1)} µs`);
}

function signed(value: number, digits = 1): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function range(d: Difference, digits = 1): string {
  return `${signed(d.mean, digits)} [${signed(d.low, digits)}; ${signed(d.high, digits)}]`;
}

function scale(d: Difference, by: number): Difference {
  return { mean: d.mean * by, low: d.low * by, high: d.high * by };
}

function printComparison(setup: Setup, base: VariantResults, candidate: VariantResults): void {
  // pogorszenie w granicach przypadku to jeszcze nie „nie”: rozstrzygają ziarna, na których nikt nie stroił
  const verdict = (ok: boolean, certainlyWorse = true): string => (ok ? 'TAK' : certainlyWorse ? 'NIE' : ' ? ');
  const points = scale(
    bootstrapDifference(seedDifferences(base.fields, candidate.fields, (f) => f.points)),
    TABLE_FIGHTS,
  );
  console.log(`${verdict(points.low > 0)} 1. wynik rośnie: ${range(points)} na ${String(TABLE_FIGHTS)} walk (wygrane minus przegrane)`);

  for (const kind of KINDS) {
    const picked = setup.fields.flatMap((field, f) => (field.kind === kind ? [f] : []));
    const first = setup.fields[picked[0] ?? -1];
    if (!first) continue;
    const only = (r: VariantResults): FieldResults[] => picked.map((f) => r.fields[f] ?? []);
    const time = bootstrapDifference(seedDifferences(only(base), only(candidate), (f) => f.winS ?? timeLimitS(first)));
    console.log(`${verdict(time.mean <= 0, time.low > 0)} 3. średni czas nie rośnie, ${KIND_NAMES[kind]}: ${range(time)} s`);
  }

  const fields = setup.fields.map((field, f) => {
    const b = base.fields[f] ?? [];
    const c = candidate.fields[f] ?? [];
    const diff = scale(bootstrapDifference(seedDifferences([b], [c], (x) => x.points)), TABLE_FIGHTS);
    return { field, diff, base: summarize(b, timeLimitS(field)), candidate: summarize(c, timeLimitS(field)) };
  });
  const worse = fields.filter((f) => f.diff.mean < -MAX_FIELD_LOSS);
  console.log(`${verdict(worse.length === 0, worse.some((f) => f.diff.high < 0))} 4. pola gorsze o ponad ${String(MAX_FIELD_LOSS)} punktów: ${String(worse.length)} z ${String(fields.length)}`);

  const sum = (r: VariantResults): FieldSummary => summarize(r.fields.flat(), 0);
  const [before, after] = [sum(base), sum(candidate)];
  const accidents = bootstrapDifference(
    seedDifferences(base.fields, candidate.fields, (f) => Number(f.crashed) + Number(f.collided)),
  );
  console.log(
    `${verdict(after.crashed <= before.crashed && after.collided <= before.collided, accidents.low > 0)} 5. rozbicia ${String(before.crashed)} → ${String(after.crashed)}, ` +
      `zderzenia ${String(before.collided)} → ${String(after.collided)}`,
  );
  const cost = candidate.decisionUs / base.decisionUs;
  if (Number.isFinite(cost)) {
    console.log(`${verdict(cost <= MAX_COST_RATIO)} 6. koszt decyzji ${base.decisionUs.toFixed(1)} → ${candidate.decisionUs.toFixed(1)} µs (${signed(100 * (cost - 1), 0)} %)`);
  }

  // przy tylu polach część wypada poza próg przypadkiem, więc „pewna” różnica to taka, której przedział omija zero
  const listed = fields
    .filter((f) => Math.abs(f.diff.mean) > MAX_FIELD_LOSS || f.diff.low > 0 || f.diff.high < 0)
    .sort((a, b) => a.diff.mean - b.diff.mean);
  if (listed.length === 0) return;
  console.log('\n| Pole | Różnica na 80 walk | Pewna | Baza | Kandydat |\n|---|---|---|---|---|');
  for (const f of listed) {
    const certain = f.diff.low > 0 || f.diff.high < 0;
    console.log(`| ${fieldName(f.field)} | ${range(f.diff)} | ${certain ? 'tak' : ''} | ${cell(f.base)} | ${cell(f.candidate)} |`);
  }
}

function parseVariant(text: string): BotDifficulty {
  if (text === 'as') return aceWith({});
  if (text === 'zamrozony') return frozenAce();
  if (text === 'po-t3') return frozenAceT3();
  if (text === 'po-t4') return frozenAceT4();
  if (text === 'po-t5') return frozenAceT5();
  const patch: Record<string, number> = {};
  for (const part of text.split(',')) {
    const [key, value] = part.split('=');
    if (!key || value === undefined || value === '') throw new Error(`nieznany wariant „${text}”\n\n${USAGE}`);
    patch[key] = Number(value);
  }
  return aceWith(patch);
}

/** Jeden proces: 6 ziaren to kilkanaście sekund na wariant. */
function printZoneWatch(variantNames: readonly string[], seeds: readonly number[]): void {
  console.log('| Wariant | Wróg | As | Wygrane / przegrane / obaj | Prędkość w strefie, średnia i najmniejsza [km/h] |\n|---|---|---|---|---|');
  for (const name of variantNames) {
    withLevels({ as: parseVariant(name) }, () => {
      for (const enemy of ZONE_ENEMIES) {
        for (const ace of PLANE_TYPES) {
          const stats = PLANE_TYPES.map((type) => zoneWatchProbe(ace, type, enemy, seeds));
          const sum = (of: (s: (typeof stats)[number]) => number): number => stats.reduce((total, s) => total + of(s), 0);
          const score = [sum((s) => s.won), sum((s) => s.lost), sum((s) => s.bothLost)].join(' / ');
          const slowest = Math.min(...stats.map((s) => s.slowestKmh));
          console.log(`| ${name} | ${enemy} | ${PLANE_NAMES[ace]} | ${score} | ${(sum((s) => s.watchKmh) / stats.length).toFixed(0)}, ${slowest.toFixed(0)} |`);
        }
      }
    });
  }
}

function parseSeeds(text: string): number[] {
  return text.split(',').flatMap((part) => {
    const [first, last = first] = part.split('-').map(Number);
    if (!Number.isInteger(first) || !Number.isInteger(last) || first === undefined || last === undefined || last < first) {
      throw new Error(`złe ziarna „${text}”, przykład: 1-20`);
    }
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });
}

const FILTERS = ['ziarna', 'samolot', 'wrog', 'poziom', 'ile', 'grupa', 'klawiatura', 'procesy', 'tabele'];

async function main(args: readonly string[]): Promise<void> {
  const [command, ...rest] = args;
  const filters = new Map<string, string>();
  const variantNames: string[] = [];
  for (const arg of rest) {
    const [key = '', value = ''] = arg.split('=');
    if (FILTERS.includes(key)) filters.set(key, value);
    else variantNames.push(arg);
  }
  if (command === 'strefa') {
    printZoneWatch(variantNames.length > 0 ? variantNames : ['as'], parseSeeds(filters.get('ziarna') ?? '1-6'));
    return;
  }
  if (command === 'tabela' && variantNames.length === 0) variantNames.push('as');
  if (command === 'tabela' ? variantNames.length !== 1 : command !== 'porownaj' || variantNames.length < 2) {
    throw new Error(USAGE);
  }
  const allows = (key: string, value: string): boolean => filters.get(key)?.split(',').includes(value) ?? true;
  const seeds = parseSeeds(filters.get('ziarna') ?? '1-20');
  const processes = Math.max(1, Number(filters.get('procesy')) || availableParallelism() - 2);
  const fields = allFields().filter((f) => {
    if (!allows('samolot', f.ace)) return false;
    if (f.kind === 'keyboard') return filters.get('klawiatura') !== '0';
    if (!allows('wrog', f.enemy) || !allows('poziom', f.level)) return false;
    return f.kind === 'group' ? allows('grupa', String(f.size)) : allows('ile', String(f.enemies));
  });
  if (fields.length === 0) throw new Error(`filtry nie zostawiły żadnego pola\n\n${USAGE}`);

  const setup: Setup = { variants: variantNames.map(parseVariant), fields };
  const fights = fields.length * seeds.length * FIGHTS_PER_SEED;
  console.log(`${String(fields.length)} pól, ziarna ${filters.get('ziarna') ?? '1-20'}, ${String(fights)} walk na wariant, ${String(processes)} procesów`);
  const start = performance.now();
  const results = await runAll(setup, seeds, processes);
  const base = results[0];
  if (!base) return;
  if (command === 'tabela') printTable(setup, base);
  else if (filters.get('tabele') === '1') {
    results.forEach((r, v) => {
      console.log(`\n## Tabele: ${variantNames[v] ?? ''}`);
      printTable(setup, r);
    });
  }
  console.log('');
  results.forEach((r, v) => printTotals(variantNames[v] ?? '', setup, r));
  if (command === 'porownaj') {
    results.slice(1).forEach((candidate, v) => {
      console.log(`\n## ${variantNames[v + 1] ?? ''} względem ${variantNames[0] ?? ''} (kryteria z docs/bot-as-v3.md, §4)`);
      printComparison(setup, base, candidate);
    });
  }
  console.log(`\nCzas: ${((performance.now() - start) / 1000).toFixed(0)} s`);
}

if (process.argv[2] === 'proces') {
  runWorker();
} else {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
