import { t, type MessageKey } from '../i18n';
import type { Message } from '../menu/message-screen';
import type { NetClient } from '../net/net-client';
import type { Trouble } from '../session/session';

// Połączenie słowami: pasek menu, komunikaty na cały ekran i odmowy serwera. Bez DOM.

/** Stan połączenia na dolnym pasku menu. Ping mierzy odpytywanie listy pokoi. */
export function menuStatus(nick: string, net: Pick<NetClient, 'status' | 'rttMs'> | null): string {
  const parts = [nick];
  if (!net || net.status === 'error' || net.status === 'closed') parts.push(t('menu.offline'));
  else if (net.status !== 'connected') parts.push(t('menu.connecting'));
  else parts.push(t('menu.connected'), ...(net.rttMs > 0 ? [t('menu.ping', { ms: net.rttMs })] : []));
  return parts.join('  ·  ');
}

/** `watching` = gracz ogląda mecz na żywo. */
export function troubleMessage(trouble: Trouble, watching: boolean, reload: () => void): Message {
  if (trouble.kind === 'retrying') {
    const text = t(watching ? 'conn.reconnectingWatching' : 'conn.reconnectingMsg', { s: trouble.leftS });
    return { title: t('conn.reconnecting'), text };
  }
  const [title, label]: [MessageKey, MessageKey] =
    trouble.kind === 'error' ? ['conn.errorHead', 'conn.tryAgain'] : ['conn.closedHead', 'conn.reconnect'];
  return { title: t(title), text: trouble.text, action: { label: t(label), run: reload } };
}

const REFUSAL_KEYS: Partial<Record<string, MessageKey>> = {
  version: 'error.version',
  notHost: 'error.notHost',
  badCode: 'error.badCode',
  full: 'error.full',
  serverFull: 'error.serverFull',
};

/** Odmowa serwera; jego własny tekst jest tylko po polsku, więc zostaje na kody nieznane klientowi. */
export function refusalText(code: string, serverMessage: string): string {
  const key = REFUSAL_KEYS[code];
  return key ? t(key) : serverMessage;
}
