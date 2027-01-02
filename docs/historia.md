# Historia projektu

Wpis po każdym etapie albo większej poprawce, **najnowsze na górze**. Wpisów się nie skraca ani nie poprawia: opisują stan z dnia, w którym powstały.
To, co obowiązuje dziś (reguły, decyzje, niezmienniki), jest w [`CLAUDE.md`](../CLAUDE.md), a pułapki i powody decyzji w [`memory/`](../memory/MEMORY.md).

Wpisy do 2027-01-01 przeniesione bez zmian z `CLAUDE.md` (2027-01-02). Tam stały w innej kolejności, więc „wyżej” i „niżej” w ich treści może wskazywać w drugą stronę.
Nowy wpis: data, liczba zielonych testów, czy zmienia się protokół, co wdrożyć, na końcu „⏳ user” ze sprawami do sprawdzenia. Numer protokołu dopisywać w ostatniej sekcji.
Zaległe punkty „⏳ user” z tych wpisów zbiera dodatek B w [`refaktoryzacja-v2.md`](refaktoryzacja-v2.md).

## 2027-01-02

**Refaktoryzacja v2, S8 (2027-01-02, 1924 testy zielone, BEZ zmiany protokołu — v12, do wdrożenia front+back):** strefa, lotnisko, stanowiska AA, pierścień startowy i pułap krążenia botów należą do mapy (`world/game-map.ts`, dane wyspy w `world/island.ts`),
a pliki graficzne wyspy opisuje `client/src/map-files.ts`. Nagranie zapisuje nazwę mapy. Gra bez zmian i nadal ma jedną mapę; czego brakuje do drugiej, mówi „Wynik S8” w `docs/refaktoryzacja-v2.md`. To ostatni etap refaktoryzacji.
⏳ user: po wdrożeniu jedna zwykła walka z lądowaniem i jedna powtórka, poza tym nadal gra według dodatku B.

**Refaktoryzacja v2, S7 (2027-01-02, 1916 testów zielonych, BEZ zmiany protokołu — v12, wdrożone front+back):** wszystko, czym samolot różni się na ekranie i w głośnikach, jest w jednym pliku w `client/src/planes/`, a brak wpisu zatrzymuje kompilację.
Przepis na nowy samolot, sprawdzony na próbnym czwartym: `docs/nowy-samolot.md`. Jest też miejsce na warianty uzbrojenia (`loadouts` w JSON), ale żaden samolot jeszcze go nie ma, a gracz nie ma wyboru. Gra bez zmian. Szczegóły: „Wynik S7” w `docs/refaktoryzacja-v2.md`.
⏳ user: jedna zwykła walka, poza tym nadal gra według dodatku B.

**Refaktoryzacja v2, S6 (2027-01-02, 1905 testów zielonych, BEZ zmiany protokołu — v12, wdrożone front+back razem z S3–S5):** pokój na serwerze jest podzielony na moduły `room/` i `combat/`, a `game-room.ts` ma 671 linii zamiast 2693; gra wysyła te same bajty.
Nowe limity: 50 pokoi, 10 połączeń z jednego adresu i rozłączanie połączeń, które milczą przez 30–45 s. Do tego nagłówki bezpieczeństwa w nginx oraz `ws` i `mysql2` bez znanych luk. Szczegóły: „Wynik S6” w `docs/refaktoryzacja-v2.md`.
⏳ user: jedna walka z botami i jedna z drugą osobą, z wyłączeniem Wi-Fi na minutę; poza tym nadal gra według dodatku B.

**Refaktoryzacja v2, S5 (2027-01-02, 1895 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia sam front):** sterowanie i kamera są w `controls/`, napisy na obrazie w `hud/`, grafika, wczytywanie i menu w `app/`, widz i pole walki w `game/`,
a hak dla narzędzi w `debug/`. `online-main.ts` ma 482 linie zamiast 2408. Poprawione: angielski napis o zniszczonym stanowisku, strzelanie po Alt+Tab z wciśniętą Spacją, liczba iskier po zmianie poziomu grafiki. Szczegóły: „Wynik S5” w `docs/refaktoryzacja-v2.md`.
⏳ user: po wdrożeniu w Chromie i w Firefoksie: pierwszy klik (ma tylko złapać mysz), strzelanie z lunetą, lewy Alt, Esc na pełnym ekranie; poza tym nadal gra według dodatku B.

**Refaktoryzacja v2, S4 (2027-01-02, 1848 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia sam front):** przejścia między menu, poczekalnią i meczem oraz powrót po zerwaniu łącza są w `session/`, a stan meczu w jednym obiekcie (`game/match.ts`),
który powstaje przy wejściu i znika przy wyjściu. `online-main.ts` krótszy o 901 linii. W czasie zerwania łącza własny samolot leci dalej, zamiast zamierać. Szczegóły: „Wynik S4” w `docs/refaktoryzacja-v2.md`.
⏳ user: po wdrożeniu mecz z drugą osobą: zerwać łącze na kilka sekund, odświeżyć stronę w locie, wycofać się, zagrać rewanż; poza tym nadal gra według dodatku B.

**Refaktoryzacja v2, S3 (2027-01-02, 1790 testów zielonych, BEZ zmiany protokołu — v12, do wdrożenia sam front):** samolot na ekranie to jeden obiekt (`game/plane-view.ts`, `game/fleet.ts`) zamiast 16 osobnych map, a stanowiska AA mają własny moduł
(`game/gun-sites.ts`). `online-main.ts` krótszy o 550 linii, obraz i dźwięk bez zmian. Szczegóły: „Wynik S3” w `docs/refaktoryzacja-v2.md`.
⏳ user: po wdrożeniu jedna zwykła walka i jedna powtórka z przewijaniem; poza tym nadal gra według dodatku B.

**Refaktoryzacja v2, S2 (2027-01-02, 1775 testów zielonych, BEZ zmiany protokołu — v12, nic do wdrożenia):** siatka bezpieczeństwa przed podziałem dwóch największych plików. Cztery „złote mecze” liczą skrót wszystkiego, co wysyła pokój
(`golden-match.test.ts`), a `npm run smoke` przechodzi przez grę w przeglądarce w pięciu scenariuszach. Oba sprawdzone na celowo zepsutym kodzie. Kod gry bez zmian. Szczegóły: „Wynik S2” w `docs/refaktoryzacja-v2.md`.
⏳ user: nic nowego; nadal gra według dodatku B.

**Refaktoryzacja v2, S1 (2027-01-02, 1770 testów zielonych, BEZ zmiany protokołu — v12, nic do wdrożenia):** `CLAUDE.md` ma 12,7 zamiast 139 KB, a historia etapów jest w tym pliku. Usunięty martwy kod po trybie
jednoosobowym (pliki produkcyjne bez zmian co do bajtu), typy sprawdzane także w `scripts/` i `tools/`, nowe `npm run check`. Szczegóły: „Wynik S1” w `docs/refaktoryzacja-v2.md`.
⏳ user: w nowej sesji zapytać o trzy reguły z `CLAUDE.md`; gra według dodatku B.

## 2027-01-01

**S0 (2027-01-01, 1780 testów zielonych, BEZ zmiany protokołu — v12, wdrożone front+back):** serwer przyjmuje wiadomości najwyżej 64 KB (`MAX_MESSAGE_BYTES` w `server.ts`), `feat/lotnisko` scalona z `master`, tag `przed-refaktoryzacja`.
⏳ user: gra według dodatku B; poprawki z niej robimy przed S1 i przesuwamy tag.

**Refaktoryzacja v2 (`docs/refaktoryzacja-v2.md`, etapy S0–S8), projekt 2027-01-01.** Podział `online-main.ts` i `game-room.ts`, krótki `CLAUDE.md`
(historia do osobnego pliku), potem miejsce w kodzie na nowe samoloty, warianty uzbrojenia i nową mapę. Protokół, fizyka i boty bez zmian. Zastępuje `docs/refaktoring.md`.
Decyzja usera: najpierw wypchnięcie, wdrożenie i gra (S0), potem praca na kodzie.

## 2026-12-30

**HUD z epoki i Esc (2026-12-30, 1778 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu):** lista pilotów w locie to kartka z maszynopisem i pinezkami, a pasek strefy przyrząd na czarnej blasze (`hud.css`,
`panel-v1.avif`). Swoi są zieloni, wszyscy wrogowie czerwoni, na liście i na niebie; osobnych kolorów pilotów już nie ma (decyzja usera). Znacznik samolotu nie leży na nim: nick, model i kropka są nad samolotem, odległość pod nim (`enemy-marker.ts`). „Wróć” i „Opuść pokój” to wszędzie Esc, Backspace już nie wraca; w Firefoksie, gdzie Esc zamyka pełny ekran i do strony nie dociera, gra traktuje to jak naciśnięty Esc (`closedByEsc` w `fullscreen.ts`).
Szczegóły: `docs/menu-v2.md` §5 i §7. ⏳ user: akceptacja zrzutów, Esc na pełnym ekranie w Firefoksie.

**Dodawanie botów w poczekalni (2026-12-30, 1778 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu):** „Dodaj bota” to blaszana tabliczka w nagłówku listy pilotów, a nie tekst na kartce; dopóki gospodarz nie ma
z kim walczyć, jest od razu zaznaczona (`firstRoomItem`), a pod startem stoi podpowiedź. Szczegóły: `docs/menu-v2.md` §7. ⏳ user: akceptacja zrzutów.

**Zero w hangarze (2026-12-30, 1777 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu):** w hangarze za stanowiskiem z menu stoi model Zero z gry zamiast makiety pod plandeką (`hangar-plane.ts`),
oświetlony tylko przez wrota. Widać go tylko w menu, w meczu hangar jest pusty. Lotnisko to teraz `ground-v3.glb`. Szczegóły: `docs/menu-v2.md` §7. ⏳ user: akceptacja zrzutów.

**Ekran wczytywania (2026-12-30, 1771 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu):** sam żółty pasek postępu z podziałką (tablicę z ramą i napisami user odrzucił) przy wejściu do gry, starcie meczu, powtórce i zmianie jakości grafiki
(dotąd gra stała wtedy bez słowa do 6 s). Ekran znika dopiero po narysowaniu pierwszej klatki, więc obraz nie zamarza po F5. **Zaczyna go `startLoading`, zdejmuje tylko `advanceLoading`; nowy krok dopisać do `LOAD_STEPS`**
(`loading-progress.ts`). Poziom grafiki zmienia się 0,7 s po ostatnim naciśnięciu. Szczegóły: `docs/menu-v2.md` §7. ⏳ user: akceptacja wyglądu.

**Blacha i papier (2026-12-30, 1765 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu):** na życzenie usera menu i ekrany meczu wyglądają analogowo: tablica z malowanej blachy z nitami,
tabliczki na wkrętach, klawisze maszyny do pisania i pożółkłe kartki pod zaciskiem (`menu.css`, obrazy w `assets/menu/` ze skryptu `tools/blender/menu_textures.py`). Scena z samolotem, HUD i pasek widza bez zmian.
**Nowa treść do czytania idzie na `paper()` z `menu-parts.ts`, a nowy przycisk do listy selektorów z `--plate-h`;** po zmianie obrazu podbić wersję w nazwie. Szczegóły: `docs/menu-v2.md` §7. ⏳ user: akceptacja zrzutów.

## 2026-12-29

**Wygasły wulkan (2026-12-29, 1762 testy zielone, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W17):** na życzenie usera z góry zniknęły jęzory lawy i czerwony żużel; pod śniegiem jest szary piarg z płatami murawy
(`tools/island-relief.ts`, `island-material.ts`; opisy lawy i żużlu w W4 i W5 są nieaktualne). Kolizje bez zmian. **Po zmianie masek wyspy las losuje się od nowa: sprawdzić najgęstsze miejsca i w razie potrzeby zmienić `SEED` w `forest-layout.ts`.**
„Niska” na Radeonie z procesora do 15,3 ms, „ultra” w 1440p równo na limicie (4,9–5,1 ms). Szczegóły: „Po W17” w `docs/grafika-v3-rtx.md`. ⏳ user: akceptacja zrzutów.

**W17 (odbicia, strojenie i domknięcie, 2026-12-29, 1762 testy zielone, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W16; to był ostatni etap grafiki v3):** od „wysokiej” lakier i szyby samolotów odbijają prawdziwą wyspę,
morze i chmury (`surroundings.ts`, jedna ściana kostki na klatkę, 0,15 ms), a na owiewce pod słońce widać rysy (`plane-glass.ts`). Światło rozproszone zostaje z mapy nieba, żeby wróg był tak samo widoczny na każdym poziomie.
**Obiekt w odbiciach oznacza `showInReflections`, a materiał, który ma je pokazywać, `reflectSurroundings`.** Pierwsze wejście do menu trwa na „wysokiej” 7,5 zamiast 13 s, bo shadery kompilują się naraz (`pipeline.warmUp`). „Ultra” i „niska” mają bliższe progi drzew,
bo „ultra” przekraczała limit w `gestwina`. Budżety spełnione oprócz dwóch: osiem wybuchów naraz na Radeonie z procesora (18,3 ms) i pobieranie „średniej” (o 2,7 MB za dużo). ⏳ user: akceptacja zrzutów i ocena całej v3 w locie (§10).

**W16 (Zero, 2026-12-29, 1757 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W15):** Zero ma ruchome lotki, stery i klapy jak Spitfire, a „ultra” dostaje atlas 4K, więc wszystkie trzy samoloty
są gotowe. Stery są wycięte z jednolitej skorupy źródła (`split_controls` w `zero.py`), a skrzydło urywa się teraz tuż przed lotką. Malowanie, lufy, strefy i podwozie bez zmian, koszt w granicach szumu na obu kartach.
⏳ user: akceptacja zrzutów, ocena sterów w locie i klap przy lądowaniu.

## 2026-12-28

**Decyzje usera (2026-12-28):** gra toczy się głównie na kilkuset metrach, więc **najważniejszy jest widok z tej wysokości, a szczegóły widoczne tylko tuż nad ziemią są drugorzędne**; na monitorze 4K wystarcza 100 Hz (10 ms na klatkę).

**W15 (Bf 109, 2026-12-28, 1757 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W14):** Bf 109 ma ruchome lotki, stery i klapy jak Spitfire, a do tego sloty na krawędzi natarcia, które wysuwają się same
blisko granicy nośności, u siebie i u obcych (`slatOpening` w `control-surfaces.ts`; tylko obraz). „Ultra” dostaje atlas 4K. Oznaczenia, lufy, strefy i podwozie bez zmian, koszt w granicach szumu na obu kartach. Wskazówki dla Zero: „Wynik W15”.
⏳ user: akceptacja zrzutów, sloty w ciasnym wirażu i przy lądowaniu.

**W14 (ruchome stery i Spitfire, 2026-12-28, 1756 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W13):** lotki, stery i klapy Spitfire'a wychylają się na zawiasach (`control-surfaces.ts`): własne
ze sterowania, obce z ruchu ze snapshotów (klap u obcych nie widać). Lotka odpada z końcówką skrzydła, po zestrzeleniu stery zastygają. „Ultra” dostaje atlas 4K (`PlaneAtlas` w `plane-mesh.ts`), widoczny dopiero z kilku metrów.
**Po zmianie modelu samolotu podbić `MODEL_FILE` i `KIT_VERSION` w `planekit.py` i puścić `damage.py`, `debris.py`, `gear_parts.py`.** Lista kroków dla Bf 109 i Zero: „Wynik W14”. Koszt w granicach szumu na obu kartach.
⏳ user: akceptacja zrzutów, ocena sterów w locie i klap przy lądowaniu.

**W13 (efekty w grze, 2026-12-28, 1735 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W12):** dym za samolotem jest ciągłą bryłą oświetloną słońcem (`smoke-trail.ts`, `effects.ts`,
`effects-material.ts`), ogień rozjaśnia ziemię, wodę, las i samoloty (`fire-light.ts`), nad ogniem i za wydechem drga powietrze (`heat-haze.ts`, od „wysokiej”). Rozbity samolot rozpada się na kawałki własnego poszycia, zostawia
krater albo wypaloną bruzdę (`ground-marks.ts`) i słup dymu na 200 m. **Własny shader ze słońcem musi wołać też `fireGlow` i mieć `...fireUniforms`; liczba dymów i ognia nie może zależeć od poziomu grafiki.** „Ultra” w 4K do 5,5 ms
przy wybuchach, „niska” na Radeonie z procesora do 15,6 ms; tylko sztuczny test ośmiu rozbić naraz (`wybuchy8`) daje 18,7. ⏳ user: akceptacja zrzutów, ocena dymu i wybuchów w walce.

**W12 (ogień, dym i odłamki, 2026-12-28, 1726 testów zielonych, BEZ zmiany protokołu — v12, w grze jeszcze nieużywane, nic do wdrożenia):** pliki, z których W13 zrobi nowe efekty: wybuch, uderzenie w ziemię i w wodę, rozpad
w powietrzu i dym (`tools/blender/blasts.py`) jako dane, a nie gotowe barwy: krycie, światło z sześciu stron, temperatura i ruch między klatkami (`blast-frames.ts`). Do tego dziesięć odłamków na samolot wyciętych z jego poszycia
(`debris.py`; **po zmianie modelu samolotu puścić go od nowa**) oraz krater i spalenizna (`crater.py`, materiały w `wreckage-material.ts`). Podgląd: `blasts.html` w `npm run dev` albo `gfx-shots.mjs --wybuchy`.
⏳ user: akceptacja podglądu animacji.

**W11 (trawa i podszyt, 2026-12-28, 1715 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W10):** od „wysokiej” wokół kamery rosną trawa i kwiaty, paprocie w lesie, kępy na wydmach i kamyki na piargach,
do 150 m, a na „ultra” do 300 m (`undergrowth.ts`, `undergrowth-material.ts`, atlas z `tools/blender/undergrowth.py`). Miejsce, barwę i światło bierze trawa z mapy, którą rysuje shader gruntu (`ground-survey.ts`).
**Po zmianie wyglądu, cieni albo kształtu gruntu wołać `undergrowth.groundChanged`.** „Ultra” w 4K do 0,87 ms drożej, „niska” i „średnia” bez kosztu; „wysoka” w najgęstszym lesie ma już 3,0 ms z 3 dozwolonych.
⏳ user: akceptacja zrzutów, przelot nisko nad łąką (czy trawa nie wyskakuje i nie migocze).

**W10 (las w grze, 2026-12-28, 1689 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W9):** drzewa z W9 rosną na wyspie: 5, 12, 25 albo 50 tys. według poziomu, od „wysokiej” z krzewami, od „średniej”
z głazami (`forest-layout.ts`, `forest.ts`, `plant-material.ts`). Liście przepuszczają słońce, dół lasu jest ciemny, korony kołyszą się na wietrze (`wind.ts`), poziomy szczegółów przenikają się płynnie, a ukośne cienie na gruncie
mają kształt drzew (`forest-shadow.ts`). Las omija skałę, lawę i podejście do lotniska. **Po zmianie masek wyspy puścić `node --import tsx tools/island-relief.ts` i wyznaczyć na nowo ujęcia `gestwina*`.**
W najgęstszym miejscu „niska” na Radeonie z procesora 15,1 ms, „ultra” w 4K 7,2 ms. ⏳ user: akceptacja zrzutów, ocena w locie (przenikanie poziomów, migotanie drobnych gałązek).

**W9 (drzewa, krzewy i głazy, 2026-12-28, 1699 testów zielonych, BEZ zmiany protokołu — v12, nowe pliki w grze jeszcze nieużywane):** siedem drzew z prawdziwych gałązek stojących tam, gdzie w skanie, trzy krzewy
i cztery bazaltowe głazy, każde w trzech poziomach, a dalekie drzewa także jako obrazki z głębią (`tools/blender/flora.py`, `boulders.py`, razem 5,9 MB). Dane do wiatru są w barwach wierzchołków. Podgląd: `flora.html` w `npm run dev`
albo `gfx-shots.mjs --rosliny`. W grze zmieniła się jedna rzecz: chmura zza góry nie prześwituje już przy brzegu bliskiego drzewa i samolotu (`cloud-march.ts`, wdrożyć z frontem W1–W8). ⏳ user: akceptacja zrzutów.

## 2026-12-27

**W8 (cienie chmur, 2026-12-27, 1619 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W7):** chmury rzucają cień na wyspę, morze, las i samoloty (`cloud-shadow.ts`, na każdym poziomie ten sam),
odbijają się w wodzie i szybach (od „średniej”), a wysoko na niebie są pierzaste (`cirrus.ts`). W środku chmury jest jasna mgła i krople na obiektywie (`lens-drops.ts`). **Własny shader ze słońcem musi wołać `cloudSun` i mieć
`...cloudShadow.uniforms`; materiały `three` mają cień same.** Po zmianie mgły wokół kamery (`mist`) puścić `cloud-shapes.test.ts`. „Ultra” w 4K do 3,14 ms, „niska” na Radeonie z procesora do 14,2 ms.
⏳ user: akceptacja zrzutów, krople czy lekkie drżenie obrazu, ocena w locie.

**W7 (chmury wolumetryczne, 2026-12-27, 1612 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W6):** na „wysokiej” i „ultra” chmury są bryłami, przez które się przelatuje (`cloud-field.ts`, `cloud-march.ts`,
kształty z `tools/blender/cloud_volumes.py`); „niska” i „średnia” mają dalej obrazki, ale zasłaniają one wroga wcześniej, żeby żaden poziom nie dawał przewagi (`scripts/cloud-shapes.test.ts`). **`hideBehind` przygasza teraz materiał
przezroczysty także chmurami przed nim: wołać po ustawieniu `blendSrc` i `onBeforeCompile`.** „Ultra” w 4K do 3,04 ms, „niska” bez zmian. ⏳ user: akceptacja zrzutów, przelot przez chmurę.

**W6 (plaża i brzeg, 2026-12-27, 1607 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W5):** fala wbiega na piasek i zostawia mokry ślad w rytmie piany na wodzie (`surf.ts`), na plaży są wydmy,
kępy traw i wodorosty, poza nią bazaltowe skałki, a pas startowy wtapia się w piasek. **Po zmianie skał w `ground.py` puścić też `island_relief.py`.** „Ultra” w 4K do 0,14 ms drożej, „niska” na Radeonie z procesora do 13,3 ms.
⏳ user: akceptacja zrzutów, ocena ruchu fali i widoczności pasa w locie.

**W5 (teren w grze, 2026-12-27, 1606 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1–W3):** wyspa jest wulkanem: bazaltowe żebra, potoki lawy, czerwony żużel, piargi i śnieg z map z W4, a z bliska
kamienie i trawa z wypukłością (`island-mesh.ts`, `island-material.ts`, `ground-textures.ts`). Siatka 48, 24 albo 12 m według poziomu, w kaflach. **Rysowany grunt to `drawnTerrainHeightM` z `terrain.relief`; zmienia się po wczytaniu
pliku i ze zmianą poziomu, więc to, co na nim leży, układa od nowa `world.onGroundMoved`.** Grunt, morze i niebo rysują się po drzewach (`DRAW_ORDER`). „Niska” na Radeonie z procesora do 14,2 ms, „ultra” w 4K do 2,75 ms.
⏳ user: akceptacja zrzutów.

**W4 (rzeźba i mapy wyspy, 2026-12-27, 1596 testów zielonych, BEZ zmiany protokołu — v12, w grze jeszcze nieużywane, nic do wdrożenia):** pliki, z których W5 zrobi wulkan: żleby, żebra bazaltu, języki lawy, żużel i piargi
(`tools/blender/island_relief.py` + `tools/island-relief.ts`) oraz osiem tekstur z bliska (`ground_textures.py`, Poly Haven CC0). Kolizje i linia brzegu bez zmian: rysowany grunt odchyla się od trójkątów o −2 do +6 m,
a pod obiektami, na lądowisku i poniżej 15 m n.p.m. o zero (`scripts/island-relief.test.ts`). **Po zmianie terenu, `SUN_DIR` lub obiektów na ziemi puścić `island_relief.py`.** Podgląd: `island_preview.py`.

**W3 (obróbka obrazu, 2026-12-27, 1582 testy zielone, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1 i W2):** poświata wokół słońca, ognia i blasku na wodzie (od „średniej”), cienie w zakamarkach
i promienie słońca („wysoka” i „ultra”), krzywa kontrastu z lekko cieplejszymi światłami (wszędzie), rozmycie ruchu przy obrocie kamery (tylko „ultra”, wyłącznik w ustawieniach; samoloty zostają ostre).
**Nowy materiał przezroczysty musi przejść przez `hideBehind`, a materiał samolotu przez `markPlane`** (`frame-alpha.ts`), inaczej cienie rysują się na dymie, a samolot się rozmywa.
Cała obróbka do 0,86 ms na „ultra” w 4K, „niska” na Radeonie z procesora do 12,3 ms. ⏳ user: akceptacja zrzutów, ocena rozmycia ruchu w locie.

**W2 (niebo i powietrze, 2026-12-27, 1575 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu razem z W1):** niebo, mgła, słońce i światło rozproszone mają barwy z fizycznego modelu
powietrza (`atmosphere.ts`): granatowa góra, ciepło przy słońcu, dal, która niebieszczeje. Morze sięga 62 km, więc z wysoka zniknął szeroki pas mgły. **Własny materiał z `fog: true` musi mieć `...fogUniforms()`,
a nazw ze `SKY_GLSL` nie wolno w nim powtarzać** (chmury przez to zniknęły). Koszt w granicach szumu pomiaru. Samolot z 200–300 m odcina się od tła wyraźniej niż dotąd, z 2 km na tle nieba podobnie. ⏳ user: akceptacja zrzutów.

**T7 (sprawdzenie całości, 2026-12-27, 1572 testy zielone, BEZ protokołu — v12, deploy samego backendu razem z T2–T6; etap otwarty):** as po całej v3 na ziarnach 101–180 wygrywa sam 28 842 zamiast 14 433 z 34 560 walk, w grupie traci więcej od wroga
w 909 zamiast 8113 z 19 200, żadne pole nie jest gorsze. Nowe: `npm run nagrania as` opisuje straty asa w walkach z ludźmi (`server/ace-review.ts`), a as czekający w strefie zatacza szerokie koło i trzyma prędkość (`patrolTurnDeg`): przeciw rozpędzonemu
wrogowi wygrywa 463 : 63 zamiast 358 : 136 (`npm run taktyka strefa`). Następne zmiany porównywać z `po-t5`. ⏳ user: wdrożenie, walki doświadczonego gracza z asem na każdym samolocie, potem analiza nagrań (`docs/nagrywanie-walk.md`).

**W1 (obraz w HDR i poziom „ultra”, 2026-12-27, 1570 testów zielonych, BEZ zmiany protokołu — v12, deploy samego frontu):** scena rysuje się w świetle liniowym do bufora HDR z MSAA i głębią 32-bitową,
a na barwy ekranu zamienia ją ostatni przebieg z szumem przeciw pasom na niebie (`render-pipeline.ts`); własne odblaski słońca (`sun-flare.ts`). Obraz ma wyglądać jak dotąd.
**Klatkę rysować tylko przez `pipeline.render`, kompilować przez `pipeline.compileAsync`; efekt przezroczysty musi przeliczyć krycie** (`screenOver`, `linearCover`, `setCoverLikeScreen` w `tone-mapping.ts`).
„Niska” na Radeonie z procesora do 14,2 ms, „ultra” w 4K do 1,9 ms. ⏳ user: akceptacja zrzutów.

**Grafika v3 dla kart RTX 5000 (`docs/grafika-v3-rtx.md`, etapy W1–W17), plan zaakceptowany 2026-12-27, wszystkie etapy zrobione 2026-12-29.** Obraz w HDR, atmosfera, rzeźba wyspy,
chmury wolumetryczne, las, efekty, ruchome stery. Nowy poziom „ultra”, domyślna zostaje „wysoka”. Zmienia się tylko klient; kształt wyspy do kolizji (`terrain.ts`)
i `SUN_DIR` bez zmian (decyzja usera: wielkość wyspy mniej więcej zachowana).

**Obserwator i 5 na 5 (`docs/obserwator-i-5v5.md`, 2026-12-27, 1564 testów zielonych, BEZ zmiany protokołu — v12, deploy front+back RAZEM):** w pokoju mieści się 10 samolotów i do 8 obserwatorów. Rolę obserwatora wybiera się w „Walce z botami”,
w „Grze wieloosobowej” i w poczekalni; działa też w pełnym pokoju i w trakcie walki, a powtórka trafia na listę obserwatora. Serwer trzyma obserwatorów poza `players` (symulacja ich nie widzi), klient ogląda w fazie `playing` z `live`
i panelem wspólnym z powtórką (`replay/watch-bar.ts`). **Pierścień startowy do 8 samolotów zostawić bez zmian**, bo stoją na nim pomiary botów.
**Decyzja usera o sprzęcie:** domyślna jakość grafiki to wysoka (nowoczesne karty dedykowane), a na zintegrowanej karcie gra ma działać tylko na niskiej. ⏳ user: akceptacja zrzutów, ocena oglądania, płynność 5 na 5.

**T6 (powtórki, 2026-12-27, 1541 testów zielonych, BEZ zmiany protokołu — v12, deploy front+back RAZEM, najlepiej z T2–T5):** serwer nagrywa każdą walkę (`server/replay-store.ts`, wolumen `replays`, najwyżej 300 MB), a w menu są „Powtórki”:
lista własnych walk z kasowaniem i odtwarzacz z osią czasu, tempem, wyborem samolotu i swobodną kamerą (`client/src/replay/`, `menu/replays-screen.ts`). Decyzja usera: gracz widzi tylko swoje walki (klucz w przeglądarce).
**Po zmianie terenu, lotniska, luf, stref, podwozia albo stanowisk podbić `REPLAY_VERSION`** (każe `scripts/replay-version.test.ts`): starsze nagrania zablokują się na liście. `npm run dev` nagrywa do `nagrania/`. Opis: `docs/nagrywanie-walk.md`.
⏳ user: akceptacja zrzutów; po wdrożeniu sprawdzić, czy lista przetrwa kolejne. Powtórki innego gracza user zdobędzie, oglądając jego walkę jako obserwator.

**T5 (próby manewrów, 2026-12-27, 1519 testów zielonych, BEZ protokołu — v12, deploy samego backendu razem z T2–T4):** gdy wróg celuje w asa, as co 0,2 s sprawdza w prawdziwej fizyce gry 10 ruchów na 3 s naprzód, z pociskami w locie,
i wybiera najlepszy (`ai/trials.ts`, `ai/salvo.ts`, `trialRangeM`); poza tym latają reguły z T2–T4. Na ziarnach 461–540 sam przegrywa 5402 zamiast 7458 walk, w grupie 941 zamiast 2134, zderzeń 204 zamiast 378; z asem po T4 wygrywa 641 : 277.
Wrak gracza strzela aż do ziemi, a as lecący prosto pod ten ogień ginął prawie zawsze; teraz schodzi z drogi (z symulowanym człowiekiem 17 śmierci zamiast 356 na 360). Decyzja kosztuje 59 zamiast 1,8 µs, krok pokoju z 7 asami średnio 0,056 ms.
**Decyzje usera:** zasada „as zawsze idzie na czołówkę” (D8) już nie obowiązuje, była obejściem słabości bota; czas walki jest drugorzędny (D9). Tabela reguł osobno dla par samolotów nic nie dała. Zużyte ziarna: 1–660, następne zmiany
porównywać z `po-t4`. ⏳ user: obciążenie serwera w meczu z 7 asami (`docker stats`).

**T4 (sam przeciw dwóm i grupa, 2026-12-27, 1520 testów zielonych, BEZ protokołu — v12, deploy samego backendu razem z T2 i T3):** w grupie atakuje każdy as (`wingmanRangeM` 0; skrzydłowy z lipca 2026, który wisiał 1000 m dalej
i nie strzelał, został tylko u „trudnego”), ciężko uszkodzony walczy dalej (`fightsDamaged`), a w czołówce odbija 0,7 s przed zderzeniem. Na ziarnach 301–380 w grupie traci więcej od wroga w 2063 zamiast 2694 z 19 200 walk, średnio 52 zamiast 69 s;
sam przeciw jednemu i dwóm wygrywa 26 736 zamiast 26 230 z 34 560. Z dwoma asami po T3 nadal przegrywa ok. 80 % walk. Splot Thacha, rozdzielanie wrogów i odchodzenie po minięciu nic nie dały. Zużyte ziarna: 1–380; następne zmiany porównywać
z `po-t3`.

**T3 (pierwsze spotkanie, 2026-12-27, 1516 testów zielonych, BEZ protokołu — v12, deploy samego backendu razem z T2):** as celuje w dół także w czołówce, według terenu przed sobą (`headOnFloorM`; wcześniej unikanie ziemi zadzierało mu nos,
a wróg z dołu strzelał), i obraca się na wroga, zanim ten wyceluje (`headOnNoseDeg`). Na ziarnach 221–300 wygrywa 24 391 zamiast 21 651 z 28 800 walk, średnio w 62 zamiast 94 s; Spitfire z zamrożonym Bf 109 194 : 122 (było 143 : 175),
stary as z nowym przegrywa 376 : 1046. W sondzie jest nowy przeciwnik `uparty`, który nie schodzi z czołówki. Uniki w czołówce, wcześniejszy ogień i dobór strony zakrętu po minięciu nic nie dały.
**Decyzja usera: nie ma „zbyt groźnego” asa**, ma być wyzwaniem; komu za trudno, wybiera łatwiejszy poziom.

**T2 (Spitfire i Bf 109 przeciw Zeru, 2026-12-27, 1509 testów zielonych, BEZ protokołu — v12, deploy samego backendu):** as w każdym samolocie nie schodzi z czołówki, strzela od 900 m i odbija 1 s przed zderzeniem, także z botami
i ze Spitfire'a przeciw działkom (decyzja usera, zastępuje obie notatki o czołówkach wyżej); potem odchodzi na 1500 m i wraca. Na ziarnach 101–180 wygrywa 19 355 zamiast 13 451 z 23 040 walk, średnio w 69 zamiast 164 s;
trudne Zero: Spitfire 56 : 21, Bf 109 70 : 9 na 80 (było 22 : 52 i 26 : 41). Zderzeń trochę więcej (101 → 121). Działa też przeciw wrogowi, który nie ustępuje i strzela. Wznoszenie z koła, klapy, nurkowanie z rewersami i większa
prędkość w zakręcie nic nie dały.

**T1 (zestaw pomiarowy i rejestrator, 2026-12-27, 1504 testy zielone, gra bez zmian, BEZ protokołu — v12, nic do wdrożenia):** `npm run taktyka` liczy skuteczność asa na 84 polach (boty 1 na 1 i 1 na 2, cele z klawiatury)
i porównuje warianty z kryteriami z §4 (`server/tactics-probe.ts`, ok. 70 s na wariant); tabele z §3 odtwarza co do walki. As zamrożony w `frozen-ace.ts` to kopia ustawień, więc **nowe zachowanie asa musi mieć pole
w `difficulty.json` z 0 = wyłączone** (pilnuje `frozen-levels.test.ts`; po zmianie fizyki wpisać nowe skróty). Nagrania robi doświadczony gracz w T7, nie user.

**Bot „as” v3 (`docs/bot-as-v3.md`, etapy T1–T7), plan i baza wiedzy `docs/taktyki-walki.md` 2026-12-27; T1–T6 ✅, T7 🟡 (czeka na walki doświadczonego gracza).** Zmiana wchodzi do gry tylko wtedy, gdy testy pokażą realny wzrost
skuteczności asa na wszystkich poziomach botów, także 1 na 2, z pomiarem czasu zwycięstwa (decyzja usera). Ustalenie: Spitfire i Bf 109 asa nie umieją zestrzelić nawet łatwego Zero (23 i 20 wygranych na 80), głównie przez
odchodzenie na 1850 m z A4; bez niego 80 i 77.

**Opór ślizgu (2026-12-27, 1490 testów zielonych, BEZ zmiany protokołu — v12, deploy front+back RAZEM):** samolot ustawiony bokiem hamuje (`ctrlDragK.slip`, rośnie z kwadratem ślizgu): trzymane Q/E
przy 400 km/h zabiera ok. 2 km/h na sekundę zamiast niecałego 1. Ruchy myszą i lotki kosztują prawie tyle co przedtem; to, że małe ruchy prawie nie hamują, jest zgodne z fizyką (opór rośnie z kwadratem przeciążenia).
Balans botów bez zmian na 240 walkach na parę; testy balansu „trudnych” liczą teraz 80 walk, bo progi A4 spełniały tylko szczęśliwe ziarna. ⏳ user: czy hamowanie sterem kierunku czuć w grze.

## 2026-12-26

**As: cel nisko nad ziemią (2026-12-26, 1484 testy zielone, BEZ zmiany protokołu — v12, zmienił się tylko backend):** as schodzi za celem do ok. 60 m nad teren i strzela do niego (`ai/low-attack.ts`, `lowAttackFloorM`);
wcześniej cel poniżej ok. 200 m był prawie bezpieczny. Zero rozbić na 1440 prób pięciu asów na jednego. Pozostałe poziomy bez zmian. Po zmianie terenu, sterów lub unikania ziemi puścić `low-chase.test.ts`.
Szczegóły: `docs/bot-as-v2.md` §15.

**G9 (woda z FFT, 2026-12-26, 1472 testów zielonych, BEZ zmiany protokołu — v12, zmienił się tylko klient):** fale z oceanograficznego spektrum liczone na karcie w trzech skalach
(`water-spectrum.ts`, `water-sim.ts`), blisko kamery tafla naprawdę faluje, z wysokości nie widać kraty, na łamiących się grzbietach jest piana (`water.ts`). Przy brzegu i w porcie fale się wygładzają,
kolizje bez zmian (poziom 0). Na RTX 5070 Ti tafla zajmuje ok. 0,1 ms, a liczenie fal najwyżej 0,3 ms; na słabej grafice nie mierzono. Pogodę ustawiają stałe w `water-spectrum.ts`.
⏳ user: akceptacja zrzutów, ocena w locie i fps na laptopie.

**G8 (woda, 2026-12-26):** droga blasku słońca po horyzont, piana i piaszczyste dno przy brzegu. Fale z animacji z Blendera zastąpiła G9.

**As: czołówka z człowiekiem (2026-12-26, 1458 testów zielonych, BEZ zmiany protokołu — v12, zmienił się tylko backend):** wobec człowieka as nie schodzi z czołówki także bez przewagi (decyzja usera: remis z graczem to dobry
wynik); ustępuje tylko, gdy gracz ma wyraźnie większą siłę ognia (`headOnHumanFirepower` 0,9), czyli Spitfire przed Bf 109 i Zerem oraz as bez nabojów do działek. Czołówki z botami bez zmian.
Szczegóły: `docs/bot-as-v2.md` §14. ⏳ user: czy as na czołówce nie jest zbyt celny.

**As: czołówka z przewagą (2026-12-26, 1450 testów zielonych, BEZ zmiany protokołu — v12, zmienił się tylko backend):** as porównuje siłę ognia i wytrzymałość obu samolotów oraz swoją amunicję i uszkodzenia
(`ai/matchup.ts`); z przewagą co najmniej 2,6 leci na wroga, strzela od 900 m i odbija 1,5 s przed zderzeniem. Dziś dotyczy to tylko Bf 109 ze Spitfire'em (decyzja usera: kruche Zero i samoloty o podobnej sile ognia dalej
unikają; bliskie minięcie z graczem jest w porządku). Bf 109 z trudnym Spitfire'em traci 17 : 91 zamiast 58 : 26, ale Spitfire asa przegrywa z Bf 109 asa 26 : 117. Po zmianie broni lub `hpPool` sprawdzić `matchup.test.ts`.
Szczegóły: `docs/bot-as-v2.md` §13. ⏳ user: czy czołówka z Bf 109 jest uczciwa, gdy lecisz Spitfire'em.

**As: podejście i boom and zoom (2026-12-26, 1437 testów zielonych, BEZ zmiany protokołu — v12, zmienił się tylko backend):** as przewiduje tor wroga i między 2000 a 800 m leci za jego przyszły ogon
(`ai/approach.ts`), do strefy dolatuje wyżej, a szybszy o ponad 160 km/h odchodzi w górę i podchodzi od nowa (`zoomSpeedEdgeMs`). Unik czołówki wcześniejszy, ale płytszy (`headOnMissM`), i to on daje prawie cały zysk.
Z trudnym 3 na 3 traci 113 samolotów na 338 (było 183 : 290), w pojedynku tym samym samolotem 87 : 203 (było po równo). Większa przewaga wysokości pogarszała wynik. Pozostałe poziomy bez zmian co do bitu.
Sonda: `server/level-probe.ts`, szczegóły: `docs/bot-as-v2.md` §12. ⏳ user: czy boom and zoom widać w grze.

**Nowe poziomy botów (2026-12-26, 1426 testów zielonych, BEZ zmiany protokołu — v12, zmienił się tylko backend):** „trudny” to dawny as bez zmian (dawny „trudny” zniknął z gry), a nowy „as” atakuje
już z 2000 m zamiast 1000, po 2 s zawahania od pojawienia się wroga (`noticeDelayS`, `ai/sighting.ts`; poniżej 800 m reaguje od razu). W 3 na 3 traci 183 samoloty na 290 trudnego, w pojedynku są równi.
Starsze notatki o „asie” dotyczą obu poziomów, a „trudny” w starych tabelach to dawny poziom, w testach `server/old-hard-level.ts`. Szczegóły: `docs/bot-as-v2.md` §11.
⏳ user: czy zawahanie widać w grze i czy przeskok z normalnego na trudny nie jest za duży.

**Trafienia bez sztucznych sygnałów (2026-12-26, 1413 testów zielonych, BEZ zmiany protokołu — v12, deploy front+back RAZEM z lotniskiem):** strzelec nie dostaje ani dźwięku, ani znacznika
trafienia czy zestrzelenia (decyzja usera): widzi je tylko na samolocie wroga i na liście zestrzeleń. Uderzenia słyszy wyłącznie trafiony, osobno karabin i działko 20 mm
(nagrania CC0 blachy i wybuchu, `hit-bullet-*`/`hit-shell-*`; wersję liczoną w kodzie user odrzucił jako „arcade z lat 80”, więc dźwięków uderzeń nie syntetyzować).
Serwer wysyła HIT także dla trafienia dobijającego, tuż przed KILL. Dźwięki zaakceptowane przez usera. ⏳ user: czy bez znacznika widać, że się trafia.

**N4 (prowadzenie gracza, 2026-12-26, 1410 testów zielonych, BEZ zmiany protokołu — v12, zmienił się tylko klient; całe N1–N4 wdrażać front+back RAZEM):** znacznik lotniska z odległością i powodem, gdy brakuje
amunicji lub paliwa, samolot jest ciężko uszkodzony albo podwozie wysunięte; jedna podpowiedź na środku ekranu w podejściu i na ziemi; przyczyna nieudanego lądowania w komunikacie o rozbiciu (`client/landing-guide.ts`).
Sprawny samolot ze schowanym podwoziem nie widzi niczego nowego. Strojenia nie było, czeka na pierwszą grę. ⏳ user: czy da się wylądować każdym samolotem po kilku próbach, czy limit nosa +20° nie przeszkadza.

**N3 (obraz i dźwięk, 2026-12-26, 1392 testy zielone, BEZ zmiany protokołu — v12, zmienił się tylko klient; wdrażać razem z N1 i N2):** podwozie wysuwa się i chowa u wszystkich samolotów (`gear-rig.ts`,
`*-gear-parts-v1.glb` ze skryptu `tools/blender/gear_parts.py`; po zmianie podwozia lub modelu puścić go od nowa), koła stoją na rysowanym gruncie, kurz spod kół (`landing-fx.ts`), cień samolotu na lotnisku
(`ground-shadow.ts`), dźwięki liczone w kodzie (`audio/landing-sounds.ts`), kamera na ziemi patrzy poziomo. 8 samolotów z podwoziem: +0,5 ms na Radeonie z procesora.
⏳ user: akceptacja zrzutów, odsłuch dźwięków, ocena w grze.

**N2 (serwer i grywalna wersja, 2026-12-26, 1359 testów zielonych, BEZ zmiany protokołu — v12; można wdrożyć front+back RAZEM):** klawisz G, 30 s bez ruchu w obszarze obsługi
odnawia amunicję, paliwo i części (`server/airfield-service.ts`), broń na ziemi zablokowana, boty nie biorą stojącego na cel, rozłączony samolot stoi na hamulcach albo trzyma wysokość.
Klient milczy do pierwszego snapshotu i przejmuje z niego gaz i podwozie (`adoptControls`). HUD: `client/landing-hud.ts`; podwozie pokazuje się bez animacji (`setGear`). Walki bez lądowania
bez zmian co do bitu. ⏳ user: czy da się wylądować myszą i klawiaturą, czy 30 s nie nudzi, czy gra z botami nie jest za łatwa.

**Lotnisko (`docs/lotnisko.md`, etapy N1–N4), N1 (fizyka i protokół, 2026-12-26, 1329 testów zielonych, BUMP protokołu v12, w grze jeszcze niewidoczne; wdrażać front+back RAZEM
dopiero po N2):** podwozie (`physics/gear.ts`, sekcja `gear` w JSON), ruch po ziemi (`physics/ground-step.ts`, zamiast `pilotStep`, gdy `state.onGround`), decyzja o przyziemieniu
(`world/touchdown.ts`) i obszary lotniska (`world/airfield.ts`). Prosty pilot ląduje i startuje każdym samolotem; lot ze schowanym podwoziem bez zmian co do bitu.
Sonda: `testing/landing-probe.ts`.

## 2026-12-25

**A4 (styl walki i balans, 2026-12-25, 1257 testów zielonych, BEZ protokołu — v11, deploy samego backendu razem z A1–A3; to był ostatni etap bota „as” v2):** szybszy samolot po minięciu odchodzi
na ok. 1850 m i stamtąd wraca, zwrotniejszy nie przerywa koła (pomysł usera; `turnFighting` w JSON samolotu, `ai/style.ts`). As dolatuje do walki z prędkością, dociąga nos w kole i osłania ogon każdego
sojusznika, także człowieka. Remisy w pojedynkach 11–22 → 5–10 na 40, słabsza strona wygrywa 8–13 zamiast 0–2; na 160 walkach Spitfire z Zero nadal tylko 18 : 120. Rozbicia sprawnych asów o górę zniknęły.
Pozostałe poziomy bez zmian co do bitu. ⏳ user: czy Bf 109 i Zero walczą wyraźnie inaczej.

**A3 (atak na cel, który się broni, 2026-12-25, 1238 testów zielonych, BEZ protokołu — v11, deploy samego backendu razem z A1 i A2):** as trafia cele w wirażu,
nożycach, beczce i ostrym wirażu w 17–20 próbach na 20 (było 0–17): wyprzedzenie dla działka z oporem i zakrętem celu, nos prowadzony przed celem, strome nurkowanie, wyrównanie
prędkości za ogonem, amunicja i wybór celu (`ai/attack.ts`). **Serwer rozliczał trafienia botów z pozycji celu sprzed 250 ms** (bot nie potwierdza ticków, więc dostawał największe cofnięcie
lag-comp); naprawione tylko dla asa (`presentTimeHits`). Pozostałe poziomy bez zmian co do bitu. Decyzja usera: słabszym botom tego nie naprawiać. ⏳ user: czy asa da się pokonać.

**A2 (obrona przed strzałem, 2026-12-25, 1206 testów zielonych, BEZ protokołu — v11, deploy samego backendu, najlepiej razem z A3):** zryw zaczyna się ciągnięciem
w górę i trzyma prędkość zakrętu zamiast spirali w dół (`BreakTurn` w `ai/defense.ts`); as zmienia płaszczyznę pod ostrzałem i odzyskuje prędkość, skręcając na wroga.
Z trudnym na ogonie ginie 0–3 razy na 30 przeciw każdemu samolotowi (było 1–13), a Spitfire'owi sam wychodzi na ogon w 18–26 próbach. Pojedynki asów prawie zawsze
kończą się remisem (437 z 480). ⏳ user: czy trzeba się napracować, żeby go trafić, i czy po obronie wraca do walki.

**Bot „as” v2 (`docs/bot-as-v2.md`, etapy A1–A4), A1 (działający zryw, 2026-12-25, 1186 testów zielonych, BEZ protokołu — v11, deploy samego backendu,
najlepiej razem z A2 i A3):** as widzi każdego wroga do 800 m z każdej strony (`ai/threat.ts`) i zrywa zakrętem w jego stronę liczonym względem świata
(`ai/defense.ts`): 111–140° w 5 s zamiast 1–26°. Z trudnym na ogonie ginie 1–3 razy na 30 zamiast 30 (Zero ścigane przez działka: 10–13).
W czołówce wyższy idzie w górę, niższy w dół: zero zderzeń przy pierwszym spotkaniu. Walki asów częściej kończą się remisem, atak poprawia dopiero A3.
Pozostałe poziomy bez zmian co do bitu. ⏳ user: czy reakcja na wejście na ogon wygląda jak zryw.

**M8 (ekrany w meczu, 2026-12-25, 1145 testów zielonych, BEZ protokołu — v11, deploy samego frontu; to był ostatni etap menu v2):** pauza, wyniki,
tabela pod Tab, pasek po zestrzeleniu, komunikaty o połączeniu i wczytywanie w stylu menu, grafika tytułowa przy pierwszym wczytaniu. Każdy ekran z klawiaturą
to klasa po `Panel` (`menu/panel.ts`): widać tylko najwyższą warstwę, a zużyty klawisz ma `defaultPrevented`, więc nie rusza samolotem.
Od 2026-12-26 w menu głównym jest „Wyjdź z gry”: zamyka kartę, a gdy przeglądarka na to nie pozwala, zostawia pustą stronę (sam front, BEZ protokołu).
⏳ user: akceptacja zrzutów i ocena w grze.

**M7 (walka z botami i gra wieloosobowa, 2026-12-25, 1142 testy zielone, BEZ protokołu — v11, sam front; można wdrożyć teraz albo po M8):** walka z botami startuje
jednym przyciskiem bez poczekalni i po meczu wraca do swoich ustawień, lista pokoi, wejście po kodzie, poczekalnia w stylu menu z obsługą z klawiatury
(`room-screen.ts`, `rooms-screen.ts`, `solo-setup.ts`, `room-view.ts`); `lobby-ui.ts` usunięty. Pokój solo zna tylko klient (`inSoloRoom`).
Ekran z danymi z serwera ma być `LiveScreen`, inaczej odświeżenie przerywa pisanie. ⏳ user: akceptacja zrzutów i gra we dwóch.

**M6 (menu główne, 2026-12-25, 1130 testów zielonych, BEZ protokołu — v11, sam front; na produkcję dopiero po M7 lub M8):** ekrany tytułowy, główny,
Samoloty, Ustawienia, Sterowanie i Autorzy w `packages/client/src/menu/`, cała obsługa z klawiatury, własne kroje, nazwa DOGFIGHT i ikona karty. Pełny ekran
(`fullscreen.ts`) włącza się z pierwszym klawiszem; w Chrome Esc i Ctrl+W należą w nim do gry, w Firefoksie Esc otwiera pauzę, a kliknięcie przywraca pełny ekran.
Osiągi na ekranie „Samoloty” pilnuje `scripts/plane-facts.test.ts`:
po strojeniu fizyki poprawić `plane-facts.ts`. Nowy asset CC-BY dopisać też w `menu/credits.ts`. ⏳ user: ocena stylu na zrzutach.

**M5 (scena menu, 2026-12-25, 1115 testów zielonych, BEZ protokołu — v11, sam front; na produkcję dopiero po M7 lub M8):** pod ekranami lobby stoi na lotnisku
wybrany samolot na podwoziu (`menu-scene.ts`, `menu-camera.ts`), mysz obraca kamerę, kółko przybliża; stare ekrany przezroczyste i z lewej. Wejście i wyjście tylko przez
`openMenuScene`/`closeMenuScene`, mecz po menu wygląda jak przed nim. Klatka na Radeonie z procesora (niski) najwyżej 13,1 ms. ⏳ user: akceptacja zrzutów.

**M4 (stanowisko postojowe, 2026-12-25, 1106 testów zielonych, BEZ protokołu — v11, w grze jeszcze nieużywane, nic do wdrożenia):** `apron-v1.glb` ze skryptu
`tools/blender/apron.py`: ostry ubity piasek ze śladami opon, rekwizyty, podstawki pod koła i cień wypieczony osobno dla trzech samolotów; węzły `*_stand` stawiają je
na rysowanym terenie. 9,4 tys. trójkątów, 1,25 MB, klatka menu 11,5 ms na Radeonie z procesora (preset niski). Po zmianie terenu, modelu lub podwozia puścić skrypt
od nowa (teren pilnuje test skrótu). ⏳ user: akceptacja zrzutów.

**M3 (podwozie Zero, 2026-12-25, 1089 testów zielonych, BEZ protokołu — v11, w grze jeszcze nieużywane, nic do wdrożenia):** `zero-gear-v1.glb` z tego samego
skryptu: czarne golenie, osłony w barwie spodu, kółko ogonowe wycięte z siatki kadłuba, otwarte klapy kół. Rozstaw kół 4,0 m jak w źródle (wnęki są namalowane
na modelu do lotu). 9,5 tys. trójkątów, 0,32 MB. ⏳ user: akceptacja zrzutów.

**M2 (podwozie Bf 109, 2026-12-25, 1084 testy zielone, BEZ protokołu — v11, w grze jeszcze nieużywane, nic do wdrożenia):** `bf109-gear-v1.glb` z tego samego
skryptu, razem z kółkiem ogonowym; golenie w barwie spodu samolotu, piasty RLM 02. 9 tys. trójkątów (limit podwozia podniesiony przez usera do 10 tys.), 0,33 MB.
⏳ user: akceptacja zrzutów.

**Menu v2 (`docs/menu-v2.md`, etapy M1–M8), M1 (podwozie Spitfire'a, 2026-12-25, 1079 testów zielonych, BEZ protokołu — v11, w grze jeszcze nieużywane,
nic do wdrożenia):** `spitfire-gear-v1.glb` ze skryptu `tools/blender/gear.py`: golenie, osłony i ugięte koła, otwarte wnęki zakrywające namalowane klapy
oraz węzeł `stance`, który stawia samolot na trzech punktach. 7,8 tys. trójkątów, 0,31 MB. Kontrakt: `scripts/gear-models.test.ts`. ⏳ user: akceptacja zrzutów.

**G7 (strzelanie, 2026-12-25, 1074 testy zielone, BUMP protokołu v11, deploy front+back RAZEM):** płomienie i dym z luf u wszystkich
strzelających, smugacze w shaderze, iskry i wybuch 20 mm na trafionym samolocie, kurz i słupki wody po pudłach (`gunfire.py`, `gunfire.ts`,
`gun-flash.ts`, `bullet-tracers.ts`). Smugacz dziedziczy prędkość samolotu jak pocisk na serwerze (dotąd w wirażu 5 G mijał się z nim o 4–6,5 m
na 300 m). MUZZLE niesie strzały per grupa broni, HIT strefę i kaliber. Bez mierzalnego kosztu na Radeonie z procesora.
⏳ user: akceptacja zrzutów i ocena w locie (celowanie po smugaczach w wirażu, czy błysk nie zasłania celu).

**Fizyka v3, decyzje.** D1–D7 zatwierdzone (§5): całość L0–L6, klawiatura bez zmian (pełne S zostaje najlepszą techniką, kara w energii).
⏳ user: playtest L1 (szarzenie obrazu, drganie w przeciągnięciu) i L2 (WEP w wirażu i wznoszeniu, zdjęcie gazu przy małej prędkości),
L3 (nos staje na celu bez kołysania? trudny i as nie za celni?), L4 (czuć granicę zakrętu po drganiach? klawiatura nadal przyjemna?),
L5 (korkociąg bez skrzydła i kołysanie kamery, lot z uszkodzonym skrzydłem), L6 (przerywanie silnika i jego dźwięk; czy utrata mocy w beczce nie
przeszkadza, próg `carburettor.cutBelowG`; ucieczka Bf 109 nurkowaniem).

**L6 (ujemne G i hamowanie śmigłem, 2026-12-25, 1058 testów zielonych, BEZ protokołu — v10, deploy front+back RAZEM):** przy ujemnym G silnik Spitfire'a
i Zero gaśnie po 1 s (`engine-feed.ts`, sekcja `carburettor`), Bf 109 z wtryskiem leci dalej; obraz czerwienieje, a trzymane pchnięcie słabnie do ok. −2,2 G.
Śmigło bez mocy hamuje (`idlePropCd`): 450 → 250 km/h w 37–40 s zamiast 50–56. **Zwykła beczka też gasi silnik** (−1 G na plecach): trzy beczki
z 400 km/h kosztują Spitfire'a 124 zamiast 59 km/h. Raport całej v3: `docs/fizyka-v3-raport.md`. **To był ostatni etap fizyki v3.**

**L5 (uszkodzenia, wraki, stery na skrajach, 2026-12-25, 1037 testów zielonych, BEZ protokołu — v10, deploy front+back RAZEM):** wrak bez skrzydła
wiruje 140°/s i nie da się nim sterować; ściąganie uszkodzonego skrzydła to 30 % dostępnych lotek (dotąd Zero przy 450 km/h nie miało czym kontrować);
zniszczony ogon nie zagina toru na plecach. Lotki i ster kierunku słabną poniżej 100 km/h do zera, ster kierunku sztywnieje przy dużej prędkości.
Sztywność lotek liczy `aileronStiffnessFrac`. Ok. ¼ walk asów Spitfire–Zero kończy się zderzeniem (sprostowanie w „Wyniku L5”).

**L4 (przeciągnięcie i bezwładność, 2026-12-25, 1019 testów zielonych, BEZ protokołu — v10, deploy front+back RAZEM):** przeciągnięcie ma głębokość
(narasta 0,3 s, zanika 0,5 s) i kosztuje opór `postStallCdAdd`, nie nośną: pełne S zawraca nieco szybciej niż mysz, ale traci 1,3–3,5× więcej energii,
bez silnika najwyżej 2,8 G (było 4,9). Zwał łagodniejszy i do skontrowania lotkami. Przeciążenie i beczka narastają stopniowo (4 G w 0,1 s), instruktor to
wyprzedza. Testy jednego ticku: `withoutInertia(plane)`.

## 2026-12-24

**L3 (instruktor i boty, 2026-12-24, 1018 testów zielonych, BEZ protokołu — v10, deploy front+back RAZEM):** cel do 8° od nosa instruktor dochodzi
skoordynowanym zakrętem (bez kołysania: 2–5° w bok w 0,6–1,8 s, Zero przy 550 km/h do 2,9 s), sztywne lotki nie blokują już ciągnięcia, boty przewidują stratę wysokości
(`ai/pull-out.ts`): rozbicia asów 33 na 240 walk → 0 na 480. Łatwy i normalny celują po staremu (`steadyAimFrac` 0 w `difficulty.json`), trudny i as
dużo celniej. Miara celności: `server/gunnery-probe.ts`.

**L2 (ciąg, WEP i wysokość, 2026-12-24, 1003 testów zielonych, BEZ protokołu — v10, deploy front+back RAZEM):** limit ciągu skaluje się jak P^(2/3)·ρ^(1/3)
(`thrust.ts`), więc gaz i WEP działają też przy małej prędkości: WEP skraca zakręt o 1,1–1,6 s i dodaje ok. 4 m/s wznoszenia. WEP zanika między
3500 a 5000 m, a moc powyżej wysokości krytycznej (ostatni punkt `powerCurve`) spada z gęstością. Asy przez to częściej się rozbijają w parze Spitfire–Bf 109,
a Spitfire-as przegrywa z Zero 14:50 (było 44:11), liczby w „Wynik L2”.

**L1 (zgodność klient–serwer, 2026-12-24, 996 testów zielonych, BEZ protokołu — v10, deploy front+back RAZEM):** predyktor zapisuje ukryty stan
(`HiddenPilotState`: rezerwa G, przeciągnięcie, filtry instruktora, temperatura) po każdym inpucie i cofa go do potwierdzonego przed replayem;
strona zwału liczona ze stanu samolotu zamiast z RNG. Korekty bez strat poniżej 0,01°, zaciemnienie klienta równe serwerowemu. **Każdy nowy
akumulator w fizyce trzeba dopisać do `HiddenPilotState`.** 

**Fizyka v3 (`docs/fizyka-v3-poprawki.md`, etapy L0–L6), L0 2026-12-24 (974 testy zielone, BEZ zmian fizyki i protokołu — v10,
nic do wdrożenia):** sondy i testy utrwalające błędy U1–U11 sprzed poprawek: `shared/testing/v3-probes.ts`, `client/net/reconcile-probe.ts`,
`server/duel-probe.ts`. Nazwa testu podaje etap, który ma go przestawić. Kryterium celności botów z L3 wymaga najpierw nowej miary
(„Wynik L0”).

**G6 (obiekty na ziemi, 2026-12-24, 908 testów zielonych, sam front):** stanowiska AA z obrotową lafetą, strzelcem i wrakiem
(`aa_gun.py`, `emplacement-mesh.ts`), stoją na RYSOWANYM terenie (drugie było zakopane na 2,4 m); lotnisko polowe na plaży, port na nabrzeżu
w zatoce, latarnia i skały (`ground.py`, `ground-objects.ts`; 39,5 tys. trójkątów, 10 draw calli, bez kolizji; pas 1200 m). Koszt do 1,6 ms na Radeonie
z procesora. Po zmianie terenu puścić `ground.py` (pilnuje test skrótu). Zrzuty zaakceptowane przez usera („Wynik G6”);
⏳ user: ocena w locie i 60 fps na laptopie.

**G4 (wyspa i chmury, 2026-12-24, 893 testy zielone, sam front):** światło wyspy wypieczone w Blenderze (`island_light.py`:
cień góry, żłobienia na zboczach; test skrótu pilnuje zgodności z terenem i `SUN_DIR`), drzewa w cieniu góry, piana i płycizna
przy brzegu (`shore-map.ts`), chmury z atlasu renderowanego z 6 kierunków światła (`clouds.py`, `clouds.ts`, 130 → 2 draw calle;
pozycje i krycie bez zmian). Czas klatki bez zmian, w chmurach krótszy. Zrzuty zaakceptowane przez usera („Wynik G4”);
⏳ user: ocena w locie (piana w ruchu).

**G5 (uszkodzenia, wraki, efekty, 2026-12-24, 885 testów zielonych, sam front):** dziury i sadza na poszyciu wg poziomów stref ze
snapshotu, końcówka skrzydła odpada przy poziomie 3, złamany spalony wrak na gruncie, wybuch/dym/plusk z atlasu symulowanego w Blenderze
(jeden draw call), odłamki, smugi pary przy dużym G. Skrypty `tools/blender/damage.py` i `effects.py`. 8 wybuchów naraz: 6,0 ms na
Radeonie z procesora (preset niski). Przy okazji naprawione sortowanie obiektów przy odwróconej głębi (`depth-sort.ts`, błąd od G0).
Zrzuty zaakceptowane przez usera („Wynik G5”); ⏳ user: playtest (próg smug pary 3,6 G, gęstość dymu wraku).

**G3 (cienie samolotów, 2026-12-24, 858 testów zielonych, sam front):** jedna mapa cienia wokół oglądanego samolotu
(`plane-shadow.ts`): skrzydło na kadłubie, krata kabiny na skrzydle, półcień w kokpicie. Preset niski 0 (zero kosztu),
średni 1024², wysoki 2048² (najwyżej ok. 0,5 ms na Radeonie z procesora). Cienia na ziemi i wodzie nie ma.
Zrzuty zaakceptowane przez usera („Wynik G3").

## 2026-12-23

**G1 (las i teren, 2026-12-23, 854 testy zielone, sam front):** 7 drzew z koronami zbudowanymi od nowa (`tools/blender/trees.py`,
`assets/models/trees/`, 3 poziomy z impostorem), las rysowany w ≤ 15 draw callach z kafli w kadrze (`forest.ts`, czysta logika
w `forest-layout.ts`), 5/12/16 tys. drzew wg presetu (zagęszczone na życzenie usera), cienie drzew na gruncie, teren bez dna morza i bez zbędnych odczytów
tekstur. 9,2 mln → najwyżej 528 tys. trójkątów; Radeon z procesora 1080p 72 → 5–11 ms na presecie niskim; pobieranie 43 → 8 MB.
Zrzuty zaakceptowane przez usera; ⏳ user: przeskok LOD w locie + fps na laptopie.

**G2c (Spitfire, 2026-12-23, 832 testy zielone, sam front):** `spitfire-v2.glb` ze skryptu `tools/blender/spitfire.py`
i źródeł w `assets-src/spitfire/`: malowanie, blachy i nity ze źródła przepieczone do atlasu 2K, farba matowa, szyby
przezroczyste (kokpit był w modelu), pilot, wnęki kół zamknięte, kółko ogonowe stałe jak w Mk IIa (decyzja usera),
tarcza śmigła, 3 LOD-y, 15,6 → 1,41 MB, 120 → 6 draw calli. Stara ścieżka w `plane-mesh.ts` usunięta (−500 linii): wszystkie samoloty idą przez `plane-lod.ts`.
Migotanie linii z 100–300 m wyższe niż w starym modelu (szczegóły w „Wynik G2c"). Zrzuty zaakceptowane przez usera.

**G2b (Zero, 2026-12-23, 828 testów zielonych, sam front):** `zero-v2.glb` ze skryptu `tools/blender/zero.py` i źródeł
w `assets-src/zero/`: malowanie z 1940 r. (szarozielony, czarna osłona, hinomaru bez obwódki), zbiornik wycięty,
wnęki kół zamknięte, przezroczyste szyby z pilotem, linie blach, 3 LOD-y, 164 → 37,3 tys. trójkątów, 1,44 MB.
Wspólny kod Blendera w `planekit.py`; starej ścieżki `plane-mesh.ts` używa już tylko Spitfire. Zrzuty zaakceptowane przez
usera („Wynik G2b").

**G2a (Bf 109, 2026-12-23, 824 testy zielone, sam front):** nowy `bf109-v2.glb` budowany skryptem
`tools/blender/bf109.py` ze źródeł w `assets-src/bf109/` (linie blach, nity, wydechy, okopcenia, kabina z pilotem,
MG FF, zastrzały; 3 LOD-y, atlas 2K, 374 → 30,7 tys. trójkątów, 1,31 MB). Nowa ścieżka klienta `plane-lod.ts`;
Zero i Spitfire zostają na starej do G2b/c. Kontrakt pliku: `scripts/plane-models.test.ts`. Zrzuty zaakceptowane przez
usera („Wynik G2a").

**Grafika v2 (`docs/grafika-v2-blender.md`, etapy G0–G6), G0 2026-12-23 (818 testów zielonych, BEZ protokołu —
v10, czysto klienckie, deploy samego frontu):** `NeutralToneMapping` + sRGB i mgła z chunków three we własnych
shaderach, mapa otoczenia z własnego nieba, odwrócony bufor głębi (fallback logarytmiczny), presety jakości
w poczekalni (`graphics-quality.ts`; na razie tylko limit `pixelRatio`), `forceMetallic` usunięty. Narzędzie
`tools/gfx-shots.mjs`: stałe ujęcia, trójkąty, czas klatki także na zintegrowanym Radeonie (`--igpu --ms`),
migotanie brzegu (`--brzeg`). **Ustalenie:** na słabej grafice teren kosztuje tyle co las → oba w G1.
Kolory zaakceptowane przez usera. Kolejność na życzenie usera: samoloty przed lasem.

## 2026-07-19

**Kompensacja grawitacji w celowaniu asa 2026-07-19 (zgłoszenie usera, 806 testów zielone, BEZ protokołu
— v10, czysto shared/AI + JSON, deploy TYLKO backend):** as strzelał POD lecący prosto cel bezpośrednio
za nim na **350 m+** (marnował amunicję). **Przyczyna:** `ai/lead.ts solveLead` świadomie POMIJAŁ grawitację
— `convergenceRise` przystrzeliwuje działa tylko do ~200 m, dalej pocisk opada `½·g·t²` coraz mocniej.
Sonda balistyczna (guny idealnie na cel, ta sama wysokość): pion strumienia −0,34 m @200 → **−0,90 @350**
→ −2,61 @550 → −4,02 @650 (systematyczny błąd POD, rosnący z zasięgiem). **Fix (decyzja usera „as ma
uwzględniać grawitację"):** knob `leadGravityFrac` [0,1] w `difficulty.json` (**as=1,0**; niższe poziomy 0
= bitowo bez zmian); `solveLead(...,gravityMs2=0)` przy >0 podnosi namiar o `½·gravityMs2·t²` (aimPoint.y
ORAZ licznik aimDir.y) — **ten sam wzór co działka AA** (`world/emplacement.ts`); `bot.ts` podaje
`GRAVITY_MS2·leadGravityFrac`. Po korekcie strumień centruje się: 350 m −1,37→**−0,28**, 550 m −4,66→**−1,86**
(w sferze trafień 6 m). **Prędkości samolotów uwzględnione** (pytanie usera): `aimDir ∝ relPos+relVel·t+½gt²·ŷ`
— `shooterVel·t` skraca się (pocisk dziedziczy prędkość strzelca), prędkość celu w `relVel`, opad zależy
tylko od `t`. **RESZTKA „pod" na dużym zasięgu (świadoma):** `t` pomija OPÓR pocisku → realny lot dłuższy;
domknięcie = poprawka czasu jak AA (`t=(e^{k·D}−1)/(k·v₀)`) — jeśli user zechce. **RYZYKO (zgłoszone):**
w pełnym harnessie as z nadmiarem energii (WEP) siedzi lekko WYŻEJ (nos ~0,5° NAD LOS) → tam może
przestrzelić NAD (osobny efekt śledzenia, nie broń); czysta balistyka „nos na cel" potwierdza under →
kompensacja poprawna. Testy: `lead.test.ts` (+3: ½gt², nos w górę, całkowanie balistyczne), `difficulty.test.ts`
(as>0/reszta=0). **NIEZACOMMITOWANE → commit razem ze skrzydłowymi/tabelą (spleceni w tych samych plikach).**
⏳ user: playtest asa (350 m+ prosto za wrogiem — teraz w cel? nie NAD?) — ew. obniżyć `leadGravityFrac` 0,5–0,7.

**Koordynacja skrzydłowych botów „as" + krótkie serie 2026-07-19 (życzenie usera, 803 testy zielone, BEZ
protokołu — v10, czysto serwer/AI + JSON, deploy TYLKO backend):** sojusznicze asy z tym samym najbliższym
wrogiem nie mają już „utrudniać sobie ataków" — jeden atakuje (lider), reszta trzyma dystans i ubezpiecza
(skrzydłowi). **Decyzje usera (AskUserQuestion):** (1) skrzydłowy = **aktywne ubezpieczanie** (trzyma ~1 km od
wroga za liderem, skanuje ogon LIDERA, atakuje wroga wchodzącego liderowi na ogon, przejmuje gdy trzeba); (2)
skrzydłowy **trzyma ogień do wspólnego celu** (strzela tylko do innych wrogów — nie odbiera strzału liderowi,
brak friendly fire z tyłu); (3) **1 lider + reszta skrzydłowi** (3+ asów); (4) koordynacja **tylko sojusznicy
(drużyna)** — w FFA `faction=id`, asy są rywalami → nie koordynują (zostaje istniejąca separacja). **Architektura:**
`PlaneState` nie niesie id/amunicji → arbitraż ról **na serwerze** (`game-room.assignWingRoles()` co tick PRZED
ruchem): grupuje żywe asy po (frakcja, najbliższy wróg); w grupie ≥2 lider = najbliższy wrogowi as **z amunicją**,
z **histerezą** (obecny lider trzyma rolę, dopóki `ammoRemaining>0` i ≤ `WING_LEADER_HANDOFF_RANGE_M=1100` od
wroga — dzięki temu skrzydłowy przejmuje dokładnie, gdy liderowi skończy się amunicja albo oddali się od wroga
>~1 km, życzenie usera). Pola `ServerPlayer.wingRole`/`wingLeaderId` (reset przy spawnie); `wingOrdersFor` przekazuje
skrzydłowemu żywy `PlaneState` lidera przez `BotManager.think`. **Zachowanie w `bot.ts`** (`update` nowy param
`wing?: BotWingOrders`): skrzydłowy skanuje ogon lidera (`findLeaderThreat` reużywa wyekstrahowany `findTailThreat`
— DRY z check-six) → jest napastnik? podmiana celu na niego (normalny engage+ogień). Brak? **standoff**:
`steerWingmanStandoff` leci do punktu na linii wróg→lider w `wingmanRangeM=1000` od wroga, `fire=false`. Lider =
zwykły engage (rola `'leader'`→`wing` undefined, bo zachowanie bez zmian). **Krótkie serie** (osobny knob):
`burstFireRangeM=400` — powyżej progu ogień PULSUJE (`BURST_ON_S=0,6`/`BURST_OFF_S=0,9`, zegar `burstTimerS` w
tempie decyzji), poniżej ciągły; oszczędza amunicję na dalekim dystansie. **Knoby w `difficulty.json` (as, 0=off,
niższe poziomy nietknięte):** `burstFireRangeM`, `wingmanRangeM`. Testy: `bot-ace.test.ts` (serie <400 ciągłe /
>400 pulsujące; skrzydłowy nie strzela do wspólnego celu vs strzela do napastnika lidera), `bots.test.ts`
(arbitraż drużynowy: bliższy=lider, oddalenie>1,1 km→przejęcie; FFA=none). **PLAN [[plan-bot-as-skrzydlowi]]
ZREALIZOWANY.** **NIEZACOMMITOWANE.** ⏳ user: playtest w trybie DRUŻYNOWYM (≥2 asy po stronie vs wróg — lider
atakuje, skrzydłowy wisi ~1 km i broni ogona? przejęcie przy pustym magazynku?) + deploy backendu.

**Tabela wyników: samolot + poziom bota + strzałki 2026-07-19 (życzenie usera, 790 testów zielone, BEZ
bumpu protokołu — v10, addytywny JSON rosteru; deploy front+back RAZEM dla pełnego efektu strzałek):**
user: w tabeli wyników (TAB + ekran końca meczu) pokazać, kto jakim SAMOLOTEM leci, jaki POZIOM ma każdy
bot i czy dany gracz ma włączone STRZAŁKI wskazujące. **Decyzje usera (AskUserQuestion):** (1) strzałki =
stan WSZYSTKICH graczy (rozgłaszane przez serwer), nie tylko własny wiersz; (2) TAB + ekran wyników; (3)
układ = zwarta kolumna „Info" (bot → „poziom: X"; człowiek → „strzałki: wł./wył."). **Ustalenie:** typ
samolotu (`planeType`) i poziom bota (`botDifficulty`) są JUŻ w kliencie w `roomView.players` (odświeżanym
też w `'playing'` przez `onRoomUpdate`) — `StandingRow` ich nie niesie, więc łączę je po `id` **czysto
klienckie** (helper `buildStandingExtras` w `online-main.ts`), zero zmian serwera dla tych dwóch. Strzałki
to ustawienie LOKALNE (localStorage, poza protokołem), więc trzeba je ROZGŁOSIĆ: `RoomPlayer.offscreenArrows?`
(tylko ludzie, jak `botDifficulty?` tylko boty) + komunikat klient→serwer `SetOffscreenArrowsMessage{enabled}`
+ `CONTROL_TAGS`; serwer `ServerPlayer.offscreenArrows`+`setOffscreenArrows(id,enabled)` (human-only,
`broadcastRoomUpdate` jak `setReady`; BEZ ograniczenia do 'waiting' → można przełączyć też w meczu),
`roomPlayers()` dokłada pole dla ludzi; `connection.ts case 'setOffscreenArrows'`; klient `net.setOffscreenArrows`
wołany na toggle (obok localStorage) ORAZ raz w `onRoomJoined` (dosyła wartość na nowy slot). Tabela
(`match-ui.ts`): typ `StandingExtra{plane,info}` (moduł dostaje GOTOWE napisy — nie zna `planeLabelOf` ani
etykiet poziomów), kolumny „Samolot"+„Info" po „A", `teamHeaderRow` dokłada 2 puste komórki, `difficultyLabelOf`
wyeksportowany z `lobby-ui.ts`. **PUŁAPKA CSS (chrome-devtools):** siatka grid bez `column-gap` — prawy
dosuw asyst stykał się z lewym „Samolot" → „ASamolot"/„0Spitfire"; fix `.mui-plane padding-left:14px` + szer.
kolumny 92→100px (mieści „Spitfire"). Weryfikacja E2E chrome-devtools (Anna/Spitfire strzałki wł. + boty
Zero/as, Bf 109/trudny, Spitfire/łatwy — komplet poprawny; **PUŁAPKA: Tab = przytrzymanie**, do zrzutu
`dispatchEvent(keydown)`, bo `press_key` błyska). Test serwerowy w `bot-slots.test.ts`. **NIEZACOMMITOWANE.**
⏳ user: playtest + deploy front+back RAZEM (v10; samolot/poziom działają klient-only, „strzałki u wszystkich"
wymagają nowego serwera).

**Logowanie sesji graczy do MySQL 2026-07-19 (życzenie usera, 789 testów zielone, BEZ protokołu — v10,
czysto serwerowe + deploy; zacommitowane `20d8345` na gałęzi `feat/logowanie-sesji-mysql`, NIEPUSHOWANE):** user chciał widzieć „kto/kiedy gra na serwerze" w istniejącym
phpMyAdmin `http://tatanga.eu:8081`. Ustalone: ten panel to baza **MySQL `39790326_temp`** (kontener
`portfolio_db` ze stacku portfolio); dogfight to OSOBNY stack Docker **bez bazy** (dotąd logi tylko `docker logs`
przez pino). **Decyzje usera (AskUserQuestion):** (1) zakres = **sesje graczy** (jeden wiersz na wejście do
pokoju → wyjście/rozłączenie); (2) **prawdziwe IP** (nie tylko nick); (3) **bezpośrednio do MySQL** (nie endpoint
PHP). Implementacja: nowy `server/src/db-logger.ts` — pula `mysql2/promise` (**dynamiczny import** — ładowany
TYLKO gdy włączone; `--external:mysql2` w esbuild), tabela `dogfight_sessions` tworzona sama
(`CREATE TABLE IF NOT EXISTS`: nick/ip/room_code/mode/joined_at/left_at/duration_s), czas formatowany w
**Europe/Warsaw** (`formatWarsawDateTime` — kontener MySQL w UTC). **BEST-EFFORT (twarda zasada):** brak kompletu
`DB_LOG_*` → `DisabledDbLogger` no-op (testy/dev bez bazy); baza nieosiągalna → throttlowane ostrzeżenie, gra leci
dalej (zweryfikowane runtime: serwer wstaje mimo ECONNREFUSED). Wpięcie w `connection.ts`: `beginSession` przy
`enterRoom`+reconnect, `end()` przy `leaveRoom`+`cleanup` (krótki blip+reconnect = 2 wiersze, świadome). Prawdziwe
IP: `server.ts clientIp()` bierze 1. wpis `X-Forwarded-For`; `deploy/nginx.conf` dokłada nagłówek na `/ws` (NPM już
dokłada IP klienta). **Deploy (`deploy/docker-compose.yml`):** backend dołącza do **external network
`portfolio_default`** (obok `default`) → host `portfolio_db`; `DB_LOG_*` z `.env` (**hasło NIE w repo**,
`${DB_LOG_PASSWORD:-}` = domyślnie wyłączone). Dokumentacja: `deploy/README.md` (sekcja logowania + weryfikacja),
`deploy/.env.example`, baza wiedzy VPS. **ZMERGOWANE do master + pushnięte; WDROŻONE NA VPS I ZWERYFIKOWANE
2026-07-19** (logi widoczne w phpMyAdmin :8081). Ogólny wzorzec podpinania logów do kolejnych dockerów
dopisany w `C:\AI\vps_home_pl_konfiguracja.md` (sekcja „📝 Logowanie zdarzeń do wspólnej bazy MySQL").

## 2026-07-18

**RF1 — fix „ducha gracza" 2026-07-18 (zgłoszenie usera, 784 testy zielone, protokół v10 NIEZMIENIONY —
addytywne pole JSON rosteru; deploy front+back RAZEM):** duch = gracz rozłączony/po F5 wisiał w poczekalni.
**Repro chrome-devtools — DWIE warstwy przyczyny z `refaktoring.md §3.1`, OBIE potwierdzone:** (1) **ŹRÓDŁO
= desync tokenu w kliencie:** po nieudanym wznowieniu `onWelcome` świadomie nie zapisuje świeżego tokenu
(anty-zatrucie), ale `createRoom`/`joinRoom` też go nie zapisywał → slot dostawał `net.sessionToken`, którego
NIE ma w localStorage → F5 wznawiał starym, nieaktualnym tokenem → log `gracz w lobby` (nie `reconnect gracza`)
→ nowy gracz + stary slot wisi = duplikat. (2) **WZMACNIACZ:** `server/src/lobby.ts maintain()` wołał
`pruneExpiredReconnects` TYLKO przy `connectedCount === 0` → w pokoju z choć jednym połączonym graczem slot
rozłączonego nigdy nie wygasał (empirycznie >113 s mimo okna 60 s) i przy starcie meczu dostawał
samolot-autopilot. Pomysł usera „kasuj starego po wejściu" ODRZUCONY (nick nie jest kluczem; dedup po tokenie
robi już `reconnectByToken`; właściwie — nie tworzyć duplikatu). **Decyzje usera (AskUserQuestion):** (1)
usuwać wygasły slot WSZĘDZIE, też w trakcie meczu (samolot-widmo znika); (2) w oknie 60 s oznaczać
rozłączonego „(rozłączony)". Zmiany: **`online-main.ts onRoomJoined` → `saveToken(net.sessionToken)` (FIX
ŹRÓDŁA — F5 wraca do swojego slotu, duch nie powstaje)**; `maintain` prune **ZAWSZE** + `pruneExpiredReconnects`
zwraca tokeny usuniętych → czyszczenie `sessions` (siatka bezpieczeństwa); addytywne `RoomPlayer.disconnected?`
(`roomPlayers()` dla człowieka bez `member`) → `lobby-ui.ts` wiersz wyszarzony + „(rozłączony)" + wykluczony
z licznika „X/Y gotowych". Prune w 'playing' bezpieczny (`checkElimination` czyta `players` świeżo;
`rebuildSnapshotSources`+`broadcastRoomUpdate`). Testy +2. **Weryfikacja E2E:** (a) F5 przed fixem `gracz w
lobby` → po fixie `reconnect gracza` (log) i wraca do własnego pokoju, jeden wpis; (b) rozłączony →
„(rozłączony)" w oknie → po >60 s znika z rosteru, choć host wciąż połączony. Przy okazji (życzenie usera):
**domyślny nick — pole wstępnie wypełnione „Pilot"** (`DEFAULT_NICK` w `lobby-ui.ts`, zgodny z serwerowym
`NICK_FALLBACK`) zamiast pustego z samym placeholderem. **Zacommitowane `0ca3fb2` + push.** To zakres
BŁĘDOWY etapu RF1 (podział plików §4 = osobne etapy); szczegóły „Wynik RF1" w `docs/refaktoring.md`.
⏳ user: smoke na produkcji (deploy front+back RAZEM, v10).

**Ciepły silnik na starcie + weryfikacja „przejęcia kontroli" 2026-07-18 (2 zgłoszenia usera, 782 testy
zielone, BEZ protokołu — v10, shared/serwer/klient + test):** (1) **Ciepły silnik na starcie** (życzenie
usera „wyższa temperatura, zbliżona do długiego lotu"): spawn ustawiał `engineHeatFrac = 0` (zimny, ~40 °C).
Teraz startuje w **temperaturze RÓWNOWAGI gazu przelotowego** — nowy shared `engineHeatEquilibrium(throttle,
iasMs, plane)` = `militaryEqHeat·gaz²/chłodzenie(IAS)` (bez WEP; `stepEngineHeat` reużywa tę formułę ×wepMul,
DRY). **Decyzja usera (AskUserQuestion):** kotwica = **gaz przelotowy 0.8** (= `SPAWN_THROTTLE`), NIE pełna
moc 1.0 → wskaźnik ~44 % (Spit ~76 °C / Bf ~74 °C / Zero ~121 °C), zielony, daleko od progu „gorąco" (0.85).
To **punkt stały modelu** (silnik startuje dokładnie tam, gdzie i tak by osiadł → zero transientu rozgrzewania).
Liczone po OBU stronach: serwer `game-room.spawn` (`SPAWN_THROTTLE`, `plane.spawnSpeedMs`); klient `prediction.reconcile`
przy świeżym ŻYWYM życiu (`!continues && serverAlive` → `engineHeatEquilibrium(state.throttle, state.iasMs,
plane)`; przejście do wraku/śmierci → 0, i tak niewidoczne). Heat NIE jedzie w snapshocie (jak dotąd) →
protokół v10 bez zmian; deploy front+back razem tylko dla spójności WSKAŹNIKA (nie handshake). Zaktualizowany
test `overheat.test.ts` (respawn = ciepły, nie zimny) + 2 nowe w `engine-heat.test.ts` (punkt stały + zbieżność
z zimna). Golden/harness fizyki NIETKNIĘTE (używają `createPlaneState`, nie serwerowego spawnu). (2)
**Weryfikacja zgłoszenia „‹tatang/tatangas› przejął kontrolę nad twoim samolotem"** (relacja od znajomego
usera): przeszukany cały kod — **taki komunikat NIE istnieje, i nie ma mechanizmu przejęcia cudzego samolotu**.
Input steruje tylko własną encją; jedyne „przejęcie" to `reconnectByToken` = odzyskanie WŁASNEGO slotu tokenem
(sekret w localStorage ofiary). Rozłączony samolot leci na autopilocie, nie pod kontrolą człowieka. **Wniosek
(potwierdza hipotezę nr 1 z `refaktoring.md §3.2`):** to natywny dymek przeglądarki o pointer locku
(„dogfight.**tatanga**.eu kontroluje teraz kursor") — „tatanga" to DOMENA, nie nick; „kontroluje kursor"
sparafrazowane jako „przejął samolot" (myszą się steruje). Realny błąd na marginesie: „duch gracza" po F5
(`refaktoring.md §3.1`, plan RF1) — może tworzyć dublet nicku, ale też NIE daje kontroli nad cudzym samolotem.
(3) **Skala temperatury Zera** (zgłoszenie usera „redline 230 °C dziwnie wysokie"): weryfikacja wykazała, że
230 °C **jest realistyczne** — to CHT (temperatura głowicy) gwiazdowca Sakae, inna wielkość niż temp. cieczy
Merlin/DB 601 (limity CHT gwiazdowców WWII: R-2800 232 °C ciągła / 260 °C max 1 h). `redlineTempC`/`coldTempC`
to WYŁĄCZNIE kotwice skali HUD (zero wpływu na fizykę — progi po `engineHeatFrac`). Decyzja usera
(AskUserQuestion): zachować realny CHT, poprawić za niski dolny anchor → `a6m2-zero.json` **coldTempC 40→100,
redlineTempC 230→250** (spawn wskaźnika ~163 °C; oba na górnej granicy sanity loadera [-40,100]/[60,250],
przechodzą — granice domknięte). Fizyka/golden nietknięte. **NIEZACOMMITOWANE.** ⏳ user: playtest (silnik
ciepły na starcie — wskaźnik ~44 %; Zero ~163 °C / redline 250 °C?).

## 2026-07-12

**Nick obserwowanego + horyzont Sperry F3 2026-07-12 (2 zgłoszenia usera, 780 testów zielonych, BEZ
protokołu — v10, czysto klienckie):** (1) alert obserwatora pokazuje „OBSERWUJESZ: <nick>"
(`currentSpectateId()`+`playerName` w pętli renderu `online-main.ts`). (2) Sztuczny horyzont = epokowy
instrument: SVG „Sperry F3 artificial horizon" (Wikimedia, **CC BY-SA 4.0**, Flappiefh) rozcięty skryptem
na `assets/hud/horizon-face.svg` (statyczna obudowa: bezel/skala banku/wskaźnik/szkło; w korpusie
`path4475` wycięty otwór tarczy maską — w oryginale zasłaniała go karta) i `horizon-card.svg` (ruchoma
karta: półkola+drabinka pitch+DIVE/CLIMB, dołożone wielkie prostokąty tła, żeby obrót/pitch nie odsłaniał
krawędzi). Decyzje usera: gotowy asset CC (nie ręczny SVG), jeden styl dla wszystkich, powiększony
(instrument 180 px, okno tarczy 112 px; geometria w komentarzu CSS `index.html`). `hud.ts` BEZ zmian (ten
sam transform na `#horizon-disc`, teraz `<img>`); atrybucja LICENSES.md + lobby (ShareAlike obejmuje
pochodne SVG, nie kod gry). Weryfikacja rasteryzacją sharp (poziom + bank 30°+pitch). **NIEZACOMMITOWANE**
(razem z „WEP odczuwalny" i botami „as"). ⏳ user: weryfikacja wzrokowa horyzontu w grze + nick obserwatora.

**Nowy poziom botów „as" (b.trudny) 2026-07-12 (życzenie usera, 780 testów zielonych, BEZ protokołu — v10,
addytywne JSON lobby, deploy front+back RAZEM):** klucz `'as'` DOPISANY NA KOŃCU `DIFFICULTY_LEVELS`
(etykieta UI też „as" — decyzja usera, zamiast wcześniejszego „b. trudny"); selektory lobby/per-bot łapią
go automatycznie (iterują listę). WSZYSTKIE nowe zachowania = knoby liczbowe per poziom w `difficulty.json`
z konwencją **0 = wyłączone** (`optNum`) → łatwy/normalny/trudny BITOWO nietknięte (decyzja usera:
antykolizja TYLKO as). Zachowania asa (`bot.ts`, nowy opcjonalny param `situation {enemies, traffic}`):
(1) **separacja antykolizyjna** `separationRangeM=70` — CPA w horyzoncie 3 s od WSZYSTKICH samolotów
(`collectBotTraffic` = też sojusznicy; leczy „sklejanie skrzydłami" dwóch goniących); ATAKOWANY cel tylko
twarda bańka ×1,2 (pełne CPA psułoby strzał z wyprzedzeniem); składowa ⊥ do aim, po degradacji, POD ziemią;
(2) **unik czołówki** `headOnAvoidRangeM=800` — offset **PIONOWY dominujący** (PUŁAPKA: czysto boczny dał
21 m minięcia, bo beczka do 90° przy 450+ km/h trwa sekundy; pull działa od razu; aim W DÓŁ poza stożkiem
pushover ODWRACA samolot → tylko w górę) + bias boczny „w swoje prawo" dekoreluje dwa asy; bez ognia w
czołówce; histereza strony/wyjścia (closure<0 / cel odwrócił nos); test: minięcie >40 m vs <20 m u trudnego;
(3) **check-six** `checkSixRangeM=800` (user zszedł z 1100) — skan WSZYSTKICH wrogów (nie tylko celu) → `BotPerception.rearThreat`
→ FSM evade; zryw od NAJGROŹNIEJSZEGO (scratchThreatPos), nie od celu; domyka ślepą plamę „wróg wchodzi na
ogon, gdy gonię kogoś innego"; (4) **WEP non-stop** `useWep=1` — ZMIANA DECYZJI usera w trakcie sesji
(pierwotnie dyscyplina cieplna z histerezą — USUNIĘTA): as jedzie na WEP ZAWSZE przy pełnym gazie, silnik
się „nie przegrzewa", bo boty są immune na obrażenia z przegrzania (stepOverheatDamage pomija isBot,
2026-06-30); `BotControl.wep` → `stepBot` bramkuje jak input gracza (`WEP_MIN_THROTTLE`+`wepBoostFrac>0`
→ Zero no-op); (5) **prędkość bojowa per samolot** `rollAuthorityMinFrac=0.5` — autorytet lotek z
ISTNIEJĄCEJ `rollRateCurve` (zero nowych parametrów samolotu): kąt do celu >26° i authority<0,5 szczytu →
gaz 0,62 (Zero wychodzi z „betonu", Spit/Bf prawie nieodczuwalne — ich zapaść wyżej); (6) **zmienna obrona**
`evadeVariety01=1` — losowy okres (0,7–2 s)/amplituda jinku per cykl + REWERS nożycowy (zagrożenie <220 m
i closure >40 m/s → break W JEGO stronę); (7) **priorytet strefy** (życzenie usera: wróg dalej niż 1000 m →
leć zajmować teren) — per-level `detectRangeM=1000`/`disengageRangeM=1400` przez **`effectiveTuning`**
(nakłada override'y na wspólny tuning W KONSTRUKTORZE bota → FSM bez zmian czyta BotTuning); patrol już
celuje w strefę (PATROL_WAYPOINTS); progi energii 230/360 km/h (wyżej ceni energię). Strzelecko „lepszy,
ale ludzki" (decyzja usera): reakcja 0,1 s / błąd 0,3° / maxG 9 (G-LOC i tak ogranicza sustained) /
`hitReactionDelayS` 0,35. Testy: `bot-ace.test.ts` (10, każdy zestawia asa z „trudnym" jako kontrolą
nietkniętych poziomów), FSM rearThreat, loader+effectiveTuning, serwerowy WEP w pełnym `room.step`.
**Zacommitowane `b018edf`.** ⏳ user: playtest asa (czołówki? sklejanie się?
ogon? WEP-przewaga zbyt brutalna?) + deploy v10.

**WEP odczuwalny — sztuczne podkręcenie + fix HUD Zera 2026-07-12 (zgłoszenie usera, 763 testy zielone,
BEZ protokołu — v10, czysto shared/JSON + klient):** user: WEP nic nie robi — Zero bez napisu „WEP", brak
różnicy w dźwięku, brak wzrostu prędkości i szybszego grzania. Diagnoza sondą: boost 10–12% dawał tylko
+~4% Vmax (nieodczuwalne), τ grzania ~460 s (Spit) = igła prawie stoi, silnik gra tylko z `throttle` (WEP
przy 100% gazu = zero różnicy audio). **Decyzje usera (AskUserQuestion):** (1) **Zero ZOSTAJE bez WEP**
(`wepBoostFrac=0`, Sakae bez overboostu) — zamiast tego fix mylącego HUD; (2) **grzanie: długi zapas
(locki 300/60 s), tylko mocniejszy wskaźnik**. **ODKRYCIE (przeciwintuicyjne):** model wywodzi τ z
`wepTimeToRedlineS`, więc PODNIESIENIE `wepHeatMul` daje WOLNIEJSZY wskaźnik — OBNIŻENIE (bliżej redline)
daje szybszy, a lock 300/60 s zostaje. Zmiany JSON: Spit `wepBoostFrac` 0.12→**0.24** (Vmax SL 463→**500**,
+37 km/h/+8%) + `wepHeatMul` 1.7→**1.4**; Bf 0.10→**0.22** (473→**509**, +36 km/h) + 1.9→**1.6**. Audio
(`voices.ts`): `EngineVoice.update(...,wep)` przewija ton +0.12/×1.12 — słyszalny kop dopalacza, tylko
WŁASNY samolot (`predictor.sim.state.wepActive`; WEP nie jedzie w snapshocie obcych). HUD (`hud.ts`):
`HudData.wepCapable`+`wepRequested` (=trzyma L.Shift na pełnym gazie); aktywny WEP bursztynowy, a dla Zera
„bez WEP" (wyszarzone) TYLKO gdy gracz trzyma L.Shift (nie stale przy 100% gazie — znika po puszczeniu →
uczy, że nie warto trzymać).
**Pre-existing bug (NIE mój):** `maneuvers.test.ts:187` TS18048 `'last' possibly undefined` istniał na
czystym HEAD `c58dc36` (cache tsc go maskował) → naprawiony guardem. Knoby strojalne bez kodu.
**Zacommitowane `8fe9cc3`.** ⏳ user: playtest czucia WEP (prędkość „nieco"? dźwięk? igła temp.?) + deploy v10.

Fazy ukończone: **0–18 + domknięcie parytetu MP↔SP (P1–P5) + Faza 19 (19a ✅, 19b ✅) + Faza 20 ✅ + Faza 21 (audio ✅; wizualia → backlog) + Faza 22 (cz.1 ✅, cz.2 ✅, cz.3 ✅, cz.4 ✅; cz.5 🟡 analiza+lock+commit ✅, tag `1.0`+playtest ⏳ user)**. Szczegóły
każdej fazy w `docs/phases/faza-NN.md` i `memory/`; cały wysiłek parytetu MP↔SP (fazy 14–18 + P1–P5) spięty
w przewodniku **`docs/parytet-mp-sp.md`** (mapa SP→MP, decyzje, pułapki, otwarte sprawy).
Po fazie 22 trwa **rekalibracja fizyki lotu v2** (`docs/fizyka-v2-rekalibracja.md`, etapy R0–R5):
**R0 ✅** (narzędzia pomiarowe + baseline + zamrożenie celów; 675 testów), **R1 ✅** (opór sterów
`ctrlDragK` + autorytet pitch `pitchAuthorityCurve` + infrastruktura `powerCurve` z fallbackiem;
699 testów; BEZ protokołu — v9; szczegóły w sekcji „Wynik R1" dokumentu), **R2 ✅** (WEP: bit `wep`
w INPUT + `wepBoostFrac`/`wepHeatMul`, 100 % mocy bojowej trwałe / WEP grzeje — Spit ~5 min, Bf ~1 min;
Vne/flutter serwerowo → strefy skrzydeł, cause `'structure'`; HUD ostrzeżenia; **BUMP protokołu v10**;
720 testów; szczegóły „Wynik R2"), **R3 ✅** (klapy: 2 bity pozycji w INPUT — rezerwa v10, **BEZ bumpu**;
`flapIndex` echo inputu, aero addytywne `clMaxAdd`/`cd0Add` per pozycja, klawisz **F** cyklicznie; urwanie
= TRWAŁE, wywodzone z poziomu uszkodzenia skrzydła — reconcile-safe, `stepFlapRipDamage` serwerowo jak
flutter, SAMO się ogranicza; szczątkowe efekty śmigła `propEffectRates` ∝ `throttle·(1−IAS/fade)²` tylko
przy `applyPropEffect=true` = gracz, boty/harness FALSE → złote kotwice R0 nietknięte; HUD „klapy"/czerwone
„URWANE"; **BEZ bajtu mechanizacji w snapshocie** — skutek przez poziomy stref v8; 755 testów; szczegóły
„Wynik R3"), **R4 ✅** (wielka kalibracja ±5 %: **krzywe mocy `powerCurve` §6.6** rozprzęgły Vmax SL od
Vmax na wysokości — decyzja usera **moc BOJOWA = przelot [SL ~467/467/440], WEP = szczyt osobno**; Spitfire
`oswaldE` 0.87→0.78 [zakręt 18,5 s], Bf `clMax` 2.0→2.1 + miękkie knoby buffet [sloty; stall 123]; twarde
złote [Vmax SL/wys., stall, zakręt, roll] wszystkie ±5 %; komplet relacji §5.4 z 3 korektami spec [roll@400
Bf≥Spit; wznosz. SL klaster; pętla 250 sloty]; **czas do 6000 m** hist. tylko dla Bf [433 s], Spit/Zero
optymistyczne [345/375 vs 420/447] — udokumentowane ograniczenie point-mass [η śmigła stałe]; zakręt Zero
15 s fallback utrwalony; spawn/instruktor/boty **bez zmian** [koperta G/roll nietknięta]; raport baseline→v2
wypełniony; 763 testy; **BEZ protokołu — v10, czysto shared/JSON**; szczegóły „Wynik R4"), **R5 ✅**
(weryfikacja E2E + handoff; **BEZ zmian kodu produkcyjnego** — pomiary nie ujawniły rozbieżności, decyzja
usera „tylko sterowane danymi” → brak danych do zmiany = brak zmiany; 763 testy/typecheck/lint zielone;
siatka E2E §8.3 skonsolidowana z R0–R4 [roll <2 % ćwiczy cały pipeline → uogólnia się; pkt rate-sterowane
3/4/5/6 na poziomie B, bo open-loop degeneruje w CFIT i pkt 3 wymaga pointer-locka]; **MCP chrome-devtools
odpadł w trakcie R5** → świeży 9-pkt sweep Bf/Zero do osobnej krótkiej sesji [poziom B je pokrywa]; sonda
`propEffectRates` §6.5 poziom-B potwierdziła magnitudy [3,5°/s yaw na szczycie pętli, 0 ≥200 km/h] → BEZ
zmiany; checklist §5.5 7/7 odhaczony [mechanizmy zmierzone]; poprawki instruktora/HUD **brak** [HUD ma
komplet ostrzeżeń]; `docs/fizyka-lotu.md` §5.2/§5.3/**nowa §13** [formuły v2]; ankieta playtestowa usera
w „Wynik R5"; **PROJEKT FIZYKA v2 domknięty po stronie kodu/docs — pozostaje playtest usera + smoke v10 na
produkcji**). ⏳ user: playtest czucia 3 samolotów (ankieta 8 pkt w „Wynik R5") + deploy front+back RAZEM (v10).

## 2026-07-11

**Fizyka v2 — etap R0 UKOŃCZONY (cz.1 2026-07-10 `31cbe4f` + cz.2 2026-07-11; 675 testów zielone, BEZ
zmian fizyki i protokołu — v9):** etap „narzędzia pomiarowe + baseline" z `docs/fizyka-v2-rekalibracja.md`
(§9). **Cz.1:** tabela celów §5 ZAMROŻONA po źródłach (Spitfire P7280, Bf 109 J-347+CEMA, Zero oficjalne
7'27"/Vne 630); harness bojowy `shared/src/testing/combat-maneuvers.ts` (turn180/rollTime360/loop/rollBleed/
psBleed/timeToAltitude; pułapki: ciągnięcie klampowane 0,85·nAvail jak instruktor, rollBleed mierzy WYSOKOŚĆ
ENERGETYCZNĄ E=h+V²/2g — surowa IAS kłamie, bo beczkujący samolot nurkuje); raport bazowy
`docs/fizyka-v2-baseline.md` (generator: `BASELINE=1 npx vitest run scripts/fizyka-v2-baseline.report.test.ts`).
**Cz.2 (ta sesja):** (1) **testy zamrażające** `testing/combat-maneuvers.test.ts` (+20, `describe.each` × 3
samoloty, ±3% wokół liczb raportu; bleed beczek — tolerancja ABSOLUTNA ±0,5 km/h, bo wartości 2,9–7,6 km/h
są mniejsze niż pasmo procentowe vs ziarno zapisu raportu 0,1; relacja pętli §5.4.7 zamrożona jako porządek:
Bf nie domyka z 250, Zero najciaśniej) — to kotwice STANU WYJŚCIOWEGO, R1–R4 aktualizują je ŚWIADOMIE
z komentarzem etapu. (2) **Sonda E2E `__acDebug`** w `online-main.ts` (DEV-only, produkcja wycina):
`telemetry()` ring-buffer 60 s @ 60 Hz (t/IAS/TAS/alt/vs/bank/kurs WEKTORA PRĘDKOŚCI/pitch nosa/n/heat/
fuel/gaz), `sampleReport(sinceS)` (agregaty okna + odwinięta Δkursu), `overrideInput({steps,durationS})`
wpięte w `sendInputTick` — deterministyczna sekwencja zastępuje mysz I klawiaturę (pola kroków niosą się
do przodu; po wygaśnięciu gaz ZOSTAJE na wartości skryptu, żeby nie psuć okna pomiarowego). Stan modułowy,
wszystkie zapisy w gałęziach `import.meta.env.DEV`. (3) **Smoke E2E** (MCP `chrome-devtools`, scenariusz
bazowy §8.3: FFA + 1 łatwy bot): skrypt „pełny gaz + pełna lotka 4 s" → roll 47,4°/s @ 446 km/h IAS
(harness: 46,5 @ 450 — zgodność <2%), telemetria 60 Hz bez NaN, po wygaśnięciu skryptu sterowanie wraca
(instruktor wyprowadza z odwróconego); konsola czysta (jedyny 404 = `favicon.ico`, pre-existing). Licznik
testów przed R0 wynosił realnie 655 (nota kalibracji cz.2 z 2026-07-09 zawyżała: 659). **Następny etap: R1**
(opór manewrowy sterów + autorytet pitch + krzywa mocy; bez protokołu).

## 2026-07-09

**Kalibracja cz.2 — „wciąż ślamazarnie" = zły PUNKT PRACY, nie krzywa (2026-07-09, 655 testów zielone
— licznik w tej nocie pierwotnie zawyżony na 659,
BEZ protokołu — v9, deploy front+back RAZEM):** user po fixie krzywej: Zero nadal powoli przechyla się
(klawiatura I mysz). Diagnoza **E2E w PRAWDZIWEJ przeglądarce** (Playwright npm + hak `window.__acDebug`
w `online-main.ts`, tylko `import.meta.env.DEV` — wycinany z produkcji): fizyka klienta = harness co do
0,1°/s (19,8 zmierzone vs 19,7 z krzywej), ALE **spawn = 120 m/s (432 km/h TAS) WSPÓLNE dla wszystkich
typów, a gaz 0,8 trymuje Zero na ~416 km/h** → gracz od pierwszej sekundy do końca meczu siedział
w „betonowym" reżimie (12–20°/s), którego dotyczy historyczna zapaść lotek. Mysz: konfiguracje instruktora
IDENTYCZNE u wszystkich (aggressivenessRoll 7.0) — ten sam korzeń, brak osobnego buga. Fix: (1)
**`spawnSpeedMs` per samolot w JSON** (niezmiennik nr 3; loader+zakres [40,250], Spit/Bf 120, Zero 95 =
342 km/h; `game-room.spawn` czyta z `player.plane`) → E2E po zmianie: Zero spawn 337 km/h, roll ~52°/s,
154° banku w 3 s (było 58°); Spitfire kontrolnie bez regresu (420 km/h, 52°/s). (2) **Ostrzeżenie HUD
przy wierszu IAS**: `aileronWarning(rollAuthority01)` w `hud.ts` (autorytet = maxRoll(IAS)/szczyt krzywej;
<0,45 → „! lotki sztywne — zwolnij !", <0,2 → „*** LOTKI ZABETONOWANE ***") — uczy mechaniki; dla Spit/Bf
odpala się dopiero w głębokim nurkowaniu (>550 km/h, historycznie zasadne). **Raport manewrowy** (pełny
pipeline, harness tymczasowy skasowany): beczka 360° Zero 4,3–4,8 s ≤300 km/h vs 8,9 s @350 i >30 s @400
(w beczce IAS rośnie → dodatnie sprzężenie sztywnienia); rewers przechyłu 120° Zero 1,6→7,6 s (250→400 km/h,
Spit/Bf 1,4–2,2 s wszędzie); zawracanie 180° Zero NAJSZYBSZE (4,8–6,0 s) mimo sztywnych lotek; pętla Zero
z 300 km/h w 10,9 s najciaśniejsza, Bf z 300 km/h NIE domyka (obciążenie skrzydła; od 350 domyka) — spójne
z relacjami historycznymi. **Playwright MCP dodany do konfiguracji Claude Code (scope lokalny) — narzędzia
dostępne od NASTĘPNEJ sesji**; w tej sesji pomiar skryptem npm (kopia: scratchpad `measure-roll.mjs`;
`playwright` instalowany `--no-save`, NIE w package.json). Pułapki E2E: onboarding „JAK GRAĆ" zasłania
poczekalnię; tryb drużynowy blokuje Start przy pustej drużynie B (dodać bota nth(1)). **Obserwacja:** boty
w Zero latają gazem 0,85–1,0 = sztywny reżim (słabsze niż powinny) — per-typ prędkość bojowa botów →
ewent. backlog po playteście. ⏳ user: playtest (spawn 342 km/h OK? ostrzeżenie HUD czytelne? boty-Zero?).

**Kalibracja parametrów lotnych — fix rolla Zero + Vmax wys. 2026-07-09 (zgłoszenie usera, 651 testów
zielone, BEZ zmian protokołu — v9, czysto shared/JSON, deploy front+back RAZEM):** user: „Zero bardzo słabo
reaguje na A/D — powoli się przechyla". Diagnoza serią pomiarową (pełny pipeline pilota, `rollRateTest`):
to NIE bug — klawiatura daje pełne wychylenie natychmiast, roll kinematyczny wprost z `rollRateCurve(IAS)`;
**krzywa Zero zapadała się ~50 km/h ZA WCZEŚNIE** wobec testów Zero Kogi (stery lekkie <~348 km/h,
sztywnienie >348, „beton" >445 km/h), a Zero na pełnym gazie SL samo rozpędza się do ~450 km/h, więc gracz
lecąc „prosto z gazem" testował je w strefie 12–14°/s. Decyzja usera (AskUserQuestion): przesunąć zapaść
wg źródeł. Nowa krzywa `[120,50],[200,78],[250,85],[320,70],[370,32],[445,12],[550,6]` → @300=74°/s (było
54), @350=47 (30), @400=24 (20), @450=12 (14 — WIERNIEJ, beton). Przy okazji rekalibracja prędkości:
`cd0` 0,021→0,020 + `fullThrottleHeightM` 4200→4550 (proxy odzysku RAM, którego prosty model sprężarki
nie ma; 4550 m = książkowa wysokość Vmax) → Vmax@4550 511→**527** km/h (książkowe 533, było −4%),
wznoszenie 15,3 m/s, SL 454 (konwencja lekko hojnych SL, jak Spit 503/Bf 499); zakręt bez zmian 15,0 s.
Złote testy: `rollDegS` 30→47, `vMaxSLKmh` 435→445, **NOWE kotwice kształtu krzywej rolla** (`rollShape`
±10% per samolot — szczyt i zapaść pilnowane wielopunktowo, nie tylko @350) + describe **„asymetria
matchupu A6M2 Zero"** (najlepszy zakręt i roll@200; roll@400 ≥2× gorszy od obu; najgorsze nurkowanie).
Obserwacja poza zakresem (nie ruszana — user: „Spit/Bf ok"): Bf 109 Vmax SL mierzone 499 vs cel złotego
465 (+7%, przechodzi na tolerancji ±8%). ⏳ user: playtest czucia rolla Zero (zwł. 300–350 km/h).

**Trzeci samolot — A6M2 Zero, ETAP 2/2 ✅ (2026-07-09, 644 testy zielone, BEZ zmian protokołu — v9
z etapu 1, deploy front+back RAZEM):** user wrzucił do `assets/models/Zero` INNY model niż shortlista —
**„Mitsubishi A6M2 ZERO - zeke" / Savinien B. (Sketchfab, CC-BY 4.0, czysty `license.txt`, praca
oryginalna — francuskie nazwy części)**; rip z War Thundera zniknął (ryzyko licencyjne zażegnane).
(1) **Model**: katalog znormalizowany na `zero/` (małe litery — deploy Linux); `zero-web.glb` 3,65 MB
(gltf-transform `webp`→`draco`, 29,3 MB→3,65 MB; BEZ flatten/join — nazwy węzłów przeżyły; te same
`extensionsRequired` co Bf 109 → loader gotowy). Struktura wyjątkowo czysta: `Rotor`=śmigło (JEDEN mesh
piasta+łopaty → wygasza się całość w tarczę, kołpaka nie da się zostawić — akceptowalne), `Verriere`=
owiewka, `Corps`=kadłub+skrzydła, `Leg d`/`Leg g`=golenie (three sanityzuje spacje: `Leg_d`).
(2) **ModelSpec z pomiarów nieskompresowanej geometrii** (skrypt world-space jak przy Bf 109): nos w +X
→ `fixEulerDeg.y=-90`; model stoi „na trzech punktach" — linia środkowa ~10°, oś śmigła (normalna tarczy,
PCA) ~12,3° → `fixEulerDeg.x=12` (kompromis, strojony wzrokowo jednym polem); `propAxisFromGeometry`
(tarcza pochylona względem +X → bbox+czyste Z dawałoby precesję); długość world-space 9,06 m = dokładnie
A6M2 (sanity-check). (3) **Materiały**: zmierzony kanał B (metalness) `Corps_metallicRoughness` śr. 37/255
≈ 0,15 → TA SAMA pułapka co Bf 109 („płasko pod IBL bez tone mappingu") → prewencyjnie `forceMetallic`
roughness 0,45; `Verriere` zostaje szkłem (`keepDielectricRe`). (4) **Audio**: `engine-zero.ogg` =
**gwiazdowiec P&W R-2800** (idle P-47 po rozruchu, freesound **142900** Fight2FlyPhoto **CC-BY 3.0** —
ten sam autor co sampel Bf 109; dwurzędowy radialny jak Sakae). Analiza obwiedni (RMS/HF per 250 ms):
ostatnie ~12 s nagrania = stały bieg, najlepsze okno 4 s rozrzut **1,1 dB** bez transientów → bezszwowa
pętla 4,0 s (t=46,5–50,5 s, crossfade równomocowy 0,3 s w audio sprzed startu pętli), RMS wyrównane do
`engine-bf109.ogg` → `ENGINE_GAIN_MUL.zero=1,0`. Odrzucony 143556 „Fw-190 Taxiing" (podjeżdża — poziom
narasta). **Pułapka środowiska:** ffmpeg ZNIKNĄŁ z systemu (faza 21 go miała) → `ffmpeg-static` z npm
w scratchpadzie (6.1.1, nowocześniejszy niż tamten z 2013). (5) **Atrybucje** (niezmiennik nr 8, ten sam
commit): LICENSES.md (model+sampel, pełne formuły) + ekran lobby (`attributionEl`): model Zero DOPISANY
i **domknięta zaległa nota audio CC-BY** (stereostereo/Fight2FlyPhoto/juskiddink — wisiała od fazy 21).
typecheck/644 testy/lint/build zielone. **Zacommitowane `3521409` + push.** ⏳ user: weryfikacja wzrokowa
(pitch 12° w locie poziomym, roughness 0,45, śmigło współosiowe, podwozie schowane, 3 karty w lobby),
odsłuch silnika (miks/mnożnik 1,0), playtest balansu Zero (wiraż vs kruchość), fps RTX; deploy
front+back RAZEM (v9 z etapu 1 wciąż NIEWDROŻONE).

**Trzeci samolot — A6M2 Zero, ETAP 1/2 (2026-07-09, życzenie usera, 644 testy zielone, BUMP protokołu
v8→v9):** user: „dodaj Mitsubishi A6M2 Zero (produkcyjna 1940 uzbrojeniem i lotem); gotowe assety z netu".
Praca ROZBITA NA 2 ETAPY (życzenie usera, wzorem 19a/19b): **etap 1 = shared+kalibracja+testy+minimalny
klient (ta sesja)**, etap 2 = model 3D + sampel silnika gwiazdowego + atrybucje + strojenie wizualne.
**Decyzje usera (AskUserQuestion):** model 3D = shortlista CC ze Sketchfaba do ręcznego pobrania (jak
Bf 109); kruchość = PEŁNY REALIZM (brak pancerza/samouszczelniających zbiorników); sztywnienie lotek
przy V = wiernie (mocny spadek rolla); audio = nowy sampel radialny (etap 2). (1) **`a6m2-zero.json`**:
masa bojowa 2300 kg, 22,44 m², AR 6,42 (rozpiętość 12,0 m), Sakae 12 710 kW @4200 m, paliwo 1500 s
(legendarna długotrwałość), clMax 1,95/oswaldE 0,9/dragHighClK 0,0008 (czysty przy wysokim Cl — źródło
dominacji wirażu), nMaxG 7; rollRateCurve = KANONICZNA słabość: szczyt 85°/s @240, zapaść 30°/s @350,
8°/s @550; uzbrojenie 2× Typ 97 (7,7 mm, kadłub, 500 nb) + 2× Typ 99 (20 mm skrzydła, 60 nb, 600 m/s —
rodzina Oerlikon FF jak MG FF); kruchość: hpPool 85 (Spit 120/Bf 110), kabina 40/zbiornik 28 HP,
fireIgniteChanceMg 0,02 (2,5×)/Cannon 0,25, tankLeak 6; silnik gwiazdowy = termika łagodniejsza
(360 s/1,2 eq, redline 230 °C CHT). **Kalibracja (testy złote, `describe.each` 3. kolumna):** VmaxSL
446/533@4550, stall 105, wznoszenie 14,8 m/s, roll@350=30°/s, **zakręt 15,0 s @203 km/h** (promień ~134 m
vs ~193 m Spitfire'a → wyraźna dominacja wirażu; 940 KM nie daje mniej w bilansie mocy — literaturowe
12-14 s nieosiągalne bez psucia realizmu). (2) **Protokół v9**: 'zero' DOPISANY NA KOŃCU `PLANE_TYPES`
(kod 2); układ bajtów bez zmian, bump chroni starego klienta przed NetError w locie. (3) **Minimalny
klient** (wymusza `Record<PlaneType,…>`): `MODEL_SPECS.zero` → `/models/zero/zero-web.glb` (pliku
BRAK → bryła zastępcza, gra działa), `SFX_FILES['engine-zero']` TYMCZASOWO alias sampla Spitfire'a,
`GunVoice.hasCannon` przerobiony z hardkodu 'bf109' na wnioskowanie z JSON (damagePerHit ≥
CANNON_DAMAGE_THRESHOLD), pitch grzechotu Typ 97 = 1,05. Karty lobby/selektor botów/losowanie typu bota
iterują `PLANE_TYPES` — Zero dochodzi automatycznie. (4) **Testy**: +kolumna złotych, +lock kruchości
Zero w `ttk.test.ts` (najkruchszy, ≥2× zapłon, szybszy wyciek; działka iterowane po OBU 20 mm).
**Pułapka środowiska:** martwy junction `node_modules/@air-combat/shared` (lawina TS2307 na serwerze)
→ `npm install` odtwarza linki. **Deploy front+back RAZEM (v9).** Etap 1 zacommitowany `c572262`.

## 2026-06-30

**Przegrzewanie — rewizja 2026-06-30 (5 zmian usera, 634 testy zielone, BEZ bumpu protokołu — v8, deploy front+back
razem):** user: temp w **°C nie %**, skasuj „gorąco", **ukryty licznik 60 s** łącznego lotu przegrzanego → pożar+stop,
**boty bez poważnych uszkodzeń** z przegrzania, wiersz temp. **żółty→czerwony**. **Decyzje (AskUserQuestion):** °C
**per samolot**; **zostaw** stopniową utratę mocy **+ dodaj** pożar; pożar **może zniszczyć** (śmierć z własnej winy,
bez kredytu); usuń **tylko „! gorąco !"**. (1) **°C:** `engineDisplayTempC(frac, thermal)` lin. między `coldTempC`
(0) a `redlineTempC` (1), per samolot w JSON (Spit 40/120, Bf 40/115)+loader; HUD pokazuje °C, ale PROGI koloru/ostrz.
nadal po bezwymiarowym `engineHeatFrac` (WARN 0.85/REDLINE 1.0). (2) **Kolor wiersza temp.:** `engineTempColor` żółty
`#ffd24a` od WARN / czerwony `#ff5a4d` od REDLINE → `hud.ts` `textContent`→`innerHTML` (span na temp. + `escHtml`);
`engineTempWarning` straciło gałąź „gorąco". (3) **Licznik 60 s (serwer, ukryty):** `ServerPlayer.overheatAccumS`/
`overheatFailed` (reset spawn), `stepOverheatDamage` TYLKO ludzie (`isBot`→continue = **boty immune**) akumuluje dt
gdy heat≥REDLINE; po `OVERHEAT_FAILURE_TIME_S=60` → `triggerOverheatFailure`: strefa silnik HP→0 (poziom 3=stop) +
pożar `fireSelfInflicted=true`. (4) **Czysta śmierć (domyka pominięty pożar z 1. sesji):** nowa `KillCause 'overheat'`
(DOPISANA NA KOŃCU `KILL_CAUSES` → wire u8 zgodny, bez bumpu); `onFireKill`→`onOverheatKill` (NO_KILLER, bez kredytu);
zapłon od pocisku/`igniteForTest` ustawia `fireSelfInflicted=false`; klient `deathLabel`→„POŻAR SILNIKA", killFeed
„pożar silnika". **UWAGA playtest:** zostawiona gradacja `overheatDamagePerS` często zabija silnik (~28–50 s) PRZED
pożarem 60 s → pożar dokłada się do martwego silnika; chcąc „sprawny do 60 s, potem nagła awaria" — obniżyć
`overheatDamagePerS` (knob JSON). **Zacommitowane `3752932`.** ⏳ user: playtest (°C czytelne? licznik 60 s adekwatny? boty?).

**Przegrzewanie silnika 2026-06-30 (życzenie usera, 628 testów zielone, BEZ bumpu protokołu — v8, czysto
klienckie/serwerowe + JSON):** user: „dodaj przegrzewający się silnik, żeby nie dało się latać ciągle na 100%
gazu; dopasuj do realnych danych historycznych". **Decyzje usera (AskUserQuestion):** (1) skutek = **realne
uszkodzenie silnika** (nie derate/zgaśnięcie); (2) limit ~**5 min** na 100% (realistyczny WEP Merlina); (3)
**asymetria + chłodzenie opływem** (109 gorzej chłodzony). Model `shared/physics/engine-heat.ts`: ukryty stan
`PlaneState.engineHeatFrac` (0=zimny, 1=czerwona linia, >1=przegrzany) liczony w `pilotStep` (po paliwie),
relaksacja 1. rzędu do `heatEq = fullThrottleEqHeat·gaz²/chłodzenie(IAS)` — gaz „mocy ciągłej" (<1/√fullEq)
osiada pod progiem (lot bez limitu), 100% sięga przegrzania po `overheatTimeFullS` (τ grzania WYPROWADZANA z tej
nagłówkowej liczby). Konsekwencja **autorytatywnie na serwerze**: `game-room.ts` `stepOverheatDamage` aplikuje
obrażenia strefy 'silnik' (`overheatDamageHp` ∝ heat−1) → poziom 1→2→3 = mid/low/0 mocy istniejącym mechanizmem
(snapshot v8). Self-inflicted (nie zabija/nie kredytuje). JSON `engineThermal` per samolot (6 knobów+walidacja):
Spit overheatTimeFullS 300/coolTimeS 200/fullEq 1.25, Bf 200/280/1.30 (szybciej grzeje, wolniej stygnie).
**KLUCZOWA PUŁAPKA:** heat w `pilotStep` + reconcile replay = wielokrotne „dopalanie" co snapshot (~3,5× za
szybko, błąd paliwa <v7). Bo heat to TYLKO wskaźnik (skutek idzie przez poziomy v8), `prediction.ts` reconcile
**zapamiętuje `heatBefore` i przywraca po replayu** (predict() advances raz/tick = zegar ścienny; zmiana fazy →
zimny) → **BEZ bumpu protokołu**. HUD: wiersz „temp. NN%" + `! gorąco !`/`*** PRZEGRZANIE ***` + ostrzeżenie
pełnoekranowe (`hud.ts`/`online-main.ts`). **Efekt uboczny do obserwacji:** boty=ServerPlayer (parytet) — trudny
bot (gaz 1.0) w DŁUGIM pościgu przegrzeje silnik (patrol 0.85=bursztyn bezpieczny, zbliżenie ×0.5 chłodzi);
strojalne knobami. **Świadomie pominięty pożar z przegrzania** (self-inflicted pożar mis-kredytowałby 'flak';
„awaria"=martwy silnik dostarczona) + audio silnika gra mimo level 3 (pre-existing). typecheck/628 testów/lint/
build zielone. **NIEZACOMMITOWANE.** ⏳ user: playtest (limit ~5 min adekwatny? Bf vs Spit? boty w długim pościgu?).

## 2026-06-28

**Wraki zawisają przy końcu meczu — fix 2026-06-28 (zgłoszenie usera, 616 testów zielone, BEZ bumpu protokołu —
v8, czysto serwerowe, NIE wymaga deployu frontu):** user: dwa wrogie Bf 109 zderzyły się i po chwili spadania ich
wraki **zawisły w powietrzu** zamiast spaść do uderzenia. **Korzeń:** gdy zderzona para była ostatnią żywą frakcją,
eliminacja → `scheduleEnd` (`pendingEnd`) → po stałych `MATCH_END_VIEW_DELAY_S=5 s` `endMatch` → `state='ended'`,
w którym `step()` i `sendSnapshots()` są no-opem (świat/snapshoty zamarzają). Klient pozycjonuje zdalne encje
WYŁĄCZNIE z interpolatora (`online-main.ts` `interpolator.sample`) → bez nowych snapshotów zamraża wrak w ostatniej
pozycji = w powietrzu, jeśli nie zdążył spaść w 5 s (własny wrak klient predykuje lokalnie nawet w 'ended', zdalny
tylko interpoluje). **Decyzja usera (AskUserQuestion):** „Czekaj aż wraki spadną (limit)". **Fix (`game-room.ts`):**
`advancePendingEnd` kończy mecz dopiero gdy `pendingEndTimerS ≥ MATCH_END_VIEW_DELAY_S` (minimum) **ORAZ**
`!anyWreckFalling()` (żadna encja nie jest `'dying'`), albo po twardym suficie **`MATCH_END_WRECK_SETTLE_MAX_S=12 s`**
(nowa stała; wrak z bardzo wysoka i tak zamarznie — rzadkie, akceptowane). Nowy helper `anyWreckFalling()`. Klient
bez zmian (matchEnded przychodzi później; `maybeRevealResults` i tak czeka na lokalne uderzenie + 5 s). Testy:
zmodyfikowany 1v1 drużynowy (sprowadza wrak nisko, by wylądował w oknie zwłoki) + 2 nowe w `team-mode.test.ts`
(wydłużanie póki wrak spada; sufit domyka mecz). Knoby `MATCH_END_VIEW_DELAY_S`/`MATCH_END_WRECK_SETTLE_MAX_S`
strojalne bez kodu. typecheck/616 testów/lint/build zielone. **Zacommitowane `d4429fb` + push** (backend-only,
front bez zmian). ⏳ user: playtest (zestrzel ostatniego wroga wysoko → wrak spada aż do uderzenia, nie zawisa).

**Tabela wyników nie znika sama 2026-06-28 (życzenie usera, 614 testów zielone, BEZ bumpu protokołu — v8,
addytywna wiadomość JSON):** user: „tabela wyników po walce nie powinna znikać samoczynnie i zamieniać się na
poczekalnię; przejście do poczekalni dopiero po wciśnięciu przycisku". Decyzje usera (AskUserQuestion): (1)
**każdy gracz zamyka tabelę SAM, niezależnie**; (2) przyciski: **„Wróć do poczekalni" + „Opuść pokój"** (BEZ
rewanżu — rewanż przez Start w poczekalni). **Korzeń:** serwer po `endMatch` ustawiał pokój w `'ended'` i po
`MATCH_RESULTS_LINGER_S=15 s` SAM wracał do `'waiting'` (`step()` odliczał `endedTimerS`) → klient na
`roomUpdate 'waiting'` chował tabelę i wchodził do poczekalni. **Fix serwer (`game-room.ts`):** USUNIĘTY
auto-timer (pole `endedTimerS` + odliczanie w `step()`; pokój wisi w `'ended'`, świat zamrożony, sprzątanie i tak
po `humanCount`); `returnToWaiting()` upublicznione z gardą `if (state!=='ended') return` (idempotentne, dowolny
członek „budzi" pokój — pierwszy robi `'ended'→'waiting'`, reszta no-op; bez wymogu hosta). Stała
`MATCH_RESULTS_LINGER_S` usunięta z `constants.ts`. **Protokół (BEZ bumpu, addytywne):** nowa wiadomość
klient→serwer `returnToWaiting` (interfejs + union + `CONTROL_TAGS`); `connection.ts` `case 'returnToWaiting'`
(tylko członek pokoju, no-op poza `'ended'`). **Klient:** `NetClient.returnToWaiting()`; `match-ui.ts`
`ResultsOverlay` — `ResultsActions{onReturnToWaiting,onLeave}` (usunięty `onRematch`/`rematchBtn`/param `isHost`),
przyciski „Wróć do poczekalni" (primary) + „Opuść pokój"; `online-main.ts` `returnToWaitingFromResults()`
(wysyła `returnToWaiting` + `roomView.state='waiting'` optymistycznie + `enterWaiting`). **Bramki przeciw
wyrzuceniu z tabeli:** `onRoomUpdate 'waiting'` → `if (matchResultsShown) return` (inny gracz zamknął tabelę i
pokój wrócił do `'waiting'` — NIE wyrzucaj czytającego); `onMatchStarted` → gdy `matchResultsShown`, `phase='lobby'`
przed `enterPlaying` (host wystartował nowy mecz, gdy gracz wisiał na wynikach — ominięcie early-return);
`onRoomJoined` state `'ended'` (reconnect tokenem podczas tabeli) → wyślij `returnToWaiting`+optymistyczny
`'waiting'` (inaczej poczekalnia pokazałaby „mecz w toku" bez Startu). Nowy test w `match-loop.test.ts` (brak
auto-powrotu po 1800 tickach + `returnToWaiting` flip + no-op poza `'ended'`). **Deploy front+back RAZEM**
(nowa semantyka końca meczu rozjechana między wersjami). ⏳ user: smoke (koniec meczu → tabela zostaje;
„Wróć do poczekalni" działa; 2 ludzi zamykają niezależnie). **NIEZACOMMITOWANE.**

## 2026-06-27

**„Globalne HP" → „integralność konstrukcji" + obrys sylwetki 2026-06-27 (życzenie usera, czysto klienckie, 611
testów zielone, BEZ protokołu — v8, NIE wymaga deployu backendu):** user: „przemianuj globalne HP (realizm) na
integralność konstrukcji i pokaż na sylwetce HUD". Decyzje usera (AskUserQuestion): (1) zakres = **tylko UI +
komentarze** (wewnętrzne `health`/`healthFrac`/`hpPool` NIETKNIĘTE → zero ryzyka dla protokołu v8/reconcile/testów;
koncept w docs i tak nazywał się „integralność"); (2) wizualizacja = **obrys sylwetki czerwienieje + grubieje**
(odrzucone: łuk/pierścień, winieta — winieta zlewałaby się z czerwienią uszkodzonych stref). Zmiany: (a)
`online-main.ts` — USUNIĘTY wiersz `HP %` z tekstowego HUD (`hudExtraLines`, redundantny), `damageHud.update(...)`
dostaje `localHealthFrac`; komentarz `localHealthFrac` przemianowany. (b) `damage-hud.ts` — czyste helpery
`integrityColor(frac)` (progi: ≥0,75 stal `#9fb0bd` → ≥0,5 bursztyn → ≥0,25 pomarańcz → <0,25 czerwień; **stal, NIE
zieleń stref** = osobny kanał, brak zlewania) + `integrityStrokeWidth(frac)` (0,8 px @100% → 2,8 px @0%, monotoniczna);
**stroke-only nakładka obrysu** (reużywa geometrii `FUSELAGE`+skrzydła+ogon, NAD strefami) malowana w `update`;
liczbowo „integr. NN%" pod sylwetką w tym samym kolorze. Strefy nadal kolorują WNĘTRZE (lokalne moduły) → integralność
(globalny backstop = `health`) i uszkodzenia stref to **dwa rozłączne kanały wizualne**. (c) `index.html` — styl
`.integrity-readout`. `damage-hud.test.ts` +5 czystych testów (kolor progi/clamp/„nie zieleń stref", grubość
monotoniczność/clamp). typecheck/611 testów/lint/build zielone. ⏳ user: weryfikacja wzrokowa (kolory/progi/grubość =
subiektywne knoby, łatwo strojalne) + fps RTX.

**Faza 22 — modułowe uszkodzenia (podział na 5 części, życzenie usera; plan w `docs/phases/faza-22.md`):**
model śmierci HYBRYDA (strefy z własnym HP + globalna „integralność" = istniejące `health`); bryły = kapsuły
(skrzydła/kadłub/ogon) + sfery (silnik/kabina/zbiornik); ograniczenie z f9: modyfikatory liczone z KWANTYZOWANYCH
POZIOMÓW stref (klient zna ze snapshotu tylko poziomy → spójny reconcile). **Część 1 ✅ (fundament shared, commit
`762342f`):** `combat/capsule.ts`, `combat/damage-model.ts` (poziomy→modyfikatory, tożsamość bez uszkodzeń), strefy+tuning
w JSON obu samolotów + walidacja loadera, `SimPlane.damageLevels`+`effectivePlaneConfig` w `pilotStep`. **Część 2 ✅
(serwer: hit detection po strefach + maszyna stanów, 2026-06-27, 567 testów):** `shared` `firstZoneHit` (narrow-phase
body→world, najwcześniejsza strefa) + `CANNON_DAMAGE_THRESHOLD`; `game-room.ts` `ServerPlayer.damage`, `refreshDamageLevels`
(poziomy→`sim.damageLevels` co tick, null=tożsamość), `resolveHits` po strefach (broad-phase `hitRadiusM` + PEŁNE obrażenia
health = TTK niezmienione → narrow-phase `firstZoneHit`), skutki krytyczne (kabina/skrzydło 0 HP → kill mimo health>0),
`maybeIgnite`+`stepFireDamage`/`onFireKill` (pożar dobija, kredyt podpalaczowi/'flak'), reset na (re)spawn. Decyzja usera
(AskUserQuestion): lag-comp = pozycja z historii + bieżąca orientacja. **Pułapka:** sfera obrysu 6 m > skupione bryły +
skok pocisku ~12 m/tick → pocisk konsumowany w „halo" o tick przed strefą (lub przeskakiwał między pozycjami) → fix:
narrow-phase na odcinku `[prevPos, pos+v·dt]`. BEZ protokołu (v7), nie wymaga deployu. **Część 3 ✅ (protokół v8 +
predykcja klienta + ucieczka botów, 2026-06-27, 575 testów):** `protocol.ts` `EntityDamage` + `packDamage`/`unpackDamage`
(u16: 6×2 bity poziomów + bit pożaru `1<<ZONE_COUNT*2`), `SNAPSHOT_ENTITY_BYTES` 34→36; `EntitySnapshot.damage`/
`SnapshotEntitySource.damage` (żywe ref: `damageLevelsBuf` z kroku 0 + `p.damage.onFire`); `prediction.ts` `reconcile`
ustawia `sim.damageLevels` z autorytetu PRZED replay (sprawny→null=tożsamość); `online-main.ts` `damageById` (pod
wizualia cz.4); boty — `isCriticalDamage(levels,onFire)` (pożar LUB strefa ≥2), `BotPerception.criticalDamage`+`nextBotState`
krytyk→`extend` (ucieczka, po evade), próg threadowany przez `Bot.update`/`BotManager.think`/`stepBot`. **Protokół v8 —
DEPLOY front+back RAZEM.** **Pozostało:** 4 (klient HUD sylwetki + wizualia obcych — czyta `EntitySnapshot.damage`/
`damageById`), 5 (balans 20mm vs 7,7mm + tag `1.0`). (Decyzja 2026-06-18: pełny parytet MP↔SP przed Bf 109; Bf 109→19 ✅,
teren→20 ✅, dźwięk→21 ✅ audio, uszkodzenia→22.)

## 2026-06-26

**Energia w ciasnych manewrach — zagięcie biegunowej + opór oderwania 2026-06-26 (życzenie usera, 514 testów zielone,
BEZ bumpu protokołu — v7, czysto shared):** user „wrażenie, że samoloty trzymają energię w ciasnych manewrach zbyt
dobrze (niepewne)". Pomiary (harness E-M + symulacje czasowe `pilotStep`): model strukturalnie poprawny (nośna nie
wykonuje pracy, opór = jedyne źródło bleedu), sustained realistyczny — ALE biegunowa **paraboliczna (stałe K) zaniżała
opór wysokiego Cl** i **over-pull ponad clMax był nieukarany** (Cl obcięty → opór przestawał rosnąć) → ciasny zakręt za
tani energetycznie. Trzecie (UX, nieruszane): przy suficie G-LOC ~5 G samolot wymienia WYSOKOŚĆ na IAS → HUD IAS się
stabilizuje mimo spadku energii (prawdopodobne źródło wrażenia). **Decyzja usera (AskUserQuestion):** dostrój opór wysokiego
Cl. Fix `drag.ts`: `Cd = Cd0 + K·Cl² + dragHighClK·Cl⁴ + dragStallK·(|Cl_wym|−clMax)²₊` (2 nowe pola JSON per samolot +
zakresy loadera; `dragForce` dostał param `clRequired` dla oderwania, `plane-step`/`maneuvers` przekazują `lift.clRequired`;
nadwyżka oderwania nasycana do clMax = Cd plateau + strażnik NaN). Kalibracja świadomie z MAŁYM `dragHighClK` (Spit 0,0026 /
Bf 0,005; `dragStallK` 0,8), by sustained ruszył się tylko trochę (honor cytowanego M&M 17,2 s @ 12k ft), a bleed wpadł w
region powyżej sustained + over-pull: sustained Spit 16→17,6 s, Bf 22,8→23,5 s (bliżej AFDU ~17-18 s); bleed Ps przy 5 G
+20-40% (najwięcej przy niskiej V/wysokim Cl); asymetria zachowana (Bf bleeduje ~2× szybciej). Złote cele turnS 16→17,5 /
22→23,5; część analityczna `sustainedTurnTest` rozszerzona o człon Cl⁴ (kwadrat wzgl. n²). Czysto shared → klient+serwer
liczą identycznie z JSON, reconcile spójny, protokół v7 niezmieniony. **Wariometr w HUD (UX, ta sama sesja, czysto
klienckie):** lek na złudzenie „trzymam energię" — nowy wiersz „wznosz." (`hud.ts` `verticalSpeedMs` + ▲/▼/·, martwa
strefa 0,5 m/s; `online-main.ts` EMA `varioSmoothedMs` z `velocity.y`, τ=0,4 s). W ostrym zakręcie na suficie G-LOC duże
▼ uwidacznia wymianę wysokość→IAS (gracz widzi, że zniża się, nie „trzyma energię"). 514 testów/typecheck/lint/build
zielone. **Zacommitowane `893ab3c` + push** (deploy front+back razem — jeszcze NIEWDROŻONE). ⏳ user: playtest czy bleed
adekwatny + czy wariometr rozwiewa wrażenie (knoby `dragHighClK`/`dragStallK` strojalne bez kodu).

**Lobby slotowe RTS — dowolne składy drużyn 2026-06-26 (życzenie usera, 514 testów zielone, BEZ bumpu protokołu —
v7, addytywne JSON):** user: „zmodyfikuj ustawianie drużyn w poczekalni, by można było dowolne konfiguracje (np. 2 ludzi
przeciw 6 botom); poszukaj wzorców w popularnych grach". Research → kanon RTS/MOBA (Warcraft III, AoE, Dota custom):
kolumny drużyn ze slotami, host stawia AI po konkretnej stronie. **Decyzje usera (AskUserQuestion):** (1) model = **sloty
RTS** (przenoszenie klikiem); (2) ludzie **wybierają drużynę sami** (selektor „Twoja drużyna" zostaje), host steruje TYLKO
botami; (3) pusta drużyna → **pozwól, ale zablokuj Start + ostrzeż**; (4) poziom trudności **per bot**. **Korzeń problemu:**
stary `assignFactions` traktował WSZYSTKIE boty jako wypełniacz auto-balansu (równoważone wokół ludzi) → nie dało się ich
skupić po jednej stronie (np. „2 ludzi + 6 botów" wychodziło 4v4). **Fix serwer (`game-room.ts`):** (a) `assignFactions`
honoruje JAWNE `teamPref` botów jak wybór człowieka; boty BEZ teamPref (stary `addBot`/FFA) zostają wypełniaczem (zachowuje
testy auto-balansu); (b) `ServerPlayer.botDifficulty` (poziom per bot) + `addBot(difficulty,planeType?,team?)`; (c) metody
hosta tylko w 'waiting': `hostAddBot(team|null,difficulty)` (klamp pojemności MAX_PLAYERS=8/MAX_BOTS=7, po dodaniu
`assignFactions`=WYSIWYG), `hostRemoveBot(botId)`, `hostEditBot(botId,team|null,difficulty|null)` (przeniesienie ustawia
teamPref+rebalans wypełniaczy; zmiana poziomu → `BotManager.setDifficulty` odtwarza kontroler z tym samym `botSeed(id)`);
(d) `botDifficultyOf`; `roomPlayers()` niesie `botDifficulty` TYLKO dla botów. **Protokół (BEZ bumpu):** `RoomPlayer.botDifficulty?`
+ 3 wiadomości `addBot{team?,difficulty?}`/`removeBot{botId}`/`editBot{botId,team?,difficulty?}` (union + CONTROL_TAGS);
connection host-only (`notHost`), `clampTeam`/`validBotId`/`validDifficulty` (niezm. nr 11). **Klient (`lobby-ui.ts`):** w
trybie drużynowym kolumny = sloty; bot u HOSTA dostaje `[poziom ▼][⇄ przenieś][✕ usuń]` (`buildBotControls`) + stopka
„+ dodaj bota" per drużyna (disabled przy pełnym pokoju); globalny licznik/poziom botów (`ffaBotsBox`) chowany w team —
`emitSettings` w trybie drużynowym wysyła SAM `mode` (inaczej `setBots` przebudowałby roster i skasował przypisania!);
pusta drużyna → Start `disabled` + ostrzeżenie (czysto klienckie — **serwer NIE blokuje** startu; filozofia „host startuje
świadomie", mecz z pustą drużyną i tak nie rozstrzygnąłby się eliminacją, tylko strefą). FFA bez zmian (płaska lista +
globalny licznik). **Deploy front+back RAZEM** (semantyka poczekalni rozjechana między wersjami). Nowy `bot-slots.test.ts`
(10 testów). ⏳ user: smoke (2 ludzi vs 6 botów; przenoszenie/usuwanie botów; poziom per bot; blokada Startu przy pustej
drużynie). **Zacommitowane w tej sesji** (deploy front+back razem — jeszcze NIEWDROŻONE).

**Przebudowa wyboru samolotu + fix drużyn + system „Gotów" 2026-06-26 (życzenie usera, 504 testy zielone, BEZ bumpu
protokołu — v7, addytywne JSON):** user: „zmień wybór samolotu wzorem popularnych gier; zrezygnuj z historycznego
dobierania sojuszniczych maszyn; sprawdzaj kto leci dopiero przed grą (podejrzenie buga przy wielokrotnej zmianie
samolotu/drużyny)". (1) **REALNY BUG drużyn (potwierdzony):** poczekalnia pokazywała `faction` (auto-balans przy
wejściu), ale start liczył `assignFactions()` honorujący TYLKO jawny `teamPref`, a resztę (w tym ludzi auto-przydzielonych
do widocznej drużyny) wyrównywał OD NOWA → gdy jeden gracz wybrał drużynę jawnie, a drugi tylko „wylądował" na tej samej,
start przerzucał drugiego na przeciwną stronę „dla balansu", choć poczekalnia pokazywała ich razem (znajomi startowali
osobno). Fix — zasada **WYSIWYG** („co widać w poczekalni, to startuje"): `assignFactions()` honoruje bieżącą, prawidłową
frakcję KAŻDEGO człowieka (jawny wybór ALBO auto-przydział), a boty są wypełniaczem (równoważą wokół ludzi); `selectTeam`
woła teraz `assignFactions()` (rebalans botów NA ŻYWO → poczekalnia == start także dla botów). (2) **Karty samolotów**
(zamiast dropdownu): klikalne kafelki Spitfire/Bf 109 z nazwą, rolą (Zwrotny/Energia), uzbrojeniem i opisem; dane w
`planeCardInfoOf` (shared, obok `planeLabelOf` — etykiety UI, nie strojenie). Podświetlenie „wybranej" idzie za stanem
serwera. (3) **System „Gotów"**: `RoomPlayer.ready` (addytywne JSON) + wiadomość `setReady` (klient→serwer); przycisk dla
nie-hosta, wskaźniki ✔/⏳ w roster, Start hosta pokazuje „X/Y gotowych" (host startuje świadomie — AFK NIE blokuje). Boty
zawsze gotowe; gotowość zerują zmiana samolotu/drużyny i start meczu (potwierdzasz AKTUALNY skład). (4) **Neutralne nazwy
botów**: koniec dobierania narodowości do płatowca (PL/Spitfire, DE/Bf 109) — jedna pula callsignów (`BOT_NAMES`,
`nextName()`/`hasBotName()` zamiast `nextName(type)`/`nickMatchesType`). **Deploy front+back RAZEM** (v7 niezmieniony,
ale semantyka poczekalni/roster rozjechana między wersjami). ⏳ user: smoke (2 ludzi → ta sama drużyna trzyma się po
starcie; karty wyboru; „Gotów" + licznik u hosta; neutralne nicki botów). **NIEZACOMMITOWANE.**

**Fix pętli reconnectu + paliwo w snapshocie 2026-06-26 (2 objawy usera, 497 testów zielone, BUMP protokołu
v6→v7):** user: po krótkim braku internetu (1) **pusty bak za każdym razem** + (2) **wznawianie nieskuteczne
i ciągle się powtarza**. (A) **Pętla wznawiania — wyścig serwer↔klient:** gdy sieć pada PO STRONIE KLIENTA,
przeglądarka wykrywa zerwanie szybko, ale serwer NIE (jego TCP czeka na timeout — sekundy/minuty), więc stary
„zombie" wciąż trzyma slot (`member≠null`) → `reconnectByToken` (wymagał `member===null`) zwracał null →
connection traktował to jak NOWE wejście: świeży token + lobby → klient `onWelcome` `saveToken(nowy)` **zatruwał
zapisany token** (nie wskazuje już slotu) → pętla do wygaśnięcia okna 12 s. Fix (3 zmiany, poza hot pathem):
`reconnectByToken` **przejmuje slot także gdy `member≠null`** (token = sekret sesji → okaziciel JEST graczem;
zamyka zombie przez nowy opcjonalny `RoomMember.close?()`); `detachMember(id,nowMs,member?)` **strażnik
tożsamości** (spóźniony `close` zombie nie odpina świeżo wróconego — `connection.ts` przekazuje `this`, dodana
`close()`); klient `onWelcome` **nie nadpisuje tokenu podczas `attemptingResume`**. (B) **Pusty bak (decyzja
usera: REALNE paliwo, nie „pełny bak"):** paliwo było UKRYTYM stanem fizyki (klient predykował lokalnie,
`reconcile` resetował do 1 tylko przy spawnie), więc po wznowieniu rozjeżdżał się z serwerem. Teraz **+1 bajt
paliwa w snapshocie (v7)** — autorytatywne jak HP/amunicja: `prediction.ts` `reconcile` przyjmuje
`state.fuelFrac = server.fuelFrac` (replay nowszych inputów dopala spójnie z pozycją), USUNIĘTY stary reset do
1; serwer paliwa NIE resetuje na reconnect (realizm). Uwaga: dokładnego mechanizmu „0% za każdym razem" nie dało
się wyprowadzić z kodu (deplecja ~1%/12 s), ale fix jest odporny niezależnie. **Znana luka:** paliwo OBCYCH jest
w snapshocie, ale klient go nie używa (silnik gra, póki żyją) — wpięcie do interpolatora to osobny temat. **Deploy
front+back RAZEM** (v6↔v7 handshake). ⏳ user: smoke (zerwij sieć ~5 s → powrót do swojego samolotu bez pętli +
realne paliwo; >12 s → nakładka ręczna).

## 2026-06-25

**Rozdzielenie drużyna↔samolot 2026-06-25 (życzenie usera „dwóch graczy w jednej drużynie", 495 testów zielone,
BEZ bumpu protokołu — v6, addytywne JSON):** do tej pory tryb drużynowy WIĄZAŁ samolot ze stroną (Spitfire→Alianci,
Bf 109→Oś), więc dwóch ludzi mogło być razem tylko lecąc tym samym płatowcem, a wybór różnych samolotów rozrzucał ich
na przeciwne drużyny. Teraz **drużyna i samolot są niezależne** (decyzja usera: dowolny samolot w dowolnej drużynie;
drużyny przestają być narodowościami → „Drużyna A/B"). (1) **Shared:** usunięte `planeTypeForTeam`/`teamForPlaneType`
(sprzężenie zniknęło) + ich testy; `RoomPlayer` dostaje `faction` (addytywne, do grupowania/kolorów poczekalni); nowa
wiadomość `selectTeam{team}` (+tag w `CONTROL_TAGS`). (2) **Serwer (`game-room.ts`):** `sidePref`→`teamPref`
(preferowana drużyna, niezależna od samolotu); `effectiveType` = `selectedType` w OBU trybach; `selectPlane` już NIE
zmienia frakcji; nowa `selectTeam(id,team)` ustawia `teamPref`+`faction` (WOLNY WYBÓR — bez wymuszania balansu między
ludźmi); `assignFactions` utrwala wybory drużyn, boty wyrównują resztę; `roomPlayers()` niesie `faction`. Connection:
`case 'selectTeam'` klampuje team do `[0,TEAM_COUNT)` (niezm. nr 11). (3) **Klient:** `net.selectTeam`; poczekalnia
(`lobby-ui.ts`) w trybie drużynowym pokazuje **dwie kolumny drużyn** (gracze pogrupowani po frakcji + kolory A=niebieski/
B=pomarańczowy) i **selektor „Twoja drużyna"** (każdy wybiera niezależnie); selektor samolotu zostaje, ale bez „=strona".
FFA bez zmian (płaska lista). Rozpoznanie wróg/sojusznik w locie nadal po FRAKCJI (marker zielony/czerwony, `setFoe`/
`factionById` z standings) — niezależne od typu samolotu, więc bezpieczne. **Deploy front+back RAZEM** (protokół v6
niezmieniony, ale semantyka poczekalni rozjechana między wersjami). ⏳ user: smoke (2 ludzi → ta sama drużyna; wybór
różnych samolotów po tej samej stronie; boty wyrównują). **Uwaga UX:** skoro obie drużyny mogą mieć ten sam samolot,
jedynym wizualnym znacznikiem strony jest kolor markera (sylwetka już nie zdradza drużyny) — ewentualne mocniejsze
oznaczenie (tint kadłuba/znaki) to osobny temat. **Zacommitowane `b81f89a` + push.**

**Sesja poprawek 2026-06-25 (auto-powrót po zerwaniu sieci, 492 testy zielone, BEZ bumpu protokołu — v6):**
życzenie usera: powrót do gry i SWOJEGO samolotu po krótkim zerwaniu (≤10 s), gdzie „samolot po utracie pilota
ma swój tor lotu". (1) **Serwer (`game-room.ts`):** żywy gracz-człowiek z `member===null` = bez pilota
(`isPilotless`; boty wyklucza `isBot`) — zamiast trzymać OSTATNI input (rozbijał maszynę w zakręcie/nurkowaniu
przed powrotem) leci w **auto-stabilizacji**: `autopilotCommandFor` daje instruktorowi aim = poziomy rzut nosa
(`getForward`, `y=0`, fallback pozioma prędkość→`spawnDir`), stery zerowe → bank-and-pull do poziomu = wyrównanie
skrzydeł + lot poziomy; gaz `DISCONNECT_CRUISE_THROTTLE=0.7`; **nie strzela** bez pilota. Slot trzymany 60 s jak
było; samolot wciąż wrażliwy (wróg może zestrzelić). Wyłącznie serwerowe → bez wpływu na reconciliation. (2)
**Klient:** `NetClient.onClose` (deliberate-aware — `close()` tłumi auto-reconnect) → watchdog `tryReconnectOnce`
co `RECONNECT_RETRY_MS=1500` przez `AUTO_RECONNECT_WINDOW_MS=12000`, wznawia sesję tokenem **BEZ przeładowania
strony** (świat/modele w pamięci); sukces=`onRoomJoined` (gdy `reconnecting`) wymusza pełne wejście (`phase='lobby'`
przed `enterPlaying`, bo ma early-return przy 'playing') → świeży predyktor/interpolator/meshe, snap od zera, ekran
ładowania mignie (modele z cache). Banner „Wznawianie połączenia… (N s)" w `updateConnOverlay`; po wyczerpaniu okna
→ istniejąca nakładka „Rozłączono"/reload. `serverShutdown`→`serverWentAway` pomija auto-reconnect. Pułapka: WS przy
krótkim blipie może NIE wygenerować `close` (TCP przeżyje) — wtedy reconnect zbędny, ale auto-stabilizacja dotyczy obu
przypadków. Auto-reconnect tylko z `phase==='playing'` (poczekalnia → nakładka ręczna). ⏳ user: smoke (zerwij sieć
na ~5 s w trakcie meczu → powrót do swojego samolotu bez reloadu; >12 s → nakładka ręczna). **NIEZACOMMITOWANE.**

**Publiczny deploy MP: ✅ wdrożone** — `https://dogfight.tatanga.eu` (port 8087, Websockets ON), potwierdzone live 2026-06-25.

## 2026-06-24

**Sesja Faza 21 — audio (2026-06-24):** pełny system dźwięku (Web Audio przez `THREE.AudioListener` na
kamerze → 3D pozycyjne obcych). Sample dobrane do KONKRETNYCH modeli (życzenie usera „dźwięki dopasowane do
samolotu"): silnik **Merlin→Spitfire** (`engine-spitfire.ogg`, CC0), **Daimler-Benz DB 601→Bf 109**
(`engine-bf109.ogg`, autentyczny run-up, CC-BY); broń — grzechot MG (ton różnicowany pitch'em: Spitfire .303
wyżej, Bf 109 MG 17 niżej) + **dudnienie działka 20 mm MG FF** tylko dla Bf 109; wybuch, metaliczny łomot
trafienia. Świst opływu (∝ IAS²), buffet przeciągnięcia, „ding" potwierdzenia i klik UI **syntetyzowane
proceduralnie** (bez sampli). Master volume + mute (`listener.setMasterVolume`, localStorage, panel w menu
pauzy + klawisz **M**), AudioContext odblokowywany pierwszym gestem (autoplay policy). Moduły:
`client/src/audio/{audio-manager,voices}.ts`; integracja w `online-main.ts` (głosy per encja w pętli renderu,
cleanup przy śmierci/usunięciu — pułapka wiszących źródeł). Sample z freesound (`ffmpeg`: wycinek+mono+OGG,
~180 KB), atrybucje w `assets/LICENSES.md`. **BEZ zmian protokołu (v5), BEZ shared/serwera — czysto klienckie.**
474 testy/typecheck/lint/build zielone. **Część WIZUALNA fazy (smugi kondensacyjne sprzężone z n, lepszy
wybuch+szczątki, ślad dymny 20 mm) → BACKLOG** (świadomie: nieweryfikowalne wzrokowo z sesji, a 60 fps to
kryterium; plan w `docs/phases/faza-21.md`). ⏳ user: odsłuch/playtest miksu, brak błędów autoplay (Chrome/FF/Edge),
fps RTX przy 8 samolotach.

## 2026-06-23

**Zakończenie misji w dowolnym momencie 2026-06-23 (życzenie usera, 474 testy zielone, BEZ bumpu protokołu — v5,
addytywne wiadomości JSON):** klawisz **Esc** otwiera menu pauzy (`pause-menu.ts`, `PauseMenu`) w trakcie meczu (świat
żyje dalej — serwer autorytatywny, nic się nie pauzuje; menu tylko zwalnia kursor i bramkuje ogień/celowanie przez
`pauseMenuOpen`). Akcja końca jest **kontekstowa** (`otherHumansPresent()` z `roomView.players`): (a) **same boty** →
„ZAKOŃCZ MISJĘ" = `net.endMatch()` → serwer `abortMatch()` (playing→**waiting** BEZ ekranu wyników) → wszyscy do
poczekalni przez `roomUpdate`; (b) **są ludzie** → „WRÓĆ DO POCZEKALNI" = `net.leaveMatch()` → serwer
`withdrawToLobby(id)` (samolot martwy, `livesLeft=0`, `withdrawn=true`, bez respawnu — nie blokuje eliminacji), klient
od razu pokazuje poczekalnię (`withdrawnToWaiting`), **mecz trwa dla reszty**; gracz wraca do gry przy następnym
`start()` (zeruje `withdrawn`+życia). Serwer egzekwuje regułę (connection): `endMatch` tylko host **i** `humanCount≤1`,
`leaveMatch` dla każdego członka. Poczekalnia podczas trwającego meczu (lobby-ui `updateWaiting`, `view.state≠'waiting'`):
chowa Start/ustawienia, pokazuje „mecz w toku". Guardy klienta: `onRoomUpdate` 'playing' nie wciąga wycofanego z powrotem,
`onMatchEnded` pomijany w phase 'lobby'. **Tryb obserwatora po zniszczeniu** też dla **bezpośredniego rozbicia o teren**
(alive→dead z pominięciem fazy 'dying') — `updateDeathState` łapie teraz tę gałąź (wcześniej gracz zostawał „uwięziony"
na ekranie ROZBITY bez nakładki); `DownedOverlay.show(...,flyableWreck)` chowa podpowiedź o sterowaniu wrakiem, gdy nie
ma czym sterować. Akcja „ZAKOŃCZ MISJĘ" w `DownedOverlay` używa tej samej logiki kontekstowej. Te same akcje dostępne
w menu Esc i w nakładce po zestrzeleniu. ⏳ user: smoke (Esc→koniec z botami; Esc→poczekalnia gdy 2 ludzi; obserwator po rozbiciu o teren).

**Sesja poprawek 2026-06-23 (2 zgłoszenia, czysto klienckie, 470 testów zielone, BEZ protokołu — v5):**
(1) **komunikat śmierci wg przyczyny** (`KillCause` z eventu KILL): ogień wroga → „ZESTRZELONY", zderzenie z
samolotem (`collision`) → „KOLIZJA", rozbicie o teren/wodę (`ground`) → „ROZBITY" (decyzja usera: rozróżniać, nie
jeden napis). `localDeathCause` ustawiany w `onKill` gdy `victimId===localId`; helper `deathLabel`; użyty w alercie
pełnoekranowym i w tytule `DownedOverlay.show(canSpectate, title)` (dodany param); reset w `onLocalRespawn`/`resetGameState`;
domyślnie (przyczyna nieznana) → „ZESTRZELONY". (2) **tonięcie wraku na wodzie**: zamiast unoszenia się — wrak osiada
na tafli, po `WATER_SINK_HOLD_S=0.6 s` zanurza się (`WATER_SINK_SPEED_MS=9`) i po `WATER_SINK_TOTAL_S=1.5 s` znika.
`sinkingWrecks: Map<id,czas>` rozłączna z `burningWreckIds` (woda znika, ląd zostaje zwęglony); `handleSurfaceImpact`
woda → `splash`+`sinkingWrecks.set(id,0)`; pętla renderu: widoczność `|| sinkingWrecks.has(id)`, opuszczanie `position.y`,
po czasie `visible=false`+usuń wpis; czyszczone przy respawnie/resecie/usunięciu encji. (Uwaga: nad otwartym morzem mesh
i tak znikał od razu — „pływające" wraki widziane przez usera mogą być płytką wodą przybrzeżną klasyfikowaną jako ląd
przez `terrain.heightAt`>SEA_LEVEL_M; do weryfikacji wzrokowej.)

## 2026-06-22

**Usunięcie trybu SP 2026-06-22 (decyzja usera — SP był tylko etapem rozwoju):** jedyną wersją gry jest
teraz **multiplayer**. Strona MP (`online.html` → `online-main.ts`) przejęła miejsce `index.html` (przez
`git mv`, z zachowaniem historii) i jest serwowana pod rootem `/` — także na `dogfight.tatanga.eu` (było:
demo SP pod `/`). Usunięte pliki klienta: `index.html` (stary SP), `main.ts`, `menu.ts`, `standings-overlay.ts`,
`net-status.ts` oraz narzędzia DEV wpięte tylko w SP: `force-arrows.ts`, `flight-recorder.ts`, `tuning-panel.ts`
i strona telemetrii (`telemetry.html` + `telemetry.ts` + `recording-codec.ts`). `vite.config.ts` uproszczony do
jednego wejścia (domyślne `index.html`). **`packages/shared` NIETKNIĘTY** — to rdzeń fizyki współdzielony z
serwerem (część eksportów używana już tylko przez serwer/testy; świadomie nie przycinane). Protokół BEZ zmian (v5).
**Deploy:** front+back RAZEM — backend MUSI działać, bo MP pod rootem bez serwera WS nie wystartuje (lobby).
`docs/phases/*` zostają jako zapis historyczny (opisują przeszłe fazy, w tym SP).

**Sesja poprawek 2026-06-22 (2 zgłoszenia, 466 testów zielone, BEZ bumpu protokołu — v5):** (1) **zwłoka 5 s przed
tabelą wyników** (`MATCH_END_VIEW_DELAY_S`) przy KAŻDYM naturalnym końcu meczu (eliminacja/strefa, zwycięstwo i
porażka — decyzja usera) — świat żyje dalej, więc widać upadek ostatniego pokonanego wroga. SP: `scheduleMatchEnd`
(zamraża werdykt, timer w pętli renderu) → po 5 s `finalizeMatch`; ręczne „zakończ misję" omija zwłokę (od razu).
Serwer: `pendingEnd`+`advancePendingEnd` w `step()` — pokój zostaje `'playing'` (fizyka+snapshoty lecą), `matchEnded`
dopiero po zwłoce; klient online bez zmian (czeka na `matchEnded`). (2) **woda vs ląd przy uderzeniu** (parytet
SP↔MP, BEZ protokołu — decyzja woda/ląd po `terrain.heightAt`>SEA_LEVEL_M, klient ma ten sam seed): **woda** → jasny
**plusk** (`Explosions.splash`, paleta błękitno-biała, słabsza grawitacja) i samolot **znika** pod taflą; **ląd** →
krótki ognisty wybuch + **zwęglony wrak ZOSTAJE** w miejscu rozbicia, **lekko dymi** (`GROUND_FIRE_TIER`) do końca
meczu. Zwęglenie = odwracalna podmiana materiałów na wspólny ciemny (`charPlaneMesh`/`restorePlaneMesh` w
`plane-mesh.ts`; oryginał w `userData`, przywracany przy (re)spawnie). SP: flaga `Combatant.burningWreck` (render
trzyma mesh widoczny+dym); MP: `burningWreckIds` w `online-main.ts` (efekt przy przejściu →`dead` w pętli renderu;
`onKill` już NIE robi wybuchu dla `'ground'` — robi go `handleSurfaceImpact`). Dotyczy bezpośrednich rozbić i
spadających wraków, gracza i botów.

## 2026-06-21

**Sesja poprawek 2026-06-21 cz.2 (3 zgłoszenia, 465 testów zielone, BEZ bumpu protokołu — v5):** (1) usunięty
napis HUD „[kliknij — celowanie myszą]" (redundantny z wierszem „ster"; tryb celowania nadal w „ster"); (2) FPS
w HUD także online (`fpsHudLine` w `hud.ts`, wspólny SP+MP); poniżej 30 fps wiersz **miga naprzemiennie** (wolno,
cykl 5 s) liczbą klatek i „KARTA GRAFICZNA ZA SŁABA"; (3) **paliwo** jako ukryty stan fizyki (`PlaneState.fuelFrac`
0..1, BEZ snapshotu — jak maszyna stallu/G-LOC): spala się proporcjonalnie do gazu (`fuelEnduranceFullThrottleS=900`
w JSON obu samolotów = 15 min na 100% gazu), po wyczerpaniu silnik gaśnie (`thrustForce` T=0), każdy samolot
(gracz+boty), respawn = pełny bak. Liczy `pilotStep` (serwer autorytatywnie, klient predykuje; `reconcile` resetuje
do 1 przy świeżym spawnie). HUD: wiersz „paliwo %" + „! mało !"/„BRAK PALIWA — SILNIK STANĄŁ". Śmigło nadal kręci
się wg gazu (nie wg paliwa) — parytet local↔remote (paliwa zdalnych nie ma w snapshocie).

**Sesja poprawek 2026-06-21 (poza fazami, 7 zgłoszeń usera — 460 testów zielone):** (1) pole nicku/czatu
— `KeyboardInput` nie przechwytuje WSADQE, gdy fokus w polu tekstowym (`isEditingText`); (2) ekran ładowania
online czeka na modele 3D WSZYSTKICH samolotów meczu + postęp „X/Y" (teren generuje się natychmiast, .glb
sekundy → bryły zastępcze); (3) ping w HUD odświeżany co ~1 s; (4) boty „trudne" zrywają w GÓRĘ-w-bok 0,5 s
po trafieniu (`hitReactionDelayS` w JSON tylko trudny; pull MUSI mieć dominującą pionę, bo instruktor bramkuje
ciągnięcie błędem przechylenia); (5) nazwiska botów wg samolotu (PL/Spitfire, DE/Bf 109; `nextName(type)`+`refreshBotName`)
i wyrównanie listy uczestników (kolumna auto-dopasowana + przycinanie); (6) licznik amunicji 20 mm (protokół v5);
(7) kolizje na starcie meczu (zwł. FFA): sticky `player.slot` (`nextSlot++ % SPAWN_RING_SLOTS`, nigdy nie zerowany)
churnował się przy przebudowie botów (zmiana ustawień w poczekalni → `setBots` kasuje+tworzy) i po zawinięciu modulo
dwie żywe encje dostawały TEN SAM slot → spawn w identycznym punkcie → zderzenie tuż po wygaśnięciu ochrony 3 s.
Fix: `start()` przydziela odrębne, równomiernie rozłożone sloty (`assignStartSlots`, round(i·S/n)); BEZ protokołu (v5).

⏳ **Otwarte po stronie użytkownika:** smoke online (FFA bez respawnu
→ overlay obserwatora; drużynowy; v5 z wyborem samolotu + licznik 20 mm + ekran ładowania + zryw botów) +
playtest poprawek 2026-06-21 (zryw botów „trudnych", nazwiska PL/DE) + playtest balansu 1v1 Spitfire↔Bf 109 +
weryfikacja wzrokowa modelu Bf 109 (orientacja/śmigło/podwozie — fixEuler best-guess) + zaległe pomiary VPS —
pełna lista w `docs/parytet-mp-sp.md` („Otwarte sprawy"). Wdrożenie z sesji przez SSH: `deploy/WDROZENIE-NA-VPS.md`.

## Fazy 0–22 w tabeli

| #     | Temat                                                                 | Stan / uwaga |
| ----- | --------------------------------------------------------------------- | ------------ |
| 0–6   | Fundament: monorepo, fizyka lotu, świat, broń, bot AI                 | ✅ grywalny dogfight SP |
| 7     | Wczesny deploy: publiczne demo SP                                     | ✅ `https://dogfight.tatanga.eu` (port 8087, tag `demo-1`) |
| 8     | Multiplayer: protokół binarny + serwer autorytatywny                  | ✅ fizyka 60 Hz / snapshoty 30 Hz |
| 9     | Prediction + reconciliation + interpolacja                            | ✅ wspólny `stepPilotedPlane` |
| 10    | Lobby i pokoje                                                        | ✅ rejestr pokoi + reconnect (token, okno 60 s) |
| 11    | Walka sieciowa: hit detection + lag‑comp                              | ✅ kod; ⏳ user: ping ~150 ms 2‑os. + CPU 8 graczy na VPS |
| 12    | Boty na serwerze                                                      | ✅ bot = `ServerPlayer`, nieodróżnialny protokołowo |
| 13    | Pętla meczu FFA + deploy MP (kamień milowy)                           | ✅ kod + **wdrożone** `https://dogfight.tatanga.eu` (8087, Websockets ON, tag `mp-1`, live 2026-06-25); ⏳ user: smoke wss:// + `docker stats` |
| 14–18 | **Parytet MP↔SP**: wizualia → wrak → obserwator → strefa → drużyny    | ✅ → `docs/parytet-mp-sp.md` |
| P1–P5 | **Domknięcie parytetu**: FFA eliminacja, CC-BY, onboarding, buffet, sprzątanie | ✅ zacommitowane (404 testy zielone) |
| 19a   | **Drugi samolot (shared)**: Bf 109 E-3, uzbrojenie w grupach, balistyka per-pocisk, złote testy `describe.each` | ✅ 424 testy zielone (`bf109-e.json`, asymetria turn↔energy) |
| 19b   | **Drugi samolot (integracja)**: protokół v4 (bajt typu), per-player plane serwer, rejestr meshy + model 3D Bf 109, wybór w lobby, HUD typ wroga, balans 1v1 | ✅ 440 testów zielone; ⏳ user: playtest balansu + weryfikacja wzrokowa modelu + smoke v4 |
| 20    | **Teren v2 (timebox)**: złota godzina+lens flare, chmury billboardowe (krycie się), woda v2 (waternormals+odbicie nieba, bez planar), teren 2-poziomowy | ✅ 460 testów zielone; podpunkt 5 → backlog; **doszlif 2026-06-21**: tekstury v3 2K + anti-tiling (koniec „kraty"), fix migotania brzegu (`logarithmicDepthBuffer`), drzewa próbowane→odrzucone; ⏳ user: pomiar fps RTX + weryfikacja wzrokowa (patrz `docs/phases/faza-20.md`) |
| 21    | **Dźwięk i efekty (audio)**: Web Audio (Three.js listener), silniki dobrane do modeli (Merlin→Spitfire, **DB 601→Bf 109**), broń 7,7 mm vs działko 20 mm, eksplozje/trafienia (sample freesound CC0/CC-BY), świst∝IAS²+buffet+ding/UI proceduralne, master vol+mute (localStorage, menu pauzy/klawisz M) | ✅ 474 testy zielone; **wizualia (smugi kondensacyjne/szczątki/ślad 20 mm) → backlog** (nieweryfikowalne wzrokowo z sesji, fps to kryterium); ⏳ user: odsłuch/playtest miksu + brak błędów autoplay (Chrome/FF/Edge) + fps RTX (patrz `docs/phases/faza-21.md`) |
| 22    | **Modułowe uszkodzenia (5 części)**: strefy z HP + integralność (hybryda); cz.1 fundament shared, cz.2 serwer hit-detection po strefach+maszyna stanów, cz.3 **protokół v8** (u16 stref w snapshocie)+predykcja klienta+ucieczka botów, cz.4 klient: HUD sylwetki (SVG strefy+flagi) + wizualia obcych (dym narastający z silnikiem, ogień u silnika, dym z końcówki skrzydła) + moduł w komunikacie śmierci, cz.5 balans: **analityczny lock TTK** (`ttk.test.ts`) + dokumentacja (wartości zostawione — decyzja usera) | cz.1–4 ✅, cz.5 🟡 (analiza+lock+commit) **575→597 testów zielone**; cz.3 **wymaga deployu front+back RAZEM (v8)**, cz.4–5 czysto klienckie/test (czyta v8); ⏳ user: smoke v8 + playtest balansu (asymetria skrzydła na drążku) + fps RTX @8 → **potem tag `1.0`** (patrz `docs/phases/faza-22.md`) |

## Numery protokołu

**Protokół: `PROTOCOL_VERSION = 12`** (v12 = podwozie w INPUT, podwozie/na ziemi/obsługa we flagach encji, ramki bez zmian rozmiaru, 2026-12-26; v11 = MUZZLE per grupa broni + bajt strefy i kalibru w HIT, 2026-12-25; bumpnięty w f14 +1 bajt amunicji, w f19b +1 bajt typu samolotu,
w sesji poprawek 2026-06-21 +1 bajt amunicji GRUPY WTÓRNEJ = działko 20 mm Bf 109 → v5; v6 = naziemne
stanowiska ogniowe AA (nowe zdarzenia binarne EV_AA_FIRE/EV_AA_DESTROYED, cause `'flak'`); v7 = +1 bajt
PALIWA w snapshocie encji (paliwo przestało być ukrytym stanem — autorytatywne jak HP/amunicja, fix pustego
baku po auto-reconnekcie, 2026-06-26); v8 = +u16 STANU USZKODZEŃ w snapshocie encji (6 stref × 2 bity
poziomu 0..3 + bit pożaru; faza 22 cz.3 — klient predykuje uszkodzony lot z poziomów, jak paliwo po v7;
`SNAPSHOT_ENTITY_BYTES` 34→36); v9 = trzeci samolot A6M2 Zero: NOWY KOD 2 bajtu typu (układ bajtów
bez zmian, ale stary klient nie zna kodu 2 — `planeTypeFromCode` rzuciłby NetError w locie → bump daje
czysty błąd handshake; 2026-07-09); **v10 = bit WEP w bajcie flag INPUT** (fizyka v2 R2: bit1 obok
bit0=fire; **ROZMIAR ramki BEZ zmian** — bajt flag miał 7 wolnych bitów, R3 dołoży tu 2 bity klap; bump bo
semantyka się rozjeżdża: v9-klient nigdy nie ustawi WEP, a serwer v10 karze Vne/przegrzanie WEP; nowa
`KillCause 'structure'` = rozpad konstrukcji od przekroczenia Vne, dopisana na końcu KILL_CAUSES; 2026-07-11);
fazy 15–18, P1–P5 i czat poczekalni bez bumpu — addytywne JSON albo usunięcia). **Deploy front+back RAZEM**
(niespójna wersja = błąd handshake).
