import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '../i18n';
import { NetClient } from './net-client';

class FakeSocket extends EventTarget {
  static last: FakeSocket;
  binaryType = '';
  constructor() {
    super();
    FakeSocket.last = this;
  }
  send(): void {}
  receive(msg: object): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(msg) }));
  }
}

beforeEach(() => {
  setLang('pl');
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => vi.unstubAllGlobals());

describe('odmowa serwera', () => {
  it.each(['version', 'tooManyConnections'] as const)('%s: powód zostaje na ekranie po zamknięciu połączenia', (code) => {
    const net = new NetClient('ws://test');
    net.onLobbyError = vi.fn();
    FakeSocket.last.receive({ t: 'error', code, message: 'po polsku z serwera' });
    FakeSocket.last.dispatchEvent(new Event('close'));
    expect([net.status, net.statusMessage]).toEqual(['error', t(`error.${code}`)]);
    expect(net.onLobbyError).not.toHaveBeenCalled();
  });

  it('brak miejsca na nowy pokój nie jest kłopotem z łączem', () => {
    const net = new NetClient('ws://test');
    net.onLobbyError = vi.fn();
    net.status = 'connected';
    FakeSocket.last.receive({ t: 'error', code: 'serverFull', message: 'pełny' });
    expect(net.status).toBe('connected');
    expect(net.onLobbyError).toHaveBeenCalledWith('serverFull', 'pełny');
  });
});
