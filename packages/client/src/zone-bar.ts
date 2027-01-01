import { ZONE_CAPTURE_SECONDS } from '@air-combat/shared';
import { el } from './menu/menu-parts';

// Pasek postępu kontroli strefy u góry ekranu (faza 7). Czysty DOM/CSS nad
// canvasem — sama góra jest punktem orientacyjnym w świecie, więc strefy NIE
// rysujemy w 3D; tu gracz widzi, JAK blisko przejęcia jest on i wróg.
// Wygląd: przyrząd na czarnej blasze, z okienkami zegarów po bokach skali (hud.css).
//
// Model „przeciąganie liny": dwa fronty rosną od ŚRODKA na zewnątrz — gracz w
// prawo (zieleń), najlepszy wróg w lewo (czerwień). Front dobity do końca paska =
// przejęcie strefy (3 min wyłącznej kontroli). Napisów nie ma (życzenie usera 2026-12-30):
// kto przejmuje strefę, mówi barwa wskazówki na środku; żółta = sporna, kremowa = wolna.

export type ZoneBarState = 'own' | 'enemy' | 'contested' | 'neutral';

function fmtClock(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

export class ZoneBar {
  private readonly root = el('div', 'zone-bar');
  private readonly track = el('div', 'zone-track');
  private readonly playerFill = el('div', 'zone-fill is-own');
  private readonly enemyFill = el('div', 'zone-fill is-enemy');
  private readonly playerTime = el('span', 'zone-clock is-own');
  private readonly enemyTime = el('span', 'zone-clock is-enemy');
  /** Ostatnio pokazane wartości: `update` idzie co klatkę, a pasek zmienia się raz na sekundę. */
  private drawn = '';

  constructor(parent: HTMLElement) {
    const scale = el('div', 'zone-scale');
    scale.append(this.enemyFill, this.playerFill);
    this.track.append(scale);
    this.root.append(this.enemyTime, this.track, this.playerTime);
    parent.appendChild(this.root);
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('show', visible);
  }

  /** `*Sec` to sekundy wyłącznej kontroli (0..próg); `teams` = barwy drużyn u obserwatora, który nie ma swojej strony. */
  update(state: ZoneBarState, playerSec: number, enemySec: number, teams = false): void {
    const content = JSON.stringify([state, playerSec, enemySec, teams]);
    if (content === this.drawn) return;
    this.drawn = content;
    this.root.classList.toggle('is-teams', teams);
    this.track.className = `zone-track is-${state}`;

    // każdy front zajmuje maks. połowę paska (od środka do końca) przy 100%
    const pPct = Math.min(1, playerSec / ZONE_CAPTURE_SECONDS) * 50;
    const ePct = Math.min(1, enemySec / ZONE_CAPTURE_SECONDS) * 50;
    this.playerFill.style.width = `${pPct.toFixed(1)}%`;
    this.enemyFill.style.width = `${ePct.toFixed(1)}%`;
    this.playerFill.classList.toggle('is-active', state === 'own');
    this.enemyFill.classList.toggle('is-active', state === 'enemy');

    this.playerTime.textContent = fmtClock(playerSec);
    this.enemyTime.textContent = fmtClock(enemySec);
  }
}
