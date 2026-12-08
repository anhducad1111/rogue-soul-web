/**
 * Real-time Web Audio Canvas 2D spectrum visualizer for the OST Jukebox.
 *
 * Lazily initializes a single AudioContext + MediaElementAudioSourceNode +
 * AnalyserNode (fftSize = 128) on first active playback, renders medieval
 * crimson-to-gold flame bars with gravity-falling peak caps, pauses RAF
 * cleanly when stopped, hidden, offscreen, or under prefers-reduced-motion,
 * and degrades gracefully if Web Audio is unavailable or blocked.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type AudioVisualizerTheme = 'rs1' | 'rs2';

export interface AudioVisualizerOptions {
  barCount?: number;
}

type AudioContextCtor = new () => AudioContext;

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: AudioContextCtor;
}

const FFT_SIZE = 128;
const DEFAULT_BAR_COUNT = 28;
const MAX_DPR = 2;
const PEAK_GRAVITY = 1.45;
const MAX_DT_SEC = 0.05;

function getAudioContextConstructor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as WindowWithWebkitAudio;
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

export class AudioVisualizer {
  private readonly audio: HTMLAudioElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly barCount: number;
  private readonly peaks: Float32Array;
  private readonly peakVelocities: Float32Array;
  private readonly smoothed: Float32Array;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private audioInitAttempted = false;
  private webAudioFailed = false;

  private theme: AudioVisualizerTheme = 'rs2';
  private active = false;
  private visible = true;
  private reducedMotion = false;
  private destroyed = false;

  private width = 0;
  private height = 0;
  private dpr = 1;
  private barGrad: CanvasGradient | null = null;
  private rafId: number | null = null;
  private lastTimestamp = 0;

  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private motionQuery: MediaQueryList | null = null;

  private readonly handleVisibilityChange = (): void => {
    this.syncAnimationLoop();
  };

  private readonly handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
    this.syncAnimationLoop();
    this.renderStaticFrame();
  };

  private readonly handleAnimationFrame = (timestamp: number): void => {
    this.rafId = null;
    if (!this.shouldAnimate()) {
      return;
    }

    const dtSec =
      this.lastTimestamp > 0
        ? Math.min(MAX_DT_SEC, Math.max(0, (timestamp - this.lastTimestamp) / 1000))
        : 1 / 60;
    this.lastTimestamp = timestamp;

    this.renderLiveFrame(dtSec, timestamp * 0.001);
    this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
  };

  public constructor(audio: HTMLAudioElement, opts: AudioVisualizerOptions = {}) {
    this.audio = audio;
    this.barCount = Math.max(12, Math.min(48, opts.barCount ?? DEFAULT_BAR_COUNT));
    this.peaks = new Float32Array(this.barCount);
    this.peakVelocities = new Float32Array(this.barCount);
    this.smoothed = new Float32Array(this.barCount);

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'jukebox-visualizer';
    this.canvas.dataset.testid = 'jukebox-visualizer';
    this.canvas.dataset.theme = this.theme;
    this.canvas.setAttribute('aria-hidden', 'true');

    this.ctx = this.canvas.getContext('2d', { alpha: true });

    if (typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.motionQuery.matches;
      if (typeof this.motionQuery.addEventListener === 'function') {
        this.motionQuery.addEventListener('change', this.handleReducedMotionChange);
      }
    }

    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => {
        this.measureAndResize();
      });
      this.resizeObserver.observe(this.canvas);
    }

    if (typeof IntersectionObserver === 'function') {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (entry !== undefined) {
            this.visible = entry.isIntersecting;
            this.syncAnimationLoop();
          }
        },
        { threshold: 0.01 },
      );
      this.intersectionObserver.observe(this.canvas);
    }

    this.measureAndResize();
  }

  public getElement(): HTMLCanvasElement {
    return this.canvas;
  }

  public setTheme(theme: AudioVisualizerTheme): void {
    if (this.destroyed || this.theme === theme) {
      return;
    }
    this.theme = theme;
    this.canvas.dataset.theme = theme;
    this.rebuildBarGradient();
    if (!this.shouldAnimate()) {
      this.renderStaticFrame();
    }
  }

  public setActive(active: boolean): void {
    if (this.destroyed) {
      return;
    }
    this.active = active;
    this.canvas.classList.toggle('is-active', active);

    if (active) {
      this.ensureAudioGraph();
      if (this.audioCtx !== null && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {
          // AudioContext resume may be deferred until next user gesture.
        });
      }
      this.measureAndResize();
    } else {
      this.peaks.fill(0);
      this.peakVelocities.fill(0);
      this.smoothed.fill(0);
    }

    this.syncAnimationLoop();
    if (!this.shouldAnimate()) {
      this.renderStaticFrame();
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.active = false;
    this.stopAnimationLoop();

    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    if (this.resizeObserver !== null) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.intersectionObserver !== null) {
      this.intersectionObserver.disconnect();
      this.intersectionObserver = null;
    }

    if (this.motionQuery !== null && typeof this.motionQuery.removeEventListener === 'function') {
      this.motionQuery.removeEventListener('change', this.handleReducedMotionChange);
      this.motionQuery = null;
    }

    try {
      this.sourceNode?.disconnect();
    } catch {
      // Ignore Web Audio disconnect errors during teardown.
    }
    try {
      this.analyser?.disconnect();
    } catch {
      // Ignore Web Audio disconnect errors during teardown.
    }
    if (this.audioCtx !== null) {
      void this.audioCtx.close().catch(() => {
        // Ignore AudioContext close errors during teardown.
      });
      this.audioCtx = null;
    }
    this.sourceNode = null;
    this.analyser = null;
    this.freqData = null;

    this.canvas.remove();
  }

  private ensureAudioGraph(): void {
    if (this.audioInitAttempted || this.webAudioFailed) {
      return;
    }
    this.audioInitAttempted = true;

    const Ctor = getAudioContextConstructor();
    if (Ctor === null) {
      this.webAudioFailed = true;
      return;
    }

    try {
      const audioCtx = new Ctor();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.78;
      analyser.minDecibels = -88;
      analyser.maxDecibels = -18;

      const sourceNode = audioCtx.createMediaElementSource(this.audio);
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);

      this.audioCtx = audioCtx;
      this.analyser = analyser;
      this.sourceNode = sourceNode;
      this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      this.webAudioFailed = true;
      this.audioCtx = null;
      this.analyser = null;
      this.sourceNode = null;
      this.freqData = null;
    }
  }

  private shouldAnimate(): boolean {
    return (
      !this.destroyed &&
      this.active &&
      this.visible &&
      !this.reducedMotion &&
      !document.hidden &&
      this.ctx !== null &&
      this.width > 0 &&
      this.height > 0
    );
  }

  private syncAnimationLoop(): void {
    if (this.shouldAnimate()) {
      if (this.rafId === null) {
        this.lastTimestamp = 0;
        this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
      }
    } else {
      this.stopAnimationLoop();
    }
  }

  private stopAnimationLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTimestamp = 0;
  }

  private measureAndResize(): void {
    if (this.destroyed) {
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const nextW = Math.max(0, Math.round(rect.width));
    const nextH = Math.max(0, Math.round(rect.height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    if (nextW === this.width && nextH === this.height && nextDpr === this.dpr) {
      return;
    }

    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;

    if (nextW > 0 && nextH > 0) {
      this.canvas.width = Math.round(nextW * nextDpr);
      this.canvas.height = Math.round(nextH * nextDpr);
      this.rebuildBarGradient();
      if (!this.shouldAnimate()) {
        this.renderStaticFrame();
      }
    } else {
      this.barGrad = null;
    }

    this.syncAnimationLoop();
  }

  private rebuildBarGradient(): void {
    const ctx = this.ctx;
    if (ctx === null || this.height <= 0) {
      this.barGrad = null;
      return;
    }
    const padTop = 6;
    const padBottom = 5;
    const grad = ctx.createLinearGradient(0, this.height - padBottom, 0, padTop);
    if (this.theme === 'rs1') {
      grad.addColorStop(0, '#7c2d12');
      grad.addColorStop(0.35, '#b45309');
      grad.addColorStop(0.75, '#e2b368');
      grad.addColorStop(1, '#fef3c7');
    } else {
      grad.addColorStop(0, '#991b1b');
      grad.addColorStop(0.4, '#dc2626');
      grad.addColorStop(0.76, '#f59e0b');
      grad.addColorStop(1, '#fef0c7');
    }
    this.barGrad = grad;
  }

  private renderStaticFrame(): void {
    const ctx = this.ctx;
    if (ctx === null || this.width <= 0 || this.height <= 0) {
      return;
    }

    const w = this.width;
    const h = this.height;
    const padX = 6;
    const padBottom = 5;
    const innerW = Math.max(1, w - padX * 2);
    const gap = 3;
    const barW = Math.max(2, (innerW - gap * (this.barCount - 1)) / this.barCount);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle baseline grid rule
    ctx.fillStyle = 'rgba(226, 179, 104, 0.14)';
    ctx.fillRect(padX, h - padBottom, innerW, 1);

    // Calm resting ember pips (or subtle static arch when reduced-motion + playing)
    for (let i = 0; i < this.barCount; i += 1) {
      const x = padX + i * (barW + gap);
      const t = i / Math.max(1, this.barCount - 1);
      const barH = this.active
        ? Math.max(4, Math.round((0.2 + 0.35 * Math.sin(t * Math.PI)) * (h - 14)))
        : 2;

      ctx.fillStyle = this.active
        ? this.theme === 'rs1'
          ? 'rgba(226, 179, 104, 0.65)'
          : 'rgba(220, 38, 38, 0.68)'
        : 'rgba(226, 179, 104, 0.24)';
      ctx.fillRect(x, h - padBottom - barH - 1, barW, barH);
    }
  }

  private renderLiveFrame(dtSec: number, elapsedSec: number): void {
    const ctx = this.ctx;
    if (ctx === null || this.width <= 0 || this.height <= 0) {
      return;
    }

    const w = this.width;
    const h = this.height;
    const padX = 6;
    const padTop = 6;
    const padBottom = 5;
    const innerW = Math.max(1, w - padX * 2);
    const maxBarH = Math.max(6, h - padTop - padBottom - 2);
    const gap = 3;
    const barW = Math.max(2, (innerW - gap * (this.barCount - 1)) / this.barCount);

    let hasSpectrumData = false;
    if (this.analyser !== null && this.freqData !== null) {
      this.analyser.getByteFrequencyData(this.freqData);
      for (let i = 0; i < this.freqData.length; i += 1) {
        if (this.freqData[i] > 0) {
          hasSpectrumData = true;
          break;
        }
      }
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (this.barGrad === null) {
      this.rebuildBarGradient();
    }
    const grad = this.barGrad ?? '#e2b368';

    // Subtle baseline rule
    ctx.fillStyle = 'rgba(226, 179, 104, 0.16)';
    ctx.fillRect(padX, h - padBottom, innerW, 1);

    const maxUsableBin = this.freqData !== null ? Math.min(this.freqData.length - 1, 46) : 1;

    for (let i = 0; i < this.barCount; i += 1) {
      let targetNorm = 0;

      if (hasSpectrumData && this.freqData !== null) {
        // Gentle non-linear spread across musically rich low/mid/high bins
        const ratio = i / Math.max(1, this.barCount - 1);
        const binIndex = Math.max(1, Math.min(maxUsableBin, Math.floor(1 + Math.pow(ratio, 1.35) * (maxUsableBin - 1))));
        const nextBin = Math.min(maxUsableBin, binIndex + 1);
        const raw = (this.freqData[binIndex] * 0.72 + this.freqData[nextBin] * 0.28) / 255;
        targetNorm = Math.pow(raw, 0.92);
      } else if (this.webAudioFailed || (this.audioCtx !== null && this.audioCtx.state === 'suspended')) {
        // Graceful fallback pulse when Web Audio is unavailable or suspended
        const t = i / Math.max(1, this.barCount - 1);
        const envelope = Math.sin(t * Math.PI);
        const wave =
          0.5 +
          0.3 * Math.sin(elapsedSec * 4.6 + i * 0.48) +
          0.2 * Math.cos(elapsedSec * 7.2 - i * 0.85);
        targetNorm = Math.max(0.08, envelope * wave * 0.58);
      }

      // Smooth bar rise/decay
      const prev = this.smoothed[i];
      const lerp = targetNorm > prev ? 0.45 : 0.2;
      const level = prev + (targetNorm - prev) * lerp;
      this.smoothed[i] = level;

      // Gravity-falling peak cap
      if (level >= this.peaks[i]) {
        this.peaks[i] = level;
        this.peakVelocities[i] = 0;
      } else {
        this.peakVelocities[i] += PEAK_GRAVITY * dtSec;
        this.peaks[i] = Math.max(level, this.peaks[i] - this.peakVelocities[i] * dtSec);
      }

      const x = padX + i * (barW + gap);
      const barH = Math.max(2, level * maxBarH);
      const barY = h - padBottom - barH - 1;

      ctx.fillStyle = grad;
      ctx.fillRect(x, barY, barW, barH);

      // Falling gold ember peak cap
      const peakH = this.peaks[i] * maxBarH;
      if (peakH > 3) {
        const capY = Math.max(padTop, h - padBottom - peakH - 3);
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(x, capY, barW, 2);
      }
    }
  }
}
