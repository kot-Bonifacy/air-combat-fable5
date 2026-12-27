import { ZONE_CAPTURE_SECONDS } from '@air-combat/shared';
import { onLangChange, t } from './i18n';
import { el } from './menu/menu-parts';

// Pasek postępu kontroli strefy u góry ekranu (faza 7). Czysty DOM/CSS nad
// canvasem — sama góra jest punktem orientacyjnym w świecie, więc strefy NIE
// rysujemy w 3D; tu gracz widzi, JAK blisko przejęcia jest on i wróg.
//
// Model „przeciąganie liny": dwa fronty rosną od ŚRODKA na zewnątrz — gracz w
// prawo (zieleń), najlepszy wróg w lewo (czerwień). Front dobity do końca paska =
// przejęcie strefy (3 min wyłącznej kontroli). Status nad paskiem zmienia kolor:
// przejmujesz / wróg przejmuje / sporna (pauza) / wolna.

export type ZoneBarState = 'own' | 'enemy' | 'contested' | 'neutral';

const STATUS_TONE: Record<ZoneBarState, string> = {
  own: 'is-good',
  enemy: 'is-bad',
  contested: 'is-warn',
  neutral: '',
};

const STATUS_KEY: Record<ZoneBarState, 'zone.own' | 'zone.enemy' | 'zone.contested' | 'zone.neutral'> = {
  own: 'zone.own',
  enemy: 'zone.enemy',
  contested: 'zone.contested',
  neutral: 'zone.neutral',
};

/** Obie strony z nazwy: tak widzi pasek obserwator, który nie ma swojej ani wrogiej. */
export interface ZoneSides {
  left: string;
  right: string;
  /** Kto teraz przejmuje strefę; pusty = nikt. */
  holder: string;
}

function fmtClock(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

export class ZoneBar {
  private readonly root: HTMLDivElement;
  private readonly status: HTMLSpanElement;
  private readonly playerFill: HTMLDivElement;
  private readonly enemyFill: HTMLDivElement;
  private readonly playerTime: HTMLSpanElement;
  private readonly enemyTime: HTMLSpanElement;
  // statyczne etykiety (nagłówek WRÓG/TY + „cel MM:SS") — odświeżane przy zmianie języka
  private readonly enemyLabel: HTMLSpanElement;
  private readonly youLabel: HTMLSpanElement;
  private readonly targetLabel: HTMLSpanElement;
  private lastState: ZoneBarState = 'neutral';
  private sides: ZoneSides | null = null;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'zone-bar');
    const header = el('div', 'zone-line');
    this.enemyLabel = el('span', 'is-enemy');
    this.status = el('span', 'zone-status');
    this.youLabel = el('span', 'is-own');
    header.append(this.enemyLabel, this.status, this.youLabel);

    const track = el('div', 'zone-track');
    this.enemyFill = el('div', 'zone-fill is-enemy');
    this.playerFill = el('div', 'zone-fill is-own');
    track.append(this.enemyFill, this.playerFill);

    const sub = el('div', 'zone-line');
    this.enemyTime = el('span', 'is-enemy');
    this.targetLabel = el('span', 'zone-target');
    this.playerTime = el('span', 'is-own');
    sub.append(this.enemyTime, this.targetLabel, this.playerTime);

    this.root.append(header, track, sub);
    parent.appendChild(this.root);
    this.applyStaticTexts();
    onLangChange(() => this.applyStaticTexts());
  }

  /** Ustawia/odświeża statyczne etykiety (nagłówek WRÓG/TY, „cel MM:SS", bieżący status). */
  private applyStaticTexts(): void {
    this.enemyLabel.textContent = this.sides?.left ?? t('zone.enemyLabel');
    this.youLabel.textContent = this.sides?.right ?? t('zone.youLabel');
    this.targetLabel.textContent = t('zone.target', { clock: fmtClock(ZONE_CAPTURE_SECONDS) });
    this.showStatus();
  }

  private showStatus(): void {
    const { lastState, sides } = this;
    const held = lastState === 'own' || lastState === 'enemy';
    if (sides && held) this.status.textContent = t('zone.held', { who: sides.holder });
    else this.status.textContent = t(sides && lastState === 'neutral' ? 'zone.open' : STATUS_KEY[lastState]);
    this.status.className = `zone-status ${sides && held ? '' : STATUS_TONE[lastState]}`;
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
  }

  /** Aktualizuje fronty i status. `*Sec` to sekundy wyłącznej kontroli (0..próg); `sides` tylko u obserwatora. */
  update(state: ZoneBarState, playerSec: number, enemySec: number, sides: ZoneSides | null = null): void {
    this.lastState = state;
    if (sides?.left !== this.sides?.left || sides?.right !== this.sides?.right) {
      this.sides = sides;
      this.root.classList.toggle('is-teams', sides !== null);
      this.applyStaticTexts();
    }
    this.sides = sides;
    this.showStatus();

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
