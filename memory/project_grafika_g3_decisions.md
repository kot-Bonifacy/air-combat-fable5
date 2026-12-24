# Grafika v2, etap G3 (cienie samolotów) — decyzje i pułapki (2026-12-24)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G3”. Tu tylko to, czego nie widać z kodu.

- **Nie przyciągać mapy cienia do jej pikseli.** Ta typowa sztuczka stabilizuje cień na nieruchomym świecie, a tu odbiorca
  leci razem z mapą, więc przyciąganie dopiero wywołałoby drżenie.
- **Znak `shadow.bias` odwraca się przy odwróconej głębi** (PCF w three r184 zawsze dodaje `bias`). `normalBias` tego nie ma.
- **`renderer.info` zeruje się po mapie cienia**, więc zwykły odczyt jej nie liczy; `gfx-shots` zeruje liczniki sam.
- **Pomiar „0 px drżenia” trzeba było sprawdzić na zepsutej wersji** (mapa nie idzie za samolotem → 169 px).
- **Zrzuty równolegle**: serwer i Vite uruchomić raz osobno, potem kilka `gfx-shots` naraz. Pomiar `--ms` zawsze pojedynczo.
