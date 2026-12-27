import { Vector3 } from 'three';
import { type EffectSprites, screenColor, type SpriteLook } from './effect-sprites';

// Smugi dymu i ognia uszkodzonych maszyn. Każdy kłąb to jeden sprite z atlasu, zostawiany na torze lotu;
// maszyna ucieka do przodu, a kłęby razem rysują smugę. Intensywność i barwa zależą od stanu maszyny: żywa dymi tym
// mocniej i ciemniej, im mniej ma HP (biały → szary → ciemnoszary), spadający wrak ciągnie czarną smugę.
// Caller decyduje, KIEDY i z jakim profilem emitować.

/** Wygląd i ruch kłębu. */
export interface SmokeProfile extends SpriteLook {
  /** Rozrzut miejsca pojawienia się [m]. */
  spawnRadiusM: number;
  /** Wyporność [m/s] i losowy rozrzut prędkości wokół niej. */
  riseSpeedMs: number;
  spreadSpeedMs: number;
  /** Jaka część prędkości źródła przechodzi na kłąb: płomień trzyma się silnika, dym zostaje w tyle. */
  carry?: number;
}

/** Poziom dymu = wygląd (profil) + częstość emisji kłębów. */
export interface SmokeTier {
  profile: SmokeProfile;
  /** Odstęp między kłębami [s] — gęściej = mocniejszy dym. */
  intervalS: number;
}

// --- Profile poziomów (rosnąco wg powagi uszkodzeń) ---

/** Lekkie uszkodzenia: cienka, jasna smużka. */
const LIGHT_PROFILE: SmokeProfile = {
  clip: 'smoke',
  lifetimeS: 1.1,
  spawnRadiusM: 0.15,
  riseSpeedMs: 1,
  spreadSpeedMs: 0.6,
  sizeStartM: 1.3,
  sizeEndM: 4,
  opacity: 0.3,
  colorStart: screenColor(0xe4e4e4),
  colorEnd: screenColor(0xffffff),
};

/** Średnie uszkodzenia: wyraźniejszy, szary dym. */
const MEDIUM_PROFILE: SmokeProfile = {
  clip: 'smoke',
  lifetimeS: 1.6,
  spawnRadiusM: 0.2,
  riseSpeedMs: 1.2,
  spreadSpeedMs: 0.8,
  sizeStartM: 1.7,
  sizeEndM: 6,
  opacity: 0.5,
  colorStart: screenColor(0x858585),
  colorEnd: screenColor(0xc0c0c0),
};

/** Ciężkie uszkodzenia: gęsty, ciemnoszary dym (krok przed czernią wraku). */
const HEAVY_PROFILE: SmokeProfile = {
  clip: 'smoke',
  lifetimeS: 2.2,
  spawnRadiusM: 0.3,
  riseSpeedMs: 1.6,
  spreadSpeedMs: 1.1,
  sizeStartM: 2.1,
  sizeEndM: 8.5,
  opacity: 0.7,
  colorStart: screenColor(0x3c3a38),
  colorEnd: screenColor(0x808080),
};

/** Wrak po zestrzeleniu: najgęstsza, niemal czarna smuga. */
const WRECK_PROFILE: SmokeProfile = {
  clip: 'smoke',
  lifetimeS: 3.2,
  spawnRadiusM: 0.4,
  riseSpeedMs: 2,
  spreadSpeedMs: 1.3,
  sizeStartM: 3.2,
  sizeEndM: 12,
  opacity: 0.88,
  colorStart: screenColor(0x1d1b1a),
  colorEnd: screenColor(0x5c5a58),
};

/** Spadający wrak: gęsta, ciągła czarna smuga. */
export const WRECK_TIER: SmokeTier = { profile: WRECK_PROFILE, intervalS: 0.024 };

/** Wrak leżący na lądzie: cienka kolumna ciemnego dymu, do końca meczu. */
const GROUND_FIRE_PROFILE: SmokeProfile = {
  clip: 'smoke',
  lifetimeS: 5,
  spawnRadiusM: 0.6,
  riseSpeedMs: 5,
  spreadSpeedMs: 0.9,
  sizeStartM: 2,
  sizeEndM: 11,
  opacity: 0.6,
  colorStart: screenColor(0x2a2826),
  colorEnd: screenColor(0x848280),
};
export const GROUND_FIRE_TIER: SmokeTier = { profile: GROUND_FIRE_PROFILE, intervalS: 0.28 };

/**
 * Pożar płatowca (faza 22 cz.4): krótkie języki ognia u źródła (silnik / urwana końcówka). Towarzyszy mu ciężki,
 * czarny dym (caller podbija poziom dymu kadłuba przy pożarze).
 */
const FIRE_PROFILE: SmokeProfile = {
  clip: 'fire',
  lifetimeS: 0.32,
  spawnRadiusM: 0.25,
  riseSpeedMs: 1.5,
  spreadSpeedMs: 1.5,
  sizeStartM: 2.4,
  sizeEndM: 3.6,
  opacity: 1,
  colorStart: screenColor(0xfff2a0), // z zapasem żółci: tone mapping miesza prześwietlony ogień w róż
  colorEnd: screenColor(0xffc258),
  glow: 0.65,
  carry: 0.9,
  dragPerS: 0,
};
/** Ogień u źródła — gęsto emitowane, krótkie języki. */
export const FIRE_TIER: SmokeTier = { profile: FIRE_PROFILE, intervalS: 0.03 };

const LIGHT_TIER: SmokeTier = { profile: LIGHT_PROFILE, intervalS: 0.024 };
const MEDIUM_TIER: SmokeTier = { profile: MEDIUM_PROFILE, intervalS: 0.024 };
const HEAVY_TIER: SmokeTier = { profile: HEAVY_PROFILE, intervalS: 0.024 };

/** Poziom dymu (0..3) → profil żywej, trafionej maszyny; 0 = brak dymu. Wrak ('dying') używa
 *  osobnego WRECK_TIER. Indeks = poziom (HP albo strefy), wspólny dla wszystkich źródeł. */
const LIVING_TIERS: readonly (SmokeTier | null)[] = [null, LIGHT_TIER, MEDIUM_TIER, HEAVY_TIER];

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
export function damageSmokeTier(hp: number, maxHp: number): SmokeTier | null {
  const frac = maxHp > 0 ? hp / maxHp : 0;
  return LIVING_TIERS[hpSmokeLevel(frac)] ?? null;
}

/**
 * Poziom dymu kadłuba żywej maszyny (faza 22 cz.4): bierze GORSZY z dwóch sygnałów — ogólnej
 * integralności (ułamek HP) i poziomu uszkodzenia SILNIKA (0..3 ze snapshotu v8). Dzięki temu dym
 * „narasta" wraz z degradacją silnika, nawet gdy globalne HP jeszcze wysokie (uszkodzenia modułowe).
 */
export function livingSmokeTier(hpFrac: number, engineLevel: number): SmokeTier | null {
  const level = Math.max(hpSmokeLevel(hpFrac), clampLevel(engineLevel));
  return LIVING_TIERS[level] ?? null;
}

/** Poziom dymu (0..3) konkretnej strefy → profil; 0/1 → brak/lekki (drobne uszkodzenie nie dymi
 *  z końcówki), 2 → średni, 3 → ciężki. Do dymu z urwanej/uszkodzonej końcówki skrzydła. */
export function zoneSmokeTier(level: number): SmokeTier | null {
  const l = clampLevel(level);
  return l >= 2 ? (LIVING_TIERS[l] ?? null) : null;
}

const scratchPos = new Vector3();
const scratchVel = new Vector3();
const jitter = (k: number): number => (Math.random() * 2 - 1) * k;

/** Rzuca jeden kłąb danego profilu w punkcie. */
export function emitPuff(sprites: EffectSprites, positionM: Vector3, profile: SmokeProfile, sourceVelocity?: Vector3): void {
  const r = profile.spawnRadiusM;
  const v = profile.spreadSpeedMs;
  scratchPos.set(jitter(r), jitter(r), jitter(r)).add(positionM);
  scratchVel.set(jitter(v), profile.riseSpeedMs + jitter(v), jitter(v));
  if (sourceVelocity && profile.carry) scratchVel.addScaledVector(sourceVelocity, profile.carry);
  sprites.spawn(profile, scratchPos, scratchVel);
}

/** Skok pozycji większy niż to [m] w jednej klatce = teleport (zawinięcie świata), nie lot. */
const TELEPORT_M = 200;

/**
 * Jedno źródło dymu: dawkuje kłęby do interwału poziomu i rozkłada je równo wzdłuż toru między klatkami,
 * żeby smuga była ciągła także przy małej liczbie fps.
 */
export class SmokeEmitter {
  private debtS = 0;
  private hasLast = false;
  private readonly last = new Vector3();
  private readonly at = new Vector3();
  private readonly velocity = new Vector3();

  /** `density` < 1 rozrzedza dym (preset niski); `tier` null = źródło nie dymi. */
  update(sprites: EffectSprites, tier: SmokeTier | null, pos: Vector3, dtS: number, density = 1): void {
    if (tier === null) {
      this.debtS = 0;
      this.hasLast = false;
      return;
    }
    const interval = tier.intervalS / density;
    const moving = this.hasLast && dtS > 0 && this.last.distanceTo(pos) < TELEPORT_M;
    this.velocity.set(0, 0, 0);
    if (moving) this.velocity.subVectors(pos, this.last).divideScalar(dtS);
    this.debtS += dtS;
    while (this.debtS >= interval) {
      this.debtS -= interval; // tyle sekund temu powinien był powstać ten kłąb
      this.at.copy(pos);
      if (moving) this.at.lerp(this.last, Math.min(1, this.debtS / dtS));
      emitPuff(sprites, this.at, tier.profile, this.velocity);
    }
    this.last.copy(pos);
    this.hasLast = true;
  }
}
