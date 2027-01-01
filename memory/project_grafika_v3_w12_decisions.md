# Grafika v3 W12 — ogień, dym i odłamki (2026-12-28)

Wynik, lista plików i wskazówki dla W13: „Wynik W12” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Rzeczy wyrzucone (woda, ziemia, smugi za odłamkami) liczyć jako cząstki, a nie źródła gazu.** Źródło lecące po torze daje w Mantaflow gładką
  „mackę”, a strumień gazu w górę bańkę. Cząstki na torach balistycznych dodane do siatki gęstości wyszły za pierwszym razem i nie wymagają
  ponownej symulacji przy strojeniu.
- **Kilka dużych kul ognia wygląda jak popcorn.** Pomogło rozbicie tego samego paliwa na 34–46 małych źródeł z losowym kierunkiem.
- Kule źródeł ułożone w osi siatki wystrzeliwują „ogonki” na biegunach; wystarczy obrócić układ.
- **Kształt stroić na siatce 64–80 (`szkic`, wszystkie efekty naraz ok. 40 s)**, a 160 puszczać raz na końcu.
- **Cycles z objętością z VDB stoi na procesorze, nie na karcie** (karta była zajęta w 1–16 %). `use_persistent_data` w obrębie klatki skraca render
  kilka razy, ale przy zmianie objętości między klatkami obraz wychodzi pusty, więc ostatni render klatki musi być bez niego.
- Dwa rendery naraz to najlepsze tempo na 8 rdzeniach; pięć procesów razem z symulacją było wolniejsze niż po kolei. Przerwany render wznawia `--missing`.
- Prędkość z Mantaflow jest w jednostkach zależnych od siatki, więc `pack` dobiera skalę sam, z porównania sąsiednich klatek.
- Pusta kolekcja `bpy` jest fałszywa w `or`: `getattr(se, "strips", None) or …` sięga po drugą wartość.
- `damage.py` po wydzieleniu `tornkit.py` daje te same pliki co do bajtu (sprawdzone na trzech siatkach i jednej masce).
