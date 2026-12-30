import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const css = readFileSync(join(ROOT, 'packages/client/src/menu/menu.css'), 'utf8');
/** Ekran wczytywania ma własny styl, bo widać go przed `menu.css`. */
const page = readFileSync(join(ROOT, 'packages/client/index.html'), 'utf8');
const urls = (dir: string): string[] => [...css.matchAll(new RegExp(`/${dir}/([^']+)'`, 'g'))].map((m) => m[1]!);

// Zły adres obrazu albo kroju nie daje błędu, tylko menu bez blachy.
describe('obrazy i kroje menu', () => {
  it('wszystkie pliki z menu.css istnieją', () => {
    for (const dir of ['menu', 'fonts'])
      for (const file of urls(dir)) expect(existsSync(join(ROOT, 'assets', dir, file)), `${dir}/${file}`).toBe(true);
  });

  it('ekran wczytywania używa tych samych wersji obrazów co menu', () => {
    const used = [...page.matchAll(/\/menu\/([\w-]+\.avif)/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((file) => !urls('menu').includes(file))).toEqual([]);
  });

  it('w assets/menu nie ma plików, których menu nie używa', () => {
    expect(readdirSync(join(ROOT, 'assets/menu')).sort()).toEqual([...new Set(urls('menu'))].sort());
  });

  it('każdy obraz wczytuje się z pierwszym ekranem', () => {
    // blacha i rama są na nim same, resztę wymienia `.menu.show::after`
    const preload = /\.menu\.show::after \{[^}]+\}/.exec(css)![0];
    const names = [...css.matchAll(/^ {2}(--img-[a-z]+):/gm)].map((m) => m[1]!);
    expect(names.filter((n) => !preload.includes(`var(${n})`))).toEqual(['--img-metal', '--img-frame']);
  });
});
