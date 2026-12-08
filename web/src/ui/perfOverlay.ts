/**
 * Lightweight FPS & Frame-Time Performance HUD with a declarative SVG
 * 30-sample frame-time sparkline for Rogue Soul 1 & 2 Web Edition.
 *
 * Runs requestAnimationFrame STRICTLY while visible and `!document.hidden`,
 * uses a pre-allocated Float64Array ring buffer (zero per-frame heap
 * allocations), updates existing DOM/SVG attributes cleanly at ~4 Hz, and
 * keeps pointer-events: none so gameplay input is never intercepted.
 *
 * Zero innerHTML usage.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export interface PerfOverlayOptions {
  visible?: boolean;
  onVisibilityChange?: (visible: boolean) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAMPLE_CAPACITY = 30;
const READOUT_INTERVAL_MS = 240;
const SPARK_W = 96;
const SPARK_H = 24;
const SPARK_MAX_MS = 50; // Caps chart scale at 50ms (20 FPS floor) for legible spikes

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

export class PerfOverlay {
  private readonly root: HTMLDivElement;
  private readonly fpsEl: HTMLSpanElement;
  private readonly avgMsEl: HTMLSpanElement;
  private readonly maxMsEl: HTMLSpanElement;
  private readonly sparkLineEl: SVGPolylineElement;
  private readonly sparkAreaEl: SVGPathElement;
  private readonly onVisibilityChange?: (visible: boolean) => void;

  private readonly samples = new Float64Array(SAMPLE_CAPACITY);
  private sampleHead = 0;
  private sampleCount = 0;

  private visible = false;
  private destroyed = false;
  private rafId: number | null = null;
  private lastFrameTs = 0;
  private lastRenderTs = 0;

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.stopLoop();
    } else {
      this.lastFrameTs = 0;
      this.syncLoop();
    }
  };

  private readonly handleAnimationFrame = (timestamp: number): void => {
    this.rafId = null;
    if (!this.shouldRun()) {
      return;
    }

    if (this.lastFrameTs > 0) {
      const dt = timestamp - this.lastFrameTs;
      if (dt > 0 && dt < 1000) {
        this.samples[this.sampleHead] = dt;
        this.sampleHead = (this.sampleHead + 1) % SAMPLE_CAPACITY;
        if (this.sampleCount < SAMPLE_CAPACITY) {
          this.sampleCount += 1;
        }
      }
    }
    this.lastFrameTs = timestamp;

    const shouldRenderNow =
      this.sampleCount >= 2 &&
      (this.lastRenderTs === 0 || timestamp - this.lastRenderTs >= READOUT_INTERVAL_MS);

    if (shouldRenderNow) {
      this.lastRenderTs = timestamp;
      this.renderReadout();
    }

    this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
  };

  public constructor(opts: PerfOverlayOptions = {}) {
    this.onVisibilityChange = opts.onVisibilityChange;

    this.root = createEl('div', 'perf-overlay');
    this.root.dataset.testid = 'perf-overlay';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.hidden = true;

    const metrics = createEl('div', 'perf-metrics');
    this.fpsEl = createEl('span', 'perf-fps', '-- FPS');
    this.fpsEl.dataset.testid = 'perf-fps';

    this.avgMsEl = createEl('span', 'perf-stat', '--.-ms');
    this.avgMsEl.dataset.testid = 'perf-avg-ms';

    this.maxMsEl = createEl('span', 'perf-stat perf-stat--max', 'max --.-ms');
    this.maxMsEl.dataset.testid = 'perf-max-ms';

    metrics.append(this.fpsEl, this.avgMsEl, this.maxMsEl);

    // Declarative 30-sample SVG frame-time sparkline
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${SPARK_W} ${SPARK_H}`);
    svg.setAttribute('class', 'perf-sparkline');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Frame time sparkline');
    svg.dataset.testid = 'perf-sparkline';

    // 16.67ms (60 FPS) dashed target reference line
    const y60 = (SPARK_H - (16.67 / SPARK_MAX_MS) * (SPARK_H - 4) - 2).toFixed(1);
    const guide60 = document.createElementNS(SVG_NS, 'line');
    guide60.setAttribute('x1', '0');
    guide60.setAttribute('y1', y60);
    guide60.setAttribute('x2', String(SPARK_W));
    guide60.setAttribute('y2', y60);
    guide60.setAttribute('stroke', 'rgba(74, 222, 128, 0.32)');
    guide60.setAttribute('stroke-width', '0.8');
    guide60.setAttribute('stroke-dasharray', '2 2');

    this.sparkAreaEl = document.createElementNS(SVG_NS, 'path');
    this.sparkAreaEl.setAttribute('fill', 'rgba(226, 179, 104, 0.18)');
    this.sparkAreaEl.setAttribute('d', '');

    this.sparkLineEl = document.createElementNS(SVG_NS, 'polyline');
    this.sparkLineEl.setAttribute('fill', 'none');
    this.sparkLineEl.setAttribute('stroke', '#e2b368');
    this.sparkLineEl.setAttribute('stroke-width', '1.4');
    this.sparkLineEl.setAttribute('stroke-linejoin', 'round');
    this.sparkLineEl.setAttribute('stroke-linecap', 'round');
    this.sparkLineEl.setAttribute('points', '');

    svg.append(guide60, this.sparkAreaEl, this.sparkLineEl);
    this.root.append(metrics, svg);

    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (opts.visible) {
      this.setVisible(true);
    }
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
    if (visible) {
      this.sampleHead = 0;
      this.sampleCount = 0;
      this.lastFrameTs = 0;
      this.lastRenderTs = 0;
      this.fpsEl.textContent = '-- FPS';
      this.fpsEl.className = 'perf-fps';
      this.avgMsEl.textContent = '--.-ms';
      this.maxMsEl.textContent = 'max --.-ms';
      this.sparkLineEl.setAttribute('points', '');
      this.sparkAreaEl.setAttribute('d', '');
    }
    this.syncLoop();
    this.onVisibilityChange?.(visible);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggleVisible(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stopLoop();
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.root.remove();
  }

  private shouldRun(): boolean {
    return !this.destroyed && this.visible && !document.hidden;
  }

  private syncLoop(): void {
    if (this.shouldRun()) {
      if (this.rafId === null) {
        this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
      }
    } else {
      this.stopLoop();
    }
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderReadout(): void {
    const count = this.sampleCount;
    if (count === 0) {
      return;
    }

    let sum = 0;
    let maxMs = 0;
    const oldestIdx = (this.sampleHead - count + SAMPLE_CAPACITY) % SAMPLE_CAPACITY;

    let pointsStr = '';
    let firstX = 0;
    let lastX = 0;
    const stepX = count > 1 ? SPARK_W / (SAMPLE_CAPACITY - 1) : SPARK_W;
    const startOffset = (SAMPLE_CAPACITY - count) * stepX;

    for (let i = 0; i < count; i += 1) {
      const val = this.samples[(oldestIdx + i) % SAMPLE_CAPACITY];
      sum += val;
      if (val > maxMs) {
        maxMs = val;
      }
      const clamped = Math.min(SPARK_MAX_MS, Math.max(0, val));
      const x = startOffset + i * stepX;
      const y = SPARK_H - 2 - (clamped / SPARK_MAX_MS) * (SPARK_H - 4);
      const pair = `${x.toFixed(1)},${y.toFixed(1)}`;
      if (i === 0) {
        firstX = x;
        pointsStr = pair;
      } else {
        pointsStr += ` ${pair}`;
      }
      lastX = x;
    }

    const avgMs = sum / count;
    const fps = avgMs > 0 ? Math.min(240, Math.round(1000 / avgMs)) : 0;

    this.fpsEl.textContent = `${fps} FPS`;
    let tone = 'perf-fps is-good';
    let stroke = '#4ade80';
    let areaFill = 'rgba(74, 222, 128, 0.16)';
    if (fps < 28) {
      tone = 'perf-fps is-bad';
      stroke = '#f87171';
      areaFill = 'rgba(248, 113, 113, 0.18)';
    } else if (fps < 50) {
      tone = 'perf-fps is-warn';
      stroke = '#fde047';
      areaFill = 'rgba(253, 224, 71, 0.16)';
    }

    this.fpsEl.className = tone;
    this.avgMsEl.textContent = `${avgMs.toFixed(1)}ms`;
    this.maxMsEl.textContent = `max ${maxMs.toFixed(1)}ms`;
    this.sparkLineEl.setAttribute('points', pointsStr);
    this.sparkLineEl.setAttribute('stroke', stroke);
    this.sparkAreaEl.setAttribute('fill', areaFill);
    this.sparkAreaEl.setAttribute(
      'd',
      `M ${firstX.toFixed(1)},${SPARK_H - 1} L ${pointsStr.replace(/ /g, ' L ')} L ${lastX.toFixed(1)},${SPARK_H - 1} Z`,
    );
  }
}
