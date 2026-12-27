# Nagrywanie walk z asem

Na razie nagrywanie działa tylko na Twoim komputerze i do niczego nie jest potrzebne na co dzień. Nagrywanie na serwerze i lista powtórek w menu to etap T6 w [`bot-as-v3.md`](bot-as-v3.md).

## Jak nagrać

1. W katalogu projektu uruchom `npm run dev:nagrywanie` (zamiast `npm run dev`; jeśli działa zwykłe `npm run dev`, najpierw je zamknij).
2. Otwórz http://localhost:5173 i wejdź w „Walka z botami”.
3. Każda walka zapisuje się sama do osobnego pliku w katalogu `nagrania/`, także przerwana klawiszem Esc.
4. Po skończeniu zamknij serwer przez Ctrl+C.

## Jak sprawdzić, co się nagrało

`npm run nagrania` wypisuje każdą walkę: wynik, czas, strzały, trafienia, najniższy lot i przyczyny strat.

Plik z 5 minut walki we dwóch ma niecały 1 MB. Katalog `nagrania/` nie trafia do repozytorium. Nagranie da się odczytać tylko w tej samej wersji protokołu, w której powstało.
