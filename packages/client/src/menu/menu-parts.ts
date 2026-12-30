import type { MessageKey } from '../i18n';

// Wspólne cegiełki ekranów: elementy DOM i to, co ekran dostaje od `Panel`.

/** Pozycja, którą można zaznaczyć. */
export interface Item {
  /** Stały klucz: po przebudowie ekranu zaznaczenie wraca do pozycji o tym samym kluczu. */
  id: string;
  el: HTMLElement;
  /** Element, który dostaje fokus, gdy nie jest to `el`. */
  input?: HTMLInputElement;
  /** Pole do dłuższego pisania: mysz wybiera je i opuszcza kliknięciem, a nie samym najechaniem. */
  sticky?: boolean;
  confirm?: () => void;
  /** Podpowiedź przy klawiszu Enter. */
  enter?: MessageKey;
  side?: (step: -1 | 1) => void;
  /** Klawisz Delete. */
  remove?: () => void;
  /** Podpowiedź przy klawiszu Delete; bez niej „Usuń bota”. */
  removeHint?: MessageKey;
  refresh?: () => void;
  /** Pozycja została zaznaczona, także po przebudowie ekranu. */
  onSelect?: () => void;
}

/** Klawisze, podpowiedzi i dźwięk działają same dla wszystkiego, co ekran zgłosi przez te metody. */
export interface ScreenKit {
  add(item: Item): void;
  /** Dźwięk i `confirm` pozycji: dla przycisków myszy, które robią to samo co Enter. */
  press(item: Item): void;
  /** Pozycja w postaci przycisku; bez `className` duża, jak w menu głównym. */
  action(id: string, label: string, confirm: () => void, look?: ActionLook): HTMLButtonElement;
  /** Wiersz `nazwa ◂ wartość ▸`. */
  choice(id: string, label: MessageKey, value: () => string, side: (step: -1 | 1) => void): HTMLElement;
  /** Samo `◂ wartość ▸` zmieniające podaną pozycję. */
  picker(item: Item, shown: HTMLElement): HTMLElement;
  /** Przycisk dla myszy wewnątrz pozycji, z dźwiękiem. */
  iconButton(icon: SVGElement, title: MessageKey, onClick: () => void): HTMLButtonElement;
  notice(text: string): void;
  /** Buduje ekran od nowa; zaznaczenie zostaje na tej samej pozycji. */
  rebuild(): void;
}

export interface ActionLook {
  className?: string;
  enter?: MessageKey;
}

/** Ekran, którego dane zmieniają się, gdy jest otwarty: `fill` podmienia treść, a pola tekstowe zostają w drzewie. */
export interface LiveScreen {
  readonly elements: readonly HTMLElement[];
  fill(kit: ScreenKit): void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

/** Tekst zawsze przez `textContent`: pseudonimy i czat pochodzą od innych graczy. */
export function text<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  content: string,
): HTMLElementTagNameMap[K] {
  const node = el(tag, className);
  node.textContent = content;
  return node;
}

/** Kartka papieru na tablicy; `clamped` = pod blaszanym zaciskiem. */
export function paper(clamped: boolean, ...content: HTMLElement[]): HTMLElement {
  const sheet = el('div', clamped ? 'menu-paper is-clamped' : 'menu-paper');
  sheet.append(...content);
  return sheet;
}

export function heading(content: string): HTMLElement {
  return text('h2', 'menu-heading', content);
}

export function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = text('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function link(label: string, href: string): HTMLAnchorElement {
  const a = text('a', '', label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.tabIndex = -1;
  return a;
}

export function arrow(dir: 'up' | 'down' | 'left' | 'right'): HTMLElement {
  return el('i', `menu-arrow menu-arrow-${dir}`);
}

const ICON_PATH = {
  swap: 'M2 5h11M10 2l3 3-3 3M14 11H3M6 8l-3 3 3 3',
  remove: 'M3 3l10 10M13 3L3 13',
  add: 'M8 2v12M2 8h12',
  play: 'M4 2.5l9 5.5-9 5.5z',
  pause: 'M5 2.5v11M11 2.5v11',
  back: 'M13 3v10L6 8zM3.5 3v10',
  forward: 'M3 3v10l7-5zM12.5 3v10',
  again: 'M13 8a5 5 0 1 1-1.6-3.7M13 1.5v3.2H9.8',
};

export function icon(name: keyof typeof ICON_PATH): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.classList.add('menu-icon', `menu-icon-${name}`);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATH[name]);
  svg.append(path);
  return svg;
}
