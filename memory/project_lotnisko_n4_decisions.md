# Lotnisko, etap N4 (prowadzenie gracza) — decyzje i pułapki (2026-12-26)

Wynik: `docs/lotnisko.md`, sekcja „Wynik N4”. Tu tylko to, czego nie widać z kodu.

- **Przyczynę rozbicia liczy klient** ze stanu, w którym samolot dotknął ziemi, a nie serwer. Protokół zostaje v12; przy wartości na samej granicy limitu przyczyny może zabraknąć i zostaje samo „ROZBITY”.
- **Progi podpowiedzi wzięte z przelotu prostego pilota** (sonda z N1): test wymaga, żeby dobre lądowanie nie dało ani jednej uwagi. Po zmianie `gear`, klap albo oporu ten test powie, czy progi nadal pasują.
- **„Za szybko” to energia i pozostały pas**, bo samo ograniczenie prędkości nie istnieje: przyziemić wolno szybko, tylko pasa zabraknie.
- **Komunikat o rozbiciu migał „ZESTRZELONY”**, zanim przyszło zdarzenie KILL. Przejście alive→dead bez fazy wraku to zawsze ziemia, więc klient wpisuje `'ground'` od razu.
- **Podpis znacznika potrzebuje miejsca:** ze zwykłym marginesem 48 px ucinał się przy krawędzi i wchodził na sylwetkę uszkodzeń, stąd `edgeInset`.
- **Pułapka próby w przeglądarce:** serwer testowy przestawia samolot w tym samym ticku, w którym klient wciska G, więc klient liczy podwozie od zera i podaje złą przyczynę. Wcisnąć G ok. 0,4 s wcześniej.
