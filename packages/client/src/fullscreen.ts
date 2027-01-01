// Pełny ekran (docs/menu-v2.md §5). Przeglądarka włącza go tylko po geście gracza, więc `Fullscreen` pamięta,
// czego gracz chce, i nadrabia przy najbliższym kliknięciu albo klawiszu: po ekranie tytułowym, po F5 w trakcie
// meczu i po Esc w Firefoksie.

/**
 * Klawisze oddane grze w pełnym ekranie (Chrome i Edge). Bez `Escape` Esc zamykałby pełny ekran zamiast otwierać
 * menu pauzy, a bez `KeyW` Ctrl+W (zdjęcie gazu z nosem w dół) zamykałoby kartę.
 */
const LOCKED_KEYS = ['Escape', 'KeyW'];

interface KeyboardLock {
  lock(codes: readonly string[]): Promise<void>;
}

function keyboardLock(): KeyboardLock | undefined {
  return (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
}

/** Czy Esc w pełnym ekranie może trafić do gry (Firefox i Safari zawsze zamykają nim pełny ekran). */
function escReachesGame(): boolean {
  return keyboardLock() !== undefined;
}

/**
 * Czy po wyjściu, o które gra nie prosiła, wrócić do pełnego ekranu przy najbliższym geście. Gdy Esc należy do gry,
 * wyjście (przytrzymany Esc, F11) było świadome. Bez okna na wierzchu ekran zamknęła przeglądarka, np. otwierając link.
 */
export function restoreAfterExit(escLocked: boolean, windowFocused: boolean): boolean {
  return !escLocked || !windowFocused;
}

/** W tym czasie po Esc, który dotarł do strony, zamknięcie pełnego ekranu to skutek tego samego naciśnięcia. */
const SAME_PRESS_MS = 500;

/**
 * Czy pełny ekran zamknął Esc, którego strona nie dostała (Firefox): gra ma wtedy zrobić to, co po zwykłym Esc.
 * `sinceEscMs` = ile minęło od Esc, który do strony dotarł.
 */
export function closedByEsc(escLocked: boolean, windowInFront: boolean, sinceEscMs: number): boolean {
  return !escLocked && windowInFront && sinceEscMs > SAME_PRESS_MS;
}

/** Czy klawisz liczy się jako gest: Esc, sam modyfikator, klawisz funkcyjny i skrót przeglądarki nie. */
export function isGestureKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'>): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  return !/^(Escape|Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|ScrollLock|ContextMenu|F\d+)$/.test(e.key);
}

export class Fullscreen {
  private escLocked = false;
  private leaving = false;
  private escAtMs = -Infinity;

  /** `onChange` po każdej zmianie; `lost` = pełny ekran zniknął, choć gra o to nie prosiła, `byEsc` = klawiszem Esc, którego strona nie dostała. */
  constructor(
    private wanted: boolean,
    private readonly onChange: (lost: boolean, byEsc: boolean) => void,
  ) {
    // Faza bąbelkowa na oknie: przejęcie myszy przez canvas musi pójść pierwsze, bo prośba o pełny ekran zużywa gest.
    window.addEventListener('pointerdown', () => this.onGesture());
    window.addEventListener('keydown', (e) => {
      if (isGestureKey(e)) this.onGesture();
    });
    // w fazie przechwytywania, bo panel widza zatrzymuje Esc
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'Escape') this.escAtMs = performance.now();
      },
      { capture: true },
    );
    document.addEventListener('fullscreenchange', () => {
      const lost = !this.active && !this.leaving;
      if (lost) this.wanted &&= restoreAfterExit(this.escLocked, document.hasFocus());
      this.leaving = false;
      const inFront = document.hasFocus() && !document.hidden;
      this.onChange(lost, lost && closedByEsc(this.escLocked, inFront, performance.now() - this.escAtMs));
    });
  }

  get active(): boolean {
    return document.fullscreenElement !== null;
  }

  /** Wołać z obsługi kliknięcia albo klawisza. */
  set(on: boolean): void {
    this.wanted = on;
    if (on) void this.enter();
    else this.leave();
  }

  private leave(): void {
    if (!this.active) return;
    this.leaving = true;
    void document.exitFullscreen();
  }

  private onGesture(): void {
    if (this.wanted) void this.enter();
  }

  private async enter(): Promise<void> {
    if (this.active) return;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      return; // odmowa przeglądarki (brak gestu, ramka bez uprawnień): gra działa w oknie
    }
    if (!this.wanted) {
      this.leave(); // to samo kliknięcie poprosiło o pełny ekran i wybrało wyjście
      return;
    }
    try {
      await keyboardLock()?.lock(LOCKED_KEYS);
      this.escLocked = escReachesGame();
    } catch {
      this.escLocked = false;
    }
  }
}
