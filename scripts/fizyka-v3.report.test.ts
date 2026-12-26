import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import type * as Combat from '../packages/shared/src/testing/combat-maneuvers';
import type * as Loader from '../packages/shared/src/planes/loader';
import type * as Maneuvers from '../packages/shared/src/testing/maneuvers';
import type * as Probes from '../packages/shared/src/testing/v3-probes';

// Raport przed/po fizyki v3 (docs/fizyka-v3-raport.md). „Przed” to kod z etapu L0: ma już sondy, a fizykę jeszcze starą.
// Każda kolumna liczy się WŁASNĄ fizyką, JSON-ami i harnessem, więc stary kod trzeba najpierw wypakować (build/ jest w .gitignore):
//   mkdir -p build/v3-base && git archive a6b9a31 packages/shared/src | tar -x -C build/v3-base --exclude='*.test.ts'
//   V3_BASE=build/v3-base npx vitest run scripts/fizyka-v3.report.test.ts
// Wzorem raportu v2: test bramkowany zmienną, nie luźny skrypt, bo vitest rozwiązuje TS i JSON jak reszta repo.

const BASE = process.env.V3_BASE;
const MS_TO_KMH = 3.6;
const PLANES = [
  ['Spitfire Mk IIa', 'SPITFIRE_MK2'],
  ['Bf 109 E-3', 'BF109_E'],
  ['A6M2 Zero', 'A6M2_ZERO'],
] as const;

type PlaneKey = (typeof PLANES)[number][1];

interface Fizyka {
  planes: typeof Loader;
  basic: typeof Maneuvers;
  combat: typeof Combat;
  probes: typeof Probes;
}

async function load(root: string): Promise<Fizyka> {
  const file = (path: string): string => pathToFileURL(resolve(root, 'packages/shared/src', path)).href;
  return {
    planes: (await import(/* @vite-ignore */ file('planes/loader.ts'))) as typeof Loader,
    basic: (await import(/* @vite-ignore */ file('testing/maneuvers.ts'))) as typeof Maneuvers,
    combat: (await import(/* @vite-ignore */ file('testing/combat-maneuvers.ts'))) as typeof Combat,
    probes: (await import(/* @vite-ignore */ file('testing/v3-probes.ts'))) as typeof Probes,
  };
}

const num = (v: number, digits = 1): string => (Number.isFinite(v) ? v.toFixed(digits) : 'nie domyka');

/** Wiersze tabeli: [grupa, nazwa, pomiar]. Tylko metryki, które stary i nowy harness liczą tak samo. */
function rows(f: Fizyka, key: PlaneKey): [group: string, label: string, value: string][] {
  const plane = f.planes[key];
  const { basic, combat, probes } = f;
  const out: [string, string, string][] = [];
  const kmh = (ms: number): string => num(ms * MS_TO_KMH, 0);

  for (const h of [100, 3000, 5500, 7600]) {
    out.push(['Prędkość maksymalna [km/h TAS]', `${String(h)} m, moc bojowa`, kmh(basic.topSpeedTest(plane, h))]);
    if (plane.wepBoostFrac > 0) {
      out.push(['Prędkość maksymalna [km/h TAS]', `${String(h)} m, WEP`, kmh(basic.topSpeedTest(plane, h, true))]);
    }
  }
  const perf = 'Przeciągnięcie, wznoszenie, zakręt ustalony';
  out.push([perf, 'Przeciągnięcie [km/h IAS]', kmh(basic.stallTest(plane))]);
  for (const wep of plane.wepBoostFrac > 0 ? [false, true] : [false]) {
    const power = wep ? 'WEP' : 'moc bojowa';
    out.push([perf, `Wznoszenie 100 m, ${power} [m/s]`, num(basic.bestSteadyClimbPoint(plane, 100, wep).rocMs)]);
    out.push([perf, `Zakręt 360° na 500 m, ${power} [s]`, num(basic.sustainedTurnTest(plane, 500, wep).turnTimeS)]);
  }
  out.push([perf, 'Czas do 6000 m [s]', num(combat.timeToAltitudeTest(plane, 6000), 0)]);

  const fight = 'Manewry z pełnym pipeline’em';
  for (const v of [250, 350, 450]) {
    out.push([fight, `Zawrót 180° z ${String(v)} km/h, 100 m [s]`, num(combat.turn180Test(plane, v, 100).timeS)]);
  }
  for (const v of [250, 400]) out.push([fight, `Beczka 360° przy ${String(v)} km/h [s]`, num(combat.rollTime360Test(plane, v))]);
  for (const v of [300, 350]) out.push([fight, `Pętla z ${String(v)} km/h [s]`, num(combat.loopTest(plane, v).timeS)]);
  out.push([fight, 'Koszt beczki z 300 km/h [km/h]', num(combat.rollBleedTest(plane, 300, 2000, 20, 1).iasEquivDropKmh)]);
  out.push([fight, 'Ps przy 5 G i 350 km/h [m/s]', num(combat.psBleedTest(plane, 5, 350).psMs)]);
  out.push([fight, 'Zoom 45° bez ciągu [m]', num(basic.zoomClimbTest(plane), 0)]);

  const edge = 'Skraje koperty (sondy v3)';
  for (const [axis, offset, v] of [['bok', 2, 250], ['bok', 5, 400], ['góra', 3, 550]] as const) {
    const s = probes.aimStepProbe(plane, v, axis, offset).settleS;
    const label = `Cel ${String(offset)}° w ${axis === 'bok' ? 'bok' : 'górę'}, ${String(v)} km/h [s]`;
    out.push([edge, label, Number.isFinite(s) ? num(s) : '> 10']);
  }
  out.push([edge, 'Trzymane S bez silnika, największe G', num(probes.heldStallProbe(plane, 118).maxG)]);
  out.push([edge, '1 → 4 G [s]', num(probes.controlOnsetProbe(plane).ticksTo4G / 60, 2)]);
  out.push([edge, 'Lot odwrócony, zniszczony ogon: odchylenie po 3 s [°]',
    num(probes.invertedHandsOffProbe(plane, probes.damageLevels({ tail: 3 })).pathDeviationDeg)]);
  out.push([edge, '450 → 250 km/h ze zdjętym gazem [s]', num(probes.idleDecelProbe(plane), 0)]);
  return out;
}

describe.runIf(BASE)('raport fizyki v3', () => {
  it('zapisuje docs/fizyka-v3-raport.md', async () => {
    const root = resolve(import.meta.dirname, '..');
    const before = await load(resolve(root, BASE!));
    const after = await load(root);
    const lines = [
      '# Fizyka v3: raport przed/po',
      '',
      `Wygenerowany ${new Date().toISOString().slice(0, 10)} przez \`scripts/fizyka-v3.report.test.ts\` (polecenia w nagłówku pliku).`,
      '„Przed” to fizyka sprzed L1 (commit `a6b9a31`), „po” to stan po L6. Każda kolumna używa własnych parametrów samolotów i harnessu ze',
      'swojego commita. Opis zmian: `docs/fizyka-v3-poprawki.md`.',
      '',
      'Na mocy bojowej prędkość do 3000 m, przeciągnięcie, wznoszenie i zakręt ustalony miały zostać bez zmian. Reszta różnic jest zamierzona.',
    ];
    for (const [label, key] of PLANES) {
      const old = new Map(rows(before, key).map(([, name, value]) => [name, value]));
      lines.push('', `## ${label}`);
      let group = '';
      for (const [g, name, value] of rows(after, key)) {
        if (g !== group) lines.push('', `### ${g}`, '', '| | Przed | Po |', '|---|---|---|');
        group = g;
        const was = old.get(name) ?? '';
        lines.push(`| ${name} | ${was} | ${was === value ? value : `**${value}**`} |`);
      }
    }
    writeFileSync(resolve(root, 'docs/fizyka-v3-raport.md'), `${lines.join('\n')}\n`, 'utf8');
  }, 120_000);
});
