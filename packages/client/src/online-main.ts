import {
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import {
  ARENA_WARNING_DISTANCE_M,
  EMPLACEMENT_POINTS,
  INPUT_HZ,
  MATCH_LIVES,
  MAX_PLAYERS_PER_ROOM,
  MS_TO_KMH,
  PORT,
  DEFAULT_PLANE_TYPE,
  SEA_LEVEL_M,
  SPOT_RANGE_M,
  aileronStiffnessFrac,
  airDensityKgM3,
  airfieldToWorld,
  createTerrain,
  distanceToArenaEdgeM,
  dynamicPressurePa,
  engineDisplayTempC,
  feedPowerFrac,
  flapsAvailable,
  getForward,
  getRight,
  getUp,
  inServiceArea,
  nAvailG,
  nearestToroidalImage,
  planeConfigOf,
  planeLabelOf,
  readRecording,
  surfaceHeightM,
  tasToIasMs,
  totalAmmo,
  vneWarnLevel,
  ZONE_ROLES,
  type EntityDamage,
  type EntitySnapshot,
  type GameEvent,
  type InputFrame,
  type KillCause,
  type LifePhase,
  type MatchEndedMessage,
  type MatchMode,
  type PlaneConfig,
  type PlaneState,
  type PlaneType,
  type ReplaySummary,
  type RoomJoinedMessage,
  type RoomPlayer,
  type Snapshot,
  type StandingRow,
  type StandingsMessage,
  type ZoneStatus,
} from '@air-combat/shared';
import { ChaseCamera } from './chase-camera';
import { LoadProgress, type Loaded, waitingFor } from './loading-progress';
import { LoadingScreen } from './loading-screen';
import { DownedOverlay } from './menu/downed-overlay';
import { MessageScreen } from './menu/message-screen';
import { setClickSound } from './menu/panel';
import { PauseScreen } from './menu/pause-screen';
import { ResultsScreen } from './menu/results-screen';
import { Scoreboard, type StandingExtra } from './menu/score-table';
import { EnemyMarker } from './enemy-marker';
import { Debris } from './debris';
import { loadGunfireAtlas } from './effect-sprites';
import { Effects } from './effects';
import { fireLights, MAX_FIRE_LIGHTS } from './fire-light';
import { GroundMarks } from './ground-marks';
import { addHotAir } from './heat-haze';
import { Explosions } from './explosion';
import { OrbitCamera } from './orbit-camera';
import { Fullscreen } from './fullscreen';
import { GreyoutOverlay } from './greyout-overlay';
import { Hud, fpsHudRow, type HudRow } from './hud';
import { shadowGround, updateGroundShadows } from './ground-shadow';
import { LandingFx } from './landing-fx';
import { airfieldCaption, landingCrashReason, landingHint, landingReasons, type PlaneCondition } from './landing-guide';
import { landingRows, ServiceCountdown } from './landing-hud';
import { getLang, onLangChange, t, type MessageKey } from './i18n';
import { KeyboardInput } from './input';
import { RELIEF_MAX_M } from './island-relief';
import { MouseAim, projectDirToScreen } from './mouse-aim';
import { NetClient, defaultServerUrl } from './net/net-client';
import { SnapshotInterpolator, createInterpolatedState } from './net/interpolation';
import { NetDebugOverlay } from './net/net-debug-overlay';
import { Predictor } from './net/prediction';
import { createRenderPipeline, type RenderPipeline } from './render-pipeline';
import { LiveView } from './replay/live-view';
import { ReplayBar, type ReplayMark } from './replay/replay-bar';
import { ReplaySession } from './replay/replay-session';
import { LiveBar, type WatchState } from './replay/watch-bar';
import type { NetConditionsPanel } from './net/net-conditions-panel';
import { assignColorSlots, RosterOverlay, type RosterRow } from './roster-overlay';
import { ZoneBar, type ZoneBarState } from './zone-bar';
import {
  SmokeEmitter,
  WRECK_TIER,
  GROUND_FIRE_TIER,
  FIRE_TIER,
  livingSmokeTier,
  zoneSmokeTier,
  GROUND_FLAME_TIER,
} from './smoke';
import type { TrailLook } from './smoke-trail';
import { ControlSurfaces, type Deflections } from './control-surfaces';
import { createPlaneMesh, type PlaneModel, setPlaneTextures } from './plane-mesh';
import { WING_SIDES } from './plane-damage';
import { type DrawnTerrain, drawnTerrainHeightM, wreckPose } from './wreck-pose';
import { LoadFactorEstimate, vaporStrength, WingVapor } from './wing-vapor';
import { DamageHud, criticalZoneLabel } from './damage-hud';
import { fixReversedDepthSort } from './depth-sort';
import {
  loadGraphicsQuality,
  pixelRatioFor,
  QUALITY_PRESETS,
  saveGraphicsQuality,
  type GraphicsQuality,
} from './graphics-quality';
import { CAMERA_FAR_M, createSkyEnvironment, createWorld } from './world';
import { Gunfire, type Shooter } from './gunfire';
import { buildEmplacements, type EmplacementView } from './emplacement-mesh';
import { addGroundObjects } from './ground-objects';
import { createMenuScene, type MenuScene } from './menu-scene';
import { MenuUI } from './menu/menu-ui';
import './hud.css'; // po menu.css z menu-ui: korzysta z jego krojów i barw
import type { MenuScreen } from './menu/menu-nav';
import { isObserver, withPlayer, type RoomView } from './menu/room-view';
import { soloBots } from './menu/solo-setup';
import { difficultyLabelOf, pilotNameOf, teamLabelOf } from './labels';
import {
  loadFullscreen,
  loadMotionBlur,
  loadNick,
  loadOffscreenArrows,
  loadPilotKey,
  loadPlane,
  loadSolo,
  loadSoloRoom,
  saveFullscreen,
  saveMotionBlur,
  saveNick,
  saveOffscreenArrows,
  savePlane,
  saveSolo,
  saveSoloRoom,
} from './player-settings';
import { AudioManager } from './audio/audio-manager';
import type { EngineVoice, GunVoice, LandingVoice, WindVoice } from './audio/voices';

// Tryb online faza 10 — lobby + pokoje. Klient łączy się LENIWIE (przy pierwszej akcji
// w lobby), dzięki czemu hello niesie aktualny nick. Token sesji z welcome trzymamy w
// localStorage → przy odświeżeniu próbujemy reconnectu do tego samego samolotu. Render +
// input + predykcja działają tylko w fazie 'playing'; w lobby pokazujemy ekrany DOM.
// Predykcja/interpolacja jak w fazie 9. Faza 11: broń online — spust w INPUT, pociski
// autorytatywne na serwerze; klient rysuje smugacze z eventu MUZZLE i pokazuje hit marker /
// kill feed z eventów HIT / KILL (zero hit-detekcji po stronie klienta). Faza 13: pętla
// meczu FFA — scoreboard na Tab (standings), ekran wyników z rewanżem (matchEnded), HUD
// z zegarem i wynikiem; wszystko AUTORYTATYWNE z serwera (klient tylko wyświetla).
// Faza 14: parytet wizualny z SP — wybuchy (KILL), dym uszkodzeń (healthFrac), błysk luf
// (lokalny MUZZLE), markery wrogów ze spottingiem, celownik + znacznik nosa, ostrzeżenie
// granicy areny, lista uczestników i pełny HUD-G (G-LOC/stall/szarzenie + sztuczny horyzont).
// Dane lotu z lokalnej predykcji (Predictor.sim — bez zmiany protokołu); amunicja ze
// snapshotu (protokół v3: +1 bajt) — predykcja nie symuluje ognia.
// Faza 16: kliencka warstwa śmierci (parytet z SP) — zestrzelony gracz STERUJE własnym
// spadającym wrakiem (lokalna predykcja `stepWreckPiloted` dla 'dying', ta sama ścieżka co
// serwer), dym wraku (WRECK_TIER), wybuch dopiero przy uderzeniu w ziemię (dying→dead),
// nakładka decyzji (DownedOverlay: obserwator / tabela / opuść pokój), tryb obserwatora
// (LPM cyklicznie zmienia oglądany samolot) i kamera orbitalna (klawisz C). Brak „pustego
// kadru" po zestrzeleniu. Bez zmian protokołu.

// Lokalny samolot gracza (faza 19b): TYP ujawnia się w pierwszym snapshocie — własna encja niesie
// planeType (protokół v4). Konfiguracja steruje predykcją, HUD-G i amunicją; zmianę typu obsługuje
// setLocalPlane (odbudowa predyktora + błysku luf). Domyślny Spitfire do pierwszego snapshotu.
let localPlaneType: PlaneType = DEFAULT_PLANE_TYPE;
let localPlane = planeConfigOf(localPlaneType);
let localAmmoMax = totalAmmo(localPlane.armament);
/** Pełny zapas amunicji grupy WTÓRNEJ lokalnego samolotu (działko 20 mm Bf 109); 0 = brak grupy. */
let localSecondaryMax = secondaryAmmoMaxOf(localPlane);
const INPUT_DT_S = 1 / INPUT_HZ;
const TOKEN_STORAGE_KEY = 'air-combat:token';
/** Okno automatycznego ponawiania powrotu do meczu po zerwaniu sieci [ms] — w tym czasie serwer
 *  trzyma slot (okno 60 s), a samolot leci w auto-stabilizacji. Po wyczerpaniu → nakładka ręczna. */
const AUTO_RECONNECT_WINDOW_MS = 12_000;
/** Odstęp kolejnych prób wznowienia w oknie [ms]. */
const RECONNECT_RETRY_MS = 1_500;

// Kolory (parytet z SP): gracz złoty; w FFA każdy inny pilot z palety FFA (unikatowo per id);
// w trybie drużynowym (faza 18) sojusznik zielony, wróg czerwony — względem frakcji gracza.
// JEDNO źródło dla markerów i rostera (entityColorHex zna tryb i frakcje z ostatnich standings).
const PLAYER_COLOR = 0xffd24a;
const FRIEND_COLOR = 0x33dd66;
const FOE_COLOR = 0xff3020;
/** Drużyny A i B u obserwatora, który nie ma swojej ani wrogiej; barwy jak w menu (`--team-a`, `--team-b`). */
const TEAM_COLORS = [0x7fb2dc, 0xeaa160];
/** Tyle, ilu najwyżej jest pilotów (MAX_PLAYERS_PER_ROOM), żeby żadnych dwóch nie miało tego samego. */
const FFA_COLORS = [0xff3b30, 0xff8c1a, 0xff4fd8, 0x32d0ff, 0xa56bff, 0x9cf01e, 0xf4f4f4, 0x4a7dff, 0x1fcfa6, 0xc79a6b];
/** Numer koloru w `FFA_COLORS` per przeciwnik. */
const ffaColorById = new Map<number, number>();
const SMOKE_BACK_OFFSET_M = 3; // punkt emisji dymu cofnięty ZA ogon (nie ze środka kadłuba)
// Tonięcie wraku na wodzie (życzenie usera 2026-06-23): wrak osiada na tafli, po krótkim holdzie
// zanurza się pod wodę i znika — zamiast unoszenia się/natychmiastowego zniknięcia. Całość ~1,5 s.
const WATER_SINK_HOLD_S = 0.6; // wrak leży na tafli, zanim zacznie tonąć
const WATER_SINK_SPEED_MS = 9; // prędkość zanurzania pod taflę [m/s] (po holdzie)
const WATER_SINK_TOTAL_S = 1.5; // po tym czasie mesh jest chowany i wpis usuwany

function cssColor(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/** Pełny zapas amunicji grupy WTÓRNEJ samolotu (działko 20 mm Bf 109); 0, gdy ma jedną grupę broni. */
function secondaryAmmoMaxOf(plane: typeof localPlane): number {
  const g = plane.armament.groups[1];
  return g ? g.ammoPerGun * g.muzzles.length : 0;
}

/**
 * Kolor pilota (Three) — JEDNO źródło dla markera HUD i rostera (parytet z SP, displayColorHex):
 * gracz złoty; w trybie drużynowym sojusznik zielony / wróg czerwony (wg frakcji z ostatnich
 * standings); w FFA osobny kolor dla każdego przeciwnika.
 */
function entityColorHex(id: number, isLocal: boolean): number {
  if (isLocal) return PLAYER_COLOR;
  if (matchMode === 'team') {
    const faction = factionById.get(id);
    if (localFaction === null) return TEAM_COLORS[faction ?? 0] ?? FOE_COLOR;
    return faction === localFaction ? FRIEND_COLOR : FOE_COLOR;
  }
  return FFA_COLORS[(ffaColorById.get(id) ?? id) % FFA_COLORS.length]!;
}

type Phase = 'lobby' | 'playing' | 'replay';

function requireEl(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`brak elementu #${id}`);
  return el;
}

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
const hudEl = requireEl('hud');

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
let cameraMode: 'pościgowa' | 'orbitalna' = 'pościgowa';

// --- stan śmierci gracza (faza 16, parytet z SP) ---
// 'none' — żyje; 'wreck' — spadający wrak gracza (steruje klawiaturą) lub po jego rozbiciu,
// czeka na respawn (overlay decyzji); 'spectating' — wybrał tryb obserwatora (LPM cyklicznie).
type PlayerDeath = 'none' | 'wreck' | 'spectating';
let playerDeath: PlayerDeath = 'none';
let prevLocalLife: LifePhase = 'alive';
// Czy stan śmierci wiąże się ze STEROWALNYM spadającym wrakiem ('dying'): true dla zestrzelenia/
// kolizji (faza 'dying'), false dla rozbicia prosto w ziemię (alive→dead) — wtedy nie ma czym
// sterować, więc DownedOverlay chowa podpowiedź o wraku. Zob. updateDeathState.
let downedFlyableWreck = true;
// Gracz wycofał się z trwającego meczu, zostając w pokoju (leaveMatch): ogląda poczekalnię, choć
// pokój wciąż 'playing'. Blokuje wciągnięcie z powrotem do gry przez roomUpdate i ekran wyników;
// znika, gdy pokój wróci do 'waiting' (koniec bieżącego meczu) albo przy pełnym wyjściu/nowym meczu.
let withdrawnToWaiting = false;
// Przyczyna ostatniej śmierci LOKALNEGO gracza (z eventu KILL) — dobiera komunikat: ogień wroga →
// ZESTRZELONY, zderzenie z samolotem → KOLIZJA, rozbicie o teren/wodę → ROZBITY. null poza śmiercią.
let localDeathCause: KillCause | null = null;
// Moduł najpewniej odpowiedzialny za śmierć (faza 22 cz.4): „SILNIK"/„PILOT"/„SKRZYDŁO"/„POŻAR"… z
// poziomów stref lokalnej encji w chwili zestrzelenia. Wzbogaca komunikat śmierci („wiem, co mnie
// zabiło"). null, gdy zwykłe dobicie integralności (brak strefy krytycznej) albo poza śmiercią.
let localDeathModule: string | null = null;
// Dlaczego lądowanie skończyło się rozbiciem (landing-guide.ts); null = to nie było lądowanie.
let localLandingCrash: string | null = null;
/** Czy w poprzedniej klatce własny samolot jechał po ziemi: rozbicie kasuje `onGround`. */
let localWasOnGround = false;
/** Id obserwowanego pilota po wejściu w tryb obserwatora; null = wybór automatyczny (pierwszy żywy). */
let spectatorTargetId: number | null = null;
// poza obserwowanego (z interpolacji) do kamery — wypełniane w pętli renderu, gdy obserwujemy
const spectatedPos = new Vector3();
const spectatedQuat = new Quaternion();
const spectatedVel = new Vector3();
let spectatedOnGround = false;
let spectatedValid = false;

// teren z TYM SAMYM seedem co serwer (TERRAIN_SEED) — świat zgodny po obu stronach
const terrain: DrawnTerrain = createTerrain();
/** Rysowana powierzchnia pod punktem: grunt z rzeźbą albo tafla morza. */
const drawnSurfaceM = (x: number, z: number): number => Math.max(SEA_LEVEL_M, drawnTerrainHeightM(terrain, x, z));
const world = createWorld(scene, terrain, QUALITY_PRESETS[graphicsQuality], renderer);

// Ozdoby wyspy (etap G6): lotnisko, port, latarnia, skały — bez kolizji.
addGroundObjects(scene);

// Tło menu i poczekalni: samolot na lotnisku. Poza menu nie ma go w scenie.
const menuScene = createMenuScene(scene, camera, renderer, pipeline, (x, z) => drawnTerrainHeightM(terrain, x, z));

// Naziemne stanowiska ogniowe (Część 2): pozycje z seeda terenu, jak serwer; lufy obracają się za ogniem.
// Stan zniszczenia + dym + pozycyjny dźwięk serii MG trzymane równolegle do stanowisk; tracery ognia
// spawnują się z eventów AA_FIRE (`gunfire.ts`). Reset (odbudowa) przy nowym meczu/reconnect.
const emplacements = buildEmplacements(scene, terrain);
const emplacementDestroyed: boolean[] = emplacements.map(() => false);
const emplacementGuns: (GunVoice | null)[] = emplacements.map(() => null);
const emplacementSmoke = emplacements.map(() => new SmokeEmitter());
const scratchEmplacementSmoke = new Vector3();

// Dźwięk (faza 21): listener na kamerze (3D pozycyjne obcych z grafu sceny). Sample ładujemy od razu
// (≈180 KB), AudioContext odblokowujemy pierwszym gestem (autoplay policy) — patrz audio-manager.
const audio = new AudioManager(camera, scene);
void audio.load();
setClickSound(() => audio.uiClick());
const unlockAudio = (): void => audio.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
// Pętle silnika/broni per encja (cleanup przy śmierci/usunięciu — pułapka: wiszące źródła = wyciek);
// świst+buffet (proceduralne) tworzony leniwie po załadowaniu sampli/odblokowaniu kontekstu.
interface EntityAudio {
  plane: PlaneType;
  engine: EngineVoice;
  gun: GunVoice;
  landing: LandingVoice;
}
const entityAudioById = new Map<number, EntityAudio>();
let wind: WindVoice | null = null;

/** Tworzy/aktualizuje głosy silnika+broni encji; odbudowa przy zmianie typu samolotu (respawn innym).
 *  `host===undefined` → własny samolot (niepozycyjny); inaczej pozycyjny, podpięty do meshu. */
function ensureEntityAudio(id: number, plane: PlaneType, host: PlaneModel['object'] | undefined): EntityAudio {
  let ea = entityAudioById.get(id);
  if (ea && ea.plane !== plane) {
    disposeEntityAudio(id);
    ea = undefined;
  }
  if (!ea) {
    const local = host === undefined;
    ea = {
      plane,
      engine: audio.createEngine(plane, local, host),
      gun: audio.createGun(plane, local, host),
      landing: audio.createLanding(host),
    };
    entityAudioById.set(id, ea);
  }
  return ea;
}

function disposeEntityAudio(id: number): void {
  const ea = entityAudioById.get(id);
  if (!ea) return;
  ea.engine.dispose();
  ea.gun.dispose();
  ea.landing.dispose();
  entityAudioById.delete(id);
}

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
  if (phase === 'playing' && !isEditingText()) event.preventDefault();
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
  if (e.button === 0 && isSpectating()) cycleSpectatorTarget(1);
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
    if (matchResultsShown) {
      if (!e.repeat) toggleResultsVisible();
    } else if (phase !== 'lobby') {
      scoreboard.show();
    }
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') triggerKey = false;
  if (e.code === 'Tab') {
    e.preventDefault();
    if (!matchResultsShown) scoreboard.hide(); // koniec podglądu (w fazie wyników Tab działa jak toggle)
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
function setOrbitCamera(active: boolean): void {
  cameraMode = active ? 'orbitalna' : 'pościgowa';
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
  if (e.code === 'AltLeft' && !e.repeat && phase === 'playing' && !live && !screenOpen()) {
    e.preventDefault(); // Alt sam z siebie aktywuje pasek menu przeglądarki (Firefox) / gubi fokus
    setOrbitCamera(true);
  }
});
window.addEventListener('keyup', (e) => {
  // Puszczenie Alta zawsze wraca do pościgowej (także gdy keydown padł przy innym stanie, np. menu
  // pauzy otwarte z trzymanym Altem) — nie zostawiaj kamery „zatrzaśniętej" w orbitalnej.
  if (e.code === 'AltLeft' && phase === 'playing' && !live && cameraMode === 'orbitalna') {
    e.preventDefault();
    setOrbitCamera(false);
  }
});
// Utrata fokusu okna (Alt+Tab) podczas trzymania Alta nie wysyła keyup → ręcznie wracamy do
// pościgowej, by kamera nie utknęła w orbitalnej.
window.addEventListener('blur', () => {
  if (phase === 'playing' && !live && cameraMode === 'orbitalna') setOrbitCamera(false);
});

/** Czy na meczu leży ekran, do którego należą mysz i klawisze. */
function screenOpen(): boolean {
  return pause.visible || matchResultsShown;
}

// Esc w meczu otwiera pauzę; gdy jest już otwarta, klawisz zużywa ona sama (`defaultPrevented`).
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.defaultPrevented || phase !== 'playing') return;
  e.preventDefault();
  if (!e.repeat) openPause(); // przytrzymany Esc zamyka pełny ekran, a pauza ma zostać
});

/** Mecz leci dalej, pauza tylko oddaje mysz i klawisze przyciskom. Po meczu zamiast niej są od razu wyniki. */
function openPause(): void {
  if (matchEndData) {
    showResults();
    return;
  }
  if (live) pause.open(!inSoloRoom() && otherHumansPresent() ? 'watchingHumans' : 'watching');
  else pause.open(inSoloRoom() ? 'solo' : otherHumansPresent() ? 'humans' : 'bots');
  updateMouseAimEnabled();
}

function resume(): void {
  pause.hide();
  updateMouseAimEnabled();
  mouseAim.requestLock(); // bez tego celownik wracałby dopiero po dodatkowym kliknięciu
}

/** Zmiana pełnego ekranu; `lost` = zamknęła go przeglądarka (Esc w Firefoksie), a nie gra. */
function onFullscreenChange(lost: boolean): void {
  menu.refresh();
  if (lost && phase === 'playing' && !screenOpen()) openPause();
}

/** Czy w pokoju jest co najmniej JEDEN inny człowiek (poza nami) — decyduje o trybie zakończenia:
 *  same boty → koniec całego meczu; inni ludzie → powrót do poczekalni bez kończenia im gry. */
function otherHumansPresent(): boolean {
  if (!roomView) return false;
  let humans = roomView.observers.length;
  for (const p of roomView.players) if (!p.isBot) humans++;
  return humans > 1;
}

/**
 * Zakończenie misji wg kontekstu (życzenie usera 2026-06-23): gdy w grze są SAME boty — host kończy
 * cały mecz (endMatch → serwer wraca pokojem do 'waiting' → poczekalnia przez roomUpdate); gdy grają
 * inni ludzie — wycofujemy się z meczu bez kończenia go pozostałym (leaveMatch) i od razu pokazujemy
 * poczekalnię. Walka z botami wraca do swojego ekranu ustawień. Wołane z pauzy oraz z paska po zestrzeleniu (DownedOverlay).
 */
function endMissionContextual(): void {
  pause.hide();
  if (inSoloRoom()) leaveToMenu('solo');
  else if (otherHumansPresent()) {
    net?.leaveMatch();
    enterWaitingFromWithdraw();
  } else {
    net?.endMatch(); // przejście do poczekalni zrobi onRoomUpdate (state='waiting' z abortMatch)
  }
}

/** Wycofany gracz przechodzi do poczekalni TEGO pokoju, choć mecz wciąż trwa (state='playing').
 *  Flaga withdrawnToWaiting trzyma go w poczekalni do końca bieżącego meczu (patrz onRoomUpdate). */
function enterWaitingFromWithdraw(): void {
  if (!roomView) return;
  withdrawnToWaiting = true;
  enterWaiting(roomView);
}

/** Czy aktywne jest przybliżenie PPM (luneta): tylko w kamerze pościgowej (mysz steruje samolotem),
 *  gdy gracz żyje i nie leży na meczu żaden ekran. W kamerze orbitalnej PPM służy do obrotu kamery → zoom OFF. */
function aimZoomActive(): boolean {
  return (
    rmbZoomHeld &&
    cameraMode === 'pościgowa' &&
    phase === 'playing' &&
    playerDeath === 'none' &&
    !screenOpen()
  );
}

/** Mysz-celownik aktywna tylko w kamerze pościgowej, gdy gracz żyje (nie wrak/obserwator) i nie
 *  leży na meczu żaden ekran (pauza i wyniki potrzebują kursora). */
function updateMouseAimEnabled(): void {
  const wantEnabled =
    phase === 'playing' && !live && cameraMode === 'pościgowa' && playerDeath === 'none' && !screenOpen();
  mouseAim.enabled = wantEnabled;
  // Ukryj systemowy kursor NAD widokiem gry przez CAŁY aktywny lot — w OBU trybach kamery (życzenie
  // usera: także w swobodnej/orbitalnej, sterowanej klawiaturą). W pościgowej mysz celuje (pointer lock
  // sam chowa kursor; to zasłania luki tuż po spawnie/utracie fokusu), w orbitalnej mysz przeciąga widok.
  // Ustawiamy na CANVAS, nie na całej stronie — nakładki (menu pauzy/wyniki/poczekalnia) to osobne
  // elementy DOM z własnym kursorem, więc pozostają klikalne. Kursor wraca po śmierci/pauzie (UI/wrak).
  const hideCursor = phase === 'playing' && !live && playerDeath === 'none' && !screenOpen();
  renderer.domElement.style.cursor = hideCursor ? 'none' : '';
  // Pointer lock trzymamy przez CAŁY aktywny lot — w OBU trybach kamery (życzenie usera 2026-07-12:
  // kursor nie może wyjeżdżać na zakładki/UI przeglądarki). Zwalniamy dopiero, gdy kursor ma być
  // widoczny (menu pauzy / śmierć / lobby) — nakładki potrzebują klikalnego kursora. W orbitalnej
  // mouseAim jest disabled, więc ruch pod lockiem nie ładuje się do celownika (bramka w mouse-aim).
  if (!hideCursor && document.pointerLockElement) document.exitPointerLock();
}

// --- stan sieci/lobby ---
let net: NetClient | null = null;
let phase: Phase = 'lobby';
let attemptingResume = false;
let roomView: RoomView | null = null;
/** „Walka z botami” wysłała serię wiadomości i czeka na mecz; poczekalnia się wtedy nie pokazuje. */
let soloStarting = false;

/** Oglądana powtórka (faza `replay`); własnego samolotu wtedy nie ma. */
let replay: ReplaySession | null = null;
let replayBar: ReplayBar | null = null;
/** Powtórka w trakcie pobierania. */
let replayDownload: { summary: ReplaySummary; file: Uint8Array | null; got: number } | null = null;
/** Mecz oglądany na żywo (rola obserwatora); własnego samolotu wtedy też nie ma, więc predykcja stoi. */
let live: LiveView | null = null;
let liveBar: LiveBar | null = null;
/** Krok bez dźwięku: pauza powtórki albo szybkie dojście do chwili, w którą przewinięto. */
let quietStep = false;

/** Kto jest „mną” na listach i w kolorach: w meczu własny pilot, w powtórce ten, którym gracz wtedy leciał; widz nie ma nikogo. */
function myId(): number | null {
  if (live) return null;
  return replay ? replay.summary.youId : (net?.localPlayerId ?? null);
}

/** Skład meczu albo powtórki. */
function pilots(): readonly RoomPlayer[] {
  return replay ? replay.line.roster : (roomView?.players ?? []);
}

/** Czy bieżący pokój założyła „Walka z botami”: po meczu wraca się do jej ustawień, a nie do poczekalni. */
function inSoloRoom(): boolean {
  return roomView !== null && roomView.code === loadSoloRoom();
}

// --- auto-reconnect po krótkim zerwaniu sieci (powrót do swojego samolotu bez przeładowania strony) ---
/** Trwa automatyczne ponawianie wznowienia sesji (banner „Wznawianie połączenia…"). */
let reconnecting = false;
/** Moment [performance.now ms], po którym rezygnujemy z auto-ponawiania → nakładka ręczna. */
let reconnectDeadlineMs = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
/** Serwer zgłosił zamknięcie (serverShutdown) — nie ma do czego wracać, pomiń auto-reconnect. */
let serverWentAway = false;

// --- predykcja + interpolacja (odtwarzane przy wejściu do nowego meczu) ---
let predictor = new Predictor(localPlane, terrain);
let interpolator = new SnapshotInterpolator();
const interpOut = createInterpolatedState();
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
/** Bieżący indeks klap ze skryptu E2E (0 domyślnie) — przepisywany do localFlapIndex gdy skrypt aktywny. */
let e2eFlapIndex = 0;
/** Pilot testów w przeglądarce (tylko DEV): dostaje gotowy input i może go nadpisać. */
let e2ePilot: ((input: InputFrame, state: PlaneState) => void) | null = null;
/** Reżyser kadru dla `tools/gfx-shots.mjs` (tylko DEV): wołany tuż przed renderem, po grze i kamerze. */
let gfxDirector: (() => void) | null = null;
/** Efekty zatrzymane w chwili wybranej przez `gfx-shots` (tylko DEV). */
let gfxEffectsStaged = false;
const telUp = new Vector3();
const telFwd = new Vector3();

/** Próbka telemetrii po ticku predykcji (wywoływane WYŁĄCZNIE w gałęzi DEV sendInputTick). */
function recordTelemetry(dtS: number): void {
  telemetryClockS += dtS;
  if (!predictor.ready) return;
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
    vneLevel: vneWarnLevel(s.iasMs, localPlane),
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
  phase: Phase;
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
      if (!predictor.ready) return null;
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
        phase,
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
    world: () => ({ terrain, plane: localPlane }),
    gfx: {
      scene,
      camera,
      renderer,
      pipeline,
      localMesh: () => meshes.get(net?.localPlayerId ?? -1)?.object ?? null,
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
        leaveToMenu('main');
      },
      localModel: () => meshes.get(net?.localPlayerId ?? -1) ?? null,
      models: () => [...meshes.values()],
      controls: () => [...controlsById].map(([id, c]) => ({ own: id === net?.localPlayerId, now: { ...c.now } })),
      emplacements,
      aaVolley: (index, dir) => spawnAaVolley(index, 1, 6, dir),
      effects: () => ({ explosions, sprites: effects, debris, marks: groundMarks, vapor: wingVapor, gunfire }),
      landing: () => landingOf(net?.localPlayerId ?? -1),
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

// --- meshe encji (jeden PlaneModel na id z serwera) ---
const meshes = new Map<number, PlaneModel>();
// typ samolotu per encja z ostatniego snapshotu (faza 19b): dobór mesha, kosmetycznych smugaczy
// (lufy strzelca) i etykiety HUD przy markerze; `meshTypeById` pilnuje, by mesh pasował do typu.
const planeTypeById = new Map<number, PlaneType>();
const meshTypeById = new Map<number, PlaneType>();
const presentIds = new Set<number>();
const remoteScratch: EntitySnapshot[] = [];
let remoteCount = 0;
let extrapolatingCount = 0;

// --- walka (faza 11): pociski są autorytatywne na serwerze; klient rysuje WYŁĄCZNIE
//     kosmetyczne płomienie, smugacze i trafienia (`gunfire.ts`), a kill feed z eventów KILL.
//     Żadnej hit-detekcji po stronie klienta. Strzelec nie dostaje znacznika ani dźwięku trafienia:
//     widzi je tylko na samolocie wroga (iskry, wybuch, dziury, dym). ---
const killFeedEl = requireEl('kill-feed');
const KILL_FEED_TTL_S = 6;
interface KillFeedLine {
  text: string;
  ageS: number;
}
const killFeed: KillFeedLine[] = [];
/** Ułamek integralności konstrukcji własnego samolotu z ostatniego snapshotu (HUD sylwetki) —
 *  to autorytatywne serwerowe `health` (dawne „globalne HP"); 1 = nienaruszona, 0 = rozpad. */
let localHealthFrac = 1;
/** Ułamek amunicji własnego samolotu z ostatniego snapshotu (HUD) — ogień liczy serwer (faza 14). */
let localAmmoFrac = 1;
/** Ułamek amunicji grupy WTÓRNEJ (działko 20 mm Bf 109) z ostatniego snapshotu (protokół v5). */
let localAmmoSecondaryFrac = 1;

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
const loadFactorById = new Map<number, LoadFactorEstimate>();
/** Wychylenia sterów; po zestrzeleniu zastygają. */
const controlsById = new Map<number, ControlSurfaces>();
function controlsOf(id: number): ControlSurfaces {
  let c = controlsById.get(id);
  if (!c) controlsById.set(id, (c = new ControlSurfaces()));
  return c;
}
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
const greyoutOverlay = new GreyoutOverlay();
const roster = new RosterOverlay();
// pasek kontroli strefy KotH (faza 17, parytet z SP) — fronty z autorytatywnych standings
const zoneBar = new ZoneBar(document.body);
// markery wrogów (DOM) — pula na maks. liczbę innych pilotów w pokoju
const markers = Array.from({ length: MAX_PLAYERS_PER_ROOM - 1 }, () => new EnemyMarker(document.body));
// lotnisko, gdy jest po co lądować (docs/lotnisko.md, N4); strzałka przy krawędzi działa zawsze, bo pasa z daleka nie widać
// (z podpisem, więc dalej od krawędzi: nie zasłania wierszy HUD-u, sylwetki uszkodzeń ani horyzontu)
const airfieldMarker = new EnemyMarker(document.body, { x: 0.25, y: 0.16 });
airfieldMarker.setColorHex(0x9fd8ff);
const airfieldPos = ((): Vector3 => {
  const { x, z } = airfieldToWorld(0, 0);
  return new Vector3(x, surfaceHeightM(terrain, x, z), z);
})();
const airfieldImage = new Vector3();
// osobista pomoc HUD (per gracz, localStorage — bez protokołu): strzałki przy krawędzi ekranu wskazujące
// inne samoloty poza polem widzenia. Domyślnie WYŁĄCZONE; przełącznik w poczekalni (aktualizuje flagę na
// żywo przez callback onToggleOffscreenArrows). Czyta tylko pętla renderu markerów.
let showOffscreenArrows = loadOffscreenArrows();
const hud = new Hud(hudEl, requireEl('stall-warning'), requireEl('horizon-disc'));
// HUD modułowych uszkodzeń: sylwetka własnego samolotu (strefy + flagi pożaru/wycieku/pilota), v8
const damageHud = new DamageHud(requireEl('damage-hud'));
const horizonEl = requireEl('horizon');
const reticleEl = requireEl('reticle');
const noseMarkerEl = requireEl('nose-marker');
const alertEl = requireEl('arena-alert');

// ułamek HP / faza życia per encja (do dymu uszkodzeń); akumulatory interwału emisji per encja
const healthFracById = new Map<number, number>();
const lifeById = new Map<number, LifePhase>();

// indeksy kanoniczne stref (ZONE_ROLES) — odczyt poziomu silnika/skrzydeł z EntityDamage
const ENGINE_ZONE = ZONE_ROLES.indexOf('engine');
const WING_L_ZONE = ZONE_ROLES.indexOf('wingL');
const WING_R_ZONE = ZONE_ROLES.indexOf('wingR');

/** Kiedy [s] gasną płomienie na leżącym wraku; dymi dalej do końca meczu. */
const WRECK_FLAMES_S = 40;
/** Powietrze grzane wydechem: długość słupa [m], promień [m] i siła względem ognia. */
const EXHAUST = { lengthM: 7, radiusM: 1.2, strength: 0.5 } as const;

/**
 * Źródła dymu i ognia per encja: `body` = smuga za kadłubem, `fire` = języki ognia u silnika,
 * `wingL`/`wingR` = dym z końcówek. Czyszczone jak healthFracById.
 */
interface DamageEmitters {
  body: SmokeEmitter;
  fire: SmokeEmitter;
  wingL: SmokeEmitter;
  wingR: SmokeEmitter;
}
const emittersById = new Map<number, DamageEmitters>();
function ensureEmitters(id: number): DamageEmitters {
  let e = emittersById.get(id);
  if (!e) {
    e = { body: new SmokeEmitter(), fire: new SmokeEmitter(), wingL: new SmokeEmitter(), wingR: new SmokeEmitter() };
    emittersById.set(id, e);
  }
  return e;
}

/**
 * Kotwice efektów w body frame (silnik / końcówki skrzydeł) odczytane z definicji stref samolotu
 * (`planeConfigOf(type).zones`) — ten sam JSON, którego używa serwerowy hit-detection, więc ogień/
 * dym wychodzą DOKŁADNIE ze strefy, która obrywa. Sfera → środek, kapsuła skrzydła → koniec zewn.
 * (`b` = końcówka). Liczone raz per typ (cache).
 */
const zoneAnchorCache = new Map<PlaneType, { engine: Vector3; wingL: Vector3; wingR: Vector3 }>();
function anchorFor(type: PlaneType, role: 'engine' | 'wingL' | 'wingR'): Vector3 {
  const zone = planeConfigOf(type).zones.find((z) => z.role === role);
  if (!zone) return new Vector3();
  const s = zone.shape;
  if (s.kind === 'sphere') return new Vector3(s.center[0], s.center[1], s.center[2]);
  return new Vector3(s.b[0], s.b[1], s.b[2]); // kapsuła: końcówka zewnętrzna
}
function zoneAnchorsOf(type: PlaneType): { engine: Vector3; wingL: Vector3; wingR: Vector3 } {
  let a = zoneAnchorCache.get(type);
  if (!a) {
    a = { engine: anchorFor(type, 'engine'), wingL: anchorFor(type, 'wingL'), wingR: anchorFor(type, 'wingR') };
    zoneAnchorCache.set(type, a);
  }
  return a;
}
/**
 * Stan uszkodzeń stref per encja z ostatniego snapshotu (protokół v8). Lokalny gracz konsumuje go
 * w predyktorze (sim.damageLevels); tu trzymamy poziomy/pożar WSZYSTKICH encji pod wizualia Części 4
 * (HUD sylwetki własnego, dym/ogień/brak końcówki obcych). Czyszczony jak healthFracById.
 */
const damageById = new Map<number, EntityDamage>();
/** Podwozie, koła na gruncie i kurz per encja (docs/lotnisko.md, N3). */
const landingById = new Map<number, LandingFx>();
function landingOf(id: number): LandingFx {
  let fx = landingById.get(id);
  if (!fx) landingById.set(id, (fx = new LandingFx()));
  return fx;
}
const shadowPlane = new Vector4();
/**
 * Encje rozbite o LĄD — zwęglone wraki ZOSTAJĄ widoczne (zamrożone, lekko dymią) do końca meczu
 * (parytet z SP: Combatant.burningWreck). Uderzenie w wodę tu NIE trafia (mesh znika). Czyszczone
 * przy resecie meczu; pojedynczy respawn (gdyby kiedyś wrócił) przywraca materiały (render loop).
 */
const burningWreckIds = new Set<number>();
/** Ile sekund wrak leży na lądzie. */
const wreckAgeS = new Map<number, number>();
/** Ułożenie wraku na gruncie (położenie i obrót); encje bez wpisu leżą tak, jak uderzyły. */
const wreckPoseById = new Map<number, { position: Vector3; quaternion: Quaternion }>();
world.onGroundMoved = () => {
  for (const [id, { position, quaternion }] of wreckPoseById) wreckPoseById.set(id, wreckPose(terrain, position, quaternion));
  groundMarks.settle();
};
/**
 * Encje rozbite o WODĘ — wrak osiada na tafli, po chwili tonie i znika (życzenie usera 2026-06-23).
 * Mapuje id → czas [s] od uderzenia; pętla renderu opuszcza mesh pod wodę i po WATER_SINK_TOTAL_S
 * chowa go (usuwając wpis). Rozłączne z `burningWreckIds` (ląd zostaje, woda znika). Czyszczone
 * przy resecie meczu, respawnie i usunięciu encji ze snapshotu.
 */
const sinkingWrecks = new Map<number, number>();

// scratch (jeden wątek, sekwencyjnie)
const scratchSmokeDir = new Vector3();
const scratchSmokePos = new Vector3();
const scratchAnchor = new Vector3(); // body-frame kotwica efektu → świat (silnik/skrzydło)
const scratchFwd = new Vector3();
const scratchUp = new Vector3();
const scratchRight = new Vector3();

function ensureMesh(id: number, type: PlaneType): PlaneModel {
  let m = meshes.get(id);
  if (m && meshTypeById.get(id) !== type) {
    // typ encji się zmienił (respawn innym samolotem — rzadkie) → przebuduj mesh na właściwy
    scene.remove(m.object);
    meshes.delete(id);
    m = undefined;
  }
  if (!m) {
    m = createPlaneMesh(type);
    scene.add(m.object);
    meshes.set(id, m);
    meshTypeById.set(id, type);
    // ekran wczytywania czeka na model tej encji; `gen` ucina liczenie, gdy mecz się zmienił,
    // zanim asynchroniczne wczytanie .glb zdążyło się domknąć (m.ready domyka się też po błędzie)
    const gen = modelGen;
    modelsTotal++;
    void debris.prepare(type);
    void m.ready.then(() => {
      if (gen === modelGen) modelsReady++;
    });
  }
  return m;
}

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
  if (phase === 'lobby') return menuScene.settled ? 1 : 0;
  if (modelsTotal === 0) return 0;
  const ready = modelsReady / modelsTotal;
  return phase === 'playing' && !live && !predictor.ready ? Math.min(ready, 0.99) : ready; // nie wiadomo jeszcze, gdzie lecimy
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
  if (phase === 'lobby' && !menu.visible) return false; // F5: serwer jeszcze nie powiedział, czy wracamy do meczu
  const { ground, forest, clouds } = world.loaded;
  const loaded: Loaded = { ground, forest, clouds, planes: planesLoaded(), graphics: 0 };
  const done = loadProgress.update(loaded, nowMs);
  const stalled = loadProgress.idleMs(nowMs) > LOADING_STALL_MS;
  const missing = waitingFor(loaded);
  loading.setProgress(done, missing === 'graphics');
  switch (finish) {
    case 'waiting':
      if (missing === 'graphics' || (stalled && (phase === 'lobby' || loaded.planes === 1))) finish = 'announced';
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

function clearMeshes(): void {
  for (const [, m] of meshes) scene.remove(m.object);
  meshes.clear();
  meshTypeById.clear();
  planeTypeById.clear();
  presentIds.clear();
  silencePlanes();
  if (wind) {
    wind.dispose(); // świst opływu własnego samolotu — pętla nie kończy się sama (gra dalej poza meczem)
    wind = null; // render odtworzy leniwie (`wind ??=`) przy następnym meczu
  }
}

/** Zatrzymuje silniki i broń samolotów oraz stanowisk: pętle nie kończą się same. */
function silencePlanes(): void {
  for (const id of [...entityAudioById.keys()]) disposeEntityAudio(id);
  for (let i = 0; i < emplacementGuns.length; i++) {
    emplacementGuns[i]?.dispose();
    emplacementGuns[i] = null;
  }
}

/** Zapomina, co się z samolotami działo: dym, wraki, podwozie, przeciążenia. */
function forgetPlanes(): void {
  clearEffects();
  loadFactorById.clear();
  controlsById.clear();
  killFeed.length = 0;
  healthFracById.clear();
  damageById.clear();
  lifeById.clear();
  emittersById.clear();
  landingById.clear();
  wreckPoseById.clear();
  burningWreckIds.clear();
  sinkingWrecks.clear();
}

/** Świeży stan gry przy wejściu do meczu (nowy mecz / reconnect): zero starych encji. */
function resetGameState(): void {
  clearMeshes();
  // nowy mecz/reconnect: wyzeruj postęp ładowania modeli i unieważnij stare `.then` (modelGen)
  modelGen++;
  modelsReady = 0;
  modelsTotal = 0;
  // świeży lokalny samolot: domyślny typ do pierwszego snapshotu (odbuduje predyktor/błysk/amunicję);
  // własny typ ujawni się w 1. snapshocie i setLocalPlane przestawi go na właściwy (faza 19b)
  setLocalPlane(DEFAULT_PLANE_TYPE);
  interpolator = new SnapshotInterpolator();
  hasPrevLocal = false;
  chaseCamera.reset();
  mouseAim.recenter(); // nowy mecz/reconnect: celownik na środek
  forgetPlanes();
  localHealthFrac = 1;
  localAmmoFrac = 1;
  localAmmoSecondaryFrac = 1;
  localFlapIndex = 0; // nowy mecz/reconnect — klapy schowane
  localServicing = false;
  e2eFlapIndex = 0;
  // odbuduj stanowiska ogniowe na nowy mecz (zdejmij zwęglenie, wyzeruj dym) — serwer też je resetuje
  for (let i = 0; i < emplacements.length; i++) {
    emplacements[i]!.setDestroyed(false);
    emplacementDestroyed[i] = false;
  }
  localDeathCause = null; // nowy mecz — zapomnij przyczynę śmierci z poprzedniego
  localDeathModule = null;
  localLandingCrash = null;
  matchEndData = null; // świeży mecz — żadnych odłożonych/aktywnych wyników z poprzedniego
  sinceLocalImpactS = null;
  latestStandings = null;
  matchMode = 'ffa';
  factionById.clear();
  localFaction = null;
  // stan śmierci/obserwatora/kamery do wartości startowych (nowy mecz / reconnect / poczekalnia)
  playerDeath = 'none';
  prevLocalLife = 'alive';
  downedFlyableWreck = true;
  spectatorTargetId = null;
  spectatedValid = false;
  cameraMode = 'pościgowa';
  orbit.enabled = false; // start meczu w pościgowej — OrbitCamera nie łapie myszy (nie blokuje pointer locka)
  // świeży mecz / wyjście: zamknij pauzę i wyczyść stan wycofania (nowy mecz wciąga z powrotem)
  pause.hide();
  withdrawnToWaiting = false;
  updateMouseAimEnabled();
  hideCombatOverlays();
}

function clearEffects(): void {
  gunfire.clear();
  effects.clear();
  debris.clear();
  groundMarks.clear();
  wingVapor.clear();
}

/** Scena pod ekranami menu. Wołać po ustawieniu `phase`. */
function openMenuScene(): void {
  clearEffects(); // poza meczem czas efektów stoi, więc dym wisiałby nad lotniskiem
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

/** Chowa nakładki walki (markery, roster, celownik, alert, szarzenie, horyzont) — poza meczem. */
function hideCombatOverlays(): void {
  stopWatching();
  for (const m of markers) m.hide();
  airfieldMarker.hide();
  roster.hide();
  zoneBar.setVisible(false);
  greyoutOverlay.hide();
  downedOverlay.hide();
  reticleEl.style.display = 'none';
  noseMarkerEl.style.display = 'none';
  alertEl.style.opacity = '0';
  horizonEl.style.display = 'none';
  damageHud.setVisible(false);
}

function handleSnapshot(snap: Snapshot): void {
  if (phase !== 'playing' || !net) return;
  if (live) live.entities = snap.entities;
  presentIds.clear();
  remoteScratch.length = 0;
  for (const e of snap.entities) {
    applyEntity(e);
    if (e.isLocal) {
      // własny typ ujawnia się tu (FFA: wybór gracza; drużynowy: wg strony) — przestaw lokalny
      // samolot PRZED reconcile, by predykcja od pierwszego kroku liczyła właściwą kopertą osiągów.
      if (e.planeType !== localPlaneType) setLocalPlane(e.planeType);
      if (!predictor.ready) adoptControls(e);
      predictor.reconcile(e, snap.ackSeq);
      localServicing = e.servicing;
      localHealthFrac = e.healthFrac;
      localAmmoFrac = e.ammoFrac;
      localAmmoSecondaryFrac = e.ammoSecondaryFrac;
    } else {
      remoteScratch.push(e);
    }
  }
  interpolator.ingest(snap.serverTick, remoteScratch);
  dropMissingPlanes();
}

/** Samolot ze snapshotu: typ i model, zdrowie, uszkodzenia. */
function applyEntity(e: EntitySnapshot): void {
  presentIds.add(e.id);
  planeTypeById.set(e.id, e.planeType); // typ z autorytetu serwera (mesh/HUD/smugacze)
  ensureMesh(e.id, e.planeType);
  healthFracById.set(e.id, e.healthFrac); // dym uszkodzeń (lokalny i obce) wg HP serwera
  damageById.set(e.id, e.damage); // stan stref/pożar (v8) — pod wizualia uszkodzeń (Część 4)
}

function dropMissingPlanes(): void {
  for (const [id, m] of meshes) {
    if (presentIds.has(id)) continue;
    scene.remove(m.object);
    meshes.delete(id);
    meshTypeById.delete(id);
    planeTypeById.delete(id);
    healthFracById.delete(id);
    damageById.delete(id);
    lifeById.delete(id);
    emittersById.delete(id);
    landingById.delete(id);
    loadFactorById.delete(id);
    controlsById.delete(id);
    wreckPoseById.delete(id);
    burningWreckIds.delete(id);
    sinkingWrecks.delete(id);
    disposeEntityAudio(id); // encja zniknęła z meczu → zatrzymaj jej silnik/broń (cleanup źródeł)
  }
}

/** Gaz i podwozie zaczynają od stanu z serwera, a klawisze wciśnięte wcześniej (w menu) przepadają. */
function adoptControls(own: EntitySnapshot): void {
  keyboard.throttle = own.throttle;
  localGearDown = own.gearDown;
  keyboard.consumeGearToggle();
  keyboard.consumeFlapCycle();
}

/**
 * Przestawia lokalny samolot na nowy typ (faza 19b): świeży predyktor (kolejny reconcile ustawi
 * autorytet) i zaktualizowany zapas amunicji do HUD. Wołane z
 * handleSnapshot, gdy własna encja zmienia typ (start meczu / zmiana wyboru).
 */
function setLocalPlane(type: PlaneType): void {
  localPlaneType = type;
  localPlane = planeConfigOf(type);
  localAmmoMax = totalAmmo(localPlane.armament);
  localSecondaryMax = secondaryAmmoMaxOf(localPlane);
  localFlapIndex = 0; // inny typ = inny zestaw pozycji klap — schowaj (uniknij indeksu poza zakresem)
  predictor = new Predictor(localPlane, terrain);
}

// --- zdarzenia walki (faza 11): MUZZLE → smugacze, HIT → iskry i dźwięk u ofiary, KILL → feed ---
function handleEvents(events: GameEvent[]): void {
  if (phase === 'lobby') return;
  const localId = replay ? null : (net?.localPlayerId ?? null);
  for (const ev of events) {
    if (ev.kind === 'muzzle') {
      const from = shooterOf(ev.ownerId);
      if (from) gunfire.volley(ev.ownerId, planeTypeOf(ev.ownerId), from, ev.seed, ev.groupShots, camera.position);
      entityAudioById.get(ev.ownerId)?.gun.note(); // grzechot broni (per typ; Bf 109 dokłada działko)
    } else if (ev.kind === 'hit') {
      if (ev.victimId === localId) audio.hitTaken(ev.cannon); // słyszy tylko trafiony
      const victim = shooterOf(ev.victimId);
      const shooterPos = meshes.get(ev.shooterId)?.object.position ?? null;
      if (victim) gunfire.hit(ev.shooterId, victim, planeTypeOf(ev.victimId), ev.zone, ev.cannon, shooterPos);
    } else if (ev.kind === 'kill') {
      onKill(ev.killerId, ev.victimId, ev.cause, localId);
    } else if (ev.kind === 'aaFire') {
      spawnAaVolley(ev.index, ev.seed, ev.shots, ev.dir);
      noteAaGun(ev.index); // pozycyjny grzechot serii MG ze stanowiska
    } else if (ev.kind === 'aaDestroyed') {
      setEmplacementDestroyed(ev.index, true);
      if (ev.killerId === localId) pushKillFeed(`✕ stanowisko ogniowe  +${String(EMPLACEMENT_POINTS)}`);
    }
  }
}

/** Salwa stanowiska naziemnego (AA): lufy obracają się w kierunku ognia, a smugacze ostrzegają pilota. */
function spawnAaVolley(index: number, seed: number, shots: number, dir: Vector3): void {
  const emplacement = emplacements[index];
  if (!emplacement) return;
  emplacement.aim(dir);
  gunfire.emplacementVolley(index, emplacement.pivot, dir, seed, shots, camera.position);
}

/** Pozycyjny grzechot serii MG ze stanowiska (ten sam sampel co Spitfire); pętla tworzona leniwie. */
function noteAaGun(index: number): void {
  if (!audio.ready || quietStep) return;
  const group = emplacements[index]?.object;
  if (!group) return;
  let g = emplacementGuns[index];
  if (!g) {
    g = audio.createGun('spitfire', false, group); // .303, pozycyjny (host = mesh stanowiska)
    emplacementGuns[index] = g;
  }
  g.note();
}

/** Ustawia stan zniszczenia stanowiska: wrak + cisza broni (zniszczone) lub odbudowa. Idempotentne. */
function setEmplacementDestroyed(index: number, destroyed: boolean): void {
  const emplacement = emplacements[index];
  if (!emplacement || emplacementDestroyed[index] === destroyed) return;
  emplacementDestroyed[index] = destroyed;
  emplacement.setDestroyed(destroyed);
  if (destroyed) {
    emplacementGuns[index]?.dispose();
    emplacementGuns[index] = null;
  }
}

/** Pętla renderu: decay/pozycja głosów broni stanowisk + lekki dym zniszczonych (GROUND_FIRE_TIER). */
function updateEmplacements(frameDtS: number): void {
  for (let i = 0; i < emplacements.length; i++) {
    const emplacement = emplacements[i]!;
    emplacement.update(frameDtS);
    emplacementGuns[i]?.update(frameDtS, emplacement.pivot);
    scratchEmplacementSmoke.copy(emplacement.object.position).y += 1.2; // dym znad szczątków
    emplacementSmoke[i]!.update(effects, emplacementDestroyed[i] ? GROUND_FIRE_TIER : null, scratchEmplacementSmoke, frameDtS);
  }
}

/** Samolot jako źródło ognia albo cel: poza z ekranu i prędkość z ostatniej klatki. */
function shooterOf(id: number): Shooter | null {
  const mesh = meshes.get(id);
  return mesh ? { object: mesh.object, velocity: velocityOf(id) } : null;
}

/** Strata bez sprawcy: zderzenie, ziemia, ogień z ziemi, awaria. */
function deathReason(cause: KillCause): string {
  const keys: Record<KillCause, MessageKey> = {
    air: 'feed.reason.crash',
    ground: 'feed.reason.crash',
    collision: 'feed.reason.collision',
    flak: 'feed.reason.flak',
    overheat: 'feed.reason.overheat',
    structure: 'feed.reason.structure',
  };
  return t(keys[cause]);
}

function onKill(killerId: number, victimId: number, cause: KillCause, localId: number | null): void {
  const victim = playerName(victimId);
  // przyczyna WŁASNEJ śmierci → komunikat (ZESTRZELONY/KOLIZJA/ROZBITY) w nakładce wraku i alercie
  if (victimId === localId) {
    localDeathCause = cause;
    // moduł krytyczny z ostatniego znanego stanu uszkodzeń (snapshot v8) — „ZESTRZELONY — SILNIK"
    const dmg = damageById.get(localId);
    localDeathModule = dmg ? criticalZoneLabel(dmg) : null;
  }
  if (cause === 'air') {
    // teamkill (friendly fire ON w drużynowym) — serwer NIE kredytuje, więc oznaczamy w feedzie
    // „(sojusznik!)".
    const teamkill = matchMode === 'team' && factionById.get(killerId) === factionById.get(victimId);
    pushKillFeed(
      t('feed.kill', {
        killer: playerName(killerId),
        victim,
        teamkill: teamkill ? t('feed.teammate') : '',
      }),
    );
  } else {
    pushKillFeed(t('feed.death', { victim, reason: deathReason(cause) }));
  }
  // efekt śmierci (parytet z SP, faza 15/16): zestrzelenie w locie / kolizja → ofiara staje się
  // spadającym wrakiem ('dying'), więc TERAZ tylko mały błysk; UDERZENIE w powierzchnię (plusk wody
  // / wybuch + zwęglony wrak na lądzie) obsługuje pętla renderu (handleSurfaceImpact) po przejściu
  // →'dead'. Rozbicie o teren ('ground') idzie od razu alive→dead, więc całość efektu robi tamta
  // ścieżka — tutaj BEZ błysku, by nie dublować.
  const victimMesh = meshes.get(victimId);
  if (victimMesh && cause !== 'ground') {
    explosions.burst(victimMesh.object.position, planeTypeOf(victimId), velocityOf(victimId));
  }
}

/**
 * Uderzenie encji (lub spadającego wraku) w powierzchnię — wołane po przejściu w 'dead' (parytet z
 * SP: applySurfaceImpact). Woda → jasny plusk, wrak osiada na tafli i po chwili tonie/znika
 * (sinkingWrecks, życzenie usera 2026-06-23); ląd (wyspa) → ognisty wybuch i ZWĘGLONY wrak ZOSTAJE
 * na ziemi, lekko dymiąc do końca meczu. O wodzie/lądzie decyduje wysokość terenu (ten sam seed co
 * serwer) w punkcie uderzenia — bez zmiany protokołu.
 */
function handleSurfaceImpact(id: number, m: PlaneModel): void {
  const p = m.object.position;
  if (terrain.heightAt(p.x, p.z) > SEA_LEVEL_M) {
    p.y = drawnSurfaceM(p.x, p.z); // kolizja nie zna rzeźby, więc uderzenie bywa kilka metrów pod rysowanym gruntem
    explosions.crash(p, planeTypeOf(id), velocityOf(id));
    groundMarks.put(id, p, m.object.quaternion); // przed `layWreck`, bo ten kładzie samolot płasko
    if (!quietStep) audio.playAt('explosion', p, 1); // huk rozbicia (pozycyjny — tłumiony odległością)
    layWreck(id, m);
  } else {
    explosions.splash(p); // plusk wody
    if (!quietStep) audio.playAt('explosion', p, 0.45, 1.35); // głuchy, wyższy plusk (brak osobnego sampla wody)
    sinkingWrecks.set(id, 0); // wrak zostaje chwilę widoczny, potem tonie i znika (pętla renderu)
  }
}

/** Złamany, spalony wrak leży na gruncie i dymi do końca meczu. */
function layWreck(id: number, m: PlaneModel): void {
  if (m.showWreck()) wreckPoseById.set(id, wreckPose(terrain, m.object.position, m.object.quaternion));
  wreckAgeS.set(id, 0);
  burningWreckIds.add(id); // render trzyma mesh widoczny; pętla dymu emituje GROUND_FIRE_TIER
  m.object.visible = true;
}

function planeTypeOf(id: number): PlaneType {
  return planeTypeById.get(id) ?? DEFAULT_PLANE_TYPE;
}

/** Prędkość encji z ostatniej klatki (własna z predykcji, obce z interpolacji). */
const velocityById = new Map<number, Vector3>();
function velocityOf(id: number): Vector3 {
  let v = velocityById.get(id);
  if (!v) velocityById.set(id, (v = new Vector3()));
  return v;
}

function pushKillFeed(text: string): void {
  killFeed.push({ text, ageS: 0 });
  if (killFeed.length > 5) killFeed.shift();
}

function playerName(id: number): string {
  const found = pilots().find((p) => p.id === id);
  return found ? pilotNameOf(found.nick, found.isBot) : `#${String(id)}`;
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

/**
 * Dane dodatkowe wierszy tabeli wyników (2026-07-19): „Samolot" + zwarta „Info". StandingRow ich nie
 * niesie, więc łączymy po id z rosterem poczekalni (roomView.players — odświeżany też w trakcie meczu):
 * typ samolotu (planeType) i poziom bota (botDifficulty). „Info": bot → poziom trudności; człowiek →
 * stan strzałek wskazujących. Własny wiersz czytamy z żywego showOffscreenArrows (natychmiast po
 * przełączeniu, zanim wróci roster), obcych z rozgłoszonej flagi rostera (offscreenArrows).
 */
/** Stracony samolot (wyeliminowany): wyczerpał życia (MATCH_LIVES) i nie żyje ani nie spada (wrak =
 *  wciąż w walce, jak SP). Fazę życia bierzemy z renderowanego stanu encji (lifeById; snapshot binarny
 *  nie niesie liczby żyć), niezależnie od trybu. Wspólne dla RosterOverlay (główny ekran) i tabeli
 *  wyników (Tab/koniec meczu) → identyczne wyszarzenie w obu miejscach. */
function isRowLost(r: StandingRow): boolean {
  const life = lifeById.get(r.id);
  return r.deaths >= MATCH_LIVES && life !== 'alive' && life !== 'dying';
}

/**
 * Buduje dane dodatkowe wierszy (samolot/info/isLost) łączone po id z rosterem poczekalni.
 * `atEnd` = ekran KOŃCA meczu: świat zamrożony (serwer nie wysyła snapshotów w 'ended'), więc lifeById
 * stoi na ostatniej klatce — ostatnio zestrzelony zostaje na zawsze w fazie 'dying' i isRowLost fałszywie
 * traktowałby go jak żywego (spadający wrak = „wciąż w walce"). Po rozstrzygnięciu meczu to nieprawda:
 * wyszarzamy po samym wyczerpaniu żyć (`deaths ≥ MATCH_LIVES`) — zwycięzca ma 0, reszta ≥1. W TAB podczas
 * gry (atEnd=false) zostaje isRowLost z lifeById (żywy snapshot, spójnie z RosterOverlay).
 */
function buildStandingExtras(
  rows: readonly StandingRow[],
  atEnd = false,
): Map<number, StandingExtra> {
  const byId = new Map<number, RoomPlayer>();
  for (const p of pilots()) byId.set(p.id, p);
  const localId = replay ? null : (net?.localPlayerId ?? null);
  const map = new Map<number, StandingExtra>();
  for (const r of rows) {
    const p = byId.get(r.id);
    const plane = planeLabelOf(p?.planeType ?? planeTypeById.get(r.id) ?? DEFAULT_PLANE_TYPE);
    let info: string;
    if (r.isBot) {
      info = p?.botDifficulty
        ? t('info.botLevel', { level: difficultyLabelOf(p.botDifficulty) })
        : t('info.botLevelUnknown');
    } else {
      const on = r.id === localId ? showOffscreenArrows : (p?.offscreenArrows ?? false);
      info = t('info.arrows', { state: on ? t('info.on') : t('info.off') });
    }
    const isLost = atEnd ? r.deaths >= MATCH_LIVES : isRowLost(r);
    map.set(r.id, { plane, info, isLost });
  }
  return map;
}

/**
 * Komunikat śmierci LOKALNEGO gracza wg przyczyny z eventu KILL (życzenie usera 2026-06-23:
 * „ZESTRZELONY" tylko, gdy padł od ognia). Zderzenie z samolotem → KOLIZJA, rozbicie o teren/wodę
 * → ROZBITY. Domyślnie (przyczyna nieznana, np. świeże zestrzelenie zanim dotrze event) → ZESTRZELONY.
 * Faza 22 cz.4: gdy padł od ognia/flaku, dokleja MODUŁ z uszkodzeń („— SILNIK"/„— POŻAR") — czytelność
 * „wiem, co mnie zabiło". Dla kolizji/rozbicia moduł pomijamy (to nie strefa dobiła, tylko ziemia).
 */
/** Klucze i18n nazw pozycji klap z JSON samolotów (schowane/bojowe/pełne). */
const FLAP_NAME_KEYS: Record<string, MessageKey> = {
  schowane: 'flaps.schowane',
  bojowe: 'flaps.bojowe',
  pełne: 'flaps.pełne',
};

/** Lokalizuje nazwę pozycji klap (z JSON) do wyświetlenia w HUD; nieznana → bez zmian. */
function localizeFlapName(name: string | undefined): string | undefined {
  if (name === undefined) return undefined;
  const key = FLAP_NAME_KEYS[name];
  return key ? t(key) : name;
}

function deathLabel(cause: KillCause | null, module: string | null = null): string {
  const baseKey: MessageKey =
    cause === 'collision'
      ? 'death.collision'
      : cause === 'ground'
        ? 'death.crashed'
        : cause === 'overheat'
          ? 'death.engineFire'
          : cause === 'structure'
            ? 'death.structural'
            : 'death.shotDown';
  const base = t(baseKey);
  // moduł tylko przy zestrzeleniach (air/flak), a przy rozbiciu przyczyna nieudanego lądowania;
  // 'overheat'/'structure' same mówią o przyczynie
  const shotDown = cause === null || cause === 'air' || cause === 'flak';
  const detail = shotDown ? module : cause === 'ground' ? localLandingCrash : null;
  return detail ? t('death.withModule', { base, module: detail }) : base;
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
  net?.setOffscreenArrows(enabled); // rozgłoś do pokoju → tabela wyników pokazuje, kto lata z pomocą
}

/** Zakłada pokój albo do niego wchodzi. Serwer wykonuje wiadomości po kolei, więc samolot z menu jest już wybrany. */
function enterRoom(enter: (c: NetClient) => void): void {
  soloStarting = false;
  withConnection((c) => {
    enter(c);
    c.selectPlane(loadPlane());
  });
}

/** Cała „Walka z botami” idzie jedną serią: najwyżej 13 wiadomości przy limicie serwera 20 na sekundę. */
function startSolo(): void {
  if (soloStarting) return;
  soloStarting = true;
  const setup = loadSolo();
  withConnection((c) => {
    c.createRoom(0, setup.difficulty, setup.mode, setup.observe, true);
    c.selectPlane(loadPlane());
    for (const bot of soloBots(setup, Math.random)) c.addBot(bot.team, bot.difficulty, bot.plane);
    c.startMatch();
  });
}

function leaveToMenu(screen: MenuScreen): void {
  net?.leaveRoom();
  enterMenu(screen);
}

/** Zmiana pokazana od razu, zanim potwierdzi ją serwer. */
function updateRoomPlayer(id: number, change: Partial<RoomPlayer>): void {
  if (!roomView) return;
  roomView = withPlayer(roomView, id, change);
  menu.updateRoom(roomView);
}

const menu = new MenuUI({
  startSolo,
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
  rooms: {
    createRoom: (observe) => enterRoom((c) => c.createRoom(0, undefined, 'ffa', observe)),
    joinRoom: (code, observe) => enterRoom((c) => c.joinRoom(code, observe)),
  },
  room: {
    startMatch: () => net?.startMatch(),
    leaveRoom: () => leaveToMenu('multiplayer'),
    setObserver: (observe) => {
      net?.setObserver(observe);
      if (observe) return;
      // nowe miejsce pilota: serwer zna o nim tylko pseudonim
      net?.selectPlane(loadPlane());
      net?.setOffscreenArrows(showOffscreenArrows);
    },
    watchMatch: () => {
      if (roomView?.state !== 'playing') {
        net?.returnToWaiting(); // walka właśnie się skończyła: serwer odpowie poczekalnią przed następną
        return;
      }
      withdrawnToWaiting = false;
      enterPlaying();
    },
    selectPlane: (plane) => {
      savePlane(plane);
      net?.selectPlane(plane);
      if (roomView) updateRoomPlayer(roomView.youId, { planeType: plane, ready: false });
    },
    selectTeam: (team) => {
      net?.selectTeam(team);
      if (roomView) updateRoomPlayer(roomView.youId, { faction: team, ready: false });
    },
    setReady: (ready) => {
      net?.setReady(ready);
      if (roomView) updateRoomPlayer(roomView.youId, { ready });
    },
    setMode: (mode) => net?.updateRoom({ mode }), // podział na drużyny zna dopiero serwer
    addBot: (team, difficulty, plane) => net?.addBot(team ?? undefined, difficulty, plane ?? undefined),
    removeBot: (botId) => net?.removeBot(botId),
    editBot: (botId, { team, difficulty }) => {
      net?.editBot(botId, { team, difficulty });
      updateRoomPlayer(botId, {
        ...(team === undefined ? {} : { faction: team }),
        ...(difficulty === undefined ? {} : { botDifficulty: difficulty }),
      });
    },
    sendChat: (text) => net?.sendChat(text),
  },
  replays: {
    watchReplay: (summary) => downloadReplay(summary),
    deleteReplays: (ids) => net?.deleteReplays(ids),
  },
  onScreen: (screen) => {
    if (screen !== 'settings') applyWantedQuality();
    // gracz przeszedł dalej, zanim serwer odpowiedział: nie wciągaj go potem do pokoju
    if (pendingAction) {
      pendingAction = null;
      soloStarting = false;
    }
    if (screen === 'multiplayer') net?.requestRoomList();
    if (screen === 'replays') net?.requestReplays();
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
  if (!net || net.status === 'error' || net.status === 'closed') parts.push(t('menu.offline'));
  else if (net.status !== 'connected') parts.push(t('menu.connecting'));
  else parts.push(t('menu.connected'), ...(net.rttMs > 0 ? [t('menu.ping', { ms: net.rttMs })] : []));
  menu.setStatus(parts.join('  ·  '));
}

// --- tabela pod Tab i ekran końca meczu (faza 13) ---
const scoreboard = new Scoreboard();
const results = new ResultsScreen({
  onReturn: () => returnToWaitingFromResults(), // każdy zamyka tabelę SAM → poczekalnia
  onReplay: () => leaveToMenu('replays'),
  onLeave: () => leaveToMenu(inSoloRoom() ? 'main' : 'multiplayer'),
});

/**
 * „Wróć do poczekalni" z tabeli wyników (2026-06-27): tabela NIE znika sama — każdy gracz zamyka ją
 * niezależnie. Prosimy serwer o powrót pokoju ended→waiting (idempotentne; dowolny członek budzi pokój)
 * i od razu pokazujemy poczekalnię. roomView ustawiamy optymistycznie na 'waiting' (serwer potwierdzi
 * roomUpdate), żeby poczekalnia nie mignęła w stanie „mecz w toku".
 */
function returnToWaitingFromResults(): void {
  if (!roomView) {
    enterMenu();
    return;
  }
  if (inSoloRoom()) {
    leaveToMenu('solo');
    return;
  }
  net?.returnToWaiting();
  roomView = { ...roomView, state: 'waiting' };
  enterWaiting(roomView);
}
/** Ostatnia tabela wyników z serwera (HUD + scoreboard); null poza meczem. */
let latestStandings: StandingsMessage | null = null;
/** Czy ekran wyników jest już ODSŁONIĘTY (od tego momentu Tab go CHOWA/PRZYWRACA, a nie podgląda scoreboard). */
let matchResultsShown = false;
/**
 * Finalne dane meczu z `matchEnded`, trzymane do odsłonięcia/togglowania ekranu wyników (null poza fazą
 * końca). Ekranu NIE pokazujemy od razu (życzenie usera 2026-06-28): póki gracz spada własnym wrakiem
 * ('dying'), zasłaniałby upadek; po uderzeniu w ziemię/wodę odczekujemy RESULTS_AFTER_IMPACT_S. W całym
 * tym oknie tabelę można podejrzeć Tabem (matchResultsShown=false). maybeRevealResults pilnuje timingu. */
let matchEndData: { msg: MatchEndedMessage; localId: number | null; localFaction: number | null } | null = null;
/**
 * Czas [s] od ostatniego LOKALNEGO uderzenia w teren/wodę (życie 'dead'); null = w powietrzu (alive/dying,
 * brak świeżego upadku do odliczania). Świat zamarza serwerowo w 'ended', ale klient predykuje wrak dalej
 * (brak snapshotów = brak reconcile), więc wrak uderza lokalnie i licznik rusza. Steruje opóźnieniem wyników. */
let sinceLocalImpactS: number | null = null;
/** Ekran wyników pojawia się dopiero tyle sekund PO uderzeniu wraku w ziemię/wodę (życzenie usera). */
const RESULTS_AFTER_IMPACT_S = 5;

// --- tryb meczu + frakcje (faza 18 cz.2): serwer NIE niesie frakcji w snapshocie binarnym
//     (bez bumpu protokołu), więc czytamy je z tabeli wyników (standings, JSON 2 Hz). Kolory
//     markerów/rostera, kill-feed teamkill, status strefy i zakres obserwatora zależą od trybu. ---
let matchMode: MatchMode = 'ffa';
/** Frakcja per id z ostatnich standings (FFA: frakcja = id; drużynowy: 0/1). */
const factionById = new Map<number, number>();
/** Frakcja własnego samolotu (z wiersza standings o własnym id). FFA: = własne id. null = widz albo jeszcze nie wiadomo. */
let localFaction: number | null = null;

/** Przebudowuje mapę frakcji i własną frakcję z wierszy tabeli wyników (każdy broadcast). */
function rebuildFactions(rows: readonly StandingRow[]): void {
  factionById.clear();
  const localId = myId();
  localFaction = null;
  for (const r of rows) {
    factionById.set(r.id, r.faction);
    if (r.id === localId) localFaction = r.faction;
  }
  assignColorSlots(ffaColorById, rows.map((r) => r.id).filter((id) => id !== localId));
}

/** Czy gracz ma w tym meczu sojuszników (slot tej samej frakcji) — tylko tryb drużynowy. */
function playerHasTeammates(): boolean {
  if (matchMode !== 'team') return false;
  const localId = net?.localPlayerId ?? null;
  for (const [id, fac] of factionById) {
    if (id !== localId && fac === localFaction) return true;
  }
  return false;
}

// --- warstwa śmierci gracza (faza 16): nakładka decyzji + tryb obserwatora ---
const downedOverlay = new DownedOverlay(
  () => choosePlayerSpectate(), // tryb obserwatora (gdy jest kogo oglądać)
  () => scoreboard.toggle(), // tabela wyników (poza tym też na Tab)
  () => endMissionContextual(), // „zakończ misję" = koniec meczu (same boty) lub powrót do poczekalni (są ludzie)
);

/** Głośność w ustawieniach i w pauzie; wyciszenie (klawisz M) czyta się jako 0. */
const pause = new PauseScreen({
  resume,
  end: () => endMissionContextual(),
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

/** Wejście w stan śmierci gracza. `flyableWreck` = true dla zestrzelenia/kolizji (steruje spadającym
 *  wrakiem, lokalna predykcja 'dying'); false dla rozbicia prosto w ziemię (alive→dead, brak wraku do
 *  sterowania). W obu wypadkach pokazujemy nakładkę z trybem obserwatora i zakończeniem misji. */
function enterPlayerWreck(flyableWreck: boolean): void {
  playerDeath = 'wreck';
  downedFlyableWreck = flyableWreck;
  spectatorTargetId = null;
  updateMouseAimEnabled(); // kursor wolny do nakładki, ster (wrak) z klawiatury
}

/** Respawn gracza (serwer dał 'alive' po cyklu wraku): powrót do normalnej gry. */
function onLocalRespawn(): void {
  playerDeath = 'none';
  spectatorTargetId = null;
  localDeathCause = null; // świeże życie — zapomnij przyczynę poprzedniej śmierci
  localDeathModule = null;
  localLandingCrash = null;
  downedOverlay.hide();
  mouseAim.recenter(); // celownik na środek (nie dziedzicz offsetu z poprzedniego życia)
  updateMouseAimEnabled();
}

/** Gracz (wrak / po rozbiciu) wybiera tryb obserwatora — ogląda pozostałych przy życiu. */
function choosePlayerSpectate(): void {
  if (playerDeath !== 'wreck') return;
  playerDeath = 'spectating';
  spectatorTargetId = firstSpectatable();
  downedOverlay.hide();
}

function isSpectating(): boolean {
  return phase === 'playing' && playerDeath === 'spectating';
}

/**
 * Czy encję można obserwować: obca (nie własna) i żywa. W trybie drużynowym z sojusznikami
 * zakres zawęża się do żywych SOJUSZNIKÓW (ta sama frakcja) — parytet z SP (isSpectatable).
 */
function isSpectatable(id: number): boolean {
  const localId = net?.localPlayerId ?? null;
  if (id === localId || !meshes.has(id) || lifeById.get(id) !== 'alive') return false;
  return playerHasTeammates() ? factionById.get(id) === localFaction : true;
}

function firstSpectatable(): number | null {
  for (const [id] of meshes) if (isSpectatable(id)) return id;
  return null;
}

function spectatableCount(): number {
  let n = 0;
  for (const [id] of meshes) if (isSpectatable(id)) n++;
  return n;
}

function canSpectate(): boolean {
  return spectatableCount() > 0;
}

/** Obecnie obserwowany id (wybrany, póki żywy; inaczej pierwszy obserwowalny — fallback). */
function currentSpectateId(): number | null {
  if (spectatorTargetId !== null && isSpectatable(spectatorTargetId)) return spectatorTargetId;
  spectatorTargetId = firstSpectatable();
  return spectatorTargetId;
}

/** Przełącza oglądany samolot na następny obserwowalny (cyklicznie, stała kolejność wg id). */
function cycleSpectatorTarget(dir: 1 | -1): void {
  if (!isSpectating()) return;
  const ids: number[] = [];
  for (const [id] of meshes) if (isSpectatable(id)) ids.push(id);
  if (ids.length === 0) {
    spectatorTargetId = null;
    return;
  }
  ids.sort((a, b) => a - b);
  const cur = spectatorTargetId === null ? -1 : ids.indexOf(spectatorTargetId);
  const next = ((cur < 0 ? (dir === 1 ? 0 : ids.length - 1) : cur + dir) + ids.length) % ids.length;
  spectatorTargetId = ids[next] ?? null;
}

/** Maszyna stanu śmierci gracza (co klatkę): wykrywa zestrzelenie i respawn po lokalnym życiu. */
function updateDeathState(): void {
  if (!predictor.ready) return;
  const life = predictor.sim.state.life;
  // alive→dying: zestrzelenie/kolizja → sterowalny spadający wrak. alive→dead (z pominięciem 'dying'):
  // rozbicie prosto o teren/wodę → brak wraku do sterowania, ale wciąż dajemy obserwatora/zakończenie
  // (bez tej gałęzi gracz po rozbiciu zostawał „uwięziony" na ekranie ROZBITY — życzenie usera 2026-06-23).
  if (prevLocalLife === 'alive' && life === 'dying') enterPlayerWreck(true);
  else if (prevLocalLife === 'alive' && life === 'dead') {
    localDeathCause ??= 'ground'; // zdarzenie KILL przychodzi chwilę po własnej predykcji
    localLandingCrash = landingCrashReason(predictor.sim.state, localPlane, localWasOnGround);
    enterPlayerWreck(false);
  }
  else if (life === 'alive' && prevLocalLife !== 'alive') onLocalRespawn();
  localWasOnGround = predictor.sim.state.onGround;
  prevLocalLife = life;
}

function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}
function saveToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    /* localStorage niedostępny — reconnect po reloadzie po prostu nie zadziała */
  }
}

/** Tworzy NetClient z bieżącym nickiem (lub używa istniejącego) i wykonuje akcję po welcome. */
function withConnection(action: (c: NetClient) => void): void {
  const nick = loadNick();
  if (net && net.status === 'connected' && connectedNick === nick) {
    action(net);
    return;
  }
  if (net && connectedNick === nick && (net.status === 'connecting' || net.status === 'handshaking')) {
    pendingAction = action;
    return;
  }
  // nick się zmienił lub brak połączenia → (re)połącz z aktualnym nickiem
  if (net) net.close();
  pendingAction = action;
  connectedNick = nick;
  net = createNet(nick, loadToken());
}

let connectedNick = '';
let pendingAction: ((c: NetClient) => void) | null = null;

function createNet(nick: string, token: string | null): NetClient {
  const c = new NetClient(defaultServerUrl(PORT), nick, token, loadPilotKey());
  c.onSnapshot = handleSnapshot;
  c.onEvents = handleEvents;
  c.onWelcome = (msg) => {
    // świeże połączenie (nie reconnect) → zapisz token i pokaż lobby. Podczas wznawiania sesji NIE
    // nadpisujemy zapisanego tokenu: udany resume zwraca ten sam token (więc zapis zbędny), a gdyby
    // serwer wyjątkowo zepchnął nas do lobby ze ŚWIEŻYM tokenem, zapisanie go „zatrułoby" kolejne
    // próby (token lobby nie wskazuje już slotu w pokoju) → pętla wznawiania.
    if (!attemptingResume) saveToken(msg.sessionToken);
    // inny token niż wysłany = serwer nie znalazł naszego slotu; po zerwaniu w trakcie meczu ponowi watchdog
    else if (!reconnecting && msg.sessionToken !== token && !menu.visible) enterMenu('title');
    if (!roomView) {
      c.requestRoomList();
      c.requestReplays(); // ekran powtórek mógł się otworzyć przed połączeniem
    }
    attemptingResume = false;
    const queued = pendingAction;
    pendingAction = null;
    queued?.(c);
  };
  c.onRoomList = (msg) => menu.setRooms(msg.rooms);
  c.onReplayList = (msg) => menu.setReplays(msg);
  c.onReplayStart = (msg) => {
    if (replayDownload?.summary.id === msg.id) replayDownload.file = new Uint8Array(msg.bytes);
  };
  c.onReplayChunk = (chunk) => receiveReplay(chunk);
  c.onRoomJoined = (msg) => onRoomJoined(msg);
  c.onChat = (msg) => menu.appendChat(msg); // czat poczekalni (historia + broadcast)
  c.onRoomUpdate = (msg) => {
    if (!roomView) return;
    if (phase === 'playing' && msg.state === 'playing') noteNewObservers(roomView, msg.observers);
    roomView = {
      ...roomView,
      state: msg.state,
      mode: msg.mode,
      players: msg.players,
      observers: msg.observers,
      hostId: msg.hostId,
    };
    if (msg.state === 'playing') {
      // wycofany gracz CZEKA w poczekalni mimo trwającego meczu (np. inny gracz się rozłączył →
      // roomUpdate 'playing'); NIE wciągaj go z powrotem do gry — odśwież tylko poczekalnię.
      if (withdrawnToWaiting && phase === 'lobby') menu.updateRoom(roomView);
      else if (phase !== 'playing') enterPlaying();
    } else if (msg.state === 'waiting') {
      // bieżący mecz się skończył (też dla wycofanego) → znów normalny uczestnik poczekalni
      withdrawnToWaiting = false;
      // Tabela wyników NIE znika sama (2026-06-27): jeśli gracz wciąż ją czyta LUB czeka na jej odsłonięcie
      // (matchEndData — spada/odlicza 5 s po uderzeniu), NIE wyrzucaj go z fazy końca tym roomUpdate (pokój
      // mógł wrócić do 'waiting' bo INNY gracz zamknął tabelę). roomView już zaktualizowane → po kliknięciu
      // „Wróć do poczekalni" zobaczy świeży skład. Gracz przejdzie do poczekalni dopiero własnym przyciskiem.
      if (matchResultsShown || matchEndData) return;
      results.hide();
      if (phase === 'playing') enterWaiting(roomView);
      else menu.updateRoom(roomView);
    }
    // 'ended' obsługuje onMatchEnded (overlay wyników); roomView już zaktualizowane
  };
  c.onMatchStarted = () => {
    if (!roomView) return; // gracz zdążył wyjść z pokoju
    // Gracz mógł zostać na tabeli wyników (każdy zamyka ją sam) lub czekać na jej odsłonięcie
    // (matchEndData), gdy host wystartował nowy mecz z poczekalni. phase jest wtedy wciąż 'playing'
    // (nie wyszliśmy), więc enterPlaying miałby early-return — wymuś świeże wejście (patrz onRoomJoined).
    if (matchResultsShown || matchEndData) phase = 'lobby';
    enterPlaying();
  };
  c.onStandings = (msg) => applyStandings(msg);
  c.onMatchEnded = (msg) => onMatchEnded(msg);
  c.onServerShutdown = () => {
    // serwer się zamyka — auto-reconnect nie ma do czego wracać; pokaż komunikat (nie banner wznawiania)
    serverWentAway = true;
    stopAutoReconnect();
    // status 'error' (ustawiony w NetClient) wyświetli komunikat zamiast spinnera;
    // chowamy nakładki meczu, żeby nie zasłaniały, i kasujemy odłożone wyniki (serwer zniknął)
    matchEndData = null;
    sinceLocalImpactS = null;
    scoreboard.hide();
    results.hide();
  };
  c.onLobbyError = (code, message) => {
    soloStarting = false;
    if (code === 'noReplay') {
      failReplay();
      return;
    }
    menu.showNotice(localizeLobbyError(code, message));
  };
  c.onClose = () => handleUnexpectedClose(); // niezamierzone zerwanie → spróbuj wznowić w trakcie meczu
  return c;
}

function applyStandings(msg: StandingsMessage): void {
  latestStandings = msg;
  matchMode = msg.mode;
  rebuildFactions(msg.rows);
  scoreboard.update(msg.rows, msg.mode, localFaction, buildStandingExtras(msg.rows));
  // synchronizacja stanu stanowisk (v6) — dla późno dołączających i na wypadek zgubionego eventu
  for (let i = 0; i < msg.aaDestroyed.length; i++) setEmplacementDestroyed(i, msg.aaDestroyed[i] ?? false);
}

// --- auto-reconnect: po niezamierzonym zerwaniu w trakcie meczu wznawiamy sesję tokenem BEZ
// przeładowania strony (świat/modele zostają w pamięci). Serwer trzyma slot (okno 60 s) i leci
// samolotem w auto-stabilizacji, więc gracz wraca do TEJ SAMEJ maszyny. Ponawiamy przez
// AUTO_RECONNECT_WINDOW_MS; potem zostaje nakładka ręczna („Połącz ponownie" = reload). ---

/** Wywoływane przez NetClient przy niezamierzonym `close`. Startuje auto-ponawianie tylko w trakcie
 *  meczu (poczekalnia/lobby → istniejąca nakładka ręczna). Próby reconnectu, które padają, NIE
 *  retriggerują tego — pętlę napędza watchdog (reconnectTimer). */
function handleUnexpectedClose(): void {
  if (replayDownload) failReplay();
  if (serverWentAway) return; // serwer zgłosił zamknięcie — nie ma do czego wracać
  if (reconnecting) return; // próba w toku — watchdog ponowi
  if (phase !== 'playing') return; // auto-powrót tylko z trwającego meczu
  if (!loadToken()) return; // bez tokenu reconnect i tak nie zadziała → nakładka ręczna
  startAutoReconnect();
}

function startAutoReconnect(): void {
  if (reconnecting) return;
  reconnecting = true;
  reconnectDeadlineMs = performance.now() + AUTO_RECONNECT_WINDOW_MS;
  tryReconnectOnce();
}

function tryReconnectOnce(): void {
  clearReconnectTimer();
  if (!reconnecting) return;
  if (performance.now() >= reconnectDeadlineMs) {
    // wyczerpane okno: zostaw ostatnią (nieudaną) próbę domkniętą → updateConnOverlay pokaże „Rozłączono"
    reconnecting = false;
    attemptingResume = false;
    if (net && net.status !== 'connected') net.close();
    return;
  }
  attemptingResume = true; // onWelcome nie wciągnie do lobby; czekamy na roomJoined ze slotem
  if (net) net.close(); // zamknij poprzednią próbę (deliberate → bez onClose) przed nową
  net = createNet(connectedNick, loadToken());
  reconnectTimer = setTimeout(tryReconnectOnce, RECONNECT_RETRY_MS);
}

/** Sukces wznowienia — wołane z onRoomJoined, gdy wróciliśmy do pokoju w trakcie auto-reconnectu. */
function finishAutoReconnect(): void {
  reconnecting = false;
  clearReconnectTimer();
}

/** Przerywa auto-ponawianie (serwer odpadł / sprzątanie) bez zamykania bieżącego połączenia. */
function stopAutoReconnect(): void {
  reconnecting = false;
  clearReconnectTimer();
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function onMatchEnded(msg: MatchEndedMessage): void {
  if (!roomView) return;
  // wycofany do poczekalni gracz (phase 'lobby') NIE dostaje ekranu wyników — jest już w poczekalni
  // i nie przerywamy mu tego widoku; po powrocie pokoju do 'waiting' wróci normalnym uczestnikiem.
  if (phase !== 'playing') return;
  pause.hide(); // gracz mógł mieć otwartą pauzę
  updateMouseAimEnabled();
  const localId = myId();
  // własna frakcja z finalnej tabeli (robustnie — gdyby standings nie dotarły tuż przed końcem)
  const localFac = msg.rows.find((r) => r.id === localId)?.faction ?? localFaction;
  // Nie pokazujemy ekranu od razu: maybeRevealResults odsłoni go, gdy gracz nie spada już własnym wrakiem
  // i minęło RESULTS_AFTER_IMPACT_S od uderzenia (zwycięzca w locie / dawno martwy → natychmiast).
  matchEndData = { msg, localId, localFaction: localFac };
  maybeRevealResults();
}

/**
 * Odsłania ekran wyników z właściwym opóźnieniem (życzenie usera 2026-06-28): póki gracz spada własnym
 * wrakiem ('dying') — czeka (tabelę widać tylko Tabem, by nie zasłaniać upadku); po uderzeniu w teren/wodę
 * — czeka RESULTS_AFTER_IMPACT_S od uderzenia; brak upadku (zwycięzca w locie / dawno martwy) — od razu.
 * Wołane co klatkę po updateDeathState oraz raz z onMatchEnded. Idempotentne (matchResultsShown bramkuje).
 */
function maybeRevealResults(): void {
  if (!matchEndData || matchResultsShown) return;
  const life = predictor.ready ? predictor.sim.state.life : 'alive';
  if (life === 'dying') return; // wciąż spada — czekaj na uderzenie (Tab podejrzy)
  if (sinceLocalImpactS !== null && sinceLocalImpactS < RESULTS_AFTER_IMPACT_S) return; // odczekaj 5 s od uderzenia
  showResults();
}

function showResults(): void {
  if (!matchEndData) return;
  matchResultsShown = true;
  scoreboard.hide();
  results.open({
    ...matchEndData,
    extras: buildStandingExtras(matchEndData.msg.rows, true), // koniec meczu → wyszarzenie po deaths (świat zamrożony)
    solo: inSoloRoom(),
  });
  updateMouseAimEnabled(); // zwycięzca ma jeszcze przejętą mysz, a potrzebuje kursora
}

/** Tab w fazie wyników: chowa i przywraca ekran, żeby było widać świat. */
function toggleResultsVisible(): void {
  if (results.visible) results.hide();
  else showResults();
}

function onRoomJoined(msg: RoomJoinedMessage): void {
  // Utrwal token AKTYWNEGO połączenia jako token reconnectu: jesteśmy w pokoju, więc ten token
  // wskazuje NASZ slot. Kluczowe dla F5 — bez tego powstawał „duch gracza": po nieudanym wznowieniu
  // onWelcome świadomie NIE zapisuje świeżego tokenu (żeby nie zatruć), ale gdy potem założymy/dołączymy
  // pokój na tym połączeniu, slot dostaje token, którego NIE ma w localStorage → F5 wznawia starym,
  // nieaktualnym tokenem → pudło → nowy gracz w lobby, a stary slot wisi jako duplikat. Zapis tutaj
  // domyka desync (na udanym wznowieniu token jest ten sam — zapis idempotentny).
  if (net?.sessionToken) saveToken(net.sessionToken);
  roomView = {
    code: msg.code,
    state: msg.state,
    mode: msg.mode, // render poczekalni: drużynowy pokazuje selektor drużyny (samolot wybierany niezależnie)
    players: msg.players,
    observers: msg.observers,
    hostId: msg.hostId,
    youId: msg.youId,
  };
  if (soloStarting) saveSoloRoom(msg.code);
  else if (!inSoloRoom()) saveSoloRoom(null);
  scoreboard.setLocalId(msg.youId);
  // dośle serwerowi stan „strzałek wskazujących" z localStorage (domyślnie false na nowym slocie),
  // by roster/tabela wyników od razu pokazały naszą pomoc HUD i innym graczom (2026-07-19)
  net?.setOffscreenArrows(showOffscreenArrows);
  menu.clearChat(); // świeży pokój — czyść log PRZED historią z serwera (przychodzi tuż po roomJoined)
  const wasReconnecting = reconnecting;
  if (wasReconnecting) finishAutoReconnect(); // wróciliśmy do swojego slotu — koniec ponawiania
  if (msg.state === 'playing') {
    // wznowienie w trakcie meczu: phase jest już 'playing' (nigdy nie wyszliśmy), więc enterPlaying
    // miałby early-return. Wymuś pełne wejście (świeży predyktor/interpolator/meshe), by stan po
    // przerwie zsynchronizował się od zera — modele są w cache, ekran ładowania mignie krótko.
    if (wasReconnecting) phase = 'lobby';
    enterPlaying();
  } else if (!soloStarting) {
    // Pokój w 'ended' (np. reconnect po tokenem podczas oglądania tabeli wyników — od 2026-06-27 pokój
    // NIE wraca sam do 'waiting'): obudź go do poczekalni, inaczej widok pokazałby „mecz w toku" bez
    // Startu (ślepy zaułek dla hosta solo). Idempotentne (returnToWaiting); roomView optymistycznie.
    if (msg.state === 'ended') {
      net?.returnToWaiting();
      roomView = { ...roomView, state: 'waiting' };
    }
    enterWaiting(roomView);
  }
}

// Odświeżanie listy pokoi poza pokojem: serwer nie pushuje listy, więc odpytujemy ją cyklicznie.
// Odpowiedź mierzy też ping w menu.
const ROOM_POLL_INTERVAL_MS = 3000;
let roomPollTimer: ReturnType<typeof setInterval> | null = null;
function startRoomPolling(): void {
  if (roomPollTimer !== null) return;
  net?.requestRoomList();
  roomPollTimer = setInterval(() => {
    if (phase === 'lobby' && !roomView) net?.requestRoomList();
    else stopRoomPolling();
  }, ROOM_POLL_INTERVAL_MS);
}
function stopRoomPolling(): void {
  if (roomPollTimer === null) return;
  clearInterval(roomPollTimer);
  roomPollTimer = null;
}

/** Menu poza pokojem. */
function enterMenu(screen: MenuScreen = 'main', item?: string): void {
  phase = 'lobby';
  roomView = null;
  soloStarting = false;
  menu.forgetRoom();
  matchResultsShown = false;
  resetGameState();
  openMenuScene();
  scoreboard.hide();
  results.hide();
  menu.open(screen, item);
  startRoomPolling();
}

function enterWaiting(view: RoomView): void {
  if (inSoloRoom()) {
    leaveToMenu('solo'); // walka z botami nie ma poczekalni
    return;
  }
  phase = 'lobby';
  matchResultsShown = false;
  matchEndData = null; // wyjście z fazy końca (enterWaiting omija resetGameState)
  sinceLocalImpactS = null;
  stopRoomPolling(); // jesteśmy już w pokoju — przestań odpytywać listę otwartych gier
  // z meczu do poczekalni („zakończ misję"/wycofanie): usuń encje i ZATRZYMAJ ich silniki/świst — inaczej
  // pętle audio grają dalej w poczekalni (render bramkuje audio przez phase==='playing', ale pętle żyją same).
  // NIE wołamy pełnego resetGameState (zeruje withdrawnToWaiting, ustawiane przed enterWaiting w wycofaniu).
  clearMeshes();
  pause.hide(); // mecz mógł zakończyć gospodarz
  scoreboard.hide();
  results.hide();
  hideCombatOverlays(); // z meczu do poczekalni: zgaś markery/roster/horyzont/alert (render staje)
  openMenuScene(); // przywraca też kursor (enterWaiting omija resetGameState)
  menu.openRoom(view);
}

function enterPlaying(): void {
  if (phase === 'playing') return;
  phase = 'playing';
  soloStarting = false;
  matchResultsShown = false;
  serverWentAway = false; // świeże wejście do meczu — pozwól na auto-reconnect przy ewentualnym zerwaniu
  stopRoomPolling();
  // Parytet z SP (P5.1): spawnCombatant resetuje gaz do 0.8 przy każdym wejściu do gry —
  // bez tego rewanż dziedziczyłby ostatni gaz gracza zamiast startować na połowie mocy.
  keyboard.throttle = 0.8;
  closeMenuScene();
  resetGameState();
  scoreboard.hide();
  results.hide();
  menu.hide();
  applyWantedQuality(); // zmiana poziomu tuż przed meczem
  startLoading();
  if (roomView && isObserver(roomView)) startWatching();
  else scoreboard.setLocalId(myId());
}

// --- obserwator (docs/obserwator-i-5v5.md): mecz na żywo bez własnego samolotu, w panelu widza jak powtórka ---

function startWatching(): void {
  const view = new LiveView();
  live = view;
  liveBar = new LiveBar({
    changePilot: (step) => view.changePilot(step),
    toggleCamera: toggleWatchCamera,
    click: () => audio.uiClick(),
    exit: openPause,
  });
  openWatchView((id) => (view.viewedId = id));
  updateMouseAimEnabled(); // widz potrzebuje kursora
}

/** Idempotentne: woła je każde wyjście z meczu. */
function stopWatching(): void {
  if (!live) return;
  live = null;
  liveBar?.dispose();
  liveBar = null;
  closeWatchView();
}

/** Wspólne dla meczu na żywo i powtórki: kamera pod myszą z wolnym kursorem i lista pilotów do klikania. */
function openWatchView(onPick: (id: number) => void): void {
  orbit.lockPointer = false;
  orbit.enabled = true; // pierwsze przeciągnięcie myszą samo włącza swobodną kamerę
  roster.onPick = onPick;
  scoreboard.setLocalId(myId());
}

function closeWatchView(): void {
  orbit.lockPointer = true;
  orbit.enabled = false;
  roster.onPick = null;
  for (const m of markers) m.setCaption('');
}

/** Pilot ma wiedzieć, że ktoś mu się przygląda. */
function noteNewObservers(before: RoomView, now: RoomView['observers']): void {
  for (const { id, nick } of now) {
    if (id !== before.youId && !before.observers.some((o) => o.id === id)) pushKillFeed(t('observe.joined', { nick }));
  }
}

function updateLive(frameDtS: number): void {
  if (!live || !liveBar) return;
  live.update(frameDtS, (id) => lifeById.get(id) === 'alive');
  const { viewedId, viewed } = live;
  if (interpolator.sample(viewedId, watchedPose)) followWatched(frameDtS);
  if (viewedId >= 0) liveBar.update(updateWatchView(viewed, viewedId));
}

// --- powtórki (docs/bot-as-v3.md, T6): plik przychodzi od serwera, a scenę rysuje ten sam kod co w meczu ---

function downloadReplay(summary: ReplaySummary): void {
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
  if (replay) exitReplay();
  menu.showNotice(t('replays.failed'));
}

function enterReplay(summary: ReplaySummary, file: Uint8Array): void {
  const session = new ReplaySession(readRecording(file), summary, { restage: restageReplay, step: stepReplay, silence: silencePlanes });
  stopRoomPolling();
  phase = 'replay';
  closeMenuScene();
  resetGameState();
  menu.hide();
  replay = session;
  startLoading(); // pasek idzie dalej od miejsca, w którym skończyło się pobieranie
  openWatchView((id) => (session.viewedId = id));
  replayBar = new ReplayBar(
    {
      togglePlay: () => session.togglePlay(),
      seek: (timeS, settle) => session.seek(timeS, settle),
      changeSpeed: (step) => session.changeSpeed(step),
      changePilot: (step) => session.changePilot(step),
      toggleCamera: toggleWatchCamera,
      click: () => audio.uiClick(),
      exit: exitReplay,
    },
    session.line.durationS,
    replayMarks(session),
  );
}

function exitReplay(): void {
  const id = replay?.summary.id;
  replayBar?.dispose();
  replayBar = null;
  replay = null;
  closeWatchView();
  enterMenu('replays', `replay${id ?? ''}`);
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
    const label =
      kill.cause === 'air'
        ? t('feed.kill', { killer: nick(kill.killerId), victim: nick(kill.victimId), teamkill: '' })
        : t('feed.death', { victim: nick(kill.victimId), reason: deathReason(kill.cause) });
    return { timeS, label, tone: ownLoss ? 'bad' : byUs ? 'good' : 'plain' };
  });
}

function stepReplay(dtS: number, quiet: boolean): void {
  if (!replay) return;
  const { line } = replay;
  quietStep = quiet;
  const before = line.standings;
  line.advance(dtS, handleEvents);
  if (line.standings && line.standings !== before) applyStandings(line.standings);
  showReplayPlanes();
  updatePlanes(dtS);
  updateWorldVisuals(dtS);
  updateEmplacements(dtS);
  quietStep = false;
}

function showReplayPlanes(): void {
  presentIds.clear();
  for (const e of replay!.line.entities) applyEntity(e);
  dropMissingPlanes();
}

/** Scena po skoku w czasie: cofa wraki i uszkodzenia, a rozbite wcześniej samoloty kładzie bez wybuchu. */
function restageReplay(): void {
  if (!replay) return;
  const { line } = replay;
  forgetPlanes();
  for (const m of meshes.values()) m.hideWreck();
  showReplayPlanes();
  if (line.standings) applyStandings(line.standings);
  const destroyed = line.destroyedEmplacements();
  for (let i = 0; i < emplacements.length; i++) setEmplacementDestroyed(i, destroyed.has(i));
  for (const e of line.entities) {
    const m = meshes.get(e.id);
    if (e.life !== 'dead' || !m) continue;
    m.object.position.copy(e.position);
    m.object.quaternion.copy(e.orientation);
    m.setDamage(e.damage.levels);
    if (terrain.heightAt(e.position.x, e.position.z) > SEA_LEVEL_M) layWreck(e.id, m);
    lifeById.set(e.id, 'dead');
  }
  chaseCamera.reset();
}

/** Położenie oglądanego samolotu, w powtórce i na żywo. */
const watchedPose = createInterpolatedState();

function setWatchCamera(mode: typeof cameraMode): void {
  cameraMode = mode;
  if (mode === 'orbitalna') orbit.startFrom(watchedPose.position);
  else chaseCamera.reset();
}
function toggleWatchCamera(): void {
  setWatchCamera(cameraMode === 'orbitalna' ? 'pościgowa' : 'orbitalna');
}
window.addEventListener(
  'pointermove',
  (e) => {
    const dragged = (e.buttons & 1) !== 0 && e.target === renderer.domElement;
    if ((replay || live) && cameraMode === 'pościgowa' && dragged) setWatchCamera('orbitalna');
  },
  { capture: true }, // przed OrbitCamera, żeby ten sam ruch już obracał
);

function updateReplay(frameDtS: number): void {
  if (!replay || !replayBar) return;
  const dtS = replay.frame(loading.visible ? 0 : frameDtS);
  const { line, viewedId } = replay;
  if (line.sample(viewedId, watchedPose)) followWatched(frameDtS);
  updateCombatVisuals(dtS);
  replayBar.update({
    ...updateWatchView(line.entity(viewedId) ?? null, viewedId),
    timeS: line.timeS,
    playing: replay.playing,
    ended: line.ended,
    speed: replay.speed,
  });
}

function followWatched(frameDtS: number): void {
  const { position, orientation, velocity, onGround, life } = watchedPose;
  // rozbity samolot kamera ogląda z poziomu, jak stojący: z góry patrzyłaby prosto w jego dym
  followPlane(frameDtS, position, orientation, velocity, 0, onGround || life === 'dead');
}

/** Znaczniki, lista pilotów, strefa i przyrządy oglądanego samolotu; oddaje treść panelu widza. */
function updateWatchView(entity: EntitySnapshot | null, viewedId: number): WatchState {
  const w = app.clientWidth;
  const h = app.clientHeight;
  camera.updateMatrixWorld(); // znaczniki liczą się z kamery ustawionej przed chwilą
  let used = 0;
  for (const [id, m] of meshes) {
    if (id === viewedId || lifeById.get(id) !== 'alive') continue;
    const marker = markers[used++];
    if (!marker) break;
    marker.setCaption(playerName(id));
    marker.setColorHex(entityColorHex(id, id === myId()));
    marker.update(m.object.position, watchedPose.position, camera, w, h, showOffscreenArrows);
    marker.setOpacity(1);
  }
  for (; used < markers.length; used++) markers[used]!.hide();
  roster.update(rosterRows(viewedId), matchMode, localFaction);
  updateZoneBar();

  const pilot = pilots().find((p) => p.id === viewedId);
  const flying = watchedPose.life !== 'dead';
  const plane = planeConfigOf(planeTypeOf(viewedId));
  damageHud.update(entity && flying ? entity.damage : null, entity?.healthFrac ?? 0);
  const iasMs = tasToIasMs(watchedPose.velocity.length(), airDensityKgM3(watchedPose.position.y));
  const percent = (frac: number): number => Math.round(frac * 100);
  return {
    camera: cameraMode === 'orbitalna' ? 'replay.camera.orbit' : 'replay.camera.chase',
    pilot: playerName(viewedId),
    plane: [planeLabelOf(planeTypeOf(viewedId)), ...(pilot?.botDifficulty ? [difficultyLabelOf(pilot.botDifficulty)] : [])].join(', '),
    colorCss: cssColor(entityColorHex(viewedId, viewedId === myId())),
    data:
      entity && flying
        ? [
            t('replay.speedKmh', { n: Math.round(iasMs * MS_TO_KMH) }),
            t('replay.altitude', { n: Math.round(watchedPose.position.y) }),
            `${(loadFactorById.get(viewedId)?.loadG ?? 1).toFixed(1)} G`,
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
/** Żądany indeks pozycji klap (fizyka v2 R3): cyklowany klawiszem F modulo liczba pozycji lokalnego
 *  samolotu. Wysyłany w inputFrame.flaps; serwer aplikuje aero i obrażenia urwania. Reset do 0 przy
 *  nowym meczu/spawnie (resetGameState) i po zmianie typu (setLocalPlane — inny zestaw pozycji). */
let localFlapIndex = 0;
/** Żądane podwozie (klawisz G); na początku życia i po powrocie do meczu przejmowane ze snapshotu. */
let localGearDown = false;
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

function sendInputTick(dtS: number): void {
  // przed pierwszym snapshotem nie znamy gazu ani podwozia: po powrocie do meczu domyślne wartości ruszyłyby samolot
  // stojący na lotnisku albo schowały podwozie w podejściu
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
    e2eFlapIndex = fl;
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
  if (scriptActive) {
    localFlapIndex = e2eFlapIndex;
  } else if (keyboard.consumeFlapCycle()) {
    const nPos = localPlane.flaps.positions.length;
    localFlapIndex = nPos > 0 ? (localFlapIndex + 1) % nPos : 0;
  }
  inputFrame.flaps = localFlapIndex;
  if (keyboard.consumeGearToggle()) localGearDown = !localGearDown;
  inputFrame.gear = localGearDown;
  inputFrame.aimX = scratchAim.x;
  inputFrame.aimY = scratchAim.y;
  inputFrame.aimZ = scratchAim.z;
  if (import.meta.env.DEV) e2ePilot?.(inputFrame, predictor.sim.state);

  net.sendInput(inputFrame);
  predictor.predict(inputFrame, inputFrame.sequence);
  // telemetria sondy E2E — po predict, więc próbka widzi stan PO ticku (spójnie z HUD)
  if (import.meta.env.DEV) recordTelemetry(dtS);
}

// --- HUD / status połączenia ---
const serviceCountdown = new ServiceCountdown();
/** Trwa obsługa na lotnisku (bit ze snapshotu). */
let localServicing = false;
/** Od kiedy własny samolot stoi bez ruchu [s]. */
let standingS = 0;
// Pełny HUD-G jak w SP (faza 14): dane lotu z lokalnej predykcji (Predictor.sim — bez zmiany
// protokołu), amunicja ze snapshotu. Sztuczny horyzont + ostrzeżenia stall/buffet/szarzenie
// renderuje klasa Hud; tu tylko zbieramy pola. Greyout (G-LOC) tylko gdy żyjemy.
function updateHud(frameDtS: number): void {
  if (!predictor.ready) return; // przed pierwszym snapshotem — ekran ładowania
  const s = predictor.sim.state;
  // wariometr: EMA prędkości pionowej (world Y = pion) — uwidacznia wymianę wysokość↔IAS
  const varioAlpha = 1 - Math.exp(-frameDtS / VARIO_SMOOTH_TAU_S);
  varioSmoothedMs += varioAlpha * (s.velocity.y - varioSmoothedMs);
  const gLoad = predictor.sim.gLoadEffects;
  const stall = predictor.sim.stallEffects;
  const tasMs = s.velocity.length();
  const qPa = dynamicPressurePa(airDensityKgM3(s.position.y), tasMs);
  const localAlive = s.life === 'alive';

  horizonEl.style.display = 'block';
  getUp(s.orientation, scratchUp);
  getRight(s.orientation, scratchRight);
  getForward(s.orientation, scratchFwd);

  // etykieta klap (R3): nazwa pozycji gdy wysunięte, „URWANE" gdy skrzydło zbyt uszkodzone (poziomy
  // ze snapshotu v8 — te same, którymi liczy się aero). Schowane/sprawne → undefined (bez wiersza HUD).
  const localFlapDamage = localAlive
    ? (damageById.get(net?.localPlayerId ?? -1)?.levels ?? null)
    : null;
  let flapsLabel: string | undefined;
  let flapsTorn = false;
  if (localAlive && localFlapIndex > 0) {
    if (flapsAvailable(localFlapDamage)) {
      flapsLabel = localizeFlapName(localPlane.flaps.positions[localFlapIndex]?.name);
    } else {
      flapsLabel = t('hud.flaps.torn');
      flapsTorn = true;
    }
  }

  const nAvail = nAvailG(qPa, localPlane);
  const onFire = damageById.get(net?.localPlayerId ?? -1)?.onFire ?? false;
  const standing = s.onGround && s.velocity.lengthSq() === 0;
  const serviceLeftS = serviceCountdown.update(frameDtS, localAlive && localServicing, onFire, standing);
  standingS = standing ? standingS + frameDtS : 0;

  hud.update({
    iasKmh: s.iasMs * MS_TO_KMH,
    tasKmh: tasMs * MS_TO_KMH,
    altM: s.position.y,
    verticalSpeedMs: varioSmoothedMs,
    throttle01: s.throttle,
    nG: s.loadFactor,
    nAvailG: nAvail,
    gLimitG: gLoad.gLimitG,
    blackoutFactor: localAlive ? gLoad.blackoutFactor : 0,
    redoutFactor: localAlive ? gLoad.redoutFactor : 0,
    // gaźnik opróżniony ujemnym G; przy pustym baku mówi o tym osobne ostrzeżenie
    feedPower01: localAlive && s.fuelFrac > 0 ? feedPowerFrac(s) : 1,
    stallPhase: stall.phase,
    // buffet/blackout tylko z perspektywy własnego samolotu (parytet z SP: viewC !== player → 0).
    // Przy obserwacji cudzego predictor.sim to nasz wrak — zeruj, by HUD nie migał resztkami.
    buffetIntensity: isSpectating() ? 0 : stall.buffetIntensity,
    bankRad: Math.atan2(-scratchRight.y, scratchUp.y),
    pitchRad: Math.asin(Math.min(1, Math.max(-1, scratchFwd.y))),
    controlMode: mouseAim.locked ? 'mysz' : 'klawiatura',
    // autorytet lotek po sztywnieniu z prędkością (ostrzeżenie „lotki sztywne — zwolnij" przy IAS: kanoniczna
    // słabość Zero powyżej ~370 km/h, u innych dopiero w głębokim nurkowaniu); przy małej prędkości milczy
    rollAuthority01: aileronStiffnessFrac(s.iasMs, localPlane),
    // ostrzeżenie „pusty bak" tylko w locie — wrak/obserwator nie ma silnika do zgaszenia
    fuel01: localAlive ? s.fuelFrac : 1,
    // temperatura silnika (predykowana lokalnie pod wskaźnik; skutek przegrzania idzie przez poziomy v8)
    engineHeat01: localAlive ? s.engineHeatFrac : 0,
    // wartość °C wskaźnika (per samolot: anchory coldTempC/redlineTempC z JSON Merlin/DB 601)
    engineTempC: engineDisplayTempC(localAlive ? s.engineHeatFrac : 0, localPlane.engineThermal),
    // WEP aktywny (dopalacz, fizyka v2 R2): wskaźnik „WEP" + ostrzeżenie o grzaniu; tylko w locie
    wepActive: localAlive && s.wepActive,
    // czy samolot MA WEP (Zero/Sakae: wepBoostFrac=0 → brak). HUD pokazuje wyszarzone „bez WEP", ale tylko
    // gdy gracz PRÓBUJE WEP (poniżej), żeby L.Shift nie sugerował dopalacza tam, gdzie go nie ma (zgł. usera)
    wepCapable: localPlane.wepBoostFrac > 0,
    // surowy sygnał „gracz trzyma L.Shift na pełnym gazie" (intencja WEP, niezależna od wepBoostFrac) —
    // dla Zera steruje chwilowym „bez WEP" (znika po puszczeniu Shifta → gracz uczy się, że nie warto trzymać)
    wepRequested: localAlive && keyboard.wepHeld,
    // klapy (fizyka v2 R3): nazwa pozycji / „urwane"; undefined = schowane (wiersz ukryty)
    flapsLabel,
    flapsTorn,
    // podwozie i obsługa; w locie ze schowanym podwoziem nic
    statusRows: localAlive ? landingRows(s, localPlane, localGearDown, serviceLeftS) : [],
    // poziom ostrzeżenia Vne (0/1/2): zbliżanie → ostrzeżenie, przekroczenie → alarm „FLATTER — ZWOLNIJ"
    vneLevel: localAlive ? vneWarnLevel(s.iasMs, localPlane) : 0,
    ammo: Math.round(localAmmoFrac * localAmmoMax),
    ammoMax: localAmmoMax,
    // osobny licznik działka 20 mm — tylko dla samolotów z grupą wtórną (Bf 109); HUD domyśla się „20 mm"
    secondaryAmmo: localSecondaryMax > 0 ? Math.round(localAmmoSecondaryFrac * localSecondaryMax) : undefined,
    secondaryAmmoMax: localSecondaryMax > 0 ? localSecondaryMax : undefined,
    extraRows: hudExtraRows(),
  });

  // HUD sylwetki uszkodzeń — własna encja: w locie ORAZ podczas spadania zestrzelonym wrakiem
  // ('dying'), by gracz do końca widział, co go dobiło (życzenie usera 2026-06-28: nie znikać przy
  // zestrzeleniu). Znika dopiero przy uderzeniu w ziemię/wodę ('dead') albo po wejściu w tryb
  // obserwatora. Poziomy stref ze snapshotu v8 (te same, którymi predykcja liczy modyfikatory → HUD
  // zgodny z lotem) + integralność konstrukcji (`localHealthFrac`) na obrysie/odczycie sylwetki.
  const localId = net?.localPlayerId ?? null;
  const showOwnDamage = (localAlive || s.life === 'dying') && !isSpectating() && localId !== null;
  damageHud.update(showOwnDamage ? (damageById.get(localId) ?? null) : null, localHealthFrac);
}

/** Wiersze dodatkowe HUD online: ping, FPS.
 *  Integralność konstrukcji (dawny wiersz „HP") przeniesiona na sylwetkę uszkodzeń (obrys + „integr. NN%").
 *  Kod pokoju celowo NIEpokazywany w HUD (życzenie usera) — widnieje w poczekalni.
 *  Licznik zestrzeleń też NIEpokazywany — widnieje już przy nicku gracza w liście
 *  uczestników (lewy górny róg, `RosterOverlay`); redundancja usunięta na życzenie usera. */
function hudExtraRows(): HudRow[] {
  // klawiszologia żyje w ekranie „Jak grać" (lobby); status celowania pokazuje już wiersz „ster".
  // (HUD celowo BEZ instrukcji klawiszy WEP/klap — życzenie usera; status pokazują wiersze „gaz"/„klapy".)
  return [{ label: 'ping', value: String(displayedPingMs), unit: 'ms', apart: true }, fpsHudRow(fpsValue)];
}

function updateConnMessage(): void {
  if (webglLost || phase === 'replay') return;
  if (reconnecting) {
    // auto-powrót do meczu w toku: odliczanie zamiast „Rozłączono"
    const leftS = Math.max(0, Math.ceil((reconnectDeadlineMs - performance.now()) / 1000));
    const text = t(live ? 'conn.reconnectingWatching' : 'conn.reconnectingMsg', { s: leftS });
    message.set({ title: t('conn.reconnecting'), text });
    return;
  }
  // samo menu działa bez serwera i pokazuje stan na dolnym pasku; komunikat dopiero, gdy gracz czegoś chciał
  if (!net || (menu.visible && !roomView && !pendingAction && !soloStarting)) {
    message.set(null);
    return;
  }
  const broken = net.status === 'error' || net.status === 'closed';
  if (!broken) {
    message.set(null);
    return;
  }
  const [title, label]: [MessageKey, MessageKey] =
    net.status === 'error' ? ['conn.errorHead', 'conn.tryAgain'] : ['conn.closedHead', 'conn.reconnect'];
  if (phase === 'playing') loading.hide(); // zerwanie w trakcie wczytywania meczu
  message.set({ title: t(title), text: net.statusMessage, action: { label: t(label), run: () => location.reload() } });
  if (document.pointerLockElement) document.exitPointerLock();
}

// --- render walki (faza 11): kill feed ---
function updateCombatVisuals(frameDtS: number): void {
  if (killFeed.length > 0) {
    for (let i = killFeed.length - 1; i >= 0; i--) {
      const line = killFeed[i]!;
      line.ageS += frameDtS;
      if (line.ageS >= KILL_FEED_TTL_S) killFeed.splice(i, 1);
    }
    killFeedEl.replaceChildren(
      ...killFeed.map((line) => {
        const div = document.createElement('div');
        div.textContent = line.text;
        div.style.opacity = Math.min(1, KILL_FEED_TTL_S - line.ageS).toFixed(2);
        return div;
      }),
    );
  } else if (killFeedEl.childElementCount > 0) {
    killFeedEl.replaceChildren();
  }
}

/** Przelicza kotwicę body frame (silnik/skrzydło) na pozycję świata bieżącego mesha → scratchAnchor. */
function worldAnchor(bodyAnchor: Vector3, mesh: { position: Vector3; quaternion: Quaternion }): void {
  scratchAnchor.copy(bodyAnchor).applyQuaternion(mesh.quaternion).add(mesh.position);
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

/** Wolniej niż tyle [m/s] uszkodzony samolot nie dymi: na postoju dym zbierałby się w miejscu i zasłaniał widok. */
const DAMAGE_SMOKE_MIN_SPEED_MS = 15;

function updateWorldVisuals(frameDtS: number): void {
  if (import.meta.env.DEV && gfxEffectsStaged) return;
  const density = QUALITY_PRESETS[graphicsQuality].effectDensity;

  // Dym/ogień uszkodzeń z poziomów stref (snapshot v8) + integralności (HP). Spadający wrak ('dying')
  // ciągnie gęstą czarną smugę; żywa maszyna dymi tym mocniej, im gorszy SILNIK/HP; pożar dokłada
  // języki ognia u silnika i czerni dym; ciężko uszkodzona KOŃCÓWKA skrzydła dymi osobno (czytelna
  // asymetria — tę samą, którą czuć w roll biasie). Zwęglony wrak na lądzie — lekki, stały dym.
  for (const [id, m] of meshes) {
    const life = lifeById.get(id);
    const from = ensureEmitters(id);
    const dmg = life === 'alive' ? damageById.get(id) : undefined;
    const parked = life === 'alive' && velocityOf(id).length() < DAMAGE_SMOKE_MIN_SPEED_MS;

    // smuga kadłuba (cofnięta za ogon — mesh już zinterpolowany)
    let bodyTier: TrailLook | null = null;
    if (life === 'dying') bodyTier = WRECK_TIER;
    else if (life === 'alive') {
      const engineLevel = dmg?.onFire ? 3 : (dmg?.levels[ENGINE_ZONE] ?? 0); // pożar → czarny dym
      bodyTier = parked ? null : livingSmokeTier(healthFracById.get(id) ?? 1, engineLevel);
    } else if (burningWreckIds.has(id)) {
      bodyTier = GROUND_FIRE_TIER;
      wreckAgeS.set(id, (wreckAgeS.get(id) ?? 0) + frameDtS);
    }
    const anchors = zoneAnchorsOf(planeTypeById.get(id) ?? DEFAULT_PLANE_TYPE);
    if (life === 'dying' || life === 'dead' || dmg?.onFire) {
      worldAnchor(anchors.engine, m.object); // pali się silnik, więc stamtąd idzie dym
      scratchSmokePos.copy(scratchAnchor);
    } else {
      getForward(m.object.quaternion, scratchSmokeDir).multiplyScalar(-SMOKE_BACK_OFFSET_M);
      scratchSmokePos.copy(m.object.position).add(scratchSmokeDir);
    }
    from.body.update(effects, bodyTier, scratchSmokePos, frameDtS);

    // ogień u silnika + dym z końcówek skrzydeł — z DOKŁADNYCH kotwic stref (ten sam JSON co serwer)
    const emitAt = (source: SmokeEmitter, tier: TrailLook | null, anchor: Vector3): void => {
      worldAnchor(anchor, m.object);
      source.update(effects, tier, scratchAnchor, frameDtS);
    };
    const burningOnGround = burningWreckIds.has(id) && (wreckAgeS.get(id) ?? 0) < WRECK_FLAMES_S;
    emitAt(from.fire, dmg?.onFire || life === 'dying' ? FIRE_TIER : burningOnGround ? GROUND_FLAME_TIER : null, anchors.engine);
    emitAt(from.wingL, dmg && !parked ? zoneSmokeTier(dmg.levels[WING_L_ZONE] ?? 0) : null, anchors.wingL);
    emitAt(from.wingR, dmg && !parked ? zoneSmokeTier(dmg.levels[WING_R_ZONE] ?? 0) : null, anchors.wingR);

    if (life === 'alive') landingOf(id).emit(effects, m, velocityOf(id), frameDtS, density);

    // para z końcówek skrzydeł przy dużym przeciążeniu
    const velocity = velocityOf(id);
    let estimate = loadFactorById.get(id);
    if (!estimate) loadFactorById.set(id, (estimate = new LoadFactorEstimate()));
    const loadG = estimate.update(velocity, getUp(m.object.quaternion, scratchUp), frameDtS);
    const vapor = life === 'alive' ? vaporStrength(loadG, velocity.length()) : 0;
    if (m.wingTips)
      for (const side of WING_SIDES) {
        worldAnchor(m.wingTips[side], m.object);
        wingVapor.track(`${String(id)}${side}`, scratchAnchor, vapor, frameDtS);
      }
  }
  updateEffects(frameDtS);
}

/** Gorące powietrze za wydechami pracujących silników. */
function heatExhausts(): void {
  for (const [id, m] of meshes) {
    if (!m.object.visible || lifeById.get(id) !== 'alive') continue;
    worldAnchor(zoneAnchorsOf(planeTypeOf(id)).engine, m.object);
    getForward(m.object.quaternion, scratchSmokeDir).multiplyScalar(-EXHAUST.lengthM).add(scratchAnchor);
    addHotAir(scratchAnchor, scratchSmokeDir, EXHAUST.radiusM, EXHAUST.strength, camera.position);
  }
}

// --- nakładki HUD (faza 14): markery+spotting, celownik/nos, alert granicy, szarzenie, roster ---
/** Stan własnego samolotu dla podpowiedzi o lotnisku. */
function localCondition(): PlaneCondition {
  return {
    fuelFrac: predictor.sim.state.fuelFrac,
    ammoFrac: localAmmoFrac,
    secondaryAmmoFrac: localSecondaryMax > 0 ? localAmmoSecondaryFrac : 1,
    healthFrac: localHealthFrac,
    zoneLevels: damageById.get(net?.localPlayerId ?? -1)?.levels ?? [],
  };
}

/** Znacznik lotniska: gdy jest po co lądować albo podwozie jest wysunięte; nad samym lotniskiem znika. */
function updateAirfieldMarker(s: PlaneState, viewPos: Vector3, w: number, h: number): void {
  const reasons = landingReasons(localCondition());
  const wanted = reasons.length > 0 || localGearDown;
  if (s.life !== 'alive' || !wanted || inServiceArea(s.position.x, s.position.z)) {
    airfieldMarker.hide();
    return;
  }
  airfieldMarker.setCaption(airfieldCaption(reasons));
  airfieldMarker.update(nearestToroidalImage(airfieldPos, viewPos, airfieldImage), viewPos, camera, w, h, true);
}

function updateHudOverlays(): void {
  if (!predictor.ready) return;
  const w = app.clientWidth;
  const h = app.clientHeight;
  const localId = net?.localPlayerId ?? null;
  const s = predictor.sim.state;
  const localAlive = s.life === 'alive';
  const wreck = s.life === 'dying'; // własny spadający wrak (steruje nim gracz)
  // perspektywa, z której patrzymy: obserwowany samolot albo własny (żywy / wrak / katastrofa)
  const spectate = isSpectating() && spectatedValid;
  const viewPos = spectate ? spectatedPos : predictor.renderPosition;
  const viewId = spectate ? currentSpectateId() : localId;

  // markery wrogów: TYLKO żywe, obce względem obserwowanej maszyny, w zasięgu (≤ SPOT_RANGE_M).
  // Poza zasięgiem widać goły mesh — trzeba wypatrzyć wroga, nie lecieć na gotowy znacznik (jak SP).
  const spotSqM = SPOT_RANGE_M * SPOT_RANGE_M;
  let mi = 0;
  for (const [id, m] of meshes) {
    if (id === viewId || lifeById.get(id) !== 'alive') continue;
    if (m.object.position.distanceToSquared(viewPos) > spotSqM || mi >= markers.length) continue;
    const marker = markers[mi]!;
    mi++;
    // drużynowy: czerwony wróg / zielony sojusznik (paleta foe/friend); FFA: unikatowy kolor per id
    if (matchMode === 'team') marker.setFoe(factionById.get(id) !== localFaction);
    else marker.setColorHex(entityColorHex(id, false));
    marker.update(m.object.position, viewPos, camera, w, h, showOffscreenArrows);
    // cel schowany w chmurze → znacznik przygasa (faza 20: taktyczne krycie się)
    marker.setOpacity(1 - 0.8 * world.cloudCoverAt(m.object.position));
  }
  for (; mi < markers.length; mi++) markers[mi]!.hide();
  updateAirfieldMarker(s, viewPos, w, h);

  // celownik myszy — tylko żywy gracz z aktywną myszą (wrak strzela Spacją, bez celownika myszy).
  // Model osiadający (War Thunder): pozycja = RZUT aimDir (świat) na bieżącą kamerę, więc celownik
  // wraca do środka, gdy nos dolatuje do celu. Bez okręgu granicy (życzenie usera — sam clamp został).
  // `enabled` obok `locked`: w kamerze orbitalnej lock trwa (uwięzienie kursora), ale mysz nie celuje
  // — celownik ma zniknąć (rysowany z rzutu na orbitalną kamerę „dziwnie się zachowywał").
  const showReticle = mouseAim.locked && mouseAim.enabled && localAlive;
  if (showReticle) {
    const rp = mouseAim.reticlePixel(camera, w, h);
    reticleEl.style.display = 'block';
    reticleEl.style.left = `${rp.x.toFixed(0)}px`;
    reticleEl.style.top = `${rp.y.toFixed(0)}px`;
  } else {
    reticleEl.style.display = 'none';
  }
  // znacznik nosa: żywy gracz z myszą ORAZ spadający wrak (celuje nosem, ogień Spacją) — jak SP.
  // Wrak rysujemy z własnej pozy (predictor), nie z obserwowanej.
  getForward(s.orientation, scratchFwd);
  const showNose = wreck || (mouseAim.locked && mouseAim.enabled && localAlive);
  const nosePos = showNose ? projectDirToScreen(scratchFwd, predictor.renderPosition, camera, w, h) : null;
  if (nosePos) {
    noseMarkerEl.style.display = 'block';
    noseMarkerEl.style.left = `${nosePos.x.toFixed(0)}px`;
    noseMarkerEl.style.top = `${nosePos.y.toFixed(0)}px`;
  } else {
    noseMarkerEl.style.display = 'none';
  }

  // alert pełnoekranowy: obserwator / wrak (środek czysty — sterowanie + nakładka) / zestrzelony
  // (P1: brak respawnu — overlay daje obserwatora/wyjście) > ostrzeżenie o granicy (tylko żywy gracz)
  if (playerDeath === 'spectating') {
    // nick obserwowanego (zgł. usera 2026-07-12: przy przełączaniu nie było widać kogo się ogląda)
    const specId = currentSpectateId();
    const who = specId !== null ? t('alert.spectatingWho', { name: playerName(specId) }) : t('alert.spectating');
    alertEl.textContent = spectatableCount() > 1 ? t('alert.spectateSwitch', { who }) : who;
    alertEl.className = '';
    alertEl.style.opacity = '1';
  } else if (wreck || downedOverlay.visible) {
    alertEl.style.opacity = '0'; // komunikat i akcje są na pasku u dołu
  } else if (!localAlive) {
    alertEl.textContent = deathLabel(localDeathCause, localDeathModule); // +moduł krytyczny (faza 22 cz.4)
    alertEl.className = 'is-bad';
    alertEl.style.opacity = '1';
  } else {
    const edgeM = distanceToArenaEdgeM(s.position.x, s.position.z);
    if (edgeM <= ARENA_WARNING_DISTANCE_M) {
      alertEl.textContent = t('alert.arenaEdge', { m: Math.max(0, edgeM).toFixed(0) });
      alertEl.className = 'is-warn';
      alertEl.style.opacity = '1';
    } else {
      const { x, z } = s.position;
      const hint = landingHint({
        state: s,
        plane: localPlane,
        condition: localCondition(),
        surfaceM: surfaceHeightM(terrain, x, z),
        wantDown: localGearDown,
        servicing: localServicing,
        onFire: damageById.get(localId ?? -1)?.onFire ?? false,
        standingS,
        nAvailG: nAvailG(dynamicPressurePa(airDensityKgM3(s.position.y), s.velocity.length()), localPlane),
      });
      if (hint) {
        alertEl.textContent = t(hint);
        alertEl.className = hint === 'landing.hint.ready' ? 'is-good' : 'is-warn';
      }
      alertEl.style.opacity = hint ? '1' : '0';
    }
  }

  // pasek po zestrzeleniu (obserwator / tabela / zakończenie misji) — dopóki gracz nie wrócił do gry
  // (wrak lub czeka na respawn) i nie leży na meczu inny ekran. Po
  // KOŃCU meczu (matchEndData) chowamy ją także w oknie odliczania, by widok upadku był czysty
  // (wyniki i tak nadejdą; akcje końca są bez sensu w zamrożonym pokoju 'ended').
  if (
    playerDeath === 'wreck' &&
    !screenOpen() &&
    !matchEndData
  ) {
    const levels = localId !== null ? damageById.get(localId)?.levels : undefined;
    const wingLost = (levels?.[WING_L_ZONE] ?? 0) >= 3 || (levels?.[WING_R_ZONE] ?? 0) >= 3;
    downedOverlay.show(
      canSpectate(),
      deathLabel(localDeathCause, localDeathModule),
      !downedFlyableWreck ? 'none' : wingLost ? 'spinning' : 'flyable',
    );
  } else {
    downedOverlay.hide();
  }

  // wygaszanie i czerwienienie obrazu przy przeciążeniu — tylko żywy gracz (patrząc z własnego)
  const vision = localAlive && !spectate ? predictor.sim.gLoadEffects : null;
  greyoutOverlay.update(vision?.blackoutFactor ?? 0, vision?.redoutFactor ?? 0);

  // lista uczestników (kille/asysty) z tabeli wyników serwera, kolory spójne z markerami
  roster.update(rosterRows(viewId), matchMode, localFaction);

  // pasek kontroli strefy KotH (faza 17): status z bieżącej okupacji, fronty z czasu kontroli
  updateZoneBar();
}

/**
 * Pasek kontroli strefy KotH (faza 17, parytet z SP). Fronty = czas WYŁĄCZNEJ kontroli z
 * autorytatywnej tabeli (standings.rows.zoneSeconds): własny vs najlepszy wróg; status
 * (przejmujesz/wróg/sporna/wolna) z bieżącej okupacji (standings.zone). Ukryty na ekranie
 * wyników (zasłoniłby go modal) i poza meczem (standings null).
 */
function updateZoneBar(): void {
  const zoneStatus = latestStandings?.zone;
  if (!zoneStatus || matchResultsShown) {
    zoneBar.setVisible(false);
    return;
  }
  if (localFaction === null) {
    updateNeutralZoneBar(zoneStatus);
    return;
  }
  // fronty po FRAKCJI: własna drużyna vs najlepsza wroga (drużynowy: skrzydłowi współdzielą
  // czas strefy; FFA: frakcja = id, więc redukuje się do „własny vs najlepszy wróg" jak w f17).
  let mySec = 0;
  let enemySec = 0;
  for (const r of latestStandings!.rows) {
    if (r.faction === localFaction) mySec = Math.max(mySec, r.zoneSeconds);
    else if (r.zoneSeconds > enemySec) enemySec = r.zoneSeconds;
  }
  const state: ZoneBarState =
    zoneStatus.controlling === null
      ? zoneStatus.occupied
        ? 'contested'
        : 'neutral'
      : zoneStatus.controlling === localFaction
        ? 'own'
        : 'enemy';
  zoneBar.setVisible(true);
  zoneBar.update(state, mySec, enemySec);
}

/** Pasek strefy u widza: drużyny A i B, a w walce każdy z każdym dwaj piloci, którzy mają najwięcej czasu. */
function updateNeutralZoneBar({ controlling, occupied }: ZoneStatus): void {
  const secondsOf = new Map(latestStandings!.rows.map((r) => [r.faction, r.zoneSeconds]));
  const team = matchMode === 'team';
  const [left, right] = team ? [0, 1] : [...secondsOf.keys()].sort((a, b) => secondsOf.get(b)! - secondsOf.get(a)! || a - b);
  const nameOf = (faction: number | undefined): string => {
    if (faction === undefined) return '';
    return team ? teamLabelOf(faction) : playerName(faction); // bez drużyn frakcja to numer pilota
  };
  const free = occupied ? 'contested' : 'neutral';
  const state: ZoneBarState = controlling === null ? free : controlling === left ? 'enemy' : 'own';
  zoneBar.setVisible(true);
  zoneBar.update(state, secondsOf.get(right ?? -1) ?? 0, secondsOf.get(left ?? -1) ?? 0, {
    left: nameOf(left),
    right: nameOf(right),
    holder: controlling === null ? '' : nameOf(controlling),
  });
}

/** Wiersze listy pilotów z autorytatywnej tabeli wyników (standings) serwera; `viewId` = z czyjego samolotu patrzymy. */
function rosterRows(viewId: number | null): readonly RosterRow[] {
  if (!latestStandings) return [];
  const localId = myId();
  return latestStandings.rows.map((r: StandingRow): RosterRow => {
    const isPlayer = r.id === localId;
    // P1 (2026-06-19): OBA tryby eliminacyjne → wyeliminowany wg isRowLost (współdzielone z tabelą wyników).
    return {
      id: r.id,
      name: r.nick,
      isBot: r.isBot,
      faction: r.faction,
      plane: planeLabelOf(planeTypeById.get(r.id) ?? DEFAULT_PLANE_TYPE),
      kills: r.kills,
      assists: r.assists,
      colorCss: cssColor(entityColorHex(r.id, isPlayer)),
      isPlayer,
      isViewed: r.id === viewId,
      isLost: isRowLost(r),
    };
  });
}

// --- przełączniki debug: [N] overlay sieci, [P] panel symulatora (tylko dev) ---
let conditionsPanel: NetConditionsPanel | undefined;
let panelLoading = false;
/** Czy fokus jest w polu edycji tekstu (input/textarea/select/contentEditable) — np. czat poczekalni. */
function isEditingText(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

window.addEventListener('keydown', (event) => {
  // nie przechwytuj skrótów, gdy gracz pisze w polu tekstowym (np. czat poczekalni) —
  // inaczej każde „n" przełączałoby panel sieci, „p" panel warunków sieci itd.
  if (isEditingText()) return;
  if (event.code === 'KeyN') {
    overlay.toggle();
  } else if (event.code === 'KeyP' && import.meta.env.DEV && net) {
    if (conditionsPanel) {
      conditionsPanel.toggle();
    } else if (!panelLoading) {
      panelLoading = true;
      const conditions = net.conditions;
      void import('./net/net-conditions-panel').then((m) => {
        conditionsPanel = m.createNetConditionsPanel(conditions);
      });
    }
  }
});

// --- pętla renderu ---
let lastMs = performance.now();
let inputAccumS = 0;
// ping w HUD odświeżany rzadko (mniej migotania liczby) — wartość pokazywana, nie surowy net.rttMs
const PING_REFRESH_S = 1;
let displayedPingMs = 0;
let pingRefreshAccumS = PING_REFRESH_S; // pierwsza klatka od razu ustawia świeżą wartość
// ekran ładowania (decyzja użytkownika 2026-06-21): trzyma się, aż wczytają się modele 3D
// WSZYSTKICH samolotów meczu (teren generuje się natychmiast; sekundy zajmuje pobranie .glb,
// stąd „bryły zastępcze"). Liczniki gotowości; `modelGen` ucina zliczanie starych meczów.
let modelsReady = 0;
let modelsTotal = 0;
let modelGen = 0;
const prevLocalPos = new Vector3();
let hasPrevLocal = false;
const TELEPORT_JUMP_M = 1000;

// licznik FPS do HUD (jak w SP main.ts): średnia z okna ~0,5 s, niezależna od fps fizyki
let fpsFrames = 0;
let fpsWindowS = 0;
let fpsValue = 0;

// wariometr HUD: prędkość pionowa wygładzona (instrument ma naturalną zwłokę; bez tego
// liczba migotałaby co klatkę). Stała czasowa ~0,4 s.
let varioSmoothedMs = 0;
const VARIO_SMOOTH_TAU_S = 0.4;

/** Samoloty na scenie: położenie, uszkodzenia, wraki, dźwięk. W meczu i w powtórce to samo. */
function updatePlanes(frameDtS: number): void {
  remoteCount = 0;
  extrapolatingCount = 0;
  const localId = replay ? null : (net?.localPlayerId ?? null);
  const spectateId = isSpectating() ? currentSpectateId() : null;
  spectatedValid = false;
  for (const [id, m] of meshes) {
    let newLife: LifePhase;
    let aThrottle: number; // gaz i prędkość do dźwięku silnika (źródło zależne od gałęzi local/obcy)
    let aSpeed: number;
    if (id === localId) {
      if (!predictor.ready) continue;
      const s = predictor.sim.state;
      m.object.position.copy(predictor.renderPosition);
      m.object.quaternion.copy(predictor.renderOrientation);
      newLife = s.life;
      // zwęglony wrak na lądzie ('dead' + burningWreck) zostaje widoczny, zamrożony w miejscu
      m.object.visible = newLife !== 'dead' || burningWreckIds.has(id) || sinkingWrecks.has(id);
      m.update(frameDtS, s.throttle, newLife === 'alive', s.onGround);
      landingOf(id).update(m, s, terrain, frameDtS, localPlane.gear.extendTimeS);
      if (newLife === 'alive') m.setControls(controlsOf(id).fromPilot(frameDtS, predictor.sim, localPlane, predictor.demands, inputFrame));
      aThrottle = s.throttle;
      aSpeed = velocityOf(id).copy(s.velocity).length();
    } else if (replay ? replay.line.sample(id, interpOut) : interpolator.sample(id, interpOut)) {
      remoteCount++;
      if (interpOut.extrapolated) extrapolatingCount++;
      m.object.position.copy(interpOut.position);
      m.object.quaternion.copy(interpOut.orientation);
      newLife = interpOut.life;
      m.object.visible = newLife !== 'dead' || burningWreckIds.has(id) || sinkingWrecks.has(id);
      m.update(frameDtS, interpOut.throttle, newLife === 'alive', interpOut.onGround);
      const plane = planeConfigOf(planeTypeOf(id));
      landingOf(id).update(m, interpOut, terrain, frameDtS, plane.gear.extendTimeS);
      if (newLife === 'alive')
        m.setControls(controlsOf(id).fromMotion(frameDtS, interpOut.orientation, interpOut.velocity, interpOut.position.y, plane));
      aThrottle = interpOut.throttle;
      aSpeed = velocityOf(id).copy(interpOut.velocity).length();
      if (id === spectateId) {
        spectatedPos.copy(interpOut.position);
        spectatedQuat.copy(interpOut.orientation);
        spectatedVel.copy(interpOut.velocity);
        spectatedOnGround = interpOut.onGround;
        spectatedValid = true;
      }
    } else {
      continue;
    }
    // przejście w 'dead' (uderzenie wraku w powierzchnię ALBO bezpośrednie rozbicie alive→dead) →
    // efekt zależny od podłoża: plusk wody / ognisty wybuch + zwęglony wrak na lądzie (parytet z SP).
    const prevLife = lifeById.get(id);
    // poziomy stref na poszycie; skrzydło, które właśnie doszło do 0 HP, traci końcówkę
    for (const side of m.setDamage(damageById.get(id)?.levels ?? null)) {
      if (prevLife === undefined || newLife === 'dead') continue; // np. powrót do gry: odpadła, zanim patrzyliśmy
      const piece = m.looseWing(side);
      if (!piece) continue;
      worldAnchor(piece.offset, m.object);
      piece.object.position.copy(scratchAnchor);
      piece.object.quaternion.copy(m.object.quaternion);
      debris.addWing(piece.object, velocityOf(id), side === 'L' ? 1 : -1);
    }
    if (newLife === 'dead' && prevLife !== undefined && prevLife !== 'dead') {
      handleSurfaceImpact(id, m);
    } else if (newLife === 'alive' && (burningWreckIds.has(id) || sinkingWrecks.has(id))) {
      // (gdyby wrócił respawn) świeże życie zdejmuje zwęglenie/tonięcie — przywróć barwy i widoczność
      m.hideWreck();
      wreckPoseById.delete(id);
      groundMarks.remove(id);
      burningWreckIds.delete(id);
      sinkingWrecks.delete(id);
    }
    const pose = wreckPoseById.get(id);
    if (pose) {
      m.object.position.copy(pose.position);
      m.object.quaternion.copy(pose.quaternion);
    }
    // dźwięk silnika+broni encji (faza 21): pętla pozycyjna dla obcych (host=mesh), centralna dla
    // własnego. Martwy/wrak → cisza silnika (eksplozję/łomot robią osobne ścieżki). Broń gra, gdy
    // świeże eventy MUZZLE odświeżają licznik (gun.note); tu tylko decay i ew. dudnienie działka.
    if (audio.ready && !quietStep) {
      const plane = planeTypeById.get(id) ?? DEFAULT_PLANE_TYPE;
      if (newLife === 'alive') {
        const ea = ensureEntityAudio(id, plane, id === localId ? undefined : m.object);
        // paliwo gasi silnik tylko lokalnie (zdalnych nie ma w snapshocie — grają, póki żyją)
        const engineOn = id === localId ? predictor.sim.state.fuelFrac > 0.001 : true;
        // WEP słyszalny tylko dla własnego samolotu (bit WEP nie jest w snapshocie obcych)
        const wepOn = id === localId && predictor.sim.state.wepActive;
        // przerywanie przy ujemnym G też: zapasu w gaźniku obcych nie ma w snapshocie
        const feed = id === localId ? feedPowerFrac(predictor.sim.state) : 1;
        ea.engine.update(frameDtS, aThrottle, aSpeed, engineOn, wepOn, feed);
        ea.gun.update(frameDtS, m.object.position);
        ea.landing.update(frameDtS, m.object.position, landingOf(id));
      } else {
        disposeEntityAudio(id);
      }
    }
    // tonięcie wraku na wodzie: po krótkim holdzie opuszczaj mesh pod taflę, po WATER_SINK_TOTAL_S znika
    const sinkAge = sinkingWrecks.get(id);
    if (sinkAge !== undefined) {
      const t = sinkAge + frameDtS;
      if (t >= WATER_SINK_TOTAL_S) {
        sinkingWrecks.delete(id);
        m.object.visible = false;
      } else {
        sinkingWrecks.set(id, t);
        m.object.visible = true;
        m.object.position.y -= Math.max(0, t - WATER_SINK_HOLD_S) * WATER_SINK_SPEED_MS;
      }
    }
    lifeById.set(id, newLife);
  }
}

/** Kamera za wskazanym samolotem albo swobodna wokół niego. */
function followPlane(dtS: number, pos: Vector3, quat: Quaternion, vel: Vector3, buffet: number, onGround: boolean): void {
  // zawinięcie torusa / przeskok na innego obserwowanego = teleport → reset kamery (bez smużenia)
  if (hasPrevLocal && prevLocalPos.distanceTo(pos) > TELEPORT_JUMP_M) chaseCamera.reset();
  prevLocalPos.copy(pos);
  hasPrevLocal = true;
  if (cameraMode === 'orbitalna') orbit.update(pos);
  else chaseCamera.update(dtS, pos, quat, vel, buffet, onGround);
  // kamera nigdy pod powierzchnią (wrak/orbita nisko nad ziemią wbijały ją w teren)
  const cameraFloorM = drawnSurfaceM(camera.position.x, camera.position.z) + 3;
  if (camera.position.y < cameraFloorM) camera.position.y = cameraFloorM;
}

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const frameDtS = Math.min(0.1, (now - lastMs) / 1000);
  lastMs = now;

  fpsFrames++;
  fpsWindowS += frameDtS;
  if (fpsWindowS >= 0.5) {
    fpsValue = Math.round(fpsFrames / fpsWindowS);
    fpsFrames = 0;
    fpsWindowS = 0;
  }

  // Przybliżenie PPM (luneta): płynnie prowadź FOV do celu i skaluj czułość celowania myszą wprost
  // proporcjonalnie do FOV. Liczone co klatkę (także poza 'playing'), by zoom zawsze wracał do bazy.
  const targetFov = aimZoomActive() ? ZOOM_FOV : BASE_FOV;
  if (!menuScene.active && camera.fov !== targetFov) {
    camera.fov += (targetFov - camera.fov) * -Math.expm1(-frameDtS / ZOOM_FOV_TAU_S);
    if (Math.abs(camera.fov - targetFov) < 0.05) camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }
  mouseAim.aimSensitivityScale = camera.fov / BASE_FOV;

  if (phase === 'playing') {
    inputAccumS = Math.min(inputAccumS + frameDtS, 0.25);
    while (inputAccumS >= INPUT_DT_S) {
      sendInputTick(INPUT_DT_S);
      inputAccumS -= INPUT_DT_S;
    }

    // alpha = ułamek niewykorzystanego akumulatora inputu → interpolacja pozy lokalnego gracza
    // między tickami fizyki (bez tego mesh „schodkuje" przy fps > 60 Hz; obce już interpoluje buffer)
    predictor.updateRender(frameDtS, inputAccumS / INPUT_DT_S);
    interpolator.update(frameDtS);

    updatePlanes(frameDtS);
    updateDeathState();

    // odliczanie od lokalnego uderzenia w teren/wodę (steruje opóźnieniem ekranu wyników): 'dead' →
    // narasta, w powietrzu (alive/dying) → null. Po końcu meczu maybeRevealResults odsłoni tabelę 5 s
    // po uderzeniu (a póki gracz spada — dopiero po uderzeniu), nie zasłaniając widoku upadku.
    const localLife = predictor.ready ? predictor.sim.state.life : 'alive';
    sinceLocalImpactS = localLife === 'dead' ? (sinceLocalImpactS ?? 0) + frameDtS : null;
    maybeRevealResults();

    if (predictor.ready) {
      const s = predictor.sim.state;
      // źródło widoku: obserwowany samolot (po wyborze trybu obserwatora), inaczej własny
      // (żywy / spadający wrak / miejsce katastrofy). Bufory spectated* wypełnia pętla meshy.
      const spectate = isSpectating() && spectatedValid;
      const viewPos = spectate ? spectatedPos : predictor.renderPosition;
      const viewQuat = spectate ? spectatedQuat : predictor.renderOrientation;
      const viewVel = spectate ? spectatedVel : s.velocity;
      // trzęsienie kamery przy buffecie tylko z perspektywy własnego samolotu (dane lokalne z predykcji)
      const buffet = spectate ? 0 : predictor.sim.stallEffects.buffetIntensity;
      followPlane(frameDtS, viewPos, viewQuat, viewVel, buffet, spectate ? spectatedOnGround : s.onGround);
      // świst opływu (rośnie z IAS) + buffet przeciągnięcia — z WŁASNej maszyny (obserwacja/wrak → gaśnie)
      if (audio.ready) {
        wind ??= audio.createWind();
        const ownActive = !isSpectating() && s.life === 'alive';
        wind.update(s.iasMs, predictor.sim.stallEffects.buffetIntensity, ownActive);
      }
    }
    // ping w HUD odświeżany co ~1 s (decyzja użytkownika 2026-06-21 — był aktualizowany co klatkę)
    pingRefreshAccumS += frameDtS;
    if (pingRefreshAccumS >= PING_REFRESH_S) {
      pingRefreshAccumS = 0;
      displayedPingMs = net?.rttMs ?? 0;
    }
    updateCombatVisuals(frameDtS);
    updateWorldVisuals(frameDtS);
    updateEmplacements(frameDtS); // stanowiska naziemne: głosy broni + dym zniszczonych
    if (live) updateLive(frameDtS);
    else {
      updateHud(frameDtS);
      updateHudOverlays();
    }
  } else if (phase === 'replay') {
    updateReplay(frameDtS);
  } else {
    const mine = roomView?.players.find((p) => p.id === roomView?.youId);
    if (mine && !soloStarting) menuScene.show(mine.planeType);
    menuScene.update(frameDtS);
  }

  updateConnMessage();
  updateMenuStatus();
  if (loading.visible && !advanceLoading(now)) return;

  if (import.meta.env.DEV) {
    gfxDirector?.();
    if (gfxEffectsStaged) updateEffects(0); // czas stoi, ale sortowanie i wstęgi zależą od kamery ujęcia
  }
  const viewedId = replay?.viewedId ?? live?.viewedId ?? (isSpectating() ? currentSpectateId() : null) ?? net?.localPlayerId ?? -1;
  const viewedPos = meshes.get(viewedId)?.object.position ?? menuScene.planePosition;
  world.update(camera, viewedPos, effects.center);
  for (const [id, m] of meshes) {
    const strength = m.object.visible && lifeById.get(id) !== 'dead' ? shadowGround(terrain, m.object.position, shadowPlane) : 0;
    m.setGroundShadow(shadowPlane, strength);
  }
  updateGroundShadows(camera, renderer.getDrawingBufferSize(scratchBufferSize));
  if (net) {
    overlay.update({
      status: net.status,
      rttMs: net.rttMs,
      conditions: net.conditions,
      reconcile: predictor.metrics,
      bufferMs: interpolator.bufferMs,
      lostSnapshots: interpolator.lostSnapshots,
      remoteCount,
      extrapolatingCount,
    });
  }
  // przy lunecie obraz ma być ostry, bo wtedy się celuje
  pipeline.motionBlur = motionBlur && phase !== 'lobby' && camera.fov === BASE_FOV;
  pipeline.wetness = phase === 'lobby' ? 0 : world.wetness;
  if (phase !== 'lobby') heatExhausts();
  pipeline.render(scene, camera);
});

const applyPageLang = (): void => {
  document.documentElement.lang = getLang();
};
applyPageLang();
onLangChange(applyPageLang);

// --- start: wróć do meczu po odświeżeniu strony (token z poprzedniej sesji) albo pokaż ekran tytułowy ---
const savedToken = loadToken();
connectedNick = loadNick();
if (savedToken) {
  // ekran ładowania zostaje do odpowiedzi serwera: `onRoomJoined` prowadzi do meczu, `onWelcome` z nowym tokenem do menu
  attemptingResume = true;
  net = createNet(connectedNick, savedToken);
  setTimeout(() => {
    if (phase === 'lobby' && !roomView && !menu.visible) enterMenu('title'); // serwer milczy
  }, 1500);
} else {
  enterMenu('title');
  net = createNet(connectedNick, null); // w tle: lista pokoi i ping
}
