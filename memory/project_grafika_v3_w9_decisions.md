# Grafika v3 W9 — drzewa, krzewy i głazy (2026-12-28)

Wynik, lista plików i wskazówki dla W10: „Wynik W9” w `docs/grafika-v3-rtx.md`. Tu to, czego nie widać z kodu.

- **Skan drzewa to tysiące kopii kilku gałązek z nietkniętymi UV**, leżących w siatce jedna za drugą. Dlatego położenie każdej da się odczytać
  dokładnie (błąd 1e-6 m) i nie trzeba zgadywać korony, jak w G1. Pełne pliki `.blend` mają też gałązki osobno, z prawdziwymi igłami.
- Część siatek trzyma UV jako zwykły wektor (`FLOAT_VECTOR`), a nie warstwę UV: `me.uv_layers` jest wtedy puste.
- **Alfa jako samo krycie MSAA nie działa w koronie:** karta zawsze zasłania te same próbki, więc nakładające się gałązki nie sumują się
  i drzewo z 60 m robi się przezroczyste. Stały próg ok. 0,47 daje właściwe krycie na każdej mipmapie (zmierzone na atlasie).
- **Usunięcie obiektu z modyfikatorem wywraca Blendera 5.3** (bez komunikatu w Pythonie) przy następnym wypieku. Ukrywać go, nie usuwać.
- Skrypt puszczony przez `grep` zapisuje dziennik dopiero na końcu; pusty plik nie znaczy, że przebieg stoi.
- Odwrócone apostrofy w komentarzu wewnątrz shadera kończą szablon GLSL: strona nie wstaje, a `gfx-shots` pokazuje tylko „timeout”.
- **Białe iskierki na zboczu za drzewem nie były winą drzew**: uśrednianie klatek chmur brało chmurę zza góry z sąsiednich pikseli. Wykryło je
  porównanie „średniej” (bez brył chmur) z „wysoką”. Tak samo przy brzegu własnego samolotu, tylko mniej widocznie.
