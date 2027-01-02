import { beforeEach, describe, expect, it } from 'vitest';
import type { KillCause, ReplaySummary } from '@air-combat/shared';
import { setLang } from '../i18n';
import { ReplayDownload } from './replay-download';
import { replayMarks } from './replay-marks';
import type { KillMark } from './replay-timeline';

beforeEach(() => setLang('pl'));

const replay = (id: string) => ({ id }) as unknown as ReplaySummary;

describe('pobieranie powtórki', () => {
  it('składa plik z kawałków i podaje postęp', () => {
    const download = new ReplayDownload();
    download.start(replay('a'));
    expect(download.receive(new Uint8Array([1]))).toBeNull(); // jeszcze bez zapowiedzi
    download.announce('a' as unknown as ReplaySummary['id'], 4);
    expect(download.receive(new Uint8Array([1, 2, 3]))).toEqual({ done: 0.75, ready: null });
    expect(download.active).toBe(true);
    expect(download.receive(new Uint8Array([4]))).toEqual({ done: 1, ready: { summary: replay('a'), file: new Uint8Array([1, 2, 3, 4]) } });
    expect(download.active).toBe(false);
  });

  it('kawałki poprzednio wybranej i przerwanej powtórki przepadają, a za długi plik to błąd', () => {
    const download = new ReplayDownload();
    const id = (s: string): ReplaySummary['id'] => s as unknown as ReplaySummary['id'];
    download.start(replay('b'));
    download.announce(id('a'), 2);
    expect(download.receive(new Uint8Array([1]))).toBeNull();
    download.announce(id('b'), 2);
    expect(() => download.receive(new Uint8Array(3))).toThrow(RangeError);
    download.cancel();
    expect(download.receive(new Uint8Array([1]))).toBeNull();
  });
});

describe('straty na osi czasu', () => {
  const pilots = [
    { id: 1, nick: 'Ania', isBot: false, faction: 0 },
    { id: 2, nick: '[BOT] Kos', isBot: true, faction: 0 },
    { id: 3, nick: '[BOT] Sęp', isBot: true, faction: 1 },
  ] as ReplaySummary['pilots'];
  const loss = (killerId: number, victimId: number, cause: KillCause): KillMark => ({ timeS: 5, kill: { kind: 'kill', killerId, victimId, cause } });
  const losses = [loss(1, 3, 'air'), loss(3, 2, 'air'), loss(0, 3, 'ground'), loss(0, 1, 'flak'), loss(1, 2, 'air')];

  it('zielone zestrzelenia wrogów, czerwone straty swoich, także od własnego ognia, reszta bez barwy', () => {
    const marks = replayMarks(losses, { pilots, youId: 1 });
    expect(marks.map((m) => m.tone)).toEqual(['good', 'bad', 'plain', 'bad', 'bad']);
    expect(marks.map((m) => m.label)).toEqual(['Ania → Sęp', 'Sęp → Kos', 'Sęp — rozbicie', 'Ania — ostrzał z ziemi', 'Ania → Kos']);
  });

  it('u widza wszystkie bez barwy', () => {
    expect(new Set(replayMarks(losses, { pilots, youId: null }).map((m) => m.tone))).toEqual(new Set(['plain']));
  });
});
