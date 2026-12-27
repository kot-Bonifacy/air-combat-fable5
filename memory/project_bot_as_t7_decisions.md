# Bot „as” v3, etap T7 (sprawdzenie całości) — decyzje i pułapki (2026-12-27)

Wynik i liczby: `docs/bot-as-v3.md`, „Wynik T7”. Etap otwarty: brakuje nagrań doświadczonego gracza. Tu tylko to, czego nie widać z kodu.

- **Zestaw z §4 nie widzi sytuacji, w których as czeka.** Boty zawsze lecą od razu na siebie, więc słabość patrolu wyszła dopiero na nagraniach z symulowanym graczem. Przy następnych „as gra źle” najpierw nagrać taką sytuację, potem zbudować
  sondę jak `zone-watch-probe.ts`.
- **Gracz lecący prosto przed siebie nigdy nie spotka asa:** as pilnuje strefy i wygrywa nią mecz. W sondach człowiek musi lecieć do strefy albo na asa.
- **Rozbicia „sprawnych” w `ace-melee` są kruche:** każda zmiana lotu tasuje walki. Przed uznaniem winy zmiany policzyć 120 ziaren przed i po oraz obejrzeć ostatnie sekundy.
- **`patrolTurnDeg` działa tylko bliżej niż 2 km od środka strefy**, dalej as wraca pełnym zakrętem, inaczej wychodziłby poza 3 km.
