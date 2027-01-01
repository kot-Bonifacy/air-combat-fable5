import { Vector3 } from 'three';
import { volleyIntervalS } from '../combat/fire';
import { GRAVITY_MS2 } from '../constants';
import { getForward } from '../math/frame';
import { createPlaneState, type PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { AttackAim, mainGun, type GroupAmmo } from './attack';
import { angleBetweenRad } from './geometry';
import { createLeadSolution, type LeadSolution } from './lead';

// Serie pocisków w próbach manewrów asa (docs/bot-as-v3.md, T5). Seria ma punkt i chwilę dolotu, więc unik liczy się dopiero wtedy,
// gdy samolot naprawdę zejdzie z tego punktu, a zestrzelony wróg może jeszcze trafić tym, co już wystrzelił.

/** Czas ognia w jednej serii = odstęp decyzji [s]. */
export const SALVO_S = 0.1;
/** Zasięg ognia obu stron w próbie [m]. Prawdziwy zasięg wroga jest nieznany; przyjęcie mniejszego nic nie zmieniało. */
const FIRE_RANGE_M = 900;
/** Dalej od punktu celowania niż to [rad] pilot nie naciska spustu; dla już oddanej własnej serii próg jest luźniejszy. */
const FIRE_CONE_RAD = 0.15;
const FIRED_CONE_RAD = 0.3;
/** Błąd celowania dodawany do rozrzutu broni [rad]. */
const AIM_BLUR_RAD = 0.006;
const MRAD = 1e-3;
/** Seria znika z pamięci tyle po dolocie [s]. */
const LANDED_S = 0.05;

export interface Salvo {
  /** Czas do dolotu [s]. */
  inS: number;
  /** Tu seria będzie w chwili dolotu, i kierunek, z którego nadleci. */
  point: Vector3;
  dir: Vector3;
  rangeM: number;
  /** Obrażenia, gdyby trafiło wszystko. */
  damage: number;
  spreadRad: number;
}

const scratchFwd = new Vector3();
const scratchMiss = new Vector3();
const scratchEnemy = createPlaneState();

export function createSalvo(): Salvo {
  return { inS: 0, point: new Vector3(), dir: new Vector3(), rangeM: 0, damage: 0, spreadRad: 0 };
}

export function copySalvo(from: Salvo, to: Salvo): void {
  to.inS = from.inS;
  to.point.copy(from.point);
  to.dir.copy(from.dir);
  to.rangeM = from.rangeM;
  to.damage = from.damage;
  to.spreadRad = from.spreadRad;
}

/** Seria, którą `shooter` odda teraz przy rozwiązaniu `lead`. False, gdy cel jest poza zasięgiem, nos za daleko albo brak nabojów. */
export function fireSalvo(
  shooter: PlaneState,
  targetPosition: Vector3,
  lead: LeadSolution,
  plane: PlaneConfig,
  ammo: readonly GroupAmmo[] | undefined,
  out: Salvo,
  coneRad = FIRE_CONE_RAD,
): boolean {
  const flightS = lead.timeToInterceptS;
  const rangeM = shooter.position.distanceTo(targetPosition);
  if (flightS <= 0 || rangeM > FIRE_RANGE_M) return false;
  getForward(shooter.orientation, scratchFwd);
  if (angleBetweenRad(scratchFwd, lead.aimDir) > coneRad) return false;
  let damage = 0;
  let spread = 0;
  plane.armament.groups.forEach((g, i) => {
    if (ammo && (ammo[i]?.ammoRemaining ?? 0) <= 0) return;
    const groupDamage = ((g.damagePerHit * g.muzzles.length) / volleyIntervalS(g)) * SALVO_S;
    damage += groupDamage;
    spread += groupDamage * Math.hypot(AIM_BLUR_RAD, g.dispersionMrad * MRAD);
  });
  if (damage <= 0) return false;
  out.inS = flightS;
  // punkt celowania bez poprawki na opad, przesunięty o odchyłkę nosa
  out.point.copy(lead.aimPoint).addScaledVector(scratchFwd, rangeM).addScaledVector(lead.aimDir, -rangeM);
  out.point.y -= 0.5 * GRAVITY_MS2 * flightS * flightS;
  out.dir.copy(lead.aimDir);
  out.rangeM = rangeM;
  out.damage = damage;
  out.spreadRad = spread / damage;
  return true;
}

/** Spodziewane obrażenia serii, gdy w chwili dolotu samolot jest w `target`. */
export function salvoDamage(salvo: Salvo, target: Vector3, hitRadiusM: number): number {
  scratchMiss.subVectors(target, salvo.point);
  scratchMiss.addScaledVector(salvo.dir, -scratchMiss.dot(salvo.dir));
  const spreadM = salvo.spreadRad * salvo.rangeM;
  const missFrac = scratchMiss.length() / (hitRadiusM + spreadM);
  return salvo.damage * Math.min(1, (hitRadiusM / spreadM) ** 2) * Math.exp(-(missFrac ** 4));
}

/** Serie, które właśnie lecą między asem a jego celem: własne as zna, a wroga ocenia po tym, gdzie ten ma nos. */
export class SalvoLedger {
  readonly toEnemy: Salvo[] = [];
  readonly toSelf: Salvo[] = [];
  /** O tyle nos wroga mija punkt wyprzedzenia na asa [rad]. */
  enemyAimErrorRad = Math.PI;
  private readonly enemyAim = new AttackAim();
  private readonly enemyLead = createLeadSolution();

  reset(): void {
    this.toEnemy.length = 0;
    this.toSelf.length = 0;
    this.enemyAim.reset();
  }

  /** Wołać co decyzję. `fired` = as trzymał spust od poprzedniej, `lead` = jego rozwiązanie na wroga. */
  update(
    self: PlaneState,
    plane: PlaneConfig,
    ammo: readonly GroupAmmo[] | undefined,
    lead: LeadSolution,
    fired: boolean,
    enemy: PlaneState,
    enemyPosition: Vector3,
    enemyPlane: PlaneConfig,
    dtS: number,
  ): void {
    age(this.toEnemy, dtS);
    age(this.toSelf, dtS);
    const own = createSalvo();
    if (fired && fireSalvo(self, enemyPosition, lead, plane, ammo, own, FIRED_CONE_RAD)) this.toEnemy.push(own);
    const gun = mainGun(enemyPlane.armament);
    if (!gun) return;
    scratchEnemy.position.copy(enemyPosition);
    scratchEnemy.velocity.copy(enemy.velocity);
    scratchEnemy.orientation.copy(enemy.orientation);
    this.enemyAim.solve(scratchEnemy, self, self.position, gun, GRAVITY_MS2, dtS, this.enemyLead);
    this.enemyAimErrorRad = angleBetweenRad(getForward(enemy.orientation, scratchFwd), this.enemyLead.aimDir);
    const his = createSalvo();
    if (fireSalvo(scratchEnemy, self.position, this.enemyLead, enemyPlane, undefined, his)) this.toSelf.push(his);
  }
}

function age(salvos: Salvo[], dtS: number): void {
  for (const s of salvos) s.inS -= dtS;
  while (salvos[0] && salvos[0].inS < -LANDED_S) salvos.shift();
}
