# Obserwator i 5 na 5 — decyzje i pułapki (2026-12-27)

Opis: `docs/obserwator-i-5v5.md`. Tu tylko to, czego nie widać z kodu.

- **Obserwator nie jest graczem bez samolotu, tylko osobnym miejscem w pokoju.** Po `players` chodzi w serwerze około 30 pętli (cele botów, strefa, eliminacja, wyniki); flaga „nie lata” wymagałaby warunku w każdej.
- **Po stronie klienta odwrotnie: to dalej faza `playing`.** Cykl meczu (wznawianie, wyniki, pauza, wycofanie) działa bez zmian, a sterowanie i HUD milczą, bo predyktor bez własnej encji nigdy nie jest gotowy.
- **Pierścień startowy zależy od liczby samolotów.** Gdyby 10 slotów dostał każdy mecz, zmieniłyby się wszystkie walki 1 na 1 i 3 na 3, a z nimi tabele i zamrożone testy bota „as”.
- **Nie podbijać `PROTOCOL_VERSION` bez potrzeby:** blokuje wszystkie zapisane powtórki. Większy pokój i nowe pola JSON go nie wymagają, bo liczba samolotów i tak jedzie w snapshocie.
- **Walka solo ma nie być na liście** (ustalenie z menu v2), a trwające walki do oglądania na niej są, stąd `hidden` przy zakładaniu pokoju.
- **PUŁAPKA próby w przeglądarce:** dwie karty jednego profilu mają ten sam token i zabierają sobie miejsce. Gracz i obserwator potrzebują osobnych profili Chrome.
