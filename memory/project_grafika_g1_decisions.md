# Grafika v2, etap G1 (las i teren) — decyzje i pułapki (2026-12-23)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G1”. Tu tylko to, czego nie widać z kodu.

- **Źródła drzew są zniszczone**: dawne odchudzenie do 1 % zjadło korony, a gałązki nie mają alfy w żadnym pliku.
  Pnie i rozkład listowia są dobre, więc korony powstają od nowa z kart gałęzi. Pełne skany (0,1–0,9 GB) niepotrzebne.
- **Najwięcej czasu na słabej karcie dało niewidoczne dno morza i zbędne odczyty tekstur**, nie las: teren 45 → 5 ms.
  Przy nowych powierzchniach najpierw pytać, co zasłania nieprzezroczysta woda.
- **Las musi być ciemniejszy od łąki.** Przy barwach wprost z tekstur świecił na zboczach w cieniu.
- **`textureGrad` w gałęziach**: automatyczne pochodne wewnątrz `if` są nieokreślone i dają szwy na granicach warstw.
- **Alfa w mipmapach maleje**, więc korony z daleka znikają; próg rośnie z poziomem mipmapy, a brzeg wygładza MSAA.
- **`gfx-shots`**: potomek Chrome trzyma potok stderr, więc skrypt musi kończyć się `process.exit()`.
- **Stary kod do porównań**: `git worktree` WEWNĄTRZ repo znajduje `node_modules` piętro wyżej, bez instalacji i dowiązań.
- `prettier --write` na `online-main.ts` przeformatowuje niezwiązane fragmenty (plik nie jest sformatowany) — nie puszczać.
