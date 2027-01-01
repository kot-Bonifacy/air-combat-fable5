import { pino } from 'pino';
import { PORT } from '@air-combat/shared';
import { createDbLogger } from './db-logger';
import { createGameServer } from './server';

// Punkt wejścia serwera gry (faza 8): autorytatywna symulacja + protokół binarny.
// Cienki wrapper — całość logiki w server.ts/game-room.ts/connection.ts.

const log = pino({ level: process.env.LOG_LEVEL ?? 'info' });

// Logowanie sesji graczy do MySQL (kto/kiedy gra → phpMyAdmin). Wyłączone, gdy brak DB_LOG_*.
const dbLogger = createDbLogger(log);

// Nagrywanie walk (docs/nagrywanie-walk.md): bez katalogu serwer nie nagrywa.
const recordDir = process.env.RECORD_FIGHTS_DIR || undefined;
const recordLimitMb = Number(process.env.RECORD_FIGHTS_MAX_MB);
const recordLimitBytes = recordLimitMb > 0 ? recordLimitMb * 1024 * 1024 : undefined;

const server = createGameServer(PORT, { log, dbLogger, recordDir, recordLimitBytes });

void server.ready.then((port) => {
  log.info({ port }, 'serwer gry nasłuchuje (protokół binarny fazy 8)');
});

// Graceful shutdown (faza 13): powiadom graczy (komunikat zamiast wiecznego spinnera) i
// zapisz log meczu do konsoli, daj chwilę na wysłanie ramek, dopiero zamknij gniazda.
const SHUTDOWN_GRACE_MS = 300;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    log.info({ signal }, 'zamykanie serwera — powiadamiam graczy');
    server.notifyShutdown();
    setTimeout(() => {
      void Promise.allSettled([server.close(), dbLogger.close()]).then(() => process.exit(0));
    }, SHUTDOWN_GRACE_MS);
  });
}
