/**
 * Mocked Web Audio unit tests for procedural UI Micro-SFX engine (`uiSfx.ts`).
 *
 * Verifies lazy single-AudioContext allocation, silence guards (disabled, muted,
 * zero volume, hidden tab, prefers-reduced-motion, destroyed), volume clamping,
 * all 6 procedural audio cues, webkitAudioContext fallback, suspended-state resume,
 * and resilience against thrown Web Audio errors.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiSfxEngine } from '../../ui/uiSfx';

interface MockAudioParam {
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

interface MockOscillatorNode {
  type: OscillatorType;
  frequency: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockGainNode {
  gain: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
}

interface MockAudioContextInstance {
  state: AudioContextState;
  currentTime: number;
  destination: { readonly id: string };
  oscillators: MockOscillatorNode[];
  gains: MockGainNode[];
  createOscillator: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

interface MockMediaQueryList {
  matches: boolean;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  emitChange: (matches: boolean) => void;
}

function createAudioParam(): MockAudioParam {
  return {
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

function createMockAudioContextHarness(options?: {
  initialState?: AudioContextState;
  throwOnConstruct?: boolean;
  throwOnResume?: boolean;
  throwOnCreateOscillator?: boolean;
  throwOnClose?: boolean;
}) {
  const instances: MockAudioContextInstance[] = [];

  class FakeAudioContext {
    public state: AudioContextState = options?.initialState ?? 'running';
    public currentTime = 1.5;
    public destination = { id: 'mock-destination' };
    public oscillators: MockOscillatorNode[] = [];
    public gains: MockGainNode[] = [];

    public createOscillator = vi.fn(() => {
      if (options?.throwOnCreateOscillator) {
        throw new Error('oscillator creation failed');
      }
      const osc: MockOscillatorNode = {
        type: 'sine',
        frequency: createAudioParam(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      this.oscillators.push(osc);
      return osc;
    });

    public createGain = vi.fn(() => {
      const gain: MockGainNode = {
        gain: createAudioParam(),
        connect: vi.fn(),
      };
      this.gains.push(gain);
      return gain;
    });

    public resume = vi.fn(() => {
      if (options?.throwOnResume) {
        throw new Error('resume blocked');
      }
      this.state = 'running';
      return Promise.resolve();
    });

    public close = vi.fn(() => {
      if (options?.throwOnClose) {
        throw new Error('close failed');
      }
      this.state = 'closed';
      return Promise.resolve();
    });

    public constructor() {
      if (options?.throwOnConstruct) {
        throw new Error('AudioContext blocked');
      }
      instances.push(this as unknown as MockAudioContextInstance);
    }
  }

  return { FakeAudioContext, instances };
}

function createMockMatchMedia(initialMatches = false): MockMediaQueryList {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const mql: MockMediaQueryList = {
    matches: initialMatches,
    addEventListener: vi.fn((event: string, cb: (e: MediaQueryListEvent) => void) => {
      if (event === 'change') {
        listeners.add(cb);
      }
    }),
    removeEventListener: vi.fn((event: string, cb: (e: MediaQueryListEvent) => void) => {
      if (event === 'change') {
        listeners.delete(cb);
      }
    }),
    emitChange(matches: boolean) {
      mql.matches = matches;
      for (const cb of listeners) {
        cb({ matches } as MediaQueryListEvent);
      }
    },
  };
  return mql;
}

function installMockBrowserEnv(opts?: {
  audioContextCtor?: unknown;
  webkitAudioContextCtor?: unknown;
  reducedMotion?: boolean;
  hidden?: boolean;
}) {
  const mql = createMockMatchMedia(opts?.reducedMotion ?? false);
  const mockWindow: Record<string, unknown> = {
    matchMedia: vi.fn(() => mql),
  };
  if (opts?.audioContextCtor !== undefined) {
    mockWindow.AudioContext = opts.audioContextCtor;
  }
  if (opts?.webkitAudioContextCtor !== undefined) {
    mockWindow.webkitAudioContext = opts.webkitAudioContextCtor;
  }

  const mockDocument = {
    hidden: opts?.hidden ?? false,
  };

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', mockDocument);

  return { mockWindow, mockDocument, mql };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('UiSfxEngine', () => {
  it('stays lazy on construction and while disabled, allocating a single AudioContext once enabled', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine();
    expect(sfx.isEnabled()).toBe(false);
    expect(instances).toHaveLength(0);

    sfx.playClick();
    sfx.playToggle(true);
    sfx.playTab();
    expect(instances).toHaveLength(0);

    sfx.setEnabled(true);
    expect(sfx.isEnabled()).toBe(true);

    sfx.playClick();
    sfx.playTab();
    expect(instances).toHaveLength(1);
    expect(instances[0].oscillators).toHaveLength(2);
    sfx.destroy();
  });

  it('synthesizes playClick as a descending triangle tap wired to destination', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true, volume: 0.5 });
    sfx.playClick();

    const ctx = instances[0];
    expect(ctx.oscillators).toHaveLength(1);
    expect(ctx.oscillators[0].type).toBe('triangle');
    expect(ctx.oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(540, 1.5);
    expect(ctx.oscillators[0].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      310,
      1.5 + 0.036,
    );
    expect(ctx.oscillators[0].connect).toHaveBeenCalledWith(ctx.gains[0]);
    expect(ctx.gains[0].connect).toHaveBeenCalledWith(ctx.destination);
    expect(ctx.oscillators[0].start).toHaveBeenCalledWith(1.5);
    expect(ctx.oscillators[0].stop).toHaveBeenCalledWith(1.5 + 0.036 + 0.015);
    sfx.destroy();
  });

  it('synthesizes playToggle ascending when enabled and descending when disabled', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playToggle(true);
    sfx.playToggle(false);

    const ctx = instances[0];
    expect(ctx.oscillators).toHaveLength(2);
    expect(ctx.oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(420, 1.5);
    expect(ctx.oscillators[0].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      660,
      1.5 + 0.06,
    );
    expect(ctx.oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(500, 1.5);
    expect(ctx.oscillators[1].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      330,
      1.5 + 0.06,
    );
    sfx.destroy();
  });

  it('synthesizes playTab as a gentle ascending sine sweep', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playTab();

    const osc = instances[0].oscillators[0];
    expect(osc.type).toBe('sine');
    expect(osc.frequency.setValueAtTime).toHaveBeenCalledWith(370, 1.5);
    expect(osc.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(480, 1.5 + 0.045);
    sfx.destroy();
  });

  it('synthesizes playShutter as a dual-transient mechanical click', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playShutter();

    const ctx = instances[0];
    expect(ctx.oscillators).toHaveLength(2);
    expect(ctx.oscillators[0].type).toBe('square');
    expect(ctx.oscillators[1].type).toBe('triangle');
    expect(ctx.oscillators[1].start).toHaveBeenCalledWith(1.5 + 0.032);
    sfx.destroy();
  });

  it('synthesizes playSave as a flat two-tone D5->A5 fifth chime', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playSave();

    const ctx = instances[0];
    expect(ctx.oscillators).toHaveLength(2);
    expect(ctx.oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(587.33, 1.5);
    expect(ctx.oscillators[0].frequency.exponentialRampToValueAtTime).not.toHaveBeenCalled();
    expect(ctx.oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(880, 1.5 + 0.075);
    sfx.destroy();
  });

  it('synthesizes playPbFanfare as a 4-note D-major heraldic arpeggio', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playPbFanfare();

    const ctx = instances[0];
    expect(ctx.oscillators).toHaveLength(4);
    expect(ctx.oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(587.33, 1.5);
    expect(ctx.oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(739.99, 1.5 + 0.075);
    expect(ctx.oscillators[2].frequency.setValueAtTime).toHaveBeenCalledWith(880, 1.5 + 0.15);
    expect(ctx.oscillators[3].frequency.setValueAtTime).toHaveBeenCalledWith(1174.66, 1.5 + 0.23);
    sfx.destroy();
  });

  it('clamps volume safely and suppresses playback when muted or volume is zero/non-finite', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true, muted: true, volume: 0.5 });
    sfx.playClick();
    expect(instances).toHaveLength(0);

    sfx.setMuted(false);
    sfx.setVolume(-2);
    sfx.playClick();
    expect(instances).toHaveLength(0);

    sfx.setVolume(Number.NaN);
    sfx.playClick();
    expect(instances).toHaveLength(0);

    sfx.setVolume(5);
    sfx.playClick();
    expect(instances).toHaveLength(1);
    expect(instances[0].gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.16,
      1.5 + 0.006,
    );
    sfx.destroy();
  });

  it('suppresses all cues while document.hidden is true', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    const { mockDocument } = installMockBrowserEnv({
      audioContextCtor: FakeAudioContext,
      hidden: true,
    });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playSave();
    expect(instances).toHaveLength(0);

    mockDocument.hidden = false;
    sfx.playSave();
    expect(instances).toHaveLength(1);
    sfx.destroy();
  });

  it('suppresses all cues under prefers-reduced-motion and responds to live media query updates', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness();
    const { mql } = installMockBrowserEnv({
      audioContextCtor: FakeAudioContext,
      reducedMotion: true,
    });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playShutter();
    expect(instances).toHaveLength(0);

    mql.emitChange(false);
    sfx.playSave();
    expect(instances).toHaveLength(1);
    expect(instances[0].oscillators).toHaveLength(2);

    mql.emitChange(true);
    sfx.playPbFanfare();
    expect(instances[0].oscillators).toHaveLength(2);
    sfx.destroy();
  });

  it('falls back to webkitAudioContext and resumes suspended contexts before scheduling', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness({
      initialState: 'suspended',
    });
    installMockBrowserEnv({ webkitAudioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playClick();

    expect(instances).toHaveLength(1);
    expect(instances[0].resume).toHaveBeenCalledTimes(1);
    expect(instances[0].oscillators).toHaveLength(1);
    sfx.destroy();
  });

  it('latches gracefully when AudioContext is unavailable or its constructor throws', () => {
    installMockBrowserEnv({});
    const noAudio = new UiSfxEngine({ enabled: true });
    expect(() => noAudio.playClick()).not.toThrow();
    expect(() => noAudio.playPbFanfare()).not.toThrow();
    noAudio.destroy();

    const throwingCtor = createMockAudioContextHarness({ throwOnConstruct: true });
    installMockBrowserEnv({ audioContextCtor: throwingCtor.FakeAudioContext });
    const blocked = new UiSfxEngine({ enabled: true });
    expect(() => blocked.playClick()).not.toThrow();
    expect(() => blocked.playToggle(true)).not.toThrow();
    expect(throwingCtor.instances).toHaveLength(0);
    blocked.destroy();
  });

  it('swallows suspended resume() and oscillator scheduling errors cleanly', () => {
    const throwingResume = createMockAudioContextHarness({
      initialState: 'suspended',
      throwOnResume: true,
    });
    installMockBrowserEnv({ audioContextCtor: throwingResume.FakeAudioContext });
    const resumeBlocked = new UiSfxEngine({ enabled: true });
    expect(() => resumeBlocked.playTab()).not.toThrow();
    expect(throwingResume.instances[0].oscillators).toHaveLength(0);
    resumeBlocked.destroy();

    const throwingOsc = createMockAudioContextHarness({ throwOnCreateOscillator: true });
    installMockBrowserEnv({ audioContextCtor: throwingOsc.FakeAudioContext });
    const oscBlocked = new UiSfxEngine({ enabled: true });
    expect(() => oscBlocked.playShutter()).not.toThrow();
    oscBlocked.destroy();
  });

  it('detaches listeners, closes AudioContext idempotently on destroy(), and handles headless Node', () => {
    const { FakeAudioContext, instances } = createMockAudioContextHarness({
      throwOnClose: true,
    });
    const { mql } = installMockBrowserEnv({ audioContextCtor: FakeAudioContext });

    const sfx = new UiSfxEngine({ enabled: true });
    sfx.playClick();
    expect(instances).toHaveLength(1);

    expect(() => sfx.destroy()).not.toThrow();
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1);
    expect(instances[0].close).toHaveBeenCalledTimes(1);

    // Second destroy is a no-op and subsequent cues stay silent
    sfx.destroy();
    expect(instances[0].close).toHaveBeenCalledTimes(1);
    sfx.playSave();
    expect(instances[0].oscillators).toHaveLength(1);

    // Headless Node (no window/document)
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('document', undefined);
    const headless = new UiSfxEngine({ enabled: true });
    expect(() => headless.playClick()).not.toThrow();
    expect(() => headless.destroy()).not.toThrow();
  });
});
