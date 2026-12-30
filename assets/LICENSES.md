# Licencje assetów

Każdy asset CC-BY (lub inny wymagający atrybucji) MUSI mieć tu wpis **w tym samym commicie**,
w którym trafia do repo (niezmiennik nr 8 z CLAUDE.md).

| Plik w `assets/` | Nazwa / autor | Źródło (URL) | Licencja | Zmiany |
| ---------------- | ------------- | ------------ | -------- | ------ |
| `models/spitfire/` | Supermarine Spitfire Mk.IIa / barking_dogo | https://sketchfab.com/3d-models/supermarine-spitfire-mkiia-a49be5ab6d624e75b55231948a31b1b3 | CC-BY 4.0 | przeróbka w Blenderze do `spitfire-v3.glb` (skrypt `tools/blender/spitfire.py`, grafika v2 G2c i v3 W14: lotki, stery i klapy na zawiasach, drobne nity, atlas 4K w plikach `spitfire-v3-*-4k.avif`): bez podwozia głównego, wnęki kół zasklepione; tekstury autora przepieczone do jednego atlasu 2K (oznaczenia bez zmian), rowki przyciemnione, farba matowa, okopcenia, wydechy i łopaty śmigła przemalowane; przezroczyste szyby, pilot, tarcza śmigła; 120 siatek scalonych, 3 poziomy LOD. G5: z tego modelu powstały też `spitfire-damage-v2.glb` (urwane końcówki skrzydeł, wrak) i `spitfire-damage-v2.webp` (maska dziur i sadzy), skrypt `tools/blender/damage.py`. Menu v2 M1: podwozie główne z tego samego źródła w osobnym pliku `spitfire-gear-v1.glb` (skrypt `tools/blender/gear.py`): opony zbudowane od nowa i ugięte, farba matowa, otwarte wnęki kół namalowane na przykrywkach. Grafika v3 W12: z tego modelu wycięte też odłamki `spitfire-debris-v2.glb` (rozdarte poszycie, dorobione żebra i podłużnice; skrypt `tools/blender/debris.py`). Źródło: `assets-src/spitfire/` |
| `models/bf109/` | Messerschmitt BF 109 / Jankenstein | https://sketchfab.com/3d-models/messerschmitt-bf-109-5a14d8cc4ee14c9bbd5ba13a38f44f44 | CC-BY 4.0 | przeróbka w Blenderze do `bf109-v3.glb` (skrypt `tools/blender/bf109.py`, grafika v2 G2a i v3 W15: lotki, stery, klapy i sloty na zawiasach, atlas 4K w plikach `bf109-v3-*-4k.avif`): bez podwozia i z zamkniętymi wnękami kół, wydechy uproszczone; dorobione linie blach i nity, okopcenia, lufy MG FF, chwyt powietrza, zastrzały usterzenia, rurka Pitota, drut anteny, wnętrze kabiny z pilotem, tarcza śmigła; tekstury przepieczone do jednego atlasu 2K, żółć przemalowana, oznaczenia bez zmian; 3 poziomy LOD. G5: z tego modelu powstały też `bf109-damage-v2.glb` (urwane końcówki skrzydeł, wrak) i `bf109-damage-v2.webp` (maska dziur i sadzy), skrypt `tools/blender/damage.py`. Menu v2 M2: podwozie z kółkiem ogonowym z tego samego źródła w osobnym pliku `bf109-gear-v1.glb` (skrypt `tools/blender/gear.py`): opony zbudowane od nowa i ugięte, golenie i osłony w barwie spodu samolotu, piasty RLM 02, otwarte wnęki kół namalowane na przykrywkach. Grafika v3 W12: z tego modelu wycięte też odłamki `bf109-debris-v2.glb` (rozdarte poszycie, dorobione żebra i podłużnice; skrypt `tools/blender/debris.py`). Źródło: `assets-src/bf109/` |
| `models/zero/` | Mitsubishi A6M2 ZERO - zeke / Savinien B. | https://sketchfab.com/3d-models/mitsubishi-a6m2-zero-zeke-d701787b75fa4c979792b0c0c14221e2 | CC-BY 4.0 | przeróbka w Blenderze do `zero-v3.glb` (skrypt `tools/blender/zero.py`, grafika v2 G2b i v3 W16: lotki, stery i klapy wycięte i osadzone na zawiasach, atlas 4K w plikach `zero-v3-*-4k.avif`): bez podwozia, kółka ogonowego i zbiornika podwieszanego, brzuch i wnęki zasklepione; siatka odchudzona; malowanie zrobione od nowa (szarozielone z 1940 r., czarna osłona silnika, hinomaru bez obwódki, numer na stateczniku); dorobione linie blach i nity, okopcenia, pilot, przezroczyste szyby, drut anteny, tarcza śmigła; śmigło i kołpak rozdzielone; jeden atlas 2K, 3 poziomy LOD. G5: z tego modelu powstały też `zero-damage-v2.glb` (urwane końcówki skrzydeł, wrak) i `zero-damage-v2.webp` (maska dziur i sadzy), skrypt `tools/blender/damage.py`. Menu v2 M3: podwozie z kółkiem ogonowym i klapami z tego samego źródła w osobnym pliku `zero-gear-v1.glb` (skrypt `tools/blender/gear.py`): opony zbudowane od nowa i ugięte, malowanie zrobione od nowa (czarne golenie, osłony w barwie spodu samolotu), otwarte wnęki kół namalowane na przykrywkach. Grafika v3 W12: z tego modelu wycięte też odłamki `zero-debris-v2.glb` (rozdarte poszycie, dorobione żebra i podłużnice; skrypt `tools/blender/debris.py`). Źródło: `assets-src/zero/` |
| `dogfight-splash.jpg` | Grafika promo „Dogfight" / Tatanga (własna) | — (materiał projektu) | własny (©, all rights reserved) | ekran pierwszego wczytania strony (menu v2 M8) |
| `textures/fx/clouds-v1.webp` | Atlas chmur / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | 8 kłębów z objętości, render w Blenderze z 6 kierunków światła (skrypt `tools/blender/clouds.py`, grafika v2 G4) |
| `textures/fx/cloud-shapes-v1.bin`, `textures/fx/cloud-noise-v1.bin`, `textures/fx/cloud-cover-v1.bin` | Bryły chmur, szum i krycie obrazków (do cieni) / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | te same 8 kłębów w trzech wymiarach i kafelkowy szum (skrypt `tools/blender/cloud_volumes.py`, grafika v3 W7) |
| `textures/terrain/island-normal-*-v3.avif`, `island-masks-v3.avif`, `island-light-v4.avif`, `island-height-v2.bin` | Rzeźba, maski i światło wyspy / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | erozja i wypiek z heightmapy gry (skrypty `tools/blender/island_relief.py` i `tools/island-relief.ts`, grafika v3 W4) |
| `textures/ground/basalt-*-v1.avif` | Rock Face 04 / Polyhaven | https://polyhaven.com/a/rock_face_04 | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `textures/ground/scree-*-v1.avif` | Rocks Ground 01 / Polyhaven | https://polyhaven.com/a/rocks_ground_01 | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `textures/ground/grass-*-v1.avif` | Rocky Terrain 02 / Polyhaven | https://polyhaven.com/a/rocky_terrain_02 | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `textures/ground/earth-*-v1.avif` | Aerial Ground Rock / Polyhaven | https://polyhaven.com/a/aerial_ground_rock | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `textures/ground/sand-*-v1.avif` | Aerial Beach 01 / Polyhaven | https://polyhaven.com/a/aerial_beach_01 | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `textures/ground/wetsand-*-v1.avif` | Aerial Beach 02 / Polyhaven | https://polyhaven.com/a/aerial_beach_02 | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `textures/ground/snow-*-v1.avif` | Snow 02 / Polyhaven | https://polyhaven.com/a/snow_02 | CC0 (atrybucja niewymagana) | JPG 4K → AVIF 1K/2K/4K: barwa wyrównana do gry, normalna, szorstkość i wysokość w jednym pliku (skrypt `tools/blender/ground_textures.py`, grafika v3 W4) |
| `models/ground/` | Stanowisko AA, lotnisko, port, latarnia, skały, stanowisko postojowe z menu / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | modele i tekstury zbudowane od zera w Blenderze (skrypty `tools/blender/aa_gun.py` i `ground.py`, grafika v2 G6; `apron.py`, menu v2 M4) |
| `textures/fx/gunfire-v1.webp` | Atlas strzelania: płomienie z luf, iskry, wybuch 20 mm, kurz, woda, dym / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | symulacja gazu i render w Blenderze (skrypt `tools/blender/gunfire.py`, grafika v2 G7) |
| `textures/fx/blasts-v1-*` | Wybuchy, plusk i dym: krycie, światło z sześciu stron, temperatura i ruch / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | symulacja gazu, cząstki i render w Blenderze (skrypt `tools/blender/blasts.py`, grafika v3 W12) |
| `models/ground/crater-v1*` | Krater i wypalona plama po rozbiciu / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | siatki i tekstury policzone od zera (skrypt `tools/blender/crater.py`, grafika v3 W12) |
| `draco/` | Dekoder Draco / Google | https://github.com/google/draco | Apache-2.0 | bez zmian; skopiowane z `three` (`examples/jsm/libs/draco/gltf/`) do dekompresji modeli `.glb`; odświeżać po bumpie `three` (patrz `assets/draco/README.md`) |
| `textures/water/foam-v1.webp` | Koronka piany i podmuchy wiatru / Tatanga (własny) | — (materiał projektu) | własny (©, all rights reserved) | wzór liczony w skrypcie `tools/blender/foam.py` (grafika v2 G8) |
| `textures/waternormals.jpg` | Mapa normalnych wody / projekt three.js | https://github.com/mrdoob/three.js/blob/master/examples/textures/waternormals.jpg | MIT (three.js) | bez zmian; od G8 nieużywana w grze |
| `textures/lensflare0.png` | Tarcza lens flare / projekt three.js | https://github.com/mrdoob/three.js/blob/master/examples/textures/lensflare/lensflare0.png | MIT (three.js) | bez zmian; efekt słońca (`sun-flare.ts`) |
| `textures/lensflare3.png` | Duchy lens flare / projekt three.js | https://github.com/mrdoob/three.js/blob/master/examples/textures/lensflare/lensflare3.png | MIT (three.js) | bez zmian; efekt słońca (`sun-flare.ts`) |
| `models/trees/trees-*v2*` i `flora-v2-*` | Fir Tree 01 / Polyhaven | https://polyhaven.com/a/fir_tree_01 | CC0 (atrybucja niewymagana) | drzewa z bliska (grafika v3 W9, w grze od W10): gałązki ze skanu wyrenderowane do wspólnego atlasu `flora-v2-*`, rozstawione tam, gdzie stoją w skanie; trzy poziomy i obrazki z głębią (skrypt `tools/blender/flora.py` pobiera skan sam) |
| `models/trees/trees-*v2*` i `flora-v2-*` | Pine Tree 01 / Polyhaven | https://polyhaven.com/a/pine_tree_01 | CC0 (atrybucja niewymagana) | drzewa z bliska (grafika v3 W9, w grze od W10): gałązki ze skanu wyrenderowane do wspólnego atlasu `flora-v2-*`, rozstawione tam, gdzie stoją w skanie; trzy poziomy i obrazki z głębią (skrypt `tools/blender/flora.py` pobiera skan sam) |
| `models/trees/trees-*v2*` i `flora-v2-*` | Tree Small 02 / Polyhaven | https://polyhaven.com/a/tree_small_02 | CC0 (atrybucja niewymagana) | drzewa z bliska (grafika v3 W9, w grze od W10): gałązki ze skanu wyrenderowane do wspólnego atlasu `flora-v2-*`, rozstawione tam, gdzie stoją w skanie; trzy poziomy i obrazki z głębią (skrypt `tools/blender/flora.py` pobiera skan sam) |
| `models/trees/bushes-v2.glb` i `flora-v2-*` | Searsia Burchellii / Polyhaven | https://polyhaven.com/a/searsia_burchellii | CC0 (atrybucja niewymagana) | krzew `bush_a` (grafika v3 W9): gałązki wycięte ze skanu, rozstawione w miejscach jego listowia (skrypt `tools/blender/flora.py`) |
| `models/trees/bushes-v2.glb` i `flora-v2-*` | Searsia Lucida / Polyhaven | https://polyhaven.com/a/searsia_lucida | CC0 (atrybucja niewymagana) | krzew `bush_b` (grafika v3 W9): gałązki wycięte ze skanu, rozstawione w miejscach jego listowia (skrypt `tools/blender/flora.py`) |
| `models/trees/bushes-v2.glb` i `flora-v2-*` | Othonna Cerarioides / Polyhaven | https://polyhaven.com/a/othonna_cerarioides | CC0 (atrybucja niewymagana) | krzew `bush_c` (grafika v3 W9): gałązki wycięte ze skanu, rozstawione w miejscach jego listowia (skrypt `tools/blender/flora.py`) |
| `models/trees/boulders-v2*` | Boulder 01 / Polyhaven | https://polyhaven.com/a/boulder_01 | CC0 (atrybucja niewymagana) | głaz `boulder_a` (grafika v3 W9): siatka odchudzona do 2000 trójkątów, wypukłości przeniesione ze skanu, barwa wyrównana do bazaltu (skrypt `tools/blender/boulders.py`) |
| `models/trees/boulders-v2*` | Namaqualand Boulder 03 / Polyhaven | https://polyhaven.com/a/namaqualand_boulder_03 | CC0 (atrybucja niewymagana) | głaz `boulder_b` (grafika v3 W9): siatka odchudzona do 2000 trójkątów, wypukłości przeniesione ze skanu, barwa wyrównana do bazaltu (skrypt `tools/blender/boulders.py`) |
| `models/trees/boulders-v2*` | Rock 07 / Polyhaven | https://polyhaven.com/a/rock_07 | CC0 (atrybucja niewymagana) | głaz `boulder_c` (grafika v3 W9): siatka odchudzona do 2000 trójkątów, wypukłości przeniesione ze skanu, barwa wyrównana do bazaltu (skrypt `tools/blender/boulders.py`) |
| `models/trees/boulders-v2*` | Rock 09 / Polyhaven | https://polyhaven.com/a/rock_09 | CC0 (atrybucja niewymagana) | głaz `boulder_d` (grafika v3 W9): siatka odchudzona do 2000 trójkątów, wypukłości przeniesione ze skanu, barwa wyrównana do bazaltu (skrypt `tools/blender/boulders.py`) |
| `models/undergrowth/undergrowth-v1*` | Grass Medium 01 / Polyhaven | https://polyhaven.com/a/grass_medium_01 | CC0 (atrybucja niewymagana) | trawa na łące, wysoka i wyschnięta na wydmach (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `models/undergrowth/undergrowth-v1*` | Grass Medium 02 / Polyhaven | https://polyhaven.com/a/grass_medium_02 | CC0 (atrybucja niewymagana) | trawa na łące, wysoka i wyschnięta na wydmach (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `models/undergrowth/undergrowth-v1*` | Celandine 01 / Polyhaven | https://polyhaven.com/a/celandine_01 | CC0 (atrybucja niewymagana) | żółte kwiaty (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `models/undergrowth/undergrowth-v1*` | Flower Ursinia / Polyhaven | https://polyhaven.com/a/flower_ursinia | CC0 (atrybucja niewymagana) | pomarańczowe kwiaty (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `models/undergrowth/undergrowth-v1*` | Flower Heliophila / Polyhaven | https://polyhaven.com/a/flower_heliophila | CC0 (atrybucja niewymagana) | jasne kwiaty (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `models/undergrowth/undergrowth-v1*` | Dandelion 01 / Polyhaven | https://polyhaven.com/a/dandelion_01 | CC0 (atrybucja niewymagana) | mlecze (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `models/undergrowth/undergrowth-v1*` | Fern 02 / Polyhaven | https://polyhaven.com/a/fern_02 | CC0 (atrybucja niewymagana) | paprocie: każdy liść skanu jako pasek z czterech przekrojów (grafika v3 W11): kępki ze skanu wyrenderowane do wspólnego atlasu, barwa wyrównana do gruntu; kamyki w tym samym pliku pochodzą z `boulders-v2.glb` (skrypt `tools/blender/undergrowth.py` pobiera skan sam) |
| `audio/engine-spitfire.ogg` | „Airplane - Piper - Engine Test" / stereostereo | https://freesound.org/people/stereostereo/sounds/614788/ | CC-BY 4.0 | **stały** run silnika tłokowego (Piper, kontrolowane stałe obroty) — wybrany za **płaską obwiednię** (≈±0,5 dB, bez „surge"/throbu) i basowe ciało (fundament ~194 Hz); **bezszwowa pętla 4,0 s** z regionu t=4,0–8,0 s — wysokość stała (brak dryftu), **wolny od transientów** (omija krótki skrzyp na ~3,7 s, który w wersji 5 s wracał raz na pętlę — user 2026-06-24; zweryfikowane detektorem HF: pik 67→16), równomocowy crossfade 0,3 s, RMS dopasowane do Bf 109, mono OGG (faza 21; podmieniony 2026-06-24 po serii odrzuceń: `110736` „P51 supercharger" = **przelot** → „przelatujący samolot z ziemi"; `276597` Merlin static = **podkręcanie obrotów co 2–4 s** (operator blipował gazem → pętla cyklicznie „dodawała gazu"). Nie-Merlin (świadomy kompromis: priorytet user = silnik **stały, z bliska, nie przelot**; V12 run-up `161117` ma lepszy timbr 110 Hz, ale jest CC-BY-**NC** + multi-samolot + mniej płaski) |
| `audio/engine-bf109.ogg` | „Bf-109 — Daimler-Benz Run-Up" / Fight2FlyPhoto | https://freesound.org/people/Fight2FlyPhoto/sounds/142898/ | CC-BY 3.0 | autentyczny silnik **Daimler-Benz DB 601** (Bf 109 E-3); wycięty ~4 s segment run-up, mono OGG (faza 21) |
| `audio/engine-zero.ogg` | „P-47 Thunderbolt Startup" / Fight2FlyPhoto | https://freesound.org/people/Fight2FlyPhoto/sounds/142900/ | CC-BY 3.0 | **gwiazdowiec** P&W R-2800 (dwurzędowy radialny — rodzina brzmieniowa jak Sakae Zero); bezszwowa pętla 4,0 s ze STAŁEGO biegu po rozruchu (t=46,5–50,5 s; rozrzut 1,1 dB, bez transientów — kryteria fazy 21), crossfade równomocowy 0,3 s, RMS wyrównane do `engine-bf109.ogg`, mono OGG (trzeci samolot, etap 2; odrzucony 143556 „Fw-190 Taxiing" — podjeżdża, poziom narasta) |
| `audio/guns-mg.ogg` | „MACHINE GUN CLEAN" / EricsSoundschmiede | https://freesound.org/people/EricsSoundschmiede/sounds/457408/ | CC0 (atrybucja niewymagana) | grzechot karabinu maszynowego (Spitfire .303 / Bf 109 MG 17 — ton różnicowany pitch'em w kodzie); pętla, mono OGG (faza 21) |
| `audio/cannon.ogg` | „Cannon Shot" / qubodup | https://freesound.org/people/qubodup/sounds/187767/ | CC0 (atrybucja niewymagana) | dudnienie działka **20 mm MG FF** (Bf 109); pojedynczy strzał, mono OGG (faza 21) |
| `audio/explosion.ogg` | „Nearby explosion with debris" / juskiddink | https://freesound.org/people/juskiddink/sounds/108641/ | CC-BY 4.0 | wybuch przy rozbiciu/plusku; ~3 s, mono OGG (faza 21) |
| `audio/hit-bullet-0…2.ogg` | „Steel_Sheet_Banging.wav" / mickyman5000 | https://freesound.org/people/mickyman5000/sounds/340495/ | CC0 (atrybucja niewymagana) | pocisk karabinowy we własny samolot: trzy osobne uderzenia w stalową blachę, 0,32 s, tempo 1,05–1,2, mono OGG |
| `audio/hit-bullet-3.ogg` | „Kicking_Dumpster.wav" / kmyers1316 | https://freesound.org/people/kmyers1316/sounds/344592/ | CC0 (atrybucja niewymagana) | jak wyżej, kopnięty metalowy kontener, tempo 1,15 |
| `audio/hit-shell-0…1.ogg` | „BOOMING PUNCHY EXPLOSION" / misosound; „Debris Falling on Tank 1.wav" / Richard27; blacha z 340495 i 344592 | https://freesound.org/people/misosound/sounds/251759/ ; https://freesound.org/people/Richard27/sounds/530209/ | CC0 (atrybucja niewymagana) | pocisk 20 mm we własny samolot: wybuch, rozdzierana blacha (tempo 0,72) i po 70 ms odłamki; 1,2 s, mono OGG |
| `fonts/league-gothic-*.woff2` | League Gothic / The League of Moveable Type | https://github.com/theleagueof/league-gothic | OFL 1.1 (`fonts/league-gothic-OFL.txt`) | bez zmian; podzbiory `latin` i `latin-ext` z pakietu `@fontsource/league-gothic` 6.0.0 (menu v2 M6) |
| `fonts/barlow-semi-condensed-*.woff2` | Barlow Semi Condensed / The Barlow Project Authors | https://github.com/jpt/barlow | OFL 1.1 (`fonts/barlow-OFL.txt`) | bez zmian; grubości 400 i 600, podzbiory `latin` i `latin-ext` z pakietu `@fontsource/barlow-semi-condensed` 6.0.0 (menu v2 M6) |
| `fonts/stick-no-bills-*.woff2` | Stick No Bills / Mooniak | https://github.com/mooniak/stick-no-bills-font | OFL 1.1 (`fonts/stick-no-bills-OFL.txt`) | bez zmian; grubość 700, podzbiory `latin` i `latin-ext` z Google Fonts (blacha i papier w menu) |
| `fonts/special-elite-*.woff2` | Special Elite / Astigmatic (Brian J. Bonislawsky) | https://fonts.google.com/specimen/Special+Elite | Apache 2.0 (`fonts/special-elite-LICENSE.txt`) | bez zmian; podzbiory `latin` i `latin-ext` z Google Fonts (blacha i papier w menu) |
| `menu/*-v1.avif` | Painted Metal 004, Paper 005, Paper 006 / ambientCG | https://ambientcg.com/a/PaintedMetal004 ; https://ambientcg.com/a/Paper005 ; https://ambientcg.com/a/Paper006 | CC0 (atrybucja niewymagana) | farba przemalowana i wyrenderowana w Blenderze na własnych tabliczkach, ramie, okienku, klawiszu i zacisku; kartka złożona z obu papierów, z plamami i zagięciami z szumu (skrypt `tools/blender/menu_textures.py` pobiera źródła sam) |
| `favicon.svg` | Ikona karty / Tatanga (własna) | — (materiał projektu) | własny (©, all rights reserved) | sylwetka samolotu (menu v2 M6) |

Świst opływu, buffet przeciągnięcia i klik UI są **syntetyzowane proceduralnie**
(Web Audio, bez sampli) — nie wymagają atrybucji. Wszystkie sample audio pobrane z freesound.org
i przekonwertowane `ffmpeg` (wycinek + mono + OGG); szczegóły strojenia w `packages/client/src/audio/`.

## Pełne uznania autorstwa (formuła wymagana przez autora)

**`models/spitfire/`** — model 3D Spitfire'a:

> This work is based on "Supermarine Spitfire Mk.IIa"
> (https://sketchfab.com/3d-models/supermarine-spitfire-mkiia-a49be5ab6d624e75b55231948a31b1b3)
> by barking_dogo (https://sketchfab.com/barking_dogo)
> licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

Oryginał formuły i licencji: `assets-src/spitfire/license.txt`.

**`models/bf109/`** — model 3D Messerschmitta Bf 109 (drugi samolot, faza 19b):

> This work is based on "Messerschmitt BF 109"
> (https://sketchfab.com/3d-models/messerschmitt-bf-109-5a14d8cc4ee14c9bbd5ba13a38f44f44)
> by Jankenstein (https://sketchfab.com/Jankenstein)
> licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

Oryginał formuły i licencji: `assets-src/bf109/license.txt`. Atrybucja widoczna też na ekranie
„Autorzy” w menu (wymóg CC-BY przy publicznym deployu).

**`models/zero/`** — model 3D A6M2 Zero (trzeci samolot, etap 2):

> This work is based on "Mitsubishi A6M2 ZERO - zeke"
> (https://sketchfab.com/3d-models/mitsubishi-a6m2-zero-zeke-d701787b75fa4c979792b0c0c14221e2)
> by Savinien B. (https://sketchfab.com/SavinienBerault)
> licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

Oryginał formuły i licencji: `assets-src/zero/license.txt`. Atrybucja widoczna też na ekranie
„Autorzy” w menu (wymóg CC-BY przy publicznym deployu).

**`audio/engine-spitfire.ogg`** — silnik Spitfire'a (stały run silnika tłokowego, faza 21):

> "Airplane - Piper - Engine Test.wav" (https://freesound.org/people/stereostereo/sounds/614788/)
> by stereostereo -- licensed under CC-BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

**`audio/engine-bf109.ogg`** — silnik Daimler-Benz DB 601 (Bf 109, faza 21):

> "Bf-109 - Daimler-Benz Run-Up" (https://freesound.org/people/Fight2FlyPhoto/sounds/142898/)
> by Fight2FlyPhoto -- licensed under CC-BY 3.0 (http://creativecommons.org/licenses/by/3.0/)

**`audio/engine-zero.ogg`** — silnik gwiazdowy (Zero, trzeci samolot etap 2):

> "P-47 Thunderbolt Startup" (https://freesound.org/people/Fight2FlyPhoto/sounds/142900/)
> by Fight2FlyPhoto -- licensed under CC-BY 3.0 (http://creativecommons.org/licenses/by/3.0/)

**`audio/explosion.ogg`** — wybuch (faza 21):

> "Nearby explosion with debris.wav" (https://freesound.org/people/juskiddink/sounds/108641/)
> by juskiddink -- licensed under CC-BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

Atrybucje CC-BY audio widać też na ekranie „Autorzy” w menu. Listę w grze trzyma `packages/client/src/menu/credits.ts`:
nowy asset CC-BY dopisywać tu i tam.

**`hud/horizon-face.svg` + `hud/horizon-card.svg`** — sztuczny horyzont HUD (replika Sperry F3,
rozcięta na warstwę statyczną obudowy i ruchomą kartę; sesja 2026-07-12):

> This work is a derivative of "Sperry F3 artificial horizon"
> (https://commons.wikimedia.org/wiki/File:Sperry_F3_artificial_horizon.svg)
> by Flappiefh, licensed under CC BY-SA 4.0
> (https://creativecommons.org/licenses/by-sa/4.0/).
> Modifications: split into static face and movable card layers, oversized sky/ground
> background added to the card. The derived SVGs are likewise CC BY-SA 4.0.

Atrybucja widoczna też na ekranie „Autorzy” w menu (wymóg BY przy publicznym deployu);
ShareAlike obejmuje pochodne PLIKI SVG (są pod tą samą licencją), nie kod gry.
