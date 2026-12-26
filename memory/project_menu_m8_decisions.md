# Menu v2, etap M8 (ekrany w meczu) — decyzje i pułapki (2026-12-25)

Wynik: `docs/menu-v2.md`, sekcja „Wynik M8”. Tu tylko to, czego nie widać z kodu.

- **Kolejność słuchaczy klawiatury jest celowa.** `menu/panel.ts` rejestruje swój przy imporcie, czyli przed sterowaniem lotem z `online-main.ts`. Nie używać
  `stopImmediatePropagation`: ten sam klawisz musi jeszcze dotrzeć do `Fullscreen` i do odblokowania dźwięku.
- **Ekrany meczu da się obejrzeć bez meczu:** w trybie dev zaimportować na stronie `/src/menu/results-screen.ts` i utworzyć ekran z własnymi danymi.
  Klasę `panel-open` trzeba wtedy zdjąć z `body`, inaczej tabela pod Tab i pasek po zestrzeleniu są niewidoczne.
- **Zerwanie sieci w teście:** podmienić `WebSocket` przed wczytaniem strony, zamknąć połączenie gry i kierować następne na martwy port. Tryb offline
  w CDP nie zrywa otwartego gniazda.
- **Zajęty port przy `vite preview`:** próba trafia wtedy po cichu w cudzą stronę. Sprawdzać, czy serwer wstał; tu na 4173 działa inny program.
- **Pomiar bez limitu klatek na Radeonie z procesora sam tworzy zacięcia** (0,3–1,7 s), bo kolejka karty się przepełnia. O płynności menu decyduje pomiar z vsync.
