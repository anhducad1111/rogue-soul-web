/**
 * Full-viewport ambient medieval ember and lantern-mote Canvas 2D VFX layer
 * for Rogue Soul 1 & 2 Web Edition.
 *
 * Particles are framed along screen edges and bottom hearth margins so the
 * center gameplay corridor remains crisp and unobstructed. Strictly
 * pointer-events: none, DPR-capped <= 2, zero per-frame object allocations,
 * and pauses RAF immediately when disabled, paused, hidden, or when
 * prefers-reduced-motion: reduce is active.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { AmbientVfxIntensity } from '../core/profileManager';

export type AmbientVfxTheme = 'rs1' | 'rs2';

export interface AmbientVfxOptions {
  enabled?: boolean;
  intensity?: AmbientVfxIntensity;
  theme?: AmbientVfxTheme;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  phase: number;
  swayFreq: number;
  swayAmp: number;
  colorIndex: number;
  peakAlpha: number;
  spark: boolean;
}

interface ThemePalette {
  readonly colors: readonly string[];
  readonly glowColors: readonly string[];
  readonly cornerWashRgb: string;
  readonly cornerWashAlpha: number;
  readonly speedScale: number;
}

interface IntensityProfile {
  readonly countScale: number;
  readonly alphaScale: number;
  readonly speedScale: number;
  readonly washScale: number;
}

const MAX_PARTICLES = 68;
const MIN_PARTICLES = 18;
const MAX_DPR = 2;
const MAX_FRAME_DT_SEC = 0.05;

const INTENSITY_PROFILES: Readonly<Record<AmbientVfxIntensity, IntensityProfile>> = {
  off: { countScale: 0, alphaScale: 0, speedScale: 1, washScale: 0 },
  subtle: { countScale: 1.0, alphaScale: 1.0, speedScale: 1.0, washScale: 1.0 },
  vivid: { countScale: 1.6, alphaScale: 1.42, speedScale: 1.24, washScale: 1.55 },
};

const THEME_PALETTES: Readonly<Record<AmbientVfxTheme, ThemePalette>> = {
  rs2: {
    colors: ['#ffe6a8', '#f59e0b', '#ef4444', '#dc2626'],
    glowColors: [
      'rgba(255, 214, 128, 0.34)',
      'rgba(245, 158, 11, 0.3)',
      'rgba(239, 68, 68, 0.28)',
      'rgba(220, 38, 38, 0.25)',
    ],
    cornerWashRgb: '220, 38, 38',
    cornerWashAlpha: 0.08,
    speedScale: 1.0,
  },
  rs1: {
    colors: ['#f7e4b4', '#e2b368', '#93c5fd', '#a5b4fc'],
    glowColors: [
      'rgba(247, 228, 180, 0.3)',
      'rgba(226, 179, 104, 0.26)',
      'rgba(96, 165, 250, 0.26)',
      'rgba(129, 140, 248, 0.24)',
    ],
    cornerWashRgb: '79, 70, 229',
    cornerWashAlpha: 0.09,
    speedScale: 0.78,
  },
};

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Keeps embers bright along viewport borders and softly attenuated across the
 * central action corridor so platforming silhouettes remain unobstructed.
 */
function computeEdgeMask(nx: number, ny: number): number {
  const leftEdge = 1 - smoothstep(0.06, 0.22, nx);
  const rightEdge = smoothstep(0.78, 0.94, nx);
  const bottomEdge = smoothstep(0.76, 0.94, ny);
  const topEdge = 1 - smoothstep(0.04, 0.14, ny);
  const borderWeight = Math.max(leftEdge, rightEdge, bottomEdge, topEdge * 0.65);
  return 0.08 + 0.92 * borderWeight;
}

export class AmbientVfxLayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly particles: EmberParticle[];

  private enabled: boolean;
  private intensity: AmbientVfxIntensity;
  private theme: AmbientVfxTheme;
  private paused = false;
  private destroyed = false;
  private reducedMotion = false;

  private width = 0;
  private height = 0;
  private dpr = 1;
  private activeCount = 30;
  private cornerRadius = 0;
  private leftCornerGrad: CanvasGradient | null = null;
  private rightCornerGrad: CanvasGradient | null = null;
  private rafId: number | null = null;
  private lastTimestamp = 0;

  private resizeObserver: ResizeObserver | null = null;
  private motionQuery: MediaQueryList | null = null;

  private readonly handleVisibilityChange = (): void => {
    this.syncAnimationLoop();
  };

  private readonly handleWindowResize = (): void => {
    this.measureAndResize();
  };

  private readonly handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
    if (this.reducedMotion) {
      this.clearCanvas();
    }
    this.syncVisibilityClass();
    this.syncAnimationLoop();
  };

  private readonly handleAnimationFrame = (timestamp: number): void => {
    this.rafId = null;

    if (!this.shouldRun()) {
      return;
    }

    const dtSec =
      this.lastTimestamp > 0
        ? Math.min(MAX_FRAME_DT_SEC, Math.max(0, (timestamp - this.lastTimestamp) / 1000))
        : 1 / 60;
    this.lastTimestamp = timestamp;

    this.stepAndRender(dtSec, timestamp * 0.001);
    this.rafId = window.requestAnimationFrame(this.handleAnimationFrame);
  };

  public constructor(opts: AmbientVfxOptions = {}) {
    this.intensity =
      opts.intensity !== undefined
        ? opts.intensity
        : opts.enabled === false
          ? 'off'
          : 'subtle';
    this.enabled = this.intensity !== 'off';
    this.theme = opts.theme ?? 'rs2';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ambient-vfx-canvas';
    this.canvas.dataset.testid = 'ambient-vfx-canvas';
    this.canvas.dataset.theme = this.theme;
    this.canvas.dataset.intensity = this.intensity;
    this.canvas.setAttribute('aria-hidden', 'true');

    this.ctx = this.canvas.getContext('2d', { alpha: true });

    this.particles = new Array<EmberParticle>(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.particles[i] = {
        x: 0,
        y: 0,
        vx: 0,
        vy: -24,
        radius: 1.8,
        life: 0,
        maxLife: 4,
        phase: 0,
        swayFreq: 1.2,
        swayAmp: 12,
        colorIndex: i % 4,
        peakAlpha: 0.6,
        spark: false,
      };
    }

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
    } else {
      window.addEventListener('resize', this.handleWindowResize);
    }

    this.syncVisibilityClass();
    this.measureAndResize();
  }

  public getElement(): HTMLCanvasElement {
    return this.canvas;
  }

  public setEnabled(enabled: boolean): void {
    this.setIntensity(enabled ? (this.intensity === 'off' ? 'subtle' : this.intensity) : 'off');
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setIntensity(intensity: AmbientVfxIntensity): void {
    if (this.destroyed || this.intensity === intensity) {
      return;
    }
    this.intensity = intensity;
    this.enabled = intensity !== 'off';
    this.canvas.dataset.intensity = intensity;
    this.recomputeActiveCount();
    this.rebuildCornerGradients();
    if (!this.enabled) {
      this.clearCanvas();
    }
    this.syncVisibilityClass();
    this.syncAnimationLoop();
  }

  public getIntensity(): AmbientVfxIntensity {
    return this.intensity;
  }

  public setTheme(theme: AmbientVfxTheme): void {
    if (this.destroyed || this.theme === theme) {
      return;
    }
    this.theme = theme;
    this.canvas.dataset.theme = theme;
    this.rebuildCornerGradients();
  }

  public setPaused(paused: boolean): void {
    if (this.destroyed || this.paused === paused) {
      return;
    }
    this.paused = paused;
    this.syncAnimationLoop();
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stopAnimationLoop();

    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('resize', this.handleWindowResize);

    if (this.resizeObserver !== null) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.motionQuery !== null && typeof this.motionQuery.removeEventListener === 'function') {
      this.motionQuery.removeEventListener('change', this.handleReducedMotionChange);
      this.motionQuery = null;
    }

    this.clearCanvas();
    this.canvas.remove();
  }

  private shouldRun(): boolean {
    return (
      !this.destroyed &&
      this.enabled &&
      !this.paused &&
      !this.reducedMotion &&
      !document.hidden &&
      this.ctx !== null &&
      this.width > 0 &&
      this.height > 0
    );
  }

  private syncVisibilityClass(): void {
    const visible = this.enabled && !this.reducedMotion;
    this.canvas.hidden = !visible;
    this.canvas.classList.toggle('is-active', visible);
  }

  private syncAnimationLoop(): void {
    if (this.shouldRun()) {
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

    const sizeChanged = nextW !== this.width || nextH !== this.height || nextDpr !== this.dpr;
    if (!sizeChanged) {
      this.syncAnimationLoop();
      return;
    }

    const hadZeroSize = this.width === 0 || this.height === 0;
    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;

    if (nextW > 0 && nextH > 0) {
      this.canvas.width = Math.round(nextW * nextDpr);
      this.canvas.height = Math.round(nextH * nextDpr);
      this.recomputeActiveCount();
      this.rebuildCornerGradients();

      if (hadZeroSize) {
        for (let i = 0; i < MAX_PARTICLES; i += 1) {
          this.respawnParticle(this.particles[i], true);
        }
      }
    } else {
      this.cornerRadius = 0;
      this.leftCornerGrad = null;
      this.rightCornerGrad = null;
    }

    this.syncAnimationLoop();
  }

  private recomputeActiveCount(): void {
    if (this.width <= 0 || this.height <= 0) {
      return;
    }
    const base = Math.max(MIN_PARTICLES, Math.min(42, Math.floor((this.width * this.height) / 28000)));
    const scaled = Math.round(base * INTENSITY_PROFILES[this.intensity].countScale);
    this.activeCount = Math.max(0, Math.min(MAX_PARTICLES, scaled));
  }

  private rebuildCornerGradients(): void {
    const ctx = this.ctx;
    const profile = INTENSITY_PROFILES[this.intensity];
    if (ctx === null || this.width <= 0 || this.height <= 0 || profile.washScale <= 0) {
      this.cornerRadius = 0;
      this.leftCornerGrad = null;
      this.rightCornerGrad = null;
      return;
    }

    const radius = Math.min(this.width, this.height) * 0.36;
    if (radius <= 40) {
      this.cornerRadius = 0;
      this.leftCornerGrad = null;
      this.rightCornerGrad = null;
      return;
    }

    const palette = THEME_PALETTES[this.theme];
    const washAlpha = Math.min(0.24, palette.cornerWashAlpha * profile.washScale);
    const washColor = `rgba(${palette.cornerWashRgb}, ${washAlpha.toFixed(3)})`;
    const leftGrad = ctx.createRadialGradient(0, this.height, 0, 0, this.height, radius);
    leftGrad.addColorStop(0, washColor);
    leftGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    const rightGrad = ctx.createRadialGradient(
      this.width,
      this.height,
      0,
      this.width,
      this.height,
      radius,
    );
    rightGrad.addColorStop(0, washColor);
    rightGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    this.cornerRadius = radius;
    this.leftCornerGrad = leftGrad;
    this.rightCornerGrad = rightGrad;
  }

  private clearCanvas(): void {
    if (this.ctx === null) {
      return;
    }
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private respawnParticle(p: EmberParticle, scatterInitial: boolean): void {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);

    // Weight spawns heavily toward left/right side margins and lower hearth band
    const zoneRoll = Math.random();
    if (zoneRoll < 0.38) {
      // Left margin
      p.x = Math.random() * (w * 0.17);
      p.y = scatterInitial ? Math.random() * h : h * (0.55 + Math.random() * 0.48);
    } else if (zoneRoll < 0.76) {
      // Right margin
      p.x = w * (0.83 + Math.random() * 0.17);
      p.y = scatterInitial ? Math.random() * h : h * (0.55 + Math.random() * 0.48);
    } else {
      // Lower hearth rim
      p.x = Math.random() * w;
      p.y = scatterInitial ? h * (0.72 + Math.random() * 0.28) : h + 4 + Math.random() * 14;
    }

    p.spark = Math.random() < 0.28;
    p.radius = p.spark ? 1.1 + Math.random() * 1.1 : 1.5 + Math.random() * 2.1;
    p.vx = (Math.random() - 0.5) * 14;
    p.vy = -(16 + Math.random() * 34);
    p.maxLife = 3.2 + Math.random() * 4.4;
    p.life = scatterInitial ? Math.random() * p.maxLife : 0;
    p.phase = Math.random() * Math.PI * 2;
    p.swayFreq = 0.7 + Math.random() * 1.6;
    p.swayAmp = 8 + Math.random() * 18;
    p.colorIndex = Math.floor(Math.random() * 4);
    p.peakAlpha = p.spark ? 0.55 + Math.random() * 0.3 : 0.34 + Math.random() * 0.34;
  }

  private stepAndRender(dtSec: number, elapsedSec: number): void {
    const ctx = this.ctx;
    if (ctx === null || this.width <= 0 || this.height <= 0) {
      return;
    }

    const palette = THEME_PALETTES[this.theme];
    const profile = INTENSITY_PROFILES[this.intensity];
    const speedScale = palette.speedScale * profile.speedScale;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Cached bottom-corner atmospheric glow anchoring the rising embers/motes
    if (this.cornerRadius > 40 && this.leftCornerGrad !== null && this.rightCornerGrad !== null) {
      const r = this.cornerRadius;
      ctx.fillStyle = this.leftCornerGrad;
      ctx.fillRect(0, this.height - r, r, r);

      ctx.fillStyle = this.rightCornerGrad;
      ctx.fillRect(this.width - r, this.height - r, r, r);
    }

    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < this.activeCount; i += 1) {
      const p = this.particles[i];
      p.life += dtSec;

      const swayVx = Math.sin(elapsedSec * p.swayFreq + p.phase) * p.swayAmp;
      p.x += (p.vx + swayVx) * dtSec * speedScale;
      p.y += p.vy * dtSec * speedScale;

      if (p.life >= p.maxLife || p.y < -18 || p.x < -24 || p.x > this.width + 24) {
        this.respawnParticle(p, false);
      }

      const progress = clamp01(p.life / p.maxLife);
      const fadeIn = smoothstep(0, 0.16, progress);
      const fadeOut = 1 - smoothstep(0.68, 1, progress);
      const flicker = 0.78 + 0.22 * Math.sin(elapsedSec * 5.2 + p.phase * 2.1);
      const edgeMask = computeEdgeMask(p.x / this.width, p.y / this.height);
      const alpha = Math.min(
        1,
        p.peakAlpha * fadeIn * fadeOut * flicker * edgeMask * profile.alphaScale,
      );

      if (alpha < 0.015) {
        continue;
      }

      const color = palette.colors[p.colorIndex % palette.colors.length];
      const glow = palette.glowColors[p.colorIndex % palette.glowColors.length];

      // Soft outer halo for warm torch/lantern bloom
      ctx.globalAlpha = alpha * 0.72;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 2.6, 0, Math.PI * 2);
      ctx.fill();

      // Bright ember core (elongated streak for rising sparks)
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      if (p.spark) {
        ctx.ellipse(p.x, p.y, p.radius * 0.7, p.radius * 1.65, 0, 0, Math.PI * 2);
      } else {
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
