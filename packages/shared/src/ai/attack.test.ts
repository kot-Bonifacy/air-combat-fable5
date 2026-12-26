import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { BulletPool, stepBullet } from '../combat/ballistics';
import { GRAVITY_MS2 } from '../constants';
import { createPilotDemands } from '../instructor/instructor';
import { createPlaneState, type PlaneState } from '../physics/state';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type WeaponGroup } from '../planes/loader';
import { AttackAim, TargetPicker, attackDiveLimitRad, avoidCrossing, chaseThrottle, mainGun } from './attack';
import { Bot } from './bot';
import { BOT_CONFIG } from './difficulty';
import { angleBetweenRad } from './geometry';
import { createLeadSolution, solveLead } from './lead';

const DT_S = 0.1;
const ACE = BOT_CONFIG.levels.as;
const ENV = { surfaceHeightM: 0 };

function flying(x: number, y: number, z: number, speedMs = 110): PlaneState {
  const s = createPlaneState();
  s.position.set(x, y, z);
  s.velocity.set(0, 0, speedMs);
  s.iasMs = speedMs;
  s.throttle = 1;
  s.life = 'alive';
  return s;
}

describe('mainGun', () => {
  it('działko, póki ma naboje, potem kaemy, a na końcu nic', () => {
    expect(mainGun(BF109_E.armament)?.name).toBe('MG FF');
    expect(mainGun(BF109_E.armament, [{ ammoRemaining: 5 }, { ammoRemaining: 0 }])?.name).toBe('MG 17');
    expect(mainGun(BF109_E.armament, [{ ammoRemaining: 0 }, { ammoRemaining: 0 }])).toBeNull();
    expect(mainGun(SPITFIRE_MK2.armament)).toBe(SPITFIRE_MK2.armament.groups[0]);
  });
});

describe('AttackAim.pullThrough — dociąganie nosa w kole (A4)', () => {
  const FORWARD = new Vector3(0, 0, 1);

  /** Kąt celu nosa [rad] po dociągnięciu, gdy punkt celowania jest `offRad` w bok; cel skręca albo leci prosto. */
  function pulledRad(offRad: number, rangeM = 300, turning = true): number {
    const attack = new AttackAim();
    const target = flying(0, 3000, rangeM);
    const gun = BF109_E.armament.groups[1] as WeaponGroup;
    for (let i = 0; i < 3; i++) {
      attack.solve(flying(0, 3000, 0), target, target.position, gun, 0, DT_S, createLeadSolution());
      if (turning) target.velocity.x += 2;
    }
    const aim = new Vector3(Math.sin(offRad), 0, Math.cos(offRad));
    attack.pullThrough(aim, FORWARD, rangeM, ACE.pullGain);
    expect(aim.length()).toBeCloseTo(1, 6);
    expect(aim.x).toBeGreaterThan(0);
    return angleBetweenRad(FORWARD, aim);
  }

  it('odsuwa cel nosa, gdy zakręt nie nadąża, a przy samym celu go nie rusza', () => {
    expect(pulledRad(0.4)).toBeCloseTo(0.4 * ACE.pullGain, 5);
    expect(pulledRad(0.1)).toBeCloseTo(0.1, 5);
  });

  it('nie działa z daleka ani za celem, który leci prosto', () => {
    expect(pulledRad(0.4, 900)).toBeCloseTo(0.4, 5);
    expect(pulledRad(0.4, 300, false)).toBeCloseTo(0.4, 5);
  });
});

describe('avoidCrossing — krzyżujące się tory z bliska (A4)', () => {
  /** Cel 80 m z boku i z przodu; `towards` = leci w poprzek prosto w punkt, do którego zmierza as. */
  function crossing(towards: boolean): { avoided: boolean; aim: Vector3 } {
    const self = flying(0, 3000, 0, 100);
    const target = flying(57, 3000, 57, 100);
    target.velocity.set(towards ? -100 : 100, 0, 0);
    const aim = new Vector3(1, 0, 0);
    const avoided = avoidCrossing(self, target, target.position, towards ? 140 : 0, new Vector3(0, 0, 1), aim);
    return { avoided, aim };
  }

  it('przestaje ciągnąć ku celowi, gdy tory się przecinają', () => {
    const { avoided, aim } = crossing(true);
    expect(avoided).toBe(true);
    expect(aim.z).toBeGreaterThan(0.8);
  });

  it('nie przeszkadza, gdy cel się oddala', () => {
    const { avoided, aim } = crossing(false);
    expect(avoided).toBe(false);
    expect(aim.x).toBe(1);
  });
});

describe('AttackAim.solve — cel w wirażu 3 G, 300 m', () => {
  const RADIUS_M = 110 ** 2 / (3 * GRAVITY_MS2);
  const RATE_RADS = 110 / RADIUS_M;

  function turningTarget(s: PlaneState, timeS: number): PlaneState {
    const a = RATE_RADS * timeS;
    s.position.set(RADIUS_M * (1 - Math.cos(a)), 3000, 300 + RADIUS_M * Math.sin(a));
    s.velocity.set(110 * Math.sin(a), 0, 110 * Math.cos(a));
    return s;
  }

  /** Najmniejsza odległość pocisku od celu przy strzale dokładnie w `aimDir` w chwili 0. */
  function missM(gun: WeaponGroup, shooter: PlaneState, aimDir: Vector3): number {
    const velocity = aimDir.clone().multiplyScalar(gun.muzzleVelocityMs).add(shooter.velocity);
    const bullet = new BulletPool(1).spawn(shooter.position, velocity, 1, 0, false, gun.bulletDragK, 3);
    if (!bullet) throw new Error('brak slotu w puli');
    const target = createPlaneState();
    let best = Infinity;
    const stepS = 1 / 600;
    for (let t = stepS; t < 1.5; t += stepS) {
      stepBullet(bullet, stepS);
      best = Math.min(best, bullet.position.distanceTo(turningTarget(target, t).position));
    }
    return best;
  }

  it.each([['Bf 109', BF109_E], ['Zero', A6M2_ZERO], ['Spitfire', SPITFIRE_MK2]] as const)(
    '%s trafia w punkt, a dawne wyprzedzenie mija o kilka metrów',
    (_, plane) => {
      const gun = mainGun(plane.armament)!;
      const shooter = flying(0, 3000, 0);
      const target = createPlaneState();
      const aim = new AttackAim();
      const lead = createLeadSolution();
      for (let t = -2; t <= 1e-9; t += DT_S) {
        turningTarget(target, t);
        aim.solve(shooter, target, target.position, gun, GRAVITY_MS2, DT_S, lead);
      }
      expect(missM(gun, shooter, lead.aimDir)).toBeLessThan(1);

      turningTarget(target, 0);
      const primary = plane.armament.groups[0]!;
      solveLead(
        shooter.position, shooter.velocity, target.position, target.velocity, primary.muzzleVelocityMs, lead, GRAVITY_MS2,
      );
      expect(missM(gun, shooter, lead.aimDir)).toBeGreaterThan(2);
    },
  );
});

it('AttackAim.solve: cel poza zasięgiem pocisku daje skończony kierunek i brak rozwiązania', () => {
  const gun = mainGun(A6M2_ZERO.armament)!;
  const target = flying(500, 3500, 6000, 180);
  const lead = createLeadSolution();
  new AttackAim().solve(flying(0, 3000, 0), target, target.position, gun, GRAVITY_MS2, DT_S, lead);
  expect(lead.timeToInterceptS).toBe(-1);
  expect(lead.aimDir.length()).toBeCloseTo(1, 6);
  expect(lead.aimDir.z).toBeGreaterThan(0.9);
});

describe('AttackAim.leadNose', () => {
  it('wystawia nos przed punkt celowania w stronę jego ruchu, a na nieruchomy cel nie wpływa', () => {
    const gun = mainGun(SPITFIRE_MK2.armament)!;
    const shooter = flying(0, 3000, 0);
    const lead = createLeadSolution();
    function offsetX(sideMs: number): number {
      const aim = new AttackAim();
      const target = flying(0, 3000, 300);
      target.velocity.x = sideMs;
      for (let i = 0; i < 20; i++) {
        target.position.x = sideMs * i * DT_S;
        aim.solve(shooter, target, target.position, gun, 0, DT_S, lead);
      }
      const nose = lead.aimDir.clone();
      aim.leadNose(nose, lead.aimDir, 0.7, DT_S);
      return nose.x - lead.aimDir.x;
    }
    expect(offsetX(40)).toBeGreaterThan(0.05);
    expect(offsetX(-40)).toBeLessThan(-0.05);
    expect(Math.abs(offsetX(0))).toBeLessThan(1e-6);
  });

  it('stałą odchyłkę nosa dociąga z czasem', () => {
    const gun = mainGun(SPITFIRE_MK2.armament)!;
    const shooter = flying(0, 3000, 0);
    const target = flying(0, 3000, 300);
    const aim = new AttackAim();
    const lead = createLeadSolution();
    const nose = new Vector3();
    const stuck = new Vector3(0, 0.035, 1).normalize(); // nos wisi 2° nad celem
    for (let i = 0; i < 20; i++) {
      aim.solve(shooter, target, target.position, gun, 0, DT_S, lead);
      aim.leadNose(nose.copy(lead.aimDir), stuck, 0.7, DT_S);
    }
    expect(nose.y).toBeLessThan(lead.aimDir.y - 0.03);
  });
});

describe('chaseThrottle i attackDiveLimitRad', () => {
  it('pełny gaz z daleka, zdjęty przy zbyt szybkim dochodzeniu do ogona', () => {
    expect(chaseThrottle(500, 40, 120)).toBe(1);
    expect(chaseThrottle(150, 12, 120)).toBeLessThan(0.5);
    expect(chaseThrottle(100, 30, 120)).toBe(0);
    expect(chaseThrottle(100, -5, 120)).toBe(1);
  });

  it('stromo do ok. 0,87 Vne, bez nurkowania tuż przed Vne', () => {
    const vneMs = A6M2_ZERO.vneKmh / 3.6;
    expect(attackDiveLimitRad(A6M2_ZERO, 0.8 * vneMs, 1)).toBe(1);
    expect(attackDiveLimitRad(A6M2_ZERO, 0.92 * vneMs, 1)).toBeCloseTo(0.5, 5);
    expect(attackDiveLimitRad(A6M2_ZERO, vneMs, 1)).toBe(0);
  });
});

describe('TargetPicker', () => {
  const self = flying(0, 3000, 0);
  const RANGE_M = 4000;

  it('przy podobnej odległości woli uszkodzonego i tego przed nosem', () => {
    const left = flying(300, 3000, 500);
    const right = flying(-300, 3000, 500);
    expect(new TargetPicker(ACE).pick(self, [left, right], [1, 0.2], RANGE_M, DT_S)).toBe(right);
    const ahead = flying(0, 3000, 500);
    const behind = flying(0, 3000, -450);
    behind.orientation.identity();
    behind.velocity.set(0, 0, -110);
    behind.orientation.set(0, 1, 0, 0); // leci od asa, więc mu nie zagraża
    expect(new TargetPicker(ACE).pick(self, [ahead, behind], [1, 1], RANGE_M, DT_S)).toBe(ahead);
  });

  it('trzyma cel 2 s, potem bierze wyraźnie lepszy; martwy puszcza od razu', () => {
    const picker = new TargetPicker(ACE);
    const first = flying(0, 3000, 600);
    const second = flying(0, 3000, 900);
    expect(picker.pick(self, [first, second], [1, 1], RANGE_M, DT_S)).toBe(first);
    second.position.z = 200;
    for (let t = DT_S; t < 1.85; t += DT_S) {
      expect(picker.pick(self, [first, second], [1, 1], RANGE_M, DT_S)).toBe(first);
    }
    for (let i = 0; i < 3; i++) picker.pick(self, [first, second], [1, 1], RANGE_M, DT_S);
    expect(picker.target).toBe(second);
    second.life = 'dying';
    expect(picker.target).toBeNull();
    expect(picker.pick(self, [first, second], [1, 1], RANGE_M, DT_S)).toBe(first);
  });

  it('dalekiego nie woli od bliskiego, nawet gdy jest prawie strącony, a poza zasięgiem widzenia nie ma celu', () => {
    const near = flying(700, 3000, 0);
    const far = flying(0, 3000, 1100);
    expect(new TargetPicker(ACE).pick(self, [far, near], [0.05, 1], RANGE_M, DT_S)).toBe(near);
    expect(new TargetPicker(ACE).pick(self, [far], [1], 1000, DT_S)).toBeNull();
  });
});

describe('as bez amunicji (T3)', () => {
  const empty = SPITFIRE_MK2.armament.groups.map(() => ({ ammoRemaining: 0 }));

  function decide(enemyZ: number, ammo: typeof empty | undefined): { state: string; fire: boolean } {
    const self = flying(0, 3000, 0);
    const enemy = flying(0, 3000, enemyZ);
    const bot = new Bot(BOT_CONFIG.tuning, ACE, 7);
    bot.reset(self);
    return bot.update(self, SPITFIRE_MK2, enemy, ENV, DT_S, createPilotDemands(), false, {
      enemies: [enemy], traffic: [enemy], ...(ammo ? { ammo } : {}),
    });
  }

  it('nie siada na ogonie i nie naciska spustu, ale nadal się broni', () => {
    expect(decide(300, undefined)).toMatchObject({ state: 'engage', fire: true });
    expect(decide(300, empty)).toMatchObject({ state: 'patrol', fire: false });
    expect(decide(-400, empty)).toMatchObject({ state: 'evade', fire: false });
  });
});

describe('zbocze przed nosem (slopeEscape)', () => {
  /** Kurs [rad], na który as ucieka znad zbocza: teren rośnie na wprost i w lewo (+X), opada w prawo. */
  function escapeSideX(level: 'as' | 'normalny'): number {
    const self = flying(0, 1000, 0, 90);
    const bot = new Bot(BOT_CONFIG.tuning, BOT_CONFIG.levels[level], 7);
    bot.reset(self);
    const demands = createPilotDemands();
    const env = { surfaceHeightM: 950, surfaceAlong: (dirX: number) => (dirX < -0.3 ? 300 : 950) };
    for (let i = 0; i < 20; i++) bot.update(self, SPITFIRE_MK2, null, env, DT_S, demands);
    return demands.rollRateRadS;
  }

  it('as skręca tam, gdzie teren opada; niższe poziomy tylko zadzierają nos', () => {
    expect(escapeSideX('as')).toBeGreaterThan(0.2); // przechył w prawo
    expect(Math.abs(escapeSideX('normalny'))).toBeLessThan(0.05);
  });
});
