import { describe, expect, it } from 'vitest';
import { NetError, PlaneConfigError } from '../errors';
import { spitfireVariants } from '../testing/fixtures';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2 } from './loader';
import {
  DEFAULT_PLANE_TYPE,
  PLANE_TYPES,
  clampPlaneType,
  planeConfigOf,
  planeLabelOf,
  planeTypeFromCode,
  planeTypeToCode,
  type PlaneType,
} from './plane-type';

describe('rejestr typów samolotów', () => {
  it('kod ↔ typ round-trip dla wszystkich typów (stabilny format v4)', () => {
    for (const type of PLANE_TYPES) {
      expect(planeTypeFromCode(planeTypeToCode(type))).toBe(type);
    }
    // kolejność = kod na drucie: NIE zmieniać bez bumpu protokołu
    expect(planeTypeToCode('spitfire')).toBe(0);
    expect(planeTypeToCode('bf109')).toBe(1);
    expect(planeTypeToCode('zero')).toBe(2); // dopisany na końcu przy bumpie v9
  });

  it('odrzuca nieznany kod (obrona dekodera snapshotu)', () => {
    expect(() => planeTypeFromCode(99)).toThrow(NetError);
  });

  it('mapuje typ na właściwą konfigurację', () => {
    expect(planeConfigOf('spitfire')).toBe(SPITFIRE_MK2);
    expect(planeConfigOf('bf109')).toBe(BF109_E);
    expect(planeConfigOf('zero')).toBe(A6M2_ZERO);
  });

  it('wariant uzbrojenia zmienia tylko broń i masę', () => {
    const [base, variant] = spitfireVariants();
    expect(base).toEqual({ ...SPITFIRE_MK2, loadouts: base!.loadouts });
    expect(variant!.armament.groups.map((g) => [g.name, g.muzzles.length])).toEqual([['.303 Browning', 4], ['Hispano', 2]]);
    expect(variant).toEqual({ ...base, armament: variant!.armament, massKg: SPITFIRE_MK2.massKg + 60 });
  });

  it('bez numeru daje uzbrojenie podstawowe, a o nieistniejącym mówi wprost', () => {
    for (const type of PLANE_TYPES) {
      expect(planeConfigOf(type, 0)).toBe(planeConfigOf(type));
      expect(() => planeConfigOf(type, 1)).toThrow(PlaneConfigError);
    }
  });

  it('etykiety krótkie do HUD/lobby', () => {
    expect(planeLabelOf('spitfire')).toMatch(/spitfire/i);
    expect(planeLabelOf('bf109')).toMatch(/109/);
    expect(planeLabelOf('zero')).toMatch(/zero/i);
  });

  it('clampPlaneType broni przed wartością z sieci (niezmiennik nr 11)', () => {
    expect(clampPlaneType('bf109')).toBe('bf109');
    expect(clampPlaneType('spitfire')).toBe('spitfire');
    expect(clampPlaneType('zero')).toBe('zero');
    expect(clampPlaneType('messerschmitt')).toBe(DEFAULT_PLANE_TYPE);
    expect(clampPlaneType(undefined)).toBe(DEFAULT_PLANE_TYPE);
    expect(clampPlaneType(7)).toBe(DEFAULT_PLANE_TYPE);
  });

  it('DEFAULT_PLANE_TYPE jest poprawnym typem z listy', () => {
    const t: PlaneType = DEFAULT_PLANE_TYPE;
    expect(PLANE_TYPES).toContain(t);
  });
});
