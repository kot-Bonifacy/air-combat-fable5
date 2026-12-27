# Bot „as” v2: obrona, atak i walka manewrowa

**Status: A1 ✅, A2 ✅, A3 ✅, A4 ✅ (2026-12-25), plan zamknięty po stronie kodu.** Realizacja w etapach **A1–A4**, jeden etap = jedna sesja od `/clear`.
**Od 2026-12-26 opisany tu as to poziom „trudny”, a „as” jest nowy (§11).** Zmiany dotyczą tylko poziomu „as”. Bez zmiany protokołu (zostaje v11) i bez zmian w kliencie: **deploy samego backendu**.

---

## 1. Cel

As ma walczyć jak dobry pilot: nie dać się zaskoczyć, utrudniać strzał, wychodzić z niedogodnej pozycji i sam umieć trafić przeciwnika,
który się broni. Dziś nie robi żadnej z tych rzeczy, choć kod sugeruje co innego.

**Dwa najważniejsze ustalenia:**

1. **Obrona asa nie działa.** Bot przechodzi w stan `evade` i dalej leci prawie prosto. Z trudnym botem na ogonie ginie w 88 z 90 prób,
   zwykle w 3–4 s. Łatwy bot wypada tak samo.
2. **As trafia tylko cele, które się nie bronią.** Do przeciwnika w zwykłym wirażu, w nożycach albo w beczce ma na Spitfirze 0–1 zestrzeleń na 20 prób.

Obie rzeczy mają konkretne przyczyny i w prototypach dały się w większości naprawić (§3, §4).

## 2. Decyzje

| #  | Temat | Decyzja |
| -- | ----- | ------- |
| D1 | Zaskoczenie | **User:** asa nie da się zaskoczyć z odległości poniżej 800 m. Widzi każdego wroga dookoła, bez martwego pola i bez opóźnienia |
| D2 | Poziomy | **User:** tylko as. Łatwy, normalny i trudny latają dokładnie tak jak dziś, choć mają ten sam błąd uniku |
| D3 | Zakres | **User:** nie tylko obrona, także manewry ataku i ogólne umiejętności |
| D4 | Po obronie | Założenie: gdy as wyjdzie z niedogodnej pozycji, wraca do walki. Ucieka tylko bez amunicji albo ciężko uszkodzony |
| D5 | Uczciwość | Założenie: as dalej steruje przez instruktora, więc obowiązują go te same G, omdlenia i lotki co gracza. Nie dostaje lepszej fizyki |
| D6 | Czołówki | As nie strzela w czołówce i jej unika (ustalone 2026-07-12). **Zmienione 2026-12-26 dla poziomu „as”:** z wyraźną przewagą leci na wroga (§13) |
| D7 | Styl | **User (A4):** szybsze samoloty odchodzą dalej (ok. 2000 m), a zwrotniejsze starają się bardziej kręcić |

## 3. Obrona: co jest źle

### O1. Zryw nie skręca
`steerEvade` (`shared/src/ai/bot.ts`) liczy cel nosa względem samolotu: 70° w bok od nosa, z małą składową w górę.
Instruktor przechyla samolot tak, żeby cel znalazł się nad nosem, i ciągnie dopiero, gdy błąd przechylenia spadnie poniżej 40°
(`bankThresholdDeg` 20, zanik przy dwukrotności). Cel obraca się jednak razem z samolotem, więc błąd stale wynosi ok. 90° i ciągnięcia nie ma.
Gdy napastnik jest dokładnie z tyłu, przy każdym drgnięciu zmienia się też strona zrywu i samolot kołysze się w miejscu.

Napastnik 400 m od asa, stale w niego celuje, prędkość 350 km/h, 5 s:

| Napastnik (kąt od nosa asa) | Stan | Zmiana kierunku lotu: Spitfire / Bf 109 / Zero | Średnie G |
|---|---|---|---|
| 180° (szósta) | evade | 2° / 2° / 1° | 1,0 |
| 160° | evade | 19° / 19° / 19° | 0,5–0,6 |
| 135° | evade | 21° / 22° / 21° | 0,3–0,4 |
| 95–110° | evade | 23–24° / 23–25° / 23–26° | 0,4–0,7 |
| 80° | engage | **128° / 121° / 109°** | 4,4–4,9 |

Ostatni wiersz pokazuje, że samolot umie skręcić: as, który jeszcze nie „ucieka”, tylko atakuje, robi to 5 razy lepiej.

### O2. Zryw idzie w złą stronę
Kod zrywa od napastnika. Poprawny zryw idzie **w jego stronę**: szybko rośnie kąt, pod jakim musi strzelać, i łatwiej o jego przestrzelenie.
W prototypie (napastnik trudny) zryw w stronę napastnika dał 16 trafień w asa w ciągu 10 s, a zryw od niego 27. Różnica w liczbie
strąceń jest mała (4 i 7 na 30), więc za kierunkiem przemawia głównie taktyka i liczba trafień.

### O3. Reakcja na trafienie przeszkadza w obronie
Trafiony as przez 2,2 s ciągnie w górę względem swojej kabiny (`steerHitBreak`), co wypiera zryw. Ponad połowa trafień (1259 z 2237) pada właśnie wtedy.

### O4. Przy małej prędkości as pokazuje ogon
Poniżej 230 km/h bot przechodzi w `extend`: odwraca się tyłem do wroga i odlatuje prosto, lekko w dół. Bf 109 spędza tak ok. połowy walki z Zero.
Po wyłączeniu tego u samego Bf 109 (reszta prototypów włączona u obu stron) wynik z Zero zmienił się z 0 : 27 na **20 : 1**.
Wyłączenie u obu stron dało jednak 5 rozbić o ziemię na 120 walk (z nim: 1), więc nie wystarczy zmienić liczby: potrzebne jest inne odzyskiwanie prędkości.

### O5. As nie widzi wrogów z boku
Skan otoczenia (`findTailThreat`) uznaje za zagrożenie tylko wroga za linią 90°. Kto wchodzi na dziewiątą lub trzecią, gdy as goni kogoś innego,
jest niewidoczny. To sprzeczne z D1.

### O6. Unik czołówki kończy się zderzeniem
W 9 z 40 walk Spitfire–Zero oba samoloty giną w zderzeniu, zawsze przy pierwszym spotkaniu. Oba asy wykonują ten sam unik w górę i wpadają na siebie.
To jedna sytuacja powtórzona w wielu ziarnach, ale psuje każdy pomiar pojedynków, dlatego naprawiamy ją na początku.

## 4. Atak: co jest źle

As startuje 400–700 m za Spitfire'em sterowanym z klawiatury, 40 s, 20 prób na pole. Zestrzelenia:

| Cel | Spitfire dziś → prototyp | Bf 109 dziś → prototyp | Zero dziś → prototyp |
|---|---|---|---|
| leci prosto | 20 → 20 | 20 → 20 | 17 → 17 |
| wiraż (60° przechyłu) | 1 → **18** | 0 → **19** | 1 → 1 |
| nożyce | 0 → **20** | 0 → **7** | 0 → **7** |
| beczka | 1 → **18** | 5 → **14** | 0 → **10** |
| ostry wiraż | 0 → 2 | 0 → 7 | 0 → 0 |
| nurkowanie | 20 (po 38 s) | 20 (po 32 s) | 0 |

Prototyp to jedna zmiana (T1).

- **T1. Nos stale zostaje za celem.** Instruktor ciągnie proporcjonalnie do błędu, więc żeby skręcać, musi mieć błąd. W wirażu nos jest średnio 6–11°
  za punktem wyprzedzenia, a stożek ognia ma 4,5°, więc spust się nie włącza. Gracz robi to odruchowo, prowadząc kursor przed celem. Prototyp: do punktu
  celowania dodać jego prędkość kątową × 0,7 s, z wygaszaniem, gdy nos jest daleko od celu (powyżej ok. 35°).
- **T2. Ostry wiraż.** Oba samoloty krążą naprzeciw siebie, nos 43–58° od celu. **Proste yo-yo (w górę przy dużym zbliżaniu, w dół przy małym)
  nic nie dało.** To jedyny punkt bez sprawdzonego rozwiązania.
- **T3. As nie wie, ile ma amunicji.** Bez nabojów dalej siada na ogonie i naciska spust. Amunicję zna dziś tylko serwer, przy podziale ról lider–skrzydłowy.
- **T4. Cel to zawsze najbliższy wróg**, przeliczany co decyzję i bez pamięci. W większej walce as może przeskakiwać między celami.
- **T5. As nie nurkuje stromiej niż 28°** (`maxDiveDeg`), więc nurkującemu celowi odpuszcza na ponad 1,5 km. Limit pochodzi sprzed prognozy
  wyrwania (`pull-out.ts`), która dziś pilnuje ziemi lepiej.
- **T6. Wszystkie samoloty walczą tak samo.** Bf 109 wdaje się w wiraże z Zero, w których nie ma szans.

## 5. Etapy

Miarą obrony jest **trudny bot jako napastnik**: ten poziom się nie zmienia, więc wyniki kolejnych etapów da się porównywać.
Zachowania sprawdzamy torem lotu i wynikiem walki, nie nazwą stanu. Dotychczasowy test pytał tylko, czy stan to `evade`, i przepuścił O1.

Nowy kod trafia do osobnych modułów w `shared/src/ai/` (`threat.ts`, `defense.ts`, `attack.ts`), bo `bot.ts` ma już 972 linie.
Każde zachowanie dostaje pokrętło w `difficulty.json`, gdzie 0 = wyłączone, i tylko as ma wartość większą od zera.

**Warunki każdego etapu:**
- walki łatwego, normalnego i trudnego przebiegają identycznie jak przed etapem (jednorazowe porównanie ze starym kodem, jak w L6),
- asy nie rozbijają się o ziemię: ziarna 1–20 w testach, 21–80 sprawdzone raz na koniec etapu,
- krok pokoju z 7 asami jest najwyżej o 10 % dłuższy,
- typecheck, testy i lint zielone, „Wynik An” w tym pliku.

### A1. Pomiar i działający zryw (O1, O2, O5, O6)
**Zakres:**
- Sondy do repo (`server/src/ace-probe.ts`): pościg za obrońcą, atak na cel z klawiatury, pełny pojedynek z podziałem na zestrzelenia, zderzenia i ziemię.
  Manewry celu dopisać obok istniejących w `gunnery-probe.ts`.
- `threat.ts`: ocena każdego wroga do 800 m, z każdej strony, także z góry i z dołu. Zagrożenie to ktoś, kto w ciągu ok. 3 s może mieć pozycję do strzału
  (dystans, zbliżanie, kąt jego nosa). Groźniejszy wygrywa z bliższym.
- Zagrożenie z boku (60–120° od nosa): as bierze je na cel i skręca w jego stronę. Z tyłu: zryw.
- Zryw liczony **względem świata**, od poziomego kierunku lotu: ok. 80° w stronę napastnika, w poziomie. Strona wybrana raz i trzymana do końca zrywu;
  dokładnie z tyłu losowana.
- Unik czołówki: wyższy idzie w górę, niższy w dół (gdy ma zapas do ziemi), oba w swoje prawo.

**Kryteria:**
- napastnik 95–180° od nosa: zmiana kierunku lotu po 5 s co najmniej 90° i średnio co najmniej 3 G, na trzech samolotach (dziś 1–26° i do 1 G),
- decyzja o obronie najwyżej 0,2 s po wejściu wroga w 800 m z każdego kierunku; co najmniej 3 G w ciągu 1,5 s (Zero: do 350 km/h),
- trudny 350–600 m za ogonem, 60 s: as ginie najwyżej 6 razy na 30 na każdym samolocie (dziś 28–30),
- zero zderzeń przy pierwszym spotkaniu w 40 walkach Spitfire–Zero (dziś 9).

#### Wynik A1 (2026-12-25)

1186 testów zielonych, bez zmiany protokołu (v11), deploy samego backendu. **Najlepiej wdrożyć razem z A2 i A3** (niżej: remisy).

| Kryterium | Przed | Po |
|---|---|---|
| Zwrot w 5 s, napastnik 95–180° od nosa | 1–26° | Spitfire 123–126°, Bf 109 111–112°, Zero 134–140° |
| Średnie przeciążenie w tym czasie | do 1 G | 4,3 / 3,6–3,7 / 4,9 G |
| Decyzja po wejściu wroga w 800 m (bok, tył, góra, dół) | boku nie widział | najwyżej 0,2 s |
| 3 G od wejścia wroga w zasięg | – | najwyżej 1,3 s (Zero do 350 km/h: 1,1 s; przy 400 km/h 1,4 s) |
| Trudny (Spitfire) za ogonem, as ginie na 30 prób | 30 / 30 / 30 | **1 / 1 / 3** |
| Zderzenia przy pierwszym spotkaniu, Spitfire–Zero, 40 walk | 9 | **0** |
| Rozbicia asów o ziemię, ziarna 1–80, trzy pary (480 walk) | – | 0 (zderzeń 2, żadne przy pierwszym spotkaniu) |
| Krok pokoju z 7 asami | 25,8 µs | 25,6 µs |
| Łatwy, normalny, trudny | – | tory lotu identyczne co do bitu (96 walk, 2–6 botów, FFA i drużynowo) |

**Kryterium pościgu zależy od samolotu napastnika**, a plan go nie podawał. Test w repo używa Spitfire'a. Z działkami jest trudniej:

| As (ginie na 30, przed: 29–30) | napastnik Bf 109 | napastnik Zero |
|---|---|---|
| Spitfire | 4 | 6 |
| Bf 109 | 4 | 6 |
| Zero | **10** | **13** |

Wszystkie straty Zero w tej próbie przypadają na 1,6–2,7 s od startu, czyli na pierwszą serię: napastnik ma cel w celowniku od pierwszej chwili,
a Zero jest najkruchsze. Kto ją przeżyje, tego trudny już nie trafia. Zmiana kąta zrywu (60–90°) ani wyłączenie reakcji na trafienie nic tu nie dają.

**Co zrobiono:**
- `threat.ts`: ocena każdego wroga do 800 m (`awarenessRangeM`). Zagraża ten, kto obróci na asa nos w ok. 3 s. Bok i przód: skręt na niego; tył oraz wróg wyraźnie
  niżej: zryw. Trwające zagrożenie kończy się później, niż się zaczyna, więc as nie przeskakuje między napastnikami.
- `defense.ts`: zryw 80° od poziomego kierunku lotu (`breakTurnDeg`), w stronę napastnika, strona trzymana do końca. Unik czołówki: wyższy w górę, niższy w dół.
- Usunięte: `checkSixRangeM` (zastąpiony) i `evadeVariety01` (losowe zwody i „nożyce” należały do uniku, który nie skręcał; prawdziwy rewers robi A2).
- Sondy: `ace-probe.ts` (pościg), a podział wyników pojedynku i nowe manewry celu dopisane do istniejących `duel-probe.ts` i `gunnery-probe.ts`.

**Odstępstwo od planu:** unik czołówki zaczyna się od 1000 m, nie 800 (`headOnAvoidRangeM`). Z 800 m Zero idące niżej mijało lecącego prosto
przeciwnika o 8–13 m, bo przy tej prędkości długo się obraca. Teraz najmniej 39 m.

**Remisy, zgodnie z ryzykiem 3:** as się broni, ale jeszcze nie umie trafić broniącego się. Bez rozstrzygnięcia w 200 s (ziarna 1–80, 160 walk na parę):
Spitfire–Bf 109 154, Bf 109–Zero 109, Spitfire–Zero 77. W walkach sześciu asów ginie 17 samolotów na 120 zamiast 62 (FFA) i 2 zamiast 54 (drużynowo).

**Punkt wyjścia dla A3.** Cele z sondy w repo latają trochę inaczej niż w pomiarach z §4, więc porównywać z tą tabelą (zestrzelenia na 20, as po A1 = przed A1):

| Cel | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| prosto | 20 | 20 | 20 |
| wiraż | 6 | 17 | 2 |
| nożyce | 0 | 1 | 0 |
| beczka | 3 | 3 | 3 |
| ostry wiraż | 2 | 6 | 2 |
| nurkowanie | 11 | 14 | 1 |

Nie sprawdzono w przeglądarce ani z człowiekiem.

### A2. Obrona przed strzałem i wyjście z defensywy (O3, O4)
**Zakres:**
- Gdy napastnik jest bliżej niż 550 m i prawie ma asa na celowniku: co 0,8–1,6 s inna płaszczyzna zrywu (w górę, w dół, w poziomie), losowo.
- Trafienie od znanego napastnika zmienia płaszczyznę zrywu od razu. Dotychczasowe ciągnięcie w górę zostaje tylko dla ostrzału spoza 800 m i z ziemi.
- Rewers, gdy napastnik przestrzeli tor asa. Dzisiejsze „nożyce” odwracają stronę po samej odległości i prędkości zbliżania, więc bywają za wcześnie.
- Zamiast `extend` przy wrogu w pobliżu: odzyskiwanie prędkości w łagodnym zakręcie z nosem lekko w dół, bez pokazywania ogona. Nisko nad ziemią bez zniżania.
- Zapas G: as nie wie, kiedy zaraz straci przytomność (`GLoadMachine`). Najpierw zmierzyć, jak często to się zdarza w zrywie. Jeśli często, przekazać mu rezerwę.
- Kontratak: gdy napastnik traci pozycję, as przechodzi od razu do ataku.

**Kryteria:**
- trudny za ogonem: as ginie najwyżej 3 razy na 30 na każdym samolocie,
- w co najmniej połowie tych prób as w ciągu 60 s sam wychodzi na ogon napastnika (do 500 m, nos do 30° od celu),
- najwyżej 5 % czasu tyłem do wroga bliższego niż 1000 m przy małej prędkości,
- zero rozbić o ziemię mimo zmiany O4 (prototyp: 5 na 120).

#### Wynik A2 (2026-12-25)

1206 testów zielonych, bez zmiany protokołu (v11), deploy samego backendu. **Najlepiej wdrożyć razem z A3** (niżej: remisy).

| Kryterium | Po A1 | Po A2 |
|---|---|---|
| Trudny za ogonem, as ginie najwyżej 3 razy na 30 | 1–13 | **0–3**, każdy samolot przeciw każdemu; na nowych ziarnach 31–60: 0–1 |
| As sam wychodzi na ogon (napastnik Spitfire, ≥ 15 na 30) | Spitfire 1, Bf 109 29, Zero 0 | **18 / 23 / 26** |
| Tyłem do wroga przy małej prędkości, pojedynki, ≤ 5 % | do 5,3 % | do 4,9 % (Bf 109 ze Spitfire'em; na samych ziarnach 21–80 5,1 %) |
| Rozbicia o ziemię, ziarna 1–80, 480 walk | 0 | 0 sprawnych; 2 upadki Bf 109 z przestrzelonym silnikiem |
| Krok pokoju z 7 asami | 16,2 µs | 16,9 µs |
| Łatwy, normalny, trudny | – | tory lotu identyczne co do bitu (96 walk) |

Straty / wyjścia na ogon w pełnym zestawie par, ziarna 1–30:

| As | napastnik Spitfire | napastnik Bf 109 | napastnik Zero |
|---|---|---|---|
| Spitfire | 0 / 18 | 1 / 27 | 1 / **6** |
| Bf 109 | 0 / 23 | 0 / **0** | 0 / **11** |
| Zero | 1 / 26 | 3 / 27 | 3 / 24 |

Pogrubione pary nie mają połowy wyjść. Plan nie podawał samolotu napastnika, a test w repo wymaga tego, jak w A1, dla Spitfire'a.

**Co zrobiono** (`BreakTurn` w `defense.ts`):
- **Zryw trzyma prędkość zakrętu.** Po A1 był spiralą w dół: 60–100 m/s zniżania i ponad 600 km/h, więc Zero traciło przewagę w zakręcie. Teraz as wymienia wysokość
  na prędkość i odwrotnie, a poniżej 900 m nad terenem coraz słabiej (od 300 m wcale).
- **Początek zrywu to ciągnięcie w górę**, które w 1,5 s przechodzi w zakręt. Zanim samolot się przechyli, zakrętu jeszcze nie ma i wtedy padała cała pierwsza seria.
  To ta zmiana dała większość spadku strat (na ziarnach 31–60 z 52 do 2 na 270) i obala wniosek z A1, że pierwszej serii nie da się uniknąć.
- **Wróg z boku:** as dokręca tym samym zakrętem, aż będzie miał go 57° od nosa. Wcześniej ciągnął prosto na niego, przez plecy w dół, i tracił zdobyty kąt.
- **Płaszczyzna** zmienia się co 0,8–1,6 s, gdy napastnik ma nos na punkcie wyprzedzenia, oraz od razu po trafieniu (`jinkRangeM`). Dawne ciągnięcie w górę zostało na ostrzał znikąd.
- **Rewers** po przestrzeleniu (`reverseRangeM`), **odzyskiwanie prędkości** w zakręcie na wroga (`regainTurnDeg`), kontratak zaraz po obronie. Ciężko uszkodzony dalej ucieka.

**Odstępstwa od planu:**
- Płaszczyzny są dwie: z trzymaniem prędkości i niższa. Wariant w górę zabierał prędkość i zwiększał straty.
- Rezerwy G as nie dostaje. W zrywie spada poniżej 0,3 najwyżej przez 0,5 % czasu, a model i tak tylko obniża wtedy sufit przeciążenia.

**Co warto wiedzieć:**
- **Zmiany płaszczyzny i rewers nie dały mierzalnej różnicy** w starciach botów. Zostały, bo człowiek łatwiej trafia cel, który skręca jednostajnie. Rozstrzygnie playtest.
- **Lepszy napastnik nadal trafia.** Przeciw trudnemu z prowadzeniem nosa (prototyp T1, 0,7 s) as ginie 74–76 razy na 270; na kodzie A1 było to 46 (ziarna 1–30) i 74 (31–60).
  Najsłabiej wypada Zero ze Spitfire'em na ogonie. Do sprawdzenia po A3, bo wtedy tak będzie atakował sam as.

**Remisy, zgodnie z ryzykiem 3, jeszcze częstsze:** bez rozstrzygnięcia w 200 s (160 walk na parę) Spitfire–Bf 109 126, Bf 109–Zero 151, Spitfire–Zero 160.
W walkach sześciu asów ginie 20 samolotów na 120 (FFA) i 11 (drużynowo).

**Punkt wyjścia dla A3** (zestrzelenia na 20). Beczka i nożyce poprawiły się przy okazji, ostry wiraż pogorszył:

| Cel | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| prosto | 20 | 20 | 20 |
| wiraż | 5 | 17 | 2 |
| nożyce | 1 | 8 | 5 |
| beczka | 14 | 12 | 9 |
| ostry wiraż | 0 | 2 | 0 |
| nurkowanie | 11 | 14 | 1 |

Nie sprawdzono w przeglądarce ani z człowiekiem.

### A3. Atak na cel, który się broni (T1–T5)
**Zakres:**
- Prowadzenie nosa przed celem (T1) **w kodzie bota, nie w instruktorze**: instruktor jest wspólny z graczem i innymi poziomami. Punkt startowy 0,7 s;
  Zero prawdopodobnie potrzebuje więcej (przy 1,0 s nożyce 16/20 zamiast 7/20).
- Osobno sprawdzić, czemu Zero nie trafia w zwykłym wirażu nawet z T1 (1–2 na 20).
- Ostry wiraż (T2), limit pracy: połowa sesji. Do sprawdzenia: gaz trzymający prędkość najciaśniejszego zakrętu, pościg za punktem za ogonem celu,
  yo-yo podzielone na fazy. Jeśli nic nie zadziała, as po ok. 15 s krążenia przerywa i odchodzi po prędkość.
- Strome nurkowanie za celem, ograniczone prognozą wyrwania i Vne (T5).
- Amunicja przekazana botowi (T3): bez nabojów nie atakuje, broni się i trzyma strefę. Skrzydłowy przejmuje cel tak jak dziś.
- Wybór celu (T4): dystans, kąt, zagrożenie i uszkodzenia, z trzymaniem celu ok. 2 s.

**Kryteria** (Spitfire jako cel, 40 s, 20 prób):

| Cel | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| wiraż | ≥ 15 | ≥ 15 | ≥ 8 |
| nożyce | ≥ 15 | ≥ 10 | ≥ 10 |
| beczka | ≥ 15 | ≥ 12 | ≥ 10 |
| ostry wiraż, w 60 s | ≥ 8 albo świadome przerwanie walki | jak obok | jak obok |
| nurkowanie, mediana | ≤ 20 s | ≤ 20 s | przerywa pościg |

Trafienia w cel lecący prosto nie spadają o więcej niż 10 %. Kryteria A1 i A2 nadal spełnione.

#### Wynik A3 (2026-12-25)

1238 testów zielonych, bez zmiany protokołu (v11), **deploy samego backendu, razem z A1 i A2**.

Zestrzelenia na 20 prób (Spitfire jako cel, 40 s, ostry wiraż 60 s), po A2 → po A3. W nawiasie kryterium:

| Cel | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| prosto | 20 → 20 | 20 → 20 | 20 → 20 |
| wiraż | 5 → **20** (15) | 17 → **20** (15) | 2 → **20** (8) |
| nożyce | 1 → **20** (15) | 8 → **20** (10) | 5 → **20** (10) |
| beczka | 14 → **20** (15) | 12 → **19** (12) | 9 → **19** (10) |
| ostry wiraż | 0 → **19** (8) | 2 → **19** (8) | 0 → **17** (8) |
| nurkowanie | 11 → 19, mediana **7 s** (20 s) | 14 → 15, mediana **6 s** (20 s) | 1 → 13 |

Na ziarnach 21–40 wynik był taki sam z dokładnością do 4 prób.

| Pozostałe warunki | Wynik |
|---|---|
| Trudny za ogonem (A2, najwyżej 3 na 30) | 0–3 w każdej parze; ze Spitfire'em na ogonie as sam wychodzi na ogon w 18 / 24 / 26 próbach |
| Rozbicia sprawnych asów, pojedynki, ziarna 1–80 | 0 na 480 walk (2 upadki z przestrzelonym silnikiem) |
| Zderzenia przy pierwszym spotkaniu | 0 na 480 |
| Tyłem do wroga przy małej prędkości, ≤ 5 % | najwyżej 3,1 % (po A2 4,9 %) |
| Krok pokoju z 7 asami | 16,0 µs, było 15,2 µs (+5 %) |
| Łatwy, normalny, trudny | tory lotu identyczne co do bitu (96 walk) |

**Najważniejsze odkrycie: serwer źle rozliczał trafienia botów.** Kompensacja opóźnień cofa cel do chwili, którą strzelec widział na ekranie, i liczy ją z potwierdzeń
ticków. Bot ich nie wysyła, więc dostawał największe cofnięcie: pocisk trafiał tam, gdzie cel był 250 ms wcześniej, czyli ok. 27 m za nim. Dlatego żaden bot
nie trafiał skręcających celów, choć celował dobrze. As jest już rozliczany z bieżącej pozycji (`presentTimeHits`).
**Pozostałe poziomy mają ten błąd nadal** (D2). Po naprawieniu byłyby wyraźnie groźniejsze. **Decyzja usera (2026-12-25): nie naprawiać.**

**Co jeszcze zrobiono** (`attack.ts`):
- **Wyprzedzenie** liczone dla działka zamiast kaemów, z oporem pocisku i zakrętem celu. To odpowiedź na pytanie, czemu Zero nie trafiało w zwykłym wirażu:
  jego 20 mm leci wolniej niż kaemy, pod które as celował.
- **Nos przed celem** o 0,7 s ruchu punktu celowania (`noseLeadS`), tyle samo dla każdego samolotu, a do tego powolne dociąganie ostatnich stopni.
  Bez niego w nurkowaniu nos wisiał 1–2° nad celem: 432 strzały i zero trafień.
- **Ostry wiraż (T2)** rozwiązały te same zmiany. Yo-yo ani przerywanie walki po 15 s nie były potrzebne.
- **Nurkowanie** do 60° (`attackDiveDeg`), ale tylko za celem i coraz płycej od 87 % Vne. Bez pierwszego warunku asy zderzały się przy spotkaniu.
- **Dochodzenie do ogona** (`chaseRangeM`): as wyrównuje prędkość 120 m za celem, a poniżej 60 m przechodzi za jego ogonem. Celny as bez tego taranował przeciwnika
  (21 zderzeń na 160 walk). W większej walce gaz schodzi dopiero poniżej 120 m, zgodnie z wcześniejszą decyzją usera.
- **Amunicja** (`knowsAmmo`): bez nabojów as nie atakuje, broni się i leci do strefy.
- **Wybór celu** (`targetHoldS`): odległość, kąt, uszkodzenia i to, czy wróg w niego celuje; trzyma go co najmniej 2 s. Role lider–skrzydłowy liczą się z tego samego wyboru.
- **Zbocza** (`slopeEscape`, spoza planu): nisko nad stokiem as skręca tam, gdzie teren opada. Wcześniej tylko zadzierał nos i wytracał prędkość.

**Zmiana miary:** ciężko uszkodzony as ucieka celowo (D4), więc jego czas nie wchodzi już do „pokazywania ogona”. Po poprawce zboczy limit jest spełniony z zapasem.

**Co warto wiedzieć:**
- **As jest teraz naprawdę groźny.** Cel w zwykłym wirażu ginie zwykle po 5–7 s. Jeśli to za dużo dla człowieka, podnieść `aimErrorDeg` albo `reactionTimeS`.
- **As za ogonem asa** (30 prób) strąca go 6–21 razy ze Spitfire'a i Bf 109 i 3–11 razy z Zero. Obrona z A2 nie zatrzymuje więc tak dobrego strzelca, ale walki się rozstrzygają.
- **Remisów jest mniej,** na 160 walk: Spitfire–Bf 109 126 → 87, Bf 109–Zero 151 → 77, Spitfire–Zero 160 → 44. Balans jest za to jednostronny: Zero nie przegrało żadnej
  z rozstrzygniętych walk (83 : 0 i 116 : 0), a Spitfire wygrywa z Bf 109 60 : 11. To zadanie A4.
- W walkach sześciu asów ginie 100 samolotów na 240 (FFA) i 83 (drużynowo); po A2 43 i 18.
- **W tych walkach asy nadal czasem rozbijają się o górę:** 6 na 240, zawsze Bf 109, prawie zawsze z uszkodzonym silnikiem (po A2: 3 na 240). Testy pojedynków tego nie widzą. Do A4.

Nie sprawdzono w przeglądarce ani z człowiekiem.

### A4. Styl walki, balans i domknięcie (T6)
**Zakres:**
- Styl w JSON samolotu (jedna liczba: jak chętnie wchodzi w walkę kołową). Decyduje różnica między asem a celem, więc Bf 109 inaczej walczy z Zero
  niż ze Spitfire'em. Serwer przekazuje botowi typ celu.
- Samolot gorszy w zakręcie: atak z prędkością, przejście obok, odejście w górę lub na dystans, nawrót. Lepszy w zakręcie: wciąganie w wiraż.
- Sprawdzić skrzydłowych w trybie drużynowym: czy nowa obrona nie wyciąga lidera z walki i czy ktoś broni także skrzydłowego (dziś chroniony jest tylko lider).
- Balans na 40 walkach każdej pary, raport przed/po.
- Rozbicia Bf 109 o górę w walkach sześciu asów (6 na 240 po A3). Jedna znana droga: w patrolu as wspina się do punktu nad strefą pod kątem ok. 40°
  i traci prędkość. Samo ograniczenie wznoszenia przy omijaniu ziemi pogorszyło wynik (13 na 240).

**Kryteria:**
- najwyżej 10 z 40 walk bez rozstrzygnięcia w 200 s (dziś 8–20) i najwyżej 2 zderzenia,
- słabsza strona każdej pary wygrywa co najmniej 8 z 40. Jeśli się nie da bez psucia zachowania, decyduje user.

#### Wynik A4 (2026-12-25)

1257 testów zielonych, bez zmiany protokołu (v11), **deploy samego backendu, razem z A1–A3**. To był ostatni etap planu.

Pojedynki asów. Wygrane pierwszego : drugiego, w nawiasie walki bez rozstrzygnięcia w 200 s:

| Para | po A3, 40 walk | po A4, 40 walk (kryterium) | po A3, 160 walk | po A4, 160 walk |
|---|---|---|---|---|
| Spitfire : Bf 109 | 15 : 2 (22) | **17 : 13 (10)** | 60 : 11 (87) | 70 : 40 (49) |
| Bf 109 : Zero | 0 : 22 (18) | **8 : 27 (5)** | 0 : 83 (77) | 36 : 104 (19) |
| Spitfire : Zero | 0 : 29 (11) | **8 : 26 (6)** | 0 : 116 (44) | 18 : 120 (22) |

Kryteria (słabsza strona co najmniej 8 na 40, najwyżej 10 bez rozstrzygnięcia, najwyżej 2 zderzenia) są spełnione na ziarnach 1–20 i pilnują ich testy.
**Na większej próbie nie wszystko się mieści:** Spitfire wygrywa z Zero 11 % walk zamiast 20 %, a para Spitfire–Bf 109 ma 31 % remisów zamiast 25 %.
Z losowego ustawienia (80 walk na parę) jest za to prawie równo: 36 : 34, 30 : 22 i 22 : 32. Przewaga Zero bierze się więc głównie z tego, jak asy spotykają się po spawnie.

| Pozostałe warunki | Wynik |
|---|---|
| Rozbicia sprawnych asów | 0 na 480 pojedynków i 0 na 80 walk sześciu asów (po A3 było 5 na 80) |
| Zderzenia | 1 na 480 pojedynków |
| Trudny za ogonem (A2, najwyżej 3 na 30) | 0–3 w każdej parze; ze Spitfire'em na ogonie as sam wychodzi na ogon w 18 / 27 / 21 próbach |
| Atak na cele z A3 | 19–20 na 20, nurkowanie 20 / 15 / 10 (Zero po A3: 13) |
| Straty w walkach sześciu asów, na 240 | FFA 151 (było 100), drużynowo 114 (było 83); Bf 109 ginie już tak często jak inni |
| Koszt jednej decyzji podczas walki | 3,1–3,2 µs, po A3 3,3–3,9 µs |
| Łatwy, normalny, trudny | tory lotu identyczne co do bitu (96 walk) |

**Co zrobiono:**
- **Lot do strefy z prędkością** (`patrolSpeedFrac`). As wspinał się prosto do punktu nad strefą i zaczynał walkę przy ok. 250 km/h. Teraz leci na pełnym gazie i wznosi się tylko
  tak stromo, żeby trzymać prędkość. To samo usunęło rozbicia Bf 109 o górę.
- **Dociąganie nosa** (`pullGain`). W kole as wisiał 20–40° za celem przy 3 G, choć skrzydło dawało 4,5. To główna przyczyna dawnych remisów.
- **Styl** (`turnFighting` w JSON samolotu: Zero 1, Spitfire 0,4, Bf 109 0; moduł `style.ts`). **Pomysł usera:** szybszy po minięciu odchodzi na ok. 1850 m i dopiero stamtąd wraca, a zwrotniejszy
  nie przerywa koła. 2000 m to granica, za którą as nie widzi wroga. Bf 109 i Spitfire walczą tak z Zero (1–2 odejścia na walkę), między sobą prawie nigdy, bo są podobnie szybkie.
- Odejście kończy się wcześniej, gdy wróg ma asa na celowniku bliżej niż 600 m albo gdy po 12 s dystans nie rośnie.
- **Progi małej prędkości** liczone z prędkości zakrętu samolotu, a nie wspólne w km/h; z bliska szerszy stożek ognia; unik zderzenia w ciasnym kole.
- **Skrzydłowi.** Obrona nie wyciąga lidera z walki (ok. 8 % czasu w zrywie, jak przed A4). Dotąd osłaniany był tylko lider. Teraz as, który sam nie ma pozycji do strzału, atakuje wroga na ogonie
  każdego sojusznika do 1000 m, także człowieka (`coverRangeM`). Między drużynami asów nie dało to mierzalnej różnicy (straty 232 : 227, wygrane 50 : 46).

**Co warto wiedzieć:**
- **Spitfire i Bf 109 ścigane przez Zero** rzadziej wychodzą mu na ogon (18 i 21 na 60, po A3 24 i 39), bo wolą odejść. Giną 1 i 0 razy na 60.
- **Drobne zmiany parametrów przesuwają wynik o 3–4 próby na 30–40.** Oceniać na 160 walkach, nie na 40.

Nie sprawdzono w przeglądarce ani z człowiekiem.

## 6. Dokąd to prowadzi

Wszystkie prototypy naraz (zryw, zmiany płaszczyzny, prowadzenie nosa, bez ucieczki przy małej prędkości):

| Trudny za ogonem asa, 60 s | As ginie, dziś → prototyp | Napastnik ginie, dziś → prototyp |
|---|---|---|
| Spitfire | 30/30 → **1/30** | 0 → 5 |
| Bf 109 | 28/30 → **2/30** | 0 → 4 |
| Zero | 30/30 → **2/30** | 0 → 0 |

| As kontra as, 40 walk | Dziś | Prototyp |
|---|---|---|
| Spitfire : Bf 109 | 10 : 9, bez rozstrzygnięcia 20 | 3 : 20, bez rozstrzygnięcia 15 |
| Spitfire : Zero | 2 : 21, zderzenia 9 | 0 : 24, zderzenia 10 |
| Bf 109 : Zero | 2 : 23, bez rozstrzygnięcia 15 | 1 : 14, bez rozstrzygnięcia 18, zderzenia 7 |

Pojedynczy samolot wyraźnie zyskuje, ale balans między typami i długie remisy same się nie naprawią. Stąd A2 (odzyskiwanie prędkości) i A4.

## 7. Czego nie zmieniamy

- Łatwy, normalny i trudny (D2), choć mają O1. Gdyby po playteście trudny wydawał się za słaby, wystarczy dać mu pokrętło zrywu.
- Instruktor, fizyka i parametry lotu samolotów.
- WEP asa bez ograniczeń i brak uszkodzeń od przegrzania.
- Zasada, że as leci do strefy, gdy najbliższy wróg jest dalej niż 1000 m.

## 8. Ryzyka

1. **As może być za trudny dla człowieka.** Po A3 trafia także cele w wirażu. Najprostsze złagodzenie to `aimErrorDeg` i `reactionTimeS`; obrona zostaje bez zmian.
   Po A1 i A3 potrzebny playtest usera.
2. **Pomiary to bot przeciw botowi albo skryptowi.** Człowiek lata inaczej, więc kryteria nie zastąpią gry.
3. **Remisy.** Dobra obrona bez dobrego ataku wydłuża walki: z samym zrywem Spitfire–Bf 109 nie rozstrzyga się 40 razy na 40.
   Dlatego A1–A3 najlepiej wdrożyć razem.
4. **Pojedynki słabo zależą od ziarna.** Wynik 23 : 2 bywa jedną powtórzoną sytuacją. Wnioski o balansie opierać też na starciach z losowym ustawieniem.
5. **Wybór celu istnieje w dwóch miejscach:** `selectNearestTarget` u bota i `nearestEnemyOf` w `game-room.ts` (role lider–skrzydłowy).
   Zmiana w A3 musi objąć oba, inaczej role rozjadą się z celami.
6. **Decyzje 10 razy na sekundę.** Jeśli śledzenie ostrych manewrów utknie, sprawdzić częstsze decyzje tylko dla asa i ich koszt.

## 9. Playtest

- **Po A1:** czy as reaguje, gdy wchodzisz mu na ogon, i czy wygląda to jak zryw, a nie jak szarpanie?
- **Po A2:** czy musisz się napracować, żeby go trafić, i czy po obronie wraca do walki?
- **Po A3:** czy zwykły skręt już nie wystarcza, żeby mu uciec, i czy da się go w ogóle pokonać?
- **Po A4:** czy Bf 109 i Zero walczą wyraźnie inaczej?

## 10. Jak mierzono

Skrypty poza repo, na kodzie z `feat/menu-v2` (`2b497f1`), krok 1/60 s, decyzje bota co 6 ticków. Prototypy podmieniały metody `Bot` w pamięci, kod gry pozostał bez zmian.

- **O1:** sam `Bot` i `pilotStep`, napastnik trzyma stały kąt i 400 m, 10 ziaren na pole.
- **Pościg:** pełny `GameRoom`, wysokość 3000 m, start po wygaśnięciu ochrony po spawnie, obrońca 414 km/h, napastnik 450 km/h, start 350–600 m z tyłu
  z odchyłką do 10°, 30 ziaren, limit 60 s.
- **Atak:** pełny `GameRoom`, cel steruje klawiaturą, więc jego tor nie zależy od instruktora ani od AI. Wiraż: 60° przechyłu z utrzymaniem wysokości;
  ostry wiraż: ok. 75° i 55 % steru; nożyce: ±72° co 2,5 s; nurkowanie: ok. 48° do 1300 m.
- **Pojedynki:** od spawnu, ziarna 1–20 w obu ustawieniach miejsc, limit 200 s.

Nie sprawdzono w przeglądarce ani z człowiekiem. Dokładne wartości poda dopiero implementacja.

## 11. Zmiana poziomów: dawny as to „trudny”, nowy as atakuje z 2000 m (2026-12-26)

**Decyzja usera.** „Trudny” dostał bez zmian wszystkie ustawienia asa z A1–A4, a dawny „trudny” zniknął z gry. Wszystko, co wyżej napisano o asie,
dotyczy teraz obu poziomów, a „trudny” w tabelach to poziom dawny. Nowy „as” różni się od „trudnego” dwiema rzeczami:

- **Atakuje z 2000 m** (`detectRangeM`), a nie dopiero poniżej 1000 m. Dalej niż 2000 m nie widzi żaden bot (`SPOT_RANGE_M`). Trudny nadal leci do strefy, gdy wróg
  jest dalej niż 1000 m.
- **Waha się 2 s** (`noticeDelayS`, moduł `sighting.ts`): tyle po pojawieniu się wroga leci dalej, jakby go nie widział. Każdy wróg liczy się osobno, więc nowy nie przerywa
  trwającej walki. Bliżej niż 800 m as reaguje od razu (D1). Zawahanie wraca, gdy nie widział wroga ponad 10 s.

| As : trudny, ziarna 1–80 w obu ustawieniach | Wynik |
|---|---|
| 3 na 3, stracone samoloty (na 480) | 183 : 290 |
| 3 na 3, walki z mniejszymi stratami (na 160) | 95 : 40 |
| Pojedynek, ten sam samolot (na 160) | Spitfire 33 : 36, Bf 109 31 : 33, Zero 67 : 67 |

**As jest więc groźniejszy w grupie, a w pojedynku taki sam jak trudny**: poniżej 1000 m oba walczą identycznie. Gdyby miał być trudniejszy także sam na sam, trzeba by
zmienić coś w samej walce, np. `aimErrorDeg` albo `reactionTimeS`.

**Balans samolotów u asa jest trochę bardziej jednostronny.** Zestrzelenia na 160 pojedynków, trudny → as: Spitfire–Bf 109 70 : 40 → 62 : 38 (remisów 49 → 60),
Bf 109–Zero 36 : 104 → 20 : 120, Spitfire–Zero 18 : 120 → 12 : 115. Testy pilnują balansu tylko na „trudnym”, a rozbić i zderzeń na obu poziomach.

Tory lotu sprawdzone na 32 walkach na poziom: nowy trudny = dawny as co do bitu, łatwy i normalny bez zmian. Dawny „trudny” został w testach jako napastnik
odniesienia (`server/old-hard-level.ts`). 1426 testów zielonych, bez zmiany protokołu (v12), zmienił się tylko backend. Nie sprawdzono w przeglądarce ani z człowiekiem.

## 12. As: przewaga przed walką, przewidywanie toru, boom and zoom (2026-12-26)

**Życzenie usera.** As ma przed wejściem w zasięg walki (800 m) zdobywać przewagę wysokości i prędkości, przewidywać tor przeciwnika, żeby dobrze podejść, i odchodzić z walki
(boom and zoom), gdy ma dużą przewagę prędkości. Wszystko tylko dla asa: łatwy, normalny i trudny latają bez zmian co do bitu.

| As : trudny, ziarna 1–80 w obu ustawieniach | As z §11 | Nowy as |
|---|---|---|
| 3 na 3, stracone samoloty (na 480) | 183 : 290 | **113 : 338** |
| 3 na 3, walki z mniejszymi stratami (na 160) | 95 : 40 | **126 : 18** |
| Pojedynek, ten sam samolot, stracone (480 walk) | 139 : 132 | **87 : 203** |
| Pojedynek, różne samoloty (960 walk) | 405 : 389 | **299 : 426** |
| Losowe ustawienie zamiast spawnu: 3 na 3 / ten sam samolot / różne | 206 : 318 / 126 : 236 / 309 : 510 | 193 : 330 / 89 : 281 / 303 : 545 |

**Co zrobiono:**
- **Podejście z przewidywaniem toru** (`ai/approach.ts`, `approachMaxS`). Między 2000 a 800 m as mierzy kurs, tempo skrętu i wznoszenie wroga, liczy, gdzie ten będzie w chwili dolotu, i leci 600 m
  za jego przyszły ogon, zamieniając zapas wysokości na prędkość. Kończy, gdy jest już za wrogiem, gdy wróg sam atakuje albo gdy sojusznik już walczy.
- **Wyższy dolot do strefy** (`patrolAboveM` 300 m, `patrolSpeedFrac` 1,4 → 1,38).
- **Boom and zoom** (`zoomSpeedEdgeMs` 45 m/s, `zoomRangeM`). Szybszy o ponad 160 km/h as po minięciu odchodzi stromo w górę na 1200 m i podchodzi od nowa, niezależnie od typu samolotu.
- **Płytszy unik czołówki** (`headOnAvoidRangeM` 1000 → 1200 m, `headOnMissM` 280 → 100 m). As zaczyna wcześniej, ale mniej odwraca nos, więc po minięciu szybciej wraca na wroga. Dalej w czołówce
  nie strzela (D6). Minięcie wroga lecącego prosto na niego: 45–68 m do 500 km/h i co najmniej 35 m przy 576 km/h (było 54–142 i 38 m).

**Skąd bierze się poprawa** (30 ziaren, wszystkie rodzaje walk razem, straty as : trudny; różnice poniżej ok. 30 to szum):

| Wariant | Straty |
|---|---|
| Nowy as | 402 : 811 |
| bez boom and zoom | 417 : 797 |
| bez podejścia i wyższego dolotu | 407 : 809 |
| z dawnym unikiem czołówki | 480 : 720 |

**Prawie cały zysk daje unik czołówki.** Boom and zoom pomaga wyraźnie dopiero wtedy, gdy as ma już dużą przewagę (starcia z zadaną przewagą: 720 : 394 bez niego, 813 : 356 z nim, na 1400; mierzone na prototypie), a przewaga
przed walką jest dla wyniku obojętna i **mała**: przy 800 m średnio +18 m i +7 km/h w pojedynkach ze spawnu.

**Dlaczego nie większa przewaga wysokości.** Próby z 300–470 m przewagi pogarszały wynik (3 na 3 do 115 : 87): as z góry nurkował czołowo pod wroga, który zadzierał nos i strzelał, i tracił całą wysokość
w jednym minięciu. Nie pomogły: czekanie nad wrogiem, spirala w górę, wyrównanie lotu nad wrogiem, pilnowanie prędkości ataku ani krążenie poza strefą do nabrania wysokości (trwa ponad minutę, a trudny
w tym czasie przejmuje strefę). Jeszcze lepsze liczby dawał szybki lot nisko, ale to wykorzystuje tę samą słabość trudnego bota, a nie przewagę, więc odrzucone.

**Co jeszcze warto wiedzieć:**
- Unik czołówki dopiero od 500 m dawał jeszcze lepszy wynik, ale mijał lecącego prosto wroga o 4–13 m, więc odpadł.
- Spitfire asa z Zero nadal przegrywa: w walkach dwóch asów 4 : 129 na 160 (było 12 : 115). Pozostałe pary bez zmian.
- Na 480 pojedynków dwóch asów (ziarna 1–80) dwa zderzenia i jedno rozbicie sprawnego samolotu; walki sześciu asów bez rozbić.

Sonda: `server/level-probe.ts` (dowolne dwa poziomy przeciw sobie, ze spawnu albo z losowego ustawienia, z przewagą przy wejściu w 800 m). 1437 testów zielonych, bez zmiany protokołu (v12), zmienił się
tylko backend. Nie sprawdzono w przeglądarce ani z człowiekiem.

## 13. As: ocena przewagi samolotu i czołówki (2026-12-26)

**Nieaktualne od 2026-12-27:** as strzela w czołówce w każdej parze samolotów i schodzi 1 s przed zderzeniem (`bot-as-v3.md`, „Wynik T2”).

**Życzenie usera.** As ma oceniać mocne i słabe strony swojego samolotu względem samolotu wroga, a mając większą siłę ognia, nie schodzić z czołówki.

**Co zrobiono** (`ai/matchup.ts`, tylko poziom „as”):
- `headOnEdge`: ile razy dłużej as przeżyje pod ogniem wroga niż wróg pod ogniem asa. Liczy siłę ognia i wytrzymałość z JSON samolotów oraz bieżącą amunicję i uszkodzenia asa.
  O stanie wroga as nic nie zakłada.
- Od przewagi 2,6 (`headOnAttackEdge`) as celuje w nadlatującego wroga zamiast zachodzić go od tyłu, strzela ciągłym ogniem od 900 m (`headOnFireRangeM`) i odbija 1,5 s przed zderzeniem
  (`headOnBreakS`). Bez nabojów do działek albo uszkodzony znów unika czołówki.

| Przewaga asa nad wrogiem | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Spitfire | 1,00 | 0,33 | 0,45 |
| Bf 109 | **2,99** | 1,00 | 1,34 |
| Zero | 2,24 | 0,75 | 1,00 |

**Decyzje usera:** na czołówkę idzie tylko Bf 109 ze Spitfire'em. Zero ma podobne działka, ale jest kruche: z kimś, kto nie ustąpi, ginęli obaj 40 razy na 40. Przy podobnej sile ognia as dalej unika.
Bliskie minięcie z graczem jest akceptowane: gdy wróg przeżyje i leci prosto, as mija go w odległości co najmniej 15 m między środkami samolotów (zderzenie przy 6 m).

**Sama siła ognia nie wystarcza, liczy się pierwszy strzał.** Bf 109 strzelający do Spitfire'a dopiero od 550 m ginął razem z nim 40 razy na 40, a od 900 m wygrywa 40 na 40.

| Stracone samoloty | Bez czołówek | Z czołówkami |
|---|---|---|
| Czołówka Bf 109 ze Spitfire'em, który nie ustępuje (40) | 3 : 0 | **0 : 40** |
| Bf 109 (as) : Spitfire (trudny), spawn / losowe ustawienie (po 120) | 58 : 26 / 50 : 50 | **17 : 91 / 22 : 89** |
| 3 na 3, as : trudny, spawn / losowe ustawienie (po 80) | 57 : 164 / 97 : 167 | 65 : 173 / 92 : 177 |

**Skutek uboczny:** w pojedynku dwóch asów Spitfire przegrywa z Bf 109 26 : 117 na 160 (na poziomie „trudny” nic się nie zmienia). Zderzeń w tej parze nie było. W 3 na 3 różnica mieści się w szumie.

**Osobny krok, jeszcze niezrobiony:** ucieczka nurkowaniem przed Zerem, któremu przy dużej prędkości sztywnieją lotki.

Łatwy, normalny i trudny latają bez zmian co do bitu (32 walki na poziom). Sonda: `server/head-on-probe.ts`. 1450 testów zielonych, bez zmiany protokołu (v12), zmienił się tylko backend.
Nie sprawdzono w przeglądarce ani z człowiekiem.

## 14. As: czołówka z człowiekiem (2026-12-26)

**Nieaktualne od 2026-12-27:** as nie ustępuje już żadnemu człowiekowi, osobna reguła usunięta (`bot-as-v3.md`, „Wynik T2”).

**Zgłoszenie usera.** Zero asa lecące czołowo na gracza w Zerze nie strzelało: przy równej sile as schodził z drogi od 1200 m, a strzelać wolno mu było od 550 m.

**Decyzja usera:** z graczem as idzie na czołówkę także bez przewagi, bo remis w pojedynku z graczem to dobry wynik. Unika jej tylko wtedy, gdy gracz ma przewagę siły ognia.

**Co zrobiono** (tylko poziom „as”): serwer mówi botowi, którym wrogiem steruje człowiek (`enemyHumans`). Wobec człowieka liczy się sama siła ognia z bieżącą amunicją asa
(`firepowerRatio` w `ai/matchup.ts`), bez wytrzymałości. As ustępuje poniżej 0,9 (`headOnHumanFirepower`), a nie 1, bo Zero ma o 3 % mniejszą siłę ognia niż Bf 109.
Reguła działa w każdym trybie i dotyczy celu, nie liczby samolotów. Bez zmian: ogień od 900 m, odbicie 1,5 s przed zderzeniem, ucieczka po ciężkim uszkodzeniu. Czołówki z botami dalej według §13.

| As kontra człowiek | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Spitfire | czołówka | ustępuje | ustępuje |
| Bf 109 | czołówka | czołówka | czołówka |
| Zero | czołówka | czołówka | czołówka |

As bez nabojów do działek ustępuje samolotom z działkami.

**Pomiar** (`humanHeadOnProbe`, po 40 przelotów na parę; człowiek z symulacji leci prosto na asa i nie ustępuje):

| Pary, w których as idzie na czołówkę | Dawniej | Teraz |
|---|---|---|
| Zero z Zerem: as oddał strzał | 0 na 40 | 40 na 40 |
| Gracz nie strzela (wszystkie 7 par) | ginął tylko Spitfire przed Bf 109 | gracz ginie 40 na 40, as nigdy |
| Gracz strzela od 550 m lub od 900 m (wszystkie 7 par) | poza parą Bf 109 ze Spitfire'em as ginął 0–7 razy, gracz nigdy | giną obaj, poza jednym przelotem, w którym zginął tylko gracz |

Człowiek z sondy celuje bardzo dobrze, więc z prawdziwym graczem as powinien wygrywać częściej. Nie sprawdzono w przeglądarce ani z człowiekiem.

## 15. As: cel nisko nad ziemią (2026-12-26)

**Zgłoszenie usera:** czy pięć asów umie długo gonić jeden samolot bez rozbijania się. Umie (0 rozbić), ale przy okazji wyszło, że as prawie nie strzela do celu niżej niż ok. 200 m nad terenem:
zwykłe unikanie ziemi zadzierało mu nos i blokowało spust, gdy był niżej niż 400 m.

**Co zrobiono** (tylko poziom „as”, `lowAttackFloorM` 60 m, moduł `ai/low-attack.ts`): w pościgu za ogonem celu as sprawdza teren do 2 km przed sobą, na bieżącym kursie i tam, dokąd skręca. Nos schodzi tak
nisko, jak pozwala teren i wysokość potrzebna na wyrwanie, a spust zostaje wolny. Gdy zapasu brakuje albo zbocze jest za strome, działa zwykłe unikanie ziemi, jak dotąd.

Pięć asów na jeden cel prowadzony po zadanym torze, 40 prób po 150 s na mapie gry, wystrzelone pociski:

| Wysokość celu nad terenem | Przed | Po |
|---|---|---|
| 60 m | 40 | 14 420 |
| 100 m | 0 | 20 606 |
| 200 m | 36 | 36 510 |
| 350 m | 8676 | 57 280 |

**Rozbicia:** 0 na 1440 prób (cel 30–500 m nad terenem). Najniżej as zszedł na 20 m, zwykle trzyma ok. 55–60 m. Pierwsza wersja rozbiła jedno Zero: przy 540 km/h ma sztywne stery i wyrywa kilka sekund, a zapas był
liczony tylko na 4 s lotu. Teraz okno zależy od czasu wyrwania.

**Balans as : trudny** (ziarna 1–80, stracone samoloty): 3 na 3 119 : 348 → 109 : 401, pojedynek tym samym samolotem 87 : 203 → 85 : 245.

**Znane, nieruszone:** asy goniące jeden cel czasem zderzają się ze sobą, mniej więcej raz na 1–2 godziny pościgu pięciu na jednego. Lądujący gracz jest teraz łatwiejszym celem dla asa aż do przyziemienia.

Sonda: `server/low-chase-probe.ts`. Ziarno `GameRoom` zmienia też teren, więc próby na mapie gry muszą tworzyć pokój bez ziarna. 1484 testy zielone, bez zmiany protokołu (v12), zmienił się tylko backend.
Nie sprawdzono w przeglądarce ani z człowiekiem.
