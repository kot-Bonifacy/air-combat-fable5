import { ENGINE_HEAT_REDLINE, ENGINE_HEAT_WARN, type StallPhase } from '@air-combat/shared';
import { t } from './i18n';
import { el, text } from './menu/menu-parts';

/** Barwa z hud.css: dobrze, uwaga, źle. */
export type HudTone = 'good' | 'warn' | 'bad';

/** Wiersz przyrządów; napisy są już przetłumaczone. */
export interface HudRow {
  label: string;
  value: string;
  unit?: string;
  /** Dopisek za wartością: ostrzeżenie albo stan. */
  note?: string;
  /** Barwa wartości i dopisku. */
  tone?: HudTone;
  /** Odstęp nad wierszem. */
  apart?: boolean;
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
  statusRows: readonly HudRow[];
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
  extraRows: readonly HudRow[];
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

/** Żółty od progu „gorąco” (silnik zaczyna się przegrzewać), czerwony od czerwonej linii. */
function engineTempTone(engineHeat01: number): HudTone | undefined {
  if (engineHeat01 >= ENGINE_HEAT_REDLINE) return 'bad';
  return engineHeat01 >= ENGINE_HEAT_WARN ? 'warn' : undefined;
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
 * Wiersz FPS. Poniżej progu pokazuje na zmianę (wolno, ~2,5 s na stan) liczbę klatek i ostrzeżenie o zbyt słabej
 * karcie graficznej. fps≤0 (przed pierwszym pomiarem) → bez ostrzeżenia.
 */
export function fpsHudRow(fps: number): HudRow {
  const low = fps > 0 && fps < LOW_FPS_THRESHOLD;
  const showCount = !low || Date.now() % LOW_FPS_BLINK_MS < LOW_FPS_BLINK_MS / 2;
  return { label: 'fps', value: showCount ? String(fps) : t('hud.lowFps'), tone: low ? 'warn' : undefined };
}

const PITCH_PX_PER_RAD = 120;
/** Dalej karta horyzontu nie zakrywa już okna tarczy: połowa karty (156 px) minus promień okna (56 px). */
const PITCH_MAX_PX = 100;

function ammoRow(label: string, ammo: number, ammoMax: number): HudRow {
  const note = ammoWarning(ammo, ammoMax);
  return { label, value: String(ammo), unit: `/ ${String(ammoMax)}`, note, tone: ammo === 0 ? 'bad' : note ? 'warn' : undefined };
}

function rowElement(row: HudRow): HTMLElement {
  const root = el('div', `hud-row${row.apart ? ' is-apart' : ''}${row.tone ? ` is-${row.tone}` : ''}`);
  const value = text('span', 'hud-value', row.value);
  if (row.unit) value.append(text('span', 'hud-unit', ` ${row.unit}`));
  if (row.note) value.append(text('span', 'hud-note', row.note));
  root.append(text('span', 'hud-label', row.label), value);
  return root;
}

/**
 * HUD gracza (faza 3): IAS, wysokość, throttle, G, ostrzeżenie przeciągnięcia,
 * sztuczny horyzont. Czysty DOM/CSS — bez zależności od renderera.
 */
export class Hud {
  private readonly textEl: HTMLElement;
  /** Treść ostatnio narysowanych wierszy: DOM zmienia się tylko razem z nią. */
  private drawn = '';
  private readonly warningEl: HTMLElement;
  private readonly horizonDiscEl: HTMLElement;

  constructor(textEl: HTMLElement, warningEl: HTMLElement, horizonDiscEl: HTMLElement) {
    this.textEl = textEl;
    this.warningEl = warningEl;
    this.horizonDiscEl = horizonDiscEl;
  }

  private instrumentRows(data: HudData): HudRow[] {
    // Vne (rozpad konstrukcji) ma pierwszeństwo nad sztywnymi lotkami; oba wynikają z prędkości
    const speedNote = vneWarning(data.vneLevel) || aileronWarning(data.rollAuthority01);
    const speedBad = data.vneLevel >= 2 || (data.vneLevel === 0 && data.rollAuthority01 < AILERON_CONCRETE_FRAC);
    const rows: HudRow[] = [
      {
        label: 'IAS',
        value: data.iasKmh.toFixed(0),
        unit: 'km/h',
        note: speedNote,
        tone: speedNote ? (speedBad ? 'bad' : 'warn') : undefined,
      },
      { label: 'TAS', value: data.tasKmh.toFixed(0), unit: 'km/h' },
      { label: t('hud.alt'), value: data.altM.toFixed(0), unit: 'm' },
      { label: t('hud.climb'), value: varioValue(data.verticalSpeedMs), unit: 'm/s' },
      this.throttleRow(data),
    ];
    if (data.flapsLabel !== undefined)
      rows.push({ label: t('hud.flaps'), value: data.flapsLabel, tone: data.flapsTorn ? 'bad' : undefined });
    rows.push(
      ...data.statusRows,
      {
        label: t('hud.temp'),
        value: data.engineTempC.toFixed(0),
        unit: '°C',
        note: engineTempWarning(data.engineHeat01),
        tone: engineTempTone(data.engineHeat01),
      },
      {
        label: t('hud.fuel'),
        value: (data.fuel01 * 100).toFixed(0),
        unit: '%',
        note: fuelWarning(data.fuel01),
        tone: data.fuel01 <= 0 ? 'bad' : data.fuel01 <= LOW_FUEL_RATIO ? 'warn' : undefined,
      },
    );
    // sufit od pilota (G-LOC) pokazujemy tylko, gdy realnie ogranicza poniżej fizyki
    const gLoc = data.gLimitG < data.nAvailG - 0.1 && data.blackoutFactor > 0.02;
    rows.push(
      {
        label: 'n',
        value: data.nG.toFixed(1),
        unit: 'G',
        note: gLoc ? `G-LOC ${data.gLimitG.toFixed(1)} G` : undefined,
        tone: gLoc ? 'warn' : undefined,
      },
      { label: t('hud.ctrl'), value: t(data.controlMode === 'mysz' ? 'hud.mouse' : 'hud.keyboard') },
      ammoRow(t('hud.ammo'), data.ammo, data.ammoMax),
    );
    // osobny licznik grupy wtórnej (działko 20 mm) — tylko gdy samolot ją ma
    if (data.secondaryAmmo !== undefined && data.secondaryAmmoMax !== undefined)
      rows.push(ammoRow(data.secondaryLabel ?? '20 mm', data.secondaryAmmo, data.secondaryAmmoMax));
    rows.push(...data.extraRows);
    return rows;
  }

  private throttleRow(data: HudData): HudRow {
    const row: HudRow = { label: t('hud.throttle'), value: (data.throttle01 * 100).toFixed(0), unit: '%' };
    if (engineCutting(data.feedPower01)) return { ...row, note: t('hud.warn.engineCut'), tone: 'bad' };
    if (data.wepActive) return { ...row, note: 'WEP', tone: 'warn' };
    // samolot bez WEP: dopisek tylko, gdy gracz trzyma L.Shift, żeby zrozumiał, że nie warto (zgł. usera)
    if (!data.wepCapable && data.wepRequested) return { ...row, note: t('hud.noWep') };
    return row;
  }

  update(data: HudData): void {
    const rows = this.instrumentRows(data);
    const content = JSON.stringify(rows);
    if (content !== this.drawn) {
      this.drawn = content;
      this.textEl.replaceChildren(...rows.map(rowElement));
    }

    const cutting = engineCutting(data.feedPower01);
    if (data.stallPhase === 'stalled') {
      this.warningEl.textContent = t('hud.big.stall');
      this.warningEl.className = 'is-bad';
      // miganie sterowane czasem — bez timerów, HUD odświeżany co klatkę
      this.warningEl.style.opacity = Date.now() % 500 < 300 ? '1' : '0.25';
    } else if (cutting && data.vneLevel < 2) {
      // przed drganiami: samo pchanie potrafi je wywołać, a gracz ma wiedzieć, czemu zgasł silnik
      this.warningEl.textContent = t('hud.big.engineCut');
      this.warningEl.className = 'is-bad';
      this.warningEl.style.opacity = Date.now() % 400 < 240 ? '1' : '0.4';
    } else if (data.stallPhase === 'buffet') {
      this.warningEl.textContent = t('hud.big.buffet');
      this.warningEl.className = 'is-warn';
      this.warningEl.style.opacity = String(0.35 + 0.65 * data.buffetIntensity);
    } else if (data.vneLevel >= 2) {
      // przekroczona Vne: drżenie strukturalne urywa skrzydła (śmierć w sekundy) — najpilniejsze
      // po przeciągnięciu/buffecie (reżimy rozłączne: stall = mała V, flutter = duża V). Miga szybko.
      this.warningEl.textContent = t('hud.big.vne');
      this.warningEl.className = 'is-bad';
      this.warningEl.style.opacity = Date.now() % 400 < 240 ? '1' : '0.25';
    } else if (data.blackoutFactor > 0.05) {
      // szarzenie od przeciążenia (G-LOC) — stall ma priorytet (inny reżim prędkości)
      this.warningEl.textContent = t('hud.big.greyout');
      this.warningEl.className = 'is-warn';
      this.warningEl.style.opacity = String(0.35 + 0.6 * data.blackoutFactor);
    } else if (data.redoutFactor > 0.05) {
      this.warningEl.textContent = t('hud.big.redout');
      this.warningEl.className = 'is-warn';
      this.warningEl.style.opacity = String(0.35 + 0.6 * data.redoutFactor);
    } else if (data.engineHeat01 >= ENGINE_HEAT_REDLINE) {
      // przegrzanie: silnik bierze realne obrażenia — zmniejsz gaz (miganie jak przy stallu)
      this.warningEl.textContent = t('hud.big.overheat');
      this.warningEl.className = 'is-bad';
      this.warningEl.style.opacity = Date.now() % 600 < 360 ? '1' : '0.3';
    } else if (data.fuel01 <= 0) {
      // pusty bak — silnik zgasł (najniższy priorytet ostrzeżeń, ale stale widoczne)
      this.warningEl.textContent = t('hud.big.noFuel');
      this.warningEl.className = 'is-bad';
      this.warningEl.style.opacity = '1';
    } else {
      this.warningEl.textContent = '';
      this.warningEl.style.opacity = '0';
    }

    const bankDeg = (data.bankRad * 180) / Math.PI;
    const pitchPx = Math.max(-PITCH_MAX_PX, Math.min(PITCH_MAX_PX, data.pitchRad * PITCH_PX_PER_RAD));
    // dysk obraca się PRZECIWNIE do przechylenia i przesuwa zgodnie z pochyleniem
    this.horizonDiscEl.style.transform = `rotate(${(-bankDeg).toFixed(2)}deg) translateY(${pitchPx.toFixed(1)}px)`;
  }
}
