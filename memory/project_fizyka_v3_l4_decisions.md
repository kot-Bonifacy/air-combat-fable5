# Fizyka v3, etap L4 (przeciągnięcie i bezwładność) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L4”. Tu tylko to, czego nie widać z kodu.

- **Czas zawrotu i strata energii to jedno pokrętło, nie dwa.** Każde podniesienie `postStallCdAdd` wydłuża zawrót na pełnym S. Nie szukać ustawienia,
  które daje „tak szybko jak 0,95 G i 1,5× drożej”: siatka oporu, spadku nośnej i zwału go nie zawiera.
- **Pokrętła spadku nośnej w przeciągnięciu nie ma celowo** (sprawdzone 4 i 10 %): tylko spowalniało zawrót, wbrew D2.
- **Bezwładność filtruje nadwyżkę n ponad lot po prostej, nie całe n.** Składowa równoważąca grawitację zmienia się z przechyłem; jej opóźnienie zaginałoby tor
  w każdej beczce.
- **Do filtra wraca n PO kopercie i limicie pilota.** Inaczej filtr pamiętałby nieosiągnięte 8 G i po puszczeniu S przeciążenie spadałoby za późno.
- **Regulator nad bezwładną beczką potrzebuje wyprzedzenia** (`rollCoastRad`), a `rollOutRad` musi odjąć kurs zebrany, zanim samolot zacznie się prostować.
  Samo zmniejszanie `ROLL_OUT_MARGIN` nie wystarczało. Analogiczne wyprzedzenie dla ciągnięcia niczego nie poprawiło.
- **Test jednego ticku mierzy teraz bezwładność.** Do koperty, krzywych i uszkodzeń używać `withoutInertia(plane)` z `testing/fixtures.ts`.
- **Zakręt ustalony w harnessie jest w pętli otwartej:** każde opóźnienie n przy wejściu zostawia trwałe opadanie i zawyża czas o 1,5 s. To nie jest strata osiągów.
- **Sonda zawrotu: przechył musi pasować do techniki.** Przechył liczony dla 0,85 G przy ciągnięciu 1,0 G zamieniał zawrót we wznoszenie i zaniżał pełne S.
- **Rozbicia asów są loterią na poziomie 1 na 500:** zmiana stałej o 0,02 s przenosi je na inne ziarno. Przed wnioskiem obejrzeć przebieg, a wysokość nad ziemią
  liczyć terenem z ziarna pokoju (`createTerrain(seed)`), nie domyślnym.
- **Otwarte:** as na granicy przeciągnięcia wznosi się prosto w zbocze zamiast zakręcić (Bf 109, ziarno 118 w parze ze Spitfire'em).
