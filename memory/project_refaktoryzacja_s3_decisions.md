# Refaktoryzacja v2 S3 — `PlaneView`, `Fleet`, `GunSites` (2027-01-02)

Wynik: „Wynik S3” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Porównanie starego kodu z nowym jest lepsze od czytania.** Skrypt wyciął stare funkcje z `git show`, owinął je w jedną funkcję i puścił obok nowych na nagraniach z `nagrania/`, z atrapami zapisującymi każde wywołanie.
  Czytanie dwa razy nie pokazało błędu z fazą `respawning`, porównanie znalazło go w sekundę. Do powtórzenia w S4 i S6, wszędzie tam, gdzie kod da się uruchomić bez przeglądarki.
- **Nagrania dobierać po liczbie strat.** Większość plików w `nagrania/` to krótkie walki bez zestrzeleń; pierwsza próbka miała 5 rozbić i ani jednego w wodzie, więc porównanie niczego by tam nie dowiodło. Liczyć, co wystąpiło.
- **`life` ma cztery wartości.** Po `dead` bywa jeszcze `respawning`; warunek „leży wrak” nie może pytać o samo `dead`.
- **Położenie do kamery a położenie modelu to nie to samo.** Model stojącego samolotu jest dosunięty do rysowanego gruntu, a wrak położony na stoku. Kamera obserwatora bierze surowe położenie drugim wywołaniem `sample`, a nie z `PlaneView`.
- **Własny samolot nie ma w `PlaneView` niczego osobnego** poza argumentem `own` w `update`. Kto nim leci, wie `OwnPilot` z getterami, bo predyktor powstaje od nowa przy zmianie samolotu.
- **`--disable-console-intercept` przed ścieżką w vitest połyka ścieżkę** i rusza cały zestaw testów. Pisać `--disableConsoleIntercept` na końcu. Przy trzech zestawach naraz `landing-chase.test.ts` przekracza 5 s: to przeciążenie, a nie błąd.
- **Kod wyjścia `npm run smoke | tail` zawsze jest 0.** Sprawdzać sam `smoke`, bez potoku.
