# Bot „as” v2, etap A3 (atak na cel, który się broni) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/bot-as-v2.md`, sekcja „Wynik A3”. Tu tylko to, czego nie widać z kodu.

- **Boty nie potwierdzają ticków, więc lag-comp cofał im cel o pełne 250 ms.** Łatwy, normalny i trudny mają to nadal i tak ma zostać (user, 2026-12-25). Wcześniejsze pomiary celności botów
  (L3, A1, A2) są z tym błędem, także „trudny” jako napastnik w pościgu.
- **Niską celność rozkładać na składowe, a nie zgadywać.** Rozstrzygnęło dopiero zliczanie, o ile i w którą stronę każdy pocisk mija cel.
- **Pokój połyka NaN** (loguje i odradza samolot), więc sonda pokazuje wtedy wiarygodnie wyglądające, tylko gorsze wyniki. Do sond w `GameRoom` podawać `onError` i liczyć błędy.
  Złapał to dopiero `ai-sim.test.ts`, który liczy bez pokoju.
- **Czas lotu pocisku z oporem rozbiega się dla dalekich celów** (rośnie wykładniczo z drogą), stąd ograniczenie czasem życia pocisku.
- **Wyprzedzenie nosa, które samo rośnie, gdy nos się spóźnia, wypadło gorzej niż stałe 0,7 s.** Człon całkujący działa tylko blisko celu (4,6°); szerszy zbierał błąd już przy podejściu.
- **Klasyfikator „pierwszego spotkania” w `duel-probe` obejmuje też pościg,** w którym asy nigdy się nie rozdzieliły. Zderzenia po 90–165 s to było taranowanie od tyłu, nie czołówki.
- **Pojedynki 1 na 1 nie widzą rozbić o górę.** Zdarzają się w walkach sześciu asów, gdy Bf 109 ma uszkodzony silnik.
