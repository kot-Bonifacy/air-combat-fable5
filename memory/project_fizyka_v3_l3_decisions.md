# Fizyka v3, etap L3 (instruktor i boty) — decyzje i pułapki (2026-12-24)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L3”. Tu tylko to, czego nie widać z kodu.

- **Kołysanie instruktora było ukrytym poziomem trudności botów.** Ani `aimErrorDeg`, ani `reactionTimeS`, ani wolniejsza reakcja nosa nie przywracają
  dawnej celności, bo z bliska kula trafień (6 m) i tak łapie rozrzut. Stąd `steadyAimFrac`. Mocniejszy ster kierunku też podnosi celność,
  dlatego `aimNearYawGain` działa tylko w strategii bliskiej, a `yawGain` zostaje 0,5.
- **Cofanie celów (lag-comp) nie wyjaśnia pudeł botów.** Boty mają zawsze pełne 15 ticków cofnięcia (nie potwierdzają snapshotów), ale z zerem wynik jest taki sam.
- **Prognoza z bieżącym tempem beczki nie działa:** w nurkowaniu prędkość rośnie i lotki sztywnieją w trakcie obrotu. Trzeba liczyć krokami.
- **Słabe lotki są też przy małej prędkości.** Zdejmowanie gazu po samym „autorytecie lotek” wyłączało silnik przy 85 km/h.
- **Najwięcej rozbić usunęły dwie zmiany:** ciągnięcie w trakcie wolnego obrotu i kurs ucieczki z położenia samolotu zamiast z celu. Sama lepsza prognoza prawie nic nie dała.
- **Rozbicia sprawdzać na ziarnach spoza strojenia** (41–80). Test w repo ma 20 ziaren, dla czasu.
- **Pojedynki „trudnych” nie zależą od ziarna pokoju**: 80 walk to dwa różne przebiegi, więc wynik 40:40 albo 80:0 nic nie mówi o balansie.
- **Zdarzenia walki z `GameRoom` w sondzie** przychodzą dopiero po `room.sendSnapshots(bufor)`; sam `step` ich nie wysyła. Trafienie dobijające to `kill`, nie `hit`.
- **L4 a instruktor:** limit przechyłu (`rollOutRad`) zakłada natychmiastowe tempo beczki. Po dodaniu `rollResponseTauS` sprawdzić przestrzelenie i w razie potrzeby zmniejszyć `ROLL_OUT_MARGIN`.
