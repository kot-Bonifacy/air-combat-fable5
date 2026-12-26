import { describe, expect, it } from 'vitest';
import { ARENA_SIZE_M, SPOT_RANGE_M } from '../constants';
import { createPlaneState, type PlaneState } from '../physics/state';
import { TargetPicker } from './attack';
import { BOT_CONFIG, type DifficultyLevel } from './difficulty';

const DT_S = 0.1;

function alive(z: number): PlaneState {
  const s = createPlaneState();
  s.position.set(0, 3000, z);
  s.life = 'alive';
  return s;
}

/** Po ilu sekundach bot bierze na cel któregoś z `enemies`; Infinity = nie w 5 s. */
function pickedAfterS(picker: TargetPicker, self: PlaneState, enemies: PlaneState[]): number {
  for (let i = 0; i <= 50; i++) {
    if (picker.pick(self, enemies, [], SPOT_RANGE_M, DT_S)) return i * DT_S;
  }
  return Infinity;
}

const pickerOf = (level: DifficultyLevel): TargetPicker => new TargetPicker(BOT_CONFIG.levels[level]);

describe('zawahanie asa po dostrzeżeniu wroga (noticeDelayS)', () => {
  it('as reaguje 2 s po pojawieniu się wroga, trudny od razu', () => {
    expect(pickedAfterS(pickerOf('as'), alive(0), [alive(1900)])).toBeCloseTo(2, 6);
    expect(pickedAfterS(pickerOf('trudny'), alive(0), [alive(1900)])).toBe(0);
  });

  it('wroga dalej niż 2000 m nie widzi wcale', () => {
    expect(pickedAfterS(pickerOf('as'), alive(0), [alive(2100)])).toBe(Infinity);
  });

  it('wróg za krawędzią mapy też jest widziany', () => {
    const half = ARENA_SIZE_M / 2;
    expect(pickedAfterS(pickerOf('as'), alive(half - 100), [alive(-half + 1700)])).toBeCloseTo(2, 6);
  });

  it('poniżej 800 m nie daje się zaskoczyć', () => {
    expect(pickedAfterS(pickerOf('as'), alive(0), [alive(700)])).toBe(0);
  });

  it('nowy wróg w trakcie walki nie odrywa asa od celu, zanim minie zawahanie', () => {
    const picker = pickerOf('as');
    const self = alive(0);
    const first = alive(1900);
    const second = alive(1000);
    pickedAfterS(picker, self, [first]);
    const pickBoth = (): PlaneState | null => picker.pick(self, [first, second], [], SPOT_RANGE_M, DT_S);
    for (let i = 0; i < 20; i++) expect(pickBoth()).toBe(first);
    for (let i = 0; i < 25; i++) pickBoth();
    expect(picker.target).toBe(second);
  });

  it('krótkie wyjście poza zasięg nie powtarza zawahania, a długie i odrodzenie tak', () => {
    const picker = pickerOf('as');
    const self = alive(0);
    const enemy = alive(1900);
    const awayFor = (seconds: number): void => {
      enemy.position.z = 2500;
      for (let i = 0; i < seconds / DT_S; i++) picker.pick(self, [enemy], [], SPOT_RANGE_M, DT_S);
      enemy.position.z = 1900;
    };
    pickedAfterS(picker, self, [enemy]);
    awayFor(5);
    expect(pickedAfterS(picker, self, [enemy])).toBe(0);
    awayFor(12);
    expect(pickedAfterS(picker, self, [enemy])).toBeCloseTo(2, 6);
    picker.reset();
    expect(pickedAfterS(picker, self, [enemy])).toBeCloseTo(2, 6);
  });
});
