import {
  ENGINE_HEAT_REDLINE,
  OVERHEAT_FAILURE_TIME_S,
  applyDamage,
  applyZoneHit,
  effectiveFlapIndex,
  flapRipWingDamageHp,
  flutterWingDamageHp,
  overheatDamageHp,
  stepFire,
  zoneLevels,
} from '@air-combat/shared';
import type { Players, ServerPlayer } from '../room/server-player';
import type { Losses } from './losses';

// Uszkodzenia, których nie zadaje pocisk w tym ticku: pożar, przegrzany silnik, drgania za prędkością graniczną i urwane klapy.

/**
 * Przepisuje poziomy stref z pełnego stanu uszkodzeń do bufora encji i podpina go pod
 * `sim.damageLevels`, gdy COKOLWIEK jest uszkodzone — inaczej null (fizyka tożsama, złote testy
 * nietknięte). Wołane przed ruchem (krok 0 step()), więc uszkodzenia z poprzedniego ticku działają
 * na lot tego ticku. Modyfikatory liczą się WYŁĄCZNIE z poziomów (2 bity/strefa); ten sam wkład
 * dostanie predykcja klienta w Części 3 (spójny reconcile, jak paliwo po v7).
 */
export function refreshDamageLevels(player: ServerPlayer): void {
  const levels = zoneLevels(player.plane.zones, player.damage, player.plane.damage, player.damageLevelsBuf);
  let any = false;
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! > 0) {
      any = true;
      break;
    }
  }
  player.sim.damageLevels = any ? levels : null;
}

/**
 * Maszyna stanów pożaru (faza 22), co tick po rozliczeniu trafień. Płonący płatowiec dostaje DoT do
 * integralności (health) i — po fireSelfExtinguishS — gaśnie sam (stepFire). Pożar może DOBIĆ
 * (health→0): wtedy wrak spada, kredyt dla podpalacza (jego pocisk wzniecił ogień). Tylko żywe encje:
 * wrak już opada (DoT do health bez sensu), a nietykalni po respawnie nie palą się (nie oberwą).
 */
export function stepFireDamage(players: Players, losses: Losses, dtS: number): void {
  for (const player of players.values()) {
    if (player.sim.state.life !== 'alive' || !player.damage.onFire) continue;
    const dot = stepFire(player.damage, player.plane.damage, dtS);
    if (dot > 0 && applyDamage(player.health, dot) === 'destroyed') burnDown(player, losses);
  }
}

/** Dobicie ogniem liczy się temu, kto ogień wzniecił: graczowi, działu albo nikomu (przegrzany silnik). */
function burnDown(victim: ServerPlayer, losses: Losses): void {
  if (victim.fireSelfInflicted) losses.recordLoss(victim, 'overheat');
  else if (!victim.fireFromAa && victim.fireStarterId >= 0) losses.recordLoss(victim, 'air', victim.fireStarterId);
  else losses.recordLoss(victim, 'flak');
}

/**
 * Przegrzanie silnika (co tick po ruchu), tylko dla LUDZI — boty przegrzania nie odczuwają poważnie
 * (życzenie usera 2026-06-30: temperatura im rośnie wg fizyki, ale konsekwencji nie ma). Dwa skutki
 * (decyzja usera: zostaw stopniowy + dodaj awarię):
 *  (a) STOPNIOWA utrata mocy — obrażenia STREFY 'silnik' proporcjonalne do przekroczenia czerwonej
 *      linii (poziom 1→2→3 = mid/low/0 ciągu); idą w HP strefy (nie w integralność), więc same nie
 *      zestrzeliwują.
 *  (b) Ukryty LICZNIK łącznego czasu lotu z przegrzanym silnikiem; po OVERHEAT_FAILURE_TIME_S (z
 *      przerwami) → katastrofalna AWARIA (triggerOverheatFailure): silnik staje + pożar.
 * engineHeatFrac liczy pilotStep autorytatywnie; klient predykuje tę samą temperaturę pod wskaźnik
 * HUD, a skutki (poziom strefy + bit pożaru) dostaje w snapshocie v8 → predykuje uszkodzony lot spójnie.
 */
export function stepOverheatDamage(players: Players, dtS: number): void {
  for (const player of players.values()) {
    if (player.sim.state.life !== 'alive' || player.isBot) continue;
    const heat = player.sim.state.engineHeatFrac;
    const dmg = overheatDamageHp(heat, player.plane, dtS);
    if (dmg > 0) {
      const engineIdx = player.plane.zones.findIndex((z) => z.role === 'engine');
      if (engineIdx >= 0) applyZoneHit(player.plane.zones, player.damage, engineIdx, dmg);
    }
    if (heat >= ENGINE_HEAT_REDLINE) {
      player.overheatAccumS += dtS;
      if (player.overheatAccumS >= OVERHEAT_FAILURE_TIME_S && !player.overheatFailed) {
        triggerOverheatFailure(player);
      }
    }
  }
}

/**
 * Katastrofalna awaria z przegrzania (po OVERHEAT_FAILURE_TIME_S łącznego lotu przegrzanym silnikiem,
 * decyzja usera 2026-06-30): strefa 'silnik' → 0 HP (poziom 3 → enginePowerFactor 0 = „silnik się
 * zatrzymuje"), plus POŻAR (DoT do integralności przez istniejący stepFireDamage). Pożar jest
 * SELF-INFLICTED — gdy dobije, nie kredytuje nikogo (cause 'overheat'), więc statystyki flaka/wroga
 * zostają czyste (pułapka pominięta w fazie 22 — teraz domknięta). Raz na życie (`overheatFailed`).
 */
function triggerOverheatFailure(player: ServerPlayer): void {
  player.overheatFailed = true;
  const engineIdx = player.plane.zones.findIndex((z) => z.role === 'engine');
  if (engineIdx >= 0) player.damage.zoneHp[engineIdx] = 0; // silnik staje (poziom 3)
  if (!player.damage.onFire) {
    player.damage.onFire = true;
    player.damage.fireTimerS = 0;
  }
  player.fireSelfInflicted = true;
  player.fireStarterId = -1;
  player.fireFromAa = false;
}

/** Obrażenia obu skrzydeł naraz; utrata któregokolwiek to rozpad konstrukcji, strata bez sprawcy. */
function damageWings(player: ServerPlayer, losses: Losses, dmg: number): void {
  const { zones } = player.plane;
  let destroyed = false;
  for (const role of ['wingL', 'wingR'] as const) {
    const i = zones.findIndex((z) => z.role === role);
    if (i >= 0 && applyZoneHit(zones, player.damage, i, dmg).zoneDestroyed) destroyed = true;
  }
  if (destroyed) losses.recordLoss(player, 'structure');
}

/**
 * Flutter / przekroczenie Vne (fizyka v2 R2, §6.2), co tick po ruchu — tylko dla LUDZI (jak
 * przegrzanie: boty konsekwencji nie odczuwają). Powyżej prędkości nieprzekraczalnej (IAS ≥ Vne)
 * drżenie strukturalne aplikuje obrażenia proporcjonalne do WZGLĘDNEGO przekroczenia (flutterWingDamageHp)
 * do OBU stref skrzydeł symetrycznie. Gdy którekolwiek skrzydło padnie (0 HP) → rozpad konstrukcji
 * (damageWings: wrak, cause 'structure', bez kredytu — śmierć z własnej winy). Skutek (poziom stref)
 * jedzie w snapshocie v8 → klient predykuje uszkodzony lot spójnie; ostrzeżenie HUD (vneWarnLevel) jest
 * czysto klienckie. Poniżej Vne dmg=0 → tania ścieżka (bez findIndex), sprawne skrzydła bez zmian.
 */
export function stepFlutterDamage(players: Players, losses: Losses, dtS: number): void {
  for (const player of players.values()) {
    if (player.sim.state.life !== 'alive' || player.isBot) continue;
    const dmg = flutterWingDamageHp(player.sim.state.iasMs, player.plane, dtS);
    if (dmg <= 0) continue;
    damageWings(player, losses, dmg);
  }
}

/**
 * Urwanie klap (fizyka v2 R3, §6.4), co tick po ruchu — tylko dla LUDZI (jak flutter/przegrzanie:
 * boty konsekwencji nie odczuwają). Gdy klapy są WYSUNIĘTE (efektywny indeks > 0 — czyli żądane i
 * jeszcze nieurwane) i IAS przekracza ripIas danej pozycji, drżenie mechanizacji aplikuje obrażenia
 * (flapRipWingDamageHp) do OBU stref skrzydeł. Gdy skrzydło osiągnie poziom FLAP_DISABLE_WING_LEVEL,
 * effectiveFlapIndex spada do 0 (klapy urwane trwale) i obrażenia ustają — mechanizm SAM się ogranicza
 * (normalnie skrzydła nie giną). Rzadki combo do 0 HP (już wcześniej postrzelone skrzydło) → rozpad
 * konstrukcji jak flutter (damageWings). Efektywny indeks liczony z `sim.state.flapIndex` (żądanie
 * gracza z tego ticku, ustawione w stepPilotedPlane) i `sim.damageLevels` (poziomy z początku ticku).
 */
export function stepFlapRipDamage(players: Players, losses: Losses, dtS: number): void {
  for (const player of players.values()) {
    if (player.sim.state.life !== 'alive' || player.isBot) continue;
    const effIndex = effectiveFlapIndex(player.sim.state.flapIndex, player.sim.damageLevels, player.plane);
    const dmg = flapRipWingDamageHp(effIndex, player.sim.state.iasMs, player.plane, dtS);
    if (dmg <= 0) continue;
    damageWings(player, losses, dmg);
  }
}
