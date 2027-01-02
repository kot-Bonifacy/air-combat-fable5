import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

/** Reguła pilnująca warstw monorepo (twardy niezmiennik z CLAUDE.md). */
function forbidLayerImports(forbidden, message, extra = []) {
  const layers = forbidden.flatMap((layer) => [
    `@air-combat/${layer}`,
    `@air-combat/${layer}/*`,
    `**/packages/${layer}/**`,
  ]);
  return {
    'no-restricted-imports': ['error', { patterns: [...layers.map((pattern) => ({ group: [pattern], message })), ...extra] }],
  };
}

const CLIENT_LAYERS = [['server'], 'client nie importuje z server'];

export default tseslint.config(
  // assets/ = vendored content (modele, tekstury, dekoder Draco) — nigdy nasz kod źródłowy.
  { ignores: ['**/node_modules/**', '**/dist/**', '**/build/**', 'assets/**'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'no-throw-literal': 'error',
    },
  },
  {
    files: ['packages/shared/**/*.ts'],
    rules: forbidLayerImports(['client', 'server'], 'shared nie importuje z client ani server'),
  },
  {
    files: ['packages/client/**/*.ts'],
    rules: forbidLayerImports(...CLIENT_LAYERS),
  },
  {
    // późniejsza reguła zastępuje wcześniejszą w całości, więc warstwy trzeba tu powtórzyć
    files: ['packages/client/src/session/**/*.ts'],
    rules: forbidLayerImports(...CLIENT_LAYERS, [
      { group: ['three', 'three/*', '**/game/*', '**/hud/*', '**/controls/*', '**/app/*'], message: 'session/ nie zna sceny ani HUD-u (ekrany podaje SessionScreens)' },
    ]),
  },
  {
    files: ['game', 'hud', 'controls'].map((dir) => `packages/client/src/${dir}/**/*.ts`),
    rules: forbidLayerImports(...CLIENT_LAYERS, [
      { group: ['**/net/net-client', '**/session/*', '**/app/*'], message: 'game/, hud/ i controls/ nie znają sieci ani menu (podaje je online-main.ts)' },
    ]),
  },
  {
    files: ['packages/server/**/*.ts'],
    rules: forbidLayerImports(['client'], 'server nie importuje z client'),
  },
  {
    files: ['room', 'combat'].map((dir) => `packages/server/src/${dir}/**/*.ts`),
    rules: forbidLayerImports(['client'], 'server nie importuje z client', [
      { group: ['**/game-room', '**/connection', '**/lobby', '**/server'], message: 'room/ i combat/ nie znają całego pokoju ani sieci (składa je game-room.ts)' },
    ]),
  },
  {
    // narzędzia: Node + funkcje wykonywane w stronie przez CDP
    files: ['tools/**/*.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'process', 'console', 'Buffer', 'setTimeout', 'fetch', 'WebSocket',
          'window', 'document', 'localStorage', 'performance', 'Event',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },
  prettier,
);
