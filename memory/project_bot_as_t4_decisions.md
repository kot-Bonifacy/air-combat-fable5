# Bot „as” v3, etap T4 (sam przeciw dwóm i grupa) — decyzje i pułapki (2026-12-27)

Wynik, liczby i odrzucone pomysły: `docs/bot-as-v3.md`, „Wynik T4”. Tu tylko to, czego nie widać z kodu.

- **Skrzydłowy z lipca 2026 (życzenie usera: trzyma 1000 m i nie strzela do wspólnego celu) jest u asa wyłączony**, bo plan T4 kazał go zastąpić, a sam brak tej roli dał większość zysku w grupie. Kod zostaje dla „trudnego”.
- **Obawa o trafianie swoich się nie potwierdziła:** 0 trafień w sojusznika na prawie 11 tys., choć friendly fire jest włączone, a as nie sprawdza linii strzału.
- **`NO_KILLER` na serwerze to 0, tak samo jak id pierwszego samolotu w pokoju samych botów.** Licząc zestrzelenia z eventów KILL, patrzeć na `cause === 'air'`, inaczej rozbicia i zderzenia wyglądają na strącenia przez swojego.
- **Podręcznikowa taktyka znów nic nie dała** (splot Thacha, rozdzielanie wrogów, odchodzenie po minięciu). Większość walk 1 na 2 rozstrzyga się w 3 s od wejścia w zasięg, nos w nos, zanim jakikolwiek manewr ma znaczenie.
- **Pole z różnicą dokładnie 0,0 [0; 0] sprawdzać skrajną wartością** (`crowdCostM=2000`), zanim uzna się pomysł za nieskuteczny: może po prostu nie działać kod próby.
- **Jeden wariant ma być porównywany z zamrożonym `po-t3`**, a nie z asem z 2026-12-27: przeciw tamtemu prawie wszystko już wygrywa i różnic nie widać.
