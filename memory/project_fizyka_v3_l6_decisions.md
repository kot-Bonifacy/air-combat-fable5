# Fizyka v3, etap L6 (ujemne G, hamowanie śmigłem) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L6”, raport przed/po w `docs/fizyka-v3-raport.md`. Tu tylko to, czego nie widać z kodu.

- **Beczka z klawiatury to −1 G na plecach**, bo `keyboardDemands` trzyma lot po prostej. Każdy skutek ujemnego G trafia więc w zwykłe beczki, a nie tylko
  w pchanie. Próg −1,05 G zdejmuje ten koszt, ale razem z nim przerywanie w locie odwróconym. Wybór progu jest po stronie usera.
- **Gaz pytać przez `effectiveThrottle`**, nie `state.throttle`: dopiero ono zna pusty bak i pusty gaźnik. Uszkodzenia silnika dochodzą osobno.
- **Wrak ma gaz 0, ale śmigło stoi**, więc `stepWreck` wyłącza opór śmigła. Z nim wrak bez skrzydła spadał dłużej niż 25 s (kryterium L5).
- **Pomiar beczek mierzy teraz także silnik.** Do samych lotek używać `withInjection(plane)` z `testing/fixtures.ts`.
- **Szybki powrót mocy chroni boty:** przy napełnianiu komory przez 3 s jeden as na 120 walk wbił się w ziemię, przy 2 s żaden na 720.
- **Sonda pchania: po 10 s samolot bywa na plecach**, więc puszczone stery dają dalej ujemne G i silnik nie wraca. Powrót mierzyć przy ściągniętym drążku.
- **Raport przed/po** ładuje stary kod przez `git archive` do ignorowanego `build/` wewnątrz repo (stamtąd widać `node_modules`), bez worktree.
- **Otwarte po v3:** zderzenia asów Spitfire–Zero (ok. ¼ walk), as wznoszący się prosto w zbocze, ustawianie nosa do toru nie słabnie przy małej prędkości,
  WEP powyżej 5000 m grzeje bez zysku.
