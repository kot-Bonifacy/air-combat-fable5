# Bot „as” v3: taktyka dobrana do samolotu i sytuacji

**Status: T1–T6 ✅ (2026-12-27), T7 🟡: zostały walki doświadczonego gracza i ich analiza.** Jeden etap = jedna sesja od `/clear`. Na start sesji przeczytać ten plik i [`taktyki-walki.md`](taktyki-walki.md);
historia asa jest w [`bot-as-v2.md`](bot-as-v2.md). Zmienia się tylko poziom „as”, bez protokołu, **deploy samego backendu** (wyjątek: powtórki z T6, front i backend razem).

---

## 1. Cel

As ma dobierać najlepszą taktykę do swojego samolotu, samolotu wroga i układu sił, i dzięki temu wygrywać częściej i szybciej. Docelowym przeciwnikiem jest człowiek.

## 2. Decyzje

| # | Temat | Decyzja |
| - | ----- | ------- |
| D1 | Warunek wdrożenia | **User:** nic nie wchodzi do gry, jeśli testy nie pokażą realnego wzrostu skuteczności. Etap bez zysku kończy się opisem prób i kodem bez zmian |
| D2 | Zakres testów | **User:** wszystkie poziomy botów, także 1 na 2, z pomiarem czasu pokonania wroga |
| D3 | Przeciwnik docelowy | **User:** człowiek. Doświadczony gracz będzie dopiero na końcu prac (T7), do tego czasu zastępuje go zestaw przeciwników (§4) |
| D4 | Nagrania | **User (zmiana 2026-12-27):** nagrywanie wchodzi na serwer na końcu prac, z listą powtórek w menu (T6), a nagrania zrobi doświadczony gracz (T7). Wcześniejsze 10 walk usera odpada |
| D5 | Siła | **User:** as może być tak silny, jak się da, przy tej samej fizyce i zasięgu widzenia. Nie ma „zbyt groźnego” asa: ma być wyzwaniem, a kto sobie nie radzi, wybiera łatwiejszy poziom (potwierdzone po T3). „Trudny”, normalny i łatwy bez zmian co do bitu |
| D6 | Odejście z walki | **User:** wolno, najwyżej ok. 60 s i nie wtedy, gdy wróg przejmuje strefę |
| D7 | Zero | Założenie: nie osłabiać sztucznie. Najpierw poprawić Spitfire'a i Bf 109 przeciw Zeru |
| D8 | Czołówki | **Nieaktualne od T5 (user, 2026-12-27):** zasada „as zawsze idzie na czołówkę” wzięła się stąd, że as był za słaby i zbyt łatwo go było pokonać. Od T5 o ogniu i uniku w czołówce decydują próby manewrów. Dawne brzmienie: na człowieka as idzie czołowo zawsze, a z botem schodzi dopiero w ostatniej chwili |
| D9 | Czas walki | **User (2026-12-27):** długość walki jest drugorzędna, liczy się bilans zwycięstw. Kryterium 3 z §4 tylko informuje |

## 3. Punkt wyjścia (2026-12-27, commit `343e87e`)

As przeciw jednemu wrogowi. **Wygrane / przegrane / bez rozstrzygnięcia** na 80 walk, w nawiasie mediana czasu wygranych walk od wejścia w 800 m:

| As : wróg | łatwy | normalny | trudny | as |
|---|---|---|---|---|
| Spitfire : Spitfire | 76 / 2 / 2 (38 s) | 74 / 2 / 4 (53 s) | 47 / 11 / 22 (34 s) | 31 / 31 / 18 (48 s) |
| Spitfire : Bf 109 | 78 / 2 / 0 (39 s) | 75 / 5 / 0 (36 s) | 62 / 17 / 1 (51 s) | 17 / 62 / 1 (52 s) |
| **Spitfire : Zero** | **23 / 3 / 54** (136 s) | **18 / 26 / 36** (132 s) | **21 / 53 / 6** (4 s) | 5 / 54 / 21 (4 s) |
| Bf 109 : Spitfire | 78 / 0 / 2 (2 s) | 80 / 0 / 0 (2 s) | 59 / 14 / 7 (3 s) | 62 / 17 / 1 (14 s) |
| Bf 109 : Bf 109 | 79 / 1 / 0 (54 s) | 78 / 1 / 1 (72 s) | 40 / 20 / 20 (25 s) | 30 / 30 / 20 (29 s) |
| **Bf 109 : Zero** | **20 / 12 / 48** (97 s) | **20 / 14 / 46** (109 s) | **24 / 42 / 14** (4 s) | 12 / 67 / 1 (4 s) |
| Zero : Spitfire | 79 / 1 / 0 (31 s) | 78 / 2 / 0 (32 s) | 74 / 4 / 2 (15 s) | 54 / 5 / 21 (37 s) |
| Zero : Bf 109 | 78 / 1 / 1 (36 s) | 78 / 0 / 2 (21 s) | 71 / 7 / 2 (15 s) | 67 / 12 / 1 (74 s) |
| Zero : Zero | 79 / 1 / 0 (36 s) | 79 / 1 / 0 (45 s) | 61 / 16 / 3 (15 s) | 39 / 39 / 2 (24 s) |

As sam przeciw dwóm takim samym wrogom (wygrana = strącił obu):

| As : dwóch wrogów | łatwy | normalny | trudny | as |
|---|---|---|---|---|
| Spitfire : Spitfire | 76 / 2 / 2 (116 s) | 61 / 3 / 16 (158 s) | 18 / 44 / 18 (83 s) | 2 / 68 / 10 (122 s) |
| Spitfire : Bf 109 | 77 / 2 / 1 (100 s) | 76 / 3 / 1 (80 s) | 53 / 20 / 7 (89 s) | 13 / 67 / 0 (108 s) |
| **Spitfire : Zero** | **11 / 14 / 55** (176 s) | **27 / 28 / 25** (152 s) | **2 / 65 / 13** (106 s) | 0 / 71 / 9 |
| Bf 109 : Spitfire | 75 / 1 / 4 (26 s) | 65 / 3 / 12 (21 s) | 33 / 40 / 7 (19 s) | 42 / 36 / 2 (37 s) |
| Bf 109 : Bf 109 | 59 / 4 / 17 (155 s) | 57 / 9 / 14 (163 s) | 9 / 34 / 37 (173 s) | 7 / 51 / 22 (90 s) |
| **Bf 109 : Zero** | **13 / 13 / 54** (163 s) | **11 / 19 / 50** (164 s) | **8 / 62 / 10** (14 s) | 0 / 80 / 0 |
| Zero : Spitfire | 70 / 4 / 6 (90 s) | 70 / 5 / 5 (92 s) | 65 / 10 / 5 (65 s) | 34 / 10 / 36 (84 s) |
| Zero : Bf 109 | 72 / 3 / 5 (79 s) | 73 / 4 / 3 (62 s) | 60 / 15 / 5 (62 s) | 51 / 23 / 6 (68 s) |
| Zero : Zero | 75 / 4 / 1 (86 s) | 52 / 5 / 23 (136 s) | 25 / 50 / 5 (39 s) | 8 / 71 / 1 (73 s) |

**Najważniejsze wnioski:**

1. **Spitfire i Bf 109 asa nie umieją zestrzelić nawet „łatwego” Zero.** Zwykle krążą 5 minut bez skutku.
2. **Główną przyczyną jest odchodzenie na 1850 m** (styl z A4, pomysł usera). Dawniej mierzono go tylko na asach przeciw asom, więc tego nie było widać. Po wyłączeniu (`breakawayRangeM` 0), wygrane / przegrane:

   | As : Zero | łatwy | normalny | trudny | as |
   |---|---|---|---|---|
   | Spitfire, dziś → bez odchodzenia | 23 / 3 → **80 / 0** | 18 / 26 → **63 / 3** | 21 / 53 → 25 / 52 | 5 / 54 → 14 / 66 |
   | Bf 109, dziś → bez odchodzenia | 20 / 12 → **77 / 0** | 20 / 14 → **43 / 8** | 24 / 42 → 29 / 47 | 12 / 67 → 20 / 60 |
   | Spitfire : 2 Zera | 11 / 14 → **76 / 3** | 27 / 28 → **45 / 7** | 2 / 65 → 6 / 73 | 0 / 71 → 0 / 80 |
   | Bf 109 : 2 Zera | 13 / 13 → **54 / 2** | 11 / 19 → **31 / 10** | 8 / 62 → 10 / 65 | 0 / 80 → 2 / 77 |

   Krótsze odejście (1000 m) pomogło tylko trochę. To jedna próba na ziarnach 1–20, więc gra pozostaje bez zmian do T2.
3. **Dobry Zero nadal wygrywa także bez odchodzenia.** Tam potrzebna jest nowa taktyka, a nie wyłącznik.
4. **Wygrane w 2–4 s to pierwsze spotkanie.** Między silnymi botami dużą część walk rozstrzyga czołówka i pierwszy przelot, a nie walka manewrowa.

**Jak mierzono:** pełny `GameRoom`, tryb drużynowy, ziarna 1–20, obie strony, połowa walk ze spawnu i połowa z losowego ustawienia jak w `level-probe.ts`, limit 300 s. Śmierć asa kończy próbę jako przegraną,
a strata obu stron w tym samym ticku liczy się jako brak rozstrzygnięcia. Skrypt był poza repo; od T1 to samo liczy `npm run taktyka tabela`. W tabeli „bez odchodzenia” zmiana dotyczyła także wrogiego asa,
a sonda porównuje z asem zamrożonym, więc jej ostatnia kolumna wychodzi trochę inaczej.

## 4. Jak oceniamy zmianę

**Zestaw przeciwników:**
- cztery poziomy botów, każdy z trzech samolotów, 1 na 1 i 1 na 2, a „as” w wersji **zamrożonej** z 2026-12-27 (`frozen-ace.ts`, wzór: `old-hard-level.ts`),
- od T3 „uparty”: zamrożony as, który nie schodzi z czołówki (`stubbornAce`), czyli zastępca nieustępliwego gracza,
- cele sterowane klawiaturą z `gunnery-probe.ts`: wiraż, nożyce, beczka, nurkowanie. Latają jak gracz i nie mają słabości botów,
- od T4 także 2 na 2 i 3 na 3 oraz „as po T3” (`frozenAceT3`), najsilniejszy przeciwnik,
- od T5 as po T4 (`po-t4`, `frozenAceT4`), czyli same reguły: punkt odniesienia, nie przeciwnik. Osobno symulowany człowiek (`humanHeadOnProbe`), bo jego wrak strzela dalej, a wrak bota nie.

**Miary:** wygrane minus przegrane oraz **średni czas do zwycięstwa, gdzie każda walka bez wygranej liczy się jako 300 s**. Sama mediana wygranych myli: gdy as zaczyna wygrywać trudniejsze walki, rośnie.

**Zmiana zostaje tylko wtedy, gdy spełnia wszystko:**
1. Wynik całego zestawu rośnie, a 95-procentowy przedział różnicy (losowanie ziaren, porównanie parami) leży powyżej zera.
2. To samo potwierdzają ziarna, na których nikt nie stroił (101–180), uruchomione **raz**, na koniec. Jeśli po nich trzeba coś zmienić, następne sprawdzenie idzie na nowych ziarnach (zużyte do T5: 1–660).
3. Średni czas do zwycięstwa nie rośnie (od T5 tylko informacja, D9).
4. Żadne pole tabeli nie traci więcej niż 8 punktów na 80 walk (wygrane minus przegrane), chyba że ziarna 101–180 tego nie potwierdzą.
5. Zero nowych rozbić sprawnych samolotów i zderzeń ponad dzisiejszy poziom; obrona (`ace-pursuit`), atak (`ace-attack`) i pościg nisko (`low-chase`) nadal zielone.
6. Łatwy, normalny i trudny identyczni co do bitu, koszt decyzji najwyżej o 25 % większy (T5 świadomie to przekracza, patrz „Wynik T5”).

**Pułapka strojenia pod boty.** Zysk widoczny tylko przeciw jednemu poziomowi, a nieobecny u pozostałych i na celach z klawiatury, to najpewniej wykorzystanie błędu tego bota. Taką zmianę odrzucamy.

**Szybkość:** pełny zestaw (od T4 180 pól) to w 6 procesach ok. 100 s na wariant przy 20 ziarnach i ok. 7 minut przy 80. Warianty porównywać w jednej puli procesów, do wstępnego odsiewu wystarczą pola, których zmiana dotyczy.

## 5. Etapy

### T1. Zestaw pomiarowy i rejestrator
- `server/tactics-probe.ts`: tabele z §3 i miary z §4, porównanie dwóch wariantów na tych samych ziarnach, przedział ufności, pula procesów uruchamiana jednym poleceniem.
- Zamrożony as i cele z klawiatury w tym samym zestawie.
- Rejestrator walki po stronie serwera, włączany zmienną środowiskową tylko lokalnie: pozycje, prędkości, orientacje, strzały i trafienia. Format ma się nadawać do przyszłych powtórek (`PLAN.md`, backlog).
- Krótki opis dla usera, jak nagrywać.

**Kryteria:** sonda odtwarza tabele z §3; as przeciw samemu sobie daje różnicę nieodróżnialną od zera; rejestrator wyłączony nic nie zmienia.
**User po T1:** nic; nagrywanie walk przeniesione do T7 (D4). Lokalnie działa już teraz: [`nagrywanie-walk.md`](nagrywanie-walk.md).

**Wynik T1 (2026-12-27, gra bez zmian, BEZ protokołu, nic do wdrożenia):**
- Sonda (`server/tactics-probe.ts`, `tactics-cli.ts`) odtwarza wszystkie 72 pola z §3 co do walki i mediany czasu, a także tabelę „bez odchodzenia” poza kolumną „as” (powód w §3).
- As przeciw sobie samemu: różnica dokładnie 0. As z nieistotnie zmienionym celowaniem (0,301° i 0,302° zamiast 0,3°, trudni przeciwnicy): −0,3 [−2,2; +1,5] i −1,1 [−2,9; +0,9] na 80 walk,
  czyli nie do odróżnienia od zera. Zmiana, która daje mniej niż ok. 2 punkty na takim zestawie, jest niewidoczna.
- Cały zestaw: 3396 wygranych, 1518 przegranych, 846 bez rozstrzygnięcia, średnio 163,6 s; rozbicia 2, zderzenia 24. Od tego startuje T2.
- Cele z klawiatury są prawie w całości trafiane (900 z 960), rezerwa zostaje tylko w nurkowaniu (Zero 44 na 80, Bf 109 62 na 80). Pilnują więc przed pogorszeniem, a zysku raczej nie pokażą.
- `frozen-levels.test.ts` pilnuje co do bitu trzech słabszych poziomów i zamrożonego asa. Zamrożone są ustawienia, a nie kod, więc **każde nowe zachowanie asa musi mieć pole w `difficulty.json`, w którym 0 znaczy „wyłączone”**.
- Rejestrator (`server/fight-recording.ts`) zapisuje te same ramki, które dostaje gracz: snapshoty 30 Hz, strzały, trafienia i tabele. Nagranie nie zmienia lotu ani wysyłanych danych (test).
  Nie ma w nim klawiszy i myszy gracza ani ukrytego stanu (rezerwa G, prędkości kątowe).

**Jak używać sondy** (przez `npm run`, ok. 70 s na wariant całego zestawu):

| Polecenie | Co robi |
|---|---|
| `npm run taktyka tabela` | tabele z §3 dla bieżącego asa |
| `npm run taktyka porownaj zamrozony as` | bieżący as względem wersji z 2026-12-27, z kryteriami z §4 |
| `npm run taktyka porownaj as breakawayRangeM=0 zoomRangeM=900,breakawayRangeM=0` | kilka wariantów naraz, nazwy i jednostki jak w `difficulty.json` |
| `... wrog=zero samolot=spitfire,bf109 klawiatura=0` | tylko wybrane pola, do szybkiego odsiewu |
| `... poziom=uparty` | tylko nieustępliwy przeciwnik (od T3) |
| `... poziom=po-t3 grupa=2,3 ile=0 klawiatura=0` | tylko walki w grupie z asem po T3 (od T4); `grupa=0` je pomija |
| `npm run taktyka strefa po-t5 as` | as pilnuje strefy, wróg nadlatuje rozpędzony (od T7) |
| `... tabele=1` | przy `porownaj`: pełne tabele każdego wariantu (od T7) |
| `... ziarna=101-180` | sprawdzenie końcowe, tylko raz; ok. 6–10 minut na dwa warianty |

Odpowiedzi przy kryteriach: `TAK`, `NIE` i `?`, czyli gorzej, ale w granicach przypadku; rozstrzygają wtedy ziarna 101–180. Kryterium 2 to właśnie ten drugi przebieg. Koszt decyzji porównywać na całym zestawie,
bo w krótkich próbach waha się o 20 %. Testy z kryterium 5 (`ace-pursuit`, `ace-attack`, `low-chase`) uruchamia `npm test`.

### T2. Spitfire i Bf 109 przeciw Zeru
Pomysły w kolejności sprawdzania:
1. Bez odchodzenia albo odchodzenie tylko wtedy, gdy pomaga (np. pod ostrzałem lub przeciw dwóm).
2. **Dolna granica prędkości:** nie krążyć poniżej ok. 380 km/h, bo tam wygrywa Zero (`taktyki-walki.md`, §1).
3. **Wykorzystanie sztywnych lotek:** powyżej 400 km/h Zero przechyla się 2–4,5 razy wolniej, więc rewersy i zmiany płaszczyzny zamiast stałego zakrętu.
4. **Obrona:** nurkowanie z beczką zamiast ciasnego zakrętu, gdy Zero siedzi na ogonie; Bf 109 także z ujemnym G.
5. **Odejście wznoszeniem na WEP** (3–5 m/s przewagi) i powrót z góry, w granicach D6.

**Kryterium:** as wygrywa z łatwym i normalnym Zerem co najmniej 60 z 80 walk na obu samolotach, a z trudnym co najmniej tyle, ile przegrywa. Jeśli trudnego się nie da, opisać dlaczego.

**Wynik T2 (2026-12-27, 1509 testów zielonych, BEZ protokołu — v12, deploy samego backendu):** kryterium spełnione. Żaden z pięciu pomysłów z listy sam nie wystarczył; rozstrzygnęła czołówka.

**Co się zmieniło** (tylko poziom „as”, ustawienia w `difficulty.json`):
- **As nie schodzi z czołówki, tylko strzela od 900 m i odbija 1 s przed zderzeniem** (`headOnAttackEdge` 2,6 → 0,1, `headOnBreakS` 1,5 → 1). Dotyczy wszystkich samolotów, botów i ludzi (D8). Wyjątki:
  brak nabojów, ciężkie uszkodzenia albo bardzo mała wytrzymałość.
- **Odbija mocniej** (nowe pole `headOnBreakMissM` 300 m): słaby bot nie ustępuje i po płytkim odbiciu dochodziło do zderzeń.
- **Odchodzi na 1500 m zamiast 1850** (`breakawayRangeM`) i wraca na następną czołówkę. Samo odchodzenie szkodziło, a w parze z czołówką pomaga, więc pomysł z A4 zostaje.
- Usunięta osobna reguła dla ludzi (`headOnHumanFirepower`), bo nie ma już komu ustępować.

**Sprawdzenie końcowe, ziarna 101–180** (raz, 23 040 walk z botami na wariant):

| Kryterium z §4 | Zamrożony as | Nowy as |
|---|---|---|
| 1 i 2. Wygrane / przegrane / bez rozstrzygnięcia | 13 451 / 6092 / 3497 | **19 355 / 2979 / 706**, czyli +26,8 [+26,0; +27,7] na 80 walk |
| 3. Średni czas do zwycięstwa | 163,5 s | **69,0 s** |
| 4. Pola gorsze o ponad 8 punktów | | 0 z 84 (najgorsze: Spitfire z trudnym Bf 109, −8,0) |
| 5. Rozbicia / zderzenia | 16 / 101 | 3 / **121**, wzrost zderzeń w granicach przypadku i zaakceptowany w D8 |
| 6. Koszt decyzji | 2,0 µs | 1,7 µs |

As : Zero na ziarnach 101–180, w przeliczeniu na 80 walk, wygrane : przegrane (przed → po):

| | łatwy | normalny | trudny | as zamrożony |
|---|---|---|---|---|
| Spitfire | 28 : 8 → **78 : 2** | 21 : 18 → **72 : 7** | 22 : 52 → **56 : 21** | 5 : 46 → **70 : 10** |
| Bf 109 | 21 : 10 → **80 : 1** | 17 : 10 → **79 : 0** | 26 : 41 → **70 : 9** | 10 : 69 → **72 : 8** |

**Czy to nie jest wykorzystanie słabości botów?** Częściowo tak: „trudny” i zamrożony as schodzą z czołówki i wtedy nie strzelają. Dlatego osobno sprawdzony został as zamrożony z jedną zmianą: nie ustępuje i strzela
(ziarna 1–40, 1 na 1, po 160 walk). Tu czołówka też się opłaca, w każdej z dziewięciu par, więc zmiana zostaje:

| As : uparty as, wygrane : przegrane | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Spitfire | 21 : 131 → **92 : 65** | 35 : 125 → **68 : 89** | 5 : 154 → **43 : 116** |
| Bf 109 | 95 : 64 → **109 : 50** | 27 : 112 → **78 : 69** | 20 : 137 → **97 : 63** |
| Zero | 24 : 135 → **110 : 46** | 24 : 136 → **72 : 88** | 24 : 134 → **82 : 76** |

Dawny as był więc bezradny wobec każdego, kto po prostu leciał na wprost i strzelał. Spitfire z upartym Zerem nadal przegrywa: nie ma działek, a w kole jest gorszy.

**Człowiek w symulacji** (`humanHeadOnProbe`, 20 przelotów na parę): gdy nie strzela, ginie zawsze i sam. Gdy leci prosto i celnie strzela od 550 m, giną prawie zawsze obaj. Zderzeń nie było.

**Sprawdzone i odrzucone:**

| Pomysł | Wynik |
|---|---|
| Samo wyłączenie odchodzenia (1) | łatwe i normalne Zero lepiej, ale Bf 109 z normalnym 43–52 wygranych na 80, a z trudnym oba samoloty dalej na minusie |
| Trzymanie większej prędkości w zakręcie (2) | bez różnicy |
| Zmiany strony zakrętu przy dużej prędkości, nurkowanie z rewersami (3 i 4) | na ziarnach 1–20 mały zysk, na 21–55 żadnego (766 → 767) |
| Wyjście z koła wznoszeniem na WEP (5) | bardzo źle: łatwe Zero 77 → 15 wygranych. As zwalnia, leci prosto i oddaje inicjatywę |
| Klapy w zakręcie | bez różnicy, więcej zderzeń |
| Odbicie 0,8 / 1,2 / 1,5 s przed zderzeniem | tak samo / gorzej / gorzej. 1,5 s zmniejsza zderzenia w 1 na 2 z 27 do 18, ale kosztuje 70 wygranych na 2880 |

**W grupie (3 na 3, as : trudny, 56 walk):** straty 94 : 283 → 55 : 314.

**Dla T3–T5:** pierwsze spotkanie jest w dużej części załatwione, a większość wygranych pada teraz w pierwszych sekundach. Walka po minięciu nadal jest słabą stroną Spitfire'a. Uparty przeciwnik powinien wejść do stałego
zestawu z §4, bo bez niego sonda nie widzi najbardziej „ludzkiego” zachowania. Test pilnujący celu: `ace-vs-zero.test.ts`. Tabele z §3 dla nowego asa: `npm run taktyka tabela`.

**Po stronie usera:** nic; siły asa nie oceniamy pod kątem trudności (D5).

### T3. Pozostałe pary i pierwsze spotkanie
- Spitfire przeciw asowi w Bf 109 (17 : 62, po T2 35 : 43): jak przeżyć czołówkę z działkami.
- Uparty przeciwnik z „Wyniku T2” w zestawie pomiarowym.
- Pierwszy przelot: wejście bokiem, wcześniejszy zakręt w minięciu, jeden krąg albo dwa zależnie od promienia i prędkości kątowej.
- Bf 109 przeciw Bf 109 (20 z 80 bez rozstrzygnięcia z trudnym): skrócić walkę.

**Wynik T3 (2026-12-27, 1516 testów zielonych, BEZ protokołu — v12, deploy samego backendu):** pierwsze spotkanie rozstrzyga to, **kto pierwszy ustawi nos na wroga**. As przegrywał, bo gdy był wyżej, nie mógł
wycelować w dół.

**Co się zmieniło** (tylko poziom „as”, dwa pola w `difficulty.json`):
- **Celuje w dół także w czołówce** (`headOnFloorM` 120 m). Zwykłe unikanie ziemi zadzierało mu nos poniżej ok. 800 m nad terenem, także nad zboczem przed sobą, a wróg z dołu celował w górę bez przeszkód. Teraz as sprawdza teren przed sobą, jak w pościgu
  nisko nad ziemią (`low-attack.ts`), i schodzi najniżej 120 m nad niego, nie stromiej niż dotąd (28°).
- **Obraca się na wroga, zanim ten wyceluje** (`headOnNoseDeg` 80° zamiast 26°). Wcześniej w tym czasie jeszcze podchodził za jego ogon.

**Sprawdzenie końcowe, ziarna 221–300** (28 800 walk z botami na wariant; dlaczego nie 101–180, niżej):

| Kryterium z §4 | As po T2 | As po T3 |
|---|---|---|
| 1 i 2. Wygrane / przegrane / bez rozstrzygnięcia | 21 651 / 6367 / 782 | **24 391 / 3900 / 509**, czyli +12,8 [+12,1; +13,4] na 80 walk |
| 3. Średni czas do zwycięstwa | 93,7 s | **61,6 s** |
| 4. Pola gorsze o ponad 8 punktów | | 0 ze 102 (najgorsze: Spitfire z dwoma normalnymi Bf 109, −3,0) |
| 5. Rozbicia / zderzenia | 8 / 157 | 5 / 156 |
| 6. Koszt decyzji | 2,5 µs | 2,6 µs |

Wygrane : przegrane na 320 walk, przed → po:

| As : wróg | trudny | as zamrożony | uparty |
|---|---|---|---|
| Spitfire : Spitfire | 265 : 40 → 304 : 13 | 278 : 32 → 307 : 13 | 180 : 135 → 241 : 73 |
| **Spitfire : Bf 109** | 248 : 70 → 297 : 22 | 143 : 175 → **194 : 122** | 137 : 179 → **189 : 124** |
| Spitfire : Zero | 216 : 91 → 300 : 17 | 268 : 52 → 300 : 19 | 101 : 214 → 211 : 107 |
| Bf 109 : Spitfire | 258 : 52 → 299 : 18 | 275 : 45 → 310 : 10 | 213 : 104 → 264 : 54 |
| Bf 109 : Bf 109 | 244 : 47 → 293 : 12 | 265 : 37 → 296 : 10 | 172 : 134 → 250 : 62 |
| Bf 109 : Zero | 264 : 46 → 304 : 16 | 275 : 44 → 307 : 13 | 202 : 113 → 257 : 57 |
| Zero : Spitfire | w granicach przypadku | w granicach przypadku | 210 : 103 → 253 : 61 |
| Zero : Bf 109 | 288 : 31 → 304 : 15 | 290 : 29 → 305 : 15 | 154 : 159 → 237 : 79 |
| Zero : Zero | 270 : 43 → 301 : 19 | 268 : 48 → 299 : 19 | 164 : 156 → 241 : 79 |

- **Sam przeciw dwóm** też zyskał (najwięcej Spitfire z dwoma trudnymi Zerami, 109 : 187 → 241 : 77). Z dwoma upartymi nadal częściej przegrywa, zwłaszcza Spitfire.
- **3 na 3 z trudnym** (56 walk): straty 24 : 157 → 6 : 165.
- **Bf 109 z trudnym Bf 109:** bez rozstrzygnięcia 29 → 15 na 320 walk (w §3 było 20 na 80).

**Czy to nie jest wykorzystanie słabości botów?** Boty z zestawu nadal mają stare ograniczenie nurkowania, więc osobno walczyły dwa asy po T3 (ziarna 221–260, 160 walk na parę). Stary as z nowym przegrywa 376 : 1046, czyli przewaga nie
znika, gdy przeciwnik umie to samo. Balans samolotów między nowymi asami jest najrówniejszy z dotychczasowych: Spitfire : Zero 79 : 80, Zero : Bf 109 68 : 89, Bf 109 : Spitfire 108 : 52.

**Człowiek w symulacji** (`humanHeadOnProbe` z nowym parametrem `belowM`): gdy obaj od początku lecą nosami na siebie, nic się nie zmienia, giną zwykle obaj. Zysk jest tam, gdzie trzeba się dopiero obrócić na przeciwnika. Z prawdziwym graczem nie sprawdzono.

**Pierwsza wersja odpadła na ziarnach 101–180.** Miała trzecie pole: szybkie dociąganie nosa i pchanie drążka na wroga pod nosem. Suma była dobra (+12,3), ale Spitfire z łatwym Zerem stracił 12,8 punktu, a z człowiekiem lecącym
600–750 m niżej as ginął sam. Pole niczego nie wnosiło (−0,3 punktu po usunięciu), więc go nie ma. Ziarna 101–180 były już zużyte, stąd sprawdzenie na 221–300.

**Sprawdzone i odrzucone:**

| Pomysł | Wynik |
|---|---|
| Otwarcie ognia od 1200–1500 m | 1 na 1 +1,4 do +2,1, ale 1 na 2 −2,3: kończą się naboje do działek |
| Uniki (falowanie) w czołówce, żeby przeżyć działka | −2 do −6: traci się czas własnego ognia |
| Instruktor asa co tick jak u gracza, zamiast co 6 ticków | −1,5 do −3 |
| Wolniejszy albo szybszy pomiar ruchu celu | gorzej / przypadkowo |
| Mniejsze prowadzenie nosa (`noseLeadS` 0,4) | czołówki +1,9 na jednych ziarnach i +0,7 na drugich, za to gorsza celność na celach z klawiatury |
| Strona zakrętu po minięciu: jeden krąg, dwa kręgi, na odwrót | −0,2 / −0,9 / −1,1 |
| Wejście celowo niżej od wroga (patrol 200 m niżej, zniżanie w podejściu) | +1,3 i +0,4, w granicach przypadku |
| Podejście bokiem wyłączone, inne odbicie i odejście | bez różnicy |

**Dla T4:** zamrożony as i trudny przestają być wymagający (1 na 1 as wygrywa ponad 90 % walk, poza Spitfirem z zamrożonym Bf 109), więc następne zmiany mierzyć głównie na `uparty` i na dwóch wrogach, a do porównań warto zamrozić asa po T3.
Większość porażek to dziś wymiana ognia nos w nos z działkami, której zgodnie z D8 as nie unika. Test pilnujący celu: `ace-vs-stubborn.test.ts`.

**Po stronie usera:** nic; siły asa nie oceniamy pod kątem trudności (D5).

### T4. Sam przeciw dwóm i walka w grupie
- 1 na 2: nie krążyć długo z jednym, wybierać odosobnionego, trzymać obu po jednej stronie, przerywać atak, gdy drugi wchodzi na ogon.
- 2 na 2 i 3 na 3: splot Thacha i kanapka zamiast stałego wiszenia skrzydłowego 1000 m dalej; zamiana ról w trakcie walki.

**Wynik T4 (2026-12-27, 1520 testów zielonych, BEZ protokołu — v12, deploy samego backendu):** zysk dały trzy proste zmiany, a nie manewry z podręcznika. Także przeciw dwóm walkę rozstrzygają zwykle pierwsze 3 sekundy, nos w nos.

**Co się zmieniło** (tylko poziom „as”, ustawienia w `difficulty.json`):
- **W grupie atakuje każdy** (`wingmanRangeM` 1000 → 0). Skrzydłowy czekał 1000 m dalej i nie strzelał do wspólnego celu, więc grupa walczyła bez jednego samolotu. To zastępuje życzenie usera z lipca 2026; „trudny” lata po staremu.
  Obawa o trafianie swoich się nie potwierdziła: 0 trafień w sojusznika na prawie 11 tys.
- **Ciężko uszkodzony walczy dalej** (nowe pole `fightsDamaged`). Wcześniej przerywał walkę, także czołówkę, i uciekał, zwykle bez skutku.
- **Odbija 0,7 s przed zderzeniem zamiast 1 s** (`headOnBreakS`). Zderzeń w sumie nie przybyło (425 → 390).

**Sprawdzenie końcowe, ziarna 301–380** (raz, 180 pól, 57 600 walk na wariant):

| Kryterium z §4 | As po T3 | As po T4 |
|---|---|---|
| 1 i 2. Cały zestaw | | +2,9 [+2,7; +3,2] na 80 walk |
| Sam przeciw jednemu i dwóm, wygrane / przegrane / bez rozstrzygnięcia | 26 230 / 7774 / 556 | **26 736 / 7334 / 490** |
| W grupie, mniej strat / więcej / po równo | 16 401 / 2694 / 105 | **17 062 / 2063 / 75** |
| 3. Średni czas do zwycięstwa, sam / w grupie | 85,8 s / 69,3 s | **80,4 s / 51,9 s** |
| 4. Pola gorsze o ponad 8 punktów | | 0 ze 180 (najgorsze: 2 × Spitfire z normalnymi Spitfire'ami, −4,0) |
| 5. Rozbicia / zderzenia | 10 / 425 | 14 / 390; wzrost rozbić w granicach przypadku |
| 6. Koszt decyzji | 2,0 µs | 1,9 µs |

Największe zmiany, wygrane : przegrane na 320 walk (w grupie: mniej strat : więcej strat), przed → po:

| As : wróg | uparty | as po T3 |
|---|---|---|
| Spitfire : 2 × Spitfire | 119 : 192 → **153 : 152** | 41 : 275 → 66 : 250 |
| Bf 109 : 2 × Spitfire | 168 : 149 → **193 : 124** | 67 : 250 → 80 : 239 |
| Bf 109 : 2 × Zero | 176 : 143 → **194 : 126** | 43 : 276 → 55 : 264 |
| 2 × Spitfire : 2 × Spitfire | 252 : 66 → 279 : 41 | 160 : 160 → **207 : 113** |
| 2 × Bf 109 : 2 × Zero | 260 : 59 → 281 : 38 | 182 : 134 → **214 : 101** |
| 2 × Spitfire : 2 × Zero | 194 : 122 → **239 : 81** | 137 : 180 → 160 : 157 |
| 3 na 3, po jednym z typu | 236 : 81 → 261 : 55 | 157 : 157 → **191 : 121** |

**Sam przeciw dwóm asom po T3 nadal przegrywa ok. 80 % walk.** Dwaj równie dobrzy przeciwnicy strzelają z przodu jednocześnie i żaden sprawdzony manewr tego nie zmienia. Z dwoma słabszymi albo upartymi jest wyraźnie lepiej.

**Sprawdzone i odrzucone:**

| Pomysł | Wynik |
|---|---|
| Ustępowanie z czołówki, gdy celują obaj | −5,6: potwierdza D8 |
| Rozciąganie wrogów lotem w bok, żeby dolecieli po kolei | samo podejście 0, także w czołówce −2 do −4 |
| Odejście po każdym minięciu albo po 4 s krążenia, gdy drugi jest blisko | −0,6 do −1,2 |
| Zakręt w stronę drugiego wroga, żeby mieć obu po jednej stronie | 0 |
| Splot Thacha (zryw w stronę sojusznika) | +0,3, a na drugich ziarnach 0 |
| Osłona sojusznika z 2000 m albo wcale | 0: grupę rozstrzyga pierwsze spotkanie, zanim ktoś wejdzie na ogon |
| Rozdzielanie celów między asów / wspólny cel | 0 / −1,2 |
| Wybór odosobnionego wroga (3 na 3) | 0 |
| Skrzydłowy 500 m zamiast 1000 m od wroga | +0,9, bez skrzydłowego +5,2 |
| Większy zasięg czujności (900–1100 m) | raz +2,9, raz 0; dużo pól gorszych |

**Sonda** mierzy teraz także 2 na 2 (te same samoloty) i 3 na 3 (po jednym z typu) oraz nowego przeciwnika „as po T3” (`po-t3`, `frozenAceT3`), który jest też punktem odniesienia dla następnych zmian. Filtry: `grupa=0` albo `grupa=2,3`.
Test pilnujący celu: `ace-group.test.ts`.

**Do decyzji usera (rozstrzygnięte w T5: as sam wybiera chwilę odbicia): wcześniejsze odbicie przed człowiekiem.** W symulacji (`humanHeadOnProbe`, 90 przelotów) człowiek, który leci prosto i strzela od 550 m, ginie dziś zawsze razem z asem. Gdyby as odbijał 3 s przed zderzeniem,
człowiek ginąłby sam 44 razy, as sam 5, a obaj 6; gdy człowiek strzela od 900 m: 32, 18 i 19. As strzela wtedy pierwszy i schodzi z linii ognia. To jednak zmienia D8 (as ustępuje wcześniej), a wynik jest kruchy:
przy 2 s i 3,5 s zysk znika, a z botami wcześniejsze odbicie szkodzi (T2). Prawdziwy gracz nie leci tak prosto, więc najlepiej rozstrzygnąć to w T5 albo na nagraniach z T7.

### T5. Wybór taktyki w trakcie walki
Dwa podejścia, porównane na tym samym zestawie:
- **Tabela reguł:** z T2–T4 zostaje kilka sprawdzonych taktyk, a wybór zależy od pary samolotów, prędkości, wysokości, liczby wrogów i uszkodzeń.
- **Metoda prób z programu NASA AML:** co 0,5–1 s kilka możliwych manewrów, przewidywanie 2–4 s naprzód, ocena punktowa. Odpowiada na zmienną sytuację, ale kosztuje czas serwera.

Zostaje lepsze. Jeśli żadne nie wygrywa z ustawieniami z T2–T4, nie wchodzi nic (D1).

**Wynik T5 (2026-12-27, 1519 testów zielonych, BEZ protokołu — v12, deploy samego backendu razem z T2–T4):** wygrała metoda prób. Tabela reguł nie dała nic.

**Co się zmieniło** (tylko poziom „as”; pola `trialRangeM` 1500 i `trialPeriodS` 0,2 w `difficulty.json`, kod w `ai/trials.ts` i `ai/salvo.ts`):
- **Gdy wróg celuje w asa, as co 0,2 s sprawdza w symulacji 10 ruchów na 3 s naprzód** i wybiera ten, po którym najczęściej strąca, zamiast ginąć. Symulacja to prawdziwa fizyka gry, a wróg w niej dalej atakuje.
  Kandydaci: ruch z reguł z T2–T4, atak na wprost i zejście o 20° w jedną z ośmiu stron na pół sekundy.
- **Zna pociski w locie.** Każda seria ma punkt i chwilę dolotu, więc as wie, kiedy wróg jest już praktycznie strącony i pora zejść z linii ognia.
- **W pozostałych sytuacjach latają reguły:** gdy wróg jest z tyłu albo nie celuje w asa.
- **Człowiek:** wrak gracza strzela aż do ziemi (wrak bota milknie), a as po zestrzeleniu leciał prosto pod ten ogień. Teraz schodzi z drogi, a na człowieka ma w zestawie także mocniejsze uniki.

**Sprawdzenie końcowe, ziarna 461–540** (180 pól, 57 600 walk na wariant):

| Kryterium z §4 | As po T4 | As po T5 |
|---|---|---|
| 1 i 2. Cały zestaw | | **+8,8 [+8,3; +9,2]** na 80 walk |
| Sam przeciw jednemu i dwóm, wygrane / przegrane / bez rozstrzygnięcia | 26 651 / 7458 / 451 | **28 765 / 5402 / 393** |
| W grupie, mniej strat / więcej / po równo | 16 985 / 2134 / 81 | **18 240 / 941 / 19** |
| 3. Średni czas do zwycięstwa, sam / w grupie (informacja) | 80,9 s / 52,5 s | 63,6 s / 34,9 s |
| 4. Pola gorsze o ponad 8 punktów | | 1 ze 180: Spitfire z dwoma normalnymi Zerami, −9,3. Na osobnych ziarnach 541–620 −5,0 [−12,0; +2,0], czyli niepotwierdzone |
| 5. Rozbicia / zderzenia | 3 / 378 | 8 / **204**; wzrost rozbić w granicach przypadku |
| 6. Koszt decyzji | 1,8 µs | **59 µs, niespełnione** |

**Koszt przyjęty świadomie:** krok pokoju z siedmioma asami trwa średnio 0,056 zamiast 0,022 ms, a w 99 % kroków najwyżej 1,3 ms przy budżecie 16,7 ms (komputer do gry; na serwerze z połową rdzenia nie mierzono).

Wygrane : przegrane na 320 walk (w grupie: mniej strat : więcej strat), przed → po:

| As : wróg | uparty | as po T3 |
|---|---|---|
| Spitfire : 2 × Bf 109 | 111 : 208 → **184 : 136** | 40 : 279 → 93 : 225 |
| Bf 109 : 2 × Spitfire | 187 : 131 → 237 : 81 | 82 : 235 → **174 : 141** |
| Zero : 2 × Spitfire | 170 : 150 → 233 : 86 | 64 : 255 → **163 : 156** |
| 3 na 3, po jednym z typu | 270 : 43 → 304 : 16 | 178 : 132 → **282 : 37** |

- **Nowy as z asem po T4**, wszystkie pary samolotów, po 160 pojedynków: 641 : 277. Przewaga nie bierze się więc ze słabości starszych botów.
- **Balans między nowymi asami:** Spitfire : Zero 47 : 56, Zero : Bf 109 41 : 64, Bf 109 : Spitfire 96 : 38. Bf 109 jest dziś najmocniejszy.
- **Symulowany człowiek** (leci prosto na asa, strzela od 550 lub 900 m, potem goni go do minuty, 360 walk): as ginie **17 zamiast 356** razy, a człowiek 114. Reszta była po minucie nierozstrzygnięta. Prawdziwy gracz lata inaczej.

**To zmienia D8.** Cały zysk bierze się z tego, że as sam decyduje, kiedy zejść z czołówki. Wersja, która z niej nigdy nie schodzi, dała −0,7 punktu.

**Pierwsza wersja odpadła na ziarnach 381–460** (+5,6, ale 7 pól gorszych i 34 rozbicia zamiast 7). Próby działały także wtedy, gdy wróg nie atakował, i as uciekał przed kimś, kogo mógł strącić.

**Sprawdzone i odrzucone:**

| Pomysł | Wynik |
|---|---|
| Tabela reguł: najlepsze z 10 ustawień osobno dla każdej pary | na ziarnach strojenia +2 i +4, na świeżych +2 (1 na 1) i −1 (1 na 2) |
| Próby bez pocisków w locie | z botami podobnie, ale z człowiekiem dalej giną obaj |
| Próby bez ruchu z reguł na liście, albo także z wrogiem z tyłu | gorzej ze słabszymi i przeciw dwóm; w obronie as ginął 28 zamiast 9 razy na 270 |
| Długie i mocne uniki przeciw botom | gorzej na słabych polach; na człowieka potrzebne |
| Uwzględnianie w próbie pozostałych wrogów | 0 |
| As widzi, czy wróg już strzela | w zestawie 0, w czołówkach raz lepiej, raz gorzej |
| Założenie, że wrak bota też strzela | −18 |
| Próby co 0,1 s / co 0,3 s / rzadszy krok fizyki | gorzej / gorzej / −5 |

Testy pilnujące: `ace-trials.test.ts`, `head-on.test.ts`, `trials.test.ts`, `salvo.test.ts`. **Po zmianie fizyki lub broni** nic nie trzeba stroić ręcznie, bo próby liczą na niej same, ale zestaw warto puścić od nowa.

**Po stronie usera:** po wdrożeniu zerknąć na obciążenie serwera (`docker stats`) w meczu z siedmioma asami.

### T6. Nagrywanie na serwerze i powtórki w menu
Życzenie usera z 2026-12-27. Etap wchodzi po T2–T5, żeby doświadczony gracz walczył z gotowym asem. Deploy front i backend razem.
- **Serwer:** nagrywanie działa na produkcji (dziś jest tam zablokowane w `index.ts`). Kontener potrzebuje wolumenu, bo bez niego nagrania znikają przy każdym wdrożeniu, i limitu miejsca z kasowaniem najstarszych.
  Walka dwóch samolotów zajmuje ok. 0,8 MB na 5 minut, ośmiu ok. 3 MB. Dziś wyjście z pokoju w trakcie meczu może uciąć ostatnią sekundę; domknąć plik przy usuwaniu pokoju.
- **Lista:** data, gracze, samoloty, poziom botów, czas i wynik. Podsumowanie zapisywać przy końcu walki, a nie liczyć z całych plików (serwer ma 256 MB pamięci i pół rdzenia).
- **Menu:** pozycja „Powtórki” z listą obsługiwaną z klawiatury i odtwarzaniem w grze: pauza, przewijanie, prędkość, wybór oglądanego samolotu. Odtwarzacz dostaje te same ramki co gra, więc korzysta z jej interpolacji;
  nikt nie jest „własnym” samolotem.
- **Pobieranie:** nginx przepuszcza dziś do backendu tylko `/ws`, więc plik idzie przez to połączenie albo dochodzi osobna ścieżka.
- **Zgodność:** plik czyta tylko ta sama wersja protokołu. Po jej zmianie stare nagrania trzeba oznaczyć na liście jako nie do odtworzenia albo umieć je czytać.
- Automatyczna powtórka ostatnich 20 s po zestrzeleniu (`PLAN.md`, backlog) zostaje osobnym zadaniem, ale odtwarzacz ma się do niej nadawać.

**Decyzje usera (2026-12-27):** gracz widzi tylko własne walki; nagrywają się wszystkie; najwyżej 300 MB, potem znikają najstarsze; powtórki da się kasować, a nagrane na starej mechanice są blokowane.

**Kryteria:** walka rozegrana na serwerze pojawia się na liście i odtwarza zgodnie z tym, co widział gracz; nagrania przetrwają ponowne wdrożenie; nagrywanie nie wydłuża mierzalnie kroku serwera.

#### Wynik T6 (2026-12-27)

Opis dla gracza i programisty: [`nagrywanie-walk.md`](nagrywanie-walk.md). Bez zmiany protokołu (v12), front i backend wdrażać razem.

- **T6a, serwer:** `replay-store.ts` trzyma listę, limit i kasowanie; opis walki powstaje przy jej końcu, także po wyjściu z pokoju i przy zamykaniu serwera. Plik idzie do gracza przez połączenie gry po 64 KB, więc nginx zostaje bez zmian.
  Gracza rozpoznaje losowy klucz z przeglądarki, a serwer zapisuje tylko jego skrót.
- **T6b, lista:** walki dniami z lewej, wynik i piloci zaznaczonej z prawej, kasowanie po powtórzeniu, nieaktualne przygaszone i do usunięcia razem. Po walce z botami ekran wyników ma „Obejrzyj powtórkę”.
- **T6c, odtwarzacz:** `client/src/replay/`. Oś czasu ze znacznikami strat, pauza, tempo 0,25–4×, przewijanie w obie strony, dowolny samolot, kamera za samolotem i swobodna. Scenę rysuje ten sam kod co mecz (`updatePlanes`), a po skoku
  odgrywa się po cichu ostatnie 2,5 s, więc dym i smugacze już są na miejscu.
- **Do powtórki ostatnich 20 s po zestrzeleniu** (`PLAN.md`) wystarczy podać `ReplaySession` krótsze nagranie; panel i scena się nie zmienią.

| Kryterium | Wynik |
| --------- | ----- |
| Walka z serwera jest na liście i odtwarza się tak, jak widział ją gracz | ✅ te same ramki co do bajtu (testy); w przeglądarce cała droga: walka z botami, lista, powtórka, kasowanie |
| Nagrania przetrwają ponowne wdrożenie | ✅ nowy proces serwera odczytuje listę (test), wolumen jest w `docker-compose.yml`; ⏳ na prawdziwym kontenerze niesprawdzone |
| Nagrywanie nie wydłuża mierzalnie kroku serwera | ✅ 8 samolotów: średnio 5–10 µs na snapshot, raz na sekundę zapis ok. 0,25 ms |

**Przed T7:** user dostanie powtórki doświadczonego gracza, gdy wejdzie do jego pokoju jako obserwator ([`obserwator-i-5v5.md`](obserwator-i-5v5.md)). Gracz musi wtedy lecieć w pokoju z „Gry wieloosobowej”, bo „Walki z botami” nie ma na liście.

### T7. Sprawdzenie i domknięcie
- Całość na ziarnach 101–180, raport przed/po w układzie §3, testy pilnujące wyniku. To zrobić **przed** wdrożeniem T6.
- **Walki doświadczonego gracza z asem na serwerze**, po kilka na każdym samolocie. User ogląda je w menu (na razie tylko w przeglądarce, w której grano, zob. „Wynik T6”), a z plików liczymy wyniki, celność i sytuacje, w których as popełnia błędy.
- Poprawki po nagraniach nadal podlegają D1: zostają tylko te, które nie psują wyniku zestawu z §4.

#### Wynik T7 (2026-12-27): całość sprawdzona, brakuje gry z doświadczonym graczem

Nagrań doświadczonego gracza jeszcze nie ma. Zrobione jest wszystko, co się dało bez nich: raport całej v3, narzędzie do analizy nagrań i jedna poprawka, którą to narzędzie od razu wykryło.
Bez zmiany protokołu (v12); poprawka to sam backend.

**1. Cała v3, ziarna 101–180** (180 pól, 57 600 walk na wariant, as z §3 → dzisiejszy):

| Kryterium z §4 | As z 2026-12-27 rano | As po T5 | As po T7 |
|---|---|---|---|
| 1. Cały zestaw, względem asa z §3 | | +54,7 [+53,9; +55,6] | **+54,9 [+54,1; +55,7]** na 80 walk |
| Sam przeciw jednemu i dwóm, wygrane / przegrane / bez rozstrzygnięcia | 14 433 / 16 471 / 3656 | 28 822 / 5336 / 402 | **28 842 / 5304 / 414** |
| W grupie, mniej strat / więcej / po równo | 10 424 / 8113 / 663 | 18 199 / 966 / 35 | **18 254 / 909 / 37** |
| 3. Średni czas do zwycięstwa, sam / w grupie | 201,4 s / 187,3 s | 63,2 s / 34,7 s | 63,0 s / 34,1 s |
| 4. Pola gorsze o ponad 8 punktów | | 0 ze 180 | 0 ze 180 |
| 5. Rozbicia / zderzenia | 38 / 258 | 15 / 213 | 11 / 197 |
| 6. Koszt decyzji | 2,1 µs | 60,8 µs | 59,8 µs (przyjęty w T5) |

Wygrane : przegrane na 320 walk, as z §3 → as po T7. Kolumna „as” to przeciwnik zamrożony w wersji z §3:

| As : wróg | łatwy | normalny | trudny | as | uparty | as po T3 |
|---|---|---|---|---|---|---|
| Spitfire : Spitfire | 305 : 10 → 320 : 0 | 291 : 19 → 317 : 3 | 173 : 47 → 305 : 14 | 121 : 121 → 308 : 12 | 36 : 267 → 289 : 30 | 7 : 310 → 242 : 76 |
| Spitfire : Bf 109 | 308 : 11 → 318 : 2 | 301 : 18 → 307 : 13 | 253 : 59 → 290 : 27 | 67 : 253 → 243 : 75 | 66 : 253 → 231 : 85 | 13 : 307 → 163 : 156 |
| Spitfire : Zero | 112 : 30 → 316 : 3 | 85 : 73 → 306 : 13 | 87 : 206 → 304 : 14 | 19 : 185 → 310 : 9 | 14 : 306 → 259 : 60 | 5 : 315 → 191 : 126 |
| Bf 109 : Spitfire | 316 : 2 → 320 : 0 | 313 : 1 → 319 : 1 | 239 : 66 → 298 : 21 | 253 : 67 → 307 : 13 | 191 : 127 → 300 : 20 | 134 : 184 → 275 : 44 |
| Bf 109 : Bf 109 | 310 : 7 → 319 : 1 | 311 : 9 → 316 : 4 | 158 : 53 → 286 : 16 | 110 : 110 → 297 : 10 | 44 : 232 → 274 : 35 | 16 : 294 → 226 : 81 |
| Bf 109 : Zero | 84 : 41 → 319 : 1 | 67 : 41 → 315 : 4 | 104 : 164 → 305 : 14 | 40 : 275 → 309 : 11 | 35 : 285 → 298 : 22 | 10 : 310 → 268 : 52 |
| Zero : Spitfire | 316 : 1 → 317 : 1 | 309 : 7 → 314 : 5 | 298 : 21 → 317 : 3 | 185 : 19 → 314 : 5 | 53 : 263 → 299 : 21 | 11 : 309 → 275 : 43 |
| Zero : Bf 109 | 314 : 3 → 313 : 6 | 311 : 7 → 316 : 4 | 282 : 38 → 309 : 11 | 275 : 40 → 308 : 12 | 39 : 281 → 270 : 50 | 7 : 313 → 236 : 84 |
| Zero : Zero | 315 : 5 → 320 : 0 | 311 : 7 → 317 : 3 | 234 : 76 → 305 : 15 | 153 : 153 → 305 : 15 | 48 : 266 → 263 : 54 | 15 : 305 → 215 : 100 |

| As : dwóch wrogów | łatwy | normalny | trudny | as | uparty | as po T3 |
|---|---|---|---|---|---|---|
| Spitfire : Spitfire | 304 : 5 → 315 : 5 | 248 : 12 → 307 : 11 | 52 : 185 → 214 : 53 | 27 : 261 → 263 : 34 | 7 : 303 → 222 : 82 | 1 : 317 → 148 : 163 |
| Spitfire : Bf 109 | 305 : 12 → 305 : 14 | 302 : 17 → 290 : 29 | 176 : 122 → 260 : 57 | 29 : 288 → 186 : 132 | 25 : 292 → 173 : 145 | 3 : 314 → 85 : 233 |
| Spitfire : Zero | 38 : 52 → 302 : 17 | 109 : 91 → 278 : 34 | 19 : 274 → 247 : 69 | 0 : 238 → 277 : 43 | 1 : 319 → 152 : 168 | 0 : 320 → 78 : 242 |
| Bf 109 : Spitfire | 301 : 6 → 315 : 3 | 257 : 16 → 287 : 8 | 109 : 168 → 210 : 92 | 151 : 167 → 268 : 52 | 93 : 225 → 248 : 69 | 38 : 281 → 181 : 139 |
| Bf 109 : Bf 109 | 245 : 17 → 312 : 8 | 214 : 39 → 309 : 11 | 39 : 165 → 235 : 30 | 21 : 216 → 275 : 23 | 9 : 282 → 216 : 91 | 1 : 311 → 137 : 177 |
| Bf 109 : Zero | 41 : 47 → 313 : 7 | 45 : 50 → 295 : 22 | 28 : 265 → 264 : 53 | 7 : 304 → 295 : 25 | 7 : 312 → 217 : 103 | 0 : 319 → 123 : 196 |
| Zero : Spitfire | 294 : 8 → 317 : 1 | 282 : 12 → 314 : 5 | 268 : 36 → 300 : 18 | 143 : 45 → 307 : 12 | 23 : 293 → 230 : 89 | 2 : 317 → 176 : 143 |
| Zero : Bf 109 | 285 : 13 → 313 : 6 | 288 : 21 → 299 : 18 | 224 : 76 → 281 : 32 | 221 : 80 → 295 : 22 | 21 : 297 → 195 : 122 | 2 : 317 → 116 : 201 |
| Zero : Zero | 298 : 15 → 316 : 4 | 221 : 33 → 305 : 14 | 97 : 208 → 267 : 48 | 33 : 283 → 287 : 29 | 4 : 314 → 162 : 157 | 1 : 319 → 77 : 243 |

| W grupie: mniej strat / więcej / po równo | łatwy | normalny | trudny | as | uparty | as po T3 |
|---|---|---|---|---|---|---|
| 2 × Spitfire : 2 × Spitfire | 318 : 1 → 316 : 4 | 315 : 1 → 320 : 0 | 223 : 59 → 315 : 5 | 154 : 154 → 315 : 5 | 34 : 274 → 309 : 11 | 7 : 311 → 283 : 36 |
| 2 × Spitfire : 2 × Bf 109 | 318 : 2 → 320 : 0 | 316 : 4 → 319 : 1 | 265 : 45 → 312 : 8 | 83 : 234 → 281 : 39 | 82 : 235 → 273 : 46 | 6 : 314 → 244 : 73 |
| 2 × Spitfire : 2 × Zero | 281 : 14 → 320 : 0 | 244 : 30 → 316 : 3 | 47 : 247 → 310 : 10 | 13 : 275 → 310 : 9 | 4 : 314 → 251 : 67 | 3 : 317 → 226 : 94 |
| 2 × Bf 109 : 2 × Spitfire | 319 : 0 → 320 : 0 | 320 : 0 → 320 : 0 | 250 : 48 → 309 : 9 | 234 : 83 → 314 : 6 | 163 : 154 → 312 : 8 | 121 : 197 → 301 : 18 |
| 2 × Bf 109 : 2 × Bf 109 | 314 : 2 → 320 : 0 | 312 : 5 → 320 : 0 | 192 : 75 → 317 : 2 | 130 : 130 → 318 : 2 | 48 : 245 → 305 : 13 | 5 : 310 → 272 : 42 |
| 2 × Bf 109 : 2 × Zero | 264 : 16 → 320 : 0 | 211 : 37 → 319 : 0 | 86 : 210 → 318 : 1 | 18 : 298 → 318 : 2 | 12 : 307 → 301 : 19 | 2 : 318 → 278 : 42 |
| 2 × Zero : 2 × Spitfire | 320 : 0 → 320 : 0 | 318 : 1 → 319 : 1 | 305 : 10 → 319 : 1 | 275 : 13 → 319 : 1 | 67 : 245 → 308 : 12 | 20 : 300 → 288 : 32 |
| 2 × Zero : 2 × Bf 109 | 320 : 0 → 320 : 0 | 319 : 1 → 320 : 0 | 302 : 13 → 315 : 5 | 298 : 18 → 318 : 2 | 48 : 270 → 278 : 41 | 10 : 309 → 264 : 55 |
| 2 × Zero : 2 × Zero | 319 : 1 → 320 : 0 | 310 : 7 → 320 : 0 | 225 : 83 → 312 : 7 | 157 : 157 → 314 : 4 | 34 : 284 → 279 : 40 | 12 : 308 → 248 : 71 |
| 3 na 3, po jednym z typu | 320 : 0 → 320 : 0 | 316 : 2 → 320 : 0 | 232 : 70 → 318 : 2 | 152 : 152 → 319 : 1 | 24 : 292 → 297 : 20 | 7 : 311 → 277 : 39 |

Najsłabsze miejsca: sam przeciw dwóm asom po T3 (Zero : 2 × Zero 77 : 243) i nurkujący Spitfire, którego Zero nie dogoni (połowa prób).

**Dzisiejszy as z dzisiejszym asem**, po 160 pojedynków: Spitfire : Zero 43 : 57, Zero : Bf 109 32 : 66, Bf 109 : Spitfire 91 : 38. Bf 109 jest nadal najmocniejszy (D7: dozwolone).

**2. Analiza nagrań:** `npm run nagrania as` ([`nagrywanie-walk.md`](nagrywanie-walk.md)) podaje bilans asa z ludźmi, celność, czas na ogonie i okoliczności każdej straty asa, z chwilą do obejrzenia w powtórce.
Kod w `server/ace-review.ts`.

**3. Poprawka: as czekający w strefie trzyma prędkość** (`patrolTurnDeg` 15). Próba na walkach z symulowanym graczem pokazała, że as ginie, gdy czeka sam w strefie. Leciał wtedy zawsze na jej środek, więc kręcił się nad nim w ciasnym kole,
zwalniał miejscami do ok. 210 km/h i rozpędzony wróg zastawał go bez energii. Tak zaczyna się walka, gdy gracz się nie spieszy. Zestaw z §4 tego nie pokazywał, bo tam boty spotykają się od razu. Teraz bliżej niż 2 km od środka as zakręca łagodnie
i nie wychodzi ze strefy częściej niż dotąd.

Rozpędzony wróg nadlatuje z 4 km do asa, który od 75 s jest w strefie; ziarna 201–220, po 180 walk, wygrane : przegrane (obaj):

| Wróg | As po T5 | As po T7 |
|---|---|---|
| symulowany człowiek | 115 : 49 (9) | **131 : 37** (0) |
| trudny | 138 : 12 | **175 : 3** |
| as po T3 | 105 : 75 | **157 : 23** |

- Z człowiekiem poprawiły się wyniki Bf 109 (24 : 24 → 47 : 11); Spitfire (41 : 19 → 37 : 17) i Zero (50 : 6 → 47 : 9) w granicach przypadku.
- W zwykłym zestawie różnicy nie widać (+54,7 i +54,9). Zmiana spełnia więc D1 dzięki nowej sytuacji, a nie dzięki zestawowi z §4.
- Kąty 5°, 10° i 20° dawały podobny zysk na ziarnach 1–6, więc wartość nie jest dostrojona do przypadku.
- **Pomiar:** `npm run taktyka strefa po-t5 as`, ok. 20 s na wariant. Do porównywania następnych zmian służy `po-t5` (`frozenAceT5`).

Testy pilnujące: `zone-watch.test.ts`, `ace-vs-two.test.ts` (sam przeciw dwóm nie był dotąd pilnowany), `ace-review.test.ts`. W `ace-melee.test.ts` samolot z silnikiem o 30 % mocy nie liczy się już jako sprawny: jeden taki
rozbił się o szczyt góry w obronie, raz na 120 walk. Zużyte ziarna: 1–660.

**Zostaje do zamknięcia T7:**
1. Wdrożyć front i backend razem (T2–T7, powtórki, obserwator).
2. Doświadczony gracz rozgrywa po kilka walk z asem na każdym samolocie.
3. Pobrać nagrania i puścić `npm run nagrania as`; poprawki tylko za tym, co pokażą, i zgodnie z D1.

## 6. Ryzyka

1. **Człowiek lata inaczej niż boty.** Także autorzy AML uznali, że same walki programów nie wystarczą. Rozstrzygnie dopiero gra z różnymi ludźmi: nagrania doświadczonego gracza (T7), a potem wyniki innych.
2. **Długie ucieczki nudzą**, nawet jeśli poprawiają bilans. Pilnuje tego miara czasu i D6.
3. **Balans samolotów między asami się przesunie.** To dozwolone (D7), ale tabela „as : as” ma być w każdym raporcie.
4. **Etap może nie dać nic.** Większa wysokość i boom and zoom już raz nie pomogły.

## 7. Playtest

- Czy as w Spitfirze i Bf 109 wygląda na pilota, który wie, czego chce, zamiast stale odlatywać?
- Czy przeciw dwóm asom da się walczyć?
