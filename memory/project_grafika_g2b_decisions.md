# Grafika v2, etap G2b (Zero) — decyzje i pułapki (2026-12-23)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G2b”. Tu wskazówki dla G2c (Spitfire).

- **Siatkę zlaną w całość dzieli `planekit.smooth_patches`** (granice płatów to krawędzie ostrzejsze niż 32°). Zbiornik,
  wnęki, hak i kółko wyszły jako osobne płaty, bez ręcznej pracy. Płaty wybierać po położeniu i rozmiarze, nie po
  numerze.
- **Normalne bierzemy ze źródła** (`NormalDonor`): odchudzone i załatane poszycie cieniuje się jak oryginał. Dawcę trzeba
  ograniczyć do poszycia (`restrict`), inaczej łata nad wnęką bierze pojedyncze narożniki z jej wnętrza i świeci.
- **`triangle_fill` orientuje ściany dowolnie** i nie nadaje im atrybutów: po zasklepieniu odwrócić na zewnątrz
  (`fill_loops(…, outward)`) i dopiero wtedy wołać `set_face_attrs`, inaczej łata jest czarna.
- **Usuwanie ścian „niewidocznych z zewnątrz”** oszczędza kilkanaście tys. trójkątów, ale za mało promieni robi dziury
  w kabinie (200 promieni wystarcza), a brzeg szyb wychodzi ząbkowany (dodany zapas 4 cm).
- **LOD2 bez wnętrza prześwituje**, bo ściany są jednostronne: bęben w osłonie silnika i wypełnienie pod szybami.
- **Puste węzły glTF mają te same nazwy co meshe** — filtr po nazwie musi sprawdzać też `type == "MESH"`.
- **Atlas nie jest powtarzalny co do piksela**: dwa przebiegi tego samego skryptu układają wyspy trochę inaczej.
  Porównywać liczby trójkątów i wygląd, nie pliki.
- Barwa farby w grze wychodzi wyraźnie jaśniejsza i cieplejsza niż wpisana (słońce złotej godziny): J3 to w skrypcie
  srgb(143, 152, 138), a na ekranie jasny szarozielony.
