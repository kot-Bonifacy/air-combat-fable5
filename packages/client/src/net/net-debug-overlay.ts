import type { Match } from '../game/match';
import type { NetClient } from './net-client';
import type { ReconcileMetrics } from './prediction';

// Network debug overlay (faza-09.md krok 4). Bez tego nie da się ZMIERZYĆ kryterium
// fazy 9 (korekty < próg snap w ≥ 99% ticków). Pokazuje ping, rozmiar korekt
// reconciliation (śr./maks/percent < snap), utracone snapshoty i zajętość bufora
// interpolacji. Czysty DOM, przełączany klawiszem (domyślnie ukryty).

const NO_CORRECTIONS: ReconcileMetrics = { count: 0, lastM: 0, avgM: 0, maxM: 0, belowSnapFraction: 1 };

export class NetDebugOverlay {
  private readonly el: HTMLDivElement;
  private shown = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.style.cssText = [
      'position:fixed',
      'top:12px',
      'right:12px',
      'z-index:30',
      'padding:10px 14px',
      'background:rgba(7,13,21,0.78)',
      'color:#bfe3ff',
      'font:12px/1.5 monospace',
      'white-space:pre',
      'border:1px solid #2c4a66',
      'border-radius:6px',
      'pointer-events:none',
      'display:none',
    ].join(';');
    document.body.appendChild(this.el);
  }

  toggle(): void {
    this.shown = !this.shown;
    this.el.style.display = this.shown ? 'block' : 'none';
  }

  /** Wołać co klatkę. */
  update(net: NetClient | null, match: Match | null): void {
    if (!this.shown || !net) return;
    const { conditions } = net;
    const r = match?.own?.predictor.metrics ?? NO_CORRECTIONS; // widz nie ma własnego samolotu, więc nic się nie przewiduje
    const pct = (r.belowSnapFraction * 100).toFixed(2);
    const sim = conditions.enabled
      ? `${String(conditions.latencyMs)}ms ±${String(conditions.jitterMs)} / ${(conditions.loss * 100).toFixed(0)}% loss`
      : 'wył.';
    this.el.textContent = [
      'NET DEBUG  [N] ukryj  [P] panel sieci',
      `status        ${net.status}`,
      `ping (RTT)    ${String(net.rttMs)} ms`,
      `symulator     ${sim}`,
      '— reconciliation (własny samolot) —',
      `korekty       ${String(r.count)}`,
      `ostatnia      ${r.lastM.toFixed(2)} m`,
      `średnia/maks  ${r.avgM.toFixed(2)} / ${r.maxM.toFixed(2)} m`,
      `< próg snap   ${pct} %`,
      '— interpolacja (obce samoloty) —',
      `obcych        ${String(match?.fleet.othersShown ?? 0)}  (ekstrapolacja: ${String(match?.fleet.othersExtrapolated ?? 0)})`,
      `bufor         ${(match?.interpolator.bufferMs ?? 0).toFixed(0)} ms`,
      `utracone snap ${String(match?.interpolator.lostSnapshots ?? 0)}`,
    ].join('\n');
  }
}
