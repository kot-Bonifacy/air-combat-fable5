# Lotnisko, etap N2 (serwer i grywalna wersja) — decyzje i pułapki (2026-12-26)

Wynik i liczby: `docs/lotnisko.md`, sekcja „Wynik N2”. Tu tylko to, czego nie widać z kodu.

- **Klient milczy do pierwszego snapshotu** (`sendInputTick`) i przejmuje z niego gaz oraz podwozie (`adoptControls`). Wcześniej po powrocie do meczu szedł gaz 0,8 i schowane podwozie, więc stojący samolot
  ruszał, a lądujący tracił koła. Przy okazji przepadają F i G wciśnięte w menu; F mógł dotąd wysunąć klapy na starcie meczu.
- **`reconnectByToken` czyści ostatni input i numerację.** Do pierwszego nowego inputu samolot leci na `command = null`. Klap nie ma w snapshocie, więc po powrocie w podejściu są schowane.
- **Autopilot celuje powyżej horyzontu o kąt natarcia.** Celownik prowadzi nos, a tor leci niżej: przy celowniku na horyzoncie samolot z podwoziem opadał 4–6 m/s i rozbijał się w kilkanaście sekund.
- **Zasada licznika obsługi jest w dwóch miejscach:** `server/airfield-service.ts` i `ServiceCountdown` w `client/landing-hud.ts`. Snapshot niesie sam bit, więc zmieniać je razem.
- **As trzyma „napastnika sojusznika” poza listą celów** (`covering` w `bot.ts`, do `targetHoldS`), dlatego sam filtr w `collectBotTargets` nie wystarcza.
- **Pułapka testów: próby zachowania botów przy ziemi niczego nie dowodzą.** Poniżej ok. 140 m bot ucieka w górę niezależnie od celu, więc test „po przyziemieniu nie strzela” przechodził też z usuniętym
  filtrem. Filtr sprawdza osobny test listy celów. Każdy nowy test tego typu puścić na celowo zepsutym kodzie.
- **Test w przeglądarce:** `__acDebug.pilot(fn)` (tylko DEV) daje pętlę zwrotną z prawdziwym inputem; stronie wystarczy `import('/@fs/…/landing-probe.ts')`. Podczas takiego przebiegu nie edytować plików
  klienta, bo Vite przeładuje stronę.
