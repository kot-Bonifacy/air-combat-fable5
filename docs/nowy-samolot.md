# Jak dodać samolot albo wariant uzbrojenia

Kod gry ma na to trzy miejsca (punkty 2–4). Większość pracy to co innego: model w Blenderze, strojenie lotu i pomiar botów.
Przykład w całym dokumencie: samolot o identyfikatorze `hurricane`. Ten sam identyfikator nazywa katalogi, pliki i węzły w GLB.

## 1. Pliki graficzne i dźwięk

Źródło modelu do `assets-src/hurricane/`, wynik do `assets/models/hurricane/`. Skrypty puszcza się w tej kolejności, bo każdy czyta wynik poprzednich.

| Skrypt (`tools/blender/`) | Co w nim dopisać | Co powstaje |
| ------------------------- | ---------------- | ----------- |
| `planekit.py` | `GAME_FROM_SOURCE` (ułożenie źródła w układzie gry), `MODEL_FILE`, `KIT_VERSION` | nic, czytają go pozostałe |
| `hurricane.py` | nowy, na wzór `spitfire.py` (malowanie ze źródła) albo `bf109.py` (malowane od nowa) | model z LOD-ami, sterami i węzłami `muzzle_*`, atlas 4K |
| `gear.py --plane hurricane` | wiersz w `PLANES` | `hurricane-gear-v1.glb`: podwozie, wnęki i `stance` |
| `gear_parts.py hurricane` | wiersz w `PLANES` | `hurricane-gear-parts-v1.glb`: ruchome podwozie |
| `damage.py hurricane` | wiersz w `SPEC` (nazwa pliku JSON z §2, podział skrzydła) | maska i siatki uszkodzeń |
| `debris.py hurricane` | wiersz w `SPEC` | odłamki |
| `apron.py` | `PLANES` i wolne miejsce w `SHADOW_AT` | stanowisko w menu z cieniem i podstawkami nowego samolotu |

- `damage.py` czyta strefy trafień z JSON, więc §2 trzeba mieć przed nim. `stance` z `gear.py` daje z kolei liczby do sekcji `gear` w JSON.
- **W atlasie stanowiska nie ma już wolnej komórki na czwarty cień.** W próbie poszedł w `(3072, 844)`, a ślady butów, które tam leżą, na dół atlasu: `BOOT_AT, BOOT_PX = (3200, 1880), (64, 128)`. Przy piątym samolocie trzeba powiększyć atlas.
- Bez `apron.py` gra działa, ale tego samolotu nie widać w menu (zostaje poprzedni), a w konsoli jest ostrzeżenie.
- Dźwięk silnika: pętla mono w `assets/audio/`. Może to być plik innego samolotu.
- Model albo dźwięk CC-BY: wpis w `assets/LICENSES.md` w tym samym commicie.

## 2. Lot i broń: `packages/shared/src/planes/`

1. `hurricane.json`: najprościej zacząć od kopii najbliższego samolotu. Brakujące pole, literówkę i liczbę spoza zakresu wykrywa loader przy starcie.
2. `plane-type.ts`: identyfikator **na końcu** `PLANE_TYPES` (miejsce na liście to kod w snapshocie) i wpis w `PLANE_INFO` z `loadPlaneConfig(hurricaneRaw, 'hurricane.json')`.
3. `PROTOCOL_VERSION` o jeden w górę, bo starszy klient nie zna nowego kodu. `REPLAY_VERSION` także; o nim przypomni test.

## 3. Wygląd i dźwięk: `packages/client/src/planes/`

`hurricane.ts` z obiektem `PlaneLook` (pliki, wychylenia sterów, lufy modelu, silnik, kadr w menu, osiągi, autorzy) i linia w `index.ts`. Opis pól jest w `plane-look.ts`.

- `muzzlesM` przepisać z węzłów `muzzle_*`, w kolejności luf z JSON.
- `facts` podaje test `plane-facts.test.ts`: w błędzie jest zmierzona wartość.

## 4. Teksty: `packages/client/src/i18n.ts`

Po polsku i angielsku: `planes.hurricane`, `credits.model.hurricane`, `credits.engine.hurricane`. Opisy pozostałych porównują się z całą stawką („najszybszy z trójki”), więc też je przeczytać.

**Brak wpisu z punktów 3 i 4 zatrzymuje `npm run typecheck`.** Menu, poczekalnia, boty, powtórki, podglądy i sondy same przechodzą po `PLANE_TYPES`.

## 5. Testy

W próbie z kopią Spitfire'a zmian wymagały dokładnie te.

Czekają na dane nowego samolotu:

| Test | Co dopisać |
| ---- | ---------- |
| `scripts/gear-parts`, `server/src/ace-attack` | wiersz nowego samolotu; zatrzymują już `typecheck` |
| `scripts/plane-models`, `gear-models`, `apron-model` | wiersz z wymiarami; do tego czasu nie przechodzi „wszystkie samoloty z gry” |
| `scripts/plane-facts` | nic, sprawdza `facts` z §3 |
| `scripts/replay-version` | nowy numer i skrót |
| `scripts/flora-models` | modele razem miały ważyć poniżej 20 MB, a czwarty samolot się w tym nie mieści: podnieść limit świadomie |

Mają inny wynik, bo zmienił się skład walk albo losowanie, a nie dlatego, że coś zepsuto:

- `golden-match`: bot bez wybranego samolotu losuje go z `PLANE_TYPES`, więc po dopisaniu czwartego leci czym innym. To samo w `bots` (bot zestrzeliwuje gracza) i `solo-setup`.
- `frozen-levels`: w walce leci po jednym samolocie każdego typu. Zostawić w nim trzy dawne typy (`PLANE_TYPES.slice(0, 3)`): skróty są wtedy te same i nadal dowodzą, że fizyka i słabsze boty się nie zmieniły.
- `ace-group` i `tactics-probe`: w zestawie przybywa pól, a grupy 3 na 3 biorą całą listę typów.

Nowy skrót złotego meczu wpisać dopiero, gdy `frozen-levels` z trzema dawnymi typami jest zielony.

Na koniec `npm run check`, `npm run smoke` i zrzuty: `node tools/gfx-shots.mjs --out <katalog> --planes hurricane`.

## 6. Strojenie i boty

- Liczby docelowe lotu i relacje między samolotami: `docs/fizyka-v2-rekalibracja.md`; `turnFighting` w JSON mówi asowi, czy wchodzić w walkę kołową.
- As na nowym samolocie i przeciw niemu: `npm run taktyka tabela samolot=hurricane`, potem `wrog=hurricane` (`docs/bot-as-v3.md`). Przybywa pól, więc z `po-t5` porównuje się tylko dawne pary.

## Wariant uzbrojenia

Miejsce w kodzie jest, wyboru dla gracza jeszcze nie ma. Żaden samolot nie ma dziś wariantu, sprawdzają go testy `loadout.test.ts` (klient i serwer).

1. W JSON samolotu pole `loadouts`: lista `{ "name", "armament", "massKg" }`. `armament` zastępuje broń podstawową w całości, `massKg` jest opcjonalne. Najwyżej dwie grupy broni, bo tyle mieszczą snapshot i zdarzenie strzału.
2. `planeConfigOf(typ, wariant)` zwraca gotową konfigurację; 0 to uzbrojenie podstawowe, dalej kolejne pozycje z `loadouts`.

**Zasada: wariant rozstrzyga się raz na życie samolotu**, a wszystko inne czyta broń z konfiguracji: na serwerze z `player.plane` (ustawia ją `Spawner` przy odrodzeniu), u klienta z `PlaneView.config` i `OwnPlane.config`.

Do zrobienia z pierwszym prawdziwym wariantem:

- wybór w poczekalni i w walce z botami oraz pole z nim u gracza na serwerze. `Spawner.applyPlaneSelection` porównuje dziś sam typ, więc musi porównywać także wariant;
- **numer wariantu w wolnych bitach bajtu typu w snapshocie**, z podbiciem `PROTOCOL_VERSION`. Lista pilotów się do tego nie nadaje, bo niesie samolot wybrany, a nie ten, którym gracz właśnie leci. Po zmianie wariantu `OwnPlane.reconcile` i `Fleet.sync`
  muszą odtworzyć samolot tak jak po zmianie typu;
- lufy modelu: `visualMuzzles` bierze dla wariantu punkty z JSON, więc przy innych lufach trzeba je zmierzyć na modelu i dopisać do `PlaneLook`;
- opis broni w menu (`weapons` w `plane-type.ts`) dotyczy uzbrojenia podstawowego.
