# Grafika v3 W6 — plaża i brzeg (2026-12-27)

Wynik i pomiary: „Wynik W6” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Kolejność skryptów po zmianie skał:** `ground.py` → `island_relief.py`. Potem sprawdzić, czy `island-height-v1.bin` się nie zmienił; pierwsza wersja nowych skał spłaszczyła zbocza za plażą, a żaden test tego nie łapał.
- **Nowe rzeczy w `ground.py` losować własnym generatorem** (`own` w `COAST`): wspólny `rng` przesunąłby wszystkie dotychczasowe obiekty, a z nimi strefy rzeźby.
- **Brzeg jest stromy** (3 m wysokości na ok. 12 m), więc mokry pas i zasięg fali to zaledwie kilka metrów; szerszy pas wyglądał jak brązowa farba.
- **Mokry piasek to ten sam piasek razy 0,6, a nie inny materiał:** osobna tekstura z własną barwą rysowała ostrą granicę.
- **Ruch fali oceniać na `--klatki 6 --odstep 1900`** (fala trwa 13 s); bez odstępu klatki są prawie identyczne.
- Porównanie „przed i po” dla nowego ujęcia: kopia nowego `gfx-shots.mjs`, `git stash -u`, pomiar kopią wrzuconą do `tools/`, `git stash pop`.
