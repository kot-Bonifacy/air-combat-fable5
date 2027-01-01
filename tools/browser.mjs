// Chrome bez okna sterowany przez CDP i procesy gry: wspólne dla `gfx-shots.mjs` i `smoke.mjs`. Bez zależności, Node 22+ ma WebSocket.
import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
/** Porty `npm run dev`. */
export const CLIENT_PORT = 5173;
const SERVER_PORT = 3001;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portOpen(port) {
  return new Promise((done) => {
    const s = connect({ port, host: 'localhost' });
    s.once('connect', () => (s.destroy(), done(true)));
    s.once('error', () => done(false));
  });
}

export async function until(what, probe, timeoutMs = 30_000) {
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

/** Uruchamia program gry wprost przez node (bez npm: wtedy `kill` trafia we właściwy proces). */
export const runNode = (cwd, argv, env = {}) =>
  spawn(process.execPath, argv, { cwd: join(ROOT, cwd), stdio: 'ignore', env: { ...process.env, ...env } });

export async function startVite(port) {
  const vite = runNode('packages/client', [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort']);
  await until('Vite', () => portOpen(port));
  return vite;
}

export const waitForPort = (what, port) => until(what, () => portOpen(port));

/** Uruchamia brakujące procesy `npm run dev`; oddaje tylko te, które sam włączył. */
export async function startGame() {
  const started = [];
  if (!(await portOpen(SERVER_PORT))) started.push(runNode('packages/server', ['--import', 'tsx', 'src/index.ts']));
  const vite = (await portOpen(CLIENT_PORT)) ? null : startVite(CLIENT_PORT);
  await waitForPort('serwer gry', SERVER_PORT);
  if (vite) started.push(await vite);
  return started;
}

/**
 * Minimalny klient CDP: jedno połączenie z kartą, wywołania po id. `scripts` = kod uruchamiany w stronie przed skryptami gry,
 * `lowPower` = karta zintegrowana.
 */
export async function openPage(profileDir, { width, height, dpr = 1, lowPower = false, scripts = [], flags: extraFlags = [] }) {
  const flags = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--mute-audio',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--ignore-gpu-blocklist',
    ...extraFlags,
  ];
  if (lowPower) flags.push('--force_low_power_gpu');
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
  for (const source of scripts) await send('Page.addScriptToEvaluateOnNewDocument', { source });
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: false,
  });
  return { send, evaluate, errors, chrome, close: () => ws.close() };
}

/** Zamyka przeglądarkę i kasuje jej katalog. */
export async function closePage(page, profileDir) {
  // Chrome potrafi zamknąć gniazdo bez odpowiedzi
  await Promise.race([page?.send('Browser.close').catch(() => {}), sleep(2000)]);
  if (page?.chrome.exitCode === null) await sleep(500);
  if (page?.chrome.exitCode === null) page.chrome.kill();
  await sleep(500);
  try {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    /* Chrome bywa jeszcze w trakcie zamykania — katalog tymczasowy posprząta system */
  }
}

export async function screenshot(page, file) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  writeFileSync(file, Buffer.from(data, 'base64'));
}

/** Klika pozycję menu (`data-item` z menu-ui.ts). */
export const clickItem = (page, id) =>
  page.evaluate((item) => document.querySelector(`.menu [data-item="${item}"]`).click(), id);

/** Wczytuje grę od nowa i przechodzi przez ekran tytułowy do menu głównego. */
export async function openLobby(page, { port = CLIENT_PORT, query = '' } = {}) {
  // czysty zapis przeglądarki PRZED wczytaniem strony: stary token wznowiłby poprzedni mecz
  const origin = `http://localhost:${port}`;
  await page.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
  await page.send('Page.navigate', { url: `${origin}/?${query}` });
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

export const forestPlanted = () => {
  let trees = 0;
  window.__acDebug.gfx.scene.traverse((o) => {
    if (o.name.startsWith('forest_')) trees++;
  });
  return trees > 0;
};
