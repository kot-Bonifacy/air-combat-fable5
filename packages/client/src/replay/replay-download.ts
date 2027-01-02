import type { ReplaySummary } from '@air-combat/shared';

// Plik powtórki w trakcie pobierania: serwer zapowiada go z rozmiarem, a potem wysyła po kawałku. Bez sieci i bez sceny.

export class ReplayDownload {
  private current: { summary: ReplaySummary; file: Uint8Array | null; got: number } | null = null;

  get active(): boolean {
    return this.current !== null;
  }

  /** Gracz wybrał powtórkę; poprzednia, jeszcze niepobrana, przepada. */
  start(summary: ReplaySummary): void {
    this.current = { summary, file: null, got: 0 };
  }

  cancel(): void {
    this.current = null;
  }

  /** Zapowiedź serwera; kawałki sprzed niej należą do poprzednio wybranej powtórki. */
  announce(id: ReplaySummary['id'], bytes: number): void {
    if (this.current?.summary.id === id) this.current.file = new Uint8Array(bytes);
  }

  /** Oddaje ułamek [0..1] pobranego pliku, a po ostatnim kawałku sam plik; null = nikt na ten kawałek nie czeka. */
  receive(chunk: Uint8Array): { done: number; ready: { summary: ReplaySummary; file: Uint8Array } | null } | null {
    const { current } = this;
    if (!current?.file) return null;
    const { summary, file } = current;
    file.set(chunk, current.got); // za długi plik to wyjątek
    current.got += chunk.length;
    if (current.got < file.length) return { done: current.got / file.length, ready: null };
    this.current = null;
    return { done: 1, ready: { summary, file } };
  }
}
