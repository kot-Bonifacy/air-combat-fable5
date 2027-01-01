import { Vector3 } from 'three';
import type { BlastLook, Effects } from './effects';
import type { Albedo, SmokeTrail, TrailLook } from './smoke-trail';

// Dym i ogień uszkodzonych maszyn (docs/grafika-v3-rtx.md, etap W13). Każde źródło ciągnie jedną smugę (smoke-trail.ts). Gęstość i
// barwa zależą od stanu maszyny: żywa dymi tym mocniej i ciemniej, im mniej ma HP (biały → szary → ciemnoszary), spadający wrak
// ciągnie czarną smugę. Wołający decyduje, KIEDY i z jakim profilem dymić.

/** Szarość dymu; słońce jest ciepłe, więc bez chłodnego odcienia dym byłby różowawy. */
const grey = (v: number): Albedo => [0.96 * v, v, 1.03 * v];

const SMOKE: TrailLook = {
  lifetimeS: 2,
  radiusStartM: 0.5,
  radiusEndM: 2,
  density: 1,
  thinning: 1.3,
  albedoStart: grey(0.7),
  albedoEnd: grey(0.9),
  riseMs: 1,
  wanderMs: 0.6,
  carry: 0,
  stepS: 0.1,
  fire: 0,
  fireS: 1,
};

// --- Poziomy (rosnąco wg powagi uszkodzeń) ---

/** Lekkie uszkodzenia: cienka, jasna smużka. */
const LIGHT_TIER: TrailLook = { ...SMOKE, lifetimeS: 1.4, radiusStartM: 0.4, radiusEndM: 1.7, density: 0.45 };

/** Średnie uszkodzenia: wyraźniejszy, szary dym. */
const MEDIUM_TIER: TrailLook = {
  ...SMOKE,
  lifetimeS: 2.2,
  radiusEndM: 2.7,
  density: 0.95,
  albedoStart: grey(0.26),
  albedoEnd: grey(0.5),
  riseMs: 1.2,
  wanderMs: 0.8,
};

/** Ciężkie uszkodzenia: gęsty, ciemnoszary dym (krok przed czernią wraku). */
const HEAVY_TIER: TrailLook = {
  ...SMOKE,
  lifetimeS: 3.2,
  radiusStartM: 0.6,
  radiusEndM: 4.6,
  density: 2,
  albedoStart: grey(0.066),
  albedoEnd: grey(0.24),
  riseMs: 1.6,
  wanderMs: 1.1,
};

/** Spadający wrak i pożar: gęsta, niemal czarna smuga od samego silnika. */
export const WRECK_TIER: TrailLook = {
  ...SMOKE,
  lifetimeS: 9,
  radiusStartM: 0.7,
  radiusEndM: 9,
  density: 3.8,
  thinning: 1.5,
  albedoStart: grey(0.033),
  albedoEnd: grey(0.145),
  riseMs: 2,
  wanderMs: 1.4,
  fire: 0.85, // świeży dym żarzy się od środka
  fireS: 0.16,
};

/** Wrak leżący na lądzie: słup ciemnego dymu na dwieście metrów, do końca meczu. Walczy się wysoko, więc ma być widoczny z daleka. */
export const GROUND_FIRE_TIER: TrailLook = {
  ...SMOKE,
  lifetimeS: 34,
  radiusStartM: 1.5,
  radiusEndM: 27,
  density: 4.2,
  thinning: 1.1,
  albedoStart: grey(0.042),
  albedoEnd: grey(0.26),
  riseMs: 7,
  wanderMs: 0.7,
  stepS: 1.4,
};

/** Pożar płatowca: język ognia u źródła, niesiony razem z samolotem. Czarny dym dokłada smuga kadłuba. */
export const FIRE_TIER: TrailLook = {
  ...SMOKE,
  lifetimeS: 0.42,
  radiusStartM: 0.65,
  radiusEndM: 1.35,
  density: 1.7,
  thinning: 0.7,
  albedoStart: grey(0.045),
  albedoEnd: grey(0.045),
  riseMs: 1.5,
  wanderMs: 1.2,
  carry: 0.88,
  stepS: 0.035,
  fire: 1,
  fireS: 0.5,
  light: { radiusM: 0.75, brightness: 5 },
};

/** Płomienie na leżącym wraku, dopóki się pali. */
export const GROUND_FLAME_TIER: TrailLook = {
  ...FIRE_TIER,
  lifetimeS: 0.95,
  radiusStartM: 1.05,
  radiusEndM: 0.7,
  riseMs: 5,
  wanderMs: 0.35,
  carry: 0,
  stepS: 0.2,
  fireS: 1,
  light: { radiusM: 1.1, brightness: 4 },
};

/** Poziom dymu (0..3) → profil żywej, trafionej maszyny; 0 = brak dymu. Wrak ('dying') używa
 *  osobnego WRECK_TIER. Indeks = poziom (HP albo strefy), wspólny dla wszystkich źródeł. */
const LIVING_TIERS: readonly (TrailLook | null)[] = [null, LIGHT_TIER, MEDIUM_TIER, HEAVY_TIER];

/** Progi HP (ułamek maxHp) wyznaczające poziom dymu trafionego, ale żywego samolotu. */
const SMOKE_START_FRAC = 0.75; // powyżej — maszyna jeszcze nie dymi
const SMOKE_MEDIUM_FRAC = 0.5;
const SMOKE_HEAVY_FRAC = 0.25;

/** Poziom dymu (0..3) z ułamka HP — wspólny rdzeń damageSmokeTier/livingSmokeTier. */
function hpSmokeLevel(frac: number): number {
  if (frac > SMOKE_START_FRAC) return 0;
  if (frac > SMOKE_MEDIUM_FRAC) return 1;
  if (frac > SMOKE_HEAVY_FRAC) return 2;
  return 3;
}

function clampLevel(level: number): number {
  const n = Math.round(level);
  return n < 0 ? 0 : n > 3 ? 3 : n;
}

/**
 * Dobiera poziom dymu żywego samolotu wg ułamka HP. Zwraca null, gdy maszyna jest
 * mało uszkodzona (HP powyżej progu) i nie powinna dymić. Wrak (po zestrzeleniu)
 * używa osobnego WRECK_TIER — tu obsługujemy tylko żywe, trafione maszyny.
 */
export function damageSmokeTier(hp: number, maxHp: number): TrailLook | null {
  const frac = maxHp > 0 ? hp / maxHp : 0;
  return LIVING_TIERS[hpSmokeLevel(frac)] ?? null;
}

/**
 * Poziom dymu kadłuba żywej maszyny (faza 22 cz.4): bierze GORSZY z dwóch sygnałów — ogólnej
 * integralności (ułamek HP) i poziomu uszkodzenia SILNIKA (0..3 ze snapshotu v8). Dzięki temu dym
 * „narasta" wraz z degradacją silnika, nawet gdy globalne HP jeszcze wysokie (uszkodzenia modułowe).
 */
export function livingSmokeTier(hpFrac: number, engineLevel: number): TrailLook | null {
  const level = Math.max(hpSmokeLevel(hpFrac), clampLevel(engineLevel));
  return LIVING_TIERS[level] ?? null;
}

/** Poziom dymu (0..3) konkretnej strefy → profil; 0/1 → brak/lekki (drobne uszkodzenie nie dymi
 *  z końcówki), 2 → średni, 3 → ciężki. Do dymu z urwanej/uszkodzonej końcówki skrzydła. */
export function zoneSmokeTier(level: number): TrailLook | null {
  const l = clampLevel(level);
  return l >= 2 ? (LIVING_TIERS[l] ?? null) : null;
}

/** Skok pozycji większy niż to [m] w jednej klatce = teleport (zawinięcie świata), nie lot. */
const TELEPORT_M = 200;

/** Jedno źródło dymu. */
export class SmokeEmitter {
  private trail: SmokeTrail | null = null;
  private readonly last = new Vector3();
  private readonly velocity = new Vector3();

  /** Wołać co klatkę; `tier` null = źródło nie dymi (to, co już wypuściło, rozpływa się samo). */
  update(effects: Effects, tier: TrailLook | null, pos: Vector3, dtS: number): void {
    const jumped = this.trail !== null && this.last.distanceTo(pos) > TELEPORT_M;
    if (this.trail && (tier === null || jumped || !this.trail.live)) {
      this.trail.release();
      this.trail = null;
    }
    if (tier) {
      if (this.trail && dtS > 0) this.velocity.subVectors(pos, this.last).divideScalar(dtS);
      else this.velocity.set(0, 0, 0);
      this.trail ??= effects.startTrail();
      this.trail.follow(pos, this.velocity, tier, dtS);
    }
    this.last.copy(pos);
  }
}

/** Pojedynczy kłąb z atlasu (kurz spod kół przy przyziemieniu, piach). */
export interface PuffLook {
  blast: BlastLook;
  /** Rozrzut miejsca [m], unoszenie i rozrzut prędkości [m/s], część prędkości źródła. */
  spawnRadiusM: number;
  riseMs: number;
  spreadMs: number;
  carry: number;
}

const at = new Vector3();
const velocity = new Vector3();
const jitter = (k: number): number => (Math.random() * 2 - 1) * k;

export function emitPuff(effects: Effects, positionM: Vector3, { blast, spawnRadiusM: r, riseMs, spreadMs: v, carry }: PuffLook, sourceVelocity?: Vector3): void {
  at.set(jitter(r), jitter(r), jitter(r)).add(positionM);
  velocity.set(jitter(v), riseMs + jitter(v), jitter(v));
  if (sourceVelocity) velocity.addScaledVector(sourceVelocity, carry);
  effects.spawn(blast, at, velocity);
}
