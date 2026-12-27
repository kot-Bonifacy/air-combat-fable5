# Nagrywanie walk z asem

Nagrania pokazują, czy bot „as” nie robi głupstw przeciw człowiekowi ([`bot-as-v3.md`](bot-as-v3.md), T1 i T6). Działają tylko na Twoim komputerze, na produkcji są wyłączone.

## Jak nagrać

1. W katalogu projektu uruchom `npm run dev:nagrywanie` (zamiast `npm run dev`; jeśli działa zwykłe `npm run dev`, najpierw je zamknij).
2. Otwórz http://localhost:5173 i wejdź w „Walka z botami”.
3. Ustaw: Przeciwnicy **1**, Poziom botów **as**.
4. Graj normalnie. Każda walka zapisuje się sama do osobnego pliku w katalogu `nagrania/`, także przerwana klawiszem Esc.
5. Po skończeniu zamknij serwer przez Ctrl+C.

## Co zagrać

10 walk: po trzy w Spitfirze, Bf 109 i Zerze, a dziesiąta dowolna. Samolot bota może być losowy. Nie trzeba wygrywać ani się starać bardziej niż zwykle.
Jeśli as zrobi coś dziwnego, zapisz godzinę walki i mniej więcej minutę: plik ma w nazwie datę i godzinę startu.

## Jak sprawdzić, co się nagrało

`npm run nagrania` wypisuje każdą walkę: wynik, czas, strzały, trafienia, najniższy lot i przyczyny strat.

Plik z 5 minut walki we dwóch ma niecały 1 MB. Katalog `nagrania/` nie trafia do repozytorium. Nagranie da się odczytać tylko w tej samej wersji protokołu, w której powstało.
