# Grafika v3 W7 — chmury wolumetryczne (2026-12-27)

Wynik i pomiary: „Wynik W7” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Krycie dobierać na procesorze, nie na zrzutach:** test liczy te same promienie przez atlas i przez bryły w sekundę, więc parametry (`SIGMA`, `EDGE`, `SHAPE_HALF`) da się przejrzeć pętlą po plikach.
- **Samo krycie na wylot nie wystarcza.** Zgadzało się od razu, a mimo to obrazki chowały wroga w chmurze trzy razy rzadziej niż bryły; wyszło dopiero w losowych pościgach z celem w środku kłębu.
- **Głębię obrazka przysuwać jednakowo we wszystkich rogach**, licząc od jego środka. Liczona osobno dla każdego rogu prawie nic nie dawała, bo rogi dużego obrazka są dużo dalej od kamery.
- **Prosta, pionowa krawędź chmury to wyczerpany limit kroków**, a nie zły kształt.
- **Vitest ukrywa `console.log` testów, które przeszły**: do strojenia `--reporter=verbose --silent=false`.
- Szyba jest wspólna dla trzech siatek samolotu, więc zmiana shadera dopisywana w `hideBehind` musi znieść wielokrotne wywołanie.
- Stałe wspólne dla modułów chmur trzymać w `cloud-volume.ts`; `clouds.ts` importuje pozostałe, więc import w drugą stronę daje błąd dopiero w przeglądarce.
- Zrzuty czterema przeglądarkami naraz przy włączonym `npm run dev`: przebieg po kilkanaście sekund; pomiary czasu zawsze pojedynczo.
