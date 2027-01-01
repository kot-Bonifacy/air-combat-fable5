# Grafika v3 W5 — teren w grze (2026-12-27)

Wynik i pomiary: „Wynik W5” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Zintegrowaną kartę kosztują obliczenia, nie odczyty tekstur:** ok. 140 działań na piksel to 1 ms w 1080p. Usunięcie trzech odczytów dało mniej niż 0,5 ms, a jeden rzut tekstury zamiast trzech 1 ms.
- **Szukanie kosztu shadera:** `if (p.x < 1e9) { gl_FragColor = …; return; }` wstawione w kolejnych miejscach pokazuje, ile kosztuje każdy etap. Zgadywanie zajęło więcej czasu niż cztery takie pomiary.
- **Kolejność rysowania dała najwięcej** (`gestwina` 15,9 → 11,1 ms): grunt, morze i niebo rysują się po drzewach i samolotach (`DRAW_ORDER` w `world.ts`).
- **Ciemne skały w cieniu robiły się granatowe**, bo tone mapping Neutral odejmuje 4 % odbicia nieba. Shader gruntu dodaje je sam (`SKY_SHEEN`). To samo czeka każdy własny shader z ciemną powierzchnią.
- **Tablica tekstur z obrazów w `three` 0.184:** `source.dataReady = false`, `initTexture`, potem `copyTextureToTexture` warstwa po warstwie, a `generateMipmaps` włączone dopiero przy ostatniej.
- Wartość, która zmienia się od „wczytana tekstura” do „za daleko, nie czytam”, musi dojść do stałej płynnie. Sama szorstkość bez tego narysowała na plaży ostry łuk w odległości 1800 m.
