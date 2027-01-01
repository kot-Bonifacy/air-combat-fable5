import { describe, expect, it } from 'vitest';
import { ASSIST_POINTS, EMPLACEMENT_POINTS, KILL_POINTS, ZONE_POINTS_PER_SECOND } from '../constants';
import { scorePoints } from './scoreboard';

describe('scorePoints', () => {
  it('łączy zestrzelenia, asysty i sekundy strefy wg stałych', () => {
    expect(scorePoints(2, 3, 60)).toBe(
      2 * KILL_POINTS + 3 * ASSIST_POINTS + 60 * ZONE_POINTS_PER_SECOND,
    );
  });

  it('dolicza EMPLACEMENT_POINTS za każde zniszczone stanowisko ogniowe', () => {
    expect(scorePoints(0, 0, 0, 2)).toBe(2 * EMPLACEMENT_POINTS);
    expect(scorePoints(1, 0, 0, 3)).toBe(KILL_POINTS + 3 * EMPLACEMENT_POINTS);
  });
});
