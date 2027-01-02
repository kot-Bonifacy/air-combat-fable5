import {
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import {
  EMPLACEMENT_POINTS,
  INPUT_HZ,
  MAX_PLAYERS_PER_ROOM,
  MS_TO_KMH,
  DEFAULT_PLANE_TYPE,
  SEA_LEVEL_M,
  airDensityKgM3, createTerrain, feedPowerFrac, getForward, getUp, planeConfigOf,
  planeLabelOf,
  readRecording, tasToIasMs,
  vneWarnLevel,
  type EntitySnapshot,
  type GameEvent,
  type InputFrame, type LifePhase, type PlaneConfig,
  type PlaneState,
  type PlaneType,
  type ReplaySummary, type Snapshot, type StandingsMessage
} from '@air-combat/shared';
import { ChaseCamera } from './chase-camera';
import { LoadProgress, type Loaded, waitingFor } from './loading-progress';
import { LoadingScreen } from './loading-screen';
import { DownedOverlay } from './menu/downed-overlay';
import { MessageScreen } from './menu/message-screen';
import { setClickSound } from './menu/panel';
import { PauseScreen } from './menu/pause-screen';
import { ResultsScreen } from './menu/results-screen';
import { Scoreboard } from './menu/score-table';
import { Debris } from './debris';
import { loadGunfireAtlas } from './effect-sprites';
import { Effects } from './effects';
import { fireLights, MAX_FIRE_LIGHTS } from './fire-light';
import { GroundMarks } from './ground-marks';
import { Explosions } from './explosion';
import { OrbitCamera } from './orbit-camera';
import { Fullscreen } from './fullscreen';
import { updateGroundShadows } from './ground-shadow';
import { LandingFx } from './landing-fx';
import { getLang, onLangChange, t, type MessageKey } from './i18n';
import { KeyboardInput } from './input';
import { RELIEF_MAX_M } from './island-relief';
import { MouseAim } from './mouse-aim';
import { createInterpolatedState } from './net/interpolation';
import { NetDebugOverlay } from './net/net-debug-overlay';
import { createRenderPipeline, type RenderPipeline } from './render-pipeline';
import { LiveView } from './replay/live-view';
import { ReplayBar, type ReplayMark } from './replay/replay-bar';
import { ReplaySession } from './replay/replay-session';
import { LiveBar, type WatchState } from './replay/watch-bar';
import type { NetConditionsPanel } from './net/net-conditions-panel';
import type { Deflections } from './control-surfaces';
import { type PlaneModel, setPlaneTextures } from './plane-mesh';
import { type DrawnTerrain, drawnTerrainHeightM, wreckPose } from './wreck-pose';
import { WingVapor } from './wing-vapor';
import { criticalZoneLabel } from './damage-hud';
import { fixReversedDepthSort } from './depth-sort';
import {
  loadGraphicsQuality,
  pixelRatioFor,
  QUALITY_PRESETS,
  saveGraphicsQuality,
  type GraphicsQuality,
} from './graphics-quality';
import { CAMERA_FAR_M, createSkyEnvironment, createWorld } from './world';
import { Gunfire } from './gunfire';
import { buildEmplacements, type EmplacementView } from './emplacement-mesh';
import { GunSites } from './game/gun-sites';
import { Match, type Seat } from './game/match';
import { type OwnPlane, secondaryAmmoMaxOf } from './game/own-plane';
import type { PlaneStage } from './game/plane-view';
import { addGroundObjects } from './ground-objects';
import { createMenuScene, type MenuScene } from './menu-scene';
import { MenuUI } from './menu/menu-ui';
import { Session, type SessionScreens } from './session/session';
import { requireEl, isEditingText } from './dom';
import { FrameStats } from './hud/frame-stats';
import { KillFeed, lossLine, type Loss } from './hud/kill-feed';
import { OwnHud } from './hud/own-hud';
import { HudOverlays } from './hud/overlays';
import { Pilots, pilotColorCss, standingExtras } from './hud/standings-view';
import './hud.css'; // po menu.css z menu-ui: korzysta z jego krojów i barw
import type { MenuScreen } from './menu/menu-nav';
import { isObserver } from './menu/room-view';
import { difficultyLabelOf, pilotNameOf } from './labels';
import {
  loadFullscreen,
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
} from './player-settings';
import { AudioManager } from './audio/audio-manager';

// Skleja grę w przeglądarce: renderer i scenę, sterowanie, HUD, ekrany i pętlę klatki. Połączeniem, pokojem i przejściami między
// ekranami rządzi `session/`, a tym, co żyje jeden mecz, `game/match.ts`. Serwer jest autorytetem: klient przewiduje tylko własny
// lot, obcych interpoluje, a pociski rysuje z jego zdarzeń i nie liczy trafień.

/** Mecz albo powtórka na ekranie; null w menu i w poczekalni. */
let match: Match | null = null;
const INPUT_DT_S = 1 / INPUT_HZ;
const loading = new LoadingScreen();
const message = new MessageScreen();
/** Karta graficzna przestała rysować; ten komunikat jest ważniejszy niż stan połączenia. */
let webglLost = false;

function showWebglError(): void {
  webglLost = true;
  loading.hide();
  message.set({
    title: t('webgl.head'),
    text: t('webgl.body'),
    action: { label: t('webgl.refresh'), run: () => location.reload() },
  });
}

const app = requireEl('app');

/**
 * Bufor głębi. Zwykły (24 bity, zasięg 30 km) migocze na styku brzegu z oceanem. Odwrócony usuwa to bez
 * zapisu głębi w shaderze, więc karta odrzuca zasłonięte piksele przed ich policzeniem (na zintegrowanym
 * Radeonie klatka bez lasu krótsza o 11–32%). Bez EXT_clip_control zostaje logarytmiczny.
 * `?depth=log|plain|reversed` (tylko DEV) wymusza tryb do porównań w tools/gfx-shots.mjs.
 */
function pickDepthMode(): string {
  const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get('depth') : null;
  if (forced) return forced;
  const probe = document.createElement('canvas').getContext('webgl2');
  const supported = probe?.getExtension('EXT_clip_control') != null;
  probe?.getExtension('WEBGL_lose_context')?.loseContext(); // zwolnij kontekst próbny od razu
  return supported ? 'reversed' : 'log';
}

let renderer: WebGLRenderer;
try {
  const depthMode = pickDepthMode();
  renderer = new WebGLRenderer({
    // na ekran trafia tylko gotowy obraz; krawędzie i głębia są w buforze z render-pipeline.ts
    antialias: false,
    depth: false,
    logarithmicDepthBuffer: depthMode === 'log',
    reversedDepthBuffer: depthMode === 'reversed',
  });
  if (depthMode === 'reversed') fixReversedDepthSort(renderer);
} catch (err) {
  showWebglError();
  throw err instanceof Error ? err : new Error('inicjalizacja WebGL nie powiodła się');
}
renderer.shadowMap.enabled = true; // o cieniach decyduje preset (`shadowMapPx` = 0 → żadnego przebiegu)
let graphicsQuality = loadGraphicsQuality();
let motionBlur = loadMotionBlur();
const pipeline = createRenderPipeline(renderer, QUALITY_PRESETS[graphicsQuality]);
app.appendChild(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  showWebglError();
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  webglLost = false;
  message.set(null);
  scene.environment = createSkyEnvironment(renderer);
  menuScene.restoreEnvironment(scene.environment);
  world.reload();
});

// Przybliżenie pod prawym przyciskiem myszy (tylko tryb sterowania myszą = kamera pościgowa):
// zawężenie FOV (efekt lunety) zamiast dolly — kółko nadal robi dolly, więc funkcje się nie
// dublują. Trzymanie PPM przybliża, puszczenie płynnie wraca; celowanie myszą staje się przy
// zoomie proporcjonalnie precyzyjniejsze (mouseAim.aimSensitivityScale = fov/BASE_FOV). W kamerze
// orbitalnej PPM zostaje bez zmian (OrbitCamera: przeciąganie = obrót). FOV wygładzane co klatkę.
const BASE_FOV = 60;
const ZOOM_FOV = 30; // 2× powiększenie
const ZOOM_FOV_TAU_S = 0.1; // stała czasowa płynnego wchodzenia/wychodzenia z zoomu [s]
let rmbZoomHeld = false; // prawy przycisk wciśnięty = żądanie przybliżenia

const scene = new Scene();
const camera = new PerspectiveCamera(BASE_FOV, 1, 1, CAMERA_FAR_M);
camera.position.set(0, 1500, -1000);
camera.lookAt(0, 800, 0);
const chaseCamera = new ChaseCamera(camera, renderer.domElement);
const orbit = new OrbitCamera(camera, renderer.domElement);

// teren z TYM SAMYM seedem co serwer (TERRAIN_SEED) — świat zgodny po obu stronach
const terrain: DrawnTerrain = createTerrain();
/** Rysowana powierzchnia pod punktem: grunt z rzeźbą albo tafla morza. */
const drawnSurfaceM = (x: number, z: number): number => Math.max(SEA_LEVEL_M, drawnTerrainHeightM(terrain, x, z));
const world = createWorld(scene, terrain, QUALITY_PRESETS[graphicsQuality], renderer);

// Ozdoby wyspy (etap G6): lotnisko, port, latarnia, skały — bez kolizji.
addGroundObjects(scene);

// Tło menu i poczekalni: samolot na lotnisku. Poza menu nie ma go w scenie.
const menuScene = createMenuScene(scene, camera, renderer, pipeline, (x, z) => drawnTerrainHeightM(terrain, x, z));

// Dźwięk (faza 21): listener na kamerze (3D pozycyjne obcych z grafu sceny). Sample ładujemy od razu
// (≈180 KB), AudioContext odblokowujemy pierwszym gestem (autoplay policy) — patrz audio-manager.
const audio = new AudioManager(camera, scene);
void audio.load();
setClickSound(() => audio.uiClick());
const unlockAudio = (): void => audio.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
// Słońce (światło kierunkowe) tworzy createWorld; światło rozproszone i odbicia dodaje mapa z nieba.
scene.environment = createSkyEnvironment(renderer);

function resize(): void {
  const { clientWidth, clientHeight } = app;
  // przy każdej zmianie rozmiaru, bo devicePixelRatio zmienia się z zoomem strony i między monitorami
  renderer.setPixelRatio(pixelRatioFor(graphicsQuality, window.devicePixelRatio));
  renderer.setSize(clientWidth, clientHeight);
  camera.aspect = clientWidth / clientHeight || 1;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// --- sterowanie ---
const keyboard = new KeyboardInput(window);
const mouseAim = new MouseAim(renderer.domElement);
renderer.domElement.addEventListener('contextmenu', (event) => event.preventDefault());
// PPM w trakcie meczu nie może wysuwać menu kontekstowego także NAD nakładkami HUD (osobne elementy
// DOM nad canvasem — listener z canvasa ich nie łapie). Poza grą (lobby/wyniki/pola tekstowe) menu
// przeglądarki zostaje nietknięte.
window.addEventListener('contextmenu', (event) => {
  if (session.phase === 'playing' && !isEditingText()) event.preventDefault();
});

// spust (faza 11): LPM przy aktywnej myszy albo Spacja. Pierwsze kliknięcie wchodzi
// w pointer lock i NIE strzela (triggerHeld bramkuje LPM na mouseAim.locked) — jak offline.
let triggerMouse = false; // LPM trzymany (spust)
let triggerKey = false; // Spacja trzymana (spust z klawiatury)
// Spust zbramkowany aż do PUSZCZENIA LPM, gdy ten sam klik dopiero przejął mysz (odsłonił celownik):
// samo `mouseAim.locked` nie wystarcza, bo wstaje async (pointerlockchange) JESZCZE PODCZAS trzymania
// LPM → przy zwykłym kliknięciu lock zdąży wstać przed puszczeniem przycisku i pierwszy klik mimo
// wszystko strzelał. Pierwszy klik ma tylko ujawnić celownik (strzał byłby niewycelowany); dopiero
// kolejne wciśnięcie — z widocznym już celownikiem — strzela. Ustawiane w pointerdown, czyszczone
// w syncMouseButtons (puszczenie LPM), uwzględniane w triggerHeld.
let suppressFireUntilRelease = false;
// Stan przycisków myszy czytamy z BITMASKI e.buttons (bit0 = LPM, bit1 = PPM), NIE z e.button
// (to tylko przycisk, który się zmienił w danym zdarzeniu). Powód: gdy LPM jest wciskany RAZEM
// z już trzymanym PPM (przybliżenie), przeglądarka pod pointer lockiem potrafi NIE dostarczyć
// osobnego `pointerdown` dla LPM (akord przycisków) — przez co stary kod nie ustawiał spustu i
// nie dało się strzelać podczas zoomu. `pointermove` pod pointer lockiem leci stale przy celowaniu
// i jego `buttons` ma zawsze aktualny stan, więc spust łapie LPM nawet bez osobnego pointerdown.
// PPM (przybliżenie) czytamy z tej samej bitmaski.
function syncMouseButtons(buttons: number): void {
  const lmb = (buttons & 1) !== 0;
  if (!lmb) suppressFireUntilRelease = false; // LPM puszczony → spust gotowy na następne (wycelowane) wciśnięcie
  triggerMouse = lmb;
  rmbZoomHeld = (buttons & 2) !== 0;
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  // w trybie obserwatora LPM przełącza oglądany samolot (akcja na wciśnięcie, nie stan trzymania);
  // żywy gracz: stan spustu/zoomu bierzemy z bitmaski poniżej.
  if (e.button === 0 && match?.spectating) match.spectator.next();
  // Klik LPM, który dopiero PRZEJMUJE mysz (celownik jeszcze niewidoczny → !mouseAim.locked): bramkuj
  // spust do puszczenia LPM. requestPointerLock z mouse-aim leci async, więc tu lock jest jeszcze false
  // i wiemy, że to ten klik odsłania celownik — strzał byłby niewycelowany.
  if (e.button === 0 && !mouseAim.locked) suppressFireUntilRelease = true;
  syncMouseButtons(e.buttons);
});
window.addEventListener('pointerup', (e) => syncMouseButtons(e.buttons));
// Ruch myszy jest źródłem prawdy o trzymanych przyciskach (akord LPM+PPM pod pointer lockiem).
// Słuchamy OBU zdarzeń ruchu: `pointermove` (Chrome) i `mousemove` (Firefox pod pointer lockiem na
// pewno je emituje — to na nim działa celowanie); sync jest idempotentny, więc redundancja niegroźna.
window.addEventListener('pointermove', (e) => syncMouseButtons(e.buttons));
window.addEventListener('mousemove', (e) => syncMouseButtons(e.buttons));
window.addEventListener('blur', () => {
  // utrata fokusu zostawiłaby „wciśnięte" przyciski (spust/zoom)
  triggerMouse = false;
  rmbZoomHeld = false;
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.defaultPrevented) triggerKey = true;
  // Tab: w trakcie meczu / podczas spadania (przed odsłonięciem wyników) PRZYTRZYMANIE podgląda tabelę
  // wyników; po odsłonięciu ekranu wyników wciśnięcie CHOWA/PRZYWRACA go (toggle — odsłania widok).
  // Blokujemy domyślną zmianę fokusu.
  if (e.code === 'Tab') {
    e.preventDefault();
    if (match?.resultsShown) {
      if (!e.repeat) toggleResultsVisible();
    } else if (match) {
      scoreboard.show();
    }
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') triggerKey = false;
  if (e.code === 'Tab') {
    e.preventDefault();
    if (!match?.resultsShown) scoreboard.hide(); // koniec podglądu (w fazie wyników Tab działa jak toggle)
  }
});
function triggerHeld(): boolean {
  if (screenOpen()) return false;
  return (mouseAim.locked && triggerMouse && !suppressFireUntilRelease) || triggerKey;
}

// kamera: LEWY ALT TRZYMANY = chwilowe rozglądanie (kamera orbitalna, lot z klawiatury); puszczenie
// Alta samoczynnie wraca do domyślnego sterowania myszą (kamera pościgowa) — życzenie usera 2026-06-30
// (chwilowe zamiast toggle), klawisz zmieniony C→Lewy Alt 2026-07-10. Orbitalna = rozglądanie/zoom
// myszą, mysz-celownik wyłączona; pościgowa = celowanie myszą, gdy gracz żyje. updateMouseAimEnabled
// spina stan myszy z trybem kamery i stanem śmierci.
/** Włącza/wyłącza chwilową kamerę orbitalną (rozglądanie pod trzymanym Lewym Altem). */
function setOrbitCamera(game: Match, active: boolean): void {
  game.cameraMode = active ? 'orbitalna' : 'pościgowa';
  orbit.enabled = active; // w pościgowej OrbitCamera ignoruje mysz (patrz klasa)
  updateMouseAimEnabled();
  // Wejście w orbitalną też więzi kursor (keydown Alta = gest użytkownika) — bez tego kursor byłby
  // wolny do pierwszego przeciągnięcia i mógłby wyjechać na UI przeglądarki.
  if (active && !document.pointerLockElement) {
    try {
      void renderer.domElement.requestPointerLock();
    } catch {
      // lock odrzucony (np. tuż po Esc) — przejmie go pointerdown w OrbitCamera
    }
  }
  // powrót do sterowania myszą: przejmij ją od razu (puszczenie Alta to gest) — bez tego kursor
  // Windows zostawał widoczny aż do kliknięcia. Pomiń, gdy menu pauzy zwolniło kursor.
  if (!active && !screenOpen()) mouseAim.requestLock();
}
window.addEventListener('keydown', (e) => {
  // e.repeat odsiewa autopowtarzanie keydown podczas trzymania (inaczej requestLock w kółko).
  if (e.code === 'AltLeft' && !e.repeat && match?.own && !screenOpen()) {
    e.preventDefault(); // Alt sam z siebie aktywuje pasek menu przeglądarki (Firefox) / gubi fokus
    setOrbitCamera(match, true);
  }
});
window.addEventListener('keyup', (e) => {
  // Puszczenie Alta zawsze wraca do pościgowej (także gdy keydown padł przy innym stanie, np. menu
  // pauzy otwarte z trzymanym Altem) — nie zostawiaj kamery „zatrzaśniętej" w orbitalnej.
  if (e.code === 'AltLeft' && match?.own && match.cameraMode === 'orbitalna') {
    e.preventDefault();
    setOrbitCamera(match, false);
  }
});
// Utrata fokusu okna (Alt+Tab) podczas trzymania Alta nie wysyła keyup → ręcznie wracamy do
// pościgowej, by kamera nie utknęła w orbitalnej.
window.addEventListener('blur', () => {
  if (match?.own && match.cameraMode === 'orbitalna') setOrbitCamera(match, false);
});

/** Czy na meczu leży ekran, do którego należą mysz i klawisze. */
function screenOpen(): boolean {
  return pause.visible || match?.resultsShown === true;
}

// Esc w meczu otwiera pauzę; gdy jest już otwarta, klawisz zużywa ona sama (`defaultPrevented`).
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.defaultPrevented || session.phase !== 'playing') return;
  e.preventDefault();
  if (!e.repeat) openPause(); // przytrzymany Esc zamyka pełny ekran, a pauza ma zostać
});

/** Mecz leci dalej, pauza tylko oddaje mysz i klawisze przyciskom. Po meczu zamiast niej są od razu wyniki. */
function openPause(): void {
  if (match?.end) {
    showResults(match);
    return;
  }
  const { solo, withHumans } = session;
  if (match?.live) pause.open(!solo && withHumans ? 'watchingHumans' : 'watching');
  else pause.open(solo ? 'solo' : withHumans ? 'humans' : 'bots');
  updateMouseAimEnabled();
}

function resume(): void {
  pause.hide();
  updateMouseAimEnabled();
  mouseAim.requestLock(); // bez tego celownik wracałby dopiero po dodatkowym kliknięciu
}

/** Zmiana pełnego ekranu; `lost` = zamknęła go przeglądarka, a nie gra, `byEsc` = klawiszem Esc, którego strona nie dostała (Firefox). */
function onFullscreenChange(lost: boolean, byEsc: boolean): void {
  menu.refresh();
  // to samo, co zwykły Esc: „Wróć” w menu, pauza w locie, wyjście z powtórki
  if (byEsc) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', cancelable: true }));
  else if (lost && session.phase === 'playing' && !screenOpen()) openPause();
}

function endMission(): void {
  pause.hide();
  session.endMission();
}

/** Czy aktywne jest przybliżenie PPM (luneta): tylko w kamerze pościgowej (mysz steruje samolotem),
 *  gdy gracz żyje i nie leży na meczu żaden ekran. W kamerze orbitalnej PPM służy do obrotu kamery → zoom OFF. */
function aimZoomActive(): boolean {
  return rmbZoomHeld && match?.cameraMode === 'pościgowa' && inControl();
}

/** Gracz leci swoim samolotem i nie leży na meczu żaden ekran. */
function inControl(): boolean {
  return match?.own != null && match.death.state === 'none' && !screenOpen();
}

/** Mysz-celownik aktywna tylko w kamerze pościgowej, gdy gracz żyje (nie wrak/obserwator) i nie
 *  leży na meczu żaden ekran (pauza i wyniki potrzebują kursora). */
function updateMouseAimEnabled(): void {
  mouseAim.enabled = match?.cameraMode === 'pościgowa' && inControl();
  // Ukryj systemowy kursor NAD widokiem gry przez CAŁY aktywny lot — w OBU trybach kamery (życzenie
  // usera: także w swobodnej/orbitalnej, sterowanej klawiaturą). W pościgowej mysz celuje (pointer lock
  // sam chowa kursor; to zasłania luki tuż po spawnie/utracie fokusu), w orbitalnej mysz przeciąga widok.
  // Ustawiamy na CANVAS, nie na całej stronie — nakładki (menu pauzy/wyniki/poczekalnia) to osobne
  // elementy DOM z własnym kursorem, więc pozostają klikalne. Kursor wraca po śmierci/pauzie (UI/wrak).
  const hideCursor = inControl();
  renderer.domElement.style.cursor = hideCursor ? 'none' : '';
  // Pointer lock trzymamy przez CAŁY aktywny lot — w OBU trybach kamery (życzenie usera 2026-07-12:
  // kursor nie może wyjeżdżać na zakładki/UI przeglądarki). Zwalniamy dopiero, gdy kursor ma być
  // widoczny (menu pauzy / śmierć / lobby) — nakładki potrzebują klikalnego kursora. W orbitalnej
  // mouseAim jest disabled, więc ruch pod lockiem nie ładuje się do celownika (bramka w mouse-aim).
  if (!hideCursor && document.pointerLockElement) document.exitPointerLock();
}

// --- ekrany i sieć ---
/** Pokazuje ekrany, o których decyduje `Session`. */
const screens: SessionScreens = {
  showMenu: (screen, item) => {
    closeMatch();
    menu.forgetRoom();
    openMenuScene();
    menu.open(screen, item);
  },
  showRoom: (room) => {
    closeMatch();
    openMenuScene();
    menu.openRoom(room);
  },
  refreshRoom: (room) => menu.updateRoom(room),
  showMatch: (room) => {
    keyboard.throttle = 0.8; // inaczej rewanż zaczynałby się na gazie z końca poprzedniego lotu
    const view = isObserver(room) ? new LiveView() : null;
    openMatch(view ? { kind: 'live', view } : { kind: 'pilot', id: room.youId });
    applyWantedQuality(); // zmiana poziomu tuż przed meczem
    startLoading();
    if (view) startWatching(view);
  },
  showResults: (msg) => {
    pause.hide(); // gracz mógł mieć otwartą pauzę
    updateMouseAimEnabled();
    match?.finish(msg); // tabelę pokaże pętla klatki, gdy gracz nie będzie już spadał
  },
  dropResults: () => {
    if (match) match.end = null;
    scoreboard.hide();
    results.hide();
  },
  clearChat: () => menu.clearChat(),
  announceObservers: (nicks) => {
    for (const nick of nicks) match?.note(t('observe.joined', { nick }));
  },
  showRefusal: (code, text) => {
    if (code === 'noReplay') failReplay();
    else menu.showNotice(localizeLobbyError(code, text));
  },
  onClosed: () => {
    if (replayDownload) failReplay();
  },
  get offscreenArrows() {
    return showOffscreenArrows;
  },
};

const session = new Session(screens, {
  onSnapshot: handleSnapshot,
  onEvents: handleEvents,
  onStandings: applyStandings,
  onChat: (msg) => menu.appendChat(msg),
  onRoomList: ({ rooms }) => menu.setRooms(rooms),
  onReplayList: (list) => menu.setReplays(list),
  onReplayStart: ({ id, bytes }) => {
    if (replayDownload?.summary.id === id) replayDownload.file = new Uint8Array(bytes);
  },
  onReplayChunk: receiveReplay,
});

let replayBar: ReplayBar | null = null;
let liveBar: LiveBar | null = null;
/** Powtórka w trakcie pobierania. */
let replayDownload: { summary: ReplaySummary; file: Uint8Array | null; got: number } | null = null;
/** Krok bez dźwięku: pauza powtórki albo szybkie dojście do chwili, w którą przewinięto. */
let quietStep = false;

/** Skład meczu albo powtórki. */
const pilots = new Pilots(() => match?.replay?.line.roster ?? session.room?.players ?? []);

const overlay = new NetDebugOverlay();

// --- sonda pomiarowa E2E (fizyka v2 R0, docs/fizyka-v2-rekalibracja.md §8.3): ring-buffer
//     telemetrii + skryptowe wejście. Deklaracje na poziomie modułu (sendInputTick musi je
//     widzieć), ale każdy zapis siedzi w gałęzi `import.meta.env.DEV` — Vite podstawia stałą,
//     więc produkcja wycina martwe gałęzie, a nieużywane deklaracje zdejmuje treeshaking.
interface AcTelemetrySample {
  /** Zegar telemetrii [s] — suma dt ticków inputu (deterministyczny, nie ścienny). */
  tS: number;
  life: LifePhase;
  iasKmh: number;
  tasKmh: number;
  altM: number;
  /** Prędkość pionowa [m/s] (świat Y). */
  vsMs: number;
  /** Przechył ze znakiem [°] — ta sama konwencja znaku co __acDebug.sample(). */
  bankDeg: number;
  /** Kurs WEKTORA PRĘDKOŚCI [°] (atan2(vx, vz)) — konwencja harnessu zakrętów, nie nosa. */
  headingDeg: number;
  /** Pochylenie nosa [°] (asin forward.y). */
  pitchDeg: number;
  nG: number;
  heat01: number;
  fuel01: number;
  /** Moc z gaźnika 0..1 (ujemne G) i czerwienienie obrazu 0..1 (fizyka v3 L6). */
  feedPower01: number;
  redout01: number;
  throttle: number;
  /** WEP aktywny w tym ticku (dopalacz — fizyka v2 R2). */
  wep: boolean;
  /** Poziom ostrzeżenia Vne: 0 poniżej progu, 1 zbliżanie, 2 przekroczenie (flutter). */
  vneLevel: 0 | 1 | 2;
}
/** Krok skryptu wejścia: pola zdefiniowane nadpisują, niezdefiniowane niosą się z poprzednich. */
interface AcInputStep {
  tS: number;
  throttle?: number;
  pitchUp?: number;
  rollRight?: number;
  yawRight?: number;
  fire?: boolean;
  wep?: boolean;
  /** Żądany indeks pozycji klap (R3) — skrypt E2E ustawia go wprost (bez cyklu klawiszem F). */
  flaps?: number;
}
interface AcInputScript {
  steps: AcInputStep[];
  /** Po tym czasie [s] skrypt wygasa i sterowanie wraca do gracza (gaz zostaje po skrypcie). */
  durationS: number;
}
/** ~60 s historii przy 60 Hz pętli inputu. */
const TELEMETRY_CAP = 60 * INPUT_HZ;
const telemetryBuf: AcTelemetrySample[] = [];
let telemetryWriteIdx = 0;
let telemetryClockS = 0;
let e2eScript: AcInputScript | null = null;
let e2eScriptElapsedS = 0;
let e2eScriptBaseThrottle = 0.8;
/** Pilot testów w przeglądarce (tylko DEV): dostaje gotowy input i może go nadpisać. */
let e2ePilot: ((input: InputFrame, state: PlaneState) => void) | null = null;
/** Reżyser kadru dla `tools/gfx-shots.mjs` (tylko DEV): wołany tuż przed renderem, po grze i kamerze. */
let gfxDirector: (() => void) | null = null;
/** Efekty zatrzymane w chwili wybranej przez `gfx-shots` (tylko DEV). */
let gfxEffectsStaged = false;
const telUp = new Vector3();
const telFwd = new Vector3();

/** Próbka telemetrii po ticku predykcji (wywoływane WYŁĄCZNIE w gałęzi DEV sendInputTick). */
function recordTelemetry(dtS: number, { predictor, config }: OwnPlane): void {
  telemetryClockS += dtS;
  const s = predictor.sim.state;
  getUp(s.orientation, telUp);
  getForward(s.orientation, telFwd);
  const bankMag = (Math.acos(Math.min(1, Math.max(-1, telUp.y))) * 180) / Math.PI;
  const side = telUp.x * -s.velocity.z + telUp.z * s.velocity.x; // znak jak w __acDebug.sample()
  const sample: AcTelemetrySample = {
    tS: telemetryClockS,
    life: s.life,
    iasKmh: s.iasMs * MS_TO_KMH,
    tasKmh: s.velocity.length() * MS_TO_KMH,
    altM: s.position.y,
    vsMs: s.velocity.y,
    bankDeg: side > 0 ? bankMag : -bankMag,
    headingDeg: (Math.atan2(s.velocity.x, s.velocity.z) * 180) / Math.PI,
    pitchDeg: (Math.asin(Math.min(1, Math.max(-1, telFwd.y))) * 180) / Math.PI,
    nG: s.loadFactor,
    heat01: s.engineHeatFrac,
    fuel01: s.fuelFrac,
    feedPower01: feedPowerFrac(s),
    redout01: predictor.sim.gLoadEffects.redoutFactor,
    throttle: s.throttle,
    wep: s.wepActive,
    vneLevel: vneWarnLevel(s.iasMs, config),
  };
  if (telemetryBuf.length < TELEMETRY_CAP) telemetryBuf.push(sample);
  else telemetryBuf[telemetryWriteIdx] = sample;
  telemetryWriteIdx = (telemetryWriteIdx + 1) % TELEMETRY_CAP;
}

// --- hak diagnostyczny E2E (TYLKO dev, wycinany z produkcji przez import.meta.env.DEV):
//     zewnętrzny runner (Playwright/MCP chrome-devtools) odczytuje stan lokalnego samolotu,
//     by zmierzyć realną reakcję sterów w przeglądarce i porównać ją z harnessem shared
//     (kalibracja 2026-07-09; sonda telemetrii/skrypt wejścia — fizyka v2 R0).
interface AcDebugSample {
  phase: Session['phase'];
  life: LifePhase;
  iasKmh: number;
  rollRateDegS: number;
  bankDeg: number;
  throttle: number;
  /** Offset celownika względem środka kadru [px] + promień okręgu [px] (model ekranowy). */
  reticleX: number;
  reticleY: number;
  reticleRadiusPx: number;
  /** Kąt kierunku celu od osi kamery [°] — weryfikacja mapy „mocnej krawędzi". */
  aimAngleDeg: number;
  /** Rzut kierunku celu na prawo/górę kamery — weryfikacja znaków (dziób w stronę kursora). */
  aimRightDot: number;
  aimUpDot: number;
}
if (import.meta.env.DEV) {
  const dbgUp = new Vector3();
  const dbgAim = new Vector3();
  const dbgCamFwd = new Vector3();
  const dbgCamRight = new Vector3();
  const dbgCamUp = new Vector3();
  interface AcStat {
    min: number;
    max: number;
    mean: number;
    first: number;
    last: number;
  }
  interface AcTelemetryReport {
    nSamples: number;
    t0S: number;
    t1S: number;
    iasKmh: AcStat;
    tasKmh: AcStat;
    altM: AcStat;
    vsMeanMs: number;
    nMeanG: number;
    nMaxG: number;
    bankMeanAbsDeg: number;
    /** Odwinięta zmiana kursu prędkości [°] w oknie — ±360 ≈ pełny okrąg (znak = kierunek). */
    headingDeltaDeg: number;
    heatLast01: number;
    /** Maksymalne grzanie w oknie — WEP dobija do redline (fizyka v2 R2). */
    heatMax01: number;
    /** Czy WEP był aktywny w którejkolwiek próbce okna. */
    wepAny: boolean;
    /** Najwyższy poziom Vne w oknie (2 = flutter urwał/urywał skrzydła). */
    vneMaxLevel: 0 | 1 | 2;
    fuelLast01: number;
    throttleLast: number;
    lifeLast: LifePhase;
  }
  interface AcDebug {
    sample: () => AcDebugSample | null;
    /** Testowy ruch myszy [px] — pozwala E2E sterować celownikiem bez pointer locka. */
    nudgeReticle: (dxPx: number, dyPx: number) => void;
    /** Wyśrodkuj celownik. */
    recenterReticle: () => void;
    /** Pełny ring-buffer telemetrii (~60 s @ 60 Hz), od najstarszej próbki. */
    telemetry: () => AcTelemetrySample[];
    telemetryClear: () => void;
    /** Agregat okna pomiarowego: ostatnie `sinceS` sekund telemetrii (domyślnie 10). */
    sampleReport: (sinceS?: number) => AcTelemetryReport | null;
    /** Skryptowe sterowanie zamiast pilota (deterministyczne manewry); null odwołuje. */
    overrideInput: (script: AcInputScript | null) => void;
    /** Pilot w pętli zwrotnej (np. lądowanie z `landing-probe.ts`); null oddaje stery. */
    pilot: (fn: typeof e2ePilot) => void;
    /** Teren i samolot gracza, potrzebne takiemu pilotowi. */
    world: () => { terrain: typeof terrain; plane: PlaneConfig };
    /** Dostęp do sceny dla narzędzia zrzutów (`tools/gfx-shots.mjs`): stałe ujęcia i liczniki. */
    gfx: {
      scene: Scene;
      camera: PerspectiveCamera;
      renderer: WebGLRenderer;
      pipeline: RenderPipeline;
      localMesh: () => PlaneModel['object'] | null;
      groundHeightM: (x: number, z: number) => number;
      wreckPose: (at: Vector3, turn: Quaternion) => ReturnType<typeof wreckPose>;
      /** Drzewo z pierwszego zagajnika, tego samego na każdym presecie. */
      grove: () => { x: number; z: number };
      /** Funkcja ustawiająca kadr co klatkę (nadpisuje kamerę i pozy); null oddaje kamerę grze. */
      direct: (fn: (() => void) | null) => void;
      menu: MenuScene;
      /** Otwiera ekran menu z wybranym samolotem. */
      menuUi: (screen: MenuScreen, plane: PlaneType) => void;
      /** Z meczu wprost do menu głównego. */
      leave: () => void;
      localModel: () => PlaneModel | null;
      models: () => PlaneModel[];
      /** Wychylenia sterów w tej klatce; `own` = własny samolot. */
      controls: () => { own: boolean; now: Readonly<Deflections> }[];
      emplacements: readonly EmplacementView[];
      aaVolley: (index: number, dir: Vector3) => void;
      effects: () => { explosions: Explosions; sprites: Effects; debris: Debris; marks: GroundMarks; vapor: WingVapor; gunfire: Gunfire };
      landing: () => LandingFx;
      /** Czyści efekty i odgrywa kroki po 1/60 s, po czym zatrzymuje ich czas; null = znów gra. */
      stageEffects: (steps: (() => void)[] | null) => void;
      /** Fale morza od nowa, do pomiaru ich kosztu. */
      recomputeWaves: () => void;
      /** Następna ściana odbić, do pomiaru jej kosztu. */
      redrawReflections: () => void;
      /** Zmiana poziomu w trakcie meczu, bez zapisywania. */
      setQuality: (quality: GraphicsQuality) => void;
    };
  }
  const orderedTelemetry = (): AcTelemetrySample[] =>
    telemetryBuf.length < TELEMETRY_CAP
      ? telemetryBuf.slice()
      : [...telemetryBuf.slice(telemetryWriteIdx), ...telemetryBuf.slice(0, telemetryWriteIdx)];
  const statOf = (xs: readonly number[]): AcStat => {
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (const x of xs) {
      min = Math.min(min, x);
      max = Math.max(max, x);
      sum += x;
    }
    return { min, max, mean: sum / xs.length, first: xs[0] ?? 0, last: xs[xs.length - 1] ?? 0 };
  };
  (window as Window & { __acDebug?: AcDebug }).__acDebug = {
    sample: () => {
      const predictor = match?.own?.predictor;
      if (!predictor?.ready) return null;
      const s = predictor.sim.state;
      getUp(s.orientation, dbgUp);
      const bankMag = (Math.acos(Math.min(1, Math.max(-1, dbgUp.y))) * 180) / Math.PI;
      // znak przechyłu względem prawej strony poziomego kursu (-(up×v̂))
      const side = dbgUp.x * -s.velocity.z + dbgUp.z * s.velocity.x;
      const off = mouseAim.debugOffsetPx();
      mouseAim.aimDirection(dbgAim);
      camera.getWorldDirection(dbgCamFwd);
      dbgCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      dbgCamUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      const aimAngleDeg =
        (Math.acos(Math.min(1, Math.max(-1, dbgAim.dot(dbgCamFwd)))) * 180) / Math.PI;
      return {
        phase: session.phase,
        life: s.life,
        iasKmh: s.iasMs * MS_TO_KMH,
        rollRateDegS: (s.angularRates.roll * 180) / Math.PI,
        bankDeg: side > 0 ? bankMag : -bankMag,
        throttle: s.throttle,
        reticleX: off.x,
        reticleY: off.y,
        reticleRadiusPx: off.radiusPx,
        aimAngleDeg,
        aimRightDot: dbgAim.dot(dbgCamRight),
        aimUpDot: dbgAim.dot(dbgCamUp),
      };
    },
    nudgeReticle: (dxPx, dyPx) => mouseAim.nudge(dxPx, dyPx),
    recenterReticle: () => mouseAim.recenter(),
    telemetry: orderedTelemetry,
    telemetryClear: () => {
      telemetryBuf.length = 0;
      telemetryWriteIdx = 0;
    },
    sampleReport: (sinceS = 10) => {
      const all = orderedTelemetry();
      const last = all[all.length - 1];
      if (!last) return null;
      const win = all.filter((p) => p.tS >= last.tS - sinceS);
      const first = win[0];
      if (!first) return null;
      let headingDeltaDeg = 0;
      let prevHeadingDeg = first.headingDeg;
      let vsSum = 0;
      let nSum = 0;
      let nMax = -Infinity;
      let bankAbsSum = 0;
      let heatMax = 0;
      let wepAny = false;
      let vneMax: 0 | 1 | 2 = 0;
      for (const p of win) {
        // odwijanie kursu: krok między próbkami (60 Hz) jest zawsze ≪ 180°
        let d = p.headingDeg - prevHeadingDeg;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        headingDeltaDeg += d;
        prevHeadingDeg = p.headingDeg;
        vsSum += p.vsMs;
        nSum += p.nG;
        nMax = Math.max(nMax, p.nG);
        bankAbsSum += Math.abs(p.bankDeg);
        heatMax = Math.max(heatMax, p.heat01);
        if (p.wep) wepAny = true;
        if (p.vneLevel > vneMax) vneMax = p.vneLevel;
      }
      return {
        nSamples: win.length,
        t0S: first.tS,
        t1S: last.tS,
        iasKmh: statOf(win.map((p) => p.iasKmh)),
        tasKmh: statOf(win.map((p) => p.tasKmh)),
        altM: statOf(win.map((p) => p.altM)),
        vsMeanMs: vsSum / win.length,
        nMeanG: nSum / win.length,
        nMaxG: nMax,
        bankMeanAbsDeg: bankAbsSum / win.length,
        headingDeltaDeg,
        heatLast01: last.heat01,
        heatMax01: heatMax,
        wepAny,
        vneMaxLevel: vneMax,
        fuelLast01: last.fuel01,
        throttleLast: last.throttle,
        lifeLast: last.life,
      };
    },
    overrideInput: (script) => {
      if (!script || script.steps.length === 0) {
        e2eScript = null;
        return;
      }
      e2eScript = {
        durationS: script.durationS,
        steps: [...script.steps].sort((a, b) => a.tS - b.tS),
      };
      e2eScriptElapsedS = 0;
      e2eScriptBaseThrottle = keyboard.throttle;
    },
    pilot: (fn) => {
      e2ePilot = fn;
    },
    world: () => ({ terrain, plane: match?.own?.config ?? planeConfigOf(DEFAULT_PLANE_TYPE) }),
    gfx: {
      scene,
      camera,
      renderer,
      pipeline,
      localMesh: () => match?.ownView?.model.object ?? null,
      groundHeightM: drawnSurfaceM,
      wreckPose: (at, turn) => wreckPose(terrain, at, turn),
      grove: () => scene.getObjectByName('forest_impostor')?.userData.grove as { x: number; z: number },
      direct: (fn) => {
        gfxDirector = fn;
      },
      menu: menuScene,
      menuUi: (screen, plane) => {
        savePlane(plane);
        menu.open(screen);
      },
      leave: () => {
        session.leave('main');
      },
      localModel: () => match?.ownView?.model ?? null,
      models: () => [...(match?.fleet ?? [])].map((plane) => plane.model),
      controls: () => [...(match?.fleet ?? [])].map((plane) => ({ own: plane === match?.ownView, now: { ...plane.controls.now } })),
      get emplacements() {
        return gunSites.views;
      },
      aaVolley: (index, dir) => gunSites.volley(index, 1, 6, dir, camera.position),
      effects: () => ({ explosions, sprites: effects, debris, marks: groundMarks, vapor: wingVapor, gunfire }),
      landing: () => match?.ownView?.landing ?? new LandingFx(),
      recomputeWaves: world.recomputeWaves,
      redrawReflections: world.redrawReflections,
      setQuality: setGraphicsQuality,
      stageEffects: (steps) => {
        gfxEffectsStaged = steps !== null;
        clearEffects();
        for (const step of steps ?? []) {
          step();
          updateEffects(1 / 60);
        }
      },
    },
  };
}

// --- walka (faza 11): pociski są autorytatywne na serwerze; klient rysuje WYŁĄCZNIE
//     kosmetyczne płomienie, smugacze i trafienia (`gunfire.ts`), a kill feed z eventów KILL.
//     Żadnej hit-detekcji po stronie klienta. Strzelec nie dostaje znacznika ani dźwięku trafienia:
//     widzi je tylko na samolocie wroga (iskry, wybuch, dziury, dym). ---
// --- wizualia walki (faza 14, parytet z SP) ---
/** Odcinki smug i obrazki naraz: dziesięć wraków z pełną smugą (6,5 s co 0,1 s), płomienie, odłamki i kilka wybuchów. */
const MAX_EFFECTS = 1600;
const effects = new Effects(scene, renderer, MAX_EFFECTS, QUALITY_PRESETS[graphicsQuality].depthEffects);
/** Atlas i shader dla bieżącego poziomu, gotowe przed pierwszym wybuchem. */
const loadBlasts = (): void => {
  effects.setDetail(QUALITY_PRESETS[graphicsQuality].depthEffects);
  fireLights.limit = graphicsQuality === 'low' ? 2 : MAX_FIRE_LIGHTS;
  void pipeline.compileAsync(effects.object, camera, scene);
  effects.load(graphicsQuality === 'ultra').catch((err: unknown) => {
    console.warn('[effects] wybuchy niewczytane.', err);
  });
};
loadBlasts();
setPlaneTextures(QUALITY_PRESETS[graphicsQuality].planeTextures);
const groundMarks = new GroundMarks(scene, terrain, world.site, (bare) => {
  world.setBurns(bare);
});
groundMarks.load().catch((err: unknown) => {
  console.warn('[ground] kratery niewczytane.', err);
});
const debris = new Debris(
  scene,
  drawnSurfaceM,
  (x, z) => terrain.heightAt(x, z) <= SEA_LEVEL_M,
  (at, size) => explosions.splash(at, size),
);
const explosions: Explosions = new Explosions(effects, debris);
explosions.density = QUALITY_PRESETS[graphicsQuality].effectDensity;
const wingVapor = new WingVapor(scene, MAX_PLAYERS_PER_ROOM * 2);
let highestGroundM = 0; // bez rzeźby, więc niżej z zapasem na nią
for (let i = 0; i < terrain.gridN ** 2; i++)
  highestGroundM = Math.max(highestGroundM, terrain.nodeHeightM(i % terrain.gridN, Math.floor(i / terrain.gridN)));
const surfaceUnderBullet = { heightM: 0, water: true };
const gunfire = new Gunfire(
  scene,
  loadGunfireAtlas(),
  (x, z) => {
    const groundM = drawnTerrainHeightM(terrain, x, z);
    surfaceUnderBullet.water = groundM <= SEA_LEVEL_M;
    surfaceUnderBullet.heightM = Math.max(SEA_LEVEL_M, groundM);
    return surfaceUnderBullet;
  },
  highestGroundM + RELIEF_MAX_M,
);
gunfire.density = QUALITY_PRESETS[graphicsQuality].effectDensity;
const gunSites = new GunSites(buildEmplacements(scene, terrain), gunfire, effects, audio);
/** Scena wspólna dla wszystkich meczów. */
const stage: PlaneStage = { scene, terrain, audio, effects, explosions, debris, groundMarks, wingVapor };
world.onGroundMoved = () => {
  match?.fleet.settle();
  groundMarks.settle();
};
// osobista pomoc HUD (per gracz, localStorage — bez protokołu): strzałki przy krawędzi ekranu wskazujące
// inne samoloty poza polem widzenia. Domyślnie WYŁĄCZONE; przełącznik w poczekalni (aktualizuje flagę na
// żywo przez callback onToggleOffscreenArrows). Czyta tylko pętla renderu markerów.
let showOffscreenArrows = loadOffscreenArrows();
// --- wczytywanie: ekran stoi, aż scena jest gotowa i raz narysowana, bo pierwsza klatka potrafi zająć sekundy ---
const loadProgress = new LoadProgress();
/**
 * Ostatni krok: czekanie na pliki, pasek już na ekranie, kompilacja shaderów w tle, klatka do narysowania,
 * narysowana. Pasek musi wyprzedzać pracę o klatkę, bo w jej trakcie strona się nie odmalowuje.
 */
let finish: 'waiting' | 'announced' | 'compiling' | 'drawing' | 'drawn' = 'waiting';
/**
 * Shadery trzeba skompilować od nowa (wejście do gry, inny poziom). Na „niskiej” robi to po staremu pierwsza klatka: zysk to tylko 1 s,
 * a po wspólnej kompilacji menu na Radeonie z procesora rysowało się zwykle o 1,2 ms dłużej.
 */
let shadersCold = true;
/** Tyle [ms] bez żadnego postępu i gra pokazuje się z tym, co ma; reszta dojdzie później. */
const LOADING_STALL_MS = 12_000;

/** Pokazuje ekran wczytywania; `advanceLoading` sam go zdejmie. */
function startLoading(): void {
  loading.start();
  loadProgress.reset();
  finish = 'waiting';
}

/** Modele 3D samolotów meczu; bez nich widać bryły zastępcze. */
function planesLoaded(): number {
  if (!match) return menuScene.settled ? 1 : 0;
  const ready = match.fleet.loadedFrac;
  return match.own && !match.own.predictor.ready ? Math.min(ready, 0.99) : ready; // nie wiadomo jeszcze, gdzie lecimy
}

/** Wołać co klatkę, dopóki widać ekran wczytywania. Zwraca, czy tę klatkę narysować. */
function advanceLoading(nowMs: number): boolean {
  if (finish === 'drawn') {
    loading.hide();
    return true;
  }
  if (graphicsQuality !== wantedQuality) {
    // pasek musi być na ekranie, zanim przebudowa wyspy zatrzyma stronę
    if (finish === 'announced') {
      setGraphicsQuality(wantedQuality);
      finish = 'waiting';
    } else {
      finish = 'announced';
    }
    return false;
  }
  if (replayDownload) return false; // postęp pokazuje `receiveReplay`
  if (session.phase === 'start') return false; // F5: serwer jeszcze nie powiedział, czy wracamy do meczu
  const { ground, forest, clouds } = world.loaded;
  const loaded: Loaded = { ground, forest, clouds, planes: planesLoaded(), graphics: 0 };
  const done = loadProgress.update(loaded, nowMs);
  const stalled = loadProgress.idleMs(nowMs) > LOADING_STALL_MS;
  const missing = waitingFor(loaded);
  loading.setProgress(done, missing === 'graphics');
  switch (finish) {
    case 'waiting':
      if (missing === 'graphics' || (stalled && (!match || loaded.planes === 1))) finish = 'announced';
      return false;
    case 'announced':
      if (!shadersCold || graphicsQuality === 'low' || stalled) {
        finish = 'drawn';
        shadersCold = false;
        return true;
      }
      finish = 'compiling';
      shadersCold = false;
      pipeline.warmUp(scene, camera).then(shadersCompiled, shadersCompiled);
      return false;
    case 'compiling':
      if (stalled) finish = 'drawing'; // karta nie odpowiada: skompiluje klatka
      return false;
    case 'drawing':
      finish = 'drawn';
      return true;
  }
}

function shadersCompiled(): void {
  if (finish === 'compiling') finish = 'drawing';
}

/** Nowy mecz albo powtórka od czystego stanu; poprzedni, jeśli jeszcze był na ekranie, znika. */
function openMatch(seat: Seat): void {
  closeMenuScene();
  closeMatch();
  match = new Match(stage, seat, inputFrame);
  scoreboard.setLocalId(match.meId);
  menu.hide();
  updateMouseAimEnabled();
}

/** Zamyka mecz i wszystko, co na nim leżało; gdy żaden nie trwa, nie szkodzi. */
function closeMatch(): void {
  stopWatching();
  match?.dispose();
  match = null;
  gunSites.silence();
  gunSites.rebuild();
  clearEffects();
  chaseCamera.reset();
  mouseAim.recenter();
  pause.hide();
  scoreboard.hide();
  results.hide();
  ownHud.hide();
  overlays.hide();
}

function clearEffects(): void {
  gunfire.clear();
  effects.clear();
  debris.clear();
  groundMarks.clear();
  wingVapor.clear();
}

/** Scena pod ekranami menu. Wołać po `closeMatch`. */
function openMenuScene(): void {
  menuScene.show(loadPlane());
  menuScene.enter();
  world.setCloudShadows(false);
  chaseCamera.enabled = false;
  updateMouseAimEnabled();
}

function closeMenuScene(): void {
  menuScene.exit();
  world.setCloudShadows(true);
  camera.fov = BASE_FOV; // od razu, bez dojazdu widocznego na początku meczu
  camera.updateProjectionMatrix();
  chaseCamera.enabled = true;
}

function handleSnapshot(snap: Snapshot): void {
  if (!match || match.replay) return;
  const first = match.ingest(snap);
  if (!first) return;
  // gaz zaczyna od stanu z serwera, a klawisze wciśnięte wcześniej (w menu) przepadają
  keyboard.throttle = first.throttle;
  keyboard.consumeGearToggle();
  keyboard.consumeFlapCycle();
}

// --- zdarzenia walki (faza 11): MUZZLE → smugacze, HIT → iskry i dźwięk u ofiary, KILL → feed ---
function handleEvents(events: GameEvent[]): void {
  if (!match) return;
  const { fleet, own } = match;
  for (const ev of events) {
    if (ev.kind === 'muzzle') {
      const from = fleet.get(ev.ownerId);
      if (from) gunfire.volley(ev.ownerId, from.type, from, ev.seed, ev.groupShots, camera.position);
      from?.noteShot();
    } else if (ev.kind === 'hit') {
      if (ev.victimId === own?.id) audio.hitTaken(ev.cannon); // słyszy tylko trafiony
      const victim = fleet.get(ev.victimId);
      const shooterPos = fleet.get(ev.shooterId)?.object.position ?? null;
      if (victim) gunfire.hit(ev.shooterId, victim, victim.type, ev.zone, ev.cannon, shooterPos);
    } else if (ev.kind === 'kill') {
      onKill(match, ev);
    } else if (ev.kind === 'aaFire') {
      gunSites.volley(ev.index, ev.seed, ev.shots, ev.dir, camera.position);
      if (!quietStep) gunSites.rattle(ev.index);
    } else if (ev.kind === 'aaDestroyed') {
      gunSites.setDestroyed(ev.index, true);
      if (ev.killerId === own?.id) match.note(t('feed.emplacement', { points: EMPLACEMENT_POINTS }));
    }
  }
}

/** Strata na liście, a u gracza także jej przyczyna; rozbity o ziemię wybucha dopiero przy uderzeniu (`PlaneView`). */
function onKill(game: Match, loss: Loss): void {
  const { victimId, cause } = loss;
  if (victimId === game.own?.id) game.death.noteKill(cause, game.ownView ? criticalZoneLabel(game.ownView.damage) : null);
  game.note(lossLine(loss, (id) => pilots.nameOf(id), game));
  if (cause !== 'ground') game.fleet.get(victimId)?.burst();
}

/** Tekst błędu lobby po kodzie; komunikat serwera jest tylko po polsku, więc zostaje na kody nieznane klientowi. */
function localizeLobbyError(code: string, serverMessage: string): string {
  const map: Record<string, MessageKey> = {
    version: 'error.version',
    notHost: 'error.notHost',
    badCode: 'error.badCode',
    full: 'error.full',
  };
  const key = map[code];
  return key ? t(key) : serverMessage;
}

// --- menu (docs/menu-v2.md, M6) ---
const fullscreen = new Fullscreen(loadFullscreen(), onFullscreenChange);

/** Poziom wybrany w ustawieniach; gra przechodzi na niego dopiero, gdy gracz przestanie zmieniać. */
let wantedQuality = graphicsQuality;
let qualityTimer = 0;
/** Tyle [ms] po ostatnim naciśnięciu: przebudowa sceny zatrzymuje grę na sekundy, więc poziomy mijane po drodze się pomija. */
const QUALITY_SETTLE_MS = 700;

function chooseQuality(quality: GraphicsQuality): void {
  saveGraphicsQuality(quality);
  wantedQuality = quality;
  window.clearTimeout(qualityTimer);
  qualityTimer = window.setTimeout(applyWantedQuality, QUALITY_SETTLE_MS);
}

/** Zasłania scenę; samą zmianę robi `advanceLoading`. */
function applyWantedQuality(): void {
  window.clearTimeout(qualityTimer);
  if (wantedQuality !== graphicsQuality) startLoading();
}

function setGraphicsQuality(quality: GraphicsQuality): void {
  graphicsQuality = wantedQuality = quality;
  shadersCold = true;
  world.setQuality(QUALITY_PRESETS[quality]);
  pipeline.setPreset(QUALITY_PRESETS[quality]);
  explosions.density = QUALITY_PRESETS[quality].effectDensity;
  loadBlasts();
  setPlaneTextures(QUALITY_PRESETS[quality].planeTextures);
  resize();
}

function setOffscreenArrows(enabled: boolean): void {
  showOffscreenArrows = enabled;
  session.net?.setOffscreenArrows(enabled); // rozgłoś do pokoju → tabela wyników pokazuje, kto lata z pomocą
}

const menu = new MenuUI({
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
    watchReplay: (summary) => downloadReplay(summary),
    deleteReplays: (ids) => session.net?.deleteReplays(ids),
  },
  onScreen: (screen) => {
    if (screen !== 'settings') applyWantedQuality();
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
    return wantedQuality;
  },
  set quality(quality) {
    chooseQuality(quality);
  },
  get offscreenArrows() {
    return showOffscreenArrows;
  },
  set offscreenArrows(enabled) {
    saveOffscreenArrows(enabled);
    setOffscreenArrows(enabled);
  },
  get motionBlur() {
    return motionBlur;
  },
  set motionBlur(enabled) {
    motionBlur = enabled;
    saveMotionBlur(enabled);
  },
  get fullscreen() {
    return fullscreen.active;
  },
  set fullscreen(on) {
    saveFullscreen(on);
    fullscreen.set(on);
  },
  get volume() {
    return audio.isMuted ? 0 : audio.masterVolume;
  },
  set volume(v) {
    audio.setVolume(v);
  },
});

/** Stan połączenia na dolnym pasku menu. Ping mierzy odpytywanie listy pokoi. */
function updateMenuStatus(): void {
  if (!menu.visible) return;
  const parts = [loadNick()];
  const { net } = session;
  if (!net || net.status === 'error' || net.status === 'closed') parts.push(t('menu.offline'));
  else if (net.status !== 'connected') parts.push(t('menu.connecting'));
  else parts.push(t('menu.connected'), ...(net.rttMs > 0 ? [t('menu.ping', { ms: net.rttMs })] : []));
  menu.setStatus(parts.join('  ·  '));
}

// --- tabela pod Tab i ekran końca meczu (faza 13) ---
const scoreboard = new Scoreboard();
const results = new ResultsScreen({
  onReturn: () => session.closeResults(),
  onReplay: () => session.leave('replays'),
  onLeave: () => session.leave(session.solo ? 'main' : 'multiplayer'),
});

// --- warstwa śmierci gracza (faza 16): nakładka decyzji + tryb obserwatora ---
const downedOverlay = new DownedOverlay(
  () => spectate(), // gdy jest kogo oglądać
  () => scoreboard.toggle(), // tabela wyników (poza tym też na Tab)
  () => endMission(),
);

// --- HUD ---
const ownHud = new OwnHud();
const killFeed = new KillFeed();
const stats = new FrameStats();
const overlays = new HudOverlays({
  camera,
  screen: app,
  terrain,
  pilots,
  mouseAim,
  downed: downedOverlay,
  get offscreenArrows() {
    return showOffscreenArrows;
  },
  get screenOpen() {
    return screenOpen();
  },
  cloudCoverAt: (point) => world.cloudCoverAt(point),
});

/** Głośność w ustawieniach i w pauzie; wyciszenie (klawisz M) czyta się jako 0. */
const pause = new PauseScreen({
  resume,
  end: () => endMission(),
  get volume() {
    return audio.isMuted ? 0 : audio.masterVolume;
  },
  set volume(v) {
    audio.setVolume(v);
  },
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyM' || isEditingText()) return;
  audio.toggleMute();
  menu.refresh();
  pause.refresh();
});

/** Gracz po stracie samolotu wybiera tryb obserwatora. */
function spectate(): void {
  if (match?.death.state !== 'wreck') return;
  match.death.state = 'spectating';
  downedOverlay.hide();
}

function applyStandings(msg: StandingsMessage): void {
  if (!match) return;
  match.applyStandings(msg);
  scoreboard.update(msg.rows, msg.mode, match.faction, standingExtras(match, msg.rows, pilots, showOffscreenArrows));
  // synchronizacja stanu stanowisk (v6) — dla późno dołączających i na wypadek zgubionego eventu
  msg.aaDestroyed.forEach((destroyed, i) => gunSites.setDestroyed(i, destroyed));
}

function showResults(game: Match): void {
  if (!game.end) return;
  game.resultsShown = true;
  scoreboard.hide();
  results.open({ ...game.end, extras: standingExtras(game, game.end.msg.rows, pilots, showOffscreenArrows, true), solo: session.solo });
  updateMouseAimEnabled(); // zwycięzca ma jeszcze przejętą mysz, a potrzebuje kursora
}

/** Tab w fazie wyników: chowa i przywraca ekran, żeby było widać świat. */
function toggleResultsVisible(): void {
  if (results.visible) results.hide();
  else if (match) showResults(match);
}

// --- obserwator (docs/obserwator-i-5v5.md): mecz na żywo bez własnego samolotu, w panelu widza jak powtórka ---

function startWatching(view: LiveView): void {
  liveBar = new LiveBar({
    changePilot: (step) => view.changePilot(step),
    toggleCamera: toggleWatchCamera,
    click: () => audio.uiClick(),
    exit: openPause,
  });
  openWatchView((id) => (view.viewedId = id));
}

function stopWatching(): void {
  liveBar?.dispose();
  replayBar?.dispose();
  liveBar = replayBar = null;
  orbit.lockPointer = true;
  orbit.enabled = false;
  overlays.onPick = null;
}

/** Wspólne dla meczu na żywo i powtórki: kamera pod myszą z wolnym kursorem i lista pilotów do klikania. */
function openWatchView(onPick: (id: number) => void): void {
  orbit.lockPointer = false;
  orbit.enabled = true; // pierwsze przeciągnięcie myszą samo włącza swobodną kamerę
  overlays.onPick = onPick;
}

function updateLive(game: Match, live: LiveView, frameDtS: number): void {
  live.update(frameDtS, (id) => game.fleet.get(id)?.alive === true);
  const { viewedId, viewed } = live;
  if (game.interpolator.sample(viewedId, watchedPose)) followWatched(game, frameDtS);
  if (viewedId >= 0) liveBar?.update(updateWatchView(game, viewed, viewedId));
}

// --- powtórki (docs/bot-as-v3.md, T6): plik przychodzi od serwera, a scenę rysuje ten sam kod co w meczu ---

function downloadReplay(summary: ReplaySummary): void {
  const { net } = session;
  if (!net || net.status !== 'connected') {
    menu.showNotice(t('menu.offline'));
    return;
  }
  replayDownload = { summary, file: null, got: 0 };
  startLoading();
  net.requestReplay(summary.id);
}

function receiveReplay(chunk: Uint8Array): void {
  const download = replayDownload;
  if (!download?.file) return;
  try {
    download.file.set(chunk, download.got);
    download.got += chunk.length;
    loading.setProgress((download.got / download.file.length) * 0.5); // druga połowa paska to scena
    if (download.got < download.file.length) return;
    replayDownload = null;
    enterReplay(download.summary, download.file);
  } catch (err) {
    console.error('[powtórka]', err);
    failReplay();
  }
}

function failReplay(): void {
  replayDownload = null;
  loading.hide();
  if (match?.replay) exitReplay();
  menu.showNotice(t('replays.failed'));
}

function enterReplay(summary: ReplaySummary, file: Uint8Array): void {
  const replaying = new ReplaySession(readRecording(file), summary, { restage: restageReplay, step: stepReplay, silence: silenceReplay });
  session.enterReplay();
  openMatch({ kind: 'replay', session: replaying });
  startLoading(); // pasek idzie dalej od miejsca, w którym skończyło się pobieranie
  openWatchView((id) => (replaying.viewedId = id));
  replayBar = new ReplayBar(
    {
      togglePlay: () => replaying.togglePlay(),
      seek: (timeS, settle) => replaying.seek(timeS, settle),
      changeSpeed: (step) => replaying.changeSpeed(step),
      changePilot: (step) => replaying.changePilot(step),
      toggleCamera: toggleWatchCamera,
      click: () => audio.uiClick(),
      exit: exitReplay,
    },
    replaying.line.durationS,
    replayMarks(replaying),
  );
}

function exitReplay(): void {
  session.openMenu('replays', `replay${match?.replay?.summary.id ?? ''}`);
}

/** Straty na osi czasu, z punktu widzenia gracza: zielone po stronie wroga, czerwone po własnej; u widza bez barw. */
function replayMarks({ line, summary }: ReplaySession): ReplayMark[] {
  const factions = new Map(summary.pilots.map((p) => [p.id, p.faction]));
  const nick = (id: number): string => {
    const pilot = summary.pilots.find((p) => p.id === id);
    return pilot ? pilotNameOf(pilot.nick, pilot.isBot) : `#${String(id)}`;
  };
  const own = summary.youId === null ? undefined : factions.get(summary.youId);
  return line.kills.map(({ timeS, kill }) => {
    const ownLoss = own !== undefined && factions.get(kill.victimId) === own;
    const byUs = own !== undefined && kill.cause === 'air' && factions.get(kill.killerId) === own;
    const label = lossLine(kill, nick, null);
    return { timeS, label, tone: ownLoss ? 'bad' : byUs ? 'good' : 'plain' };
  });
}

function stepReplay(dtS: number, quiet: boolean): void {
  if (!match?.replay) return;
  const { line } = match.replay;
  quietStep = quiet;
  const before = line.standings;
  line.advance(dtS, handleEvents);
  if (line.standings && line.standings !== before) applyStandings(line.standings);
  match.fleet.sync(line.entities);
  match.movePlanes(dtS, quiet);
  updateWorldVisuals(match, dtS);
  gunSites.update(dtS);
  quietStep = false;
}

function silenceReplay(): void {
  match?.fleet.silence();
  gunSites.silence();
}

/** Scena po skoku w czasie: cofa wraki i uszkodzenia, a rozbite wcześniej samoloty kładzie bez wybuchu. */
function restageReplay(): void {
  if (!match?.replay) return;
  const { fleet, killFeed } = match;
  const { line } = match.replay;
  clearEffects();
  killFeed.length = 0;
  fleet.forgetHistory();
  fleet.sync(line.entities);
  if (line.standings) applyStandings(line.standings);
  const destroyed = line.destroyedEmplacements();
  gunSites.views.forEach((_, i) => gunSites.setDestroyed(i, destroyed.has(i)));
  for (const e of line.entities) if (e.life === 'dead') fleet.get(e.id)?.layDead(e);
  chaseCamera.reset();
}

/** Położenie oglądanego samolotu, w powtórce i na żywo. */
const watchedPose = createInterpolatedState();

function setWatchCamera(game: Match, mode: Match['cameraMode']): void {
  game.cameraMode = mode;
  if (mode === 'orbitalna') orbit.startFrom(watchedPose.position);
  else chaseCamera.reset();
}
function toggleWatchCamera(): void {
  if (match) setWatchCamera(match, match.cameraMode === 'orbitalna' ? 'pościgowa' : 'orbitalna');
}
window.addEventListener(
  'pointermove',
  (e) => {
    const dragged = (e.buttons & 1) !== 0 && e.target === renderer.domElement;
    if (match && !match.own && match.cameraMode === 'pościgowa' && dragged) setWatchCamera(match, 'orbitalna');
  },
  { capture: true }, // przed OrbitCamera, żeby ten sam ruch już obracał
);

function updateReplay(game: Match, replay: ReplaySession, frameDtS: number): void {
  const dtS = replay.frame(loading.visible ? 0 : frameDtS);
  const { line, viewedId } = replay;
  if (line.sample(viewedId, watchedPose)) followWatched(game, frameDtS);
  killFeed.update(game, dtS);
  replayBar?.update({
    ...updateWatchView(game, line.entity(viewedId) ?? null, viewedId),
    timeS: line.timeS,
    playing: replay.playing,
    ended: line.ended,
    speed: replay.speed,
  });
}

function followWatched(game: Match, frameDtS: number): void {
  const { position, orientation, velocity, onGround, life } = watchedPose;
  // rozbity samolot kamera ogląda z poziomu, jak stojący: z góry patrzyłaby prosto w jego dym
  followPlane(game, frameDtS, position, orientation, velocity, 0, onGround || life === 'dead');
}

/** Znaczniki, lista pilotów, strefa i przyrządy oglądanego samolotu; oddaje treść panelu widza. */
function updateWatchView(game: Match, entity: EntitySnapshot | null, viewedId: number): WatchState {
  const { fleet } = game;
  camera.updateMatrixWorld(); // znaczniki liczą się z kamery ustawionej przed chwilą
  overlays.updateWatch(game, viewedId, watchedPose.position);

  const pilot = pilots.get(viewedId);
  const flying = watchedPose.life !== 'dead';
  const plane = planeConfigOf(fleet.typeOf(viewedId));
  ownHud.showDamage(entity && flying ? entity.damage : null, entity?.healthFrac ?? 0);
  const iasMs = tasToIasMs(watchedPose.velocity.length(), airDensityKgM3(watchedPose.position.y));
  const percent = (frac: number): number => Math.round(frac * 100);
  return {
    camera: game.cameraMode === 'orbitalna' ? 'replay.camera.orbit' : 'replay.camera.chase',
    pilot: pilots.nameOf(viewedId),
    plane: [planeLabelOf(fleet.typeOf(viewedId)), ...(pilot?.botDifficulty ? [difficultyLabelOf(pilot.botDifficulty)] : [])].join(', '),
    colorCss: pilotColorCss(game, viewedId),
    data:
      entity && flying
        ? [
            t('replay.speedKmh', { n: Math.round(iasMs * MS_TO_KMH) }),
            t('replay.altitude', { n: Math.round(watchedPose.position.y) }),
            `${(fleet.get(viewedId)?.loadG ?? 1).toFixed(1)} G`,
            t('replay.ammo', {
              n: secondaryAmmoMaxOf(plane) > 0 ? `${String(percent(entity.ammoFrac))}% / ${String(percent(entity.ammoSecondaryFrac))}` : percent(entity.ammoFrac),
            }),
            t('replay.fuel', { n: percent(entity.fuelFrac) }),
          ]
        : [t('replay.lost')],
  };
}

// --- pętla wejścia (60 Hz, niezależnie od fps renderu) ---
const scratchNose = new Vector3();
const scratchBufferSize = new Vector2();
const scratchAim = new Vector3();
let sequence = 0;
const inputFrame: InputFrame = {
  sequence: 0,
  ackServerTick: 0,
  throttle: 0.8,
  pitchUp: 0,
  rollRight: 0,
  yawRight: 0,
  fire: false,
  wep: false,
  flaps: 0,
  gear: false,
  aimX: 0,
  aimY: 0,
  aimZ: 1,
};

function sendInputTick(own: OwnPlane, dtS: number): void {
  // przed pierwszym snapshotem nie znamy gazu ani podwozia: po powrocie do meczu domyślne wartości ruszyłyby samolot
  // stojący na lotnisku albo schowały podwozie w podejściu
  const { net } = session;
  const { predictor } = own;
  if (!net || !predictor.ready) return;
  keyboard.update(dtS);
  let pitchUp = keyboard.pitchDeflection;
  let rollRight = keyboard.rollDeflection;
  let yawRight = keyboard.yawDeflection;
  let throttleCmd = keyboard.throttle;
  let fireCmd = triggerHeld();
  let wepCmd = keyboard.wepHeld;
  let scriptActive = false;

  // Skrypt E2E (sonda __acDebug, tylko DEV): deterministyczna sekwencja zastępuje pilota
  // (mysz I klawiaturę) — pomiary w przeglądarce bez ruszania myszą. Pola kroków niosą się
  // do przodu; po durationS sterowanie wraca do gracza, a gaz ZOSTAJE na wartości skryptu
  // (skok do gazu sprzed skryptu psułby okno pomiarowe tuż po manewrze).
  if (import.meta.env.DEV && e2eScript) {
    e2eScriptElapsedS += dtS;
    const scriptTS = Math.min(e2eScriptElapsedS, e2eScript.durationS);
    let th = e2eScriptBaseThrottle;
    let pu = 0;
    let rr = 0;
    let yr = 0;
    let fi = false;
    let we = false;
    let fl = 0;
    for (const step of e2eScript.steps) {
      if (step.tS > scriptTS) break;
      if (step.throttle !== undefined) th = step.throttle;
      if (step.pitchUp !== undefined) pu = step.pitchUp;
      if (step.rollRight !== undefined) rr = step.rollRight;
      if (step.yawRight !== undefined) yr = step.yawRight;
      if (step.fire !== undefined) fi = step.fire;
      if (step.wep !== undefined) we = step.wep;
      if (step.flaps !== undefined) fl = step.flaps;
    }
    throttleCmd = th;
    pitchUp = pu;
    rollRight = rr;
    yawRight = yr;
    fireCmd = fi;
    wepCmd = we;
    own.flapIndex = fl;
    scriptActive = true;
    if (e2eScriptElapsedS >= e2eScript.durationS) {
      e2eScript = null;
      keyboard.throttle = th;
    }
  }

  getForward(predictor.sim.state.orientation, scratchNose);

  const hasKeyboard = pitchUp !== 0 || rollRight !== 0 || yawRight !== 0;
  // `enabled` obok `locked`: pointer lock trwa też w kamerze orbitalnej (uwięzienie kursora), ale mysz
  // NIE steruje wtedy lotem — bez tej bramki advance() liczyłby aim z bazy ORBITALNEJ kamery i skręcał
  // samolot podczas rozglądania się.
  if (!scriptActive && mouseAim.locked && mouseAim.enabled && !hasKeyboard) {
    // aim = punkt świata „pod celownikiem" (War Thunder): kotwica w świecie, nos dolatuje i STAJE.
    // advance wchłania ruch myszy i przelicza aimDir (celownik osiada do środka, gdy nos dosięgnie celu).
    // scratchNose (kierunek nosa) służy do ZASIEWU po przejęciu steru: celownik startuje na nosie, nie
    // na osi (być może swobodnej) kamery → powrót z widoku swobodnego bez nagłej zmiany kierunku lotu.
    mouseAim.advance(camera, scratchNose);
    mouseAim.aimDirection(scratchAim);
  } else {
    // klawiatura steruje bezpośrednio (albo brak myszy/skrypt E2E): aim = nos, celownik zdejmuje
    // zasiew — następne przejęcie steru myszą zasieje aimDir z powrotem na nosie (gładko)
    mouseAim.recenter();
    scratchAim.copy(scratchNose);
  }

  inputFrame.sequence = ++sequence;
  // echo najnowszego ticku serwera → serwer liczy z niego rewind lag-comp (faza 11)
  inputFrame.ackServerTick = net.latestSnapshot?.serverTick ?? 0;
  inputFrame.throttle = throttleCmd;
  inputFrame.pitchUp = pitchUp;
  inputFrame.rollRight = rollRight;
  inputFrame.yawRight = yawRight;
  inputFrame.fire = fireCmd;
  inputFrame.wep = wepCmd;
  // klapy (R3): F cyklicznie przełącza pozycje 0..n−1 lokalnego samolotu. Skrypt E2E steruje wprost.
  if (!scriptActive && keyboard.consumeFlapCycle()) own.nextFlaps();
  inputFrame.flaps = own.flapIndex;
  if (keyboard.consumeGearToggle()) own.gearDown = !own.gearDown;
  inputFrame.gear = own.gearDown;
  inputFrame.aimX = scratchAim.x;
  inputFrame.aimY = scratchAim.y;
  inputFrame.aimZ = scratchAim.z;
  if (import.meta.env.DEV) e2ePilot?.(inputFrame, predictor.sim.state);

  net.sendInput(inputFrame);
  predictor.predict(inputFrame, inputFrame.sequence);
  // telemetria sondy E2E — po predict, więc próbka widzi stan PO ticku (spójnie z HUD)
  if (import.meta.env.DEV) recordTelemetry(dtS, own);
}

function updateConnMessage(): void {
  if (webglLost || session.phase === 'replay') return;
  const { trouble } = session;
  if (!trouble) {
    message.set(null);
    return;
  }
  if (trouble.kind === 'retrying') {
    message.set({ title: t('conn.reconnecting'), text: t(match?.live ? 'conn.reconnectingWatching' : 'conn.reconnectingMsg', { s: trouble.leftS }) });
    return;
  }
  const [title, label]: [MessageKey, MessageKey] =
    trouble.kind === 'error' ? ['conn.errorHead', 'conn.tryAgain'] : ['conn.closedHead', 'conn.reconnect'];
  if (session.phase === 'playing') loading.hide(); // zerwanie w trakcie wczytywania meczu
  message.set({ title: t(title), text: trouble.text, action: { label: t(label), run: () => location.reload() } });
  if (document.pointerLockElement) document.exitPointerLock();
}

// --- render wizualiów świata (faza 14 + uszkodzenia 22 cz.4): wybuchy, dym/ogień, strzelanie ---
function updateEffects(dtS: number): void {
  debris.update(dtS, effects);
  effects.update(dtS, camera);
  groundMarks.update(dtS);
  gunfire.step(dtS, camera.position);
  gunfire.update(dtS, camera, app.clientHeight);
  wingVapor.update(dtS, camera);
}

function updateWorldVisuals({ fleet }: Match, frameDtS: number): void {
  if (import.meta.env.DEV && gfxEffectsStaged) return;
  fleet.emit(frameDtS, QUALITY_PRESETS[graphicsQuality].effectDensity);
  updateEffects(frameDtS);
}

// --- przełączniki debug: [N] overlay sieci, [P] panel symulatora (tylko dev) ---
let conditionsPanel: NetConditionsPanel | undefined;
let panelLoading = false;
window.addEventListener('keydown', (event) => {
  // nie przechwytuj skrótów, gdy gracz pisze w polu tekstowym (np. czat poczekalni) —
  // inaczej każde „n" przełączałoby panel sieci, „p" panel warunków sieci itd.
  if (isEditingText()) return;
  if (event.code === 'KeyN') {
    overlay.toggle();
  } else if (event.code === 'KeyP' && import.meta.env.DEV && session.net) {
    if (conditionsPanel) {
      conditionsPanel.toggle();
    } else if (!panelLoading) {
      panelLoading = true;
      const { conditions } = session.net;
      void import('./net/net-conditions-panel').then((m) => {
        conditionsPanel = m.createNetConditionsPanel(conditions);
      });
    }
  }
});

// --- pętla renderu ---
let lastMs = performance.now();
let inputAccumS = 0;
const TELEPORT_JUMP_M = 1000;
/** Kamera za wskazanym samolotem albo swobodna wokół niego. */
function followPlane(game: Match, dtS: number, pos: Vector3, quat: Quaternion, vel: Vector3, buffet: number, onGround: boolean): void {
  // zawinięcie torusa / przeskok na innego obserwowanego = teleport → reset kamery (bez smużenia)
  if (game.followed && game.followed.distanceTo(pos) > TELEPORT_JUMP_M) chaseCamera.reset();
  (game.followed ??= new Vector3()).copy(pos);
  if (game.cameraMode === 'orbitalna') orbit.update(pos);
  else chaseCamera.update(dtS, pos, quat, vel, buffet, onGround);
  // kamera nigdy pod powierzchnią (wrak/orbita nisko nad ziemią wbijały ją w teren)
  const cameraFloorM = drawnSurfaceM(camera.position.x, camera.position.z) + 3;
  if (camera.position.y < cameraFloorM) camera.position.y = cameraFloorM;
}

/** Klatka meczu na żywo. */
function updateMatch(game: Match, frameDtS: number): void {
  const { own, live, spectator } = game;
  inputAccumS = Math.min(inputAccumS + frameDtS, 0.25);
  while (inputAccumS >= INPUT_DT_S) {
    if (own) sendInputTick(own, INPUT_DT_S);
    inputAccumS -= INPUT_DT_S;
  }
  // ułamek niewykorzystanego akumulatora: bez niego własny samolot „schodkuje” przy fps > 60 Hz
  const change = game.advance(frameDtS, inputAccumS / INPUT_DT_S);
  if (change === 'respawned') {
    downedOverlay.hide();
    mouseAim.recenter(); // nowe życie nie dziedziczy wychylenia celownika
  }
  if (change) updateMouseAimEnabled(); // pasek po zestrzeleniu potrzebuje kursora
  if (game.resultsDue) showResults(game);

  const flying = own?.predictor.ready === true;
  if (own && flying) {
    // patrzymy z obserwowanego samolotu, jeśli gracz go wybrał, inaczej z własnego: w locie, we wraku i w miejscu katastrofy
    const { sim, renderPosition, renderOrientation } = own.predictor;
    if (game.spectating && spectator.valid) {
      const { position, orientation, velocity, onGround } = spectator.pose;
      followPlane(game, frameDtS, position, orientation, velocity, 0, onGround);
    } else {
      followPlane(game, frameDtS, renderPosition, renderOrientation, sim.state.velocity, sim.stallEffects.buffetIntensity, sim.state.onGround);
    }
    game.updateWind();
  }
  stats.notePing(frameDtS, session.net?.rttMs ?? 0);
  killFeed.update(game, frameDtS);
  updateWorldVisuals(game, frameDtS);
  gunSites.update(frameDtS);
  if (live) updateLive(game, live, frameDtS);
  else if (own && flying) {
    ownHud.update(game, own, frameDtS, { mouse: mouseAim.locked, wepHeld: keyboard.wepHeld }, stats.rows);
    overlays.updatePilot(game, own);
  }
}

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const frameDtS = Math.min(0.1, (now - lastMs) / 1000);
  lastMs = now;
  stats.countFrame(frameDtS);


  // Przybliżenie PPM (luneta): płynnie prowadź FOV do celu i skaluj czułość celowania myszą wprost
  // proporcjonalnie do FOV. Liczone co klatkę (także poza 'playing'), by zoom zawsze wracał do bazy.
  const targetFov = aimZoomActive() ? ZOOM_FOV : BASE_FOV;
  if (!menuScene.active && camera.fov !== targetFov) {
    camera.fov += (targetFov - camera.fov) * -Math.expm1(-frameDtS / ZOOM_FOV_TAU_S);
    if (Math.abs(camera.fov - targetFov) < 0.05) camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }
  mouseAim.aimSensitivityScale = camera.fov / BASE_FOV;

  if (match?.replay) updateReplay(match, match.replay, frameDtS);
  else if (match) updateMatch(match, frameDtS);
  else {
    const { room } = session;
    const mine = room?.players.find((p) => p.id === room.youId);
    if (mine && !session.soloStarting) menuScene.show(mine.planeType);
    menuScene.update(frameDtS);
  }

  updateConnMessage();
  updateMenuStatus();
  if (loading.visible && !advanceLoading(now)) return;

  if (import.meta.env.DEV) {
    gfxDirector?.();
    if (gfxEffectsStaged) updateEffects(0); // czas stoi, ale sortowanie i wstęgi zależą od kamery ujęcia
  }
  const viewedId = match?.replay?.viewedId ?? match?.live?.viewedId ?? (match?.spectating ? match.spectator.targetId : null) ?? match?.own?.id ?? null;
  const viewedPos = match?.fleet.get(viewedId)?.object.position ?? menuScene.planePosition;
  world.update(camera, viewedPos, effects.center);
  match?.fleet.castGroundShadows();
  updateGroundShadows(camera, renderer.getDrawingBufferSize(scratchBufferSize));
  const { net } = session;
  if (net) {
    overlay.update({
      status: net.status,
      rttMs: net.rttMs,
      conditions: net.conditions,
      reconcile: match?.own?.predictor.metrics ?? null,
      bufferMs: match?.interpolator.bufferMs ?? 0,
      lostSnapshots: match?.interpolator.lostSnapshots ?? 0,
      remoteCount: match?.fleet.othersShown ?? 0,
      extrapolatingCount: match?.fleet.othersExtrapolated ?? 0,
    });
  }
  // przy lunecie obraz ma być ostry, bo wtedy się celuje
  pipeline.motionBlur = motionBlur && match !== null && camera.fov === BASE_FOV;
  pipeline.wetness = match ? world.wetness : 0;
  match?.fleet.heatExhausts(camera.position);
  pipeline.render(scene, camera);
});

const applyPageLang = (): void => {
  document.documentElement.lang = getLang();
};
applyPageLang();
onLangChange(applyPageLang);

session.start();
