# Menu v2, etap M4 (stanowisko postojowe) — decyzje i pułapki (2026-12-25)

Wynik, liczby i wskazówki dla M5: `docs/menu-v2.md`, sekcja „Wynik M4”. Tu tylko to, czego nie widać z kodu.

- **Jasna farba w głębokim cieniu wychodzi za jasna**, gdy miesza się ją z cieniem w barwach liniowych, bo karta miesza w sRGB. Stąd `screen=True`
  w `gk.compose`; `ground.py` zostaje po staremu, żeby jego plik się nie zmienił.
- **Powtarzanie się wzoru piasku oceniać z góry** (ujęcie z 38 m), z wysokości oczu go nie widać. Winny był szum o okresie połowy kafla.
- **Rekwizyty oglądać też od tyłu**: dwa mierniki i czerwony wyłącznik na wózku ułożyły się w buźkę, a stożkowa gaśnica w pachołek drogowy (usunięta).
- **Pół czasu budowy to wypiek cieni.** Pustego gruntu się nie renderuje (jest płaski), a cienie rekwizytów pod samolotem wycina się z gotowej mapy: 54 → 35 s.
- **W Git Bash argument `/models/...` zamienia się w ścieżkę Windows**, a strona zgłasza tylko „Failed to fetch”. Pomaga `MSYS_NO_PATHCONV=1`.
