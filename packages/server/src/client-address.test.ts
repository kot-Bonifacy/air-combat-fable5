import { describe, expect, it } from 'vitest';
import { clientAddress } from './client-address';

const from = (headers: Record<string, string>): string => clientAddress({ headers, socket: { remoteAddress: '172.18.0.3' } });

describe('adres gracza za proxy', () => {
  it('podaje go nginx frontu, cokolwiek klient wpisał w X-Forwarded-For', () => {
    expect(from({ 'x-client-address': '83.6.1.2', 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 83.6.1.2, 83.6.1.2' })).toBe('83.6.1.2');
  });

  it('przy starszym froncie bierze wpis dopisany przez NPM', () => {
    expect(from({ 'x-forwarded-for': '83.6.1.2, 172.25.0.1' })).toBe('83.6.1.2');
    expect(from({ 'x-forwarded-for': '1.1.1.1, 83.6.1.2, 172.25.0.1' })).toBe('83.6.1.2');
    expect(from({ 'x-forwarded-for': '83.6.1.2' })).toBe('83.6.1.2');
  });

  it('bez proxy zostaje adres połączenia', () => {
    expect(from({})).toBe('172.18.0.3');
    expect(from({ 'x-client-address': '', 'x-forwarded-for': ' ' })).toBe('172.18.0.3');
  });
});
