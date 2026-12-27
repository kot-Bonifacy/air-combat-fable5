# Grafika v2 — renderer + assety z Blendera

**Status: wszystkie etapy G0–G6 ukończone, zrzuty zaakceptowane przez usera (ostatnie 2026-12-24). Zostaje pomiar usera
na laptopie (§9). G7 (strzelanie, 2026-12-25), G8 i G9 (woda, 2026-12-26) dodane później; czekają na akceptację zrzutów.** Kolejność zmieniona na życzenie usera 2026-12-23: samoloty przed lasem, patrz „Kolejność” w §6. Kierunek
zatwierdzony przez usera 2026-12-23 (decyzje w §2). Realizacja w etapach
**G0–G6**, jeden etap = jedna sesja. Zmiany G0–G6 są czysto klienckie: bez protokołu (zostaje v10), bez
`packages/shared` i bez serwera. Deploy samego frontu.

---

## 1. Cel

Gra ma wyglądać wyraźnie lepiej i jednocześnie działać na słabszym sprzęcie: **60 fps w 1080p na laptopie
ze zintegrowaną grafiką** (preset „niski"). Blender robi to, w czym jest dobry: czyści i odchudza modele,
wypieka światło i tekstury, renderuje chmury i wybuchy. Błędy renderera naprawiamy w kodzie, bo żaden
model ich nie przykryje.

## 2. Decyzje

| #  | Temat | Decyzja usera |
| -- | ----- | ------------- |
| D1 | Zakres | Renderer (kolory, tone mapping, cienie) wchodzi do projektu jako etap G0. Kolory akceptowane w fazie 20 wyraźnie się zmienią. |
| D2 | Sprzęt | 60 fps w 1080p na zintegrowanej grafice, ale tylko na jakości niskiej; cienie do wyłączenia. Domyślna jest wysoka, dla nowoczesnych kart dedykowanych (**user, 2026-12-27**; wcześniej średnia). |
| D3 | Oznaczenia | **Swastyka na Bf 109 i na grafice tytułowej ZOSTAJE** (realizm). Każde przemalowanie lub wypiek tekstur ma ją zachować. |
| D4 | Zero | Jasnoszare malowanie z 1940 r., bez podwieszanego zbiornika. |
| D5 | Wyspa | Kilka nowych obiektów w ostatnim etapie, sama dekoracja bez kolizji. |
| D6 | Detal samolotów | Samoloty są zbyt uproszczone, zwłaszcza Bf 109. Dorabiamy detal na obecnej bryle E-3, przed lasem: Bf 109, potem Zero, na końcu Spitfire. |

## 3. Stan wyjściowy (zmierzony 2026-12-23, RTX 5070 Ti, ok. 1600×900)

| Co | Pomiar |
| -- | ------ |
| Trójkąty na klatkę | **9,29 mln** (1 bot), 10,07 mln (7 botów) |
| w tym las | ok. 9,3 mln (300 drzew × średnio 31 tys.), bez LOD i bez cullingu |
| Draw calle na klatkę | 178 (Bf 109 + 1 bot), 265 (Spitfire + 1 bot), 374 (Zero + 7 botów) |
| FPS | ok. 160; na tym sprzęcie problemu nie widać |
| Pobieranie modeli i tekstur | ok. 43 MB (Spitfire 15,6; drzewa 11,8; tekstury 9,4; Zero 3,6; Bf 2,7) |

| Model | Trójkąty | Meshe | Tekstury | Wady |
| ----- | -------- | ----- | -------- | ---- |
| Spitfire | 41,7 tys. | **120** | 9 (do 2K, PNG) | bez kompresji, otwarte wnęki kół, kółko ogonowe widoczne w locie |
| Bf 109 | **374 tys.** | 43 | 19 × 1K | 337,6 tys. trójkątów to rury wydechowe, w dodatku ukryte; wnęki kół białe |
| Zero | 187 tys. | 6 | 11 × 2K | zieleń późnowojenna, zbiornik podwieszany, śmigło i kołpak w jednym meshu |

### 3.1 Błędy i braki renderera

1. **Niebo i woda bez kodowania sRGB** (`world.ts`, `createSkyDome` i `createOceanWater`). Shadery piszą kolor
   liniowy wprost do `gl_FragColor`; teren koduje go ręcznie. Dowód: horyzont `0xddd8c6` ma na ekranie
   [184,175,144], czyli dokładnie wartość liniową, zamiast [221,216,198]. Dlatego mgła na wyspie jest jaśniejsza
   niż niebo za nią, a morze prawie czarne. Próba z `#include <colorspace_fragment>` w obu shaderach to potwierdziła.

2. **Brak tone mappingu.** Obejściem jest `forceMetallic` w `plane-mesh.ts`: Bf 109 i Zero wyglądają jak
   polerowana blacha, a ich mapy szorstkości i metaliczności są wyrzucane.
3. **Odbicia z wnętrza pokoju.** `scene.environment` to `RoomEnvironment`, więc samoloty odbijają studio, nie niebo.
4. **Brak cieni**, także rzucanych przez górę. Przy słońcu 24,8° w cieniu powinno leżeć 17% lądu.
5. **Dym i wybuchy to kwadraty**: `PointsMaterial` bez tekstury.
6. **`setPixelRatio(devicePixelRatio)` bez limitu**: na laptopie HiDPI nawet 4× więcej pikseli.

### 3.2 Próby wykonalności w Blenderze 5.3

| Próba | Wynik |
| ----- | ----- |
| Wydechy Bf 109: scalenie + `DECIMATE` 0,012 | 337 560 → 4 049 trójkątów, kształt zachowany; materiał do poprawy (za biały) |
| Cały Bf 109 bez podwozia, WebP + Draco | 35,4 tys. trójkątów, **0,94 MB** (było 2,72) |
| Spitfire scalony po materiałach, WebP + Draco | 120 → **3** meshe, **1,49 MB** (było 15,6) |
| Wypiek światła wyspy z heightmapy gry | 1024², ok. 2 s; obszar cienia zgodny z niezależnym rachunkiem (17%) |
| Zbiornik Zero | **zrośnięty z kadłubem** (jedna wyspa siatki), trzeba go wyciąć ręcznie i załatać brzuch |

## 4. Budżety

| Metryka (8 samolotów, widok na wyspę) | Dziś | Cel |
| ------------------------------------- | ---- | --- |
| Trójkąty na klatkę | 10,07 mln | **≤ 600 tys.** |
| Draw calle | 374 | **≤ 200** |
| Pobieranie modeli i tekstur | ok. 43 MB | **≤ 20 MB** |
| FPS, zintegrowana grafika, preset niski | niezmierzone | **≥ 60** |

| Asset | LOD0 | LOD1 | LOD2 | Plik |
| ----- | ---- | ---- | ---- | ---- |
| Samolot | ≤ 40 tys. (do 150 m) | ≤ 8 tys. (do 600 m) | ≤ 1,5 tys. | ≤ 3 MB (tekstury 2K), ≤ 6 draw calli |
| Drzewo | ≤ 3 tys. (do 220 m) | ≤ 500 (do 900 m) | impostor, 4 trójkąty | ≤ 1 MB na gatunek |
| Stanowisko AA | ≤ 6 tys. | ≤ 800 | — | ≤ 0,7 MB |

Progi odległości są punktem startu do strojenia na zrzutach. Limit pliku samolotu podniesiony z 2 na 3 MB pod
detal z G2; żeby całość zmieściła się w 20 MB, tekstury terenu (9,4 MB) trzeba w G1 przepakować do WebP.

**Presety jakości** (wybór w lobby, `localStorage`, PL/EN):

| | niski | średni (domyślny) | wysoki |
| -- | -- | -- | -- |
| Limit `pixelRatio` | 1 | 1,5 | 2 |
| Cienie samolotów | wył. | 1024² | 2048² |
| Drzewa (zagęszczone na życzenie usera po G1; plan: 300 / 1 500 / 3 000) | 5 000 | 12 000 | 16 000 |
| Światło wypieczone na wyspie | tak | tak | tak |

## 5. Zasady pipeline'u

- **Skrypty** w `tools/blender/*.py`, uruchamiane w tle z `--python-exit-code 1`. Ręcznie edytowane sceny
  `.blend` w `assets-src/`. Każdy plik wynikowy ma dać się odtworzyć jednym poleceniem.
- **Źródła poza `assets/`.** To `publicDir` Vite, więc dziś do obrazu frontu trafia ok. 170 MB surowych modeli.
  Przenosimy je do `assets-src/` razem z plikami `license.txt`.
- **Eksport**: GLB, WebP q88, Draco. Dekoder jest już w `assets/draco/`.
- **Osie**: w Blenderze nos w −Y, góra +Z, lewe skrzydło +X. Po eksporcie daje to układ gry (+Z nos, +Y góra,
  +X lewe). Transformacje zaaplikowane, skala w metrach, oś śmigła równoległa do +Z.
- **Nazwy węzłów znaczące**: `airframe`, `glass`, `prop_blades`, `prop_spinner`, `prop_disc`, `wing_L_outer`,
  `wing_R_outer`, z sufiksem `_lod0/1/2`. Znika zgadywanie po `Cube036` i materiałach.
- **Nowa nazwa pliku przy każdej zmianie modelu** (`spitfire-v2.glb`). nginx cache'uje `/models/` na 30 dni,
  więc pod starą nazwą gracze nie zobaczą nowej wersji.
- **Licencje**: modele CC-BY można przerabiać. Kolumna „Zmiany" w `assets/LICENSES.md` aktualizowana w tym
  samym commicie; atrybucja w lobby zostaje.

## 6. Etapy

### G0 — Renderer i narzędzia pomiarowe (bez Blendera)

1. `tools/gfx-shots.mjs`: headless Chrome przez CDP, stałe ujęcia (pościg, z bliska, spód, wyspa, nisko nad lasem)
   i licznik trójkątów oraz draw calli. Zapis stanu „przed".
2. `#include <tonemapping_fragment>` i `<colorspace_fragment>` w shaderach nieba, wody i terenu; ręczne sRGB
   w terenie znika.
3. `NeutralToneMapping` (najmniej zmienia barwy malowania), potem korekta słońca, mgły, wody i zieleni.
4. Mapa otoczenia z własnego nieba (`pmrem.fromScene`) zamiast `RoomEnvironment`. Zero bajtów do pobrania.
5. Presety jakości i limit `pixelRatio`.
6. Pomiar `reversedDepthBuffer` zamiast `logarithmicDepthBuffer`. Zapis głębi w shaderze wyłącza wczesny test
   głębi, co boli na zintegrowanej grafice. Zmieniamy tylko, jeśli brzeg wyspy nie zacznie migotać.

**Odbiór:** piksel horyzontu równy barwie mgły (±3), brak widocznej granicy mgła/niebo, brzeg bez migotania,
user akceptuje nowe kolory na zrzutach przed/po.

#### Wynik G0 (2026-12-23)

| Kryterium | Wynik |
| --------- | ----- |
| Horyzont = mgła ±3 | ✅ niebo [212,208,191], morze [215,210,192], mgła [215,210,192] |
| Brzeg bez migotania | ✅ 0–4 px na klatkę z 1,44 mln (stary bufor 0–1, zwykły 24-bitowy ok. 110) |
| Akceptacja kolorów | ✅ user, 2026-12-23 (farba Bf 109 do poprawy w G2a) |

**Pomiar na zintegrowanej grafice jest możliwy w sesji.** Ten komputer ma Radeona w procesorze (Ryzen 7
9800X3D, 2 jednostki obliczeniowe, słabszy niż typowa grafika laptopowa); włącza go `--igpu`. Czas klatki
w 1080p, 1 bot, przed zmianą bufora głębi i po niej:

| Ujęcie | log, cała scena | odwrócony, cała scena | log, bez lasu | odwrócony, bez lasu |
| ------ | --------------- | --------------------- | ------------- | ------------------- |
| wyspa | 79,1 ms | 73,3 ms | 50,4 ms | 44,8 ms |
| nisko nad lasem | 70,4 ms | 56,9 ms | 39,1 ms | 26,4 ms |

**Wniosek dla celu D2: sam las nie wystarczy.** Las to ok. 30 ms, a teren kolejne 25–45 ms (samo morze: 3 ms,
chmury: poniżej 1 ms). Cel 60 fps to 16,7 ms na wszystko. Shader terenu czyta teksturę 24 razy na piksel
(4 warstwy × 3 osie × 2 skale), także warstwy o zerowej wadze. Do G1 trzeba dołożyć pomijanie takich warstw
i uproszczenie na presecie niskim.

Decyzje i pułapki:
- **Mgła three działa PO tone mappingu i w sRGB**, więc jej barwa to horyzont przeliczony na CPU
  (`tone-mapping.ts`). Własne shadery używają teraz tych samych chunków mgły co materiały three.
- **Słońce ×π dla materiałów three**: dzielą światło przez π, a shader terenu nie. Wcześniej samoloty i drzewa
  dostawały 3× mniej słońca niż ziemia. `AmbientLight` usunięty, światło rozproszone daje mapa nieba.
- **`forceMetallic` usunięty już tutaj, nie w G3.** Przy mapie z nieba farba udająca metal odbijała ciemne morze
  i spody samolotów były prawie czarne. Bf 109 ma stałą szorstkość 0,5, bo jego mapa daje lustro.
- **`reversedDepthBuffer` włączony**, z powrotem do logarytmicznego bez `EXT_clip_control`. `polygonOffset` wody
  usunięty: przy starym buforze nie działał, przy nowym przesuwał linię brzegu. Bliska płaszczyzna 0,5 → 1 m.
- **Presety różnią się na razie tylko limitem `pixelRatio`** (sprawdzone na ekranie 2×: 1600×900, 2400×1350,
  3200×1800). Na zwykłym ekranie wyglądają tak samo, dopóki G1 i G3 nie dodadzą drzew i cieni.
- Drzewa nad lasem są pod słońce ciemne; poprawi to G1 razem z nowymi modelami.

Powtórzenie pomiaru: `node tools/gfx-shots.mjs --out <katalog> [--igpu --ms] [--brzeg]` (ok. 10 s na samolot).

### G2a — Bf 109: detal (ukończone)

**Powód (user, 2026-12-23):** „grafiki samolotów są zbyt uproszczone, zwłaszcza bf109". Zbliżenia
(`node tools/gfx-shots.mjs --shots detal`) i tekstury źródłowe pokazują, że to wada modelu:

| Samolot | Co ma | Czego brakuje |
| ------- | ----- | ------------- |
| Spitfire | linie blach, nity, klapki, wydechy | kółko ogonowe wystaje, słabe śmigło |
| Zero | zadrapania, odpryski, osłona silnika | linii blach i nitów |
| Bf 109 | farba z plamami | linii blach i nitów, wydechów (ukryte), wnętrza kabiny i pilota |

Mapa normalnych Bf 109 to losowe prostokąty bez układu blach, więc nie ma czego z niej odzyskać. **Modelu nie
podmieniamy:** sensowne znalezione na Sketchfabie modele CC-BY to późniejsze wersje F i G/K (zaokrąglone końcówki
skrzydeł, inny nos), a gra ma E-3; modele opisane jako War Thunder odpadają przez prawa autorskie.

1. **Naprawa po G0:** stała szorstkość 0,5 (`paintRoughness`) spłaszczyła farbę, a mocniejsze słońce wybieliło
   żółty nos. Szorstkość i metaliczność wracają jako mapy: odpryski błyszczą jak metal (maska jest w źródłowych
   `*_specularGlossiness.png`), reszta matowa. `paintRoughness` znika. Żółć nosa ciemniejsza i nierówna.
2. **Blachy:** linie podziału i nity w miejscach zgodnych z prawdziwym E-3 (wręgi, podłużnice, żebra, dźwigar,
   pokrywy silnika, sloty, klapy, lotki). Skrypt rysuje je we współrzędnych modelu i wypieka przez istniejące UV
   do normalnych, AO i lekkiego zabrudzenia. Losowe prostokąty znikają z mapy normalnych.
3. **Nos:** widoczne wydechy (337,6 tys. → ok. 4 tys. trójkątów, próba w §3.2) z ciemnym metalem i okopceniem
   za nimi, wyloty MG 17, wlot powietrza, chłodnice. Lufy MG FF w skrzydłach z śladami prochu.
4. **Kabina:** pilot (ok. 800 trójkątów), fotel, tablica przyrządów, celownik; szyba z odbiciami.
5. **Czyszczenie i LOD** wg §5: nazwy węzłów, scalone meshe, LOD-y, zamknięte wnęki kół, podwozie poza plikiem;
   śmigło jako osobne łopaty, kołpak i tarcza rozmycia.
6. `plane-mesh.ts`: `THREE.LOD` i uproszczony `ModelSpec` dla nowych plików; stara ścieżka zostaje, dopóki
   korzystają z niej Zero i Spitfire. Zwęglanie i śmigło muszą działać na każdym LOD.

Tekstury 2K (dziś 1K) ze źródeł 4K. Oznaczenia, w tym swastyka, bez zmian (D3): po wypieku porównać je ze źródłem.

**Odbiór:** user akceptuje zrzuty z czterech stron i zbliżenie `detal` obok Spitfire'a; blachy i nity czytelne
z kamery pościgowej (16 m); brak migotania drobnych linii z 100–300 m (mipmapy, anizotropia); budżet z §4; test
ładujący GLB sprawdza nazwy i trójkąty; błysk z luf wychodzi z luf; rozpiętość i położenie jak dziś (±2 cm).

#### Wynik G2a (2026-12-23)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ✅ user, 2026-12-23 |
| Blachy i nity z kamery pościgowej | ⚠️ linie blach czytelne; pojedynczych nitów z 16 m nie widać (piksel to ok. 2 cm), widać je z bliska |
| Migotanie linii | ✅ na poziomie dawnego modelu, z daleka niższe niż Spitfire (tabela niżej) |
| Budżet §4 | ✅ 30,7 / 6,9 / 1,4 tys. trójkątów, 1,31 MB (było 374 tys. i 2,72 MB) |
| Draw calle | ✅ 6 w locie (7 podczas rozpędzania śmigła), cała klatka 75 → 58 |
| Rozpiętość i położenie ±2 cm, błysk z luf | ✅ pilnuje `scripts/plane-models.test.ts` |
| Oznaczenia (D3) | ✅ skrypt porównuje teksele ze źródłem i wypisuje wynik; ciemne i białe pola zachowane w 100 % |
| Radeon z procesora, 1080p, z bliska | bez zmian: 81,8 ms (było 82,3), prawie całość to las i teren |

Migotanie: ‰ pikseli samolotu, które przy ruchu kamery o ok. 0,3 px skaczą tam i z powrotem (`--linie`).

| | 16 m | 100 m | 200 m | 300 m |
| -- | -- | -- | -- | -- |
| Bf 109 przed | 3,7 | 27 | 59 | 58 |
| Bf 109 po | 5,5 | 35 | 71 | 71 |
| Spitfire | 4,1 | 26 | 103 | 90 |

Jak powstaje model: `blender --background --python-exit-code 1 --python tools/blender/bf109.py` (ok. 75 s;
`-- --draft` ok. 45 s). Wspólna część dla G2b i G2c to `tools/blender/planekit.py`: atlas, wypiek map
pomocniczych, linie i nity w metrach, normalne z wysokości, LOD-y, eksport. Źródła leżą w `assets-src/bf109/`.

Decyzje i pułapki:
- **Jeden atlas 2K zamiast pięciu tekstur.** Skrypt wypieka dla każdego teksela pozycję w samolocie, a potem
  maluje w numpy we współrzędnych gry, więc linie nie rwą się na szwach UV. Gęstość ok. 180 px/m.
- **8 samolotów dzieli geometrię i tekstury** (pamięć wczytanych plików w `plane-mesh.ts`); wcześniej każdy
  samolot wczytywał własną kopię.
- **Dodane ponad plan**, bo to cechy wersji E: zastrzały usterzenia, drut anteny, rurka Pitota, chwyt powietrza
  na lewej burcie. Schowane koła są namalowane na płaskich klapach wnęk.
- **Smugacze i błysk wychodzą z luf modelu** (`visualMuzzles`), pociski serwera nadal z punktów w JSON.
- **Szyba**: mieszanie „odbicie dodane w całości, tło przygaszone”; zwykła alfa gasiła odbicia. Bez mgły.
- **Tarcza śmigła kręci się wolno i niezależnie od łopat**, inaczej przy 30 obr./s stroboskopuje. Nie zwęgla się.
- `average_islands_scale` nasuwa wyspy UV na siebie, a `pack_islands(merge_overlap=True)` je wtedy skleja:
  krzyż i żółć znikały. Musi być `False`.
- Dwa równoczesne uruchomienia `gfx-shots` trafiają w ten sam serwer Vite i mierzą to samo; tylko po kolei.

### G2b — Zero: detal i malowanie z 1940 r. (ukończone)

1. Linie blach i nity tym samym skryptem co w G2a.
2. Jasny szarozielony, czarna osłona silnika, hinomaru bez białej obwódki, mniej odprysków (D4).
3. Zbiornik wycięty, brzuch załatany i domalowany.
4. Śmigło i kołpak rozdzielone, wnętrze kabiny i pilot, okopcenia; czyszczenie i LOD jak w G2a.

**Odbiór:** jak w G2a.

#### Wynik G2b (2026-12-23)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ✅ user, 2026-12-23 |
| Malowanie z 1940 r. (D4) | ✅ szarozielony, czarna osłona silnika, hinomaru bez obwódki, nieliczne odpryski |
| Zbiornik | ✅ wycięty, brzuch i wnęki kół zasklepione |
| Blachy z kamery pościgowej | ⚠️ jak w G2a: linie czytelne, pojedyncze nity dopiero z bliska |
| Migotanie linii | ⚠️ na poziomie Spitfire'a, ale wyższe niż w starym, ciemnym modelu (tabela niżej) |
| Budżet §4 | ✅ 37,3 / 6,7 / 1,3 tys. trójkątów, 1,44 MB (było 164 tys. widocznych i 3,65 MB) |
| Draw calle | ✅ 6 w locie (7 podczas rozpędzania śmigła) |
| Położenie ±2 cm, błysk z luf | ✅ `scripts/plane-models.test.ts`, teraz dla obu samolotów |
| Radeon z procesora, 1600×900, z bliska | 67,5 ms, z tego 29 ms las; starego modelu nie mierzono |

Migotanie w ‰ pikseli samolotu, w tej samej pozie co w G2a:

| | 16 m | 100 m | 200 m | 300 m |
| -- | -- | -- | -- | -- |
| Zero przed | 3,1 | 20 | 31 | 48 |
| Zero po | 5,0 | 31 | 109 | 85 |
| Spitfire | 4,0 | 26 | 105 | 100 |

Miara mocno zależy od pozy: w ustawieniach z lotu to samo Zero ma z 200 m 27–28 ‰, Bf 109 39–47, a Spitfire 11–15.

Jak powstaje model: `blender --background --python-exit-code 1 --python tools/blender/zero.py` (ok. 1,5 min;
`-- --draft` szybciej). Źródła leżą w `assets-src/zero/`, więc do obrazu frontu nie trafia już ok. 29 MB surowego modelu.

Decyzje i pułapki:
- **Źródło okazało się bogatsze niż w grze**: kabina z fotelem i silnik były w modelu, ale zasłaniały je
  nieprzezroczyste szyby i ciemna farba. Dorobiony jest tylko pilot, zegary i bęben za cylindrami.
- **Siatka była jedną zlaną całością**, ale dzieli się po ostrych krawędziach na gładkie płaty; zbiornik, wnęki, hak
  i kółko to osobne płaty. Ryzyko „łata to praca ręczna” z §7 się nie sprawdziło.
- **Normalne poszycia pochodzą ze źródła**, po położeniu, także na łatach i na LOD1/LOD2.
- **Malowanie nie używa tekstury źródłowej**, tylko współrzędnych samolotu. Kształt i położenie hinomaru, numeru i pól
  blach to stałe na początku sekcji malowania w `zero.py`.
- **Dodane ponad plan**: numer „3-112” na stateczniku (12. Kōkūtai, Chiny 1940), czerwona linia „nie stawać” nad
  klapami, linia składanych końcówek skrzydeł, złożony hak lądowniczy, brązowe tyły łopat i czerwone paski na końcach.
- **`planekit.py` przejął wspólne części z `bf109.py`** (import, pilot, strefy, klapki, LOD-y, eksport). Plik
  `bf109-v2.glb` nie był przebudowany; próbna budowa po zmianie daje te same liczby trójkątów i zachowane oznaczenia.
- Stara ścieżka w `plane-mesh.ts` obsługuje już tylko Spitfire'a; kod potrzebny wcześniej Zero (oś śmigła z geometrii,
  podwozie po materiale, naprawa `ior`) usunie G2c.

### G2c — Spitfire: poprawki (ukończone)

1. Kółko ogonowe zostaje (decyzja usera: w Mk IIa było stałe), zamknięte wnęki kół, lepsze śmigło z tarczą rozmycia, pilot.
2. Scalenie 120 meshy, WebP + Draco, LOD-y. Widoczne z zewnątrz wnętrze kabiny zostaje, upraszczamy tylko
   to, czego nie widać. Detal blach i nitów nie może ucierpieć.
3. Sprzątanie `plane-mesh.ts`: znikają `fixEulerDeg`, wzorce podwozia i `propAxisFromGeometry`.

**Odbiór:** jak w G2a, bez utraty detalu względem dzisiejszych zrzutów.

#### Wynik G2c (2026-12-23)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ✅ user, 2026-12-24 |
| Detal bez strat | ✅ mapy źródła przepieczone w tej samej gęstości (179 px/m, było 184); linie blach czytelniejsze, bo rowki są przyciemnione |
| Oznaczenia, godło, numery | ✅ skrypt porównuje teksele ze źródłem: zachowane w 100 % |
| Wnęki kół | ✅ zasklepione; na klapach osłona goleni i odsłonięta część opony |
| Migotanie linii | ❌ z 100–300 m wyższe niż w starym modelu (tabela niżej) |
| Budżet §4 | ✅ 32,5 / 7,1 / 1,4 tys. trójkątów, 1,41 MB (było 34,7 tys. widocznych i 15,6 MB) |
| Draw calle | ✅ 6 w locie (7 podczas rozpędzania śmigła); cała klatka w ujęciu z góry 143 → 39 |
| Położenie ±2 cm, błysk z luf | ✅ `scripts/plane-models.test.ts`, teraz dla trzech samolotów |
| Radeon z procesora, 1600×900, z bliska | 68 ms, z tego 29 ms las (jak Zero w G2b); starego modelu nie mierzono |

Migotanie w ‰ pikseli samolotu, w tej samej pozie co w G2a:

| | 16 m | 100 m | 200 m | 300 m |
| -- | -- | -- | -- | -- |
| Spitfire przed | 3,8 | 18 | 54 | 87 |
| Spitfire po | 6,3 | 29 | 122 | 164 |
| Zero (G2b) | 5,0 | 31 | 98–109 | 85–96 |

Z 300 m samolot ma kilkadziesiąt pikseli i powtórzony pomiar różni się sam od siebie o 20–40 %. Kolejne wyłączenia
pokazały, że to barwa (bez niej ok. 2–3 razy mniej), a nie szyby, normalne, połysk ani wnętrze kabiny. Kontrast
kamuflażu i kokard jest ten sam co w źródle, doszły ciemniejsze rowki. Jeśli będzie to widać w grze, pierwszą
gałką jest siła rowków (`0.32 * seam` w `spitfire.py`).

Jak powstaje model: `blender --background --python-exit-code 1 --python tools/blender/spitfire.py` (ok. 1,5 min;
`-- --draft` ok. 35 s). Źródła leżą w `assets-src/spitfire/`. Pobieranie trzech samolotów: 22 → 4,2 MB.

Decyzje i pułapki:
- **Kółko ogonowe widać w locie celowo**: w Mk IIa było stałe. Pierwotny plan je chował, user zdecydował inaczej
  2026-12-23. Na LOD2 znika.
- **Malowanie zostaje ze źródła**, inaczej niż w Bf 109 i Zero. Skrypt przepieka trzy mapy (barwa, metal i szorstkość,
  normalne przeliczone na nową styczną), a dorysowuje klapy, okopcenia, wydechy, łopaty i przygaszoną zieleń kabiny.
- **Farba jest teraz matowa**: źródło miało szorstkość ok. 0,3 i trochę metalu, więc Spitfire świecił jak plastik.
- **Kokpit był w modelu od początku**, zasłaniały go nieprzezroczyste szyby. Dorobiony jest tylko pilot.
- **Wyspy UV, których nie widać z zewnątrz, są w atlasie pomniejszone** (`hidden` w `pack_atlas`): gęstość poszycia
  wzrosła ze 151 do 179 px/m bez kasowania siatki.
- **Pola pod klapkami na burtach** były w źródle puste i ciemne; na LOD2 wychodziły jako kwadrat na kokardzie.
- **Pomiar `--linie` zależy od pozy**: drugi pomiar w tej samej sesji łapie już samolot w locie. Porównując warianty,
  trzeba pozę ustawić na sztywno i powtórzyć punkt odniesienia na końcu.
- `plane-mesh.ts` schudł o ok. 500 linii: zniknęły `fixEulerDeg`, wzorce podwozia, `propAxisFromGeometry`, autoskala,
  naprawa `ior` i stare śmigło. Wszystkie samoloty idą przez `plane-lod.ts`.
- Próbne budowy Bf 109 i Zero po zmianach w `planekit.py` dają te same liczby trójkątów; ich pliki nie były ruszane.

### G1 — Las (ukończone)

1. Blender: z obecnych 7 sylwetek LOD0 i LOD1 oraz impostory (8 kierunków; kolor z alfą i normalne; jeden atlas).
2. `forest.ts`: podział instancji na LOD-y wg odległości, przeliczany co ok. 0,5 s, i kafle z cullingiem.
3. Gęstszy las wg presetu. Rozmieszczenie zostaje deterministyczne.
4. Shader terenu: pomijanie warstw o zerowej wadze, na presecie niskim jedna skala tekstury (patrz Wynik G0).
   Tekstury terenu do WebP.

**Odbiór:** ≤ 600 tys. trójkątów na klatkę w całej scenie, brak rażącego przeskoku LOD przy 400 km/h, las czytelny z 800 m.

#### Wynik G1 (2026-12-23)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ✅ user, 2026-12-24 |
| ≤ 600 tys. trójkątów w całej scenie | ✅ z 8 samolotami, w najgęstszym miejscu wyspy: 252 / 448 / 528 tys. (niski / średni / wysoki); typowo 50–250 tys. (było 9,2 mln) |
| Draw calle ≤ 200 | ✅ 81–131 z 8 samolotami; las to najwyżej 15 |
| Brak rażącego przeskoku LOD | ✅ na progu 220 m barwa ±1, powierzchnia drzew +5 %; na 900 m barwa ±3, powierzchnia −7 % (`--lod`). Na zrzutach; w locie ocenia user |
| Las czytelny z 800 m | ✅ ciemne zagajniki z cieniem na gruncie |
| Pobieranie ≤ 20 MB | ✅ 8,1 MB (drzewa 11,8 → 0,95; tekstury terenu 8,8 → 2,6) |
| Brzeg bez migotania | ✅ 0–4 px na klatkę, jak w G0 |

Czas klatki na Radeonie z procesora, 1080p, po zagęszczeniu (1 bot; ostatni wiersz 7 botów). Stary kod zmierzony tego samego dnia:

| Ujęcie | przed | niski | średni | wysoki |
| ------ | ----- | ----- | ------ | ------ |
| wyspa | 72,4 ms | **4,8** | 6,0 | 6,5 |
| wyspa bez lasu | 44,9 ms | 4,1 | 5,0 | 4,9 |
| nisko nad lasem | 56,9 ms (G0, inny kadr) | **6,0** | 11,0 | 12,4 |
| tuż przy drzewach | — | **7,2** | 12,5 | 13,2 |
| najgęstsze miejsce | — | **11,3** | 17,8 | 18,3 |

Wiersze 1–4 zmierzono jeszcze z progiem LOD 300 m (dziś 220 m, czyli taniej), a „wyspę” przy 2 / 8 / 16 tys. drzew.

**Cel D2 (16,7 ms na presecie niskim) jest spełniony także w najgęstszym miejscu**, na karcie słabszej niż typowa
laptopowa. Średni i wysoki przekraczają tam 60 fps o ok. 1–2 ms. Potwierdzenie na
laptopie należy do usera.

Jak powstają pliki: `blender --background --python-exit-code 1 --python tools/blender/trees.py` (ok. 10 s; `-- --preview <katalog>`
zapisuje podgląd, wtedy ok. 35 s) i `tools/blender/terrain_textures.py`. Źródła leżą w `assets-src/trees/` i `assets-src/terrain/`.

Decyzje i pułapki:
- **Korony są nowe, a nie uproszczone.** Dzisiejsze modele były prawie gołymi pniami, a gałązki straciły alfę. Skrypt renderuje
  karty całych gałęzi z gałązek Poly Haven (maski dociągnięte stamtąd, CC0) i rozstawia je tam, gdzie źródło ma listowie.
  7 sylwetek zostało: LOD0 428–884 trójkątów, LOD1 96–204, impostor 2 (plan zakładał 4).
- **Impostory mają też 3 wysokości kamery** (5°, 35°, 70°), nie tylko 8 kierunków, bo z samolotu patrzy się na las z góry.
- **Zagajniki zamiast pojedynczych drzew.** Niższy preset ma mniej zagajników, ale tak samo gęstych; to początek tej samej listy.
- **Dodane ponad plan: cienie drzew na gruncie.** Mapa 1024² liczona z pozycji drzew, jeden odczyt w shaderze terenu.
- **Dno morza wypadło z siatki terenu**, bo zasłania je nieprzezroczysta woda. Zniknął też podział na dwie gęstości siatki,
  więc G4 nie musi już pilnować ich styku.
- **Teren czyta 1–4 tekstury na typowy piksel zamiast 24**: warstwy i osie o zerowej wadze są pomijane.
- Preset zmieniony w poczekalni działa od razu, bez przeładowania strony.
- **Las zagęszczony na życzenie usera** (2026-12-23): 5–17 razy więcej drzew niż w planie i zagajniki do 420 drzew. LOD1 wchodzi
  przez to od 220 m, nie 300. Ujęcie `gestwina` w `gfx-shots` pilnuje najgorszego miejsca; po zmianie rozmieszczenia trzeba
  wyznaczyć je na nowo. Posadzenie 16 tys. drzew z mapą cieni trwa ok. 30 ms.

### G3 — Cienie samolotów (ukończone)

Cień dynamiczny wokół oglądanego samolotu (skrzydło na kadłubie), presety średni i wysoki.

**Odbiór:** user akceptuje zrzuty trzech samolotów; samoloty rozpoznawalne z 300 m; na presecie niskim zero kosztu.

#### Wynik G3 (2026-12-24)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów trzech samolotów | ✅ user, 2026-12-24 |
| Rozpoznawalne z 300 m | ✅ typy da się odróżnić w słońcu i od strony cienia; najtrudniejszy jest Spitfire na tle lasu, tak samo bez cieni |
| Zero kosztu na presecie niskim | ✅ brak przebiegu, mapy i kodu cienia w shaderach; te same trójkąty i draw calle co przed zmianą |
| Cień nie drży w locie po prostej | ✅ 0 px na klatkę (`--linie`); mapa celowo oderwana od samolotu daje 169 |

Koszt na presetach średnim i wysokim: +4 draw calle i +26–33 tys. trójkątów, gdy samolot jest blisko kamery. Najgęstsze
miejsce wyspy z 8 samolotami: 449 / 529 tys. trójkątów (średni / wysoki), 135 draw calli.
Czas klatki na Radeonie z procesora, 1080p, przed → po:

| Ujęcie | niski | średni | wysoki |
| ------ | ----- | ------ | ------ |
| pościg | 6,6 → 6,3 ms | 9,0 → 9,0 | 9,7 → 9,3 |
| z bliska | 4,4 → 4,7 ms | 4,7 → 5,0 | 4,6 → 5,1 |

Różnice do ok. 0,4 ms to szum pomiaru (niski się nie zmienił), więc cienie kosztują najwyżej ok. 0,5 ms.

Decyzje i pułapki:
- **Cień ma tylko oglądany samolot** (własny albo obserwowany), kwadrat 14 × 14 m, czyli 1,4 cm na piksel mapy 1024².
  Inny samolot rzuci na niego cień, jeśli przeleci od strony słońca bliżej niż 100 m. Cienia na ziemi i wodzie nie ma.
- **Szyby nie rzucają cienia**, bo zaciemniłyby kabinę; łopaty śmigła też nie, bo migałyby na skrzydłach.
- **Środek mapy idzie dokładnie za samolotem**, bez typowego przyciągania do pikseli mapy: to ono wywołałoby drżenie.
- **`normalBias` zamiast `bias`**, bo znak `bias` w three zależy od odwróconej głębi. Zapasowy bufor logarytmiczny sprawdzony.
- **Liczniki `gfx-shots` obejmują teraz mapę cienia.** Three zeruje je dopiero po jej narysowaniu.
- Preset zmieniony w trakcie meczu działa od razu, a mapa jest zwalniana z pamięci karty.

### G4 — Wyspa i chmury (ukończone)

1. Skrypt eksportuje heightmapę z `createTerrain()`, Blender wypieka światło bezpośrednie z cieniem góry i AO
   (2048², obszar ±4 320 m, 2 kanały). Shader terenu używa ich zamiast samego `dot(n, sunDir)`.
2. Test pilnuje aktualności wypieku: skrót heightmapy i `SUN_DIR` zapisany obok tekstury. Zmiana terenu lub
   słońca bez ponownego wypieku = czerwony test.
3. Pas piany i płycizna przy brzegu, z tej samej heightmapy.
4. Chmury: 8 wariantów wyrenderowanych w Cycles jako atlas, zamiast rozmytych kół. **Pozycje, rozmiary
   i `coverRadiusM` bez zmian**, bo chmury przygaszają znacznik wroga.

**Odbiór:** cień po stronie przeciwnej do słońca, `cloudCoverAt` bez zmian.

#### Wynik G4 (2026-12-24)

| Kryterium | Wynik |
| --------- | ----- |
| Cień po stronie przeciwnej do słońca | ✅ wypiek zgodny w 98,9 % z niezależnym rachunkiem po heightmapie; strony pilnuje też test |
| `cloudCoverAt` bez zmian | ✅ test porównuje pozycje, rozmiary i promienie 130 kłębów z liczbami sprzed zmiany |
| Wypiek aktualny | ✅ test skrótu terenu i `SUN_DIR`; czerwony po zmianie jednego węzła o 1 m |
| Brzeg bez migotania | ✅ 0–4 px na klatkę, jak w G0 (geometria; piany ten pomiar nie obejmuje) |
| Budżet sceny | ✅ najgęstsze miejsce z 8 samolotami, preset wysoki: 529 tys. trójkątów, 67 draw calli (chmury 130 → 2) |
| Akceptacja zrzutów | ✅ user, 2026-12-24 |

Czas klatki na Radeonie z procesora, 1080p, 1 bot, przed → po:

| Ujęcie | niski | średni |
| ------ | ----- | ------ |
| wyspa | 3,9 → 4,0 ms | 5,5 → 5,4 |
| góra z bliska | 5,3 → 5,2 ms | 8,8 → 8,8 |
| plaża | 4,7 → 4,5 ms | 6,6 → 6,7 |
| w środku ławicy chmur | 6,6 → **5,3** ms | 7,1 → **6,1** |
| najgęstsze miejsce | 10,1 → 10,1 ms | 16,2 → 16,3 |

Do pobrania dochodzi 0,75 MB. Przygotowanie mapy brzegu i cieni drzew razem z terenem i lasem trwa przy starcie ok. 0,1 s.

Jak powstają pliki:
- `blender --background --python-exit-code 1 --python tools/blender/island_light.py` (ok. 40 s; `-- --preview <katalog>` zapisuje
  podgląd). Skrypt sam bierze heightmapę z kodu gry przez `tools/export-island.ts`.
- `tools/blender/clouds.py`: `render` w dwóch częściach naraz (ok. 1 min), potem `pack`.
- Klient: `island-light.ts`, `shore-map.ts`, `clouds.ts`; shadery terenu i wody w `world.ts`.

Decyzje i pułapki:
- **Ponad plan: drobna rzeźba w świetle.** Siatka ma oczka 48 m i góra wyglądała jak ciasto, więc wypiek liczy żłobienia spływające
  ze zboczy. Zmienia tylko światło: kształt, kolizje i sylwetka góry są te same.
- **Drzewa też stoją w cieniu góry** (`sunVisibility`, liczone raz przy sadzeniu); inaczej świeciłyby na ciemnym stoku. Samoloty
  i stanowiska AA cienia góry nie dostają.
- **Chmura ma sześć obrazów, po jednym na kierunek światła**, a gra miesza je wg położenia słońca. Dlatego jest jasna od strony
  słońca, a pod słońce ma ciemniejszy środek i świecący brzeg. Pion chmury to pion świata, nie ekranu.
- **Pod słońce obraz jest celowo złagodzony** (`clouds.py`, `pack`): wierny render dawał czarne wnętrza i kontury w ławicach.
- **Chmury dzielą się na dwa draw calle względem dymów i wybuchów** (dalsze od nich i bliższe), bo wszystko to jest przezroczyste.
- **Chmury rozpływają się przy zboczu i nad morzem**, zamiast urywać się prostą kreską.
- **Mapa brzegu powstaje w grze, nie w Blenderze**, z rysowanych trójkątów terenu, więc nie może się zestarzeć.
- Po zmianie terenu albo słońca: puścić `island_light.py` i podbić numer w nazwie tekstury (nginx trzyma ją 30 dni).

### G5 — Uszkodzenia, wraki i efekty (ukończone)

1. Maska uszkodzeń (przestrzeliny, sadza) wypieczona w Blenderze i nakładana wg poziomów 6 stref, które klient
   już dostaje w snapshocie. Strefa zapisana w atrybucie wierzchołków, więc bez dodatkowych draw calli.
2. Urwana końcówka skrzydła przy rozpadzie konstrukcji lub zniszczeniu skrzydła; odpada jako osobny element.
3. Model wraku na ziemi (złamany kadłub, wygięte śmigło) zamiast całego samolotu na czarno.
4. Wybuch, dym i plusk: animowane atlasy z symulacji w Blenderze zamiast kwadratów; kilka odłamków.
5. Zaległe z fazy 21: smugi z końcówek skrzydeł przy dużym G.

**Odbiór:** uszkodzone skrzydło widać z 200 m; seria 8 wybuchów nie zbija fps poniżej 60 na presecie niskim;
po respawnie samolot jest czysty.

#### Wynik G5 (2026-12-24)

| Kryterium | Wynik |
| --------- | ----- |
| Uszkodzone skrzydło widać z 200 m | ✅ na wszystkich trzech samolotach (powiększony kadr z gry) |
| 8 wybuchów naraz ≥ 60 fps na presecie niskim | ✅ 6,0 ms na klatkę na Radeonie z procesora w 1080p, z tego wybuchy 1,2 ms |
| Po respawnie samolot czysty | ✅ test jednostkowy i nowy mecz po wraku w prawdziwej grze |
| Akceptacja zrzutów | ✅ user, 2026-12-24 |

Czas klatki na Radeonie z procesora, 1080p:

| Ujęcie | niski | średni | wysoki |
| ------ | ----- | ------ | ------ |
| 8 wybuchów | 6,0 ms | 7,2 | 7,4 |
| to samo bez efektów | 4,8 ms | 6,3 | 6,6 |
| wybuch z bliska na wyspie | 5,0 ms | 7,9 | 10,0 |
| pościg | 5,5 ms | 7,8 | 7,9 |

Liczb nie porównywać z tabelami G1 i G3: zmieniła się metoda (niżej). Maska na poszyciu kosztuje ok. 0,2 ms, gdy samolot
jest blisko. Najgęstsze miejsce wyspy z 8 samolotami bez zmian: 449 tys. trójkątów, 135 draw calli (średni).
Wszystkie kłęby dymu, ognia i wody to jeden draw call, odłamki drugi, smugi pary trzeci; gdy ich nie ma, zero.
Do pobrania dochodzi 2,9 MB: atlas efektów 1,4 MB i po ok. 0,5 MB na samolot.

Co robi co:
- `tools/blender/damage.py`: maska i siatki uszkodzeń z gotowego `<samolot>-v2.glb` (źródeł nie rusza). Trzy samoloty
  × `--only mask|mesh` równolegle: ok. 30 s.
- `tools/blender/effects.py`: symulacje gazu, render i atlas 8 × 8; ok. 5 min.
- Klient: `plane-damage.ts` (materiał, strefy), `plane-lod.ts` (kikut, wrak), `effect-sprites.ts`, `smoke.ts`,
  `explosion.ts`, `debris.ts`, `wing-vapor.ts`, `wreck-pose.ts`.

Decyzje i pułapki:
- **Strefę wierzchołka liczy klient** z JSON samolotu, tą samą funkcją, którą serwer przypisuje trafienia. Zmiana stref
  nie wymaga ponownego eksportu modeli.
- **Końcówka odpada przy poziomie 3 skrzydła**, czyli dokładnie wtedy, gdy serwer zabija samolot. Lot się nie zmienia.
- **Brzeg dziury jest w masce wartością pośrednią** (0 farba, ok. 0,5 goła blacha, 1 dziura), więc filtrowanie samo go rysuje.
- **Krycie w atlasie zaczyna się od 2/255**, bo WebP podmienia barwę pikseli całkiem przezroczystych (białe kropki).
- **Three sortowało obiekty odwrotnie od G0**: przy odwróconym buforze głębi klucz sortowania maleje z odległością,
  więc dalekie chmury rysowały się na wierzchu wybuchu. Naprawia to `depth-sort.ts`; sprawdzić po podbiciu wersji three.
- **Wrak stoi na rysowanych trójkątach terenu**, nie na `heightAt`; na stoku różnica sięgała tyle, że skrzydła tonęły.
- **Stary pomiar `--ms` zaokrąglał w górę do odświeżania monitora** (6,25 ms). Teraz odczyt domyka paczkę 8 klatek.
- **Preset niski** ma o połowę mniej kłębów i odłamków (`effectDensity`).
- Smugi pary pojawiają się od 3,6 G i gasną przy samej kamerze; próg do strojenia w `wing-vapor.ts`.

### G6 — Obiekty na ziemi (ukończone)

1. Stanowisko AA z obracaną lafetą i lufami zwróconymi w kierunku ognia. **Wylot na 2,6 m**
   (`EMPLACEMENT_MUZZLE_HEIGHT_M`), żeby smugacze wychodziły z luf.
2. Dekoracje: polowe lotnisko, mały port z molem w zatoce, latarnia, skały przy brzegu. Łącznie ≤ 40 tys.
   trójkątów i ≤ 15 draw calli.
3. Obiekty niskie i z dala od stanowisk AA, bo przelatuje się przez nie bez kolizji. Teren zostaje nietknięty,
   więc pas startowy leży na najbardziej płaskim odcinku plaży.

**Odbiór:** żaden obiekt nie wisi ani nie tonie w terenie, budżet całej sceny z §4 nadal spełniony.

#### Wynik G6 (2026-12-24)

| Kryterium | Wynik |
| --------- | ----- |
| Nic nie wisi ani nie tonie | ✅ test sprawdza oparcie każdego obiektu stojącego na gruncie i każdej skały względem rysowanych trójkątów terenu |
| Dekoracje ≤ 40 tys. trójkątów i ≤ 15 draw calli | ✅ 39,5 tys. i 10 (lotnisko, port, latarnia, 4 grupy skał, 3 nakładki na grunt) |
| Stanowisko AA ≤ 6 tys. / ≤ 800 trójkątów, plik ≤ 0,7 MB | ✅ 4 919 / 362, 0,50 MB; zniszczone 4 043 / 330 |
| Budżet całej sceny (§4) | ✅ najgęstsze miejsce z 8 samolotami, preset wysoki: 545 tys. trójkątów, 63 draw calle; modele i tekstury 14,0 MB |
| Lufy w kierunku ognia | ✅ sprawdzone w meczu z podmienionym krokiem serwera: kąty zgodne co do 0,001 rad, zniszczone zamienia się we wrak |
| Brzeg bez migotania | ✅ 0–4 px na klatkę, jak w G0 |
| Akceptacja zrzutów | ✅ user, 2026-12-24 |

Czas klatki na Radeonie z procesora, 1080p, 1 bot, bez obiektów naziemnych → z nimi:

| Ujęcie | niski | średni |
| ------ | ----- | ------ |
| całe lotnisko | 5,9 → 6,5 ms | 9,6 → 10,1 |
| lotnisko z bliska | 5,9 → 7,5 ms | 9,7 → 11,1 |
| wzdłuż pasa startowego | 5,7 → 6,4 ms | 9,8 → 10,2 |
| port nisko nad wodą | 5,7 → 6,5 ms | 9,0 → 9,6 |
| przy stanowisku AA | 4,4 → 4,7 ms | 5,4 → 5,9 |
| najgęstsze miejsce lasu | 10,0 → 10,1 ms | 16,2 → 16,2 |

Do pobrania dochodzi 2,2 MB.

Jak powstają pliki (oba skrypty naraz ok. 30 s; `-- --preview <katalog>` zapisuje podglądy):
- `tools/blender/aa_gun.py`: stanowisko. `tools/blender/ground.py`: ozdoby, ustawione na heightmapie z kodu gry.
  Wspólne bryły, materiały i wypiek atlasu są w `groundkit.py`. Wszystko jest zbudowane od zera, bez cudzych modeli.
- Klient: `ground-objects.ts`, `emplacement-mesh.ts`.

Decyzje i pułapki:
- **Stanowiska stoją na rysowanym terenie, a nie na `heightAt`.** Drugie było dotąd zakopane na 2,4 m. Serwer strzela z punktu
  o tyle samo niższego; sfera trafień (5 m) nadal obejmuje działo.
- **Na wysokości 2,6 m leży oś podniesienia luf, a nie wylot.** Dzięki temu smugacze lecą wzdłuż luf w każdym kierunku;
  zaczynają się 1,3 m dalej, przy wylocie.
- **Pas startowy ma 1200 m** (pierwsza wersja 640 m, wydłużony na życzenie usera).
- **Port stoi na kamiennym nabrzeżu**, bo brzeg zatoki jest wszędzie stromy. Domy na stoku mają podmurówki.
- **Pas startowy, ścieżki i cienie to nakładki na grunt** wycięte z trójkątów terenu i przysunięte do kamery o 0,2 % odległości,
  więc nie migoczą, a na ekranie stoją w miejscu.
- **Światło rozproszone obiektów jest takie jak na gruncie**, nie z mapy nieba: ta ma od dołu morze i mury w cieniu były granatowe.
- **Drzewa bliżej niż 14 m od stanowiska są wycięte**, bo zarastały trzecie z nich.
- Po zmianie terenu trzeba puścić `ground.py`; pilnuje tego test skrótu w `scripts/ground-models.test.ts`.

### G7 — Strzelanie (ukończone, dodane 2026-12-25)

Życzenie usera: lepszy obraz strzelania. Decyzje: naprawić tor smugaczy, objąć całość (lufy, smugacze, trafienia, pudła)
u wszystkich samolotów i dział na ziemi, protokół v11, styl realistyczny lekko podkręcony.

1. Płomień i dym z luf z symulacji w Blenderze, u każdego strzelającego; 20 mm wyraźnie większe niż karabin.
2. Smugacze jako świecące kreski z jasnym rdzeniem; za pociskiem 20 mm cienki dym (zaległe z fazy 21).
3. Trafienie widać na samolocie: iskry od karabinu, wybuch od działka. Pudło podnosi kurz albo słupek wody.
4. Pocisk kosmetyczny leci tak jak na serwerze.

#### Wynik G7 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Smugacz pokazuje prawdziwy tor | ✅ dziedziczy prędkość samolotu; dotąd przy 5 G i 300 m mijał się z pociskiem o 4–6,5 m |
| Działko widać jako działko | ✅ własne lufy, prędkość, smugacz i płomień (protokół v11) |
| Bez kosztu na słabej grafice | ✅ 8 strzelających Spitfire'ów: 4,6 ms na Radeonie z procesora w 1080p (niski), tyle samo bez ognia; wysoki 6,1 ms |
| Akceptacja zrzutów | ⏳ user |

Trzy draw calle na całe strzelanie (smugacze, płomienie, kłęby), zero, gdy nikt nie strzela. Do pobrania 0,24 MB.

Co robi co:
- `tools/blender/gunfire.py`: siedem niezależnych efektów (puścić równolegle, razem ok. 50 s), potem `pack`; `--podglad plik.png`
  pokazuje atlas na tle nieba. Wspólne z `effects.py` części leżą w `fxkit.py`.
- Klient: `gunfire.ts` (zdarzenia → obraz), `gun-flash.ts` (płomienie), `bullet-tracers.ts` (smugacze), `axial-quad.ts`.
- Zrzuty: ujęcia `ogien*`, `trafienie*`, `pudlo*` w `gfx-shots`; koszt porównują `ogien0` i `ogien8`.

Decyzje i pułapki:
- **Protokół v11.** MUZZLE podaje strzały osobno dla każdej grupy broni (bajt ten sam, podzielony na pół), HIT ma dodatkowy bajt
  ze strefą i kalibrem. Trafienie dobijające przychodzi jako HIT i zaraz po nim KILL (od 2026-12-26; wcześniej samo KILL).
- **Smugacz to nie robota dla Blendera**: kreska w shaderze ma stałą grubość na ekranie i kropkę, gdy leci prosto na kamerę.
- **Samo dodawanie światła znika na jasnym niebie**, więc płomień, iskry i smugacz częściowo zasłaniają tło.
- **Płomień ma dwa ujęcia** (z boku i wzdłuż lufy), mieszane według kąta patrzenia; jedno wygląda płasko z kamery pościgowej.
- **Lufy jednej salwy błyskają z losowym opóźnieniem do 22 ms**, choć serwer strzela ze wszystkich naraz.
- **Trafiony samolot „zjada” najbliższy pocisk strzelca**, żeby smugacz nie przelatywał na wylot.
- Woda z symulacji gazu wychodziła jak grzyb; słupek jest z osobnych kropel lecących po paraboli.

### G8 — Woda (ukończone, dodane 2026-12-26; fale zastąpione w G9)

Na życzenie usera: woda ma wyglądać lepiej. Z góry była jednolitą plamą, z bliska rozmyta, z wysokości widać było kratę
powtórzeń, a błysk słońca był okrągłą plamą.

#### Wynik G8 (2026-12-26)

Czas klatki na Radeonie z procesora, 1080p, 1 bot, przed → po:

| Ujęcie | niski | średni |
| ------ | ----- | ------ |
| 9 m nad wodą | 2,3 → 3,2 ms | 2,4 → 3,8 |
| otwarte morze z 250 m | 1,9 → 3,2 ms | 2,0 → 4,1 |
| pionowo w dół z 500 m | 2,0 → 3,0 ms | 2,1 → 3,5 |
| plaża | 4,1 → 5,4 ms | 5,6 → 6,9 |
| cała wyspa z 1700 m | 5,0 → 6,8 ms | 6,0 → 8,0 |

Brzeg nie migocze (0 px na klatkę), horyzont z 500 m nadal równy mgle. Do pobrania 0,64 MB zamiast 0,25 MB.

Jak powstają pliki (`tools/blender/waves.py`, razem ok. 40 s): `render --work <katalog> --part 0/2` i `--part 1/2` naraz, potem `pack`.
Klient: `water.ts` (shader), `water-waves.ts` (animacja), `sky-shader.ts` (niebo i mgła wspólne z `world.ts`).
Ujęcia do porównań: `woda*` w `tools/gfx-shots.mjs`; `--klatki 6` robi serię zrzutów do oceny ruchu.

Decyzje i pułapki:
- **Fale liczy modyfikator Ocean**, a gra dostaje 32 klatki nachyleń i piany w pętli. Ta sama animacja służy czterem wielkościom
  fal (613, 137, 19 i 4,3 m), każda obrócona inaczej, a większe płyną wolniej, jak w naturze. Dlatego nie widać kraty.
- **Tafla zostaje płaska** (fale są tylko w świetle), więc brzeg, głębia i kolizje się nie zmieniły.
- **Fale za małe na piksel poszerzają blask słońca, zamiast znikać**: tekstura niesie też kwadrat nachylenia, a mipmapa go uśrednia.
  Stąd droga blasku aż po horyzont. Tuż nad wodą horyzont jest teraz wyraźną linią, bo morze w oddali jest ciemniejsze od nieba.
- **Nachylenia są w szarych pasmach, nie w RGB**, bo WebP zapisuje barwę w połowie rozdzielczości i rozmywałby fale.
- **Preset niski** ma dwie wielkości fal i trzecią tylko do 400 m od kamery (`waterDetail` w `graphics-quality.ts`).
- `textures/waternormals.jpg` nie jest już używana.

### G9 — Woda z FFT (ukończone, dodane 2026-12-26)

Na życzenie usera: nowa woda i fale, które wyglądają naturalnie z każdej wysokości. G8 z góry przypominała folię albo udrapowany
jedwab, a z 60 m miała szare łaty. **G9 zastępuje fale z G8**; z G8 zostały piana i dno przy brzegu, blask po horyzont i `foam-v1.webp`.

#### Wynik G9 (2026-12-26)

Wzorem były zdjęcia morza z samolotu i projekt `web-ocean` (https://github.com/noniv/web-ocean, MIT, WebGPU). Kod jest własny, w WebGL2.

RTX 5070 Ti, 1080p, preset średni, 1 bot (na życzenie usera koszt mierzony na tej karcie; na Radeonie z procesora nie mierzono):

| Ujęcie | cała klatka: G8 → G9 | w tym tafla G9 |
| ------ | -------------------- | -------------- |
| 9 m nad wodą | 0,25 → 0,29 ms | 0,10 |
| 120 m | 0,18 → 0,24 ms | 0,11 |
| pionowo w dół z 500 m | 0,19 → 0,22 ms | 0,08 |
| plaża | 0,35 → 0,35 ms | 0,07 |
| cała wyspa z 1700 m | 0,36 → 0,36 ms | 0,10 |

Do tego liczenie fal: 0,26–0,29 ms za wszystkie trzy skale naraz, a gra liczy w klatce najwyżej dwie. Do pobrania 0,6 MB mniej niż w G8.

Klient: `water-spectrum.ts` (jakie fale, czysta logika), `water-sim.ts` (FFT na karcie), `water.ts` (tafla i światło).
Pianę robi `tools/blender/foam.py` (dawny `waves.py`). Ujęcia: `woda*` w `tools/gfx-shots.mjs`, koszt liczenia fal to `msFale`.

Decyzje i pułapki:
- **Fale są z pomiarów oceanograficznych** (spektrum JONSWAP, wiatr 7,8 m/s, i martwa fala 128 m): razem ok. 1,8 m wysokości znaczącej.
  Pogodę zmienia się stałymi na początku `water-spectrum.ts`; test pilnuje stromości według pomiarów Coxa i Munka.
- **Trzy skale fal** (480–21 m, 21–2,3 m, 2,3–0,27 m), każda na własnym kaflu. Preset niski ma siatkę 128 zamiast 256 i te same fale.
- **Wysoko fale liczą się rzadziej** (`refreshPeriodS`): przeliczenie następuje, gdy fala przesunie się o ok. 1/3 piksela.
- **Kratę usuwa mieszanie dwóch obróconych wycinków** tej samej skali; suma kwadratów udziałów = 1, więc fale nigdzie nie maleją.
- **Tafla naprawdę faluje** na siatce wokół kamery. Kolizje i plusk nadal liczą się od poziomu 0, więc grzbiet może zasłonić samolot
  tuż przed uderzeniem. Przy brzegu i w porcie (`HARBOUR`) fale się wygładzają: inaczej odsłaniałyby dno i zalewały łodzie.
- **Barwa wody prawie nie zależy od nachylenia fali.** Zbyt duża zależność robiła z morza tkaninę; na zdjęciach fale widać w odbiciu nieba.
- **Tone mapping odejmuje najsłabszą składową barwy**, więc woda bez zapasu czerwieni wychodzi plastikowo niebieska (`BODY_COLOR`).
- **Grzywacze powstają tam, gdzie woda najmocniej zbiega się ku grzbietowi**, i gasną przez kilka sekund.
- `--brzeg` od G8 nie widział wody (szukał dawnego uniformu); poprawione, brzeg migocze w 0–3 px na klatkę.
- FFT z karty porównane z sumą fal liczoną wprost: różnica do 0,15 %.

### Kolejność

**G0 → G2a → G2b → G2c → G1 → G3 → G5; G4 i G6 niezależne.** Numery etapów zostały, zmieniła się kolejność (D6).
Skutek: gra przyspieszy na słabym sprzęcie (cel D2) dopiero po G1, czyli później niż w pierwotnym planie.
Do oceny i deployu nadaje się każdy skończony samolot; pełna ocena wydajności po G1.

## 7. Ryzyka i pułapki

| Ryzyko | Zabezpieczenie |
| ------ | -------------- |
| **Przesunięcie modelu względem fizyki.** Loader centruje i skaluje po bbox razem z ukrytym podwoziem i zbiornikiem. Po ich usunięciu samolot przesunie się względem stref trafień i luf z JSON. | W każdym z etapów G2a–c najpierw zapisać obecne położenie punktów (nos, końcówki skrzydeł, kabina), potem wypalić transformację w pliku i wyłączyć autocentrowanie. |
| Typowej zintegrowanej grafiki z laptopa nie ma w sesji | Mierzymy na słabszym Radeonie z procesora (`--igpu`, patrz Wynik G0); pomiar na laptopie robi user po G1 i na końcu. |
| Zero: łata po zbiorniku i nowe malowanie to praca ręczna | Osobny etap G2b; w razie kłopotów zbiornik zostaje, a malowanie i tak wchodzi. |
| Linie blach i nity migoczą z daleka albo rwą się na szwach UV | Mipmapy i margines wypieku, linie nie cieńsze niż ok. 2 px w 2K; najpierw próba na samym kadłubie i obejrzenie w grze. |
| Wypieczone światło rozjedzie się z terenem | Test skrótu w G4. |
| Rozrost repo (`.git` ma już 174 MB) | `.blend` z kompresją, bez kopii tekstur i pośrednich renderów. |
| Skrypt Blendera cicho psuje model | Znane z prób: importer zostawia wszystko zaznaczone (scalenie obejmuje cały model), puste węzły mają te same nazwy co meshe, AO ma domyślny zasięg 10 m, wypiek `SHADOW` dał biel (używać `DIFFUSE` + `DIRECT`). Każdy wynik obejrzeć na renderze. |
| Przezroczyste chmury i dym na słabej grafice | Pomiar w G4/G5; preset niski ogranicza liczbę cząstek. |

## 8. Poza zakresem

Kolizje z drzewami i obiektami, zmiana kształtu wyspy, kokpit z pierwszej osoby, pora dnia i pogoda, ruchome
lotki i stery (podział siatki w G2 ma tego nie utrudnić), nowe samoloty, zmiana grafiki tytułowej.

## 9. Definicja ukończenia

- [x] Budżety z §4 spełnione i zmierzone `tools/gfx-shots.mjs`
- [ ] 60 fps w 1080p na zintegrowanej grafice, preset niski (pomiar usera)
- [x] Zrzuty przed/po każdego etapu zaakceptowane przez usera (robi je `tools/gfx-shots.mjs`; nie trzymamy ich w repo)
- [x] `typecheck`, testy, `lint` i `build` zielone po każdym etapie
- [x] `assets/LICENSES.md` aktualny
- [x] Wynik każdego etapu dopisany w tym dokumencie, status w `CLAUDE.md`
