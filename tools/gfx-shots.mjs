// Zrzuty i liczniki grafiki (docs/grafika-v2-blender.md, etap G0): headless Chrome przez CDP, stałe
// ujęcia, trójkąty i draw calle z renderer.info, pamięć karty, opcjonalnie
// czas klatki. Bez zależności — Node 22+ ma WebSocket.
//
//   node tools/gfx-shots.mjs --out <katalog> [--planes spitfire,bf109,zero] [--bots 1]
//        [--quality low|medium|high|ultra] [--ms] [--brzeg] [--igpu] [--size 1600x900] [--dpr 1]
//        [--klatki 6] [--odstep 2000]  (tyle kolejnych zrzutów każdego ujęcia co tyle ms: ruch wody, piany)
//        [--query "depth=log"] [--shots poscig,wyspa] [--no-images] [--linie] [--lod]
//        [--migotanie]  (‰ pikseli kadru, które skaczą przy obrocie kamery o ułamek piksela)
//        [--rosliny]  (zamiast gry strona flora.html: drzewa, krzewy i głazy z bliska; `--shots` wybiera ujęcia)
//        [--wybuchy]  (strona blasts.html: wybuchy, odłamki i krater z bliska; ujęcia `film-*` dają 25 klatek na sekundę do katalogu)
//        [--przelot]  (400 km/h przez kadr: kępy, które wyskakują przez samo dobieranie, i czas dobierania)
//        [--trawa]  (średnia barwa miejsc, które zmienia trawa: z trawą i bez niej)
//        [--stery]  (prawdziwy lot: klawisze D, A, S, W, E, Q po kolei, wychylenia własnych sterów i praca sterów botów)
//        [--odbicia]  (kostka odbić narysowana jako tło i porównana z prawdziwym widokiem w sześć stron)
//        [--wczytywanie]  (czas do menu i do meczu z pustą pamięcią podręczną, pobrane MB według rodzaju)
//        [--pamiec 10]  (tyle meczów po kolei z lotem, dymem i zmianą poziomu: pamięć karty, siatki, tekstury i sterta JS)
//        [--minuty 10]  (prawdziwa walka botów przez tyle minut, te same liczniki co minutę)
//        [--smugi]  (chmury z brył uśredniają klatki: ‰ pikseli innych w ruchu niż w bezruchu)
//
// Serwer gry i Vite startują same, jeśli nie działają (i są wtedy gaszone na końcu). Kadry ustawia hak
// `window.__acDebug.gfx` z online-main.ts (tylko DEV): samolot gracza stoi w stałym punkcie świata, więc
// ujęcia „przed" i „po" pokrywają się co do piksela mimo trwającego meczu.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ROOT = resolve(import.meta.dirname, '..');
const CLIENT_PORT = 5173;
const SERVER_PORT = 3001;

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'gfx-shots' },
    planes: { type: 'string', default: 'spitfire,bf109,zero' },
    bots: { type: 'string', default: '1' },
    quality: { type: 'string' },
    ms: { type: 'boolean', default: false },
    brzeg: { type: 'boolean', default: false },
    linie: { type: 'boolean', default: false },
    migotanie: { type: 'boolean', default: false },
    smugi: { type: 'boolean', default: false },
    odbicia: { type: 'boolean', default: false },
    trawa: { type: 'boolean', default: false },
    stery: { type: 'boolean', default: false },
    przelot: { type: 'boolean', default: false },
    wczytywanie: { type: 'boolean', default: false },
    pamiec: { type: 'string', default: '0' },
    minuty: { type: 'string', default: '0' },
    lod: { type: 'boolean', default: false },
    igpu: { type: 'boolean', default: false },
    rosliny: { type: 'boolean', default: false },
    wybuchy: { type: 'boolean', default: false },
    size: { type: 'string', default: '1600x900' },
    dpr: { type: 'string', default: '1' },
    query: { type: 'string', default: '' },
    shots: { type: 'string' },
    odstep: { type: 'string', default: '0' },
    klatki: { type: 'string', default: '1' },
    'no-images': { type: 'boolean', default: false },
  },
});
const [WIDTH, HEIGHT] = args.size.split('x').map(Number);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portOpen(port) {
  return new Promise((done) => {
    const s = connect({ port, host: 'localhost' });
    s.once('connect', () => (s.destroy(), done(true)));
    s.once('error', () => done(false));
  });
}

async function until(what, probe, timeoutMs = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await probe();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`timeout: ${what}`);
    await sleep(150);
  }
}

function chromePath() {
  const found = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => p && existsSync(p));
  if (!found) throw new Error('nie znaleziono Chrome — ustaw CHROME_PATH');
  return found;
}

/** Uruchamia brakujące procesy gry wprost przez node (bez npm — wtedy kill trafia we właściwy proces). */
async function startGame() {
  const started = [];
  const run = (cwd, argv) =>
    started.push(spawn(process.execPath, argv, { cwd: join(ROOT, cwd), stdio: 'ignore' }));
  if (!(await portOpen(SERVER_PORT))) run('packages/server', ['--import', 'tsx', 'src/index.ts']);
  if (!(await portOpen(CLIENT_PORT)))
    run('packages/client', [join(ROOT, 'node_modules/vite/bin/vite.js'), '--strictPort']);
  await until('serwer gry', () => portOpen(SERVER_PORT));
  await until('Vite', () => portOpen(CLIENT_PORT));
  return started;
}

/**
 * Dolicza pamięć karty zajętą przez tekstury i bufory obrazu (bez buforów siatek): działa w stronie przed skryptami gry
 * i podsłuchuje przydziały WebGL. Rozmiary są z formatów, więc to oszacowanie bez zapasu sterownika.
 */
function countGpuMemory() {
  const gl2 = window.WebGL2RenderingContext.prototype;
  const bytes = new Map(); // tekstura lub bufor → bajty
  window.__gpuMemoryMB = () => Math.round([...bytes.values()].reduce((a, b) => a + b, 0) / 2 ** 20);
  const sizes = {
    1: ['R8'],
    2: ['RG8', 'R16F', 'DEPTH_COMPONENT16'],
    4: ['RGBA8', 'SRGB8_ALPHA8', 'RGBA', 'RGB8', 'SRGB8', 'RGB', 'RG16F', 'R32F', 'R11F_G11F_B10F', 'RGB9_E5', 'DEPTH_COMPONENT24', 'DEPTH24_STENCIL8', 'DEPTH_COMPONENT32F'],
    8: ['RGBA16F', 'RG32F'],
    16: ['RGBA32F'],
  };
  const perPixel = new Map(Object.entries(sizes).flatMap(([n, names]) => names.map((k) => [gl2[k], Number(n)])));
  const bound = (gl, target) =>
    gl.getParameter(
      {
        [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D,
        [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D,
        [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY,
        [gl.RENDERBUFFER]: gl.RENDERBUFFER_BINDING,
      }[target] ?? gl.TEXTURE_BINDING_CUBE_MAP,
    );
  const watch = (name, size) => {
    const original = gl2[name];
    gl2[name] = function (...a) {
      const [target, amount, add] = size(...a);
      const object = bound(this, target);
      if (object) bytes.set(object, amount + (add ? (bytes.get(object) ?? 0) : 0));
      return original.apply(this, a);
    };
  };
  const pixel = (format) => perPixel.get(format) ?? 4;
  const chain = (levels, base) => {
    let sum = 0;
    for (let i = 0; i < levels; i++) sum += base / 4 ** i;
    return sum;
  };
  watch('texStorage2D', (t, levels, f, w, h) => [t, chain(levels, w * h * pixel(f)) * (t === gl2.TEXTURE_CUBE_MAP ? 6 : 1)]);
  watch('texStorage3D', (t, levels, f, w, h, d) => [t, chain(levels, w * h * d * pixel(f))]);
  watch('texImage2D', (t, level, f, ...rest) => {
    const image = rest.length < 5 ? rest.at(-1) : null; // wersja z obrazem zamiast rozmiaru
    const [w, h] = image ? [image.width, image.height] : rest;
    return [t, w * h * pixel(f), level > 0 || (t !== gl2.TEXTURE_2D && t !== gl2.TEXTURE_CUBE_MAP_POSITIVE_X)];
  });
  watch('texImage3D', (t, level, f, w, h, d) => [t, w * h * d * pixel(f), level > 0]);
  watch('compressedTexImage2D', (t, level, f, w, h, border, data) => [t, data.byteLength, level > 0]);
  watch('renderbufferStorage', (t, f, w, h) => [t, w * h * pixel(f)]);
  watch('renderbufferStorageMultisample', (t, samples, f, w, h) => [t, w * h * pixel(f) * Math.max(samples, 1)]);
  for (const name of ['deleteTexture', 'deleteRenderbuffer']) {
    const original = gl2[name];
    gl2[name] = function (object) {
      bytes.delete(object);
      return original.call(this, object);
    };
  }
}

/** Minimalny klient CDP: jedno połączenie z kartą, wywołania po id. */
async function openPage(profileDir) {
  const flags = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    '--no-first-run',
    '--mute-audio',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--ignore-gpu-blocklist',
  ];
  if (args.igpu) flags.push('--force_low_power_gpu');
  const chrome = spawn(chromePath(), [...flags, 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let log = '';
  chrome.stderr.on('data', (d) => (log += d));
  const port = await until('Chrome', () => /ws:\/\/[^:]+:(\d+)\//.exec(log)?.[1]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const pending = new Map();
  const errors = [];
  let nextId = 1;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(
        m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text,
      );
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(
        m.params.args
          .map((a) => a.value ?? a.description)
          .join(' ')
          .slice(0, 1500),
      );
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = nextId++;
      pending.set(id, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  /** Wykonuje funkcję w stronie; argumenty i wynik przez JSON. */
  const evaluate = async (fn, ...a) => {
    const r = await send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(a)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  if (args.quality)
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('air-combat:quality', '${args.quality}')`,
    });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${countGpuMemory})()` });
  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: Number(args.dpr),
    mobile: false,
  });
  return { send, evaluate, errors, chrome, close: () => ws.close() };
}

async function screenshot(page, file) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  writeFileSync(join(outDir, file), Buffer.from(data, 'base64'));
}

/** Klika pozycję menu (`data-item` z menu-ui.ts). */
const clickItem = (page, id) =>
  page.evaluate((item) => document.querySelector(`.menu [data-item="${item}"]`).click(), id);

/** Wczytuje grę od nowa i przechodzi przez ekran tytułowy do menu głównego. */
async function openLobby(page) {
  // czysty zapis przeglądarki PRZED wczytaniem strony: stary token wznowiłby poprzedni mecz
  const origin = `http://localhost:${CLIENT_PORT}`;
  await page.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
  await page.send('Page.navigate', { url: `${origin}/?${args.query}` });
  await until('lobby', async () => {
    // błąd kompilacji (nakładka Vite) albo wyjątek w skrypcie: strona już nie wstanie
    const broken = await page.evaluate(
      () =>
        document.querySelector('vite-error-overlay')?.shadowRoot?.textContent.slice(0, 800) ?? '',
    );
    if (broken) throw new Error(broken);
    return page.evaluate(
      () =>
        !!document.querySelector('.menu.show') &&
        !!window.__acDebug?.gfx &&
        document.getElementById('loading').classList.contains('hidden'), // pod grafiką tytułową menu nie słucha
    );
  });
  await page.evaluate(() => document.fonts.ready.then(() => window.dispatchEvent(new Event('pointerdown'))));
  await sleep(300);
}

const forestPlanted = () => {
  let trees = 0;
  window.__acDebug.gfx.scene.traverse((o) => {
    if (o.name.startsWith('forest_')) trees++;
  });
  return trees > 0;
};

/** Ukrywa HUD i nakładki: w kadrze zostają same piksele gry. */
const hideUi = (page) =>
  page.evaluate(() => {
    const css = document.createElement('style');
    css.textContent =
      'body > *:not(#app) { visibility: hidden !important; } #app > *:not(canvas) { visibility: hidden !important; }';
    document.head.append(css);
  });

/** Pokój z `bots` łatwymi botami. */
async function openRoom(page, plane, bots) {
  await page.evaluate((p) => window.__acDebug.gfx.menuUi('multiplayer', p), plane);
  await clickItem(page, 'create');
  await until('poczekalnia', () =>
    page.evaluate(() => !!document.querySelector('.menu[data-screen="room"] [data-item="addBot"]')),
  );
  // strzałka w lewo: z „normalny” na „łatwy”
  await page.evaluate(() => document.querySelector('[data-item="botLevel"] .menu-step').click());
  for (let i = 0; i < bots; i++) {
    await clickItem(page, 'addBot');
    await sleep(100);
  }
  await sleep(300);
}

/** Mecz FFA danym samolotem z `bots` łatwymi botami; czeka na modele i las. */
async function startMatch(page, plane, bots) {
  await openLobby(page);
  await openRoom(page, plane, bots);
  if (!args['no-images'] && plane === args.planes.split(',')[0])
    await screenshot(page, 'poczekalnia.jpg');
  await clickItem(page, 'primary');
  await until('samolot gracza', () => page.evaluate(() => !!window.__acDebug.gfx.localMesh()));
  await until(
    'modele i las',
    async () =>
      (await page.evaluate(forestPlanted)) &&
      page.evaluate(() => document.getElementById('loading').classList.contains('hidden')),
    60_000,
  );
  await hideUi(page);
  await sleep(1000); // tekstury terenu i wody
}

/**
 * Ujęcia menu (docs/menu-v2.md, M5): `view` = ujęcie z menu-camera.ts, `turn` = obrót i pochylenie [°], `zoom` = ząbki
 * kółka, `cam`, `look` i `fov` = kamera i cel w świecie, `ui` = ekran menu (MenuScreen) widoczny na zrzucie; bez niego sama scena.
 */
const MENU_SHOTS = {
  ekrantytul: { view: 'main', ui: 'title' },
  ekranglowny: { view: 'main', ui: 'main' },
  ekranwalka: { view: 'main', ui: 'solo' },
  ekranwielu: { view: 'main', ui: 'multiplayer' },
  ekransamoloty: { view: 'planes', ui: 'planes' },
  ekranustawienia: { view: 'main', ui: 'settings' },
  ekransterowanie: { view: 'main', ui: 'controls' },
  ekranautorzy: { view: 'main', ui: 'credits' },
  menu: { view: 'main' },
  menusamoloty: { view: 'planes' },
  menublisko: { view: 'main', zoom: -20 },
  menuplus: { view: 'main', turn: [0, 0] },
  menuminus: { view: 'main', turn: [360, 0] },
  menubok: { view: 'main', turn: [180, 4] },
  menugora: { view: 'main', turn: [150, 90], zoom: 20 },
  // Zero w hangarze: kadr z menu przez teleobiektyw i kamera wprost przed wrotami
  menuhangar: { view: 'main', look: [-4.5, 11, -3397], fov: 11 },
  menuwrota: { view: 'main', cam: [3, 11.2, -3412], look: [-3.5, 10.8, -3394], fov: 35 },
};

/** Ustawia samolot i kamerę menu bez wolnego ruchu. */
async function applyMenuShot(page, plane, shot) {
  if (shot.ui) await page.evaluate((s, p) => window.__acDebug.gfx.menuUi(s, p), shot.ui, plane);
  await page.evaluate((type) => window.__acDebug.gfx.menu.show(type), plane);
  await until(`samolot ${plane} w menu`, () =>
    page.evaluate((type) => window.__acDebug.gfx.menu.shown === type, plane),
  );
  await page.evaluate((s) => {
    const { gfx } = window.__acDebug;
    const { camera } = gfx.menu;
    camera.setView(s.view);
    if (s.turn) camera.turnTo(...s.turn);
    camera.zoomBy(s.zoom ?? 0);
    gfx.direct(() => {
      camera.snap(); // co klatkę, żeby stała w miejscu
      gfx.menu.update(0);
      if (!s.look) return;
      if (s.cam) gfx.camera.position.set(...s.cam);
      gfx.camera.lookAt(...s.look);
      gfx.camera.fov = s.fov;
      gfx.camera.updateProjectionMatrix();
    });
  }, shot);
  await sleep(700); // las dobiera kafle co 0,5 s
}

/**
 * Ujęcia. `plane` = punkt świata samolotu gracza (nos w stronę `noseYawDeg`; 0 = +Z), `cam`/`look` =
 * przesunięcie względem samolotu (`bankDeg` przechyla sam samolot), a przy `world: true` współrzędne świata. `forest` liczy punkt z instancji lasu.
 */
const VIEW = { plane: [900, 420, -4600], noseYawDeg: -60 };
/** Miejsce wraku i wybuchów na ziemi: łąka przy południowej plaży. */
const GROUND = [300, -2300];
const SHOTS = {
  poscig: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [3.4, 4.5, -15.6], look: [-12, 0, 60] },
  bliska: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [8.5, 3, 9.5], look: [0, 0, 0] },
  detal: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [4.6, 1.9, 4.6], look: [0.6, 0.1, 0.6] },
  spod: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [6, -8, 5], look: [0, 0, 0] },
  gora: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [1.5, 8.5, -3], look: [0, 0, -0.2] },
  nos: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [2.7, 1.1, 5.2], look: [0.2, 0.15, 2.4] },
  kabina: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [1.9, 1.7, 2.3], look: [0, 0.6, 0.6] },
  // słońce z boku: cień kadłuba na skrzydle; w przechyle skrzydło rzuca cień na kadłub
  cien: { plane: [900, 420, -4600], noseYawDeg: -60, cam: [-7, 6, -6.5], look: [-0.6, 0, 0] },
  przechyl: {
    plane: [900, 420, -4600],
    noseYawDeg: -60,
    bankDeg: 35,
    cam: [3.5, 3.5, -9.5],
    look: [0, 0, 0.5],
  },
  // rozpoznawalność z 300 m, zwykły kadr z gry: w słońcu nad morzem i od strony cienia na tle lasu
  z300: {
    plane: [900, 420, -4600],
    noseYawDeg: 120,
    bankDeg: 50,
    cam: [-190, 60, -224],
    look: [0, 0, 0],
    contrast: true,
  },
  z300las: {
    plane: [900, 420, -4600],
    noseYawDeg: -60,
    bankDeg: 50,
    cam: [-190, 60, -224],
    look: [0, 0, 0],
    contrast: true,
  },
  // teleobiektyw z odległości, przy której wchodzi dany poziom szczegółów
  lod1: { plane: [900, 420, -4600], noseYawDeg: -12, cam: [90, 40, 130], look: [0, 0, 0], fov: 4 },
  lod2: {
    plane: [900, 420, -4600],
    noseYawDeg: -12,
    cam: [340, 150, 500],
    look: [0, 0, 0],
    fov: 1.1,
  },
  wyspa: {
    plane: [900, 420, -4600],
    noseYawDeg: 0,
    world: true,
    cam: [-3600, 900, -4600],
    look: [0, 250, 0],
  },
  las: { plane: [900, 420, -4600], noseYawDeg: 0, forest: [170, 45] },
  // z 800 m i z lotu tuż nad koronami
  las800: { plane: [900, 420, -4600], noseYawDeg: 0, forest: [800, 260] },
  lasblisko: { plane: [900, 420, -4600], noseYawDeg: 0, forest: [62, 22] },
  // W10: przelot między koronami, skraj zagajnika z krzewami, największy głaz na wyspie
  korony: { ...VIEW, forest: [26, 16] },
  skraj: { ...VIEW, world: true, aboveGroundM: 7, levelLook: -2, cam: [-2560, 0, 240], look: [-2660, 0, 67] },
  glazy: { ...VIEW, boulder: [13, 5] },
  // --- G5: `levels` = poziomy stref (silnik, kabina, zbiornik, skrzydło L, P, ogon), `wreck` = wrak na gruncie,
  // `effects` = scena z EFFECTS zatrzymana w wybranej chwili
  lekkie: { ...VIEW, cam: [-7, 6, -6.5], look: [-0.6, 0, 0], levels: [1, 1, 1, 1, 1, 1] },
  ciezkie: { ...VIEW, cam: [-7, 6, -6.5], look: [-0.6, 0, 0], levels: [2, 2, 2, 2, 2, 2] },
  skrzydlo: { ...VIEW, cam: [8, 4.5, -7], look: [1, 0, 0], levels: [2, 0, 1, 3, 1, 0] },
  kikut: { ...VIEW, cam: [5.6, 1.6, 2.2], look: [2.9, 0, 0], levels: [0, 0, 0, 3, 0, 0] },
  z200: { ...VIEW, noseYawDeg: 120, bankDeg: 50, contrast: true, cam: [-127, 40, -149], look: [0, 0, 0], levels: [0, 0, 0, 2, 0, 0], effects: 'skrzydlo' },
  z200cale: { ...VIEW, noseYawDeg: 120, bankDeg: 50, cam: [-127, 40, -149], look: [0, 0, 0], contrast: true },
  wrak: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [8, 5, 9], look: [0, 0.5, 0] },
  wraktyl: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [-7, 4.5, -10], look: [0, 0.5, -1] },
  // W13: ten sam dym z pościgu (kamera 60 m za palącym się samolotem), z góry i pod słońce, stary słup dymu, krater z bliska i z daleka
  dymzatylu: { ...VIEW, cam: [3, 5, -60], look: [0, 0, 0], levels: [3, 1, 1, 2, 0, 0], effects: 'dym' },
  dymszary: { ...VIEW, cam: [1.5, 3, -90], look: [0, 0, 0], levels: [2, 0, 0, 0, 0, 0], effects: 'szary', contrast: true },
  // samolot za smugą i za wybuchem: kontrast ma być taki sam na każdym poziomie grafiki
  zadymem: { ...VIEW, cam: [0, 0, -90], look: [0, 0, 0], effects: 'zaslona', contrast: true },
  zaszarym: { ...VIEW, cam: [0, 0, -90], look: [0, 0, 0], effects: 'zaslonaszara', contrast: true },
  zawybuchem: { ...VIEW, cam: [0, 0, -90], look: [0, 0, 0], effects: 'zaslonaogien', atS: 1.6, contrast: true },
  // tak widać to w zwykłej walce: kilkaset metrów nad ziemią i kilkaset metrów od samolotu
  walkawybuch: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [420, 480, 620], look: [0, 40, 0], effects: 'wybuch', atS: 0.6 },
  walkaslup: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [420, 480, 620], look: [0, 60, 0], effects: 'wybuch', atS: 40 },
  walkadym: { ...VIEW, cam: [-260, 60, -420], look: [0, 0, -140], levels: [3, 1, 1, 2, 0, 0], effects: 'dym' },
  walkarozpad: { ...VIEW, cam: [60, 30, -330], look: [0, 0, 0], levels: [3, 0, 1, 3, 1, 0], effects: 'powietrze', atS: 0.35 },
  walkaplusk: { ...VIEW, plane: [900, 2, -4600], cam: [300, 420, 480], look: [0, 10, 0], effects: 'plusk', atS: 1.3 },
  // światło ognia: palący się samolot tuż nad wodą i rozbicie widziane z góry
  ogienwoda: { ...VIEW, plane: [900, 6, -4600], cam: [16, 5, 14], look: [-2, -1, -8], levels: [3, 1, 1, 2, 0, 0], effects: 'dym' },
  ogienziemia: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [30, 42, 48], look: [0, 0, 0], effects: 'wybuch', atS: 0.25 },
  dymgora: { ...VIEW, cam: [-50, 70, -160], look: [0, 0, -110], levels: [3, 1, 1, 2, 0, 0], effects: 'dym' },
  dymslonce: { ...VIEW, noseYawDeg: 120, cam: [-46, -10, -70], look: [0, 0, -60], levels: [3, 1, 1, 2, 0, 0], effects: 'dym' },
  slup: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [50, 20, 90], look: [0, 22, 0], effects: 'wybuch', atS: 14 },
  krater: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [14, 11, 17], look: [0, 0, 0], effects: 'wybuch', atS: 14, steep: 0.6 },
  bruzdastok: { ...VIEW, wreck: true, ground: [700, -900], levels: [3, 2, 2, 2, 1, 2], cam: [9, 12, 16], look: [0, 0, 0], effects: 'wybuch', atS: 14 },
  bruzda: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [14, 11, 17], look: [0, 0, 0], effects: 'wybuch', atS: 14 },
  dym: { ...VIEW, cam: [16, 5, 14], look: [-2, 1, -26], levels: [3, 1, 1, 2, 0, 0], effects: 'dym' },
  para: { ...VIEW, bankDeg: 60, cam: [3.4, 4.5, -15.6], look: [-3, 0, 20], effects: 'para' },
  // stromy stok góry
  wrakstok: { ...VIEW, wreck: true, ground: [700, -900], levels: [3, 2, 2, 2, 1, 2], cam: [9, 9, 9], look: [0, 0, 0] },
  wybuch02: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [30, 14, 48], look: [0, 9, 0], effects: 'wybuch', atS: 0.2 },
  wybuch06: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [30, 14, 48], look: [0, 9, 0], effects: 'wybuch', atS: 0.6 },
  wybuch15: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [30, 14, 48], look: [0, 9, 0], effects: 'wybuch', atS: 1.5 },
  wybuch35: { ...VIEW, wreck: true, levels: [3, 2, 2, 2, 1, 2], cam: [30, 14, 48], look: [0, 9, 0], effects: 'wybuch', atS: 3.5 },
  zestrzelenie: { ...VIEW, cam: [8, 4.5, -22], look: [1, 0, 0], levels: [3, 0, 1, 3, 1, 0], effects: 'powietrze', atS: 0.35 },
  plusk05: { ...VIEW, plane: [900, 2, -4600], cam: [24, 9, 40], look: [0, 8, 0], effects: 'plusk', atS: 0.5 },
  plusk13: { ...VIEW, plane: [900, 2, -4600], cam: [24, 9, 40], look: [0, 8, 0], effects: 'plusk', atS: 1.3 },
  // to samo ujęcie bez wybuchów, do porównania czasu klatki
  wybuchy0: { ...VIEW, cam: [3.4, 4.5, -15.6], look: [0, 0, 60] },
  wybuchy8: { ...VIEW, cam: [3.4, 4.5, -15.6], look: [0, 0, 60], effects: 'seria', atS: 0.7 },
  // W10: najcięższe kadry lasu na całej wyspie, 40 m nad gruntem: „niska”, „wysoka” i „ultra” mają je w innych miejscach,
  // bo wyższy poziom ma więcej zagajników
  gestwinaniska: { ...VIEW, world: true, aboveGroundM: 40, cam: [240, 0, -1980], look: [1240, 0, -1980] },
  gestwina: { ...VIEW, world: true, aboveGroundM: 40, cam: [-1680, 0, -1260], look: [-1680, 0, -260] },
  gestwinaultra: { ...VIEW, world: true, aboveGroundM: 40, cam: [1320, 0, -2340], look: [454, 0, -1840] },
  // --- G4: światło wyspy, brzeg i chmury (słońce stoi nad +X+Z)
  wyspaslonce: { ...VIEW, world: true, cam: [3900, 700, 4300], look: [0, 300, 0] },
  wyspabok: { ...VIEW, world: true, cam: [-4300, 700, 2200], look: [0, 300, 0] },
  gorablisko: { ...VIEW, world: true, cam: [-1900, 900, -300], look: [0, 600, 100] },
  dolina: { ...VIEW, world: true, cam: [-2400, 260, -1700], look: [-900, 260, -500] },
  // przelot 20 m nad gruntem: tekstury z bliska
  przelot: { ...VIEW, world: true, cam: [1150, 0, 800], look: [500, 0, 500], aboveGroundM: 20 },
  plaza: { ...VIEW, world: true, cam: [700, 60, -4150], look: [0, 0, -3500] },
  plazagora: { ...VIEW, world: true, cam: [300, 500, -4500], look: [0, 0, -3500] },
  zatoka: { ...VIEW, world: true, cam: [500, 420, 3700], look: [0, 0, 2400] },
  brzegklif: { ...VIEW, world: true, cam: [3700, 120, 500], look: [2900, 20, -200] },
  // --- woda: pod słońce, ze słońcem z tyłu, z wysokości, pionowo w dół i przy brzegu
  wodaslonce: { ...VIEW, world: true, cam: [2600, 60, 4600], look: [5000, -160, 8800] },
  wodanisko: { ...VIEW, world: true, cam: [2600, 9, 4600], look: [3800, -10, 5600] },
  wodatyl: { ...VIEW, world: true, cam: [900, 60, -4600], look: [-1300, -160, -8500] },
  wodabok: { ...VIEW, world: true, cam: [900, 250, -4600], look: [4000, -300, -6500] },
  wodawysoko: { ...VIEW, world: true, cam: [3000, 1500, 5000], look: [6500, 0, 8500] },
  wodapion: { ...VIEW, world: true, cam: [900, 500, -4700], look: [920, 0, -4720] },
  wodawyspa: { ...VIEW, world: true, cam: [-2600, 1700, -5600], look: [300, 0, -2400] },
  wodakilka: { ...VIEW, world: true, cam: [900, 120, -4600], look: [2600, -300, -6300] },
  wodapion2: { ...VIEW, world: true, cam: [900, 1500, -6700], look: [920, 0, -6720] },
  wodadaleko: { ...VIEW, world: true, cam: [900, 3000, -4600], look: [5200, 0, -8200] },
  wodabrzeg: { ...VIEW, world: true, cam: [860, 22, -3760], look: [420, -6, -3520] },
  // --- W6: fala wbiegająca na piasek, wydmy za lotniskiem i skały na brzegu poza plażą
  brzegfala: { ...VIEW, world: true, cam: [330, 7, -3752], look: [270, -2, -3722] },
  wydmy: { ...VIEW, world: true, cam: [-1150, 45, -3100], look: [-700, 0, -2850] },
  granica: { ...VIEW, world: true, cam: [500, 55, -3050], look: [380, 0, -2750] },
  brzegskaly: { ...VIEW, world: true, cam: [2990, 24, 330], look: [2890, 0, 150] },
  // --- W11: trawa z lotu na 15 m, z 4 i 60 m, kępy na wydmach, piarg i dno lasu
  laka: { ...VIEW, world: true, aboveGroundM: 15, levelLook: -5, cam: [-1330, 0, -2330], look: [-1500, 0, -2100] },
  lakanisko: { ...VIEW, world: true, aboveGroundM: 4, levelLook: -1, cam: [-1860, 0, 1480], look: [-1880, 0, 1440] },
  lakaslonce: { ...VIEW, world: true, aboveGroundM: 8, levelLook: -3, cam: [-1900, 0, 1420], look: [-1870, 0, 1473] },
  laka60: { ...VIEW, world: true, aboveGroundM: 60, levelLook: -30, cam: [-1860, 0, 1600], look: [-1900, 0, 1400] },
  kepywydmy: { ...VIEW, world: true, aboveGroundM: 7, levelLook: -3, cam: [-990, 0, -2965], look: [-950, 0, -2925] },
  piargi: { ...VIEW, world: true, aboveGroundM: 12, levelLook: -8, cam: [660, 0, -220], look: [600, 0, -200] },
  podszyt: { ...VIEW, world: true, aboveGroundM: 5, levelLook: -7, cam: [-1800, 0, 1380], look: [-1775, 0, 1360] },
  // w środku ławicy: chmury na całym ekranie, najgorszy przypadek dla karty
  wchmurze: { ...VIEW, world: true, cam: [-5700, 704, -9500], look: [-4700, 740, -8800] },
  chmury: { ...VIEW, world: true, cam: [-5000, 900, 3000], look: [-9000, 900, 4500] },
  chmuryslonce: { ...VIEW, world: true, cam: [-3000, 900, -6000], look: [-1000, 1200, -2500] },
  chmurygora: { ...VIEW, world: true, cam: [-5000, 2600, -5000], look: [0, 600, 0] },
  // --- W7: chmury z brył
  chmurabok: { ...VIEW, world: true, cam: [-3300, 900, -9700], look: [-5200, 800, -8500] },
  chmurabrzeg: { ...VIEW, world: true, cam: [-4700, 760, -8000], look: [-5200, 800, -8500] },
  // samolot 300 m przed kamerą w kłębie, na osi patrzenia coraz głębiej (części szerokości kłębu od jego środka)
  ...Object.fromEntries([-0.42, -0.3, -0.22, -0.15, 0].map((deep, i) => [`wrogchmura${i + 1}`, { ...VIEW, inCloud: deep, contrast: true, cam: [0, 0, 0], look: [0, 0, 1] }])),
  dymchmura: { ...VIEW, inCloud: -0.05, effects: 'dym', cam: [0, 0, 0], look: [0, 0, 1] },
  tlochmura: { ...VIEW, inCloud: -1, away: 22, cam: [0, 0, 0], look: [0, 0, 1] },
  // --- W8: cienie chmur z góry i na zboczu, samolot w cieniu (`inShade` stawia go w cieniu niskiego kłębu), wnętrze chmury, odbicia, pierzaste
  ciengora: { ...VIEW, world: true, cam: [-4200, 3000, -6200], look: [600, 0, -600] },
  cienmorze: { ...VIEW, world: true, cam: [-6500, 420, -7500], look: [-3000, 0, -5200] },
  ciensamolot: { ...VIEW, inShade: true, cam: [3.4, 4.5, -15.6], look: [-12, 0, 60] },
  cienbliska: { ...VIEW, inShade: true, cam: [8.5, 3, 9.5], look: [0, 0, 0] },
  z300cien: { ...VIEW, inShade: true, bankDeg: 50, noseYawDeg: 120, contrast: true, cam: [-190, 60, -224], look: [0, 0, 0] },
  z300ciendol: { ...VIEW, inShade: true, bankDeg: 50, noseYawDeg: 120, contrast: true, cam: [-120, 210, -170], look: [0, 0, 0] },
  wnetrze: { ...VIEW, inCloud: 0, away: 16, cam: [0, 0, 0], look: [0, 0, 1] },
  odbicie: { ...VIEW, world: true, cam: [-5200, 40, -6500], look: [-8600, 0, -9000] },
  // `blowS` = chmury przesunięte o tyle sekund wiatru, żeby cienie padały na wyspę
  cienwyspa: { ...VIEW, world: true, blowS: 600, cam: [-4300, 1500, -5600], look: [0, 100, -600] },
  cienstok: { ...VIEW, world: true, blowS: 660, cam: [-2600, 900, -2600], look: [-200, 300, -300] },
  cienslonce: { ...VIEW, world: true, blowS: 720, cam: [3900, 1300, 4300], look: [0, 200, 0] },
  cienlas: { ...VIEW, world: true, blowS: 720, cam: [-900, 420, -3300], look: [200, 60, -2000] },
  cienplaza: { ...VIEW, world: true, blowS: 660, cam: [900, 300, -4500], look: [0, 0, -3300] },
  pierzaste: { ...VIEW, world: true, cam: [900, 1900, -4600], look: [-1500, 3000, -6600] },
  pierzasteslonce: { ...VIEW, world: true, cam: [900, 2100, -4600], look: [2900, 4600, -1000] },
  chmuryspod: { ...VIEW, world: true, cam: [5200, 250, -3000], look: [7000, 900, -5000] },
  // samolot na tle słońca: z bliska zasłania tarczę (odblasków nie ma), z 80 m leci tuż obok niej
  podslonce: { ...VIEW, noseYawDeg: 0, contrast: true, cam: [-6.3, -5.88, -11.06], look: [0, 0, 0] },
  celslonce: { ...VIEW, noseYawDeg: 0, contrast: true, cam: [-32, -34, -63], look: [0, 0, 0] },
  celslonce300: { ...VIEW, noseYawDeg: 60, bankDeg: 50, contrast: true, cam: [-128, -126, -236], look: [0, 0, 0] },
  // --- W3: obrót kamery w beczce i w zakręcie (rozmycie ruchu, tylko „ultra”)
  beczka: { ...VIEW, noseYawDeg: -12, cam: [3.4, 4.5, -15.6], look: [-12, 0, 60], spin: [0, 0, 120] },
  zakret: { ...VIEW, noseYawDeg: -12, cam: [3.4, 4.5, -15.6], look: [-12, 0, 60], spin: [0, 70, 0] },
  // --- W3: słońce tuż za granią, promienie zza góry i zza chmur
  promienielas: { ...VIEW, forest: [0, 0], sunny: 45 },
  promieniechmura: { ...VIEW, world: true, cam: [0, 0, 0], look: [0, 0, 1], behindCloud: 1700 },
  promienie: { ...VIEW, world: true, cam: [-1900, 125, -1500], look: [-1450, 480, -710] },
  promieniebok: { ...VIEW, world: true, cam: [-1700, 392, 0], look: [-1150, 700, 700] },
  // --- G6: obiekty na ziemi. `aa` = [numer stanowiska, kierunek luf, zniszczone]; kadr względem osi luf
  aa0: { ...VIEW, aa: [0, [0.5, 0.45, 0.6]], cam: [7, 3.5, 9], look: [0, -0.8, 0] },
  aa1: { ...VIEW, aa: [1, [-0.7, 0.35, 0.3]], cam: [-9, 4, 8], look: [0, -0.8, 0] },
  aa2: { ...VIEW, aa: [2, [-0.5, 0.2, -0.8]], cam: [-9, 3, -9], look: [0, -0.8, 0] },
  aalufy: { ...VIEW, aa: [0, [0.5, 0.45, 0.6]], cam: [-2.4, 1.3, -1.6], look: [0.3, 0, 0.3], fire: true },
  aawrak: { ...VIEW, aa: [0, [0.5, 0.45, 0.6], true], cam: [7, 5, 9], look: [0, -1, 0] },
  aadaleko: { ...VIEW, aa: [0, [0.5, 0.45, 0.6]], cam: [170, 70, 190], look: [0, 0, 0] },
  lotnisko: { ...VIEW, world: true, cam: [260, 95, -3640], look: [40, 0, -3400] },
  pas: { ...VIEW, world: true, cam: [770, 45, -3425], look: [60, 0, -3470] },
  hangary: { ...VIEW, world: true, cam: [70, 26, -3440], look: [112, 12, -3390] },
  lotniskogora: { ...VIEW, world: true, cam: [-200, 520, -4100], look: [40, 0, -3430] },
  port: { ...VIEW, world: true, cam: [560, 45, 2440], look: [655, 6, 2285] },
  portnisko: { ...VIEW, world: true, cam: [720, 14, 2370], look: [640, 6, 2280] },
  portgora: { ...VIEW, world: true, cam: [900, 260, 2620], look: [650, 0, 2270] },
  portdaleko: { ...VIEW, world: true, cam: [1100, 200, 4300], look: [640, 40, 2270] },
  latarnia: { ...VIEW, world: true, cam: [-2560, 28, 1935], look: [-2478, 13, 1890] },
  latarniadaleko: { ...VIEW, world: true, cam: [-3300, 120, 2700], look: [-2470, 10, 1885] },
  skaly: { ...VIEW, world: true, cam: [-2960, 22, -150], look: [-2800, 0, -240] },
  // --- G7: strzelanie. Samolot leci 115 m/s i strzela serią; `burst` = [sekundy ognia, liczba samolotów]
  ogien: { ...VIEW, cam: [3.4, 4.5, -15.6], look: [-3, 0, 60], effects: 'ogien', burst: [0.8, 1] },
  ogienbok: { ...VIEW, cam: [6.5, 1.6, 7.5], look: [0.5, 0, 2.2], effects: 'ogien', burst: [0.8, 1] },
  ogienlufy: { ...VIEW, cam: [4.6, 1.1, 5.4], look: [2.2, -0.2, 2.9], effects: 'ogien', burst: [0.8, 1] },
  // tak widzi to ofiara: strzelec 180 m z tyłu, lekko z boku
  ogienofiara: { ...VIEW, cam: [14, 6, 180], look: [0, 0, 0], fov: 25, effects: 'ogien', burst: [0.8, 1] },
  ogienz600: { ...VIEW, cam: [420, 60, 430], look: [0, 0, 90], fov: 25, effects: 'ogien', burst: [0.8, 1] },
  trafienie: { ...VIEW, cam: [-9, 7, -46], look: [0, 0, 0], fov: 30, effects: 'trafienie', atS: 0.05 },
  trafieniedym: { ...VIEW, cam: [-9, 7, -46], look: [0, 0, 0], fov: 30, effects: 'trafienie', atS: 0.25 },
  trafienie250: { ...VIEW, cam: [-40, 30, -245], look: [0, 0, 0], effects: 'trafienie', atS: 0.05 },
  // nurkowanie 25°: pociski trafiają w jedno miejsce ok. 320 m przed samolotem, kamera stoi obok niego
  pudlowoda: { ...VIEW, plane: [900, 150, -4600], pitchDeg: 25, cam: [42, -138, 285], look: [0, -146, 321], effects: 'ogien', burst: [1.3, 1] },
  pudloziemia: { ...VIEW, plane: [40, 160, -3700], noseYawDeg: 0, pitchDeg: 25, cam: [42, -135, 285], look: [0, -146, 321], effects: 'ogien', burst: [1.3, 1] },
  // osiem samolotów strzela naraz przed kamerą; `ogien0` = to samo bez ognia, do porównania czasu klatki
  ogien0: { ...VIEW, cam: [3.4, 4.5, -15.6], look: [0, 0, 60] },
  ogien8: { ...VIEW, cam: [3.4, 4.5, -15.6], look: [0, 0, 60], effects: 'ogien', burst: [2.5, 8] },
  // --- lotnisko N3: `gear` = wysunięcie podwozia, `airfield` = [wzdłuż pasa, w poprzek], samolot stoi na kołach
  // (`pitch` nosa, bez niego postój), `agl` = nad gruntem; `effects: 'toczenie'` = prędkość i siła przyziemienia
  podwozie1: { ...VIEW, cam: [4.5, -2.6, 9], look: [0, -0.6, 1], gear: 0.35 },
  podwozie2: { ...VIEW, cam: [4.5, -2.6, 9], look: [0, -0.6, 1], gear: 0.7 },
  podwozie3: { ...VIEW, cam: [4.5, -2.6, 9], look: [0, -0.6, 1], gear: 1 },
  podwozietyl: { ...VIEW, cam: [-5, -1.8, -10], look: [0, -0.6, -1], gear: 1 },
  podwozielod0: { ...VIEW, cam: [60, -20, 130], look: [0, -0.4, 0.6], fov: 3.2, gear: 1 },
  podwozielod1: { ...VIEW, cam: [70, -25, 150], look: [0, -0.4, 0.6], fov: 2.8, gear: 1 },
  postoj: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], gear: 1, cam: [7, 1.8, 9], look: [0, 0, 0] },
  postojbok: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], gear: 1, cam: [12, 1, 0], look: [0, 0, 0] },
  postojkolo: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], gear: 1, cam: [3.4, 0.1, 5.4], look: [0.8, -0.9, 2] },
  postojkamera: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], gear: 1, cam: [0, 4.5, -16], look: [0, 0, 60] },
  rozbieg: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], pitch: 2, gear: 1, cam: [0, 4.5, -16], look: [0, 0, 60], effects: 'toczenie', roll: [38, 0] },
  rozbiegbok: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], pitch: 2, gear: 1, cam: [13, 2, -9], look: [0, 0, -5], effects: 'toczenie', roll: [38, 0] },
  przyziemienie: { ...VIEW, noseYawDeg: 86, airfield: [0, 0], pitch: 8, gear: 1, cam: [13, 2, -9], look: [0, 0, -3], effects: 'toczenie', roll: [38, 0.35] },
  podejscie: { ...VIEW, noseYawDeg: 86, airfield: [-300, 0], agl: 18, pitch: 5, gear: 1, cam: [5, 6, -20], look: [0, -4, 20] },
  // wszystkie samoloty meczu przed kamerą (puścić z `--bots 7`); z `--ms` także czas bez podwozia i bez cienia na gruncie
  osiemlot: { ...VIEW, cam: [0, 3, -18], look: [0, 0, 60], gear: 1, formation: [22, 7] },
  osiempas: { ...VIEW, noseYawDeg: 86, airfield: [-200, 0], gear: 1, cam: [0, 4.5, -18], look: [0, 0, 60], formation: [13, 0] },
  // --- W14: `controls` = wychylenia [lotki, ster wysokości, kierunku] −1..1 (prawo, w górę, prawo), klapy i sloty 0..1.
  // Najpierw kamera pościgowa i odległości walki, potem z bliska
  sterypoziom: { ...VIEW, noseYawDeg: -12, cam: [0, 4.5, -16], look: [0, 0, 60] },
  sterywprawo: { ...VIEW, noseYawDeg: -12, cam: [0, 4.5, -16], look: [0, 0, 60], controls: [1, 0, 0] },
  steryciagnie: { ...VIEW, noseYawDeg: -12, bankDeg: 60, cam: [0, 4.5, -16], look: [0, 0, 60], controls: [0, 1, 0, 0, 1] },
  sterykierunek: { ...VIEW, noseYawDeg: -12, cam: [0, 4.5, -16], look: [0, 0, 60], controls: [0, 0, 1] },
  steryklapy: { ...VIEW, noseYawDeg: -12, cam: [0, 4.5, -16], look: [0, 0, 60], controls: [0, 0, 0, 1] },
  steryz50: { ...VIEW, noseYawDeg: -12, bankDeg: 30, cam: [6, 14, -48], look: [0, 0, 0], controls: [1, 0.6, 0.4] },
  steryz150: { ...VIEW, noseYawDeg: -12, bankDeg: 30, cam: [30, 50, -138], look: [0, 0, 0], fov: 25, controls: [1, 0.6, 0.4] },
  sterybok: { ...VIEW, noseYawDeg: -12, cam: [6.5, 3.6, -8.5], look: [0.6, 0, -0.8], controls: [1, 0.7, 0.8] },
  lotka: { ...VIEW, noseYawDeg: -12, cam: [4.6, 1.2, -1.6], look: [3.7, -0.15, 0.9], controls: [1, 0, 0] },
  ogon: { ...VIEW, noseYawDeg: -12, cam: [1.9, 1.9, -6.2], look: [0.1, 0.6, -3.7], controls: [0, 1, 1] },
  klapyspod: { ...VIEW, noseYawDeg: -12, cam: [3.4, -2.6, -4.2], look: [1.4, -0.4, 0.6], controls: [0, 0, 0, 1] },
  // --- W17: odbicia w lakierze i szybach, rysy pod słońce
  odbiciaplaza: { ...VIEW, plane: [500, 60, -3650], noseYawDeg: 75, cam: [-4.2, 1.6, 4.6], look: [0, 0.4, 0.4], fov: 40 },
  odbicialas: { ...VIEW, plane: [-1700, 330, -2100], noseYawDeg: 30, bankDeg: 25, cam: [4.4, 1.2, 4.4], look: [0, 0.3, 0.4], fov: 40 },
  odbiciagora: { ...VIEW, plane: [-1500, 420, -700], noseYawDeg: 0, cam: [3.6, 1.8, 3.4], look: [0, 0.5, 0.4], fov: 40 },
  odbiciaprzechyl: { ...VIEW, noseYawDeg: -60, bankDeg: 75, cam: [5, 3, -6], look: [0, 0.3, 0] },
  // samolot jak z chromu: widać wprost, co i gdzie się odbija
  lustro: { ...VIEW, plane: [500, 60, -3650], noseYawDeg: 75, cam: [-7, 3, 7], look: [0, 0, 0], chrome: true },
  lustrospod: { ...VIEW, plane: [500, 60, -3650], noseYawDeg: 75, cam: [5, -5, 7], look: [0, 0, 0], chrome: true },
  lustrogora: { ...VIEW, plane: [-1500, 420, -700], noseYawDeg: 0, cam: [-7, 3, 6], look: [0, 0, 0], chrome: true },
  rysy: { ...VIEW, noseYawDeg: -60, cam: [-1.3, 2.3, 0.3], look: [0.1, 0.75, 0.3], fov: 45 },
  rysydaleko: { ...VIEW, noseYawDeg: -60, cam: [-10, 11.5, 0], look: [0, 0.6, 0], fov: 30 },
  // --- W15: sloty Bf 109 z bliska i z kamery pościgowej w ciasnym zakręcie
  sloty: { ...VIEW, noseYawDeg: -12, cam: [6.2, 1.7, 5.4], look: [3.4, -0.1, 1.6], controls: [0, 0.6, 0, 0, 1] },
  slotyprzod: { ...VIEW, noseYawDeg: 150, cam: [5, 1.8, 9], look: [0, 0, 0], controls: [0, 0.8, 0, 1, 1] },
  horyzont: {
    plane: [900, 420, -4600],
    noseYawDeg: 0,
    world: true,
    cam: [-6000, 500, -6000],
    look: [-12000, 470, -9000],
    horizon: true,
  },
  horyzont10: { ...VIEW, world: true, cam: [-6000, 10, -6000], look: [-12000, 9.6, -9000], horizon: true },
  horyzont3000: { ...VIEW, world: true, cam: [-6000, 3000, -6000], look: [-12000, 2700, -9000], horizon: true },
  // --- W2: dal i słońce nisko nad kadrem; samolot z 2 km na tle nieba pod słońce, nieba ze słońcem z tyłu, morza i wyspy
  horyzontslonce: { ...VIEW, world: true, cam: [2600, 500, 4600], look: [5450, 620, 9600], horizon: true },
  dal: { ...VIEW, world: true, cam: [7200, 350, -5200], look: [0, 420, 0] },
  z2000slonce: { ...VIEW, bankDeg: 40, contrast: true, cam: [-980, -120, -1740], look: [0, 0, 0], fov: 2.5 },
  z2000tyl: { ...VIEW, bankDeg: 40, contrast: true, cam: [980, -120, 1740], look: [0, 0, 0], fov: 2.5 },
  z2000morze: { ...VIEW, bankDeg: 40, contrast: true, cam: [1500, 700, 1130], look: [0, 0, 0], fov: 2.5 },
  z2000wyspa: { ...VIEW, bankDeg: 40, contrast: true, cam: [1950, 60, -430], look: [0, 0, 0], fov: 2.5 },
};

async function applyShot(page, shot) {
  await page.evaluate(async (s, ground) => {
    const { gfx } = window.__acDebug;
    const V = gfx.camera.position.constructor;
    if (s.ground) ground = s.ground;
    const plane = s.wreck ? new V(ground[0], gfx.groundHeightM(...ground), ground[1]) : new V(...s.plane);
    const model = gfx.localModel();
    const landing = gfx.landing();
    if (s.airfield) {
      const { airfieldToWorld, planeConfigOf, wheelContactHeightM } = await import('/@id/@air-combat/shared');
      const { x, z } = airfieldToWorld(...s.airfield);
      const { gear } = planeConfigOf(s.type);
      const nose = s.pitch ?? gear.standPitchDeg;
      plane.set(x, gfx.groundHeightM(x, z) + (s.agl ?? wheelContactHeightM(planeConfigOf(s.type), (nose * Math.PI) / 180)), z);
      s.pitchDeg = -nose;
    }
    gfx.localMesh().traverse((o) => {
      const m = o.material;
      if (!m?.defines || !('SURROUNDINGS' in m.defines) || m.transparent) return;
      const own = (m.userData.own ??= { metalness: m.metalness, roughness: m.roughness, map: m.map, metalnessMap: m.metalnessMap, normalMap: m.normalMap });
      if (!s.chrome && m.metalnessMap === own.metalnessMap) return;
      Object.assign(m, s.chrome ? { metalness: 1, roughness: 0.02, metalnessMap: null, normalMap: null } : own);
      m.color.setScalar(s.chrome ? 3 : 1);
      m.needsUpdate = true;
    });
    if (s.wreck) model.showWreck();
    else model.hideWreck();
    const yaw = (s.noseYawDeg * Math.PI) / 180;
    const rot = (v) => {
      const c = Math.cos(yaw);
      const n = Math.sin(yaw);
      return new V(v[0] * c + v[2] * n, v[1], -v[0] * n + v[2] * c).add(plane);
    };
    const gun = s.aa && gfx.emplacements[s.aa[0]];
    if (gun) {
      plane.copy(gun.pivot);
      gun.aim(new V(...s.aa[1]).normalize());
      gun.setDestroyed(s.aa[2] ?? false);
    }
    let cam = gun ? new V(...s.cam).add(gun.pivot) : s.world ? new V(...s.cam) : s.forest || s.boulder ? null : rot(s.cam);
    let look = gun ? new V(...s.look).add(gun.pivot) : s.world ? new V(...s.look) : s.forest || s.boulder ? null : rot(s.look);
    if (s.aboveGroundM) {
      cam.y = gfx.groundHeightM(cam.x, cam.z) + s.aboveGroundM;
      look.y = cam.y + (s.levelLook ?? -100);
    }
    if (s.inCloud !== undefined) {
      // samolot tyle szerokości kłębu od jego środka (w poziomie, na osi patrzenia), kamera `away` metrów za nim
      const puffs = gfx.scene.getObjectByName('clouds_far').userData.puffs;
      const lone = puffs.filter((p) => Math.hypot(p.position.x, p.position.z) > 6500).sort((a, b) => b.position.y - a.position.y)[0];
      const dir = new V(0.8, 0, 0.6);
      plane.copy(lone.position).addScaledVector(dir, s.inCloud * lone.sizeM);
      cam = plane.clone().addScaledVector(dir, -(s.away ?? 300));
      look = plane.clone();
    }
    // wiatr przesuwa chmury tylko w przód, a całe pole wraca na swoje miejsce co 22 000 s
    const { userData: field } = gfx.scene.getObjectByName('clouds_far');
    const wantedS = s.blowS ?? 0;
    for (let left = (wantedS - (field.blownS ?? 0) + 22_000) % 22_000; left > 0; left -= 100) field.blow(Math.min(left, 100));
    field.blownS = wantedS;
    if (s.inShade) {
      const { SUN_DIR } = await import('/src/island-light.ts');
      const puffs = gfx.scene.getObjectByName('clouds_far').userData.puffs;
      const shade = (p) => p.position.clone().addScaledVector(SUN_DIR, -(p.position.y - 180) / SUN_DIR.y);
      const from = new V(...s.plane);
      const low = puffs.filter((p) => p.position.y < 1000 && shade(p).setY(0).length() > 4800);
      plane.copy(shade(low.sort((a, b) => shade(a).distanceTo(from) - shade(b).distanceTo(from))[0]));
      cam = rot(s.cam);
      look = rot(s.look);
    }
    if (s.behindCloud) {
      // kamera tyle metrów od kłębu, że zasłania on słońce; bierze największy z tych, które wiszą nad otwartym morzem
      const { SUN_DIR } = await import('/src/island-light.ts');
      const puffs = gfx.scene.getObjectByName('clouds_far').userData.puffs.map((p) => ({ at: p.position, size: p.sizeM }));
      const lone = puffs.filter((p) => Math.hypot(p.at.x, p.at.z) > 7000).sort((a, b) => b.size - a.size)[0];
      cam = lone.at.clone().addScaledVector(SUN_DIR, -s.behindCloud);
      cam.y = Math.max(cam.y, 60);
      look = lone.at.clone();
      look.y -= 0.25 * s.behindCloud;
    }
    if (s.boulder) {
      const { SUN_DIR } = await import('/src/island-light.ts');
      const b = gfx.scene.getObjectByName('forest_impostor').userData.boulder;
      look = new V(b.x, b.y + 1, b.z);
      const [dist, up] = s.boulder;
      cam = look.clone().add(new V(SUN_DIR.x - 0.5 * SUN_DIR.z, 0, SUN_DIR.z + 0.5 * SUN_DIR.x).normalize().multiplyScalar(dist));
      cam.y = gfx.groundHeightM(cam.x, cam.z) + up;
    }
    if (s.forest) {
      // środek gęstego zagajnika; z pozycji od strony morza (na zewnątrz wyspy)
      const g = gfx.grove();
      look = new V(g.x, gfx.groundHeightM(g.x, g.z) + 12, g.z);
      const out = new V(look.x, 0, look.z).normalize();
      const [dist, up] = s.forest;
      cam = look.clone().addScaledVector(out, dist);
      cam.y = Math.max(gfx.groundHeightM(cam.x, cam.z) + up, look.y + up * 0.5);
      if (s.sunny) {
        // pod drzewami, prosto pod słońce
        const { SUN_DIR } = await import('/src/island-light.ts');
        cam = look.clone().addScaledVector(SUN_DIR, -s.sunny);
        cam.y = Math.max(cam.y, gfx.groundHeightM(cam.x, cam.z) + 3);
      }
    }
    gfx.scene.traverse((o) => {
      if (o.isSprite || o.name.startsWith('clouds')) o.visible = !s.horizon; // chmury zasłoniłyby linię horyzontu
    });
    // obrót kamery [°/s] wokół osi x, y, z: na zmianę w przód i w tył o pół klatki, więc obraz stoi, a smuga jest jak w ruchu
    let spinMs = performance.now();
    let spinSide = 1;
    gfx.spinStep = (spin) => {
      const now = performance.now();
      const half = (Math.PI / 180) * ((now - spinMs) / 1000) * 0.5 * (spinSide = -spinSide);
      spinMs = now;
      const Q = gfx.camera.quaternion.constructor;
      const [x, y, z] = spin.map((v) => v * half * 0.5);
      return new Q(x, y, z, 1).normalize();
    };
    gfx.direct(() => {
      const mesh = gfx.localMesh();
      if (mesh) {
        mesh.position.copy(plane);
        mesh.visible = !gun; // stoi w tym samym punkcie co działo
        mesh.quaternion.setFromAxisAngle(new V(0, 1, 0), yaw);
        mesh.rotateX(((s.pitchDeg ?? 0) * Math.PI) / 180);
        mesh.rotateZ(((s.bankDeg ?? 0) * Math.PI) / 180);
        model.setDamage(s.levels ?? null);
        model.setGear(s.gear ?? 0);
        const [aileron = 0, elevator = 0, rudder = 0, flaps = 0, slats = 0] = s.controls ?? [];
        model.setControls({ aileron, elevator, rudder, flaps, slats });
        if (s.formation) {
          const [gap, rise] = s.formation;
          gfx.models().filter((m) => m !== model).forEach((m, i) => {
            const [col, row] = [((i + 1) % 3) - 1, Math.floor((i + 1) / 3)];
            m.object.position.copy(rot([col * gap * 0.8, row * rise - (rise ? 4 : 0), row * gap]));
            m.object.quaternion.copy(mesh.quaternion);
            m.object.visible = true;
            m.setGear(s.gear);
          });
        }
        if (s.wreck) {
          const pose = gfx.wreckPose(plane, mesh.quaternion.clone());
          mesh.position.copy(pose.position);
          mesh.quaternion.copy(pose.quaternion);
        }
      }
      if (s.fire) gfx.aaVolley(s.aa[0], new V(...s.aa[1]).normalize()); // smugacze jak w grze: mają wychodzić z luf
      gfx.camera.position.copy(cam);
      gfx.camera.up.set(0, 1, 0);
      gfx.camera.lookAt(look);
      if (s.spin) gfx.camera.quaternion.multiply(gfx.spinStep(s.spin));
      gfx.camera.fov = s.fov ?? 60;
      gfx.camera.updateProjectionMatrix();
      gfx.camera.updateMatrixWorld();
    });
    const still = (n) => Array.from({ length: Math.round(n * 60) }, () => () => {});
    const { explosions, sprites, debris, marks, vapor, gunfire } = gfx.effects();
    if (s.effects) await debris.prepare(s.type);
    const zero = new V();
    // smuga w poprzek widoku, 45 m przed samolotem; nad nim ma `ageS` sekund
    const across = async (tier, ageS) => {
      const smoke = await import('/src/smoke.ts');
      const from = new smoke.SmokeEmitter();
      return Array.from({ length: Math.round(ageS * 60) + 60 }, (_, i) => () => from.update(sprites, tier ? smoke[tier] : smoke.livingSmokeTier(1, 2), rot([(i - 60) * 1.9, -2.5 * ageS ** 0.5, -45]), 1 / 60));
    };
    const scenes = {
      wybuch: async () => {
        const { SmokeEmitter, GROUND_FIRE_TIER, GROUND_FLAME_TIER } = await import('/src/smoke.ts');
        const [smoke, flame] = [new SmokeEmitter(), new SmokeEmitter()];
        const engine = rot([0, 0.6, 2]);
        const burn = () => {
          smoke.update(sprites, GROUND_FIRE_TIER, engine, 1 / 60);
          flame.update(sprites, GROUND_FLAME_TIER, engine, 1 / 60);
        };
        const start = () => {
          explosions.crash(plane, s.type, rot([0, -20, 60]).sub(plane));
          marks.put(-1, plane, gfx.localMesh().quaternion.clone().multiply(new gfx.camera.quaternion.constructor(s.steep ?? 0, 0, 0, 1).normalize()));
          burn();
        };
        return [start, ...Array.from({ length: Math.round(s.atS * 60) }, () => burn)];
      },
      // samolot leci dalej 115 m/s, więc wybuch i odłamki zostają za nim
      powietrze: () => [() => explosions.burst(plane, s.type, rot([0, 0, 0]).sub(plane)), ...still(s.atS)],
      plusk: () => [() => explosions.splash(plane.clone().setY(0)), ...still(s.atS)],
      seria: () => [
        () => {
          for (let i = 0; i < 8; i++) explosions.crash(rot([(i % 4) * 26 - 39, (i >> 2) * 14 - 4, 45 + i * 9]), s.type);
        },
        ...still(s.atS),
      ],
      dym: async () => {
        const { SmokeEmitter, WRECK_TIER, FIRE_TIER, zoneSmokeTier } = await import('/src/smoke.ts');
        const from = [new SmokeEmitter(), new SmokeEmitter(), new SmokeEmitter()];
        return Array.from({ length: 400 }, (_, i) => () => {
          const back = -(399 - i) * 1.9; // 114 m/s
          from[0].update(sprites, WRECK_TIER, rot([0, 0.1, back + 2.1]), 1 / 60);
          from[1].update(sprites, FIRE_TIER, rot([0, 0.1, back + 2.1]), 1 / 60);
          from[2].update(sprites, zoneSmokeTier(2), rot([4.6, -0.1, back - 0.2]), 1 / 60);
        });
      },
      szary: async () => {
        const { SmokeEmitter, livingSmokeTier } = await import('/src/smoke.ts');
        const from = new SmokeEmitter();
        return Array.from({ length: 240 }, (_, i) => () => from.update(sprites, livingSmokeTier(1, 2), rot([0, 0, -3 - (239 - i) * 1.9]), 1 / 60));
      },
      zaslona: () => across('WRECK_TIER', 2.6),
      zaslonaszara: () => across(null, 0.8),
      zaslonaogien: () => [() => explosions.burst(rot([0, 0, -45]), s.type, zero), ...still(s.atS)],
      ogien: () => {
        const [seconds, planes] = s.burst;
        const frames = Math.round(seconds * 60);
        const turn = gfx.localMesh().quaternion.clone();
        const velocity = new V(0, 0, 115).applyQuaternion(turn);
        const interval = { spitfire: [60 / 1150, 9], bf109: [60 / 1200, 60 / 520], zero: [60 / 700, 60 / 520] }[s.type];
        const shooters = Array.from({ length: planes }, (_, k) => {
          const object = new gfx.scene.constructor(); // sam punkt i obrót; `Object3D` nie jest dostępny z tego miejsca
          object.quaternion.copy(turn);
          return { object, velocity, at: k ? rot([(k % 4) * 30 - 45, (k >> 2) * 16 - 6, 50 + k * 12]) : plane, wait: [0, 0] };
        });
        // klatkę przed końcem strzelają wszystkie lufy, żeby kadr trafił w błysk
        return Array.from({ length: frames }, (_, i) => () => {
          shooters.forEach((from, id) => {
            from.object.position.copy(from.at).addScaledVector(velocity, (i + 1 - frames) / 60);
            const shots = from.wait.map((left, g) => {
              from.wait[g] = left - 1 / 60;
              if (i === frames - 2) from.wait[g] = 0;
              if (from.wait[g] > 0 || i === frames - 1) return 0;
              from.wait[g] += interval[g];
              return g ? (s.type === 'spitfire' ? 0 : 2) : s.type === 'spitfire' ? 8 : 2;
            });
            if (shots[0] + shots[1]) gunfire.volley(id + 100, s.type, from, i * 31 + id, shots, gfx.camera.position);
          });
        });
      },
      // dwa trafienia karabinowe w kadłub i ogon, jedno 20 mm w skrzydło; strzelec z tyłu
      trafienie: () => {
        const victim = { object: gfx.localMesh(), velocity: zero };
        const behind = rot([0, 5, -200]);
        return [
          () => {
            gunfire.hit(99, victim, s.type, 5, false, behind);
            gunfire.hit(99, victim, s.type, 1, false, behind);
            gunfire.hit(99, victim, s.type, 3, true, behind);
          },
          ...still(s.atS),
        ];
      },
      // ostatnie 1,5 s toczenia; przyziemienie `after` sekund przed końcem
      toczenie: () => {
        const [speed, after] = s.roll;
        const velocity = rot([0, 0, speed]).sub(plane);
        const wheels = model.wheels;
        const n = 90;
        const from = { wheels, object: gfx.localMesh().clone(false) };
        from.object.quaternion.copy(gfx.localMesh().quaternion);
        landing.rollMs = speed;
        return Array.from({ length: n }, (_, i) => () => {
          const left = (n - 1 - i) / 60;
          from.object.position.copy(plane).addScaledVector(velocity, -left);
          if (after && left > after) return;
          landing.touchdown = after && left + 1 / 60 > after ? 0.8 : 0;
          landing.emit(sprites, from, velocity, 1 / 60, 1);
        });
      },
      skrzydlo: async () => {
        const { SmokeEmitter, zoneSmokeTier } = await import('/src/smoke.ts');
        const e = new SmokeEmitter();
        return Array.from({ length: 120 }, (_, i) => () => e.update(sprites, zoneSmokeTier(2), rot([3, 3.5, (i - 119) * 1.9]), 1 / 60));
      },
      para: () =>
        Array.from({ length: 80 }, (_, i) => () => {
          const a = (79 - i) * 0.0075; // łuk o promieniu 250 m, przechył 60°
          const c = [Math.cos((s.bankDeg * Math.PI) / 180), Math.sin((s.bankDeg * Math.PI) / 180)];
          for (const side of ['L', 'R']) {
            const { x, y, z } = model.wingTips[side];
            const r = 250 + x * c[0] - y * c[1];
            vapor.track(side, rot([r * Math.cos(a) - 250, x * c[1] + y * c[0], z - r * Math.sin(a)]), 1, 1 / 60);
          }
        }),
    };
    await new Promise((r) => setTimeout(r, 60)); // kamera ujęcia już stoi: od niej zależy sortowanie i wstęgi
    const steps = s.effects ? await scenes[s.effects]() : null;
    // stałe ziarno: ten sam układ kłębów w każdym przebiegu
    const { random } = Math;
    let seed = 12345;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    try {
      gfx.stageEffects(steps);
    } finally {
      Math.random = random;
    }
  }, shot, GROUND);
  await sleep(300);
}

/** Średnie kolory pasów tuż nad i tuż pod linią horyzontu (0–255). */
function measureHorizon(page) {
  return page.evaluate(() => {
    const { gfx } = window.__acDebug;
    gfx.pipeline.render(gfx.scene, gfx.camera); // odczyt ekranu zaraz po klatce, bo przeglądarka go potem czyści
    const gl = gfx.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const d = gfx.camera.getWorldDirection(gfx.camera.position.clone());
    // linia pozioma w nieskończoności: kąt patrzenia w dół → przesunięcie w pikselach
    const pitch = Math.asin(d.y);
    const y0 = Math.round(h / 2 - (Math.tan(pitch) / Math.tan(Math.PI / 6)) * (h / 2));
    const px = new Uint8Array(w * 4);
    const band = (y) => {
      gl.readPixels(0, y, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const mean = [0, 0, 0];
      for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) mean[c] += px[i * 4 + c] / w;
      return mean.map((v) => Math.round(v));
    };
    return { niebo: band(y0 + 3), morze: band(y0 - 30) };
  });
}

/**
 * Rozpoznawalność samolotu: piksele, które zmienia jego zniknięcie, i ich średnia różnica barwy i samej jasności względem tła (0–255).
 * `suma` = pole razy różnica, czyli to, co oko widzi z daleka.
 */
function measureContrast(page, inCloud = false) {
  return page.evaluate((keepClouds) => {
    const { gfx } = window.__acDebug;
    const { scene, camera, renderer, pipeline } = gfx;
    const mesh = gfx.localMesh();
    const others = gfx.models().map((m) => m.object).filter((o) => o !== mesh && o.visible);
    const clouds = [];
    scene.traverse((o) => {
      if (!keepClouds && o.name.startsWith('clouds') && o.visible) clouds.push(o);
    });
    for (const o of [...others, ...clouds]) o.visible = false;
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const grab = () => {
      // chmury z brył uśredniają kolejne klatki
      for (let i = keepClouds ? 40 : 1; i > 0; i--) pipeline.render(scene, camera);
      const b = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const withPlane = grab();
    mesh.visible = false;
    const bare = grab();
    for (const o of [mesh, ...others, ...clouds]) o.visible = true;
    let px = 0;
    let diff = 0;
    let light = 0;
    for (let i = 0; i < bare.length; i += 4) {
      const [r, g, b] = [0, 1, 2].map((c) => withPlane[i + c] - bare[i + c]);
      const d = Math.hypot(r, g, b) / Math.sqrt(3);
      if (d < 3) continue;
      px++;
      diff += d;
      light += Math.abs(0.21 * r + 0.72 * g + 0.07 * b);
    }
    return { piksele: px, roznica: Number((diff / Math.max(px, 1)).toFixed(1)), jasnosc: Number((light / Math.max(px, 1)).toFixed(1)), suma: Math.round(diff) };
  }, inCloud);
}

/**
 * Stery w prawdziwym locie. `wlasne` = wychylenie po 0,5 s trzymania klawisza (lotki, wysokość, kierunek −1..1, sloty 0..1), `boty` = największe
 * wychylenia i `drganie` = średnia zmiana steru w klatce, gdy ruch zmienia kierunek co klatkę (0 = gładko).
 */
async function measureControls(page, plane) {
  await page.evaluate(() => {
    const { gfx } = window.__acDebug;
    gfx.direct(null);
    window.__controls = [];
    const sample = () => {
      window.__controls.push(gfx.controls());
      window.requestAnimationFrame(sample);
    };
    sample();
  });
  const wlasne = {};
  for (const [key, step] of Object.entries({ D: { rollRight: 1 }, A: { rollRight: -1 }, S: { pitchUp: 1 }, W: { pitchUp: -1 }, E: { yawRight: 1 }, Q: { yawRight: -1 } })) {
    await page.evaluate((s) => window.__acDebug.overrideInput({ steps: [{ tS: 0, throttle: 0.8, ...s }], durationS: 0.7 }), step);
    await sleep(500);
    const now = await page.evaluate(() => window.__acDebug.gfx.controls().find((c) => c.own).now);
    wlasne[key] = [now.aileron, now.elevator, now.rudder, now.slats].map((v) => Number(v.toFixed(2)));
    if (!args['no-images']) await screenshot(page, `lot-${key}-${plane}.jpg`);
    await sleep(900); // stery wracają, instruktor wyrównuje
  }
  // pętla bez gazu: samolot zwalnia do granicy nośności, więc sloty Bf 109 muszą się wysunąć
  await page.evaluate(() => window.__acDebug.overrideInput({ steps: [{ tS: 0, throttle: 0, pitchUp: 1 }], durationS: 6 }));
  wlasne.slotyWPetli = 0;
  for (let i = 0; i < 24; i++) {
    await sleep(250);
    const slats = await page.evaluate(() => window.__acDebug.gfx.controls().find((c) => c.own)?.now.slats ?? 0);
    if (slats > 0.9 && wlasne.slotyWPetli <= 0.9 && !args['no-images']) await screenshot(page, `lot-sloty-${plane}.jpg`);
    wlasne.slotyWPetli = Math.max(wlasne.slotyWPetli, Number(slats.toFixed(2)));
  }
  await sleep(4000);
  const boty = await page.evaluate(() => {
    const out = {};
    for (const k of ['aileron', 'elevator', 'rudder', 'slats']) {
      const rows = window.__controls.map((f) => f.filter((c) => !c.own).map((c) => c.now[k]));
      let [most, shake, n] = [0, 0, 0];
      for (let i = 0; i < rows.length; i++)
        rows[i].forEach((v, b) => {
          most = Math.max(most, Math.abs(v));
          const [p, q] = [rows[i - 1]?.[b], rows[i - 2]?.[b]];
          if (p === undefined || q === undefined) return;
          n++;
          if ((v - p) * (p - q) < 0) shake += Math.min(Math.abs(v - p), Math.abs(p - q));
        });
      out[k] = { najwiecej: Number(most.toFixed(2)), drganie: Number((shake / Math.max(n, 1)).toFixed(4)) };
    }
    return out;
  });
  return { wlasne, boty };
}

/** Liczniki całej klatki. Three zeruje je w każdym przebiegu i PO mapie cienia, więc zerujemy sami raz przed klatką. */
const counters = (page) =>
  page.evaluate(() => {
    const { renderer, pipeline, scene, camera } = window.__acDebug.gfx;
    renderer.info.autoReset = false;
    renderer.info.reset();
    pipeline.render(scene, camera);
    renderer.info.autoReset = true;
    const { triangles, calls } = renderer.info.render;
    return { trojkaty: triangles, drawCalle: calls, pamiecMB: window.__gpuMemoryMB() };
  });

/**
 * Czas klatki [ms]: paczki po 8 renderów, każda domknięta odczytem piksela (GPU musi skończyć). Pojedynczy render
 * z odczytem zaokrąglał się w górę do odświeżania monitora (6,25 ms przy 160 Hz). Bez zdejmowania vsync —
 * zalana kolejka słabej karty zawieszała resztę skryptu. Kolejne wartości: cała klatka, sama obróbka obrazu, bez efektów (dym, wybuchy,
 * odłamki, para), bez obiektów naziemnych, bez trawy, bez drzew, bez drzew i chmur.
 */
const measureMs = (page, shot) =>
  page.evaluate((s) => {
    const { gfx } = window.__acDebug;
    const gl = gfx.renderer.getContext();
    const px = new Uint8Array(4);
    const trees = [];
    gfx.scene.traverse((o) => {
      if (o.name.startsWith('forest_') && o.visible) trees.push(o);
    });
    const still = gfx.camera.quaternion.clone();
    const frame = () => {
      if (s.spin) gfx.camera.quaternion.copy(still).multiply(gfx.spinStep(s.spin)); // bez obrotu rozmycie ruchu nic nie kosztuje
      gfx.camera.updateMatrixWorld();
      gfx.pipeline.render(gfx.scene, gfx.camera);
    };
    const median = (step = frame) => {
      const t = [];
      for (let i = 0; i < 11; i++) {
        const t0 = performance.now();
        for (let k = 0; k < 8; k++) step();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        t.push((performance.now() - t0) / 8);
      }
      return Number(t.sort((x, y) => x - y)[5].toFixed(2));
    };
    median(); // rozgrzewka: karta wchodzi na pełne taktowanie
    const all = median();
    const post = median(() => gfx.pipeline.finish(gfx.camera));
    const waves = median(gfx.recomputeWaves); // wszystkie skale fal naraz; gra liczy w klatce najwyżej dwie z trzech
    const mirror = median(gfx.redrawReflections); // jedna ściana odbić; gra rysuje jedną w klatce
    const sea = gfx.scene.getObjectByName('ocean');
    sea.visible = false;
    const noSea = median();
    sea.visible = true;
    const effects = [];
    gfx.scene.traverse((o) => {
      if (/^(effects|effect_sprites|debris|ground_mark|wing_vapor)$/.test(o.name) && o.visible) effects.push(o);
    });
    for (const o of effects) o.visible = false;
    const noEffects = effects.length ? median() : all;
    for (const o of effects) o.visible = true;
    const ground = gfx.scene.children.filter((o) => /^(ground_objects|emplacement)$/.test(o.name));
    for (const o of ground) o.visible = false;
    const noGround = median();
    for (const o of ground) o.visible = true;
    const grass = [];
    gfx.scene.traverse((o) => {
      if (o.name.startsWith('undergrowth_') && o.visible) grass.push(o);
    });
    for (const o of grass) o.visible = false;
    const noGrass = grass.length ? median() : all;
    for (const o of grass) o.visible = true;
    for (const o of trees) o.visible = false;
    const noForest = median();
    const clouds = [];
    gfx.scene.traverse((o) => {
      if ((o.isSprite || o.name.startsWith('clouds')) && o.visible) clouds.push(o);
    });
    for (const o of clouds) o.visible = false;
    const noClouds = median();
    for (const o of [...trees, ...clouds]) o.visible = true;
    const parts = {};
    if (s.formation) {
      const models = gfx.models();
      const shadows = models.map((m) => m.object.getObjectByName('ground_shadow')).filter((o) => o?.visible);
      const [a, b] = [median(), []];
      for (const o of shadows) o.visible = false;
      const noShadow = median();
      for (const m of models) m.setGear(0);
      b.push(median());
      for (const m of models) m.setGear(1);
      const gearAgain = median();
      for (const o of shadows) o.visible = true;
      Object.assign(parts, { samoloty: models.length, msCalosc: a, msBezCienia: noShadow, msBezPodwozia: b[0], msZPodwoziem: gearAgain });
    }
    return { ...parts, ms: all, msObrobka: post, msFale: waves, msOdbicia: mirror, msBezMorza: noSea, msBezEfektow: noEffects, msBezObiektow: noGround, msBezTrawy: noGrass, msBezLasu: noForest, msBezLasuIChmur: noClouds };
  }, shot);

/**
 * Migotanie brzegu: ląd na czerwono, woda na niebiesko (głębia i polygonOffset jak w grze), kamera leci
 * krokami 1 m. Piksel, który w trzech kolejnych klatkach zmienia się tam i z powrotem, migocze.
 */
const measureShore = (page) =>
  page.evaluate(async () => {
    const { gfx } = window.__acDebug;
    const url = performance
      .getEntriesByType('resource')
      .find((e) => /deps\/three\.js/.test(e.name)).name;
    const { MeshBasicMaterial, Vector3 } = await import(url);
    const { scene, camera, renderer, pipeline } = gfx;
    const flat = (color, like) =>
      new MeshBasicMaterial({
        color,
        fog: false,
        toneMapped: false,
        polygonOffset: like.polygonOffset,
        polygonOffsetFactor: like.polygonOffsetFactor,
        polygonOffsetUnits: like.polygonOffsetUnits,
      });
    const swapped = [];
    const hidden = [];
    for (const o of scene.children) {
      const land = o.name === 'island';
      if (land || o.name === 'ocean') {
        for (const part of land ? o.children : [o]) {
          swapped.push([part, part.material]);
          part.material = flat(land ? 0xff0000 : 0x0000ff, part.material);
        }
      } else if (o.visible) {
        hidden.push(o);
        o.visible = false;
      }
    }
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const buf = new Uint8Array(w * h * 4);
    const result = {};
    for (const distM of [4000, 6000, 9000]) {
      let flicker = 0;
      let a = null;
      let b = null;
      for (let step = 0; step < 14; step++) {
        camera.position.set(-distM + step, 300, -distM * 0.5);
        camera.lookAt(new Vector3(0, 0, 0));
        camera.updateMatrixWorld();
        pipeline.render(scene, camera);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const c = new Uint8Array(w * h);
        for (let i = 0; i < c.length; i++) c[i] = buf[i * 4] > buf[i * 4 + 2] ? 1 : 0;
        if (a && b)
          for (let i = 0; i < c.length; i++) if (a[i] === c[i] && a[i] !== b[i]) flicker++;
        a = b;
        b = c;
      }
      result[`${distM} m`] = Math.round(flicker / 12);
    }
    for (const [o, m] of swapped) o.material = m;
    for (const o of hidden) o.visible = true;
    return result;
  });

/**
 * Migotanie całego kadru: kamera obraca się po 0,3 px, a piksel, który w trzech kolejnych klatkach skacze tam i z powrotem
 * o ≥ 10/255, migocze. Bez morza, chmur i samolotów, które ruszają się same.
 */
const measureShimmer = (page) =>
  page.evaluate(() => {
    const { gfx } = window.__acDebug;
    const { scene, camera, renderer, pipeline } = gfx;
    const moving = [gfx.scene.getObjectByName('ocean'), ...gfx.models().map((m) => m.object)];
    scene.traverse((o) => {
      if (o.name.startsWith('clouds')) moving.push(o);
    });
    const hidden = moving.filter((o) => o?.visible);
    for (const o of hidden) o.visible = false;
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const still = camera.quaternion.clone();
    const Q = still.constructor;
    const stepRad = (0.3 * camera.fov * Math.PI) / 180 / h;
    const buf = new Uint8Array(w * h * 4);
    let [a, b, flicker, count] = [null, null, 0, 0];
    for (let step = 0; step < 14; step++) {
      camera.quaternion.copy(still).multiply(new Q(0.35 * step * stepRad, 0.5 * step * stepRad, 0, 1).normalize());
      camera.updateMatrixWorld();
      pipeline.render(scene, camera);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const c = new Float32Array(w * h);
      for (let i = 0; i < c.length; i++) c[i] = 0.3 * buf[i * 4] + 0.6 * buf[i * 4 + 1] + 0.1 * buf[i * 4 + 2];
      if (a && b)
        for (let i = 0; i < c.length; i++) {
          const [u, v] = [b[i] - a[i], b[i] - c[i]];
          count++;
          if (Math.min(Math.abs(u), Math.abs(v)) >= 10 && u * v > 0) flicker++;
        }
      a = b;
      b = c;
    }
    camera.quaternion.copy(still);
    for (const o of hidden) o.visible = true;
    return Number(((1000 * flicker) / count).toFixed(2));
  });

/**
 * Przelot przez kadr ujęcia: 400 km/h na stałej wysokości nad gruntem, 60 klatek na sekundę. Każda klatka porównana z tym samym kadrem,
 * w którym trawę dobrano od zera: różnice to kępy, które wyskoczyły lub znikły przez samo dobieranie. Do tego czas dobierania.
 */
const measureFlight = (page) =>
  page.evaluate(() => {
    const { gfx } = window.__acDebug;
    const { scene, camera, renderer, pipeline } = gfx;
    const grass = scene.getObjectByName('undergrowth_grass_0').userData;
    const clouds = [];
    scene.traverse((o) => {
      if (o.name.startsWith('clouds') && o.visible) clouds.push(o); // uśredniają klatki
    });
    for (const o of clouds) o.visible = false;
    const { motionBlur } = pipeline;
    pipeline.motionBlur = false;
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const grab = () => {
      pipeline.render(scene, camera);
      const b = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const still = camera.position.clone();
    const agl = still.y - gfx.groundHeightM(still.x, still.z);
    const ahead = camera.getWorldDirection(still.clone()).setY(0).normalize();
    const px = new Uint8Array(4);
    let [worst, slowest, sum] = [0, 0, 0];
    const frames = 60;
    for (let i = 0; i < frames; i++) {
      camera.position.addScaledVector(ahead, 111 / 60);
      camera.position.y = gfx.groundHeightM(camera.position.x, camera.position.z) + agl;
      camera.updateMatrixWorld();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now();
      grass.update(camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ms = performance.now() - t0;
      sum += ms;
      slowest = Math.max(slowest, ms);
      const flown = grab();
      grass.groundChanged();
      grass.update(camera);
      const fresh = grab();
      let jumped = 0;
      for (let k = 0; k < flown.length; k += 4) if (Math.abs(flown[k + 1] - fresh[k + 1]) >= 6) jumped++;
      worst = Math.max(worst, jumped);
    }
    camera.position.copy(still);
    for (const o of clouds) o.visible = true;
    pipeline.motionBlur = motionBlur;
    return { najwiecejPikseli: worst, msDobierania: Number((sum / frames).toFixed(3)), msNajdluzsze: Number(slowest.toFixed(2)) };
  });

/**
 * Czy odbicia mają dobrze ustawione ściany: ten sam widok z samolotu w sześć stron, raz prawdziwy (bez samolotów i lasu, którego w odbiciach nie ma),
 * raz z samej kostki. Średnia różnica barwy [0–255], a w nawiasie ta sama różnica dla kostki obróconej o 90°.
 */
const measureReflections = (page) =>
  page.evaluate(() => {
    const { gfx } = window.__acDebug;
    const { scene, camera, renderer, pipeline } = gfx;
    let cube = null;
    gfx.localMesh().traverse((o) => (cube ??= renderer.properties.get(o.material ?? {}).uniforms?.uSurroundings?.value));
    for (let i = 0; i < 40; i++) gfx.redrawReflections();
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const grab = () => {
      camera.updateMatrixWorld();
      pipeline.render(scene, camera);
      const b = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const still = { p: camera.position.clone(), q: camera.quaternion.clone() };
    camera.position.copy(gfx.localMesh().position);
    const world = scene.children.filter((o) => ['island', 'ocean'].includes(o.name) || o.renderOrder === 3 || o.isLight);
    const hidden = scene.children.filter((o) => o.visible && !world.includes(o));
    for (const o of hidden) o.visible = false;
    const V = still.p.constructor;
    const out = {};
    for (const [name, dir] of Object.entries({ px: [1, -0.1, 0.2], nx: [-1, -0.1, 0.2], pz: [0.2, -0.1, 1], nz: [0.2, -0.1, -1], dol: [0.3, -1, 0.2], gora: [0.3, 1, 0.2] })) {
      camera.lookAt(new V(...dir).add(camera.position));
      const real = grab();
      for (const o of world) o.visible = false;
      scene.background = cube;
      const diff = [0, Math.PI / 2].map((turn) => {
        scene.backgroundRotation.set(0, turn, 0);
        const seen = grab();
        let sum = 0;
        for (let i = 0; i < real.length; i += 4) sum += Math.abs(real[i] - seen[i]) + Math.abs(real[i + 1] - seen[i + 1]) + Math.abs(real[i + 2] - seen[i + 2]);
        return Number((sum / (0.75 * real.length)).toFixed(1));
      });
      scene.background = null;
      scene.backgroundRotation.set(0, 0, 0);
      for (const o of world) o.visible = true;
      out[name] = `${diff[0]} (${diff[1]})`;
    }
    for (const o of hidden) o.visible = true;
    camera.position.copy(still.p);
    camera.quaternion.copy(still.q);
    return out;
  });

/** Średnia barwa (0–255) pikseli zmienionych przez trawę, z nią i bez niej: różnica jasności zdradzałaby, gdzie trawa się kończy. */
const measureGrass = (page) =>
  page.evaluate(() => {
    const { scene, camera, renderer, pipeline } = window.__acDebug.gfx;
    const grass = [];
    scene.traverse((o) => {
      if (o.name.startsWith('undergrowth_') && o.visible) grass.push(o);
    });
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const grab = (shown) => {
      for (const o of grass) o.visible = shown;
      const b = new Uint8Array(w * h * 4);
      for (let i = 0; i < 30; i++) pipeline.render(scene, camera); // chmury uśredniają klatki
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const [bare, grown] = [grab(false), grab(true)];
    const sum = [0, 0, 0, 0, 0, 0];
    let n = 0;
    for (let i = 0; i < bare.length; i += 4) {
      if (Math.max(Math.abs(bare[i] - grown[i]), Math.abs(bare[i + 1] - grown[i + 1])) < 4) continue;
      n++;
      for (let c = 0; c < 3; c++) {
        sum[c] += grown[i + c];
        sum[c + 3] += bare[i + c];
      }
    }
    const mean = sum.map((v) => Math.round(v / Math.max(n, 1)));
    return { krycie: Number((n / (w * h)).toFixed(3)), zTrawa: mean.slice(0, 3), bezTrawy: mean.slice(3) };
  });

/**
 * Smugi po uśrednianiu klatek: obraz po 30 klatkach szybkiego ruchu porównany z tym samym kadrem po 60 klatkach bezruchu.
 * Beczka i zakręt po 2° na klatkę, lot do przodu 3 m na klatkę, samolot przelatujący w poprzek kadru i skok kamery w jednej klatce.
 */
const measureGhosts = (page) =>
  page.evaluate(() => {
    const { gfx } = window.__acDebug;
    const { scene, camera, renderer, pipeline } = gfx;
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const still = { p: camera.position.clone(), q: camera.quaternion.clone() };
    const Q = still.q.constructor;
    const mesh = gfx.localMesh();
    const parked = mesh.position.clone();
    const { motionBlur } = pipeline;
    pipeline.motionBlur = false;
    const draw = () => {
      camera.updateMatrixWorld();
      pipeline.render(scene, camera);
    };
    const grab = () => {
      const b = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const rad = Math.PI / 180;
    // `left` = ile klatek zostało do kadru, w którym porównujemy
    const moves = {
      bezruch: () => {},
      beczka: (left) => camera.quaternion.copy(still.q).multiply(new Q(0, 0, Math.sin(left * rad), Math.cos(left * rad))),
      zakret: (left) => camera.quaternion.copy(still.q).multiply(new Q(0, Math.sin(left * rad), 0, Math.cos(left * rad))),
      lot: (left) => camera.position.copy(still.p).addScaledVector(camera.getWorldDirection(still.p.clone()), -3 * left),
      samolot: (left) => {
        const side = camera.position.clone().set(1, 0, 0).applyQuaternion(still.q);
        mesh.position.copy(still.p).addScaledVector(camera.getWorldDirection(still.p.clone()), 30).addScaledVector(side, 12 - 0.8 * left);
      },
      skok: (left) => camera.position.copy(still.p).setX(still.p.x + (left ? 900 : 0)),
    };
    const result = {};
    for (const [name, move] of Object.entries(moves)) {
      for (let left = 30; left >= 0; left--) {
        move(left);
        draw();
      }
      const moving = grab();
      for (let i = 0; i < 60; i++) draw();
      const calm = grab();
      let bad = 0;
      let worst = 0;
      for (let i = 0; i < calm.length; i += 4) {
        const d = Math.max(Math.abs(calm[i] - moving[i]), Math.abs(calm[i + 1] - moving[i + 1]), Math.abs(calm[i + 2] - moving[i + 2]));
        if (d >= 12) bad++;
        worst = Math.max(worst, d);
      }
      result[name] = [Number(((1000 * bad) / (w * h)).toFixed(2)), worst];
      camera.position.copy(still.p);
      camera.quaternion.copy(still.q);
      mesh.position.copy(parked);
    }
    pipeline.motionBlur = motionBlur;
    return result;
  });

/**
 * Migotanie drobnych linii na samolocie: kamera przesuwa się w poprzek po ok. 0,3 px, a piksel, który w trzech
 * kolejnych klatkach skacze tam i z powrotem o ≥ 10/255, migocze. Bez pasa 2 px przy krawędzi sylwetki,
 * bo ta zmienia się przy każdym ruchu. Wynik w ‰ pikseli samolotu; na końcu osobno drżenie w locie po prostej.
 */
const measureLines = (page) =>
  page.evaluate(async () => {
    const { gfx } = window.__acDebug;
    const { scene, camera, renderer, pipeline } = gfx;
    gfx.direct(null);
    const mesh = gfx.localMesh();
    const hidden = scene.children.filter((o) => o !== mesh && o.visible && !o.isLight);
    for (const o of hidden) o.visible = false;
    const fog = scene.fog;
    scene.fog = null;
    const V = camera.position.constructor;
    const at = mesh.position.clone(); // miejsce z ostatniego ujęcia: tam stoi też mapa cienia
    mesh.traverse((o) => {
      if (/^prop_(blades|disc)/.test(o.name)) o.visible = false; // śmigło i tak się kręci
    });
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const n = 360;
    const buf = new Uint8Array(n * n * 4);
    const result = {};
    for (const distM of [16, 100, 200, 300]) {
      let flicker = 0;
      let covered = 0;
      let a = null;
      let b = null;
      for (let step = 0; step < 16; step++) {
        const shift = step * 0.0004 * distM;
        camera.position.set(distM * 0.45 + shift, distM * 0.35, -distM * 0.82).add(at);
        camera.lookAt(new V(shift, 0, 0).add(at));
        camera.fov = 60;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        pipeline.render(scene, camera);
        gl.readPixels((w - n) >> 1, (h - n) >> 1, n, n, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const c = new Float32Array(n * n);
        for (let i = 0; i < c.length; i++)
          c[i] = 0.3 * buf[i * 4] + 0.6 * buf[i * 4 + 1] + 0.1 * buf[i * 4 + 2];
        const empty = c[0]; // róg wycinka = czyste tło
        if (a && b)
          for (let i = 2 * n; i < c.length - 2 * n; i++) {
            const inside = [-2 * n, -n, -2, -1, 0, 1, 2, n, 2 * n].every(
              (o) => Math.min(...[a, b, c].map((f) => Math.abs(f[i + o] - empty))) > 2,
            );
            if (!inside) continue;
            covered++;
            const u = b[i] - a[i];
            const v = b[i] - c[i];
            if (Math.min(Math.abs(u), Math.abs(v)) >= 10 && u * v > 0) flicker++;
          }
        a = b;
        b = c;
      }
      result[`${distM} m`] = Number(((1000 * flicker) / Math.max(covered, 1)).toFixed(1));
    }
    // lot po prostej: samolot, kamera i słońce z mapą cienia przesuwają się razem, więc obraz ma stać w miejscu
    const sun = scene.children.find((o) => o.isDirectionalLight);
    camera.position.set(-7, 6, -6.5).add(at);
    camera.lookAt(at);
    let prev = null;
    let moved = 0;
    for (let step = 0; step < 16; step++) {
      pipeline.render(scene, camera);
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (prev) for (let i = 1; i < px.length; i += 4) if (Math.abs(px[i] - prev[i]) >= 10) moved++;
      prev = px;
      const d = new V(1.37, 0.11, 1.91);
      for (const o of [mesh, camera, sun, sun.target]) o.position.add(d);
    }
    result['w locie [px/klatkę]'] = Math.round(moved / 15);
    for (const o of hidden) o.visible = true;
    scene.fog = fog;
    return result;
  });

/**
 * Przeskok poziomu drzew: ten sam zagajnik z odległości progu narysowany poziomem bliższym i dalszym. Wynik:
 * jasność i liczba pikseli drzew w obu wersjach (sam teren odejmujemy trzecim renderem). Zapisuje oba wycinki.
 */
async function measureTreeLod(page) {
  const result = {};
  const limits = await page.evaluate(() => window.__acDebug.gfx.scene.getObjectByName('forest_impostor').userData.limits);
  const names = ['bliski', 'sredni', 'daleki', 'obrazek'];
  for (const [i, distM] of limits.entries()) {
    if (distM <= 0) continue; // tego poziomu nie ma w bieżącym presecie
    const [near, far] = [names[i], names[i + 1]];
    await applyShot(page, { ...SHOTS.las, forest: [distM, distM * 0.3] });
    const rows = {};
    for (const lod of [near, far]) {
      rows[lod] = await page.evaluate(async (level) => {
        const { gfx } = window.__acDebug;
        gfx.scene.getObjectByName('forest_impostor').userData.setLimits(
          { bliski: [1e9, 1e9, 1e9], sredni: [0, 1e9, 1e9], daleki: [0, 0, 1e9], obrazek: [0, 0, 0] }[level],
        );
        await new Promise((r) => setTimeout(r, 400));
        const { scene, camera, renderer, pipeline } = gfx;
        const gl = renderer.getContext();
        const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const n = 400;
        const grab = () => {
          const b = new Uint8Array(n * n * 4);
          pipeline.render(scene, camera);
          gl.readPixels((w - n) >> 1, (h - n) >> 1, n, n, gl.RGBA, gl.UNSIGNED_BYTE, b);
          return b;
        };
        const withTrees = grab();
        const trees = [];
        scene.traverse((o) => {
          if (o.name.startsWith('forest_') && o.visible) trees.push(o);
        });
        for (const o of trees) o.visible = false;
        const bare = grab();
        for (const o of trees) o.visible = true;
        let px = 0;
        const sum = [0, 0, 0];
        for (let i = 0; i < bare.length; i += 4) {
          const diff = [0, 1, 2].map((c) => Math.abs(withTrees[i + c] - bare[i + c]));
          if (Math.max(...diff) < 6) continue;
          px++;
          for (let c = 0; c < 3; c++) sum[c] += withTrees[i + c];
        }
        return { piksele: px, barwa: sum.map((v) => Math.round(v / Math.max(px, 1))) };
      }, lod);
      if (!args['no-images']) await screenshot(page, `lod-${distM}m-${lod}.jpg`);
    }
    result[`${distM} m`] = rows;
  }
  await page.evaluate(() => window.__acDebug.gfx.scene.getObjectByName('forest_impostor').userData.setLimits(null));
  return result;
}

/**
 * Wczytywanie z pustą pamięcią podręczną: sekundy do menu z samolotem i do meczu, potem MB pobrane do chwili, gdy sieć ucichnie.
 * Serwer deweloperski podaje skrypty osobno i bez kompresji, więc liczą się tylko pliki z `assets/`.
 */
async function measureLoading(page, plane, bots) {
  await page.send('Network.enable');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(5000)' });
  await page.send('Network.clearBrowserCache');
  const t0 = Date.now();
  const seconds = () => Number(((Date.now() - t0) / 1000).toFixed(1));
  await openLobby(page);
  const menuS = seconds();
  await openRoom(page, plane, bots);
  const t1 = Date.now();
  await clickItem(page, 'primary');
  await until('mecz', () => page.evaluate(() => !!window.__acDebug.gfx.localMesh() && document.getElementById('loading').classList.contains('hidden')), 60_000);
  const matchS = Number(((Date.now() - t1) / 1000).toFixed(1));
  const files = () =>
    page.evaluate(() =>
      performance.getEntriesByType('resource').map((e) => [new window.URL(e.name).pathname, e.encodedBodySize, e.responseEnd]).filter(([path]) => /^\/(models|textures|audio|hud|fonts|draco|art)\//.test(path)));
  let known = -1;
  await until('cisza w sieci', async () => {
    const n = (await files()).length;
    const quiet = n === known;
    known = n;
    if (!quiet) await sleep(2000);
    return quiet;
  }, 90_000);
  const all = await files();
  const byKind = {};
  for (const [path, size] of new Map(all.map((f) => [f[0], f])).values()) byKind[path.split('/').slice(1, 3).join('/')] = (byKind[path.split('/').slice(1, 3).join('/')] ?? 0) + size;
  const mb = (v) => Number((v / 1e6).toFixed(1));
  return {
    doMenuS: menuS,
    doMeczuS: matchS,
    ostatniPlikS: Number((Math.max(...all.map((f) => f[2])) / 1000).toFixed(1)),
    pobraneMB: mb(Object.values(byKind).reduce((a, b) => a + b, 0)),
    wedlugRodzaju: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, mb(v)]).filter(([, v]) => v > 0)),
  };
}

const memoryNow = (page) =>
  page.evaluate(() => {
    const { memory, programs } = window.__acDebug.gfx.renderer.info;
    return { kartaMB: window.__gpuMemoryMB(), siatki: memory.geometries, tekstury: memory.textures, shadery: programs.length, stertaMB: Math.round(performance.memory.usedJSHeapSize / 2 ** 20) };
  });

/** Walka botów na żywo; gdy mecz się skończy, zaczyna się następny. */
async function measureLongMatch(page, plane, bots, minutes) {
  const rows = [];
  await openLobby(page);
  for (let minute = 0; minute <= minutes; minute++) {
    const over = await page.evaluate(() => !window.__acDebug.gfx.localMesh() || !!document.querySelector('.menu.show [data-item="toRoom"], .results.show'));
    if (over || minute % 5 === 0) {
      if (minute) {
        await page.evaluate(() => window.__acDebug.gfx.leave());
        await sleep(500);
      }
      await openRoom(page, plane, bots);
      await clickItem(page, 'primary');
      await until('mecz', () => page.evaluate(() => !!window.__acDebug.gfx.localMesh() && document.getElementById('loading').classList.contains('hidden')), 60_000);
      await sleep(5000);
    }
    await page.send('HeapProfiler.collectGarbage');
    rows.push(await memoryNow(page));
    console.log('minuta', minute, JSON.stringify(rows.at(-1)));
    if (minute < minutes) await sleep(60_000);
  }
  return rows;
}

/**
 * Długa gra w skrócie: w każdym obiegu powrót do menu, nowy mecz, przeloty nad całą wyspą, wybuchy, dym i zmiana poziomu grafiki.
 * Nic z tego nie może rosnąć z obiegu na obieg.
 */
async function measureMemory(page, plane, bots, rounds) {
  const rows = [];
  await openLobby(page);
  for (let i = 0; i < rounds; i++) {
    await openRoom(page, plane, bots);
    await clickItem(page, 'primary');
    await until('mecz', () => page.evaluate(() => !!window.__acDebug.gfx.localMesh() && document.getElementById('loading').classList.contains('hidden')), 60_000);
    for (const name of ['gestwina', 'laka', 'wybuchy8', 'walkadym', 'gestwinaultra', 'wchmurze']) {
      await applyShot(page, { ...SHOTS[name], type: plane });
      await sleep(200);
    }
    const level = await page.evaluate(() => localStorage.getItem('air-combat:quality') ?? 'high');
    for (const q of [level === 'low' ? 'high' : 'low', level]) {
      await page.evaluate((v) => window.__acDebug.gfx.setQuality(v), q);
      await sleep(1500);
    }
    await page.evaluate(() => {
      const { gfx } = window.__acDebug;
      gfx.direct(null);
      gfx.stageEffects(null);
    });
    // tekstury „ultra” dociągają się po zmianie poziomu
    let before = -1;
    await until('koniec wczytywania', async () => {
      const now = await page.evaluate(() => window.__gpuMemoryMB());
      const steady = now === before;
      before = now;
      if (!steady) await sleep(2000);
      return steady;
    }, 60_000);
    await page.send('HeapProfiler.collectGarbage');
    rows.push(await memoryNow(page));
    console.log('obieg', i + 1, JSON.stringify(rows.at(-1)));
    await page.evaluate(() => window.__acDebug.gfx.leave());
    await until('menu', () => page.evaluate(() => !!document.querySelector('.menu.show [data-item="multiplayer"]')));
  }
  return rows;
}

const gpuName = (page) =>
  page.evaluate(() => {
    const gl = window.__acDebug.gfx.renderer.getContext();
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
const bufferSize = (page) =>
  page.evaluate(() => {
    const c = window.__acDebug.gfx.renderer.domElement;
    return `${c.width}x${c.height}`;
  });

const outDir = resolve(args.out);
mkdirSync(outDir, { recursive: true });
const profileDir = mkdtempSync(join(tmpdir(), 'gfx-shots-'));
const game = await startGame();
let page;
try {
  page = await openPage(profileDir);
  const report = { opcje: args, gpu: null, wyniki: {} };
  if (args.rosliny) {
    await page.send('Page.navigate', { url: `http://localhost:${CLIENT_PORT}/flora.html` });
    await until('strona z roślinami', () => page.evaluate(() => !!window.__flora?.ready()), 20_000);
    for (const name of args.shots?.split(',') ?? (await page.evaluate(() => window.__flora.names))) {
      await page.evaluate((n) => {
        window.__flora.show(n);
        return new Promise((r) => setTimeout(r, 400)); // shadery nowego ujęcia, chmury z brył
      }, name);
      await screenshot(page, `${name}.jpg`);
    }
  }
  if (args.wybuchy) {
    await page.send('Page.navigate', { url: `http://localhost:${CLIENT_PORT}/blasts.html` });
    await until('strona z wybuchami', () => page.evaluate(() => !!window.__blasts?.ready()), 40_000);
    for (const name of args.shots?.split(',') ?? (await page.evaluate(() => window.__blasts.names))) {
      await page.evaluate((n) => {
        window.__blasts.show(n);
        return new Promise((r) => setTimeout(r, 400));
      }, name);
      if (!name.startsWith('film-')) {
        await screenshot(page, `${name}.jpg`);
        continue;
      }
      mkdirSync(join(outDir, name), { recursive: true });
      for (let i = 0; i < 125; i++) {
        await page.evaluate((t) => {
          window.__blasts.freeze(t);
          return new Promise((r) => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
        }, i / 25);
        await screenshot(page, join(name, `${String(i + 1).padStart(4, '0')}.jpg`));
      }
      await page.evaluate(() => window.__blasts.freeze(null));
    }
  }
  if (args.wczytywanie) {
    report.wczytywanie = await measureLoading(page, args.planes.split(',')[0], Number(args.bots));
    console.log('wczytywanie:', JSON.stringify(report.wczytywanie));
    const noisy = await page.evaluate(() => window.__acDebug.gfx.renderer.info.programs.map((p) => [p.name || p.type || p.cacheKey.slice(0, 40), p.cacheKey.match(/plane-[a-z]+/)?.[0], p.diagnostics?.programLog?.trim().slice(0, 80)]).filter((p) => p[2]));
    report.ostrzezeniaShaderow = noisy;
  }
  if (Number(args.pamiec)) report.pamiec = await measureMemory(page, args.planes.split(',')[0], Number(args.bots), Number(args.pamiec));
  if (Number(args.minuty)) report.dlugiMecz = await measureLongMatch(page, args.planes.split(',')[0], Number(args.bots), Number(args.minuty));
  const wanted = args.rosliny || args.wybuchy ? [] : args.shots?.split(',') ?? [...Object.keys(MENU_SHOTS), ...Object.keys(SHOTS)];
  const [menuNames, names] = [MENU_SHOTS, SHOTS].map((set) => wanted.filter((n) => n in set));
  const menuRows = {};
  if (menuNames.length) {
    await openLobby(page);
    await until('las', () => page.evaluate(forestPlanted), 60_000);
    await sleep(1000); // tekstury terenu i wody
    // najpierw ujęcia z ekranem: `hideUi` działa do końca strony
    menuNames.sort((a, b) => Number(!!MENU_SHOTS[b].ui) - Number(!!MENU_SHOTS[a].ui));
    let uiShown = true;
    for (const name of menuNames) {
      const shot = MENU_SHOTS[name];
      if (uiShown && !shot.ui) {
        await hideUi(page);
        uiShown = false;
      }
      for (const plane of args.planes.split(',')) {
        await applyMenuShot(page, plane, shot);
        const row = ((menuRows[plane] ??= {})[name] = await counters(page));
        if (args.ms) Object.assign(row, await measureMs(page, shot));
        if (!args['no-images']) await screenshot(page, `${name}-${plane}.jpg`);
        console.log(plane, name, JSON.stringify(row));
      }
    }
    report.menu = menuRows;
  }
  for (const plane of names.length || args.linie || args.stery || args.lod || args.brzeg ? args.planes.split(',') : []) {
    await startMatch(page, plane, Number(args.bots));
    const rows = (report.wyniki[plane] = {});
    // ujęcia krajobrazu nie zależą od typu samolotu — wystarczą z pierwszego
    const first = Object.keys(report.wyniki).length === 1;
    for (const name of names) {
      const shot = SHOTS[name];
      if (!first && (shot.world || shot.forest)) continue;
      await applyShot(page, { ...shot, type: plane });
      const row = (rows[name] = await counters(page));
      if (args.ms) Object.assign(row, await measureMs(page, shot));
      if (args.migotanie) row.migotaniePromile = await measureShimmer(page);
      if (args.przelot) row.przelot = await measureFlight(page);
      if (args.trawa) row.trawa = await measureGrass(page);
      if (args.odbicia) row.odbicia = await measureReflections(page);
      if (args.smugi) row.smugiPromile = await measureGhosts(page);
      if (shot.horizon) row.horyzont = await measureHorizon(page);
      if (shot.contrast) row.kontrast = await measureContrast(page, shot.inCloud !== undefined);
      if (!args['no-images']) {
        const file = shot.world || shot.forest ? name : `${name}-${plane}`;
        await screenshot(page, `${file}.jpg`);
        for (let i = 2; i <= Number(args.klatki); i++) {
          await sleep(Number(args.odstep));
          await screenshot(page, `${file}-${i}.jpg`);
        }
      }
      if (shot.aa) await page.evaluate((i) => window.__acDebug.gfx.emplacements[i].setDestroyed(false), shot.aa[0]);
      console.log(plane, name, JSON.stringify(row));
    }
    if (args.stery) {
      rows.stery = await measureControls(page, plane);
      console.log(plane, 'stery:', JSON.stringify(rows.stery));
    }
    if (args.linie) {
      rows.migotanieLiniiPromile = await measureLines(page);
      console.log(plane, 'migotanie linii [‰]:', JSON.stringify(rows.migotanieLiniiPromile));
    }
  }
  if (args.lod) {
    report.przeskokLodDrzew = await measureTreeLod(page);
    console.log('przeskok LOD drzew:', JSON.stringify(report.przeskokLodDrzew));
  }
  if (args.brzeg) {
    report.migotaniePikseliNaKlatke = await measureShore(page);
    console.log('migotanie brzegu [px/klatkę]:', JSON.stringify(report.migotaniePikseliNaKlatke));
  }
  if (!args.rosliny && !args.wybuchy) {
    report.gpu ??= await gpuName(page);
    report.buforPx ??= await bufferSize(page);
  }
  report.bledyKonsoli = page.errors;
  writeFileSync(
    join(outDir, `raport-${args.planes.replaceAll(',', '-')}.json`),
    JSON.stringify(report, null, 2),
  );
  console.log('GPU:', report.gpu, '| bufor:', report.buforPx);
  if (page.errors.length) console.log('BŁĘDY KONSOLI:', page.errors.slice(0, 5).join('\n'));
} catch (err) {
  console.error(err);
  if (page?.errors.length) console.error('BŁĘDY KONSOLI:', page.errors.slice(0, 3).join('\n'));
  process.exitCode = 1;
} finally {
  // Chrome potrafi zamknąć gniazdo bez odpowiedzi
  await Promise.race([page?.send('Browser.close').catch(() => {}), sleep(2000)]);
  if (page?.chrome.exitCode === null) await sleep(500);
  if (page?.chrome.exitCode === null) page.chrome.kill();
  for (const p of game) p.kill();
  await sleep(500);
  try {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    /* Chrome bywa jeszcze w trakcie zamykania — katalog tymczasowy posprząta system */
  }
}
// potomek Chrome (crashpad) trzyma otwarty potok stderr, więc sam proces by się nie skończył
process.exit();
