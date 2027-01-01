# Grafika v3 W3 — obróbka obrazu (2026-12-27)

Liczby i pełna lista pułapek: „Wynik W3” w `docs/grafika-v3-rtx.md`. Tu to, co przyda się przy następnych etapach.

- **Maska zamiast osobnego przebiegu:** cienie w zakamarkach nakładane po całej scenie trafiałyby na dym. Zamiast rysować scenę w dwóch częściach, przezroczyste materiały
  mnożą alfę bufora przez (1 − krycie). Drzewa mają alpha-to-coverage, więc same zapisują ok. 1; dlatego 1 znaczy „widać całą”, a nie odwrotnie.
- **Odejmowanie poświaty od nieba dawało fiolet**; smuga cienia mnoży światło, więc odcień zostaje.
- **Promieni prawie nie widać, gdy słońce chowa się za gładką granią**: potrzebują szczelin (drzewa, brzeg chmury). Oceniać je na `promienielas`, a nie na `promienie`.
- **Krzywa kontrastu o środku 0,34 gasiła samolot w cieniu na tle lasu**; 0,23 rozjaśnia średnie tony, a cieni prawie nie rusza.
- **Kontrast mierzyć na tym samym poziomie jakości co „przed”**: cienie w zakamarkach działają tylko od „wysokiej”, więc „średnia” wypada lepiej.
- Zrzuty czterema przeglądarkami naraz przy jednym `npm run dev` w tle trwają 25 s zamiast 70; pomiary czasu zawsze pojedynczo.
