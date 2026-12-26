import { Vector3 } from 'three';
import { MS_TO_KMH } from '../constants';
import { volleyIntervalS } from '../combat/fire';
import type { PlaneState } from '../physics/state';
import type { Armament, PlaneConfig, WeaponGroup } from '../planes/loader';
import { getForward } from '../math/frame';
import { nearestToroidalImage } from '../world/arena';
import type { BotDifficulty } from './difficulty';
import { angleBetweenRad } from './geometry';
import type { LeadSolution } from './lead';
import { Sighting } from './sighting';

// Atak asa na cel, który się broni (docs/bot-as-v2.md, A3): wyprzedzenie z oporem pocisku i zakrętem celu,
// prowadzenie nosa przed punktem celowania, strome nurkowanie i wybór celu.

/** Stała czasowa pomiaru przyspieszenia celu i ruchu punktu celowania [s]. */
const MEASURE_TAU_S = 0.15;
/** Przybliżenia czasu lotu pocisku; po czterech błąd jest poniżej milisekundy. */
const FLIGHT_TIME_STEPS = 4;
/** Prowadzenie nosa gaśnie między tymi kątami do celu [rad]: daleko od celu as i tak ciągnie na granicy. */
const NOSE_LEAD_FULL_RAD = 0.6;
const NOSE_LEAD_ZERO_RAD = 1.1;
const NOSE_LEAD_MAX_RAD = 0.9;
/** Człon całkujący: nos bliżej punktu celowania niż to [rad] przez stałą czasową dociąga resztę odchyłki, najwyżej o tyle
 *  [rad]. Bez niego przy oddawaniu drążka w nurkowaniu wisiał 1–2° nad celem i żaden pocisk nie trafiał. */
const TRIM_WITHIN_RAD = 0.08;
const TRIM_TAU_S = 1;
const TRIM_MAX_RAD = 0.06;
const TRIM_FADE_S = 0.5;
/** Dociąganie działa bliżej niż to [m], zaczyna się przy pierwszym kącie do punktu celowania i jest pełne przy drugim
 *  [rad]; dalej niż trzeci nos i tak ciągnie na granicy, a cel nosa nie wychodzi poza czwarty. */
const PULL_RANGE_M = 700;
const PULL_FROM_RAD = 0.15;
const PULL_FULL_RAD = 0.3;
const PULL_UNTIL_RAD = 1.6;
const PULL_MAX_RAD = 1.7;

/** Dochodzenie do ogona: nadwyżka odległości ma zniknąć w tym czasie [s]. Szybsze zbliżanie zmniejsza gaz do pierwszej
 *  wartości, a przekroczone o drugą [m/s] zdejmuje go całkiem. */
const CHASE_CLOSE_S = 3;
const CHASE_MAX_THROTTLE = 0.5;
const CHASE_CUT_MS = 10;
/** Przejście za ogonem: o tyle na zewnątrz zakrętu celu i w górę (składowe względem kierunku na cel). */
const PASS_OUTSIDE = 0.6;
const PASS_UP = 0.2;

/** Strome nurkowanie tylko do tej części Vne; przy drugiej as wyrównuje, choć cel ucieka niżej. */
const DIVE_FREE_VNE_FRAC = 0.87;
const DIVE_STOP_VNE_FRAC = 0.97;

/** Koszt celu [m]: sama odległość plus tyle za każdy radian od nosa. */
const OFF_NOSE_COST_M = 150;
/** Cel bez uszkodzeń kosztuje więcej o tyle niż prawie strącony [m]. */
const HEALTH_COST_M = 250;
/** Cel, który celuje w asa, jest o tyle „bliższy” [m], gdy ma nos w stożku [rad]. */
const AIMS_AT_ME_BONUS_M = 200;
const AIMS_AT_ME_RAD = 0.6;
/** Po czasie trzymania nowy cel musi być wyraźnie lepszy [m]. */
const SWITCH_MARGIN_M = 100;

/** Tory krzyżują się: bliżej niż tyle [m], zbliżanie szybsze niż tyle [m/s], przewidywane minięcie ciaśniejsze niż tyle [m]. */
const CROSSING_RANGE_M = 130;
const CROSSING_CLOSURE_MS = 25;
const CROSSING_MISS_M = 30;
const CROSSING_AWAY = 0.6;

const scratchPath = new Vector3();
const scratchShot = new Vector3();
const scratchChange = new Vector3();
const scratchPos = new Vector3();
const scratchFwd = new Vector3();
const scratchSelfFwd = new Vector3();
const scratchAxis = new Vector3();
const scratchVelocity = new Vector3();

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Zapas amunicji jednej grupy broni (`GroupFireControl` pasuje wprost). */
export interface GroupAmmo {
  ammoRemaining: number;
}

/**
 * Grupa, pod którą as liczy wyprzedzenie: zadająca najwięcej obrażeń na sekundę spośród tych z nabojami. Działko leci
 * wolniej niż kaem, więc przy wyprzedzeniu dla kaemów pociski 20 mm przechodziły za skręcającym celem.
 */
export function mainGun(armament: Armament, ammo?: readonly GroupAmmo[]): WeaponGroup | null {
  let best: WeaponGroup | null = null;
  let bestDps = 0;
  armament.groups.forEach((g, i) => {
    if (ammo && (ammo[i]?.ammoRemaining ?? 0) <= 0) return;
    const dps = (g.damagePerHit * g.muzzles.length) / volleyIntervalS(g);
    if (dps > bestDps) {
      bestDps = dps;
      best = g;
    }
  });
  return best;
}

/** Celowanie asa; pamięta ruch celu między decyzjami, więc jeden obiekt na bota. */
export class AttackAim {
  private target: PlaneState | null = null;
  private readonly lastVelocity = new Vector3();
  private readonly targetAccel = new Vector3();
  private readonly lastAim = new Vector3();
  /** Prędkość kątowa punktu celowania [rad/s], jako wektor prostopadły do kierunku. */
  private readonly aimRate = new Vector3();
  /** Zebrana poprawka na stałą odchyłkę nosa. */
  private readonly trim = new Vector3();

  reset(): void {
    this.target = null;
  }

  /**
   * Wyprzedzenie dla broni `gun` z oporem pocisku, opadem (`gravityMs2`) i przyspieszeniem celu. `targetPos` to
   * najbliższy obraz torusa. Wynik ma to samo znaczenie co w `solveLead`.
   */
  solve(
    self: PlaneState,
    target: PlaneState,
    targetPos: Vector3,
    gun: WeaponGroup,
    gravityMs2: number,
    dtS: number,
    out: LeadSolution,
  ): LeadSolution {
    const known = this.target === target;
    const blend = -Math.expm1(-dtS / MEASURE_TAU_S);
    if (known) {
      scratchChange.subVectors(target.velocity, this.lastVelocity).divideScalar(dtS);
      this.targetAccel.lerp(scratchChange, blend);
    } else {
      this.target = target;
      this.targetAccel.set(0, 0, 0);
      this.aimRate.set(0, 0, 0);
      this.trim.set(0, 0, 0);
    }
    this.lastVelocity.copy(target.velocity);

    let flightS = Math.min(targetPos.distanceTo(self.position) / gun.muzzleVelocityMs, gun.bulletLifetimeS);
    for (let i = 0; i < FLIGHT_TIME_STEPS; i++) {
      scratchPath
        .copy(targetPos)
        .addScaledVector(target.velocity, flightS)
        .addScaledVector(this.targetAccel, 0.5 * flightS * flightS)
        .sub(self.position);
      scratchPath.y += 0.5 * gravityMs2 * flightS * flightS;
      // opór hamuje całą prędkość pocisku, także odziedziczoną po samolocie: drogę D przebywa on w czasie
      // (e^{kD}−1)/(k·v₀), czyli `slow` razy dłużej niż bez oporu
      const drag = gun.bulletDragK * scratchPath.length();
      const slow = drag > 1e-6 ? Math.expm1(drag) / drag : 1;
      scratchShot.copy(scratchPath).addScaledVector(self.velocity, -flightS / slow);
      // dalej niż pocisk doleci rachunek by się rozbiegał: opór rośnie wykładniczo z drogą
      flightS = Math.min((scratchShot.length() / gun.muzzleVelocityMs) * slow, gun.bulletLifetimeS);
    }
    out.timeToInterceptS = flightS < gun.bulletLifetimeS ? flightS : -1;
    out.aimPoint.copy(self.position).add(scratchPath);
    out.aimDir.copy(scratchShot).normalize();

    if (known) {
      scratchChange.subVectors(out.aimDir, this.lastAim).divideScalar(dtS);
      this.aimRate.lerp(scratchChange, blend);
    }
    this.lastAim.copy(out.aimDir);
    return out;
  }

  /** Cel nosa tuż za ogonem celu, po zewnętrznej stronie jego zakrętu: as przepuszcza go zamiast taranować. */
  passBehind(self: PlaneState, targetPos: Vector3, aim: Vector3): void {
    aim.subVectors(targetPos, self.position).normalize();
    aim.addScaledVector(scratchChange.copy(this.targetAccel).normalize(), -PASS_OUTSIDE);
    aim.y += PASS_UP;
    aim.normalize();
  }

  /**
   * Przesuwa cel nosa `aim` o tyle, ile punkt celowania przebędzie w `leadS`. Instruktor ciągnie proporcjonalnie do
   * błędu, więc bez tego w każdym zakręcie nos zostawał 6–19° za celem. Gracz robi to samo kursorem.
   */
  leadNose(aim: Vector3, forward: Vector3, leadS: number, dtS: number): void {
    const offRad = angleBetweenRad(forward, aim);
    if (offRad < TRIM_WITHIN_RAD) {
      scratchChange.subVectors(aim, forward);
      this.trim.addScaledVector(scratchChange, dtS / TRIM_TAU_S).clampLength(0, TRIM_MAX_RAD);
    } else {
      this.trim.multiplyScalar(Math.exp(-dtS / TRIM_FADE_S));
    }
    const fade = clamp((NOSE_LEAD_ZERO_RAD - offRad) / (NOSE_LEAD_ZERO_RAD - NOSE_LEAD_FULL_RAD), 0, 1);
    scratchChange.copy(this.aimRate).multiplyScalar(leadS * fade).clampLength(0, NOSE_LEAD_MAX_RAD);
    aim.add(scratchChange).add(this.trim).normalize();
  }

  /**
   * Dociąganie: odsuwa cel nosa do `gain` razy dalej od nosa. Instruktor ciągnie proporcjonalnie do błędu, więc w kole as
   * wisiał 20–40° za celem przy 3 G, choć skrzydło dawało 4,5, i walki kończyły się remisem.
   */
  pullThrough(aim: Vector3, forward: Vector3, rangeM: number, gain: number): void {
    // pierwsza decyzja na nowy cel: ruch jeszcze niezmierzony, nie wiadomo, czy w ogóle skręca
    if (gain <= 0 || rangeM >= PULL_RANGE_M || this.targetAccel.lengthSq() === 0) return;
    const offRad = angleBetweenRad(forward, aim);
    if (offRad <= PULL_FROM_RAD || offRad >= PULL_UNTIL_RAD) return;
    scratchAxis.crossVectors(forward, aim).normalize();
    const share = clamp((offRad - PULL_FROM_RAD) / (PULL_FULL_RAD - PULL_FROM_RAD), 0, 1);
    aim.copy(forward).applyAxisAngle(scratchAxis, Math.min(PULL_MAX_RAD, offRad * (1 + (gain - 1) * share)));
  }
}

/**
 * Tory asa i celu zaraz się przetną: as przestaje ciągnąć i odchyla nos (`aim`) od przewidywanego punktu minięcia. W ciasnym
 * kole oba samoloty ciągną ku sobie i żaden sam nie zauważa, że tor się zamyka. Zwraca false, gdy nic nie grozi.
 */
export function avoidCrossing(
  self: PlaneState,
  target: PlaneState,
  targetPos: Vector3,
  closureMs: number,
  forward: Vector3,
  aim: Vector3,
): boolean {
  scratchPos.subVectors(targetPos, self.position);
  if (scratchPos.length() >= CROSSING_RANGE_M || closureMs <= CROSSING_CLOSURE_MS) return false;
  scratchVelocity.subVectors(target.velocity, self.velocity);
  const closestS = -scratchPos.dot(scratchVelocity) / Math.max(scratchVelocity.lengthSq(), 1);
  const missM = scratchPos.addScaledVector(scratchVelocity, closestS).length();
  if (missM >= CROSSING_MISS_M) return false;
  // zderzenie dokładnie na wprost: rozdziela wysokość, a przy równej położenie, tak samo widziane przez oba samoloty
  if (missM < 1) {
    const aboveM = self.position.y - targetPos.y;
    scratchPos.set(0, (aboveM !== 0 ? aboveM > 0 : self.position.x > targetPos.x) ? -1 : 1, 0);
  }
  aim.copy(forward).addScaledVector(scratchPos.normalize(), -CROSSING_AWAY).normalize();
  return true;
}

/** Największy gaz przy dochodzeniu celu od tyłu: zbliżanie ma zgasnąć na `keepM`, inaczej as taranuje cel. */
export function chaseThrottle(rangeM: number, closureMs: number, keepM: number): number {
  const excessMs = closureMs - Math.max(0, rangeM - keepM) / CHASE_CLOSE_S;
  return excessMs <= 0 ? 1 : CHASE_MAX_THROTTLE * clamp(1 - excessMs / CHASE_CUT_MS, 0, 1);
}

/** Najstromsze nurkowanie za celem [rad]: `attackRad`, a blisko Vne coraz płytsze, aż do lotu poziomego. */
export function attackDiveLimitRad(plane: PlaneConfig, iasMs: number, attackRad: number): number {
  const vneFrac = (iasMs * MS_TO_KMH) / plane.vneKmh;
  return attackRad * clamp((DIVE_STOP_VNE_FRAC - vneFrac) / (DIVE_STOP_VNE_FRAC - DIVE_FREE_VNE_FRAC), 0, 1);
}

/** Wybór celu asa: odległość, kąt od nosa, uszkodzenia i to, czy wróg w niego celuje; wybrany cel trzyma `targetHoldS`. */
export class TargetPicker {
  private current: PlaneState | null = null;
  private heldS = 0;
  private readonly sighting: Sighting;

  constructor(private readonly difficulty: BotDifficulty) {
    this.sighting = new Sighting(difficulty);
  }

  /** Czy bot już wie o tym wrogu: ma go w zasięgu wzroku od `noticeDelayS`. */
  hasNoticed(enemy: PlaneState): boolean {
    return this.sighting.hasNoticed(enemy);
  }

  /** Cel z ostatniej decyzji, dopóki żyje. */
  get target(): PlaneState | null {
    return this.current?.life === 'alive' ? this.current : null;
  }

  reset(): void {
    this.current = null;
    this.sighting.reset();
  }

  /** `healthFracs` = część wytrzymałości, jaka została kolejnym wrogom (0..1). Dalsi niż `maxRangeM` są niewidoczni. */
  pick(
    self: PlaneState,
    enemies: readonly PlaneState[],
    healthFracs: readonly number[],
    maxRangeM: number,
    dtS: number,
  ): PlaneState | null {
    this.heldS += dtS;
    this.sighting.update(self, enemies, maxRangeM, dtS);
    getForward(self.orientation, scratchSelfFwd);
    let best: PlaneState | null = null;
    let bestCost = Infinity;
    let currentCost = Infinity;
    enemies.forEach((enemy, i) => {
      if (enemy.life !== 'alive' || !this.hasNoticed(enemy)) return;
      const cost = this.cost(self, enemy, healthFracs[i] ?? 1, maxRangeM);
      if (enemy === this.current) currentCost = cost;
      if (cost < bestCost) {
        bestCost = cost;
        best = enemy;
      }
    });
    const keeps =
      currentCost < Infinity && (this.heldS < this.difficulty.targetHoldS || currentCost <= bestCost + SWITCH_MARGIN_M);
    if (!keeps && best !== this.current) {
      this.current = best;
      this.heldS = 0;
    }
    return this.current;
  }

  private cost(self: PlaneState, enemy: PlaneState, healthFrac: number, maxRangeM: number): number {
    const los = nearestToroidalImage(enemy.position, self.position, scratchPos).sub(self.position);
    const rangeM = los.length();
    if (rangeM > maxRangeM) return Infinity;
    // wróg poza zasięgiem podjęcia walki nie wygrywa z bliższym, nawet uszkodzony i na wprost
    const farM = rangeM > this.difficulty.detectRangeM ? maxRangeM : 0;
    const noseOffMeRad = Math.PI - angleBetweenRad(getForward(enemy.orientation, scratchFwd), los);
    return (
      rangeM +
      farM +
      OFF_NOSE_COST_M * angleBetweenRad(scratchSelfFwd, los) +
      HEALTH_COST_M * healthFrac -
      (noseOffMeRad < AIMS_AT_ME_RAD ? AIMS_AT_ME_BONUS_M : 0)
    );
  }
}
