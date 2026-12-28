import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PIXEL_M, nodeHeights } from '../packages/client/src/ground-survey';
import { GRAPHICS_QUALITIES, QUALITY_PRESETS } from '../packages/client/src/graphics-quality';
import { RELIEF_STEP_M } from '../packages/client/src/island-relief';
import {
  bandEdges,
  BANDS,
  type Growth,
  lifeAt,
  PATCH_M,
  sproutPatch,
  UNDERGROWTH,
  type UndergrowthDetail,
  visibleFrom,
} from '../packages/client/src/undergrowth-layout';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { createTerrain } from '../packages/shared/src/world/terrain';
import { readGlb, root } from './read-glb';

// Trawa, paprocie i kamyki (grafika v3, W11): rozmieszczenie i pliki z tools/blender/undergrowth.py.

const LEVELS = UNDERGROWTH.filter((d): d is UndergrowthDetail => d !== null);
const KINDS: Growth[] = ['grass', 'fern', 'stone'];

it('„niska” i „średnia” nie mają trawy, więc nic nie pobierają i nie rysują', () => {
  expect(GRAPHICS_QUALITIES.map((q) => UNDERGROWTH[QUALITY_PRESETS[q].undergrowth] !== null)).toEqual([false, false, true, true]);
});

describe.each(LEVELS.map((d, i) => [['wysoka', 'ultra'][i]!, d] as const))('%s', (_, detail) => {
  it.each(KINDS)('%s: przy 400 km/h kępa rośnie przez co najmniej 6 klatek, a nie wyskakuje', (kind) => {
    const step = 400 / 3.6 / 60;
    for (const { reachM } of sproutPatch(detail[kind], 1)) {
      expect(lifeAt(reachM, reachM)).toBe(0);
      expect(lifeAt(0.5 * reachM, reachM)).toBe(1);
      for (let away = reachM; away > 0.5 * reachM; away -= 0.5)
        expect(lifeAt(away - step, reachM) - lifeAt(away, reachM)).toBeLessThan(1 / 4);
      let frames = 0;
      for (let away = reachM; lifeAt(away, reachM) < 1; away -= step) frames++;
      expect(frames).toBeGreaterThanOrEqual(6);
    }
  });

  it.each(KINDS)('%s: gęstość maleje bez progów, a skraj kręgu jest rozmyty', (kind) => {
    const spread = detail[kind];
    const sprouts = sproutPatch(spread, 1);
    expect(sprouts).toHaveLength(spread.count);
    expect(visibleFrom(sprouts, 0.99 * spread.fullM)).toBe(spread.count);
    expect(visibleFrom(sprouts, spread.reachM)).toBe(0);
    expect(visibleFrom(sprouts, 2 * spread.fullM) / spread.count).toBeCloseTo(2 ** -1.5, 0);
    for (let away = spread.fullM; away < spread.reachM; away += 2)
      expect(visibleFrom(sprouts, away) - visibleFrom(sprouts, away + 2)).toBeLessThan(0.16 * spread.count + 2); // paproci jest kilkanaście, więc sam procent to ułamek sztuki
  });

  it('kępy leżą równo na całym kwadracie, także te widoczne z daleka', () => {
    for (const part of [1, 0.25]) {
      const sprouts = sproutPatch(detail.grass, 1).slice(0, detail.grass.count * part);
      const quarters = [0, 0, 0, 0];
      for (const { x, z } of sprouts) {
        expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(0.55 * PATCH_M);
        quarters[(x > 0 ? 1 : 0) + (z > 0 ? 2 : 0)]!++;
      }
      for (const n of quarters) expect(n / sprouts.length).toBeGreaterThan(0.12);
    }
  });

  it('pasma odległości sięgają od kamery do końca trawy', () => {
    const edges = bandEdges(detail);
    expect(edges).toHaveLength(BANDS);
    expect(edges[0]).toBe(0);
    expect([...edges].sort((a, b) => a - b)).toEqual(edges);
    expect(edges.at(-1)).toBeLessThan(detail.grass.reachM);
  });
});

it('mapa gruntu zna wysokość węzłów rysowanego terenu, a jej piksele trafiają w oczka siatki', () => {
  expect(Number.isInteger(RELIEF_STEP_M / PIXEL_M)).toBe(true);
  const terrain = createTerrain();
  const heights = nodeHeights(terrain, -600, -2400, 120);
  expect(heights).toHaveLength(11 * 11);
  expect(heights[3 * 11 + 4]).toBeCloseTo(drawnTerrainHeightM(terrain, -600 + 48, -2400 + 36), 3);
});

describe('pliki', () => {
  const dir = resolve(root, 'assets/models/undergrowth');
  const file = readGlb(resolve(dir, 'undergrowth-v1.glb'));
  const names = [...['a', 'b', 'c'].map((n) => `fern_${n}`), ...['a', 'b', 'c', 'd'].map((n) => `stone_${n}`)];

  it.each(names)('%s: jedna lekka siatka stojąca na ziemi', (name) => {
    expect(file.prims(name)).toHaveLength(1);
    const { indices, attributes } = file.prims(name)[0]!;
    expect(Object.keys(attributes).sort()).toEqual(['NORMAL', 'POSITION', 'TEXCOORD_0']);
    expect(file.glb.accessors[indices]!.count / 3).toBeLessThanOrEqual(name.startsWith('fern') ? 80 : 36);
    const { min, max } = file.glb.accessors[attributes.POSITION!]!;
    expect(min![1]).toBeLessThan(0.05); // kamień jest częściowo zakopany, paproć wyrasta z ziemi
    expect(max![1]).toBeGreaterThan(0.1);
    expect(max![0]! - min![0]!).toBeLessThan(1.5);
  });

  it('nic poza tymi modelami, razem poniżej 2 MB', () => {
    expect(file.glb.nodes.map((n) => n.name).sort()).toEqual(names);
    expect(readdirSync(dir).reduce((sum, f) => sum + statSync(resolve(dir, f)).size, 0)).toBeLessThan(2_000_000);
  });
});
