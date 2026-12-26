# Lotnisko, etap N3 (obraz i dźwięk) — decyzje i pułapki (2026-12-26)

Wynik i liczby: `docs/lotnisko.md`, sekcja „Wynik N3”. Tu tylko to, czego nie widać z kodu.

- **Części wycina osobny skrypt z gotowego pliku menu**, a nie `gear.py`. Dzięki temu pliki menu i wypieczony cień stanowiska (`apron.py`) zostają bez zmian, a UV i tekstura są wspólne.
- **Chowane koło trzeba mierzyć na krawędziach, nie w środku.** Skrzydło ku przodowi jest cieńsze i opona Zero wychodziła górą, choć w środku wnęki się mieściła. Przesunięcie zawiasu prawie nic nie dawało,
  pomogło opuszczenie koła o 1,5 cm (`sink`). Progu testu (1 cm) nie podnosić, poprawiać model.
- **Fizyka i obraz mają inny grunt** (siatka fizyki i rysowana), więc na ziemi klient przesuwa sam obraz (`groundFitM`), wygładzony w 0,12 s. Fizyki i snapshotu to nie rusza.
- **Cień: głębię liczy piksel z płaszczyzny gruntu**, więc wszystkie trójkąty mają ją identyczną i nakładające się części nie ciemnieją podwójnie. Dlatego nie potrzebuje bufora szablonu.
- **Próg 0,5 s lotu przed stukiem** chroni przed dźwiękiem i kurzem przy korekcie predykcji.
- **Próba dwóch kart:** serwer testowy nadpisuje `GameRoom.prototype.step` i stawia samolot na podejściu; na Windows importy w takim skrypcie muszą mieć `file:///C:/…` i rozszerzenie `.mts`. Sterowanie przez
  `__acDebug.pilot(fn)`. HUD pokazuje wtedy „podwozie schowa się po starcie”, bo klawisz G nie był wciśnięty; to skutek próby, nie błąd.
- **Pomiar kosztu:** `gfx-shots.mjs --bots 7 --shots osiemlot,osiempas --quality low --igpu --ms`, pojedynczo, bo równoległe przebiegi fałszują czas.
