import { ENGINE_HEAT_REDLINE, ENGINE_HEAT_WARN, type StallPhase } from '@air-combat/shared';
import { t } from './i18n';

/** Wiersz HUD-u z własnym kolorem; treść jest już przetłumaczona. */
export interface HudStatusRow {
  label: string;
  value: string;
  color?: string;
}

export interface HudData {
  iasKmh: number;
  tasKmh: number;
  altM: number;
  /**
   * Prędkość pionowa (wariometr) [m/s], + w górę. Uwidacznia wymianę wysokość↔prędkość:
   * w ostrym zakręcie na suficie G-LOC samolot zniża się, a IAS stoi/rośnie — bez tego
   * wiersza gracz „nie widzi", że traci energię całkowitą (½mV²+mgh) przez utratę wysokości.
   */
  verticalSpeedMs: number;
  throttle01: number;
  nG: number;
  nAvailG: number;
  /** Sufit dodatniego G od tolerancji pilota (G-LOC); < nAvailG, gdy zmęczenie G gryzie. */
  gLimitG: number;
  /** Intensywność zaciemnienia 0..1 (greyout) — do ostrzeżenia tekstowego. */
  blackoutFactor: number;
  /** Intensywność czerwienienia obrazu 0..1 od ujemnego G (redout). */
  redoutFactor: number;
  /** Część mocy, na jaką starcza paliwa w gaźniku (ujemne G); < 1 = silnik przerywa. */
  feedPower01: number;
  stallPhase: StallPhase;
  buffetIntensity: number;
  /** Przechylenie [rad], + w prawo (do sztucznego horyzontu). */
  bankRad: number;
  /** Pochylenie nosa nad horyzont [rad]. */
  pitchRad: number;
  controlMode: 'mysz' | 'klawiatura';
  /**
   * Bieżący autorytet lotek 0..1: maxRollRate(IAS) / szczyt krzywej rollRateCurve.
   * Uczy mechaniki sztywnienia lotek z prędkością (kanoniczna słabość A6M2 — przy
   * 430+ km/h zostaje ~15% szczytu): HUD dopisuje ostrzeżenie przy wierszu IAS,
   * bo to prędkość jest przyczyną i lekarstwem (zwolnij → stery wracają).
   */
  rollAuthority01: number;
  /** Zapas paliwa 0..1 (pełny bak = 1). Przy 0 silnik zgasł — HUD ostrzega. */
  fuel01: number;
  /**
   * Temperatura silnika względem czerwonej linii (0=zimny, 1=czerwona linia, >1=przegrzewa się i
   * bierze obrażenia). Bezwymiarowa — steruje KOLOREM wiersza temp. (żółty od „gorąco", czerwony od
   * czerwonej linii) i pełnoekranowym ostrzeżeniem; wyświetlana wartość °C jest osobno (engineTempC).
   */
  engineHeat01: number;
  /** Temperatura silnika w °C do wyświetlenia (per samolot, z engineDisplayTempC). */
  engineTempC: number;
  /** WEP (dopalacz, fizyka v2 R2) aktywny — HUD dopisuje znacznik „WEP" przy wierszu gazu. */
  wepActive: boolean;
  /** Czy samolot MA WEP (Zero/Sakae: brak). Gdy false i gracz PRÓBUJE WEP → wyszarzone „bez WEP". */
  wepCapable: boolean;
  /** Czy gracz PRÓBUJE włączyć WEP (trzyma L.Shift na pełnym gazie). Dla samolotu bez WEP pokazuje „bez WEP"
   *  TYLKO w tej chwili (nie stale przy 100% gazu) — uczy, że nie warto trzymać Shifta (zgł. usera). */
  wepRequested: boolean;
  /** Etykieta pozycji klap (fizyka v2 R3): już ZLOKALIZOWANA nazwa pozycji („pełne"/„full") gdy
   *  wysunięte, albo napis „urwane" (t('hud.flaps.torn')) gdy urwane; undefined = schowane (wiersz
   *  „klapy" ukryty). Kolor (czerwień urwania) steruje osobny bool `flapsTorn` — po lokalizacji nie
   *  da się już wywnioskować urwania z porównania tekstu. */
  flapsLabel?: string;
  /** Czy klapy urwane (poziom uszkodzenia skrzydła) — wiersz „klapy" na czerwono. */
  flapsTorn?: boolean;
  /** Wiersze o podwoziu i obsłudze na lotnisku (`landing-hud.ts`). */
  statusRows: readonly HudStatusRow[];
  /**
   * Poziom ostrzeżenia Vne (prędkość nieprzekraczalna): 0 poniżej progu, 1 zbliżanie (ostrzeżenie
   * przy IAS), 2 przekroczenie — drżenie strukturalne (flutter) urywa skrzydła. Steruje sufiksem
   * przy IAS i pełnoekranowym alarmem; przyczyną i lekarstwem jest prędkość (zwolnij).
   */
  vneLevel: 0 | 1 | 2;
  /** Pozostała amunicja (suma luf). */
  ammo: number;
  /** Pełny zapas amunicji (do wyróżnienia stanu niskiego). */
  ammoMax: number;
  /** Osobny licznik amunicji grupy wtórnej (np. działko 20 mm Bf 109); pomijany, gdy undefined. */
  secondaryAmmo?: number;
  /** Pełny zapas grupy wtórnej (do wyróżnienia stanu niskiego). */
  secondaryAmmoMax?: number;
  /** Etykieta wiersza grupy wtórnej (np. „20 mm"). */
  secondaryLabel?: string;
  extraLines: readonly string[];
}

/** Poniżej tego ułamka szczytowego roll rate lotki są wyraźnie sztywne (ostrzeżenie przy IAS). */
export const AILERON_STIFF_FRAC = 0.45;
/** Poniżej tego ułamka lotki są praktycznie zabetonowane (mocniejsze ostrzeżenie). */
export const AILERON_CONCRETE_FRAC = 0.2;

/** Sufiks ostrzeżenia o sztywnieniu lotek z prędkością — dopisywany do wiersza IAS,
 *  bo przyczyną (i lekarstwem) jest prędkość: zwolnij, a stery wracają. */
export function aileronWarning(rollAuthority01: number): string {
  if (rollAuthority01 < AILERON_CONCRETE_FRAC) return t('hud.warn.aileronsLocked');
  if (rollAuthority01 < AILERON_STIFF_FRAC) return t('hud.warn.aileronsStiff');
  return '';
}

/** Sufiks ostrzeżenia Vne (prędkość nieprzekraczalna) przy wierszu IAS — jak sztywnienie lotek,
 *  przyczyną i lekarstwem jest prędkość. Poziom 2 (przekroczenie: flutter urywa skrzydła) ma
 *  PIERWSZEŃSTWO nad ostrzeżeniem o sztywnych lotkach (rozpad konstrukcji ważniejszy). */
export function vneWarning(vneLevel: 0 | 1 | 2): string {
  if (vneLevel >= 2) return t('hud.warn.vneTear');
  if (vneLevel >= 1) return t('hud.warn.vne');
  return '';
}

/** Próg ostrzeżenia o niskiej amunicji (udział pełnego zapasu). */
export const LOW_AMMO_RATIO = 0.15;

/** Sufiks ostrzeżenia o stanie amunicji (puste / mało) — wspólny dla broni głównej i wtórnej. */
function ammoWarning(ammo: number, ammoMax: number): string {
  if (ammo === 0) return t('hud.warn.ammoEmpty');
  if (ammo <= ammoMax * LOW_AMMO_RATIO) return t('hud.warn.low');
  return '';
}

/** Czy gaźnik opróżniony ujemnym G odbiera już odczuwalną część mocy (Spitfire, Zero). */
export function engineCutting(feedPower01: number): boolean {
  return feedPower01 < 0.9;
}

/** Próg paliwa, poniżej którego HUD ostrzega o niskim baku (udział pełnego baku). */
export const LOW_FUEL_RATIO = 0.15;

/** Sufiks ostrzeżenia o stanie paliwa (silnik zgasł / mało). */
function fuelWarning(fuel01: number): string {
  if (fuel01 <= 0) return t('hud.warn.fuelEmpty');
  if (fuel01 <= LOW_FUEL_RATIO) return t('hud.warn.low');
  return '';
}

/** Sufiks ostrzeżenia o przegrzaniu (sam próg „gorąco" sygnalizuje teraz ŻÓŁTY kolor wiersza —
 *  napis „! gorąco !" usunięty na życzenie usera 2026-06-30; przy przegrzaniu zostaje „*** PRZEGRZANIE ***"). */
function engineTempWarning(engineHeat01: number): string {
  return engineHeat01 >= ENGINE_HEAT_REDLINE ? t('hud.warn.overheat') : '';
}

/**
 * Kolor wiersza temperatury silnika (życzenie usera 2026-06-30): ŻÓŁTY od progu „gorąco" (silnik
 * zaczyna się przegrzewać), CZERWONY od czerwonej linii (przegrzany). null poniżej progu → wiersz
 * dziedziczy domyślny kolor HUD.
 */
function engineTempColor(engineHeat01: number): string | null {
  if (engineHeat01 >= ENGINE_HEAT_REDLINE) return '#ff5a4d';
  if (engineHeat01 >= ENGINE_HEAT_WARN) return '#ffd24a';
  return null;
}

/** Minimalny escape HTML — wiersze HUD trafiają do innerHTML (kolorowany wiersz temp.), a treść jest
 *  w pełni kontrolowana (liczby/etykiety), ale escapujemy defensywnie, gdyby kiedyś doszedł tekst. */
function escHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
}

/** Martwa strefa wariometru [m/s] — poniżej |tego| lot ~poziomy, pokazujemy „·" zamiast
 *  migotania strzałki kierunku przy drobnym szumie prędkości pionowej. */
const VARIO_DEADBAND_MS = 0.5;

/** Wartość wariometru: strzałka kierunku (▲ wznoszenie / ▼ opadanie / · poziom) + |wartość|. */
function varioValue(verticalSpeedMs: number): string {
  const arrow =
    verticalSpeedMs > VARIO_DEADBAND_MS ? '▲' : verticalSpeedMs < -VARIO_DEADBAND_MS ? '▼' : '·';
  return `${arrow} ${Math.abs(verticalSpeedMs).toFixed(0)}`;
}

/** Próg, poniżej którego HUD ostrzega, że karta graficzna jest za słaba [fps]. */
export const LOW_FPS_THRESHOLD = 30;
/** Pełny cykl naprzemiennego ostrzeżenia o niskim FPS [ms] — celowo wolny (po połowie cyklu
 *  liczba klatek / komunikat), żeby nie migało zbyt szybko (życzenie usera 2026-06-21). */
const LOW_FPS_BLINK_MS = 5000;

/**
 * Wiersz FPS do HUD (extraLines). Powyżej progu pokazuje samą liczbę; poniżej miga
 * NAPRZEMIENNIE (wolno, ~2,5 s na stan) liczbą klatek i ostrzeżeniem o zbyt słabej karcie
 * graficznej. fps≤0 (przed pierwszym pomiarem) → bez ostrzeżenia. Sterowane zegarem
 * (HUD odświeżany co klatkę) — bez timerów.
 */
export function fpsHudLine(fps: number): string {
  const fpsRow = hudRow('fps', String(fps));
  if (fps <= 0 || fps >= LOW_FPS_THRESHOLD) return fpsRow;
  return Date.now() % LOW_FPS_BLINK_MS < LOW_FPS_BLINK_MS / 2 ? fpsRow : t('hud.lowFps');
}

const PITCH_PX_PER_RAD = 120;

/** Szerokość kolumny etykiety [znaki] — mieści najdłuższą („podwozie") z odstępem; wartości
 *  zaczynają się w tej samej kolumnie dla każdego wiersza (monospace, white-space: pre). */
const LABEL_W = 9;

/** Wiersz HUD: etykieta (stała szerokość) + wartość wyrównana do LEWEJ + jednostka.
 *  Lewy brzeg wartości jest wspólny dla wszystkich wierszy — także tekstowych (np. „mysz”). */
export function hudRow(label: string, value: string, unit = ''): string {
  return `${label.padEnd(LABEL_W)}${value}${unit ? ` ${unit}` : ''}`;
}

/**
 * HUD gracza (faza 3): IAS, wysokość, throttle, G, ostrzeżenie przeciągnięcia,
 * sztuczny horyzont. Czysty DOM/CSS — bez zależności od renderera.
 */
export class Hud {
  private readonly textEl: HTMLElement;
  private readonly warningEl: HTMLElement;
  private readonly horizonDiscEl: HTMLElement;

  constructor(textEl: HTMLElement, warningEl: HTMLElement, horizonDiscEl: HTMLElement) {
    this.textEl = textEl;
    this.warningEl = warningEl;
    this.horizonDiscEl = horizonDiscEl;
  }

  update(data: HudData): void {
    // sufit od pilota (G-LOC) pokazujemy tylko, gdy realnie ogranicza poniżej fizyki
    const gLocText =
      data.gLimitG < data.nAvailG - 0.1 && data.blackoutFactor > 0.02
        ? `   G-LOC ${data.gLimitG.toFixed(1)} G`
        : '';
    const ammoWarn = ammoWarning(data.ammo, data.ammoMax);
    // osobny licznik grupy wtórnej (działko 20 mm Bf 109) — tylko gdy samolot ją ma
    const secondaryRow =
      data.secondaryAmmo !== undefined && data.secondaryAmmoMax !== undefined
        ? hudRow(data.secondaryLabel ?? '20 mm', String(data.secondaryAmmo), `/ ${String(data.secondaryAmmoMax)}`) +
          ammoWarning(data.secondaryAmmo, data.secondaryAmmoMax)
        : null;
    // wiersz temperatury w °C — kolor (żółty/czerwony) niesie ostrzeżenie o przegrzaniu, więc renderujemy
    // go jako kolorowany <span> (reszta HUD to zwykły tekst). Stąd cały blok idzie przez innerHTML z escape.
    const tempLine = hudRow(t('hud.temp'), data.engineTempC.toFixed(0), '°C') + engineTempWarning(data.engineHeat01);
    const tempColor = engineTempColor(data.engineHeat01);
    const tempHtml = tempColor ? `<span style="color:${tempColor}">${escHtml(tempLine)}</span>` : escHtml(tempLine);
    // wiersz gazu z markerem WEP: aktywny WEP na bursztynowo (pop = „dopalacz włączony"), a gdy samolot
    // NIE ma WEP, a gracz PRÓBUJE go włączyć (trzyma L.Shift) — wyszarzone „bez WEP" TYLKO w tej chwili
    // (nie stale przy 100% gazu), żeby gracz zrozumiał, że nie warto trzymać Shifta (Zero; zgł. usera)
    const throttleBase = hudRow(t('hud.throttle'), (data.throttle01 * 100).toFixed(0), '%');
    const cutting = engineCutting(data.feedPower01);
    const throttleHtml = cutting
      ? `<span style="color:#ff5a4d">${escHtml(throttleBase + t('hud.warn.engineCut'))}</span>`
      : data.wepActive
        ? escHtml(throttleBase) + '<span style="color:#ffd24a">   WEP</span>'
        : !data.wepCapable && data.wepRequested
          ? escHtml(throttleBase) + `<span style="color:#6a7a86">   ${escHtml(t('hud.noWep'))}</span>`
          : escHtml(throttleBase);
    // wiersz klap (R3) — tylko gdy wysunięte lub urwane; napis „urwane" na czerwono (utrata mechanizacji)
    const flapsHtml =
      data.flapsLabel === undefined
        ? null
        : data.flapsTorn
          ? `<span style="color:#ff5a4d">${escHtml(hudRow(t('hud.flaps'), data.flapsLabel))}</span>`
          : escHtml(hudRow(t('hud.flaps'), data.flapsLabel));
    const statusHtml = data.statusRows.map(({ label, value, color }) => {
      const text = escHtml(hudRow(label, value));
      return color ? `<span style="color:${color}">${text}</span>` : text;
    });
    this.textEl.innerHTML = [
      // Vne (rozpad konstrukcji) ma pierwszeństwo nad sztywnymi lotkami — oba wynikają z prędkości
      escHtml(
        hudRow('IAS', data.iasKmh.toFixed(0), 'km/h') +
          (vneWarning(data.vneLevel) || aileronWarning(data.rollAuthority01)),
      ),
      escHtml(hudRow('TAS', data.tasKmh.toFixed(0), 'km/h')),
      escHtml(hudRow(t('hud.alt'), data.altM.toFixed(0), 'm')),
      escHtml(hudRow(t('hud.climb'), varioValue(data.verticalSpeedMs), 'm/s')),
      throttleHtml,
      ...(flapsHtml !== null ? [flapsHtml] : []),
      ...statusHtml,
      tempHtml,
      escHtml(hudRow(t('hud.fuel'), (data.fuel01 * 100).toFixed(0), '%') + fuelWarning(data.fuel01)),
      escHtml(hudRow('n', data.nG.toFixed(1), 'G') + gLocText),
      escHtml(hudRow(t('hud.ctrl'), data.controlMode === 'mysz' ? t('hud.mouse') : t('hud.keyboard'))),
      escHtml(hudRow(t('hud.ammo'), String(data.ammo), `/ ${String(data.ammoMax)}`) + ammoWarn),
      ...(secondaryRow !== null ? [escHtml(secondaryRow)] : []),
      ...data.extraLines.map(escHtml),
    ].join('\n');

    if (data.stallPhase === 'stalled') {
      this.warningEl.textContent = t('hud.big.stall');
      this.warningEl.className = 'stall';
      // miganie sterowane czasem — bez timerów, HUD odświeżany co klatkę
      this.warningEl.style.opacity = Date.now() % 500 < 300 ? '1' : '0.25';
    } else if (cutting && data.vneLevel < 2) {
      // przed drganiami: samo pchanie potrafi je wywołać, a gracz ma wiedzieć, czemu zgasł silnik
      this.warningEl.textContent = t('hud.big.engineCut');
      this.warningEl.className = 'stall';
      this.warningEl.style.opacity = Date.now() % 400 < 240 ? '1' : '0.4';
    } else if (data.stallPhase === 'buffet') {
      this.warningEl.textContent = t('hud.big.buffet');
      this.warningEl.className = 'buffet';
      this.warningEl.style.opacity = String(0.35 + 0.65 * data.buffetIntensity);
    } else if (data.vneLevel >= 2) {
      // przekroczona Vne: drżenie strukturalne urywa skrzydła (śmierć w sekundy) — najpilniejsze
      // po przeciągnięciu/buffecie (reżimy rozłączne: stall = mała V, flutter = duża V). Miga szybko.
      this.warningEl.textContent = t('hud.big.vne');
      this.warningEl.className = 'stall';
      this.warningEl.style.opacity = Date.now() % 400 < 240 ? '1' : '0.25';
    } else if (data.blackoutFactor > 0.05) {
      // szarzenie od przeciążenia (G-LOC) — stall ma priorytet (inny reżim prędkości)
      this.warningEl.textContent = t('hud.big.greyout');
      this.warningEl.className = 'buffet';
      this.warningEl.style.opacity = String(0.35 + 0.6 * data.blackoutFactor);
    } else if (data.redoutFactor > 0.05) {
      this.warningEl.textContent = t('hud.big.redout');
      this.warningEl.className = 'buffet';
      this.warningEl.style.opacity = String(0.35 + 0.6 * data.redoutFactor);
    } else if (data.engineHeat01 >= ENGINE_HEAT_REDLINE) {
      // przegrzanie: silnik bierze realne obrażenia — zmniejsz gaz (miganie jak przy stallu)
      this.warningEl.textContent = t('hud.big.overheat');
      this.warningEl.className = 'stall';
      this.warningEl.style.opacity = Date.now() % 600 < 360 ? '1' : '0.3';
    } else if (data.fuel01 <= 0) {
      // pusty bak — silnik zgasł (najniższy priorytet ostrzeżeń, ale stale widoczne)
      this.warningEl.textContent = t('hud.big.noFuel');
      this.warningEl.className = 'stall';
      this.warningEl.style.opacity = '1';
    } else {
      this.warningEl.textContent = '';
      this.warningEl.style.opacity = '0';
    }

    const bankDeg = (data.bankRad * 180) / Math.PI;
    const pitchPx = data.pitchRad * PITCH_PX_PER_RAD;
    // dysk obraca się PRZECIWNIE do przechylenia i przesuwa zgodnie z pochyleniem
    this.horizonDiscEl.style.transform = `rotate(${(-bankDeg).toFixed(2)}deg) translateY(${pitchPx.toFixed(1)}px)`;
  }
}
