# Refaktoryzacja v2: dwa największe pliki, `CLAUDE.md` i miejsce na nowe samoloty, mapę i uzbrojenie

**Status: S0 wdrożone, czeka na grę użytkownika według dodatku B; S1–S8 ✅ i wdrożone (2027-01-02).** Realizacja w etapach **S0–S8**, jeden etap = jedna sesja od `/clear`.
Zastępuje `docs/refaktoring.md` (plan RF0–RF11 z lipca 2026). Protokół zostaje **v12**, fizyka i boty bez zmian.

---

## 1. Cel

1. Poprawka w jednym temacie (HUD, powrót do meczu, wraki) otwiera jeden plik na kilkaset linii, a nie `online-main.ts`.
2. Stan meczu nie przechodzi do następnego, bo powstaje od nowa, zamiast być zerowany z listy.
3. Nowy samolot, wariant uzbrojenia i nowa mapa mają w kodzie jedno miejsce.
4. Sesja z Claude zaczyna się od krótkiego `CLAUDE.md`, a nie od 139 KB historii.

Gracz nie ma zauważyć żadnej zmiany poza błędami z §2.3.

## 2. Stan dziś (pomiar 2027-01-01)

### 2.1 Co jest dobre i zostaje

- 1778 testów przechodzi w 65 s, typy i lint są czyste. 85 % czasu testów zajmuje 16 plików z walkami botów.
- Nie ma cykli importów poza importami samych typów. Warstw klient, serwer i shared pilnuje już ESLint.
- Serwerowy pokój jest w pełni powtarzalny. Sprawdzone: mecz z trzema ludźmi, sześcioma botami, obserwatorem oraz zerwaniem i powrotem jednego gracza
  daje w każdym przebiegu te same bajty, a liczy się w 0,4 s.
- Hak deweloperski `__acDebug` naprawdę znika z wersji produkcyjnej.

### 2.2 Co przeszkadza

| Plik | Linie w lipcu | Linie dziś | Uwagi |
| --- | --- | --- | --- |
| `client/src/online-main.ts` | 2724 | **3859** | 149 funkcji, 90 zmiennych `let` modułu, zero testów; od 20 grudnia ruszało go 40 z 92 commitów |
| `server/src/game-room.ts` | 2329 | **2693** | jedna klasa; 42 pliki testów serwera, ale każdy temat w tym samym pliku |
| `CLAUDE.md` | — | **139 KB** | 96 % to historia etapów, ładowana do każdej sesji |

Z czego składa się `online-main.ts` (szacunek z podziału linii według tematu):

| Temat | Linie | Temat | Linie |
| --- | --- | --- | --- |
| sesja, sieć i fazy | 610 | widz i powtórki | 270 |
| HUD i napisy | 600 | śmierć, obserwator, wyniki | 220 |
| samoloty na ekranie | 500 | start, renderer, jakość | 170 |
| sterowanie i kamera | 370 | pętla klatki | 150 |
| hak deweloperski | 370 | świat, stanowiska AA, efekty | 150 |
| importy | 180 | menu i wczytywanie | 210 |

Trzy przyczyny, dla których ten plik trudno zmieniać:

- **Jeden samolot to 16 osobnych map** `id → coś` (model, typ, życie, uszkodzenia, prędkość, podwozie, stery, dym, dźwięk, cztery rzeczy o wraku…).
  Każde miejsce, które usuwa samolot, musi pamiętać o wszystkich. Dwie już nie są czyszczone.
- **Ponad 30 zmiennych żyje jeden mecz**, a zerują je ręcznie cztery różne funkcje, każda trochę inaczej.
- **`net` i `phase` czyta po 28 funkcji**, a przejścia między menu, poczekalnią, meczem i wynikami są rozsiane po obsłudze wiadomości.
  To tam powstały „duch gracza” i pętla wznawiania połączenia.

W `game-room.ts` kolejność kroków w `step()` jest czytelna i zostaje. Przeszkadza to, że wszystkie tematy dzielą jeden plik, a stratę samolotu
księguje siedem prawie identycznych funkcji.

### 2.3 Błędy znalezione przy okazji

| # | Błąd | Etap |
| - | ---- | ---- |
| B1 | Serwer nie ogranicza rozmiaru wiadomości, więc biblioteka `ws` przyjmie do 100 MB naraz | S0 ✅ |
| B2 | Nie ma limitu pokoi ani połączeń z jednego adresu. Pokój żyje 60 s po zerwaniu, więc skrypt może ich nazbierać setki, a każdy liczy fizykę | S6 ✅ |
| B3 | Serwer nie sprawdza, czy milczące połączenie jeszcze żyje (brak ping/pong) | S6 ✅ |
| B4 | Angielska wersja gry pokazuje po polsku „✕ stanowisko ogniowe” po zniszczeniu działka | S5 ✅ |
| B5 | Loader przyjmuje trzy i więcej grup broni, choć snapshot i zdarzenie strzału niosą tylko dwie; trzecia znikałaby bez słowa | S7 ✅ |
| B6 | `scripts/` i `tools/*.ts` nie przechodzą kontroli typów (dziś są czyste, sprawdzone osobno) | S1 |
| B7 | Martwy kod: `combatant.ts`, zależność `uplot`, stałe i funkcje po trybie jednoosobowym | S1 |

## 3. Decyzje

| # | Temat | Decyzja |
| - | ----- | ------- |
| D1 | Zakres | **User (2027-01-01):** dwa główne pliki, martwy kod i limity sieciowe. Bot, protokół i shadery zostają |
| D2 | Co potem | **User (2027-01-01):** przygotować kod na nowe samoloty, nową mapę i wybór uzbrojenia |
| D3 | `CLAUDE.md` | **User (2027-01-01):** odchudzić na początku, historia bez skrótów do osobnego pliku |
| D4 | Kiedy | **User (2027-01-01):** najpierw wypchnąć, wdrożyć i zagrać, potem refaktoryzacja |
| D5 | Drobne błędy | **User (2026-07-15):** wolno poprawiać po drodze, ale każdą zmianę zachowania trzeba wypisać w „Wyniku” |
| D6 | Protokół | Założenie: v12 bez zmian. Bajty na łączu przed i po są te same |
| D7 | Fizyka i boty | Założenie: bez zmian co do bitu, łącznie ze słabszymi poziomami |
| D8 | S7 i S8 | Założenie: samo miejsce w kodzie. Wyboru uzbrojenia i mapy gracz jeszcze nie dostaje |
| D9 | Układ katalogów | Założenie: nowe katalogi tylko dla kodu wydzielanego z dwóch plików. Osiemdziesiąt istniejących plików klienta nie zmienia miejsca |

## 4. Docelowy układ

```
packages/client/src/
  online-main.ts        # skleja moduły i trzyma pętlę klatki, najwyżej 500 linii
  session/              # S4: nie zna sceny ani HUD-u
    connection.ts       #   NetClient, pseudonim, token, automatyczny powrót po zerwaniu
    session.ts          #   pokój, walka z botami, wejście, wycofanie, wyjście
    flow.ts             #   przejścia menu → poczekalnia → mecz → wyniki, powtórka
  game/                 # nie zna sieci
    match.ts            # S4: wszystko, co żyje jeden mecz
    own-plane.ts        # S4: własny samolot: predykcja, amunicja, klapy i podwozie
    plane-view.ts       # S3: jeden samolot na ekranie
    fleet.ts            # S3: wszystkie samoloty meczu albo powtórki
    gun-sites.ts        # S3: stanowiska AA: model, dźwięk, dym
    own-death.ts        # S4: śmierć gracza, obserwator, opóźnienie wyników
    watching.ts         # S5: widz na żywo i powtórka
    battlefield.ts      # S5: dymy, wybuchy, pociski i stanowiska wspólne dla wszystkich meczów
    battle-events.ts    # S5: zdarzenia walki na ekranie
  controls/             # S5
    pilot-input.ts      #   klawiatura i mysz → InputFrame, klapy, podwozie
    mouse-buttons.ts    #   spust i luneta
    view-control.ts     #   kamera, rozglądanie, luneta, kursor
  hud/                  # S5
    own-hud.ts  overlays.ts  alerts.ts  kill-feed.ts  standings-view.ts  zone-status.ts  plane-markers.ts  frame-stats.ts
  app/                  # S5
    graphics.ts  loading-flow.ts  menu-wiring.ts  match-keys.ts  replays.ts  session-texts.ts
  debug/ac-debug.ts     # S5: hak dla narzędzi, tylko DEV
  planes/               # S7: wygląd i dźwięk każdego samolotu w jednym pliku; przepis w docs/nowy-samolot.md

packages/server/src/
  game-room.ts          # pola, kolejność kroków i publiczne metody, najwyżej 700 linii
  client-address.ts     # S6: adres gracza za proxy, do limitu i dziennika sesji
  room/                 # S6: nie zna GameRoom ani sieci
    server-player.ts    #   typy miejsca i samolotu, tworzenie samolotu
    seats.ts            #   miejsca, tokeny, powrót po zerwaniu, gospodarz
    lineup.ts           #   wejście pilota i bota, drużyny, samoloty, gotowość, boty gospodarza
    match-flow.ts       #   strefa, rozstrzygnięcie, zwłoka końca, zwycięzca, tabela
    broadcast.ts        #   JSON, snapshoty i zdarzenia do graczy, obserwatorów i rejestratora
    chat.ts             #   czat i jego ostatnie wiadomości
    spawn.ts            #   pierścień startowy, sloty, odrodzenie
    pilots.ts           #   krok człowieka, bota i wraku, autopilot rozłączonego
    bot-situation.ts    #   co bot widzi, role lidera i skrzydłowego
  combat/               # S6
    gunnery.ts          #   ogień, stanowiska AA, trafienia, zderzenia
    wear.ts             #   pożar, przegrzanie, drgania, klapy
    losses.ts           #   jedna funkcja straty zamiast siedmiu

packages/shared/src/world/
  game-map.ts           # S8: co składa się na mapę, lista map
  island.ts             # S8: dane wyspy: strefa, lotnisko, stanowiska, pierścień startowy, pułap krążenia botów
packages/client/src/
  map-files.ts          # S8: pliki graficzne każdej mapy i miejsce na scenę menu
```

Nowe moduły mają najwyżej ok. 400 linii. Nazwy są robocze: jeśli w trakcie etapu lepszy podział wyniknie z kodu, zmienić i zapisać w „Wyniku”.

## 5. Zasady wspólne

1. **Najpierw test, potem przenoszenie.** Zachowanie, którego nie pilnuje żaden test, dostaje go przed ruszeniem kodu.
2. **Przeniesienie i zmiana to osobne commity.** Pierwszy przenosi kod bez zmian w treści, drugi go upraszcza. Wtedy widać, co naprawdę się zmieniło.
3. **Komentarze o pułapkach jadą razem z kodem.** Kilka opisów w `online-main.ts` stoi dziś nad niewłaściwą funkcją; przy przenoszeniu wracają na miejsce.
4. **Nietykalne:** `shared/physics`, `shared/aero`, `shared/instructor`, `shared/ai`, JSON-y samolotów (w S7 wolno tylko dodać nowe pole), układ bajtów, shadery.
5. **Zmieniony skrót złotego meczu oznacza błąd w refaktoryzacji.** Nie wpisywać nowego.
6. **Bez nowych zależności** i bez bibliotek do zarządzania stanem.
7. **Bez rusztowań na zapas.** Plik powstaje w etapie, który go używa.

**Etap jest skończony, gdy:**

- `npm run check` jest zielony (skrypt z S1);
- istniejące testy przeszły bez zmiany asercji, a ich liczba spadła tylko o testy usuniętego martwego kodu;
- etap serwera: skróty złotych meczów bez zmian; etap klienta: `npm run smoke` zielony i czas klatki w granicach szumu
  (`gfx-shots.mjs --ms`, ujęcia `osiemlot` z `--bots 7` i `gestwina`, na `--igpu` „niska” i na karcie dedykowanej „ultra”);
- w tym pliku jest „Wynik Sn”: co gdzie trafiło, **lista zmian zachowania** (może być „brak”), pułapki, rozmiary plików;
- jest wpis w `memory/` i commit.

## 6. Etapy

### S0. Punkt wyjścia: wypchnięcie, wdrożenie i gra (głównie user)

Dziś 38 commitów jest tylko na jednym komputerze, a `master` zatrzymał się na 26 grudnia. Bez znanego dobrego stanu nie da się odróżnić błędu grafiki v3 od błędu
refaktoryzacji.

1. **Limit wiadomości (B1):** `maxPayload` 64 KB w `server.ts` i test. Największa uczciwa wiadomość to usunięcie całej listy powtórek, przy limicie 300 MB ok. 24 KB.
2. Wypchnąć `feat/lotnisko`, scalić z `master`, oznaczyć tagiem `przed-refaktoryzacja`.
3. Wdrożyć **front i back razem** (`deploy/WDROZENIE-NA-VPS.md`).
4. User gra według listy z dodatku B. Poprawki z tej gry robimy **przed** S1 i przesuwamy tag.

**Gotowe, gdy** user powie, że gra działa dobrze, albo świadomie zostawi listę znanych usterek.

#### Wynik S0 (2027-01-01, punkty 1–3 zrobione, 1780 testów zielonych, BEZ zmiany protokołu — v12)

- **Limit (B1):** `MAX_MESSAGE_BYTES` (64 KB) w `server/src/server.ts`. Za duża wiadomość zamyka kodem 1009 tylko to połączenie, które ją wysłało. Dwa testy w `integration.test.ts`:
  zamknięcie nadawcy przy trwającym meczu kogoś innego oraz usunięcie 1001 powtórek naraz. Średnie nagranie ma 335 KB, więc 300 MB to ok. 940 numerów, czyli 25 KB.
- **Zmiana zachowania:** tylko ten limit.
- **Git:** `feat/lotnisko` wypchnięta i scalona z `master` (`80e4702`), tag `przed-refaktoryzacja` stoi na wdrożonym commicie.
- **Produkcja:** front i back z tego commitu. Sprawdzone od zewnątrz: strona, handshake v12, wiadomość 60 KB przyjęta, 65 537 bajtów odrzucone; 36 plików nagrań przetrwało wdrożenie.
  Cofnięcie: obrazy `deploy-frontend:przed-s0` i `deploy-backend:przed-s0` na VPS.
- **Sprostowanie:** commity nie były tylko na jednym komputerze. VPS miał je z wdrożeń paczką gita przez SSH, więc user grał już w wersję z 30 grudnia; serwer się od tamtej pory nie zmienił poza limitem.
- **Pułapka:** `docker compose up -d --build` zbudował nowy obraz frontu, ale zostawił stary kontener. Nginx trzyma wtedy poprzedni adres backendu i `/ws` może dawać 502; komenda w `WDROZENIE-NA-VPS.md`.

### S1. Krótki `CLAUDE.md` i porządki

- **Historia:** cała sekcja „Status faz” przechodzi bez skrótów do `docs/historia.md`, najnowsze na górze.
- **Nowy `CLAUDE.md`, ok. 15 KB:** stan projektu w kilku zdaniach, aktualna mapa katalogów (dziś brakuje w niej `menu/`, `replay/`, `audio/`, `scripts/`, `tools/`),
  komendy, konwencje, niezmienniki, reguły i decyzje z **dodatku A**, lista dokumentów z jednym zdaniem o każdym.
- **Nowa zasada pracy:** po etapie wpis trafia do `docs/historia.md`, a w `CLAUDE.md` zmienia się najwyżej jedno zdanie lub reguła. Test w `scripts/` pilnuje,
  żeby `CLAUDE.md` nie przekroczył 20 KB.
- **Martwy kod (B7):** `client/src/combatant.ts` (usunąć też wzmiankę w `memory/`), zależność `uplot`, `MATCH_SCORE_TO_WIN`, `MAX_BOTS`. Używane już tylko przez własne testy, więc usunąć razem z nimi:
  `rankFfa`, `buildScoreboard`, `isTargetOnMyTail`, `arenaZone`, `segmentCapsuleHit`, `wingspanM`. Przed usunięciem sprawdzić każdy jeszcze raz.
- **Kontrola typów (B6):** `tsconfig.scripts.json` dla `scripts/` i `tools/*.ts`, dołączony do `npm run typecheck`.
- **`npm run check`:** typy, lint, testy i build puszczone równolegle.

**Sprawdzenie:** każda reguła z dodatku A jest w nowym pliku; w nowej sesji od `/clear` zapytać o trzy losowe reguły. **Wdrożenie:** niepotrzebne.

#### Wynik S1 (2027-01-02, 1770 testów zielonych, BEZ zmiany protokołu — v12, nic do wdrożenia)

- **`CLAUDE.md`: 139 → 12,7 KB.** Każda reguła z dodatku A sprawdzona skryptem. Nowe w porównaniu z dodatkiem: niezmiennik 12 (zmiana na łączu podnosi `PROTOCOL_VERSION`), mapa katalogów
  i lista dokumentów. Limit 20 000 bajtów pilnuje `scripts/claude-md.test.ts`.
- **`docs/historia.md`:** cała sekcja „Status faz” (117 wpisów, 1012 linii) ułożona od najnowszych; skrypt potwierdził, że linie są te same. Tabela faz 0–22 i znaczenie numerów protokołu są na końcu.
- **Martwy kod (B7):** usunięte wszystko z listy oraz typy, które służyły tylko tym funkcjom (`ScoreInput`, `PilotScore`, `TeamScore`, `Scoreboard` w `shared`, `ArenaZone`). Skrypt szukający
  nieużywanych eksportów nie znalazł nic więcej; zostały eksporty potrzebne testom i sondom. Pliki produkcyjne klienta i serwera są co do bajtu takie same jak przed usunięciem.
- **Testy:** 1780 − 11 (testy usuniętych funkcji) + 1 (rozmiar `CLAUDE.md`). Testy kapsuły i rankingu sprawdzają teraz wprost `segmentCapsuleHitT` i `compareFfa`, z tymi samymi oczekiwaniami.
- **Typy (B6):** `tsconfig.scripts.json` obejmuje `scripts/` i `tools/*.ts`, wchodzi w `npm run typecheck`.
- **`npm run check`:** ok. 65 s, tyle co same testy.
- **Zmiany zachowania:** brak.
- **Pułapka:** przełączenie gałęzi w S0 zapisało pliki na dysku z CRLF (`core.autocrlf=true`) i `blasts.test.ts` przestał przechodzić, bo szukał tekstu z `\n`. Poprawiony odczyt. Testy, które czytają pliki
  tekstowe, mają ujednolicać końce linii; w S2 dotyczy to też skrótów liczonych z plików.
- **Na później:** czas testów wyznacza jeden plik, `head-on.test.ts` (60 s, a vitest nie dzieli pliku między procesy). Podział na dwa skróciłby całość do ok. 50 s.
- **Zostaje userowi:** w nowej sesji od `/clear` zapytać o trzy dowolne reguły. S1 zrobione na prośbę usera przed grą z dodatku B, więc poprawki z tej gry wejdą po S1, a tag `przed-refaktoryzacja` zostaje na
  wdrożonym commicie.

### S2. Siatka bezpieczeństwa

Testy, które wykryją zmianę zachowania. Kod gry bez zmian.

**Złote mecze serwera** (`server/src/golden-match.test.ts`): skrót wszystkich bajtów i wiadomości JSON wysłanych do graczy, obserwatora i rejestratora. Kilka
meczów po ok. 0,4 s, sterowanych z ziarna. Test sam sprawdza, że w środku wystąpiło:

- wszystkie sześć przyczyn straty: `air`, `ground`, `collision`, `flak`, `overheat`, `structure`;
- oba tryby, rewanż, przerwanie meczu, koniec przez strefę i przez eliminację;
- zerwanie łącza i powrót, wygaśnięcie miejsca, wycofanie, dołączenie w trakcie, obserwator;
- zniszczone stanowisko AA, urwane klapy, pożar, obsługa na lotnisku, boty wszystkich poziomów.

Bez tej listy test byłby pozorny: w próbnym meczu z losowym sterowaniem wystąpiły tylko `air` i `ground`. Rzadkie przypadki ustawia się stanem samolotu, tak jak
robią to `overheat.test.ts` i `landing-room.ts`.

**Przejście przez grę w przeglądarce** (`npm run smoke`): sterowanie Chrome'em z `gfx-shots.mjs` przechodzi do wspólnego `tools/browser.mjs`, a `tools/smoke.mjs` gra
scenariusze, każdy w osobnym Chromie, równolegle, razem do 2 minut:

1. menu → walka z botami → lot → Esc → koniec → ekran ustawień walki;
2. rozbicie → pasek po zestrzeleniu → obserwator → wyniki → poczekalnia → rewanż;
3. dwie osoby: pokój, drużyny, gotowość, start, wycofanie jednej, koniec u drugiej;
4. odświeżenie strony w meczu i zerwanie łącza na 5 s (mały pośrednik TCP między grą a serwerem) → powrót do swojego samolotu;
5. obserwator na żywo; powtórka: otwarcie, przewinięcie w obie strony, wyjście;
6. po każdym: brak błędów w konsoli, a liczba modeli i działających dźwięków wraca do stanu z menu.

**Gotowe, gdy** oba narzędzia wykrywają celowo wprowadzony błąd (np. usunięte czyszczenie dźwięku, zamieniona kolejność dwóch kroków w `step()`). **Wdrożenie:** niepotrzebne.

#### Wynik S2 (2027-01-02, 1775 testów zielonych, BEZ zmiany protokołu — v12, nic do wdrożenia)

- **Złote mecze:** `golden-match.test.ts` gra cztery mecze w ok. 3 s, a `golden-rig.ts` prowadzi w nich ludzi z ziarna i liczy skrót. Do skrótu wchodzi wszystko, co dostają gracze, obserwator i rejestrator, logi pokoju
  oraz dokładny stan samolotów co snapshot, bo na łączu wytrzymałość jest zaokrąglona do kilku poziomów. Skrót jest po każdym etapie meczu, więc pierwszy różny mówi, gdzie szukać.
- **Lista zdarzeń z planu:** wszystkie wystąpiły, pilnuje tego osobny test. Ponad plan: strażnik NaN, zawinięcie mapy, przejęcie slotu przy wiszącym starym łączu, zasługa za pożar, 5 na 5 na dużym pierścieniu.
- **Próba na zepsutym `game-room.ts`:** 78 zmian, wykryte 67. Z pozostałych 11 dziewięć nie ma praktycznego skutku (sąsiednie kroki od siebie niezależne, zerowanie tego, co i tak jest puste).
  Dwie mogłyby coś zmienić tylko przy zbiegu zdarzeń w jednym ticku i test ich **nie pilnuje**: role skrzydłowych po ruchu zamiast przed nim oraz urwanie klap po zderzeniu zamiast przed nim. W S6 nie zmieniać ich miejsca w `step()`.
- **`npm run smoke`:** pięć scenariuszy w ok. 55 s, po cztery naraz, na własnym serwerze i Vite (porty 5183 i 3011), więc działa obok `npm run dev` i nie zostawia nagrań. Jeden scenariusz: `npm run smoke -- --only powrot`.
  Po każdym sprawdza konsolę oraz liczbę samolotów, modeli na scenie, pętli dźwięku i elementów strony względem menu. Po błędzie zapisuje zrzut i podaje jego ścieżkę.
- **Próba na zepsutym `online-main.ts`:** siedem błędów, wszystkie wykryte (dwa dopiero po uzupełnieniu scenariuszy): niewyłączone silniki, niewyłączony wiatr, samoloty zostawione na scenie, panel powtórki zostawiony na stronie, wycofany gracz wciągany z powrotem do meczu,
  powrót po zerwaniu bez czystej sceny, tylko jedna próba powrotu.
- **`tools/browser.mjs`:** obsługa Chrome'a i procesów gry wyjęta z `gfx-shots.mjs`, który działa jak wcześniej.
- **Zmiany zachowania:** brak, kod gry nietknięty.
- **Czego to nie obejmuje:** Firefoksa, prawdziwej myszy (blokada kursora, luneta, Alt), pełnego ekranu, wyglądu obrazu i warstwy `Connection` z `Lobby` (tej pilnuje `integration.test.ts`).
- **Pułapki:** skróty liczone na Node 24; inna wersja może inaczej liczyć `Math.sin` i zmienić je bez winy kodu, tak jak w `frozen-levels.test.ts`. Liczba wszystkich obiektów sceny po meczu rośnie, bo pula odłamków powstaje
  przy pierwszym użyciu i zostaje, dlatego `smoke` liczy tylko modele.

### S3. Klient: samolot jako jeden obiekt

16 map zamienia się w klasę `PlaneView`, a zbiór samolotów w `Fleet`. Znika `dropMissingPlanes` z listą kasowań: usunięcie samolotu to jedno `dispose()`.

- `PlaneView` ma stały typ i konfigurację. Gdy samolot zmienia typ, powstaje nowy obiekt.
- Wrak to jedno pole: brak, na lądzie (czas, ułożenie) albo tonący (czas). Dziś są to cztery zbiory.
- Poza przychodzi z jednego z trzech źródeł: predykcja, interpolacja, powtórka. `updatePlanes` ma dziś osobne gałęzie z powtórzonym kodem.
- `GunSites` zbiera model, dźwięk i dym stanowisk AA z czterech równoległych tablic.

**Pułapki, na które uważać:**

- `setDamage` musi wyprzedzać uderzenie w ziemię, a `groundMarks.put` musi wyprzedzać `layWreck`, bo ten kładzie samolot płasko;
- samolot widziany pierwszy raz jako `dead` nie wybucha (powrót do meczu, skok w powtórce);
- skok w powtórce czyści historię samolotów, ale zostawia modele, inaczej wczytywałyby się od nowa;
- w cichym kroku powtórki dźwięki milczą, a efekty działają;
- zero nowych obiektów w każdej klatce.

**Gotowe, gdy** `online-main.ts` jest krótszy o ok. 600 linii. **Wdrożenie:** sam front.

#### Wynik S3 (2027-01-02, 1790 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia sam front)

- **`online-main.ts`: 3859 → 3309 linii** (−550). Zniknęło 16 map i zbiorów o samolotach, cztery tablice stanowisk i listy kasowań `dropMissingPlanes` i `forgetPlanes`.
- **`game/plane-view.ts` (`PlaneView`, 421 linii):** jeden samolot: model, uszkodzenia, podwozie, stery, dym, dźwięk i wrak. Wrak to jedno pole: brak, na lądzie (czas, ułożenie) albo na wodzie (czas).
  `update` ustawia samolot i dźwięk, `emit` wypuszcza dym, ogień, kurz i parę, `dispose` usuwa wszystko naraz.
- **`game/fleet.ts` (`Fleet`, 146 linii):** wszystkie samoloty. `sync` przyjmuje snapshot, `update` bierze ruch z interpolacji albo z nagrania (ten sam interfejs `sample`), a własny samolot z predykcji. Jedna ścieżka kodu zamiast dwóch gałęzi.
  Skok w powtórce (`forgetHistory`) tworzy nowe `PlaneView` na tych samych modelach, więc nie ma listy pól do zerowania.
- **`game/gun-sites.ts` (`GunSites`, 88 linii):** stanowiska AA.
- **Testy:** 15 nowych (`fleet.test.ts`, `gun-sites.test.ts`), po jednym na każdą pułapkę z listy wyżej. Z 13 celowych błędów wykryły 11; z dwóch pozostałych jeden niczego nie zmienia na ekranie, a na drugi
  zaostrzono test.
- **Porównanie ze starym kodem:** stare funkcje wycięte z gita i nowy `Fleet` dostały te same nagrania walk, w trybie powtórki ze skokami i w trybie meczu z predykcją. Każde wywołanie modelu, dźwięku i efektów było takie samo.
  To porównanie wykryło jedyny błąd przenoszenia: wrak przestawał dymić w fazie `respawning`. Test był jednorazowy i nie ma go w repo.
- **Czas klatki:** bez zmian w granicach szumu. „Ultra” na RTX 5070 Ti: `osiemlot` 1,04 → 1,03 ms, `gestwina` 3,65 → 3,70 ms; „niska” na Radeonie z procesora: 12,70 → 12,16 i 10,69 → 10,96 ms.
  Te ujęcia mierzą samo rysowanie, więc kod samolotów zmierzono osobno. Sam kod samolotów kosztuje 7,0 zamiast 8,7 µs na klatkę przy dziesięciu samolotach.
- **Zmiany zachowania** (żadnej nie widać w zwykłej grze):
  - prędkość samolotu zaczyna od wartości ze snapshotu, a nie od zera albo od pilota o tym samym numerze z poprzedniego meczu (jedna z dwóch nieczyszczonych map); drugą był czas leżenia wraku;
  - pasek wczytywania liczy modele, które są na scenie, a nie wszystkie utworzone od początku meczu;
  - zmiana typu w trakcie meczu daje nowy samolot bez historii. Dziś się nie zdarza, bo w meczu jest jedno życie.
- **Gra usera (2027-01-02, lokalnie, na kodzie po S3):** „wygląda, że jest ok”. Lista z dodatku B nadal otwarta.
- **Zostaje w `online-main.ts` na S4 i S5:** predyktor, interpolator, kamera obserwatora (`spectated`), świst wiatru i `quietStep`.

### S4. Klient: sesja, fazy i stan meczu

Najbardziej ryzykowny etap. Zaczyna się od testów, bo dziś nie ma ani jednego.

1. **Przejścia jako czysta funkcja** w `session/flow.ts`: zdarzenie i stan wchodzą, decyzja wychodzi, bez DOM i sieci. Przed przeniesieniem spisać testami
   dzisiejsze zachowanie:
   - wiadomość „mecz trwa” nie wciąga gracza, który się wycofał;
   - powrót pokoju do poczekalni nie zamyka tabeli, którą gracz jeszcze czyta;
   - nowy mecz wciąga gracza z tabeli wyników;
   - wznowienie w meczu zaczyna od czystego stanu, a wznowienie pokoju po meczu budzi poczekalnię;
   - token nie jest nadpisywany w trakcie wznawiania, a zapisuje się przy wejściu do pokoju;
   - przejście na inny ekran menu anuluje oczekujące wejście do pokoju;
   - „Walka z botami” nigdy nie pokazuje poczekalni;
   - zamknięcie serwera wyłącza automatyczny powrót;
   - po F5 i 1,5 s ciszy serwera pojawia się ekran tytułowy.
2. **`game/match.ts`:** obiekt ze wszystkim, co żyje jeden mecz: predyktor, interpolator, `Fleet`, tabela, frakcje, śmierć gracza, dane HUD-u. Wejście do meczu tworzy
   nowy, wyjście go zamyka. `resetGameState`, `forgetPlanes` i częściowe czyszczenie w `enterWaiting` znikają. Numer `sequence` zostaje poza meczem.
3. **`connection.ts` i `room.ts`** przejmują resztę: tworzenie połączenia, kolejkę akcji, powrót po zerwaniu, wejścia i wyjścia.

ESLint dostaje regułę: `session/` nie importuje z `game/`, `hud/` ani `three`; `game/` nie importuje z `net/net-client`.

**Gotowe, gdy** scenariusze 1–4 z `npm run smoke` przechodzą, a `online-main.ts` jest krótszy o dalsze 700 linii. **Wdrożenie:** sam front; user gra z drugą osobą
i zrywa łącze.

#### Wynik S4 (2027-01-02, 1848 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia sam front)

- **`online-main.ts`: 3309 → 2408 linii** (−901). Z modułu zniknęły wszystkie zmienne o pokoju, połączeniu i trwającym meczu; zostało jedno `match`, puste w menu.
- **`session/flow.ts` (288 linii):** przejścia jako czysta funkcja: stan i zdarzenie wchodzą, nowy stan i lista czynności wychodzi. Dziewięć zachowań z listy wyżej ma testy.
- **`session/connection.ts` (84):** pseudonim, token i ponawianie po zerwaniu. **`session/session.ts` (295):** zamienia wiadomości i kliknięcia na zdarzenia i wykonuje czynności; w planie nazywał się `room.ts`. Ekrany podaje mu `online-main.ts`
  przez `SessionScreens`, więc o scenie nie wie nic.
- **`game/match.ts` (210):** `Match`, czyli wszystko, co żyje jeden mecz albo jedną powtórkę. Wejście tworzy nowy, wyjście go zamyka (`openMatch`, `closeMatch`). `resetGameState`, `clearPlanes` i częściowe czyszczenie w `enterWaiting` zniknęły.
- **`game/own-plane.ts` (106)** i **`game/own-death.ts` (106):** własny samolot z predykcją oraz jego strata z wyborem oglądanego. Plan przewidywał `own-death.ts` na S5, ale `Match` potrzebował go już teraz.
- **ESLint:** `session/` nie zna `three`, `game/` ani `hud/`, a `game/` nie zna `net-client` ani `session/`.
- **Testy:** 58 nowych. Z 26 celowych błędów wykryły 24; dwa pozostałe nie mają skutku, dopóki w meczu jest jedno życie.
- **Porównanie ze starym kodem:** stare funkcje wycięte z gita i nowy kod dostały te same losowe zdarzenia: 3000 przebiegów przejść i powrotów po 60 zdarzeń oraz 150 meczów po 420 klatek. Wysyłane wiadomości, ekrany, zapisany token i stan meczu były te same
  poza dwiema różnicami niewidocznymi dla gracza (pierwsza jest na liście zmian niżej, druga wymagałaby dwóch kliknięć w jednej klatce). Porównania były jednorazowe i nie ma ich w repo.
- **`npm run smoke`:** pięć scenariuszy zielonych. Scenariusz `widz` raz padł przy pięciu przeglądarkach naraz: czekał 15 s zegara, a serwer zapisuje walki od 15 s czasu gry, który pod obciążeniem płynął wolniej (17,8 s). Teraz liczy snapshoty.
- **Czas klatki:** w granicach szumu względem S3. „Ultra” na RTX 5070 Ti: `osiemlot` 1,03 → 1,09 ms, `gestwina` 3,70 → 3,73 ms; „niska” na Radeonie z procesora: 12,16 → 12,21 i 10,96 → 10,73 ms.
- **Zmiany zachowania:**
  - w czasie zerwania łącza własny samolot leci dalej według predykcji. Dotąd zamierał w miejscu ze znacznikiem nad sobą, a kamera leciała sama, bo gra traciła wtedy numer gracza;
  - świeży token dostany w trakcie ponawiania nigdy nie zastępuje zapisanego przed wejściem do pokoju. Dotąd zastępował go, gdy gracz w tym czasie sam zaczął nowe połączenie;
  - gdy ostatni strzał i koniec meczu przyjdą między dwiema klatkami, wyniki też czekają na upadek;
  - przyrządy (wariometr, licznik obsługi) zaczynają każdy mecz od zera, a zniszczone stanowiska AA wracają już w poczekalni, a nie dopiero na starcie.
- **Zostawiona usterka, sprzed etapu:** kto w czasie zerwania kliknie „Zakończ”, trafi do menu, ale po powrocie łącza wróci do meczu. Naprawa wymaga decyzji, co zrobić z miejscem trzymanym przez serwer (S6).
- **Zostaje w `online-main.ts` na S5:** sterowanie, kamera, HUD i napisy, panel widza i powtórki, hak deweloperski, opcje grafiki.

### S5. Klient: sterowanie, HUD i reszta

- `controls/`, `hud/`, `app/`, `game/watching.ts` i `debug/ac-debug.ts` według §4.
- **Komunikat na środku ekranu** wybiera jedna czysta funkcja z jawną kolejnością i testami: obserwator, wrak, zestrzelenie, granica mapy, lądowanie.
- Napisy i kolory (`deathLabel`, wiersze tabeli, lista pilotów, pasek strefy) to czyste funkcje z testami.
- Skrypt sterowania z haka deweloperskiego podmienia wejście w jednym miejscu, zamiast siedzieć w środku `sendInputTick`.
- B4: napis po angielsku.

**Pułapki:** blokada kursora i pełny ekran mają osobne zachowanie w Firefoksie; przyciski myszy czyta się z `buttons`, nie z `button`; pierwszy klik tylko przejmuje mysz
i nie strzela. Wszystkie opisy tych miejsc przechodzą z kodem.

**Gotowe, gdy** `online-main.ts` ma najwyżej 500 linii, narzędzia `gfx-shots.mjs` działają bez zmian, a w plikach produkcyjnych nadal nie ma `__acDebug`.
**Wdrożenie:** sam front; user sprawdza mysz, Alt, lunetę i Esc w Chromie i w Firefoksie.

#### Wynik S5 (2027-01-02, 1895 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia sam front)

- **`online-main.ts`: 2408 → 482 linie** (na początku refaktoryzacji 3859). Zostało tworzenie obiektów, ekrany dla `Session`, otwieranie i zamykanie meczu oraz pętla klatki.
- **`controls/`:** `mouse-buttons.ts` (spust i luneta z maski `buttons`, pierwszy klik nie strzela), `view-control.ts` (kamery, luneta, Alt, kursor) i `pilot-input.ts` (klawisze i mysz → `InputFrame`, 60 Hz).
- **`hud/`:** `alerts.ts` (napis na środku: jedna funkcja z jawną kolejnością), `zone-status.ts`, `standings-view.ts` (nazwy, barwy, wiersze list), `kill-feed.ts`, `own-hud.ts`, `overlays.ts`, a ponad plan `plane-markers.ts` i `frame-stats.ts`.
- **`game/`:** `watching.ts` (widz i powtórka), a ponad plan `battlefield.ts` (dymy, wybuchy, pociski, stanowiska AA wspólne dla wszystkich meczów) i `battle-events.ts` (zdarzenia walki).
- **`app/`:** `graphics.ts`, `loading-flow.ts`, `menu-wiring.ts`, a ponad plan `match-keys.ts` (Esc, Tab, M, N), `replays.ts` (od listy powtórek do odtwarzacza) i `session-texts.ts`.
- **`debug/ac-debug.ts` (478 linii, połowa to opis typów):** skrypt i pilot testowy podmieniają stery w jednym miejscu (`PilotInput.probe`). W plikach produkcyjnych nie ma `__acDebug`.
- **ESLint:** `game/`, `hud/` i `controls/` nie znają `net-client`, `session/` ani `app/`.
- **Testy:** 47 nowych. Z 26 celowych błędów wykryły najpierw 22, po uzupełnieniu testów wszystkie.
- **Porównanie ze starym kodem:** stare funkcje wycięte z gita i nowy kod dostały to samo: HUD 6000 losowych klatek, sterowanie i kamera 150 przebiegów po 500 klatek z losowymi klawiszami i myszą, widz i powtórka 24 nagrania
  z przewijaniem i 12 na żywo. Wszystko wyszło tak samo, poza poprawką Spacji z listy niżej, którą porównanie celowo omijało. Porównania były jednorazowe i nie ma ich w repo.
- **`npm run smoke`:** pięć scenariuszy zielonych.
- **Narzędzia:** `gfx-shots.mjs` bez zmian w kodzie robi wszystkie ujęcia, a w pomiarze `--stery` samolot odpowiada na każdy klawisz. `--stery` puszczać z jednym ujęciem (`--shots poscig`): po wszystkich ujęciach
  wyszły same zera, najpewniej dlatego, że walka zdążyła się skończyć.
- **Czas klatki:** w granicach szumu względem pomiaru tuż przed etapem. „Ultra” na RTX 5070 Ti: `osiemlot` 1,04 → 1,05 ms, `gestwina` 3,70 → 3,66 ms; „niska” na Radeonie z procesora: 12,39 → 12,34 i 10,55 → 10,61 ms.
- **Zmiany zachowania:**
  - B4: po zniszczeniu stanowiska angielska wersja pisze „✕ gun emplacement”;
  - Spacja trzymana przy przełączeniu okna (Alt+Tab) przestaje strzelać. Dotąd samolot strzelał dalej, aż do następnego naciśnięcia Spacji;
  - po zmianie poziomu grafiki w trakcie gry od razu zmienia się też liczba iskier i dymów z luf. Dotąd zostawała taka jak przy uruchomieniu gry.
- **Czego to nie sprawdza:** prawdziwej blokady kursora i pełnego ekranu, zwłaszcza w Firefoksie. To zostaje dla usera: mysz, pierwszy klik, lewy Alt, luneta ze strzelaniem i Esc, w obu przeglądarkach.
- **Zauważone, niezmienione:** podgląd sieci pod klawiszem N jest tylko po polsku.

### S6. Serwer: podział pokoju i limity

- `room/` i `combat/` według §4. `step()` zostaje w `GameRoom` jako czytelna lista kroków w tej samej kolejności.
- Moduły dostają wąskie interfejsy, a nie cały pokój. Publiczne metody `GameRoom` się nie zmieniają, więc testy i sondy botów zostają nietknięte.
- **Straty:** jedna funkcja `recordLoss(ofiara, przyczyna, sprawca)` zamiast siedmiu. Kolejność zdarzeń i asyst bez zmian, pilnują jej złote mecze.
- **Limity (B2, B3)** osobnym commitem: ping co 15 s i zamknięcie po dwóch brakach odpowiedzi, najwyżej 50 pokoi i 10 połączeń z jednego adresu. Liczby są moją
  propozycją. Gracz ma dostać zrozumiały komunikat, a nie zerwanie.
- **Adres do limitu:** `clientIp()` bierze pierwszy wpis `X-Forwarded-For`, a ten może podrobić sam klient. Do dziennika sesji wystarcza, do limitu trzeba brać
  wpis dopisany przez własne proxy (przedostatni, bo ostatni to adres NPM).
- Nagłówki bezpieczeństwa w `deploy/nginx.conf` i `npm audit` zależności produkcyjnych.

**Pułapki:** kolejność losowań z `damageRng`, `aaRng` i `rng` gracza musi zostać ta sama; źródła snapshotu trzymają żywe referencje, więc po zmianie samolotu trzeba
je przebudować; rejestrator dostaje to samo co gracze.

**Gotowe, gdy** `game-room.ts` ma najwyżej 700 linii, a skróty złotych meczów i `frozen-levels.test.ts` się nie zmieniły. **Wdrożenie:** sam backend i konfiguracja nginx.

#### Wynik S6 (2027-01-02, 1905 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia front i back)

- **`game-room.ts`: 2693 → 671 linii.** Zostały pola, kolejność kroków w `step()`, start, przerwanie i koniec meczu oraz publiczne metody, te same co przedtem. Żaden test ani sonda nie wymagały zmiany.
- **`room/`:** `seats.ts` (180), `lineup.ts` (319), `match-flow.ts` (229), `spawn.ts` (211), `pilots.ts` (262), `bot-situation.ts` (217), a ponad plan `server-player.ts` (255, głównie opis pól), `broadcast.ts` (120) i `chat.ts` (49).
- **`combat/`:** `gunnery.ts` (365), `wear.ts` (155), `losses.ts` (48). Stratę księguje jedna funkcja `recordLoss(ofiara, przyczyna, sprawca)`.
- **Granice:** moduły dostają mapę samolotów i to, czego potrzebują, a nie cały pokój. ESLint nie pozwala im importować `game-room`, `connection`, `lobby` ani `server`.
- **Porównanie ze starym kodem:** stary i nowy pokój dostały te same losowe polecenia i wysłały co do bajtu to samo: 180 sesji po 160 operacji (wejścia, zerwania, powroty, boty, drużyny, mecze, trafienia, pożary, NaN), powtórzone na 112 sesjach
  po scaleniu strat. Sześć celowych błędów porównanie wykryło. Było jednorazowe i nie ma go w repo. Złote mecze i `frozen-levels.test.ts` bez zmian.
- **Koszt:** pokój z 10 botami liczy się tyle samo co przed podziałem (0,021 ms na tick).
- **Limity (B2, B3):** najwyżej 50 pokoi (`MAX_ROOMS`) i 10 połączeń z jednego adresu (`MAX_CONNECTIONS_PER_ADDRESS`); ping co 15 s i rozłączenie po dwóch brakach odpowiedzi, czyli po 30–45 s. 50 pełnych pokoi to na komputerze dewelopera 1,2 ms z 16,7 ms na tick
  i 13 MB żywych danych. Na VPS (pół rdzenia, 256 MB) tego nie mierzyłem.
- **Adres do limitu inaczej niż w planie.** Przedostatni wpis `X-Forwarded-For` nie wystarcza: port 8087 jest otwarty na świat, a wchodzący tamtędy, z pominięciem NPM, wpisuje w nim, co chce. Dlatego nginx frontu wierzy w adres podany przez NPM tylko wtedy,
  gdy połączenie przychodzi z sieci prywatnej, i przekazuje go w `X-Client-Address`. Przy starszym froncie serwer bierze przedostatni wpis, więc kolejność wdrożenia jest dowolna.
- **nginx:** `X-Content-Type-Options`, `Content-Security-Policy: frame-ancestors 'self'`, `Referrer-Policy`, `Permissions-Policy`, bez numeru wersji. Cache ustala `map`, bo `add_header` w bloku `location` kasowałby nagłówki bezpieczeństwa.
  Sprawdzone na prawdziwym nginx 1.28 z serwerem gry za nim: typy plików, cache, 404, limit przez „NPM” i wprost, z podrobionymi nagłówkami.
- **`npm audit --omit=dev`:** 0 (było 2 wysokie: `ws` → 8.23.4, `mysql2` → 3.27.0). Zapis sesji do MySQL sprawdzony na produkcji.
- **Zmiany zachowania:**
  - przy 50 pokojach gracz dostaje komunikat, że nowego pokoju teraz nie założy; do istniejących wchodzi normalnie;
  - jedenaste połączenie z jednego adresu dostaje komunikat o zbyt wielu połączeniach z tej sieci;
  - gracz, któremu padło łącze bez zamknięcia połączenia, po 30–45 s jest w pokoju oznaczony jako rozłączony, a jego samolot przejmuje autopilot. Dotąd trwało to, aż zauważył system, nawet kilkanaście minut;
  - dziennik sesji zapisuje adres sprawdzony przez nginx, a nie pierwszy wpis, który mógł podać klient.
- **Czego limity nie załatwiają:** jeden adres może w ciągu minuty założyć i porzucić wszystkie 50 pokoi, bo porzucony pokój czeka 60 s na powrót gracza. Serwer to wytrzyma, ale inni nie założą wtedy nowego. Lekarstwem byłby limit nowych pokoi
  na adres; nie ma go w planie, więc go nie dodałem.
- **Wdrożone 2027-01-02 razem z S3–S5** (front i back, poprzednie obrazy: `przed-s3-s6`). Sprawdzone na produkcji: nagłówki, 20 s walki z botami przez `wss` (598 ramek), limit przez NPM i wprost przez 8087 z podrobionymi nagłówkami,
  menu w Chromie bez błędów w konsoli. Zostaje poprawić w `C:\AI\vps_home_pl_konfiguracja.md` zdanie, że backend czyta pierwszy wpis `X-Forwarded-For`.
- **Zauważone, niezmienione:** narzędzia deweloperskie mają 21 zgłoszeń w `npm audit` (głównie Vite), nie trafiają na serwer. `npm run smoke` puszczony razem z `check` i pomiarem pamięci raz nie usunął katalogu tymczasowego i zwrócił błąd, choć wszystkie scenariusze
  przeszły; sam, na spokojnej maszynie, jest zielony.

### S7. Samoloty i uzbrojenie w jednym miejscu

**Nowy samolot dotyka dziś 12 plików:** `loader.ts`, `plane-type.ts`, `plane-mesh.ts`, `audio-manager.ts`, `voices.ts`, `menu-ui.ts`, `plane-facts.ts`, `menu-camera.ts`,
`i18n.ts`, `credits.ts`, `blasts-preview.ts`, `tactics-cli.ts`. Po etapie:

1. JSON z parametrami i wpis w `plane-type.ts`;
2. jeden plik w `client/src/planes/`: model, dźwięk, lufy, wychylenia sterów, kadr w menu, osiągi, autorzy;
3. teksty w `i18n.ts`. Brakujący wpis ma być błędem kompilacji, a nie pustym miejscem w grze.

Podglądy i narzędzia przechodzą po `PLANE_TYPES`. Przepis „jak dodać samolot” trafia do `docs/`, razem ze skryptami Blendera i testami do uruchomienia.

**Uzbrojenie:** opcjonalne pole `loadouts` w JSON samolotu (nazwa, broń, ewentualnie masa), a `planeConfigOf(typ, wariant)` zwraca gotową konfigurację. Boty, celność, HUD
i dźwięk czytają broń z konfiguracji, więc działają bez zmian, pod warunkiem że rozstrzyga się ją raz: na serwerze przy odrodzeniu, u klienta w `PlaneView`. Dziś klient
pyta o nią po samym typie w kilku miejscach i to się zmienia. Wszystkie trzy samoloty mają dalej tylko wariant podstawowy, a drugi istnieje w teście.

- B5: loader odrzuca więcej niż dwie grupy broni.
- **Do zapisania, nie do robienia:** wariant zmieści się w wolnych bitach bajtu typu w snapshocie, a podbicie protokołu będzie potrzebne dopiero z pierwszym prawdziwym
  wariantem. Lista pilotów się do tego nie nadaje, bo niesie samolot **wybrany**, a nie ten, którym gracz właśnie leci.

**Czego ten etap nie skróci:** model 3D w Blenderze, strojenie fizyki i pomiar botów. To nadal większość pracy nad nowym samolotem.

**Gotowe, gdy** próbny czwarty samolot (kopia Spitfire'a na gałęzi roboczej) daje się dodać według przepisu i wystartować w meczu. **Wdrożenie:** front i back razem.

#### Wynik S7 (2027-01-02, 1916 testów zielonych, BEZ zmiany protokołu — v12, wdrożone front i back)

- **Nowy samolot to w kodzie trzy miejsca zamiast 12 plików:** JSON z wpisem w `plane-type.ts`, plik w `client/src/planes/` z linią w `index.ts` i teksty w `i18n.ts`. Przepis, razem ze skryptami Blendera i testami: [`nowy-samolot.md`](nowy-samolot.md).
- **`client/src/planes/`:** `plane-look.ts` (opis pól, 52 linie), `spitfire.ts`, `bf109.ts`, `zero.ts` (35–40 linii każdy) i `index.ts`. Są tam pliki modelu, wychylenia sterów, lufy, silnik, ton broni, kadr w menu, osiągi i autorzy.
- **Brakujący wpis zatrzymuje kompilację:** listę typów wyznacza `PLANE_TYPES`, a klucze tekstów powstają z nazwy samolotu. Testy modelu, podwozia i stanowiska sprawdzają, że obejmują wszystkie samoloty.
- **Podglądy i narzędzia:** `blasts-preview.ts` i `tactics-cli.ts` przechodzą po `PLANE_TYPES`, a `gfx-shots.mjs` bierze lufy i kadencję z konfiguracji. Wyjątek: domyślna lista `--planes` w `gfx-shots.mjs` nadal wymienia trzy samoloty.
- **Uzbrojenie:** pole `loadouts` w JSON i `planeConfigOf(typ, wariant)`. Klient pytał o broń po samym typie w czterech miejscach (salwa, dźwięk, licznik oglądanego samolotu, stanowiska AA); teraz czyta ją z `PlaneView` i `OwnPlane`. Serwer robił to już raz, przy odrodzeniu.
  Żaden samolot nie ma wariantu; Spitfire z działkami istnieje w testach `loadout.test.ts` po obu stronach.
- **B5:** loader odrzuca trzecią grupę broni, także w wariancie.
- **Porównanie ze starym kodem:** dane trzech samolotów, osiągi i lista autorów są co do wartości i kolejności takie same (jednorazowy test, nie ma go w repo). Złote mecze i `frozen-levels.test.ts` bez zmian, `npm run smoke` zielony.
- **Czas klatki:** w granicach szumu. „Ultra” na RTX 5070 Ti: `osiemlot` 1,05 → 1,04 ms, `gestwina` 3,66 → 3,65 ms; „niska” na Radeonie z procesora: 11,85 → 12,03 i 10,39 → 10,52 ms.
- **Próbny czwarty samolot** (kopia Spitfire'a pod nazwą `hurricane`, na gałęzi, której już nie ma): według przepisu pojawił się w menu na stanowisku z cieniem i podstawkami i leciał w meczu z botami. Wtedy wyszło, co przepis musi mówić o testach
  i o atlasie stanowiska, w którym nie ma już miejsca na czwarty cień. Modelu w Blenderze próba nie obejmowała, poza `apron.py` (58 s).
- **Zmiany zachowania:** brak. Samolot, którego nie ma na stanowisku w menu, zabierałby menu wszystkim pozostałym; teraz brakuje tylko jego. Dziś nie ma takiego samolotu.
- **Zauważone, niezmienione:** stałe `SPITFIRE_MK2`, `BF109_E` i `A6M2_ZERO` zostają w `loader.ts`, bo importuje je stamtąd ponad 30 testów. Nowy samolot ich nie potrzebuje.
- **Wdrożone 2027-01-02** (front i back, poprzednie obrazy: `przed-s7`). Sprawdzone na produkcji: nagłówki, pliki silników i modeli, lista autorów i kilka sekund walki z botami w Chromie bez błędów w konsoli.

### S8. Mapa jako obiekt

Dziś strefę, lotnisko, stanowiska i punkt krążenia botów czyta wprost ze stałych 12 plików produkcyjnych, a prawie wszędzie obok jest już przekazywany `terrain`.

- `GameMap` to `Terrain` z dodatkami: nazwa, strefa, lotnisko, miejsca stanowisk, pierścień startowy, pułap krążenia botów. Dzięki temu lista parametrów funkcji prawie
  się nie zmienia.
- Funkcje z `airfield.ts`, `zone.ts` i `emplacement.ts` biorą te dane z mapy. `landingFault` dostaje mapę jako argument.
- Ścieżki plików wyspy (rzeźba, maski, obiekty na ziemi, stanowisko menu) przechodzą u klienta do jednego opisu mapy.
- Nagranie walki zapisuje nazwę mapy; stare bez niej oznaczają obecną wyspę. `REPLAY_VERSION` bez zmian, bo mechanika się nie zmienia.
- **Rozmiar areny 20 km zostaje wspólny.** Zawijanie mapy liczy 13 plików, w tym boty, i nic dziś nie wymaga innego.

**Nowa mapa to przede wszystkim grafika, nie kod.** Generator terenu, rzeźba, maski, las, lotnisko i stanowisko menu (`terrain.ts`, `tools/island-relief.ts`, `island_relief.py`,
`ground.py`, `apron.py`) są napisane pod tę jedną wyspę. Ten etap usuwa przeszkody w kodzie gry, ale drugiej wyspy nie przybliża do gotowości. **Radzę go robić dopiero, gdy
nowa mapa będzie naprawdę następna w kolejce.**

**Gotowe, gdy** złote mecze się nie zmieniły, a test uruchamia mecz na małej sztucznej mapie z przesuniętą strefą i lotniskiem. **Wdrożenie:** front i back razem.

#### Wynik S8 (2027-01-02, 1924 testy zielone, BEZ zmiany protokołu — v12, wdrożone front i back)

- **Mapa ma w `shared` jedno miejsce:** `GameMap` (`world/game-map.ts`, 40 linii) to `Terrain` z nazwą, ziarnem, strefą, lotniskiem, miejscami stanowisk, pierścieniem startowym i pułapem krążenia botów.
  Liczby wyspy są w `world/island.ts` (39 linii); ze stałych zniknęły `ZONE_CENTER_*`, `ZONE_RADIUS_M`, `ZONE_LOITER_ALT_M`, `EMPLACEMENT_COUNT` i `RUNWAY_HALF_*`.
- **Kto pyta o mapę:** funkcje z `airfield.ts`, `landingFault`, `updateLifecycle` i `stepPilotedPlane` dostają mapę jako argument, a `ZoneControl` strefę w konstruktorze. Pokój dostaje gotową mapę (`new GameRoom(kod, mapa)`), więc test może podać własną.
- **Klient:** ścieżki plików wyspy i miejsce stanowiska z menu są w `client/src/map-files.ts`. Brakujący wpis dla nowej mapy zatrzymuje kompilację, a brakujący plik test `scripts/map-files.test.ts`.
- **Nagranie** zapisuje nazwę mapy; starsze, bez nazwy, czytają się jako wyspa. `REPLAY_VERSION` bez zmian.
- **Mecz na sztucznej mapie** (`server/src/game-map.test.ts`, 6 testów): strefa, lotnisko i działo leżą tam, gdzie na wyspie jest morze. Start, lądowanie z obsługą, przejęcie strefy, patrol bota, ogień działa i walka sześciu botów do końca.
  Zepsucie każdego z 11 miejsc, które czytają mapę, powoduje błąd któregoś z tych testów.
- **Zgodność ze starym kodem:** złote mecze, `frozen-levels.test.ts` i skrót mechaniki powtórek bez zmian, `npm run smoke` zielony.
- **Czas klatki** w granicach szumu. „Ultra” na RTX 5070 Ti: `osiemlot` 1,10 → 1,04 ms, `gestwina` 3,93 → 3,71 ms; „niska” na Radeonie z procesora: 12,07 → 12,35 i 10,38 → 10,29 ms.
- **Zmiany zachowania:** brak. Jedyna nowość na dysku to pole `map` w nagłówku nagrania.
- **Wdrożone 2027-01-02** (front i back, poprzednie obrazy: `przed-s8`). Sprawdzone na produkcji: pliki mapy, menu i 10 s walki z botami w Chromie bez błędów w konsoli, nazwa mapy w nagraniu.
- **Poza zakresem, czyli co jeszcze zatrzyma drugą mapę:**
  - klient i serwer biorą zawsze `DEFAULT_MAP`. Wybór mapy to jej nazwa w wiadomościach pokoju i nowy numer protokołu;
  - świat klienta powstaje raz, przy wczytaniu strony, więc zmiana mapy wymaga budowania go od nowa. Odtwarzacz powtórek nie czyta jeszcze nazwy mapy z nagrania;
  - położenie hangaru z Zero (`hangar-plane.ts`), granice kamery menu, wielkość obszaru z rzeźbą i rozmieszczenie lasu są napisane pod wyspę, tak jak generator terenu i skrypty Blendera.

### Kolejność i gdzie można przerwać

S0 → S1 → S2 są konieczne dla reszty. Potem S3 → S4 → S5, bo każdy korzysta z poprzedniego. S6 zależy tylko od S2, więc można go zrobić wcześniej. S7 wymaga S3.
Po każdym etapie gra nadaje się do wdrożenia. **Największy zysk dają S1–S4**; jeśli pojawi się coś pilniejszego, to dobre miejsce na przerwę.

## 7. Czego nie robimy

- **`bot.ts` (1358 linii), `protocol.ts` (1336), `loader.ts` (1086).** Mają dobre testy, a D1 je wyłącza. Jeśli po walkach doświadczonego gracza (T7) bot znów będzie
  często zmieniany, `bot.ts` jest pierwszym kandydatem: samo `update` ma 252 linie.
- **Długie funkcje grafiki** (`createForest`, `createOceanWater`, materiały). To opisy jednej rzeczy od początku do końca i podział ich nie uprości.
- **Przenoszenie istniejących plików klienta do katalogów.** Zatarłoby historię zmian bez zysku.
- **Formatowanie całego repo.** Prettier jest skonfigurowany, ale 340 z 397 plików go nie spełnia. Jednorazowa zmiana przykryłaby historię wszystkich plików.
- **Nowe funkcje gry**, także te z S7 i S8.

## 8. Ryzyka

| Ryzyko | Co z nim robimy |
| ------ | --------------- |
| S4 zepsuje powrót do meczu albo przejścia między ekranami | Testy przejść przed przeniesieniem, scenariusze 1–4 w `npm run smoke`, gra we dwóch po wdrożeniu |
| Kursor, pełny ekran i Alt zachowają się inaczej w Firefoksie | `npm run smoke` działa tylko w Chromie, więc po S5 sprawdza to user |
| Nowa struktura spowolni klatkę | Pomiar przed i po w tych samych ujęciach; zero nowych obiektów w klatce |
| Złoty mecz nie obejmie jakiejś ścieżki | Test sam wymaga listy zdarzeń z S2; zostają też 42 pliki testów serwera |
| Przy odchudzaniu `CLAUDE.md` zginie reguła | Dodatek A, pełna historia w `docs/historia.md`, część reguł pilnują testy |
| Etap nie zmieści się w sesji | Skończyć to, co działa i przechodzi testy, resztę zapisać w „Wyniku”. Nigdy nie zostawiać kodu w połowie |
| W trakcie wejdzie nowa funkcja i ruszy te same pliki | Nowe funkcje między etapami, nie w ich trakcie |

## 9. Status

| Etap | Temat | Stan |
| ---- | ----- | ---- |
| S0 | Wypchnięcie, wdrożenie, gra, limit wiadomości | 🟡 zostaje gra usera |
| S1 | `CLAUDE.md`, martwy kod, `npm run check` | ✅ |
| S2 | Złote mecze i przejście przez grę w przeglądarce | ✅ |
| S3 | Klient: samolot jako jeden obiekt | ✅ |
| S4 | Klient: sesja, fazy, stan meczu | ✅ zostaje gra z drugą osobą i zerwaniem łącza |
| S5 | Klient: sterowanie, HUD, reszta | ✅ zostaje próba myszy, Alt, lunety i Esc w Chromie i w Firefoksie |
| S6 | Serwer: podział pokoju, limity | ✅ S3–S6 wdrożone; zostaje gra usera |
| S7 | Samoloty i uzbrojenie w jednym miejscu | ✅ wdrożone; zostaje gra usera |
| S8 | Mapa jako obiekt | ✅ wdrożone; zostaje gra usera |

---

## Dodatek A. Co musi zostać w krótkim `CLAUDE.md`

Dziś te zasady są rozsiane po historii etapów. Nazwy sprawdzone w kodzie 2027-01-01. „Test” = złamanie reguły zatrzyma test, „pamięć” = nikt tego nie wykryje.

**Po zmianie X zrób Y**

| Zmiana | Co zrobić | Pilnuje |
| ------ | --------- | ------- |
| Teren, `SUN_DIR`, obiekty na ziemi | `island_relief.py`, `ground.py`, `apron.py` | test |
| Skały w `ground.py` | także `island_relief.py` | pamięć |
| Maski wyspy | `node --import tsx tools/island-relief.ts`, sprawdzić najgęstszy las, w razie potrzeby `SEED` w `forest-layout.ts` i ujęcia `gestwina*` | pamięć |
| Model samolotu | `MODEL_FILE` i `KIT_VERSION` w `planekit.py`, potem `damage.py`, `debris.py`, `gear_parts.py`, `apron.py` | częściowo test |
| Podwozie | `gear_parts.py`, `apron.py` | częściowo test |
| Mgła wokół kamery (`mist`) | `cloud-shapes.test.ts` | test |
| Dowolny plik graficzny | nowy numer w nazwie | pamięć |
| Nowy asset CC-BY | `assets/LICENSES.md` i `menu/credits.ts` w tym samym commicie | pamięć |
| Teren, lotnisko, lufy, strefy, podwozie, stanowiska | podbić `REPLAY_VERSION` | test |
| Strojenie fizyki | `plane-facts.ts`, skróty w `frozen-levels.test.ts` | test |
| Broń albo `hpPool` | `matchup.test.ts` | test |
| Teren, stery, unikanie ziemi | `low-chase.test.ts` | test |
| Nowy stan narastający w fizyce | dopisać do `HiddenPilotState` | pamięć |
| Nowe zachowanie asa | pole w `difficulty.json`, gdzie 0 = wyłączone; pomiar `npm run taktyka` względem `po-t5`; ziarna 1–660 zużyte | częściowo test |

**Grafika**

- Klatkę rysuje tylko `pipeline.render`, shadery kompiluje `pipeline.compileAsync` albo `pipeline.warmUp`.
- Nowy materiał przezroczysty przechodzi przez `hideBehind` (po ustawieniu `blendSrc` i `onBeforeCompile`) i przelicza krycie (`screenOver`, `linearCover`, `setCoverLikeScreen`).
  Materiał samolotu przechodzi przez `markPlane`.
- Własny materiał z `fog: true` ma `...fogUniforms()` i nie powtarza nazw ze `SKY_GLSL`.
- Własny shader ze słońcem woła `cloudSun` i `fireGlow` oraz ma `...cloudShadow.uniforms` i `...fireUniforms`.
- Obiekt widoczny w odbiciach oznacza `showInReflections`, a materiał, który je pokazuje, `reflectSurroundings`.
- Wysokość rysowanego gruntu podaje tylko `drawnTerrainHeightM`. To, co na nim leży, układa od nowa `world.onGroundMoved`, a po zmianie wyglądu, cieni lub kształtu gruntu
  woła się `undergrowth.groundChanged`. Grunt, morze i niebo rysują się po drzewach (`DRAW_ORDER`).
- Żaden poziom grafiki nie daje przewagi: liczba dymów i ognia, zasłanianie przez chmury i widoczność wroga są wszędzie takie same.

**Menu i ekrany**

- Scenę menu otwiera i zamyka tylko `openMenuScene` i `closeMenuScene` (po S4 ich odpowiedniki).
- Ekran z klawiaturą to klasa po `Panel`, a zużyty klawisz ma `defaultPrevented`. Ekran z danymi z serwera to `LiveScreen`.
- Treść do czytania idzie na `paper()`, nowy przycisk do listy selektorów z `--plate-h`.
- Ekran wczytywania zaczyna `startLoading`, zdejmuje tylko `advanceLoading`, a nowy krok trafia do `LOAD_STEPS`.

**Obowiązujące decyzje usera**

- Grafikę ocenia się z kilkuset metrów. Domyślna jest jakość „wysoka”, zintegrowana karta ma działać na „niskiej”, a na 4K wystarcza 100 Hz.
- Kształt i wielkość wyspy do kolizji zostają.
- As ma być wyzwaniem i zmienia się go tylko z mierzalnym zyskiem. Błędu celności słabszych botów nie naprawiamy. Pierścień startowy do 8 samolotów zostaje bez zmian.
- Strzelec nie dostaje znacznika ani dźwięku trafienia. Dźwięków uderzeń nie syntetyzujemy.
- Swoi są zieloni, wszyscy wrogowie czerwoni. „Wróć” to Esc. Tabela wyników nie znika sama.
- Gracz widzi tylko powtórki własnych walk.
- Zrzutów do akceptacji nie commitujemy.

## Dodatek B. Lista do gry w S0

Zastępuje kilkadziesiąt punktów „⏳ user” rozsianych po `CLAUDE.md`.

1. **Menu:** wygląd blachy i papieru, pasek wczytywania, samolot na lotnisku, hangar z Zero, Esc na pełnym ekranie (także w Firefoksie).
2. **Lot każdym z trzech samolotów, po 5 minut:** wyspa, las, chmury i woda z kilkuset metrów, ruch sterów i klap, celowanie, dym i wybuchy. Płynność na „wysokiej”
   i „ultra”, a na laptopie na „niskiej”.
3. **Lądowanie każdym samolotem:** czy udaje się po kilku próbach, czy 30 s postoju nie nudzi.
4. **Walka z asem:** 1 na 1 każdym samolotem i jedna walka 5 na 5. Czy da się wygrać i czy jego ruchy wyglądają naturalnie.
5. **We dwóch:** poczekalnia, ta sama drużyna, obserwator, zerwanie łącza na kilka sekund, odświeżenie strony w meczu.
6. **Powtórka:** otworzyć własną walkę, przewinąć, zmienić samolot i kamerę. Sprawdzić, czy lista przetrwała ponowne wdrożenie.
7. **Serwer:** `docker stats` podczas meczu z siedmioma asami.
