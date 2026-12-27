# Projekt fizyki lotu — model hybrydowy simcade

Dokument nadrzędny dla faz 1–3. Cel: model, który **zachowuje się** jak samolot z 1940 r.
(energia, przeciągnięcie, charakterystyki zależne od prędkości i wysokości), ale którego
**parametry strojenia mapują się 1:1 na odczucia pilota** i który jest debugowalny.

## 1. Dlaczego nie pełne 6DoF momentowe (lekcja z opus4-7)

W poprzednim projekcie zaimplementowano klasyczny model momentowy: tabele Cl/Cd/Cm,
momenty od sterów, pochodne tłumienia (Cmq, Clp, Cnr), RK4 @ 120 Hz. Wynik:

- model przeszedł testy fizyczne, ale **czucie lotu strojono pośrednio** — żeby zmienić
  szybkość przechylania trzeba było żonglować `aileronCoeff` ↔ `Clp`, których wpływ
  jest sprzężony i nieintuicyjny („dobrane na oko" — cytat z notatek projektu);
- każdy błąd w układach odniesienia (force=world, torque=body, własna konwencja osi)
  objawiał się jako „dziwne latanie" bez śladu, gdzie szukać przyczyny.

**Decyzja: rotacja samolotu NIE wynika z momentów aerodynamicznych.** Momenty to jedyna
część pełnego modelu, której gracz nie czuje bezpośrednio — czuje ich *skutek*: prędkości
kątowe i dostępne przeciążenie. Modelujemy więc skutek wprost.

Ścieżka rozbudowy (backlog): model momentowy można dodać później per-oś (np. najpierw pitch),
bo koperta osiągów z tego dokumentu definiuje dokładnie, jakie zachowanie ma być zachowane.

## 2. Architektura modelu w jednym akapicie

**Translacja jest w pełni fizyczna**: na punkt materialny działają siła nośna, opór
(pasożytniczy + indukowany), ciąg i grawitacja; całkowanie semi-implicit Euler @ 60 Hz.
**Rotacja jest kinematyczna**: input gracza (przez warstwę „instruktora") zadaje prędkości
kątowe, ale obcięte przez **kopertę osiągów** zależną od prędkości, wysokości i energii
(dostępne G, krzywa roll rate vs IAS, utrata sterowności przy przeciągnięciu). Sprzęgło
między rotacją a translacją: zadane przeciążenie → współczynnik siły nośnej → siła nośna
zakrzywia tor + opór indukowany zjada energię. Przeciągnięcie = zadany Cl przekracza Cl_max.

To jest dokładnie ten podział, który stosują simcade'y: fizyka tam, gdzie decyduje
o taktyce (energia, zakręty, nurkowania), parametryzacja tam, gdzie decyduje o czuciu.

## 3. Konwencje (obowiązują w całym projekcie — niezmiennik nr 1 w CLAUDE.md)

- **Jednostki**: SI wewnątrz (m, m/s, kg, N, rad). Konwersje (km/h, stopy, °) tylko w HUD.
- **World frame**: Three.js — +Y w górę, prawoskrętny.
- **Body frame**: zgodny z glTF — **+Z = nos, +Y = góra kadłuba, +X = lewe skrzydło**.
- Dostęp do osi tylko przez helpery z `shared/src/math/frame.ts`:
  `getForward(q)`, `getUp(q)`, `getRight(q)` (right = -X), z testami jednostkowymi
  sprawdzającymi wszystkie cztery podstawowe orientacje.
- Stan samolotu (`PlaneState`): `position: Vector3` (world), `velocity: Vector3` (world),
  `orientation: Quaternion`, `angularRates: {pitch, roll, yaw}` (body, rad/s — kinematyczne),
  `throttle: 0..1`, pomocnicze: `iasMs`, `loadFactor`, `stalled`.

## 4. Atmosfera i prędkości

- Gęstość (ISA, troposfera): `ρ(h) = 1.225 · (1 − 2.2558e-5·h)^4.2559` [kg/m³]
- Ciśnienie dynamiczne: `q = ½ · ρ · V²`
- **IAS vs TAS**: `IAS = TAS · sqrt(ρ/ρ0)`. HUD pokazuje IAS; koperta sterowności liczy się
  z IAS (tak czuje to pilot), osiągi silnika z wysokości. To daje za darmo poprawne
  zachowanie „na wysokości samolot jest szybszy po TAS, ale stery miękną".

## 5. Siły (translacja)

Każda siła ma własną funkcję `(state, plane) => Vector3` i własną strzałkę debug w 3D.

### 5.1 Siła nośna
- Zadane przeciążenie `n` przychodzi z instruktora (rozdz. 7), obcięte do `n_avail` (rozdz. 6.1).
- Wymagany współczynnik: `Cl = n · m · g / (q · S)`; obcięty do `Cl_max` z konfiguracji.
- Kierunek: prostopadle do wektora prędkości, w płaszczyźnie symetrii samolotu:
  `liftDir = normalize(up − v̂ · dot(up, v̂))`, gdzie `up = getUp(orientation)`.
- `L = q · S · Cl` wzdłuż `liftDir`. Przy locie odwróconym/nożowym wzór działa bez przypadków specjalnych.

### 5.2 Opór
- Biegunowa oporu: `Cd = Cd0 + K · Cl² + dragHighClK · Cl⁴ + postStallCdAdd · depth + Cd_ctrl + Cd_śmigła`,
  gdzie `K = 1/(π · e · AR)`.
  - `K · Cl²` — opór indukowany (biegunowa paraboliczna).
  - `dragHighClK · Cl⁴` — **zagięcie biegunowej przy wysokim Cl** (kalibracja 2026-06-26):
    znikome przy małym Cl (V_max/wznoszenie/nurkowanie nietknięte), istotne w ciasnym
    zakręcie. Stałe K zaniżało opór wysokiego Cl → zakręty „za tanie" energetycznie
    (samoloty trzymały energię w ciasnym manewrze zbyt dobrze).
  - `postStallCdAdd · depth` — **opór oderwania** (v3 L4), proporcjonalny do głębokości przeciągnięcia z 6.5.
    Zastąpił `dragStallK`, który nigdy nie działał: do modułu oporu trafiało żądanie już obcięte do Cl_max.
  - `Cd_ctrl = ctrlDragK.aileron · δa + ctrlDragK.rudder · δr + ctrlDragK.slip · (β/3,5°)²` — **opór manewrowy sterów**
    (v2 R1, §6.1 rekalibracji): wychylenie lotek/steru kosztuje energię. `δa = |roll po
    kopercie| / szczyt krzywej rolla` (REALNE wychylenie — sztywnienie lotek samo redukuje
    δa przy dużej IAS, więc Zero „betonem lotek" nie płaci podwójnie), `δr` znormalizowane
    jak w `keyboardDemands`. Rząd: pełna lotka ≈ +15–25 % Cd0 (3 beczki z 400 km/h zjadają
    ~40–60 km/h IAS). Dodawany do biegunowej w `dragForce(..., cdExtra)`; `pilotStep` liczy
    `ctrlCd` z `rollClamped`, nie z `angularRates.roll` (tam siedzi wing-drop/damage bias).
  - `ctrlDragK.slip · (β/3,5°)²` — **opór kadłuba ustawionego bokiem** (2026-12-27); `β` to ślizg, nasycony przy 3,5°
    (`FULL_RUDDER_SLIP_DEG`, tyle daje w tym modelu pełny ster kierunku). Prawdziwy ślizg jest większy: w próbach NACA
    Spitfire'a VA (L-334, 1942) kopnięcie steru przy 380 km/h dawało do 15°. Z nachylenia przechyłu w ustalonym ślizgu (rys. 31)
    wychodzi `CY_β ≈ 0,28/rad`, a stąd szacunek oporu `≈ 0,30 · β²`, czyli przy 10° ok. 45 % Cd0. Pełny ster kosztuje przy
    400 km/h ok. 2 km/h na sekundę (wcześniej niecały 1). Liczy się ślizg, a nie wychylenie steru: wersja z wychyleniem prawie
    podwajała koszt szerokich ruchów myszą, bo instruktor używa steru także do celowania.
  - `Cd_śmigła = idlePropCd · max(0, 1 − gaz_ef / idlePropThrottle)` — **śmigło bez mocy hamuje** (v3 L6). `gaz_ef` zawiera uszkodzenia,
    pusty bak i pusty gaźnik, więc hamuje też silnik zgaszony. We wraku śmigło stoi i członu nie ma.
- `D = q · S · Cd` przeciwnie do `v̂`.
- Opcjonalnie (faza 3, jeśli nurkowania będą „za bezpieczne"): narost Cd0 powyżej
  ~0.65 Ma (uproszczone ściśliwości) — daje historyczny limit prędkości nurkowania.

### 5.3 Ciąg
- Moc silnika: `P(h) = P0` do wysokości pełnej mocy sprężarki `h_fth`, powyżej `P0 · ρ(h)/ρ(h_fth)`
  (prosty model — FALLBACK, gdy JSON nie ma `powerCurve`).
- **Krzywa mocy `powerCurve` (v2 R4, §6.6):** odcinkowa `[[hM, frac]…]` (interpolacja liniowa,
  jak `rollRateCurve`) zastępuje prosty model tam, gdzie istnieje: `P(h) = P0 · frac(h)`. Rozprzęga
  Vmax SL od Vmax na wysokości (prosty model sprzęgał oba jednym knobem `h_fth` → „hojne SL").
  Kalibracja per silnik: niższy `frac` przy SL, szczyt przy wysokości krytycznej. Ostatni punkt krzywej
  = wysokość krytyczna, wyżej moc spada ∝ ρ (v3 L2). `P0` = moc **bojowa** (przelotowa); WEP dokłada osobno (§13.2).
- `T = min(T_static · (P/P_SL)^(2/3) · (ρ/ρ0)^(1/3), η · P / max(V, V_eps))`, gdzie `P = P(h) · throttle` (z WEP i uszkodzeniami),
  a `P_SL` to moc bojowa przy ziemi. Limit usuwa osobliwość przy V→0; skaluje się jak ciąg śmigła w miejscu (teoria strumienia),
  więc gaz i WEP działają przy każdej prędkości (v3 L2, wcześniej limit był stały).
  `η` (sprawność śmigła) STAŁE 0,8 — brak modelu spadku η z wysokością to udokumentowane
  ograniczenie point-mass (D1): czas do 6000 m optymistyczny dla Spit/Zero (§6.6 rekalibracji).
- Pusty bak i gaźnik opróżniony ujemnym G (§13.7) odejmują gaz: `effectiveThrottle` w `physics/engine-feed.ts`.
- Kierunek: `getForward(orientation)`.

### 5.4 Grawitacja
- `(0, −m·g, 0)` world. Koniec.

### 5.5 Kąt natarcia (pochodny, nie całkowany)
- `α_implied = Cl / Clα` (zakres liniowy; `Clα` z konfiguracji, typowo ~5.0 /rad).
- Używany do: progu przeciągnięcia (`α_implied > α_stall`), buffetu w HUD,
  delikatnego odchylenia nosa od wektora prędkości (czysto wizualne, rozdz. 6.4).

## 6. Koperta osiągów i rotacja (kinematyczna)

### 6.1 Dostępne przeciążenie
- `n_avail = q · S · Cl_max / (m · g)` — fizyczny limit z prędkości.
- `n_max_struct` (np. 8 G) i `n_min` (np. −4 G) — limity z konfiguracji.
- Efektywnie: `n = clamp(n_demand, n_min, min(n_avail, n_max_struct))`.
- Zadany pitch rate wynika z n: `ω_pitch = (n − cos(γ_bank_comp)) · g / V` (zakręt ustalony);
  w praktyce: pitch rate = ten wzór, a HUD pokazuje G — strojenie przez `n_max`, nie przez rad/s.

### 6.2 Roll rate
- Krzywa `rollRate(IAS)` zadana 3–4 punktami w konfiguracji JSON (interpolacja liniowa):
  niska przy małej IAS (mało siły na lotkach), szczyt przy ~350–450 km/h, spadek przy
  wysokiej IAS (sztywność drążka — charakterystyczne dla epoki!).
- To JEST parametr strojenia i parametr balansu (Bf 109 vs Spitfire) — żadnych współczynników pośrednich.
- Poniżej `controlFadeKmh` (100 km/h) tempo maleje jak IAS², do zera w bezruchu (v3 L5): krzywa opisuje tylko sztywnienie od góry,
  a poza zakresem trzyma wartość brzegową. O sztywność lotek pytać `aileronStiffnessFrac` (przy małej prędkości zawsze 1), nie
  stosunkiem do szczytu krzywej: słabe lotki przy małej prędkości wymagają gazu, a nie jego zdjęcia.

### 6.3 Yaw
- Mały zadawany rate (klawisze/rudder) + **automatyczna koordynacja**: składowa boczna
  prędkości w body frame wygaszana ze stałą czasową (`sideslipDamping`). Ślizg istnieje
  chwilowo (strzelanie z wyprzedzeniem!), ale samolot naturalnie „idzie za nosem".
- **Limit autorytetu** (`sideslipMaxAccelG`, lekcja z fazy 3): korekta na tick obcięta do
  realnego przyspieszenia od siły bocznej kadłuba. Bez limitu tłumik działa jak nieskończony
  ster — w przechyleniu „zawraca" grawitacyjne opadanie toru w górę (artefakt zoom climbu).
  |v| nie jest renormalizowane: ubytek energii = opór ślizgu.
- **Feed-forward koordynacji zakrętu** (w pipeline pilotStep): w przechyleniu grawitacja
  zagina tor bokiem względem płaszczyzny symetrii z przyspieszeniem g·sinφ; nos dostaje
  yaw rate = −g·right.y/V, inaczej w zakręcie ustalonym powstaje trwały ślizg, którego
  tłumik (z limitem!) nie nadgoni.
- **Skuteczność steru kierunku** (`maxYawRateRadS`, v3 L5): `maxYawRateDegS · max(zanik jak lotki, rudderWashFrac · gaz · moc)
  · pitchAuthorityCurve(IAS)`. W bezruchu działa więc tylko w strumieniu pracującego śmigła (połowa pełnego tempa), a przy dużej
  prędkości sztywnieje jak ster wysokości (600 km/h: 7,5 / 5,6 / 3,6°/s zamiast 10).

### 6.4 Spójność nos↔tor lotu
- Nos podąża za wektorem prędkości plus `α_implied` (weathervaning ze stałą czasową
  `alignTau` ~0.3–0.6 s). Dzięki temu atak/tor nigdy się nie rozjeżdżają o nierealne kąty,
  a stała czasowa daje wrażenie bezwładności bez całkowania momentów.
- Tempo korekty obcięte do `weathervaneMaxRateDegS` (~120°/s): przy odwróceniu wektora
  prędkości (tailslide po świecy) błąd ~180° dawałby z samego kąt/τ snap ~450°/s —
  z limitem przewrót nosa jest płynny.

### 6.5 Przeciągnięcie
- Próg: `n_demand > n_avail` (równoważnie `α_implied > α_stall`).
- Skutki, narastająco: (1) buffet — drganie kamery + ostrzeżenie HUD ~10% przed progiem,
  (2) Cl obcięty do Cl_max → nośna nie utrzymuje toru: tor (a za nim nos) opada mimo
  ciągnięcia, (3) opór oderwanych strug zjada prędkość, (4) sterowność lotek spada do 50–60 %, (5) wing drop:
  powolny przewrót po 2–2,5 s trzymania, do opanowania lotkami. Strona wynika ze stanu w chwili wejścia (v3 L1): opada skrzydło
  przeciwne do kierunku ślizgu, bez ślizgu niższe, a w locie symetrycznym decyduje moment śmigła.
  Bez losowania, bo klient odtwarza przeciągnięcie przy każdym snapshocie i musi trafić w tę samą stronę.
- **Głębokość przeciągnięcia `depth`** 0..1 (v3 L4) narasta ze stałą `onsetTauS` 0,3 s i zanika z `recoveryTauS` 0,5 s; skaluje
  skutki (3)–(5). Samolot uchodzi za przeciągnięty od 0,35, więc wyjście po oddaniu steru trwa ok. 0,5 s. Nośna zostaje na
  Cl_max: karą za S do oporu jest energia, nie wolniejszy zakręt (decyzja D2). Żądanie ogranicza też zmęczenie pilota (6.6).
- **Brak wymuszonego (skryptowanego) opadania nosa i auto-wyprowadzenia** (decyzja 2026-06-14):
  samolot ma naturalnie tracić sterowność, a wyprowadzenie jest zadaniem gracza. Nos opada
  sam, bo obcięty Cl nie zakrzywia toru w górę — nie dokładamy do tego żadnego „autopilota"
  (poprzednio maszyna wymuszała pitch-down ~12°/s, co samo wyprowadzało z przeciągnięcia).
- Progi (buffet/stall) działają na |Cl wymaganym| — przeciągnięcie ujemne (pchanie)
  wykrywane symetrycznie (uproszczenie simcade: symetryczny zakres Cl).
- Wyjście: oddać drążek / skierować nos w dół i nabrać prędkości — klasyczna procedura;
  trzymanie ciągnięcia utrzymuje przeciągnięcie (mush), bo n siedzi na n_avail.
- Pełny korkociąg: backlog (faza 22 ma uproszczony po utracie skrzydła).

### 6.5a Bezwładność ciągnięcia i beczki (v3 L4)
- Nadwyżka n ponad lot po prostej i tempo beczki dochodzą do żądania ze stałymi `pitchResponseTauS` i `rollResponseTauS`
  (0,13–0,18 s). Filtrowana jest nadwyżka, nie całe n, bo składowa równoważąca grawitację zmienia się z przechyłem.
- Oba stany leżą w `PlaneState` i `HiddenPilotState`. Na zakręt ustalony nie wpływają, wydłużają tylko wejście w manewr.

### 6.6 Tolerancja przeciążenia pilota (G-LOC, decyzja 2026-06-14)
- Problem: koperta (6.1) ogranicza n tylko strukturalnie (`n_max`) i aerodynamicznie
  (`n_avail`). Bez limitu fizjologicznego dało się TRZYMAĆ `n_max` (8 G) dowolnie długo —
  „max zawracanie" (klawisz S + przechylenie) było za mocne, a utrata energii (poprawna!)
  go nie dyscyplinowała (weryfikacja: trzymane 8 G dawało 360° w ~9 s).
- Model (`physics/g-load.ts`, maszyna obok `StallMachine`): pilot Bitwy o Anglię bez
  kombinezonu szarzeje ~4 G, a UTRZYMYWANIE wysokiego G prowadzi do utraty wzroku.
  Trzymamy malejącą **rezerwę** [0..1]:
  - SUFIT dodatniego n = `onsetG + reserve·(n_max − onsetG)` — świeża rezerwa → `n_max`
    (zakręt INSTANTANEOUS zachowany), pusta → `onsetG`.
  - Rezerwa ZAWSZE częściowo wraca (`recoveryRatePerS`), a nadwyżka G ją zżera
    (`(n − onsetG)/toleranceGS`). Równowaga przy trzymanym wysokim G to TRWAŁE CZĘŚCIOWE
    szarzenie (sufit ≈ `onsetG + recoveryRatePerS·toleranceGS`, dla Spitfire ~5 G),
    NIE pełna ślepota — uniknięty artefakt „czerni na zawsze" przy suficie zatrzaśniętym
    na `onsetG`.
  - `blackoutFactor` 0..1 (narasta poniżej `greyoutReserve`) steruje wygaszaniem obrazu
    w kliencie (tunel, krycie capowane < 1).
- **Ujemne G (redout, v3 L6)** działa lustrzanie z osobną rezerwą: granica = `redoutOnsetG + reserve·(n_min − redoutOnsetG)`, zużycie
  `(redoutOnsetG − n)/redoutToleranceGS`, a obraz czerwienieje (`redoutFactor`). Próg −1,5 G, więc sam lot odwrócony nie męczy; trzymane
  pchnięcie ustala się przy ok. −2,2 G. Tempo odbudowy i próg efektu wspólne z dodatnim G. Oba limity wpięte w `pilotStep` PO kopercie, PRZED siłą nośną; działają na gracza I boty.
- Złote testy osiągów (zakręt ustalony ~2.7 G, wznoszenie, V_max) są pod `onsetG` →
  nietknięte. Regresja: `playerMaxTurnTest` (chwilowe ~8 G, utrzymywane ≤ ~5 G + greyout).

## 7. Instruktor (mouse-aim, wzorzec War Thunder)

Warstwa między inputem a kopertą. Gracz myszą wskazuje punkt na sferze wokół samolotu;
instruktor zamienia to na `n_demand`, `rollRate_demand`, `yaw_demand`:

1. Błąd kątowy nos→cel rozłożony na składową w płaszczyźnie symetrii i poprzeczną.
2. Strategia **bank-and-pull**: jeśli składowa poprzeczna > próg — najpierw przechyl
   (roll proporcjonalny do błędu, ograniczony krzywą 6.2), potem ciągnij (n proporcjonalne
   do błędu w płaszczyźnie, ograniczone 6.1).
3. Regulator P z nasyceniem wystarcza (rates są kinematyczne — nie ma oscylacji typowych
   dla PID nad fizyką momentową). Parametry: `aggressiveness`, `bankThreshold`, `smoothing`.
   Od fizyki v3 (L3) punkty wyżej dotyczą celu dalekiego (od `aimFarDeg`). Blisko nosa (do `aimNearDeg`) instruktor robi skoordynowany
   zakręt, `φ = atan(V·ψ̇/g)`, a wzmocnienie ciągnięcia rośnie z prędkością; opis w `docs/fizyka-v3-poprawki.md`, „Wynik L3”.
   Od L4 beczka ma bezwładność, więc regulator odejmuje kąt, o który samolot obróci się jeszcze po cofnięciu lotek.
4. Klawiatura (WSAD/QE) omija instruktora: bezpośrednie żądania rate'ów (nadal przez kopertę).
5. **Boty używają dokładnie tego interfejsu** (cel + throttle) — nie umieją złamać koperty.

## 8. Całkowanie i pętla

- Stały krok `dt = 1/60 s`, akumulator czasu, semi-implicit Euler:
  `v += a·dt` najpierw, potem `p += v·dt`; orientacja: `q ← q · Δq(ω·dt)`, normalizacja co tick.
- Render interpoluje między dwoma ostatnimi stanami fizyki (alpha z akumulatora).
- Strażnik NaN (dev): walidacja pól stanu po każdym ticku; wyjątek z dumpem stanu+inputu.

## 9. Parametry samolotu — schema JSON (`shared/src/planes/*.json`)

> **Aktualizacja 2026-06-15 — konwersja na Mk IIa.** Wysyłana konfiguracja to
> `spitfire-mk2.json` (Spitfire Mk IIa, Merlin XII, +12 lb). Płatowiec, lotki,
> aerodynamika i uzbrojenie (8× .303) identyczne jak Mk IA — zmiany względem
> tabeli niżej: `massKg` 2744 → **2799** (6172 lb, cięższy zespół napędowy),
> `name` → „Spitfire Mk IIa". `enginePowerW`/`fullThrottleHeightM` bez zmian:
> pik mocy Merlin XII przy +12 lb ≈ Merlin III. Tabela poniżej = baseline
> kalibracji Mk IA z fazy 3.

| Pole | Znaczenie | Spitfire Mk IA, +12 lb (po kalibracji fazy 3) |
|---|---|---|
| `massKg` | masa | 2744 (6050 lb, próby N.3171) |
| `wingAreaM2` | powierzchnia S | 22.5 |
| `aspectRatio` | AR (do K) | 5.61 |
| `oswaldE` | e (do K) | 0.87 (k≈1.15, Ackroyd/Salisbury) |
| `cd0` | opór pasożytniczy | 0.020 (Collar/RAE 1940) |
| `dragHighClK` | zagięcie biegunowej przy wysokim Cl (człon Cl⁴) | 0.0026 (kalibracja energii ciasnego zakrętu 2026-06-26) |
| `clMax` | maks. wsp. nośnej | 1.85 (gameplay: stall 117 km/h przy 2744 kg) |
| `clAlphaPerRad` | nachylenie Cl(α) | 5.0 |
| `enginePowerW` | P0 | 977000 (1310 KM, Merlin III @ +12 lb) |
| `fullThrottleHeightM` | h pełnej mocy sprężarki | 3400 (9000 ft + ram) |
| `propEfficiency` | η | 0.8 (Collar) |
| `staticThrustN` | clamp ciągu (kalibruje wznoszenie) | 7700 |
| `nMaxG` / `nMinG` | limity przeciążeń | 8 / −4 |
| `rollRateCurve` | punkty [IAS km/h, °/s] (lotki płócienne: szczyt nisko, zapaść przy dużej IAS) | [[120,32],[240,80],[320,75],[480,40],[640,14]] |
| `controlFadeKmh` | IAS, poniżej której lotki i ster kierunku słabną jak IAS² (v3 L5) | 100 |
| `propEffect.rudderWashFrac` | część steru kierunku od samego strumienia śmigła (v3 L5) | 0.5 |
| `wreck.spinRateDegS` / `spinAileronAuthority` | korkociąg wraku bez skrzydła (v3 L5) | 140 / 0.1 |
| `damage.wingRollBiasFullFrac` | ściąganie uszkodzonego skrzydła jako część dostępnych lotek (v3 L5) | 0.45 |
| `alignTauS` | stała czasowa nosa | 0.4 |
| `pitchResponseTauS` / `rollResponseTauS` | bezwładność ciągnięcia i beczki (v3 L4) | 0.15 / 0.16 |
| `weathervaneMaxRateDegS` | limit tempa weathervaningu (tailslide) | 120 |
| `sideslipDampingS` | wygaszanie ślizgu | 0.5 |
| `sideslipMaxAccelG` | limit siły bocznej kadłuba | 0.3 |
| `stall.*` | buffet/lotki/wing drop, narastanie i opór przeciągnięcia (bez wymuszania nosa) | rozdz. 6.5 |
| `gTolerance.*` | tolerancja przeciążenia pilota / G-LOC (onsetG 4, toleranceGS 6, recoveryRatePerS 0.17, greyoutReserve 0.7 → sufit ~5 G) | rozdz. 6.6 |
| `gTolerance.redoutOnsetG` / `redoutToleranceGS` | tolerancja ujemnego G (v3 L6) | −1.5 / 4 |
| `carburettor.*` | gaźnik pływakowy: próg G, czas do zgaśnięcia, czas napełnienia (v3 L6); brak pola = wtrysk (Bf 109) | 0 / 1 / 2 |
| `idlePropCd` / `idlePropThrottle` | opór śmigła bez mocy i gaz, od którego znika (v3 L6) | 0.01 / 0.15 |
| `instructor.*` | parametry mouse-aim (aggressivenessPitch w G/rad!) | rozdz. 7 |

Wartości startowe = punkt wyjścia do strojenia, nie dogmat. **Żadna z tych liczb nie może
pojawić się w kodzie.**

## 10. Cele osiągów (kryteria akceptacji faz 2–3, potem 14)

Wartości przybliżone, wystarczające do gry; tolerancja ±8% o ile nie podano inaczej.

Spitfire w konfiguracji Bitwy o Anglię: 100 oktanów, +12 lb boost (decyzja z 2026-06-11 —
„dynamika myśliwca"; źródła: próby N.3171 A&AEE 1940, RAE 06.1940, Collar 1940,
Morgan & Morris BA 1640). Kolumna Bf 109 E-3 do rewizji źródłowej w fazie 14.

> **Aktualizacja 2026-06-15 — cele dla Mk IIa.** Złote testy
> (`testing/maneuvers.test.ts`) celują teraz w Mk IIa: V_max **~574 km/h
> (357 mph @ 17k ft, spec. Mk II)** mierzone na 5182 m, V przeciągnięcia
> **~118 km/h** (skala do 6172 lb), wznoszenie ~17 m/s (+12 lb; katalog.
> 2995 ft/min przy niższym ratingu). Pozostałe metryki bez zmian (ten sam
> płatowiec). Tabela Mk IA poniżej zachowana jako baseline.

| Metryka | Spitfire Mk IA (+12 lb) | Bf 109 E-3 (faza 19) |
|---|---|---|
| V_max na poziomie morza (TAS) | ~505 km/h (314 mph, RAE) | ~465 km/h |
| V_max na 5–6 km (TAS) | ~570 km/h (354 mph @ 18.9k ft) | ~555 km/h |
| V przeciągnięcia (IAS, czysty) | ~117 km/h (~73 mph @ 6050 lb) | ~125 km/h |
| Czas pełnego zakrętu 360° (niska wys., pełna moc) | ~17.5 s (było ~16; rekal. 2026-06-26, AFDU ~17-18 s) | ~23.5 s (było ~22) |
| Roll rate @ 350 km/h | ~70°/s | ~85°/s |
| Wznoszenie początkowe | ~17 m/s (+6¼ lb dawało 2820 ft/min) | ~15 m/s |
| Pułap praktyczny (wznoszenie < 2,5 m/s) | ~10,5 km (34 700 ft) | ~10 km |

## 11. Narzędzia (obowiązkowe; bez nich fazy 1–3 nie są „done")

1. **Strzałki sił 3D** (faza 1): osobny `ArrowHelper` per siła (nośna/opór/ciąg/grawitacja/wypadkowa),
   skala logarytmiczna, toggle klawiszem F3.
2. **Telemetria HUD** (faza 1): IAS/TAS, alt, α_implied, n, energia całkowita (½mV²+mgh),
   stan przeciągnięcia, throttle.
3. **Panel strojenia na żywo** (faza 3): Tweakpane nad parametrami z JSON; zmiana działa
   natychmiast; przycisk „eksportuj preset" → JSON do schowka/pliku. Tylko dev build.
4. **Rejestrator lotu** (faza 3): ring buffer (60 Hz × 5 min) pełnego stanu + sił;
   eksport CSV; strona `/telemetry` z wykresami (uPlot): V(t), h(t), n(t), energia(t).
5. **Harness manewrów** (fazy 2–3): skryptowane scenariusze w Vitest — bez renderera,
   czysta fizyka z `shared`:
   - `topSpeedTest(h)` — rozpędzanie w locie poziomym do ustalenia → V_max
   - `stallTest()` — wytracanie 1 km/h/s → IAS przeciągnięcia
   - `sustainedTurnTest()` — pełny zakręt z utrzymaniem wysokości → czas 360°
   - `rollRateTest(ias)` — pełna lotka → °/s w ustalonym
   - `climbTest()` — wznoszenie z V optymalną → m/s
   - `diveEnergyTest()` — bilans energii w nurkowaniu (sanity: energia nie rośnie bez ciągu)
   Każdy test asercją porównuje wynik z tabelą z rozdz. 10. **To są „złote testy" fizyki** —
   refaktoryzacja, która je psuje, psuje grę.

## 12. Plan debugowania, gdy „lata dziwnie" (procedura, nie improwizacja)

1. F3 — strzałki sił: czy któraś ma absurdalny kierunek/wielkość?
2. HUD: czy α_implied, n, IAS są w sensownych zakresach?
3. Nagraj 30 s rejestratorem → wykresy: co dokładnie się dzieje z V/h/n w momencie problemu?
4. Odtwórz problem jako test w harness (zadany stan początkowy + input) → debuguj bez renderera.
5. Dopiero potem zmieniaj parametry — pojedynczo, z notatką w memory.

## 13. Rozszerzenia realistyczne v2 (rekalibracja R1–R4)

Formuły nowych członów fizyki dodanych w rekalibracji „duch War Thunder RB" (pełny plan,
cele liczbowe i decyzje: **`docs/fizyka-v2-rekalibracja.md`** — dokument NADRZĘDNY §6). Wszystkie
knoby w JSON (niezmiennik nr 3), liczone w `shared` (klient predykuje, serwer autorytatywny).
Człony translacji (opór sterów §5.2, krzywa mocy §5.3) opisane przy odpowiednich siłach.

### 13.1 Autorytet steru wysokości vs IAS (R1, §6.2 rekal.)
- Krzywa `pitchAuthorityCurve(IAS)` (jak `rollRateCurve`) → `frac ∈ (0,1]` skalujący ŻĄDANE n
  **przed** kopertą (6.1), G-LOC (6.6) i maszyną przeciągnięcia (6.5): `nCapHi = max(1, n_max·frac)`,
  `nCapLo = min(−1, n_min·frac)`, `n_demand ← clamp(n_demand, nCapLo, nCapHi)`.
- Efekt WT: przy 650–700 km/h ster fizycznie nie wyrwie 8 G, tylko np. 3–5 G — promień wyrwania
  rośnie, over-pull przy dużej IAS NIE sięga nawet buffetu. Cap @650 km/h: Spit ~5,3 G > Bf 3,8 > Zero 2,1.
- Strażniki `max(1,·)`/`min(−1,·)` gwarantują lot poziomy (normalny i odwrócony) przy każdym IAS.

### 13.2 WEP / boost (R2, §6.3 rekal.) — protokół v10
- Input binarny (bit `wep` w bajcie flag INPUT). `P_eff = P_mil · (1 + wepBoostFrac)` tylko przy
  gazie ≥ `WEP_MIN_THROTTLE` (0,99) i `wepBoostFrac > 0`. `state.wepActive` = per-tick echo inputu
  (bez akumulatora → reconcile-safe). Zysk pełny do `wepFullHeightM`, liniowo do zera przy `wepZeroHeightM` (v3 L2). Zero: `wepBoostFrac = 0` (Sakae 12 bez overboostu).
- Limit czasowy przez ISTNIEJĄCĄ termikę (nie osobny timer): `militaryEqHeat < 1` (100 % mocy
  bojowej OSIADA pod czerwoną linią = lot bez limitu), `wepHeatMul` wypycha `heatEq` ponad 1;
  `τ` grzania wyprowadzana z `wepTimeToRedlineS` (Spit 5 min / Bf 1 min Notleistung).

### 13.3 Vne / flutter (R2, §6.2 rekal.) — cause `'structure'`
- Powyżej `vneKmh` (IAS) narasta obrażenie strukturalne stref skrzydeł
  `flutterWingDamageHp ∝ max(0, IAS/Vne − 1) · flutterDamagePerS · dt`. **Serwer autorytatywnie**
  (jak przegrzanie — tylko ludzie); oba skrzydła w 0 HP → `onStructureKill` (bez kredytu). Skutek
  jedzie poziomami stref w snapshocie v8 → klient predykuje spójnie. `vneKmh`: Spit 720 / Bf 750 /
  Zero **630** (kanoniczna kruchość). HUD: `vneWarning` (pierwszeństwo nad „lotki sztywne”) + buffet.

### 13.4 Klapy (R3, §6.4 rekal.)
- Pozycja klap = INPUT (2 bity w bajcie flag, rezerwa v10 → bez bumpu). `state.flapIndex` = echo
  inputu (reconcile-safe). Aero ADDYTYWNIE do biegunowej: `FlapPosition{clMaxAdd, cd0Add, ripIasKmh}`
  per pozycja (0 = oba 0, walidator pilnuje), dokładane w `effectivePlaneConfig`. Klawisz F cyklicznie.
- **Urwanie = trwałe, wywodzone z POZIOMU uszkodzenia skrzydła** (`FLAP_DISABLE_WING_LEVEL = 2`) —
  nie osobny ukryty stan (fałszywie zatrzasnąłby się przy replayu), lecz `flapsAvailable`/
  `effectiveFlapIndex` z poziomów stref (te same liczby w snapshocie v8). Obrażenia urwania aplikuje
  serwer (`stepFlapRipDamage`) — wysunięte klapy > `ripIasKmh` biją w oba skrzydła; poziom 2 →
  `effectiveFlapIndex → 0`, obrażenia ustają (SAM się ogranicza). HUD: „klapy <nazwa>” / czerwone „URWANE”.

### 13.5 Szczątkowe efekty śmigła (R3, §6.5 rekal.)
- `factor = throttle · max(0, 1 − IAS/fadeKmh)²`; `biasYaw = yawBiasMaxRadS · factor`,
  `biasRoll = rollBiasMaxRadS · factor` dodawane do `angularRates` PO koordynacji zakrętu, TYLKO
  gdy `applyPropEffect = true` (gracz obie strony sieci; boty i harness FALSE → kotwice złote nietknięte).
- Zanik KWADRATOWY do zera powyżej `fadeKmh` (200 km/h) → w locie bojowym efekt = 0 (odstępstwo §3
  pkt 1: brak ciągłego trymu). Znak = kierunek obrotu śmigła (Merlin/Sakae ujemny → nos w lewo,
  DB 601 dodatni). **Instruktor NIE kontruje** — gracz musi sterem/lotką. Magnitudy (gaz 1,0,
  R5 poziom-B): ~3,5°/s yaw na szczycie pętli (~130 km/h, kontrowalne sterem 10°/s), > ster dopiero
  poniżej ok. 90 km/h (od v3 L5 ster też tam słabnie) = realistyczne departure.

### 13.6 Uszkodzenia i wraki w modelu lotu (faza 22, v3 L5)
- **Ogon** osłabia odchylenie żądanego n od lotu PO PROSTEJ (`nDemandForPitchRate(state, 0)`), nie od 1 G. Puszczone stery trzymają
  więc tor w każdym przechyle i na plecach.
- **Skrzydło (poziom 1–2)** ściąga w swoją stronę tempem `asymetria · wingRollBiasFullFrac · maxRoll(IAS)`. Ściąganie jest częścią lotek
  dostępnych przy danej prędkości, więc zawsze da się je skontrować, także w przeciągnięciu (`wingRollBiasFullFrac < aileronEffectiveness`).
- **Utrata skrzydła (poziom 3)** to zawsze wrak: autorotacja `wreck.spinRateDegS` w stronę urwanego skrzydła, lotkom zostaje
  `spinAileronAuthority`. Pozostałe wraki są sterowne jak dotąd (`applyWreckControl`).
- Wszystko liczone z poziomów stref ze snapshotu i bez nowego ukrytego stanu (tempo korkociągu narasta przez `rollResponseRadS`).

### 13.7 Przerywanie silnika przy ujemnym G (v3 L6, decyzja D4)
- Spitfire (Merlin XII) i Zero (Sakae 12) mają w JSON-ie sekcję `carburettor`, Bf 109 (wtrysk) jej nie ma.
- `fuelFeedFrac` 0..1 to zapas w komorze: przy `n < cutBelowG` spada do zera w `cutoutS`, w pozostałym czasie napełnia się w `recoveryS`.
  Moc = `min(1, zapas / 0,5)`, więc pchnięcie krótsze niż pół sekundy nic nie kosztuje, po 1 s silnik gaśnie, a pełna moc wraca 1 s po
  powrocie do dodatniego G.
- Działa tak samo u graczy i botów (`pilotStep`). Beczka z klawiatury też gasi silnik, bo na plecach samolot ma −1 G.
- Zapas i rezerwa ujemnego G są ukrytym stanem (`HiddenPilotState`), poza snapshotem. Klient nie wie więc, że przerywa silnik obcego samolotu.

### 13.8 Podwozie i ruch po ziemi (protokół v12, `docs/lotnisko.md`)
- **Podwozie:** `gearFrac` 0..1 rośnie i maleje w `gear.extendTimeS`; powyżej `gear.maxExtendKmh` nie da się go wysunąć. Opór `gear.cd0Add · gearFrac` dochodzi do `cd0`.
  `gearFrac` jest ukrytym stanem (`HiddenPilotState`), a w snapshocie jedzie sam bit.
- **Przyziemienie** (`world/touchdown.ts`): podwozie w pełni wysunięte, obszar lądowania, opadanie do `gear.maxSinkMs`, przechył do 15°, nos od −5° do +20°, tor do 15° od nosa. Inaczej rozbicie.
  Ta sama funkcja (`landingFault`) podaje klientowi przyczynę do podpowiedzi i komunikatu.
- **Na kołach** zamiast `pilotStep` działa `groundStep`: siły tylko wzdłuż nosa (ciąg, opór, `rollingDrag`, przy zerowym gazie `brakeDecelG`), wysokość z terenu, skręt najwyżej V/12 m i 0,25 g w bok.
- **Oderwanie:** V ≥ 1,1 prędkości przeciągnięcia, gaz ≥ 0,6 i nos ciągnięty w górę.
