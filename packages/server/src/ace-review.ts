import {
  PHYSICS_HZ,
  amIOnTargetTail,
  computeGeometry,
  createGeometry,
  decodeSnapshot,
  getForward,
  nearestToroidalImage,
  type EntitySnapshot,
  type KillCause,
  type PlaneType,
  type Recording,
  type RoomPlayer,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { FIGHT_RANGE_M } from './level-probe';

// Walki asa z ludźmi czytane z nagrań (docs/bot-as-v3.md, T7): bilans, celność i sytuacje, w których as ginie. W nagraniu są tylko
// położenia i zdarzenia, więc nie widać, co as zamierzał; każda strata ma chwilę, od której warto obejrzeć powtórkę.

/** Pozycja na ogonie: nos w cel i cel ogonem do napastnika, oba w tym stożku. */
const TAIL_CONE_RAD = (45 * Math.PI) / 180;
/** Trafienia zabójcy starsze niż tyle [s] przed stratą to już osobny epizod. */
const EPISODE_S = 10;
/** Tyle sekund przed pierwszym trafieniem liczy się, kto siedział komu na ogonie. */
const LEAD_IN_S = 5;
/** As „strzelał”, jeśli zrobił to najdawniej tyle sekund przed trafieniem. */
const FIRING_S = 0.5;
const FRONT_ASPECT_RAD = (120 * Math.PI) / 180;
const REAR_ASPECT_RAD = (60 * Math.PI) / 180;

/** Skąd przyszedł ogień, od strony trafionego. */
export type AttackSide = 'z przodu' | 'z boku' | 'z tyłu';

/** Kąt 0 = strzelec za ogonem celu, π = nos w nos (`AirCombatGeometry.aspectRad`). */
export function attackSide(aspectRad: number): AttackSide {
  if (aspectRad > FRONT_ASPECT_RAD) return 'z przodu';
  return aspectRad < REAR_ASPECT_RAD ? 'z tyłu' : 'z boku';
}

/** Położenie pary w jednej chwili, od strony strzelca. */
interface Moment {
  atS: number;
  rangeM: number;
  aspectRad: number;
  shooterKmh: number;
  victimKmh: number;
  /** Dodatnie = strzelec wyżej. */
  shooterAboveM: number;
}

export interface AceLoss {
  /** Chwila straty od początku nagrania [s]. */
  atS: number;
  cause: KillCause;
  ace: PlaneType;
  /** Człowiek, który trafiał asa w ostatnich 10 s; null, gdy żaden. Przy `cause` 'air' to on strącił. */
  by: { nick: string; plane: PlaneType } | null;
  /** Pierwsze trafienie tej serii; null, gdy człowiek w asa nie trafił. */
  first: (Moment & { side: AttackSide }) | null;
  hits: number;
  /** As strzelał, gdy dostał pierwsze trafienie. */
  aceFiring: boolean;
  /** Ile z 5 s przed pierwszym trafieniem człowiek siedział asowi na ogonie, a as jemu. */
  humanTailS: number;
  aceTailS: number;
  /** Strzelał już wrak człowieka. */
  byWreck: boolean;
}

export interface AceReview {
  /** Nagrania, w których as i człowiek byli po przeciwnych stronach. */
  fights: number;
  /** Wszystkie strzały i trafienia asów oraz ludzi walczących przeciw nim, także do innych celów. */
  aceShots: number;
  aceHits: number;
  humanShots: number;
  humanHits: number;
  /** Straty ludzi: od ognia asa albo bez strzelca (ziemia, zderzenie…); wtedy `ace` jest null. */
  wins: { cause: KillCause; ace: PlaneType | null; human: PlaneType }[];
  losses: AceLoss[];
  /** Łączny czas par w zasięgu walki [s] i z tego czas na ogonie przeciwnika. */
  contactS: number;
  aceTailS: number;
  humanTailS: number;
}

interface Hit extends Moment {
  shooterId: number;
  aceFiring: boolean;
}

const geom = createGeometry();
const image = new Vector3();
const forwardA = new Vector3();
const forwardB = new Vector3();

function onTail(a: EntitySnapshot, b: EntitySnapshot): boolean {
  nearestToroidalImage(b.position, a.position, image);
  computeGeometry(a.position, getForward(a.orientation, forwardA), a.velocity, image, getForward(b.orientation, forwardB), b.velocity, geom);
  return amIOnTargetTail(geom, TAIL_CONE_RAD, FIGHT_RANGE_M);
}

function momentOf(shooter: EntitySnapshot, victim: EntitySnapshot, atS: number): Moment {
  onTail(shooter, victim);
  return {
    atS,
    rangeM: geom.rangeM,
    aspectRad: geom.aspectRad,
    shooterKmh: shooter.velocity.length() * 3.6,
    victimKmh: victim.velocity.length() * 3.6,
    shooterAboveM: shooter.position.y - victim.position.y,
  };
}

/** `opponent` wybiera przeciwników asa; domyślnie ludzie. */
export function reviewAce(recording: Recording, opponent: (p: RoomPlayer) => boolean = (p) => !p.isBot): AceReview {
  const review: AceReview = {
    fights: 0, aceShots: 0, aceHits: 0, humanShots: 0, humanHits: 0, wins: [], losses: [], contactS: 0, aceTailS: 0, humanTailS: 0,
  };
  const { snapshots, events, controls } = recording;
  const roster = new Map<number, RoomPlayer>();
  for (const { value } of controls) if (value.t === 'roomUpdate') for (const p of value.players) roster.set(p.id, p);
  const aces = [...roster.values()].filter((p) => p.isBot && p.botDifficulty === 'as');
  const pairs = aces.flatMap((ace) =>
    [...roster.values()].filter((p) => p.id !== ace.id && p.faction !== ace.faction && opponent(p)).map((human) => ({ ace, human, tail: [] as TailTime[] })),
  );
  if (pairs.length === 0) return review;
  review.fights = 1;
  const aceIds = new Set(pairs.map((p) => p.ace.id));
  const humanIds = new Set(pairs.map((p) => p.human.id));

  const hits = new Map<number, Hit[]>();
  const lastShotS = new Map<number, number>();
  const firstTick = snapshots[0]?.tick ?? 0;
  let previousS = 0;
  let nextEvent = 0;
  snapshots.forEach(({ tick, view }, at) => {
    const nowS = (tick - firstTick) / PHYSICS_HZ;
    const stepS = nowS - previousS;
    previousS = nowS;
    const planes = new Map(decodeSnapshot(view).entities.map((e) => [e.id, e]));
    for (const { ace, human, tail } of pairs) {
      const a = planes.get(ace.id);
      const h = planes.get(human.id);
      if (a?.life !== 'alive' || h?.life !== 'alive' || a.onGround || h.onGround) continue;
      const aceTail = onTail(a, h);
      if (geom.rangeM > FIGHT_RANGE_M) continue;
      const humanTail = onTail(h, a);
      review.contactS += stepS;
      if (aceTail) review.aceTailS += stepS;
      if (humanTail) review.humanTailS += stepS;
      if (aceTail || humanTail) tail.push({ atS: nowS, stepS, byAce: aceTail });
    }
    // zdarzenia nagrywają się tuż po snapshocie, do którego należą
    for (; events[nextEvent]?.at === at; nextEvent++) {
      for (const ev of events[nextEvent]?.value ?? []) {
        if (ev.kind === 'muzzle') {
          const shots = ev.groupShots[0] + ev.groupShots[1];
          lastShotS.set(ev.ownerId, nowS);
          if (aceIds.has(ev.ownerId)) review.aceShots += shots;
          else if (humanIds.has(ev.ownerId)) review.humanShots += shots;
        } else if (ev.kind === 'hit') {
          if (aceIds.has(ev.shooterId)) review.aceHits++;
          else if (humanIds.has(ev.shooterId)) review.humanHits++;
          const shooter = planes.get(ev.shooterId);
          const victim = planes.get(ev.victimId);
          if (!aceIds.has(ev.victimId) || !humanIds.has(ev.shooterId) || !shooter || !victim) continue;
          const list = hits.get(ev.victimId) ?? [];
          hits.set(ev.victimId, list);
          const aceFiring = nowS - (lastShotS.get(ev.victimId) ?? -Infinity) <= FIRING_S;
          list.push({ ...momentOf(shooter, victim, nowS), shooterId: ev.shooterId, aceFiring });
        } else if (ev.kind === 'kill') {
          const victim = roster.get(ev.victimId);
          if (!victim) continue;
          if (humanIds.has(victim.id)) {
            // przy innych przyczynach numer sprawcy nic nie znaczy
            const killer = ev.cause === 'air' ? roster.get(ev.killerId) : undefined;
            if (ev.cause === 'air' && !(killer && aceIds.has(killer.id))) continue; // strącił go kto inny
            review.wins.push({ cause: ev.cause, ace: killer?.planeType ?? null, human: victim.planeType });
          } else if (aceIds.has(victim.id)) {
            const recent = (hits.get(victim.id) ?? []).filter((h) => nowS - h.atS <= EPISODE_S);
            hits.delete(victim.id);
            const byId = ev.cause === 'air' ? ev.killerId : recent.at(-1)?.shooterId;
            // asa strącił inny bot
            if (ev.cause === 'air' && !humanIds.has(ev.killerId)) continue;
            const by = byId === undefined ? undefined : roster.get(byId);
            const own = recent.filter((h) => h.shooterId === byId);
            const first = own[0];
            const leadIn = pairs
              .find((p) => p.ace.id === victim.id && p.human.id === byId)
              ?.tail.filter((t) => first && t.atS <= first.atS && t.atS > first.atS - LEAD_IN_S);
            const tailS = (byAce: boolean): number => (leadIn ?? []).reduce((sum, t) => sum + (t.byAce === byAce ? t.stepS : 0), 0);
            review.losses.push({
              atS: nowS,
              cause: ev.cause,
              ace: victim.planeType,
              by: by ? { nick: by.nick, plane: by.planeType } : null,
              first: first ? { ...first, side: attackSide(first.aspectRad) } : null,
              hits: own.length,
              aceFiring: first?.aceFiring ?? false,
              humanTailS: tailS(false),
              aceTailS: tailS(true),
              byWreck: byId !== undefined && ev.cause === 'air' && planes.get(byId)?.life !== 'alive',
            });
          }
        }
      }
    }
  });
  return review;
}

interface TailTime {
  atS: number;
  stepS: number;
  byAce: boolean;
}

/** Suma wielu nagrań; chwile strat zostają z własnych plików, więc szczegóły trzeba wypisać osobno. */
export function totalReview(reviews: readonly AceReview[]): AceReview {
  const sum = (of: (r: AceReview) => number): number => reviews.reduce((s, r) => s + of(r), 0);
  return {
    fights: sum((r) => r.fights),
    aceShots: sum((r) => r.aceShots),
    aceHits: sum((r) => r.aceHits),
    humanShots: sum((r) => r.humanShots),
    humanHits: sum((r) => r.humanHits),
    wins: reviews.flatMap((r) => r.wins),
    losses: reviews.flatMap((r) => r.losses),
    contactS: sum((r) => r.contactS),
    aceTailS: sum((r) => r.aceTailS),
    humanTailS: sum((r) => r.humanTailS),
  };
}
