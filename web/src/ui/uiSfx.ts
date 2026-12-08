/**
 * Zero-asset procedural Web Audio UI Micro-SFX synthesizer for
 * Rogue Soul 1 & 2 Web Edition.
 *
 * Lazily creates a single AudioContext only when enabled and an audible cue is
 * triggered (never at page load). Automatically mutes when disabled, when game
 * audio is muted, when the tab is hidden, or when `prefers-reduced-motion: reduce`
 * is active. All Web Audio calls are safely wrapped for headless/restricted browsers.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export interface UiSfxOptions {
  enabled?: boolean;
  muted?: boolean;
  volume?: number;
}

type AudioContextCtor = new () => AudioContext;

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: AudioContextCtor;
}

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as WindowWithWebkitAudio;
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

export class UiSfxEngine {
  private enabled: boolean;
  private muted: boolean;
  private volume: number;
  private reducedMotion = false;
  private destroyed = false;

  private audioCtx: AudioContext | null = null;
  private initFailed = false;
  private motionQuery: MediaQueryList | null = null;

  private readonly handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
  };

  public constructor(opts: UiSfxOptions = {}) {
    this.enabled = opts.enabled ?? false;
    this.muted = opts.muted ?? false;
    this.volume = clampUnit(opts.volume ?? 0.35);

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.motionQuery.matches;
      if (typeof this.motionQuery.addEventListener === 'function') {
        this.motionQuery.addEventListener('change', this.handleReducedMotionChange);
      }
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public setVolume(volume: number): void {
    this.volume = clampUnit(volume);
  }

  public playClick(): void {
    const ctx = this.acquireContext();
    if (!ctx) {
      return;
    }
    this.scheduleTone(ctx, {
      type: 'triangle',
      startFreq: 540,
      endFreq: 310,
      durationSec: 0.036,
      peakGain: 0.16,
      offsetSec: 0,
    });
  }

  public playToggle(on: boolean): void {
    const ctx = this.acquireContext();
    if (!ctx) {
      return;
    }
    this.scheduleTone(ctx, {
      type: 'triangle',
      startFreq: on ? 420 : 500,
      endFreq: on ? 660 : 330,
      durationSec: 0.06,
      peakGain: 0.17,
      offsetSec: 0,
    });
  }

  public playTab(): void {
    const ctx = this.acquireContext();
    if (!ctx) {
      return;
    }
    this.scheduleTone(ctx, {
      type: 'sine',
      startFreq: 370,
      endFreq: 480,
      durationSec: 0.045,
      peakGain: 0.13,
      offsetSec: 0,
    });
  }

  public playShutter(): void {
    const ctx = this.acquireContext();
    if (!ctx) {
      return;
    }
    this.scheduleTone(ctx, {
      type: 'square',
      startFreq: 980,
      endFreq: 210,
      durationSec: 0.028,
      peakGain: 0.12,
      offsetSec: 0,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      startFreq: 680,
      endFreq: 160,
      durationSec: 0.04,
      peakGain: 0.14,
      offsetSec: 0.032,
    });
  }

  public playSave(): void {
    const ctx = this.acquireContext();
    if (!ctx) {
      return;
    }
    // Warm heraldic D5 -> A5 fifth chime
    this.scheduleTone(ctx, {
      type: 'triangle',
      startFreq: 587.33,
      endFreq: 587.33,
      durationSec: 0.09,
      peakGain: 0.16,
      offsetSec: 0,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      startFreq: 880,
      endFreq: 880,
      durationSec: 0.15,
      peakGain: 0.18,
      offsetSec: 0.075,
    });
  }

  public playPbFanfare(): void {
    const ctx = this.acquireContext();
    if (!ctx) {
      return;
    }
    // Bright D-major heraldic arpeggio (D5 -> F#5 -> A5 -> D6)
    const notes: ReadonlyArray<[number, number, number]> = [
      [587.33, 0, 0.09],
      [739.99, 0.075, 0.09],
      [880.0, 0.15, 0.11],
      [1174.66, 0.23, 0.22],
    ];
    for (const [freq, offset, dur] of notes) {
      this.scheduleTone(ctx, {
        type: 'triangle',
        startFreq: freq,
        endFreq: freq,
        durationSec: dur,
        peakGain: 0.18,
        offsetSec: offset,
      });
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    if (this.motionQuery && typeof this.motionQuery.removeEventListener === 'function') {
      this.motionQuery.removeEventListener('change', this.handleReducedMotionChange);
    }
    this.motionQuery = null;
    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        // Ignore AudioContext close errors in restricted environments.
      }
      this.audioCtx = null;
    }
  }

  private canPlay(): boolean {
    if (this.destroyed || !this.enabled || this.muted || this.reducedMotion || this.volume <= 0) {
      return false;
    }
    if (typeof document !== 'undefined' && document.hidden) {
      return false;
    }
    return !this.initFailed;
  }

  private acquireContext(): AudioContext | null {
    if (!this.canPlay()) {
      return null;
    }
    if (!this.audioCtx) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) {
        this.initFailed = true;
        return null;
      }
      try {
        this.audioCtx = new Ctor();
      } catch {
        this.initFailed = true;
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      try {
        void this.audioCtx.resume();
      } catch {
        return null;
      }
    }
    return this.audioCtx;
  }

  private scheduleTone(
    ctx: AudioContext,
    spec: {
      readonly type: OscillatorType;
      readonly startFreq: number;
      readonly endFreq: number;
      readonly durationSec: number;
      readonly peakGain: number;
      readonly offsetSec: number;
    },
  ): void {
    try {
      const now = ctx.currentTime + spec.offsetSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = spec.type;
      osc.frequency.setValueAtTime(spec.startFreq, now);
      if (spec.endFreq !== spec.startFreq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, spec.endFreq),
          now + spec.durationSec,
        );
      }

      const scaledPeak = Math.max(0.001, spec.peakGain * this.volume);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(scaledPeak, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + spec.durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + spec.durationSec + 0.015);
    } catch {
      // Ignore scheduling errors in synthetic/restricted audio environments.
    }
  }
}
