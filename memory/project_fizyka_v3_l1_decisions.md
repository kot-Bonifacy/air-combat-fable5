# Fizyka v3, etap L1 (zgodność klient–serwer) — decyzje i pułapki (2026-12-24)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L1”. Tu tylko to, czego nie widać z kodu.

- **Nowy akumulator w fizyce = wpis w `HiddenPilotState`** (zapis, przywrócenie, reset). Bez tego replay liczy go wielokrotnie. Pilnuje tego
  `reconcile-probe.test.ts` (łącze bez strat, < 0,05°), ale tylko jeśli któryś scenariusz sondy ten stan pobudza. W L4 i L6 dołożyć scenariusz.
- **Zwał bez losowania to warunek, nie gust.** Sama historia stanów z RNG pogarszała przeciągnięcie, bo replay losował od nowa.
- **Strefy nieczułości ślizgu i przechyłu (0,5° i 1°) są w kodzie, nie w JSON:** to próg szumu kwantyzacji snapshotu, a nie strojenie samolotu.
- **Strona zwału mocno zmienia czas zawrotu na pełnym S** (Spitfire 250 km/h: 5,9 s przy zwale w głąb zakrętu, 15 s na zewnątrz).
  Liczby U2 z L0 pochodziły z jednego ziarna i zawyżały zysk. W L4 patrzeć, w którą stronę idzie zwał, zanim zacznie się stroić karę.
- **Nowe życie rozpoznaje się po poprzednim SNAPSHOCIE, nie po własnej predykcji:** mylnie przewidziane rozbicie dawało klientowi świeżego pilota.
- **IAS na spawnie:** serwer wpisywał TAS jako IAS, przez co temperatura startowa silnika różniła się od liczonej u klienta. Teraz obie strony liczą z gęstości.
- **Porównując predyktory, trzymaj tę samą fizykę:** stary `prediction.ts` z gita działa z nowym `shared`, więc da się oddzielić skutek historii od skutku zwału.
- Typecheck, lint i testy puszczone naraz potrafią przekroczyć 5 s w `integration.test.ts` (test w czasie rzeczywistym).
