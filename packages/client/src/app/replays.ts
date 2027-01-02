import type { ReplaySummary } from '@air-combat/shared';
import type { PlayState } from '../controls/view-control';
import type { Seat } from '../game/match';
import type { Watching } from '../game/watching';
import { t } from '../i18n';
import type { LoadingScreen } from '../loading-screen';
import type { MenuUI } from '../menu/menu-ui';
import { ReplayDownload } from '../replay/replay-download';
import type { Session } from '../session/session';
import type { LoadingFlow } from './loading-flow';

// Droga od listy powtórek do odtwarzacza i z powrotem. Plik przychodzi od serwera, a scenę rysuje ten sam kod co w meczu.

export interface ReplaysHost {
  readonly play: PlayState;
  readonly session: Session;
  readonly menu: MenuUI;
  readonly loading: LoadingScreen;
  readonly loadingFlow: LoadingFlow;
  readonly watching: Watching;
  openMatch(seat: Seat): void;
}

export class Replays {
  private readonly download = new ReplayDownload();

  constructor(private readonly host: ReplaysHost) {}

  get downloading(): boolean {
    return this.download.active;
  }

  watch(summary: ReplaySummary): void {
    const { session, menu, loadingFlow } = this.host;
    const { net } = session;
    if (net?.status !== 'connected') {
      menu.showNotice(t('menu.offline'));
      return;
    }
    this.download.start(summary);
    loadingFlow.start();
    net.requestReplay(summary.id);
  }

  announce({ id, bytes }: { id: ReplaySummary['id']; bytes: number }): void {
    this.download.announce(id, bytes);
  }

  receive(chunk: Uint8Array): void {
    const { session, loading, loadingFlow, watching, openMatch } = this.host;
    try {
      const received = this.download.receive(chunk);
      if (!received) return;
      loading.setProgress(received.done * 0.5); // druga połowa paska to scena
      if (!received.ready) return;
      const { summary, file } = received.ready;
      const replay = watching.readReplay(summary, file);
      session.enterReplay();
      openMatch({ kind: 'replay', session: replay });
      loadingFlow.start(); // pasek idzie dalej od miejsca, w którym skończyło się pobieranie
      watching.startReplay(replay, () => this.exit());
    } catch (err) {
      console.error('[powtórka]', err);
      this.fail();
    }
  }

  /** Serwer odmówił, łącze padło albo plik jest uszkodzony. */
  fail(): void {
    const { play, loading, menu } = this.host;
    this.download.cancel();
    loading.hide();
    if (play.match?.replay) this.exit();
    menu.showNotice(t('replays.failed'));
  }

  /** Wraca na listę, na tę samą pozycję. */
  private exit(): void {
    const { play, session } = this.host;
    session.openMenu('replays', `replay${play.match?.replay?.summary.id ?? ''}`);
  }
}
