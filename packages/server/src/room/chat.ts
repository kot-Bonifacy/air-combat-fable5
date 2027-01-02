import type { ChatMessage } from '@air-combat/shared';
import type { Broadcast } from './broadcast';
import type { Seats } from './seats';

// Czat poczekalni i jego ostatnie wiadomości dla wchodzących.

/** Limit historii czatu pokoju (poczekalnia) — tyle ostatnich wiadomości dostaje nowy gracz. */
const CHAT_HISTORY_MAX = 30;

export class Chat {
  /** Ostatnie wiadomości czatu pokoju (poczekalnia) — wysyłane nowemu graczowi po wejściu, by
   *  widział kontekst rozmowy. Bufor pierścieniowy o pojemności CHAT_HISTORY_MAX. */
  private readonly history: ChatMessage[] = [];

  constructor(
    private readonly seats: Seats,
    private readonly broadcast: Broadcast,
  ) {}

  /**
   * Rozsyła wiadomość czatu gracza do członków pokoju i dopisuje ją do historii (dla nowych
   * graczy). `text` musi być już zsanityzowany (sanitizeChat w connection); pusty/nieznany gracz
   * → no-op. Klient renderuje treść WYŁĄCZNIE przez textContent (XSS) — historia też jest czysta.
   */
  say(senderId: number, text: string): void {
    const sender = this.seats.get(senderId);
    if (!sender || text.length === 0) return;
    const msg: ChatMessage = { t: 'chat', id: senderId, nick: sender.nick, text };
    this.remember(msg);
    this.broadcast.sendControl(msg);
  }

  /** Ostatnie wiadomości czatu (kontekst dla nowego gracza) — connection wysyła je po roomJoined. */
  recent(): readonly ChatMessage[] {
    return this.history;
  }

  /** Komunikat systemowy czatu (id=null) — np. zmiana ustawień pokoju przez hosta. */
  announce(text: string): void {
    const msg: ChatMessage = { t: 'chat', id: null, nick: '', text };
    this.remember(msg);
    this.broadcast.sendControl(msg);
  }

  private remember(msg: ChatMessage): void {
    this.history.push(msg);
    if (this.history.length > CHAT_HISTORY_MAX) this.history.shift();
  }
}
