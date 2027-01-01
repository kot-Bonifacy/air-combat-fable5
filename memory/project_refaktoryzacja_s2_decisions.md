# Refaktoryzacja v2 S2 — złote mecze i `npm run smoke` (2027-01-02)

Wynik: „Wynik S2” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Lista zdarzeń nie wystarcza.** Pierwsza wersja złotych meczów miała wszystkie zdarzenia z planu, a przepuszczała 30 z 78 zmian w `game-room.ts`. Dopiero psucie kodu pokazało luki: wystrzał wraku, spust wciśnięty przy zerwaniu,
  ochrona po starcie, bot nad stojącym na pasie, przegrzany bot. Przy nowej siatce testów robić to od razu.
- **Jak psuć szybko i bezpiecznie:** osobny plik konfiguracji vitest z wtyczką, która w `load` podmienia treść `game-room.ts` na zepsutą. Plik w repo zostaje nietknięty, a pięć prób idzie naraz (78 w 80 s).
- **Najmocniej pomógł dokładny stan w skrócie.** Snapshot zaokrągla wytrzymałość stref do czterech poziomów, więc zamiana kolejności kroków wychodziłaby po minucie albo wcale.
- **Trzymany w miejscu samolot ma prędkość**, więc działo AA celuje przed niego i nie trafia. Na etapie działa prędkość to 1 m/s. Czekających rozstawia `park`: dwa samoloty w tym samym punkcie się zderzają.
- **Etapów nie skracać bez powodu:** boty „trudny” w 5 na 5 dzielą się na lidera i skrzydłowych dopiero po ponad minucie lotu.
- **`smoke`:** po `Page.reload` przez chwilę odpowiada jeszcze stara strona i test przechodził przypadkiem, dlatego `reload()` ją oznacza. Dźwięk bez kliknięcia wymaga `--autoplay-policy=no-user-gesture-required`,
  inaczej licznik pętli zawsze pokazuje zero.
- **Wycofanego gracza sprawdza dopiero wiadomość „mecz trwa”.** Samo wyjście do poczekalni jej nie wywołuje; w scenariuszu robi to przełącznik strzałek w ustawieniach.
