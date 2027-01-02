import { describe, expect, it } from 'vitest';
import { PlaneConfigError } from '../errors';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, inducedDragFactor, loadPlaneConfig } from './loader';

function validRaw(): Record<string, unknown> {
  return {
    name: 'Testowy',
    massKg: 2700,
    wingAreaM2: 22.5,
    aspectRatio: 5.6,
    oswaldE: 0.8,
    cd0: 0.021,
    dragHighClK: 0.003,
    clMax: 1.45,
    clAlphaPerRad: 5.0,
    enginePowerW: 768000,
    wepBoostFrac: 0.12,
    wepFullHeightM: 3500,
    wepZeroHeightM: 5000,
    fullThrottleHeightM: 5000,
    propEfficiency: 0.8,
    staticThrustN: 13000,
    idlePropCd: 0.01,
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
      [150, 30],
      [300, 70],
      [450, 85],
    ],
    controlFadeKmh: 100,
    pitchAuthorityCurve: [
      [450, 1],
      [720, 0.55],
    ],
    ctrlDragK: { aileron: 0.01, rudder: 0.002, slip: 0.006 },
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
    propEffect: { yawBiasMaxRadS: -0.5, rollBiasMaxRadS: -0.3, fadeKmh: 200, rudderWashFrac: 0.5 },
    alignTauS: 0.4,
    pitchResponseTauS: 0.15,
    rollResponseTauS: 0.15,
    weathervaneMaxRateDegS: 120,
    sideslipDampingS: 0.5,
    sideslipMaxAccelG: 0.3,
    hpPool: 120,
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
          dispersionMrad: 3.0,
          damagePerHit: 1.5,
          bulletDragK: 0.001,
          bulletLifetimeS: 3.0,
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
      aggressivenessRoll: 5.0,
      aggressivenessPitch: 2.5,
      bankThresholdDeg: 20,
      pushoverConeDeg: 20,
      smoothingTauS: 0.12,
      yawGain: 0.5,
      maxYawRateDegS: 8,
      aimExpo: 1.0,
      aimExpoRefDeg: 60,
      aimRollDeadzoneDeg: 0.6,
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
  };
}

/** Strefy z surowego configu (do mutacji w testach walidacji). */
function rawZones(raw: Record<string, unknown>): Record<string, unknown>[] {
  return raw['zones'] as Record<string, unknown>[];
}

describe('loader konfiguracji samolotu', () => {
  it('poprawny JSON przechodzi i zachowuje wartości', () => {
    const config = loadPlaneConfig(validRaw());
    expect(config.name).toBe('Testowy');
    expect(config.massKg).toBe(2700);
    expect(config.enginePowerW).toBe(768000);
  });

  it('SPITFIRE_MK2 ładuje się z JSON (walidacja przy imporcie)', () => {
    expect(SPITFIRE_MK2.name).toBe('Spitfire Mk IIa (Merlin XII, +12 lb boost)');
    expect(SPITFIRE_MK2.wingAreaM2).toBeGreaterThan(0);
  });

  it('BF109_E ładuje się z JSON (drugi samolot, dwie grupy broni)', () => {
    expect(BF109_E.name).toBe('Bf 109 E-3 (DB 601A)');
    expect(BF109_E.armament.groups).toHaveLength(2);
    expect(BF109_E.armament.groups[1]?.name).toBe('MG FF');
  });

  it('A6M2_ZERO ładuje się z JSON (trzeci samolot, kaemy + działka)', () => {
    expect(A6M2_ZERO.name).toBe('A6M2 Zero model 21 (Sakae 12)');
    expect(A6M2_ZERO.armament.groups).toHaveLength(2);
    expect(A6M2_ZERO.armament.groups[1]?.name).toBe('Typ 99');
  });

  it('brak wymaganego pola → PlaneConfigError z nazwą pola', () => {
    const raw = validRaw();
    delete raw['clMax'];
    expect(() => loadPlaneConfig(raw)).toThrowError(PlaneConfigError);
    expect(() => loadPlaneConfig(raw)).toThrowError(/clMax/);
  });

  it('zły typ pola → PlaneConfigError', () => {
    const raw = validRaw();
    raw['massKg'] = '2700';
    expect(() => loadPlaneConfig(raw)).toThrowError(/massKg/);
  });

  it('wartość poza zakresem sanity → PlaneConfigError (łapie pomyłki jednostek)', () => {
    const raw = validRaw();
    raw['enginePowerW'] = 768; // moc w kW zamiast W
    expect(() => loadPlaneConfig(raw)).toThrowError(/enginePowerW/);
  });

  it('nieznane pole → PlaneConfigError (łapie literówki)', () => {
    const raw = validRaw();
    raw['clMaks'] = 1.45;
    expect(() => loadPlaneConfig(raw)).toThrowError(/clMaks/);
  });

  it('NaN/Infinity → PlaneConfigError', () => {
    const raw = validRaw();
    raw['cd0'] = Number.NaN;
    expect(() => loadPlaneConfig(raw)).toThrowError(/cd0/);
  });

  it('nie-obiekt → PlaneConfigError', () => {
    expect(() => loadPlaneConfig(null)).toThrowError(PlaneConfigError);
    expect(() => loadPlaneConfig([1, 2])).toThrowError(PlaneConfigError);
  });

  it('rollRateCurve z malejącą IAS → PlaneConfigError (monotoniczność)', () => {
    const raw = validRaw();
    raw['rollRateCurve'] = [
      [300, 70],
      [150, 30],
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/monotonicznie/);
  });

  it('literówka w sekcji stall → PlaneConfigError z pełną ścieżką', () => {
    const raw = validRaw();
    (raw['stall'] as Record<string, unknown>)['wingDropRateDegSec'] = 40;
    expect(() => loadPlaneConfig(raw)).toThrowError(/stall\.wingDropRateDegSec/);
  });

  it('nMinG ≥ 0 → PlaneConfigError (limit ujemny musi być ujemny)', () => {
    const raw = validRaw();
    raw['nMinG'] = 0;
    expect(() => loadPlaneConfig(raw)).toThrowError(/nMinG/);
  });

  it('engineThermal.militaryEqHeat ≥ 1 → PlaneConfigError (100% gazu bojowego musi zostać pod czerwoną linią)', () => {
    const raw = validRaw();
    (raw['engineThermal'] as Record<string, unknown>)['militaryEqHeat'] = 1.0; // poza [0.3, 0.95]
    expect(() => loadPlaneConfig(raw)).toThrowError(/engineThermal\.militaryEqHeat/);
  });

  it('engineThermal: militaryEqHeat·wepHeatMul ≤ 1 → PlaneConfigError (WEP nie przebija czerwonej linii)', () => {
    const raw = validRaw();
    const t = raw['engineThermal'] as Record<string, unknown>;
    t['militaryEqHeat'] = 0.5;
    t['wepHeatMul'] = 1.0; // 0.5·1.0 = 0.5 ≤ 1 → WEP nigdy nie przegrzeje
    expect(() => loadPlaneConfig(raw)).toThrowError(/militaryEqHeat·wepHeatMul/);
  });

  it('literówka w sekcji engineThermal → PlaneConfigError z pełną ścieżką', () => {
    const raw = validRaw();
    (raw['engineThermal'] as Record<string, unknown>)['overheatTimeSec'] = 300;
    expect(() => loadPlaneConfig(raw)).toThrowError(/engineThermal\.overheatTimeSec/);
  });

  /** Grupy broni z surowego configu (do mutacji w testach walidacji). */
  function rawGroups(raw: Record<string, unknown>): Record<string, unknown>[] {
    return (raw['armament'] as Record<string, unknown>)['groups'] as Record<string, unknown>[];
  }

  it('armament: poprawne uzbrojenie zachowuje wartości i lufy', () => {
    const config = loadPlaneConfig(validRaw());
    const gun = config.armament.groups[0];
    expect(gun?.muzzleVelocityMs).toBe(744);
    expect(gun?.muzzles).toHaveLength(2);
    expect(gun?.muzzles[0]?.[0]).toBe(1.5);
    expect(config.hpPool).toBe(120);
  });

  it('armament: brak grup → PlaneConfigError', () => {
    const raw = validRaw();
    (raw['armament'] as Record<string, unknown>)['groups'] = [];
    expect(() => loadPlaneConfig(raw)).toThrowError(/armament\.groups/);
  });

  it('armament: pole poza zakresem → PlaneConfigError ze ścieżką grupy', () => {
    const raw = validRaw();
    rawGroups(raw)[0]!['muzzleVelocityMs'] = 5; // m/s zamiast realnej
    expect(() => loadPlaneConfig(raw)).toThrowError(/armament\.groups\[0\]\.muzzleVelocityMs/);
  });

  it('armament: literówka w lufach → PlaneConfigError', () => {
    const raw = validRaw();
    rawGroups(raw)[0]!['muzzles'] = [[1.5, -0.25]]; // brak Z
    expect(() => loadPlaneConfig(raw)).toThrowError(/armament\.groups\[0\]\.muzzles/);
  });

  it('armament: brak nazwy grupy → PlaneConfigError', () => {
    const raw = validRaw();
    delete rawGroups(raw)[0]!['name'];
    expect(() => loadPlaneConfig(raw)).toThrowError(/armament\.groups\[0\]\.name/);
  });

  it('armament: nieznane pole grupy → PlaneConfigError', () => {
    const raw = validRaw();
    rawGroups(raw)[0]!['kadencja'] = 1150;
    expect(() => loadPlaneConfig(raw)).toThrowError(/armament\.groups\[0\]\.kadencja/);
  });

  it('armament: trzecia grupa broni → PlaneConfigError, bo protokół niesie tylko dwie', () => {
    const raw = validRaw();
    const groups = rawGroups(raw);
    groups.push({ ...groups[0] });
    expect(() => loadPlaneConfig(raw)).not.toThrow();
    groups.push({ ...groups[0] });
    expect(() => loadPlaneConfig(raw)).toThrowError(/armament\.groups: oczekiwano 1\.\.2/);
  });

  it('loadouts: wariant przechodzi te same kontrole co broń podstawowa', () => {
    const variant = (change: Record<string, unknown> = {}) => () =>
      loadPlaneConfig({ ...validRaw(), loadouts: [{ name: 'działka', armament: validRaw()['armament'], ...change }] });
    expect(variant()).not.toThrow();
    expect(variant({ massKg: 2700 })).not.toThrow();
    expect(variant({ massKg: 2.7 })).toThrowError(/loadouts\[0\]\.massKg/); // tony zamiast kilogramów
    expect(variant({ name: '' })).toThrowError(/loadouts\[0\]\.name/);
    expect(variant({ masa: 2700 })).toThrowError(/loadouts\[0\]\.masa/);
    expect(variant({ armament: undefined })).toThrowError(/loadouts\[0\]\.armament/);
    const groups = rawGroups(validRaw());
    expect(variant({ armament: { groups: [...groups, ...groups, ...groups] } })).toThrowError(/loadouts\[0\]\.armament\.groups/);
    expect(variant({ armament: { groups: [{ ...groups[0], ammoPerGun: 0 }] } })).toThrowError(
      /loadouts\[0\]\.armament\.groups\[0\]\.ammoPerGun/,
    );
    expect(() => loadPlaneConfig({ ...validRaw(), loadouts: {} })).toThrowError(/loadouts/);
  });

  it('K = 1/(π·e·AR)', () => {
    const config = loadPlaneConfig(validRaw());
    expect(inducedDragFactor(config)).toBeCloseTo(1 / (Math.PI * 0.8 * 5.6), 12);
  });

  it('zones: poprawne strefy zachowują role, bryły i HP', () => {
    const config = loadPlaneConfig(validRaw());
    expect(config.zones).toHaveLength(6);
    const wing = config.zones.find((z) => z.role === 'wingL');
    expect(wing?.shape.kind).toBe('capsule');
    expect(wing?.maxHp).toBe(45);
    expect(SPITFIRE_MK2.zones).toHaveLength(6);
    expect(BF109_E.zones).toHaveLength(6);
    expect(A6M2_ZERO.zones).toHaveLength(6);
  });

  it('zones: brak wymaganej strefy → PlaneConfigError', () => {
    const raw = validRaw();
    raw['zones'] = rawZones(raw).filter((z) => z['role'] !== 'tail');
    expect(() => loadPlaneConfig(raw)).toThrowError(/brak wymaganej strefy 'tail'/);
  });

  it('zones: powtórzona rola → PlaneConfigError', () => {
    const raw = validRaw();
    rawZones(raw)[0]!['role'] = 'cockpit'; // dwie kabiny, brak silnika
    expect(() => loadPlaneConfig(raw)).toThrowError(/powtórzona rola 'cockpit'/);
  });

  it('zones: nieznany kształt → PlaneConfigError', () => {
    const raw = validRaw();
    (rawZones(raw)[0]!['shape'] as Record<string, unknown>)['kind'] = 'pudełko';
    expect(() => loadPlaneConfig(raw)).toThrowError(/shape\.kind/);
  });

  it('zones: promień poza zakresem → PlaneConfigError', () => {
    const raw = validRaw();
    (rawZones(raw)[0]!['shape'] as Record<string, unknown>)['radius'] = 0;
    expect(() => loadPlaneConfig(raw)).toThrowError(/shape\.radius/);
  });

  it('damage: literówka w sekcji → PlaneConfigError ze ścieżką', () => {
    const raw = validRaw();
    (raw['damage'] as Record<string, unknown>)['fireDot'] = 4;
    expect(() => loadPlaneConfig(raw)).toThrowError(/damage\.fireDot/);
  });

  it('damage: wartość poza zakresem → PlaneConfigError', () => {
    const raw = validRaw();
    (raw['damage'] as Record<string, unknown>)['fireIgniteChanceCannon'] = 2;
    expect(() => loadPlaneConfig(raw)).toThrowError(/damage\.fireIgniteChanceCannon/);
  });

  // --- nowe pola R1 (fizyka v2): pitchAuthorityCurve, ctrlDragK, powerCurve ---

  it('pitchAuthorityCurve: wymagane → brak = PlaneConfigError', () => {
    const raw = validRaw();
    delete raw['pitchAuthorityCurve'];
    expect(() => loadPlaneConfig(raw)).toThrowError(/pitchAuthorityCurve/);
  });

  it('pitchAuthorityCurve: frac poza [0.05, 1] → PlaneConfigError (ster nigdy martwy)', () => {
    const raw = validRaw();
    raw['pitchAuthorityCurve'] = [
      [450, 1],
      [720, 0.01],
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/pitchAuthorityCurve\[1\]\[1\]/);
  });

  it('pitchAuthorityCurve: malejąca IAS → PlaneConfigError (monotoniczność)', () => {
    const raw = validRaw();
    raw['pitchAuthorityCurve'] = [
      [720, 1],
      [450, 0.55],
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/monotonicznie/);
  });

  it('ctrlDragK: wymagane → brak = PlaneConfigError', () => {
    const raw = validRaw();
    delete raw['ctrlDragK'];
    expect(() => loadPlaneConfig(raw)).toThrowError(/ctrlDragK/);
  });

  it('ctrlDragK: wartość poza zakresem sanity → PlaneConfigError ze ścieżką', () => {
    const raw = validRaw();
    (raw['ctrlDragK'] as Record<string, unknown>)['aileron'] = 0.5; // pomyłka rzędu wielkości
    expect(() => loadPlaneConfig(raw)).toThrowError(/ctrlDragK\.aileron/);
  });

  it('ctrlDragK: literówka w sekcji → PlaneConfigError', () => {
    const raw = validRaw();
    (raw['ctrlDragK'] as Record<string, unknown>)['aileronDrag'] = 0.01;
    expect(() => loadPlaneConfig(raw)).toThrowError(/ctrlDragK\.aileronDrag/);
  });

  it('powerCurve: opcjonalne — poprawna krzywa przechodzi i zachowuje wartości', () => {
    const raw = validRaw();
    raw['powerCurve'] = [
      [0, 1],
      [4500, 1.1],
      [9000, 0.5],
    ];
    const config = loadPlaneConfig(raw);
    expect(config.powerCurve).toHaveLength(3);
    expect(config.powerCurve?.[1]?.[1]).toBe(1.1);
  });

  it('powerCurve: frac poza [0.05, 1.5] → PlaneConfigError', () => {
    const raw = validRaw();
    raw['powerCurve'] = [
      [0, 1],
      [4500, 2.5],
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/powerCurve\[1\]\[1\]/);
  });

  it('powerCurve: zerowa moc na poziomie morza → PlaneConfigError (dzielnik limitu ciągu)', () => {
    const raw = validRaw();
    raw['powerCurve'] = [
      [0, 0],
      [4500, 1],
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/powerCurve\[0\]\[1\]/);
  });

  it('zanik WEP: wepZeroHeightM musi leżeć powyżej wepFullHeightM', () => {
    const raw = validRaw();
    raw['wepZeroHeightM'] = raw['wepFullHeightM'];
    expect(() => loadPlaneConfig(raw)).toThrowError(/wepZeroHeightM/);
  });

  it('powerCurve: malejąca wysokość → PlaneConfigError (monotoniczność)', () => {
    const raw = validRaw();
    raw['powerCurve'] = [
      [4500, 1],
      [0, 1],
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/monotonicznie/);
  });

  // --- nowe pola R3 (fizyka v2): flaps, propEffect ---
  it('flaps + propEffect: poprawne sekcje przechodzą i zachowują wartości', () => {
    const config = loadPlaneConfig(validRaw());
    expect(config.flaps.positions).toHaveLength(2);
    expect(config.flaps.positions[0]?.name).toBe('schowane');
    expect(config.flaps.positions[1]?.clMaxAdd).toBe(0.5);
    expect(config.flaps.ripDamagePerS).toBe(60);
    expect(config.propEffect.fadeKmh).toBe(200);
    expect(config.propEffect.yawBiasMaxRadS).toBe(-0.5);
  });

  it('propEffect: wymagane → brak = PlaneConfigError', () => {
    const raw = validRaw();
    delete raw['propEffect'];
    expect(() => loadPlaneConfig(raw)).toThrowError(/propEffect/);
  });

  it('propEffect: fadeKmh poza zakresem → PlaneConfigError ze ścieżką', () => {
    const raw = validRaw();
    (raw['propEffect'] as Record<string, unknown>)['fadeKmh'] = 5; // za mało (< 50)
    expect(() => loadPlaneConfig(raw)).toThrowError(/propEffect\.fadeKmh/);
  });

  it('flaps: wymagane → brak = PlaneConfigError', () => {
    const raw = validRaw();
    delete raw['flaps'];
    expect(() => loadPlaneConfig(raw)).toThrowError(/flaps/);
  });

  it('flaps: pozycja 0 z niezerowym aero → PlaneConfigError (schowane musi być neutralne)', () => {
    const raw = validRaw();
    const flaps = raw['flaps'] as { positions: Record<string, unknown>[] };
    flaps.positions[0]!['clMaxAdd'] = 0.2;
    expect(() => loadPlaneConfig(raw)).toThrowError(/flaps\.positions\[0\]/);
  });

  it('flaps: tylko jedna pozycja → PlaneConfigError (min. schowane + wysunięta)', () => {
    const raw = validRaw();
    (raw['flaps'] as { positions: unknown[] }).positions = [
      { name: 'schowane', clMaxAdd: 0, cd0Add: 0, ripIasKmh: 2000 },
    ];
    expect(() => loadPlaneConfig(raw)).toThrowError(/flaps\.positions/);
  });

  it('flaps: clMaxAdd poza zakresem → PlaneConfigError ze ścieżką pozycji', () => {
    const raw = validRaw();
    const flaps = raw['flaps'] as { positions: Record<string, unknown>[] };
    flaps.positions[1]!['clMaxAdd'] = 5; // ponad 1.5
    expect(() => loadPlaneConfig(raw)).toThrowError(/flaps\.positions\[1\]\.clMaxAdd/);
  });

  it('flaps: literówka w polu pozycji → PlaneConfigError', () => {
    const raw = validRaw();
    const flaps = raw['flaps'] as { positions: Record<string, unknown>[] };
    flaps.positions[1]!['clMaxAdded'] = 0.5;
    expect(() => loadPlaneConfig(raw)).toThrowError(/flaps\.positions\[1\]\.clMaxAdded/);
  });
});

describe('ujemne G w konfiguracji (v3 L6)', () => {
  it('gaźnik jest opcjonalny, ale podany musi być kompletny i bez literówek', () => {
    const carburettor = { cutBelowG: 0, cutoutS: 1, recoveryS: 2 };
    expect(() => loadPlaneConfig(validRaw())).not.toThrow();
    expect(loadPlaneConfig({ ...validRaw(), carburettor }).carburettor).toEqual(carburettor);
    expect(() => loadPlaneConfig({ ...validRaw(), carburettor: { cutBelowG: 0 } })).toThrow(PlaneConfigError);
    expect(() => loadPlaneConfig({ ...validRaw(), carburettor: { ...carburettor, cutoffS: 1 } })).toThrow(/cutoffS/);
  });

  it('próg redoutu niższy niż nMinG jest odrzucany', () => {
    expect(() => loadPlaneConfig({ ...validRaw(), nMinG: -1.2 })).toThrow(/redoutOnsetG/);
  });
});
