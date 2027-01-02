import { PerspectiveCamera, Scene, Vector2, type WebGLRenderer } from 'three';
import { SEA_LEVEL_M, createGameMap, type Snapshot, type StandingsMessage } from '@air-combat/shared';
import { QualitySwitch, createRenderer } from './app/graphics';
import { LoadingFlow } from './app/loading-flow';
import { listenToMatchKeys } from './app/match-keys';
import { LiveSettings, createMenuHost } from './app/menu-wiring';
import { Replays } from './app/replays';
import { menuStatus, refusalText, troubleMessage } from './app/session-texts';
import { AudioManager } from './audio/audio-manager';
import { PilotInput } from './controls/pilot-input';
import { BASE_FOV, ViewControl, type PlayState } from './controls/view-control';
import { installAcDebug } from './debug/ac-debug';
import { requireEl } from './dom';
import { Fullscreen } from './fullscreen';
import { BattleEvents } from './game/battle-events';
import { Battlefield } from './game/battlefield';
import { Match, type Seat } from './game/match';
import { Watching } from './game/watching';
import { QUALITY_PRESETS, pixelRatioFor, type GraphicsQuality } from './graphics-quality';
import { addGroundObjects } from './ground-objects';
import { updateGroundShadows } from './ground-shadow';
import { FrameStats } from './hud/frame-stats';
import { KillFeed } from './hud/kill-feed';
import { OwnHud } from './hud/own-hud';
import { HudOverlays } from './hud/overlays';
import { Pilots, standingExtras } from './hud/standings-view';
import { getLang, onLangChange, t } from './i18n';
import { LoadingScreen } from './loading-screen';
import { MAP_FILES } from './map-files';
import { createMenuScene } from './menu-scene';
import { DownedOverlay } from './menu/downed-overlay';
import { MenuUI } from './menu/menu-ui';
import './hud.css'; // po menu.css z menu-ui: korzysta z jego krojów i barw
import { MessageScreen } from './menu/message-screen';
import { setClickSound } from './menu/panel';
import { PauseScreen } from './menu/pause-screen';
import { ResultsScreen } from './menu/results-screen';
import { isObserver } from './menu/room-view';
import { Scoreboard } from './menu/score-table';
import { loadFullscreen, loadNick, loadPlane } from './player-settings';
import { createRenderPipeline } from './render-pipeline';
import { LiveView } from './replay/live-view';
import { Session, type SessionScreens } from './session/session';
import { CAMERA_FAR_M, createSkyEnvironment, createWorld } from './world';
import { drawnTerrainHeightM, type DrawnMap } from './wreck-pose';

// Skleja grę w przeglądarce i trzyma pętlę klatki. Połączeniem, pokojem i przejściami między ekranami rządzi `session/`, tym, co żyje
// jeden mecz, `game/`, sterowaniem i kamerą `controls/`, a napisami na obrazie `hud/`. Serwer jest autorytetem: klient przewiduje
// tylko własny lot, obcych interpoluje, a pociski rysuje z jego zdarzeń i nie liczy trafień.

/** Mecz albo powtórka na ekranie; null w menu i w poczekalni. */
let match: Match | null = null;
const play: PlayState = {
  get match() {
    return match;
  },
  get screenOpen() {
    return pause.visible || match?.resultsShown === true;
  },
};
const app = requireEl('app');
const settings = new LiveSettings();
const loading = new LoadingScreen();
const message = new MessageScreen();

// --- obraz ---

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

let renderer: WebGLRenderer;
try {
  renderer = createRenderer();
} catch (err) {
  showWebglError();
  throw err instanceof Error ? err : new Error('inicjalizacja WebGL nie powiodła się');
}
const canvas = renderer.domElement;
const quality = new QualitySwitch(() => loadingFlow.start(), rebuildScene);
const pipeline = createRenderPipeline(renderer, QUALITY_PRESETS[quality.current]);
app.appendChild(canvas);
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  showWebglError();
});
canvas.addEventListener('webglcontextrestored', () => {
  webglLost = false;
  message.set(null);
  scene.environment = createSkyEnvironment(renderer);
  menuScene.restoreEnvironment(scene.environment);
  world.reload();
});

const scene = new Scene();
const camera = new PerspectiveCamera(BASE_FOV, 1, 1, CAMERA_FAR_M);
camera.position.set(0, 1500, -1000);
camera.lookAt(0, 800, 0);

// ta sama mapa co na serwerze
const map: DrawnMap = createGameMap();
const mapFiles = MAP_FILES[map.name];
/** Rysowana powierzchnia pod punktem: grunt z rzeźbą albo tafla morza. */
const surfaceM = (x: number, z: number): number => Math.max(SEA_LEVEL_M, drawnTerrainHeightM(map, x, z));
const view = new ViewControl(camera, canvas, play, surfaceM);
const input = new PilotInput(view, camera, play);
const world = createWorld(scene, map, QUALITY_PRESETS[quality.current], renderer);
// Ozdoby wyspy (etap G6): lotnisko, port, latarnia, skały — bez kolizji.
addGroundObjects(scene, mapFiles.groundModel);
// Tło menu i poczekalni: samolot na lotnisku. Poza menu nie ma go w scenie.
const menuScene = createMenuScene(scene, camera, renderer, pipeline, (x, z) => drawnTerrainHeightM(map, x, z), mapFiles);
// Słońce (światło kierunkowe) tworzy createWorld; światło rozproszone i odbicia dodaje mapa z nieba.
scene.environment = createSkyEnvironment(renderer);

// Dźwięk (faza 21): listener na kamerze, więc obcych słychać z ich miejsca. Pliki (ok. 180 KB) ładują się od razu, a odblokowuje je
// pierwszy gest gracza, bo wcześniej przeglądarka nie pozwala grać.
const audio = new AudioManager(camera, scene);
void audio.load();
setClickSound(() => audio.uiClick());
window.addEventListener('pointerdown', () => audio.unlock());
window.addEventListener('keydown', () => audio.unlock());

function resize(): void {
  const { clientWidth, clientHeight } = app;
  // przy każdej zmianie rozmiaru, bo devicePixelRatio zmienia się z zoomem strony i między monitorami
  renderer.setPixelRatio(pixelRatioFor(quality.current, window.devicePixelRatio));
  renderer.setSize(clientWidth, clientHeight);
  camera.aspect = clientWidth / clientHeight || 1;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const field = new Battlefield({ scene, camera, renderer, pipeline, world, map, audio, screen: app, surfaceM }, quality.current);
world.onGroundMoved = () => {
  match?.fleet.settle();
  field.groundMarks.settle();
};

/** Scena na innym poziomie grafiki; stronę na ten czas zasłania ekran wczytywania. */
function rebuildScene(next: GraphicsQuality): void {
  loadingFlow.noteNewShaders();
  world.setQuality(QUALITY_PRESETS[next]);
  pipeline.setPreset(QUALITY_PRESETS[next]);
  field.setQuality(next);
  resize();
}

const loadingFlow: LoadingFlow = new LoadingFlow({
  screen: loading,
  quality,
  get undecided() {
    return replays.downloading || session.phase === 'start';
  },
  get parts() {
    return { ...world.loaded, planes: match ? match.planesLoaded : menuScene.settled ? 1 : 0 };
  },
  get inMatch() {
    return match !== null;
  },
  compileShaders: () => pipeline.warmUp(scene, camera),
});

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
    input.startMatch();
    const live = isObserver(room) ? new LiveView() : null;
    openMatch(live ? { kind: 'live', view: live } : { kind: 'pilot', id: room.youId });
    quality.settle(); // zmiana poziomu tuż przed meczem
    loadingFlow.start();
    if (live) watching.startLive(live, openPause);
  },
  showResults: (msg) => {
    pause.hide(); // gracz mógł mieć otwartą pauzę
    view.refresh();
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
    if (code === 'noReplay') replays.fail();
    else menu.showNotice(refusalText(code, text));
  },
  onClosed: () => {
    if (replays.downloading) replays.fail();
  },
  get offscreenArrows() {
    return settings.offscreenArrows;
  },
};

const session = new Session(screens, {
  onSnapshot: handleSnapshot,
  onEvents: (batch) => {
    if (match) events.play(match, batch);
  },
  onStandings: applyStandings,
  onChat: (msg) => menu.appendChat(msg),
  onRoomList: ({ rooms }) => menu.setRooms(rooms),
  onReplayList: (list) => menu.setReplays(list),
  onReplayStart: (msg) => replays.announce(msg),
  onReplayChunk: (chunk) => replays.receive(chunk),
});

const fullscreen = new Fullscreen(loadFullscreen(), (lost, byEsc) => {
  menu.refresh();
  // Esc, którego strona nie dostała (Firefox), robi to samo, co zwykły: „Wróć” w menu, pauza w locie, wyjście z powtórki
  if (byEsc) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', cancelable: true }));
  else if (lost && session.phase === 'playing' && !play.screenOpen) openPause();
});
const menu = new MenuUI(
  createMenuHost({ session, settings, quality, fullscreen, audio, menuScene, watchReplay: (summary) => replays.watch(summary) }),
);
const scoreboard = new Scoreboard();
const results = new ResultsScreen({
  onReturn: () => session.closeResults(),
  onReplay: () => session.leave('replays'),
  onLeave: () => session.leave(session.solo ? 'main' : 'multiplayer'),
});
/** Pasek po stracie samolotu. */
const downed = new DownedOverlay(
  () => {
    if (match?.death.state !== 'wreck') return;
    match.death.state = 'spectating';
    downed.hide();
  },
  () => scoreboard.toggle(),
  () => endMission(),
);
const pause = new PauseScreen({
  resume: () => {
    pause.hide();
    view.takeMouse();
  },
  end: () => endMission(),
  get volume() {
    return audio.volume;
  },
  set volume(v) {
    audio.volume = v;
  },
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
  view.refresh();
}

function endMission(): void {
  pause.hide();
  session.endMission();
}

function showResults(game: Match): void {
  if (!game.end) return;
  game.resultsShown = true;
  scoreboard.hide();
  const extras = standingExtras(game, game.end.msg.rows, pilots, settings.offscreenArrows, true);
  results.open({ ...game.end, extras, solo: session.solo });
  view.refresh(); // zwycięzca ma jeszcze przejętą mysz, a potrzebuje kursora
}

const netOverlay = listenToMatchKeys({
  session,
  play,
  openPause,
  peekStandings: (on) => (on ? scoreboard.show() : scoreboard.hide()),
  toggleResults: () => {
    if (results.visible) results.hide();
    else if (match) showResults(match);
  },
  toggleMute: () => {
    audio.toggleMute();
    menu.refresh();
    pause.refresh();
  },
});

/** Kłopot z łączem na cały ekran. */
function updateConnMessage(): void {
  if (webglLost || session.phase === 'replay') return;
  const { trouble } = session;
  message.set(trouble && troubleMessage(trouble, match?.live != null, () => location.reload()));
  if (!trouble || trouble.kind === 'retrying') return;
  if (session.phase === 'playing') loading.hide(); // zerwanie w trakcie wczytywania meczu
  if (document.pointerLockElement) document.exitPointerLock();
}

// --- mecz na ekranie ---

/** Skład meczu albo powtórki. */
const pilots = new Pilots(() => match?.replay?.line.roster ?? session.room?.players ?? []);
const ownHud = new OwnHud();
const killFeed = new KillFeed();
const stats = new FrameStats();
const overlays = new HudOverlays({
  camera,
  screen: app,
  map,
  world,
  pilots,
  settings,
  play,
  mouseAim: view.mouseAim,
  downed,
});
const events = new BattleEvents(field, pilots, camera.position);
const watching = new Watching({ play, camera, canvas, view, field, events, pilots, ownHud, overlays, killFeed, loading, applyStandings });
const replays = new Replays({ play, session, menu, loading, loadingFlow, watching, openMatch });

/** Nowy mecz albo powtórka od czystego stanu; poprzedni, jeśli jeszcze był na ekranie, znika. */
function openMatch(seat: Seat): void {
  menuScene.exit();
  world.setCloudShadows(true);
  view.leaveMenu();
  closeMatch();
  match = new Match(field, seat, input.frame);
  scoreboard.setLocalId(match.meId);
  menu.hide();
  view.refresh();
}

/** Zamyka mecz i wszystko, co na nim leżało; gdy żaden nie trwa, nie szkodzi. */
function closeMatch(): void {
  watching.stop();
  match?.dispose();
  match = null;
  field.reset();
  view.reset();
  pause.hide();
  scoreboard.hide();
  results.hide();
  ownHud.hide();
  overlays.hide();
}

/** Scena pod ekranami menu. Wołać po `closeMatch`. */
function openMenuScene(): void {
  menuScene.show(loadPlane());
  menuScene.enter();
  world.setCloudShadows(false);
  view.enterMenu();
}

function handleSnapshot(snap: Snapshot): void {
  if (!match || match.replay) return;
  const first = match.ingest(snap);
  if (first) input.takeOver(first);
}

function applyStandings(msg: StandingsMessage): void {
  if (!match) return;
  match.applyStandings(msg);
  scoreboard.update(msg.rows, msg.mode, match.faction, standingExtras(match, msg.rows, pilots, settings.offscreenArrows));
  events.syncGunSites(msg);
}

// --- klatka ---

/** Klatka meczu na żywo. */
function updateMatch(game: Match, dtS: number): void {
  const { own, live, spectator } = game;
  // ułamek kroku, który jeszcze nie minął: bez niego własny samolot „schodkuje” przy fps > 60 Hz
  const alpha = input.advance(own, session.net, dtS);
  const change = game.advance(dtS, alpha);
  if (change === 'respawned') {
    downed.hide();
    view.mouseAim.recenter(); // nowe życie nie dziedziczy wychylenia celownika
  }
  if (change) view.refresh(); // pasek po zestrzeleniu potrzebuje kursora
  if (game.resultsDue) showResults(game);

  const flying = own?.predictor.ready === true;
  if (own && flying) {
    // patrzymy z obserwowanego samolotu, jeśli gracz go wybrał, inaczej z własnego: w locie, we wraku i w miejscu katastrofy
    const { sim, renderPosition, renderOrientation } = own.predictor;
    if (game.spectating && spectator.valid) {
      const { position, orientation, velocity, onGround } = spectator.pose;
      view.follow(game, dtS, position, orientation, velocity, 0, onGround);
    } else {
      view.follow(game, dtS, renderPosition, renderOrientation, sim.state.velocity, sim.stallEffects.buffetIntensity, sim.state.onGround);
    }
    game.updateWind();
  }
  stats.notePing(dtS, session.net?.rttMs ?? 0);
  killFeed.update(game, dtS);
  field.update(game.fleet, dtS);
  if (live) watching.updateLive(game, live, dtS);
  else if (own && flying) {
    ownHud.update(game, own, dtS, { mouse: view.mouseAim.locked, wepHeld: input.keyboard.wepHeld }, stats.rows);
    overlays.updatePilot(game, own);
  }
}

/** Klatka menu i poczekalni: na scenie stoi samolot wybrany przez gracza. */
function updateMenu(dtS: number): void {
  const { room } = session;
  const mine = room?.players.find((p) => p.id === room.youId);
  if (mine && !session.soloStarting) menuScene.show(mine.planeType);
  menuScene.update(dtS);
}

const beforeRender = import.meta.env.DEV
  ? installAcDebug({
      play, session, input, view, menu, menuScene, scene, camera, renderer, pipeline, map, world, field, surfaceM,
      setQuality: (next) => quality.apply(next),
    })
  : null;

const bufferSize = new Vector2();
let lastMs = performance.now();

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dtS = Math.min(0.1, (now - lastMs) / 1000);
  lastMs = now;
  stats.countFrame(dtS);
  view.updateZoom(dtS);

  if (match?.replay) watching.updateReplay(match, match.replay, dtS);
  else if (match) updateMatch(match, dtS);
  else updateMenu(dtS);

  updateConnMessage();
  if (menu.visible) menu.setStatus(menuStatus(loadNick(), session.net));
  if (loading.visible && !loadingFlow.advance(now)) return;
  beforeRender?.();

  const viewedPos = match?.fleet.get(match.viewedId)?.object.position ?? menuScene.planePosition;
  world.update(camera, viewedPos, field.effects.center);
  match?.fleet.castGroundShadows();
  updateGroundShadows(camera, renderer.getDrawingBufferSize(bufferSize));
  netOverlay.update(session.net, match);
  pipeline.motionBlur = settings.motionBlur && match !== null && !view.zoomed; // przy lunecie się celuje, więc obraz ma być ostry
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
