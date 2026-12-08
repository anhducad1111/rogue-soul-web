/**
 * Mocked-DOM unit tests for demand-driven `PerfOverlay` (zero idle RAF burn,
 * visibilitychange pausing, 30-sample Float64Array ring buffer, FPS/avg/max
 * telemetry, and declarative SVG sparkline rendering).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerfOverlay } from '../perfOverlay';

type EventHandler = () => void;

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

class MockNode {
  public readonly tagName: string;
  public className = '';
  public textContent: string | null = '';
  public hidden = false;
  public removed = false;
  public readonly children: MockNode[] = [];
  public readonly dataset: Record<string, string> = {};
  public readonly classList = new MockClassList();
  public readonly attributes = new Map<string, string>();

  public constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  public setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  public getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  public append(...nodes: MockNode[]): void {
    for (const node of nodes) {
      this.children.push(node);
    }
  }

  public remove(): void {
    this.removed = true;
  }

  public findByTestId(testId: string): MockNode | null {
    if (this.dataset.testid === testId) {
      return this;
    }
    for (const child of this.children) {
      const hit = child.findByTestId(testId);
      if (hit) {
        return hit;
      }
    }
    return null;
  }
}

let mockDoc: {
  hidden: boolean;
  listeners: Map<string, Set<EventHandler>>;
  createElement: (tag: string) => MockNode;
  createElementNS: (_ns: string, tag: string) => MockNode;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  emitVisibilityChange: (hidden: boolean) => void;
};

let rafIdCounter: number;
let rafCallbacks: Map<number, FrameRequestCallback>;
let requestAnimationFrameSpy: ReturnType<typeof vi.fn>;
let cancelAnimationFrameSpy: ReturnType<typeof vi.fn>;

function stepFrame(timestamp: number): void {
  const entries = [...rafCallbacks.entries()];
  rafCallbacks.clear();
  for (const [, cb] of entries) {
    cb(timestamp);
  }
}

beforeEach(() => {
  rafIdCounter = 0;
  rafCallbacks = new Map();

  const listeners = new Map<string, Set<EventHandler>>();
  mockDoc = {
    hidden: false,
    listeners,
    createElement: (tag: string) => new MockNode(tag),
    createElementNS: (_ns: string, tag: string) => new MockNode(tag),
    addEventListener: vi.fn((event: string, cb: EventHandler) => {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      bucket.add(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: EventHandler) => {
      listeners.get(event)?.delete(cb);
    }),
    emitVisibilityChange(hidden: boolean) {
      mockDoc.hidden = hidden;
      for (const cb of [...(listeners.get('visibilitychange') ?? [])]) {
        cb();
      }
    },
  };

  requestAnimationFrameSpy = vi.fn((cb: FrameRequestCallback) => {
    rafIdCounter += 1;
    rafCallbacks.set(rafIdCounter, cb);
    return rafIdCounter;
  });
  cancelAnimationFrameSpy = vi.fn((id: number) => {
    rafCallbacks.delete(id);
  });

  vi.stubGlobal('document', mockDoc);
  vi.stubGlobal('window', {
    requestAnimationFrame: requestAnimationFrameSpy,
    cancelAnimationFrame: cancelAnimationFrameSpy,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PerfOverlay', () => {
  it('boots hidden with zero RAF calls and builds declarative SVG sparkline with 60 FPS guide', () => {
    const overlay = new PerfOverlay();
    const root = overlay.getElement() as unknown as MockNode;
    const svg = root.findByTestId('perf-sparkline')!;

    expect(overlay.isVisible()).toBe(false);
    expect(root.hidden).toBe(true);
    expect(requestAnimationFrameSpy).not.toHaveBeenCalled();
    expect(svg.getAttribute('viewBox')).toBe('0 0 96 24');
    expect(svg.getAttribute('role')).toBe('img');
    // Children: 60 FPS reference <line>, fill <path>, and stroke <polyline>
    expect(svg.children.map((c) => c.tagName)).toEqual(['LINE', 'PATH', 'POLYLINE']);
    overlay.destroy();
  });

  it('starts demand-driven RAF strictly when visible and cancels it immediately on hide', () => {
    const onVisibilityChange = vi.fn();
    const overlay = new PerfOverlay({ onVisibilityChange });

    expect(overlay.toggleVisible()).toBe(true);
    expect(onVisibilityChange).toHaveBeenCalledWith(true);
    expect(requestAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    expect(overlay.toggleVisible()).toBe(false);
    expect(onVisibilityChange).toHaveBeenCalledWith(false);
    expect(cancelAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);
    overlay.destroy();
  });

  it('pauses RAF when document becomes hidden and resumes cleanly when visible again', () => {
    const overlay = new PerfOverlay({ visible: true });
    expect(rafCallbacks.size).toBe(1);

    mockDoc.emitVisibilityChange(true);
    expect(cancelAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    mockDoc.emitVisibilityChange(false);
    expect(rafCallbacks.size).toBe(1);

    // Stepping first post-resume frame resets baseline instead of recording a huge pause spike
    stepFrame(10_000);
    stepFrame(10_016.67);
    stepFrame(10_033.34);
    const root = overlay.getElement() as unknown as MockNode;
    expect(root.findByTestId('perf-fps')?.textContent).toBe('60 FPS');
    overlay.destroy();
  });

  it('computes 60 FPS readout, applies is-good tone, and populates SVG polyline and area path', () => {
    const overlay = new PerfOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockNode;
    const svg = root.findByTestId('perf-sparkline')!;
    const areaEl = svg.children[1];
    const lineEl = svg.children[2];

    stepFrame(1000);
    stepFrame(1016.67);
    stepFrame(1033.34);

    expect(root.findByTestId('perf-fps')?.textContent).toBe('60 FPS');
    expect(root.findByTestId('perf-fps')?.className).toBe('perf-fps is-good');
    expect(root.findByTestId('perf-avg-ms')?.textContent).toBe('16.7ms');
    expect(root.findByTestId('perf-max-ms')?.textContent).toBe('max 16.7ms');
    expect(lineEl.getAttribute('stroke')).toBe('#4ade80');
    expect(lineEl.getAttribute('points')?.split(' ')).toHaveLength(2);
    expect(areaEl.getAttribute('d')).toMatch(/^M .+ Z$/);
    overlay.destroy();
  });

  it('switches readout tones and stroke colors cleanly for warning (28-49 FPS) and critical (<28 FPS) frames', () => {
    const overlay = new PerfOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockNode;
    const lineEl = root.findByTestId('perf-sparkline')!.children[2];

    // 33.3ms frames (~30 FPS -> is-warn, #fde047)
    stepFrame(1000);
    stepFrame(1033.33);
    stepFrame(1066.66);
    expect(root.findByTestId('perf-fps')?.textContent).toBe('30 FPS');
    expect(root.findByTestId('perf-fps')?.className).toBe('perf-fps is-warn');
    expect(lineEl.getAttribute('stroke')).toBe('#fde047');

    // Reset and simulate severe 50ms frames (20 FPS -> is-bad, #f87171)
    overlay.setVisible(false);
    overlay.setVisible(true);
    stepFrame(2000);
    stepFrame(2050);
    stepFrame(2100);
    expect(root.findByTestId('perf-fps')?.textContent).toBe('20 FPS');
    expect(root.findByTestId('perf-fps')?.className).toBe('perf-fps is-bad');
    expect(lineEl.getAttribute('stroke')).toBe('#f87171');
    overlay.destroy();
  });

  it('ignores non-positive or >=1000ms stall deltas without polluting frame statistics', () => {
    const overlay = new PerfOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockNode;

    stepFrame(1000);
    stepFrame(1000); // dt = 0 -> ignored
    stepFrame(2500); // dt = 1500 -> ignored
    expect(root.findByTestId('perf-fps')?.textContent).toBe('-- FPS');

    stepFrame(2516.67);
    stepFrame(2533.34);
    expect(root.findByTestId('perf-fps')?.textContent).toBe('60 FPS');
    overlay.destroy();
  });

  it('wraps around the 30-sample ring buffer and caps SVG polyline at 30 points', () => {
    const overlay = new PerfOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockNode;
    const lineEl = root.findByTestId('perf-sparkline')!.children[2];

    let ts = 1000;
    for (let i = 0; i < 40; i += 1) {
      stepFrame(ts);
      ts += 20; // 50 FPS across 800ms -> crosses READOUT_INTERVAL_MS multiple times
    }

    expect(root.findByTestId('perf-fps')?.textContent).toBe('50 FPS');
    expect(lineEl.getAttribute('points')?.split(' ')).toHaveLength(30);
    overlay.destroy();
  });

  it('resets displayed stats and SVG paths when re-opened after being hidden', () => {
    const overlay = new PerfOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockNode;
    const svg = root.findByTestId('perf-sparkline')!;

    stepFrame(1000);
    stepFrame(1020);
    stepFrame(1040);
    expect(root.findByTestId('perf-fps')?.textContent).toBe('50 FPS');

    overlay.setVisible(false);
    overlay.setVisible(true);
    expect(root.findByTestId('perf-fps')?.textContent).toBe('-- FPS');
    expect(root.findByTestId('perf-avg-ms')?.textContent).toBe('--.-ms');
    expect(root.findByTestId('perf-max-ms')?.textContent).toBe('max --.-ms');
    expect(svg.children[1].getAttribute('d')).toBe('');
    expect(svg.children[2].getAttribute('points')).toBe('');
    overlay.destroy();
  });

  it('cancels RAF, detaches visibilitychange listener, removes root, and stays idempotent on destroy()', () => {
    const overlay = new PerfOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockNode;

    overlay.destroy();
    expect(cancelAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(mockDoc.removeEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(root.removed).toBe(true);

    // Second destroy and post-destroy toggles are safe no-ops
    expect(() => overlay.destroy()).not.toThrow();
    overlay.setVisible(false);
    overlay.setVisible(true);
    expect(rafCallbacks.size).toBe(0);
  });
});
