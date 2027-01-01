import { ENGINE_HEAT_MAX, FLAP_DISABLE_WING_LEVEL, emplacementBasePositions, planeConfigOf, surfaceHeightM, type ZoneRole } from '@air-combat/shared';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { placeOnRunway } from '../../shared/src/testing/landing-probe';
import { GoldenMatch } from './golden-rig';

// Złote mecze (docs/refaktoryzacja-v2.md, S2). Zmieniony skrót przy refaktoryzacji pokoju oznacza błąd w refaktoryzacji; nowy wolno
// wpisać tylko po zamierzonej zmianie zachowania, fizyki, botów albo protokołu. Pierwszy różny etap mówi, gdzie szukać.

/** Miejsca z dala od dział i od strefy, każde na inny etap. */
const sky = (n: number): Vector3 => new Vector3(-8000 + n * 1500, 5000, 8000);
const ahead = (from: Vector3, m: number): Vector3 => from.clone().add(new Vector3(0, 0, m));
/** Postój w powietrzu dla tych, którzy czekają na swój etap. */
function park(m: GoldenMatch, id: number): void {
  const at = new Vector3(-8000 + id * 1500, 4000, -8000);
  m.hold(id, at, ahead(at, 100));
}

/** Strzelec 60 m za ofiarą, obaj przyklejeni do nieba; ogień aż do `until`. */
function shootDown(m: GoldenMatch, shooter: number, victim: number, place: Vector3, until: () => boolean): void {
  const target = ahead(place, 60);
  m.hold(shooter, place, target);
  m.hold(victim, target, ahead(target, 100));
  m.steer(shooter, () => ({ fire: true }));
  m.play(8, until);
  m.steer(shooter, () => ({}));
  m.play(1); // pociski w locie
  park(m, shooter);
  park(m, victim);
}

/** Jedno trafienie bez szkody: ofiara jest chroniona, a strzelec ma zasługę w jej późniejszej stracie. */
function scratch(m: GoldenMatch, shooter: number, victim: number, place: Vector3): void {
  m.shield(victim);
  const { damage } = m.entity(victim);
  const { health } = m.entity(victim);
  shootDown(m, shooter, victim, place, () => health.hp < health.maxHp || damage.levels.some((l) => l > 0));
}

const dead = (m: GoldenMatch, id: number) => () => m.state(id).life !== 'alive';

/** Trzech ludzi i boty na wszystkich poziomach walczą do końca, jeden na chwilę traci łącze; potem rewanż i przerwanie. */
function everyoneForThemselves(): GoldenMatch {
  const m = new GoldenMatch(7);
  const { room } = m;
  let [ania, jan, ola] = [0, 0, 0];
  m.stage('poczekalnia', () => {
    [ania, jan, ola] = [m.join('Ania'), m.join('Jan'), m.join('Ola')];
    m.observe('Ewa');
    room.broadcastChat(jan, 'cześć');
    room.applyRoomSettings({ mode: 'team', bots: 2, difficulty: 'latwy' });
    room.selectTeam(jan, 1);
    room.selectPlane(jan, 'bf109');
    room.selectPlane(ola, 'zero');
    const added = (team: number | null, level: 'normalny' | 'as', plane?: 'zero'): number => {
      room.hostAddBot(team, level, plane);
      return room.roomPlayers().at(-1)!.id;
    };
    const moved = added(0, 'normalny');
    room.hostEditBot(moved, 1, 'trudny');
    room.hostRemoveBot(added(1, 'as'));
    room.applyRoomSettings({ mode: 'ffa' });
    added(null, 'normalny');
    added(null, 'as', 'zero');
    room.setObserver(ola, true);
    room.setObserver(ola, false);
    room.setReady(jan, true);
    room.setOffscreenArrows(ola, true);
  });
  m.stage('start', () => {
    room.start();
    m.play(10);
  });
  m.stage('zerwanie łącza', () => {
    m.steer(jan, () => ({ fire: true }));
    m.play(0.5);
    m.drop(jan); // z wciśniętym spustem
    m.drop(ania); // gospodarzem zostaje kto inny
    m.play(4);
    m.comeBack(jan);
    m.comeBack(ania);
    m.play(1);
    m.comeBack(jan); // stare łącze jeszcze wisi
    m.steer(jan, null);
    m.play(1);
  });
  m.stage('walka', () => m.play(400, () => room.state === 'ended'));
  m.stage('rewanż', () => {
    m.play(1); // tabela: świat stoi
    room.start();
    // troje w jednej linii: Ania strzela, więc traci ochronę i obrywa od Jana, a Ola jest nietykalna przez 3 s
    const line = [sky(2), ahead(sky(2), 60), ahead(sky(2), 120)] as const;
    [jan, ania, ola].forEach((id, i) => {
      m.hold(id, line[i]!, ahead(line[i]!, 100));
      m.steer(id, () => ({ fire: id !== ola }));
    });
    m.play(4);
    for (const id of [jan, ania, ola]) {
      m.free(id);
      m.steer(id, null);
    }
    m.play(3);
  });
  m.stage('przerwanie', () => {
    room.abortMatch();
    m.play(1);
    room.start();
    m.play(5);
  });
  return m;
}

/** Każda przyczyna straty po kolei, z zasługą dla kogoś, kto wcześniej trafił; na końcu ginie ostatni z drużyny. */
function everyLoss(): GoldenMatch {
  const m = new GoldenMatch(11);
  const { room } = m;
  const guns = emplacementBasePositions(room.terrain);
  let [ania, ola, jan, piotr] = [0, 0, 0, 0];
  let [ours, theirs]: [number[], number[]] = [[], []];
  m.stage('start', () => {
    [ania, ola, jan, piotr] = [m.join('Ania'), m.join('Ola'), m.join('Jan'), m.join('Piotr')];
    room.applyRoomSettings({ mode: 'team' });
    for (const [id, team] of [[ania, 0], [ola, 0], [jan, 1], [piotr, 1]] as const) room.selectTeam(id, team);
    room.selectPlane(jan, 'bf109');
    room.selectPlane(ola, 'zero');
    for (const team of [0, 0, 1, 1, 1, 1]) room.hostAddBot(team, 'latwy', 'spitfire');
    const bots = room.roomPlayers().filter((p) => p.isBot);
    [ours, theirs] = [0, 1].map((team) => bots.filter((p) => p.faction === team).map((p) => p.id)) as [number[], number[]];
    room.start();
    const all = [ania, ola, jan, piotr, ...ours, ...theirs];
    m.shield(...all);
    for (const id of all) park(m, id);
    // Piotr leci od początku z przegrzanym silnikiem, żeby minuta do awarii minęła przy okazji
    m.steer(piotr, () => ((m.state(piotr).engineHeatFrac = ENGINE_HEAT_MAX), { throttle: 1, wep: true }));
    for (const id of [ania, ola, jan]) m.steer(id, () => ({}));
    for (const id of [...ours, ...theirs]) m.state(id).engineHeatFrac = ENGINE_HEAT_MAX; // botom nie szkodzi
    m.play(4); // mija ochrona po starcie
  });
  m.stage('swój trafia swego', () => {
    const [victim] = ours as [number];
    scratch(m, jan, victim, sky(0));
    m.unshield(victim);
    m.entity(victim).health.hp = 5;
    shootDown(m, ania, victim, sky(0), dead(m, victim));
  });
  m.stage('zestrzelenie', () => {
    const victim = theirs[0]!;
    scratch(m, ola, victim, sky(1));
    m.unshield(victim);
    m.entity(victim).health.hp = 5;
    shootDown(m, ania, victim, sky(1), dead(m, victim));
  });
  m.stage('urwane skrzydło', () => {
    const victim = theirs[1]!;
    scratch(m, ola, victim, sky(2));
    m.unshield(victim);
    const weakest: ZoneRole[] = ['wingL', 'wingR', 'cockpit'];
    planeConfigOf('spitfire').zones.forEach((zone, i) => {
      if (weakest.includes(zone.role)) m.damage(victim).zoneHp[i] = 1;
    });
    shootDown(m, ania, victim, sky(2), dead(m, victim));
    expect(m.entity(victim).health.hp).toBeGreaterThan(0);
  });
  m.stage('zderzenie', () => {
    const [a, b] = [ours[1]!, theirs[2]!];
    scratch(m, ania, b, sky(3));
    scratch(m, jan, a, sky(3));
    m.hold(a, sky(4), ahead(sky(4), 1));
    m.hold(b, ahead(sky(4), 5), sky(4));
    m.play(1, dead(m, a));
  });
  m.stage('działo', () => {
    const victim = theirs[3]!;
    scratch(m, ania, victim, sky(3));
    m.unshield(victim);
    m.entity(victim).health.hp = 30; // kilka trafień, więc liczy się rozrzut
    const over = guns[0]!.clone().add(new Vector3(350, 300, 0));
    m.hold(victim, over, ahead(over, 100), 1); // celuje z wyprzedzeniem, więc stojący ma nie mieć prędkości
    m.play(60, dead(m, victim));
  });
  m.stage('zniszczone działo', () => {
    const muzzle = guns[0]!.clone().setY(guns[0]!.y + 2.6);
    m.hold(ania, muzzle.clone().add(new Vector3(200, 120, 0)), muzzle);
    m.steer(ania, () => ({ fire: true }));
    m.play(10, () => m.seen.has('aaDestroyed'));
    m.steer(ania, () => ({}));
    park(m, ania);
  });
  m.stage('klapy', () => {
    m.unshield(jan);
    m.hold(jan, sky(5), ahead(sky(5), 100), 170);
    m.steer(jan, () => ({ flaps: 1 }));
    m.play(20, () => Math.max(...m.entity(jan).damage.levels) >= FLAP_DISABLE_WING_LEVEL);
    m.seen.add('urwane klapy');
    m.play(1);
    expect(m.state(jan).life).toBe('alive'); // po urwaniu klap skrzydła już nie słabną
  });
  m.stage('ziemia', () => {
    scratch(m, jan, ola, sky(6));
    m.free(ola);
    const [x, z] = [300, -2300];
    const ground = new Vector3(x, surfaceHeightM(room.terrain, x, z), z);
    m.place(ola, ground.clone().add(new Vector3(0, 60, -60)), ground);
    m.play(3, dead(m, ola));
  });
  m.stage('rozpad w nurkowaniu', () => {
    scratch(m, ania, jan, sky(5));
    m.unshield(jan);
    m.hold(jan, sky(5), ahead(sky(5), 100), 330);
    m.play(30, dead(m, jan));
    m.steer(jan, () => ({ fire: true })); // wrak gracza strzela do uderzenia
    m.play(1);
  });
  m.stage('przegrzanie', () => {
    scratch(m, ania, piotr, sky(6));
    m.hold(piotr, sky(6), ahead(sky(6), 100));
    m.play(60, () => m.damage(piotr).onFire);
    m.unshield(piotr);
    m.entity(piotr).health.hp = 10;
    m.play(10, dead(m, piotr));
  });
  m.stage('koniec', () => {
    m.play(20, () => room.state === 'ended');
    room.returnToWaiting();
    room.start(); // działo znów stoi
    m.play(2);
  });
  return m;
}

/** Bot sam przejmuje strefę, a ludzie po kolei lądują, wycofują się, dochodzą, giną i znikają. */
function zoneAndPeople(): GoldenMatch {
  const m = new GoldenMatch(3);
  const { room } = m;
  let [ania, jan, iza, bot, ola, piotr, kuba] = [0, 0, 0, 0, 0, 0, 0];
  m.stage('start', () => {
    [ania, jan, iza] = [m.join('Ania'), m.join('Jan'), m.join('Iza')];
    room.hostAddBot(null, 'normalny', 'bf109');
    bot = room.roomPlayers().at(-1)!.id;
    room.start();
    for (const id of [ania, jan, iza]) {
      park(m, id);
      m.steer(id, () => ({}));
    }
    m.play(4);
    scratch(m, jan, iza, sky(1));
    scratch(m, jan, ania, sky(1));
  });
  const onRunway = (id: number, alongM: number): void => {
    m.free(id);
    m.unshield(id);
    m.steer(id, () => ({ throttle: 0, gear: true, fire: true })); // na ziemi broń milczy
    placeOnRunway(m.state(id), planeConfigOf('spitfire'), room.terrain, alongM);
  };
  m.stage('wycofanie', () => {
    onRunway(ania, 0);
    onRunway(iza, 300);
    const above = m.state(ania).position.clone().add(new Vector3(0, 700, 0));
    m.place(bot, above, ahead(above, 100)); // widzi stojących i ma ich zostawić
    room.withdrawToLobby(jan);
    m.play(2);
    expect([m.state(jan).life, room.deathsOf(jan), room.livesOf(jan)]).toEqual(['dead', 0, 0]);
    m.seen.add('wycofanie');
  });
  m.stage('dołączenie', () => {
    [ola, piotr, kuba] = [m.join('Ola'), m.join('Piotr'), m.join('Kuba')];
    m.observe('Ewa');
    m.play(5, () => [ola, piotr, kuba].every((id) => m.state(id).life === 'alive'));
    for (const [i, id] of [ola, piotr, kuba].entries()) {
      const at = new Vector3(i * 300, 6000, 500); // sporna strefa
      m.shield(id);
      m.hold(id, at, ahead(at, 100));
      m.steer(id, () => ({}));
    }
    m.play(4);
  });
  m.stage('pożar', () => {
    m.unshield(kuba);
    m.entity(kuba).health.hp = 10;
    room.igniteForTest(kuba, ola);
    m.play(10, dead(m, kuba));
  });
  m.stage('obsługa', () => {
    for (const id of [ania, iza]) {
      m.entity(id).health.hp = 80;
      m.damage(id).zoneHp[0] = 1;
      m.state(id).fuelFrac = 0.3;
    }
    room.igniteForTest(ania, jan); // obsługa czeka, aż zgaśnie
    m.play(60, () => [ania, iza].every((id) => m.state(id).fuelFrac === 1));
    expect(m.entity(ania).health.hp).toBe(m.entity(ania).health.maxHp);
  });
  m.stage('ziemia po obsłudze', () => {
    // obsługa kasuje dawne trafienia, więc Jan nie ma już asysty
    const assists = room.assistsOf(jan);
    Object.assign(m.state(iza), { onGround: false, gearDown: false, gearFrac: 0 });
    const ground = new Vector3(300, surfaceHeightM(room.terrain, 300, -2300), -2300);
    m.place(iza, ground.clone().add(new Vector3(0, 60, -60)), ground);
    m.play(3, dead(m, iza));
    expect(room.assistsOf(jan)).toBe(assists);
  });
  m.stage('zderzenie w strefie', () => {
    m.play(120, () => Math.hypot(m.state(bot).position.x, m.state(bot).position.z) < 2500);
    m.hold(piotr, new Vector3(0, 6000, 505), new Vector3(0, 6000, 500));
    m.unshield(piotr);
    m.play(1, dead(m, piotr));
  });
  m.stage('wygaśnięcie', () => {
    m.drop(ola);
    m.play(61, () => m.seen.has('wygaśnięcie miejsca'));
  });
  m.stage('strefa', () => m.play(300, () => room.state === 'ended'));
  return m;
}

/** Same boty na dużym pierścieniu, z parami na „trudnym”; na końcu zepsuty stan jednego samolotu. */
function fiveOnFive(): GoldenMatch {
  const m = new GoldenMatch(5);
  const { room } = m;
  m.stage('walka', () => {
    m.observe('Ewa');
    room.applyRoomSettings({ mode: 'team' });
    const planes = ['spitfire', 'bf109', 'zero'] as const;
    for (let i = 0; i < 10; i++) room.hostAddBot(i % 2, i < 6 ? 'trudny' : 'as', planes[i % 3]);
    room.start();
    m.play(150);
  });
  m.stage('zawinięcie mapy', () => {
    const [a, b] = room.snapshotEntities().filter((e) => e.state.life === 'alive');
    m.place(a!.id, new Vector3(9999, 7000, 0), new Vector3(10000, 7000, 0));
    m.place(b!.id, new Vector3(0, 7000, 0), new Vector3(1, 7000, 0)); // między końcami mapy, ale nie na drodze
    m.play(1);
    expect([a!, b!].map((e) => e.state.life)).toEqual(['alive', 'alive']);
  });
  m.stage('strażnik NaN', () => {
    const victim = room.snapshotEntities().find((e) => e.state.life === 'alive')!;
    victim.state.position.x = NaN;
    m.play(5);
    expect(m.errors).toHaveLength(1);
    expect(victim.state.life).toBe('alive');
    m.errors.length = 0;
    m.seen.add('strażnik NaN');
  });
  return m;
}

const MATCHES = { everyoneForThemselves, everyLoss, zoneAndPeople, fiveOnFive };

const GOLDEN: Record<keyof typeof MATCHES, string[]> = {
  everyoneForThemselves: [
    'poczekalnia 611fad27e1ea',
    'start dbb980854a23',
    'zerwanie łącza 1d1136a31374',
    'walka 08b198cdb129',
    'rewanż 9b8d5d96d900',
    'przerwanie e02507cb3e64',
  ],
  everyLoss: [
    'start 417372215420',
    'swój trafia swego 60040a0fc8e4',
    'zestrzelenie 12d21fe208f8',
    'urwane skrzydło 4ca972532cf1',
    'zderzenie 36908f0d39eb',
    'działo 6538c26c5a67',
    'zniszczone działo 846cdf0d9300',
    'klapy fdc8ac2fe176',
    'ziemia 76a51dbab3e0',
    'rozpad w nurkowaniu 68bc4563a427',
    'przegrzanie f6abdf49f9a3',
    'koniec ba6dd1f04c5e',
  ],
  zoneAndPeople: [
    'start 2d594ce5ac15',
    'wycofanie a9b87feebd30',
    'dołączenie 85c0acba6ad5',
    'pożar 7fb00d3dd9cd',
    'obsługa 2d93190a1fb1',
    'ziemia po obsłudze c326548af95d',
    'zderzenie w strefie ef6e4395e110',
    'wygaśnięcie 835814d07512',
    'strefa b0f69a1f765a',
  ],
  fiveOnFive: [
    'walka e9d391e2b5b1',
    'zawinięcie mapy 14ea4bd8d850',
    'strażnik NaN 3f9022e0eb72',
  ],
};

describe('złote mecze', () => {
  const played = new Map<string, GoldenMatch>();

  it.each(Object.entries(MATCHES))('%s: te same bajty i wiadomości', (name, play) => {
    const match = play();
    played.set(name, match);
    expect(match.errors).toEqual([]); // pokój połyka wyjątki fizyki
    expect(match.fingerprints).toEqual(GOLDEN[name as keyof typeof MATCHES]);
  }, 60_000);

  it('razem przechodzą przez wszystko, czego mają pilnować', () => {
    const seen = new Set([...played.values()].flatMap((m) => [...m.seen]));
    const required = [
      'strata air', 'strata ground', 'strata collision', 'strata flak', 'strata overheat', 'strata structure',
      'tryb ffa', 'tryb team', 'rewanż', 'przerwanie', 'koniec score', 'koniec zone',
      'powrót do meczu', 'wygaśnięcie miejsca', 'wycofanie', 'dołączenie w trakcie', 'obserwator',
      'muzzle', 'hit', 'aaFire', 'aaDestroyed', 'urwane klapy', 'pożar', 'obsługa na lotnisku', 'strażnik NaN',
      'bot latwy', 'bot normalny', 'bot trudny', 'bot as',
    ];
    expect(required.filter((what) => !seen.has(what))).toEqual([]);
  });
});
