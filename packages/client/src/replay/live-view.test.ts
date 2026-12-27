import type { EntitySnapshot, LifePhase } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { LINGER_S, LiveView } from './live-view';

const plane = (id: number, life: LifePhase = 'alive'): EntitySnapshot => ({ id, life }) as EntitySnapshot;

describe('mecz oglądany na żywo', () => {
  it('zaczyna od pierwszego samolotu, a Q i E omijają stracone', () => {
    const view = new LiveView();
    view.update(0.1, () => true);
    expect([view.viewedId, view.viewed]).toEqual([-1, null]);
    view.entities = [plane(7), plane(2), plane(4, 'dead')];
    view.update(0.1, () => true);
    expect(view.viewedId).toBe(2);
    view.changePilot(1);
    expect(view.viewedId).toBe(7);
    view.changePilot(-1);
    expect(view.viewedId).toBe(2);
  });

  it('przy straconym samolocie zostaje chwilę, a potem przechodzi do następnego', () => {
    const view = new LiveView();
    view.entities = [plane(1), plane(2), plane(3)];
    view.viewedId = 2;
    view.entities = [plane(1), plane(2, 'dying'), plane(3)];
    view.update(LINGER_S - 0.1, () => false);
    expect(view.viewedId).toBe(2);
    view.update(0.2, () => false);
    expect(view.viewedId).toBe(3);
  });

  it('gdy nikt już nie lata, zostaje na miejscu', () => {
    const view = new LiveView();
    view.entities = [plane(1, 'dead'), plane(2, 'dead')];
    view.viewedId = 2;
    view.update(LINGER_S * 2, () => false);
    expect(view.viewedId).toBe(2);
  });

  it('pilot wyszedł z pokoju: następny od razu', () => {
    const view = new LiveView();
    view.viewedId = 2;
    view.entities = [plane(1), plane(3)];
    view.update(0.1, () => true);
    expect(view.viewedId).toBe(3);
  });
});
