# Refaktoryzacja v2 S7 — samoloty i uzbrojenie (2027-01-02)

Wynik: „Wynik S7” w `docs/refaktoryzacja-v2.md`, przepis: `docs/nowy-samolot.md`. Tu to, czego nie widać z kodu.

- **Przepis sprawdzać, wykonując go.** Próbny czwarty samolot (kopia plików Spitfire'a pod nową nazwą) pokazał to, czego nie było widać z kodu: pełny atlas stanowiska, limit 20 MB na modele, złote mecze zależne od długości
  `PLANE_TYPES`. Przy następnej zmianie przepisu powtórzyć próbę na osobnej gałęzi i ją skasować.
- **Długość `PLANE_TYPES` wpływa na losowanie.** Bot bez wybranego samolotu bierze go z `hash % PLANE_TYPES.length`, więc czwarty typ zmienia złoty mecz bez żadnej zmiany w fizyce. Dowodem, że fizyka stoi, jest `frozen-levels` ograniczony do trzech dawnych typów.
- **Wariant uzbrojenia to numer, nie nazwa:** ma się kiedyś zmieścić w wolnych bitach bajtu typu w snapshocie. `planeConfigOf(typ, 0)` znaczy „podstawowe”, nawet gdy test podmienia domyślny wariant.
- **Test wariantu podmienia `planeConfigOf`** przez `vi.mock('@air-combat/shared')`, zamiast dokładać do pokoju pole, którego nikt nie ustawia. Dzięki temu test pada, gdy ktoś znów zapyta o broń po samym typie.
- **Lufy w `muzzlesM` są zmierzone na modelu tylko dla uzbrojenia podstawowego.** Wariant błyska z punktów fizyki, a te leżą nawet ponad metr od luf modelu (MG 17 w Bf 109); z pierwszym prawdziwym wariantem trzeba je zmierzyć.
- **Samolot bez węzłów w `apron-v1.glb` zabrałby menu wszystkim**, bo `loadApron` szukał węzłów po liście typów. Teraz idzie po węzłach z pliku.
- **Pomiar klatki „przed” robić przed pierwszą zmianą w plikach gry**, bo Vite od razu podmienia kod w mierzonej stronie. W tym czasie można pisać nowe pliki, których nic jeszcze nie importuje.
