# Refaktoryzacja v2 S1 — krótki `CLAUDE.md` i porządki (2027-01-02)

Wynik: „Wynik S1” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Dowód, że usunięty kod był martwy:** `npm run build` przed i po, a potem porównanie sum plików z `packages/client/dist` i `packages/server/build`. Były identyczne. Przydatne też w S3–S6 przy czystym przenoszeniu
  typów i komentarzy, ale nie przy przenoszeniu kodu między plikami, bo zmienia się kolejność w paczce.
- **`core.autocrlf=true`:** pliki zapisane przez narzędzia mają LF, a po przełączeniu gałęzi albo `git stash` wracają z CRLF. Test, który szuka w pliku tekstu z `\n`, przechodzi więc tylko do pierwszego przełączenia.
- Historię ułożono ręcznie: daty same nie wystarczają, bo w jednym dniu szło po kilkanaście etapów, a liczba testów nie zawsze rośnie (W9 ma ich więcej niż W10).
- `wingspanM` miało w komentarzu „jedyne źródło do skalowania modelu”, a od modeli v2 nikt go nie wołał. Komentarzom o użyciu nie wierzyć, sprawdzać wywołania.
