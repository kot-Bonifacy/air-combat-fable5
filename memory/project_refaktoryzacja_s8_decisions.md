# Refaktoryzacja v2 S8 — mapa jako obiekt (2027-01-02)

Wynik: „Wynik S8” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Mecz na sztucznej mapie ma wszystko w innym miejscu niż wyspa:** strefa, lotnisko i działo leżą tam, gdzie na wyspie jest morze, a pas jest obrócony o 90°. Tylko wtedy test pada, gdy ktoś znów wpisze współrzędne wyspy.
  Sprawdzone psuciem po jednym miejscu (11 prób): promienia strefy z początku nie pilnował, bo drugi samolot wisiał za daleko od granicy.
- **Zdarzenia walki wychodzą dopiero z `room.sendSnapshots`**, a nie z `room.step`. Test, który słucha strzałów, musi go wołać sam.
- **Ziarno pokoju zmienia tylko teren.** Boty losują z własnego numeru, więc ten sam skład na mapie o stałym kształcie rozgrywa zawsze tę samą walkę; powtarzanie testu dla kilku ziaren niczego nie dodaje.
- **Pola klasy powstają przed parametrami konstruktora zapisanymi jako `readonly map`.** Dlatego moduły pokoju, które potrzebują mapy, tworzy w `GameRoom` konstruktor, a nie inicjalizatory pól.
- **`GameMap` rozszerza `Terrain`**, więc funkcje czytające samą wysokość dalej biorą `Terrain`, a parametr nazywa się `map` tylko tam, gdzie potrzeba strefy, lotniska albo stanowisk.
- **Obie strony muszą znać mapę, zanim pokój powstanie.** Dziś klient i serwer biorą `DEFAULT_MAP`. Druga mapa wymaga nazwy w wiadomościach pokoju (nowy numer protokołu) i budowania świata klienta od nowa, bo powstaje raz, przy wczytaniu strony.
