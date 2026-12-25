# Menu v2, etap M6 (menu główne, pełny ekran) — decyzje i pułapki (2026-12-25)

Wynik i wskazówki dla M7: `docs/menu-v2.md`, sekcja „Wynik M6”. Tu tylko to, czego nie widać z kodu.

- **Test Esc w pełnym ekranie wymaga klawisza z Windows** (`keybd_event`), nie z CDP ani BiDi, i okna testowego na wierzchu. Chrome startować
  z `--app=<adres>`, a po przywróceniu okna wołać `Page.bringToFront`, inaczej klawisze trafiają w pasek adresu. Strzałki wymagają flagi
  „extended”, bez niej przychodzą jako `Numpad2`.
- **Przytrzymany Esc powtarza `keydown`**, więc przełączał menu pauzy w kółko. Każdy przełącznik na klawiszu musi odrzucać `e.repeat`.
- **Prośba o pełny ekran zużywa gest**, dlatego `Fullscreen` słucha na oknie, już po canvasie, który tym samym kliknięciem przejmuje mysz.
- **Enter na ekranie tytułowym kliknąłby pierwszy przycisk menu głównego**, gdyby nie `preventDefault`: przycisk dostaje fokus jeszcze w trakcie tego klawisza.
- **Pomiar rAF bez vsync w Chrome headless ma skoki po ok. 160 ms.** To cecha trybu, nie gry; porównywać średnie z naprzemiennych przebiegów.
