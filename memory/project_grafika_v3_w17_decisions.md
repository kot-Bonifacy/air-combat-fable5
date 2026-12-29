# Grafika v3 W17 — odbicia, strojenie i domknięcie (2026-12-29)

Wynik i pomiary: „Wynik W17” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Odbić nie oceniać na zwykłym samolocie:** farba jest matowa i różnicę ledwo widać. Ujęcia `lustro*` robią samolot z chromu, a `--odbicia` porównuje kostkę z prawdziwym widokiem w sześć stron.
- Skąd bierze się wolny start, pokazało podsłuchanie `getProgramInfoLog`: to pierwsze miejsce, w którym `three` czeka na kartę. Długie czekanie na shaderze, który jest już skompilowany, to zaległe rysowanie i wysyłanie tekstur.
- Pomiar wczytywania ma sens tylko na nowym profilu Chrome (shadery zostają w pamięci podręcznej), a listę pobranych plików trzeba powiększyć (`setResourceTimingBufferSize`), bo domyślnie mieści 250 pozycji i gubi modele.
- Tekstury „ultra” dociągają się kilka sekund po zmianie poziomu, więc licząc pamięć, trzeba poczekać, aż przestanie rosnąć. Po utracie kontekstu licznik `pamiecMB` zawyża, bo nie widzi zniknięcia starych tekstur.
- Próby bez pomiaru czasu mogą iść równolegle na jednym `npm run dev`; każde uruchomienie `gfx-shots` ma własny profil. Pomiary `--ms` tylko pojedynczo.
- Barwę piasku stanowiska porównywać z wydmami na „wysokiej” i „ultra” osobno: różnią się odcieniem, a pełne wyrównanie do jednej psuje drugą.
