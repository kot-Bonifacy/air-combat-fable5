# Grafika v2, etap G6 (obiekty na ziemi) — decyzje i pułapki (2026-12-24)

Wynik i pomiary: `docs/grafika-v2-blender.md`, sekcja „Wynik G6”. Tu tylko to, czego nie widać z kodu.

- **Blender wypieka obiekty po kolei**: 30 brył trwało 54 s, a scalone w jedną 7 s. Współrzędne „Object” wtedy nie działają,
  dlatego materiały czytają atrybut `local`.
- **Cycles rysuje obie strony ściany, gra tylko przód.** Na renderze wszystko wyglądało dobrze, a w grze znikały boki namiotów.
  `groundkit.Shape.build` ustala przód promieniami; nowe bryły i tak obejrzeć w grze.
- **Bardzo ciemne barwy robią się w grze nasycone** (początek krzywej `NeutralToneMapping`): szara stal była granatowa.
  Pomogła cieplejsza farba, nie samo światło.
- **Nazwa węzła zajęta przez wzorzec** dostaje po cichu `.001` (latarnia); złapał to dopiero test kontraktu pliku.
- **Zdarzenia AA w prawdziwym meczu** sprawdza serwer z podmienionym `GameRoom.prototype.step` (jak w G5): `spawnAaBullets`
  i `queueEvent`. Kąty luf i widoczność wraku czyta się z `__acDebug.gfx.emplacements`.
- **W Git Bash `( polecenie & echo $! )` daje numer powłoki, nie node**: stary serwer zostaje na porcie, a próba po cichu z nim gra.
