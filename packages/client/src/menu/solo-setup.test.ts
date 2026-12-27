import { describe, expect, it } from 'vitest';
import { DEFAULT_SOLO, MAX_SOLO_BOTS, sanitizeSolo, soloBots, stepAllies, stepEnemies, withMode } from './solo-setup';

describe('ustawienia walki z botami', () => {
  it('zepsuty zapis daje wartości domyślne, a dobre pola zostają', () => {
    for (const raw of [null, 'x', 7, {}]) expect(sanitizeSolo(raw)).toEqual(DEFAULT_SOLO);
    expect(sanitizeSolo({ enemies: 99, allies: 1.5, difficulty: 'as', botPlane: 'mig', mode: 'x' })).toEqual({
      ...DEFAULT_SOLO,
      enemies: MAX_SOLO_BOTS,
      difficulty: 'as',
    });
  });

  it('zapis wraca bez zmian', () => {
    const setup = { observe: true, mode: 'team', enemies: 4, allies: 3, difficulty: 'trudny', botPlane: 'zero' } as const;
    expect(sanitizeSolo(JSON.parse(JSON.stringify(setup)))).toEqual(setup);
  });

  it('w trybie drużynowym boty zawsze mieszczą się w pokoju, a przeciwnik jest co najmniej jeden', () => {
    let s = withMode({ ...DEFAULT_SOLO, enemies: MAX_SOLO_BOTS, allies: 3 }, 'team');
    expect(s).toMatchObject({ enemies: MAX_SOLO_BOTS, allies: 0 });
    for (let i = 0; i < 10; i++) {
      s = stepAllies(s, 1);
      expect(s.enemies + s.allies).toBeLessThanOrEqual(MAX_SOLO_BOTS);
    }
    expect(s).toMatchObject({ enemies: 1, allies: MAX_SOLO_BOTS - 1 });
    expect(stepEnemies(s, 1)).toMatchObject({ enemies: 2, allies: MAX_SOLO_BOTS - 2 });
    expect(stepEnemies(s, -1)).toMatchObject({ enemies: 1, allies: MAX_SOLO_BOTS - 1 });
  });

  it('zamawia boty po właściwych stronach', () => {
    const team = soloBots({ ...DEFAULT_SOLO, mode: 'team', enemies: 2, allies: 1, botPlane: 'bf109' }, () => 0);
    expect(team.map((b) => b.team)).toEqual([0, 1, 1]);
    expect(team.every((b) => b.plane === 'bf109' && b.difficulty === 'normalny')).toBe(true);
    const ffa = soloBots({ ...DEFAULT_SOLO, enemies: 3 }, () => 0);
    expect(ffa).toHaveLength(3); // sojusznicy nie liczą się poza trybem drużynowym
    expect(ffa.every((b) => b.team === undefined)).toBe(true);
  });

  it('5 na 5 mieści się w pokoju, a za obserwatora leci jeszcze jeden bot', () => {
    const five = { ...DEFAULT_SOLO, mode: 'team', enemies: 5, allies: 4 } as const;
    expect(sanitizeSolo(five)).toEqual(five);
    const teams = (observe: boolean): number[] => {
      const bots = soloBots({ ...five, observe }, () => 0);
      return [0, 1].map((team) => bots.filter((b) => b.team === team).length);
    };
    expect(teams(false)).toEqual([4, 5]);
    expect(teams(true)).toEqual([5, 5]);
    expect(soloBots({ ...DEFAULT_SOLO, observe: true, enemies: 3 }, () => 0)).toHaveLength(4);
  });

  it('losuje samolot każdego bota osobno', () => {
    const rolls = [0, 0.5, 0.99];
    const bots = soloBots({ ...DEFAULT_SOLO, enemies: 3 }, () => rolls.shift()!);
    expect(bots.map((b) => b.plane)).toEqual(['spitfire', 'bf109', 'zero']);
  });
});
