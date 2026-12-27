import { describe, expect, it } from 'vitest';
import { pilotNameOf } from './labels';
import { assignColorSlots, rosterGroups, type RosterRow } from './roster-overlay';

function pilot(id: number, faction: number, isLost = false): RosterRow {
  return {
    id,
    name: `P${String(id)}`,
    isBot: false,
    faction,
    plane: 'Spitfire',
    kills: 0,
    assists: 0,
    colorCss: '#ffffff',
    isPlayer: false,
    isViewed: false,
    isLost,
  };
}
const idsOf = (rows: readonly RosterRow[]): number[] => rows.map((r) => r.id);

describe('lista pilotów w locie', () => {
  it('w drużynach własna grupa jest pierwsza, a kolejność z serwera zostaje', () => {
    const rows = [pilot(4, 0), pilot(2, 1), pilot(1, 0, true), pilot(3, 1)];
    const groups = rosterGroups(rows, 'team', 1);
    expect(groups.map((g) => idsOf(g.rows))).toEqual([[2, 3], [4, 1]]);
    expect(groups.map((g) => g.inFight)).toEqual([2, 1]);
  });

  it('obserwator widzi drużyny A i B zamiast swojej i wrogów', () => {
    const rows = [pilot(4, 1), pilot(2, 0)];
    expect(rosterGroups(rows, 'team', null).map((g) => [g.title, idsOf(g.rows)])).toEqual([
      ['Drużyna A', [2]],
      ['Drużyna B', [4]],
    ]);
  });

  it('bez drużyn jest jedna grupa mimo różnych frakcji', () => {
    const groups = rosterGroups([pilot(1, 1), pilot(2, 2, true), pilot(3, 3)], 'ffa', 1);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.inFight).toBe(2);
  });

  it('pusta drużyna nie dostaje nagłówka', () => {
    expect(rosterGroups([pilot(1, 0)], 'team', 0)).toHaveLength(1);
    expect(rosterGroups([], 'ffa', 0)).toEqual([]);
  });

  it('kolory się nie powtarzają i nie zmieniają, gdy ktoś wyjdzie z pokoju', () => {
    const slots = new Map<number, number>();
    assignColorSlots(slots, [2, 8, 14]);
    expect([...slots.values()]).toEqual([0, 1, 2]);
    assignColorSlots(slots, [14, 2, 20]);
    expect(Object.fromEntries(slots)).toEqual({ 2: 0, 14: 2, 20: 1 });
  });

  it('przedrostek znika tylko z nazw botów', () => {
    expect(pilotNameOf('[BOT] Falcon 2', true)).toBe('Falcon 2');
    expect(pilotNameOf('[BOT] Falcon', false)).toBe('[BOT] Falcon');
  });
});
