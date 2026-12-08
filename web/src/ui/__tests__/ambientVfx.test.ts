/**
 * Mocked-DOM & Canvas 2D unit tests for `AmbientVfxLayer` (3-level intensity,
 * RS1/RS2 palettes, cached corner CanvasGradient reuse with zero per-frame
 * gradient allocation, and RAF pausing on off/paused/hidden/reduced-motion).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmbientVfxLayer } from '../ambientVfx';

interface MockGradient {
  addColorStop: ReturnType<typeof vi.fn>;
}

interface MockCtx2D {
  fillStyle: unknown;
  globalAlpha: number;
  globalCompositeOperation: string;
  setTransform: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  ellipse: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  createRadialGradient: ReturnType<typeof vi.fn>;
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
  public hidden = false;
  public removed = false;
  public readonly dataset: Record<string, string> = {};
  public readonly classList = new MockClassList();
  public readonly attributes = new Map<string, string>();
  public rect = { width: 1280, height: 800 };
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

function createMockCtx(): MockCtx2D {
  return {
    fillStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    createRadialGradient: vi.fn(
      (): MockGradient => ({
        addColorStop: vi.fn(),
      }),
    ),
  };
}

let mockCtx: MockCtx2D | null;
let createdCanvases: MockCanvas[];
let rafIdCounter: number;
let rafQueue: Map<number, FrameRequestCallback>;
let requestAnimationFrameSpy: ReturnType<typeof vi.fn>;
let cancelAnimationFrameSpy: ReturnType<typeof vi.fn>;
let resizeObserverCallbacks: Array<() => void>;
let resizeObserverDisconnects: ReturnType<typeof vi.fn>[];
let mqlMatches: boolean;
let mqlListeners: Set<(e: MediaQueryListEvent) => void>;
let docHidden: boolean;
let docListeners: Map<string, Set<() => void>>;
let winListeners: Map<string, Set<() => void>>;
let mockDpr: number;

function stepRaf(ts: number): void {
  const entries = [...rafQueue.entries()];
  rafQueue.clear();
  for (const [, cb] of entries) {
    cb(ts);
  }
}

function installEnv(opts?: {
  useResizeObserver?: boolean;
  reducedMotion?: boolean;
  dpr?: number;
  nullCtx?: boolean;
}) {
  mockCtx = opts?.nullCtx ? null : createMockCtx();
  createdCanvases = [];
  rafIdCounter = 0;
  rafQueue = new Map();
  resizeObserverCallbacks = [];
  resizeObserverDisconnects = [];
  mqlMatches = opts?.reducedMotion ?? false;
  mqlListeners = new Set();
  docHidden = false;
  docListeners = new Map();
  winListeners = new Map();
  mockDpr = opts?.dpr ?? 1;

  requestAnimationFrameSpy = vi.fn((cb: FrameRequestCallback) => {
    rafIdCounter += 1;
    rafQueue.set(rafIdCounter, cb);
    return rafIdCounter;
  });
  cancelAnimationFrameSpy = vi.fn((id: number) => {
    rafQueue.delete(id);
  });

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

  vi.stubGlobal('window', {
    get devicePixelRatio(): number {
      return mockDpr;
    },
    matchMedia: vi.fn(() => mql),
    requestAnimationFrame: requestAnimationFrameSpy,
    cancelAnimationFrame: cancelAnimationFrameSpy,
    addEventListener: vi.fn((evt: string, cb: () => void) => {
      let set = winListeners.get(evt);
      if (!set) {
        set = new Set();
        winListeners.set(evt, set);
      }
      set.add(cb);
    }),
    removeEventListener: vi.fn((evt: string, cb: () => void) => {
      winListeners.get(evt)?.delete(cb);
    }),
  });

  if (opts?.useResizeObserver !== false) {
    class FakeResizeObserver {
      public disconnect = vi.fn();
      public observe = vi.fn();
      public constructor(cb: () => void) {
        resizeObserverCallbacks.push(cb);
        resizeObserverDisconnects.push(this.disconnect);
      }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  } else {
    vi.stubGlobal('ResizeObserver', undefined);
  }
}

beforeEach(() => {
  installEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AmbientVfxLayer', () => {
  it('constructs aria-hidden canvas with default subtle RS2 theme and caps DPR at 2', () => {
    installEnv({ dpr: 3 });
    const layer = new AmbientVfxLayer();
    const canvas = createdCanvases[0];

    expect(layer.getElement()).toBe(canvas);
    expect(layer.getIntensity()).toBe('subtle');
    expect(layer.isEnabled()).toBe(true);
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(canvas.dataset.theme).toBe('rs2');
    expect(canvas.dataset.intensity).toBe('subtle');
    expect(canvas.width).toBe(2560); // 1280 * capped DPR 2
    expect(canvas.height).toBe(1600); // 800 * capped DPR 2
    expect(rafQueue.size).toBe(1);
    layer.destroy();
  });

  it('starts silent with zero RAF calls when initialized with intensity="off" or enabled=false', () => {
    const offLayer = new AmbientVfxLayer({ intensity: 'off', theme: 'rs1' });
    expect(offLayer.isEnabled()).toBe(false);
    expect(offLayer.getIntensity()).toBe('off');
    expect(createdCanvases[0].hidden).toBe(true);
    expect(createdCanvases[0].dataset.theme).toBe('rs1');
    expect(requestAnimationFrameSpy).not.toHaveBeenCalled();
    offLayer.destroy();

    const disabledLayer = new AmbientVfxLayer({ enabled: false });
    expect(disabledLayer.isEnabled()).toBe(false);
    expect(disabledLayer.getIntensity()).toBe('off');
    disabledLayer.destroy();
  });

  it('syncs 3-level intensity and legacy setEnabled() while clearing canvas on off', () => {
    const layer = new AmbientVfxLayer({ intensity: 'subtle' });
    const canvas = createdCanvases[0];

    layer.setIntensity('vivid');
    expect(layer.getIntensity()).toBe('vivid');
    expect(layer.isEnabled()).toBe(true);
    expect(canvas.dataset.intensity).toBe('vivid');

    // Legacy setEnabled(true) preserves current non-off intensity ('vivid')
    layer.setEnabled(true);
    expect(layer.getIntensity()).toBe('vivid');

    // Switching off clears canvas and stops RAF
    layer.setEnabled(false);
    expect(layer.getIntensity()).toBe('off');
    expect(layer.isEnabled()).toBe(false);
    expect(canvas.hidden).toBe(true);
    expect(mockCtx!.clearRect).toHaveBeenCalled();
    expect(rafQueue.size).toBe(0);

    // Re-enabling from off restores 'subtle' and restarts RAF
    layer.setEnabled(true);
    expect(layer.getIntensity()).toBe('subtle');
    expect(rafQueue.size).toBe(1);
    layer.destroy();
  });

  it('caches corner CanvasGradients on resize and allocates zero gradients per animation frame', () => {
    const layer = new AmbientVfxLayer({ intensity: 'subtle' });
    // Initial measureAndResize creates exactly 2 corner radial gradients (left + right)
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(2);

    // Render 5 animation frames -> ZERO additional createRadialGradient calls!
    for (let i = 1; i <= 5; i += 1) {
      stepRaf(i * 16.67);
    }
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(2);
    expect(mockCtx!.fillRect).toHaveBeenCalled();
    layer.destroy();
  });

  it('rebuilds cached corner gradients on theme switch and viewport resize (ResizeObserver & window fallback)', () => {
    const layer = new AmbientVfxLayer({ intensity: 'subtle' });
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(2);

    layer.setTheme('rs1');
    expect(createdCanvases[0].dataset.theme).toBe('rs1');
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(4);

    // Duplicate setTheme is a no-op
    layer.setTheme('rs1');
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(4);

    // ResizeObserver callback with changed dimensions rebuilds gradients
    createdCanvases[0].rect = { width: 1000, height: 600 };
    resizeObserverCallbacks[0]();
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(6);
    layer.destroy();

    // Window resize fallback when ResizeObserver is unavailable
    installEnv({ useResizeObserver: false });
    const fallbackLayer = new AmbientVfxLayer();
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(2);
    createdCanvases[0].rect = { width: 900, height: 600 };
    for (const cb of winListeners.get('resize') ?? []) {
      cb();
    }
    expect(mockCtx!.createRadialGradient).toHaveBeenCalledTimes(4);
    fallbackLayer.destroy();
  });

  it('skips corner gradients on tiny viewports (radius <= 40) and handles zero-sized canvases', () => {
    const layer = new AmbientVfxLayer();
    mockCtx!.createRadialGradient.mockClear();

    createdCanvases[0].rect = { width: 80, height: 80 }; // radius = 28.8 <= 40
    resizeObserverCallbacks[0]();
    expect(mockCtx!.createRadialGradient).not.toHaveBeenCalled();

    createdCanvases[0].rect = { width: 0, height: 0 };
    resizeObserverCallbacks[0]();
    expect(rafQueue.size).toBe(0);
    layer.destroy();
  });

  it('pauses RAF immediately on setPaused, document.hidden, and prefers-reduced-motion', () => {
    const layer = new AmbientVfxLayer();
    expect(rafQueue.size).toBe(1);

    layer.setPaused(true);
    expect(rafQueue.size).toBe(0);
    layer.setPaused(false);
    expect(rafQueue.size).toBe(1);

    // Hide tab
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

    // Enable prefers-reduced-motion dynamically
    mqlMatches = true;
    for (const cb of mqlListeners) {
      cb({ matches: true } as MediaQueryListEvent);
    }
    expect(rafQueue.size).toBe(0);
    expect(createdCanvases[0].hidden).toBe(true);
    layer.destroy();
  });

  it('steps particle physics, renders halo/core shapes, and respawns expired embers cleanly', () => {
    const layer = new AmbientVfxLayer({ intensity: 'vivid' });
    // Advance multiple frames with large timestamps to trigger particle aging & respawn
    for (let i = 1; i <= 12; i += 1) {
      stepRaf(i * 100);
    }
    expect(mockCtx!.beginPath).toHaveBeenCalled();
    expect(mockCtx!.fill).toHaveBeenCalled();
    expect(mockCtx!.globalCompositeOperation).toBe('source-over');
    expect(mockCtx!.globalAlpha).toBe(1);
    layer.destroy();
  });

  it('degrades safely when Canvas 2D context is unavailable', () => {
    installEnv({ nullCtx: true });
    const layer = new AmbientVfxLayer();
    expect(rafQueue.size).toBe(0);
    expect(() => layer.setIntensity('vivid')).not.toThrow();
    expect(() => layer.setTheme('rs1')).not.toThrow();
    expect(() => layer.destroy()).not.toThrow();
  });

  it('stops RAF, disconnects observers, detaches listeners, and removes canvas idempotently on destroy()', () => {
    const layer = new AmbientVfxLayer();
    const canvas = createdCanvases[0];

    layer.destroy();
    expect(cancelAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(resizeObserverDisconnects[0]).toHaveBeenCalledTimes(1);
    expect(canvas.removed).toBe(true);

    expect(() => layer.destroy()).not.toThrow();
    layer.setIntensity('vivid');
    layer.setTheme('rs1');
    layer.setPaused(false);
    expect(rafQueue.size).toBe(0);
  });
});
