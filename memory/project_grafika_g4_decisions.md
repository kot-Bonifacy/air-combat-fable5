# Grafika v2, etap G4 (wyspa i chmury) — decyzje i pułapki (2026-12-24)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G4”. Tu tylko to, czego nie widać z kodu.

- **Wypiek heightmapy = render z góry kamerą ortograficzną**, biały materiał, zero odbić. Bez UV i bez pułapek operatora `bake`.
- **Skrypt sam sprawdza wynik** marszem po heightmapie w stronę słońca i kończy się błędem poniżej 90 % zgodności: łapie pomylone osie.
- **WebP zapisuje kanał B najgorzej** (kratka w ciemnych miejscach). Najważniejsze dane dawać do G, a światło zapisywać jako pierwiastek.
- **Cycles nie odszumia krycia objętości**: ziarno na brzegach znika po uśrednieniu alfy z renderów o różnych `seed`.
- **Zrzuty robione w chwili nadpisywania tekstury pokazują scenę bez niej** i bez błędu w konsoli. Najpierw poczekać na Blendera.
- **Chmury trafiają nad górę dopiero po kilku minutach dryfu**; do obejrzenia styku przesunąć je na chwilę w `createCloudField`.
