# Fizyka v3: raport przed/po

Wygenerowany 2026-12-25 przez `scripts/fizyka-v3.report.test.ts` (polecenia w nagłówku pliku).
„Przed” to fizyka sprzed L1 (commit `a6b9a31`), „po” to stan po L6. Każda kolumna używa własnych parametrów samolotów i harnessu ze
swojego commita. Opis zmian: `docs/fizyka-v3-poprawki.md`.

Na mocy bojowej prędkość do 3000 m, przeciągnięcie, wznoszenie i zakręt ustalony miały zostać bez zmian. Reszta różnic jest zamierzona.

## Spitfire Mk IIa

### Prędkość maksymalna [km/h TAS]

| | Przed | Po |
|---|---|---|
| 100 m, moc bojowa | 464 | 464 |
| 100 m, WEP | 501 | 501 |
| 3000 m, moc bojowa | 528 | 528 |
| 3000 m, WEP | 570 | 570 |
| 5500 m, moc bojowa | 566 | **572** |
| 5500 m, WEP | 612 | **572** |
| 7600 m, moc bojowa | 458 | **563** |
| 7600 m, WEP | 504 | **563** |

### Przeciągnięcie, wznoszenie, zakręt ustalony

| | Przed | Po |
|---|---|---|
| Przeciągnięcie [km/h IAS] | 118 | 118 |
| Wznoszenie 100 m, moc bojowa [m/s] | 15.6 | 15.6 |
| Zakręt 360° na 500 m, moc bojowa [s] | 18.4 | 18.4 |
| Wznoszenie 100 m, WEP [m/s] | 16.7 | **19.9** |
| Zakręt 360° na 500 m, WEP [s] | 18.4 | **17.3** |
| Czas do 6000 m [s] | 345 | **354** |

### Manewry z pełnym pipeline’em

| | Przed | Po |
|---|---|---|
| Zawrót 180° z 250 km/h, 100 m [s] | 7.3 | 7.3 |
| Zawrót 180° z 350 km/h, 100 m [s] | 5.7 | **5.8** |
| Zawrót 180° z 450 km/h, 100 m [s] | 6.9 | **7.2** |
| Beczka 360° przy 250 km/h [s] | 4.6 | **4.7** |
| Beczka 360° przy 400 km/h [s] | 6.5 | **6.4** |
| Pętla z 300 km/h [s] | 13.5 | 13.5 |
| Pętla z 350 km/h [s] | 11.9 | 11.9 |
| Koszt beczki z 300 km/h [km/h] | 0.8 | **8.6** |
| Ps przy 5 G i 350 km/h [m/s] | -27.1 | -27.1 |
| Zoom 45° bez ciągu [m] | 1008 | 1008 |

### Skraje koperty (sondy v3)

| | Przed | Po |
|---|---|---|
| Cel 2° w bok, 250 km/h [s] | 5.6 | **0.6** |
| Cel 5° w bok, 400 km/h [s] | 6.8 | **1.3** |
| Cel 3° w górę, 550 km/h [s] | 4.8 | **1.8** |
| Trzymane S bez silnika, największe G | 4.6 | **2.7** |
| 1 → 4 G [s] | 0.02 | **0.10** |
| Lot odwrócony, zniszczony ogon: odchylenie po 3 s [°] | 18.8 | **0.0** |
| 450 → 250 km/h ze zdjętym gazem [s] | 55 | **39** |

## Bf 109 E-3

### Prędkość maksymalna [km/h TAS]

| | Przed | Po |
|---|---|---|
| 100 m, moc bojowa | 474 | 474 |
| 100 m, WEP | 510 | 510 |
| 3000 m, moc bojowa | 539 | 539 |
| 3000 m, WEP | 581 | 581 |
| 5500 m, moc bojowa | 515 | **551** |
| 5500 m, WEP | 559 | **551** |
| 7600 m, moc bojowa | 433 | **535** |
| 7600 m, WEP | 488 | **535** |

### Przeciągnięcie, wznoszenie, zakręt ustalony

| | Przed | Po |
|---|---|---|
| Przeciągnięcie [km/h IAS] | 126 | 126 |
| Wznoszenie 100 m, moc bojowa [m/s] | 13.9 | 13.9 |
| Zakręt 360° na 500 m, moc bojowa [s] | 23.3 | **23.4** |
| Wznoszenie 100 m, WEP [m/s] | 15.7 | **17.9** |
| Zakręt 360° na 500 m, WEP [s] | 23.4 | **21.9** |
| Czas do 6000 m [s] | 433 | **418** |

### Manewry z pełnym pipeline’em

| | Przed | Po |
|---|---|---|
| Zawrót 180° z 250 km/h, 100 m [s] | 9.1 | **8.9** |
| Zawrót 180° z 350 km/h, 100 m [s] | 6.8 | 6.8 |
| Zawrót 180° z 450 km/h, 100 m [s] | 6.3 | **6.6** |
| Beczka 360° przy 250 km/h [s] | 3.9 | **4.1** |
| Beczka 360° przy 400 km/h [s] | 5.3 | **5.4** |
| Pętla z 300 km/h [s] | 16.1 | **16.2** |
| Pętla z 350 km/h [s] | 14.9 | **14.8** |
| Koszt beczki z 300 km/h [km/h] | 0.3 | 0.3 |
| Ps przy 5 G i 350 km/h [m/s] | -53.7 | -53.7 |
| Zoom 45° bez ciągu [m] | 1032 | 1032 |

### Skraje koperty (sondy v3)

| | Przed | Po |
|---|---|---|
| Cel 2° w bok, 250 km/h [s] | 4.2 | **0.5** |
| Cel 5° w bok, 400 km/h [s] | > 10 | **1.1** |
| Cel 3° w górę, 550 km/h [s] | 4.5 | **1.6** |
| Trzymane S bez silnika, największe G | 3.2 | **2.1** |
| 1 → 4 G [s] | 0.02 | **0.12** |
| Lot odwrócony, zniszczony ogon: odchylenie po 3 s [°] | 18.8 | **0.1** |
| 450 → 250 km/h ze zdjętym gazem [s] | 56 | **40** |

## A6M2 Zero

### Prędkość maksymalna [km/h TAS]

| | Przed | Po |
|---|---|---|
| 100 m, moc bojowa | 441 | 441 |
| 3000 m, moc bojowa | 499 | 499 |
| 5500 m, moc bojowa | 479 | **532** |
| 7600 m, moc bojowa | 429 | **527** |

### Przeciągnięcie, wznoszenie, zakręt ustalony

| | Przed | Po |
|---|---|---|
| Przeciągnięcie [km/h IAS] | 104 | 104 |
| Wznoszenie 100 m, moc bojowa [m/s] | 14.8 | 14.8 |
| Zakręt 360° na 500 m, moc bojowa [s] | 14.9 | **15.0** |
| Czas do 6000 m [s] | 375 | **378** |

### Manewry z pełnym pipeline’em

| | Przed | Po |
|---|---|---|
| Zawrót 180° z 250 km/h, 100 m [s] | 5.7 | 5.7 |
| Zawrót 180° z 350 km/h, 100 m [s] | 5.7 | **6.0** |
| Zawrót 180° z 450 km/h, 100 m [s] | 8.3 | **8.7** |
| Beczka 360° przy 250 km/h [s] | 4.3 | **4.4** |
| Beczka 360° przy 400 km/h [s] | 34.6 | **25.6** |
| Pętla z 300 km/h [s] | 10.2 | 10.2 |
| Pętla z 350 km/h [s] | 9.4 | **9.5** |
| Koszt beczki z 300 km/h [km/h] | 2.8 | **11.3** |
| Ps przy 5 G i 350 km/h [m/s] | -12.8 | -12.8 |
| Zoom 45° bez ciągu [m] | 972 | 972 |

### Skraje koperty (sondy v3)

| | Przed | Po |
|---|---|---|
| Cel 2° w bok, 250 km/h [s] | > 10 | **0.5** |
| Cel 5° w bok, 400 km/h [s] | > 10 | **1.7** |
| Cel 3° w górę, 550 km/h [s] | 4.9 | **1.8** |
| Trzymane S bez silnika, największe G | 4.9 | **2.8** |
| 1 → 4 G [s] | 0.02 | **0.10** |
| Lot odwrócony, zniszczony ogon: odchylenie po 3 s [°] | 18.9 | **0.0** |
| 450 → 250 km/h ze zdjętym gazem [s] | 50 | **37** |
