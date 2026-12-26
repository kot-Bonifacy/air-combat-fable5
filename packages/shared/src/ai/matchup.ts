import { volleyIntervalS } from '../combat/fire';
import type { Armament, PlaneConfig } from '../planes/loader';
import type { GroupAmmo } from './attack';
import type { AirCombatGeometry } from './geometry';

// Ocena samolotu asa względem samolotu wroga (docs/bot-as-v2.md, §13): komu opłaca się czołówka.

/** Wróg leci na asa: ma go w tym stożku od nosa [rad] i zbliża się szybciej niż to [m/s]. */
const ENEMY_NOSE_RAD = 0.45;
const MIN_CLOSURE_MS = 80;
/** Wróg dalej od nosa asa niż to [rad] = as nie zdąży wycelować przed minięciem. */
const OWN_NOSE_RAD = 1.3;

/** Obrażenia na sekundę ze wszystkich grup, które mają jeszcze naboje; bez `ammo` ze wszystkich. */
export function firepowerDps(armament: Armament, ammo?: readonly GroupAmmo[]): number {
  let dps = 0;
  armament.groups.forEach((g, i) => {
    if (ammo && (ammo[i]?.ammoRemaining ?? 0) <= 0) return;
    dps += (g.damagePerHit * g.muzzles.length) / volleyIntervalS(g);
  });
  return dps;
}

/**
 * Przewaga w czołówce: ile razy dłużej as przeżyje pod ogniem wroga niż wróg pod ogniem asa. `healthFrac` to pozostała
 * wytrzymałość asa. O stanie wroga as nic nie zakłada: liczy go jako sprawnego i z pełną amunicją. Nieznany typ = 0.
 */
export function headOnEdge(
  own: PlaneConfig,
  enemy: PlaneConfig | undefined,
  ammo?: readonly GroupAmmo[],
  healthFrac = 1,
): number {
  if (!enemy) return 0;
  const surviveS = (own.hpPool * healthFrac) / firepowerDps(enemy.armament);
  const killPerS = firepowerDps(own.armament, ammo) / enemy.hpPool;
  return surviveS * killPerS;
}

/** Siła ognia asa (z bieżącą amunicją) względem pełnej siły ognia wroga: 1 = równa. Nieznany typ = 0. */
export function firepowerRatio(own: PlaneConfig, enemy: PlaneConfig | undefined, ammo?: readonly GroupAmmo[]): number {
  return enemy ? firepowerDps(own.armament, ammo) / firepowerDps(enemy.armament) : 0;
}

/** Czy as i wróg lecą na siebie tak, że as zdąży ustawić się do strzału z przodu. */
export function isHeadOnCourse(geom: AirCombatGeometry): boolean {
  return (
    geom.closureMs > MIN_CLOSURE_MS &&
    geom.targetOffBoresightRad < ENEMY_NOSE_RAD &&
    geom.attackerOffBoresightRad < OWN_NOSE_RAD
  );
}
