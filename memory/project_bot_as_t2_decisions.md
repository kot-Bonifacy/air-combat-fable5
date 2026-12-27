# Bot „as” v3, etap T2 (Spitfire i Bf 109 przeciw Zeru) — decyzje i pułapki (2026-12-27)

Wynik, liczby i odrzucone pomysły: `docs/bot-as-v3.md`, „Wynik T2”. Tu tylko to, czego nie widać z kodu.

- **Podejrzanie duży zysk sprawdzać „upartym” przeciwnikiem** (zamrożony as z `headOnAttackEdge` 0,1). „Trudny” i zamrożony as schodzą z czołówki bez strzału, więc sama sonda nie odróżniała dobrej taktyki od wykorzystania tej
  słabości. Uparty nie jest jeszcze w `tactics-probe.ts`.
- **Decyzja usera o czołówkach (D8) zastąpiła dwie wcześniejsze** z `bot-as-v2.md`, §13–14. Osobna reguła dla ludzi (`enemyHumans`, `firepowerRatio`) usunięta, bo nic już jej nie używało; gdy znów będzie potrzebna, jest w historii.
- **Podręcznikowa walka energią znów zawiodła:** as, który wychodzi z koła wznoszeniem, leci wolno i prosto, a wróg ma czas zawrócić. Liczy się inicjatywa, nie zapas wysokości.
- **Zysk z ziaren 1–20 poniżej ok. 20 punktów na 800 walk znikał** na ziarnach 21–55 (nurkowanie z rewersami). Do odsiewu używać 21–100, a 101–180 zostawić na koniec.
- **„Rozbicie sprawnego samolotu” w sondzie to każde rozbicie z silnikiem powyżej zera.** Trzy obejrzane przypadki to samoloty z przestrzelonym silnikiem, które opadały minutami.
- **Odejście i czołówka działają tylko razem:** samo odchodzenie szkodziło (T1), sama czołówka zostawiała asa w kole, a razem dają serię czołówek.
