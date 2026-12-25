# Menu v2, etap M5 (scena menu) — decyzje i pułapki (2026-12-25)

Wynik i pomiary: `docs/menu-v2.md`, sekcja „Wynik M5”. Tu tylko to, czego nie widać z kodu.

- **Dopóki lobby zasłaniało canvas, zdarzenia myszy do niego nie docierały.** Po odsłonięciu kliknięcie w tło przejmowało kursor (pointer lock),
  a kółko zmieniało odległość kamery pościgowej w następnym meczu. Każdy nowy nasłuch na canvasie musi sprawdzać, czy trwa mecz.
- **Czas efektów stoi poza meczem**, więc dym i wybuchy z ostatniej chwili wisiałyby nad lotniskiem: `clearEffects` przy wejściu do menu.
- **Czas klatki na Radeonie mierzyć dwa razy.** Ten sam kadr dawał 13,4 i 15,6 ms zależnie od taktowania karty; różnice poniżej 2 ms porównywać
  tylko w jednym przebiegu, chowając po kolei obiekty.
- **`MeshStandardMaterial` na dużych nakładkach jest drogi**, bo odczytuje mapę otoczenia. Lambert na piasku skrócił klatkę o 1–2 ms bez widocznej zmiany.
- **Zrzuty z dwóch meczów różnią się wodą** (odbłyski, fale). Porównywać wycinki: plaża, las, kadłub.
