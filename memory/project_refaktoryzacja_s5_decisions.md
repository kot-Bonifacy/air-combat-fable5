# Refaktoryzacja v2 S5 — `controls/`, `hud/`, `app/` (2027-01-02)

Wynik: „Wynik S5” w `docs/refaktoryzacja-v2.md`. Tu to, czego nie widać z kodu.

- **Sterowanie też da się porównać bez przeglądarki.** Stare funkcje razem z wywołaniami `addEventListener` wycina parser TypeScriptu po numerach linii, `window`, `document` i canvas to zwykłe `EventTarget`, a oba kody dostają z ziarna te same
  klawisze, przyciski i przejęcia myszy. Stary i nowy świat trzeba puścić po kolei, a nie na zmianę, bo `MouseAim` i kamery czytają globalne `window` i `document`. 150 przebiegów po 500 klatek liczy się 2 s.
- **HUD porównywać po stanie, a nie po kolejności wywołań.** Atrapa elementu pamięta ostatni napis, barwę i widoczność; sama kolejność rysowania zmieniła się celowo.
- **`Spectator.targetId` ma skutek uboczny:** pierwszy odczyt wybiera samolot. Nie czytać go, dopóki gracz nie jest obserwatorem, także „na zapas” do zmiennej.
- **Przejęcie myszy przychodzi po kliknięciu, ale przed puszczeniem przycisku.** Dlatego `MouseButtons` pamięta, że to ten sam klik. Test z natychmiastowym przejęciem niczego by nie wykrył.
- **Kolejność słuchaczy i warstw strony sprawdza podsłuch `addEventListener`** założony przed skryptami gry (`scripts` w `openPage`). Zmieniło się miejsce kilku z nich, ale żaden nie czyta tego samego klawisza co sąsiad, a nakładki mają różne `z-index`.
- **Obiekty tworzone na górze `online-main.ts` widzą się nawzajem dopiero po starcie.** Moduł dostaje `play` (mecz i „czy leży ekran”) z getterami, a nie wartości; czytać je w zdarzeniu albo w klatce, nigdy w konstruktorze.
- **Hak deweloperski nie może tworzyć niczego przy imporcie**, bo wtedy bundler zostawiłby go w produkcji. Sprawdzać `grep __acDebug` w `dist/assets` po `npm run build`.
- **`npm run check` i `npm run smoke` można puścić naraz:** razem ok. 100 s, bez fałszywych błędów. Podczas `smoke` nie ruszać plików klienta, bo Vite przeładuje stronę.
