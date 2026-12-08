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

import type { GameId } from '../core/solCodec';
import {
  formatSpeedrunTime,
  formatSplitDelta,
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
  private readonly splitBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  private visible = false;
  private collapsed = false;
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
    this.bodyEl.append(this.splitsListEl, summaryEl, pbToolbar);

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
}
