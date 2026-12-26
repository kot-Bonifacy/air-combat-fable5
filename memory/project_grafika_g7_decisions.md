# Grafika v2, etap G7 (strzelanie) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/grafika-v2-blender.md`, sekcja „Wynik G7”. Tu tylko to, czego nie widać z kodu.

- **„Kosmetyczny” pocisk nie jest kosmetyką**: gracz celuje po smugaczach. Klient pomijał prędkość samolotu od fazy 11 i w wirażu smugacz
  pokazywał miejsce, w które nic nie leciało. Każda zmiana balistyki na serwerze musi trafić też do `gunfire.ts`.
- **Smugacze ruszają z pozy w chwili odebrania zdarzenia**, a nie strzału, więc przy dużym pingu w szybkim obrocie nadal są lekko spóźnione.
- **Dźwięk działka nie korzysta z nowych danych**: `GunVoice` dudni, dopóki trwa ogień, także po wyczerpaniu amunicji 20 mm.
- **Błysk trwa 2–3 klatki**, więc na zrzucie z gry zwykle go nie ma; ujęcia `ogien*` wymuszają salwę klatkę przed końcem.
- **Symulacja strumienia zaczyna się „bańką” na czole**: do atlasu idą dopiero klatki od ok. 13., gdy płomień jest już postrzępiony.
