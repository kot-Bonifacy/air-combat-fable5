# air-combat-fable5

[![Live Demo](https://img.shields.io/badge/demo-online-brightgreen.svg?style=for-the-badge)](https://dogfight.tatanga.eu)

Multiplayerowa gra walk powietrznych z okresu Bitwy o Anglię — klient w przeglądarce
(TypeScript + Three.js + Vite), autorytatywny serwer Node.js (WebSocket). Fizyka simcade.

Pełny plan i decyzje: [`PLAN.md`](PLAN.md) · fazy: `docs/phases/` · model lotu: `docs/fizyka-lotu.md`

## Wymagania

- Node.js 20+ (testowane na 24)

## Uruchomienie

```bash
npm install
npm run dev      # klient (Vite, http://localhost:5173) + serwer WS (:3001) równolegle
```

W przeglądarce: scena 3D, a w prawym górnym rogu „pong (XX ms)" — RTT do serwera.

## Pozostałe komendy

```bash
npm run dev:client   # tylko klient
npm run dev:server   # tylko serwer
npm test             # Vitest
npm run check        # typy, lint, testy i build naraz
npm run typecheck    # tsc --noEmit w pakietach oraz w scripts/ i tools/
npm run lint         # ESLint (pilnuje też granic warstw shared/client/server)
npm run taktyka      # skuteczność bota „as” (docs/bot-as-v3.md)
npm run nagrania     # opis nagranych walk (docs/nagrywanie-walk.md)
npm run build        # klient → packages/client/dist/, serwer → packages/server/build/
```

## Struktura

Monorepo npm workspaces: `packages/shared` (fizyka, stałe, typy — wspólne dla obu stron),
`packages/client` (renderer Three.js), `packages/server` (autorytatywna symulacja).
Konwencje i mapa katalogów: [`CLAUDE.md`](CLAUDE.md) · historia zmian: [`docs/historia.md`](docs/historia.md).
