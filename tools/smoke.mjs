// Przejście przez grę w przeglądarce (docs/refaktoryzacja-v2.md, S2): każdy scenariusz w osobnym Chromie bez okna, kilka naraz.
//
//   npm run smoke                 [-- --only powrot,widz]  [--naraz 4]  [--out <katalog>]
//
// Własny serwer i Vite na osobnych portach, więc działa obok `npm run dev` i nie zostawia nagrań w `nagrania/`.
// Po nieudanym scenariuszu zapisuje zrzut ekranu. Firefoksa nie sprawdza.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { clickItem, closePage, forestPlanted, openLobby, openPage, runNode, screenshot, sleep, startVite, until, waitForPort } from './browser.mjs';

const { values: args } = parseArgs({
  options: { only: { type: 'string' }, naraz: { type: 'string', default: '4' }, out: { type: 'string' } },
});
const CLIENT_PORT = 5183;
const SERVER_PORT = 3011;
const PROXY_PORT = 3012;
// kopie z `shared` i `replay-store.ts`, bo ten plik nie czyta TypeScriptu
const MSG_SNAPSHOT = 2;
const SNAPSHOT_HZ = 30;
const MIN_REPLAY_S = 15;
const workDir = mkdtempSync(join(tmpdir(), 'smoke-'));
const outDir = args.out ? resolve(args.out) : join(tmpdir(), 'air-combat-smoke');

/** Działa w stronie przed skryptami gry: liczy grające pętle dźwięku i pamięta, co serwer mówi o pokoju. */
function spy(snapshotTag) {
  const playing = new Set();
  const node = window.AudioScheduledSourceNode.prototype;
  const source = window.AudioBufferSourceNode.prototype;
  const { start } = source;
  const { stop } = node;
  source.start = function (...a) {
    if (this.loop) playing.add(this);
    return start.apply(this, a);
  };
  node.stop = function (...a) {
    playing.delete(this);
    return stop.apply(this, a);
  };
  const net = { youId: null, state: null, code: null, players: [], joins: 0, snapshots: 0 };
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', ({ data }) => {
        if (data instanceof ArrayBuffer && new Uint8Array(data)[0] === snapshotTag) net.snapshots++;
        if (typeof data !== 'string' || data === 'pong') return;
        const m = JSON.parse(data);
        if (m.t === 'roomJoined') Object.assign(net, { youId: m.youId, code: m.code, joins: net.joins + 1 });
        if (m.t === 'roomJoined' || m.t === 'roomUpdate') Object.assign(net, { state: m.state, players: m.players });
      });
    }
  };
  window.__smoke = { net, loops: () => playing.size };
}

/** Ustawienia gracza, zapisane zanim gra je odczyta. */
const settings = (nick, solo) => `
  localStorage.setItem('air-combat:quality', 'low');
  localStorage.setItem('air-combat:fullscreen', '0');
  localStorage.setItem('air-combat:nick', ${JSON.stringify(nick)});
  localStorage.setItem('air-combat:solo', ${JSON.stringify(JSON.stringify(solo))});`;

const SOLO = { observe: false, mode: 'ffa', enemies: 2, allies: 0, difficulty: 'latwy', botPlane: null };

/** Jedna przeglądarka z grą w menu głównym. */
async function openPlayer(page, nick, serverPort) {
  const ask = page.evaluate;
  const wait = (what, probe, timeoutMs) => until(`${nick}: ${what}`, () => ask(probe), timeoutMs);
  const loaded = () => document.getElementById('loading').classList.contains('hidden');

  const player = {
    page,
    ask,
    wait,
    click: async (item) => {
      await until(`${nick}: pozycja „${item}”`, () => ask((id) => !!document.querySelector(`.menu.show [data-item="${id}"]`), item));
      await clickItem(page, item);
    },
    /** Strzałka w prawo przy pozycji menu. */
    change: (item) => ask((id) => [...document.querySelectorAll(`.menu.show [data-item="${id}"] .menu-step`)].at(-1).click(), item),
    press: async (code) => {
      for (const type of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, code, key: code });
    },
    screen: (name, timeoutMs) =>
      until(`${nick}: ekran „${name}”`, () => ask((n) => document.querySelector('.menu.show')?.dataset.screen === n, name), timeoutMs),
    net: () => ask(() => window.__smoke.net),
    sample: () => ask(() => window.__acDebug.sample()),
    /** Własny samolot na scenie, w locie i pod kontrolą gracza. */
    async flying() {
      await wait('własny samolot w locie', () => !!window.__acDebug.gfx.localMesh() && window.__acDebug.sample()?.life === 'alive' && window.__acDebug.sample().phase === 'playing', 60_000);
      await until(`${nick}: koniec wczytywania`, () => ask(loaded), 60_000);
    },
    async reload() {
      await ask(() => void (window.__smoke.old = true));
      await page.send('Page.reload');
      // w trakcie przeładowania strona nie odpowiada, a chwilę wcześniej odpowiada jeszcze stara
      await until(`${nick}: strona po odświeżeniu`, () => ask(() => !!window.__acDebug?.gfx && !window.__smoke.old).catch(() => false));
    },
    /** Steruje przez `s` sekund; stery jak w `AcInputStep`. */
    async fly(s, steering) {
      await ask((step, durationS) => window.__acDebug.overrideInput({ steps: [{ tS: 0, ...step }], durationS }), steering, s);
      await sleep(s * 1000);
    },
    dive: () =>
      ask(() =>
        window.__acDebug.pilot((input) => {
          Object.assign(input, { throttle: 1, pitchUp: 0, rollRight: 0, aimX: 0.1, aimY: -1, aimZ: 0.1 });
        }),
      ),
    /** To, co po meczu ma zniknąć. */
    leftovers: () =>
      ask(() => {
        const { gfx } = window.__acDebug;
        const hasMesh = (o) => o.isMesh || o.children.some(hasMesh);
        return {
          samoloty: gfx.models().length,
          // bez pojedynczych siatek: to chmury, las i pule odłamków, które rosną raz i zostają
          'modele na scenie': gfx.scene.children.filter((o) => !o.isMesh && hasMesh(o)).length,
          'pętle dźwięku': window.__smoke.loops(),
          'elementy strony': document.body.childElementCount,
        };
      }),
    /** Z menu głównego: po meczu nic nie zostało, a w konsoli nie ma błędów. */
    async nothingLeft() {
      await player.screen('main');
      await sleep(500);
      const now = await player.leftovers();
      for (const [what, count] of Object.entries(now)) {
        if (count !== player.atMenu[what]) throw new Error(`${nick}: ${what} po meczu: ${count}, przed meczem: ${player.atMenu[what]}`);
      }
      if (page.errors.length) throw new Error(`${nick}: błędy w konsoli:\n${page.errors.slice(0, 3).join('\n')}`);
    },
  };
  await openLobby(page, { port: CLIENT_PORT, query: `server=ws://localhost:${serverPort}` });
  await until(`${nick}: las`, () => ask(forestPlanted), 60_000);
  await sleep(1000);
  player.atMenu = await player.leftovers();
  return player;
}

function check(what, ok) {
  if (!ok) throw new Error(what);
}

/** Pośrednik TCP przed serwerem gry: `cut` zrywa łącze i nie wpuszcza nowych połączeń, aż do `restore`. */
async function startProxy() {
  const sockets = new Set();
  let down = false;
  const proxy = createServer((client) => {
    if (down) {
      client.destroy();
      return;
    }
    const server = connect(SERVER_PORT, 'localhost');
    for (const [from, to] of [[client, server], [server, client]]) {
      sockets.add(from);
      from.pipe(to);
      from.on('error', () => {});
      from.on('close', () => (sockets.delete(from), to.destroy()));
    }
  });
  await new Promise((done) => proxy.listen(PROXY_PORT, done));
  return {
    cut() {
      down = true;
      for (const s of sockets) s.destroy();
    },
    restore: () => (down = false),
    stop() {
      for (const s of sockets) s.destroy();
      proxy.close();
    },
  };
}

// --- scenariusze ---

const SCENARIOS = {
  /** Menu → walka z botami → lot → Esc → koniec → ustawienia walki. */
  async walka({ open }) {
    const ania = await open('Ania');
    await ania.click('solo');
    await ania.click('start');
    await ania.flying();
    const before = await ania.sample();
    await ania.fly(3, { throttle: 1, rollRight: 1, fire: true });
    const after = await ania.sample();
    check('samolot nie słucha sterów', Math.abs(after.bankDeg - before.bankDeg) > 5);
    check('w meczu nie słychać silników', (await ania.leftovers())['pętle dźwięku'] > ania.atMenu['pętle dźwięku']);
    await ania.press('Escape');
    await ania.screen('pause');
    await ania.press('Escape'); // wraca do lotu
    await ania.wait('powrót z pauzy', () => !document.querySelector('.menu.show'));
    await ania.press('Escape');
    await ania.click('end');
    await ania.screen('solo');
    await ania.press('Escape');
    await ania.nothingLeft();
  },

  /** Rozbicie → pasek po zestrzeleniu → obserwator → wyniki → poczekalnia → rewanż. */
  async rozbicie({ open }) {
    const ania = await open('Ania');
    await ania.click('multiplayer');
    await ania.click('create');
    await ania.screen('room');
    await ania.change('mode'); // drużyny: z jedną stratą mecz się kończy
    for (let i = 0; i < 2; i++) {
      await ania.click('addBot1'); // przeciwna drużyna
      await until('bot w pokoju', async () => (await ania.net()).players.length === i + 2);
    }
    await ania.click('primary');
    await ania.flying();
    await ania.dive();
    await ania.wait('pasek po stracie samolotu', () => !!document.querySelector('.menu-downed.show'), 40_000);
    await ania.wait('przycisk obserwatora', () => !document.querySelector('.menu-downed-button').hidden);
    await ania.press('Enter');
    await ania.wait('widok obserwatora', () => !document.querySelector('.menu-downed.show'));
    await ania.ask(() => window.__acDebug.pilot(null));
    await ania.screen('results', 40_000);
    await ania.click('return');
    await ania.screen('room');
    await ania.click('primary');
    await ania.flying();
    await sleep(2000);
    check('rewanż bez własnego samolotu', (await ania.sample()).life === 'alive');
    await ania.press('Escape');
    await ania.click('end');
    await ania.screen('room');
    await ania.click('leave');
    await ania.screen('multiplayer');
    await ania.press('Escape');
    await ania.nothingLeft();
  },

  /** Dwie osoby: pokój, drużyny, gotowość, start, wycofanie jednej, koniec u drugiej. */
  async dwoje({ open }) {
    const [ania, jan] = await Promise.all([open('Ania'), open('Jan')]);
    await ania.click('multiplayer');
    await ania.click('create');
    await ania.screen('room');
    await ania.change('mode');
    await jan.click('multiplayer');
    await jan.click(`room${(await ania.net()).code}`);
    await jan.screen('room');
    const team = async () => {
      const { players, youId } = await jan.net();
      return players.find((p) => p.id === youId)?.faction;
    };
    const first = await team();
    await jan.change('team');
    await until('zmiana drużyny', async () => (await team()) !== first);
    await jan.change('team');
    await until('powrót do drużyny', async () => (await team()) === first);
    await jan.click('primary'); // gotowy
    await until('gotowość u gospodarza', async () => (await ania.net()).players.every((p) => p.nick !== 'Jan' || p.ready));
    await ania.click('primary');
    await Promise.all([ania.flying(), jan.flying()]);
    check('gracze się nie widzą', (await ania.leftovers()).samoloty === 2 && (await jan.leftovers()).samoloty === 2);
    await jan.press('Escape');
    await jan.click('end');
    await jan.screen('room');
    await jan.click('settings');
    await jan.change('arrows'); // serwer odpowiada wszystkim „mecz trwa”, a wycofany ma zostać w menu
    await sleep(700);
    check('mecz skończył się za wcześnie na tę próbę', (await jan.net()).state === 'playing');
    await jan.screen('settings', 0);
    await jan.press('Escape');
    await jan.screen('room');
    await ania.screen('results', 40_000);
    await sleep(1500); // Enter i Esc działają dopiero po chwili
    await ania.press('Escape');
    await ania.screen('room');
    await until('pokój wraca do poczekalni', async () => (await jan.net()).state === 'waiting');
    for (const player of [jan, ania]) {
      await player.click('leave');
      await player.screen('multiplayer');
      await player.press('Escape');
      await player.nothingLeft();
    }
  },

  /** Odświeżenie strony w meczu, potem łącze zerwane na 5 s: za każdym razem powrót do swojego samolotu. */
  async powrot({ open }) {
    const proxy = await startProxy();
    try {
      const ania = await open('Ania', { serverPort: PROXY_PORT });
      await ania.click('solo');
      await ania.click('start');
      await ania.flying();
      const { youId, code } = await ania.net();
      await ania.reload();
      await ania.wait('powrót po odświeżeniu', () => window.__smoke.net.joins === 1);
      await ania.flying();
      const reloaded = await ania.net();
      check('po odświeżeniu inny samolot', reloaded.youId === youId && reloaded.code === code);

      await ania.ask(() => void (window.__smoke.oldPlane = window.__acDebug.gfx.localMesh()));
      proxy.cut();
      await sleep(5000);
      check('gra wyszła z meczu po zerwaniu', (await ania.sample()).phase === 'playing');
      proxy.restore();
      await ania.wait('powrót po zerwaniu', () => window.__smoke.net.joins === 2, 15_000);
      await ania.flying();
      const back = await ania.net();
      check('po zerwaniu została stara scena', await ania.ask(() => window.__acDebug.gfx.localMesh() !== window.__smoke.oldPlane));
      check('po zerwaniu inny samolot', back.youId === youId && back.code === code);
      const before = await ania.sample();
      await ania.fly(2, { throttle: 1, rollRight: 1 });
      check('po powrocie samolot nie słucha sterów', Math.abs((await ania.sample()).bankDeg - before.bankDeg) > 5);
      await ania.press('Escape');
      await ania.click('end');
      await ania.screen('solo');
      await ania.press('Escape');
      await ania.nothingLeft();
    } finally {
      proxy.stop();
    }
  },

  /** Obserwator na żywo, potem powtórka tej samej walki: otwarcie, przewinięcie w obie strony, wyjście. */
  async widz({ open }) {
    const ewa = await open('Ewa', { solo: { ...SOLO, observe: true, enemies: 3, difficulty: 'as' } });
    const planes = () => ewa.ask(() => window.__acDebug.gfx.models().length);
    await ewa.click('solo');
    await ewa.click('start');
    await ewa.wait('panel widza', () => !!document.querySelector('.replay-live') && document.getElementById('loading').classList.contains('hidden'), 60_000);
    await until('samoloty na żywo', async () => (await planes()) === 4);
    await ewa.press('KeyE');
    await ewa.press('KeyC');
    // krótszych walk serwer nie zapisuje; liczy czas gry, a ten pod obciążeniem płynie wolniej niż zegar
    const fightStart = (await ewa.net()).snapshots;
    await until('walka dość długa na powtórkę', async () => (await ewa.net()).snapshots >= fightStart + MIN_REPLAY_S * SNAPSHOT_HZ, 60_000);
    await ewa.press('Escape');
    await ewa.click('end');
    await ewa.screen('solo');
    await ewa.press('Escape');
    await ewa.nothingLeft();

    await ewa.click('replays');
    await ewa.wait('powtórka na liście', () => !!document.querySelector('.menu-replay-cells'));
    await ewa.ask(() => document.querySelector('.menu-replay-cells').click());
    await ewa.wait('odtwarzacz', () => !!document.querySelector('.replay-clock') && document.getElementById('loading').classList.contains('hidden'), 60_000);
    await until('samoloty w powtórce', async () => (await planes()) === 4);
    const clock = () =>
      ewa.ask(() => {
        const [min, sec] = document.querySelector('.replay-clock').textContent.split(' / ')[0].split(':').map(Number);
        return min * 60 + sec;
      });
    await ewa.press('Space'); // pauza, żeby zegar stał
    const start = await clock();
    await ewa.press('ArrowRight');
    await ewa.press('ArrowRight');
    await until('przewinięcie w przód', async () => (await clock()) >= start + 9);
    await ewa.press('ArrowLeft');
    await until('przewinięcie w tył', async () => (await clock()) <= start + 6);
    check('po przewinięciu brakuje samolotów', (await planes()) === 4);
    await ewa.press('Space');
    await sleep(1500);
    await ewa.press('Escape');
    await ewa.screen('replays');
    await ewa.press('Escape');
    await ewa.nothingLeft();
  },
};

// --- uruchomienie ---

/** Gra scenariusz i zamyka jego przeglądarki; oddaje błąd albo null. */
async function play(name) {
  const t0 = Date.now();
  const browsers = [];
  let error = null;
  const open = async (nick, { solo = SOLO, serverPort = SERVER_PORT } = {}) => {
    const browser = { nick, profileDir: mkdtempSync(join(workDir, 'chrome-')), page: null };
    browsers.push(browser);
    browser.page = await openPage(browser.profileDir, {
      width: 800,
      height: 450,
      scripts: [settings(nick, solo), `(${spy})(${MSG_SNAPSHOT})`],
      flags: ['--autoplay-policy=no-user-gesture-required'], // bez kliknięcia Chrome nie puszcza dźwięku
    });
    return openPlayer(browser.page, nick, serverPort);
  };
  try {
    await SCENARIOS[name]({ open });
  } catch (err) {
    error = err;
    mkdirSync(outDir, { recursive: true });
    for (const { page, nick } of browsers) {
      const file = join(outDir, `${name}-${nick}.jpg`);
      if (page) await screenshot(page, file).then(() => console.log(`  zrzut: ${file}`), () => {});
      if (page?.errors.length) console.log(`  konsola (${nick}): ${page.errors.slice(0, 3).join('\n')}`);
    }
  } finally {
    await Promise.all(browsers.map(({ page, profileDir }) => closePage(page, profileDir)));
  }
  console.log(`${error ? 'BŁĄD' : 'dobrze'}  ${name}  ${((Date.now() - t0) / 1000).toFixed(0)} s${error ? `\n  ${error.stack}` : ''}`);
  return error;
}

const names = args.only?.split(',') ?? Object.keys(SCENARIOS);
const unknown = names.filter((n) => !(n in SCENARIOS));
if (unknown.length) {
  console.error(`nie ma scenariusza: ${unknown.join(', ')}; są: ${Object.keys(SCENARIOS).join(', ')}`);
  process.exit(1);
}
const serverCode = `import { createGameServer } from './src/server.ts'; createGameServer(${SERVER_PORT}, { recordDir: process.env.SMOKE_RECORDINGS });`;
const processes = [];
let failed = 0;
try {
  processes.push(
    runNode('packages/server', ['--import', 'tsx', '--input-type=module', '-e', serverCode], { SMOKE_RECORDINGS: join(workDir, 'nagrania') }),
    await startVite(CLIENT_PORT),
  );
  await waitForPort('serwer gry', SERVER_PORT);
  const queue = [...names];
  const worker = async () => {
    for (let name = queue.shift(); name; name = queue.shift()) if (await play(name)) failed++;
  };
  await Promise.all(Array.from({ length: Number(args.naraz) }, worker));
} catch (err) {
  console.error(err);
  failed++;
} finally {
  for (const p of processes) p.kill();
  await sleep(300);
  rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
// potomek Chrome (crashpad) trzyma otwarty potok stderr, więc sam proces by się nie skończył
process.exit(failed ? 1 : 0);
