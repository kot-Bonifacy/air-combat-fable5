import { Quaternion, Vector3 } from 'three';
import { GRAVITY_MS2 } from '../constants';
import { getForward, getRight, getUp } from '../math/frame';
import { airDensityKgM3, dynamicPressurePa } from '../physics/atmosphere';
import { maxRollRateRadS, maxYawRateRadS, nAvailG } from '../physics/envelope';
import { nDemandForPitchRate } from '../physics/plane-step';
import type { PlaneState } from '../physics/state';
import type { InstructorConfig, PlaneConfig } from '../planes/loader';

// Instruktor mouse-aim (fizyka-lotu.md rozdz. 7, wzorzec War Thunder):
// gracz wskazuje punkt na sferze wokół samolotu, instruktor zamienia błąd
// kątowy nos→cel na żądania {n, rollRate, yawRate} strategią bank-and-pull.
// Regulator P z nasyceniem — rates są kinematyczne, więc oscylacje typowe
// dla PID nad fizyką momentową nie występują. Boty (przyszłe fazy) używają
// dokładnie tego interfejsu — nie umieją złamać koperty.

const DEG_TO_RAD = Math.PI / 180;

/**
 * Krzywa wykładnicza reakcji celownika myszy: mnożnik wzmocnienia ciągnięcia
 * rosnący z |błąd kątowy| (= oddalenie kursora od nosa). Przy małym błędzie ≈1
 * (delikatny ruch myszy jak dawniej — nachylenie w zerze = 1, precyzyjne
 * celowanie bez zmian), przy |błąd| ≥ refRad ustala się na (1 + expo): duże
 * oddalenie kursora = mocniejsza zmiana kierunku lotu. expo = 0 wyłącza (czysta
 * liniowość). Stosowane TYLKO do pitch (pull) — roll/yaw i tak saturują do
 * fizycznego limitu, a boost rollError psułby precyzyjne korekty w bok
 * (atan2 daje duży kąt przechylenia nawet przy małym oddaleniu kursora w bok).
 */
function expoPullGainFactor(errRad: number, expo: number, refRad: number): number {
  if (expo <= 0 || refRad <= 0) return 1;
  return 1 + expo * Math.min(1, Math.abs(errRad) / refRad);
}

/**
 * Martwa strefa rolla przy nosie: gdy cel jest bliżej nosa niż `deadzoneRad`,
 * komenda przechylenia jest wygaszona do 0. Tuż przy nosie `atan2(bok, pion)`
 * jest źle uwarunkowane (pion≈0 → kierunek przechylenia "przeskakuje" przy
 * mikro-błędzie bocznym), więc regulator P PRZESTEROWUJE: drobne drgnięcie
 * kursora (1-2 px), szum sensora albo korekta reconcile wywołuje gwałtowny
 * zamach skrzydłami w locie po prostej (zgłoszenie usera 2026-06-27 — najmocniej
 * widoczne na Bf 109, bo rolluje 15-35% szybciej, choć model jest symetryczny).
 * Powyżej deadzone wygładzone (smoothstep) narastanie do pełni przy 2× deadzone —
 * tłumi tylko mikro-szum, NIE celowanie (kursor >2× deadzone od nosa = pełny
 * autorytet rolla). `deadzoneRad ≤ 0` wyłącza (zachowanie jak dawniej).
 */
function rollDeadzoneGate(thetaRad: number, deadzoneRad: number): number {
  if (deadzoneRad <= 0) return 1;
  if (thetaRad <= deadzoneRad) return 0;
  if (thetaRad >= 2 * deadzoneRad) return 1;
  const t = (thetaRad - deadzoneRad) / deadzoneRad;
  return t * t * (3 - 2 * t);
}

/**
 * Maksymalny clRatio (n_demand / n_avail), do którego instruktor dawkuje G przy
 * wzmocnieniu wykładniczym. Poniżej przeciągnięcia (1.0); Spitfire lekko tu drży (próg drgań 0,8, v3 L4),
 * więc daleki kursor ciągnie aż do granicy koperty — mocniej, gdy jest zapas
 * prędkości/G — ale samolot nie departuje przy płynnym śledzeniu (fizyka-lotu.md
 * rozdz. 7; por. „pilot dawkuje G wg HUD clRatio 0.85" w testach manewrów).
 */
const INSTRUCTOR_MAX_CLRATIO = 0.85;

/** Żądania pilota PRZED kopertą — wspólne wyjście instruktora i klawiatury. */
export interface PilotDemands {
  /** Żądane przeciążenie [G]. */
  nDemandG: number;
  /** Żądany roll rate [rad/s], + w prawo. */
  rollRateRadS: number;
  /** Żądany yaw rate [rad/s], + nos w prawo. */
  yawRateRadS: number;
}

export function createPilotDemands(): PilotDemands {
  return { nDemandG: 1, rollRateRadS: 0, yawRateRadS: 0 };
}

/** Stan filtrów instruktora do zapisu i przywrócenia (historia predyktora klienta). */
export interface InstructorState {
  pullG: number;
  rollRateRadS: number;
  yawRateRadS: number;
}

export function createInstructorState(): InstructorState {
  return { pullG: 0, rollRateRadS: 0, yawRateRadS: 0 };
}

/** Nos bliżej horyzontu niż pierwszy kąt: „kurs” dobrze określony; powyżej drugiego obowiązuje strategia daleka. */
const NEAR_NOSE_PITCH_FULL_RAD = 30 * DEG_TO_RAD;
const NEAR_NOSE_PITCH_ZERO_RAD = 45 * DEG_TO_RAD;
/** Zanik strategii bliskiej przy przejściu na plecy (up.y): pełna w normalnym locie, zero w odwróconym. */
const NEAR_UP_Y_ZERO = -0.1;
const NEAR_UP_Y_FULL = 0.15;
/** Obrót dłuższy niż to [s] (pełny efekt przy dwukrotności) oznacza sztywne lotki: ciągnięcie w trakcie beczki. */
const SLOW_ROLL_START_S = 1.5;
/** Błąd przechylenia, od którego trwająca beczka nie zmienia kierunku. */
const ROLL_REVERSAL_RAD = 140 * DEG_TO_RAD;
/** Część tempa beczki, na którą liczymy przy wyprowadzaniu z przechyłu (zapas na filtr i zakręt nośną). */
const ROLL_OUT_MARGIN = 0.52;
/**
 * Martwa strefa rolla w strategii bliskiej, jako część `aimRollDeadzoneDeg`. Przechył jest tu proporcjonalny do
 * błędu, więc nie ma osobliwości przy nosie; pełna strefa zostawiałaby ostatnie pół stopnia samemu sterowi kierunku.
 */
const NEAR_DEADZONE_FRAC = 0.5;
/** Najmniejszy cos(przechyłu) w bilansie nośnej: ogranicza żądanie G w bardzo głębokim przechyle. */
const MIN_BANK_COS = 0.5;

function smoothstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

const scratchTargetBody = new Vector3();
const scratchInvQ = new Quaternion();
const scratchFwd = new Vector3();
const scratchUp = new Vector3();
const scratchRight = new Vector3();

export class Instructor {
  /** Wygładzane (filtr 1. rzędu) żądania surowe — stan między tickami. */
  private smoothedPullG = 0;
  private smoothedRollRateRadS = 0;
  private smoothedYawRateRadS = 0;
  /** Wynik `updateNear` z bieżącego ticku; nie przechodzi między tickami. */
  private nearRollRadS = 0;
  private nearPullG = 0;

  /**
   * `nearStrategyFrac` 0..1: udział strategii bliskiej. Gracz ma zawsze 1; słabsze boty mają mniej, przez co
   * kołyszą się wokół celu jak niewprawny pilot (poziom trudności, `BotDifficulty.steadyAimFrac`).
   */
  constructor(private readonly nearStrategyFrac = 1) {}

  reset(): void {
    this.smoothedPullG = 0;
    this.smoothedRollRateRadS = 0;
    this.smoothedYawRateRadS = 0;
  }

  saveState(out: InstructorState): void {
    out.pullG = this.smoothedPullG;
    out.rollRateRadS = this.smoothedRollRateRadS;
    out.yawRateRadS = this.smoothedYawRateRadS;
  }

  restoreState(from: InstructorState): void {
    this.smoothedPullG = from.pullG;
    this.smoothedRollRateRadS = from.rollRateRadS;
    this.smoothedYawRateRadS = from.yawRateRadS;
  }

  /**
   * Jeden tick regulatora: kierunek na cel (world, znormalizowany) → żądania.
   * Wynik zapisywany do `out`.
   */
  update(
    state: PlaneState,
    plane: PlaneConfig,
    targetDirWorld: Vector3,
    dtS: number,
    out: PilotDemands,
  ): PilotDemands {
    const cfg = plane.instructor;
    scratchInvQ.copy(state.orientation).invert();
    scratchTargetBody.copy(targetDirWorld).applyQuaternion(scratchInvQ).normalize();

    // rozkład błędu w body frame: +Z nos, +Y góra, +X LEWE skrzydło
    const lateral = -scratchTargetBody.x; // prawo dodatnie
    const vertical = scratchTargetBody.y;
    const thetaTotalRad = Math.acos(Math.min(1, Math.max(-1, scratchTargetBody.z)));

    const maxRoll = maxRollRateRadS(state.iasMs, plane);
    const pushoverConeRad = cfg.pushoverConeDeg * DEG_TO_RAD;
    let rollErrorRad: number;
    let pullErrorRad: number;
    if (
      thetaTotalRad < pushoverConeRad &&
      vertical < 0 &&
      Math.abs(lateral) < Math.abs(vertical)
    ) {
      // cel tuż pod nosem, błąd głównie pionowy: pchnięcie zamiast beczki o 180°
      rollErrorRad = 0;
      pullErrorRad = Math.atan2(vertical, scratchTargetBody.z);
    } else {
      // bank-and-pull: przechyl tak, by cel znalazł się nad nosem, i ciągnij;
      // ciągnięcie pełne poniżej bankThreshold, wygaszone liniowo do zera
      // przy 2×bankThreshold — "najpierw roll, potem pull"
      // przy θ→0 atan2(lateral, vertical) degeneruje się (szum ±90°) —
      // waga min(1, θ/stożek) wygasza roll proporcjonalnie do całego błędu
      const rollRelevance = Math.min(1, thetaTotalRad / Math.max(pushoverConeRad, 1e-6));
      const deadzoneGate = rollDeadzoneGate(thetaTotalRad, cfg.aimRollDeadzoneDeg * DEG_TO_RAD);
      let rollToTargetRad = Math.atan2(lateral, vertical);
      // cel prawie dokładnie pod brzuchem: znak ±180° zmieniałby się od drobiazgu i samolot kołysałby się na
      // plecach zamiast się obrócić, więc trwająca beczka idzie dalej w tę samą stronę
      if (
        Math.abs(rollToTargetRad) > ROLL_REVERSAL_RAD &&
        rollToTargetRad * this.smoothedRollRateRadS < 0
      ) {
        rollToTargetRad -= 2 * Math.PI * Math.sign(rollToTargetRad);
      }
      rollErrorRad = rollToTargetRad * rollRelevance * deadzoneGate;
      const thrRad = cfg.bankThresholdDeg * DEG_TO_RAD;
      const pullScale = Math.min(1, Math.max(0, (2 * thrRad - Math.abs(rollErrorRad)) / thrRad));
      // sztywne lotki: obrót trwałby sekundy, więc ciągniemy już w jego trakcie, tą częścią nośnej, która
      // działa w stronę celu (bez tego Zero w nurkowaniu czekało 10 s przy 0,5 G)
      const rollS = Math.abs(rollErrorRad) / Math.max(maxRoll, 1e-3);
      const slowRoll = smoothstep01((rollS - SLOW_ROLL_START_S) / SLOW_ROLL_START_S);
      const pullWhileRolling = slowRoll * Math.max(0, Math.cos(rollErrorRad));
      pullErrorRad = thetaTotalRad * Math.max(pullScale, pullWhileRolling);
    }

    // n proporcjonalne do błędu w płaszczyźnie (rozdz. 7: aggressiveness w G/rad);
    // krzywa wykładnicza wzmacnia ciągnięcie przy dużym oddaleniu kursora (małe
    // ruchy bez zmian); nasycenie robi koperta (n_avail / nMaxG) w pilotStep
    const expoRefRad = cfg.aimExpoRefDeg * DEG_TO_RAD;
    let rawPullG =
      cfg.aggressivenessPitch *
      pullErrorRad *
      expoPullGainFactor(pullErrorRad, cfg.aimExpo, expoRefRad);
    // beczka ma bezwładność: samolot obróci się jeszcze o tyle, zanim lotki go zatrzymają. Bez tego
    // wyprzedzenia regulator hamuje za późno i nos przestrzeliwuje cel
    const rollCoastRad = state.rollResponseRadS * (plane.rollResponseTauS + cfg.smoothingTauS);
    let rawRollUnclamped = cfg.aggressivenessRoll * (rollErrorRad - rollCoastRad);

    // cel blisko nosa: skoordynowany zakręt zamiast „przechyl tak, by cel był nad nosem”
    const near = this.nearStrategyFrac * this.nearWeight(state, cfg, thetaTotalRad);
    if (near > 0) {
      this.updateNear(state, plane, targetDirWorld, maxRoll, rollCoastRad);
      rawRollUnclamped += (this.nearRollRadS - rawRollUnclamped) * near;
      rawPullG += (this.nearPullG - rawPullG) * near;
    }
    const rawRoll = Math.min(maxRoll, Math.max(-maxRoll, rawRollUnclamped));
    const maxYaw = maxYawRateRadS(state, plane);
    const yawErrorRad = Math.atan2(lateral, Math.max(scratchTargetBody.z, 0));
    const yawGain = cfg.yawGain + (cfg.aimNearYawGain - cfg.yawGain) * near;
    const rawYaw = Math.min(maxYaw, Math.max(-maxYaw, yawGain * yawErrorRad));

    // filtr 1. rzędu — tłumi szarpnięcia myszy zanim trafią w kinematykę
    const blend = -Math.expm1(-dtS / cfg.smoothingTauS);
    this.smoothedRollRateRadS += (rawRoll - this.smoothedRollRateRadS) * blend;
    this.smoothedPullG += (rawPullG - this.smoothedPullG) * blend;
    this.smoothedYawRateRadS += (rawYaw - this.smoothedYawRateRadS) * blend;

    out.rollRateRadS = this.smoothedRollRateRadS;
    out.yawRateRadS = this.smoothedYawRateRadS;
    // baza n: lot po prostej (nośna równoważy grawitację ⊥ do toru) + ciągnięcie
    out.nDemandG = nDemandForPitchRate(state, 0) + this.smoothedPullG;
    // Krzywa wykładnicza może zażądać więcej G, niż daje skrzydło przy małej
    // prędkości (wolny szczyt pętli) → samolot by przeciągnął. Klampujemy więc
    // wzmocnione ciągnięcie do bezpiecznego pułapu koperty (nAvail liczone tym
    // samym wzorem co w pilotStep) — daleki kursor ciągnie do granicy, ale nie
    // poza nią. Tylko gdy expo aktywne i ciągniemy (push/baza/expo=0 bez zmian).
    if (cfg.aimExpo > 0 && this.smoothedPullG > 0) {
      const qPa = dynamicPressurePa(airDensityKgM3(state.position.y), state.velocity.length());
      const stallSafeMaxG = INSTRUCTOR_MAX_CLRATIO * nAvailG(qPa, plane);
      if (out.nDemandG > stallSafeMaxG) out.nDemandG = stallSafeMaxG;
    }
    return out;
  }

  /** Udział strategii bliskiej 0..1: mały błąd, nos niedaleko horyzontu, samolot nie na plecach. */
  private nearWeight(state: PlaneState, cfg: InstructorConfig, thetaRad: number): number {
    const nearRad = cfg.aimNearDeg * DEG_TO_RAD;
    const farRad = cfg.aimFarDeg * DEG_TO_RAD;
    if (thetaRad >= farRad) return 0;
    getForward(state.orientation, scratchFwd);
    getUp(state.orientation, scratchUp);
    const byError = 1 - smoothstep01((thetaRad - nearRad) / Math.max(farRad - nearRad, 1e-6));
    const nosePitchRad = Math.abs(Math.asin(Math.min(1, Math.max(-1, scratchFwd.y))));
    const byPitch =
      1 -
      smoothstep01(
        (nosePitchRad - NEAR_NOSE_PITCH_FULL_RAD) / (NEAR_NOSE_PITCH_ZERO_RAD - NEAR_NOSE_PITCH_FULL_RAD),
      );
    const byUp = smoothstep01((scratchUp.y - NEAR_UP_Y_ZERO) / (NEAR_UP_Y_FULL - NEAR_UP_Y_ZERO));
    return byError * byPitch * byUp;
  }

  /**
   * Strategia bliska (fizyka v3, U4): błąd rozkładamy na kurs i wzniesienie. Kurs zamyka skoordynowany
   * zakręt o przechyle φ = atan(V·ψ̇/g), wzniesienie nośna. Korzysta z `scratchFwd` i `scratchUp`
   * wypełnionych w `nearWeight`.
   */
  private updateNear(
    state: PlaneState,
    plane: PlaneConfig,
    targetDirWorld: Vector3,
    maxRollRadS: number,
    rollCoastRad: number,
  ): void {
    const cfg = plane.instructor;
    const speedMs = Math.max(state.velocity.length(), 1);
    const speedPerG = speedMs / GRAVITY_MS2; // [G·s/rad]: przeciążenie na jednostkę tempa obrotu toru

    // błąd kursu ze znakiem (prawo dodatnie); kurs rośnie w lewo, bo +X to lewe skrzydło
    const headingErr = Math.atan2(
      scratchFwd.x * targetDirWorld.z - scratchFwd.z * targetDirWorld.x,
      scratchFwd.x * targetDirWorld.x + scratchFwd.z * targetDirWorld.z,
    );
    const pitchErr =
      Math.asin(Math.min(1, Math.max(-1, targetDirWorld.y))) -
      Math.asin(Math.min(1, Math.max(-1, scratchFwd.y)));

    const gate = rollDeadzoneGate(
      Math.abs(headingErr),
      NEAR_DEADZONE_FRAC * cfg.aimRollDeadzoneDeg * DEG_TO_RAD,
    );
    const coordinatedRad = Math.atan((speedPerG * Math.abs(headingErr)) / cfg.aimResponseTauS);
    const bankRad = Math.atan2(-getRight(state.orientation, scratchRight).y, scratchUp.y);
    // przechył, z którego lotki zdążą wrócić do poziomu, zanim nos minie cel:
    // kurs zebrany podczas wyrównywania z tempem p to ∫ g·tanφ/(V·p) dφ = −(g/(V·p))·ln cosφ,
    // a do tego kurs zebrany, zanim samolot w ogóle zacznie się prostować (bezwładność beczki)
    const turnRateRadS = ((scratchUp.y + state.pullResponseG) * Math.sin(bankRad)) / speedPerG;
    const rollLagS = plane.rollResponseTauS + cfg.smoothingTauS;
    const rollOutErrRad = Math.max(
      0,
      Math.abs(headingErr) - Math.max(0, turnRateRadS * Math.sign(headingErr)) * rollLagS,
    );
    const rollOutRad = Math.acos(Math.exp(-speedPerG * maxRollRadS * ROLL_OUT_MARGIN * rollOutErrRad));
    const bankTargetRad = Math.sign(headingErr) * gate * Math.min(coordinatedRad, rollOutRad);
    this.nearRollRadS = cfg.aggressivenessRoll * (bankTargetRad - bankRad - rollCoastRad);

    // nośna: utrzymanie toru w przechyle plus domknięcie błędu wzniesienia
    const gainPerRad = Math.min(
      speedPerG / cfg.aimResponseTauS,
      cfg.aggressivenessPitch * cfg.aimPullGainMaxFactor,
    );
    const bankCos = Math.max(MIN_BANK_COS, Math.cos(bankRad));
    this.nearPullG = 1 / bankCos - bankCos + (gainPerRad * pitchErr) / bankCos;
  }
}
