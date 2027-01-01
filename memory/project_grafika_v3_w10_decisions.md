# Grafika v3 W10 — las w grze (2026-12-28)

Wynik, pomiary i wskazówki dla W11: „Wynik W10” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Szukanie kosztu lasu:** podmieniać po kolei shader wierzchołków i pikseli na pusty. Pusty shader pikseli prawie nic nie dał, pusty wierzchołków prawie wszystko, więc winne były trójkąty i nakładanie się kart, a nie cieniowanie.
  Na zintegrowanej karcie odwrotnie: obliczenia w pikselu obrazka kosztowały 2 ms, a krycie próbek (`alphaToCoverage`) 2–3 ms.
- Rysowanie od najbliższych kafli nie dało mierzalnego zysku, bo rośliny idą model po modelu. Zostało, bo nic nie kosztuje.
- **Pomiar na RTX potrafi wyjść dwa razy za duży**, gdy w przeglądarce usera jest otwarta gra z `npm run dev`. Znak: `msBezLasu` nie zgadza się z tabelą poprzedniego etapu. Karty usera nie zamykać, poczekać na wolną.
- **Odczyt spoza tablicy (`at[-1]`) w pętli sadzenia kosztował więcej niż cała reszta** (138 → 72 ms na 25 tys. drzew).
- Pomiar w Node przez `tsx` zawyża małe funkcje z domknięciami (`__name`); w przeglądarce sadzenie trwa o jedną trzecią krócej.
- Odwrócone apostrofy w komentarzu wewnątrz shadera znów wywróciły stronę (jak w W9).
- `OrthographicCamera`, a nie sama `Camera`: przy odwróconej głębi three woła `updateProjectionMatrix`.
- Migotanie drobnych gałązek (8 ‰ w gęstym lesie) zmniejszyłoby dopiero uśrednianie klatek w całym obrazie; miększy brzeg wycięcia dał tylko 10 %.
