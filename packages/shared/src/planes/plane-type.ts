import { NetError, PlaneConfigError } from '../errors';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from './loader';

// Rejestr typów samolotów (faza 19b). Drugi samolot (Bf 109) wymaga, by KAŻDA encja
// niosła swój typ: serwer trzyma per-gracz konfigurację, klient wybiera mesh/HUD, a
// protokół v4 koduje typ jednym bajtem w snapshocie. Identyfikatory i ich KOLEJNOŚĆ są
// częścią formatu binarnego — patrz PLANE_TYPES.

/**
 * Kolejność = kod na drucie (bajt typu w snapshocie, protokół v4). NIE zmieniać kolejności
 * ani nie usuwać wpisów bez bumpu protokołu — indeks jest częścią formatu binarnego.
 * 'zero' DOPISANY NA KOŃCU (kod 2) przy bumpie v9 — stary klient nie zna kodu 2 (dekoder
 * rzuciłby NetError w locie), stąd bump wersji zamiast cichego dodania.
 */
export const PLANE_TYPES = ['spitfire', 'bf109', 'zero'] as const;

/** Typ samolotu wybieralny przez gracza (faza 19). Stabilny identyfikator w protokole. */
export type PlaneType = (typeof PLANE_TYPES)[number];

/** Domyślny typ (Spitfire — pierwszy samolot, parytet z SP); fallback walidacji wejścia z sieci. */
export const DEFAULT_PLANE_TYPE: PlaneType = 'spitfire';

interface PlaneTypeInfo {
  config: PlaneConfig;
  /** Krótka etykieta do HUD przy markerze wroga i do lobby (np. „Spitfire", „Bf 109"). */
  label: string;
  /** Pełna nazwa wariantu do karty wyboru w poczekalni (np. „Spitfire Mk IIa"). */
  fullName: string;
  /** Skrót uzbrojenia do karty (np. „8× .303 (7,7 mm)"). */
  weapons: string;
}

// Etykiety UI, nie strojenie fizyki (liczby żyją w JSON — niezmiennik nr 3). Opisy samolotów są po stronie klienta (i18n).
const PLANE_INFO: Record<PlaneType, PlaneTypeInfo> = {
  spitfire: {
    config: SPITFIRE_MK2,
    label: 'Spitfire',
    fullName: 'Spitfire Mk IIa',
    weapons: '8× .303 (7,7 mm)',
  },
  bf109: {
    config: BF109_E,
    label: 'Bf 109',
    fullName: 'Bf 109 E-3',
    weapons: '2× MG 17 + 2× 20 mm',
  },
  zero: {
    config: A6M2_ZERO,
    label: 'Zero',
    fullName: 'A6M2 Zero model 21',
    weapons: '2× 7,7 mm + 2× 20 mm',
  },
};

/** Konfiguracje ze wszystkimi uzbrojeniami: 0 = podstawowe, dalej `loadouts` z JSON. */
export function withLoadouts(plane: PlaneConfig): readonly PlaneConfig[] {
  const others = plane.loadouts ?? [];
  return [plane, ...others.map(({ armament, massKg = plane.massKg }) => ({ ...plane, armament, massKg }))];
}

const CONFIGS = new Map(PLANE_TYPES.map((type) => [type, withLoadouts(PLANE_INFO[type].config)]));

/**
 * Konfiguracja fizyki i uzbrojenia danego typu. Wołać raz na życie samolotu (serwer przy odrodzeniu, klient w `PlaneView` i `OwnPlane`),
 * a broń czytać dalej z wyniku, bo sam typ nie mówi, z którym wariantem samolot leci.
 */
export function planeConfigOf(type: PlaneType, loadout = 0): PlaneConfig {
  const config = CONFIGS.get(type)?.[loadout];
  if (!config) throw new PlaneConfigError(`${type}: nie ma uzbrojenia nr ${String(loadout)}`);
  return config;
}

/** Krótka etykieta typu do UI (HUD przy markerze, lobby). */
export function planeLabelOf(type: PlaneType): string {
  return PLANE_INFO[type].label;
}

/** Dane karty wyboru samolotu w poczekalni (nazwa, uzbrojenie). Czysto UI. */
export interface PlaneCardInfo {
  type: PlaneType;
  label: string;
  fullName: string;
  weapons: string;
}

/** Pełny opis typu do karty wyboru w poczekalni (faza: karty samolotów 2026-06-26). */
export function planeCardInfoOf(type: PlaneType): PlaneCardInfo {
  const i = PLANE_INFO[type];
  return {
    type,
    label: i.label,
    fullName: i.fullName,
    weapons: i.weapons,
  };
}

/** Typ → kod bajtowy (snapshot v4). Rzuca NetError dla nieznanego typu (programistyczny błąd). */
export function planeTypeToCode(type: PlaneType): number {
  const i = PLANE_TYPES.indexOf(type);
  if (i < 0) throw new NetError(`nieznany typ samolotu: ${type}`);
  return i;
}

/** Kod bajtowy → typ (dekodowanie snapshotu). Rzuca NetError dla kodu spoza zakresu. */
export function planeTypeFromCode(code: number): PlaneType {
  const t = PLANE_TYPES[code];
  if (!t) throw new NetError(`nieznany kod typu samolotu: ${String(code)}`);
  return t;
}

/** Walidacja wyboru z sieci (niezmiennik nr 11): nieznana wartość → domyślny Spitfire. */
export function clampPlaneType(raw: unknown): PlaneType {
  return PLANE_TYPES.includes(raw as PlaneType) ? (raw as PlaneType) : DEFAULT_PLANE_TYPE;
}

// Uwaga: do 2026-06-25 istniały tu planeTypeForTeam/teamForPlaneType, które wiązały typ samolotu
// ze stroną w trybie drużynowym (Spitfire↔Alianci, Bf 109↔Oś). Decyzja użytkownika 2026-06-25:
// drużyna i samolot są ROZDZIELONE (gracz wybiera jedno i drugie niezależnie, dowolny samolot w
// dowolnej drużynie), więc to sprzężenie zostało usunięte. Drużynę wybiera gracz osobno (selectTeam).
