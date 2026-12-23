# Grafika v2, etap G2c (Spitfire) — decyzje i pułapki (2026-12-23)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G2c”. Tu tylko to, czego nie widać z kodu.

- **Dobre źródło przepiekać, nie malować od nowa.** `bake_maps(source_normals=True)` przelicza mapę normalnych źródła na
  styczną nowego atlasu; działa tylko, gdy siatka ma normalne źródła (`NormalDonor`) już PRZED wypiekiem.
- **Gęstość atlasu mierzyć na poszyciu**, nie medianą po wszystkich trójkątach. Zjadały ją wyspy niewidoczne z zewnątrz;
  pomniejszać całe wyspy (`hidden`), bo różna skala wewnątrz jednej wyspy ją rozrywa.
- **Położenie do testu brać z wierzchołków, nie z `Box3` obróconych węzłów** — pudełka zawyżały szyby o 10 cm.
- **`--linie` łatwo oszukuje**: pierwszy pomiar zastaje pozę z ujęcia, następny pozę z lotu (3–5 razy mniej migotania).
  Przez to przez chwilę „winne” były szyby. Pozę ustawiać na sztywno, punkt odniesienia mierzyć na początku i na końcu;
  z 300 m szum sięga 20–40 %.
- **Numery węzłów źródła** (`Object_162` = kadłub, `Object_166` = skrzydło) są opisane w `NODES` w `spitfire.py`.
- Kółko ogonowe zostaje widoczne w locie: w Mk IIa było stałe (decyzja usera, wbrew pierwotnemu planowi).
- `packages/client/src/combatant.ts` nie jest nigdzie importowany (pozostałość po SP) — do usunięcia przy refaktorze.
