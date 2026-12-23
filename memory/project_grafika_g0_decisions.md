# Grafika v2, etap G0 — decyzje i pułapki (2026-12-23)

Pełny wynik z pomiarami: `docs/grafika-v2-blender.md`, sekcja „Wynik G0”. Tu tylko to, czego nie widać z kodu.

- **Mgła three działa po tone mappingu i w sRGB**, więc barwa mgły = horyzont przeliczony na CPU
  (`tone-mapping.ts`). Zmiana operatora tone mappingu wymaga zmiany obu miejsc, inaczej wróci pas na horyzoncie.
- **Materiały three dzielą światło przez π, shader terenu nie** — stąd `SUN_BRIGHTNESS * Math.PI`.
- **Odwrócona głębia i `polygonOffset`**: przy buforze logarytmicznym offset nie działał wcale, przy odwróconym
  przesuwał linię brzegu; three nie odwraca też znaku `units`. Nie przywracać.
- **Pomiar na zintegrowanej grafice**: `--force_low_power_gpu` wybiera Radeona. Zdjęcie vsync zalewa kolejkę
  słabej karty i zawiesza skrypt; mierzyć serią renderów domkniętych `readPixels`.
- **Teren kosztuje na słabej karcie tyle co las** (24 odczyty tekstur na piksel) — oba idą do G1.
- **Bf 109**: stała szorstkość to rozwiązanie tymczasowe, do zastąpienia mapami w G2a.
