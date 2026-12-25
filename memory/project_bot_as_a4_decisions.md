# Bot „as” v2, etap A4 (styl walki, balans) — decyzje i pułapki (2026-12-25)

Wynik i liczby: `docs/bot-as-v2.md`, sekcja „Wynik A4”. Tu tylko to, czego nie widać z kodu.

- **Pomysł usera:** szybsze samoloty odchodzą daleko (ok. 2000 m), zwrotniejsze bardziej kręcą. Odejście na 900 m, próbowane wcześniej, wracało w zasięg lepszego zakrętu.
- **Odejście musi mieć dwa warunki przerwania.** Bez sprawdzania, czy dystans rośnie, Bf 109 uciekał Spitfire'owi przez 72 % walki. Bez progu 600 m Spitfire ginął z Zero na ogonie 11 razy na 30.
- **Warunek „jestem szybszy” nie wystarcza do rozpoczęcia odejścia:** Bf 109 nigdy go nie spełniał, bo krążył za wolno. Dopiero samo minięcie (dystans szybko rośnie) dało widoczny styl.
  Bilans walk był dobry już wcześniej, więc sprawdzać też, czy zachowanie w ogóle się włącza.
- **Nie działa:** ostre wznoszenie po minięciu (szybciej kończy walki, ale przegrywa ten, kto się wznosi); wolniejszy, ciaśniejszy zakręt u zwrotniejszego (więcej remisów); dociąganie tylko za
  mocno skręcającym celem (więcej remisów w wolnych kołach).
- **Większa prędkość w zakręcie tylko poza zrywem.** Pod lufą Bf 109 ginął z nią 7 razy na 90 zamiast 1.
- **Pojedyncze ziarna to szum:** pominięcie dociągania w jednej pierwszej decyzji zmieniało wynik pościgu z 14 na 18 na 30. Pomiar kosztu na pierwszych 50 s jest mylący,
  bo asy zdążają już wtedy walczyć; mierzyć koszt decyzji podczas walki.
- **Sondy poza repo:** jedna pula 7 procesów dla wielu wariantów naraz (esbuild + `fork`), ok. 3 s na wariant. Prototypy sterowane przez `globalThis`, potem przepisane od zera.
