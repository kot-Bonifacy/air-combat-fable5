import type { NetClient } from '../net/net-client';

// Połączenie z serwerem: pseudonim, token powrotu i ponawianie po zerwaniu łącza.

const TOKEN_STORAGE_KEY = 'air-combat:token';
/** Tyle [ms] ponawiamy powrót do meczu. Serwer trzyma miejsce przez 60 s, a samolot leci wtedy sam; potem zostaje przycisk. */
export const AUTO_RECONNECT_WINDOW_MS = 12_000;
/** Odstęp kolejnych prób [ms]. */
export const RECONNECT_RETRY_MS = 1_500;

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    /* localStorage niedostępny: powrót po odświeżeniu strony nie zadziała */
  }
}

export class Connection {
  /** null = jeszcze nie łączyliśmy się. */
  client: NetClient | null = null;
  private nick = '';
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private deadlineMs = 0;

  constructor(
    /** Nowe połączenie z podpiętymi wiadomościami; `token` = miejsce, do którego chcemy wrócić. */
    private readonly create: (nick: string, token: string | null) => NetClient,
    private readonly onGaveUp: () => void,
  ) {}

  connectedAs(nick: string): boolean {
    return this.client?.status === 'connected' && this.nick === nick;
  }

  /** Łączy z tym pseudonimem; trwającego łączenia nie zaczyna od nowa. */
  open(nick: string): void {
    const status = this.client?.status;
    if (this.nick === nick && (status === 'connecting' || status === 'handshaking')) return;
    this.nick = nick;
    this.replace();
  }

  /** Ponawia powrót do meczu, aż ktoś zawoła `stopReconnect` albo skończy się czas. Strony nie przeładowuje. */
  reconnect(): void {
    this.deadlineMs = performance.now() + AUTO_RECONNECT_WINDOW_MS;
    this.retry();
  }

  stopReconnect(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** Ile [s] jeszcze ponawiamy. */
  get retryLeftS(): number {
    return Math.max(0, Math.ceil((this.deadlineMs - performance.now()) / 1000));
  }

  private retry(): void {
    this.stopReconnect();
    if (performance.now() >= this.deadlineMs) {
      // zamknięta próba zostawia stan „rozłączono”, więc pokaże się komunikat z przyciskiem
      if (this.client?.status !== 'connected') this.client?.close();
      this.onGaveUp();
      return;
    }
    this.replace();
    this.retryTimer = setTimeout(() => this.retry(), RECONNECT_RETRY_MS);
  }

  private replace(): void {
    this.client?.close(); // zamknięte przez nas nie zgłasza zerwania
    this.client = this.create(this.nick, loadToken());
  }
}
