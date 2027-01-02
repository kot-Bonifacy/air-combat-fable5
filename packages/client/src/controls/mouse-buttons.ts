// Przyciski myszy nad obrazem gry: lewy to spust, prawy luneta.
//
// Stan czyta się z maski `buttons` (bit 0 = lewy, bit 1 = prawy), a nie z `button`, który mówi tylko, co się właśnie zmieniło: gdy gracz
// wciska lewy przy trzymanym prawym, przeglądarka pod pointer lockiem potrafi nie wysłać osobnego `pointerdown`, i przy lunecie nie dało
// się strzelać. Ruch myszy niesie maskę zawsze. Słuchamy obu zdarzeń ruchu, bo Firefox pod pointer lockiem na pewno wysyła `mousemove`.

export class MouseButtons {
  private left = false;
  private right = false;
  /**
   * Klik, który dopiero przejmuje mysz, tylko odsłania celownik, więc nie strzela aż do puszczenia przycisku. Samo sprawdzenie pointer
   * locka nie wystarcza: lock wstaje jeszcze w trakcie tego samego kliknięcia.
   */
  private takingOver = false;

  /** `captured` = czy gra ma już mysz; przejęcie z tego samego kliknięcia przychodzi później. */
  constructor(page: EventTarget, canvas: EventTarget, captured: () => boolean) {
    const read = (e: Event): void => this.sync((e as MouseEvent).buttons);
    canvas.addEventListener('pointerdown', (e) => {
      if ((e as MouseEvent).button === 0 && !captured()) this.takingOver = true;
      read(e);
    });
    for (const type of ['pointerup', 'pointermove', 'mousemove']) page.addEventListener(type, read);
    page.addEventListener('blur', () => {
      this.left = this.right = false; // okno bez fokusu nie dowie się o puszczeniu
    });
  }

  get trigger(): boolean {
    return this.left && !this.takingOver;
  }

  get zoom(): boolean {
    return this.right;
  }

  private sync(buttons: number): void {
    this.left = (buttons & 1) !== 0;
    this.right = (buttons & 2) !== 0;
    if (!this.left) this.takingOver = false;
  }
}
