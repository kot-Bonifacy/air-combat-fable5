# Taktyki walki powietrznej: baza wiedzy dla bota „as”

Zebrane 2026-12-27 na potrzeby planu [`bot-as-v3.md`](bot-as-v3.md). To **źródło pomysłów do sprawdzenia, a nie lista rzeczy do wdrożenia**: podręcznikowa taktyka
dwa razy nie poprawiła wyników asa (`bot-as-v2.md`, §12). Do gry trafia tylko to, co wygra w pomiarze.

Pewność źródeł: **[A]** tekst przeczytany w oryginale, **[B]** opracowanie albo streszczenie strony, **[C]** wypowiedź z forum lub sam wynik wyszukiwania, bez sprawdzenia u źródła.

---

## 1. Nasze trzy samoloty w fizyce gry

Zmierzone 2026-12-27 na 1500 m, 100 % gazu **bez WEP**. To ta tabela rozstrzyga o taktyce, historia jest tylko podpowiedzią.

| Prędkość IAS [km/h] | 200 | 250 | 300 | 350 | 400 | 450 | 500 |
|---|---|---|---|---|---|---|---|
| **Zakręt ustalony [°/s]** Spitfire | 18,5 | 18,8 | 17,8 | 14,7 | 10,8 | 4,3 | 0 |
| Bf 109 | 13,0 | 13,9 | 13,4 | 11,3 | 8,6 | 4,6 | 0 |
| Zero | **24,3** | **23,8** | **22,5** | **17,7** | 11,4 | 0 | 0 |
| **Zawrót o 180° [s]** Spitfire | 9,5 | 7,8 | 6,8 | **6,1** | **6,7** | 7,8 | 8,8 |
| Bf 109 | 12,3 | 9,5 | 8,1 | 7,2 | **6,7** | **7,1** | **8,3** |
| Zero | **7,3** | **6,1** | **5,4** | 6,4 | 7,7 | 9,2 | 10,3 |
| **Beczka [°/s]** Spitfire | 60 | 78 | 78 | 74 | 64 | 53 | 43 |
| Bf 109 | 67 | 86 | 90 | 87 | 78 | 64 | 50 |
| Zero | 74 | 83 | 79 | 65 | **32** | **19** | **11** |
| **Zapas mocy przy 3 G [m/s]** Spitfire | −11 | −4 | 0 | −1 | −4 | −9 | −15 |
| Bf 109 | −20 | −20 | −11 | −10 | −10 | −13 | −18 |
| Zero | −3 | +3 | +6 | +3 | −2 | −9 | −17 |

| Inne | Spitfire | Bf 109 | Zero |
|---|---|---|---|
| Prędkość na 100 m, bez WEP / z WEP [km/h] | 464 / 501 | 474 / 510 | 441 / brak WEP |
| Wznoszenie na 100 m, bez WEP / z WEP [m/s] | 15,6 / 19,9 | 13,9 / 17,9 | 14,8 / brak WEP |
| Nurkowanie 45° z 360 km/h, prędkość po 15 s [km/h TAS] | 730 | 734 | 714 |
| Zoom 45° bez ciągu, z 648 do 216 km/h [m] | 1209 | 1234 | 1172 |
| Silnik przy ujemnym G | gaśnie po 1 s | działa | gaśnie po 1 s |
| Wytrzymałość / działka 20 mm | 120 / brak | 110 / 2 × 60 nabojów | 85 / 2 × 60 nabojów |

**Co z tego wynika:**
- **Granica leży przy ok. 350–400 km/h.** Poniżej Zero wygrywa każdy zakręt. Powyżej 400 km/h zawraca wolniej od obu rywali i przechyla się 2–4,5 razy wolniej.
- **Powyżej ok. 300 km/h wszystkie samoloty skręcają chwilowo tak samo** (trwały limit pilota to ok. 5 G). O przewadze decyduje wtedy przechył i strata energii, nie skrzydło.
- **Nurkowanie i zoom prawie nie dają przewagi:** kilka procent różnicy. Ucieczka samym nurkowaniem przed Zerem nie wystarczy, musi dojść szybki przechył.
- **WEP to największa przewaga nad Zerem:** ok. 60–70 km/h w poziomie i 3–5 m/s wznoszenia.
- **Bf 109 traci w zakręcie najwięcej energii.** Nie powinien krążyć z nikim dłużej niż do pierwszego strzału.
- **W pierwszym spotkaniu przewagę ma lecący niżej** (zmierzone w T3 na walkach botów): do wroga nad nosem wystarczy pociągnąć, a do wroga pod nosem trzeba się obrócić na plecy albo pchać drążek.
  Z losowych ustawień as lecący 150–400 m niżej wygrywał z upartym 2,6 : 1, a o tyle samo wyżej przegrywał 1 : 1,4. Część tej różnicy robiło ograniczenie nurkowania asa, usunięte w T3.
- **Spitfire nie ma działek**, więc potrzebuje kilku sekund ognia. Taktyka jednego krótkiego przelotu pasuje do Bf 109, a do Spitfire'a słabo.

## 2. Zasady ogólne

| Zasada | Źródło |
|---|---|
| Nie atakować bez przewagi, a zaczęty atak doprowadzić do końca | Dicta Boelcke [A] |
| Strzelać z bliska i dopiero z celem w celowniku | Dicta Boelcke [A] |
| Zaatakowany z góry leci na napastnika, zamiast uciekać | Dicta Boelcke [A] |
| Kilku pilotów nie powinno gonić tego samego wroga | Dicta Boelcke [A] |
| Nie uciekać prosto w dół i nie lecieć prosto bez strzelania | reguły Mannocka [B] |
| Samolot o większej energii gra pionem, o mniejszej kątem | Wikipedia BFM [A] |
| Pościg za punktem **za** celem (lag) trzyma energię i nie przestrzela; **przed** celem (lead) skraca dystans, ale grozi przestrzeleniem | Wikipedia BFM [A] |
| High yo-yo zamienia prędkość na wysokość, gdy zbliżanie jest za szybkie; low yo-yo odwrotnie | Wikipedia ACM [A] |
| Zakręty w tę samą stronę (jeden krąg) wygrywa mniejszy promień, w przeciwne (dwa kręgi) większa prędkość kątowa | Wikipedia BFM [A] |
| Nożyce wygrywa zwrotniejszy | Wikipedia BFM [A] |
| Atak z góry: jeden szybki przelot, powrót w górę, ustawienie się od nowa. Szczególnie dobry na zwrotniejszego wroga | Wikipedia BFM [A] |
| Prosta ucieczka z rozpędzaniem jest zła przeciw wrogowi o większej energii | Wikipedia BFM [A] |

## 3. Co mówi historia o naszych parach

**Spitfire i Bf 109**
- Brytyjczycy i Niemcy zgodnie dawali Spitfire'owi ciaśniejszy zakręt [A, dingeraviation]; RAE: promień 212 m wobec 270 m [B, rafjever, niesprawdzone w raporcie]. W grze tak samo.
- Bf 109 uciekał pchnięciem drążka, bo wtrysk nie gasł przy ujemnym G, a Spitfire musiał najpierw się obrócić [A, dingeraviation]. W grze działa ten sam mechanizm.
- Bf 109 przechylał się lepiej wolno, ok. 480 km/h było równo, wyżej lepszy był Spitfire [A, dingeraviation]. **W grze Bf 109 jest lepszy w całym zakresie**, więc tej rady nie przenosić.
- Galland: Bf 109 lepszy w ataku, gorszy w samej obronie. Dundas: jego szybki atak z góry nie działa na kogoś, kto stale skręca [B, rafjever].

**Spitfire i Zero**
- Próby RAAF z sierpnia 1943 (Spitfire Vc i zdobyczny A6M3) wypadły na niekorzyść Spitfire'a: Zero szło za nim w każdym manewrze poniżej ok. 400 km/h (220 węzłów) i wchodziło na ogon po ok. 2,5 zakrętu,
  ale nie nadążało za beczkami w szybkim nurkowaniu, od ok. 540 km/h (290 węzłów) [C]. To inne wersje obu samolotów niż w grze, ale zgadza się z tabelą z §1.
- Nad Darwinem Australijczycy wdawali się w zakręty, na co liczyli doświadczeni piloci Zer [B, warhistory]. Zaskoczeni z góry, 15 marca 1943, walczyli „każdy za siebie” [B, AWM].

**Bf 109 i Zero.** Nigdy ze sobą nie walczyły. Najbliższy wzór to P-40 z oddziału Chennaulta: nurkowanie, jedna seria, odejście z prędkością, zakaz krążenia [C].

**Zero, z amerykańskich prób zdobycznego egzemplarza (1942)** [B, Wikipedia „Akutan Zero”]
- Lotki „zastygały” powyżej 370 km/h (200 węzłów), w lewo przechylało się łatwiej niż w prawo. Pierwsze mamy w grze, drugiego nie.
- Obrona: strome nurkowanie, najlepiej z ujemnym G (silnik Zero gaśnie), a przy 370 km/h ostry przechył w prawo, zanim Zero wyceluje.
- Bez pancerza i samouszczelniających się zbiorników. W grze odwzorowane.

## 4. Walka w przewadze i przeciw przewadze

- **Splot Thacha:** dwa samoloty lecą obok siebie i skręcają ku sobie, gdy jeden ma wroga na ogonie; drugi dostaje wtedy strzał z przodu. Wymyślony właśnie przeciw Zeru. Doświadczeni przeciwnicy
  umieli go rozbić [A, Wikipedia].
- **Kanapka:** broniący się odchodzi, partner skręca w tę samą stronę i ma napastnika między nimi [A, Wikipedia BFM].
- **Rozejście:** broniąca się para skręca w przeciwne strony. Napastnik może iść tylko za jednym, drugi go zachodzi [A, Wikipedia BFM].
- **Podział ról:** jeden walczy, drugi ma swobodę i czeka na okazję; role zamieniają się w trakcie walki [A, NASA CR-4160, s. 1-15 i 1-16].
- **W naszych pomiarach (T4) żadna z tych taktyk nie pomogła:** walki botów w grupie rozstrzyga pierwsze spotkanie. Pomogło tylko to, że strzela każdy.
- **Sam przeciw dwóm: źródeł nie znalazłem.** Wnioski z zasad ogólnych: nie krążyć długo z jednym, bo drugi dostaje strzał; trzymać prędkość; ustawiać się tak, żeby obaj byli po tej samej stronie; strzelać do
  tego, który jest sam.

## 5. Jak wybierać manewr w programie (NASA, program AML)

Oba raporty przeczytane w potrzebnych fragmentach [A]. To sztuczny pilot do walki 1 na 1 na działka, rozwijany ok. 20 lat.

- **Metoda prób:** co 0,5–1,5 s program sprawdza kilka możliwych manewrów. Manewr to trójka: płaszczyzna, przeciążenie, gaz. Dla każdego przewiduje pozycję swoją i wroga na 2–4 s i wybiera najlepiej oceniony.
- **Przewidywanie wroga:** z trzech ostatnich pozycji co sekundę, ze stałym przyspieszeniem.
- **Ocena:** 15 pytań tak/nie z wagami, m.in.: czy wróg jest przede mną, czy jestem za nim, czy go widzę, czy mam go w zasięgu, czy jestem poza jego zasięgiem, czy zbliżam się w dobrym tempie.
- **Metoda reguł** powstała, bo próby były za wolne na ówczesne komputery: pościg za, przed albo prosto na cel wybiera się z dwóch kątów. Powyżej prędkości najciaśniejszego zakrętu ciągnie się maksymalnie, a poniżej tylko tyle, ile
  samolot utrzyma bez straty prędkości.
- **U nas działa (T5):** próby manewrów na pełnej fizyce gry wygrały z regułami, ale tylko wtedy, gdy wróg celuje w asa, i dopiero z pociskami w locie. Szczegóły: `bot-as-v3.md`, „Wynik T5”.
- **Nieskończone manewry:** piloci uczą się całych figur, ale w walce rzadko je kończą, bo sytuacja stale się zmienia. Lepiej wybierać krótkie odcinki toru niż odgrywać gotowe figury.
- **Ocena programu:** potrzeba dobrze ponad 100 różnych ustawień początkowych, a same walki programów nie wystarczą bez sprawdzenia z wprawnym człowiekiem.
- **Autorzy zostawili otwarte dwa pytania, które są sednem naszego zadania:** jak zawczasu nie dopuścić do utraty energii i jak najlepiej wykorzystać różnicę osiągów dwóch różnych samolotów.

## 6. Czego brakuje

- Podręcznika manewrów US Navy (CNATRA P-826) nie odczytano, więc brak liczbowych progów wejścia w zakręt, yo-yo i nożyce. Zmierzymy je sami.
- Oryginalnych raportów z prób Spitfire–Bf 109E (RAE) i Spitfire–Zero (RAAF) nie udało się otworzyć; liczby pochodzą z opracowań.
- O walce jednego z dwoma nie ma nic konkretnego.

## 7. Źródła

- NASA CR-2582, *An Adaptive Maneuvering Logic Computer Program…*, 1975: https://ntrs.nasa.gov/citations/19750022744 (ocena s. 24–26, przewidywanie s. 21–22)
- NASA CR-4160, *Rule-Based Air Combat Simulation*, 1988: https://ntrs.nasa.gov/api/citations/19890018022/downloads/19890018022.pdf (reguły rozdz. 3, wnioski rozdz. 7)
- https://en.wikipedia.org/wiki/Basic_fighter_maneuvers · https://en.wikipedia.org/wiki/Air_combat_manoeuvring · https://en.wikipedia.org/wiki/Thach_Weave ·
  https://en.wikipedia.org/wiki/Dicta_Boelcke · https://en.wikipedia.org/wiki/Akutan_Zero
- Spitfire i Bf 109: https://dingeraviation.net/spitfire/spitcom.htm · https://www.rafjever.org/spitfire.htm
- Spitfire i Zero: https://warhistory.org/2018/10/20/last-shout-for-the-little-warrior-i/ · https://wm.awm.gov.au/read/missing-action ·
  https://warhistory.org/article/raafraf-spitfires-in-the-far-east (tylko z wyników wyszukiwania)
- Zero: https://lonesentry.com/articles/ttt08/zero-fighter.html · https://warbirdforum.com/zerodunn.htm
