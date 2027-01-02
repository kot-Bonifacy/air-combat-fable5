# Refaktoryzacja v2 S4 — `session/`, `Match` (2027-01-02)

Wynik: „Wynik S4” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Losowe ciągi zdarzeń na starym i nowym kodzie naraz** znalazły różnicę, której nie pokazało czytanie ani testy pisane z listy w planie. Stare funkcje wyciąga parser TypeScriptu po nazwach z `git show`, a brakujące zmienne dostają atrapy.
  3000 przebiegów po 60 zdarzeń liczy się 3 s. Do powtórzenia w S6.
- **Sterownik losowy musi pytać grę, co wolno.** Inaczej zgłasza stany, których nie da się osiągnąć (powtórka bez połączenia), i trzeba je odsiewać ręcznie.
- **Czynność może wywołać następne zdarzenie.** Otwarcie menu woła `onScreen`, a to wraca do `Session`. Dlatego nowy stan jest zapisany, zanim wykona się pierwsza czynność, i każde przejście do menu samo kasuje oczekujące wejście.
- **Wyniki pokazuje tylko pętla klatki.** Ostatni strzał i koniec meczu przychodzą w tej samej przerwie między klatkami, a `OwnDeath` zna fazę życia dopiero po klatce. Sprawdzenie od razu po wiadomości zasłoniłoby upadek.
- **Numer gracza jest stały przez cały mecz.** `NetClient.localPlayerId` znika na czas zerwania łącza, bo każda próba to nowy klient, więc nie wolno z niego czytać w meczu.
- **Zostawiona usterka:** kto w czasie zerwania kliknie „Zakończ”, trafi do menu, ale ponawianie trwa i po powrocie łącza wciągnie go z powrotem do meczu. Tak było wcześniej. Samo przerwanie ponawiania nie wystarczy, bo serwer trzyma miejsce
  60 s i następne połączenie tym samym tokenem i tak do niego wróci.
- **W ESLint późniejsza reguła `no-restricted-imports` zastępuje wcześniejszą w całości**, więc reguły dla `session/` i `game/` powtarzają warstwy pakietów.
