import { describe, expect, it } from 'vitest';
import { ZONE_ROLES, type EntityDamage, type ZoneRole } from '@air-combat/shared';
import {
  zoneLevelColor,
  damageFlags,
  criticalZoneLabel,
  integrityColor,
  integrityStrokeWidth,
} from './damage-hud';
import { damageSmokeTier, livingSmokeTier, zoneSmokeTier, FIRE_TIER } from './smoke';

/** Buduje EntityDamage z poziomami per rola (brakujące = 0). */
function dmg(levels: Partial<Record<ZoneRole, number>>, onFire = false): EntityDamage {
  return { levels: ZONE_ROLES.map((r) => levels[r] ?? 0), onFire };
}

describe('damage-hud: kolor strefy', () => {
  it('mapuje poziomy 0..3 na 4 barwy', () => {
    expect(zoneLevelColor(0)).toBe('#2f9e44');
    expect(zoneLevelColor(1)).toBe('#e6b800');
    expect(zoneLevelColor(2)).toBe('#e8741f');
    expect(zoneLevelColor(3)).toBe('#7a1010');
  });

  it('clampuje poza zakres i zaokrągla', () => {
    expect(zoneLevelColor(-1)).toBe('#2f9e44');
    expect(zoneLevelColor(5)).toBe('#7a1010');
    expect(zoneLevelColor(1.4)).toBe('#e6b800'); // round → 1
  });
});

describe('damage-hud: flagi wskaźników', () => {
  it('sprawny samolot → bez flag', () => {
    expect(damageFlags(dmg({}))).toEqual({ fire: false, leak: false, pilot: false });
  });

  it('wyciek od JAKIEGOKOLWIEK uszkodzenia zbiornika (≥1)', () => {
    expect(damageFlags(dmg({ tank: 1 })).leak).toBe(true);
    expect(damageFlags(dmg({ tank: 0 })).leak).toBe(false);
  });

  it('pilot ranny dopiero przy ciężkim uszkodzeniu kabiny (≥2)', () => {
    expect(damageFlags(dmg({ cockpit: 1 })).pilot).toBe(false);
    expect(damageFlags(dmg({ cockpit: 2 })).pilot).toBe(true);
  });

  it('pożar bierze się z onFire, nie z poziomów', () => {
    expect(damageFlags(dmg({}, true)).fire).toBe(true);
    expect(damageFlags(dmg({ engine: 3 })).fire).toBe(false);
  });
});

describe('damage-hud: moduł krytyczny (przyczyna śmierci)', () => {
  it('pożar ma pierwszeństwo nad strefami', () => {
    expect(criticalZoneLabel(dmg({ engine: 3 }, true))).toBe('POŻAR');
  });

  it('wybiera strefę o najwyższym poziomie ≥2', () => {
    expect(criticalZoneLabel(dmg({ engine: 3 }))).toBe('SILNIK');
    expect(criticalZoneLabel(dmg({ wingR: 2 }))).toBe('SKRZYDŁO');
    expect(criticalZoneLabel(dmg({ tail: 2 }))).toBe('OGON');
  });

  it('remis poziomów rozstrzyga priorytet roli (pilot > silnik)', () => {
    expect(criticalZoneLabel(dmg({ engine: 2, cockpit: 2 }))).toBe('PILOT');
  });

  it('same lekkie uszkodzenia (<2) → null (zostaje „ZESTRZELONY")', () => {
    expect(criticalZoneLabel(dmg({ engine: 1, tank: 1 }))).toBeNull();
    expect(criticalZoneLabel(dmg({}))).toBeNull();
  });
});

describe('damage-hud: integralność konstrukcji (osobny kanał, obrys sylwetki)', () => {
  it('barwa obrysu: stal→bursztyn→pomarańcz→czerwień wg progów', () => {
    expect(integrityColor(1)).toBe('#9fb0bd'); // pełna — stal
    expect(integrityColor(0.75)).toBe('#9fb0bd'); // próg pełnej (inclusive)
    expect(integrityColor(0.6)).toBe('#e6b800'); // nadwerężona — bursztyn
    expect(integrityColor(0.3)).toBe('#e8741f'); // poważna — pomarańcz
    expect(integrityColor(0.1)).toBe('#d0322f'); // krytyczna — czerwień
  });

  it('integralność NIE używa zieleni stref (osobny kanał wizualny)', () => {
    // przy pełnej integralności obrys jest stalowy, a NIE zielony jak strefa poziomu 0 — by się nie zlewały
    expect(integrityColor(1)).not.toBe(zoneLevelColor(0));
  });

  it('barwa obrysu klampuje ułamek poza [0,1]', () => {
    expect(integrityColor(1.5)).toBe('#9fb0bd');
    expect(integrityColor(-0.2)).toBe('#d0322f');
  });

  it('grubość obrysu: cienki przy pełnej, grubszy przy zniszczeniu, monotoniczna', () => {
    expect(integrityStrokeWidth(1)).toBeCloseTo(0.8);
    expect(integrityStrokeWidth(0)).toBeCloseTo(2.8);
    expect(integrityStrokeWidth(0.5)).toBeCloseTo(1.8);
    // im niższa integralność, tym grubszy obrys (narastające „pęknięcia")
    expect(integrityStrokeWidth(0.3)).toBeGreaterThan(integrityStrokeWidth(0.7));
  });

  it('grubość obrysu klampuje ułamek poza [0,1]', () => {
    expect(integrityStrokeWidth(2)).toBeCloseTo(0.8);
    expect(integrityStrokeWidth(-1)).toBeCloseTo(2.8);
  });
});

describe('smoke: tiery dymu/ognia sterowane poziomami', () => {
  it('sprawna integralność nie dymi; uszkodzona dymi', () => {
    expect(damageSmokeTier(1, 1)).toBeNull();
    expect(damageSmokeTier(0.4, 1)).not.toBeNull();
  });

  it('livingSmokeTier bierze GORSZY z (HP, silnik)', () => {
    // sprawny HP, ale uszkodzony silnik → mimo wszystko dymi
    expect(livingSmokeTier(1, 1)).not.toBeNull();
    expect(livingSmokeTier(1, 0)).toBeNull();
    // niskie HP dominuje nad sprawnym silnikiem (gęstszy dym = krótszy interwał)
    const heavyHp = livingSmokeTier(0.1, 0);
    const lightEngine = livingSmokeTier(1, 1);
    expect(heavyHp).not.toBeNull();
    expect(lightEngine).not.toBeNull();
    expect(heavyHp!.profile.opacity).toBeGreaterThan(lightEngine!.profile.opacity);
    // pożar (caller podaje silnik=3) i niskie HP zbiegają do tego samego, ciężkiego tieru
    expect(livingSmokeTier(1, 3)!.intervalS).toBe(livingSmokeTier(0.1, 0)!.intervalS);
  });

  it('zoneSmokeTier: drobne uszkodzenie końcówki (<2) nie dymi; ciężkie/zniszczone tak', () => {
    expect(zoneSmokeTier(0)).toBeNull();
    expect(zoneSmokeTier(1)).toBeNull();
    expect(zoneSmokeTier(2)).not.toBeNull();
    // zniszczona (3) dymi mocniej niż ciężko uszkodzona (2)
    expect(zoneSmokeTier(3)!.profile.opacity).toBeGreaterThan(zoneSmokeTier(2)!.profile.opacity);
  });

  it('ogień świeci, dym tylko zasłania', () => {
    expect(FIRE_TIER.profile.glow).toBeGreaterThan(0.5);
    expect(zoneSmokeTier(3)!.profile.glow ?? 0).toBe(0);
  });
});
