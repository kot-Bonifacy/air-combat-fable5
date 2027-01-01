# Bot „as” v3, etap T1 (sonda taktyki, rejestrator) — decyzje i pułapki (2026-12-27)

Wynik i sposób użycia: `docs/bot-as-v3.md`, „Wynik T1”. Tu tylko to, czego nie widać z kodu.

- **Zamrożony as to kopia ustawień, a nie kodu.** Działa, dopóki nowe zachowania mają pole z 0 = wyłączone; złamanie tego wykryje `frozen-levels.test.ts`. Zmiana fizyki unieważnia skróty i tabele z §3 naraz.
- **Losuje się całe ziarna, a nie walki:** cztery walki ziarna mają wspólny teren i ustawienie. Walki ze spawnu różnią się między ziarnami tylko terenem, ale wyniki i tak są różne (sprawdzone: 10–20 różnych na 20).
- **Próba na sobie samym z zaburzonym celowaniem** (`aimErrorDeg=0.301`) to właściwa miara szumu; identyczny as daje zawsze dokładnie 0 i niczego nie dowodzi. Wyszło z niej, że kryteria 3–5 dają „nie” przypadkiem
  (rozbicia 1 → 2), stąd odpowiedź `?`.
- **Cele z klawiatury mają limit 40 s, boty 300 s,** więc średni czas liczy się osobno; wspólna średnia nic by nie znaczyła.
- **Argumenty bez kresek** (`wrog=zero`), bo npm sam przechwytuje te z `--`, a w PowerShellu `--` bywa gubione.
- **Rejestrator udaje gracza** (`RoomMember`) i dostaje te same ramki, więc powtórki mogą użyć dekoderów gry. Dopisuje plik co sekundę bez trzymania go otwartego: pokój może zniknąć bez uprzedzenia, a serwer w dev bywa zabijany.
- W teście rejestratora potrzebne są dwa walczące boty: człowiek bez sterów rozbija się, zanim ktoś zdąży strzelić.
