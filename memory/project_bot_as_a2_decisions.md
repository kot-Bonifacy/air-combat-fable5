# Bot „as” v2, etap A2 (obrona przed strzałem i wyjście z defensywy) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/bot-as-v2.md`, sekcja „Wynik A2”. Tu tylko to, czego nie widać z kodu.

- **Cel nosa w samym poziomie to spirala w dół, nie zakręt poziomy.** Instruktor ustawia cel nad nosem, więc przechył dochodzi do 90°. Wysokość trzyma dopiero cel ok. 11° nad horyzontem.
- **Każda zmiana kierunku zrywu kosztuje ok. 0,6 s lotu przy 1 G**, bo instruktor najpierw obraca, a potem ciągnie. Skok celu z „góry” na bok wystawiał asa na strzał;
  płynne przejście (1,5 s) dało ten sam zysk bez tej dziury.
- **„Trudny” po pierwszych 3 s prawie nie trafia**, więc nie nadaje się do strojenia dalszej części obrony. Do tego trzeba napastnika z prowadzeniem nosa (do celu dodać jego
  prędkość kątową × 0,7 s). Wariant świetny na trudnego bywał na niego dwa razy gorszy.
- **Wznoszenie w obronie szkodzi, dopóki napastnik może strzelać** (samolot zwalnia), ale potem daje wyjście na ogon. Stąd warunek na kąt nosa napastnika.
- **Stroić na dwóch zestawach ziaren** (1–30 i 31–60). Dla tego samego kodu liczba strat różniła się dwukrotnie.
- **Szybkie pomiary:** esbuild składa skrypt z aliasem na `shared` i `server` (bieżące albo z `git archive`), a pula 7 procesów `node` liczy 270 pościgów w 3–5 s i 480 pojedynków w 11 s.
  Kopię starego kodu trzymać poza repo, bo `npm test` łapie z niej testy.
