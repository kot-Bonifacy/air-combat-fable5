# Bot „as” v3, etap T6 (powtórki) — decyzje i pułapki (2026-12-27)

Wynik: `docs/bot-as-v3.md`, „Wynik T6”; obsługa: `docs/nagrywanie-walk.md`. Tu tylko to, czego nie widać z kodu.

- **Stary token sesji nie nadaje się na tożsamość gracza**, bo zmienia się przy każdym wejściu do gry. Stąd osobny klucz przeglądarki. Bez `crypto.randomUUID`: nie działa przez zwykłe http w sieci lokalnej.
- **Powtórka to osobna faza `replay`, a nie mecz bez sterowania.** `net.localPlayerId` jest wtedy null, więc nikt nie jest „własnym” samolotem; kolory i drużyny liczą się od `myId()`, czyli pilota, którym gracz leciał.
- **Interpolator sieciowy się nie nadaje:** jego zegar goni najnowszy snapshot i nie umie się cofać. Wspólne jest samo mieszanie dwóch snapshotów (`blendPoses`).
- **Snapshoty dekodują się dopiero, gdy są potrzebne.** Pięć minut ośmiu samolotów to 72 tys. obiektów z wektorami.
- **Po skoku scenę buduje się od nowa** (`restageReplay`): wraki, urwane skrzydła i stanowiska muszą się też cofać. Samoloty rozbite wcześniej kładzie się bez wybuchu, bo przejścia do `dead` wtedy nie było.
- **PUŁAPKA klawiszy:** `KeyboardInput` zużywa strzałki, Q i E także poza meczem, więc panel powtórki słucha w fazie przechwytywania. Musi też zatrzymać zdarzenie (`stopImmediatePropagation`): Esc otwiera listę, a ta dostałaby
  to samo naciśnięcie i cofnęła do menu głównego.
- **Próba w przeglądarce:** walki botów z `GameRoom` + `ReplayStore` nagrywa się w ułamku sekundy; trzeba tylko ustawić pokojowi `hostId`, bo bez człowieka nie rozsyła on składu.
