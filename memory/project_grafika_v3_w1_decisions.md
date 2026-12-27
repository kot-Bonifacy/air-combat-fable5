# Grafika v3 W1 — obraz w HDR (2026-12-27)

Liczby i pełna lista pułapek: „Wynik W1” w `docs/grafika-v3-rtx.md`. Tu to, co przyda się przy następnych etapach.

- **Cel „obraz jak dotąd” wymagał trzech przeliczeń, nie jednego:** barwy (odwrotność tone mappingu i sRGB), krycia (`linearCover`)
  i mgły (`inFog`). Samo przeliczenie barwy dało rzadszy dym, jaśniejsze śmigło i słabsze cienie pod samolotem.
- **Odwrócenie tone mappingu rozjaśnia ponad biel, więc wolno je stosować tylko przy pełnym kryciu.** Przy cienkim kryciu
  światło 2 dawało czerwone aureole wokół błysków z luf; stąd parametr `full` w `sceneLight`.
- **Światło dodawane (ogień, błyski) to kwadrat barwy razy `GLOW_GAIN`.** Dokładny wzór na dodawanie na ekranie zależy od tła
  i rozjaśniał słabe składowe, przez co ogień bladł.
- **Porównywanie zrzutów:** chmury i fale zależą od czasu od startu, więc porównywać trzeba przebiegi z tą samą listą ujęć w tej
  samej kolejności; inaczej różnice w chmurach i blasku na wodzie to szum. Efekty mają losowy obrót przy każdym odegraniu.
- **Pasów na niebie nie widać w JPEG** (kompresja robi własne): mierzyć średnią rzędów z `readPixels` zaraz po `pipeline.render`.
- **Utratę kontekstu sprawdzać na zrzucie samolotu, nie krajobrazu:** bez mapy otoczenia teren wygląda dobrze, a samolot brązowieje.
