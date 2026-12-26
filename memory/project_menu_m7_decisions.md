# Menu v2, etap M7 (walka z botami, gra wieloosobowa) — decyzje i pułapki (2026-12-25)

Wynik i wskazówki dla M8: `docs/menu-v2.md`, sekcja „Wynik M7”. Tu tylko to, czego nie widać z kodu.

- **Dwóch graczy w jednym Chrome wymaga osobnych profili** (`Target.createBrowserContext` w CDP). Dwie zwykłe karty dzielą `localStorage`: token, pseudonim
  i samolot, więc druga przejmuje miejsce pierwszej.
- **`Emulation.setFocusEmulationEnabled` jest konieczne** przy dwóch stronach naraz, inaczej tylko jedna ma fokus i pisanie na czacie w drugiej nie działa.
- **Środek wiersza `◂ wartość ▸` to lewa strzałka.** Klikając wiersz w teście, celować w etykietę.
- **Naturalny koniec meczu w teście:** jeden przeciwnik i `__acDebug.overrideInput` z nosem w dół; tabela wyników jest po kilkunastu sekundach.
- **Pole z fokusem usunięte z drzewa i wstawione z powrotem traci fokus**, a `select()` zaznacza cały tekst. Stąd `LiveScreen` i warunek w `MenuUI.select`.
- **Po zmianie ekranu czekająca akcja sieciowa jest porzucana** (`onScreen` w `online-main.ts`), żeby spóźnione połączenie nie wciągnęło gracza do pokoju.
