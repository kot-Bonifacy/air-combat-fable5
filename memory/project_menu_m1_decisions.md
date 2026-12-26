# Menu v2, etap M1 (podwozie Spitfire'a) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/menu-v2.md`, sekcja „Wynik M1”. Tu tylko to, czego nie widać z kodu.

- **Ściany niewidoczne sprawdzać przy każdym rogu, nie tylko w środku** (`visible` w `gear.py`): próba w samym środku wycinała środek
  piasty pod śrubami i bok opony przy ziemi. `pk.seen_from_outside` nadal patrzy tylko na środek.
- **Najdłużej trwa pakowanie atlasu dokładnym obrysem** (19 z 36 s), nie wypiek. Do prób `--draft`, czyli prostokąty.
- **Podgląd w Blenderze ociepla barwy** (niskie, żółte słońce): kolor opon i farby oceniać w three.js.
- **`--screenshot` w headless Chrome robi zrzut przed wczytaniem modeli**, nawet z `--virtual-time-budget`. Czekać na sygnał ze strony przez CDP,
  jak `tools/gfx-shots.mjs`.
