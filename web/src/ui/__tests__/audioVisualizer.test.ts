/**
 * Mocked-DOM & Web Audio unit tests for `AudioVisualizer` (lazy single
 * AudioContext + AnalyserNode(fftSize=128) setup, cached linear bar gradient,
 * live spectrum + peak caps, offscreen/hidden/reduced-motion RAF pausing, and
 * fallback pulse resilience).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioVisualizer } from '../audioVisualizer';

interface MockLinearGradient {
  addColorStop: ReturnType<typeof vi.fn>;
}

interface MockCtx2D {
  fillStyle: unknown;
  setTransform: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  createLinearGradient: ReturnType<typeof vi.fn>;
}

class MockClassList {
  private readonly set = new Set<string>();
  public toggle(token: string, force?: boolean): boolean {
    const next = force ?? !this.set.has(token);
    if (next) {
      this.set.add(token);
    } else {
      this.set.delete(token);
    }
    return next;
  }
  public contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockCanvas {
  public className = '';
  public width = 0;
  public height = 0;
  public removed = false;
  public readonly dataset: Record<string, string> = {};
  public readonly classList = new MockClassList();
  public readonly attributes = new Map<string, string>();
  public rect = { width: 320, height: 64 };
  public ctx: MockCtx2D | null;

  public constructor(ctx: MockCtx2D | null) {
    this.ctx = ctx;
  }

  public setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  public getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  public getContext(): MockCtx2D | null {
    return this.ctx;
  }

  public getBoundingClientRect(): { width: number; height: number } {
    return this.rect;
  }

  public remove(): void {
    this.removed = true;
  }
}

interface MockAudioContextRecord {
  state: AudioContextState;
  analyser: {
    fftSize: number;
    frequencyBinCount: number;
    smoothingTimeConstant: number;
    minDecibels: number;
    maxDecibels: number;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    getByteFrequencyData: ReturnType<typeof vi.fn>;
  };
  sourceNode: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

let mockCtx: MockCtx2D | null;
let createdCanvases: MockCanvas[];
let audioInstances: MockAudioContextRecord[];
let rafIdCounter: number;
let rafQueue: Map<number, FrameRequestCallback>;
let requestAnimationFrameSpy: ReturnType<typeof vi.fn>;
let cancelAnimationFrameSpy: ReturnType<typeof vi.fn>;
let resizeCb: (() => void) | null;
let resizeDisconnect: ReturnType<typeof vi.fn>;
let intersectionCb: ((entries: Array<{ isIntersecting: boolean }>) => void) | null;
let intersectionDisconnect: ReturnType<typeof vi.fn>;
let docHidden: boolean;
let docListeners: Map<string, Set<() => void>>;
let mqlMatches: boolean;
let mqlListeners: Set<(e: MediaQueryListEvent) => void>;

function createMockCtx(): MockCtx2D {
  return {
    fillStyle: '',
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    createLinearGradient: vi.fn(
      (): MockLinearGradient => ({
        addColorStop: vi.fn(),
      }),
    ),
  };
}

function stepRaf(ts: number): void {
  const entries = [...rafQueue.entries()];
  rafQueue.clear();
  for (const [, cb] of entries) {
    cb(ts);
  }
}

function installEnv(opts?: {
  audioMode?: 'standard' | 'webkit' | 'missing' | 'throws';
  initialAudioState?: AudioContextState;
  spectrumValue?: number;
  reducedMotion?: boolean;
  nullCtx?: boolean;
  throwOnClose?: boolean;
}) {
  mockCtx = opts?.nullCtx ? null : createMockCtx();
  createdCanvases = [];
  audioInstances = [];
  rafIdCounter = 0;
  rafQueue = new Map();
  resizeCb = null;
  resizeDisconnect = vi.fn();
  intersectionCb = null;
  intersectionDisconnect = vi.fn();
  docHidden = false;
  docListeners = new Map();
  mqlMatches = opts?.reducedMotion ?? false;
  mqlListeners = new Set();

  requestAnimationFrameSpy = vi.fn((cb: FrameRequestCallback) => {
    rafIdCounter += 1;
    rafQueue.set(rafIdCounter, cb);
    return rafIdCounter;
  });
  cancelAnimationFrameSpy = vi.fn((id: number) => {
    rafQueue.delete(id);
  });

  const spectrumFill = opts?.spectrumValue ?? 180;

  class FakeAudioContext {
    public state: AudioContextState = opts?.initialAudioState ?? 'running';
    public destination = { id: 'dest' };
    public analyser = {
      fftSize: 0,
      frequencyBinCount: 64,
      smoothingTimeConstant: 0,
      minDecibels: 0,
      maxDecibels: 0,
      connect: vi.fn(),
      disconnect: vi.fn(),
      getByteFrequencyData: vi.fn((arr: Uint8Array) => {
        arr.fill(spectrumFill);
      }),
    };
    public sourceNode = {
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    public resume = vi.fn(() => {
      if (opts?.initialAudioState === 'suspended') {
        return Promise.resolve();
      }
      return Promise.resolve();
    });
    public close = vi.fn(() => {
      if (opts?.throwOnClose) {
        return Promise.reject(new Error('close error'));
      }
      return Promise.resolve();
    });

    public constructor() {
      if (opts?.audioMode === 'throws') {
        throw new Error('Web Audio blocked');
      }
      audioInstances.push(this as unknown as MockAudioContextRecord);
    }

    public createAnalyser() {
      return this.analyser;
    }

    public createMediaElementSource() {
      return this.sourceNode;
    }
  }

  const mql = {
    get matches(): boolean {
      return mqlMatches;
    },
    addEventListener: vi.fn((_evt: string, cb: (e: MediaQueryListEvent) => void) => {
      mqlListeners.add(cb);
    }),
    removeEventListener: vi.fn((_evt: string, cb: (e: MediaQueryListEvent) => void) => {
      mqlListeners.delete(cb);
    }),
  };

  const mockWin: Record<string, unknown> = {
    devicePixelRatio: 2,
    matchMedia: vi.fn(() => mql),
    requestAnimationFrame: requestAnimationFrameSpy,
    cancelAnimationFrame: cancelAnimationFrameSpy,
  };

  const mode = opts?.audioMode ?? 'standard';
  if (mode === 'standard' || mode === 'throws') {
    mockWin.AudioContext = FakeAudioContext;
  } else if (mode === 'webkit') {
    mockWin.webkitAudioContext = FakeAudioContext;
  }

  vi.stubGlobal('window', mockWin);
  vi.stubGlobal('document', {
    get hidden(): boolean {
      return docHidden;
    },
    createElement: vi.fn(() => {
      const c = new MockCanvas(mockCtx);
      createdCanvases.push(c);
      return c;
    }),
    addEventListener: vi.fn((evt: string, cb: () => void) => {
      let set = docListeners.get(evt);
      if (!set) {
        set = new Set();
        docListeners.set(evt, set);
      }
      set.add(cb);
    }),
    removeEventListener: vi.fn((evt: string, cb: () => void) => {
      docListeners.get(evt)?.delete(cb);
    }),
  });

  vi.stubGlobal(
    'ResizeObserver',
    class {
      public disconnect = resizeDisconnect;
      public observe = vi.fn();
      public constructor(cb: () => void) {
        resizeCb = cb;
      }
    },
  );

  vi.stubGlobal(
    'IntersectionObserver',
    class {
      public disconnect = intersectionDisconnect;
      public observe = vi.fn();
      public constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        intersectionCb = cb;
      }
    },
  );
}

const dummyAudio = {} as HTMLAudioElement;

beforeEach(() => {
  installEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AudioVisualizer', () => {
  it('constructs aria-hidden canvas lazily with zero AudioContext allocation until playback starts', () => {
    const viz = new AudioVisualizer(dummyAudio, { barCount: 200 }); // clamped to 48
    const canvas = createdCanvases[0];

    expect(viz.getElement()).toBe(canvas);
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(canvas.dataset.theme).toBe('rs2');
    expect(audioInstances).toHaveLength(0);
    expect(requestAnimationFrameSpy).not.toHaveBeenCalled();
    // Static resting frame rendered once on initial resize
    expect(mockCtx!.fillRect).toHaveBeenCalled();
    viz.destroy();
  });

  it('lazily wires a single AudioContext -> MediaElementSource -> AnalyserNode(fftSize=128) and resumes suspended context', () => {
    installEnv({ initialAudioState: 'suspended' });
    const viz = new AudioVisualizer(dummyAudio);

    viz.setActive(true);
    viz.setActive(true); // second call reuses single audio graph

    expect(audioInstances).toHaveLength(1);
    const ctx = audioInstances[0];
    expect(ctx.analyser.fftSize).toBe(128);
    expect(ctx.sourceNode.connect).toHaveBeenCalledWith(ctx.analyser);
    expect(ctx.analyser.connect).toHaveBeenCalledTimes(1);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(rafQueue.size).toBe(1);
    viz.destroy();
  });

  it('caches linear bar gradient across frames and rebuilds only on resize or theme switch', () => {
    const viz = new AudioVisualizer(dummyAudio);
    expect(mockCtx!.createLinearGradient).toHaveBeenCalledTimes(1);

    viz.setActive(true);
    for (let i = 1; i <= 5; i += 1) {
      stepRaf(i * 16.67);
    }
    // Zero per-frame gradient allocations!
    expect(mockCtx!.createLinearGradient).toHaveBeenCalledTimes(1);

    viz.setTheme('rs1');
    expect(createdCanvases[0].dataset.theme).toBe('rs1');
    expect(mockCtx!.createLinearGradient).toHaveBeenCalledTimes(2);

    // Resize triggers rebuild
    createdCanvases[0].rect = { width: 400, height: 80 };
    resizeCb?.();
    expect(mockCtx!.createLinearGradient).toHaveBeenCalledTimes(3);
    viz.destroy();
  });

  it('renders live frequency bars and gravity-falling peak caps from AnalyserNode data', () => {
    const viz = new AudioVisualizer(dummyAudio, { barCount: 16 });
    viz.setActive(true);

    // High signal frame followed by drop to zero so peak caps fall under gravity
    stepRaf(16);
    audioInstances[0].analyser.getByteFrequencyData.mockImplementation((arr: Uint8Array) => {
      arr.fill(0);
    });
    stepRaf(50);
    stepRaf(84);

    expect(audioInstances[0].analyser.getByteFrequencyData).toHaveBeenCalledTimes(3);
    expect(mockCtx!.fillRect.mock.calls.length).toBeGreaterThan(30);
    viz.destroy();
  });

  it('falls back cleanly to procedural wave pulse when AudioContext is missing or throws', () => {
    installEnv({ audioMode: 'missing' });
    const missingViz = new AudioVisualizer(dummyAudio);
    missingViz.setActive(true);
    expect(audioInstances).toHaveLength(0);
    expect(() => stepRaf(16)).not.toThrow();
    expect(mockCtx!.fillRect).toHaveBeenCalled();
    missingViz.destroy();

    installEnv({ audioMode: 'throws' });
    const throwingViz = new AudioVisualizer(dummyAudio);
    throwingViz.setActive(true);
    expect(audioInstances).toHaveLength(0);
    expect(() => stepRaf(32)).not.toThrow();
    throwingViz.destroy();
  });

  it('pauses RAF on setActive(false), document.hidden, offscreen IntersectionObserver, and reduced-motion', () => {
    const viz = new AudioVisualizer(dummyAudio);
    viz.setActive(true);
    expect(rafQueue.size).toBe(1);

    // Offscreen intersection pauses RAF
    intersectionCb?.([{ isIntersecting: false }]);
    expect(rafQueue.size).toBe(0);
    intersectionCb?.([{ isIntersecting: true }]);
    expect(rafQueue.size).toBe(1);

    // Hidden document pauses RAF
    docHidden = true;
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb();
    }
    expect(rafQueue.size).toBe(0);
    docHidden = false;
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb();
    }
    expect(rafQueue.size).toBe(1);

    // Reduced-motion switches to static arch and stops RAF
    mqlMatches = true;
    for (const cb of mqlListeners) {
      cb({ matches: true } as MediaQueryListEvent);
    }
    expect(rafQueue.size).toBe(0);

    // Deactivating resets smoothing/peaks and stops animation
    viz.setActive(false);
    expect(createdCanvases[0].classList.contains('is-active')).toBe(false);
    viz.destroy();
  });

  it('supports webkitAudioContext fallback cleanly', () => {
    installEnv({ audioMode: 'webkit' });
    const viz = new AudioVisualizer(dummyAudio);
    viz.setActive(true);
    expect(audioInstances).toHaveLength(1);
    viz.destroy();
  });

  it('degrades safely when Canvas 2D context is null or canvas has zero size', () => {
    installEnv({ nullCtx: true });
    const nullViz = new AudioVisualizer(dummyAudio);
    nullViz.setActive(true);
    expect(rafQueue.size).toBe(0);
    expect(() => nullViz.destroy()).not.toThrow();

    installEnv();
    const zeroViz = new AudioVisualizer(dummyAudio);
    createdCanvases[0].rect = { width: 0, height: 0 };
    resizeCb?.();
    zeroViz.setActive(true);
    expect(rafQueue.size).toBe(0);
    zeroViz.destroy();
  });

  it('disconnects observers, Web Audio nodes, closes AudioContext, and removes canvas idempotently on destroy()', () => {
    installEnv({ throwOnClose: true });
    const viz = new AudioVisualizer(dummyAudio);
    const canvas = createdCanvases[0];
    viz.setActive(true);
    const ctx = audioInstances[0];

    expect(() => viz.destroy()).not.toThrow();
    expect(cancelAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(resizeDisconnect).toHaveBeenCalledTimes(1);
    expect(intersectionDisconnect).toHaveBeenCalledTimes(1);
    expect(ctx.sourceNode.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.analyser.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(canvas.removed).toBe(true);

    // Idempotent second destroy & post-destroy guards
    viz.destroy();
    viz.setActive(true);
    viz.setTheme('rs1');
    expect(rafQueue.size).toBe(0);
  });
});
