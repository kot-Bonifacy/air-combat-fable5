# Fizyka v3, etap L0 (testy błędów) — decyzje i pułapki (2026-12-24)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L0”. Tu tylko to, czego nie widać z kodu.

- **Testy L0 utrwalają błędy, nie cele.** Czerwony test po poprawce jest oczekiwany: etap z nazwy testu wpisuje swoje kryterium z §6.
  Czerwony test INNEGO etapu to skutek uboczny i trzeba go wyjaśnić.
- **Ziarna zwału:** predyktor klienta ma stałe ziarno 1, serwer `id + 1`. Ziarna 1–6 losują pierwszy zwał w tę samą stronę, 7 i 8 w przeciwną,
  więc próba na jednym ziarnie albo na jednym wejściu w przeciągnięcie może pokazać prawie zerowy błąd. Sonda U1 uśrednia po ziarnach 2–8 i przeciąga wielokrotnie.
- **Sonda U1 powiela `nextInput` z `GameRoom`** (warstwy: klient nie importuje serwera). Po zmianie `INPUT_QUEUE_TARGET` popraw obie strony.
- **`ai-gunnery.test.ts` nie mierzy celności:** wszystkie poziomy trafiają ok. 120 razy, a porównanie łatwy < trudny zależy od ziarna 0x1234.
- **10 minut lotu asem daje zero rozbić już przed L3**, więc sam ten test nie dowodzi naprawy U5. Dowodem są pojedynki.
- **Pojedynki w osobnych plikach:** vitest liczy równolegle pliki, a nie testy w pliku (27 s w jednym pliku, ok. 5 s na parę osobno).
- Vitest nie pokazuje `console.log` zdanych testów; do odczytu pomiarów: `--reporter=verbose --silent=false`.
