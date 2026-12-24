import { createTerrain } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import type { NetConditionsConfig } from './net-conditions';
import { reconcileProbe, type ProbeScenario } from './reconcile-probe';

// U1 (docs/fizyka-v3-poprawki.md): rezerwa G i przeciągnięcie rozjeżdżają się między klientem
// a serwerem. Stan SPRZED poprawki (etap L0). L1 ma tu wpisać: korekta orientacji < 0,05° na łączu
// bez strat, zaciemnienie klienta równe serwerowemu, a przy stratach korekty nie większe niż dziś.

const terrain = createTerrain();
/** Ziarna zwału serwera (id gracza + 1); klient ma stałe 1, więc kierunek bywa przeciwny. */
const SERVER_SEEDS = [2, 3, 4, 5, 6, 7, 8];

const lossless = (rttMs: number): NetConditionsConfig => ({
  enabled: true,
  latencyMs: rttMs / 2,
  jitterMs: 0,
  loss: 0,
});
const LOSSY: NetConditionsConfig = { enabled: true, latencyMs: 50, jitterMs: 20, loss: 0.02 };

function averaged(scenario: ProbeScenario, net: NetConditionsConfig) {
  const runs = SERVER_SEEDS.map((seed) => reconcileProbe(scenario, net, terrain, 12, seed));
  const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
  return {
    orientationDeg: mean(runs.map((r) => r.meanOrientationDeg)),
    positionM: mean(runs.map((r) => r.meanPositionM)),
  };
}

describe('zgodność klient–serwer (stan sprzed L1)', () => {
  it.each([
    [50, 0.234, 0.489],
    [100, 0.319, 0.553],
    [150, 0.433, 0.609],
  ])('RTT %d ms: klient szarzeje, gdy pilot na serwerze jest sprawny', (rttMs, at15, at20) => {
    const r = reconcileProbe('zakręt', lossless(rttMs), terrain, 3);
    expect(r.clientBlackoutAt(1.5)).toBeCloseTo(at15, 2);
    expect(r.serverBlackoutAt(1.5)).toBe(0);
    expect(r.clientBlackoutAt(2)).toBeCloseTo(at20, 2);
    expect(r.serverBlackoutAt(2)).toBeCloseTo(0.091, 2);
  });

  it('bez opóźnienia zaciemnienie jest zgodne (błąd bierze się z odtwarzania inputów)', () => {
    const r = reconcileProbe('zakręt', lossless(0), terrain, 3);
    expect(r.clientBlackoutAt(2)).toBeCloseTo(r.serverBlackoutAt(2), 6);
  });

  it.each<[ProbeScenario, number, number]>([
    ['zakręt', 50, 0.464],
    ['zakręt', 100, 0.482],
    ['zakręt', 150, 0.903],
    ['przeciągnięcie', 50, 0.859],
    ['przeciągnięcie', 100, 0.913],
    ['przeciągnięcie', 150, 1.122],
    ['mysz', 50, 0.086],
    ['mysz', 100, 0.123],
    ['mysz', 150, 0.164],
  ])('%s, RTT %d ms: średnia korekta orientacji na snapshot ≈ %d°', (scenario, rttMs, deg) => {
    expect(averaged(scenario, lossless(rttMs)).orientationDeg).toBeCloseTo(deg, 2);
  });

  // punkt odniesienia dla kryterium L1 „przy stratach nie większe niż dziś”
  it.each<[ProbeScenario, number, number]>([
    ['zakręt', 0.608, 0.158],
    ['przeciągnięcie', 0.861, 0.076],
    ['mysz', 0.18, 0.195],
  ])('%s, RTT 100 ms, jitter 20 ms, straty 2 %%: korekta ≈ %d° i %d m', (scenario, deg, m) => {
    const r = averaged(scenario, LOSSY);
    expect(r.orientationDeg).toBeCloseTo(deg, 2);
    expect(r.positionM).toBeCloseTo(m, 2);
  });
});
