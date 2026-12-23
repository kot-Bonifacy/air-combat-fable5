# Grafika v2, etap G2a (Bf 109) — decyzje i pułapki (2026-12-23)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G2a”. Tu wskazówki dla G2b i G2c.

- **Najpierw odczytać macierz modelu z działającej gry** (`__acDebug.gfx.localMesh()`), wypalić ją w skrypcie i
  dopiero potem usuwać podwozie. Autocentrowanie po bbox liczyło ukryte koła; test pilnuje położenia ±2 cm.
- **Linie to płaszczyzny w układzie gry**, a szerokość jest dzielona przez nachylenie powierzchni, dzięki czemu
  rowek ma stałą szerokość także na krzywiźnie. `np.interp` poza zakresem trzyma skrajną wartość: sadza bez
  zera na końcu przedziału rozlewa się na cały kadłub.
- **UV do atlasu**: nie używać `merge_overlap`; przed wejściem w tryb edycji ustawić tryb ścian i wyczyścić
  zaznaczenie wierzchołków, inaczej `smart_project` rozwija cały samolot.
- **`triangle_fill`** nie wypełnia pętli z przerwą i nie zgłasza błędu; sprawdzać liczbę ścian.
- **Goły metal odbija ciemne morze** (granatowe plamy), stąd metaliczność odprysków ≤ 0,7 i szorstkość ok. 0,5.
- **LOD-y**: najpierw uproszczenie całości, potem cięcie na skrzydła, a normalne przeniesione atrybutem;
  odwrotna kolejność daje szczelinę i widoczny szew na cięciu (x = ±2,6 m).
- Nit ma w atlasie ok. 2–3 px; z kamery pościgowej (2 cm na piksel) widać tylko linie blach.
