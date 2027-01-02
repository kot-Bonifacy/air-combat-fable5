import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { WebSocket, type ClientOptions } from 'ws';
import {
  FIXED_DT_S,
  INPUT_BYTES,
  MSG_EVENT,
  MSG_REPLAY,
  PHYSICS_HZ,
  PROTOCOL_VERSION,
  SNAPSHOT_HZ,
  TERRAIN_SEED,
  decodeEvents,
  decodeSnapshot,
  encodeInput,
  parseControlMessage,
  readRecording,
  type ControlMessage,
  type EntitySnapshot,
  type GameEvent,
  type InputFrame,
  type RoomJoinedMessage,
  type Snapshot,
  type WelcomeMessage,
} from '@air-combat/shared';
import { MAX_ROOMS } from './lobby';
import { MAX_CONNECTIONS_PER_ADDRESS, MAX_MESSAGE_BYTES, createGameServer, type GameServer } from './server';
import type { Logger } from './connection';
import { GameRoom } from './game-room';
import { ReplayStore } from './replay-store';

// Test integracyjny faz 8–10: serwer w procesie testowym + realny klient `ws`.
// Pełny przepływ lobby (hello → welcome → createRoom → startMatch → gra), że samolot
// symulowany na serwerze reaguje na input, oraz że spreparowane pakiety są odrzucane
// bez wywracania serwera. Reconnect i sprzątanie pokoi sprawdzają testy jednostkowe lobby.

const silentLog: Logger = { info: () => {}, warn: () => {}, error: () => {} };

let server: GameServer | undefined;
const clients: WebSocket[] = [];

afterEach(async () => {
  for (const c of clients) c.close();
  clients.length = 0;
  await server?.close();
  server = undefined;
});

async function startServer(heartbeatMs?: number): Promise<number> {
  server = createGameServer(0, { log: silentLog, heartbeatMs });
  return server.ready;
}

/** Klient testowy: bufor wiadomości kontrolnych + najnowszy snapshot. */
class TestClient {
  readonly ws: WebSocket;
  private readonly control: ControlMessage[] = [];
  latestSnapshot: Snapshot | undefined;
  readonly events: GameEvent[] = [];
  readonly replay: Buffer[] = [];

  constructor(port: number, options?: ClientOptions) {
    this.ws = new WebSocket(`ws://localhost:${port}`, options);
    this.ws.binaryType = 'arraybuffer';
    clients.push(this.ws);
    this.ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const view = new DataView(data as ArrayBuffer);
        // ramki binarne: snapshot albo paczka EVENT — rozróżniamy po pierwszym bajcie
        if (view.getUint8(0) === MSG_REPLAY) this.replay.push(Buffer.from(data as ArrayBuffer, 1));
        else if (view.getUint8(0) === MSG_EVENT) this.events.push(...decodeEvents(view));
        else this.latestSnapshot = decodeSnapshot(view);
        return;
      }
      const msg = parseControlMessage(data.toString());
      if (msg) this.control.push(msg);
    });
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
    });
  }

  send(msg: Record<string, unknown>): void {
    this.ws.send(JSON.stringify(msg));
  }

  sendInput(frame: InputFrame): void {
    const buf = new Uint8Array(INPUT_BYTES);
    encodeInput(new DataView(buf.buffer), frame);
    this.ws.send(buf);
  }

  /** Czeka na pierwszą wiadomość kontrolną danego typu (od początku bufora). */
  async waitControl<T extends ControlMessage['t']>(t: T): Promise<Extract<ControlMessage, { t: T }>> {
    for (let i = 0; i < 200; i++) {
      const hit = this.control.find((m) => m.t === t);
      if (hit) return hit as Extract<ControlMessage, { t: T }>;
      await sleep(10);
    }
    throw new Error(`brak wiadomości '${t}' w czasie`);
  }

  /** Pełna sekwencja do gry: hello → welcome → createRoom → roomJoined → startMatch → matchStarted. */
  async hostMatch(nick = 'tester'): Promise<{ welcome: WelcomeMessage; joined: RoomJoinedMessage }> {
    this.send({ t: 'hello', v: PROTOCOL_VERSION, nick });
    const welcome = await this.waitControl('welcome');
    this.send({ t: 'createRoom' });
    const joined = await this.waitControl('roomJoined');
    this.send({ t: 'startMatch' });
    await this.waitControl('matchStarted');
    return { welcome, joined };
  }
}

function makeInput(over: Partial<InputFrame>): InputFrame {
  return {
    sequence: 1,
    ackServerTick: 0,
    throttle: 1,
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
    ...over,
  };
}

function localEntity(snap: Snapshot | undefined): EntitySnapshot | undefined {
  return snap?.entities.find((e) => e.isLocal);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('integracja klient↔serwer (faza 10: lobby + gra)', () => {
  it('handshake: poprawna wersja → welcome z tokenem sesji', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    client.send({ t: 'hello', v: PROTOCOL_VERSION, nick: 'tester' });
    const msg = await client.waitControl('welcome');
    expect(msg.t).toBe('welcome');
    expect(typeof msg.sessionToken).toBe('string');
    expect(msg.sessionToken.length).toBeGreaterThan(0);
    expect(msg.protocolVersion).toBe(PROTOCOL_VERSION);
  });

  it('niezgodna wersja → error i zamknięcie połączenia', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    client.send({ t: 'hello', v: PROTOCOL_VERSION + 99 });
    const msg = await client.waitControl('error');
    expect(msg.code).toBe('version');
  });

  it('createRoom → roomJoined z kodem i youId; host startuje mecz', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    const { joined } = await client.hostMatch();
    expect(joined.code).toHaveLength(4);
    expect(joined.youId).toBe(0);
    expect(joined.hostId).toBe(0);
  });

  it('klient lata samolotem symulowanym na serwerze (reaguje na input)', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    await client.hostMatch();

    // ~1 s pełnego ciągnięcia steru w górę, 60 ramek/s
    for (let seq = 1; seq <= 60; seq++) {
      client.sendInput(makeInput({ sequence: seq, pitchUp: 1, throttle: 1 }));
      await sleep(16);
    }
    await sleep(60); // domknij ostatnie snapshoty

    const me = localEntity(client.latestSnapshot);
    expect(me).toBeDefined();
    expect(client.latestSnapshot!.ackSeq).toBeGreaterThan(0); // serwer potwierdza inputy
    // pull-up: nos zadarty → składowa „w górę" wektora czołowego dodatnia
    const fwd = new Vector3(0, 0, 1).applyQuaternion(me!.orientation);
    expect(fwd.y).toBeGreaterThan(0.1);
  });

  it('spust w INPUT → serwer odsyła binarny event MUZZLE (faza 11, ogień end-to-end)', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    const { joined } = await client.hostMatch();

    // ~0,5 s trzymania spustu — serwer strzela wg kadencji i broadcastuje paczki MUZZLE
    for (let seq = 1; seq <= 30; seq++) {
      client.sendInput(makeInput({ sequence: seq, fire: true }));
      await sleep(16);
    }
    await sleep(60); // domknij ostatnie eventy

    const muzzle = client.events.find((e) => e.kind === 'muzzle');
    if (muzzle?.kind !== 'muzzle') throw new Error('serwer nie odesłał eventu MUZZLE');
    expect(muzzle.ownerId).toBe(joined.youId); // to MÓJ błysk
    expect(muzzle.groupShots).toEqual([8, 0]); // Spitfire: osiem karabinów, bez działek
  });

  it('spreparowane pakiety (zły rozmiar) odrzucone, serwer żyje i nadal symuluje', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    await client.hostMatch();

    // śmieci: za krótka ramka, potem zerowy wektor celu (zdegenerowany), potem poprawne inputy
    client.ws.send(new Uint8Array(5));
    client.ws.send(new Uint8Array(INPUT_BYTES)); // tag/typ = 0, aim = 0 → odrzucony przez walidację
    for (let seq = 1; seq <= 40; seq++) {
      client.sendInput(makeInput({ sequence: seq, pitchUp: 1 }));
      await sleep(16);
    }
    await sleep(60);

    const me = localEntity(client.latestSnapshot);
    expect(me).toBeDefined(); // serwer żyje i dalej śle snapshoty
    expect(client.latestSnapshot!.ackSeq).toBeGreaterThan(0); // poprawne inputy po śmieciach przeszły
  });

  it('za duża wiadomość zamyka tylko to połączenie, które ją wysłało', async () => {
    const port = await startServer();
    const honest = new TestClient(port);
    const flooder = new TestClient(port);
    await Promise.all([honest.open(), flooder.open()]);
    await honest.hostMatch();

    const closed = new Promise<number>((resolve) => flooder.ws.once('close', resolve));
    flooder.ws.send('x'.repeat(MAX_MESSAGE_BYTES + 1));
    expect(await closed).toBe(1009); // kod WebSocket „wiadomość za duża”

    honest.latestSnapshot = undefined;
    await sleep(150);
    expect(honest.latestSnapshot).toBeDefined();
  });

  it('rozłączenie klienta trzyma slot na reconnect, ale lobby nie wycieka', async () => {
    const port = await startServer();
    const client = new TestClient(port);
    await client.open();
    await client.hostMatch();
    await sleep(30);
    expect(server!.lobby.roomCount).toBe(1);

    client.ws.close();
    // slot trzymany na reconnect (okno 60 s) — pokój NIE znika natychmiast
    await sleep(50);
    expect(server!.lobby.roomCount).toBe(1);
  });
});

describe('limity serwera', () => {
  const closedWith = (client: TestClient): Promise<number> => new Promise((resolve) => client.ws.once('close', resolve));
  const at = (address: string): ClientOptions => ({ headers: { 'x-client-address': address } });

  it('nadmiarowe połączenie z jednego adresu dostaje powód i znika, a inne adresy wchodzą', async () => {
    const port = await startServer();
    const crowd = Array.from({ length: MAX_CONNECTIONS_PER_ADDRESS }, () => new TestClient(port, at('1.1.1.1')));
    await Promise.all(crowd.map((client) => client.open()));

    const extra = new TestClient(port, at('1.1.1.1'));
    const code = closedWith(extra);
    expect((await extra.waitControl('error')).code).toBe('tooManyConnections');
    expect(await code).toBe(1008);

    const stranger = new TestClient(port, at('2.2.2.2'));
    await stranger.open();
    await stranger.hostMatch();
    await crowd[0]!.hostMatch(); // obecni grają dalej

    crowd[1]!.ws.close();
    await closedWith(crowd[1]!);
    await sleep(20);
    const next = new TestClient(port, at('1.1.1.1'));
    await next.open();
    await next.hostMatch();
  });

  it('pełny serwer odmawia nowego pokoju, ale nie rozłącza', async () => {
    const port = await startServer();
    for (let i = 0; i < MAX_ROOMS; i++) server!.lobby.createRoom('as', `t${String(i)}`, { sendControl: () => {}, sendSnapshotBytes: () => {} });
    const client = new TestClient(port);
    await client.open();
    client.send({ t: 'hello', v: PROTOCOL_VERSION, nick: 'Ania' });
    client.send({ t: 'createRoom' });
    expect((await client.waitControl('error')).code).toBe('serverFull');
    client.send({ t: 'listRooms' });
    const { rooms } = await client.waitControl('roomList');
    client.send({ t: 'joinRoom', code: rooms[0]!.code });
    expect((await client.waitControl('roomJoined')).code).toBe(rooms[0]!.code);
  });

  it('milczące połączenie znika, a jego miejsce czeka na powrót; odpowiadające zostaje', async () => {
    const port = await startServer(40);
    const silent = new TestClient(port, { autoPong: false });
    const honest = new TestClient(port);
    await Promise.all([silent.open(), honest.open()]);
    const { welcome, joined } = await silent.hostMatch('Cichy');
    await honest.hostMatch();
    const code = closedWith(silent);
    expect(await code).toBe(1006); // zerwane bez pożegnania
    await sleep(200);
    expect(honest.ws.readyState).toBe(WebSocket.OPEN);

    const back = new TestClient(port);
    await back.open();
    back.send({ t: 'hello', v: PROTOCOL_VERSION, token: welcome.sessionToken });
    expect((await back.waitControl('roomJoined')).youId).toBe(joined.youId);
  });
});

describe('powtórki przez połączenie gry', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'powtorki-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true });
  });

  /** Walka z serwera, zapisana bez czekania na prawdziwy czas. */
  function record(pilotKey: string): string {
    const store = new ReplayStore(dir);
    const room = new GameRoom('ABCD');
    store.attach(room, TERRAIN_SEED);
    const pilotId = createHash('sha256').update(pilotKey).digest('hex').slice(0, 32);
    room.addPlayer('Ania', 'token', { pilotId, sendControl: () => {}, sendSnapshotBytes: () => {} });
    room.addBot('as');
    room.start();
    const scratch = new Uint8Array(4096);
    for (let t = 0; t < 40 * PHYSICS_HZ; t++) {
      room.step(FIXED_DT_S);
      if (t % 2 === 0) room.sendSnapshots(scratch);
    }
    room.abortMatch();
    return store.list(pilotId)[0]!.id;
  }

  async function connect(pilotKey?: string): Promise<TestClient> {
    server = createGameServer(0, { log: silentLog, recordDir: dir });
    const client = new TestClient(await server.ready);
    await client.open();
    client.send({ t: 'hello', v: PROTOCOL_VERSION, nick: 'Ania', pilotKey });
    await client.waitControl('welcome');
    return client;
  }

  it('gracz pobiera swoją powtórkę w całości i może ją usunąć', async () => {
    const key = '0123456789abcdef'.repeat(2);
    const id = record(key);
    const client = await connect(key);
    client.send({ t: 'listReplays' });
    const { recording, replays } = await client.waitControl('replayList');
    expect(recording).toBe(true);
    expect(replays.map((r) => r.id)).toEqual([id]);

    client.send({ t: 'getReplay', id });
    const { bytes } = await client.waitControl('replayStart');
    expect(bytes).toBe(replays[0]!.bytes);
    for (let i = 0; i < 200 && Buffer.concat(client.replay).length < bytes; i++) await sleep(10);
    const file = Buffer.concat(client.replay);
    expect(client.replay.length).toBeGreaterThan(1); // po kawałku
    expect(file.equals(readFileSync(join(dir, `${id}.walka`)))).toBe(true);
    expect(readRecording(file).snapshots.length).toBe(40 * SNAPSHOT_HZ);

    client.send({ t: 'deleteReplays', ids: [id] });
    await sleep(100);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('usunięcie całej listy powtórek mieści się w limicie wiadomości', async () => {
    const key = '0123456789abcdef'.repeat(2);
    const id = record(key);
    const client = await connect(key);
    // 300 MB nagrań po ok. 335 KB to ok. 940 numerów; prawdziwy jest na końcu, więc dojść musi cała wiadomość
    const others = Array.from({ length: 1000 }, (_, i) => `2026-12-27_20-11-56_${String(i).padStart(4, '0')}`);
    client.send({ t: 'deleteReplays', ids: [...others, id] });
    expect((await client.waitControl('replayList')).replays).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('bez klucza albo z cudzym nie widać i nie da się pobrać niczego', async () => {
    const id = record('0123456789abcdef'.repeat(2));
    const client = await connect('../../etc/passwd');
    client.send({ t: 'listReplays' });
    expect((await client.waitControl('replayList')).replays).toEqual([]);
    client.send({ t: 'deleteReplays', ids: [id] });
    client.send({ t: 'getReplay', id });
    expect((await client.waitControl('error')).code).toBe('noReplay');
    expect(readdirSync(dir)).toHaveLength(2);
  });
});
