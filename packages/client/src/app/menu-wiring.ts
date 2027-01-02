import type { ReplaySummary } from '@air-combat/shared';
import type { AudioManager } from '../audio/audio-manager';
import type { Fullscreen } from '../fullscreen';
import type { MenuScene } from '../menu-scene';
import type { MenuHost } from '../menu/menu-ui';
import {
  loadMotionBlur,
  loadNick,
  loadOffscreenArrows,
  loadPlane,
  loadSolo,
  saveFullscreen,
  saveMotionBlur,
  saveNick,
  saveOffscreenArrows,
  savePlane,
  saveSolo,
} from '../player-settings';
import type { Session } from '../session/session';
import type { QualitySwitch } from './graphics';

// Co robią przyciski i ustawienia menu.

/** Ustawienia, które gra czyta co klatkę; reszta leży w pamięci przeglądarki. */
export class LiveSettings {
  /** Strzałki do samolotów poza ekranem. */
  offscreenArrows = loadOffscreenArrows();
  motionBlur = loadMotionBlur();
}

export interface MenuParts {
  session: Session;
  settings: LiveSettings;
  quality: QualitySwitch;
  fullscreen: Fullscreen;
  audio: AudioManager;
  menuScene: MenuScene;
  watchReplay(summary: ReplaySummary): void;
}

export function createMenuHost({ session, settings, quality, fullscreen, audio, menuScene, watchReplay }: MenuParts): MenuHost {
  return {
    startSolo: () => session.startSolo(),
    quit: () => {
      fullscreen.set(false); // bez zapisu w ustawieniach: następne uruchomienie znów włączy pełny ekran
      window.close(); // przeglądarka zamknie tylko kartę bez historii
      if (!window.closed) location.replace('about:blank'); // w innej gra znika, zostaje pusta karta
    },
    get solo() {
      return loadSolo();
    },
    set solo(setup) {
      saveSolo(setup);
    },
    rooms: session.roomsActions,
    room: session.roomActions,
    replays: {
      watchReplay,
      deleteReplays: (ids) => session.net?.deleteReplays(ids),
    },
    onScreen: (screen) => {
      if (screen !== 'settings') quality.settle();
      session.noteScreen();
      if (screen === 'multiplayer') session.net?.requestRoomList();
      if (screen === 'replays') session.net?.requestReplays();
      menuScene.setView(screen === 'planes' ? 'planes' : 'main');
      menuScene.show(loadPlane());
    },
    get nick() {
      return loadNick();
    },
    set nick(raw) {
      saveNick(raw);
    },
    get plane() {
      return loadPlane();
    },
    set plane(type) {
      savePlane(type);
      menuScene.show(type);
    },
    get quality() {
      return quality.chosen;
    },
    set quality(chosen) {
      quality.choose(chosen);
    },
    get offscreenArrows() {
      return settings.offscreenArrows;
    },
    set offscreenArrows(enabled) {
      saveOffscreenArrows(enabled);
      settings.offscreenArrows = enabled;
      session.net?.setOffscreenArrows(enabled); // tabela wyników w pokoju pokazuje, kto lata z pomocą
    },
    get motionBlur() {
      return settings.motionBlur;
    },
    set motionBlur(enabled) {
      saveMotionBlur(enabled);
      settings.motionBlur = enabled;
    },
    get fullscreen() {
      return fullscreen.active;
    },
    set fullscreen(on) {
      saveFullscreen(on);
      fullscreen.set(on);
    },
    get volume() {
      return audio.volume;
    },
    set volume(v) {
      audio.volume = v;
    },
  };
}
