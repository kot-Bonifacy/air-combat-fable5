# Grafika v3 W8 — cienie chmur i dopracowanie (2026-12-27)

Wynik i pomiary: „Wynik W8” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Mgłę wokół kamery dobierać testem, nie okiem.** Na zrzucie pierwsza wersja wyglądała dobrze, a chowała wroga na „niskiej” prawie dwa razy częściej niż na „wysokiej”. Parametry wybrała pętla po 60 kombinacjach w teście pościgów (12 s).
- **Cienie na wyspie widać dopiero po ok. 8 minutach od wczytania strony**: zrzut zaraz po starcie ich nie pokaże i wygląda to jak błąd. Do ujęć służy `blowS` w `gfx-shots.mjs`; wiatr da się przesuwać tylko w przód.
- **Prześwit z góry i od strony słońca to dwie różne plamy.** Odbicia liczone z mapy cienia byłyby o ponad połowę za długie, dlatego mapa ma dla nich osobne kanały.
- Szara chmura odbita w błękitnej wodzie wygląda na fioletową, bo tone mapping odejmuje najsłabszą składową; stąd poprawka barwy w `water.ts`.
- `Uint8Array.from(tablica, funkcja)` na 4 mln liczb trwa ćwierć sekundy, zwykła pętla kilka milisekund.
- `isRenderTargetTexture` nie przechodzi przez klonowanie uniformów w three (zostaje `null`), więc mapa wspólna dla materiałów `three` musi być zwykłą `DataTexture`.
- Pomiar menu różni się między przebiegami o 0,3–0,4 ms, więc „przed” i „po” mierzyć po dwa razy w tej samej sesji.
