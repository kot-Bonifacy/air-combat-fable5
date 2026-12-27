import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  FIXED_DT_S,
  MSG_EVENT,
  RESPAWN_DELAY_S,
  SPITFIRE_MK2,
  decodeEvents,
  snapshotByteLength,
  type GameEvent,
  type InputFrame,
} from '@air-combat/shared';
import { aceWith, withLevels } from './frozen-ace';
import { GameRoom, type RoomMember } from './game-room';
import { MAX_BOTS_PER_ROOM } from './bot-manager';

// Boty na serwerze (faza-12.md). Bot jest pełnoprawną encją pokoju: lata, walczy, ginie,
// respawnuje i nalicza kredyt DOKŁADNIE tymi samymi ścieżkami co gracz (kryterium fazy:
// protokołowo nieodróżnialny). Testy ustawiają geometrię bezpośrednio (referencje ze
// snapshotEntities) i puszczają pełną pętlę room.step.

const dummyMember: RoomMember = { sendControl() {}, sendSnapshotBytes() {} };

let tokenSeq = 0;
function addHuman(room: GameRoom, nick = 'gracz'): number {
  return room.addPlayer(nick, `tok-${String(tokenSeq++)}`, dummyMember);
}

function input(over: Partial<InputFrame> = {}): InputFrame {
  return {
    sequence: 1,
    ackServerTick: 0,
    throttle: 0.9,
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

/** „Przykleja" pozę ŻYWEJ encji co tick (deterministyczna walka — jak w combat.test).
 *  iasMs = prędkość przelotowa POWYŻEJ progu zaniku efektu śmigła (R3, §6.5): przy iasMs=0 i gazie 0,9
 *  strzelec-człowiek dostawałby MAKSYMALny moment śmigła (realne „wiszenie na śmigle" ściągające nos)
 *  i pudłował — a ten rig ma testować kredyt zestrzelenia, nie celność przy zerowej prędkości. */
function repose(room: GameRoom, id: number, pos: [number, number, number], noseNegZ = false): void {
  const s = room.snapshotEntities().find((e) => e.id === id)?.state;
  if (!s || s.life !== 'alive') return;
  s.position.set(...pos);
  if (noseNegZ) s.orientation.set(0, 1, 0, 0); // 180° wokół Y → nos w −Z
  else s.orientation.identity();
  s.velocity.set(0, 0, 0);
  s.angularRates.pitch = 0;
  s.angularRates.roll = 0;
  s.angularRates.yaw = 0;
  s.iasMs = 120; // > fadeKmh każdego samolotu → efekt śmigła = 0 (czysta geometria ognia)
}

function lifeOf(room: GameRoom, id: number): string {
  const s = room.snapshotEntities().find((e) => e.id === id)?.state;
  return s?.life ?? 'brak';
}

describe('serwer — boty jako encje pokoju (faza 12)', () => {
  it('boty mają nick [BOT], są w snapshocie i latają po starcie; nigdy nie są hostem', () => {
    const room = new GameRoom('ABCD');
    const human = addHuman(room);
    const bots = [room.addBot('normalny'), room.addBot('normalny'), room.addBot('trudny')];

    expect(room.botCount).toBe(3);
    expect(room.humanCount).toBe(1);
    expect(room.hostId).toBe(human); // host = człowiek, nie bot
    // każdy bot widoczny na liście poczekalni z prefiksem [BOT]
    const players = room.roomPlayers();
    expect(players).toHaveLength(4);
    for (const id of bots) {
      expect(players.find((p) => p.id === id)?.nick).toMatch(/^\[BOT\] /);
    }
    // snapshot zawiera 4 encje (bot nieodróżnialny strukturalnie — ma stan i HP)
    expect(room.snapshotEntities()).toHaveLength(4);

    room.start();
    const before = new Map(
      bots.map((id) => [id, room.snapshotEntities().find((e) => e.id === id)!.state.position.clone()]),
    );
    for (let i = 0; i < 120; i++) room.step(FIXED_DT_S);
    for (const id of bots) {
      const now = room.snapshotEntities().find((e) => e.id === id)!.state.position;
      expect(now.distanceTo(before.get(id)!)).toBeGreaterThan(50); // bot faktycznie się poruszył
    }
  });

  it('bot zestrzeliwuje gracza → kredyt dla bota + event KILL z poprawnymi id', () => {
    const events: GameEvent[] = [];
    const recorder: RoomMember = {
      sendControl() {},
      sendSnapshotBytes(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (bytes.byteLength > 0 && view.getUint8(0) === MSG_EVENT) {
          for (const e of decodeEvents(view)) events.push(e);
        }
      },
    };
    const room = new GameRoom('ABCD');
    const victim = room.addPlayer('ofiara', 'tok-v', recorder);
    const bot = room.addBot('trudny');
    // bystander daleko: po śmierci ofiary wciąż żyją 2 frakcje (bot + widz) → mecz nie kończy się
    // eliminacją (P1) i event KILL zdąży się rozesłać przed końcem
    const bystander = room.addPlayer('widz', 'tok-w', dummyMember);
    room.start();
    const scratch = new Uint8Array(snapshotByteLength(8));

    // bot tuż za ogonem gracza (250 m, w stożku i zasięgu ognia); obaj przyklejeni co tick
    let ticks = 0;
    while (room.healthOf(victim) > 0 && ticks < 900) {
      repose(room, bot, [0, 5000, 0], false);
      repose(room, victim, [0, 5000, 250], false);
      repose(room, bystander, [9000, 5000, 0], false);
      room.step(FIXED_DT_S);
      room.sendSnapshots(scratch); // flush eventów do recordera (kanał kill feed)
      ticks++;
    }
    expect(room.healthOf(victim)).toBe(0);
    expect(room.killsOf(bot)).toBe(1);
    const kill = events.find((e) => e.kind === 'kill');
    if (kill?.kind !== 'kill') throw new Error('brak eventu KILL');
    expect(kill.killerId).toBe(bot);
    expect(kill.victimId).toBe(victim);
    expect(kill.cause).toBe('air');
  });

  it('gracz zestrzeliwuje bota → kredyt gracza, a bot NIE respawnuje (1 życie jak SP)', () => {
    const room = new GameRoom('ABCD');
    const shooter = addHuman(room, 'as');
    const bot = room.addBot('latwy');
    // bystander daleko: po śmierci bota wciąż żyją 2 frakcje → mecz trwa (brak eliminacji),
    // więc da się zaobserwować, że bot NIE wraca do gry (P1: eliminacja w obu trybach)
    const bystander = addHuman(room, 'widz');
    room.start();
    room.applyInput(shooter, input({ fire: true }));

    // engagement z dala od strefy (x=6 km), widz po drugiej stronie areny
    const sPos: [number, number, number] = [6000, 5000, 0];
    const botPos: [number, number, number] = [6000, 5000, 250];
    const wPos: [number, number, number] = [-9000, 5000, 0];
    let ticks = 0;
    while (room.healthOf(bot) > 0 && ticks < 900) {
      repose(room, shooter, sPos, false);
      repose(room, bot, botPos, false);
      repose(room, bystander, wPos, false);
      room.step(FIXED_DT_S);
      ticks++;
    }
    expect(room.healthOf(bot)).toBe(0);
    expect(room.killsOf(shooter)).toBe(1);
    expect(lifeOf(room, bot)).toBe('dying'); // zestrzelony w powietrzu → spadający wrak (faza 15)
    expect(room.livesOf(bot)).toBe(0); // zużył jedyne życie (P1)

    // przyspiesz opadanie wraku do ziemi → 'dead'; mecz trwa (shooter + widz żyją)
    const wreck = room.snapshotEntities().find((e) => e.id === bot)!.state;
    wreck.position.set(0, 40, 0);
    wreck.velocity.set(0, -30, 0);
    let fall = 0;
    while (lifeOf(room, bot) === 'dying' && fall < 200) {
      repose(room, shooter, sPos, false);
      repose(room, bystander, wPos, false);
      room.step(FIXED_DT_S);
      fall++;
    }
    expect(lifeOf(room, bot)).toBe('dead'); // wrak uderzył w ziemię

    // odczekaj PONAD okno respawnu — bot NIE wraca do gry (brak żyć, parytet z SP). Po RESPAWN_DELAY_S
    // cykl życia przechodzi dead→'respawning', ale spawn() jest zbramkowany canRespawn → utknie tam
    // (jak SP/drużynowy dla wyeliminowanych); kluczowe: nigdy nie wraca do 'alive'.
    const respawnTicks = Math.ceil(RESPAWN_DELAY_S / FIXED_DT_S) + 30;
    for (let i = 0; i < respawnTicks; i++) {
      repose(room, shooter, sPos, false);
      repose(room, bystander, wPos, false);
      room.step(FIXED_DT_S);
    }
    expect(lifeOf(room, bot)).not.toBe('alive'); // brak respawnu — nigdy nie wraca do gry
    expect(room.livesOf(bot)).toBe(0);
    expect(SPITFIRE_MK2.hpPool).toBeGreaterThan(0); // sanity (import wciąż używany)
  });

  it('boty walczą ZE SOBĄ: w pojedynku czołowym pada kredyt zestrzelenia botowi', () => {
    const room = new GameRoom('ABCD');
    addHuman(room); // host-człowiek (pokój wymaga człowieka, bot nie lata sam z lobby)
    const a = room.addBot('trudny');
    const b = room.addBot('trudny');
    room.start();

    // pojedynek czołowy 200 m: A nosem +Z ku B, B nosem −Z ku A (oba w zasięgu/stożku ognia)
    let ticks = 0;
    while (room.healthOf(a) > 0 && room.healthOf(b) > 0 && ticks < 1200) {
      repose(room, a, [0, 5000, 0], false);
      repose(room, b, [0, 5000, 200], true);
      room.step(FIXED_DT_S);
      ticks++;
    }
    // przynajmniej jeden bot zestrzelił drugiego (zwykle remis → obaj po 1)
    expect(room.killsOf(a) + room.killsOf(b)).toBeGreaterThanOrEqual(1);
    expect(Math.min(room.healthOf(a), room.healthOf(b))).toBe(0);
  });
});

describe('serwer — bot „as" na WEP (2026-07-12)', () => {
  /** Bot goni gracza 600 m przed sobą (engage = pełny gaz). As zgłasza WEP → stepBot
   *  ustawia state.wepActive tą samą bramką co input gracza; normalny nie zna WEP. */
  function wepInChase(difficulty: 'as' | 'normalny'): boolean {
    const room = new GameRoom('ABCD');
    const human = addHuman(room);
    const botId = room.addBot(difficulty, 'spitfire'); // Spitfire: wepBoostFrac > 0
    room.start();
    const bot = room.snapshotEntities().find((e) => e.id === botId)!.state;
    bot.position.set(0, 3000, 0);
    bot.orientation.identity(); // nos +Z — prosto na cel
    bot.velocity.set(0, 0, 130);
    bot.iasMs = 130;
    for (let i = 0; i < 30; i++) {
      repose(room, human, [0, 3000, 600]); // cel ucieka ogonem do bota (pościg, nie czołówka)
      room.step(FIXED_DT_S);
    }
    return bot.wepActive;
  }

  it('as w pościgu jedzie na WEP (wepActive), normalny nigdy', () => {
    expect(wepInChase('as')).toBe(true);
    expect(wepInChase('normalny')).toBe(false);
  });
});

describe('serwer — koordynacja skrzydłowych botów „as" (2026-07-19)', () => {
  /** Pokój drużynowy: 2 sojusznicze asy (team 0) + wróg (team 1) + host odsunięty daleko. */
  function wingRoom(): { room: GameRoom; ace1: number; ace2: number; enemy: number; host: number } {
    const room = new GameRoom('WING');
    const host = addHuman(room, 'host');
    room.applyRoomSettings({ mode: 'team' });
    // „trudny” koordynuje się jak as, ale bez zawahania, więc role są znane od pierwszego ticku
    const ace1 = room.addBot('trudny', 'spitfire', 0);
    const ace2 = room.addBot('trudny', 'spitfire', 0);
    const enemy = room.addBot('normalny', 'bf109', 1);
    room.start();
    return { room, ace1, ace2, enemy, host };
  }

  it('bliższy as z amunicją zostaje liderem, drugi skrzydłowym wskazującym na lidera', () => {
    const { room, ace1, ace2, enemy, host } = wingRoom();
    repose(room, host, [12000, 5000, 0]); // host poza zasięgiem wykrycia (nie jest celem asów)
    repose(room, enemy, [0, 5000, 0]);
    repose(room, ace1, [0, 5000, 300]); // 300 m od wroga → bliżej
    repose(room, ace2, [0, 5000, 800]); // 800 m od wroga → dalej
    room.step(FIXED_DT_S);
    expect(room.wingRoleOf(ace1)).toBe('leader');
    expect(room.wingRoleOf(ace2)).toBe('wingman');
    expect(room.wingLeaderOf(ace2)).toBe(ace1);
  });

  it('gdy lider oddali się od wroga > ~1 km, skrzydłowy przejmuje rolę lidera', () => {
    const { room, ace1, ace2, enemy, host } = wingRoom();
    repose(room, host, [12000, 5000, 0]);
    repose(room, enemy, [0, 5000, 0]);
    repose(room, ace1, [0, 5000, 300]);
    repose(room, ace2, [0, 5000, 800]);
    room.step(FIXED_DT_S); // ace1 = lider
    expect(room.wingRoleOf(ace1)).toBe('leader');

    // lider odlatuje na 1300 m (> handoff), skrzydłowy zostaje bliżej → przejęcie
    repose(room, host, [12000, 5000, 0]);
    repose(room, enemy, [0, 5000, 0]);
    repose(room, ace1, [0, 5000, 1300]);
    repose(room, ace2, [0, 5000, 700]);
    room.step(FIXED_DT_S);
    expect(room.wingRoleOf(ace2)).toBe('leader');
    expect(room.wingRoleOf(ace1)).toBe('wingman');
    expect(room.wingLeaderOf(ace1)).toBe(ace2);
  });

  it('role liczą się z celów, które asy naprawdę wybrały, a nie z najbliższych wrogów', () => {
    const { room, ace1, ace2, enemy, host } = wingRoom();
    // za plecami asa nr 1 jest bliższy wróg, ale oba asy mają przed nosem tego samego dalszego
    const hold = (): void => {
      repose(room, enemy, [0, 5000, 900]);
      repose(room, ace1, [0, 5000, 300]);
      repose(room, ace2, [0, 5000, 100]);
      repose(room, host, [0, 5000, -150], true);
    };
    for (let i = 0; i < 12; i++) {
      hold();
      room.step(FIXED_DT_S);
    }
    expect(room.wingRoleOf(ace1)).toBe('leader'); // wg najbliższego wroga (host) liderem byłby as nr 2
    expect(room.wingRoleOf(ace2)).toBe('wingman');
  });

  it('as, który jeszcze się waha, nie dostaje roli', () => withLevels({ as: aceWith({ wingmanRangeM: 1000 }) }, () => {
    // as ma od T4 koordynację wyłączoną; tu włączona, bo tylko on się waha
    const room = new GameRoom('WING');
    const host = addHuman(room, 'host');
    room.applyRoomSettings({ mode: 'team' });
    const ace1 = room.addBot('as', 'spitfire', 0);
    const ace2 = room.addBot('as', 'spitfire', 0);
    const enemy = room.addBot('normalny', 'bf109', 1);
    room.start();
    const hold = (ace2Z: number, seconds: number): void => {
      for (let t = 0; t < seconds / FIXED_DT_S; t++) {
        repose(room, host, [9000, 5000, 0]);
        repose(room, enemy, [0, 5000, 0]);
        repose(room, ace1, [0, 5000, 1500]);
        repose(room, ace2, [0, 5000, ace2Z]);
        room.step(FIXED_DT_S);
      }
    };
    const roles = (): string[] => [room.wingRoleOf(ace1), room.wingRoleOf(ace2)];
    hold(5000, 3); // as nr 2 jest za daleko, żeby widzieć wroga
    expect(roles()).toEqual(['none', 'none']);
    hold(1200, 1.5); // bliżej niż nr 1, ale jeszcze się waha, więc nie przejmuje ataku
    expect(roles()).toEqual(['none', 'none']);
    hold(1200, 1);
    expect(roles()).toEqual(['wingman', 'leader']);
  }));

  it('FFA: asy NIE koordynują się (są rywalami, nie sojusznikami)', () => {
    const room = new GameRoom('FFA0');
    const host = addHuman(room, 'host');
    const ace1 = room.addBot('trudny', 'spitfire');
    const ace2 = room.addBot('trudny', 'spitfire');
    const enemy = room.addBot('normalny', 'bf109');
    room.start();
    repose(room, host, [12000, 5000, 0]);
    repose(room, enemy, [0, 5000, 0]);
    repose(room, ace1, [0, 5000, 300]);
    repose(room, ace2, [0, 5000, 800]);
    room.step(FIXED_DT_S);
    expect(room.wingRoleOf(ace1)).toBe('none');
    expect(room.wingRoleOf(ace2)).toBe('none');
  });
});

describe('serwer — wydajność botów (faza-12.md: 1 gracz + 7 botów < 50% budżetu ticku)', () => {
  it('1 gracz + 7 botów: 10 s symulacji mieści się w budżecie czasu ticku', () => {
    const room = new GameRoom('ABCD');
    const human = addHuman(room, 'gracz');
    expect(MAX_BOTS_PER_ROOM).toBe(7);
    for (let i = 0; i < MAX_BOTS_PER_ROOM; i++) room.addBot('trudny');
    room.start();
    room.applyInput(human, input({ fire: true }));

    // ciasny klaster 600 m na 5 km: wszyscy od razu w zasięgu wykrycia → boty myślą, manewrują
    // i strzelają (najgorszy realny przypadek: pełen potok AI + pula pocisków + hit detection)
    const entities = room.snapshotEntities();
    const fwdZ = new Vector3(0, 0, 1);
    entities.forEach((e, k) => {
      const angle = (k / entities.length) * Math.PI * 2;
      e.state.position.set(Math.cos(angle) * 600, 5000, Math.sin(angle) * 600);
      e.state.velocity.set(-Math.cos(angle) * 150, 0, -Math.sin(angle) * 150); // nosem do środka
      e.state.orientation.setFromUnitVectors(fwdZ, e.state.velocity.clone().normalize());
      e.state.iasMs = 150;
    });

    const TICKS = 600; // 10 s @ 60 Hz
    const t0 = performance.now();
    for (let i = 0; i < TICKS; i++) room.step(FIXED_DT_S);
    const msPerTick = (performance.now() - t0) / TICKS;

    // budżet 60 Hz = 16,7 ms/tick; kryterium fazy: < 50% = 8,3 ms. Próg testu luźny (CI bywa
    // wolne), realny pomiar dev grubo poniżej — patrz memory fazy 12.
    console.info(`[faza12] 1 gracz + 7 botów: ${msPerTick.toFixed(3)} ms/tick`);
    expect(msPerTick).toBeLessThan(5);
    expect(room.botCount).toBe(7);
  });
});
