import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENA_WARNING_DISTANCE_M, type KillCause } from '@air-combat/shared';
import { setLang, t } from '../i18n';
import { centreAlert, deathLabel, type AlertSituation } from './alerts';

beforeEach(() => setLang('pl'));

const NO_DEATH = { cause: null, module: null, landingCrash: null };
/** Gracz leci spokojnie daleko od krawędzi mapy. */
function situation(change: Partial<AlertSituation> = {}): AlertSituation {
  return { spectated: null, life: 'alive', downedShown: false, death: NO_DEATH, edgeM: 5000, landingHint: () => null, ...change };
}

describe('napis na środku ekranu', () => {
  /** Wszystko naraz, od najważniejszego; każdy krok zdejmuje to, co właśnie wygrało. */
  it('kolejność: obserwator, wrak, zestrzelenie, krawędź mapy, lądowanie', () => {
    const all = situation({
      spectated: { name: 'Jan', choices: 1 },
      life: 'dying',
      death: { ...NO_DEATH, cause: 'flak' },
      edgeM: 100,
      landingHint: () => 'landing.hint.gear',
    });
    expect(centreAlert(all)?.text).toBe('OBSERWUJESZ: Jan');
    const wreck = { ...all, spectated: null };
    expect(centreAlert(wreck)).toBeNull();
    const down: AlertSituation = { ...wreck, life: 'dead' };
    expect(centreAlert(down)).toEqual({ text: 'ZESTRZELONY', tone: 'is-bad' });
    const edge: AlertSituation = { ...down, life: 'alive' };
    expect(centreAlert(edge)).toEqual({ text: t('alert.arenaEdge', { m: '100' }), tone: 'is-warn' });
    expect(centreAlert({ ...edge, edgeM: 5000 })).toEqual({ text: t('landing.hint.gear'), tone: 'is-warn' });
    expect(centreAlert(situation())).toBeNull();
  });

  it('pasek po zestrzeleniu zastępuje napis', () => {
    expect(centreAlert(situation({ life: 'dead', downedShown: true }))).toBeNull();
  });

  it('obserwator: jak zmienić samolot, tylko gdy jest na co', () => {
    expect(centreAlert(situation({ spectated: { name: 'Jan', choices: 2 } }))?.text).toBe('OBSERWUJESZ: Jan   [LPM] zmień samolot');
    expect(centreAlert(situation({ spectated: { name: null, choices: 0 } }))).toEqual({ text: 'OBSERWUJESZ', tone: '' });
  });

  it('za krawędzią mapy odległość nie jest ujemna, a na progu napis już jest', () => {
    expect(centreAlert(situation({ edgeM: -3 }))?.text).toBe(t('alert.arenaEdge', { m: '0' }));
    expect(centreAlert(situation({ edgeM: ARENA_WARNING_DISTANCE_M }))).not.toBeNull();
    expect(centreAlert(situation({ edgeM: ARENA_WARNING_DISTANCE_M + 1 }))).toBeNull();
  });

  it('gotowość do startu jest zielona, a podpowiedzi nie liczy się, gdy coś ją zasłania', () => {
    expect(centreAlert(situation({ landingHint: () => 'landing.hint.ready' }))?.tone).toBe('is-good');
    const landingHint = vi.fn(() => null);
    centreAlert(situation({ life: 'dying', landingHint }));
    centreAlert(situation({ edgeM: 10, landingHint }));
    expect(landingHint).not.toHaveBeenCalled();
  });
});

describe('co stało się z samolotem', () => {
  const label = (cause: KillCause | null, change = {}) => deathLabel({ cause, module: 'SILNIK', landingCrash: 'ZA SZYBKO', ...change });

  it('strefa tylko przy zestrzeleniu, powód lądowania tylko przy rozbiciu', () => {
    expect(label('air')).toBe('ZESTRZELONY — SILNIK');
    expect(label('flak')).toBe('ZESTRZELONY — SILNIK');
    expect(label('ground')).toBe('ROZBITY — ZA SZYBKO');
    expect(label('collision')).toBe('KOLIZJA');
    expect(label('overheat')).toBe('POŻAR SILNIKA');
    expect(label('structure')).toBe('ROZPAD KONSTRUKCJI');
  });

  it('zanim serwer poda przyczynę, samolot jest zestrzelony', () => {
    expect(label(null, { module: null })).toBe('ZESTRZELONY');
    expect(label(null)).toBe('ZESTRZELONY — SILNIK');
  });
});
