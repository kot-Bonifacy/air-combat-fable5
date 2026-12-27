# Obserwator i walki 5 na 5

Zrobione 2026-12-27 na życzenie usera: „tryb obserwatora (który też będzie zapisywał powtórkę) i możliwość grania 5 na 5”. Protokół bez zmiany numeru (v12), więc
starsze powtórki dalej działają. Wdrażać front i back razem: stary serwer nie zna roli obserwatora i nie wpuści dziesiątego samolotu.

## Dla gracza

- **5 na 5:** w pokoju mieści się 10 samolotów (było 8), w dowolnym podziale. W „Walce z botami”: tryb drużynowy, 4 sojuszników i 5 przeciwników.
- **Obserwator** to rola wybierana wierszem „Twoja rola” w trzech miejscach:
  - „Walka z botami”: na miejscu gracza leci jeszcze jeden bot, więc 5 na 5 zostaje 5 na 5;
  - „Gra wieloosobowa”: rola, w której gracz założy pokój albo do niego wejdzie, także do pełnego;
  - poczekalnia: rolę można zmieniać aż do startu, także będąc gospodarzem.
- Trwające walki są na liście pokoi i można je oglądać. „Walk z botami” lista nie pokazuje.
- W trakcie oglądania działają klawisze powtórki: Q i E (następny samolot), C albo przeciągnięcie myszą (swobodna kamera), Tab, H. Esc otwiera pauzę. Pilota można też
  kliknąć na liście. Po stracie oglądanego samolotu kamera po 5 s sama przechodzi do następnego.
- Obserwator nie ma swojej strony, więc zamiast „Twoja drużyna” i „Wrogowie” widzi drużyny A i B w barwach z poczekalni.
- Piloci dostają komunikat „{pseudonim} ogląda walkę”.
- **Powtórka** całej walki trafia na listę obserwatora jako „Obserwowana”, także gdy dołączył w połowie.

## Dla programisty

- **Serwer trzyma obserwatorów osobno** (`GameRoom.observers`), poza `players`: symulacja, wyniki, strefa i snapshot ich nie widzą. Numer mają z tej samej puli co piloci.
  Dostają snapshot bez własnego samolotu, ten sam co rejestrator. Najwyżej 8 w pokoju.
- Obserwator może być gospodarzem i trzyma pokój przy życiu. Mecz bez ani jednego samolotu nie rusza, a gdy wyjdzie ostatni pilot, pokój wraca do poczekalni.
- Właścicielem powtórki jest klucz przeglądarki z numerem pilota albo `null` u obserwatora (`ReplaySummary.youId`).
- **Klient:** oglądanie to faza `playing` z ustawionym `live` (`replay/live-view.ts`); predyktor nigdy wtedy nie rusza. Panel widza `replay/watch-bar.ts` jest wspólny z powtórką,
  która dokłada do niego oś czasu. `localFaction === null` znaczy „nie ma swojej strony” w tabelach, kolorach i na pasku strefy.
- **Pierścień startowy do 8 samolotów się nie zmienił**, bo stoją na nim wszystkie pomiary botów. Większy skład dostaje pierścień na tylu, ilu jest pilotów: drużyny stają na nim po kolei,
  każda na swojej połowie i na tych samych wysokościach.
- „Walka z botami” zakłada pokój z `hidden`, więc nie ma jej na liście ani w szybkiej grze.

## Pomiary

| Co | Wynik |
| -- | ----- |
| Krok serwera, sami asowie | 4 na 4: średnio 0,07 ms, 99 % kroków do 1,3 ms; 5 na 5: 0,10 ms i 1,4 ms (budżet 16,7 ms) |
| Równe szanse w 5 na 5 | 160 walk asów z tymi samymi samolotami po obu stronach: strona dodana jako pierwsza wygrała 83 |
| Obserwator nie zmienia walki | 60 s walki z obserwatorem i bez kończy się w tych samych położeniach |
| Powtórka 5 na 5 | 1,2 MB na 88 s |
| Klatka, Radeon z procesora, 1080p, preset niski | 10 samolotów tyle co 8: 7,0 i 7,3 ms w pościgu, 10,8 i 11,0 ms nad gęstym lasem |
| Klatka, RTX 5070 Ti, 1440p, preset wysoki, 10 samolotów | 0,5 ms w pościgu, 0,8 ms nad gęstym lasem |

## Otwarte

- ⏳ user: akceptacja zrzutów, ocena oglądania i płynność 5 na 5.
- Etap T7 bota „as”: powtórki doświadczonego gracza można teraz zdobyć, oglądając jego walkę w pokoju.
