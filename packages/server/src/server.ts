import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  FIXED_DT_S,
  FixedStepLoop,
  MAX_PLAYERS_PER_ROOM,
  PHYSICS_HZ,
  SNAPSHOT_HZ,
  STANDINGS_BROADCAST_HZ,
  TERRAIN_SEED,
  snapshotByteLength,
  type ErrorMessage,
  type ServerShutdownMessage,
} from '@air-combat/shared';
import { clientAddress } from './client-address';
import { Connection, type Logger } from './connection';
import type { DbLogger } from './db-logger';
import { Lobby } from './lobby';
import { ReplayStore } from './replay-store';

// Złożenie serwera: serwer HTTP (healthcheck /health) z zamontowanym WebSocketServer +
// lobby (rejestr pokoi) + pętla czasu. Pętla 60 Hz kroczy fizyką KAŻDEGO pokoju w stanie
// 'playing' (stały krok przez FixedStepLoop — setInterval na 60 Hz dryfuje, pułapka
// faza-08.md), wysyłka snapshotów 30 Hz per pokój, tabela wyników STANDINGS_BROADCAST_HZ.
// Faza 13: HTTP /health dla healthchecku kontenera (deploy), graceful shutdown
// (notifyShutdown: powiadom graczy + zapis logu meczu do konsoli przed zamknięciem).
// Operacje lobby (join/leave/start) idą osobną, tekstową ścieżką w Connection i NIE
// blokują pętli fizyki (pułapka faza-10.md).

export interface GameServerOptions {
  log?: Logger;
  seed?: number;
  /** Logger sesji graczy do MySQL (opcjonalny; brak → połączenia bez logowania). */
  dbLogger?: DbLogger;
  /** Katalog nagrań walk (docs/nagrywanie-walk.md); brak = bez nagrywania. */
  recordDir?: string;
  /** Najwięcej bajtów na nagrania; potem znikają najstarsze. */
  recordLimitBytes?: number;
  /** Co ile [ms] pytać połączenia, czy żyją; testy skracają. */
  heartbeatMs?: number;
}

export interface GameServer {
  readonly wss: WebSocketServer;
  readonly lobby: Lobby;
  /** Rozwiązuje się rzeczywistym portem nasłuchu (przydatne przy port=0 w testach). */
  readonly ready: Promise<number>;
  /** Graceful shutdown: powiadom graczy i zapisz log meczu (konsola) PRZED zamknięciem. */
  notifyShutdown(): void;
  close(): Promise<void>;
}

const SNAPSHOT_INTERVAL_S = 1 / SNAPSHOT_HZ;
const STANDINGS_INTERVAL_S = 1 / STANDINGS_BROADCAST_HZ;
/** Bufor snapshotu mieści maksymalny pokój (zero alokacji per tick). */
const SNAPSHOT_CAPACITY = MAX_PLAYERS_PER_ROOM;

/** Największa wiadomość od klienta (`ws` domyślnie przyjmuje 100 MB). Uczciwe maksimum to usunięcie całej listy powtórek, ok. 25 KB. */
export const MAX_MESSAGE_BYTES = 64 * 1024;

/** Milczące połączenie znika po dwóch pytaniach bez odpowiedzi, czyli po 30–45 s. */
const HEARTBEAT_MS = 15_000;
/** Najwięcej połączeń z jednego adresu: kilka osób za wspólnym routerem się mieści, skrypt nie zajmie całego serwera. */
export const MAX_CONNECTIONS_PER_ADDRESS = 10;
/** Kod zamknięcia WebSocket „naruszenie zasad”. */
const CLOSE_POLICY_VIOLATION = 1008;

const SHUTDOWN_MESSAGE = 'Serwer jest restartowany — odśwież stronę za chwilę.';

const consoleLogger: Logger = {
  info: (...a) => console.info(...a),
  warn: (...a) => console.warn(...a),
  error: (...a) => console.error(...a),
};

export function createGameServer(port: number, options: GameServerOptions = {}): GameServer {
  const log = options.log ?? consoleLogger;
  const { recordDir } = options;
  const replays = recordDir
    ? new ReplayStore(recordDir, options.recordLimitBytes, (msg) => log.info({ ctx: 'nagranie' }, msg))
    : undefined;
  const lobby = new Lobby(
    options.seed,
    (msg) => log.error({ ctx: 'room' }, msg),
    (msg) => log.info({ ctx: 'room' }, msg),
    (room) => replays?.attach(room, options.seed ?? TERRAIN_SEED),
  );

  // HTTP tylko dla healthchecku; cała gra leci po WebSocket zamontowanym na tym serwerze.
  const httpServer = createServer(handleHttp);
  const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_MESSAGE_BYTES });

  // rejestr żywych połączeń — potrzebny do rozgłoszenia komunikatu o zamknięciu (faza 13)
  const connections = new Set<Connection>();

  wss.on('connection', (socket, request) => {
    const remote = clientAddress(request);
    let open = 0;
    for (const conn of connections) if (conn.remote === remote) open++;
    if (open >= MAX_CONNECTIONS_PER_ADDRESS) {
      log.warn({ remote }, 'limit połączeń z jednego adresu — odmowa');
      refuse(socket);
      return;
    }
    const conn = new Connection(socket, lobby, log, remote, options.dbLogger, replays);
    connections.add(conn);
    socket.on('close', () => connections.delete(conn));
  });

  const heartbeat = setInterval(() => {
    for (const conn of connections) conn.checkAlive();
  }, options.heartbeatMs ?? HEARTBEAT_MS);
  heartbeat.unref?.();

  const snapshotScratch = new Uint8Array(snapshotByteLength(SNAPSHOT_CAPACITY));
  const loop = new FixedStepLoop(FIXED_DT_S, (dtS) => {
    for (const room of lobby.allRooms()) room.step(dtS);
  });
  let lastMs = performance.now();
  let snapshotAccumS = 0;
  let standingsAccumS = 0;

  // timer celuje w krok fizyki; FixedStepLoop dogania/wyrównuje realnym czasem
  const timer = setInterval(() => {
    const now = performance.now();
    const frameDtS = (now - lastMs) / 1000;
    lastMs = now;

    loop.advance(frameDtS);
    lobby.maintain(Date.now());

    snapshotAccumS += frameDtS;
    if (snapshotAccumS >= SNAPSHOT_INTERVAL_S) {
      // nie kumuluj zaległości snapshotów (po przestoju wyślij jeden, nie serię)
      snapshotAccumS %= SNAPSHOT_INTERVAL_S;
      for (const room of lobby.allRooms()) room.sendSnapshots(snapshotScratch);
    }

    standingsAccumS += frameDtS;
    if (standingsAccumS >= STANDINGS_INTERVAL_S) {
      standingsAccumS %= STANDINGS_INTERVAL_S;
      for (const room of lobby.allRooms()) room.broadcastStandings();
    }
  }, 1000 / PHYSICS_HZ);
  // pętla czasu serwera nie powinna trzymać procesu przy życiu sama z siebie (test cleanup)
  timer.unref?.();

  const ready = new Promise<number>((resolve, reject) => {
    httpServer.on('listening', () => resolve((httpServer.address() as AddressInfo).port));
    httpServer.on('error', reject);
    httpServer.listen(port);
  });

  function notifyShutdown(): void {
    // log meczu z każdego pokoju w grze/po meczu (brak DB — log do konsoli, faza-13.md)
    for (const room of lobby.allRooms()) {
      if (room.state === 'playing' || room.state === 'ended') {
        const standings = room.buildStandings().map((r) => ({ nick: r.nick, kills: r.kills, deaths: r.deaths }));
        log.info({ code: room.code, standings }, 'log meczu przy zamknięciu serwera');
      }
    }
    const msg: ServerShutdownMessage = { t: 'serverShutdown', message: SHUTDOWN_MESSAGE };
    for (const conn of connections) conn.sendControl(msg);
    for (const room of lobby.allRooms()) room.recorder?.close?.(); // trwająca walka też trafia na listę
  }

  return {
    wss,
    lobby,
    ready,
    notifyShutdown,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(timer);
        clearInterval(heartbeat);
        for (const client of wss.clients) client.terminate();
        wss.close(() => httpServer.close(() => resolve()));
      }),
  };
}

/** Odmowa po nawiązaniu połączenia: odrzucony handshake przeglądarka pokazałaby jako zwykły brak serwera. */
function refuse(socket: WebSocket): void {
  socket.on('error', () => {}); // bez słuchacza błąd gniazda wywróciłby serwer
  const message = 'za dużo połączeń z tego adresu';
  socket.send(JSON.stringify({ t: 'error', code: 'tooManyConnections', message } satisfies ErrorMessage));
  socket.close(CLOSE_POLICY_VIOLATION);
}

/** Obsługa zwykłych żądań HTTP: tylko healthcheck /health (reszta 404). */
function handleHttp(req: IncomingMessage, res: ServerResponse): void {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found');
}
