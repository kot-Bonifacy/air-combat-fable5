# Grafika v3 W2 — niebo i powietrze (2026-12-27)

Liczby i pełna lista pułapek: „Wynik W2” w `docs/grafika-v3-rtx.md`. Tu to, co przyda się przy następnych etapach.

- **Kontrast mierzyć barwą, nie samą jasnością** (`kontrast` w `gfx-shots`: klatka z samolotem i bez niego). Na niebieskim niebie jasność samolotu jest
  bliższa tłu niż na dawnym beżowym, a mimo to widać go tak samo, bo różni się odcieniem. W3 (krzywa kontrastu) porównywać z wynikami po W2.
- **Prawdziwe proporcje nieba do słońca dają za ciemne niebo** (zenit 0,03 białej kartki). Stąd `SKY_GAIN`; przy 2,8 samolot z 2 km na niebie był o 1–5 % mniej widoczny.
- **Z 10 m horyzontu nie zmiękczy żadna mgła**: morze od 5 km dalej to 2 piksele. Robi to osobne przymglenie w `water.ts` dla kątów poniżej ok. 1°.
- **Pas mgły z wysoka brał się z krańca siatki morza, nie z powietrza**: mgła musi być pełna przed krawędzią tafli, więc pomogło dopiero jej wydłużenie.
- **Czas klatki w 4K potrafi się różnić o 0,25 ms między dwoma przebiegami** tego samego kodu; przy budżetach rzędu 0,3 ms mierzyć dwa razy.
