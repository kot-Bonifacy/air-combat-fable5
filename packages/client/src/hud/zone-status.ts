import type { Match } from '../game/match';
import type { ZoneBarState } from '../zone-bar';

// Co pokazuje pasek kontroli strefy (faza 17). Bez DOM.

export interface ZoneStatusView {
  state: ZoneBarState;
  /** Sekundy wyłącznej kontroli: po prawej własne, po lewej najlepszego wroga. */
  rightS: number;
  leftS: number;
  /** Barwy drużyn zamiast „swój” i „wróg”. */
  teams: boolean;
}

/** null = paska nie ma: nikt jeszcze nie przysłał tabeli, mecz bez strefy albo na meczu leżą wyniki. */
export function zoneStatus({
  standings,
  faction,
  mode,
  resultsShown,
}: Pick<Match, 'standings' | 'faction' | 'mode' | 'resultsShown'>): ZoneStatusView | null {
  if (!standings?.zone || resultsShown) return null;
  const { zone, rows } = standings;
  const { controlling } = zone;
  const free = zone.occupied ? 'contested' : 'neutral';
  if (faction === null) {
    // widz nie ma swojej strony: drużyny A i B, a w walce każdy z każdym dwaj piloci, którzy mają najwięcej czasu
    const secondsOf = new Map(rows.map((r) => [r.faction, r.zoneSeconds]));
    const [left, right] =
      mode === 'team' ? [0, 1] : [...secondsOf.keys()].sort((a, b) => secondsOf.get(b)! - secondsOf.get(a)! || a - b);
    return {
      state: controlling === null ? free : controlling === left ? 'enemy' : 'own',
      rightS: secondsOf.get(right ?? -1) ?? 0,
      leftS: secondsOf.get(left ?? -1) ?? 0,
      teams: true,
    };
  }
  // czas liczy się całej frakcji: skrzydłowi mają wspólny, a w walce każdy z każdym frakcja to jeden pilot
  let rightS = 0;
  let leftS = 0;
  for (const r of rows) {
    if (r.faction === faction) rightS = Math.max(rightS, r.zoneSeconds);
    else leftS = Math.max(leftS, r.zoneSeconds);
  }
  return { state: controlling === null ? free : controlling === faction ? 'own' : 'enemy', rightS, leftS, teams: false };
}
