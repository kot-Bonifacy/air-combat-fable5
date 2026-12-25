# Fizyka v3, etap L5 (uszkodzenia, wraki, stery na skrajach) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/fizyka-v3-poprawki.md`, sekcja „Wynik L5”. Tu tylko to, czego nie widać z kodu.

- **Ściąganie od skrzydła to ułamek `maxRoll(IAS)`, nie osobna krzywa z limitem.** Plan mówił o skalowaniu z prędkością i ograniczeniu do części lotek; jedna liczba
  daje oba naraz. Musi być mniejsza niż `stall.aileronEffectiveness`, inaczej w przeciągnięciu nie da się jej skontrować (pilnuje test).
- **„Lotki słabe” to nie „lotki sztywne”.** Stosunek do szczytu krzywej jest niski także przy małej prędkości i dawał złą radę w HUD oraz zdjęty gaz u bota.
  Pytać `aileronStiffnessFrac`.
- **Autorotacja zastępuje ściąganie i zwał, nie dodaje się do nich.** Pierwsza wersja sumowała i wirowała 160°/s zamiast ustawionych 140.
- **Oba skrzydła naraz to zwykły skutek flutteru** (obrażenia symetryczne), więc strona korkociągu musi mieć umowną, stałą wartość.
- **Zderzenie asów wygląda w sondzie jak zwycięstwo**, jeśli liczy się tylko „kto pierwszy nie żyje”. Liczyć osobno walki, w których obaj giną w tym samym ticku.
- **Wersje do porównania ładować z osobnych katalogów `src` przez alias vitest z zmiennej środowiskowej:** sześć wariantów (ablacja) policzyło się równolegle w 10 s.
  `vitest run <ścieżka>` w katalogu głównym łapie też testy z worktree wewnątrz repo.
- **Uszkodzenia w przeglądarce bez zmian w repo:** skrypt `.mts` poza repo podmienia `GameRoom.prototype.step` (ustawia `damage.zoneHp`) i importuje `server/src/index.ts`
  przez `file:///`; resztę robi kopia początku `tools/gfx-shots.mjs`.
- **Otwarte:** ok. ¼ walk asów Spitfire–Zero kończy się zderzeniem; weathervaning nie słabnie przy małej prędkości.
