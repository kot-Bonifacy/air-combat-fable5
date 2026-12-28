# Grafika v3 W14 — ruchome stery i Spitfire (2026-12-28)

Wynik, pomiary i lista kroków dla W15 i W16: „Wynik W14” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Zacząć od obejrzenia źródła w Blenderze** (składowe siatek, brzegi, przekroje). W Spitfire'ie stery były gotowymi bryłami i etap skrócił się o połowę; w Bf 109 i Zero trzeba je wyciąć.
- Obrys klapy odczytany z renderu tekstury od spodu, w rzucie prostokątnym: piksele przeliczają się wprost na metry. Klapa zamknięta wygląda dzięki temu dokładnie jak dawniej.
- Wychylenia sprawdzać na modelu od razu po próbnym wypieku (`--draft`, 31 s), zanim powstanie kod gry; pełny wypiek trwa ok. 1,5 min.
- `demands` w predyktorze to żądania przed kopertą, więc dzielimy je przez to, co samolot może przy tej prędkości. Obce stery liczą się z obrotu między klatkami; stała 0,12 s wystarcza, żeby skoki między snapshotami nie były widoczne.
- Zmiana „ultra” → „wysoka” w ciągu 2,5 s wstawiała 4K po zmianie poziomu. Wyszło dopiero przy przełączaniu poziomów w trakcie meczu, a nie na zrzutach; sprawdzać to przy każdym pliku dociąganym tylko na jednym poziomie.
- Atlas 4K daje z wysokości walki niewiele (D8): liczą się wychylenia i połysk. W W15 i W16 nie poświęcać mu czasu.
- Kopię poprzedniego commita do pomiarów (`git worktree` z dowiązanym `node_modules`) kasować po kolei: najpierw dowiązania (`cmd /c rmdir`), dopiero potem kopia, inaczej można skasować prawdziwe `node_modules`.
