import { Vector3 } from 'three';
import {
  MS_TO_KMH,
  aileronStiffnessFrac,
  airDensityKgM3,
  dynamicPressurePa,
  engineDisplayTempC,
  feedPowerFrac,
  flapsAvailable,
  getForward,
  getRight,
  getUp,
  nAvailG,
  vneWarnLevel,
  type EntityDamage,
  type PlaneState,
} from '@air-combat/shared';
import { DamageHud } from '../damage-hud';
import { requireEl } from '../dom';
import type { Match } from '../game/match';
import type { OwnPlane } from '../game/own-plane';
import { Hud, type HudData, type HudRow } from '../hud';
import { t, type MessageKey } from '../i18n';
import { landingRows } from '../landing-hud';

// Przyrządy własnego samolotu. Lot pochodzi z lokalnej predykcji, a amunicja, wytrzymałość i poziomy uszkodzeń ze snapshotu:
// tymi samymi poziomami predykcja liczy lot, więc HUD się z nim zgadza.

/** Nazwy pozycji klap z JSON-ów samolotów. */
const FLAP_NAME_KEYS: Record<string, MessageKey> = {
  schowane: 'flaps.schowane',
  bojowe: 'flaps.bojowe',
  pełne: 'flaps.pełne',
};

/** Czym gracz steruje w tej klatce. */
export interface PilotControls {
  mouse: boolean;
  /** Trzyma L.Shift na pełnym gazie, także w samolocie bez WEP. */
  wepHeld: boolean;
}

const fwd = new Vector3();
const up = new Vector3();
const right = new Vector3();

/** Dostępne przeciążenie przy tej prędkości i wysokości. */
export function availableG(state: PlaneState, { config }: Pick<OwnPlane, 'config'>): number {
  return nAvailG(dynamicPressurePa(airDensityKgM3(state.position.y), state.velocity.length()), config);
}

/** Wiersz klap: nazwa wysuniętej pozycji albo „URWANE”, gdy skrzydło jest zbyt uszkodzone; schowane nie mają wiersza. */
function flapsRow(own: OwnPlane, levels: readonly number[] | null): Pick<HudData, 'flapsLabel' | 'flapsTorn'> {
  if (own.flapIndex === 0) return {};
  if (!flapsAvailable(levels)) return { flapsLabel: t('hud.flaps.torn'), flapsTorn: true };
  const name = own.config.flaps.positions[own.flapIndex]?.name;
  const key = name === undefined ? undefined : FLAP_NAME_KEYS[name];
  return { flapsLabel: key ? t(key) : name, flapsTorn: false };
}

/** Wszystkie dane przyrządów. Stracony samolot nie ma silnika ani pilota, więc nie ostrzega o paliwie, temperaturze ani przeciążeniu. */
export function instrumentData(own: OwnPlane, damage: EntityDamage | null, spectating: boolean, controls: PilotControls, extraRows: readonly HudRow[]): HudData {
  const { config } = own;
  const { state: s, gLoadEffects: gLoad, stallEffects: stall } = own.predictor.sim;
  const alive = s.life === 'alive';
  const heat01 = alive ? s.engineHeatFrac : 0;
  getUp(s.orientation, up);
  getRight(s.orientation, right);
  getForward(s.orientation, fwd);
  return {
    iasKmh: s.iasMs * MS_TO_KMH,
    tasKmh: s.velocity.length() * MS_TO_KMH,
    altM: s.position.y,
    verticalSpeedMs: own.climbMs,
    throttle01: s.throttle,
    nG: s.loadFactor,
    nAvailG: availableG(s, own),
    gLimitG: gLoad.gLimitG,
    blackoutFactor: alive ? gLoad.blackoutFactor : 0,
    redoutFactor: alive ? gLoad.redoutFactor : 0,
    // gaźnik opróżniony ujemnym G; przy pustym baku mówi o tym osobne ostrzeżenie
    feedPower01: alive && s.fuelFrac > 0 ? feedPowerFrac(s) : 1,
    stallPhase: stall.phase,
    buffetIntensity: spectating ? 0 : stall.buffetIntensity, // u obserwatora `sim` to jego własny wrak
    bankRad: Math.atan2(-right.y, up.y),
    pitchRad: Math.asin(Math.min(1, Math.max(-1, fwd.y))),
    controlMode: controls.mouse ? 'mysz' : 'klawiatura',
    rollAuthority01: aileronStiffnessFrac(s.iasMs, config),
    fuel01: alive ? s.fuelFrac : 1,
    engineHeat01: heat01,
    engineTempC: engineDisplayTempC(heat01, config.engineThermal),
    wepActive: alive && s.wepActive,
    wepCapable: config.wepBoostFrac > 0,
    wepRequested: alive && controls.wepHeld,
    ...(alive ? flapsRow(own, damage?.levels ?? null) : {}),
    statusRows: alive ? landingRows(s, config, own.gearDown, own.serviceLeftS) : [],
    vneLevel: alive ? vneWarnLevel(s.iasMs, config) : 0,
    ammo: Math.round(own.ammoFrac * own.ammoMax),
    ammoMax: own.ammoMax,
    // osobny licznik ma tylko samolot z drugą grupą broni
    secondaryAmmo: own.secondaryAmmoMax > 0 ? Math.round(own.secondaryAmmoFrac * own.secondaryAmmoMax) : undefined,
    secondaryAmmoMax: own.secondaryAmmoMax > 0 ? own.secondaryAmmoMax : undefined,
    extraRows,
  };
}

export class OwnHud {
  private readonly hud = new Hud(requireEl('hud'), requireEl('stall-warning'), requireEl('horizon-disc'));
  private readonly horizon = requireEl('horizon');
  /** Sylwetka uszkodzeń własnego albo oglądanego samolotu. */
  private readonly silhouette = new DamageHud(requireEl('damage-hud'));

  update(game: Match, own: OwnPlane, dtS: number, controls: PilotControls, extraRows: readonly HudRow[]): void {
    const damage = game.ownView?.damage ?? null;
    own.updateInstruments(dtS, damage?.onFire ?? false);
    this.horizon.style.display = 'block';
    this.hud.update(instrumentData(own, damage, game.spectating, controls, extraRows));
    // także w spadającym wraku, żeby gracz do końca widział, co go dobiło (życzenie usera 2026-06-28)
    const { life } = own.predictor.sim.state;
    const inAir = (life === 'alive' || life === 'dying') && !game.spectating;
    this.showDamage(inAir ? damage : null, own.healthFrac);
  }

  /** null = bez sylwetki. */
  showDamage(damage: EntityDamage | null, healthFrac: number): void {
    this.silhouette.update(damage, healthFrac);
  }

  hide(): void {
    this.horizon.style.display = 'none';
    this.silhouette.setVisible(false);
  }
}
