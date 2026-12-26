# Menu v2, etap M2 (podwozie Bf 109) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/menu-v2.md`, sekcja „Wynik M2”. Tu tylko to, czego nie widać z kodu.

- **Limit trójkątów podwozia podniósł user** w trakcie etapu (8 → 10 tys.), więc opony i kółko ogonowe zostały bez uproszczeń.
- **Test kontraktu nie widzi wad ramki wnęki**: sprawdza tylko zasłonięcie namalowanego koła. Poszarpaną ramkę i czarną plamę po prawej pokazał
  dopiero zrzut z three.js; w `gear.py` jest teraz ujęcie `wneka-prawa`.
- **Promień obręczy (`rim_r`, `tail_rim_r`) dobierać poniżej najmniejszego promienia opony ze źródła**, inaczej przekrój jest ucięty i między oponą
  a piastą widać prześwit.
- **Do prób renderować tylko potrzebne ujęcia** (`--shots`): komplet dziewięciu trwa dłużej niż cała budowa z `--draft`.
