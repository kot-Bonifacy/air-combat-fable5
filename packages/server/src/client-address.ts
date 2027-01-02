import type { IncomingMessage } from 'node:http';

/**
 * Adres gracza za proxy: klient → NPM → nginx frontu → backend. Liczy się z niego limit połączeń, więc nie może pochodzić od klienta.
 * Podaje go nginx frontu w X-Client-Address (deploy/nginx.conf). Bez tego nagłówka, czyli przy starszym froncie, zostaje
 * przedostatni wpis X-Forwarded-For: dopisał go NPM, ostatni to adres samego NPM, a wcześniejsze mógł wpisać klient.
 * Bez żadnego proxy jest to adres połączenia.
 */
export function clientAddress({ headers, socket }: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string } }): string {
  const given = entries(headers['x-client-address']);
  const forwarded = entries(headers['x-forwarded-for']);
  return given.at(-1) ?? forwarded.at(-2) ?? forwarded.at(-1) ?? socket.remoteAddress ?? '?';
}

function entries(header: string | string[] | undefined): string[] {
  return String(header ?? '').split(',').map((entry) => entry.trim()).filter((entry) => entry !== '');
}
