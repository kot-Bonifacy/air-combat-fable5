# Grafika v3: jakość dla kart RTX z serii 5000

**Status: plan zaakceptowany 2026-12-27. W1–W17 ✅ (2026-12-29); to był ostatni etap. Czeka akceptacja zrzutów i ocena usera w locie (§10).** Jeden etap = jedna sesja od `/clear`.
Całość zmienia tylko klienta i assety: bez protokołu (zostaje v12), bez serwera, bez fizyki i botów. **Deploy samego frontu.**

Sesję zaczyna się zdaniem: „Zrealizuj etap W1 z `docs/grafika-v3-rtx.md`”. Do przeczytania na start: §1–§6 tego pliku, opis swojego etapu
i wyniki etapów, od których zależy. Historia poprzednich prac jest w [`grafika-v2-blender.md`](grafika-v2-blender.md); czytać z niej tylko
fragmenty wskazane w etapie.

---

## 1. Cel

Na nowoczesnej karcie dedykowanej gra ma wyglądać jak współczesna gra lotnicza: wyspa z prawdziwą rzeźbą, chmury, przez które się przelatuje,
światło, które świeci, i las, który wytrzymuje przelot tuż nad koronami. Karta liczy dziś klatkę w 0,3–0,5 ms z dostępnych 16,7 ms, więc
prawie cała jej moc jest niewykorzystana.

## 2. Decyzje

| #  | Temat | Decyzja |
| -- | ----- | ------- |
| D1 | Zakres | **User (2026-12-27):** wszystkie siedem propozycji: wyspa, chmury, światło i obraz końcowy, niebo, las, wybuchy, samoloty |
| D2 | Wyspa | **User:** wielkość wulkanicznej wyspy ma być mniej więcej zachowana. **Przyjęte w planie:** linia brzegu, wysokość góry i kształt do kolizji zostają dokładnie te same, a wulkaniczny charakter dają rzeźba i materiały (§5) |
| D3 | Poziom „ultra” | **User:** nowy poziom ponad „wysoką”, dla RTX 5000. Domyślna zostaje „wysoka” |
| D4 | Słabszy sprzęt | Zintegrowana karta ma działać na „niskiej” (decyzja usera z 2026-12-27). „Wysokiej” nie obniżamy z jej powodu |
| D5 | Technika | Zostajemy przy WebGL2 i `three` 0.184. Przeglądarka nie daje dostępu do sprzętowego ray tracingu ani DLSS, a przejście na WebGPU oznaczałoby przepisanie wszystkich własnych shaderów |
| D6 | Uczciwość | Poziom grafiki nie może dawać przewagi: chmury i dym zasłaniają samolot tak samo na każdym, a mgła nie chowa go wcześniej niż dziś |
| D7 | Z poprzednich projektów | Oznaczenia Bf 109 bez zmian, Zero w malowaniu z 1940 r., śnieg na szczycie zostaje, zrzuty do akceptacji poza repo |
| D8 | Skąd się patrzy | **User (2026-12-28):** gra toczy się głównie w powietrzu, na kilkuset metrach. Najważniejsze jest to, co widać z tej wysokości i z odległości walki; szczegóły widoczne tylko tuż nad ziemią są drugorzędne |
| D9 | Limity klatki | **User (2026-12-28):** limity były za surowe. Na jego monitorze 4K wystarcza 100 Hz, czyli 10 ms na klatkę |

## 3. Punkt wyjścia (zmierzony 2026-12-27, commit `12b8737`)

RTX 5070 Ti, 1920×1080, jakość wysoka, Spitfire i jeden bot. `msFale` (liczenie fal, ok. 0,26 ms) jest mierzone osobno.

| Ujęcie | Klatka | Trójkąty | Draw calle | Co widać |
| ------ | ------ | -------- | ---------- | -------- |
| `poscig` | 0,39 ms | 342 tys. | 43 | góra gładka jak z plasteliny, plaża to jednolita beżowa plama |
| `gorablisko` | 0,35 ms | 263 tys. | 24 | rozmyte granice trawa–skała–śnieg, brak wypukłości |
| `lasblisko` | 0,44 ms | 511 tys. | 44 | korony jak malowane płaty, pnie jak kije |
| `las` | 0,46 ms | 590 tys. | 44 | goła trawa między zagajnikami |
| `wchmurze` | 0,41 ms | 284 tys. | 43 | rozmyte plamy, jasna obwódka każdego kłębu pod słońce |
| `chmury` | 0,26 ms | 210 tys. | 10 | pasy na niebie, twarda krawędź beżowej mgły nad horyzontem |
| `chmurygora` | 0,38 ms | 284 tys. | 36 | szeroki, płaski pas mgły przy patrzeniu z wysoka |
| `wybuch06` | 0,44 ms | 715 tys. | 35 | ogień różowawy i półprzezroczysty |
| `zestrzelenie` | 0,39 ms | 304 tys. | 34 | odłamki to czarne ostrosłupy |

Morze (G9) i samoloty z bliska (G2) wyglądają dobrze: tych etapów nie zaczynamy od nowa.

**Skąd się to bierze w kodzie:**

- `online-main.ts` rysuje scenę wprost na ekran w 8 bitach. Nie ma bufora HDR ani żadnej obróbki obrazu.
- Teren ma siatkę 251 × 251 z oczkami 48 m i cztery tekstury samego koloru. Żłobienia z G4 istnieją tylko w wypieczonym świetle.
- Chmury to 130 płaskich kłębów z atlasu; nie rzucają cienia.
- Mgła jest liniowa (2,5–12,5 km) i ma jedną barwę we wszystkich kierunkach.
- Drzewo z bliska ma średnio ok. 680 trójkątów, a wszystkie gatunki dzielą jeden atlas (371 KB).
- Samoloty mają atlas 2K z mapą wypukłości, ale lotki, stery i klapy są częścią kadłuba i skrzydeł.

## 4. Budżety

| Poziom | Sprzęt odniesienia | Rozdzielczość | Klatka najwyżej | Pobieranie ponad dzisiejsze |
| ------ | ------------------ | ------------- | --------------- | --------------------------- |
| niska | Radeon z procesora (`--igpu`) | 1080p | 16,7 ms w `gestwina` (dziś ok. 11) | 3 MB |
| średnia | RTX 5070 Ti | 1440p | 1,5 ms | 8 MB |
| wysoka | RTX 5070 Ti | 1440p / 4K | 5 ms / 10 ms (D9; do W12 było 3 ms w 1440p) | 25 MB |
| **ultra** | RTX 5070 Ti | 1440p / 4K | **5 ms / 10 ms** | 300 MB, dociągane tylko na tym poziomie |

- Limity są przyjęte w planie; W1 je sprawdził i zostają bez zmian („Wynik W1”). „Wysoka” ma zapas, bo starsze karty RTX są kilka razy wolniejsze.
- Liczą się **najgorsze** ujęcia: `gestwina`, `wchmurze`, `wybuchy8`, `osiemlot` (z `--bots 7`), a nie średnia.
- **Pamięć karty na „ultra” najwyżej 10 GB** (decyzja usera 2026-12-27: „10–12 GB”; dolna granica, żeby na karcie z 12 GB zostało miejsce dla systemu
  i przeglądarki). To sufit, nie cel. Karty z 8 GB mogą się na „ultra” nie zmieścić, dla nich jest „wysoka”.
- Tekstura 4096² bez kompresji zajmuje z mipmapami ok. 85 MB, 8192² ok. 340 MB, więc „ultra” może mieć 4K wszędzie **bez kompresji KTX2**. Kompresja
  (BC7, ok. 4 razy mniej) jest opcjonalna; kodera nie ma na tym komputerze. **Pobieranie na „ultra” najwyżej 300 MB**
  (decyzja usera 2026-12-27, było 60): plików WebP to z grubsza 5–10 GB tekstur na karcie. Limity plików w W9 i W12 (8 MB) dotyczą wersji dla
  wszystkich poziomów; osobne pliki „ultra” liczą się do tych 300 MB.

Podział kosztu „ultra” w 4K (szacunek, do sprawdzenia w etapach): chmury 3 ms, teren i trawa 2 ms, las 1,5 ms, obróbka obrazu 1,5 ms, reszta 2 ms.

### 4.1 Co jest na którym poziomie

| | niska | średnia | wysoka | ultra |
| -- | -- | -- | -- | -- |
| Bufor obrazu | 32 bity na piksel | HDR 16 bit | HDR 16 bit | HDR 16 bit |
| Niebo i nowa mgła | tak | tak | tak | tak |
| Poświata, korekcja barw | tylko barwy | tak | tak | tak |
| Cienie w zakamarkach, promienie słońca | — | — | tak | pełna jakość |
| Rozmycie ruchu | — | — | — | tak, z wyłącznikiem |
| Siatka terenu | 48 m | 48 m | 24 m | 12 m |
| Wypukłości terenu | mapa wyspy | mapa wyspy | mapa i tekstury z bliska | jak wysoka, 4K |
| Chmury | obrazki (jak dziś) | obrazki | wolumetryczne, oszczędne | wolumetryczne, pełne |
| Cienie chmur | tak | tak | tak | tak |
| Drzewa | 5 tys. | 12 tys. | 25 tys. | 50 tys. |
| Trawa, krzewy, głazy | — | głazy | tak | gęsto i dalej |
| Ruchome stery | tak | tak | tak | tak |
| Tekstury samolotów | 2K | 2K | 2K | 4K |
| Wyspa, morze i chmury odbite w samolotach | niebo | niebo i chmury | tak | ostrzejsze |

## 5. Zasady wspólne

1. **Kształt do kolizji jest nietykalny.** Nie zmieniać `packages/shared/src/world/terrain.ts`. Dzięki temu boty, lotnisko, powtórki
   (`REPLAY_VERSION`) i pomiary zostają ważne.
2. **Rysowany teren może odbiegać od obecnych trójkątów o −2 do +6 m**, a w strefach zerowych o 0: lotnisko, port, latarnia, stanowiska AA,
   stanowisko menu i wszystko poniżej 15 m n.p.m. (wyjątek: wydmy do 0,3 m poza lotniskiem). Limit w dół jest ciasny, bo inaczej gracz rozbiłby się
   o niewidzialny grunt.
3. **`drawnTerrainHeightM` (`wreck-pose.ts`) to jedyne źródło wysokości rysowanego gruntu.** Korzystają z niej wraki, cienie, kurz, stanowiska i menu.
4. **`SUN_DIR` się nie zmienia.** Zależą od niego wypieki wyspy, stanowiska menu i obiektów na ziemi.
5. **Chmury:** `placeClouds`, `driftClouds` i `cloudCover` bez zmian (pilnuje `clouds.test.ts`).
6. **Pipeline z §5 `grafika-v2-blender.md` obowiązuje**: każdy plik odtwarzalny jednym poleceniem ze skryptu w `tools/blender/`, źródła w `assets-src/`,
   nowy numer w nazwie przy każdej zmianie pliku, wpis w `assets/LICENSES.md` w tym samym commicie, a assety CC-BY także w `menu/credits.ts`.
7. **Drogie rzeczy włącza preset** (`graphics-quality.ts`). Assety „ultra” pobierają się dopiero po wybraniu tego poziomu, a zmiana poziomu działa bez przeładowania strony.
8. **Oba tryby głębi:** odwrócony i logarytmiczny (`--query "depth=log"`). Efekt czytający głębię musi działać w obu albo wyłączyć się w logarytmicznym.
9. **Oceniać z wysokości walki (D8).** Każdy etap ma ujęcia z kilkuset metrów nad ziemią i od samolotu (`walka*`, `poscig`, `z300`) i to one decydują, na co idzie czas pracy i karty. Ujęcia z ziemi służą do szukania błędów.
10. **Wróg ma być widoczny.** Każdy etap światła, chmur i mgły porównuje `z300`, `z300las` i `z200` z poprzednim stanem.

**Koniec każdego etapu:** zrzuty przed i po, pomiar §4 dla wszystkich poziomów, `typecheck`, testy, `lint` i `build` zielone, wynik wpisany pod etapem,
status u góry i w `CLAUDE.md`, plik w `memory/`, commit. Zrzuty akceptuje user.

## 6. Etapy

| Etap | Temat | Blender | Zależy od | Status |
| ---- | ----- | ------- | --------- | ------ |
| **Światło** | | | | |
| W1 | Obraz w HDR, poziom „ultra”, pomiary | — | — | ✅ |
| W2 | Niebo i powietrze | — | W1 | ✅ |
| W3 | Obróbka obrazu | — | W1, W2 | ✅ |
| **Wyspa** | | | | |
| W4 | Rzeźba i mapy wyspy | ✔ | — | ✅ |
| W5 | Teren w grze | — | W1, W4 | ✅ |
| W6 | Plaża i brzeg | ✔ | W5 | ✅ |
| **Chmury** | | | | |
| W7 | Chmury wolumetryczne | ✔ | W1, W2 | ✅ |
| W8 | Cienie chmur i dopracowanie | — | W5, W7 | ✅ |
| **Las** | | | | |
| W9 | Nowe drzewa, krzewy i głazy | ✔ | — | ✅ |
| W10 | Las w grze | — | W5, W9 | ✅ |
| W11 | Trawa i podszyt | ✔ | W5, W10 | ✅ |
| **Efekty** | | | | |
| W12 | Ogień, dym i odłamki | ✔ | W1 | ✅ |
| W13 | Efekty w grze | — | W3, W12 | ✅ |
| **Samoloty** | | | | |
| W14 | Ruchome stery i Spitfire | ✔ | — | ✅ |
| W15 | Bf 109 | ✔ | W14 | ✅ |
| W16 | Zero | ✔ | W14 | ✅ |
| W17 | Odbicia, strojenie i domknięcie | — | wszystkie | ✅ |

Kolejność polecana: **W1 → W17 po kolei.** Po W1 grupy Światło, Las i Samoloty można zamieniać miejscami w granicach kolumny „Zależy od”.
Grę da się wdrożyć po każdym etapie oprócz W4, W9 i W12 (same pliki, jeszcze nieużywane).

---

### W1 — Obraz w HDR, poziom „ultra”, pomiary

**Cel:** scena rysuje się do bufora HDR, a na ekran trafia dopiero wynik. Obraz ma wyglądać prawie jak dziś; to fundament dla reszty.

Przeczytać: `online-main.ts` (tworzenie renderera i koniec pętli), `tone-mapping.ts`, `effect-sprites.ts`, `graphics-quality.ts`, `depth-sort.ts`,
„Wynik G0” w `grafika-v2-blender.md`.

1. Nowy `render-pipeline.ts` z jedną funkcją rysującą klatkę, używaną przez grę, menu, powtórki i `gfx-shots`. Najpierw sprawdzić wbudowany `WebGLOutput`
   z `three`; własny bufor, jeśli tamten nie daje głębi 32-bitowej i jej odczytu.
2. Bufor: 16 bitów na kanał z MSAA 4×, a na „niskiej” `R11F_G11F_B10F` (tyle samo pamięci co dziś).
3. Tone mapping, sRGB i drobny szum przeciw pasom na niebie w ostatnim przebiegu.
4. Barwy „ekranowe” przeliczyć na liniowe: dym i wybuchy, `gun-flash.ts`, `bullet-tracers.ts`, `ground-shadow.ts`, barwa mgły (dziś liczona po tone mappingu).
5. Własna flara słońca zamiast `Lensflare`, zasłaniana według głębi.
6. Poziom „ultra”: `GRAPHICS_QUALITIES`, preset, napisy PL i EN w `i18n.ts`, `menu-ui.ts`.
7. `gfx-shots`: `--quality ultra`, pomiar przez nową funkcję klatki, osobny czas obróbki obrazu, zużycie pamięci tekstur.

**Odbiór:** zrzuty różnią się od dzisiejszych tylko brakiem pasów na niebie i drobnymi zmianami dymu; `gestwina` na „niskiej” ≤ 16,7 ms na Radeonie;
zmiana rozmiaru okna, poziomu i utrata kontekstu działają; brzeg wyspy nie migocze (`--brzeg`).

**Pułapki:**
- **Głębia w buforze ma domyślnie 24 bity**, a odwrócona głębia potrzebuje 32-bitowej zmiennoprzecinkowej (`DepthTexture` z `FloatType`).
- `Lensflare` kopiuje fragment ekranu do zwykłej tekstury 8-bitowej, więc nie nadaje się do bufora HDR z MSAA.
- `three` wyłącza tone mapping i sRGB przy rysowaniu do bufora. `compileAsync` w `menu-scene.ts` wywołany bez ustawionego bufora skompiluje złą wersję
  shaderów i pierwsza klatka się przytnie.
- Przezroczystość miesza się teraz w świetle liniowym: dym, chmury i szyby mogą zjaśnieć i wymagają strojenia na zrzutach.
- `measureHorizon` i liczniki w `gfx-shots` czytają wprost z ekranu; po zmianie muszą czytać wynik końcowy i sumować wszystkie przebiegi.

#### Wynik W1 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Obraz jak dotąd | ✅ średnia barwa ujęć bez efektów różni się najwyżej o 1/255, w dalekim morzu, przy chmurach i w zbliżeniu z menu o 1–3; linia horyzontu identyczna |
| Bez pasów na niebie | ✅ największy skok barwy między rzędami pikseli 0,17/255 („wysoka”) i 0,21/255 („niska”); w 8 bitach skok to cały 1/255 |
| `gestwina` na „niskiej”, Radeon z procesora | ✅ 12,1 ms (było 10,7; limit 16,7) |
| Zmiana poziomu, rozmiaru okna i utrata kontekstu | ✅ w przeglądarce, na „wysokiej” i „niskiej” |
| Brzeg nie migocze (`--brzeg`) | ✅ 0 px na klatkę w obu trybach głębi (było 1–6) |
| Widoczność wroga (`z300`, `z300las`, `z200`) | ✅ bez zmian |
| Drobne linie na samolocie (`--linie`, 16–300 m) | ✅ 5,5 / 33 / 61 / 109 ‰ (było 6,3 / 37 / 69 / 104) |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów; „przed” to commit `12b8737`:

| Ujęcie | Radeon 1080p, niska: przed → po | RTX 1440p, średnia: przed → po | RTX 1440p, wysoka: przed → po | RTX 1440p, ultra | RTX 4K, ultra |
| ------ | ------------------------------- | ------------------------------ | ----------------------------- | ---------------- | ------------- |
| `poscig` | 7,1 → 8,5 | 0,49 → 0,65 | 0,51 → 0,65 | 0,69 | 1,16 |
| `gestwina` | 10,7 → 12,1 | 0,74 → 1,01 | 0,77 → 1,03 | 1,05 | 1,88 |
| `wchmurze` | 8,0 → 8,6 | 0,54 → 0,70 | 0,55 → 0,71 | 0,74 | 1,28 |
| `wybuchy8` | 7,3 → 9,6 | 0,51 → 0,71 | 0,51 → 0,70 | 0,74 | 1,25 |
| `menu` | 13,0 → 14,2 | — | — | — | — |

Sama obróbka obrazu to 0,05 ms na RTX w 1440p, 0,1 ms w 4K i 0,75–0,85 ms na Radeonie; resztę różnicy daje większy bufor. Pamięć karty bez siatek (szacunek
z formatów, 8 samolotów): „wysoka” 0,85 GB w 1440p, „ultra” 0,94 GB w 1440p i 1,2 GB w 4K, więc do limitu 10 GB (§4) zostaje prawie 9 GB.

Co powstało: `render-pipeline.ts` (jedyna droga klatki na ekran), `sun-flare.ts`, `tone-mapping.ts` (przeliczenia barw), poziom „ultra” (na razie różni się od
„wysokiej” tylko ostrzejszym cieniem samolotu) i `gfx-shots` z `--quality ultra`, `msObrobka` i `pamiecMB` oraz ujęciami `podslonce` i `celslonce`.

Decyzje i pułapki:
- **Wbudowany `WebGLOutput` odpadł:** ma 24-bitową głębię i nie wygładza krawędzi. Własny bufor ma głębię `FloatType`, a `depthTexture` po klatce da się czytać (W3, W7, W13).
- **Klatkę rysować tylko przez `pipeline.render`, a shadery kompilować przez `pipeline.compileAsync`.** Własne shadery oddają światło liniowe i nie dołączają już
  `tonemapping_fragment` ani `colorspace_fragment`.
- **Krycie trzeba przeliczać, nie tylko barwę.** Ta sama alfa w świetle liniowym daje rzadszy ciemny dym i słabsze cienie. Własne shadery używają `screenOver` albo
  `linearCover`, a materiały `three` `setCoverLikeScreen` (śmigło, para, nakładki na grunt). `Material.clone()` gubi tę zmianę, więc wołać na kopii.
- **Mgła miesza barwy ekranowe, nie światło** (`installFog` podmienia fragmenty `fog_*` dla wszystkich materiałów). Zwykła mgła w świetle liniowym chowałaby ciemny samolot
  wcześniej niż dziś (D6), a dalekie morze robiło się czerwonawe. W2 podmienia jedną funkcję `inFog`.
- **Prześwietlony ogień różowieje** w tone mappingu Neutral, dlatego pożar silnika ma żółtsze barwy w `smoke.ts`. Właściwe barwy ognia robi W13.
- **Bufor „niskiej” ma tylko 5 bitów mantysy w niebieskim i ucina końcówki**, więc kopuła nieba dodaje szum przed zapisem (`COMPACT_BUFFER`). Nowe niebo z W2 musi to zachować.
- **Po utracie kontekstu mapa otoczenia przepada**, bo powstaje na karcie. Gra liczy ją od nowa; to samo dotyczy każdej przyszłej tekstury liczonej raz (atmosfera w W2).
- Odblaski słońca mają rozmiar względem wysokości ekranu. Wcześniej był w pikselach, więc w 1440p i 4K tarcza będzie większa niż dotąd, taka jak w 1080p.
- Czas `msBezEfektow` i pozostałych składników zawiera teraz także obróbkę obrazu.

### W2 — Niebo i powietrze

**Cel:** głębszy błękit, ciepło przy słońcu i dal, która niebieszczeje, zamiast beżowego pasa.

Przeczytać: `sky-shader.ts`, `world.ts` (niebo i mapa otoczenia), `water.ts` (odbicie nieba), „Wynik G9”.

1. Fizyczny model atmosfery (rozpraszanie Rayleigha i Mie) liczony raz do małych tekstur. `skyAt()` zostaje jedyną funkcją nieba: używają jej kopuła, woda i mapa otoczenia.
2. Mgła zależna od odległości, wysokości i kierunku do słońca, jedna funkcja dla wszystkich materiałów: teren, woda, las, chmury, efekty oraz materiały `three`
   (podmiana fragmentów `fog_*`).
3. Barwy słońca i nieba dla terenu, lasu i chmur z tego samego modelu, zamiast osobnych stałych.
4. Mapa otoczenia dla gry i dla menu od nowa.

**Odbiór:** horyzont bez twardej krawędzi z 10 m, 500 m i 3000 m (`horyzont`, `wodadaleko`, `chmurygora`); samolot z 300 m i 2 km ma kontrast nie gorszy niż dziś;
barwy malowania samolotów rozpoznawalne; koszt ≤ 0,3 ms na „ultra” w 4K i bez wzrostu ponad szum pomiaru na „niskiej”.

**Pułapki:** `SUN_DIR` zostaje. Barwę wody stroi `BODY_COLOR`, bo tone mapping odejmuje najsłabszą składową („Wynik G9”). Stanowisko menu ma cienie wypieczone w barwach dzisiejszego
światła (`apron.py`): sprawdzić zrzut `menu` i w razie różnicy puścić skrypt od nowa.

#### Wynik W2 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Horyzont bez twardej krawędzi | ✅ z 500 m i 3000 m niebo i morze przy linii różnią się najwyżej o 10/255; z 10 m linię rozmywa pas kilku pikseli zamiast kreski |
| Samolot z 200 i 300 m | ✅ różnica barwy względem tła większa we wszystkich ujęciach: `z300` Spitfire 39 → 53, Bf 109 69 → 86, Zero 58 → 76; `z300las` 20 → 23, 42 → 50, 32 → 38 |
| Samolot z 2 km | 🟡 na tle morza i wyspy lepiej (53 → 62, 83 → 87 dla Spitfire'a), na tle nieba różnica barwy ta sama z dokładnością do 2 %. **Sama jasność** na niebie ze słońcem za plecami różni się o 17–19 % mniej niż dotąd (`z2000tyl`), bo niebo jest niebieskie, a nie jasnobeżowe |
| Barwy malowania | ✅ rozpoznawalne, światło na samolotach prawie to samo |
| Koszt „ultra” w 4K ≤ 0,3 ms | ✅ −0,02 do +0,07 ms w ostatnim pomiarze; w poprzednim, z tymi samymi shaderami, do +0,29 |
| „Niska” na Radeonie bez wzrostu | ✅ `gestwina` 11,8 → 11,6 ms, `menu` 14,6 → 12,5; samo morze z 3000 m 8,2 → 8,6 |
| Tryb logarytmiczny, utrata kontekstu, `--brzeg`, pasy na niebie | ✅ działa w obu trybach; po utracie kontekstu niebo i odbicia wracają (sprawdzone na „niskiej” i „wysokiej”); 0 px migotania; bez pasów |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów („przed” to stan po W1, zmierzony w tej samej sesji; dla „średniej” z tabeli W1):

| Ujęcie | Radeon 1080p, niska | RTX 1440p, średnia | RTX 1440p, wysoka | RTX 4K, ultra |
| ------ | ------------------- | ------------------ | ----------------- | ------------- |
| `poscig` | 9,3 → 8,5 | 0,65 → 0,66 | 0,66 → 0,69 | 1,21 → 1,19 |
| `gestwina` | 11,8 → 11,6 | 1,01 → 1,02 | 1,05 → 1,06 | 1,88 → 1,90 |
| `wchmurze` | 9,1 → 8,8 | 0,70 → 0,74 | 0,72 → 0,76 | 1,30 → 1,35 |
| `wybuchy8` | 10,1 → 9,4 | 0,71 → 0,74 | 0,71 → 0,74 | 1,28 → 1,27 |
| `wodadaleko` | 8,2 → 8,6 | — → 0,66 | 0,61 → 0,66 | 1,14 → 1,21 |

Co powstało: `atmosphere.ts` (model powietrza, czysta logika z testami), `skyAt` z tekstury 96 × 64 i nowa mgła w `sky-shader.ts`, a w `gfx-shots` ujęcia `horyzont10`, `horyzont3000`,
`horyzontslonce`, `dal`, `z2000*` i pomiar `kontrast` (samolot na tle, z nim i bez niego).

Decyzje i pułapki:
- **Niebo liczy procesor, nie karta** (ok. 60 ms przy starcie): słońce stoi, więc wystarcza raz, wynik da się testować, a zwykła tekstura sama wraca po utracie kontekstu.
- **Barwa mgły to `skyAt` w kierunku punktu**, więc daleki obiekt znika dokładnie w niebie za sobą. Mgła liczy się w wierzchołkach (`fog_vertex`), w pikselu zostaje samo mieszanie `inFog`.
- **Niebieszczenie dali robi osobny zasięg mgły dla R, G i B** (`FOG_CHANNELS`). Zasięg rośnie z wysokością, bo w górze powietrze jest czystsze. Test pilnuje, żeby mgła nie chowała wroga wcześniej niż dawna.
- **Morze sięga teraz 62 km** (było 29), kopuła 55 km, a kamera 66 km (`CAMERA_FAR_M`). To zwęziło pas mgły widziany z wysoka; mgła musi być pełna przed 55 km, czego pilnuje test.
- **`scene.fog` jest tylko włącznikiem.** Własny materiał z `fog: true` musi mieć `...fogUniforms()`; materiały `three` dostają teksturę nieba przez `ShaderLib` w `installFog`.
- `SKY_GLSL` jest też we fragmencie mgły, więc jego nazw (`SKY_SUN`, `skyMap`, `skyAt`) nie wolno powtarzać we własnych shaderach. Chmury miały własne `sunDir` i zniknęły bez żadnego wyjątku, tylko z błędem w konsoli.
- **Z modelu jest barwa światła, a siłę stroi gra** (`tinted`), bo pod nią dobrano tekstury i wypieki. Niebo jest rozjaśnione 3,3 raza (`SKY_GAIN`); ciemniejsze pogarszało kontrast samolotu z 2 km.
- Samo niebo dawałoby granatowe cienie, więc 60 % światła rozproszonego to słońce odbite od chmur i zboczy (`AMBIENT_SKY_SHARE`). Wyszło prawie to samo co dawne stałe, dlatego
  **stanowiska menu nie trzeba było wypiekać od nowa**.

### W3 — Obróbka obrazu

**Cel:** ogień, słońce i smugacze świecą, a scena ma głębię.

1. Poświata (bloom) tylko z tego, co jaśniejsze od białej kartki w słońcu: tarcza słońca, ogień, smugacze, blask na wodzie.
2. Cienie w zakamarkach (ambient occlusion) w połowie rozdzielczości, z zasięgiem dobranym do samolotów, hangarów i drzew.
3. Promienie słońca zza góry, a po W8 także zza chmur.
4. Korekcja barw: krzywa kontrastu i lekkie ocieplenie świateł. Stała ekspozycja, bez automatycznej, która ściemniałaby obraz w pościgu pod słońce.
5. Rozmycie ruchu z obrotu kamery, tylko na „ultra”, słabe, z wyłącznikiem w ustawieniach.

**Odbiór:** user akceptuje zrzuty; cel na tle słońca czytelny jak dziś; koszt ≤ 1,5 ms na „ultra” w 4K.

**Pułapki:** rozmycie nie może obejmować samolotów, celownika ani działać przy lunecie (PPM). Szarzenie i czerwienienie obrazu przy przeciążeniu (`greyout-overlay.ts`) sprawdzić po zmianie.
Dym i szyby nie zapisują głębi, więc cienie w zakamarkach nie mogą się na nich rysować.

#### Wynik W3 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Koszt ≤ 1,5 ms na „ultra” w 4K | ✅ cała obróbka obrazu 0,39–0,86 ms (najdrożej w lesie pod słońce); klatka dłuższa o 0,15–0,3 ms |
| Cel na tle słońca czytelny jak dziś | ✅ różnica barwy względem tła z 300 m większa o 7–10 % u każdego samolotu (`celslonce300`), z 80 m też większa, a przy samolocie zasłaniającym słońce bez zmian (`podslonce`, od −1 do +2 %) |
| Wróg widoczny (§5 pkt 9) | ✅ `z300` i `z200cale` różnica większa o 5–12 %, `z300las` o 1–7 %. Z 2 km na tle morza +10–12 %, na tle nieba bez zmian (od −2 do +4 %), 🟡 na tle wyspy 3–4 % mniejsza |
| „Niska” na Radeonie ≤ 16,7 ms | ✅ `gestwina` 12,3 ms, `menu` 12,2 |
| Szarzenie obrazu | ✅ sprawdzone w ciasnym wyrwaniu. Czerwienienia skrypt nie wywołał, ale to ta sama nakładka nad obrazem |
| Oba tryby głębi, zmiana poziomu i rozmiaru okna, utrata kontekstu | ✅ na „ultra” |
| Migotanie | ✅ linie na samolocie 3 / 27 / 41 / 44 ‰ z 16–300 m (po W1 5,5 / 33 / 61 / 109); brzeg 0–2 px na klatkę |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów („przed” to stan po W2, zmierzony w tej samej sesji):

| Ujęcie | Radeon 1080p, niska | RTX 1440p, średnia | RTX 1440p, wysoka | RTX 1440p, ultra | RTX 4K, ultra |
| ------ | ------------------- | ------------------ | ----------------- | ---------------- | ------------- |
| `poscig` | 8,6 → 8,9 | 0,68 → 0,76 | 0,69 → 0,80 | 0,73 → 0,85 | 1,19 → 1,44 |
| `gestwina` | 11,7 → 12,3 | 1,04 → 1,10 | 1,06 → 1,20 | 1,06 → 1,26 | 2,06 → 2,36 |
| `wchmurze` | 8,8 → 9,4 | 0,75 → 0,82 | 0,75 → 0,89 | 0,76 → 0,91 | 1,49 → 1,65 |
| `wybuchy8` | 9,4 → 10,1 | 0,71 → 0,80 | 0,71 → 0,82 | 0,75 → 0,92 | 1,41 → 1,56 |
| `beczka` (z rozmyciem ruchu) | — | — | — | 0,98 | 1,61 |

Pamięć karty wzrosła najwyżej o 67 MB („ultra” w 4K: 1,27 GB z limitu 10).

Co powstało: `bloom.ts`, `ambient-occlusion.ts`, `sun-rays.ts`, `motion-blur.ts`, krzywa barw w `tone-mapping.ts` i wspólne `full-screen-pass.ts`, `scene-depth.ts`, `frame-alpha.ts`; w ustawieniach
wiersz „Rozmycie ruchu” (tylko na „ultra”). W `gfx-shots` ujęcia `promienie*`, `beczka`, `zakret` i `celslonce300`.

Decyzje i pułapki:
- **Czwarta składowa bufora HDR mówi, ile powierzchni z bufora głębi widać** (`frame-alpha.ts`): 1 = całą, 0 = nic, a samolot ma tę wartość razy 100. Stąd wiadomo, gdzie nie rysować cieni (dym, szyby, chmury) i czego
  nie rozmywać. **Nowy materiał przezroczysty musi przejść przez `hideBehind`** (`setCoverLikeScreen` robi to samo), **a nieprzezroczysty materiał samolotu przez `markPlane`** (W14–W16; `clone()` gubi oznaczenie).
  Własny shader nieprzezroczysty zapisuje alfę 1. Nakładki na grunt `hideBehind` nie potrzebują.
- **Każdy efekt dodający światło trzeba gasić tą składową.** Promienie bez tego rysowały zarys góry na chmurze, która ją zasłania (przewaga na „wysokiej”, D6).
- **Promienie zza chmur już działają**, bo chmury zmniejszają tę samą składową. W W8 zostaje sprawdzić je z chmurami wolumetrycznymi, które muszą ją zapisywać. Przy okazji słońce przestało świecić przez chmury.
- **Cienie w zakamarkach na samolocie gasną między 60 a 180 m.** Bez tego Spitfire w cieniu był na tle lasu z 300 m o 7 % mniej widoczny.
- Samolot nie rzuca smugi cienia w powietrzu i nie blednie od promieni, bo na tle słońca ma być czytelny.
- **Cień samolotu na gruncie jest przysunięty do kamery**, więc zakamarki rysowały mu ciemną obwódkę; pomija je `LIFT`, który musi być większy od `PULL` w `ground-shadow.ts`.
- **Ogień jaśniejszy od bieli różowiał**, więc tone mapping przesuwa rozżarzone barwy ku żółci. Dotyczy to też poziomu „niska”. Właściwe barwy ognia robi W13.
- Próg poświaty to `PAPER_WHITE` z `world.ts` (biała kartka w słońcu). Po zmianie siły słońca przesunie się sam.
- Rozmycie ruchu ma stały czas migawki (1/130 s), więc nie zależy od liczby klatek na sekundę. Wyłącza się przy lunecie, w menu i przy skoku kamery.

### W4 — Rzeźba i mapy wyspy (Blender)

**Cel:** komplet danych, z których W5 zrobi wulkaniczną górę: żleby, granie, piargi, stare potoki lawy. Wielkość wyspy bez zmian (D2).

Przeczytać: `island_light.py`, `terrain_textures.py`, `tools/export-island.ts`, `scripts/island-light.test.ts`, „Wynik G4”.

1. Nowy skrypt `island_relief.py`: gładka powierzchnia przez węzły gry, erozja wodna i osypywanie, bazaltowe żebra i języki lawy, czerwonawy żużel pod szczytem.
2. Pliki na obszar ±4 320 m: różnica wysokości względem rysowanych trójkątów 48 m (przycięta do §5 pkt 2), mapa wypukłości (4096², czyli 2,1 m na piksel; 8192² dla „ultra”)
   i maski materiałów: lita skała, piarg, żużel i lawa, wilgoć w żlebach.
3. `island-light-v2`: światło wypieczone z tej samej rzeźby, żeby cienie zgadzały się z kształtem. Zastępuje dzisiejsze `gullies()`.
4. Tekstury z bliska dla każdego materiału: kolor, wypukłość, szorstkość i wysokość (bazalt, piarg, żużel, trawa, ziemia, piasek suchy i mokry, śnieg). Źródła CC0, np. Poly Haven.
5. Kompresja KTX2 tylko wtedy, gdy zabraknie pamięci na „wysokiej” (§4); instalację kodera uzgodnić z userem.
6. Testy: skrót terenu i słońca jak w G4 oraz limity z §5 pkt 2 sprawdzane na gotowym pliku.

**Odbiór:** podgląd z Blendera pokazuje górę wulkaniczną o tej samej sylwetce i linii brzegu; user akceptuje podgląd, zanim zacznie się W5; limity potwierdza test.

**Pułapki:** strefy zerowe obejmują też sąsiednie oczka siatki, inaczej lotnisko i stanowiska zawisną albo utoną. Żłobienia głębsze niż limit zostają tylko w mapie wypukłości.

#### Wynik W4 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Wulkaniczna góra o tej samej sylwetce i linii brzegu | ✅ szczyt 1144,5 → 1149,5 m; poniżej 15 m n.p.m. grunt nie zmienia się wcale (test na siatkach 48, 24 i 12 m) |
| Różnica wysokości −2 do +6 m | ✅ test na gotowym pliku, także względem kolizji (z wyjątkiem opisanym niżej) |
| Strefy zerowe | ✅ dokładnie 0 pod wszystkimi obiektami, lądowiskiem, stanowiskami AA i menu, razem z sąsiednimi oczkami siatki |
| Światło zgodne z rzeźbą | ✅ 99,4 % zgodności cieni z niezależnym renderem |
| Przeglądarka czyta pliki tak jak Blender | ✅ Chrome przez WebGL: szarość i alfa co do bitu, przy barwach średnio 1–4/255 (inne odtwarzanie barw o połowie rozdzielczości); 8192² dekoduje się w 0,4 s |
| Powtarzalność | ✅ drugi przebieg generatora daje ten sam plik wysokości |
| Akceptacja podglądu | user zlecił W5, zrzuty z gry ocenia przy W5 |

Pobieranie nowych plików: niska 2,5 MB, średnia 7,6, wysoka 14,6, ultra 45 MB. Od „niskiej” i „średniej” odejdzie 3 MB dzisiejszych tekstur, które zastąpią.
Kompresja KTX2 nie była potrzebna. Gra jeszcze z tych plików nie korzysta, więc nie ma czego wdrażać ani mierzyć.

| Plik w `assets/textures/` | Zawartość |
| ---- | --------- |
| `terrain/island-height-v1.bin` | różnica wysokości co 12 m, 721 × 721 bajtów skompresowanych (`DecompressionStream('deflate')`); przeliczenie i rozmiary w `island-relief.ts` |
| `terrain/island-normal-2k/4k/8k` (od W6 `-v2`) | normalna świata: szarość = x, alfa = z, y z pierwiastka |
| `terrain/island-masks` (od W6 `-v2`) | R skała, G piarg (poniżej 60 m n.p.m. rośliny na piasku), B lawa i żużel, alfa wilgoć w żlebach. B razem z R to zakrzepła lawa, samo B to czerwony żużel |
| `terrain/island-light` (od W6 `-v3`) | szarość = ile słońca widać, alfa = odsłonięcie nieba |
| `ground/<materiał>-color-1k/2k/4k-v1.avif` | barwa ośmiu materiałów, wszystkie w tych samych rozmiarach (jedna tablica tekstur) |
| `ground/<materiał>-detail-2k/4k-v1.avif` | RG normalna (Y w górę obrazu), B szorstkość, alfa wysokość |
| `ground/ground.json` | bok kafla w metrach i średnia barwa |

Jak powstają (wszystko Blenderem 5.3 w tle, `--background --python-exit-code 1 --python …`):
- `tools/blender/island_relief.py`, ok. 1 min. Kształt liczy `tools/island-relief.ts` (erozja z podziałem wody, osypywanie, żebra, lawa, drobna rzeźba co 1 m).
- `tools/blender/ground_textures.py`, ok. 45 s; oryginały 4K z Poly Haven pobiera sam i trzyma poza repo.
- `tools/blender/island_preview.py -- --out <katalog>`: podgląd z gotowych plików w kadrach z `gfx-shots`, bez drzew. Jego shader to wzór mieszania materiałów dla W5.

Dla W5:
- **`island-light-v2` nie zawiera cieniowania normalną, inaczej niż v1.** Światło słońca = szarość × max(0, normalna z mapy · `SUN_DIR`). Dzięki temu wypukłości i cień nie liczą się podwójnie.
- **Dzisiejsze trójkąty odbiegają od kolizji (`heightAt`) nawet o 10,7 m**, bo siatka dzieli oczko po przekątnej, a kolizja liczy je dwuliniowo. Gracz mógł się rozbić ponad 2 m nad rysowanym gruntem
  na 2,9 % lądu; z nową różnicą wysokości na 0,02 %. W kilkudziesięciu punktach błąd przekracza 8 m i limit −2..+6 go nie domyka (zostaje najwyżej 4 m w dół i 8,7 w górę). Działa to dopiero na siatce 12 lub 24 m.
- Grunt jest średnio 1,7 m wyższy niż dziś, więc drzewa i wraki muszą iść za `drawnTerrainHeightM` (punkt 4 etapu).
- Po przejściu na nowe pliki usunąć `island-light-v1.webp`, `island-light.json`, cztery stare tekstury i `terrain_textures.py`. Światła v1 nie da się już policzyć: `island_light.py` zastąpił `island_relief.py`.

Decyzje i pułapki:
- **AVIF z Blendera trzyma barwę w połowie rozdzielczości, ale szarość i alfę w pełnej.** Dane, w których liczy się każdy piksel (normalne wyspy, światło), idą więc parami szarość + alfa.
- **Spływ po siatce zostawia proste krawędzie co 45°.** Zaciera je pofalowanie gotowej rzeźby, a nie rozmycie, które zabierało ostrość graniom.
- **Skany Poly Haven bywają przechylone** (żużel i piarg o ok. 10°): bez wyprostowania cały stok świeciłby pod złym kątem.
- Maski lekko się rozjeżdżają przy kompresji (błąd do 5/255), co przy mieszaniu materiałów nie ma znaczenia.
- Po zmianie terenu, `SUN_DIR` albo obiektów na ziemi puścić `island_relief.py` (terenu i słońca pilnuje skrót, obiektów test stref zerowych) i podbić numery w nazwach plików.

### W5 — Teren w grze

**Cel:** wyspa wygląda dobrze od 3000 m do przelotu na 20 m.

Przeczytać: `world.ts` (siatka i shader terenu), `wreck-pose.ts`, `forest-layout.ts`, `emplacement-mesh.ts`, „Wynik G1” i „Wynik G6”.

1. Siatka terenu w kaflach z pomijaniem niewidocznych: 48, 24 albo 12 m według poziomu. Podstawą jest ten sam podział na trójkąty co dziś, do którego dochodzi różnica z W4.
2. Shader: mapa wypukłości wyspy, tekstury z bliska z wypukłością i szorstkością, granice materiałów mieszane według wysokości tekstury, maski z W4 zamiast samych progów wysokości.
3. Ukrycie powtórzeń wzoru przez losowe przesunięcia kafli zamiast drugiej skali tekstury.
4. `drawnTerrainHeightM` liczy z tej samej siatki co rysunek. Drzewa, które dziś stoją według `heightAt`, przechodzą na nią. Po zmianie poziomu w meczu wszystko staje na nowo.
5. Połysk mokrej skały i śniegu pod słońce.

**Odbiór:** `gorablisko`, `dolina`, `wyspa`, `poscig` zaakceptowane; brak szpar między kaflami i migotania; koła, wraki, stanowiska i drzewa stoją na gruncie na każdym poziomie;
≤ 2 ms na „ultra” w 4K; „niska” nie wolniejsza niż po W1 ponad szum pomiaru.

**Pułapki:** pliki lotniska i portu (`ground.py`, `apron.py`) mają krawędzie dopasowane do trójkątów 48 m, więc w strefach zerowych drobniejsza siatka musi leżeć dokładnie na nich.
Linia brzegu (`shore-map.ts`) liczy się z obecnych trójkątów i ma taka zostać.

#### Wynik W5 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Brak szpar między kaflami | ✅ test: każda krawędź trójkąta nad wodą ma sąsiada, na siatce 48, 24 i 12 m |
| Brak migotania | ✅ przy obrocie kamery o ułamek piksela skacze najwyżej 0,85 ‰ kadru (nowe `--migotanie`), brzeg 0–2 px na klatkę |
| Wszystko stoi na gruncie | ✅ drzewa co do milimetra na każdym poziomie, wrak do 1 m (test); stanowiska, lotnisko i port leżą w strefach, których rzeźba nie rusza |
| ≤ 2 ms na „ultra” w 4K | ✅ klatka dłuższa o 0,2–1,0 ms |
| „Niska” nie wolniejsza niż po W1 | 🟡 `gestwina` 10,6 ms (po W1 12,1), `menu` 14,2 (14,2), `poscig` 9,1–9,6 (8,5), `wybuchy8` 10,1 (9,6); tyle samo co tuż przed etapem, limit to 16,7 |
| Widoczność wroga (§5 pkt 9) | ✅ różnica barwy względem tła: `z300` 59 → 60, `z200cale` 63 → 62, 🟡 `z300las` 23,9 → 23,2 |
| Zmiana poziomu w meczu, szybkie przełączanie, utrata kontekstu | ✅ w przeglądarce; pamięć wraca do tej samej wartości |
| Oba tryby głębi | ✅ |
| Akceptacja zrzutów (`gorablisko`, `dolina`, `wyspa`, `poscig`, nowe `przelot`) | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów („przed” to stan po W4, zmierzony w tej samej sesji):

| Ujęcie | Radeon 1080p, niska | RTX 1440p, średnia | RTX 1440p, wysoka | RTX 1440p, ultra | RTX 4K, ultra |
| ------ | ------------------- | ------------------ | ----------------- | ---------------- | ------------- |
| `poscig` | 9,1 → 9,6 | 0,77 → 0,79 | 0,79 → 0,97 | 0,84 → 1,15 | 1,54 → 1,97 |
| `gestwina` | 11,6 → 10,6 | 1,09 → 1,00 | 1,26 → 1,21 | 1,29 → 1,31 | 2,32 → 2,51 |
| `gorablisko` | 7,8 → 7,5 | 0,76 → 0,84 | 0,88 → 1,20 | 0,91 → 1,40 | 1,57 → 2,53 |
| `dolina` | — | 0,80 → 0,86 | 0,85 → 1,28 | 0,93 → 1,51 | 1,74 → 2,75 |
| `menu` | 13,9 → 14,2 | — | — | — | — |

Pamięć karty: „wysoka” w 1440p 1,2 GB, „ultra” w 4K 2,9 GB (limit 10). Pobieranie jak w „Wyniku W4”.

Co powstało: `island-mesh.ts` (siatka w kaflach 1440 m), `island-material.ts` (shader gruntu), `ground-textures.ts` (wczytywanie i tablice tekstur), rzeźba w `drawnTerrainHeightM`;
w presetach `terrainStepM`, `groundTextures` i `groundBumps`. Usunięte: cztery stare tekstury z oryginałami, światło v1 i `terrain_textures.py`.

Decyzje i pułapki:
- **Kształt rysowanego gruntu siedzi w `terrain.relief`** (`DrawnTerrain`). Dochodzi po wczytaniu pliku i zmienia się z poziomem grafiki, a wtedy `world.onGroundMoved` układa wraki od nowa.
  Nowa rzecz stojąca na stoku musi się tam dopisać albo pytać o wysokość co klatkę.
- **Kamera, wybuch przy rozbiciu i pociski też biorą wysokość rysowaną.** Kolizja bywa kilka metrów niżej, więc wybuch chował się pod gruntem.
- **Grunt, morze i niebo rysują się po drzewach i samolotach** (`DRAW_ORDER` w `world.ts`). Las (W10) i trawa (W11) mają zostać przed gruntem; w `gestwina` dało to 5 ms na „niskiej”.
- Shader ma dwie wersje: `ROAM` (od „średniej”) czyta trzy materiały z trzech stron z losowym przesunięciem kafli, a „niska” dwa materiały z jednej strony, więc z bliska widać na niej powtarzający się wzór.
- **Barwy materiałów stroi `TONE`** w `island-material.ts`. Piasek jest przyciemniony do barwy, pod którą zrobiono pas startowy i stanowisko z menu; W6 może to zmienić tylko razem z nimi.
- **Menu czeka na tekstury gruntu** (`groundReady`), najwyżej 12 s. Najpierw dochodzą mapy całej wyspy, potem materiały.
- Tekstury gruntu nie mają kopii w pamięci, więc po utracie kontekstu wczytuje je `reloadGround`.
- Drzewa rosną miejscami na skale i lawie, bo miejsca sadzenia zależą tylko od wysokości i stoku. Przesunąć je według masek może W10.

### W6 — Plaża i brzeg

**Cel:** z beżowej plamy robi się plaża.

1. Wydmy i zmarszczki piasku od wiatru, pas mokrego, ciemniejszego i błyszczącego piasku przy wodzie, linia wyrzuconych wodorostów, przejście piasek–trawa w kępach.
2. Bazaltowe skałki i głazy na brzegu poza plażą (rozszerzenie skał z G6).
3. Piana, która zostawia mokry ślad, zsynchronizowana z istniejącą pianą przy brzegu.
4. Lotnisko: ślady kół i ubity piasek wtopione w plażę zamiast ostrego prostokąta pasa.

**Odbiór:** `plaza`, `plazagora`, `lotnisko`, `postojkamera`, `wodabrzeg`, `brzegklif` zaakceptowane; pas nadal czytelny w podejściu do lądowania; ≤ 0,3 ms na „ultra” w 4K.

#### Wynik W6 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| ≤ 0,3 ms na „ultra” w 4K | ✅ klatka dłuższa o 0–0,14 ms; jeden z czterech pomiarów `plazagora` dał +0,32 |
| Pas czytelny w podejściu do lądowania | ✅ na zrzucie `podejscie`: jaśniejszy piasek, koleiny, znaczniki i białe znaki progów |
| „Niska” na Radeonie ≤ 16,7 ms | ✅ najwięcej 13,3 ms (`menu`); 🟡 ujęcia pełne piasku droższe o 0,9–1,8 ms (odczyt masek na plaży) |
| Migotanie (`--migotanie`, `--brzeg`) | ✅ jak przed etapem: `plaza` 0,48 → 0,49 ‰, `plazagora` 0,82 → 0,83, `granica` 1,75 → 1,70; brzeg 0–2 px na klatkę |
| Widoczność wroga (§5 pkt 9) | ✅ bez zmian: `z300` 58,2 → 58,4, `z300las` 22,3 → 22,3 |
| Wysokość rysowanego gruntu | ✅ `island-height-v1.bin` co do bajtu ten sam |
| Tryb logarytmiczny | ✅ sprawdzony na „niskiej” |
| Zmiana poziomu w meczu, utrata kontekstu | nie sprawdzane w tym etapie |
| Akceptacja zrzutów (sześć z odbioru oraz nowe `brzegfala`, `wydmy`, `granica`, `brzegskaly`) | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów („przed” to stan po W5, zmierzony w tej samej sesji):

| Ujęcie | Radeon 1080p, niska | RTX 4K, ultra |
| ------ | ------------------- | ------------- |
| `plaza` | 8,2 → 9,0 | 1,82 → 1,89 |
| `plazagora` | 10,0 → 11,5 | 2,22 → 2,35 |
| `lotnisko` | 8,4 → 10,2 | 2,20 → 2,32 |
| `wodabrzeg` | 8,5 → 10,1 | 1,85 → 1,94 |
| `brzegklif` | 8,5 → 9,4 | 1,99 → 2,10 |
| `poscig` | 9,2 → 9,7 | 2,01 → 2,13 |
| `gestwina` | 10,6 → 11,3 | 2,56 → 2,64 |
| `menu` | 14,1 → 13,3 | — |

RTX w 1440p (`poscig`, `gestwina`, `plazagora`, `brzegklif`): średnia do 1,02 ms, wysoka do 1,22, ultra do 1,35. Pamięć karty bez zmian.

Co powstało: `surf.ts` (wspólna faza fali dla wody i piasku), wybieganie fali, mokry piasek, wodorosty i kępy traw w `island-material.ts`, wydmy i bazaltowe półki w `tools/island-relief.ts`, osiem skalistych
odcinków brzegu i nowy pas w `ground.py` (`ground-v2.glb`: 67 tys. trójkątów, 2,2 MB; limity w teście podniesione do 70 tys. i 18 draw calli). W `gfx-shots` opcja `--odstep`: przerwa między kolejnymi klatkami ujęcia.

Decyzje i pułapki:
- **Wydmy są tylko w mapie wypukłości, nie w siatce.** Dozwolone 0,3 m przy oczkach 12–48 m i tak nie byłoby widoczne. Na lotnisku i przy stanowisku z menu wydm nie ma.
- **Zasięg fali na piasku liczy się po wysokości nad wodą**, a nie po odległości z mapy brzegu (piksel 8,4 m). Mapa mówi tylko, czy morze jest blisko: bez niej fala biła w zagłębieniu plaży 100 m od brzegu.
- **Mapa brzegu ma teraz odległość ze znakiem** (na lądzie ujemną). Po wczytaniu `ground.json` dochodzą do niej skały, więc piana jest też wokół nich.
- **Po zmianie skał w `ground.py` puścić `island_relief.py`**, bo pod skałami leży lity bazalt. Skały `coast_*` nie zerują rzeźby, inaczej spłaszczałyby zbocze za sobą.
- **Maska piargu poniżej 60 m n.p.m. znaczy „rośliny na piasku”** (`SHORE_PLANTS_BELOW_M`); piarg zaczyna się od 90 m. W11 może z niej wziąć miejsca kęp na wydmach.
- Zwykły odczyt tekstury wewnątrz `if` może zmusić kartę do liczenia obu gałęzi. W gałęziach używać `noiseIn` z jawnym nachyleniem.
- Kępy traw muszą być drobne (1,7 m) i z daleka przechodzić w półprzezroczysty nalot; większe wyglądały jak plamy farby.
- Barwa suchego piasku się nie zmieniła, więc stanowiska z menu nie trzeba było wypiekać od nowa.

### W7 — Chmury wolumetryczne

**Cel:** chmura ma objętość: strzępi się na brzegach, przepuszcza słońce i da się przez nią przelecieć.

Przeczytać: `clouds.ts`, `clouds.py`, `clouds.test.ts`, miejsce użycia `cloudCoverAt` w `online-main.ts`.

1. Blender (`cloud_volumes.py`): 4–6 kształtów cumulusa jako gęstość 3D i kafelkowy szum do rozbicia brzegów, w atlasach przekrojów.
2. Shader: marsz promienia przez 130 dzisiejszych kłębów, z cieniowaniem w stronę słońca, jasnym brzegiem pod słońce i światłem nieba od góry. Pomijanie pustej przestrzeni.
3. Połowa rozdzielczości na „wysokiej” i „ultra”, z uśrednianiem kolejnych klatek i składaniem według głębi, bez aureoli wokół samolotów.
4. Kolejność z przezroczystymi: chmury składają się po obiektach nieprzezroczystych, a dym, smugacze i szyby przygaszają się tym, co jest przed nimi.
5. „Niska” i „średnia” zostają przy obrazkach, w barwach z W2.

**Odbiór:** krycie w środku kłębu i na jego brzegu takie samo jak w wersji z obrazkami (test na promieniach przez chmury z `placeClouds`); wróg chowający się w chmurze znika na każdym poziomie
w podobnym miejscu; `wchmurze` ≤ 3 ms na „ultra” w 4K; brak smużenia przy beczce i szybkim obrocie kamery.

**Pułapki:** uśrednianie klatek myli się przy zmianie obserwowanego samolotu i skoku w powtórce, więc wtedy trzeba je zerować. Ten etap może nie zmieścić się w jednej sesji:
w takim razie zamknąć go po punkcie 2 w pełnej rozdzielczości, a punkty 3 i 4 przenieść do osobnej sesji (W7b).

#### Wynik W7 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Krycie jak w wersji z obrazkami | ✅ test na promieniach przez kłęby z `placeClouds`: różnica najwyżej 0,03 (środek 1,00 i 1,00, brzeg 0,56 i 0,53) |
| Wróg znika na każdym poziomie w podobnym miejscu | ✅ test na 1500 losowych pościgach w chmurach: cel niknie w 26 % z nich za obrazkami i w 30 % w bryłach, a w 86 % wynik jest ten sam. 🟡 Wymagało to przysunięcia obrazków (niżej), bo dotąd chowały tylko 12 % |
| `wchmurze` ≤ 3 ms na „ultra” w 4K | ✅ 2,99 ms: na styk, ale sama klatka bez chmur to 1,66 |
| Brak smużenia | ✅ nowe `--smugi`: po 30 klatkach beczki lub zakrętu 120°/s i lotu 180 m/s inaczej niż w bezruchu wygląda 1–6 ‰ pikseli, tyle co po skoku kamery (2–10 ‰); samolot w poprzek chmury 0–0,1 ‰ |
| Bez aureoli wokół samolotów | ✅ zbliżenie `tlochmura` |
| Dym i ogień w chmurze | ✅ znikają razem z samolotem (`dymchmura`) |
| „Niska” na Radeonie ≤ 16,7 ms | ✅ bez zmian, najwięcej 13,2 ms (`menu`) |
| Widoczność wroga poza chmurami (§5 pkt 9) | ✅ `z300` 59,2 → 59,2, `z300las` 22,9 → 23,2, `z200cale` 62,7 → 61,8, `celslonce300` 48,7 → 49,6 |
| Oba tryby głębi, zmiana poziomu w meczu, rozmiar okna, utrata kontekstu | ✅ w przeglądarce |
| Akceptacja zrzutów (`wchmurze`, `chmury*`, `promieniechmura`, `podslonce`, nowe `chmurabok`, `chmurabrzeg`, `tlochmura`) | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów („przed” to stan po W6, zmierzony w tej samej sesji):

| Ujęcie | Radeon 1080p, niska | RTX 1440p, średnia | RTX 1440p, wysoka | RTX 1440p, ultra | RTX 4K, ultra |
| ------ | ------------------- | ------------------ | ----------------- | ---------------- | ------------- |
| `poscig` | 10,3 → 10,3 | 0,89 → 0,82 | 1,04 → 1,25 | 1,24 → 1,51 | 2,07 → 2,56 |
| `gestwina` | 11,3 → 10,9 | 1,04 → 1,01 | 1,27 → 1,50 | 1,34 → 1,64 | 2,56 → 3,04 |
| `wchmurze` | 9,1 → 9,2 | 0,86 → 0,89 | 0,94 → 1,30 | 1,01 → 1,55 | 1,84 → 2,99 |
| `chmurygora` | 9,8 → 9,8 | 0,85 → 0,81 | 1,00 → 1,25 | 1,16 → 1,48 | 1,99 → 2,54 |
| `wybuchy8` | 10,5 → 10,3 | 0,90 → 0,82 | 1,03 → 1,20 | 1,08 → 1,35 | 1,86 → 2,41 |

Pamięć karty: „wysoka” w 1440p 1,3 GB, „ultra” w 4K 3,1 GB (limit 10). Do pobrania doszło 2,8 MB, tylko na „wysokiej” i „ultra”.

Co powstało: `cloud_volumes.py` (8 brył i kafelkowy szum; kształty wspólne z `clouds.py` siedzą w `cloudkit.py`), `cloud-volume.ts` (przepis na gęstość), `cloud-field.ts` (całe pole w teksturach 3D),
`cloud-march.ts` (promienie, uśrednianie klatek, składanie), `cloud-veil.ts` (przygaszanie tego, co przezroczyste); w presetach `clouds`. W `gfx-shots` opcja `--smugi` i ujęcia `chmurabok`, `chmurabrzeg`, `wrogchmura1–5`, `dymchmura`, `tlochmura`.

Decyzje i pułapki:
- **Bryły to te same 8 kłębów co obrazki**, a nie nowe kształty, więc krycie zgadza się z budowy. Po zmianie `cloudkit.py` puścić `clouds.py` i `cloud_volumes.py`.
- **Obrazki na „niskiej” i „średniej” zasłaniają teraz wroga wcześniej** (`HIDE_AHEAD`): dotąd chowały dopiero to, co za środkiem kłębu, więc te poziomy miałyby przewagę. Wygląd obrazków się nie zmienił.
- **Promień nie sumuje 130 kłębów.** Dryfują razem i zawijają się na brzegu, więc pole składa się raz (12 ms na karcie) do tekstury 1024 × 1024 × 104, a dryf to przesunięcie odczytu. Druga, rzadka tekstura
  zna słońce, niebo i odległość do najbliższego kłębu, po której promień przeskakuje pustkę.
- **Pole powtarza się co 22 km**, więc na „wysokiej” i „ultra” chmury ciągną się dalej za arenę (±10 km). Wewnątrz areny powtórek nie ma.
- **Limit kroków ucinał dalekie chmury pionową kreską**, gdy promień długo leciał obok bliskiej. Pomogły kroki trzy razy dłuższe w pustym powietrzu.
- **Chmury rysuje siatka w scenie** (`clouds_volume`, `renderOrder` −0,25): jej `onBeforeRender` w środku klatki odczytuje głębię i liczy promienie. Siatka zapisuje `gl_FragDepth`, więc o tym, czy samolot jest przed chmurą,
  decyduje karta osobno dla każdej próbki MSAA. Dzięki temu nie ma obwódek.
- **`hideBehind` przygasza też materiał chmurami przed nim**, więc musi być wołane po ustawieniu `blendSrc` i `onBeforeCompile`. Pominięty materiał świeciłby przez chmurę i zdradzał wroga.
- **Własny samolot zawsze widać**: do 25 m od kamery chmury nie ma, a pełną gęstość ma od 260 m.
- **Zgodność poziomów jest średnia, a nie co do miejsca.** W 14 % pościgów wynik się różni: w ujęciach `wrogchmura1`–`3` (samolot tuż pod brzegiem kłębu) „średnia” już go chowa, a „ultra” jeszcze pokazuje; głębiej (`wrogchmura5`) nie widać go nigdzie.
- W środku kłębu na „niskiej” i „średniej” obrazek gaśnie, więc widać stamtąd na zewnątrz lepiej niż z bryły. Wyrównać to ma mgła wokół kamery z W8 pkt 3.

### W8 — Cienie chmur i dopracowanie

Wskazówka z W7: gęstość całego pola jest już w teksturze 3D (`cloud-field.ts`), więc mapę cienia da się policzyć raz, przy składaniu pola, i tylko przesuwać z dryfem.
Poziomy z obrazkami tej tekstury nie wczytują, więc cień dla nich trzeba policzyć osobno.


1. Mapa cienia chmur liczona z kłębów, odczytywana przez teren, wodę, las, samoloty i obiekty na ziemi. Tania, więc na wszystkich poziomach.
2. Promienie słońca z W3 uwzględniają chmury. Chmury odbijają się w wodzie i w mapie otoczenia samolotu.
3. Wnętrze chmury: jasna mgła wokół kamery i krople na szybie albo lekkie drżenie obrazu, do wyboru na zrzutach.
4. Wysoka, cienka warstwa pierzastych chmur jako tło, bez wpływu na grę.

**Odbiór:** cienie dryfują razem z chmurami i leżą po właściwej stronie; w cieniu chmury cel nadal da się rozpoznać z 300 m; ≤ 0,3 ms na „ultra”; „niska” mieści się w §4.

#### Wynik W8 (2026-12-27)

| Kryterium | Wynik |
| --------- | ----- |
| Cienie dryfują z chmurami i leżą po właściwej stronie | ✅ testy: cień leży od kłębu w stronę przeciwną do słońca, a mapa przesunięta o 20 minut wiatru zgadza się z położeniem kłębów. Powierzchnia cienia z mapy i z bryły różni się o 1 % |
| Cel w cieniu rozpoznawalny z 300 m | ✅ różnica barwy względem tła 36 nad morzem (`z300cien`); w słońcu 59, a nad lasem w słońcu 23 |
| ≤ 0,3 ms na „ultra” w 4K | ✅ klatka dłuższa o 0,01–0,20 ms. 🟡 `wchmurze` ma teraz 3,14 ms, a W7 zakładał dla niego 3 |
| „Niska” na Radeonie ≤ 16,7 ms | ✅ najwięcej 14,2 ms (`menu`), w locie 11,7 |
| Widoczność wroga (§5 pkt 9) | ✅ bez zmian: `z300` 59,4 → 58,6, `z300las` 22,3 → 22,7, `z200cale` 61,6 → 60,4, `celslonce300` 45,9 → 45,3, `z2000slonce` 100,9 → 100,4, `z2000tyl` 61,1 → 61,2 |
| Zgodność poziomów (D6) | ✅ test: z wnętrza chmury wróg niknie na obrazkach w 28 % prób, a w bryłach w 27 %; z zewnątrz w 31 i 30 % |
| Smugi, migotanie, brzeg | ✅ smugi do 4,6 ‰ (W7: do 6), migotanie do 0,9 ‰, brzeg 0–1 px na klatkę |
| Tryb logarytmiczny, zmiana poziomu w meczu, utrata kontekstu | ✅ w przeglądarce; tryb logarytmiczny sprawdzony tylko na błędy, bez porównania zrzutów |
| Akceptacja zrzutów (`cien*`, `z300cien`, `odbicie`, `pierzaste`, `wnetrze`, `wchmurze`) i wybór kropel | ⏳ user |

Czas klatki [ms], Spitfire i 7 botów („przed” to stan po W7, zmierzony w tej samej sesji):

| Ujęcie | Radeon 1080p, niska | RTX 1440p, średnia | RTX 1440p, wysoka | RTX 4K, ultra |
| ------ | ------------------- | ------------------ | ----------------- | ------------- |
| `poscig` | 10,5 → 10,7 | 0,81 → 0,86 | 1,25 → 1,31 | 2,55 → 2,61 |
| `gestwina` | 11,1 → 11,7 | 1,01 → 1,00 | 1,47 → 1,46 | 3,01 → 3,02 |
| `wchmurze` | 9,3 → 10,5 | 0,82 → 0,89 | 1,29 → 1,38 | 2,96 → 3,14 |
| `chmurygora` | 10,0 → 10,4 | — | — | 2,52 → 2,70 |
| `wybuchy8` | 10,6 → 11,7 | — | — | 2,39 → 2,59 |
| `menu` | 13,4 → 14,2 | — | — | — |

Pamięć karty +4–5 MB, pobieranie +4 KB.

Co powstało: `cloud-shadow.ts` (mapa cienia i odbicia chmur), `cirrus.ts` (pierzaste chmury na kopule nieba), `lens-drops.ts` (krople), mgła wokół kamery w `sky-shader.ts`. W `gfx-shots` ujęcia `cien*`, `z300cien*`,
`wnetrze`, `odbicie`, `pierzaste*` oraz `blowS` (wiatr przesunięty o tyle sekund) i `inShade` (samolot w cieniu kłębu).

Decyzje i pułapki:
- **Jedna mapa cienia dla wszystkich poziomów**, malowana raz na procesorze (ok. 60 ms) z krycia obrazków 64 × 40, a nie z tekstury 3D: cienie są wszędzie te same, a mapa przeżywa utratę kontekstu.
  Trzyma osobno niską i wysoką warstwę chmur, bo samolot lata też między nimi.
- **Materiały `three` dostają cień same** (`installCloudShadow` podmienia fragmenty światła), także przyszłe modele z W9–W16. Własny shader musi wołać `cloudSun(punkt)` i mieć `...cloudShadow.uniforms`.
- **Uniform wspólny dla materiałów `three` musi przejść przez `shared()`**: biblioteka klonuje wartości uniformów osobno dla każdego materiału, więc zwykły wektor dryfu stałby w miejscu.
- W pełnym cieniu zostaje 20 % słońca. **Słońce stoi 25° nad horyzontem, więc cień niskiej chmury leży 1,6 km od niej, a wysokiej 3,3 km**, i jest o ponad połowę dłuższy niż ona sama.
- Na wyspę cienie dochodzą dopiero ok. 8–24 minuty od wczytania strony, bo tak rozłożone są chmury z `placeClouds`.
- **Chmury odbite w wodzie, szybach i lakierze** liczy `cloudMirror` z tej samej mapy, od „średniej” wzwyż. W wodzie używa łagodniejszych fal niż odbicie nieba, bo inaczej brzeg chmury iskrzył pojedynczymi pikselami.
- **Mgła wokół kamery jest tylko przy obrazkach** (`mist`); bryły mają ją we własnej gęstości i zmieniła się w nich sama barwa. Pierwsza wersja, dobrana na oko, chowała wroga na „niskiej” w 46 % prób zamiast 27; po zmianie mgły puścić `cloud-shapes.test.ts`.
- **Krople zamiast drżenia obrazu**, bo drżenie przeszkadzałoby w celowaniu i nie da się go ocenić na zrzucie. Omijają środek kadru i schną 3,5 s po wylocie z chmury.
- Promienie słońca z W3 uwzględniały chmury już wcześniej (przez czwartą składową bufora), więc nic tu nie zmieniono.
- W menu cienie chmur są wyłączone, bo stanowisko ma światło wypieczone na stałe.
- Pierzastych chmur nie ma w `skyAt`: z niego powstaje barwa mgły, która musi być gładka.

### W9 — Nowe drzewa, krzewy i głazy (Blender)

**Cel:** drzewa, które wytrzymują kadr z 20 m.

Przeczytać: `trees.py`, `forest-layout.ts` (nazwy i progi), „Wynik G1”.

1. Siedem obecnych sylwetek od nowa: pień z korą i wypukłością, prawdziwe rozgałęzienia, karty gałązek z teksturą 2K, mapa grubości liścia i normalne ułożone jak kula korony.
2. Poziomy: bliski do 6 tys. trójkątów (do 60 m, tylko „wysoka” i „ultra”), średni, daleki i obrazki jak dziś, ale z głębią, żeby przejście nie skakało.
3. Trzy krzewy i cztery bazaltowe głazy, także z poziomami szczegółów.
4. Dane do wiatru w barwach wierzchołków: sztywność pnia, gałęzi i liści.

**Odbiór:** podgląd z Blendera i na próbnej stronie ze światłem z gry zaakceptowany; pliki ≤ 8 MB; test liczby trójkątów i nazw węzłów jak dla `trees-v1`.

#### Wynik W9 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Drzewa wytrzymują kadr z 20 m | ✅ zrzuty `jodla-20m`, `sosna-20m`, `lisciaste-20m`; z 7 m (`sosna-6m`) widać pojedyncze igły |
| Siedem dawnych sylwetek | ✅ te same skany i wysokości co w G1; korony są rzadsze, tak jak w skanie |
| Trójkąty | ✅ drzewa: bliski 5,7–5,9 tys., średni do 2,9 tys., daleki do 480; krzewy 1500/420/108, głazy 2000/450/100 |
| Przejścia między poziomami | ✅ z boku krycie zgodne do 3 %, jasność wyrównana, wysokość do 1 m (test); 🟡 z 900 m obrazek jest pełniejszy od dalekiego poziomu |
| Pliki ≤ 8 MB | ✅ 5,9 MB; „niska” pobierze 1,7 MB, a po usunięciu `trees-v1` odejdzie 0,9 |
| Powtarzalność | ✅ drugi przebieg kształtu drzew daje ten sam plik co do bajtu |
| Akceptacja podglądu | ⏳ user |

Gra jeszcze z tych plików nie korzysta. Jedyna zmiana w grze to usunięty przeciek chmur (niżej). Czasu klatki nie mierzono.

| Plik w `assets/models/trees/` | Zawartość |
| ---- | --------- |
| `trees-near-v2.glb` | `<drzewo>_near`, tylko dla „wysokiej” i „ultra” |
| `trees-v2.glb` | `<drzewo>_mid`, `<drzewo>_far` |
| `bushes-v2.glb`, `boulders-v2.glb` | `bush_a–c` (3,2, 2,3 i 2 m) i `boulder_a–d` (2,2–4,6 m), każdy `_near/_mid/_far` |
| `flora-v2-color-1k/2k.avif` | wspólny atlas drzew i krzewów: barwa, alfa wycięcia |
| `flora-v2-detail-1k/2k.avif` | RG normalna karty, B ile światła przepuszcza liść, alfa własny cień gałązki |
| `boulders-v2-color/detail-1k/2k.avif` | barwa; RG normalna, B szorstkość, alfa własny cień |
| `trees-v2-impostor.avif`, `-shape.avif` | klatki w układzie z G1; `-shape` to normalna i głębia w alfie (0,5 = środek drzewa, 1 = pół klatki bliżej kamery) |

Jak powstają: `tools/blender/flora.py` (ok. 75 s; `--reuse` pomija atlas) i `boulders.py` (ok. 20 s). Skany z Poly Haven (2,3 GB) pobierają same i trzymają poza repo.
Podgląd ze światłem z gry: `npm run dev` i `http://localhost:5173/flora.html` (strzałki zmieniają ujęcie) albo `gfx-shots.mjs --rosliny`. Strona nie wchodzi do wersji produkcyjnej.

Dla W10:
- **Barwa wierzchołków to dane, nie kolor:** R ugięcie pnia, G wychylenie konaru, B trzepot liścia (0 sztywne, 1 najluźniejsze), A ile nieba widać. R i G zależą tylko od miejsca w drzewie,
  więc gałązka i konar w tym samym punkcie ruszają się razem. Średni poziom ma te same dane co bliski.
- **Próg wycięcia ma być stały (ok. 0,47), a nie rosnąć z odległością jak dziś w `forest.ts`:** tamten zlewa rzadkie igły w pełne płaty. Sama alfa jako krycie MSAA też odpada, bo korona z 60 m staje się przezroczysta.
  Gotowy wzór jest w `flora-preview.ts`, razem z prześwitującymi liśćmi, normalną z mapy bez stycznych i przesuwaniem obrazka według głębi.
- Tekstury wczytywać z `flipY = false`, obrazki dalekich drzew z domyślnym.
- Pień sięga 0,5–0,7 m pod ziemię, więc `SINK_M` można zmniejszyć. Drzewa są rzadsze niż w G1, więc ten sam las może potrzebować większego zagęszczenia.
- Średni poziom ma trzy razy więcej trójkątów niż dzisiejszy bliski. „Niska” powinna przechodzić na daleki dużo wcześniej niż z 220 m.
- Usunąć `trees-v1*`, `trees.py` i `assets-src/trees/`.

Decyzje i pułapki:
- **Gałązki stoją dokładnie tam, gdzie w skanie.** Skan to 400–2400 kopii 4–7 gałązek z nietkniętymi UV, więc położenie każdej da się odczytać. Najrzadsza jodła ma dołożone gałązki.
- **Dalsze poziomy to gęste konary wycięte z tego samego drzewa**, a wielkość kart dobiera się sama, aż krycie z boku zgadza się z bliskim poziomem.
- **Przy okazji naprawiony przeciek chmur (`cloud-march.ts`, od W7):** chmura zza góry prześwitywała białymi iskierkami na zboczu przy brzegu bliskiego drzewa lub samolotu. Smugi chmur bez zmian (z poprawką 5,7 ‰, bez niej 5,8).

### W10 — Las w grze

1. Liście przepuszczają słońce, korony mają cień własny, pnie są ciemniejsze przy ziemi.
2. Kołysanie na wietrze, zgodne z kierunkiem dryfu chmur (`CLOUD_WIND`).
3. Płynne przejścia między poziomami szczegółów zamiast podmiany w jednej klatce.
4. Gęstość według §4.1, krzewy na skrajach zagajników, głazy na stokach. Lista drzew niższego poziomu nadal jest początkiem listy wyższego.
5. Cienie drzew na gruncie w większej rozdzielczości i ukośne, zgodne ze słońcem.

**Odbiór:** `lasblisko`, `las`, `las800`, `gestwina` zaakceptowane; `--lod` nie gorszy niż w G1; najgęstsze miejsce wyznaczone na nowo i w budżecie §4; posadzenie lasu ≤ 100 ms.

**Pułapki:** nie sadzić na lotnisku, w porcie i przy stanowiskach AA. Drzewa nie mają kolizji, więc nie zagęszczać ich na trasie podejścia do lądowania.

#### Wynik W10 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów (`lasblisko`, `las`, `las800`, `gestwina`, nowe `korony`, `skraj`, `glazy`) | ⏳ user |
| `--lod` nie gorszy niż w G1 | ✅ „wysoka”: na progach 30, 80 i 320 m powierzchnia drzew różni się o 6, 4 i 1 %, a barwa o najwyżej 3; w G1 było 5 i 7 % |
| Najgęstsze miejsce wyznaczone na nowo i w budżecie §4 | ✅ tabela niżej; każda gęstość lasu ma je gdzie indziej, stąd trzy ujęcia `gestwina*` |
| Posadzenie lasu ≤ 100 ms | ✅ w przeglądarce 10, 21, 45 i 96 ms (od „niskiej” do „ultra”), razem z krzewami i głazami |
| Wolne lotnisko, podejście, port i stanowiska AA | ✅ test |
| Widoczność wroga (§5 pkt 9) | 🟡 `z300las` 23,5 → 21,6, bo samolot wypada teraz na tle zagajnika, a nie łąki; `z300` 61,7 i `z200cale` 62,9, bez spadku |
| Migotanie | 🟡 `las` 1,3 → 3,2 ‰, `las800` 1,5 → 1,8 ‰, nowa `gestwina` (las na ponad pół kadru) 8,2 ‰. To drobne gałązki, a nie przenikanie poziomów: bez niego wychodzi tyle samo |
| Zmiana poziomu w meczu, szybkie przełączanie, utrata kontekstu, tryb logarytmiczny | ✅ w przeglądarce |

Czas klatki [ms], Spitfire i 7 botów. „Przed” to stan po W9; stare `gestwina` było innym miejscem, więc nie ma go w tabeli:

| Ujęcie | Radeon 1080p, niska | RTX 1440p, średnia | RTX 1440p, wysoka | RTX 1440p, ultra | RTX 4K, ultra |
| ------ | ------------------- | ------------------ | ----------------- | ---------------- | ------------- |
| najgęstsze miejsce | **15,1** (limit 16,7) | **1,30** (1,5) | **2,89** (3) | **4,70** (5) | **7,16** (10) |
| to samo miejsce bez lasu | 9,2 | 0,86 | 1,39 | 1,45 | 2,70 |
| `poscig` | 11,3 → 11,3 | 0,89 → 0,90 | 1,39 → 1,41 | 1,76 | — |
| `las800` | — | 0,98 → 0,98 | 1,77 → 1,64 | — | 3,21 → 3,58 |
| `lasblisko` | — | — | — | — | 3,01 → 5,96 |
| `menu` | 13,4 → 13,0 | — | — | — | — |

Sam las kosztuje na „ultra” w 4K do 4,5 ms, trzy razy więcej, niż zakładał podział z §4; całość mieści się w limicie, ale W11 ma na trawę mniej miejsca.
Dobór roślin zajmuje procesorowi 0,2 ms co 8 m lotu. Pamięć karty: „wysoka” +110 MB, „ultra” w 4K +200 MB. Pobieranie lasu: „niska” 1,8 MB (było 0,9), „średnia” 4,2, „wysoka” i „ultra” 5,2.

Co powstało: `forest-layout.ts` (rozmieszczenie i progi, tabela `PLANT_DETAIL`), `forest.ts` (pliki i dobór do rysowania), `plant-material.ts` (shadery), `forest-shadow.ts` (cienie), `wind.ts`,
`island-cover-v1.bin` (skała i piarg co 12 m), a w presetach `plantDetail`. Próbna strona `flora.html` używa teraz shaderów z gry. Usunięte: `trees-v1*`, `trees.py`, `assets-src/trees/`.

Dla W11:
- Wiatr: `WIND_GLSL` i `windUniforms` z `wind.ts`; `gustAt(miejsce)` daje podmuch, który idzie przez las, więc trawa ma go brać stamtąd.
- Gdzie jest cień i jak gęsty las, mówi jedna mapa (`forest.shadow`): R cień słońca, G korony nad gruntem.
- Gdzie jest skała i piarg, procesor czyta z `island-cover-v1.bin`, a karta z masek wyspy.

Decyzje i pułapki:
- **Przenikanie poziomów nie ma stanu:** udział dalszego poziomu wynika z odległości (`farShare`, to samo w shaderze i w teście), a piksele dzieli szum ekranowy. Skok kamery niczego więc nie psuje.
- **Obrazki wszystkich drzew leżą w stałym buforze** i same znikają, gdy drzewo jest blisko. Bliskie poziomy mają bufory z roślinami ze stożka widzenia, dobierane co 8 m lotu albo 6° obrotu.
- **O koszcie decyduje liczba nakładających się kart, a nie shader:** przy pustym shaderze klatka była prawie tak samo długa. Pomogło skrócenie progów i odcięcie roślin poza kadrem, a prostsze cieniowanie tylko na Radeonie.
- **„Niska” ma własne uproszczenia** (`PLAIN`, brak `DEEP`): bez mapy szczegółów, wycinanie bez krycia próbek, klatkę obrazka wybiera wierzchołek. Razem 4,5 ms.
- Płat obrazka obejmuje samo drzewo, a nie całą klatkę atlasu, w większości pustą. Wierzchołki mają 24 bajty zamiast 48, współrzędne jako ułamek 36 m (`PACKED_RANGE_M`, pilnuje test).
- **Cienie rysuje karta raz po posadzeniu:** obrazek drzewa widziany od słońca, zrzucony na pochyłość stoku. Mapa 2048² („niska”), 4096² albo 8192² („ultra”, 0,8 m na piksel).
- Zagajniki są gęstsze i większe niż w G1 (52 m² na drzewo zamiast 130, do 800 drzew), bo nowe korony są rzadsze.
- **Po zmianie masek w `island-relief.ts` las zmienia miejsce**, bo omija skałę, a wtedy ujęcia `gestwina*` trzeba wyznaczyć od nowa. Samą mapę skał robi w 20 s `node --import tsx tools/island-relief.ts` bez katalogu.
- **Pomiary na RTX psuje otwarta karta przeglądarki z grą z `npm run dev`**: odświeża się po każdej zmianie kodu, a jej rysowanie podwaja czasy. Przed pomiarem sprawdzić `nvidia-smi`.

### W11 — Trawa i podszyt

1. Kępy trawy, paproci i kwiatów wokół kamery (do ok. 150 m na „wysokiej”, 300 m na „ultra”), dobierane na karcie z masek terenu, z barwą gruntu pod spodem.
2. Wiatr z W10, łagodne znikanie z odległością.
3. Drobne kamienie na piargach i kępy na wydmach.

**Odbiór:** przelot na 15 m przy 400 km/h bez wyskakiwania kęp; ≤ 1 ms na „ultra” w 4K; „niska” i „średnia” bez kosztu.

#### Wynik W11 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Przelot na 15 m przy 400 km/h bez wyskakiwania kęp | ✅ każda kępa rośnie przez co najmniej 6 klatek (test); samo dobieranie w locie zmienia najwyżej 51 z 3,7 mln pikseli kadru (nowe `--przelot`). ⏳ user: ocena w locie |
| ≤ 1 ms na „ultra” w 4K | ✅ najwyżej 0,87 ms |
| „Niska” i „średnia” bez kosztu | ✅ nic nie pobierają i nie rysują; stary i nowy shader gruntu dają na Radeonie ten sam czas |
| Najgęstszy las w budżecie §4 | 🟡 „wysoka” 2,98–3,03 ms przy limicie 3, czyli na granicy: sam las zajmuje 2,84–2,91, a skracanie trawy już nic nie daje. „Ultra” 4,64 z 5 i 6,69 z 10. Zapas trzeba znaleźć w W17 |
| Trawa ma barwę gruntu | ✅ średnia barwa z trawą i bez różni się na łące o najwyżej 8 z 255 (nowe `--trawa`) |
| Widoczność wroga (§5 pkt 9) | ✅ `z300` 60,2, `z300las` 21,0 → 20,9 |
| Migotanie | 🟡 z trawą większe: `laka` 2,1 → 3,4 ‰, `lakanisko` 2,7 → 4,2, `kepywydmy` 1,1 → 9,6; `piargi`, `laka60` i `gestwina` jak przedtem |
| Pas, stanowisko z menu, stanowiska AA i domy bez trawy | ✅ na zrzutach |
| Zmiana poziomu w meczu, szybkie przełączanie, utrata kontekstu, tryb logarytmiczny | ✅ w przeglądarce; pamięć karty wraca do tej samej wartości |
| Akceptacja zrzutów (nowe `laka`, `lakanisko`, `lakaslonce`, `laka60`, `kepywydmy`, `piargi`, `podszyt`) | ⏳ user |

Czas klatki [ms] bez trawy i z trawą, Spitfire i 7 botów:

| Ujęcie | RTX 1440p, wysoka | RTX 4K, ultra |
| ------ | ----------------- | ------------- |
| `laka` (15 m nad ziemią) | 1,90 → 2,11 | 6,14 → 6,56 |
| `lakanisko` (4 m) | 1,69 → 1,90 | 4,14 → 4,91 |
| `kepywydmy` | 1,65 → 1,94 | 3,89 → 4,76 |
| `podszyt` | 1,79 → 2,01 | 3,38 → 4,15 |
| `laka60` | 2,09 → 2,13 | 4,99 → 5,14 |
| `piargi` | 1,81 → 1,90 | 4,02 → 4,34 |
| `gestwina` / `gestwinaultra` | 2,84 → 2,98 | 6,64 → 6,69 |

Dobieranie trawy razem z mapą gruntu trwa średnio 0,2 ms, najdłużej 0,6. Powyżej 150 m nad ziemią („ultra”: 300 m) trawy nie ma i nic nie kosztuje. Pobieranie: 1,6 MB na „wysokiej” i „ultra”.

Co powstało: `undergrowth-layout.ts` (gęstość i zasięgi, tabela `UNDERGROWTH`), `undergrowth.ts` (dobór kwadratów w kadrze), `undergrowth-material.ts` (shadery), `ground-survey.ts` (mapa gruntu wokół kamery),
`tools/blender/undergrowth.py` (16 kart traw i kwiatów, trzy paprocie i cztery kamyki, ok. 16 s), a w presetach `undergrowth`.

Decyzje i pułapki:
- **Mapę gruntu rysuje ten sam shader co wyspę** (`SURVEY` w `island-material.ts`): barwa, światło, łąka, kamienie i kępy na wydmach. Trawa rośnie więc tam, gdzie widać łąkę, i zmienia się razem z gruntem bez osobnych reguł.
  Kto zmienia wygląd albo cienie gruntu, woła `undergrowth.groundChanged`.
- **Miejsce kępy nie zależy od kamery.** Wzór kwadratu 8 × 8 m powtarza się w stałej siatce świata w ośmiu ułożeniach, a każda kępa ma własny zasięg, przed którym maleje do zera. Nie ma więc progów, na których coś by przeskakiwało.
- **Piksel mapy (0,75 m) mieści się w oczku gruntu całkowitą liczbę razy, a jego numer liczy się ze współrzędnych świata, bez wygładzania.** Inaczej po każdym przesunięciu mapy część kęp zmieniała wysokość, a pojedyncze przeskakiwały.
- Karty trawy są odchylone od pionu i znikają, gdy patrzy się na nie z kantu. Pionowe wyglądały z góry jak krzyżyki.
- Z daleka źdźbła mają miękki brzeg zamiast ostrego wycięcia, bo tło ma tę samą barwę. To i mniejsza mipmapa zmniejszyły migotanie o połowę.
- Nowy budynek poza lotniskiem omija trawa sama (`ground.json`, pozycje `skirt`), ale takich miejsc razem ze stanowiskami AA może być najwyżej 16 (`MAX_CLEARINGS`), dziś jest ich 12.
- `shaders` i `render` z `flora.py` są teraz w `scankit.py`; kształt i barwy drzew wychodzą z niego takie same jak przedtem.

### W12 — Ogień, dym i odłamki (Blender)

Przeczytać: `effects.py`, `fxkit.py`, `gunfire.py`, `damage.py`, „Wynik G5”.

1. Nowe symulacje w większej rozdzielczości: wybuch benzynowy z czarnym dymem, uderzenie w ziemię, w wodę i rozpad w powietrzu.
2. Atlasy z osobnymi danymi: gęstość, światło z sześciu stron (jak chmury z G4) i temperatura, a barwę ognia liczy gra. Do tego kierunek ruchu między klatkami, żeby animacja nie skakała.
3. Odłamki: 8–10 kawałków poszycia, żeber i osłon w barwie danego samolotu, z postrzępionymi brzegami.
4. Wypalona plama i krater na ziemi po rozbiciu.

**Odbiór:** podgląd animacji zaakceptowany; pliki ≤ 8 MB; krycie zaczyna się od 2/255 jak w G5.

#### Wynik W12 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Symulacje w większej rozdzielczości | ✅ siatka 160³ (G5: 64³), klatki 512 px (G5: 256): wybuch benzyny, uderzenie w ziemię, w wodę, rozpad w powietrzu i kłąb dymu, razem 160 klatek |
| Osobne dane zamiast gotowej barwy | ✅ krycie, światło z sześciu stron, temperatura i ruch między klatkami; barwę dymu i ognia dobiera gra |
| Animacja nie skacze | ✅ z mapą ruchu sąsiednie klatki różnią się o 53–67 % mniej niż przy zwykłym przenikaniu |
| Odłamki | ✅ dziesięć kawałków na samolot, wyciętych z jego poszycia, z prawdziwym malowaniem; najwyżej 2,3 tys. trójkątów i 48 KB |
| Krater i wypalona plama | ✅ dwa ślady 24 × 24 m z żarem, 0,3 MB |
| Pliki ≤ 8 MB | ✅ 2,8 MB; osobno dla „ultra” 5,5 MB |
| Krycie zaczyna się od 2/255 | ✅ |
| Akceptacja podglądu animacji | ⏳ user |

Gra jeszcze z tych plików nie korzysta, więc nie ma czego wdrażać, a czasu klatki nie mierzono.

| Plik | Zawartość |
| ---- | --------- |
| `textures/fx/blasts-v1-a-2k.avif`, `-a-4k` | światło z prawej, od kamery i z góry (pierwiastek), alfa = krycie; „4k” ma pola 512 px i jest tylko dla „ultra” |
| `textures/fx/blasts-v1-b-2k.avif`, `-b-4k` | światło z lewej, zza kłębu i z dołu, alfa = temperatura |
| `textures/fx/blasts-v1-motion.png` | przesunięcie do następnej klatki |
| `models/<samolot>/<samolot>-debris-v1.glb` | `wing_a`, `wing_b`, `side`, `spine`, `cowl`, `tip`, `tail`, `fin`, `blade`, `ribs` |
| `models/ground/crater-v1.glb`, `-color.avif`, `-detail.avif` | `crater` (uderzenie nosem) i `scorch` (bruzda i spalenizna pod wrakiem) |

Podgląd w świetle gry: `npm run dev` i `http://localhost:5173/blasts.html` (strzałki zmieniają ujęcie, spacja zatrzymuje, M wyłącza mapę ruchu) albo
`gfx-shots.mjs --wybuchy`; ujęcia `film-*` zapisują 25 klatek na sekundę. Strona nie wchodzi do wersji produkcyjnej.

Jak powstają: `blasts.py` (symulacje, render, `pack`; razem ok. 25 min, części niezależne, `--missing` dokańcza przerwany render), `debris.py` (3 s na samolot), `crater.py` (20 s).

Dla W13:
- **Gotowe do użycia:** `blast-frames.ts` (tabela klatek, tempo i GLSL: `blastSample`, `sixWay`, `blastFire`) oraz `wreckage-material.ts` (materiał odłamków i krateru). Przykład użycia jest w `blasts-preview.ts`,
  razem z rozmiarami, czasem trwania i barwami, od których dobrze zacząć.
- Światło zależy od słońca w układzie kłębu, więc obrócony obrazek musi obrócić też kierunek słońca (`vSunSide` w podglądzie).
- **Wybuch na ziemi i słup wody mają prostą dolną krawędź.** Trzeba je lekko zanurzyć i zmiękczyć według głębi (pkt 3 w W13).
- Cienki ogień na tle jasnego nieba lekko różowieje; do poprawienia razem z HDR (pkt 1).
- Płomienia do palącego się silnika i wraku osobno nie ma: tak jak dotąd można wziąć pierwsze klatki `fireball`.
- Blacha odłamków ma jedną warstwę i rysuje się z obu stron. Każdy kawałek to jeden draw call, a wszystkie z jednego samolotu dzielą materiał, więc mieszczą się w `BatchedMesh`.
- Do wierzchołków krateru gra dodaje wysokość rysowanego terenu (`mark` w podglądzie).
- `effects-v1.webp` i `effects.py` można wtedy usunąć (odejdzie 1,4 MB pobierania).

Decyzje i pułapki:
- **Woda, ziemia i smugi za odłamkami to cząstki na torach balistycznych dodane do gazu.** Sam gaz dawał bańki i gładkie „macki”.
- **Jeden atlas dla wszystkich efektów**, żeby nadal mieściły się w jednym draw callu i sortowały razem.
- Jeden odczyt mapy ruchu wystarcza dla obu klatek, bo opisuje chwilę w połowie między nimi.
- Odłamki są z modelu gry (`planekit.MODEL_FILE`), więc **po zmianie modelu w W14–W16 puścić też `debris.py`**.
- Funkcje rozdzierania blachy z `damage.py` są teraz w `tornkit.py`; pliki uszkodzeń wychodzą takie same co do bajtu.

### W13 — Efekty w grze

1. Ogień świeci w HDR i razem z poświatą z W3 rozjaśnia dym, samolot, grunt i wodę wokół.
2. Dym oświetlony słońcem i cieniowany, warkocz za samolotem jako ciągła wstęga zamiast osobnych kłębów.
3. Miękkie przejście dymu na gruncie i samolocie według głębi.
4. Drgające powietrze za wydechem i nad ogniem („wysoka” i „ultra”).
5. Nowe odłamki, plamy po wybuchach i większe pióropusze wody.

**Odbiór:** `wybuch02`–`wybuch35`, `zestrzelenie`, `dym`, `plusk05`, `plusk13`, `wybuchy8` zaakceptowane; dym zasłania cel tak samo na każdym poziomie;
`wybuchy8` w budżecie §4, na „niskiej” ≤ 16,7 ms na Radeonie.

**Pułapki:** błysk własnych luf nie może oślepiać: poświata z W3 zasłoniłaby cel w pościgu. Sprawdzić `ogien` i `ogienofiara`.

#### Wynik W13 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Ogień świeci i rozjaśnia otoczenie | ✅ do ośmiu ogni naraz („niska”: dwa) oświetla grunt, wodę, drzewa, trawę, samoloty i dym |
| Dym w słońcu, smuga jako ciągła wstęga | ✅ smuga jest bryłą: ciągła z boku, z góry i wtedy, gdy leci się dokładnie za nią |
| Miękkie przejście na gruncie i samolocie | ✅ według głębi, na każdym poziomie i w obu trybach głębi |
| Drgające powietrze | ✅ za wydechem i nad ogniem („wysoka” i „ultra”) |
| Odłamki, ślady, pióropusze | ✅ kawałki poszycia w barwach samolotu zostają na ziemi, krater albo wypalona bruzda bez trawy, płomienie na wraku przez 40 s, słup wody 58 m |
| Czytelność z wysokości walki (D8) | ✅ słup dymu nad wrakiem ma ok. 200 m, wybuchy są ok. 1,5 raza większe niż w pierwszej wersji tego etapu |
| Dym zasłania cel tak samo na każdym poziomie | ✅ kontrast samolotu za smugą różni się między poziomami o najwyżej 8 % (dotąd „niska” miała połowę kłębów) |
| Błysk własnych luf nie oślepia | ✅ `ogien` i `ogienofiara` bez zmian |
| `wybuchy8` na „niskiej” ≤ 16,7 ms | ❌ 18,7 ms; patrz niżej |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], w nawiasie przed etapem:

| Ujęcie | niska, Radeon 1080p | średnia 1440p | wysoka 4K | ultra 4K |
| ------ | ------------------- | ------------- | --------- | -------- |
| `wybuch06` | 15,6 (12,7) | 1,2 (1,2) | 3,8 (3,7) | 5,5 (5,3) |
| `dym` | 12,3 (10,4) | 1,0 (0,8) | 2,4 (2,2) | 2,7 (2,3) |
| `wybuchy8` | 18,7 (12,2) | 1,2 (0,9) | 3,0 (2,7) | 3,4 (3,1) |
| `walkawybuch` / `walkaslup` / `walkadym` | 15,1 / 14,5 / 13,5 | – / – / 1,0 | – / – / 2,7 | – / – / 3,1 |

`wybuchy8` to osiem rozbić o ziemię w jednej chwili, zawieszonych w powietrzu 45–110 m przed kamerą. W grze to się nie zdarza, a limity user uznał za zbyt surowe (D9), więc efekty
nie zostały dla tego ujęcia zmniejszone. W najgęstszym lesie „niska” ma ok. 15,7 ms (o 0,2–0,7 ms więcej, bo rośliny liczą światło ognia).

Pliki: `effects.ts` (wszystko w jednym draw callu, sortowane razem), `effects-material.ts` (shader), `smoke-trail.ts` i `smoke.ts` (smugi i ich poziomy), `smoke-noise.ts`, `explosion.ts`, `debris.ts`,
`ground-marks.ts`, `fire-light.ts`, `frame-depth.ts`, `heat-haze.ts`. Usunięte: `effects-v1.webp` i `effects.py`; `effect-sprites.ts` rysuje już tylko drobiazgi strzelania.
Nowe ujęcia: `walka*`, `dymzatylu`, `dymgora`, `dymslonce`, `slup`, `krater`, `bruzda`, `bruzdastok`, `ogienwoda`, `ogienziemia`, `zadymem`, `zaszarym`, `zawybuchem`. Losowość efektów ma w `gfx-shots` stałe ziarno,
więc zrzuty „przed” i „po” pokrywają się.

Zasady dla następnych etapów:
- **Własny shader oświetlony słońcem ma wołać też `fireGlow`** i mieć `...fireUniforms` (`fire-light.ts`); materiały `three` mają to same.
- **Shader, który czyta głębię w trakcie klatki, woła `frameDepth.ensure` w `onBeforeRender`** i bierze `...frameDepth.uniforms`. Głębię kopiuje pierwszy, kto poprosi.
- Liczba dymów i ognia nie może zależeć od poziomu grafiki (pilnuje `effects.test.ts`); zależeć mogą odłamki, kurz przy ziemi i dokładność shadera.
- Po zmianie modelu samolotu w W14–W16 odłamki wczytują się z `<samolot>-debris-v1.glb` i biorą materiał poszycia z modelu, więc UV muszą zostać wspólne.

Decyzje i pułapki:
- **Smuga to rura cięta płaszczyznami wspólnymi dla sąsiednich odcinków.** Każdy piksel sumuje gęstość między nimi, więc nie ma szwów ani podwójnego dymu, bez względu na kierunek patrzenia.
- Punkty gęstsze niż promień smugi sprawiają, że płaszczyzny się przecinają i słup dymu pęka w trójkąty; stąd rzadkie punkty słupa i kierunek liczony z pięciu punktów.
- **Wzór strzępów musi płynąć z gazem, a smuga grubieje**, więc stary dym przechodzi na drugi, większy wzór. Jeden dawał z daleka prążki.
- Patrząc wzdłuż smugi, zbiera się jej kilkaset metrów; gęstość jest wtedy mniejsza (`END_ON`), inaczej lekko dymiący cel znikałby ścigającemu z oczu.
- Zamiana dwóch klatek animacji na jedną nic nie dała na Radeonie. Pomogło przycięcie obrazków do niepustej części klatki (`frameBounds`).
- Ślad na ziemi nie leży w shaderze wyspy, więc cień góry i drzew bierze z `world.site`; bez tego świecił w lesie na pomarańczowo.

### W14 — Ruchome stery i Spitfire

**Cel:** jeden samolot od początku do końca, łącznie z kodem, żeby W15 i W16 były już tylko pracą w Blenderze.

Przeczytać: `spitfire.py`, `planekit.py`, `plane-lod.ts`, `gear-rig.ts`, `damage.py`, `scripts/plane-models.test.ts`, „Wynik G2c”.

1. Lotki, stery wysokości i kierunku oraz klapy jako osobne węzły na osiach zawiasów (`aileron_L_lod0` itd.) na dwóch bliższych poziomach. Lotka należy do końcówki skrzydła i odpada razem z nią.
2. Szczeliny i krawędzie zamknięte od środka, żeby po wychyleniu nie było widać pustego skrzydła.
3. Atlas 4K dla „ultra” obok 2K dla reszty, w tym samym układzie UV. Drobniejsze nity, zacieki i przetarcia.
4. `control-surfaces.ts`: własny samolot bierze wychylenia ze sterowania, obcy z ruchu odtworzonego ze snapshotów, tak jak `LoadFactorEstimate` dla smug pary. Wychylenia są wygładzone.
   Klapy pokazujemy tylko u własnego samolotu, bo snapshot ich nie niesie.
   Zgodnie z D8 najpierw to, co widać z kamery pościgowej i z 50–300 m: wychylenia sterów i klap, sylwetka, blask na poszyciu. Nity i zacieki 4K dopiero potem.
5. Menu: stery w spoczynku. Wrak: wychylenie zastyga. Powtórka: jak obcy samolot.

**Odbiór:** położenie luf, stref i bryły bez zmian (test); lotki poruszają się we właściwą stronę przy A i D, stery przy W, S, Q, E; uszkodzenia, podwozie i wrak działają; user akceptuje zrzuty.

**Pułapki:** nowy numer pliku modelu oznacza ponowne puszczenie `damage.py`, `debris.py` i `gear_parts.py`. Limity z `plane-models.test.ts` (3 MB, 6 draw calli) trzeba podnieść świadomie, osobno dla 2K i 4K.
Tekstury źródłowe Spitfire'a mają najwyżej 2K, więc zysk z 4K dają linie i nity rysowane przez skrypt.

#### Wynik W14 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Stery na zawiasach | ✅ lotki, stery wysokości i kierunku, klapy na LOD0 i LOD1; w prawdziwym locie D, A, S, W, E, Q ruszają właściwym sterem we właściwą stronę (`--stery`) |
| Obce samoloty i powtórka | ✅ wychylenia odtworzone z ruchu, bez drgań; klapy tylko u siebie |
| Szczeliny zamknięte | ✅ stery mają zaokrąglone noski, klapa wnękę z żebrami |
| Uszkodzenia, podwozie, wrak | ✅ lotka odpada z końcówką skrzydła; po zestrzeleniu wychylenie zastyga, a wrak na ziemi ma stery w spoczynku |
| Położenie luf, stref i bryły | ✅ ±2 cm (`plane-models.test.ts`), oznaczenia zachowane w 100 % |
| Atlas 4K dla „ultra” | ✅ 2,8 MB, ten sam układ UV; różnicę widać dopiero z kilku metrów |
| Widoczność z 300 m | ✅ nad morzem −1 %, na tle lasu +7 % |
| Migotanie linii | do 100 m bez zmian, z 200–300 m wyższe o 8–13 % (rozrzut pomiaru 20–40 %) |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], w nawiasie przed etapem:

| Ujęcie | niska, Radeon 1080p | ultra 4K |
| ------ | ------------------- | -------- |
| `poscig` | 11,6 (11,6) | 2,9 (2,9) |
| `osiemlot`, 8 samolotów | 14,9 (15,2) | 2,8 (2,8) |
| `gestwinaultra` | – | 7,1 (7,1) |

„Średniej” i „wysokiej” nie mierzono: różnią się od „ultra” tylko mniejszym atlasem. Spitfire ma teraz 12 draw calli zamiast 6 (stery) i 33,7 / 7,1 / 1,4 tys. trójkątów, plik 1,5 MB.

Pliki: `control-surfaces.ts` (wychylenia i obroty węzłów), `PlaneAtlas` w `plane-mesh.ts` (podmiana 2K na 4K), `spitfire-v3.glb`, `spitfire-v3-color|orm|normal-4k.avif`, `spitfire-damage-v2.*`, `spitfire-debris-v2.glb`.
Podwozie zostaje w `spitfire-gear-parts-v1.glb`: `gear_parts.py` daje na nowym modelu te same zawiasy i trójkąty. Nowe ujęcia: `stery*`, `lotka`, `ogon`, `klapyspod`.

Co zrobić w W15 i W16:
1. W skrypcie samolotu oznaczyć ściany przez `pk.set_move(…, AILERON | ELEVATOR | RUDDER | FLAP)`, dodać noski (`pk.hinge_nose`) i podać `hinges` do `pk.export_plane`. Zawias biegnie od prawej do lewej (+X), a w sterze kierunku od dołu do góry; od tego zależy strona wychylenia.
   Bf 109 miał lotki i stery jako osobne bryły (W15). Jeśli Zero ma je zlane ze skrzydłem, trzeba je najpierw wyciąć, tak jak klapę w `cut_flap` w `bf109.py`.
   Szczeliny od strony skrzydła zamyka `pk.hinge_cove`.
2. Podział skrzydła (`WING_CUT_X` i `cut` w `damage.py`) przesunąć tuż przed lotkę, inaczej połowa lotki zostanie przy kadłubie.
3. Podbić `MODEL_FILE` i `KIT_VERSION` w `planekit.py`, puścić `damage.py`, `debris.py` i `gear_parts.py`.
4. W `MODEL_SPECS` (`plane-mesh.ts`) wpisać nowe pliki, `throws` i `fineUrl`; w `plane-models.test.ts` `file`, `kit` i `controls`. Reszta testów bierze ścieżki z `planeFiles`.

Decyzje i pułapki:
- **Lotki i stery Spitfire'a były w źródle osobnymi bryłami**, a skrzydło miało pod nimi zamknięte wnęki; wycinać trzeba było tylko klapy, wzdłuż obrysu narysowanego w teksturze.
- Wypieczony cień jest liczony w spoczynku, więc wnękę klapy i noski zaczerniłby całkiem; skrypt daje im własną jasność.
- Atlas 4K to mapy robocze sprzed zmniejszenia, więc nie wydłuża wypieku. AVIF z jakością ok. 60 zacierał nity; jest 76–84.
- 4K wchodzi do tych samych obiektów `Texture` (`dispose`, nowe `source`), dzięki czemu dostają je naraz samoloty, menu i odłamki. Spóźnione pobieranie po zejściu z „ultra” musi zostać odrzucone (`plane-atlas.test.ts`).
- Ster wysokości wychyla się tym mocniej, im bliżej granicy nośności, więc przy dużej prędkości rusza się mniej. Tak jest w prawdziwym samolocie.

### W15 — Bf 109

Jak W14, bez punktów 4 i 5. Dodatkowo sloty na krawędzi natarcia, które wysuwają się przy dużym kącie natarcia. Zdjęcia do porównania: egzemplarz E-3.
Przeczytać: `bf109.py`, wynik W14, „Wynik G2a”.

**Odbiór:** jak W14; oznaczenia bez zmian (D7).

#### Wynik W15 (2026-12-28)

| Kryterium | Wynik |
| --------- | ----- |
| Stery na zawiasach | ✅ lotki, stery i klapy na LOD0 i LOD1; w prawdziwym locie D, A, S, W, E, Q ruszają właściwym sterem we właściwą stronę |
| Sloty | ✅ wysuwają się same powyżej 70 % największej nośności, u siebie i u obcych; w prostym locie i przy szybkim ciągnięciu są schowane |
| Szczeliny zamknięte | ✅ noski na sterach, wnęki w skrzydłach i stateczniku, pod slotem stały nosek skrzydła |
| Uszkodzenia, podwozie, wrak | ✅ z końcówką odpadają lotka, slot i kawałek klapy za podziałem; podwozie bez zmian (te same zawiasy) |
| Położenie luf, stref i bryły | ✅ ±2 cm, oznaczenia zachowane w 100 % |
| Atlas 4K dla „ultra” | ✅ 2,7 MB |
| Widoczność z 300 m | ✅ nad morzem bez zmian, na tle lasu −4 % |
| Migotanie linii | 16 m 7,9 ‰ (było 7,8), 100 m 36 (33), 200 m 63 (57), 300 m 74 (78): w rozrzucie pomiaru |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], w nawiasie przed etapem:

| Ujęcie | niska, Radeon 1080p | ultra 4K |
| ------ | ------------------- | -------- |
| `poscig` | 11,7 (11,8) | 2,9 (2,9) |
| `osiemlot`, 8 samolotów | 14,8 (14,7) | 3,1 (3,2) |
| `gestwinaultra` | – | 7,0 (7,1) |

„Średniej” i „wysokiej” nie mierzono, tak jak w W14. Bf 109 ma 16 draw calli zamiast 6 i 34,4 / 7,5 / 1,4 tys. trójkątów, plik 1,4 MB. Testów 1757.

Pliki: `bf109-v3.glb`, `bf109-v3-color|orm|normal-4k.avif`, `bf109-damage-v2.*`, `bf109-debris-v2.glb`; `slatOpening` w `control-surfaces.ts`. Nowe ujęcia `sloty` i `slotyprzod`,
a `--stery` robi na końcu pętlę bez gazu i podaje `slotyWPetli`.

Decyzje i pułapki:
- **Slot to obrót wokół osi 28 cm pod skrzydłem**, a nie przesunięcie: 16° daje ok. 8 cm w przód i w dół, i wystarcza ten sam `ControlRig`. Progi (70 i 85 % nośności) i łuk są przyjęte na oko.
- **Pełne wychylenia są przyjęte** (lotki 23/11°, ster wysokości 30/28°, kierunku 28°, klapy 42°): pewnych danych dla wersji E nie udało się znaleźć, wartości lotek podaje tylko wpis na forum.
- Klapa sięga 47 cm za podział skrzydła, a slot zaczyna się zaraz za nim, więc podziału nie dało się przesunąć. Dalszy kawałek klapy ma własny węzeł `flap_*_outer`.
- **Lotki i stery były jednak w źródle osobnymi bryłami** (punkt 1 w „Wyniku W14” mówił inaczej). Zero trzeba sprawdzić tak samo, zanim zacznie się ciąć.
- Skrzydło jest pod lotkami otwarte, więc doszła `pk.hinge_cove`: nieruchoma wnęka z zaślepionymi końcami, liczona z grubości skrzydła, a nie steru.
- **Stateczniki poziome siedzą w siatce skrzydeł**: pierwsza klapa zabrała ze sobą ich kawałek, co widać dopiero po wychyleniu. Pilnuje tego test (część steru najwyżej 1 m od zawiasu).
- Długie trójkąty źródła trzeba ciąć na całej długości; ograniczenie cięcia do okolicy slotu zostawiało strzępy.
- Ukryte noski i wnęki podwajały zestaw uszkodzeń, więc `damage.py` je wyrzuca. Spitfire dostanie to przy następnej przebudowie.

### W16 — Zero

Jak W15, bez slotów. Lotki Zera sięgają prawie do końcówki, a podział linii jest już w `zero.py` (`HINGE_C`, `AILERON_X`, `FLAP_X`).
Przeczytać: `zero.py`, wynik W14, „Wynik G2b”.

**Odbiór:** jak W14; malowanie z 1940 r. bez zmian (D7).

#### Wynik W16 (2026-12-29)

| Kryterium | Wynik |
| --------- | ----- |
| Stery na zawiasach | ✅ lotki, stery wysokości i kierunku, klapy na LOD0 i LOD1; w prawdziwym locie D, A, S, W, E, Q ruszają właściwym sterem we właściwą stronę |
| Obce samoloty | ✅ wychylenia z ruchu, bez drgań (najwyżej 0,0002 na klatkę) |
| Szczeliny zamknięte | ✅ noski na sterach, wnęki i ścianki po stronie skrzydła, statecznika i kadłuba; pod klapą wnęka z żebrami w niebieskozielonym lakierze |
| Uszkodzenia, podwozie, wrak | ✅ lotka odpada z końcówką skrzydła; podwozie bez zmian (te same zawiasy) |
| Położenie luf, stref i bryły | ✅ ±2 cm |
| Malowanie z 1940 r. | ✅ bez zmian; numer „3-112” przechodzi przez zawias, więc przy wychyleniu steru kierunku rozdziela się na dwie części |
| Atlas 4K dla „ultra” | ✅ 2,3 MB |
| Widoczność z 300 m | ✅ nad morzem −1 %, na tle lasu −4 % |
| Migotanie linii | 16 m 2,3 ‰ (było 2,1), 100 m 14 (14), 200 m 31 (29), 300 m 32 (49): w rozrzucie pomiaru |
| Akceptacja zrzutów | ⏳ user |

Czas klatki [ms], w nawiasie przed etapem:

| Ujęcie | niska, Radeon 1080p | ultra 4K |
| ------ | ------------------- | -------- |
| `poscig` | 12,8 (12,6) | 2,9 (2,9) |
| `osiemlot`, 8 samolotów | 14,8 (15,1) | 2,8 (2,8) |
| `gestwinaultra` | – | 7,1 (7,2) |

„Średniej” i „wysokiej” nie mierzono, tak jak w W14. Zero ma 12 draw calli zamiast 6 i 39,6 / 6,7 / 1,4 tys. trójkątów (limit LOD0 to 40), plik 1,5 MB. Testów 1757.

Pliki: `zero-v3.glb`, `zero-v3-color|orm|normal-4k.avif`, `zero-damage-v2.*`, `zero-debris-v2.glb`. Do `planekit.py` przeszły wspólne `split_flap` (klapa krokodylowa, dotąd w `spitfire.py`),
`rib` i `nudge` (z `bf109.py`), doszło `bisect_box`; geometria Spitfire'a i Bf 109 wychodzi z nich taka sama.

Decyzje i pułapki:
- **W źródle Zera nie było żadnych szczelin**: cały płatowiec to jedna skorupa, więc wszystkie stery są wycięte wzdłuż linii, które skrypt wcześniej tylko rysował.
- **Zawias steru wysokości jest teraz prosty** (z = −3,69 m). Narysowana linia była skośna, a obie połówki siedzą na wspólnym wale, więc nie miałyby jak się obracać. Linia przesunęła się najwyżej o 5 cm, a nasada steru o 6 cm od kadłuba.
- **Podział skrzydła przeszedł z 3,2 na 2,59 m**, między klapę a lotkę, żeby lotka odpadała w całości. Urwana końcówka jest więc o 0,6 m dłuższa niż dotąd; to tylko obraz.
- **Pełne wychylenia są przyjęte** (lotki 25/18°, ster wysokości 30/22°, kierunku 30°, klapy 60°): źródła z liczbami dla A6M2 nie udało się znaleźć.
- Lotki Zera przy ok. 340 km/h wychylają się do 70 %, a przy większej prędkości jeszcze mniej: to usztywnienie z fizyki, a nie błąd.

### W17 — Odbicia, strojenie i domknięcie

1. Szyby i lakier odbijają prawdziwą wyspę, morze i chmury: mapa otoczenia odświeżana po kawałku wokół oglądanego samolotu („wysoka” i „ultra”). Rysy i odblask na owiewce.
2. Scena menu w nowym świetle: sprawdzić wszystkie ujęcia `menu*`, w razie potrzeby ponowny wypiek `apron.py`.
3. Pełny pomiar §4: cztery poziomy, najgorsze ujęcia, 10 samolotów (5 na 5), Radeon na „niskiej”. Dostrojenie presetów.
4. Czas wczytywania i pamięć karty na „ultra”, długi mecz bez narastania pamięci.
5. Zrzuty „przed i po” całego projektu z tych samych ujęć co §3. Uzupełnienie dokumentacji.

**Odbiór:** budżety z §4 spełnione i wpisane; user akceptuje całość w locie.

#### Wynik W17 (2026-12-29)

| Kryterium | Wynik |
| --------- | ----- |
| Lakier i szyby odbijają wyspę, morze i chmury | ✅ „wysoka” i „ultra”; kostka odbić narysowana jako tło różni się od prawdziwego widoku o 3–11 na 255, obrócona o 90° zwykle o 15–70 (nowe `--odbicia`) |
| Rysy i odblask na owiewce | ✅ na każdym poziomie: łuki drobnych rys wokół odblasku słońca, widoczne z kilku metrów |
| Scena menu | ✅ 7 ujęć × 3 samoloty; piasek stanowiska był żółtszy od wydm, wystarczyło przybarwienie (`SAND_TINT`), bez ponownego wypieku |
| Budżet klatki §4 | 🟡 spełniony wszędzie oprócz `wybuchy8` na „niskiej”: 18,3 ms przy limicie 16,7, tyle samo co przed etapem. To sztuczny test ośmiu rozbić w jednej chwili, a mniej dymu na słabszej karcie dawałoby przewagę (D6) |
| Budżet pobierania §4 (ponad 17,1 MB sprzed v3) | „niska” +2,9 z 3 MB, „średnia” +10,7 z 8 🟡, „wysoka” +23,5 z 25, „ultra” +66 z 300 |
| Pamięć karty na „ultra” | ✅ 4,4 GB w 4K z 10 samolotami (limit 10); „wysoka” 1,6 GB w 1440p |
| Długa gra bez narastania pamięci | ✅ 10 minut walki 8 samolotów na „ultra” (nowy mecz w połowie): od 3. minuty stale 3,75 GB na karcie i 112–113 MB sterty; 4 mecze ze zmianą poziomu bez przyrostu |
| Czas do menu, pierwsze wejście | ✅ „wysoka” 13,2 → 7,5 s, „ultra” 13,5 → 9 s, „niska” bez zmian (ok. 6,7 s); przed v3 było 2 s |
| Widoczność wroga (`z300`, `z300las`, `z200cale`, trzy samoloty) | ✅ różnica najwyżej 1,3 % |
| Zmiana poziomu, utrata kontekstu, tryb logarytmiczny | ✅ w przeglądarce |
| Akceptacja zrzutów, ocena w locie | ⏳ user |

Czas klatki [ms] z 10 samolotami (5 na 5), przed etapem → po. Do „po” trzeba doliczyć ścianę odbić (0,15 na RTX, zero na „niskiej” i „średniej”) i jak dotąd fale (0,26 na RTX, 0,6 na Radeonie):

| Ujęcie | niska, Radeon 1080p | średnia 1440p | wysoka 1440p | wysoka 4K | ultra 1440p | ultra 4K |
| ------ | ------------------- | ------------- | ------------ | --------- | ----------- | -------- |
| limit | 16,7 | 1,5 | 5 | 10 | 5 | 10 |
| `poscig` | 11,9 → 11,6 | 0,91 → 0,94 | 1,45 → 1,41 | 2,51 → 2,44 | 1,76 → 1,71 | 2,94 → 2,86 |
| `osiemlot` | 14,3 → 14,5 | 1,03 → 1,02 | 1,54 → 1,44 | 2,55 → 2,48 | 1,71 → 1,60 | 2,88 → 2,76 |
| `wchmurze` | 10,9 → 11,0 | 0,92 → 0,92 | 1,49 → 1,45 | 2,81 → 2,76 | 1,81 → 1,77 | 3,39 → 3,31 |
| `wybuchy8` | **18,2 → 18,3** | 1,21 → 1,20 | 1,66 → 1,59 | 3,38 → 2,95 | 1,95 → 1,85 | 3,52 → 3,35 |
| `gestwina` | 9,3 → 9,3 | 1,34 → 1,32 | 3,09 → 3,09 | 5,41 → 5,06 | **5,36 → 4,64** | 7,61 → 7,07 |
| `gestwinaultra` | 9,2 → 9,2 | 0,90 → 0,94 | 1,94 → 1,84 | 3,40 → 3,38 | 4,90 → 4,20 | 7,10 → 6,65 |
| `gestwinaniska` | 16,0 → 15,8 | 1,36 → 1,33 | 3,13 → 2,83 | 4,80 → 4,80 | 4,59 → 4,38 | 7,20 → 6,71 |
| `menu` | 13,8 → 13,0 | – | 1,55 → 1,49 | – | – | 3,26 → 3,24 |

Cały projekt na ujęciach z §3 (RTX, 1080p, jeden bot), commit `12b8737` → W17:

| Ujęcie | przed v3, wysoka | teraz, wysoka | teraz, ultra |
| ------ | ---------------- | ------------- | ------------ |
| `poscig` | 0,39 | 1,00 | 1,26 |
| `gorablisko` | 0,34 | 1,01 | 1,26 |
| `lasblisko` | 0,41 | 1,45 | 2,95 |
| `las` | 0,47 | 1,44 | 2,72 |
| `wchmurze` | 0,39 | 0,99 | 1,24 |
| `chmury` | 0,25 | 0,70 | 0,76 |
| `chmurygora` | 0,35 | 1,01 | 1,27 |
| `wybuch06` | 0,42 | 1,63 | 2,59 |
| `zestrzelenie` | 0,36 | 0,96 | 1,11 |

Co powstało: `surroundings.ts` (kostka odbić), `plane-glass.ts` (szyba), `pipeline.warmUp`, w presetach `surroundingsPx`, a w `gfx-shots.mjs` ujęcia `odbicia*`, `lustro*`, `rysy*` oraz `--odbicia`, `--wczytywanie`, `--pamiec` i `--minuty`.

Decyzje i pułapki:
- **Kostka zmienia tylko odbicie, a światło rozproszone zostaje z mapy nieba.** Prawdziwe otoczenie przyciemniłoby spody samolotów nad morzem, a wróg byłby na „ultra” inaczej widoczny niż na „niskiej” (D6).
- Co klatkę rysuje się jedna ściana z sześciu i wtapia w 35 % w poprzednią; po skoku o ponad 150 m wszystkie naraz. W odbiciach są wyspa, morze, niebo i chmury z mapy cieni; drzew, budynków i innych samolotów nie ma.
- **Nowy obiekt w odbiciach oznacza się `showInReflections`, a materiał, który ma odbijać otoczenie, `reflectSurroundings`** (po ustawieniu `onBeforeCompile`). Jego shader nie może zależeć od położenia głównej kamery inaczej niż przez `cameraPosition`.
- **Kamera pomocnicza musi widzieć słońce**, choć nic go tam nie potrzebuje: liczba świateł sceny wybiera wersję każdego shadera, więc bez niego karta kompilowała wyspę i morze po raz drugi.
- **Przy pierwszym wejściu 10,6 z 13 s zajmowała kompilacja shaderów jeden po drugim**, a grafika tytułowa znikała dopiero dzięki limitowi 12 s. Teraz gra czeka na wczytanie sceny, zleca wszystkie shadery naraz (`warmUp`) i dopiero wtedy rysuje. Nowy `FullScreenPass` dołącza do tego sam.
- **„Ultra” przekraczała limit w `gestwina`** (5,36 ms), czego W10 nie pokazało, bo mierzyło tam tylko `gestwinaultra`. Progi drzew spadły z 55/130/500 na 45/110/450 m; na nowych progach powierzchnia drzew różni się o 1–3 % (`--lod`). Każdy poziom mierzyć na wszystkich trzech `gestwina*`.
- **Na „niskiej” rozgrzewki nie ma.** Skracała start tylko o 1 s, a po niej menu na Radeonie rysowało się zwykle o 1,2 ms dłużej, choć shadery były te same; wygląda to na sprawę sterownika, przyczyny nie ustalono.
- „Niska” ma daleki próg drzew 110 zamiast 130 m, co dało ok. 0,4 ms w najgęstszym miejscu. Bliskiego (25 m) skrócić się nie da: podmiana byłaby widoczna, pilnuje test.
- Wygładzanie krawędzi 2× zamiast 4× dało na Radeonie 0,7–1,8 ms, za mało, żeby psuć obraz „niskiej”.

---

### Po W17: wygasły wulkan (2026-12-29)

Życzenie usera: na górze ma nie być widać lawy ani rdzy, bo wulkan wygasł setki lat temu. Zastępuje to opis lawy i żużlu z W4 i W5.

- Z rzeźby zniknęły jęzory lawy (także ich fałdy w mapie wypukłości), a z materiałów czerwony żużel (`cinder`); zostało siedem materiałów. Pod śniegiem leży szary piarg, a murawa wchodzi na niego płatami do ok. 800 m n.p.m.
- Kolizje i linia brzegu bez zmian. Rysowany grunt zmienił się o kilka metrów tam, gdzie leżała lawa.
- Nowe pliki: `island-height-v2`, `island-cover-v2`, `island-normal-*-v3`, `island-masks-v3` (kanał B jest wolny), `island-light-v4`. Pobieranie na „wysokiej” mniejsze o ok. 1,2 MB, na „ultra” o ok. 3,5 MB.
- **Las rośnie teraz także na dawnych jęzorach, a zmiana mapy skał losuje zagajniki od nowa.** Pierwszy układ przekraczał limit „ultra” w 1440p (6 ms), więc ziarno (`SEED` w `forest-layout.ts`) wybrano z czterdziestu tak, żeby najgęstsze
  miejsce było jak najrzadsze, a testy lasu przechodziły (przy jednym z ziaren drzewo rosło 4 m od obiektu na ziemi). Po następnej zmianie masek zrobić to samo i wyznaczyć ujęcia `gestwina*` i `skraj`.
- Najdłuższa klatka w lesie (Spitfire i 7 botów): „niska” na Radeonie z procesora 15,3 ms, „wysoka” w 1440p 3,0, „ultra” 7,6 w 4K i 4,9–5,1 w 1440p (🟡 równo na limicie 5 ms; poprzedni układ lasu miał w swoim najgorszym miejscu też 5,1).
- Sam wierzchołek (od ok. 1200 m n.p.m., góra ma 1299 m) jest cały skuty śniegiem i lodem, a niżej na stromiznach wystaje grunt, tym rzadziej, im wyżej (`cap`, `cling` i `ice` w `island-material.ts`). Czapę zwartą od 800 m user odrzucił jako zbyt jednorodną.
- ⏳ user: akceptacja zrzutów (`wyspa`, `wyspabok`, `gorablisko`, `przelot`, `dolina`).

## 7. Pomiary i zrzuty

```bash
# stałe ujęcia i czas klatki; <katalog> poza repo
node tools/gfx-shots.mjs --out <katalog> --planes spitfire --quality high --size 2560x1440 --ms --shots poscig,wyspa,gorablisko
# zintegrowana karta, tylko „niska”
node tools/gfx-shots.mjs --out <katalog> --quality low --size 1920x1080 --igpu --ms --shots gestwina,wybuchy8,wchmurze
# najgorszy przypadek z ośmioma samolotami
node tools/gfx-shots.mjs --out <katalog> --quality high --bots 7 --ms --shots osiemlot,gestwina
# drzewa, krzewy i głazy z bliska (strona flora.html zamiast gry)
node tools/gfx-shots.mjs --rosliny --out <katalog> --size 1920x1080
# stery w prawdziwym locie: klawisze po kolei i praca sterów botów
node tools/gfx-shots.mjs --stery --shots none --out <katalog> --planes spitfire --bots 3
# wybuchy, odłamki i krater z bliska (strona blasts.html)
node tools/gfx-shots.mjs --wybuchy --out <katalog> --size 1920x1080 --quality ultra
# efekty tak, jak widać je w walce: z kilkuset metrów
node tools/gfx-shots.mjs --out <katalog> --planes spitfire --quality high --size 1920x1080 --shots walkawybuch,walkaslup,walkadym,walkarozpad,walkaplusk
```

- 21 ujęć ze zrzutami i pomiarem trwało na RTX 5070 Ti 22 s. Komplet „przed” zrobić na początku etapu, zanim zmieni się kod.
- Pomiarów czasu nie puszczać równolegle z niczym innym, bo wynik przestaje być wiarygodny. `typecheck`, testy i `lint` można uruchomić razem.
- Nowe ujęcia dopisywać do `SHOTS` w `gfx-shots.mjs`, żeby następne etapy mierzyły to samo.

## 8. Ryzyka

| Ryzyko | Zabezpieczenie |
| ------ | -------------- |
| Etap nie mieści się w jednym oknie kontekstu | Zamknąć działającą część, resztę dopisać jako etap z literą (np. W7b). Najbardziej narażone: W1, W5, W7, W14 |
| Gra wolniejsza na „niskiej” przez bufor HDR | Pomiar w W1 na Radeonie, zanim cokolwiek na nim stanie. Gdy limit pęknie, „niska” rysuje wprost na ekran jak dziś |
| Gracz rozbija się o niewidzialny grunt albo wlatuje w skałę | Limity z §5 pkt 2 pilnowane testem |
| Poziom grafiki daje przewagę | D6: porównanie krycia chmur i dymu między poziomami w W7 i W13 |
| Poświata i mgła chowają wroga | Porównanie `z300`, `z300las`, `z200` w W2, W3, W7 i W8 |
| Tekstury 4K przepełniają pamięć karty | Limit 10 GB na „ultra” (§4), pobieranie tylko na tym poziomie |
| Rozrost repo i obrazu frontu | Surowe tekstury i symulacje poza repo, w `assets-src/` tylko to, czego skrypt nie pobierze lub nie policzy sam |
| Zmiana wersji `three` psuje bufor i sortowanie | Nie podbijać `three` w trakcie projektu |

## 9. Poza zakresem

Pora dnia i pogoda, zmiana kształtu i wielkości wyspy, kolizje z drzewami i obiektami, kokpit z pierwszej osoby, nowe samoloty, nowe zniszczenia terenu
wpływające na lot, WebGPU, nowe fale i woda od zera.

## 10. Definicja ukończenia

- [ ] W1–W17 zamknięte ✅, zrzuty każdego etapu zaakceptowane przez usera
- [x] Budżety z §4 zmierzone na RTX 5070 Ti i Radeonie z procesora (wyjątki: „Wynik W17”)
- [x] Bez zmian w `packages/server`, protokole, `REPLAY_VERSION` i wynikach botów
- [x] `assets/LICENSES.md` i ekran „Autorzy” aktualne
- [ ] Ocena usera w locie: walka nad wyspą, przelot przez chmurę, lądowanie, oglądanie powtórki
