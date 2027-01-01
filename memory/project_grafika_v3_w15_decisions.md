# Grafika v3 W15 — Bf 109 (2026-12-28)

Wynik i pomiary: „Wynik W15” w `docs/grafika-v3-rtx.md`. Tu to, co przyda się przy Zerze (W16).

- **Oglądać model w pozach, nie w spoczynku.** Kawałek statecznika przyklejony do klapy, strzępy na końcu slotu i prześwit przy nasadzie steru wysokości wyszły dopiero po wychyleniu. Wystarczy
  `--draft` i render zbliżeń w Blenderze z obróconymi węzłami; pełny wypiek dopiero potem.
- Kolejność, która zadziałała: przekroje i brzegi siatek promieniami, cięcia z `--geometry-only`, szkic z pozami, kod gry, pełny wypiek, zestaw uszkodzeń.
- Cztery skrypty po wypieku (`damage.py --only mask`, `--only mesh`, `debris.py`, `gear_parts.py`) można puścić naraz: razem ok. 15 s.
- `weld` skleja pokrywające się ściany steru i statecznika i zostawia dziury; stąd odsunięcie sterów o 0,6 mm (`APART`).
- Ster na pochylonym zawiasie ma w teście pudełko większe niż on sam; prawdziwe położenie sprawdzać na wierzchołkach.
- `--stery` puszczać z `--shots none`: po ujęciu `wrak` samolot zostaje wrakiem.
- Położenie siatek ma teraz 16 bitów zamiast 14, bo na podziale skrzydła było widać z bliska włoskową szparę.
