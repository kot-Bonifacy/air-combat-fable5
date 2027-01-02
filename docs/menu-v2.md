# Menu v2 — hangar zamiast strony WWW

**Status: M1–M8 gotowe (2026-12-25), całość można wdrożyć (sam front).** Realizacja w etapach **M1–M8**, jeden etap = jedna sesja od `/clear`.
Etapy M1–M4 to Blender, M5–M8 to kod klienta. Całość jest czysto kliencka: bez protokołu (zostaje v11), bez serwera
i bez `packages/shared`. Deploy samego frontu.

---

## 1. Cel

Menu ma wyglądać jak w grze zainstalowanej na komputerze i budzić zaufanie: samolot stoi na lotnisku, menu leży na żywej scenie,
wybór maszyny od razu zmienia to, co widać, a wszystko da się obsłużyć samą klawiaturą. Dziś jest to formularz na tle grafiki:
listy rozwijane, karty z emoji, krój `monospace`.

## 2. Decyzje

| #  | Temat | Decyzja usera (2026-12-25) |
| -- | ----- | -------------------------- |
| D1 | Tło menu | Samolot **stoi na lotnisku z wysuniętym podwoziem** (nie w locie). Podwozie dorabiamy w Blenderze. |
| D2 | Układ | Osobno: Walka z botami, Gra wieloosobowa, Samoloty, Ustawienia, Sterowanie. |
| D3 | Pełny ekran | Tak, **bez instalowania czegokolwiek** (bez PWA, bez manifestu). Liczy się profesjonalny wygląd. |
| D4 | Nazwa | Wszędzie **DOGFIGHT** (dziś: „Air Combat” w karcie, „AIR COMBAT — DOGFIGHT” na ekranie startowym). |
| D5 | Tryb pracy | Najpierw projekt, etapy tak małe, żeby sesje z Blenderem miały zapas okna kontekstowego. |

Z innych projektów obowiązuje dalej: oznaczenia Bf 109 i grafiki tytułowej bez zmian (D3 w `grafika-v2-blender.md`), zrzuty do akceptacji
poza repo, cel 60 fps w 1080p na zintegrowanej grafice (preset niski).

## 3. Co sprawdziły próby (2026-12-25)

Obecne modele z gry połączone z podwoziem z plików źródłowych, najpierw w Cycles, potem w silniku gry na lotnisku.

| Pytanie | Wynik |
| ------- | ----- |
| Czy źródła mają podwozie? | ✅ wszystkie trzy; pasuje do `*-v2.glb` po przyłożeniu `GAME_FROM_SOURCE` ze skryptu danego samolotu |
| Czy trzeba ruszać modele do lotu? | ✅ nie: podwozie może być osobnym plikiem dokładanym tylko w menu |
| Czy lotnisko z G6 nadaje się na tło z wysokości oczu? | ✅ hangary, góra i chmury tak; ❌ **piasek z bliska jest rozmyty** |
| Czy samolot stoi na ziemi? | ❌ **wygląda, jakby wisiał**: teren nie przyjmuje cienia samolotu. Z prowizorycznym cieniem kadr jest wiarygodny |
| Koszt klatki, 1080p, Radeon z procesora | 12,1 ms (niski), 16,2 ms (średni); 96–102 tys. trójkątów, 46 draw calli |
| Koszt klatki, RTX 5070 Ti, preset wysoki | poniżej 1 ms (1600×900) |

Świat i tak rysuje się dziś co klatkę pod poczekalnią, tylko zasłania go tło. Scena menu nie dokłada więc nowego przebiegu.

### 3.1 Podwozie w źródłach

| | Spitfire | Bf 109 | Zero |
| -- | -- | -- | -- |
| Węzły | `Object_` 198, 200, 202, 204, 206, 210, 234, 236, 238, 240, 242 | `Cylinder.022`, `.023`, `.024`, `.029`, `.030`, `.031` (golenie i koła), `Cylinder.011`, `.019`, `Cube.034` (kółko ogonowe) | `Leg d`, `Leg g` |
| Trójkąty | ok. 7,6 tys. | ok. 9,5 tys. | 23,7 tys. (do odchudzenia) |
| Kółko ogonowe | jest w `spitfire-v2.glb` | ze źródła | **zlane z siatką `Corps`**, do wycięcia |
| Punkt styku koła głównego (x, y, z) [m] | ±0,883; −1,787; 2,155 | ±0,872; −1,705; 2,384 | ±2,002; −2,246; 2,433 |
| Pochylenie na ziemi | 13,2° | 12,8° | 13,6° (dziś mierzone na haku, nie na kółku: policzyć od nowa) |
| Wysokość środka nad ziemią [m] | 1,248 | 1,135 | 1,613 (jak wyżej) |

`Object_206` w Spitfirze to dwa ucha do holowania, po jednym na goleni (sprawdzone w M1), a nie poprzeczka.
`Cube.035` w Bf 109 to maszt anteny, nie podwozie.

**Wnęki kół.** Obecne modele mają je zasklepione, a na klapach jest namalowane schowane koło. Z kołami na ziemi byłoby widać koło
dwa razy, a kamera menu patrzy od dołu, więc to rzuca się w oczy. Plik podwozia musi więc zakryć klapę otwartą wnęką.

### 3.2 Kadr, od którego zaczynamy

Samolot w `x = 25, z = −3412` (przed hangarami, ok. 9,1 m n.p.m.), nos obrócony o 110° od +Z w stronę +X. Kamera w `x = 39, z = −3422`,
1,7 m nad gruntem, patrzy na `x = 25, z = −3408,2`, 1,75 m nad gruntem, `fov` 35°. Lewa połowa ekranu zostaje na menu.
Zero ma 12 m rozpiętości i wychodzi końcówką skrzydła za kadr: kamera musi stać dalej albo zależeć od samolotu.

## 4. Wygląd

**Od 2026-12-30 obowiązuje §7 (blacha i papier).** Z tego rozdziału zostają układ ekranów (§4.1), obsługa i skala.

**Zasada:** żadnych ramek z zaokrąglonymi rogami, kart, list rozwijanych, emoji i `monospace`. Tekst leży na scenie, przyciemnionej z lewej
strony i na dole. Wybrana pozycja to jasny pasek z ciemnym tekstem. Czerwień ma tylko przycisk, który zaczyna grę.

| Element | Wartość |
| ------- | ------- |
| Nagłówki, pozycje menu | League Gothic (OFL), wersaliki; pasuje do napisu na obecnej grafice tytułowej |
| Tekst, wartości | Barlow Semi Condensed 400 i 600 (OFL) |
| Kolory | tło `#12140f`, papier `#ece3cd`, przygaszony `#b9b09a`, start `#c43a2b`, drużyna A `#7fb2dc`, drużyna B `#eaa160` |
| Skala | `rem` liczony z szerokości i wysokości okna, ten sam układ od 1280×720 do 4K |
| Wybór wartości | wiersz `nazwa  ◂ wartość ▸`, zmiana strzałkami w lewo i w prawo albo kliknięciem |
| Dolny pasek | podpowiedzi klawiszy, pseudonim, stan połączenia i ping |
| Dźwięk | ciche kliknięcie przy zmianie pozycji i zatwierdzeniu (`uiClick`) |

Oba kroje mają polskie znaki i ważą razem ok. 90 KB w WOFF2 (zakresy `latin` i `latin-ext`). Leżą u nas, w `assets/fonts/`, nie na serwerach Google.

### 4.1 Ekrany

```
TYTUŁ                     MENU GŁÓWNE                       WALKA Z BOTAMI
                          DOGFIGHT                          Twój samolot     ◂ Spitfire Mk IIa ▸
   (sama scena)           > Walka z botami                  Tryb             ◂ Każdy na każdego ▸
                            Gra wieloosobowa                Przeciwnicy      ◂ 3 ▸
DOGFIGHT                    Samoloty                        Sojusznicy       ◂ 1 ▸  (tylko drużynowy)
Naciśnij dowolny klawisz    Ustawienia                      Poziom           ◂ Normalny ▸
                            Sterowanie                      Samoloty botów   ◂ Losowe ▸
                            Autorzy                         [ START ]

GRA WIELOOSOBOWA                                  POKÓJ KXRT
Kod    Tryb        Gracze   Stan                  Twój samolot ◂ Zero ▸     Tryb ◂ Drużynowy ▸
KXRT   Drużynowy   3 z 8    w poczekalni          DRUŻYNA A                 DRUŻYNA B
MWPA   Każdy...    1 z 8    w poczekalni            Pilot (Ty)  Zero          Mewa  Bf 109  bot, trudny
Masz kod od znajomego? [ABCD] [Dołącz]              Dodaj bota                Dodaj bota
[ ZAŁÓŻ POKÓJ ]                                   [ START / GOTÓW ]  Opuść pokój            czat

SAMOLOTY                                          USTAWIENIA
Spitfire | Bf 109 | Zero                          Pseudonim, Język, Pełny ekran,
słupki: prędkość, zakręt, wznoszenie,             Jakość grafiki, Głośność,
wytrzymałość; uzbrojenie; dwa zdania opisu        Strzałki do samolotów poza kadrem
```

- **Ekran tytułowy nie jest ozdobą.** Pierwszy klawisz albo kliknięcie to gest, bez którego przeglądarka nie włączy ani pełnego
  ekranu, ani dźwięku. Esc się nie liczy jako taki gest.
- **Osiągi w „Samoloty”** pochodzą z `docs/fizyka-v3-raport.md` (moc bojowa): prędkość na 3000 m 528 / 539 / 499 km/h, pełny zakręt
  18,4 / 23,4 / 15,0 s, wznoszenie 15,6 / 13,9 / 14,8 m/s; wytrzymałość to `hpPool` z JSON. Test ma je porównać z harnessem fizyki, żeby po
  strojeniu nie kłamały.
- **„Autorzy”** przejmuje atrybucje CC-BY z dzisiejszego ekranu startowego. Muszą być dostępne w każdym wydaniu.

## 5. Zasady techniczne

- **Interfejs to dalej DOM nad canvasem.** Bez frameworka. Bez `backdrop-filter`: na zintegrowanej grafice kosztuje kilka milisekund.
- **Podwozie i stanowisko istnieją tylko w menu.** Przy wejściu do meczu znikają ze sceny. Modeli do lotu, stref trafień i luf nie ruszamy.
- **Cień na ziemi jest wypieczony**, osobno dla każdego samolotu. Słońce, samolot i ziemia stoją w miejscu, więc działa na każdym
  presecie i nic nie kosztuje. Cienie na samym samolocie daje dalej `plane-shadow.ts`.
- **Obraca się kamera, nie samolot** (inaczej cień by się nie zgadzał), w ograniczonym zakresie, żeby nie wjechać w hangar.
- **Gra solo bez zmian serwera.** Klient wysyła jedną serią `createRoom`, `selectPlane`, `addBot` × n i `startMatch`: najwyżej 11 wiadomości przy
  limicie 20 na sekundę. Serwer przetwarza je po kolei, więc pokój praktycznie nie pojawia się na liście. Boty i sojusznicy razem: najwyżej 7.
- **Pełny ekran a Esc.** `navigator.keyboard.lock(['Escape'])` (Chrome i Edge, tylko w pełnym ekranie) oddaje Esc grze. Firefox tego nie ma:
  Esc wychodzi z pełnego ekranu, więc gra traktuje takie wyjście jak naciśnięty Esc (od 2026-12-30; `closedByEsc` w `fullscreen.ts`): wraca w menu, otwiera
  pauzę w locie, zamyka powtórkę. Następne kliknięcie albo klawisz przywraca pełny ekran. Backspace już nie wraca (życzenie usera).
- **Powrót do meczu po F5** omija ekran tytułowy. Pełny ekran wraca przy pierwszym kliknięciu, bo wcześniej przeglądarka go nie pozwoli włączyć.
- **Nowa nazwa pliku przy każdej zmianie modelu** i wpis w `assets/LICENSES.md` w tym samym commicie, także dla krojów (OFL 1.1).

| Budżet | Limit |
| ------ | ----- |
| Podwozie jednego samolotu | ≤ 10 tys. trójkątów (do M2: 8 tys., podniesione przez usera 2026-12-25), ≤ 0,6 MB, ≤ 3 draw calle |
| Stanowisko z rekwizytami i trzema cieniami | ≤ 12 tys. trójkątów, ≤ 1,5 MB, ≤ 6 draw calli |
| Klatka menu, 1080p, Radeon z procesora, preset niski | ≤ 16,7 ms |

## 6. Etapy

Każda sesja czyta: `CLAUDE.md`, §2–§5 tego pliku, swój etap i „Wynik” poprzedniego. Etapy blenderowe nie muszą czytać `online-main.ts`,
a etapy z kodem nie muszą czytać skryptów Blendera. Każdy etap kończy się zrzutami do akceptacji (poza repo), testami i wpisem „Wynik”.

### M1 — Podwozie: Spitfire i wspólny kod (Blender)

Pierwszy, bo ma najlepsze źródło i gotowe kółko ogonowe. Przeczytać: `spitfire.py`, z `planekit.py` tylko potrzebne funkcje.

1. `tools/blender/gear.py -- --plane spitfire` → `assets/models/spitfire/spitfire-gear-v1.glb`. Dane samolotów w tabeli w skrypcie, żeby M2 i M3
   dopisywały wiersz, a nie kopiowały kod.
2. Węzły: `gear` (golenie, osłony, koła), `wells` (otwarta wnęka tuż pod klapą), `stance` (pusty; jego transformacja to pochylenie i wysokość samolotu).
3. Jeden atlas 1K ze źródła, Draco i WebP. Opony lekko spłaszczone na styku z ziemią.
4. Test kontraktu obok `scripts/plane-models.test.ts`: węzły, budżet, koła i kółko ogonowe na wysokości 0 ± 1 cm po przyłożeniu `stance`.

**Odbiór:** samolot stoi na trzech punktach, golenie wchodzą w skrzydło bez szpar, namalowanego koła nie widać.

#### Wynik M1 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Stoi na trzech punktach | ✅ oba koła i kółko ogonowe na 0 ± 1 cm; pochylenie 13,08°, środek 1,238 m nad ziemią (niżej niż w §3.1 o ugięcie opon) |
| Golenie bez szpar | ✅ goleń i osłona wchodzą w poszycie |
| Namalowanego koła nie widać | ✅ wnęka zasłania je od dołu w całości, odstaje mniej niż 1 cm |
| Budżet §5 | ✅ 7819 trójkątów, 0,31 MB, 2 draw calle |
| Three.js | ✅ plik wczytany i narysowany z modelem z gry na próbnej stronie (poza sceną gry, ta dochodzi w M5) |

Jak powstaje plik: `blender --background --python-exit-code 1 --python tools/blender/gear.py -- --plane spitfire` (ok. 40 s; z `--draft` ok. 10 s;
`--preview <katalog>` renderuje ujęcia, `--shots kolo,styk` tylko wybrane). Kontrakt: `scripts/gear-models.test.ts`, rozpakowuje Draco
i liczy na prawdziwych wierzchołkach.

Decyzje i pułapki:
- **Wnęka jest płaska, z namalowaną głębią.** Klapa w modelu z gry jest nieprzezroczysta, więc prawdziwego dołu nie byłoby widać.
  Skrypt rzuca promienie do prawdziwej wnęki źródła, od dołu i 32° od przodu, i maluje na przykrywce to, w co trafią. Głębia jest najwierniejsza od przodu.
- **Opony są zbudowane od nowa** z przekroju źródła (46 boków zamiast 32), bo z bliska było widać kanty i trzeba było je ugiąć o 2,2 cm.
- **`stance` stosuje się do całego samolotu razem z `gear` i `wells`**, a nie do samego podwozia. Położenie na lotnisku dokłada M5.
- **Kurz na gumie dawkować ostrożnie**: jest kilkanaście razy jaśniejszy od niej, więc już 20 % robi oponę brązową.
- **Dla M2 i M3:** wiersz w `PLANES` w `gear.py` i w `PLANES` w teście (`tailInGear: true`, gdy kółko ogonowe jest w pliku podwozia). `find_stance` bierze
  kółko ogonowe z modelu z gry, więc dla tych dwóch trzeba mu podać części z pliku. Warunek na wnękę jest osobną funkcją dla każdego samolotu.
- `GAME_FROM_SOURCE` trzech samolotów przeniesione do `planekit.py`; próbne budowy brył przechodzą, plików `*-v2.glb` nie ruszano.

### M2 — Podwozie: Bf 109 (Blender)

1. Wiersz `bf109` w `gear.py`, razem z kółkiem ogonowym ze źródła.
2. Materiał: źródłowe koła i golenie są zbyt błyszczące (materiał `109_General_Metal` bez tekstury). Farba RLM 02, matowa guma.
3. Wnęka zakrywa namalowane koło i osłonę goleni.

**Odbiór:** jak M1; goleń w tym samym odcieniu co spód samolotu.

#### Wynik M2 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Stoi na trzech punktach | ✅ oba koła i kółko ogonowe na 0 ± 1 cm; pochylenie 12,80°, środek 1,128 m nad ziemią |
| Golenie bez szpar | ✅ goleń i osłona przedłużone o 5 cm w górę, w źródle kończyły się tuż pod poszyciem |
| Namalowanego koła nie widać | ✅ wnęka zasłania je z obu stron w całości, odstaje mniej niż 1 cm |
| Odcień goleni | ✅ mediana sRGB: spód skrzydła 130/138/137, goleń 127/135/134, osłona 128/136/135 |
| Budżet §5 | ✅ 9027 trójkątów (limit podniesiony przez usera z 8 na 10 tys.), 0,33 MB, 2 draw calle |
| Three.js | ✅ jak w M1, na próbnej stronie |

Plik: `bf109-gear-v1.glb`, ta sama komenda co w M1 z `--plane bf109`. Pliku Spitfire'a nie ruszano, próbna budowa daje te same liczby co w M1.

Decyzje i pułapki:
- **Farba:** golenie i osłony mają barwę odczytaną z atlasu modelu z gry (`skin` w `PLANES`), a RLM 02 dostały piasty, widelec kółka ogonowego
  i wnęki. Goleń w RLM 02 nie zgadzałaby się z odbiorem etapu.
- **Klapa wnęki pochodzi z modelu z gry** (`lid_from_game`). Ten sam obrys wypełniony od nowa dzieli się na inne trójkąty i namalowane koło przebijało
  przez przykrywkę, mimo odstępu 4 mm.
- **Oglądać obie wnęki.** Prawa ma w źródle przerwany obrys z pionowymi ściankami i dziurę w środku. Lewa była już czysta, a prawa jeszcze nie.
- **UV od nowa** (`fresh_uv`): w źródle połówki części leżą jedna na drugiej, co dawało 12 % nałożonych wysp.
- **Dla M3:** kółko ogonowe w pliku podwozia włącza `tail_rim_r`; osobne tekstury części podaje się w `textures`.

### M3 — Podwozie: Zero (Blender)

Najtrudniejsze, dlatego osobno. Przeczytać: `zero.py` do końca budowy bryły.

1. Golenie 23,7 → ok. 6 tys. trójkątów. Zielone, obite malowanie ze źródła nie pasuje do wersji z 1940 r.: szarozielona farba osłon, czarne golenie.
2. Kółko ogonowe wyciąć z `Corps` (oddzielić od haka i zbiornika), a gdyby się nie dało, zbudować od zera.
3. Policzyć pochylenie od nowa na kółku. Rozstaw kół ze źródła to 4,0 m, a w A6M2 było ok. 3,5 m: sprawdzić i w razie potrzeby zsunąć golenie razem z wnękami.

**Odbiór:** jak M1; hak nie dotyka ziemi.

#### Wynik M3 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Stoi na trzech punktach | ✅ oba koła i kółko ogonowe na 0 ± 1 cm; pochylenie 11,81°, środek 1,684 m nad ziemią (w §3.1 mierzone na haku) |
| Hak nie dotyka ziemi | ✅ wisi 17 cm nad nią i jest najniższym punktem modelu z gry |
| Golenie bez szpar | ✅ goleń i osłona zawiasu wchodzą w skrzydło |
| Klapy nie widać | ✅ wnęka zasłania ją od dołu i odstaje mniej niż 1 cm; namalowanego koła w Zero nie ma, jest tylko obrys klapy |
| Budżet §5 | ✅ 9549 trójkątów, 0,32 MB, 2 draw calle |
| Three.js | ✅ jak w M1, na próbnej stronie ze światłem i mapą otoczenia z gry |

Plik: `zero-gear-v1.glb`, ta sama komenda co w M1 z `--plane zero`. Plików Spitfire'a i Bf 109 nie ruszano, próbne budowy dają te same liczby
trójkątów i to samo ustawienie co w M1 i M2.

Decyzje i pułapki:
- **Rozstaw kół został 4,0 m, choć w A6M2 było ok. 3,5 m.** Obrys wnęk jest namalowany na modelu do lotu, którego nie ruszamy (§5), a po przesunięciu
  o 25 cm okrągłe wnęki prawie zeszłyby się na osi kadłuba (dziś zaczynają się 27 cm od niej). Zsunięte same golenie nie trafiałyby w koniec wnęki.
- **Kółko ogonowe wyszło z siatki kadłuba bez budowania od zera**, razem z widelcem i wnęką, podziałem na gładkie płaty.
- **W 74 % trójkąty goleni to była sama opona.** Po zbudowaniu jej od nowa reszty prawie nie trzeba było upraszczać.
- **Doszły dwie osłony z siatki kadłuba:** przy zawiasie goleni i otwarta klapa koła przy kadłubie.
- **Malowanie całe od nowa**, bez tekstur źródła: osłony w barwie spodu skrzydła, golenie czarne, tłok amortyzatora chromowany, nity na osłonach.
- **Prawa goleń stała w źródle 13 mm dalej od osi niż lewa**; skrypt ustawia obie symetrycznie.
- **Dla M4:** Zero stoi najwyżej z trójki, a otwarte klapy kół rzucają własny cień.

### M4 — Stanowisko postojowe i cienie (Blender)

Przeczytać: `groundkit.py` i z `ground.py` tylko fragment o terenie i nakładkach.

1. `tools/blender/apron.py` → `assets/models/ground/apron-v1.glb`: ok. 30 × 24 m gruntu w miejscu z §3.2, ułożone na rysowanych trójkątach terenu.
   Ubity piasek ze śladami opon, ostry z 2 m, brzegi wtapiają się w plażę.
2. Kilka rekwizytów na pierwszy plan: podstawki pod koła, drabinka, beczki, skrzynki z amunicją, wózek rozruchowy. Skrzynie i hangary z G6
   zostają w tle, bo z bliska są za proste.
3. Cień i zacienienie pod samolotem wypieczone dla trzech maszyn, z `SUN_DIR` z gry i transformacją `stance`.
4. Test skrótu terenu jak w `ground-models.test.ts`.

**Odbiór:** każdy samolot stoi, a nie wisi; grunt jest ostry w całym kadrze menu. **Zależy od M1–M3.**

#### Wynik M4 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Samolot stoi, a nie wisi | ✅ trzy maszyny dotykają rysowanego terenu trzema kołami (± 1 cm), cień i zacienienie wypieczone osobno dla każdej |
| Grunt ostry w kadrze menu | ✅ 43 × 34 m, 3 mm na piksel tekstury; dalej, od ok. 25 m od kamery, zostaje rozmyty piasek z G6 |
| Budżet §5 | ✅ 9352 trójkątów, 1,25 MB, 5 draw calli przy jednym samolocie (w pliku 9 siatek) |
| Klatka, 1080p, Radeon z procesora | ✅ 11,5 ms na presecie niskim (samo stanowisko 2,6 ms), 15,5 ms na średnim; z bliska 13,7 i 16,9 ms. Kadr z §3.2 z Zero, próbna scena ze światem z gry |

Plik: `blender --background --python-exit-code 1 --python tools/blender/apron.py` (ok. 35 s) → `apron-v1.glb` i `apron.json`. Kontrakt:
`scripts/apron-model.test.ts`. Puścić od nowa po zmianie terenu, słońca, `ground.py`, modelu samolotu albo podwozia.

| Węzeł | Co zawiera |
| ----- | ---------- |
| `apron` | ubity piasek z powtarzalną teksturą 3,2 m; krycie w wierzchołkach, brzeg wtapia się w plażę |
| `apron_marks` | cienie rekwizytów, hangarów i ciężarówki, ślady opon i butów, olej |
| `props` | wózek rozruchowy, drabinka, beczki, skrzynki z amunicją, skrzynka z narzędziami |
| `<samolot>_shadow`, `<samolot>_chocks` | cień ze śladami kół i podstawki; widoczne tylko u wybranego samolotu |
| `<samolot>_stand` | pusty: miejsce w świecie |

**Dla M5:**
- Samolot i podwozie ustawia iloczyn `<samolot>_stand` · `stance` z pliku podwozia. Pozycji ani obrotu nie trzeba liczyć.
- Wczytać przez `loadGroundScene`. Węzły `apron`, `apron_marks` i `*_shadow` traktować jak `*_decal` w `ground-objects.ts` (przezroczyste, bez zapisu
  głębi, z `DECAL_PULL`) i rysować w tej kolejności, po nakładce lotniska: `renderOrder` −0,9, −0,8, −0,7.
- Rekwizytom i podstawkom nie włączać cieni: słońce i cień mają wypieczone w teksturze, z mapą cienia byłyby podwójne.
- Wokół samolotu stoją rekwizyty, najdalej ok. 9 m od niego, więc kamera nie może zejść bliżej z ich strony.

Decyzje i pułapki:
- **Wymiar 43 × 34 zamiast 30 × 24 m**, bo kadr menu sięga dalej. Przy powtarzalnej teksturze większe pole prawie nic nie kosztuje.
- **Piasek nie ma mapy normalnych**: światło kamyków i nierówności jest wypieczone, bo słońce stoi w miejscu.
- **Krycie nakładki zaokrąglone do 64 poziomów.** WebP zapisuje je bezstratnie i sam szum wypieku ważył ok. 0,5 MB.
- **Nakładki leżą 1 i 2 mm nad piaskiem.** Bez tego po kwantyzacji siatek przy podstawkach prześwitywała jasna kreska.
- Teren, nakładki i wypiek cienia przeniesione z `ground.py` do `groundkit.py`. Próbna budowa daje te same siatki i listę obiektów, pliku `ground-v1.glb` nie ruszano.

### M5 — Scena menu (kod)

Przeczytać: `online-main.ts` (start, pętla renderu, `enterLobby`, `enterWaiting`, `enterPlaying`), `plane-mesh.ts`, `ground-objects.ts`.

1. `menu-scene.ts`: stanowisko, samolot z podwoziem i zatrzymanym śmigłem, właściwy cień, kamera z wolnym ruchem. Podmiana maszyny dopiero po wczytaniu nowej,
   pozostałe dociągane w tle.
2. Przeciąganie myszą obraca kamerę, kółko przybliża. Osobne ujęcie dla „Samoloty”.
3. Sprzątanie przy wejściu do meczu i powrót po nim. Kamera, `fov`, cień i dźwięk nie mogą zostać po menu.
4. Stare ekrany na razie zostają, tylko z przezroczystym tłem. Ujęcia menu w `tools/gfx-shots.mjs`.

**Odbiór:** budżet klatki z §5, trzy maszyny w kadrze, mecz przed menu i po nim wygląda tak samo.

#### Wynik M5 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Trzy maszyny w kadrze | ✅ całe, w prawej części ekranu; dla Zero kamera stoi o 12 % dalej, a na ekranie węższym niż 16:9 odjeżdża |
| Klatka, 1080p, Radeon z procesora | ✅ preset niski 11,6–12,3 ms, ujęcie „Samoloty” 11,9–13,1 ms (Spitfire i Zero); średni 14,6–15,5 i 15,6–17,7 ms |
| Mecz przed menu i po nim | ✅ dwa mecze przedzielone menu: ten sam stan kamery, świateł i sceny, na zrzutach las i plaża co do piksela |
| Podmiana samolotu | ✅ dopiero po wczytaniu, najdłuższa klatka 52 ms (RTX); gdy pliku brak, zostaje poprzedni samolot |

Kod: `menu-scene.ts` (stanowisko, samolot, mysz) i `menu-camera.ts` (sama logika kamery). Testy: `menu-camera.test.ts` oraz `scripts/menu-camera.test.ts`,
który sprawdza na prawdziwych siatkach, że kamera w całym zakresie w nic nie wjeżdża. Zrzuty: `node tools/gfx-shots.mjs --shots menu,menusamoloty,…`
(lista w `MENU_SHOTS`).

**Dla M6:**
- Ekran „Samoloty” włącza swoje ujęcie przez `menuScene.setView('planes')`, powrót to `setView('main')`. Samolot zmienia `menuScene.show(typ)`;
  w pokoju `online-main.ts` robi to sam według wyboru z serwera.
- Kontener ekranów ma `pointer-events: none`, a kontrolki `auto`. Dzięki temu mysz poza nimi obraca kamerę; nowe ekrany muszą to zachować.
- `openMenuScene` i `openMatch` w `online-main.ts` to jedyne wejście i wyjście. Klasa `in-menu` na `body` chowa resztki HUD.
- Pierwszy samolot pojawia się na pustym lotnisku dopiero po wczytaniu. Zasłoni to ekran pierwszego wczytania z M8.

Decyzje i pułapki:
- **Obrót kamery 105–250°**: dalej w jedną stronę samolot zasłania ciężarówka, w drugą są hangary.
- **Osobna mapa otoczenia w menu, z piaskiem od dołu.** Z morzem opony, golenie i spód skrzydeł były granatowe.
- **Piasek i nakładki mają w menu materiał Lamberta.** Z pełnym PBR ujęcie „Samoloty” z Zero wychodziło ponad budżet (17,2 ms).
- **Stare ekrany przesunięte na lewą połowę**, żeby było widać samolot. Przy 1280×720 trzecia karta samolotu spada przez to do drugiego rzędu, do czasu M7.
- Przy systemowym „ogranicz ruch” kamera stoi w miejscu.

### M6 — Styl, menu główne, ustawienia, pełny ekran (kod)

1. `packages/client/src/menu/`: wspólne elementy (pozycja, wiersz wyboru, dolny pasek), nawigacja klawiaturą, przejścia między ekranami.
   Czysta logika nawigacji osobno, z testami.
2. Ekrany: tytuł, menu główne, Samoloty, Ustawienia, Sterowanie, Autorzy. Kroje, nazwa DOGFIGHT, ikona karty.
3. Pełny ekran według §5; działanie Esc razem z przejętą myszą sprawdzić na żywo w Chrome i Firefoksie.
4. „Walka z botami” i „Gra wieloosobowa” prowadzą na razie do starych ekranów. Selektory w `gfx-shots.mjs` poprawić razem z ekranem startowym.

**Odbiór:** całe menu da się przejść samą klawiaturą, PL i EN, 1280×720 i 2560×1440 bez ucięć. Tu user ocenia styl, zanim powstanie reszta.

#### Wynik M6 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Ocena stylu na zrzutach | ⏳ user |
| Całe menu samą klawiaturą | ✅ strzałki lub WSAD, Enter, Esc; stare ekrany lobby nadal wymagają myszy (do M7) |
| PL i EN bez ucięć | ✅ 8 rozmiarów od 1024×768 do 3840×2160, sprawdzone skryptem, także 21:9 |
| Chrome: Esc i przejęta mysz | ✅ Esc otwiera pauzę i nie zamyka pełnego ekranu; przytrzymany Esc zamyka go i zostawia pauzę; po F5 w meczu pełny ekran wraca z pierwszym kliknięciem |
| Firefox: Esc i przejęta mysz | ✅ Esc zamyka pełny ekran i otwiera pauzę, kliknięcie „Wróć do gry” przywraca pełny ekran |
| Klatka, 1080p, Radeon z procesora, preset niski | ✅ 12,5 ms w menu głównym, 13,8 ms w „Samolotach” (Zero); sama nakładka DOM poniżej progu pomiaru |

Kod: `packages/client/src/menu/` (`menu-ui.ts` ekrany, `menu-nav.ts` logika klawiszy, `plane-facts.ts` osiągi, `credits.ts` autorzy, `menu.css` styl),
`fullscreen.ts`, `player-settings.ts` (ustawienia w przeglądarce, przeniesione z `lobby-ui.ts`). Kroje: 87 KB w `assets/fonts/`.
Testy: `menu-nav.test.ts`, `fullscreen.test.ts`, `scripts/plane-facts.test.ts` (osiągi z harnessu). Zrzuty: `--shots ekrantytul,ekranglowny,…`.

**Dla M7:**
- Ekran menu to metoda `MenuUI` o nazwie z `MenuScreen`, która zwraca elementy i dopisuje pozycje do `items`. Klawiatura, podpowiedzi i dźwięk działają
  wtedy same. Gotowe części: `action` (przycisk), `choice` (wiersz `◂ wartość ▸`), `nickRow` (pole tekstowe).
- `createRoom` w `online-main.ts` wysyła już serię wiadomości (`createRoom`, `selectPlane`). Samolot z ekranu „Samoloty” jest zapamiętany (`loadPlane`)
  i gracz zaczyna nim w nowym pokoju; wybór z poczekalni zapisuje się tak samo.
- Po wyjściu z pokoju gracz wraca do menu głównego (`enterMenu`), błędy lobby pokazuje `menu.showNotice`.
- Czerwony przycisk startu jeszcze nie istnieje, bo w menu nic nie zaczyna gry od razu.
- Strzałki i jakość grafiki są w dwóch miejscach: w Ustawieniach i w starej poczekalni.

Decyzje i pułapki:
- **Gra blokuje dla siebie także `KeyW`**, nie tylko Esc: lewy Ctrl zdejmuje gaz, a W pochyla nos, więc Ctrl+W zamykało kartę w środku lotu. Działa w Chrome
  i Edge, tylko w pełnym ekranie.
- **Wyjście z pełnego ekranu nie zawsze jest życzeniem gracza.** W Firefoksie Esc zamyka go zawsze, więc gra wraca do niego przy następnym kliknięciu.
  W Chrome wyjście (przytrzymany Esc, F11) jest świadome i gra go nie cofa.
- **„Wyjdź z gry” w menu głównym (2026-12-26, życzenie usera)** zamyka pełny ekran i kartę. Przeglądarka pozwala zamknąć
  tylko kartę bez historii; w innej gra zostawia pustą stronę (`about:blank`), bez powrotu do tytułu. Ustawienie „Pełny ekran” się nie zmienia.
- **Ekran tytułowy omija się tylko po udanym wznowieniu.** Serwer odsyła wtedy ten sam token; inny token od razu otwiera tytuł.
- **Samo menu działa bez serwera** i pokazuje stan na dolnym pasku. Nakładka „Błąd połączenia” pojawia się dopiero, gdy gracz chce grać.
- **Ping w menu** to czas odpowiedzi na pytanie o listę pokoi (co 3 s), bez zmian protokołu.
- **Esc na żywo trzeba sprawdzać klawiszem z systemu.** Klawisze z CDP omijają obsługę pełnego ekranu w przeglądarce.
- **Do M8:** na Radeonie z procesora scena menu raz zacina się na ok. 2 s, kilkanaście sekund po wczytaniu. Tak samo jest z ukrytym menu, więc to nie ekrany z M6.

### M7 — Walka z botami i gra wieloosobowa (kod)

1. Walka z botami: ustawienia zapamiętane w przeglądarce, start jedną serią wiadomości, bez mignięcia poczekalni. Po meczu powrót do tego ekranu.
2. Lista pokoi i **wejście po kodzie**. Dziś poczekalnia każe podać kod znajomym, ale nie ma gdzie go wpisać, a ekran startowy pokazuje tylko jeden pokój.
3. Poczekalnia ze wszystkim, co jest dziś: drużyny, „Gotów”, dodawanie, przenoszenie i poziom botów, czat, rozłączeni gracze, trwający mecz, blokada pustej drużyny.
4. Usunięcie starego `lobby-ui.ts`.

**Odbiór:** dwie karty przeglądarki grają razem po kodzie; solo startuje jednym przyciskiem; żadna funkcja starej poczekalni nie zginęła.

#### Wynik M7 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Dwie karty grają razem po kodzie | ✅ sprawdzone skryptem w dwóch oddzielnych profilach Chrome, od tytułu do meczu i z powrotem; kod działa też w trwającym meczu |
| Solo jednym przyciskiem | ✅ Enter na „Start”, poczekalnia ani razu nie mignęła; po meczu, przerwaniu i F5 wraca ekran walki |
| Funkcje starej poczekalni | ✅ lista niżej |
| Rozmiary i języki | ✅ 8 rozmiarów od 1024×768 do 3840×2160, PL i EN, pokój pełny (także 1 na 7) |
| Klatka, 1080p, Radeon z procesora, preset niski | ✅ 12,4–12,6 ms na nowych ekranach, tyle co menu główne; pokoju nie mierzono osobno |

| Stara poczekalnia | Teraz |
| ----------------- | ----- |
| Tryb, drużyny, zmiana drużyny | wiersze w pokoju; dwie kolumny drużyn |
| „Gotów” i licznik gotowych | duży przycisk gościa, licznik pod startem gospodarza |
| Boty: dodawanie, poziom, przenoszenie, usuwanie | mysz albo klawisze: ◂ ▸ poziom, Enter druga drużyna, Delete usuwa |
| Czat | na dole, Enter wysyła; przycisku „Wyślij” nie ma |
| Rozłączeni, trwający mecz, blokada pustej drużyny | ✅ jak było |
| Strzałki i jakość grafiki | „Ustawienia” otwierane z pokoju; Esc wraca do pokoju |
| Opisy i uzbrojenie na kartach samolotów | ekran „Samoloty”; w pokoju jest sama nazwa i samolot na lotnisku |

Kod w `packages/client/src/menu/`: `room-screen.ts`, `rooms-screen.ts`, `menu-parts.ts` oraz logika bez DOM z testami: `solo-setup.ts` i `room-view.ts`.
Nazwy trybów, drużyn i poziomów są w `labels.ts`. `lobby-ui.ts` i jego teksty usunięte.

**Dla M8:**
- Walka z botami to zwykły pokój; że nie ma poczekalni, wie tylko klient (`inSoloRoom`, kod pokoju w `sessionStorage`). Tabela wyników i pauza dostają `solo`
  i mają wtedy inne przyciski i podpowiedzi.
- Utratę połączenia w pokoju pokazuje stara nakładka `#conn-overlay`.
- Pola `trait`, `traitIcon` i `blurb` w `plane-type.ts` (shared) nie są już używane przez klienta.

Decyzje i pułapki:
- **Lista pokazuje same poczekalnie, bez kolumny „Stan” z §4.1.** Serwer nie mówi, czy trwający mecz jest czyjąś walką solo, a takich na liście ma nie być. (Od 2026-12-27 mówi: trwające walki są na liście do oglądania, a solo jest ukryte, [`obserwator-i-5v5.md`](obserwator-i-5v5.md).)
- **Samoloty botów w solo losuje klient.** Serwer losuje je z numeru bota, więc w każdym nowym pokoju wychodził ten sam skład.
- **Ekran, którego dane się zmieniają, nie jest budowany od zera** (`LiveScreen`): pola tekstowe zostają w drzewie. Inaczej wejście drugiego gracza
  przerywałoby pisanie na czacie, a następna litera kasowałaby tekst.
- **„Dodaj bota” w pełnym pokoju zostaje jako „Pokój pełny”.** Gdyby znikało, kolejny Enter trafiałby w start meczu.
- **Esc w pokoju najpierw zaznacza „Opuść pokój”**, wychodzi dopiero drugi raz.
- **Zmiany widać od razu, przed odpowiedzią serwera** (`withPlayer`), bo przy szybkim naciskaniu strzałek kolejne kroki liczyłyby się od starej wartości.
- **Komunikat czatu o ustawieniach pokoju** serwer pisze tylko po polsku i podaje w nim domyślny poziom botów zamiast ich własnych. Do poprawy przy okazji
  zmian serwera: backlog.

### M8 — Ekrany w meczu i domknięcie (kod)

1. Ten sam styl dla ładowania, menu pauzy, tabeli wyników, ekranu po zestrzeleniu i utraty połączenia. HUD bez zmian.
2. Obecna grafika tytułowa jako ekran pierwszego wczytania strony.
3. Martwe style i teksty usunięte, `CLAUDE.md` i `LICENSES.md` uzupełnione, pomiary końcowe.

**Odbiór:** w całej grze nie ma już starego wyglądu; mecz z botami i we dwóch przechodzi od tytułu do wyników.

#### Wynik M8 (2026-12-25)

| Kryterium | Wynik |
| --------- | ----- |
| Akceptacja zrzutów | ⏳ user |
| Mecz z botami od tytułu do wyników | ✅ samą klawiaturą, sprawdzone skryptem: pauza, tabela pod Tab, strata samolotu, wyniki, powrót do ustawień walki |
| Mecz we dwóch | ✅ dwa profile Chrome, tryb drużynowy, PL i EN; każdy zamyka wyniki sam, wyjście z drugiego meczu nie przerywa go drugiemu graczowi |
| Utrata połączenia | ✅ zerwanie na 2 s wraca do meczu; po 12 s komunikat, a „Spróbuj ponownie” wraca do trwającego meczu |
| Rozmiary i języki | ✅ 8 rozmiarów od 1024×768 do 3840×2160, PL i EN, ośmiu pilotów z długimi nazwami |
| Klatka menu, 1080p, Radeon z procesora, preset niski | ✅ 12,5 ms w menu głównym, 12,6–14,1 ms w „Samolotach”, czyli bez zmian |
| Pierwsze wczytanie, 20 Mbit/s, bez pamięci podręcznej | grafika tytułowa po 0,5 s, menu po 5,6 s |

Bez starego wyglądu zostały też okno „brak WebGL” i oba komunikaty o połączeniu. HUD i panel sieci (N) są zgodnie z planem bez zmian.

Kod w `packages/client/src/menu/`: `panel.ts` (klawiatura, mysz, podpowiedzi i warstwy, wspólne dla wszystkich ekranów), `pause-screen.ts`,
`results-screen.ts`, `message-screen.ts`, `score-table.ts`, `downed-overlay.ts`, `match-outcome.ts` (wynik słowami, z testem), a obok `loading-screen.ts`.
Usunięte: `pause-menu.ts`, `net/match-ui.ts`, panel dźwięku w `audio-manager.ts` i nieużywane opisy samolotów w `plane-type.ts`.

Decyzje i pułapki:
- **Widać i słucha klawiszy zawsze jeden panel**, ten z najwyższej warstwy (`PANEL_LAYER`). Nowy ekran to klasa po `Panel` z metodą `build`.
- **Klawisz zużyty przez ekran ma `defaultPrevented`**, a sterowanie lotem takie pomija. Bez tego strzałki w pauzie ruszałyby sterem, a Spacja strzelała.
- **Wyniki i komunikaty przez pierwszą sekundę nie przyjmują Entera ani Spacji**, bo wyskakują w locie, a Spacja to ogień.
- **Pod pauzą i wynikami HUD jest schowany** (`panel-open` na `body`), żeby nie prześwitywał przez napisy.
- **Zwycięzca nie miał kursora na tabeli wyników**, bo mysz była dalej przejęta. Teraz ekran ją zwalnia, a „Wróć do gry” w pauzie od razu przejmuje z powrotem.
- **Esc po końcu meczu pokazuje wyniki od razu**, bez czekania 5 s. Wcześniej otwierał pauzę, zasłoniętą przez tabelę.
- **Pasek po stracie samolotu nie jest panelem**: wrakiem dalej steruje się z klawiatury. Ma tylko Enter (obserwuj) i Tab (tabela).
- **Grafika tytułowa czeka na samolot na lotnisku**, najdłużej 12 s od wczytania strony. Klawisze w tym czasie nie działają.
- **Zacięcie ok. 2 s z M6 nie wróciło**: przez 38 s po wczytaniu ani jednej klatki powyżej 120 ms. Długie klatki są teraz pod grafiką tytułową,
  a później pojawiają się tylko w pomiarze bez limitu klatek. Mierzone w Chrome bez okna.

### Kolejność

**M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8.** M5 można zacząć po M1 z samym Spitfire'em i bez stanowiska, jeśli wygodniej szybciej zobaczyć menu.
Na produkcję wchodzi całość po M8 albo wcześniej po M7; po M5 i M6 menu byłoby pół na pół stare i nowe.

## 7. Ryzyka

| Ryzyko | Co robimy |
| ------ | --------- |
| Zlane kółko ogonowe Zero | Osobny etap, w zapasie budowa od zera. |
| Menu za drogie na słabej grafice | Dziś 12,1 ms na presecie niskim, zapas 4,6 ms. W razie przekroczenia tło menu w 30 fps, bo nic w nim nie jest szybkie. |
| Firefox zawsze wychodzi z pełnego ekranu na Esc | Nie do obejścia. Wyjście działa jak zwykły Esc (w locie otwiera pauzę), więc gracz nie traci kontroli nad sytuacją. |
| Ktoś wejdzie do gry solo po kodzie | Kodu nikt nie zna, a okno na liście trwa ułamek sekundy. Prawdziwie prywatny pokój wymagałby zmiany serwera: backlog. |
| Lista pokoi pokazuje tylko kody, bez nazwy gospodarza | `RoomSummary` jej nie niesie. Dodanie to mała zmiana serwera: backlog. |
| Zagubiona funkcja starej poczekalni | Lista z M7 pkt 3 jako checklista odbioru. |

## 7. Blacha i papier (2026-12-30)

Życzenie usera: przyciski i tła mają wyglądać analogowo, z teksturami w stylu drugiej wojny światowej. Decyzje usera: **blacha na menu i przyciski,
papier na treść do czytania**; zakres to menu oraz ekrany meczu (pauza, wyniki, tabela pod Tab, pasek po zestrzeleniu, komunikaty). Scena z samolotem
i wskaźniki w locie bez zmian. Zastępuje to zasadę „żadnych ramek i kart” z §4.

| Element | Wygląd | Gdzie w `menu.css` |
| ------- | ------ | ------------------ |
| Tło ekranu | tablica z oliwkowej blachy w ramie z nitami i wkrętami | `.menu-body`, `.menu-downed` |
| Przycisk | czarna tabliczka na dwóch wkrętach; zaznaczony żółty, start czerwony, nieczynny szary | reguła z `--plate-h` |
| Wartość | zagłębione okienko między klawiszami maszyny do pisania | `.menu-value`, `.menu-step` |
| Treść | pożółkła kartka, część pod blaszanym zaciskiem; zaznaczenie to pociągnięcie kredką | `.menu-paper`, `paper()` w `menu-parts.ts` |
| Kroje | Stick No Bills (szablon), Special Elite (maszyna do pisania), Barlow na blasze | `--stencil`, `--type`, `--text` |

- **Obrazy** (`assets/menu/`, 12 plików, ok. 310 KB) robi `tools/blender/menu_textures.py`; z `--only plate` tylko wybrane, z `--preview <katalog>` także PNG.
  Po zmianie obrazu podbić `VERSION` w skrypcie i adresy `--img-*` w `menu.css`. Pilnuje `scripts/menu-textures.test.ts`.
- **Obrazy rozciągają się przez `border-image`**: końce tabliczek i rogi ramy trzymają proporcje, a nity powtarzają się po równo. Nowy przycisk
  potrzebuje tylko `--plate-h` i dopisania do listy selektorów.
- **Na papierze `--paper` jest atramentem**, a barwy drużyn są ciemniejsze. Litery na blasze położonej na papierze mają `--cream`.
- **Pasek widza i komunikaty w locie zostają przy League Gothic** (`--display`); lista pilotów i pasek strefy: niżej.
- Koszt na Radeonie z procesora (1080p, niska): poniżej progu pomiaru, klatka menu 11,8–13,7 ms z menu i bez niego.
- Sprawdzone po polsku i angielsku w 1280×720, 1600×900, 4K i 5:4, z pokojem na 10 pilotów i listą 24 powtórek.

### Lista pilotów i pasek strefy w locie (2026-12-30)

Życzenie usera: ta część HUD ma być w klimacie drugiej wojny światowej. Style w `hud.css`.

- **Lista pilotów to kartka z maszynopisem** (klasa `menu-paper`): gracz i sojusznicy mają zielone pinezki, wrogowie czerwone (także w walce każdy z każdym), pilot, z którego samolotu patrzymy, jest zakreślony kredką,
  a stracony skreślony czerwonym ołówkiem. Kartka zasłania róg nieba, ale znaczniki samolotów rysują się nad nią.
- **Pasek strefy to przyrząd na czarnej blasze** (`panel-v1.avif`): okienka z czasem po bokach, w środku skala z podziałką co 30 s i wskazówką na zerze.
  Napisów na nim nie ma (życzenie usera): kto przejmuje strefę, mówi barwa wskazówki, żółta = sporna, kremowa = wolna.
- **Znacznik nie leży na samolocie** (życzenie usera, 2026-12-30: kółko zasłaniało manewry): nad samolotem jest nick pilota, pod nickiem model i kropka, a pod samolotem odległość. Omijają koło
  o promieniu 6 m wokół środka samolotu (`CLEAR_RADIUS_M` w `enemy-marker.ts`), więc nie skaczą przy przechyle. W panelu widza jest sam nick.
- Odległości przy znacznikach samolotów mają mniejsze pismo (`.hud-marker.is-plane`), znacznik lotniska bez zmian.
- Pasek odświeża DOM tylko wtedy, gdy zmieniają się liczby albo stan. Lista zestrzeleń zeszła niżej, pod przyrząd.
- Sprawdzone od 1280×720 do 4K, w 5:4 i 21:9, po polsku i angielsku.

### Ekran wczytywania (2026-12-30)

Życzenie usera: przy każdym czekaniu dłuższym niż 2 s ma być widać, że gra się wczytuje, w stylu menu. To sam żółty pasek
z podziałką w zagłębionym okienku (`index.html`, `loading-screen.ts`): przy wejściu do gry na grafice tytułowej, potem na środku blaszanego tła. Tablicę z ramą,
śmigłem i napisami user odrzucił.

| Gdzie | Przedtem | Teraz |
| ----- | -------- | ----- |
| Wejście do gry (7–9 s, przy 20 Mbit/s ok. 24 s) | sam napis „Wczytywanie”; na wolnym łączu menu po 16 s, ale zamrożone na następne 6 | postęp według plików; menu pokazuje się dopiero, gdy działa |
| Zmiana jakości grafiki (1–6 s) | gra stała bez żadnej informacji, przy każdym mijanym poziomie | ekran wczytywania; zmiana rusza 0,7 s po ostatnim naciśnięciu albo po wyjściu z ustawień |
| F5 w meczu (4–6 s) | ekran znikał, a obraz stał jeszcze do 1,7 s | ekran znika, gdy pierwsza klatka jest narysowana |
| Mecz, powtórka | stary pasek | ten sam pasek; pojawia się po 0,35 s, więc przy zwykłym starcie nie miga |

- **Ekran zdejmuje tylko `LoadingFlow.advance`** (`app/loading-flow.ts`), wołane co klatkę; nowe czekanie zaczyna `LoadingFlow.start`. Postęp liczy `loading-progress.ts`.
- **Nową rzecz, na którą scena czeka, dopisać do `LOAD_STEPS`** i do `world.loaded`. Pasek musi być na ekranie klatkę przed ciężką pracą, bo w jej trakcie strona się nie odmalowuje.
- **Pasek tylko się wypełnia, nigdy nie jeździ ani się nie cofa** (zgłoszenie usera, 2026-12-30). Zanim ruszy kod gry i odezwie się serwer, dochodzi sam powoli do
  25 % (`loading-begin` w `index.html`), a prawdziwy postęp rośnie od miejsca, w którym go zastał (`BarLevel`).
- Karta graficzna nie podaje postępu, więc ostatni odcinek pasek przechodzi powoli sam (`is-last`), także przy zajętym wątku strony. Gdy karta kompiluje shadery, i on
  staje, najdłużej na ok. 1 s.
- Po 12 s bez żadnego postępu gra pokazuje się z tym, co ma (dotąd: 12 s od wczytania strony).
- Adresy obrazów są też w `index.html`; zgodności wersji z `menu.css` pilnuje `scripts/menu-textures.test.ts`.

⏳ user: akceptacja zrzutów.

### Zero w hangarze (2026-12-30)

Życzenie usera: w hangarze za stanowiskiem stała makieta samolotu pod plandeką (`covered` z G6), w menu zbyt wyraźna. Zastąpił ją model Zero z gry,
na wysuniętym podwoziu, z nosem lekko wystającym za wrota (`hangar-plane.ts`).

- **Stoi tylko w scenie menu.** W meczu ten hangar jest pusty; trzy makiety na stojankach z dala od menu zostały.
- **Światło wpada tylko przez wrota**: mapa cienia obejmuje sam oglądany samolot, więc słońce przeszłoby przez dach. Kopie materiałów nie mają słońca,
  a światło rozproszone i odbicia słabną w głąb hangaru. Jasność ustawiają `INSIDE` i `OPENING_M2`.
- Lotnisko to teraz `ground-v3.glb`: nowa nazwa, bo przeglądarka trzyma modele 30 dni i pokazałaby makietę razem z samolotem.
- Miejsca pilnuje `scripts/hangar-plane.test.ts` (hangar z `ground.json`, dach, wrota, koła na gruncie). Ujęcia: `menuhangar`, `menuwrota`.
- Koszt: „niska” na Radeonie z procesora w 1080p 13,6 ms (przedtem 11,8–13,7), wejście do menu na „wysokiej” 8,1 s (przedtem 7–9).

⏳ user: akceptacja zrzutów.

### Dodawanie botów w poczekalni (2026-12-30)

Zgłoszenie usera: część graczy nie wiedziała, że do pokoju można dodać boty. „Dodaj bota” było zwykłym tekstem na kartce i wyglądało jak pierwszy wpis
na liście pilotów.

- **Przycisk to blaszana tabliczka z plusem** w nagłówku listy, w trybie drużynowym osobna w każdej drużynie. W pełnym pokoju szarzeje i ma napis „Pokój pełny”.
- **Dopóki nie ma z kim walczyć, po wejściu do pokoju zaznaczone jest „Dodaj bota”**, a nie „Start” (`firstRoomItem` w `room-view.ts`); w trybie
  drużynowym przy pustej drużynie. Pod startem stoi wtedy „Nie ma jeszcze z kim walczyć. Dodaj boty.”. Startu to nie blokuje, bo można chcieć polatać samemu.
- O botach mówią też: pusta lista pokoi i podpowiedź dla gościa („Gospodarz dodaje boty i zaczyna mecz”).
- Podpowiedź pod startem musi mieścić się w jednym wierszu, inaczej start przeskakuje, gdy ona znika.

⏳ user: akceptacja zrzutów.
