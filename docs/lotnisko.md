# Lotnisko: lądowanie, obsługa na ziemi i ponowny start

**Status: kod N1–N4 gotowy (2026-12-26, „Wynik N4” niżej). Zostało strojenie po pierwszej grze użytkownika.** Realizacja w etapach **N1–N4**, jeden etap = jedna sesja od `/clear`.
Protokół **v12**, więc wdrożenie to front i back razem. Można wdrażać.

---

## 1. Cel

Gracz może wrócić na lotnisko, wylądować, postać 30 s bez ruchu i wystartować z pełną amunicją, pełnym paliwem i naprawionym samolotem.
Dziś każde dotknięcie ziemi to śmierć (`updateLifecycle` w `shared/src/world/lifecycle.ts`), a lotnisko jest tylko ozdobą.

To świadoma zmiana wcześniejszej decyzji: `PLAN.md` wymienia brak startu i lądowania wśród rzeczy, których nie robimy. Wpis poprawić w N1.

## 2. Decyzje

| # | Temat | Decyzja |
| - | ----- | ------- |
| D1 | Boty | **User:** boty nie lądują |
| D2 | Bezpieczeństwo na ziemi | **User:** stojący samolot można zniszczyć, ale atakują go tylko ludzie. Boty atakują w podejściu i po starcie |
| D3 | Liczba lotnisk | **User:** jedno, wspólne dla wszystkich |
| D4 | Podwozie | **User:** wysuwane ręcznie, klawisz **G**. Przyziemienie bez podwozia to rozbicie |
| D5 | Obsługa | Założenie: po pełnych 30 s bez ruchu wszystko wraca naraz. Ruszenie zeruje licznik, trafienie nie. Liczba lądowań bez limitu |
| D6 | Gdzie | Założenie: obsługa działa na całym lotnisku, także na pasie. Przyziemić można też na płaskiej plaży wokół, ale bez obsługi. Gdzie indziej kontakt z ziemią rozbija jak dziś |
| D7 | Hamulce | Założenie: działają same, gdy gaz jest na zerze. Bez osobnego klawisza |
| D8 | Broń na ziemi | Założenie: zablokowana. Inaczej stojący gracz strzelałby do botów, które go nie atakują |
| D9 | Początek meczu | Założenie: bez zmian, w powietrzu |
| D10 | Warunki lądowania | **User (2026-12-26):** na razie w miarę realistyczne, bez łagodzenia. Limit nosa zostaje +20°, ocena po pierwszej grze (N2) |

**Skutek D1, przyjęty świadomie:** mecz jest na jedno życie, więc pełna naprawa działa prawie jak drugie, a mają ją tylko ludzie.
Ceną są ok. 2 minuty poza strefą (§3). Gdyby gra z botami zrobiła się za łatwa, wydłużyć postój albo naprawiać samolot tylko częściowo.

## 3. Co już wiadomo

### Teren
Układ lotniska jak w `tools/blender/ground.py`: początek w punkcie świata (60, −3470), oś X wzdłuż pasa, +Y ku morzu.

| Obszar | X [m] | Y [m] | Pomiar |
| ------ | ----- | ----- | ------ |
| pas startowy | ±600 | ±21 | 9,1–10,7 m n.p.m. |
| **obszar obsługi**: pas, drogi kołowania, plac | ±600 | −60 … +24 | spadek do 0,8 % |
| **obszar lądowania**: obsługa i plaża wokół | −900 … +1200 | −60 … +60 | spadek do 0,8 %, `heightAt` zgodne z rysowanym terenem do 6 cm |

- Szerzej się nie da: przy Y = +100 albo X = −1000 zaczynają się skarpy (17 % i 6 %).
- Za Y = −60 stoją hangary i namioty, więc granica od strony lądu oznacza po prostu wjazd w zabudowę.
- Teren zostaje bez zmian, więc `ground.py` i wypieków światła nie trzeba puszczać od nowa.
- Lotnisko leży 3471 m od środka wyspy, czyli 471 m poza strefą. Do najbliższego stanowiska AA jest 3 km przy zasięgu 1 km.

### Podejście i start
Próba na fizyce gry: prosty pilot sterujący przez instruktora, 350 km/h na 500 m, 4,5 km od progu, ścieżka 4°, wyrównanie od 8 m.
„Miejsce” liczone od punktu celowania:

| Opór podwozia (dodatek do `cd0`) | Spitfire | Bf 109 | Zero |
| --- | --- | --- | --- |
| 0 | 212 km/h, 766 m za | 294 km/h, 226 m przed | 193 km/h, 840 m za |
| 0,03 | 207 km/h, 229 m za | 289 km/h, 227 m przed | 188 km/h, 42 m za |
| 0,05 | 206 km/h, 63 m za | 286 km/h, 229 m przed | 196 km/h, 255 m przed |

- **Lądowanie jest wykonalne**, ale samoloty słabo wytracają prędkość. Bez podwozia, które wyraźnie hamuje, przelatują połowę pasa.
- **Bf 109 przyziemia za szybko.** Pełne klapy można mu wysunąć dopiero poniżej 250 km/h, a pilot w próbie nie używał pozycji „bojowe” (do 400 km/h). W N1 to
  pierwsza rzecz do sprawdzenia.
- Opadanie przy przyziemieniu wynosiło 0,6–2,0 m/s, a w gorszych próbach do 2,6 m/s.
- Prosty rachunek startu: Spitfire 343 m i 18 s, Bf 109 419 m i 20 s, Zero 274 m i 16 s. Pas wystarcza z zapasem.

Cały cykl to ok. **2 minuty**: podejście 50 s, dobieg 16 s, postój 30 s, start 20 s. Strefę przejmuje się w 3 minuty, więc w walce 1 na 1 lądowanie
jest ryzykowne, gdy przeciwnik ma już ponad minutę kontroli.

### Co jest gotowe
- **Modele podwozia** trzech samolotów (`*-gear-v1.glb`, menu M1–M3). Węzeł `stance` podaje wysokość i pochylenie samolotu stojącego na trzech punktach:
  Spitfire 1,24 m i 13°, Bf 109 1,13 m i 13°, Zero 1,68 m i 12°.
- **Wolne bity w protokole:** bity 4–7 w bajcie flag INPUT i bity 4–7 w bajcie flag encji w snapshocie. Żadna ramka nie urośnie.
- **Mechanizm ukrytego stanu** (`HiddenPilotState`), w którym mieści się wysuwanie podwozia.
- Kamera ma już dolną granicę 3 m nad gruntem (`online-main.ts`).

## 4. Jak to ma działać

### 4.1 Podwozie
- **G** wysuwa i chowa. Ruch trwa kilka sekund (`gearFrac` od 0 do 1), a kontakt z ziemią przeżywa tylko samolot z podwoziem w pełni wysuniętym.
- Powyżej prędkości granicznej podwozie się nie wysunie, a HUD mówi dlaczego. Wysunięte wcześniej nie urywa się, tylko mocno hamuje.
- Na ziemi nie da się go schować.
- `gearFrac` przechodzi z ticku na tick, więc **musi trafić do `HiddenPilotState`**. Opór podwozia dokłada się w `effectivePlaneConfig` tak jak klapy.

Nowa sekcja `gear` w JSON każdego samolotu. Wartości po strojeniu w N1:

| Pole | Wartość | Znaczenie |
| ---- | ----- | --------- |
| `cd0Add` | 0,06 | opór wysuniętego podwozia |
| `extendTimeS` | 5 | czas pełnego ruchu |
| `maxExtendKmh` | 320 | powyżej nie da się wysunąć |
| `standHeightM`, `standPitchDeg` | z `stance` | postawa na ziemi; zgodność z plikiem GLB pilnuje test |
| `wheelForwardM` | z modelu | koła przed środkiem samolotu; z uniesionym ogonem samolot stoi przez to o 0,5 m wyżej |
| `maxSinkMs` | 4 | szybsze opadanie = rozbicie |
| `brakeDecelG` | 0,35 | hamowanie przy gazie na zerze |
| `rollingDrag` | 0,05 | opór toczenia |

To wartości rozgrywkowe, nie historyczne (źródła w „Wyniku N1”).

### 4.2 Przyziemienie
Jeden punkt decyzji „co znaczy dotknąć ziemi”, wspólny dla serwera i klienta. Zapowiadał go `refaktoring.md` (RF8). Samolot przechodzi w `onGround`, gdy spełnia
wszystkie warunki:
1. jest w obszarze lądowania i ma podwozie w pełni wysunięte,
2. opada wolniej niż `maxSinkMs`,
3. przechył do 15°, nos od −5° do +20°,
4. kierunek lotu odchylony od nosa najwyżej o 15°.

W przeciwnym razie rozbija się jak dziś. Obecny margines 2 m (`CRASH_MARGIN_M`) jest większy niż wysokość stojącego samolotu, więc z wysuniętym podwoziem nad obszarem lądowania
nie obowiązuje: o wszystkim decyduje chwila, w której koła dotykają ziemi. W każdym innym przypadku margines zostaje. Odbić od ziemi nie modelujemy.

### 4.3 Ruch po ziemi
Osobny krok `groundStep` w `shared/src/physics/`, wywoływany przez `stepPilotedPlane` zamiast `pilotStep`. Osobny dlatego, że przy zerowej prędkości `pilotStep` widziałby
przeciągnięcie i liczył kierunki z wektora zerowego.

- Siły tylko wzdłuż nosa: ciąg, opór, toczenie, hamulce. Wysokość wynika z terenu, przechył jest zerowy.
- Pochylenie zależy od prędkości: stojący samolot opiera się na ogonie, a w rozbiegu ogon się unosi.
- Skręt: A/D, Q/E albo mysz. W miejscu nie skręca, a przy dużej prędkości skręca słabo.
- Poniżej 0,2 m/s na hamulcach prędkość spada dokładnie do zera. **„Bez ruchu” znaczy prędkość równą zero.**
- Paliwo i temperatura liczą się dalej tymi samymi funkcjami co w locie. Zmęczenie pilota mija, przeciągnięcie jest wyzerowane.
- Oderwanie: prędkość powyżej 1,1 prędkości przeciągnięcia, gaz co najmniej 0,6 i nos ciągnięty w górę (klawisz S albo celownik nad horyzontem co najmniej o kąt natarcia
  potrzebny do lotu). Warunek na gaz sprawia, że wyrównanie przy lądowaniu
  nie podrywa samolotu z powrotem.
- Wyjazd poza obszar lądowania to rozbicie.
- Kolizje między samolotami działają jak w locie. Przez hangary, namioty i inne ozdoby nadal się przejeżdża.

### 4.4 Obsługa
Liczy ją tylko serwer. Licznik rośnie, gdy samolot człowieka stoi bez ruchu w obszarze obsługi, nie płonie i czegoś mu brakuje. Po `SERVICE_TIME_S` = 30:
- pełna amunicja wszystkich grup i pełny bak,
- pełna wytrzymałość i wszystkie części sprawne,
- wyzerowany licznik przegrzania i awaria silnika,
- wyczyszczona lista napastników, więc dawne trafienia nie dają już asysty.

Nowych danych do klienta nie trzeba: amunicja, paliwo, wytrzymałość i uszkodzenia są w snapshocie. Postęp klient odlicza sam od chwili, gdy zapali się bit obsługi.

### 4.5 Protokół v12

| Ramka | Bit | Znaczenie |
| ----- | --- | --------- |
| INPUT | 4 | żądane podwozie (0 = schowane) |
| snapshot, flagi encji | 4 | podwozie wysunięte albo wysuwane |
| snapshot, flagi encji | 5 | na ziemi |
| snapshot, flagi encji | 6 | trwa obsługa |

`onGround` jest autorytatywne: klient przyjmuje je w `reconcile` przed odtworzeniem inputów.

### 4.6 Boty i samoloty bez pilota
- Wróg na ziemi znika botom z listy celów (`collectBotTargets`, `nearestEnemyOf`). Dopóki nikt nie wyląduje, wszystkie poziomy latają co do bitu jak dziś.
- Bot goniący lądującego musi zdążyć wyrwać, gdy cel zniknie tuż nad ziemią.
- **Rozłączony gracz na ziemi:** dzisiejszy autopilot dałby gaz 0,7 i samolot sam by ruszył. Na ziemi ma stać na hamulcach, a obsługa trwa dalej.
- Po powrocie do meczu klient ustawia klawisz podwozia według snapshotu. Inaczej pierwszy input schowałby podwozie w podejściu.

## 5. Etapy

**Warunki każdego etapu:** typecheck, testy i lint zielone; złote testy osiągów bez zmian; „Wynik Nn” w tym pliku; decyzje w `memory/`; status w `CLAUDE.md`.

### N1. Fizyka i protokół (shared)
**Zakres:**
- `world/airfield.ts`: położenie lotniska (od S8 w `world/island.ts`), obszar lądowania i obsługi. Test porównuje je z węzłami w `ground.json`, żeby pas w fizyce nie rozjechał się z narysowanym.
- Sekcja `gear` w JSON i loaderze, `gearFrac`, opór podwozia, `groundStep`, przyziemienie i oderwanie, protokół v12.
- Sonda `testing/landing-probe.ts`: podejście prostego pilota, dobieg, start; do strojenia i do testów.
- `PLAN.md`: usunięcie lądowania z listy rzeczy, których nie robimy.

**Kryteria (trzy samoloty):**
- z 350 km/h, 500 m i 4,5 km od progu prosty pilot zatrzymuje się na pasie; przyziemienie do 220 km/h i do 2,5 m/s opadania,
- start z miejsca do oderwania najwyżej 500 m,
- rozbicie przy: podwoziu schowanym albo w połowie ruchu, opadaniu 5 m/s, przechyle 25°, kontakcie poza obszarem,
- 60 s postoju bez NaN i bez pełzania; pozycja identyczna co do bitu,
- wyrównanie z gazem na zerze nie odrywa samolotu po przyziemieniu,
- predykcja: korekty w podejściu, dobiegu, postoju i starcie poniżej 0,05 m bez strat pakietów,
- samolot ze schowanym podwoziem leci co do bitu jak przed etapem.

#### Wynik N1 (2026-12-26)
1329 testów zielonych, **protokół v12**. W grze nic się jeszcze nie zmienia, bo klawisz G dochodzi w N2; nie wdrażać przed N2.

| | Spitfire | Bf 109 | Zero |
| --- | --- | --- | --- |
| przyziemienie (limit 220 km/h i 2,5 m/s) | 131 km/h, 0,7 m/s | 126 km/h, 1,8 m/s | 110 km/h, 0,9 m/s |
| przyziemienie i zatrzymanie, od początku pasa | 178 m, 326 m | 200 m, 340 m | 151 m, 258 m |
| podejście i dobieg | 57 s + 8 s | 86 s + 8 s | 64 s + 7 s |
| rozbieg (limit 500 m) | 329 m, 17 s | 448 m, 21 s | 270 m, 16 s |

- Pozostałe kryteria spełnione i pilnowane testami (`testing/landing-probe.test.ts`, `physics/gear.test.ts`, `net/reconcile-probe.test.ts`).
- **Predykcja:** bez kwantyzacji korekta w całym cyklu wynosi 0, przez prawdziwe pakiety do 2,7 cm (RTT 50–200 ms). Orientacja miewa korektę 0,5°, gdy klient przyziemi o tick
  wcześniej lub później.
- **Lot ze schowanym podwoziem bez zmian co do bitu:** 8 walk botów wszystkich poziomów i 9 lotów człowieka na losowych sterach, razem ok. 90 tys. ticków, porównane ze starym kodem.
- **Bf 109 ląduje bez kłopotu**, gdy pilot używa klap „bojowych”. Ryzyko z §7 odpada.

**Zmiany względem projektu:**
- Warunki lądowania sprawdza się na wysokości kół, a nie na 2 m. Inaczej samolot rozbijał się tuż po starcie, wznosząc się z nosem powyżej 20°.
- Celownik myszy musi być odpowiednio wysoko, żeby samolot się oderwał. Bez tego koła co chwilę wracały na pas.
- Podwozie nie chowa się poniżej 3 m nad gruntem. Inaczej G wciśnięte w rozbiegu rozbijałoby samolot w chwili oderwania.

**Prędkości graniczne podwozia w źródłach:** Spitfire II 160 mph, czyli 257 km/h (Pilot's Notes A.P. 1565B, jedna transkrypcja). Dla Bf 109 E i A6M2 nie znalazłem
danych z instrukcji. Limit 260 km/h jest w grze nie do użycia: z 350 km/h podwozie nie zdąży wyjść przed pasem. Stąd 320 km/h dla wszystkich.

**Do sprawdzenia w N2:**
- **Limit nosa +20° karze za zbyt wolne lądowanie.** Z pełnymi klapami nos przekracza 20° w locie poziomym poniżej ok. 122 km/h (Spitfire), 139 km/h (Bf 109) i 110 km/h (Zero), czyli
  17–28 km/h nad przeciągnięciem. Podręcznikowe lądowanie na trzech punktach może się więc skończyć rozbiciem. Na razie zostaje (D10); jeśli w grze będzie przeszkadzać, podnieść `LANDING_MAX_PITCH_DEG` do 28.
- **Nisko trzymany celownik wydłuża rozbieg.** Celownik 8° nad horyzontem: Bf 109 odrywa się po 1200 m, czyli na samym końcu pasa; przy 5° wyjeżdża poza lotnisko i się rozbija.
  Przy 17° wystarcza 470 m. Podpowiedź „celownik wyżej” albo S przydałaby się już w N2.
- Autopilot rozłączonego gracza chowa podwozie i daje gaz (`autopilotCommand`), dopóki N2 tego nie zmieni.

### N2. Serwer i grywalna wersja
**Zakres:**
- Obsługa, blokada broni na ziemi, cele botów i rozłączony gracz (§4.4, §4.6).
- Klient: klawisz G, predykcja, podwozie własne i obcych pokazywane bez animacji, proste wiersze HUD (podwozie, odliczanie obsługi).
- G dopisać do `CAPTURED_CODES`: gaz schodzi pod lewym Ctrl, a **Ctrl+G otwiera w przeglądarce wyszukiwanie**.

**Kryteria:**
- pełny cykl w teście `GameRoom`: uszkodzony samolot bez amunicji ląduje, stoi 30 s, startuje sprawny,
- ruszenie w 29. sekundzie nic nie daje; stojący poza obszarem obsługi też nic nie dostaje,
- 20 prób z botem każdego poziomu za lądującym: po przyziemieniu bot przestaje atakować i ani razu nie rozbija się o plażę,
- człowiek może zniszczyć stojący samolot; wrak zostaje na miejscu, a życie liczy się jak dotąd,
- zerwanie połączenia na postoju i powrót: samolot stoi, obsługa się kończy,
- walki botów bez lądowania identyczne co do bitu jak przed etapem,
- pełny cykl w przeglądarce, dwie karty: druga widzi lądowanie, postój i start.

#### Wynik N2 (2026-12-26)
1359 testów zielonych, protokół dalej v12. Da się grać: **G** wysuwa podwozie, a wdrożenie wymaga frontu i backendu razem.

- **Pełny cykl działa każdym samolotem**, w teście `GameRoom` i w przeglądarce na dwóch kartach. Obsługa trwała 30,0 s, a druga karta widziała lądowanie, postój i start.
  Latał prosty pilot z N1, nie człowiek; próba w przeglądarce zaczynała się 2,2 km przed pasem.
- **Powrót do meczu:** strona odświeżona w trakcie obsługi, samolot nie przesunął się ani o milimetr, naprawa skończyła się na czas.
- **Boty:** 20 prób na poziom, zero rozbić i zero strzałów po przyziemieniu; stojący nie jest już na liście celów. Raz as zderzył się z lądującym, który w tej próbie był niezniszczalny.
- **Kto zostanie na lotnisku sam przeciw botowi, przegrywa strefą po 223–238 s**, na każdym poziomie. Ukrywanie się na ziemi się nie opłaca.
- **Walki bez lądowania identyczne co do bitu:** 8 walk botów i 9 lotów człowieka, 88 tys. ticków.

**Zmiany względem projektu:**
- Rozłączony samolot w podejściu trzyma teraz wysokość, na pełnym gazie i z podwoziem. Dawny autopilot opadał 4–6 m/s i rozbijał się w kilkanaście sekund.
- Po powrocie klient bierze ze snapshotu także gaz, nie tylko podwozie. Domyślne 0,8 ruszyłoby stojący samolot.
- Uszkodzony samolot nie dymi poniżej 15 m/s, bo na postoju dym zasłaniał graczowi cały widok.
- HUD podpowiada w rozbiegu „celownik wyżej albo S”, gdy samolot mógłby już lecieć.

**Do oceny w grze:**
- **Boty nie atakują nisko.** Poniżej ok. 140 m nad gruntem włącza im się unikanie ziemi, więc końcówka podejścia i chwila po starcie są od nich wolne. D2 zakładało, że tam atakują. To dawne
  zachowanie botów, nie skutek lądowania.
- **Bf 109 z lekko uszkodzonym silnikiem** nie utrzyma wysokości na pełnych klapach i z podwoziem, nawet na pełnym gazie. Na klapach „bojowych” ląduje.
- Samolot na ziemi nie rzuca cienia (tak ustalono w grafice G3), więc na postoju wygląda, jakby wisiał nad piaskiem. Do rozważenia w N3.

### N3. Obraz i dźwięk
**Zakres:**
- `gear.py`: wersja podwozia do gry z osobną lewą i prawą golenią i osią obrotu, plus uproszczony LOD1. Pliki dla menu bez zmian.
- Animacja wysuwania u wszystkich samolotów. Kierunek składania różni się między samolotami, więc oś bierzemy z pliku, a nie z kodu. Chowa się też wnęka.
- Kurz spod kół, śmigło na małych obrotach, dźwięk toczenia, stuk przyziemienia i ruch podwozia. Nowe próbki audio wpisać w `LICENSES.md` i `menu/credits.ts`.
- Kamera na ziemi: ogon jest nisko, więc zwykłe ujęcie patrzy w piasek. Wyrównać je do poziomu.
- Po naprawie znikają sadza, dziury i dym.

**Kryteria:** podwozie do 10 tys. trójkątów w LOD0 i 1,5 tys. w LOD1, od 600 m niewidoczne; koła dotykają gruntu (± 5 cm); 8 samolotów z podwoziem najwyżej 1 ms drożej
na Radeonie z procesora (preset niski); zrzuty zaakceptowane przez usera.

#### Wynik N3 (2026-12-26)
1392 testy zielone, protokół dalej v12, a zmienił się tylko klient. ⏳ user: akceptacja zrzutów.

| Kryterium | Wynik |
| --------- | ----- |
| do 10 tys. trójkątów w LOD0, 1,5 tys. w LOD1, od 600 m niewidoczne | spełnione, najwięcej ma Zero: 9541 i 1444 |
| koła na gruncie ± 5 cm | w grze najwyżej 1,1 cm pod gruntem, na postoju do 2 mm |
| 8 samolotów z podwoziem do 1 ms drożej | 0,4 ms w locie i 0,5 ms na pasie (Radeon z procesora, 1080p, preset niski) |

- **Podwozie rusza się u wszystkich.** Spitfire i Bf 109 składają golenie na zewnątrz, Zero do środka, z klapami kół; prawa goleń idzie chwilę po lewej. Chowa się też wnęka i kółko ogonowe
  (w Spitfirze jest stałe). Snapshot niesie sam bit, więc ruch obcego samolotu klient odtwarza sam, w tempie z JSON.
- **Pliki:** `tools/blender/gear_parts.py` wycina ruchome części z gotowego `*-gear-v1.glb` do `*-gear-parts-v1.glb` (razem 222 KB). Pliki dla menu bez zmian. Po zmianie podwozia albo
  modelu samolotu puścić skrypt od nowa; pilnuje tego `scripts/gear-parts.test.ts`.
- **Cień na gruncie, którego brakowało po N2** (`ground-shadow.ts`): sylwetka rzucona wzdłuż słońca, z osobnym cieniem goleni i bez urwanego skrzydła. Tylko nad lotniskiem, bo tam grunt jest
  prawie płaski; słabnie od 15 m i znika na 60 m. Działa na każdym presecie, kosztu nie dało się zmierzyć.
- **Kurz** spod kół rośnie z prędkością, a przyziemienie wzbija osobny kłąb (`landing-fx.ts`). Śmigło na postoju kręci się wolno, widać łopaty.
- **Dźwięki bez nowych plików:** ruch podwozia, zatrzask, przyziemienie i toczenie liczy przy starcie `audio/landing-sounds.ts`, więc do `LICENSES.md` nie doszło nic.
- **Kamera na ziemi patrzy poziomo**, przejście trwa ok. 0,35 s.
- **Naprawa czyści wygląd.** Zadziałało bez zmian w kodzie: ślady trafień wynikają z poziomów stref w snapshocie. Sprawdzone przy lekkich uszkodzeniach.
- **Pełny cykl w przeglądarce, dwie karty, każdy samolot:** lądowanie, postój, obsługa, start i schowanie podwozia. Druga karta widziała to samo z opóźnieniem do 0,3 s, a dźwięki
  zgadzały się z obrazem. Latał prosty pilot z N1, nie człowiek.

**Do oceny w grze:** głośność i barwa dźwięków (sprawdzone tylko, czy i kiedy grają, nikt ich jeszcze nie słyszał), gęstość kurzu, ujęcie kamery w rozbiegu.

### N4. Prowadzenie gracza i strojenie
**Zakres:**
- Znacznik lotniska z odległością, gdy brakuje amunicji lub paliwa, samolot jest ciężko uszkodzony albo podwozie jest wysunięte.
- Podpowiedzi w podejściu: „wysuń podwozie (G)”, „za szybko”, „za duże opadanie”. Na ziemi: „zatrzymaj się”, odliczanie, „gotowy do startu”.
- Przyczyna nieudanego lądowania w komunikacie o rozbiciu. Klawisz G na ekranie „Sterowanie”. Wszystko po polsku i angielsku.
- Strojenie po pierwszym playteście, dokumentacja: `CLAUDE.md`, `docs/fizyka-lotu.md`.

**Kryteria:** user ląduje każdym samolotem po kilku próbach bez czytania instrukcji; na HUD-zie nic nowego, gdy samolot jest sprawny i leci z podwoziem schowanym.

#### Wynik N4 (2026-12-26)
1410 testów zielonych, protokół dalej v12, zmienił się tylko klient. **Strojenia nie było**, bo nikt jeszcze nie zagrał; główne kryterium (user ląduje każdym samolotem po kilku próbach) jest otwarte.

- **Znacznik lotniska** z odległością i powodem („lotnisko: amunicja, naprawa”). Pojawia się, gdy zostało do 15 % amunicji albo paliwa, skończyły się działka, wytrzymałość spadła do 40 %, jakaś część
  jest ciężko uszkodzona albo wysunięto podwozie. Strzałka poza kadrem działa zawsze, niezależnie od ustawienia strzałek na samoloty. Nad lotniskiem znacznik znika.
- **Podpowiedzi na środku ekranu**, zawsze jedna, najpilniejsza. W podejściu (do 2,5 km od pasa i 200 m nad gruntem): podwozie, opadanie, podejście wzdłuż pasa, „za szybko”, „za mało pasa”, a tuż nad ziemią także
  nos, przechył i lot bokiem. Na ziemi: dojazd na pas, „zatrzymaj się”, pożar, „gotowy do startu” i „nos w górę” (przeniesione z wierszy HUD-u).
- **„Za szybko” zależy od miejsca, nie od samej prędkości:** pojawia się, gdy przy hamowaniu 2,5 m/s² samolot nie stanie przed końcem pasa. Nad progiem to ok. 280 km/h, w połowie pasa ok. 200 km/h.
- **Przyczyna w komunikacie o rozbiciu**, np. „ROZBITY — ZA DUŻE OPADANIE: 6,2 m/s, LIMIT 4,0”. Zwykłe rozbicie poza lotniskiem albo w szybkim locie wygląda jak dotąd.
- Klawisz G i zdanie o obsłudze są na ekranie „Sterowanie”. Wszystko po polsku i angielsku.
- **Sprawdzone:** prosty pilot z N1 ląduje i startuje każdym samolotem bez ani jednego ostrzeżenia, a sprawny samolot ze schowanym podwoziem nie dostaje niczego (`landing-guide.test.ts`). W przeglądarce:
  znacznik, podpowiedzi, dwa rozbicia, lądowanie z obsługą i rozbieg.

**Do oceny w grze:** czy podpowiedzi nie przeszkadzają, czy 15 % i 40 % to dobre progi, limit nosa +20° (D10; teraz gra przynajmniej mówi „nos za wysoko”).

### Kolejność
**N1 → N2 → N3 → N4.** Po N2 warto zagrać: jeśli lądowanie jest za trudne albo nudne, taniej to poprawić przed modelami i dźwiękiem.

## 6. Playtest

| Po etapie | Na co patrzeć |
| --------- | ------------- |
| N2 | Czy da się wylądować myszą i samą klawiaturą? Czy 30 s nie nudzi? Czy opłaca się wracać? Czy gra z botami nie zrobiła się za łatwa? |
| N3 | Czy widać i słychać, że podwozie wyszło? Czy lądowanie obcego samolotu wygląda płynnie? |
| N4 | Czy nowy gracz sam trafi na lotnisko i zrozumie, czemu się rozbił? |

## 7. Ryzyka

| Ryzyko | Co robimy |
| ------ | --------- |
| Naprawa psuje mecze na jedno życie | Pokrętła: czas postoju i zakres naprawy. Ocena po N2 |
| Ukrywanie się na ziemi przed botami | Boty zajmują wtedy strefę i wygrywają po 3 minutach. Sprawdzić w N2, że tak się dzieje |
| Zaraz po starcie samolot jest wolny i bezbronny, a boty znów atakują | Tak wynika z D2. Gdyby start kończył się śmiercią, boty mogą ignorować samolot do 50 m wysokości |
| Bf 109 ląduje za szybko | Klapy „bojowe” w podejściu, większy opór podwozia; w ostateczności wyższa prędkość graniczna pełnych klap |
| Zerowa prędkość daje NaN poza fizyką (kamera, celownik, znaczniki, dźwięk) | Test postoju w N1, przejście tych miejsc w N2 |
| Drganie obrazu na granicy lot–ziemia, bo klient i serwer przyziemiają w innym ticku | `onGround` w snapshocie i kryterium korekt w N1; sprawdzić też na łączu ze stratami |
| Samolot stojący na pasie blokuje lądujących | Kolizja działa, a plaża obok pasa też nadaje się do lądowania |

## 8. Poza zakresem

Lądujące boty, start meczu z ziemi, drugie lotnisko, obrona AA lotniska, kolizje z budynkami, lądowanie bez podwozia, wodowanie, uszkodzenia samego podwozia,
obsługa częściowa, widoczni mechanicy i cysterna.

## 9. Jak mierzono

Skrypty jednorazowe na kodzie gry, bez zmian w repozytorium: `createTerrain` i `drawnTerrainHeightM` co 6–10 m, a podejście na `pilotStep` i `Instructor` z krokiem 1/60 s.
Podwozie udawał dodatek do `cd0` poniżej 300 km/h, a ziemię wysokość 10 m. Start i dobieg to rachunek na prawdziwym ciągu z założonym oporem toczenia i hamowaniem 0,35 g;
dobieg 16 s dotyczy przyziemienia przy ok. 200 km/h. Nic nie sprawdzano w przeglądarce ani z człowiekiem za sterami.
