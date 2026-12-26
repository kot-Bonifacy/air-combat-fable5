# Bot „as” v2, etap A1 (działający zryw) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/bot-as-v2.md`, sekcja „Wynik A1”. Tu tylko to, czego nie widać z kodu.

- **Cel nosa podany względem samolotu nigdy nie da zakrętu.** Obraca się razem z nim, więc błąd przechylenia stoi w miejscu i instruktor nie zaczyna ciągnąć.
  Każdy manewr bota liczyć od poziomego kierunku lotu.
- **Podawać typ napastnika przy wyniku pościgu.** Spitfire, Bf 109 i Zero w roli „trudnego” dają dla tego samego obrońcy od 3 do 13 strat na 30.
- **W pościgu z sondy pierwsza seria pada, zanim obrona zdąży zadziałać** (straty Zero: 1,6–2,7 s). Tej części wyniku nie da się poprawić zrywem.
- **Unik czołówki w dół: dwa sprzeczne wymagania.** Mało pionu = Zero mija lecącego prosto o 8–13 m, bo wolno się obraca; dużo pionu = pojedyncze rozbicia
  o ziemię na ziarnach 21–80. Pomogło wcześniejsze rozpoczęcie (1000 m) i pośredni kierunek. Rozbicia zdarzają się raz na ok. 240 walk, więc 40 walk nic nie mówi.
- **Trudność celu z klawiatury zależy od drobiazgów.** Nożyce z ciągnięciem tylko w przechyle as trafia 20/20, ze stale ściągniętym drążkiem 0/20.
  Cel w nożycach z sondy wznosi się i zwalnia; w A3 nie wyciągać wniosków z samych nożyc.
- **Porównanie wersji:** `git archive HEAD` do ignorowanego `build/`, tam też `tsconfig.base.json`, alias `@air-combat/shared` przez zmienną środowiskową.
  Bez `--silent=false` vitest nie pokazuje `console.log`. Po pracy przenieść katalog poza repo, bo `npm test` łapie z niego stare testy.
