import { beforeEach, describe, expect, it } from 'vitest';
import { setLang, t } from '../i18n';
import { menuStatus, refusalText, troubleMessage } from './session-texts';

beforeEach(() => setLang('pl'));

describe('połączenie słowami', () => {
  it('pasek menu: ping dopiero, gdy jest zmierzony', () => {
    expect(menuStatus('Ania', null)).toBe(`Ania  ·  ${t('menu.offline')}`);
    expect(menuStatus('Ania', { status: 'closed', rttMs: 20 })).toBe(`Ania  ·  ${t('menu.offline')}`);
    expect(menuStatus('Ania', { status: 'connecting', rttMs: 0 })).toBe(`Ania  ·  ${t('menu.connecting')}`);
    expect(menuStatus('Ania', { status: 'connected', rttMs: 0 })).toBe(`Ania  ·  ${t('menu.connected')}`);
    expect(menuStatus('Ania', { status: 'connected', rttMs: 20 })).toContain(t('menu.ping', { ms: 20 }));
  });

  it('w czasie ponawiania nie ma przycisku, po poddaniu się jest', () => {
    const reload = (): void => {};
    const retrying = troubleMessage({ kind: 'retrying', leftS: 7 }, false, reload);
    expect(retrying.action).toBeUndefined();
    expect(retrying.text).toBe(t('conn.reconnectingMsg', { s: 7 }));
    expect(troubleMessage({ kind: 'retrying', leftS: 7 }, true, reload).text).toBe(t('conn.reconnectingWatching', { s: 7 }));
    expect(troubleMessage({ kind: 'closed', text: 'padło' }, false, reload)).toEqual({
      title: t('conn.closedHead'),
      text: 'padło',
      action: { label: t('conn.reconnect'), run: reload },
    });
  });

  it('odmowa w języku gracza, a nieznany kod słowami serwera', () => {
    setLang('en');
    expect(refusalText('full', 'pokój pełny')).toBe(t('error.full'));
    expect(refusalText('serverFull', 'serwer pełny')).toBe(t('error.serverFull'));
    expect(refusalText('nowy', 'coś innego')).toBe('coś innego');
  });
});
