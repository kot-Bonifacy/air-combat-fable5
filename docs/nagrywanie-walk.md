# Nagrywanie walk i powtórki

Serwer sam nagrywa każdą walkę, a gracz ogląda swoje w menu „Powtórki”. Etap T6 w [`bot-as-v3.md`](bot-as-v3.md).

## Dla gracza

- Na liście są tylko walki, w których leciał gracz z tej przeglądarki albo które oglądał jako obserwator ([`obserwator-i-5v5.md`](obserwator-i-5v5.md)). Rozpoznaje je losowy klucz zapisany w przeglądarce, więc na innym komputerze albo po wyczyszczeniu danych strony lista zaczyna się od nowa.
- Walka przerwana bez wyniku przed upływem 15 s się nie zapisuje.
- Kasowanie (Delete albo krzyżyk) trzeba powtórzyć, żeby się wykonało. Jeśli w walce leciało kilka osób, plik znika dopiero, gdy usuną go wszyscy.
- Nagrania z innej wersji gry są przygaszone i nie da się ich odtworzyć; „Usuń nieaktualne” kasuje je wszystkie naraz.

| Klawisz | Działanie |
| ------- | --------- |
| Spacja | pauza |
| ← → | 5 s wstecz i naprzód (z Shiftem 1 s, przytrzymane przewija) |
| ↑ ↓ | tempo od 0,25× do 4× |
| Q E | poprzedni i następny samolot; można też kliknąć pilota na liście |
| C albo przeciągnięcie myszą | swobodna kamera; kółko przybliża |
| Tab | tabela wyników |
| H | sam obraz, bez napisów; Esc przywraca panel |
| Home | od początku |
| Esc | lista powtórek |

Znaczniki na osi czasu to straty: zielone po stronie wroga, czerwone po własnej, a w walce tylko oglądanej wszystkie jasne. Kliknięty pokazuje walkę od 4 s przed stratą.

## Dla programisty

- **Lokalnie** `npm run dev` nagrywa do `nagrania/` (poza repozytorium; `packages/server/dev.env`). `npm run nagrania` wypisuje z plików wynik, czas, strzały, trafienia i przyczyny strat.
- **Walki asa z ludźmi:** `npm run nagrania as [katalog]` podaje bilans asa z ludźmi na każdej parze samolotów, celność i czas na ogonie, a przy każdej stracie asa: chwilę, kierunek i odległość pierwszego trafienia, prędkości
  i to, czy as strzelał. Podaną chwilę można obejrzeć w powtórce. Nagrania nie zawierają zamiarów bota.
- **Pobranie nagrań z serwera** (na VPS): `docker cp dogfight-backend:/data/replays ./nagrania`, a potem katalog skopiować do repozytorium jako `nagrania/` (jest poza gitem). Trzeba tej samej wersji protokołu co na serwerze.
- **Na serwerze** katalog podaje `RECORD_FIGHTS_DIR`, a limit `RECORD_FIGHTS_MAX_MB` (domyślnie 300, potem znikają najstarsze). Bez katalogu serwer nie nagrywa. Pliki leżą w wolumenie `replays`: przeżywa on
  `docker compose up -d --build` i `down`, a kasuje go `down -v`.
- **Walka to dwa pliki:** `.walka` (te same ramki, które dostają gracze, format w `shared/src/net/recording.ts`) i `.json` z opisem do listy oraz skrótami kluczy graczy. Plik bez opisu (zabity serwer) nie trafia na listę, ale liczy się do limitu.
- **Kiedy powtórki tracą ważność:** gdy zmieni się `PROTOCOL_VERSION` albo `REPLAY_VERSION`. Ten drugi trzeba podbić po zmianie terenu, lotniska, luf, stref, podwozia lub stanowisk ogniowych; pilnuje tego
  `scripts/replay-version.test.ts`. Zmiana samego lotu i botów niczego nie psuje, bo nagranie zawiera gotowe położenia.
