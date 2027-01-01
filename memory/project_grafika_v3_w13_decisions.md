# Grafika v3 W13 — efekty w grze (2026-12-28)

Wynik, pomiary i zasady: „Wynik W13” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Oceniać efekty z wysokości walki od pierwszego zrzutu.** Cały etap był strojony na ujęciach z 50 m i wyglądał świetnie, a z 800 m wybuch był punktem, słupa dymu nie było widać wcale, a rozpad wyglądał jak
  rozgwiazda. Wyszło dopiero po uwadze usera (D8). Ujęcia `walka*` puszczać na początku.
- Prawdziwe rozmiary są z daleka za małe: wybuch na ziemi 56 m, słup wody 58 m i słup dymu 200 m to świadoma przesada.
- **Barwa szarego dymu:** słońce jest ciepłe, więc równa szarość wychodzi różowawa, a odcień o 5 % chłodniejszy już niebieska. Dobre jest 0,96 / 1 / 1,03.
- Ogień w kadłubie jest niewidoczny: strefa silnika leży w osi samolotu, więc płomień i gorące powietrze muszą być szersze niż kadłub.
- Zintegrowana karta płaci za powierzchnię obrazków z MSAA, a nie za odczyty tekstur: mniej odczytów nie dało nic, przycięcie obrazków 1,4 ms.
- Porównanie z poprzednim commitem na tym samym sprzęcie: `git worktree` z dowiązanym `node_modules` i innym portem Vite. Różnice poniżej 0,7 ms na Radeonie to w dużej części szum.
- Rozbicie w prawdziwym meczu da się wywołać skryptem przez `__acDebug.pilot` (lot w wybrany punkt, ok. minuty); pokazało trzy wady, których nie było widać na ustawionych ujęciach.
