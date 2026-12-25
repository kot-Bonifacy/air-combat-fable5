import { DEFAULT_PLANE_TYPE, PLANE_TYPES, sanitizeNick, type PlaneType } from '@air-combat/shared';

// Ustawienia gracza zapisane w przeglądarce (bez protokołu). Język, jakość grafiki i głośność mają swoje moduły:
// `i18n.ts`, `graphics-quality.ts`, `audio-manager.ts`.

/** Zgodny z serwerowym `NICK_FALLBACK`. */
const DEFAULT_NICK = 'Pilot';

const KEYS = {
  nick: 'air-combat:nick',
  arrows: 'air-combat:offscreen-arrows',
  plane: 'air-combat:plane',
  fullscreen: 'air-combat:fullscreen',
} as const;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // localStorage niedostępny (tryb prywatny)
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* localStorage niedostępny (tryb prywatny) — pomiń */
  }
}

export function loadNick(): string {
  return sanitizeNick(read(KEYS.nick) || DEFAULT_NICK);
}

export function saveNick(raw: string): void {
  write(KEYS.nick, sanitizeNick(raw));
}

/** Strzałki przy krawędzi ekranu do samolotów poza kadrem; pomoc dla początkujących, domyślnie wyłączone. */
export function loadOffscreenArrows(): boolean {
  return read(KEYS.arrows) === '1';
}

export function saveOffscreenArrows(enabled: boolean): void {
  write(KEYS.arrows, enabled ? '1' : '0');
}

/** Samolot oglądany w menu; nim gracz zaczyna w nowym pokoju. */
export function loadPlane(): PlaneType {
  const raw = read(KEYS.plane);
  return PLANE_TYPES.find((type) => type === raw) ?? DEFAULT_PLANE_TYPE;
}

export function savePlane(type: PlaneType): void {
  write(KEYS.plane, type);
}

export function loadFullscreen(): boolean {
  return read(KEYS.fullscreen) !== '0';
}

export function saveFullscreen(enabled: boolean): void {
  write(KEYS.fullscreen, enabled ? '1' : '0');
}
