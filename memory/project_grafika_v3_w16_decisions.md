# Grafika v3 W16 — Zero (2026-12-29)

Wynik i pomiary: „Wynik W16” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Źródło Zera to jedna gładka, zamknięta skorupa**, bez szczelin i bez osobnych sterów. Cięcie okazało się prostsze niż w Bf 109, bo nie ma czego domykać ani od czego odklejać: tniemy dopiero siatkę
  po uproszczeniu do 14 tys. trójkątów, a połysk i tak bierze się ze źródła (`NormalDonor`).
- **Grubość noska i wnęki mierzyć na skorupie sprzed cięcia.** Na wyciętym sterze promień przy końcu pochylonego zawiasu wypada poza jego obrys i nosek dostaje promień 0.
- Zaznaczanie ścian do cięcia po środku gubi długie trójkąty uproszczonej siatki; `bisect_box` bierze każdą ścianę, której pudełko zachodzi na obszar.
- Nosek o promieniu 0,48 grubości steru zostawia z bliska włoskową szparę; Zero ma 0,496. Spitfire i Bf 109 zostały przy 0,48 (szpara ma ok. 3 mm, widać ją z kilku metrów).
- Zbliżenia w pozach najlepiej renderować na jaskraworóżowym tle: każdy prześwit widać od razu. Jeden przebieg (szkic i 12 zbliżeń) trwa niecałą minutę.
- `bf109.py` nie jest powtarzalny co do bitu (kolejność ze zbiorów Pythona); przy porównywaniu przebudowy porównywać współrzędne, a nie skrót pliku.
- Pełnych wychyleń sterów A6M2 nie udało się znaleźć w źródłach, wartości w `plane-mesh.ts` są przyjęte.
