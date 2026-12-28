# Grafika v3 W11 — trawa i podszyt (2026-12-28)

Wynik i pomiary: „Wynik W11” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Mapa gruntu z shadera wyspy zamiast powtarzania jego reguł w trawie:** barwa, granice i cienie zgadzają się same. Rysuje się ją co ok. 24 m lotu; razem z doborem kwadratów kosztuje najwyżej 0,5 ms.
- **Koszt robiły wierzchołki, a nie piksele:** paproci i kamieni było więcej trójkątów niż trawy. Pomogły osobne, krótsze zasięgi dla każdego rodzaju i pomijanie kamieni tam, gdzie mapa skał ich nie ma (1,1 → 0,5 ms w 1440p).
- **`smoothstep` z marginesem przepuszcza zero:** przy udziale 0 zostawały pojedyncze strzępki na pasie startowym i przy stanowisku z menu. Sprawdzać zawsze miejsca, w których ma nie być nic.
- **Odbicie lustrzane w shaderze odwraca ścianki:** odbity kamień wyglądał jak czarna dziura. Odbijać tylko miejsce, nie kształt.
- Wyskakiwanie kęp wykrywa porównanie klatki z lotu z tym samym kadrem dobranym od zera (`gfx-shots --przelot`). Na oko, na zrzutach, nie było go widać.
- **Wyciek tekstur przy zmianie poziomu** wyszedł dopiero po trzech przełączeniach tam i z powrotem; jedno niczego nie pokazuje, bo pliki jeszcze się wczytują.
- Średnia barwa z trawą i bez (`--trawa`) ustawiła jasność w dwóch próbach zamiast zgadywania ze zrzutów.
- `flora.py` nie daje identycznych plików za każdym razem: normalne, cień i dane w wierzchołkach zależą od szumu renderu na karcie. Barwy i kształt bliskich drzew wychodzą co do bajtu.
