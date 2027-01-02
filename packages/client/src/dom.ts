// Drobiazgi o stronie, wspólne dla sterowania i ekranów.

export function requireEl(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`brak elementu #${id}`);
  return el;
}

/** Czy fokus jest w polu edycji (nick, czat poczekalni): klawisze mają wtedy trafiać do pola, a nie do gry. */
export function isEditingText(): boolean {
  const el = typeof document !== 'undefined' ? document.activeElement : null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}
