# Bot „as” v3, etap T3 (pierwsze spotkanie) — decyzje i pułapki (2026-12-27)

Wynik, liczby i odrzucone pomysły: `docs/bot-as-v3.md`, „Wynik T3”. Tu tylko to, czego nie widać z kodu.

- **Przy odsiewie sprawdzać wszystkie poziomy, także łatwy i normalny.** Pominięte wyszły dopiero na ziarnach końcowych (Spitfire z łatwym Zerem −12,8) i zużyły je na wersję, która odpadła.
- **Wariant wybrany jako najlepszy z kilku na ziarnach 1–20 wygląda potem lepiej od wszystkich sąsiadów** o ok. 1,5 punktu. Dalsze strojenie robić na innych ziarnach niż wybór.
- **Walki ze spawnu są prawie identyczne między ziarnami** (zmienia się tylko teren): jedna pechowa walka powtórzyła się 14 razy na 60 ziaren. Połowa zestawu to w praktyce kilka różnych walk, więc przy podejrzanym polu patrzeć osobno
  na ustawienia losowe i zaburzyć `aimErrorDeg`.
- **Podejrzenie „wykorzystuje słabość bota” sprawdzać walką z nowym asem** (tymczasowo `stubbornAce` = bieżący as): jeśli stary as przegrywa z nowym, a nowy z nowym jest po równo, zysk jest prawdziwy.
- **Strome nurkowanie i pchanie drążka dawały punkty z botami, a szkodziły z człowiekiem lecącym niżej.** Rozstrzygnęła `humanHeadOnProbe` z `belowM` 600 i 750, więc puszczać ją przy każdej zmianie czołówki.
- **Płynniejsze sterowanie asa pogarsza wynik**, prawdopodobnie dlatego, że łatwiej go wtedy trafić.
