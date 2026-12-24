# Grafika v2, etap G5 (uszkodzenia, wraki, efekty) — decyzje i pułapki (2026-12-24)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G5”. Tu tylko to, czego nie widać z kodu.

- **Części uszkodzeń powstają z gotowego GLB gry**, nie ze skryptów samolotów. Po zmianie `<samolot>-v2.glb` trzeba
  puścić `damage.py` jeszcze raz (test pilnuje, że kikut zaczyna się na cięciu skrzydła).
- **Efekty na zrzutach trzeba ustawić po kamerze ujęcia** (`gfx.stageEffects`): sortowanie i wstęgi liczone dla kamery gry
  dawały na zrzucie klin przez pół ekranu, którego w grze nie ma.
- **Prawdziwe zestrzelenie w teście**: boty przez minutę nikogo nie trafiły. Zadziałał skrypt uruchamiający serwer
  z podmienionym `GameRoom.prototype.step` (ustawia HP strefy i woła `onStructureKill`), bez zmian w repo.
- **Mantaflow w tle**: ujemne `alpha` = ciężka mgła, z niej wyszedł słup wody; symulacja cieczy niepotrzebna. Trzy symulacje
  naraz trwają tyle, co po kolei, bo każda i tak zajmuje cały procesor.
- **Pomiarów `--ms` nie robić, gdy w tle idzie ESLint albo Blender.**
