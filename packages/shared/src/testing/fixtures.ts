import { BF109_E, loadPlaneConfig, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { withLoadouts } from '../planes/plane-type';

/** Ten sam samolot bez bezwładności sterów (v3 L4): pełna odpowiedź w pierwszym ticku, do testów jednego kroku. */
export function withoutInertia(plane: PlaneConfig): PlaneConfig {
  return { ...plane, pitchResponseTauS: 0, rollResponseTauS: 0 };
}

/** Ten sam samolot z wtryskiem (v3 L6): ujemne G w beczce nie gasi silnika, więc pomiar widzi sam płatowiec. */
export function withInjection(plane: PlaneConfig): PlaneConfig {
  return { ...plane, carburettor: undefined };
}

/**
 * Spitfire z drugim uzbrojeniem, [podstawowe, działka]: 4× .303 i 2× 20 mm, o 60 kg cięższy. W grze żaden samolot nie ma jeszcze
 * wariantu, więc miejsce na niego sprawdzają testy.
 */
export function spitfireVariants(): readonly PlaneConfig[] {
  const rifles = SPITFIRE_MK2.armament.groups[0]!;
  const cannon = { ...BF109_E.armament.groups[1]!, name: 'Hispano' };
  const loadout = {
    name: '4× .303 i 2× 20 mm',
    armament: { groups: [{ ...rifles, muzzles: rifles.muzzles.filter((_, i) => i % 2 === 0) }, cannon] },
    massKg: SPITFIRE_MK2.massKg + 60,
  };
  return withLoadouts(loadPlaneConfig({ ...SPITFIRE_MK2, loadouts: [loadout] }));
}

/**
 * Samolot testowy o okrągłych liczbach — do testów jednostkowych sił,
 * gdzie asercje liczone są ręcznie. NIE jest to konfiguracja gameplayowa
 * (te żyją w planes/*.json).
 */
export function createTestPlane(overrides: Partial<PlaneConfig> = {}): PlaneConfig {
  return {
    name: 'Testowy',
    massKg: 2000,
    wingAreaM2: 20,
    aspectRatio: 6,
    oswaldE: 0.8,
    cd0: 0.02,
    dragHighClK: 0, // fikstura: czysta biegunowa paraboliczna (asercje liczone ręcznie)
    clMax: 1.5,
    clAlphaPerRad: 5,
    enginePowerW: 600_000,
    wepBoostFrac: 0, // fikstura: bez WEP (thrust liczony ręcznie na mocy bojowej)
    wepFullHeightM: 3500,
    wepZeroHeightM: 5000,
    fullThrottleHeightM: 4000,
    propEfficiency: 0.8,
    staticThrustN: 10_000,
    idlePropCd: 0, // fikstura: śmigło bez mocy nie hamuje, silnik z wtryskiem
    idlePropThrottle: 0.15,
    vneKmh: 720,
    flutterDamagePerS: 15,
    flutterWarnFrac: 0.95,
    fuelEnduranceFullThrottleS: 900,
    spawnSpeedMs: 120,
    turnFighting: 0.5,
    engineThermal: {
      wepTimeToRedlineS: 300,
      coolTimeS: 200,
      militaryEqHeat: 0.75,
      wepHeatMul: 1.7,
      speedCoolingK: 0.35,
      speedCoolingRefKmh: 350,
      overheatDamagePerS: 2.5,
      coldTempC: 40,
      redlineTempC: 120,
    },
    nMaxG: 8,
    nMinG: -4,
    rollRateCurve: [
      [100, 40],
      [400, 80],
    ],
    // płaski autorytet + zerowy opór sterów: fikstura neutralna wobec mechanik R1
    // (testy sił/koperty liczone ręcznie nie widzą różnicy; mechaniki R1 testowane
    // na realnych JSON-ach i celowanych overrides)
    controlFadeKmh: 100,
    pitchAuthorityCurve: [
      [0, 1],
      [1500, 1],
    ],
    ctrlDragK: { aileron: 0, rudder: 0, slip: 0 },
    // klapy + śmigło (R3): fikstura neutralna — prop biasy 0 (testy sił/koperty nie widzą śmigła,
    // a i tak pilotStep w harnessie ma applyPropEffect=false); klapy schowane domyślnie (flapIndex=0),
    // druga pozycja obecna tylko dla testów mechaniki klap, które ją włączają celowo.
    flaps: {
      positions: [
        { name: 'schowane', clMaxAdd: 0, cd0Add: 0, ripIasKmh: 2000 },
        { name: 'pełne', clMaxAdd: 0.5, cd0Add: 0.08, ripIasKmh: 250 },
      ],
      ripDamagePerS: 60,
    },
    gear: {
      cd0Add: 0.05,
      extendTimeS: 5,
      maxExtendKmh: 300,
      standHeightM: 1.2,
      standPitchDeg: 13,
      wheelForwardM: 2.1,
      maxSinkMs: 4,
      brakeDecelG: 0.35,
      rollingDrag: 0.05,
    },
    propEffect: { yawBiasMaxRadS: 0, rollBiasMaxRadS: 0, fadeKmh: 200, rudderWashFrac: 0.5 },
    alignTauS: 0.4,
    pitchResponseTauS: 0.15,
    rollResponseTauS: 0.15,
    weathervaneMaxRateDegS: 120,
    sideslipDampingS: 0.5,
    sideslipMaxAccelG: 0.3,
    hpPool: 100,
    hitRadiusM: 6,
    collisionRadiusM: 3,
    armament: {
      groups: [
        {
          name: '.303',
          muzzleVelocityMs: 744,
          convergenceM: 200,
          convergenceRiseM: 0.41,
          fireRateRpmPerGun: 1150,
          ammoPerGun: 300,
          dispersionMrad: 3,
          damagePerHit: 1.5,
          bulletDragK: 0.001,
          bulletLifetimeS: 3,
          muzzles: [
            [1.5, -0.25, 1.2],
            [-1.5, -0.25, 1.2],
          ],
        },
      ],
    },
    stall: {
      buffetOnsetRatio: 0.9,
      aileronEffectiveness: 0.3,
      wingDropDelayS: 1.0,
      wingDropRateDegS: 40,
      onsetTauS: 0.3,
      recoveryTauS: 0.5,
      postStallCdAdd: 0.2,
    },
    gTolerance: {
      onsetG: 4,
      toleranceGS: 6,
      recoveryRatePerS: 0.35,
      greyoutReserve: 0.6,
      redoutOnsetG: -1.5,
      redoutToleranceGS: 4,
    },
    instructor: {
      aggressivenessRoll: 5,
      aggressivenessPitch: 4,
      bankThresholdDeg: 20,
      pushoverConeDeg: 20,
      smoothingTauS: 0.12,
      yawGain: 0.5,
      maxYawRateDegS: 8,
      aimExpo: 0, // fizyka liczona ręcznie → liniowy instruktor jak dawniej
      aimExpoRefDeg: 60,
      aimRollDeadzoneDeg: 0, // martwa strefa wyłączona w harnessie (testy używają dużych kątów)
      aimNearDeg: 8,
      aimFarDeg: 24,
      aimResponseTauS: 0.6,
      aimPullGainMaxFactor: 3,
      aimNearYawGain: 1.5,
    },
    wreck: {
      baseLoadG: 0.35,
      pitchAuthority: 0.25,
      spinRateDegS: 140,
      spinAileronAuthority: 0.1,
    },
    zones: [
      { role: 'engine', shape: { kind: 'sphere', center: [0, 0, 2.3], radius: 1.3 }, maxHp: 50 },
      { role: 'cockpit', shape: { kind: 'sphere', center: [0, 0.4, -0.4], radius: 0.8 }, maxHp: 60 },
      { role: 'tank', shape: { kind: 'sphere', center: [0, -0.1, 1.0], radius: 0.9 }, maxHp: 40 },
      { role: 'wingL', shape: { kind: 'capsule', a: [0.9, -0.15, 0.2], b: [5.2, -0.15, -0.3], radius: 0.7 }, maxHp: 45 },
      { role: 'wingR', shape: { kind: 'capsule', a: [-0.9, -0.15, 0.2], b: [-5.2, -0.15, -0.3], radius: 0.7 }, maxHp: 45 },
      { role: 'tail', shape: { kind: 'capsule', a: [0, 0.1, -1.6], b: [0, 0.5, -4.6], radius: 0.6 }, maxHp: 40 },
    ],
    damage: {
      lightFrac: 0.66,
      heavyFrac: 0.33,
      enginePowerMid: 0.6,
      enginePowerLow: 0.3,
      wingClMaxLossFull: 0.35,
      wingCd0AddFull: 0.02,
      wingRollBiasFullFrac: 0.45,
      tailAuthorityFloor: 0.35,
      tankLeakDrainFactor: 4,
      fireIgniteChanceMg: 0.008,
      fireIgniteChanceCannon: 0.1,
      fireDotPerS: 4,
      fireSelfExtinguishS: 12,
    },
    ...overrides,
  };
}
