import { DEFAULT_PLANE_TYPE, PLANE_TYPES, isPilotKey, sanitizeNick, type PlaneType } from '@air-combat/shared';
import { sanitizeSolo, type SoloSetup } from './menu/solo-setup';

// Ustawienia gracza zapisane w przeglądarce (bez protokołu). Język, jakość grafiki i głośność mają swoje moduły:
// `i18n.ts`, `graphics-quality.ts`, `audio-manager.ts`.

/** Zgodny z serwerowym `NICK_FALLBACK`. */
const DEFAULT_NICK = 'Pilot';

const KEYS = {
  nick: 'air-combat:nick',
  arrows: 'air-combat:offscreen-arrows',
  plane: 'air-combat:plane',
  fullscreen: 'air-combat:fullscreen',
  motionBlur: 'air-combat:motion-blur',
  solo: 'air-combat:solo',
  pilotKey: 'air-combat:pilot-key',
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

let pilotKey: string | null = null;

/**
 * Stały losowy klucz tej przeglądarki: po nim serwer poznaje, czyje są powtórki. Kto go wyczyści razem z danymi strony, traci do
 * nich dostęp. Bez `crypto.randomUUID`, bo ono działa tylko przez https i na localhost.
 */
export function loadPilotKey(): string {
  if (pilotKey) return pilotKey;
  const saved = read(KEYS.pilotKey);
  if (isPilotKey(saved)) return (pilotKey = saved);
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  pilotKey = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  write(KEYS.pilotKey, pilotKey);
  return pilotKey;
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

/** Rozmycie ruchu przy obrocie kamery; działa tylko na jakości „ultra”. */
export function loadMotionBlur(): boolean {
  return read(KEYS.motionBlur) !== '0';
}

export function saveMotionBlur(enabled: boolean): void {
  write(KEYS.motionBlur, enabled ? '1' : '0');
}

export function loadSolo(): SoloSetup {
  try {
    return sanitizeSolo(JSON.parse(read(KEYS.solo) ?? 'null'));
  } catch {
    return sanitizeSolo(null); // zepsuty zapis
  }
}

export function saveSolo(setup: SoloSetup): void {
  write(KEYS.solo, JSON.stringify(setup));
}

/** Na czas karty przeglądarki: po F5 w walce z botami gra ma dalej wiedzieć, że nie wraca do poczekalni. */
const SOLO_ROOM_KEY = 'air-combat:solo-room';

/** Kod pokoju założonego przez „Walkę z botami”; null = zwykły pokój. */
export function loadSoloRoom(): string | null {
  try {
    return sessionStorage.getItem(SOLO_ROOM_KEY);
  } catch {
    return null;
  }
}

export function saveSoloRoom(code: string | null): void {
  try {
    if (code === null) sessionStorage.removeItem(SOLO_ROOM_KEY);
    else sessionStorage.setItem(SOLO_ROOM_KEY, code);
  } catch {
    /* sessionStorage niedostępny (tryb prywatny) — pomiń */
  }
}
