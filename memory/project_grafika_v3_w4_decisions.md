# Grafika v3 W4 — rzeźba i mapy wyspy (2026-12-27)

Wynik, lista plików i wskazówki dla W5: „Wynik W4” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Erozję liczy Node, nie Blender:** w Blenderze nie ma `scipy` ani `numba`, a pętla po 4,7 mln oczek w Pythonie trwałaby godziny. W Node to 13 s, a drobna rzeźba 8192² w wątkach drugie tyle.
- **OSL w Blenderze 5.3 (podgląd):** działa tylko na procesorze; tekstura o nazwie wziętej z tablicy, okresowe zawijanie i parametr `alpha` dają czerń albo zero bez żadnego błędu;
  `noise()` w wyrażeniu z barwą zwraca trzy różne liczby (różowe i zielone plamy), więc rzutować na `float`; `smoothstep` z odwróconymi progami nie działa.
- **Dziwny obraz w podglądzie najpierw sprawdzić w shaderze podglądu, potem w plikach.** Trzy razy winny był podgląd, a raz niepotrzebnie zmieniłem jakość tekstur.
- **Odczyt AVIF sprawdzać w prawdziwym Chrome** (WebGL, `UNPACK_COLORSPACE_CONVERSION` wyłączone, bez mnożenia przez alfę): `<img>` i `createImageBitmap` dają to samo.
- **Jednakowa jakość AVIF nie jest jednakowa dla wzroku:** na piasku i śniegu jakość 62 ściera 40 % drobnego wzoru, a na skale nic nie widać.
- Test stref zerowych na siatkach 12, 24 i 48 m łapie to, czego nie widać w samym pliku: grubsza siatka przeciąga sąsiedni węzeł pod budynek.
