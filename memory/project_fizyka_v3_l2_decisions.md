# Fizyka v3, etap L2 (ciąg, WEP, wysokość) — decyzje i pułapki (2026-12-24)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L2”. Tu tylko to, czego nie widać z kodu.

- **Uszkodzenia silnika zostają w `effectivePlaneConfig`, wbrew planowi.** `thrustForce` dostaje już efektywny config, więc moc odniesienia maleje razem
  z mocą i uszkodzenie skróciłoby się w limicie. Dlatego `staticThrustN` jest tam mnożone przez moc^(2/3). Usunięcie tej linii = pełny limit przy zepsutym silniku.
- **Limit liczy się z ułamków mocy, nie z watów:** zniszczony silnik ma moc 0, więc iloraz mocy dałby 0/0 = NaN.
- **`powerCurve` kończy się na wysokości krytycznej.** Dopisanie punktu wyżej przesuwa początek spadku ∝ ρ, a nie tylko kształtuje krzywą.
- **Zapaść mocy z R4 była celowa** (czas wznoszenia Bf 109). Nie przywracać jej: decyzja D7 stawia prędkość na wysokości wyżej.
- **10 ziaren pojedynków to za mało:** pary z Zero pokazują zero rozbić, a na 40 ziarnach nadal je mają.
- **Porównanie dwóch wersji fizyki na `GameRoom`:** worktree wewnątrz repo i osobny config vitest z `root` oraz aliasem `@air-combat/shared` na `src/index.ts`
  worktree. Bez aliasu worktree po cichu ładuje `shared` z głównego katalogu, bo junction w `node_modules` wskazuje tam.
