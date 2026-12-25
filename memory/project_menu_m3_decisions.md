# Menu v2, etap M3 (podwozie Zero) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/menu-v2.md`, sekcja „Wynik M3”. Tu tylko to, czego nie widać z kodu.

- **`pk.decimate` niszczy płaskie, cienkie blachy**: osłona zawiasu goleni zwinęła się w drzazgę, a testy tego nie pokazały (widać dopiero na ujęciu
  `wneka-prawa`). Trójkąty odejmować z tarcz piast i opon, nie z osłon.
- **Zawiasów klapy koła nie dokładać**: leżą powyżej poszycia, w skrzydle, więc tylko zajmowałyby trójkąty.
- **Progi płatów po |x| zakładają symetrię**, a źródło jej nie ma (prawa goleń 13 mm dalej). Najpierw wyrównać, potem dzielić.
- **Próbna scena w three.js bez pisania strony**: Vite z `packages/client` na osobnym porcie, headless Chrome przez CDP i w `Runtime.evaluate`
  `import('/@id/three')`, `import('/src/world.ts')` (`createSkyEnvironment`), `import('/src/island-light.ts')` (`SUN_DIR`). Całość trwa ok. 3 s.
