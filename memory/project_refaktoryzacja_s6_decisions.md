# Refaktoryzacja v2 S6 — podział pokoju i limity (2027-01-02)

Wynik: „Wynik S6” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Dużą klasę dzielić skryptem, nie przepisywaniem.** Skrypt Node składał nowe pliki z numerów linii starego i z krótkiej listy zamian (`this.mode` → `this.rules.mode`), a brak szukanego tekstu był błędem. Komentarze i kolejność instrukcji
  przeszły nietknięte, a całość od pierwszego razu miała czyste typy i te same złote mecze. Warunek: moduł trzyma pola pod starymi nazwami (`players`, `botManager`).
- **Losowe porównanie pokoi:** stary `game-room.ts` z gita leży na chwilę obok nowego, oba dostają z ziarna te same polecenia, a do skrótu wchodzi wszystko, co wysyłają, oraz dokładny stan samolotów. 40 sesji liczy się ok. 50 s, cztery procesy naraz.
  Trzy ziarna to za mało: połowę podłożonych błędów wykryło dopiero 60.
- **Fałszywy alarm z porównania:** „rozłączony” bot. Bot nie ma połączenia, więc `detachMember` z jego numerem w grze nie występuje, a w teście zostawiał starą listę samolotów. Losować tylko polecenia, które może wysłać `Connection`.
- **`players` to jedna mapa przez całe życie pokoju.** Moduły dostają ją w konstruktorze; podmiana na nową mapę po cichu odcięłaby je od pokoju.
- **Metody `Lineup` zwracają „czy coś się zmieniło”, a rozsyła pokój.** Po dodaniu lub usunięciu samolotu trzeba też przebudować źródła snapshotu (`lineupChanged`), bo trzymają żywe referencje.
- **Adres gracza:** NPM łączy się z nginx frontu z sieci dockera (172.25.x), a wejścia wprost na port 8087 mają publiczny adres. Na tym stoi `set_real_ip_from`. Gdyby NPM przeniósł się na inny serwer, wszyscy gracze mieliby jeden adres
  i wspólny limit 10 połączeń; wtedy dopisać jego adres w `deploy/nginx.conf`.
- **`add_header` w `location` kasuje wszystkie nagłówki z bloku `server`.** Dlatego cache ustala `map`.
- **nginx da się sprawdzić bez Dockera:** paczka dla Windows ze strony nginx.org ma moduł realip. Dwa serwery z tej samej konfiguracji, jeden z zaufanym 127.0.0.1, udają drogę przez NPM i wprost.
- **Odmowa połączenia idzie już po jego nawiązaniu.** Odrzucony handshake przeglądarka pokazuje jako zwykły brak serwera, bez powodu.
