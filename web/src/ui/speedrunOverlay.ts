/**
 * Translucent collapsible Speedrun Split Timer HUD overlay for Rogue Soul 1 & 2.
 *
 * Positioned cleanly at top-left so it never overlaps the RS2 top-right Soulon
 * counter or bottom-right floating corner dock. Runs requestAnimationFrame ONLY
 * while visible, active (`status === 'running'`), and document is not hidden,
 * updating only the clock text node per frame with zero DOM rebuilds.
 *
 * Zero innerHTML usage.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/speedrun.css';

import type { GameId } from '../core/solCodec';
import {
  formatSpeedrunTime,
  formatSplitDelta,
  MAX_SPEEDRUN_RUN_HISTORY,
  type SpeedrunSnapshot,
  type SpeedrunTimer,
} from '../core/speedrunTimer';
import type { ConfirmDialogOptions } from './confirmDialog';

export interface SpeedrunOverlayDeps {
  timer: SpeedrunTimer;
  onVisibilityChange?: (visible: boolean) => void;
  onToast?: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
  requestConfirm?: (opts: ConfirmDialogOptions) => Promise<boolean>;
}

const SPEEDRUN_COLLAPSED_STORAGE_KEY = 'rs2_web_speedrun_collapsed_v1';
const SVG_NS = 'http://www.w3.org/2000/svg';

function createTimerIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'speedrun-title-icon');

  const topLine = document.createElementNS(SVG_NS, 'line');
  topLine.setAttribute('x1', '10');
  topLine.setAttribute('y1', '2');
  topLine.setAttribute('x2', '14');
  topLine.setAttribute('y2', '2');

  const hand = document.createElementNS(SVG_NS, 'line');
  hand.setAttribute('x1', '12');
  hand.setAttribute('y1', '14');
  hand.setAttribute('x2', '15');
  hand.setAttribute('y2', '11');

  const ring = document.createElementNS(SVG_NS, 'circle');
  ring.setAttribute('cx', '12');
  ring.setAttribute('cy', '14');
  ring.setAttribute('r', '8');

  svg.append(topLine, hand, ring);
  return svg;
}

function createChartIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'speedrun-history-icon');

  const bars: ReadonlyArray<[string, string, string, string]> = [
    ['4', '19', '4', '13'],
    ['10', '19', '10', '8'],
    ['16', '19', '16', '11'],
    ['21', '19', '21', '5'],
  ];
  for (const [x1, y1, x2, y2] of bars) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    svg.appendChild(line);
  }
  return svg;
}

function formatHistoryTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildSplitPaceChartSvg(
  snap: SpeedrunSnapshot,
): { svg: SVGSVGElement; caption: string } | null {
  const count = snap.splits.length;
  if (count === 0) {
    return null;
  }

  const hasLiveSegments = snap.splits.some((split) => split.segmentTimeMs !== null);
  const latestRun = snap.history[0] ?? null;
  if (!hasLiveSegments && latestRun === null) {
    return null;
  }

  const sourceSegments: Array<number | null> = hasLiveSegments
    ? snap.splits.map((split) => split.segmentTimeMs)
    : snap.splits.map((_, idx) => latestRun?.segmentsMs[idx] ?? null);

  const sourceGolds: boolean[] = hasLiveSegments
    ? snap.splits.map((split) => split.isGold)
    : snap.splits.map((split, idx) => {
        const seg = sourceSegments[idx];
        return seg !== null && split.bestSegmentMs !== null && seg <= split.bestSegmentMs;
      });

  // Compute per-split PB reference segments (falling back to bestSegmentMs)
  const refSegments: Array<number | null> = snap.splits.map((split, idx) => {
    const pbSplit = split.pbSplitTimeMs;
    if (pbSplit !== null) {
      if (idx === 0) {
        return pbSplit;
      }
      const prevPb = snap.splits[idx - 1].pbSplitTimeMs;
      if (prevPb !== null && pbSplit >= prevPb) {
        return pbSplit - prevPb;
      }
    }
    return split.bestSegmentMs;
  });

  let maxMs = 0;
  let hasAnySegmentValue = false;
  for (let i = 0; i < count; i += 1) {
    const seg = sourceSegments[i];
    const ref = refSegments[i];
    if (seg !== null) {
      hasAnySegmentValue = true;
      if (seg > maxMs) {
        maxMs = seg;
      }
    }
    if (ref !== null && ref > maxMs) {
      maxMs = ref;
    }
  }
  if (!hasAnySegmentValue) {
    return null;
  }
  const safeMaxMs = Math.max(1, maxMs);

  const chartW = 200;
  const chartH = 62;
  const padX = 5;
  const topY = 8;
  const baseY = 54;
  const plotH = baseY - topY;
  const slotW = (chartW - padX * 2) / count;
  const barW = Math.max(6, Math.min(18, slotW - 4));

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${chartW} ${chartH}`);
  svg.setAttribute('class', 'speedrun-pace-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Split pace comparison chart against Personal Best');
  svg.dataset.testid = 'speedrun-pace-chart';

  // Horizontal guide lines (50% + baseline)
  const midGuide = document.createElementNS(SVG_NS, 'line');
  midGuide.setAttribute('x1', String(padX));
  midGuide.setAttribute('y1', String(topY + plotH * 0.5));
  midGuide.setAttribute('x2', String(chartW - padX));
  midGuide.setAttribute('y2', String(topY + plotH * 0.5));
  midGuide.setAttribute('stroke', 'rgba(148, 163, 184, 0.16)');
  midGuide.setAttribute('stroke-dasharray', '2 2');
  midGuide.setAttribute('stroke-width', '0.75');
  svg.appendChild(midGuide);

  const baseLine = document.createElementNS(SVG_NS, 'line');
  baseLine.setAttribute('x1', String(padX));
  baseLine.setAttribute('y1', String(baseY));
  baseLine.setAttribute('x2', String(chartW - padX));
  baseLine.setAttribute('y2', String(baseY));
  baseLine.setAttribute('stroke', 'rgba(226, 179, 104, 0.34)');
  baseLine.setAttribute('stroke-width', '1');
  svg.appendChild(baseLine);

  const sparkPoints: Array<{ x: number; y: number; color: string }> = [];

  for (let i = 0; i < count; i += 1) {
    const cx = padX + i * slotW + slotW * 0.5;
    const bx = cx - barW * 0.5;
    const refMs = refSegments[i];
    const segMs = sourceSegments[i];

    // PB / Best segment backdrop bar
    if (refMs !== null && refMs >= 0) {
      const refH = Math.max(2, (refMs / safeMaxMs) * plotH);
      const refRect = document.createElementNS(SVG_NS, 'rect');
      refRect.setAttribute('x', bx.toFixed(1));
      refRect.setAttribute('y', (baseY - refH).toFixed(1));
      refRect.setAttribute('width', barW.toFixed(1));
      refRect.setAttribute('height', refH.toFixed(1));
      refRect.setAttribute('rx', '1.8');
      refRect.setAttribute('fill', 'rgba(226, 179, 104, 0.18)');
      refRect.setAttribute('stroke', 'rgba(226, 179, 104, 0.45)');
      refRect.setAttribute('stroke-width', '0.6');
      svg.appendChild(refRect);
    }

    if (segMs !== null && segMs >= 0) {
      const segH = Math.max(2.5, (segMs / safeMaxMs) * plotH);
      const segY = baseY - segH;
      const isGold = sourceGolds[i];
      const fill = isGold
        ? '#fde047'
        : refMs !== null
          ? segMs <= refMs
            ? '#4ade80'
            : '#f87171'
          : '#e2b368';

      const segRect = document.createElementNS(SVG_NS, 'rect');
      const innerW = Math.max(4, barW - 2.4);
      segRect.setAttribute('x', (cx - innerW * 0.5).toFixed(1));
      segRect.setAttribute('y', segY.toFixed(1));
      segRect.setAttribute('width', innerW.toFixed(1));
      segRect.setAttribute('height', segH.toFixed(1));
      segRect.setAttribute('rx', '1.4');
      segRect.setAttribute('fill', fill);
      segRect.setAttribute('fill-opacity', '0.88');

      const title = document.createElementNS(SVG_NS, 'title');
      const refSuffix = refMs !== null ? ` (PB ${formatSpeedrunTime(refMs)})` : '';
      title.textContent = `${snap.splits[i].label}: ${formatSpeedrunTime(segMs)}${refSuffix}`;
      segRect.appendChild(title);
      svg.appendChild(segRect);

      sparkPoints.push({ x: cx, y: segY, color: fill });
    }
  }

  if (sparkPoints.length >= 2) {
    const polyline = document.createElementNS(SVG_NS, 'polyline');
    polyline.setAttribute(
      'points',
      sparkPoints.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' '),
    );
    polyline.setAttribute('fill', 'none');
    polyline.setAttribute('stroke', 'rgba(248, 250, 252, 0.72)');
    polyline.setAttribute('stroke-width', '1.25');
    polyline.setAttribute('stroke-linejoin', 'round');
    polyline.setAttribute('stroke-linecap', 'round');
    svg.appendChild(polyline);
  }

  for (const pt of sparkPoints) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('cx', pt.x.toFixed(1));
    dot.setAttribute('cy', pt.y.toFixed(1));
    dot.setAttribute('r', '1.8');
    dot.setAttribute('fill', pt.color);
    dot.setAttribute('stroke', '#0a0c12');
    dot.setAttribute('stroke-width', '0.7');
    svg.appendChild(dot);
  }

  return {
    svg,
    caption: hasLiveSegments ? 'Current Run vs PB Segments' : 'Latest Run vs PB Segments',
  };
}

function readPersistedCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SPEEDRUN_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writePersistedCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SPEEDRUN_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage write errors in private or restricted environments.
  }
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined && className.length > 0) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export class SpeedrunOverlay {
  private readonly deps: SpeedrunOverlayDeps;
  private readonly root: HTMLDivElement;
  private readonly cardEl: HTMLElement;
  private readonly gameBadgeEl: HTMLSpanElement;
  private readonly statusPillEl: HTMLSpanElement;
  private readonly collapseBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly clockEl: HTMLDivElement;
  private readonly pbBadgeEl: HTMLSpanElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly splitsListEl: HTMLDivElement;
  private readonly pbValueEl: HTMLSpanElement;
  private readonly sobValueEl: HTMLSpanElement;
  private readonly exportPbBtn: HTMLButtonElement;
  private readonly importPbBtn: HTMLButtonElement;
  private readonly importPbInput: HTMLInputElement;
  private readonly clearPbBtn: HTMLButtonElement;
  private readonly historyToggleBtn: HTMLButtonElement;
  private readonly historyToggleLabelEl: HTMLSpanElement;
  private readonly historyPanelEl: HTMLDivElement;
  private readonly historyChartHostEl: HTMLDivElement;
  private readonly historyListEl: HTMLDivElement;
  private readonly clearHistoryBtn: HTMLButtonElement;
  private readonly splitBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  private visible = false;
  private collapsed = false;
  private historyExpanded = false;
  private destroyed = false;
  private rafId: number | null = null;
  private lastGoldSplitCount = 0;
  private goldFlashTimer: number | null = null;

  private readonly handleVisibilityChange = (): void => {
    this.syncTickLoop();
    if (!document.hidden && this.visible && !this.destroyed) {
      this.updateClockOnly(this.deps.timer.getSnapshot());
    }
  };

  private readonly handleAnimationFrame = (): void => {
    this.rafId = null;
    if (this.destroyed || !this.visible || document.hidden) {
      return;
    }
    const snap = this.deps.timer.getSnapshot();
    this.updateClockOnly(snap);
    if (snap.status === 'running') {
      this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
    }
  };

  private readonly handleCollapseClick = (): void => {
    this.collapseBtn.blur();
    this.collapsed = !this.collapsed;
    writePersistedCollapsed(this.collapsed);
    this.syncCollapseUi();
  };

  private readonly handleCloseClick = (): void => {
    this.closeBtn.blur();
    this.setVisible(false);
  };

  private readonly handleSplitClick = (): void => {
    this.splitBtn.blur();
    this.triggerStartOrSplit();
  };

  private readonly handlePauseClick = (): void => {
    this.pauseBtn.blur();
    const snap = this.deps.timer.getSnapshot();
    if (snap.status === 'running') {
      this.deps.timer.pause();
    } else if (snap.status === 'paused') {
      this.deps.timer.resume();
    }
    this.renderSnapshot();
    this.syncTickLoop();
  };

  private readonly handleResetClick = (): void => {
    this.resetBtn.blur();
    this.triggerReset();
  };

  private readonly handleExportPbClick = (): void => {
    this.exportPbBtn.blur();
    try {
      const json = this.deps.timer.exportJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'rogue-soul-speedrun-pb.json';
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
      }
      this.deps.onToast?.('Exported speedrun PB records to JSON.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to export PB JSON';
      this.deps.onToast?.(`Export PB failed: ${msg}`, 'error');
    }
  };

  private readonly handleImportPbClick = (): void => {
    this.importPbBtn.blur();
    this.importPbInput.value = '';
    this.importPbInput.click();
  };

  private readonly handleImportPbChange = (): void => {
    const file = this.importPbInput.files?.[0];
    if (!file || this.destroyed) {
      return;
    }
    void file
      .text()
      .then((raw) => {
        if (this.destroyed) {
          return;
        }
        const ok = this.deps.timer.importJson(raw);
        if (!ok) {
          this.deps.onToast?.('Import PB failed: Invalid speedrun PB JSON format.', 'error');
          return;
        }
        this.renderSnapshot();
        this.deps.onToast?.('Imported speedrun PB & gold segment records.', 'success');
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Invalid speedrun PB JSON';
        this.deps.onToast?.(`Import PB failed: ${msg}`, 'error');
      })
      .finally(() => {
        this.importPbInput.value = '';
      });
  };

  private readonly handleClearPbClick = (): void => {
    this.clearPbBtn.blur();
    void this.executeClearPb();
  };

  private readonly handleHistoryToggleClick = (): void => {
    this.historyToggleBtn.blur();
    if (this.destroyed) {
      return;
    }
    this.historyExpanded = !this.historyExpanded;
    this.historyPanelEl.hidden = !this.historyExpanded;
    this.historyToggleBtn.classList.toggle('is-active', this.historyExpanded);
    this.historyToggleBtn.setAttribute('aria-expanded', String(this.historyExpanded));
    if (this.historyExpanded) {
      this.renderHistoryPanel(this.deps.timer.getSnapshot());
    }
  };

  private readonly handleClearHistoryClick = (): void => {
    this.clearHistoryBtn.blur();
    void this.executeClearHistory();
  };

  private async executeClearHistory(): Promise<void> {
    const snap = this.deps.timer.getSnapshot();
    const gameTitle = snap.game === 'rs1' ? 'Rogue Soul 1' : 'Rogue Soul 2';
    if (this.deps.requestConfirm) {
      const approved = await this.deps.requestConfirm({
        title: `Clear ${gameTitle} Run History?`,
        message: `This will clear the last ${MAX_SPEEDRUN_RUN_HISTORY} recorded runs for ${gameTitle}. Your Personal Best and Gold segments will be preserved.`,
        confirmLabel: 'Clear History',
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!approved || this.destroyed) {
        return;
      }
    }
    this.deps.timer.clearRunHistory();
    this.renderSnapshot();
    this.deps.onToast?.(`Cleared ${gameTitle} speedrun run history.`, 'info');
  }

  private async executeClearPb(): Promise<void> {
    const snap = this.deps.timer.getSnapshot();
    const gameTitle = snap.game === 'rs1' ? 'Rogue Soul 1' : 'Rogue Soul 2';
    if (this.deps.requestConfirm) {
      const approved = await this.deps.requestConfirm({
        title: `Clear ${gameTitle} Personal Best?`,
        message: `This will permanently erase your saved Personal Best and Gold segment records for ${gameTitle}.`,
        confirmLabel: 'Clear PB',
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!approved || this.destroyed) {
        return;
      }
    }
    this.deps.timer.clearPersonalBest();
    this.renderSnapshot();
    this.deps.onToast?.(`Cleared ${gameTitle} speedrun PB records.`, 'info');
  }

  public constructor(deps: SpeedrunOverlayDeps) {
    this.deps = deps;

    this.root = createEl('div', 'speedrun-overlay');
    this.root.dataset.testid = 'speedrun-overlay';
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');

    this.cardEl = createEl('aside', 'speedrun-card');
    this.cardEl.setAttribute('role', 'region');
    this.cardEl.setAttribute('aria-label', 'Speedrun Split Timer');

    // Header
    const header = createEl('div', 'speedrun-header');
    const titleGroup = createEl('div', 'speedrun-title-group');

    this.gameBadgeEl = createEl('span', 'speedrun-game-badge', 'RS2');
    const titleEl = createEl('span', 'speedrun-title', 'SPEEDRUN');
    this.statusPillEl = createEl('span', 'speedrun-status-pill', 'IDLE');
    titleGroup.append(createTimerIconSvg(), this.gameBadgeEl, titleEl, this.statusPillEl);

    const headerActions = createEl('div', 'speedrun-header-actions');
    this.collapseBtn = createEl('button', 'speedrun-icon-btn', '−');
    this.collapseBtn.type = 'button';
    this.collapseBtn.dataset.testid = 'speedrun-collapse';
    this.collapseBtn.title = 'Collapse split list';
    this.collapseBtn.setAttribute('aria-label', 'Collapse split list');
    this.collapseBtn.setAttribute('aria-expanded', 'true');

    this.closeBtn = createEl('button', 'speedrun-icon-btn', '×');
    this.closeBtn.type = 'button';
    this.closeBtn.dataset.testid = 'speedrun-close';
    this.closeBtn.title = 'Hide Speedrun Timer';
    this.closeBtn.setAttribute('aria-label', 'Hide Speedrun Timer');

    headerActions.append(this.collapseBtn, this.closeBtn);
    header.append(titleGroup, headerActions);

    // Main Clock Row
    const clockRow = createEl('div', 'speedrun-clock-row');
    this.clockEl = createEl('div', 'speedrun-clock', '00:00.00');
    this.clockEl.dataset.testid = 'speedrun-clock';
    this.pbBadgeEl = createEl('span', 'speedrun-pb-badge', 'NEW PB');
    this.pbBadgeEl.hidden = true;
    clockRow.append(this.clockEl, this.pbBadgeEl);

    // Collapsible Body (Splits + PB/SoB summary)
    this.bodyEl = createEl('div', 'speedrun-body');

    this.splitsListEl = createEl('div', 'speedrun-splits');
    this.splitsListEl.dataset.testid = 'speedrun-splits';

    const summaryEl = createEl('div', 'speedrun-summary');
    const pbPair = createEl('div', 'speedrun-summary-item');
    pbPair.appendChild(createEl('span', 'speedrun-summary-label', 'PB'));
    this.pbValueEl = createEl('span', 'speedrun-summary-val', '--:--.--');
    pbPair.appendChild(this.pbValueEl);

    const sobPair = createEl('div', 'speedrun-summary-item');
    sobPair.appendChild(createEl('span', 'speedrun-summary-label', 'SoB'));
    this.sobValueEl = createEl('span', 'speedrun-summary-val', '--:--.--');
    sobPair.appendChild(this.sobValueEl);

    summaryEl.append(pbPair, sobPair);

    // Inline PB QoL Toolbar (Export / Import / Clear PB)
    const pbToolbar = createEl('div', 'speedrun-pb-toolbar');
    pbToolbar.dataset.testid = 'speedrun-pb-toolbar';

    this.exportPbBtn = createEl('button', 'speedrun-pb-btn', 'Export PB');
    this.exportPbBtn.type = 'button';
    this.exportPbBtn.dataset.testid = 'speedrun-export-pb';
    this.exportPbBtn.title = 'Export speedrun PB & gold segments (.json)';

    this.importPbBtn = createEl('button', 'speedrun-pb-btn', 'Import PB');
    this.importPbBtn.type = 'button';
    this.importPbBtn.dataset.testid = 'speedrun-import-pb';
    this.importPbBtn.title = 'Import speedrun PB records (.json)';

    this.importPbInput = createEl('input', 'save-file-input');
    this.importPbInput.type = 'file';
    this.importPbInput.accept = '.json,application/json';
    this.importPbInput.dataset.testid = 'speedrun-import-input';

    this.clearPbBtn = createEl('button', 'speedrun-pb-btn speedrun-pb-btn--danger', 'Clear PB');
    this.clearPbBtn.type = 'button';
    this.clearPbBtn.dataset.testid = 'speedrun-clear-pb';
    this.clearPbBtn.title = 'Clear Personal Best for active game';

    pbToolbar.append(this.exportPbBtn, this.importPbBtn, this.importPbInput, this.clearPbBtn);

    // Collapsible Run History & Split Pace Chart
    this.historyToggleBtn = createEl('button', 'speedrun-history-toggle');
    this.historyToggleBtn.type = 'button';
    this.historyToggleBtn.dataset.testid = 'speedrun-history-toggle';
    this.historyToggleBtn.setAttribute('aria-expanded', 'false');
    this.historyToggleBtn.setAttribute('aria-controls', 'speedrun-history-panel');
    this.historyToggleLabelEl = createEl('span', undefined, 'Run History & Pace (0)');
    this.historyToggleBtn.append(createChartIconSvg(), this.historyToggleLabelEl);

    this.historyPanelEl = createEl('div', 'speedrun-history-panel');
    this.historyPanelEl.id = 'speedrun-history-panel';
    this.historyPanelEl.dataset.testid = 'speedrun-history-panel';
    this.historyPanelEl.hidden = true;

    this.historyChartHostEl = createEl('div', 'speedrun-pace-host');

    const historyHeader = createEl('div', 'speedrun-history-header');
    historyHeader.appendChild(
      createEl('span', 'speedrun-history-heading', `Recent Runs (Max ${MAX_SPEEDRUN_RUN_HISTORY})`),
    );
    this.clearHistoryBtn = createEl(
      'button',
      'speedrun-pb-btn speedrun-pb-btn--danger speedrun-clear-history-btn',
      'Clear History',
    );
    this.clearHistoryBtn.type = 'button';
    this.clearHistoryBtn.dataset.testid = 'speedrun-clear-history';
    this.clearHistoryBtn.title = 'Clear recorded run history (preserves PB)';
    historyHeader.appendChild(this.clearHistoryBtn);

    this.historyListEl = createEl('div', 'speedrun-history-list');
    this.historyListEl.dataset.testid = 'speedrun-history-list';

    this.historyPanelEl.append(this.historyChartHostEl, historyHeader, this.historyListEl);
    this.bodyEl.append(
      this.splitsListEl,
      summaryEl,
      pbToolbar,
      this.historyToggleBtn,
      this.historyPanelEl,
    );

    // Controls Row
    const controlsRow = createEl('div', 'speedrun-controls');
    this.splitBtn = createEl('button', 'speedrun-btn speedrun-btn--primary', 'Start (F9)');
    this.splitBtn.type = 'button';
    this.splitBtn.dataset.testid = 'speedrun-split-btn';
    this.splitBtn.title = 'Start or advance split (F9)';

    this.pauseBtn = createEl('button', 'speedrun-btn', 'Pause');
    this.pauseBtn.type = 'button';
    this.pauseBtn.dataset.testid = 'speedrun-pause-btn';
    this.pauseBtn.disabled = true;

    this.resetBtn = createEl('button', 'speedrun-btn speedrun-btn--ghost', 'Reset');
    this.resetBtn.type = 'button';
    this.resetBtn.dataset.testid = 'speedrun-reset-btn';
    this.resetBtn.title = 'Reset current run (Shift+F9)';

    controlsRow.append(this.splitBtn, this.pauseBtn, this.resetBtn);

    this.cardEl.append(header, clockRow, this.bodyEl, controlsRow);
    this.root.appendChild(this.cardEl);

    this.collapseBtn.addEventListener('click', this.handleCollapseClick);
    this.closeBtn.addEventListener('click', this.handleCloseClick);
    this.splitBtn.addEventListener('click', this.handleSplitClick);
    this.pauseBtn.addEventListener('click', this.handlePauseClick);
    this.resetBtn.addEventListener('click', this.handleResetClick);
    this.exportPbBtn.addEventListener('click', this.handleExportPbClick);
    this.importPbBtn.addEventListener('click', this.handleImportPbClick);
    this.importPbInput.addEventListener('change', this.handleImportPbChange);
    this.clearPbBtn.addEventListener('click', this.handleClearPbClick);
    this.historyToggleBtn.addEventListener('click', this.handleHistoryToggleClick);
    this.clearHistoryBtn.addEventListener('click', this.handleClearHistoryClick);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.collapsed = readPersistedCollapsed();
    this.syncCollapseUi();
    this.renderSnapshot();
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public setVisible(visible: boolean): void {
    if (this.destroyed || this.visible === visible) {
      return;
    }
    this.visible = visible;
    this.root.hidden = !visible;
    this.root.classList.toggle('is-visible', visible);
    this.root.setAttribute('aria-hidden', String(!visible));
    if (visible) {
      this.renderSnapshot();
    }
    this.syncTickLoop();
    this.deps.onVisibilityChange?.(visible);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggleVisible(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  public triggerStartOrSplit(): void {
    if (this.destroyed) {
      return;
    }
    if (!this.visible) {
      this.setVisible(true);
    }

    const before = this.deps.timer.getSnapshot();
    if (before.status === 'idle' || before.status === 'finished') {
      this.deps.timer.start();
    } else if (before.status === 'paused') {
      this.deps.timer.resume();
    } else {
      this.deps.timer.split();
    }

    const after = this.deps.timer.getSnapshot();
    this.renderSnapshot(after);
    this.syncTickLoop();

    if (after.status === 'finished') {
      const formatted = formatSpeedrunTime(after.elapsedMs);
      this.deps.onToast?.(
        after.isNewPersonalBest
          ? `New Personal Best! ${formatted}`
          : `Run finished in ${formatted}`,
        after.isNewPersonalBest ? 'success' : 'info',
      );
    }
  }

  public triggerReset(): void {
    if (this.destroyed) {
      return;
    }
    this.deps.timer.reset();
    this.renderSnapshot();
    this.syncTickLoop();
  }

  public setGame(game: GameId): void {
    if (this.destroyed) {
      return;
    }
    this.deps.timer.setGame(game);
    this.renderSnapshot();
    this.syncTickLoop();
  }

  public refresh(): void {
    if (this.destroyed) {
      return;
    }
    this.renderSnapshot();
    this.syncTickLoop();
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stopTickLoop();
    if (this.goldFlashTimer !== null) {
      window.clearTimeout(this.goldFlashTimer);
      this.goldFlashTimer = null;
    }

    this.collapseBtn.removeEventListener('click', this.handleCollapseClick);
    this.closeBtn.removeEventListener('click', this.handleCloseClick);
    this.splitBtn.removeEventListener('click', this.handleSplitClick);
    this.pauseBtn.removeEventListener('click', this.handlePauseClick);
    this.resetBtn.removeEventListener('click', this.handleResetClick);
    this.exportPbBtn.removeEventListener('click', this.handleExportPbClick);
    this.importPbBtn.removeEventListener('click', this.handleImportPbClick);
    this.importPbInput.removeEventListener('change', this.handleImportPbChange);
    this.clearPbBtn.removeEventListener('click', this.handleClearPbClick);
    this.historyToggleBtn.removeEventListener('click', this.handleHistoryToggleClick);
    this.clearHistoryBtn.removeEventListener('click', this.handleClearHistoryClick);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.root.remove();
  }

  private triggerGoldShimmer(): void {
    this.cardEl.classList.remove('is-gold-shimmer');
    void this.cardEl.offsetWidth;
    this.cardEl.classList.add('is-gold-shimmer');
    if (this.goldFlashTimer !== null) {
      window.clearTimeout(this.goldFlashTimer);
    }
    this.goldFlashTimer = window.setTimeout(() => {
      this.goldFlashTimer = null;
      if (!this.destroyed) {
        this.cardEl.classList.remove('is-gold-shimmer');
      }
    }, 950);
  }

  private syncCollapseUi(): void {
    this.cardEl.classList.toggle('is-collapsed', this.collapsed);
    this.bodyEl.hidden = this.collapsed;
    this.collapseBtn.textContent = this.collapsed ? '+' : '−';
    this.collapseBtn.title = this.collapsed ? 'Expand split list' : 'Collapse split list';
    this.collapseBtn.setAttribute(
      'aria-label',
      this.collapsed ? 'Expand split list' : 'Collapse split list',
    );
    this.collapseBtn.setAttribute('aria-expanded', String(!this.collapsed));
  }

  private syncTickLoop(): void {
    const snap = this.deps.timer.getSnapshot();
    const shouldTick =
      !this.destroyed && this.visible && !document.hidden && snap.status === 'running';

    if (shouldTick) {
      if (this.rafId === null) {
        this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
      }
    } else {
      this.stopTickLoop();
    }
  }

  private stopTickLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateClockOnly(snap: SpeedrunSnapshot): void {
    this.clockEl.textContent = formatSpeedrunTime(snap.elapsedMs);
  }

  private renderSnapshot(snapshotArg?: SpeedrunSnapshot): void {
    const snap = snapshotArg ?? this.deps.timer.getSnapshot();

    this.gameBadgeEl.textContent = snap.game === 'rs1' ? 'RS1' : 'RS2';
    this.gameBadgeEl.dataset.game = snap.game;

    const statusLabel =
      snap.status === 'running'
        ? 'LIVE'
        : snap.status === 'paused'
          ? 'PAUSED'
          : snap.status === 'finished'
            ? 'DONE'
            : 'IDLE';
    this.statusPillEl.textContent = statusLabel;
    this.statusPillEl.dataset.status = snap.status;

    this.updateClockOnly(snap);
    const isPbFinish = snap.status === 'finished' && snap.isNewPersonalBest;
    this.clockEl.classList.toggle('is-pb', isPbFinish);
    this.cardEl.classList.toggle('is-pb-celebration', isPbFinish);
    this.clockEl.classList.toggle(
      'is-ahead',
      snap.totalDeltaMs !== null && snap.totalDeltaMs < 0 && !snap.isNewPersonalBest,
    );
    this.clockEl.classList.toggle(
      'is-behind',
      snap.totalDeltaMs !== null && snap.totalDeltaMs > 0,
    );
    this.pbBadgeEl.hidden = !isPbFinish;

    const goldCount = snap.splits.reduce((acc, s) => acc + (s.isGold ? 1 : 0), 0);
    if (goldCount > this.lastGoldSplitCount && snap.status !== 'idle') {
      this.triggerGoldShimmer();
    }
    this.lastGoldSplitCount = snap.status === 'idle' ? 0 : goldCount;

    // Split rows
    const frag = document.createDocumentFragment();
    for (const split of snap.splits) {
      const row = createEl('div', 'speedrun-split-row');
      if (split.isCurrent) {
        row.classList.add('is-current');
      }
      if (split.isGold) {
        row.classList.add('is-gold');
      }

      const nameEl = createEl('span', 'speedrun-split-name', split.label);
      const deltaText = split.deltaMs !== null ? formatSplitDelta(split.deltaMs) : '';
      const deltaEl = createEl('span', 'speedrun-split-delta', deltaText);
      if (split.isGold) {
        deltaEl.classList.add('is-gold');
      } else if (split.deltaMs !== null) {
        deltaEl.classList.add(split.deltaMs <= 0 ? 'is-ahead' : 'is-behind');
      }

      const timeDisplay =
        split.splitTimeMs !== null
          ? formatSpeedrunTime(split.splitTimeMs)
          : split.pbSplitTimeMs !== null
            ? formatSpeedrunTime(split.pbSplitTimeMs)
            : '--:--';
      const timeEl = createEl('span', 'speedrun-split-time', timeDisplay);
      if (split.splitTimeMs === null && split.pbSplitTimeMs !== null) {
        timeEl.classList.add('is-pb-ref');
      }

      row.append(nameEl, deltaEl, timeEl);
      frag.appendChild(row);
    }
    this.splitsListEl.replaceChildren(frag);

    // Auto-scroll active split into view smoothly
    const currentRow = this.splitsListEl.querySelector('.speedrun-split-row.is-current');
    if (currentRow instanceof HTMLElement && typeof currentRow.scrollIntoView === 'function') {
      currentRow.scrollIntoView({ block: 'nearest' });
    }

    this.pbValueEl.textContent = formatSpeedrunTime(snap.personalBestMs);
    this.sobValueEl.textContent = formatSpeedrunTime(snap.sumOfBestMs);
    this.clearPbBtn.disabled = snap.personalBestMs === null && snap.sumOfBestMs === null;

    this.historyToggleLabelEl.textContent = `Run History & Pace (${snap.history.length})`;
    this.clearHistoryBtn.disabled = snap.history.length === 0;
    if (this.historyExpanded) {
      this.renderHistoryPanel(snap);
    }

    // Buttons state
    if (snap.status === 'idle') {
      this.splitBtn.textContent = 'Start (F9)';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = true;
    } else if (snap.status === 'running') {
      const isLast = snap.currentSplitIndex >= snap.totalSplits - 1;
      this.splitBtn.textContent = isLast ? 'Finish (F9)' : 'Split (F9)';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (snap.status === 'paused') {
      this.splitBtn.textContent = 'Resume (F9)';
      this.pauseBtn.textContent = 'Resume';
      this.pauseBtn.disabled = false;
    } else {
      this.splitBtn.textContent = 'New Run (F9)';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = true;
    }
  }

  private renderHistoryPanel(snap: SpeedrunSnapshot): void {
    // 1. Declarative Split Pace SVG Chart
    this.historyChartHostEl.replaceChildren();
    const chartResult = buildSplitPaceChartSvg(snap);
    if (chartResult) {
      const captionRow = createEl('div', 'speedrun-pace-caption');
      captionRow.appendChild(createEl('span', undefined, chartResult.caption));

      const legend = createEl('span', 'speedrun-pace-legend');
      const lGold = createEl('span', 'speedrun-legend-dot is-gold', 'Gold');
      const lAhead = createEl('span', 'speedrun-legend-dot is-ahead', 'Ahead');
      const lBehind = createEl('span', 'speedrun-legend-dot is-behind', 'Behind');
      legend.append(lGold, lAhead, lBehind);
      captionRow.appendChild(legend);

      this.historyChartHostEl.append(captionRow, chartResult.svg);
    } else {
      this.historyChartHostEl.appendChild(
        createEl(
          'div',
          'speedrun-history-empty',
          'Record splits or finish a run to view the PB pace chart.',
        ),
      );
    }

    // 2. Last 10 Finished Runs List
    this.historyListEl.replaceChildren();
    if (snap.history.length === 0) {
      this.historyListEl.appendChild(
        createEl('div', 'speedrun-history-empty', 'No finished runs recorded yet.'),
      );
      return;
    }

    const frag = document.createDocumentFragment();
    snap.history.slice(0, MAX_SPEEDRUN_RUN_HISTORY).forEach((entry, idx) => {
      const row = createEl(
        'div',
        entry.isPersonalBest ? 'speedrun-history-row is-pb' : 'speedrun-history-row',
      );
      row.dataset.testid = `speedrun-history-row-${idx}`;

      const rankEl = createEl(
        'span',
        entry.isPersonalBest ? 'speedrun-history-rank is-pb' : 'speedrun-history-rank',
        entry.isPersonalBest ? 'PB' : `#${idx + 1}`,
      );
      const timeEl = createEl(
        'span',
        'speedrun-history-time',
        formatSpeedrunTime(entry.totalTimeMs),
      );

      const deltaText =
        entry.deltaToPbMs !== null
          ? formatSplitDelta(entry.deltaToPbMs)
          : entry.isPersonalBest
            ? 'BASE'
            : '';
      const deltaEl = createEl('span', 'speedrun-history-delta', deltaText);
      if (entry.isPersonalBest) {
        deltaEl.classList.add('is-gold');
      } else if (entry.deltaToPbMs !== null) {
        deltaEl.classList.add(entry.deltaToPbMs <= 0 ? 'is-ahead' : 'is-behind');
      }

      const metaParts: string[] = [];
      if (entry.goldCount > 0) {
        metaParts.push(`★${entry.goldCount}`);
      }
      const ts = formatHistoryTimestamp(entry.completedAt);
      if (ts.length > 0) {
        metaParts.push(ts);
      }
      const metaEl = createEl('span', 'speedrun-history-meta', metaParts.join(' · '));

      row.append(rankEl, timeEl, deltaEl, metaEl);
      frag.appendChild(row);
    });
    this.historyListEl.appendChild(frag);
  }
}
