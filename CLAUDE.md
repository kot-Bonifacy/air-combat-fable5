# CLAUDE.md — air-combat-fable5

<!--
  Ładowane na początku każdej sesji, więc ma być krótkie: najwyżej 20 KB, pilnuje scripts/claude-md.test.ts.
  Tu są tylko zasady, które obowiązują dziś. Historia → docs/historia.md, powody i pułapki → memory/, plany → docs/.
-->

## Stan projektu

Przeglądarkowa gra walk powietrznych z 1940 r. (DOGFIGHT): Spitfire Mk IIa, Bf 109 E-3 i A6M2 Zero, walka z botami albo z ludźmi, do 10 samolotów i 8 obserwatorów w pokoju.
Serwer jest autorytatywny, także w „Walce z botami”; trybu bez serwera nie ma. Działa na `https://dogfight.tatanga.eu`.

- Gotowe: fizyka v3, grafika v3, menu v2, lotnisko, powtórki, obserwator, bot „as” v3 (otwarte zostały walki doświadczonego gracza, etap T7 w `docs/bot-as-v3.md`).
- **W toku: refaktoryzacja v2, `docs/refaktoryzacja-v2.md`, etapy S0–S8** (stan w §9 tego pliku; został S8). Lista do sprawdzenia przez usera: dodatek B tamże.
- **Protokół v12** (`PROTOCOL_VERSION` w `shared/src/net/protocol.ts`, znaczenie numerów na końcu `docs/historia.md`).

## Stack

- **Klient**: TypeScript 5, Three.js, Vite (WebGL2). **Serwer**: Node.js 20+, `ws`, `pino`, opcjonalnie dziennik sesji w MySQL.
- **Wspólne**: npm workspaces, pakiet `shared` z fizyką i botami używany po obu stronach. Matematyka wyłącznie z `three`.
- **Testy**: Vitest. **Lint**: ESLint (pilnuje też warstw). Prettiera nie puszczać na całym repo: większość plików go nie spełnia, a zmiana przykryłaby historię.
- **Assety**: skrypty Blendera w `tools/blender/`, źródła w `assets-src/`, wynik w `assets/`.
- **Deploy**: Docker na VPS (port 8087, NPM + SSL), kroki w `deploy/WDROZENIE-NA-VPS.md`. Gra nie ma bazy; nagrania walk leżą w wolumenie `replays`.

## Komendy

```bash
npm run dev          # klient (Vite :5173) i serwer (WS :3001); walki nagrywa do nagrania/
npm run check        # typy, lint, testy i build naraz, ok. 65 s; zielone przed każdym commitem
npm test             # same testy; jeden plik: npx vitest run <ścieżka>
npm run smoke        # przejście przez grę w Chromie, ok. 1 min; zielone po każdej zmianie w kliencie
npm run typecheck    # pakiety oraz scripts/ i tools/*.ts
npm run lint
npm run build        # klient → packages/client/dist/, serwer → packages/server/build/
npm run taktyka      # skuteczność asa na 84 polach i porównanie wariantów (docs/bot-as-v3.md)
npm run nagrania     # opis nagranych walk (docs/nagrywanie-walk.md)
node tools/gfx-shots.mjs --out <katalog>   # zrzuty, liczniki i czas klatki; opcje w nagłówku pliku
```

## Mapa katalogów

```
packages/shared/src/     # bez Node API i bez DOM
  physics/ aero/         #   krok lotu i ruchu po ziemi, siły, przeciągnięcie, silnik, klapy, podwozie
  instructor/ input/     #   mysz i klawiatura → stery
  ai/                    #   bot; poziomy w difficulty.json
  combat/ world/         #   broń, trafienia, strefy uszkodzeń; teren, lotnisko, strefa, stanowiska, koniec meczu
  planes/                #   *.json z parametrami samolotów, loader, plane-type
  net/                   #   protokół i format nagrań
  testing/               #   sondy i manewry dla testów
packages/server/src/     # game-room.ts (kolejność kroków i publiczne metody; tematy w room/ i combat/), lobby, connection, bot-manager, replay-store, db-logger
                         #   *-probe.ts, tactics-*.ts, frozen-ace.ts: pomiary botów, nie gra
packages/client/src/     # online-main.ts skleja całość i trzyma pętlę klatki; obok pliki grafiki i elementy, z których korzystają katalogi
  session/               #   połączenie, pokój i przejścia między ekranami; nie zna sceny
  game/                  #   wszystko, co żyje jeden mecz (match.ts), samoloty, efekty, widz i powtórka; nie zna sieci
  controls/ hud/         #   klawisze, mysz i kamera; przyrządy, znaczniki i napisy na obrazie; nie znają sieci
  app/ debug/            #   grafika, wczytywanie, ustawienia menu, klawisze meczu; hak __acDebug dla narzędzi (tylko DEV)
  menu/ replay/          #   ekrany menu i meczu; odtwarzacz powtórek i panel widza
  planes/                #   wygląd, dźwięk, osiągi i autorzy: jeden plik na samolot
  net/ audio/            #   NetClient, predykcja, interpolacja; dźwięki
scripts/                 # testy assetów i zgodności plików między pakietami oraz Blenderem, raporty fizyki
tools/                   # gfx-shots.mjs, island-relief.ts, export-island.ts; blender/*.py budują assety
assets/ assets-src/      # pliki gry z LICENSES.md; źródła dla Blendera
deploy/                  # docker-compose, Dockerfile ×2, nginx, instrukcja wdrożenia
docs/ memory/            # lista dokumentów na końcu tego pliku; decyzje i pułapki, indeks w memory/MEMORY.md
```

## Konwencje kodu

- TypeScript strict. `any` tylko w adapterach bibliotek, z komentarzem `// any: <powód>`.
- Pliki `kebab-case.ts`, klasy `PascalCase`, funkcje i zmienne `camelCase`, stałe `SCREAMING_SNAKE`.
- `shared` nie importuje z `client` ani `server`, a one nie importują się nawzajem.
- Błędy to typowane klasy (`PhysicsError`, `NetError`), nigdy `throw "string"`.
- Stałe protokołu i fizyki w `packages/shared/src/constants.ts`, bez powtarzania liczb.
- Komentarz tylko wtedy, gdy powód nie wynika z kodu (obejście, niezmiennik, źródło wzoru).
- Teksty widoczne dla gracza w `i18n.ts`, po polsku i angielsku.

## Twarde niezmienniki

1. **Jedna konwencja osi** (`docs/fizyka-lotu.md`): +Z nos, +Y góra, +X lewe skrzydło. Osie tylko przez `getForward/getUp/getRight` z `shared`.
2. **Zakaz własnych klas matematycznych.** Wektory i kwaterniony tylko z `three`.
3. **Parametry samolotów i botów w JSON** (`shared/src/planes/`, `ai/difficulty.json`), nigdy jako liczby w kodzie.
4. **Fizyka 60 Hz ze stałym krokiem, snapshot 30 Hz, input 60 Hz.** Zmiana to świadoma decyzja, najpierw w `PLAN.md`.
5. **Serwer jest autorytetem**: trafienia, uszkodzenia, zestrzelenia. Klient przewiduje, przy konflikcie wygrywa serwer. Determinizmu co do bitu nie wymagamy.
6. **Pakiety pętli gry są binarne** (DataView). JSON tylko w lobby i handshake'u.
7. **Strażnik NaN w dev**: NaN lub Infinity to od razu wyjątek ze stanem wejściowym. Nigdy nie maskować przez clamp.
8. **Asset CC-BY ma wpis w `assets/LICENSES.md` i `menu/credits.ts` (samoloty: `client/src/planes/`) w tym samym commicie.**
9. **`packages/shared` bez Node API i bez DOM** (import `three` dozwolony).
10. **Produkcja tylko przez `wss://`.**
11. **Serwer sprawdza każdy input z sieci**: zakresy, rozmiar (`MAX_MESSAGE_BYTES`), częstość.
12. **Zmiana bajtów na łączu albo ich znaczenia podnosi `PROTOCOL_VERSION`**, a front i back wdraża się razem. Nowy numer blokuje też starsze powtórki.

## Po zmianie X zrób Y

Kolumna „Pilnuje”: „test” = złamanie reguły zatrzyma test, „pamięć” = nikt tego nie wykryje.

| Zmiana | Co zrobić | Pilnuje |
| ------ | --------- | ------- |
| Teren, `SUN_DIR`, obiekty na ziemi | `island_relief.py`, `ground.py`, `apron.py` | test |
| Skały w `ground.py` | także `island_relief.py` | pamięć |
| Maski wyspy | `node --import tsx tools/island-relief.ts`, sprawdzić najgęstszy las, w razie potrzeby `SEED` w `forest-layout.ts` i ujęcia `gestwina*` | pamięć |
| Model samolotu | `MODEL_FILE` i `KIT_VERSION` w `planekit.py`, potem `damage.py`, `debris.py`, `gear_parts.py`, `apron.py` | częściowo test |
| Podwozie | `gear_parts.py`, `apron.py` | częściowo test |
| Mgła wokół kamery (`mist`) | `cloud-shapes.test.ts` | test |
| Dowolny plik graficzny | nowy numer w nazwie (przeglądarki trzymają stary) | pamięć |
| Teren, lotnisko, lufy, strefy, podwozie, stanowiska | podbić `REPLAY_VERSION` | test |
| Nowy samolot albo wariant uzbrojenia | przepis w `docs/nowy-samolot.md` | częściowo test |
| Strojenie fizyki | `facts` w `client/src/planes/`, skróty w `frozen-levels.test.ts` | test |
| Broń albo `hpPool` | `matchup.test.ts` | test |
| Teren, stery, unikanie ziemi | `low-chase.test.ts` | test |
| Nowy stan narastający w fizyce | dopisać do `HiddenPilotState` | pamięć |
| Nowe zachowanie asa | pole w `difficulty.json`, gdzie 0 = wyłączone; pomiar `npm run taktyka` względem `po-t5`; ziarna 1–660 zużyte | częściowo test |

## Grafika

- Klatkę rysuje tylko `pipeline.render`, shadery kompiluje `pipeline.compileAsync` albo `pipeline.warmUp`.
- Nowy materiał przezroczysty przechodzi przez `hideBehind` (po ustawieniu `blendSrc` i `onBeforeCompile`) i przelicza krycie (`screenOver`, `linearCover`, `setCoverLikeScreen`).
  Materiał samolotu przechodzi przez `markPlane`.
- Własny materiał z `fog: true` ma `...fogUniforms()` i nie powtarza nazw ze `SKY_GLSL`.
- Własny shader ze słońcem woła `cloudSun` i `fireGlow` oraz ma `...cloudShadow.uniforms` i `...fireUniforms`. Materiały `three` mają cień chmur same.
- Obiekt widoczny w odbiciach oznacza `showInReflections`, a materiał, który je pokazuje, `reflectSurroundings`.
- Wysokość rysowanego gruntu podaje tylko `drawnTerrainHeightM`. To, co na nim leży, układa od nowa `world.onGroundMoved`, a po zmianie wyglądu, cieni lub kształtu gruntu
  woła się `undergrowth.groundChanged`. Grunt, morze i niebo rysują się po drzewach (`DRAW_ORDER`).
- **Żaden poziom grafiki nie daje przewagi**: liczba dymów i ognia, zasłanianie przez chmury i widoczność wroga są wszędzie takie same.

## Menu i ekrany

- Scenę menu otwiera i zamyka tylko `openMenuScene` i `openMatch`.
- Ekran z klawiaturą to klasa po `Panel`, a zużyty klawisz ma `defaultPrevented`. Ekran z danymi z serwera to `LiveScreen`, inaczej odświeżenie przerywa pisanie.
- Treść do czytania idzie na `paper()`, nowy przycisk do listy selektorów z `--plate-h` w `menu.css`.
- Ekran wczytywania zaczyna `LoadingFlow.start`, zdejmuje tylko `LoadingFlow.advance`, a nowy krok trafia do `LOAD_STEPS`.

## Obowiązujące decyzje usera

- Grafikę ocenia się z kilkuset metrów, szczegóły tuż nad ziemią są drugorzędne. Domyślna jest jakość „wysoka” dla kart dedykowanych, karta zintegrowana ma działać na „niskiej”,
  a na 4K wystarcza 100 Hz.
- Kształt i wielkość wyspy do kolizji zostają.
- As ma być wyzwaniem: nie osłabiać go i zmieniać tylko z mierzalnym zyskiem na wszystkich poziomach botów, także 1 na 2. Czas walki jest drugorzędny.
  Błędu celności słabszych botów nie naprawiamy. Pierścień startowy do 8 samolotów zostaje bez zmian, bo stoją na nim pomiary.
- Strzelec nie dostaje znacznika ani dźwięku trafienia. Dźwięków uderzeń nie syntetyzujemy.
- Swoi są zieloni, wszyscy wrogowie czerwoni. „Wróć” to Esc. Tabela wyników nie znika sama.
- Gracz widzi tylko powtórki własnych walk.
- Zrzutów do akceptacji nie commitujemy ani nie wstawiamy do dokumentów.

## Reguły pracy

- **Jeden etap = jedna sesja** od `/clear`. Na start: ten plik, plan etapu w `docs/` i „Wynik” poprzedniego etapu, przy fizyce także `docs/fizyka-lotu.md`.
- **Przed zamknięciem etapu** `npm run check` jest zielony. Niespełnione kryterium z planu oznacza etap otwarty.
- **Po etapie:**
  1. „Wynik” w dokumencie planu, z listą zmian zachowania;
  2. wpis na górze `docs/historia.md` (data, liczba testów, protokół, co wdrożyć, „⏳ user”);
  3. plik w `memory/` z decyzjami i pułapkami, których nie widać w kodzie, i linia w `memory/MEMORY.md`;
  4. **w tym pliku zmienia się najwyżej jedno zdanie lub reguła.** Nowa reguła tylko wtedy, gdy jej złamania nie wykryje test;
  5. commit po polsku.
- **Bez rusztowań na zapas**: plik powstaje w etapie, który go używa.
- **Timeboxy są twarde.** Po przekroczeniu zamknąć to, co działa, resztę zapisać w „Wyniku” albo w backlogu w `PLAN.md`.

## Dokumenty

| Plik | Co w nim jest |
| ---- | ------------- |
| `docs/refaktoryzacja-v2.md` | bieżący plan: etapy S0–S8, docelowy układ plików, lista do gry dla usera |
| `docs/historia.md` | co i kiedy zrobiono, najnowsze na górze; tabela faz 0–22 i numery protokołu |
| `memory/MEMORY.md` | indeks decyzji i pułapek z poszczególnych etapów |
| `PLAN.md`, `docs/phases/` | pierwotny plan, decyzje techniczne, backlog; fazy 0–22 |
| `docs/fizyka-lotu.md` | model lotu: osie, wzory, stan po v2; nadrzędny dla zmian fizyki |
| `docs/fizyka-v2-rekalibracja.md` | liczby docelowe samolotów ze źródłami i relacje między nimi; pomiar sprzed zmian w `fizyka-v2-baseline.md` |
| `docs/fizyka-v3-poprawki.md` | ciąg, przeciągnięcie, bezwładność, uszkodzenia; porównanie przed i po w `fizyka-v3-raport.md` |
| `docs/grafika-v3-rtx.md` | obecna grafika: HDR, niebo, wyspa, chmury, las, efekty, budżety czasu klatki |
| `docs/grafika-v2-blender.md` | samoloty, cienie, uszkodzenia, strzelanie i woda; jak powstają assety |
| `docs/menu-v2.md` | menu, poczekalnia, ekrany meczu, HUD i ich styl |
| `docs/nowy-samolot.md` | jak dodać samolot albo wariant uzbrojenia: pliki, kod, testy |
| `docs/lotnisko.md` | lądowanie, obsługa na ziemi, prowadzenie gracza |
| `docs/bot-as-v3.md`, `docs/bot-as-v2.md` | obecny as i sposób pomiaru; poziom „trudny” i wcześniejsza historia asa |
| `docs/taktyki-walki.md` | taktyki i przewagi trzech samolotów w liczbach |
| `docs/nagrywanie-walk.md` | nagrania na serwerze, powtórki, analiza walk |
| `docs/obserwator-i-5v5.md` | rola obserwatora i walki 5 na 5 |
| `docs/parytet-mp-sp.md`, `docs/refaktoring.md` | dokumenty historyczne: przejście na sam multiplayer, pierwszy plan refaktoryzacji |
| `C:\AI\vps_home_pl_konfiguracja.md` (poza repo) | konfiguracja VPS |
