# Lotnisko, etap N1 (fizyka i protokół v12) — decyzje i pułapki (2026-12-26)

Wynik i liczby: `docs/lotnisko.md`, sekcja „Wynik N1”. Tu tylko to, czego nie widać z kodu.

- **Koła są 2,1–2,4 m przed środkiem samolotu.** Z uniesionym ogonem Zero ma środek 2,2 m nad ziemią zamiast 1,68 m, więc stała wysokość postoju dawałaby w N3 koła pół metra
  w piasku. Dlatego `wheelContactHeightM` zależy od pochylenia.
- **Celownik myszy wskazuje nos, a nie tor.** Przy 1,1 prędkości przeciągnięcia nos musi być 17° nad torem. Oderwanie na samej prędkości dawało serię podskoków, bo instruktor od razu opuszczał nos.
- **Kąty na postoju:** odczyt z kwaternionu i zapis z powrotem zmienia ostatnie bity, więc `groundStep` nie przepisuje orientacji, gdy żaden kąt się nie zmienił. Wysokość liczy się z kąta, więc
  bez tego samolot drgałby też w pionie.
- **Tarcie jako odejmowanie z obcięciem do zera** samo zatrzymuje samolot dokładnie; osobny próg 0,2 m/s z projektu okazał się zbędny.
- **`gearDown` jest wyliczane, nie pamiętane** (żądanie, `gearFrac` i prędkość), więc w `HiddenPilotState` wystarcza `gearFrac`. Nowe życie u klienta bierze `gearFrac` z bitu snapshotu,
  bo po powrocie do meczu samolot może stać na ziemi.
- **Pułapka testów:** pętla `while (samolot się nie zatrzymał)` nie kończy się, gdy samolot się rozbije. Vitest nie przerwie jej limitem czasu, więc zawsze ograniczać liczbę ticków.
- **Porównanie co do bitu:** `git archive HEAD` do katalogu tymczasowego, dwa buildy esbuild z aliasem `@air-combat/shared` i skrót stanów z `GameRoom`. Najpierw sprawdzić, że pliki wyników
  nie są puste: dwa puste też są „identyczne”.
