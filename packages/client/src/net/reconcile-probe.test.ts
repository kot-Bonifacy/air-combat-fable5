import { createTerrain } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import type { NetConditionsConfig } from './net-conditions';
import { reconcileProbe, type ProbeScenario } from './reconcile-probe';

// U1 (docs/fizyka-v3-poprawki.md): predyktor cofa ukryty stan do potwierdzonego inputu, a strona zwału
// wynika ze stanu samolotu, więc klient i serwer liczą to samo. Każdy nowy akumulator w fizyce
// pominięty w HiddenPilotState wróci tu jako korekta na łączu bez strat.

const terrain = createTerrain();
const SCENARIOS: readonly ProbeScenario[] = ['zakręt', 'przeciągnięcie', 'mysz', 'wypchnięcie', 'uszkodzony', 'korkociąg'];
const RTTS_MS = [50, 100, 150];
const DURATION_S = 12;

const lossless = (rttMs: number): NetConditionsConfig => ({
  enabled: true,
  latencyMs: rttMs / 2,
  jitterMs: 0,
  loss: 0,
});
const LOSSY: NetConditionsConfig = { enabled: true, latencyMs: 50, jitterMs: 20, loss: 0.02 };

describe('zgodność klient–serwer', () => {
  describe.each([
    ['bez kwantyzacji', false],
    ['przez prawdziwe pakiety', true],
  ])('łącze bez strat, %s', (_label, overWire) => {
    it.each(SCENARIOS.flatMap((s) => RTTS_MS.map((rtt) => [s, rtt] as const)))(
      '%s, RTT %d ms: największa korekta orientacji < 0,05°',
      (scenario, rttMs) => {
        const r = reconcileProbe(scenario, lossless(rttMs), terrain, DURATION_S, 1, overWire);
        expect(r.maxOrientationDeg).toBeLessThan(0.05);
        expect(r.maxPositionM).toBeLessThan(0.05);
      },
    );

    it.each(RTTS_MS)('RTT %d ms: zaciemnienie klienta równe serwerowemu dla tego samego inputu', (rttMs) => {
      const r = reconcileProbe('zakręt', lossless(rttMs), terrain, DURATION_S, 1, overWire);
      for (let t = 0.5; t < DURATION_S - 0.5; t += 0.5) {
        expect(r.clientBlackoutAt(t), `po ${String(t)} s`).toBeCloseTo(r.serverBlackoutAt(t), 4);
      }
      expect(r.serverBlackoutAt(8)).toBeGreaterThan(0.5); // scenariusz naprawdę męczy pilota
    });
  });

  // Średnia z 10 ziaren sieci. Przed L1: orientacja 0,596 / 0,840 / 0,162°, pozycja 0,122 / 0,057 / 0,145 m.
  // Reszta pozycji to skutek strat (serwer powtarza lub pomija input), a nie odtwarzania.
  it.each<[ProbeScenario, number, number]>([
    ['zakręt', 0.06, 0.125],
    ['przeciągnięcie', 0.08, 0.062],
    ['mysz', 0.05, 0.145],
  ])('%s, RTT 100 ms, jitter 20 ms, straty 2 %%: korekta poniżej %d° i %d m', (scenario, deg, m) => {
    const runs = Array.from({ length: 10 }, (_, i) =>
      reconcileProbe(scenario, LOSSY, terrain, DURATION_S, i + 1),
    );
    const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean(runs.map((r) => r.meanOrientationDeg))).toBeLessThan(deg);
    expect(mean(runs.map((r) => r.meanPositionM))).toBeLessThan(m);
  });
});
