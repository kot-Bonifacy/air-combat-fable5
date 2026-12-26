# Fizyka lotu v3: poprawki po weryfikacji

**Status: L0–L6 ukończone (2026-12-25), zostaje playtest (§7) i wdrożenie.** Raport przed/po: `docs/fizyka-v3-raport.md`.
Realizacja w etapach **L0–L6**, jeden etap = jedna sesja. Dokument uzupełnia `docs/fizyka-lotu.md` (konwencje, wzory) i
`docs/fizyka-v2-rekalibracja.md` (cele liczbowe §5, relacje §5.4). Bez zmiany protokołu: zostaje v10.

---

## 1. Wynik weryfikacji w skrócie

Weryfikacja objęła lekturę kodu fizyki, instruktora, botów i predykcji, komplet testów (908 zielonych) oraz
osobne sondy pomiarowe puszczone na kodzie gry (§10).

**Osiągi katalogowe są dobre, zawodzi zachowanie na skrajach.** Prędkość maksymalna, przeciągnięcie, zakręt
i beczka mieszczą się w ±5–10 % celów, a relacje między samolotami są poprawne. Złote testy nie mierzą
jednak tego, co dzieje się w walce: po przeciągnięciu, na WEP w wirażu, przy małej prędkości, przy
celowaniu myszą i przy opóźnieniu sieci. Tam są realne błędy.

Pięć najważniejszych:

1. **Przeciągnięcie się opłaca.** Trzymanie S „do oporu” daje najszybszy zakręt w grze, bez utraty nośnej (U2).
2. **WEP nie działa w zakręcie i prawie nie działa we wznoszeniu.** Zakręt ustalony z WEP i bez jest identyczny (U3).
3. **Instruktor myszy kołysze samolotem wokół celu.** Cel 2° w bok daje 43° przechyłu i przestrzelenie o 1,9° (U4).
4. **Klient męczy pilota szybciej niż serwer.** Przy opóźnieniu 100 ms obraz szarzeje, gdy na serwerze
   pilot jest jeszcze sprawny, a w przeciągnięciu samolot drga od ciągłych korekt (U1).
5. **As rozbija się o ziemię** w 6 na 60 pojedynków, prawie zawsze przy próbie wyprowadzenia z nurkowania (U5).

## 2. Co sprawdzone i zostaje bez zmian

| Obszar | Wynik |
|---|---|
| Vmax na ziemi (moc bojowa) | Spitfire 462, Bf 109 472, Zero 439 km/h; cele 467 / 467 / 440 |
| Zakręt ustalony, 500 m | 18,4 / 23,3 / 14,9 s; cele 18,5 / 23,5 / 15 |
| Stosunek zakrętu Bf 109 do Spitfire'a | w grze 1,27; RAE na 12 000 ft: 25 s do 19 s, czyli 1,32 |
| Bilans energii | w nurkowaniu bez ciągu energia nie rośnie w żadnym ticku |
| Vne i drżenie skrzydeł | działa: nurkowanie 40° z 5000 m niszczy skrzydła Zero (246 % ich HP), Spitfire traci 20 %, Bf 109 39 % |
| Sztywnienie lotek i steru wysokości | działa: wyrwanie z −60° przy 550 km/h kosztuje Spitfire'a 327 m, Bf 109 443 m, Zero 1229 m |
| Klapy | nie dają darmowej przewagi: zakręt ustalony z pełnymi klapami jest gorszy u wszystkich |

**Opór ściśliwości (Mach) świadomie pomijamy.** Prototyp obniżył prędkość w nurkowaniu −60° tylko o 30–80 km/h,
a rolę hamulca i tak pełni Vne. Koszt nowego członu nie jest wart tej różnicy.

## 3. Ustalenia

„Błąd” = kod nie robi tego, co opisuje dokumentacja. „Uproszczenie” = działa zgodnie z założeniem, ale
daje nienaturalne zachowanie.

| Nr | Ustalenie | Rodzaj | Waga | Etap |
|---|---|---|---|---|
| U1 | Predykcja klienta wielokrotnie zużywa rezerwę G i losuje inny kierunek zwału niż serwer | błąd | wysoka | L1 |
| U2 | Przeciągnięcie bez utraty nośnej; człon `dragStallK` nigdy nie działa | błąd | wysoka | L4 |
| U3 | Sztywny limit ciągu: WEP i górna połowa gazu bez skutku przy małej prędkości | błąd | wysoka | L2 |
| U4 | Instruktor przestrzeliwuje małe cele w bok, a przy dużej prędkości dociąga nos bardzo wolno | błąd | wysoka | L3 |
| U5 | Boty: as wbija się w ziemię z lotu odwróconego | błąd | średnia | L3 |
| U6 | Przeciążenie i beczka pojawiają się w jednym ticku (1 → 8 G w 17 ms) | uproszczenie | średnia | L4 |
| U7 | Uszkodzenia: zły punkt neutralny ogona, wrak bez skrzydła daje się pilotować | błąd | średnia | L5 |
| U8 | WEP dodaje moc na każdej wysokości; powyżej wysokości krytycznej moc urywa się zbyt stromo | uproszczenie | średnia | L2 |
| U9 | Stery działają przy zerowej prędkości; ster kierunku nie sztywnieje | błąd | niska | L5 |
| U10 | Ujemne G bez żadnych skutków | uproszczenie | niska | L6 |
| U11 | Zdjęcie gazu prawie nie hamuje | uproszczenie | niska | L6 |

## 4. Szczegóły i proponowane rozwiązania

### U1. Rezerwa G i przeciągnięcie rozjeżdżają się między klientem a serwerem

**Pomiar** (Spitfire, 450 km/h, pełne ciągnięcie; prawdziwy `Predictor`, łącze bez strat):

| Opóźnienie (RTT) | Zaciemnienie obrazu po 1,5 s: klient | serwer | po 2 s: klient | serwer |
|---|---|---|---|---|
| 0 ms | 0,00 | 0,00 | 0,10 | 0,10 |
| 50 ms | 0,24 | 0,00 | 0,49 | 0,10 |
| 100 ms | 0,33 | 0,00 | 0,56 | 0,10 |
| 150 ms | 0,45 | 0,00 | 0,61 | 0,10 |

W przeciągnięciu przy 150 ms orientacja jest korygowana średnio o 2,1–2,5° **przy każdym snapshocie**, czyli 30 razy na sekundę.

**Przyczyna.** `reconcile` cofa stan do snapshotu i odtwarza niepotwierdzone inputy, ale ukryte maszyny
(rezerwa G, przeciągnięcie, filtry instruktora) nie są cofane, więc każdy snapshot przelicza je od nowa.
Ten sam błąd naprawiono już dla temperatury silnika (`heatBefore`, `prediction.ts:159`), dla pozostałych nie.
Dodatkowo kierunek zwału losuje RNG (`stall.ts:62`), a klient ma inne ziarno (`prediction.ts:56`) niż serwer
(`game-room.ts:590`).

**Rozwiązanie:**
- Predyktor zapisuje stan ukrytych maszyn po każdym kroku, pod numerem inputu, w buforze pierścieniowym bez alokacji.
  Przed odtwarzaniem przywraca stan z chwili potwierdzonego inputu. Zastępuje to `heatBefore`.
- `StallMachine`, `GLoadMachine` i `Instructor` dostają metody zapisu i przywrócenia stanu.
- Kierunek zwału wynika ze stanu samolotu (znak ślizgu, potem przechyłu), nie z RNG.

**Prototyp:** sama historia daje zero korekt przy celowaniu myszą, a historia razem z deterministycznym kierunkiem daje
**zero korekt we wszystkich scenariuszach** przy 50, 100 i 150 ms. Sama historia bez zmiany kierunku pogarsza
przeciągnięcie, bo każde odtworzenie losuje od nowa. Obie zmiany muszą wejść razem.

Bufor jest też warunkiem etapów L4 i L6: każdy nowy stan w fizyce bez niego powtórzyłby ten błąd.

### U2. Przeciągnięcie jest najlepszą techniką zakrętu

**Pomiar** (zawrót 180°, 1000 m, pełny gaz):

| Samolot, wejście | Pełne S (przeciągnięty przez 84–92 % czasu) | Poprawnie, 0,85 dostępnego G |
|---|---|---|
| Spitfire 250 km/h | **5,9 s**, wyjście 234 km/h | 7,6 s, wyjście 202 km/h |
| Bf 109 250 km/h | **7,1 s**, wyjście 207 km/h | 9,5 s, wyjście 180 km/h |
| Zero 250 km/h | **5,1 s**, wyjście 209 km/h | 5,9 s, wyjście 208 km/h |

Część zysku bierze się z opadania w głąb zakrętu, a kara jest za mała: lotki słabną do 30 %, po sekundzie dochodzi powolny
przewrót i strata energii jest większa (Spitfire 101 zamiast 55 m), ale nośna wynosi nadal dokładnie 100 % maksimum. Mysz ma limit 0,85 (`INSTRUCTOR_MAX_CLRATIO`), więc gracz na klawiaturze skręca wyraźnie
ciaśniej niż gracz na myszy. Przy trzymanym S i zgaszonym silniku „przeciągnięty” Spitfire rozpędza się w 20 s
ze 118 do 260 km/h i ciągnie 4,9 G. Wyjście z przeciągnięcia trwa jeden tick.

**Przyczyna.** `pilotStep` najpierw obcina żądanie do dostępnego G (`pilot-step.ts:185`), a dopiero potem liczy siły.
Do `dragForce` nigdy nie trafia nadwyżka ponad Clmax, więc człon oderwania z `drag.ts:38` jest martwy: lot
z `dragStallK` równym 0, 0,8 i 5 daje identyczny wynik co do czwartego miejsca po przecinku.

**Rozwiązanie.** Nowy stan `stallDepth` (0..1), liczony z żądania przed obcięciem:
- narasta ze stałą ok. 0,3 s, zanika ok. 0,5 s, więc wyjście przestaje być natychmiastowe,
- zmniejsza Clmax o `postStallClLossFrac` i dodaje opór `postStallCdAdd`; zastępuje martwy `dragStallK`,
- wartości per samolot w JSON; po decyzji D2 start od małego spadku nośnej (0–10 %) i dodatku Cd 0,15–0,30 (pierwotnie proponowane 25–35 % wydłużało zawrót),
- `buffetOnsetRatio` Spitfire'a z 0,9 na ok. 0,8. NACA podaje drgania ok. 10 mph przed prędkością minimalną.

**Prototyp** (spadek 35 %, Cd +0,15, 1500 m): Spitfire z 300 km/h na pełnym S zawraca w 7,2 s wobec 6,7 s przy poprawnym
pilotażu i traci 219 m wysokości energetycznej zamiast 123 m. Z 250 km/h czasy są prawie równe (7,5 i 7,8 s), ale strata energii jest
2,4 raza większa. Samo +0,15 nie zatrzymuje rozpędzania w przeciągnięciu (nadal 3,2–3,8 G przy trzymanym S i zgaszonym
silniku); przy +0,30 zostaje 2,4–2,6 G, stąd górna granica zakresu.

**Charakter ma być łagodny.** W próbach NACA Spitfire VA ostrzegał drganiami, opuszczał nos i sam wychodził z przeciągnięcia
po oddaniu drążka, a przy zaklejonych otworach karabinów dało się ciągnąć dalej bez przerwania zakrętu. Przy otwartych
występował niekontrolowany przechył. Karą ma być utrata nośnej i energii, nie natychmiastowy korkociąg. Wielkości spadku
nośnej raport nie podaje, więc to parametr do strojenia, nie cel historyczny.

### U3. Limit ciągu wyłącza WEP i połowę zakresu gazu

**Pomiar** (Spitfire, 100 m):

| Prędkość | gaz 25 % | 50 % | 75 % | 100 % | WEP |
|---|---|---|---|---|---|
| 100 km/h | 5577 N | 7700 N | 7700 N | 7700 N | 7700 N |
| 200 km/h | 2788 N | 5577 N | 7700 N | 7700 N | 7700 N |
| 300 km/h | 1859 N | 3718 N | 5577 N | 7436 N | 7700 N |
| 450 km/h | 1239 N | 2479 N | 3718 N | 4957 N | 6147 N |

Skutki: zakręt ustalony z WEP i bez jest taki sam (18,4 i 18,4 s), wznoszenie rośnie tylko o 1,1 m/s, i to dopiero
przy 351 km/h. Poniżej ok. 215 km/h zdjęcie gazu ze 100 na 75 % nic nie zmienia, a przy 10 km/h nawet gaz 5 % daje pełny ciąg.

**Przyczyna.** `T = min(staticThrustN, η·P/V)` (`thrust.ts:40`), a `staticThrustN` nie zależy od mocy ani od gęstości powietrza.

**Rozwiązanie.** Limit skaluje się jak ciąg śmigła w miejscu, wynikający z teorii strumienia:

```
T_limit = staticThrustN · (P / P_bojowa_SL)^(2/3) · (ρ / ρ0)^(1/3)
```

`P` zawiera gaz, WEP i uszkodzenia silnika. Trzeba usunąć osobne mnożenie `staticThrustN` w `effectivePlaneConfig`, żeby
uszkodzenia nie liczyły się podwójnie. Przy pełnej mocy bojowej na poziomie morza wynik jest identyczny z dzisiejszym, więc kalibracja zostaje.

**Prototyp** (analitycznie):

| | Zakręt 500 m, bojowa | z WEP | Wznoszenie na ziemi, bojowa | z WEP |
|---|---|---|---|---|
| Spitfire dziś → po | 18,0 → 18,1 s | 18,0 → **16,5 s** | 15,6 → 15,6 m/s | 16,7 → **19,9 m/s** |
| Bf 109 dziś → po | 24,2 → 24,3 s | 24,2 → **22,1 s** | 14,0 → 14,0 m/s | 15,7 → **17,9 m/s** |
| Zero dziś → po | 13,9 → 14,0 s | brak WEP | 14,8 → 14,8 m/s | brak WEP |

Zysk wznoszenia Spitfire'a na WEP (+4,3 m/s) przekracza cel z v2 (+2,5), bo `wepBoostFrac` podniesiono do 0,24 dla
odczuwalnej prędkości. Do rozstrzygnięcia w strojeniu L2.

### U4. Instruktor: kołysanie wokół celu i ospałość przy dużej prędkości

**Pomiar** (skok celu, który potem stoi w miejscu; czas do trwałego zejścia błędu poniżej 0,5°):

| Spitfire | Cel 2° w bok | Przestrzelenie | Największy przechył | Cel 3° w górę |
|---|---|---|---|---|
| 250 km/h | 5,5 s | 1,5° | 25° | 0,7 s |
| 400 km/h | ponad 10 s | 1,9° | 43° | 3,2 s |
| 550 km/h | ponad 10 s | 1,6° | 33° | 4,8 s |

Bf 109 i Zero zachowują się podobnie. To bezpośrednio psuje strzelanie, także botom, bo używają tego samego instruktora.

**Przyczyna.**
- Regulator przechyla tak, by cel znalazł się dokładnie nad nosem (`instructor.ts:129`). Przy celu na wysokości nosa to
  90° błędu przechyłu, niezależnie od tego, czy cel jest 2°, czy 60° w bok. Skrzydła wracają do poziomu dopiero po przestrzeleniu.
- Wzmocnienie ciągnięcia jest stałe w G na radian (`instructor.ts:142`), więc czas reakcji nosa rośnie z prędkością:
  1,4 s przy 250 km/h, 3,1 s przy 550 km/h.

**Rozwiązanie:**
- Bliski cel (do ok. 8°, płynne przejście do 16°): przechył proporcjonalny do błędu kursu, `φ = atan(V·ψ̇/g)`, czyli
  zwykły skoordynowany zakręt, a resztę domyka ster kierunku (`yawGain` 0,5 → 1,5).
- Daleki cel: strategia „przechyl i ciągnij” bez zmian.
- Wzmocnienie ciągnięcia rośnie z prędkością, żeby czas reakcji był stały (`aimResponseTauS` ≈ 0,6 s), z limitem
  3× dzisiejszej wartości. Limit chroni przed błędem z fazy 3 (7 G przy 2° błędu).
- W locie stromym (nos ponad ok. 30° od horyzontu) „kurs” jest źle określony, więc obowiązuje strategia daleka.

**Prototyp:**

| Spitfire, dziś → po | Cel 2° w bok | Cel 5° w bok | Cel 15° w bok | Cel 3° w górę |
|---|---|---|---|---|
| 250 km/h | 5,5 → **0,8 s** | > 10 → **1,6 s** | 7,2 → **3,1 s** | 0,7 → **0,4 s** |
| 400 km/h | > 10 → **0,8 s** | 6,8 → **1,7 s** | 9,4 → **3,8 s** | 3,2 → **1,2 s** |
| 550 km/h | > 10 → **0,9 s** | 8,3 → **2,0 s** | > 10 → **5,0 s** | 4,8 → **1,8 s** |

Przestrzelenie w bok spadło do zera. Wyjątek: Zero przy 550 km/h i celu 15° w bok (0,6°), bo tam ograniczają je sztywne lotki.

### U5. As wbija się w ziemię

**Pomiar.** 60 pojedynków asów: 6 rozbić o ziemię (Zero 3, Bf 109 2, Spitfire 1), 19 walk nierozstrzygniętych w 200 s.
Przebieg w pięciu z sześciu przypadków jest ten sam: lot odwrócony lub w głębokim przechyle, tor ok. −30…−45°, prędkość 450–660 km/h,
pełny gaz, przechył maleje o 5–20° na sekundę i samolot nie zdąża się odwrócić. Szósty przypadek to utrata prędkości tuż nad ziemią.

**Przyczyna.**
- Unikanie ziemi zakłada stały czas przewidywania 7 s i nie uwzględnia, ile potrwa obrót do pozycji, z której można ciągnąć.
- W strefie alarmowej bot **dodaje** gazu do maksimum (`bot.ts:442–444`), a asowi włącza to WEP. Rośnie prędkość, sztywnieją lotki.
- Test „10 minut bez rozbicia” (`ai-sim.test.ts`) obejmuje tylko Spitfire'a i trzy niższe poziomy, bez asa.

**Rozwiązanie:** doliczyć do przewidywania czas obrotu (`przechył / dostępne tempo beczki`) i czas wyrwania; w nurkowaniu przy
sztywnych lotkach zdjąć gaz zamiast dodawać. Rozszerzyć test o asa i trzy samoloty.

### U6. Przeciążenie i beczka bez bezwładności

**Pomiar** (400 km/h, klawiatura): 1 → 8 G w jednym ticku, 8 → −4 G w następnym. Beczka zmienia się z +58 na −58°/s w jednym ticku.

Dla porównania NACA zmierzyło w Spitfire VA ok. 0,7 s od wychylenia lotek do największej prędkości obrotu. To wartość
przy przeciągnięciu w szybowaniu, więc wyznacza górną granicę, nie cel dla prędkości bojowej.

**Rozwiązanie, dwie warstwy:**
- `shared`: narastanie n i tempa beczki ze stałą czasową per samolot (`pitchResponseTauS` ≈ 0,15 s, `rollResponseTauS` ≈ 0,12–0,20 s).
  Stan trafia do bufora z U1.
- **Odrzucone (D2).** Klient: klawisz wychyla ster stopniowo (ok. 0,8 s do pełna, natychmiastowy powrót po puszczeniu). Ramka INPUT już przenosi
  wartości pośrednie (i16), więc protokół zostaje. Krótkie naciśnięcia S trzymają samolot na granicy, a trzymanie do oporu przeciąga.

Wpływ przy τ = 0,15 s: 4 G po 0,08 s, a tor po pół sekundy odchyla się o 11,8° zamiast 15,4°. Wyczuwalne, ale nie ospałe.

### U7. Uszkodzenia i wraki

| Problem | Pomiar | Miejsce | Poprawka |
|---|---|---|---|
| Uszkodzony ogon liczy osłabienie od 1 G zamiast od lotu po prostej | Lot odwrócony bez dotykania sterów: potrzeba −1,00 G, samolot dostaje +0,30 G i tor odchyla się o 19° w 3 s | `pilot-step.ts:149` | Punkt neutralny = `nDemandForPitchRate(state, 0)` |
| Wrak bez skrzydła ma pełne lotki | Kontrą i S utrzymuje się w powietrzu ponad 60 s, opadając ok. 12–14 m/s (Spitfire, Bf 109) | `pilot-step.ts:279` | Lotki wraku bez skrzydła prawie martwe, autorotacja 90–180°/s |
| Znaczniki `spin` i `pilotWounded` są liczone, ale nikt ich nie czyta | brak skutku w grze | `damage-model.ts:181, 194` | `spin` włącza autorotację wraku; `pilotWounded` usunąć |
| Ściąganie od uszkodzonego skrzydła jest stałe, niezależnie od prędkości | 22,9°/s przy poziomie 2; Zero przy 450 km/h ma tylko 12°/s lotek, więc nie do opanowania | `damage-model.ts:180` | Skalować z prędkością i ograniczyć do części dostępnych lotek |

### U8. Moc na wysokości

**WEP** daje +37 km/h na ziemi i +46 km/h na 5500 m. Historyczne +12 lb działało tylko nisko: na poziomie morza
Spitfire I osiągał 283 mph bez niego i 314 mph z nim (+50 km/h, dwie różne próby). Zysk sięgał ok. 15 000 stóp, a na wysokości
pełnej mocy i wyżej był znikomy.

**Moc powyżej wysokości krytycznej** urywa się zbyt stromo. Najlepszy punkt porównania to zdobyczne Zero (Akutan):

| Zero | 0 m | 3 km | ok. 4,9 km | 7,6 km |
|---|---|---|---|---|
| Próby amerykańskie [km/h] | 435 | 491 | 525 | 507 |
| Gra dziś | 439 | 499 | 515 | **429** |
| Gra przy spadku mocy ∝ gęstość | 439 | 499 | 533 | 527 |

Bf 109 traci między 4500 a 6000 m 63 km/h (557 → 494), a przy fizycznym spadku mocy byłoby to 9 km/h.

**Rozwiązanie:** WEP zanika liniowo między `wepFullHeightM` (3500 m) a `wepZeroHeightM` (ok. 5000 m). Powyżej wysokości
krytycznej moc spada proporcjonalnie do gęstości.

**Koszt:** czas wznoszenia Bf 109 do 6000 m skróci się z 433 do ok. 417 s (cel 465). Stroma krzywa powstała w R4 właśnie po to,
by go wydłużyć. Proponuję prędkość na wysokości postawić wyżej niż czas wznoszenia. Walki toczą się zwykle na 800–3000 m, stąd waga średnia.

### U9. Stery przy skrajnych prędkościach

- Przy prędkości bliskiej zera lotki dają 32 / 38 / 50°/s (Spitfire / Bf 109 / Zero), a ster kierunku 10°/s. Krzywa trzyma wartość
  z 120 km/h aż do zera. Poprawka: skuteczność zanika z ciśnieniem dynamicznym poniżej ok. 100 km/h; ster kierunku zachowuje część siły przy dużym gazie.
- Ster kierunku daje 10°/s także przy 600 km/h. Sztywnienie zapisano w v2 (§6.2), ale nie trafiło do kodu. Poprawka: mnożnik z `pitchAuthorityCurve`.

### U10. Ujemne przeciążenie

Spitfire może pchać −4 G przez 10 s bez żadnego skutku. Propozycja:
- **Zaczerwienienie obrazu** i malejący limit ujemnego G, lustrzanie do istniejącego modelu.
- **Przerywanie silnika** w Spitfire Mk IIa i Zero po ok. 0,5–1 s ujemnego G (gaźnik pływakowy). Bf 109 z wtryskiem leci normalnie i zyskuje
  swoją historyczną ucieczkę nurkowaniem. Czasu przerwania nie znalazłem w źródłach, to parametr do strojenia.

### U11. Hamowanie zdjętym gazem

Od 450 do 250 km/h w locie poziomym ze zdjętym gazem mija 50–56 s. Śmigło na małym gazie w rzeczywistości hamuje, w grze ciąg po prostu
znika. Propozycja: dodatek `idlePropCd` przy gazie poniżej ok. 15 %. Nie mam źródła na wielkość, więc cel (np. 35–40 s) ustali playtest.

## 5. Decyzje (zatwierdzone przez usera 2026-12-24)

| # | Pytanie | Decyzja | Konsekwencja |
|---|---|---|---|
| D1 | Zakres | **Całość L0–L6** | |
| D2 | Klawisz wychyla ster stopniowo? | **Nie, zostaje jak było.** Trzymanie S do oporu pozostaje najlepszą techniką | Odstępstwo nr 4 z v2 („pełne wychylenia natychmiast”) obowiązuje dalej; `client/input.ts` bez zmian; kryteria L4 zmienione |
| D3 | Surowość przeciągnięcia | User zostawił wybór, z prośbą o realizm. **Łagodna:** drgania, strata energii, nos w dół, zwał dopiero po przetrzymaniu | Zgodne z próbami NACA; pełny korkociąg zostaje w backlogu |
| D4 | Przerywanie silnika przy ujemnym G (Spitfire, Zero) | **Tak, także u botów** | Nowa asymetria na korzyść Bf 109 |
| D5 | Wrak bez skrzydła | **Niesterowny korkociąg**, bez możliwości doprowadzenia | Inne wraki bez zmian |
| D6 | WEP tylko nisko (do 3,5–5 km) | **Tak** | Na dużej wysokości WEP przestaje pomagać |
| D7 | Prędkość na wysokości ważniejsza niż czas wznoszenia | **Tak** | Bf 109 do 6000 m ok. 16 s szybciej niż dziś |

**Jak pogodzić D2 z D3.** Pełne S ma dawać najszybszy zakręt, ale płaci się za nie energią, a nie czasem zawrotu. Jest to zgodne z próbami NACA:
Spitfire z zaklejonymi otworami karabinów dał się ciągnąć w przeciągnięciu bez przerwania zakrętu. Główną karą jest więc opór, a spadek
nośnej ma być na tyle mały, żeby zawrót się nie wydłużył. To interpretacja do potwierdzenia w playteście L4.

## 6. Etapy

Każdy etap kończy się zielonym `npm run typecheck && npm test && npm run lint`, sekcją „Wynik” w tym pliku i wpisem w `memory/`.
Od L1 zmienia się wspólny kod fizyki, więc **deploy frontu i backendu zawsze razem**, mimo że protokół zostaje v10.

### L0. Testy, które widzą te błędy
**Zakres:** przenieść sondy z §10 do harnessu (`shared/testing/`, `client/net/`): zawrót na pełnym S, ciąg w funkcji gazu i WEP, odpowiedź
instruktora na skok celu, zgodność klient–serwer przy 50/100/150 ms, pojedynki asów, lot z uszkodzonym ogonem, wrak bez skrzydła. Zamrozić dzisiejsze wartości.
**Kryterium:** każde ustalenie U1–U11 ma test pokazujący stan sprzed poprawki. Bez zmian fizyki.

#### Wynik L0 (2026-12-24)
Kryterium spełnione: 66 nowych testów (908 → 974), fizyka bez zmian, protokół v10, nic do wdrożenia.

| Ustalenia | Sonda | Zamrożone wartości |
|---|---|---|
| U2–U4, U6–U11 | `shared/src/testing/v3-probes.ts` | `v3-probes.test.ts`, trzy samoloty |
| U1 | `client/src/net/reconcile-probe.ts` | `reconcile-probe.test.ts`, także straty 2 % i jitter 20 ms |
| U5 | `server/src/duel-probe.ts` | `ace-duels-*.test.ts`, osobny plik na parę (vitest liczy je równolegle) |

Nazwa każdego testu podaje etap, który ma go przestawić na swoje kryterium. `sustainedTurnTest`, `topSpeedTest`
i `bestSteadyClimbPoint` przyjmują teraz `wep` (domyślnie moc bojowa, więc złote testy mierzą to samo).

**Zgodność z §4.** Tabele zaciemnienia (U1), zawrotów, ciągu, WEP, instruktora i wysokości odtworzyły się, a pojedynki asów co
do sztuki: 6 rozbić, 19 nierozstrzygniętych. Różnice:
- **Trzymane przeciągnięcie (U2):** Spitfire dochodzi do 252 km/h i 4,6 G (w §4: 260 i 4,9). Bf 109 ma tylko 3,2 G, Zero 4,9 G.
- **Sterowany wrak (U7):** przy płynnej kontrze lotkami opada 5–10 m/s, nie 12–14. Problem jest więc większy, niż zapisano.
- **Korekty w przeciągnięciu (U1):** średnio 0,9–1,1° na snapshot, bo scenariusz obejmuje też przerwy w ciągnięciu, a wynik uśredniono
  po 7 ziarnach serwera. Wartości 2,1–2,5° z §4 występują wtedy, gdy klient i serwer wylosują przeciwne kierunki zwału.

**Wnioski dla następnych etapów:**
- **L2 zmieni przebieg pojedynków asów.** Ich liczby trzeba wtedy zaktualizować, a zero rozbić obowiązuje dopiero od L3.
- **10 minut lotu asem nie wykrywa U5:** już dziś daje zero rozbić na wszystkich trzech samolotach, z WEP i bez. Błąd widać tylko w pojedynkach.
- **Celność botów (kryterium L3) nie ma jeszcze miary.** W scenariuszu z `ai-gunnery.test.ts` każdy poziom trafia ok. 120 razy (średnia z 20 ziaren),
  a odsetek trafień łatwego bota jest nawet wyższy niż trudnego (45 % i 28 %). Istniejący test „łatwy trafia rzadziej niż trudny” przechodzi dzięki
  wybranemu ziarnu. Cel wijący się sinusoidą też nie pomógł: liczą się tylko pierwsze strzały. L3 trzeba zacząć od miary, np. trafień w pojedynkach `GameRoom`.

### L1. Zgodność klienta z serwerem (U1)
**Pliki:** `client/net/prediction.ts`, `shared/physics/{stall,g-load,pilot-step}.ts`, `shared/instructor/instructor.ts`.
**Kryteria:**
- na łączu bez strat korekta orientacji < 0,05° w trzech scenariuszach (maksymalny zakręt, przeciągnięcie, skoki myszy) przy 50/100/150 ms,
- zaciemnienie klienta równe serwerowemu dla tego samego inputu,
- przy stratach 2 % i jitterze 20 ms korekty nie większe niż dziś,
- złote testy bez zmian.

#### Wynik L1 (2026-12-24)
Kryteria spełnione, protokół v10 bez zmian. **Deploy frontu i backendu razem**: stary klient z nowym serwerem inaczej wybiera stronę zwału.

| Kryterium | Przed | Po |
|---|---|---|
| Największa korekta orientacji bez strat, trzy scenariusze, 50/100/150 ms | średnia 0,09–1,12° | **poniżej 0,01°**, także z kwantyzacją pakietów |
| Zaciemnienie po 2 s przy 100 ms: klient / serwer | 0,55 / 0,09 | **0,09 / 0,09** |
| Straty 2 %, jitter 20 ms, orientacja: zakręt / przeciągnięcie / mysz | 0,60 / 0,84 / 0,16° | **0,04 / 0,05 / 0,03°** |
| To samo, pozycja | 0,122 / 0,057 / 0,145 m | 0,109 / 0,059 / 0,139 m |

Wiersze ze stratami to średnie z 10 ziaren sieci. Pozycja w przeciągnięciu wzrosła o 2 mm, bo samolot leci po innym torze zwału; stary
predyktor na tej samej nowej fizyce wypada gorzej (0,066 wobec 0,064 m, 20 ziaren). Reszta korekty pozycji to skutek samych strat: serwer
powtarza albo pomija input. Kontrola na prawdziwym `GameRoom` (20 s, trzy samoloty, WEP, 200 ms): po pierwszej sekundzie najwyżej 0,055°.
W pierwszych chwilach meczu zostaje jednorazowa korekta ok. 3°, bo serwer leci prosto, zanim dotrze do niego pierwszy input.

**Co się zmieniło:**
- `HiddenPilotState` (`shared/world/piloted-plane.ts`): rezerwa G, przeciągnięcie, filtry instruktora i temperatura silnika. Predyktor zapisuje go
  po każdym kroku i cofa do potwierdzonego inputu. **Każdy nowy stan z L4 i L6 trzeba tam dopisać**; pominięty wyjdzie w `reconcile-probe.test.ts`.
- Strona zwału (`wingDropDirection`): ślizg, potem przechył, a w locie symetrycznym moment śmigła z JSON-a (Spitfire i Zero w lewo, Bf 109 w prawo).
  Losowa skala 0,75–1,25 zniknęła, tempo zwału jest równe `wingDropRateDegS`.
- Spawn na serwerze i nowe życie u klienta używają jednej funkcji (`resetHiddenPilotState`).

**Skutki uboczne w testach L0:**
- **Zawrót na pełnym S (U2) stracił większość przewagi**: Spitfire z 250 km/h 7,4 s zamiast 5,9 s, Bf 109 9,0 zamiast 7,2 s; poprawnie 7,1 i 9,0 s.
  Ziarno sondy zawsze pogłębiało przechył, a przy zwale w przeciwną stronę ten sam zawrót trwał 15–17 s. Teraz przy wejściu ze ślizgiem opada
  skrzydło zewnętrzne. Nośna w przeciągnięciu nadal wynosi 100 %, więc L4 pozostaje potrzebne.
- **Sterowany wrak bez skrzydła (U7)** opada 19–23 m/s (Spitfire, Bf 109), bo zwał idzie teraz w stronę urwanego skrzydła. Zero nadal 3 m/s.
- **Pojedynki asów:** 5 rozbić i 20 nierozstrzygniętych (było 6 i 19), zmieniła się tylko para Bf 109–Zero.

### L2. Ciąg, WEP i wysokość (U3, U8)
**Pliki:** `shared/aero/thrust.ts`, `shared/physics/pilot-step.ts` (`effectivePlaneConfig`), JSON-y samolotów, `loader.ts`.
**Kryteria:**
- złote na mocy bojowej ±5 % bez przestrajania płatowców,
- WEP skraca zakręt ustalony o 1–2,5 s (Spitfire, Bf 109) i dodaje 2,5–4,5 m/s wznoszenia na ziemi,
- ciąg ściśle rośnie z gazem przy każdej prędkości powyżej zera,
- Zero na 7,6 km: 500–535 km/h; zysk WEP na 5500 m równy zeru.

**Uwaga:** zamrożone czasy do 6000 m zmienią się świadomie (Spitfire ok. 354, Bf 109 ok. 417, Zero ok. 378 s).

#### Wynik L2 (2026-12-24)
Kryteria spełnione bez strojenia płatowców i bez zmiany `wepBoostFrac`. Protokół v10 bez zmian. **Deploy frontu i backendu razem.**

| Kryterium | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Zakręt ustalony 500 m, moc bojowa → WEP | 18,4 → **17,3 s** | 23,4 → **21,9 s** | 15,0 s, brak WEP |
| Wznoszenie 100 m, moc bojowa → WEP | 15,6 → **19,9 m/s** | 13,9 → **17,9 m/s** | 14,8 m/s, brak WEP |
| Vmax 5500 m, przed → po (moc bojowa) | 566 → 572 km/h | 515 → 552 km/h | 479 → 532 km/h |
| Zysk WEP na 5500 m, przed → po | 46 → **0 km/h** | 44 → **0 km/h** | brak WEP |
| Vmax 7600 m, przed → po | 458 → 563 km/h | 433 → 543 km/h | 429 → **527 km/h** |
| Czas do 6000 m, przed → po | 345 → 354 s | 433 → 418 s | 375 → 378 s |

Złote testy na mocy bojowej przeszły bez zmian. Zysk WEP na ziemi (+37 i +36 km/h) też się nie zmienił.

**Co się zmieniło:**
- Limit ciągu skaluje się jak P^(2/3)·ρ^(1/3), więc gaz i WEP działają przy każdej prędkości. Przy 100 km/h Spitfire ma 3053 N na 25 % gazu,
  7693 N na 100 % i 8880 N z WEP (dotąd 5577, 7700 i 7700 N).
- Uszkodzony silnik: limit maleje jak moc^(2/3), nie liniowo. Przy małej prędkości silnik z 60 % mocy daje więc 71 % ciągu zamiast 60 %.
- `powerCurve` kończy się na wysokości krytycznej (5350 / 4500 / 4550 m), a wyżej moc spada z gęstością. Strome odcinki z R4 usunięte.
- Nowe pola `wepFullHeightM` i `wepZeroHeightM` (3500 i 5000 m we wszystkich JSON-ach, zgodnie z D6).

**Pojedynki asów** (ta sama sonda co w U5, ale 40 ziaren zamiast 10, czyli 80 walk na parę):

| Para | Zwycięstwa przed | Zwycięstwa po | Rozbicia przed → po |
|---|---|---|---|
| Spitfire : Zero | 44 : 11 | **14 : 50** | 4 → 6 |
| Bf 109 : Zero | 9 : 51 | 7 : 46 | 11 → 3 |
| Spitfire : Bf 109 | 12 : 27 | 17 : 30 | 8 → **24** |

- Całą różnicę w parach ze Spitfire'em daje limit ciągu. Zmiany na wysokości nie wpływają na te walki w ogóle, bo toczą się one niżej.
- **As gorzej walczy z Zero, gdy ma WEP:** po wyłączeniu WEP w nowej fizyce Spitfire remisuje z Zero (25 : 20). Bot trzyma WEP bez przerwy.
  To wskazuje na taktykę bota, nie na osiągi, ale samej przyczyny nie badałem. O balansie między ludźmi te liczby nic nie mówią.
- W teście z 10 ziarnami pary z Zero mają teraz zero rozbić, a Spitfire–Bf 109 siedem.

**Wnioski dla L3:**
- 10 ziaren to za mało, by dowieść naprawy U5. Kryterium „zero rozbić” sprawdzić na 40 ziarnach (ok. 17 s, trzy pary równolegle).
- Zbadać, kiedy as ma używać WEP. Dziś trzyma go zawsze przy pełnym gazie.

**Do decyzji:** powyżej 5000 m WEP nic nie daje, ale nadal grzeje silnik, a HUD pokazuje go jak zwykle.

**Źródła** (z wyciągów z wyszukiwarki): zysk z +12 lb kończy się na wysokości pełnej mocy, a moc Merlina XII przy +12 lb podawana jest dla 10 500 ft
(3200 m), co pasuje do początku zaniku na 3500 m. Zakresu wysokości Notleistung w Bf 109 dalej nie potwierdziłem, 3500–5000 m to założenie z D6.

### L3. Instruktor i boty (U4, U5)
**Pliki:** `shared/instructor/instructor.ts`, `shared/ai/bot.ts`, sekcja `instructor` w JSON-ach.
**Kryteria:**
- cel 2–5° w bok przy 250–550 km/h: ustalenie ≤ 2 s (Zero przy 550 km/h ≤ 3 s), przestrzelenie ≤ 0,3°,
- cel 3° w górę: ≤ 2 s w całym zakresie,
- pętla, split-S, immelmann i nurkowanie z `player-maneuvers` bez regresji,
- 60 pojedynków asów i 10 minut lotu asem na trzech samolotach: zero rozbić o ziemię (pojedynki sprawdzić na 40 ziarnach, patrz „Wynik L2”),
- celność botów łatwych i normalnych nie rośnie o więcej niż 20 %; jeśli rośnie, zwiększyć ich `aimErrorDeg`
  (najpierw trzeba zbudować miarę i zmierzyć stan sprzed zmian, patrz „Wynik L0”).

#### Wynik L3 (2026-12-24)
Kryteria spełnione, protokół v10 bez zmian. **Deploy frontu i backendu razem.**

**Instruktor** (skok nieruchomego celu; czas do trwałego zejścia błędu poniżej 0,5°, przed → po):

| | Cel 2° w bok | Cel 5° w bok | Cel 15° w bok | Cel 3° w górę |
|---|---|---|---|---|
| Spitfire 250 km/h | 6,7 → **1,0 s** | > 10 → **1,3 s** | 7,2 → 2,5 s | 0,7 → 0,4 s |
| Spitfire 400 km/h | > 10 → **0,6 s** | 6,8 → **1,1 s** | 9,4 → 2,7 s | 3,2 → 1,2 s |
| Spitfire 550 km/h | > 10 → **0,8 s** | 8,3 → **1,8 s** | > 10 → 3,8 s | 4,8 → 1,8 s |
| Bf 109, najgorszy wynik | > 10 → **1,1 s** | > 10 → **1,8 s** | > 10 → 3,7 s | 4,5 → 1,8 s |
| Zero do 400 km/h | > 10 → **1,0 s** | > 10 → **1,6 s** | 10,0 → 3,7 s | 3,4 → 1,3 s |
| Zero 550 km/h | 8,4 → **1,3 s** | > 10 → **2,9 s** | > 10 → 6,8 s | 4,9 → 1,9 s |

Przestrzelenie przy celach do 15° jest zerowe (było do 3,9°). Przy skoku o 60° zostaje najwyżej 1,4° (Zero, 400 km/h).

**Rozbicia asów o ziemię:** 33 na 240 walk po L2 → **0 na 480** (ziarna 1–80, trzy pary). 10 minut lotu asem: zero na każdym z trzech samolotów.

**Celność** (nowa sonda: bot startuje za ogonem celu, który leci z klawiatury, więc zmiany instruktora go nie dotyczą).
Trafienia na minutę, Spitfire, 30 starć na pole:

| Poziom | Cel leci prosto, przed → po | Cel leci esami, przed → po | Zestrzelenia esującego, przed → po |
|---|---|---|---|
| łatwy | 71 → 71 | 5 → 5 | 0 → 0 z 30 |
| normalny | 255 → 255 | 8 → 8 | 1 → 1 z 30 |
| trudny | 397 → **589** | 18 → **534** | 2 → **30** z 30 |
| as | 382 → **601** | 21 → **544** | 5 → **30** z 30 |

Dla Bf 109 łatwy i normalny też bez zmian, dla Zero o 7–16 % mniej trafień.

**Co się zmieniło:**
- Cel do 8° od nosa: skoordynowany zakręt z przechyłem proporcjonalnym do błędu kursu i mocniejszy ster kierunku; od 24° dawne „przechyl i ciągnij”
  (plan mówił o 16°, ale przy 24° duży skok kończy się prawie bez przestrzelenia). Przechył jest ograniczony tak, żeby lotki zdążyły go
  wycofać. Strategia bliska wygasa, gdy nos jest ponad 30–45° od horyzontu albo samolot leci na plecach.
- Cel prawie dokładnie pod brzuchem: trwająca beczka idzie dalej w tę samą stronę. Dotąd kierunek migał i samolot kołysał się na plecach.
- Sztywne lotki: instruktor ciągnie już w trakcie obrotu. Dotąd Zero w nurkowaniu czekało ok. 10 s przy 0,5 G.
- Bot przewiduje stratę wysokości krokami w przód (`pull-out.ts`), z coraz sztywniejszymi lotkami. W zagrożeniu ucieka tam, dokąd już skierowana
  jest nośna, a przy sztywnych lotkach zdejmuje gaz.

**Odstępstwo od planu: słabszych botów nie da się zrównoważyć samym `aimErrorDeg`.** Nawet błąd 5° zostawiał normalnemu 195 trafień na minutę do celu
lecącego esami (było 8), a na wirażu większy rozrzut wręcz pomagał. Nie wystarczyła też dłuższa reakcja. Doszło pokrętło `steadyAimFrac`: łatwy i
normalny mają 0, czyli dawne kołysanie wokół celu, trudny i as mają 1.

**Do decyzji usera:** trudny i as strzelają teraz dużo celniej, a przepaść między normalnym a trudnym urosła. Plan tego nie ograniczał.
Złagodzenie to jedna liczba w `difficulty.json`: u normalnego 0,15 dawało ok. połowę zestrzeleń esującego celu, a 0,3 już ok. 90 %.

**Pozostałe wnioski:**
- **WEP u asa zostaje bez przerwy.** Po L3 bez WEP Spitfire wypada z Zero gorzej (11 : 58 zamiast 19 : 48).
- **Asy lecące Zero nadal wygrywają** z Bf 109 (52 : 3) i ze Spitfire'em (48 : 19). O balansie między ludźmi to nie mówi.
- Walk Spitfire–Bf 109 nierozstrzygniętych w 200 s jest 34 z 80.
- Rzadki przypadek poza kryterium: przy wyłączonym WEP jeden Bf 109 na 240 walk wszedł w zbocze góry powolnym wznoszeniem na granicy przeciągnięcia.
- Nie sprawdzono w przeglądarce. Do playtestu: po puszczeniu klawisza beczki mysz sama wyrównuje skrzydła, gdy cel jest blisko nosa.

### L4. Przeciągnięcie i bezwładność (U2, U6)
**Pliki:** `shared/physics/{stall,pilot-step}.ts`, `shared/aero/drag.ts`, JSON-y (klawiatura bez zmian, D2).
**Kryteria:**
- pełne S w zawrocie 180° z 220–300 km/h jest co najmniej tak szybkie jak ciągnięcie na 0,95 dostępnego G (D2), ale kosztuje co najmniej 1,5× więcej energii.
  Po L1 pełne S bywa o ok. 5 % wolniejsze (Spitfire z 250 km/h: 7,4 i 7,1 s), bo zwał wyprowadza z zakrętu, więc trzeba dostroić także zwał,
- wyjście z przeciągnięcia 0,3–0,8 s po oddaniu steru,
- przy zgaszonym silniku i trzymanym S przeciążenie nie przekracza 3 G (dziś 4,9 G); przy małym spadku nośnej musi to dać sam opór, więc próg do sprawdzenia pomiarem,
- 1 → 4 G w 0,05–0,2 s,
- kryteria L1 i L3 nadal spełnione; w razie kołysania ponownie dostroić instruktora.

#### Wynik L4 (2026-12-25)
Kryteria spełnione poza jednym, które okazało się wewnętrznie sprzeczne (niżej). Protokół v10 bez zmian. **Deploy frontu i backendu razem.**

| Kryterium | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Trzymane S bez silnika, największe G, przed → po | 4,8 → **2,7 G** | 3,2 → **2,1 G** | 4,9 → **2,8 G** |
| Wyjście z przeciągnięcia po oddaniu steru | 1 tick → **0,53 s** | 1 tick → **0,53 s** | 1 tick → **0,53 s** |
| 1 → 4 G | 1 tick → **0,10 s** | 1 tick → **0,12 s** | 1 tick → **0,10 s** |
| Beczka do 90 % tempa | 1 tick → 0,37 s | 1 tick → 0,33 s | 1 tick → 0,38 s |

**Sprzeczne kryterium zawrotu.** Pełne S nie może być zarazem równie szybkie jak 0,95 dostępnego G i 1,5 raza droższe w energii: stracona energia
to stracona prędkość, a wolniejszy samolot ciągnie mniej G. Pierwszeństwo dostała decyzja D2, a punktem odniesienia jest teraz 0,85 dostępnego G,
czyli granica, na której zatrzymuje się instruktor myszy.

| Zawrót 180°, 1000 m | Pełne S | Mysz (0,85) | Energia: S do myszy | S wobec 0,95: czas, energia |
|---|---|---|---|---|
| Spitfire 220 / 250 / 300 km/h | 8,3 / 7,3 / 6,4 s | 8,5 / 7,6 / 6,6 s | 2,9 / 2,0 / 1,6 | +3–5 %, 1,3–1,7× |
| Bf 109 220 / 250 / 300 km/h | 10,8 / 9,1 / 7,7 s | 10,8 / 9,4 / 8,0 s | 1,7 / 1,5 / 1,3 | +3–6 %, 1,1–1,2× |
| Zero 220 / 250 / 300 km/h | 6,3 / 5,6 / 5,1 s | 6,6 / 5,9 / 5,3 s | 3,5 / 2,3 / 1,1 | 0–3 %, 1,0–2,0× |

Zero z 300 km/h w ogóle nie przeciąga: wcześniej kończy się wytrzymałość pilota. Bf 109 traci względnie najmniej, bo sam zakręt kosztuje go najwięcej.

**Co się zmieniło:**
- `stallDepth` (w `StallMachine`): narasta ze stałą 0,3 s, zanika 0,5 s; skaluje opór, osłabienie lotek i tempo zwału. Martwy `dragStallK` usunięty.
- **Bez spadku nośnej.** Już 4 % mniej wydłużało zawrót o 1–3 %, więc całą karą jest opór: `postStallCdAdd` 0,08 / 0,06 / 0,10
  (Spitfire / Bf 109 / Zero). To mniej niż planowane 0,15–0,30, przy których Spitfire i Bf 109 na pełnym S przegrywały także z myszą.
- **Zwał łagodniejszy:** po 2–2,5 s zamiast 1–1,4 s, 10–15°/s zamiast 30–40°/s, a lotki zachowują 50–60 % skuteczności, więc da się go skontrować.
- **Zmęczony pilot nie przeciąga.** Dotąd przy 320 km/h gra ogłaszała przeciągnięcie, choć pilot wyciągał już tylko 5 z 8 dostępnych G.
- Drgania Spitfire'a zaczynają się od 0,8 dostępnego G (było 0,9), Zero od 0,85. Mysz na granicy lekko więc drży w Spitfirze.
- Bezwładność: `pitchResponseTauS` 0,15 / 0,18 / 0,13 s, `rollResponseTauS` 0,16 / 0,14 / 0,16 s.
- Instruktor hamuje beczkę z wyprzedzeniem o jej wybieg. Bez tego cel 5° w bok przestrzeliwał o 0,8°, a cel 60° o 6°.
- Prognoza wyprowadzenia u botów (`pull-out.ts`) dolicza bezwładność.

**Kryteria L1 i L3 po zmianie:**
- Klient–serwer bez strat: największa korekta 0,02°. Pominięcie któregokolwiek z trzech nowych stanów w `HiddenPilotState` wywraca 9–29 testów.
- Cel 2–5° w bok: najgorzej 1,95 s (Zero przy 550 km/h 2,98 s), przestrzelenie zerowe. Cel 15° w bok przestrzeliwuje tylko Bf 109 przy 250 km/h (1,2°).
- Rozbicia asów: 0 na 480 walk (ziarna 1–80). Na ziarnach 81–120 jedno na 240: Bf 109 wznosi się powoli prosto w zbocze góry. To przypadek
  opisany już w „Wyniku L3”, bez związku z przeciągnięciem.
- Celność łatwego i normalnego bez zmian w granicach szumu, trudny i as do 20 % mniej trafień w cel lecący esami.
- Pojedynki asów (80 walk na parę; **34 i 24 to głównie zderzenia, patrz „Wynik L5”**): Spitfire–Zero 34 : 45 (było 24 : 50), Bf 109–Zero 3 : 55 (4 : 53), Spitfire–Bf 109 16 : 20 (22 : 26).
  W ostatniej parze walk nierozstrzygniętych w 200 s jest 44 zamiast 32.

**Złote testy** przeszły bez zmiany celów. Zakręt ustalony mierzymy bez bezwładności: na sam zakręt nie wpływa (start już w przechyle daje 15,27 s
z nią i bez niej), ale wydłuża wejście, którego prosty regulator pomiaru nie umie wyrównać. Zamrożone zawroty i beczki są w większości dłuższe o 0,1–0,4 s.

**Sprawdzone w przeglądarce** (skrypt wejścia, trzy samoloty): G narasta w kilku tickach, Bf 109 na trzymanym S pokazuje „PRZECIĄGNIĘCIE” przy 222 km/h
i 3,1 G, zmęczony pilot Spitfire'a tylko „BUFFET”, brak błędów na stronie. Czucia, dźwięku i drgań kamery nie oceniałem.

**Do playtestu:** surowość kary to jedna liczba na samolot (`postStallCdAdd`). Przy 0,12 Spitfire traci o ok. 10 % więcej energii, a pełne S prawie zrównuje się z myszą.

### L5. Uszkodzenia, wraki i stery na skrajach (U7, U9)
**Pliki:** `shared/combat/damage-model.ts`, `shared/physics/{pilot-step,envelope}.ts`, JSON-y.
**Kryteria:**
- lot odwrócony z uszkodzonym ogonem trzyma tor (odchylenie < 2° w 3 s),
- wrak bez skrzydła wiruje co najmniej 90°/s i spada z 2000 m w czasie krótszym niż 25 s niezależnie od sterów,
- samolot z uszkodzeniem skrzydła poziomu 2 da się utrzymać w poziomie w całym zakresie do Vne,
- skuteczność sterów przy zerowej prędkości równa zeru (ster kierunku: tylko strumień śmigła).

#### Wynik L5 (2026-12-25)
Kryteria spełnione, protokół v10 bez zmian. **Deploy frontu i backendu razem.** 1037 testów zielonych.

| Kryterium | Przed | Po |
|---|---|---|
| Lot odwrócony, zniszczony ogon, puszczone stery: odchylenie toru po 3 s | 18,8° | **0,1°** przy 350 km/h, najwyżej 0,4° (250 km/h) |
| Wrak bez skrzydła, 2000 m, dowolne wychylenie sterów, 150–550 km/h | sterowany ponad 60 s | **spada w 22–25 s** |
| Obrót tego wraku | 34°/s, do zatrzymania | **133–145°/s** mimo pełnej kontry |
| Ściąganie skrzydła na poziomie 2 wobec dostępnych lotek | 23°/s zawsze; Zero przy 450 km/h: 195 % lotek | **30 % lotek** przy każdej prędkości |
| Lot poziomy z tym skrzydłem, 150 km/h – Vne | Zero nie do opanowania | tor do 1,6° od poziomu, przechył do 3,9° |
| Lotki w bezruchu (Spitfire / Bf 109 / Zero) | 32 / 38 / 50°/s | **0** |
| Ster kierunku w bezruchu, bez gazu / pełny gaz | 10 / 10°/s | **0 / 5°/s** |
| Ster kierunku przy 600 km/h | 10°/s | 7,5 / 5,6 / 3,6°/s |

**Co się zmieniło:**
- Ściąganie jest częścią lotek dostępnych przy bieżącej prędkości (`wingRollBiasFullFrac` 0,45), więc jedna liczba skaluje je z prędkością i gwarantuje,
  że da się je skontrować. U Spitfire'a wynosi 19–24°/s przy 200–300 km/h i 14°/s przy 450 km/h.
- Wrak bez skrzydła: `spinRateDegS` 140 i 10 % lotek. Pozostałymi wrakami nadal da się sterować (D5).
- Lotki i ster kierunku słabną poniżej 100 km/h jak kwadrat prędkości. Ster kierunku przy dużej prędkości sztywnieje według `pitchAuthorityCurve`.
- `pilotWounded` usunięty. Znacznik PILOT na sylwetce HUD zostaje: pokazuje, że kabina jest bliska zniszczenia.
- HUD przestał radzić „lotki sztywne, zwolnij” przy małej prędkości, gdzie lotki są słabe, a nie sztywne. Ta sama pomyłka zdejmowała gaz
  asowi w wolnym zakręcie. Po utracie skrzydła podpowiedź mówi „bez skrzydła stery nie działają”.
- `aimNearYawGain` Zero 1,5 → 2: sztywniejszy ster kierunku wydłużał ustalenie celu 5° w bok przy 550 km/h do 3,02 s (limit 3 s), teraz 2,90 s.

**Regresja:**
- Klient–serwer bez strat: poniżej 0,05° także dla uszkodzonego samolotu i korkociągu (dwa nowe scenariusze sondy). Nowego ukrytego stanu nie ma.
- Asy: 0 rozbić o ziemię na 720 walk (ziarna 1–120, trzy pary). Celność botów na wszystkich poziomach zmieniła się najwyżej o 8 %.
- Złote testy bez zmian.

**Sprostowanie do „Wyniku L4”: ok. 22 z 34 „zwycięstw” asa w Spitfirze nad Zero to zderzenia, w których giną obaj.** Policzone osobno
(80 walk, ziarna 1–40):

| Para | L4: wygrane, zderzenia, bez rozstrzygnięcia | L5 |
|---|---|---|
| Spitfire : Zero | 12 : 45, 22, 1 | 9 : 46, 22, 3 |
| Bf 109 : Zero | 3 : 55, 0, 22 | 3 : 52, 2, 23 |
| Spitfire : Bf 109 | 15 : 17, 4, 44 | 14 : 21, 2, 43 |

L5 nie zmienia więc wyniku walk asów poza szumem, ale co czwarta walka Spitfire–Zero kończy się zderzeniem mimo unikania kolizji u asa.
Przyczyny nie badałem. Zwycięstwa z L2 i L3 mogły być liczone tak samo.

**Ograniczenia:**
- Po utracie **obu** skrzydeł naraz (przekroczenie Vne) wrak spada z 2000 m do 26 s, bo traci więcej prędkości na oporze. Kryterium dotyczy jednego skrzydła.
- Ustawianie się nosa do toru lotu nadal nie słabnie z prędkością, więc pełne S przy 20 km/h podnosi nos o kilkanaście stopni. Dokładnie w bezruchu ster
  wysokości nie działa. U9 dotyczyło lotek i steru kierunku, dlatego tego nie ruszałem.

**Sprawdzone w przeglądarce** (Spitfire, serwer z wymuszonym uszkodzeniem): ze skrzydłem i ogonem na poziomie 2 samolot trzyma poziom z przechyłem ok. 6,5°,
wrak wiruje średnio 134°/s mimo pełnej kontry i z 803 m spada w 15 s, bez błędów na stronie. Kamera kołysze się wtedy razem z wrakiem.

### L6. Ujemne G, hamowanie śmigłem, zamknięcie (U10, U11)
**Zakres:** redout, przerywanie silnika (także u botów, D4), `idlePropCd`, HUD (komunikat o przerywaniu), dźwięk silnika przy przerwie; pełny raport przed/po
(jak `fizyka-v2-baseline.md`), pomiary w przeglądarce, aktualizacja `fizyka-lotu.md`.
**Kryteria:** Bf 109 zachowuje ciąg przy −2 G, Spitfire i Zero tracą go po ustawionym czasie; wszystkie testy L1–L5 zielone.

#### Wynik L6 (2026-12-25)
Kryteria spełnione, protokół v10 bez zmian. **Deploy frontu i backendu razem.** 1058 testów zielonych. To był ostatni etap v3.

| Kryterium | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Silnik gaśnie po (od pierwszego ujemnego G) | **1,0 s** | nigdy, także przy −2,2 G | **1,0 s** |
| Pełna moc wraca po powrocie do dodatniego G | 1,0 s | – | 1,0 s |
| Pełne wypchnięcie, 10 s: szczyt → utrzymywane | −3,8 → −2,2 G | −3,8 → −2,2 G | −3,4 → −1,6 G |
| Obraz zaczyna czerwienieć po | 1,1 s | 1,1 s | 1,5 s |
| 450 → 250 km/h ze zdjętym gazem, przed → po | 55 → **39 s** | 56 → **40 s** | 50 → **37 s** |

**Do decyzji usera: zwykła beczka też gasi silnik.** W beczce z klawiatury samolot jest na plecach przy −1 G, przy 300 km/h przez ok. 2,5 s.
Koszt energii w km/h IAS:

| | Spitfire przed → po | Zero przed → po | Bf 109 |
|---|---|---|---|
| 1 beczka z 300 km/h | 1 → 9 | 3 → 11 | 0 |
| 1 beczka z 400 km/h | 3 → 19 | 64 → 119 | 2 |
| 3 beczki z 400 km/h | 59 → **124** | nie kręci trzech | 49 |

Dla Spitfire'a przekracza to cel z v2 (40–60 km/h za trzy beczki). Zostawiłem próg 0 G, bo tak brzmi D4 i tak działał gaźnik pływakowy.
`cutBelowG` −1,05 w dwóch JSON-ach daje darmowe beczki, ale wtedy silnik nie gaśnie też w locie na plecach, tylko przy mocnym pchnięciu.
Próg −0,5 pomaga niewiele.

**Co się zmieniło:**
- `physics/engine-feed.ts`: zapas w komorze gaźnika (sekcja `carburettor` w JSON). Moc spada od połowy czasu, więc krótkie pchnięcie nic nie kosztuje.
- Ujemne G ma własną rezerwę pilota (`redoutOnsetG`, `redoutToleranceGS`). Próg −1,5 G, więc lot odwrócony nie męczy.
- Śmigło bez mocy hamuje: `idlePropCd` 0,010 / 0,0125 / 0,008 (Spitfire / Bf 109 / Zero), proporcjonalnie do pola tarczy śmigła względem skrzydła.
  Zanika do zera przy 15 % gazu. Dotyczy też pustego baku i zniszczonego silnika, ale nie wraków, bo tam śmigło stoi.
- HUD: „SILNIK PRZERYWA — UJEMNE G” i czerwony wiersz gazu, „CZERWIENIENIE OBRAZU — PRZESTAŃ PCHAĆ”, czerwona winieta. Silnik w głośnikach przerywa.
- Cudzy silnik nie przerywa w dźwięku: snapshot tego nie niesie, a protokół miał zostać bez zmian.

**Regresja:**
- Klient–serwer bez strat: poniżej 0,05° także w nowym scenariuszu „wypchnięcie”. Pominięcie zapasu w gaźniku albo rezerwy ujemnego G
  w `HiddenPilotState` wywraca 7 i 6 testów.
- Asy: 0 rozbić o ziemię na 720 walk (ziarna 1–120). Silnik przerywa im przez 1–3 % czasu walki.
- Celność botów bez zmian w granicach szumu.
- Testy beczek z v2 liczą teraz opór lotek na wariancie z wtryskiem, a koszt przerwy ma osobny test. Pełna beczka Zero przy 400 km/h trwa 25,6 s
  zamiast 34,6 s: samolot bez mocy zwalnia i odzyskuje lotki.

| Pojedynki asów, 240 walk na parę | wygrane | zderzenia | bez rozstrzygnięcia |
|---|---|---|---|
| Spitfire : Zero | 26 : 127 | 55 | 32 |
| Bf 109 : Zero | 6 : 140 | 3 | 91 |
| Spitfire : Bf 109 | 72 : 58 | 4 | 106 |

Na wspólnych 80 walkach z L5 różnice są w granicach szumu, poza Spitfire–Bf 109: 20 : 21 zamiast 14 : 21, i Spitfire–Zero, gdzie nierozstrzygniętych jest 14 zamiast 3.
Boty nie korzystają z ucieczki Bf 109 nurkowaniem, więc o jej sile powie dopiero playtest.

**Sprawdzone w przeglądarce** (skrypt wejścia, trzy samoloty): silnik gaśnie po 0,98 s, czerwienienie od 1,07 / 1,12 / 1,43 s, tak jak w harnessie, bez błędów
na stronie. Hamowanie 425 → 359 km/h trwało 12,0 s wobec 10,1 s w locie poziomym z harnessu, bo samolot stracił przy tym 38 m. Dźwięku nie słyszałem.

**Źródła i założenia.** Przerywanie potwierdzają źródła dla obu samolotów. Czas przerwy Merlina, 1,5 s, znalazłem tylko w jednym artykule (Hagerty). Czasy 1 s i 1 s
są więc strojeniem w widełkach planu, dla Zero przyjęte takie same. Na wielkość oporu śmigła i czas do czerwienienia obrazu liczb nie znalazłem.

**Drobna korekta:** Vmax Bf 109 na 7600 m wynosi od L4 535 km/h, a nie 543 jak w „Wyniku L2”.

## 7. Playtest po etapach

| Po etapie | Na co patrzeć |
|---|---|
| L1 | Czy obraz szarzeje później i płynniej? Czy w przeciągnięciu zniknęło drganie? |
| L2 | Czy WEP czuć w wirażu i wznoszeniu? Czy zdjęcie gazu działa przy małej prędkości? |
| L3 | Czy nos staje na celu bez kołysania? Czy celowanie nie jest zbyt łatwe? Czy boty nie zrobiły się zbyt celne? |
| L4 | Czy granicę zakrętu czuć po drganiach? Czy klawiatura nadal daje przyjemnie walczyć? |
| L5 | Czy strata skrzydła wygląda jak strata skrzydła? Czy kołysanie kamery w korkociągu nie męczy? Czy uszkodzonym samolotem da się wrócić do walki? |
| L6 | Czy przerywanie silnika jest zrozumiałe, także w dźwięku? Czy utrata mocy w beczce nie przeszkadza? Czy ucieczka Bf 109 nurkowaniem nie jest zbyt skuteczna? |

## 8. Czego nie zmieniamy

- **Architektura** (siły fizyczne + obroty kinematyczne) zostaje. Wszystkie poprawki mieszczą się w tym modelu.
- **`clMax`** zostaje, choć jest hojny: Spitfire ma 1,85, a NACA zmierzyło w zakrętach z klapami schowanymi 1,23. Wartość pilnuje prędkości
  przeciągnięcia 117 km/h i zakrętów wszystkich trzech samolotów. Zmiana przestroiłaby całą grę. To świadome odstępstwo, do dopisania w §3 dokumentu v2.
- **Vne, krzywe lotek i steru wysokości, klapy, uzbrojenie i odporność** zostają.
- **Zakręt Zero 15 s** zostaje, jak ustalono w R4.

## 9. Ryzyka

1. **Straty pakietów.** Serwer powtarza lub pomija input, gdy kolejka jest pusta albo za długa, więc ukryte stany mogą się chwilowo rozjechać.
   Rezerwa G sama wraca do zgodności, a przeciągnięcie jest krótkie, ale L1 trzeba sprawdzić także na łączu ze stratami.
2. **Bezwładność a kołysanie.** Opóźnienie beczki z L4 może przywrócić przestrzeliwanie naprawione w L3. Dlatego testy L3 wchodzą do kryteriów L4.
3. **Boty korzystają z każdej poprawki.** Lepszy instruktor to celniejsze boty na wszystkich poziomach. Kryterium celności w L3 jest obowiązkowe.
4. **Balans.** WEP w wirażu wzmacnia Spitfire'a i Bf 109, a Zero go nie ma. Po L2 sprawdzić pojedynki Zero z pozostałymi.
5. **Prototypy to nie implementacja.** Liczby „po” pochodzą z uproszczonych sond, a tabele ciągu z rachunku analitycznego. Ostateczne wartości poda dopiero harness w danym etapie.

## 10. Jak mierzono

Sondy uruchamiały kod gry bez modyfikacji repozytorium: `pilotStep`, `Instructor`, `stepWreckPiloted`, prawdziwy `Predictor` i `GameRoom`. Krok 1/60 s.

- **U1:** serwer i klient w jednym procesie, stałe opóźnienie, snapshoty 30 Hz, bez strat, jitteru i kwantyzacji pakietu; Spitfire na 3000 m.
- **U2:** zawrót 180° na 1000 m, przechył jak w `turn180Test`; pełne S włączane po osiągnięciu 80 % docelowego przechyłu.
- **U4:** 2 s lotu na wprost, potem skok celu; cel nieruchomy, gaz 0,8, 2500 m. Człowiek z myszą częściowo koryguje kołysanie, więc w grze bywa ono mniejsze.
- **U5:** `GameRoom`, dwa asy, ziarna 1–10, trzy pary samolotów w obu ustawieniach, limit 200 s.

**Nie sprawdzono w przeglądarce:** odczuć z gry, dźwięku i drgań kamery. Zgodność przeglądarki z harnessem potwierdzały etapy R0–R4.

## 11. Źródła

- NACA WR L-353, Vensel i Phillips, *Stalling Characteristics of the Supermarine Spitfire VA Airplane*, 1942:
  <https://ntrs.nasa.gov/citations/19930092581>. Ostrzeganie drganiami, przebieg przeciągnięcia, Clmax w zakręcie, opóźnienie lotek.
- Zestawienie prób Spitfire I i Bf 109 E (RAE, A&AEE, Messerschmitt): <https://www.rafjever.org/spitfire.htm>.
  Zysk z +12 lb i jego zakres wysokości, zakręty 19 i 25 s, limity nurkowania 450 i 466 mph, ujemne G.
- Próby zdobycznego A6M2, prędkości na wysokościach: <https://www.pearlharboraviationmuseum.org/?p=21477>.
  Źródło wtórne; autorzy zaznaczają, że samolot nie był w idealnym stanie.
- Gaźnik pływakowy Zero i sztywne lotki powyżej 200 węzłów: <https://migflug.com/afterburner/akutan-zero-koga-captured-a6m-zero-1942-test-flights/>.
- Czas przerwy Merlina (1,5 s): <https://www.hagerty.co.uk/articles/how-engineer-beatrice-shilling-saved-the-spitfire/>.
- Przerywanie Merlina i ogranicznik RAE (w jednostkach do marca 1941): <https://en.wikipedia.org/wiki/Miss_Shilling%27s_orifice>.

Raport NACA przeczytałem w oryginale (rozdziały o przeciągnięciu); pozostałe pozycje znam z wyciągów i streszczeń, nie z pierwotnych raportów.

**Nie udało się potwierdzić:** prędkości Bf 109 E na 6000 m, tabeli prędkości Spitfire'a P7280 na wysokościach, zakresu wysokości Notleistung
w Bf 109 ani czasu, po którym Merlin zaczynał przerywać przy ujemnym G.
