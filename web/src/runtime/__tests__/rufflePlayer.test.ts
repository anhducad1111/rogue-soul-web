/**
 * Unit tests for RogueSoulRuntime (Ruffle WASM adapter, ExternalInterface trainer
 * gating, subpath publicPath resolution, audio persistence, focus & snapshot recovery).
 *
 * Uses lightweight mocked browser globals with complete cleanup so tests execute
 * fast in Node Vitest without external DOM dependencies.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RUNTIME_VOLUME,
  isSyntheticKeyEvent,
  RogueSoulRuntime,
  RUNTIME_AUDIO_STORAGE_KEY,
  SYNTHETIC_KEY_MARKER,
  type RuffleConfig,
  type RufflePlayerElement,
  type RufflePlayerV1Api,
} from '../rufflePlayer';

class MockHTMLElement {
  public style: Record<string, string> = {};
  public tabIndex = -1;
  public isConnected = true;
  public children: MockHTMLElement[] = [];
  public shadowRoot: { querySelector: (sel: string) => unknown } | null = null;
  public focusCalls = 0;
  public removed = false;
  public dispatchedEvents: Event[] = [];
  public requestFullscreen?: () => Promise<void>;

  public appendChild(child: MockHTMLElement): MockHTMLElement {
    child.isConnected = true;
    this.children.push(child);
    return child;
  }

  public remove(): void {
    this.removed = true;
    this.isConnected = false;
  }

  public removeAttribute(_name: string): void {
    // No-op in mock
  }

  public querySelector(_sel: string): unknown {
    return null;
  }

  public focus(_opts?: FocusOptions): void {
    this.focusCalls += 1;
  }

  public dispatchEvent(evt: Event): boolean {
    this.dispatchedEvents.push(evt);
    return true;
  }
}

class MockCanvasElement extends MockHTMLElement {
  public width = 1066;
  public height = 600;
  public toBlobResult: Blob | null = new Blob(['png-bytes'], { type: 'image/png' });
  public throwOnToBlob = false;

  public toBlob(cb: (blob: Blob | null) => void, _type?: string): void {
    if (this.throwOnToBlob) {
      throw new Error('WebGL readback tainted');
    }
    cb(this.toBlobResult);
  }
}

class MockKeyboardEvent {
  public readonly type: string;
  public readonly key: string;
  public readonly code: string;
  public keyCode: number;
  public which: number;

  public constructor(type: string, init: KeyboardEventInit = {}) {
    this.type = type;
    this.key = init.key ?? '';
    this.code = init.code ?? '';
    this.keyCode = init.keyCode ?? 0;
    this.which = init.which ?? 0;
  }
}

class MockPlayerElement extends MockHTMLElement {
  public volume = DEFAULT_RUNTIME_VOLUME;
  public config?: RuffleConfig;
  public isFullscreen = false;
  public v1Fullscreen = false;
  public rsTrainer?: (...args: unknown[]) => unknown;
  public v1Api: RufflePlayerV1Api;
  public loadMock = vi.fn<(opts: unknown) => Promise<void>>(async () => undefined);
  public callExtMock = vi.fn<(name: string, ...args: unknown[]) => unknown>();
  public enterFullscreen = vi.fn();
  public exitFullscreen = vi.fn();

  public constructor(canvas: MockCanvasElement | null = new MockCanvasElement()) {
    super();
    if (canvas) {
      this.shadowRoot = {
        querySelector: (sel: string) => (sel === 'canvas' ? canvas : null),
      };
    }
    const self = this;
    this.v1Api = {
      load: (opts) => this.loadMock(opts),
      reload: async () => undefined,
      callExternalInterface: (name, ...args) => this.callExtMock(name, ...args),
      volume: DEFAULT_RUNTIME_VOLUME,
      get isFullscreen() {
        return self.v1Fullscreen;
      },
      requestFullscreen: vi.fn(),
      enterFullscreen: vi.fn(),
      exitFullscreen: vi.fn(),
    };
  }

  public ruffle(_version?: number): RufflePlayerV1Api {
    return this.v1Api;
  }
}

class MemoryStorage {
  private readonly store = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  public setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  public clear(): void {
    this.store.clear();
  }
}

interface SavedGlobals {
  window: PropertyDescriptor | undefined;
  document: PropertyDescriptor | undefined;
  HTMLElement: PropertyDescriptor | undefined;
  HTMLCanvasElement: PropertyDescriptor | undefined;
  KeyboardEvent: PropertyDescriptor | undefined;
}

describe('RogueSoulRuntime', () => {
  let saved: SavedGlobals;
  let storage: MemoryStorage;
  let rafQueue: Map<number, () => void>;
  let nextRafId: number;
  let createdPlayers: MockPlayerElement[];
  let mockDoc: {
    hidden: boolean;
    activeElement: unknown;
    fullscreenElement: unknown;
    exitFullscreen: ReturnType<typeof vi.fn>;
  };
  let mockWin: {
    RufflePlayer?: { config?: RuffleConfig; newest?: () => { createPlayer: () => RufflePlayerElement } };
    localStorage: MemoryStorage;
    location: { protocol: string; href: string };
    requestAnimationFrame: (cb: () => void) => number;
    cancelAnimationFrame: (id: number) => void;
    dispatchEvent: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    saved = {
      window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
      document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
      HTMLElement: Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement'),
      HTMLCanvasElement: Object.getOwnPropertyDescriptor(globalThis, 'HTMLCanvasElement'),
      KeyboardEvent: Object.getOwnPropertyDescriptor(globalThis, 'KeyboardEvent'),
    };

    storage = new MemoryStorage();
    rafQueue = new Map();
    nextRafId = 1;
    createdPlayers = [];

    mockDoc = {
      hidden: false,
      activeElement: null,
      fullscreenElement: null,
      exitFullscreen: vi.fn(async () => {
        mockDoc.fullscreenElement = null;
      }),
    };

    mockWin = {
      localStorage: storage,
      location: {
        protocol: 'http:',
        href: 'http://127.0.0.1:4173/',
      },
      requestAnimationFrame: (cb: () => void) => {
        const id = nextRafId;
        nextRafId += 1;
        rafQueue.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id: number) => {
        rafQueue.delete(id);
      },
      dispatchEvent: vi.fn(() => true),
      RufflePlayer: {
        newest: () => ({
          createPlayer: () => {
            const p = new MockPlayerElement();
            createdPlayers.push(p);
            return p as unknown as RufflePlayerElement;
          },
        }),
      },
    };

    Object.defineProperty(globalThis, 'window', { value: mockWin, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: mockDoc, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'HTMLElement', { value: MockHTMLElement, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'HTMLCanvasElement', { value: MockCanvasElement, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'KeyboardEvent', { value: MockKeyboardEvent, configurable: true, writable: true });
  });

  afterEach(() => {
    const restore = (key: keyof SavedGlobals, desc: PropertyDescriptor | undefined) => {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    };
    restore('window', saved.window);
    restore('document', saved.document);
    restore('HTMLElement', saved.HTMLElement);
    restore('HTMLCanvasElement', saved.HTMLCanvasElement);
    restore('KeyboardEvent', saved.KeyboardEvent);
  });

  it('resolves relative publicPath against subpath HTTP(S) URLs and keeps file:// relative', () => {
    mockWin.location = {
      protocol: 'https:',
      href: 'https://anhducad1111.github.io/rogue-soul-web/index.html',
    };
    const container = new MockHTMLElement() as unknown as HTMLElement;
    new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    expect(mockWin.RufflePlayer?.config?.publicPath).toBe(
      'https://anhducad1111.github.io/rogue-soul-web/ruffle/',
    );

    mockWin.RufflePlayer = { config: { publicPath: './ruffle/' } };
    mockWin.location = { protocol: 'file:', href: 'file:///C:/app/index.html' };
    new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    expect(mockWin.RufflePlayer?.config?.publicPath).toBe('./ruffle/');
  });

  it('mounts cleanly, fires onReady/onVolumeChange, switches SWFs, and errors cleanly when RufflePlayer is missing', async () => {
    const onReady = vi.fn();
    const onError = vi.fn();
    const onVolumeChange = vi.fn();
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf', {
      onReady,
      onError,
      onVolumeChange,
    });

    await runtime.mount();
    expect(runtime.isMounted()).toBe(true);
    expect(runtime.getSwfUrl()).toBe('./game/rogue-soul-2-game.swf');
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onVolumeChange).toHaveBeenCalledWith(DEFAULT_RUNTIME_VOLUME, false);

    // Switch to RS1 -> unmounts RS2 player and mounts fresh RS1 player
    await runtime.switchSwf('./game/rogue-soul-1-game.swf');
    expect(createdPlayers[0].removed).toBe(true);
    expect(createdPlayers[1].loadMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: './game/rogue-soul-1-game.swf' }),
    );
    expect(runtime.getSwfUrl()).toBe('./game/rogue-soul-1-game.swf');

    // Missing window.RufflePlayer rejects & reports onError
    mockWin.RufflePlayer = undefined;
    await expect(runtime.mount()).rejects.toThrow(/Ruffle runtime is not available/);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('gates ExternalInterface calls via hasTrainerBridge() for zero boot warnings and supports fallback invocation', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await runtime.mount();
    const player = createdPlayers[0];

    // Before AS3 registers window/element callback `rsTrainer`, bridge is NOT ready and callExternalInterface is NEVER invoked
    expect(runtime.hasTrainerBridge()).toBe(false);
    expect(runtime.isTrainerReady()).toBe(false);
    expect(runtime.callTrainer('getState')).toBeNull();
    expect(player.callExtMock).not.toHaveBeenCalled();

    // Register AS3 bridge callback -> V1 API succeeds
    player.rsTrainer = vi.fn(() => '{"godMode":true}');
    player.callExtMock.mockReturnValue('{"godMode":false}');
    expect(runtime.hasTrainerBridge()).toBe(true);
    expect(runtime.isTrainerReady()).toBe(true);
    expect(runtime.callTrainer('setGodMode', true)).toBe('{"godMode":false}');
    expect(player.callExtMock).toHaveBeenCalledWith('rsTrainer', 'setGodMode', true);

    // If V1 API throws, falls through cleanly to direct element rsTrainer callback
    player.callExtMock.mockImplementation(() => {
      throw new Error('v1 fail');
    });
    expect(runtime.callTrainer('getState')).toBe('{"godMode":true}');
    expect(player.rsTrainer).toHaveBeenCalledWith('getState');
  });

  it('persists volume & mute state across reloads while toggleMute(false) stays transient for OST ducking', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const rt1 = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await rt1.mount();

    rt1.setVolume(0.45);
    expect(rt1.getVolume()).toBe(0.45);
    expect(rt1.isMuted()).toBe(false);

    // Non-persisted mute (OST ducking) mutes runtime without overwriting persisted unmuted state
    expect(rt1.toggleMute(false)).toBe(true);
    expect(rt1.getVolume()).toBe(0);
    expect(createdPlayers[0].v1Api.volume).toBe(0);

    // Reloading runtime restores persisted 0.45 unmuted volume
    const rt2 = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    expect(rt2.getVolume()).toBe(0.45);
    expect(rt2.isMuted()).toBe(false);

    // Persisted mute survives reload & unmuting restores preMuteVolume
    expect(rt2.toggleMute(true)).toBe(true);
    const rt3 = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    expect(rt3.isMuted()).toBe(true);
    expect(rt3.getVolume()).toBe(0);
    expect(rt3.toggleMute(true)).toBe(false);
    expect(rt3.getVolume()).toBe(0.45);

    // Setting volume to 0 mutes; setting non-finite resets to DEFAULT_RUNTIME_VOLUME
    rt3.setVolume(0);
    expect(rt3.isMuted()).toBe(true);
    rt3.setVolume(Number.NaN);
    expect(rt3.getVolume()).toBe(DEFAULT_RUNTIME_VOLUME);

    // Corrupt persisted audio JSON does not throw
    storage.setItem(RUNTIME_AUDIO_STORAGE_KEY, '{bad');
    const rt4 = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    expect(rt4.getVolume()).toBe(DEFAULT_RUNTIME_VOLUME);
  });

  it('suppresses stale errors from superseded mount calls when switching games rapidly', async () => {
    const onError = vi.fn();
    const onReady = vi.fn();
    let rejectFirst!: (err: Error) => void;
    let callCount = 0;

    mockWin.RufflePlayer = {
      newest: () => ({
        createPlayer: () => {
          callCount += 1;
          const p = new MockPlayerElement();
          if (callCount === 1) {
            p.loadMock.mockImplementation(
              () =>
                new Promise<void>((_resolve, reject) => {
                  rejectFirst = reject;
                }),
            );
          }
          createdPlayers.push(p);
          return p as unknown as RufflePlayerElement;
        },
      }),
    };

    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf', {
      onReady,
      onError,
    });

    const p1 = runtime.mount();
    const p2 = runtime.switchSwf('./game/rogue-soul-1-game.swf');
    await p2;

    // Rejecting superseded first load must NOT fire onError or unmount active player
    rejectFirst(new Error('Aborted old SWF'));
    await p1;

    expect(onError).not.toHaveBeenCalled();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(runtime.isMounted()).toBe(true);
  });

  it('recovers shadow-canvas focus via single RAF, cancels on destroy, and marks synthetic keys', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await runtime.mount();
    const player = createdPlayers[0];
    const shadowCanvas = player.shadowRoot?.querySelector('canvas') as MockCanvasElement;

    // Mount called focus() once synchronously and queued 1 follow-up RAF since activeElement !== player
    expect(player.focusCalls).toBe(1);
    expect(shadowCanvas.focusCalls).toBe(1);
    expect(rafQueue.size).toBe(1);

    // Run RAF follow-up -> focuses both player and shadow canvas again
    const [, rafCb] = rafQueue.entries().next().value!;
    rafQueue.clear();
    rafCb();
    expect(player.focusCalls).toBe(2);
    expect(shadowCanvas.focusCalls).toBe(2);

    // Dispatch synthetic key -> targets shadow canvas & sets non-enumerable __rs2Synthetic marker
    runtime.dispatchSyntheticKey('keydown', 38, 'ArrowUp', 'ArrowUp');
    expect(shadowCanvas.dispatchedEvents).toHaveLength(1);
    const evt = shadowCanvas.dispatchedEvents[0];
    expect(isSyntheticKeyEvent(evt)).toBe(true);
    expect(Object.keys(evt)).not.toContain(SYNTHETIC_KEY_MARKER);

    // Focus while hidden is a safe no-op; destroy cancels any queued focus RAF
    runtime.focus();
    expect(rafQueue.size).toBe(1);
    runtime.destroy();
    expect(rafQueue.size).toBe(0);
    mockDoc.hidden = true;
    runtime.focus();
    expect(rafQueue.size).toBe(0);
  });

  it('captures PNG snapshot inside RAF and returns null safely when unmounted, hidden, zero-size, or tainted', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');

    // Unmounted -> null
    expect(await runtime.captureSnapshotPng()).toBeNull();

    await runtime.mount();
    const player = createdPlayers[0];
    const shadowCanvas = player.shadowRoot?.querySelector('canvas') as MockCanvasElement;
    rafQueue.clear();

    // Valid canvas capture resolves Blob inside RAF
    const snapPromise = runtime.captureSnapshotPng();
    expect(rafQueue.size).toBe(1);
    const [, rafCb] = rafQueue.entries().next().value!;
    rafQueue.clear();
    rafCb();
    const blob = await snapPromise;
    expect(blob).toBeInstanceOf(Blob);

    // Tainted toBlob exception resolves null safely
    shadowCanvas.throwOnToBlob = true;
    const taintedPromise = runtime.captureSnapshotPng();
    const [, rafCb2] = rafQueue.entries().next().value!;
    rafQueue.clear();
    rafCb2();
    expect(await taintedPromise).toBeNull();

    // Zero-dimension canvas resolves null safely
    shadowCanvas.throwOnToBlob = false;
    shadowCanvas.width = 0;
    const zeroPromise = runtime.captureSnapshotPng();
    const [, rafCb3] = rafQueue.entries().next().value!;
    rafQueue.clear();
    rafCb3();
    expect(await zeroPromise).toBeNull();

    // Hidden document resolves null immediately without queuing RAF
    mockDoc.hidden = true;
    expect(await runtime.captureSnapshotPng()).toBeNull();
    expect(rafQueue.size).toBe(0);
  });

  it('updates quality (deferred vs autoReload) and handles fullscreen toggle paths cleanly', async () => {
    const container = new MockHTMLElement();
    container.requestFullscreen = vi.fn(async () => {
      mockDoc.fullscreenElement = container;
    });
    const runtime = new RogueSoulRuntime(
      container as unknown as HTMLElement,
      './game/rogue-soul-2-game.swf',
    );
    await runtime.mount();

    expect(runtime.setQuality('best', false)).toBe(false);
    expect(runtime.getQuality()).toBe('best');
    expect(runtime.setQuality('low', true)).toBe(true);
    expect(runtime.getQuality()).toBe('low');

    await runtime.toggleFullscreen();
    expect(container.requestFullscreen).toHaveBeenCalledTimes(1);
    await runtime.toggleFullscreen();
    expect(mockDoc.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('falls back to legacy player.load() when ruffle(1) API is absent and errors when neither exists', async () => {
    const legacyLoad = vi.fn(async () => undefined);
    mockWin.RufflePlayer = {
      newest: () => ({
        createPlayer: () => {
          const p = new MockHTMLElement() as unknown as RufflePlayerElement;
          p.load = legacyLoad;
          return p;
        },
      }),
    };

    const container = new MockHTMLElement() as unknown as HTMLElement;
    const rt = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await rt.mount();
    expect(legacyLoad).toHaveBeenCalledWith(
      expect.objectContaining({ url: './game/rogue-soul-2-game.swf' }),
    );

    // Player exposing neither ruffle() nor load() rejects and triggers onError
    const onError = vi.fn();
    mockWin.RufflePlayer = {
      newest: () => ({
        createPlayer: () => new MockHTMLElement() as unknown as RufflePlayerElement,
      }),
    };
    const rtBroken = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf', { onError });
    await expect(rtBroken.mount()).rejects.toThrow(/does not expose a load\(\) method/);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(rtBroken.isMounted()).toBe(false);
  });

  it('unmounts previous player and mounts a fresh instance on reload()', async () => {
    const onReady = vi.fn();
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf', { onReady });

    await runtime.mount();
    expect(createdPlayers).toHaveLength(1);
    const firstPlayer = createdPlayers[0];

    await runtime.reload();
    expect(firstPlayer.removed).toBe(true);
    expect(createdPlayers).toHaveLength(2);
    expect(runtime.getPlayerElement()).toBe(createdPlayers[1]);
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('dispatches synthetic keys to player element when shadowRoot is absent and to window when unmounted', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');

    // Unmounted -> dispatches onto window
    runtime.dispatchSyntheticKey('keydown', 90, 'KeyZ', 'z');
    expect(mockWin.dispatchEvent).toHaveBeenCalledTimes(1);
    const winEvt = mockWin.dispatchEvent.mock.calls[0][0] as Event;
    expect(isSyntheticKeyEvent(winEvt)).toBe(true);

    // Mounted player with null shadowRoot -> dispatches onto player element
    mockWin.RufflePlayer = {
      newest: () => ({
        createPlayer: () => {
          const p = new MockPlayerElement(null);
          createdPlayers.push(p);
          return p as unknown as RufflePlayerElement;
        },
      }),
    };
    await runtime.mount();
    const player = createdPlayers[0];
    runtime.dispatchSyntheticKey('keyup', 88, 'KeyX', 'x');
    expect(player.dispatchedEvents).toHaveLength(1);
    expect(isSyntheticKeyEvent(player.dispatchedEvents[0])).toBe(true);
  });

  it('falls back to Ruffle V1 requestFullscreen and exits via api.exitFullscreen when DOM fullscreen rejects', async () => {
    const container = new MockHTMLElement();
    container.requestFullscreen = vi.fn(async () => {
      throw new Error('DOM fullscreen blocked');
    });
    const runtime = new RogueSoulRuntime(
      container as unknown as HTMLElement,
      './game/rogue-soul-2-game.swf',
    );
    await runtime.mount();
    const player = createdPlayers[0];

    // DOM requestFullscreen fails -> falls through to Ruffle V1 api.requestFullscreen()
    await runtime.toggleFullscreen();
    expect(player.v1Api.requestFullscreen).toHaveBeenCalledTimes(1);

    // When Ruffle reports api.isFullscreen = true, toggleFullscreen invokes api.exitFullscreen()
    player.v1Fullscreen = true;
    await runtime.toggleFullscreen();
    expect(player.v1Api.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('returns null safely from callTrainer when direct rsTrainer throws or returns non-string', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await runtime.mount();
    const player = createdPlayers[0];

    player.callExtMock.mockImplementation(() => {
      throw new Error('v1 unavailable');
    });
    player.rsTrainer = vi.fn(() => 42);
    expect(runtime.callTrainer('getState')).toBeNull();

    player.rsTrainer = vi.fn(() => {
      throw new Error('flash exception');
    });
    expect(runtime.callTrainer('getState')).toBeNull();
    expect(runtime.isTrainerReady()).toBe(false);
  });

  it('defers setQuality(autoReload=true) safely when unmounted and reports false from hasTrainerBridge once detached', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');

    // Before mount, setQuality(..., true) does not trigger reload and returns false
    expect(runtime.setQuality('medium', true)).toBe(false);
    expect(runtime.getQuality()).toBe('medium');
    expect(runtime.hasTrainerBridge()).toBe(false);

    await runtime.mount();
    const player = createdPlayers[0];
    player.rsTrainer = vi.fn(() => '{}');
    expect(runtime.hasTrainerBridge()).toBe(true);

    // Detach player -> bridge immediately reports false
    player.isConnected = false;
    expect(runtime.hasTrainerBridge()).toBe(false);
  });

  it('falls back to player.enterFullscreen and player.exitFullscreen when Ruffle V1 fullscreen methods are absent', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await runtime.mount();
    const player = createdPlayers[0];

    player.v1Api.requestFullscreen = undefined;
    player.v1Api.enterFullscreen = undefined;
    player.v1Api.exitFullscreen = undefined;

    await runtime.toggleFullscreen();
    expect(player.enterFullscreen).toHaveBeenCalledTimes(1);

    player.isFullscreen = true;
    await runtime.toggleFullscreen();
    expect(player.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('resolves cleanly and restores focus when document.exitFullscreen() rejects', async () => {
    const container = new MockHTMLElement() as unknown as HTMLElement;
    const runtime = new RogueSoulRuntime(container, './game/rogue-soul-2-game.swf');
    await runtime.mount();
    const player = createdPlayers[0];
    const focusBefore = player.focusCalls;

    mockDoc.fullscreenElement = container;
    mockDoc.exitFullscreen = vi.fn(async () => {
      throw new Error('Fullscreen transition cancelled');
    });

    await expect(runtime.toggleFullscreen()).resolves.toBeUndefined();
    expect(mockDoc.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(player.focusCalls).toBeGreaterThan(focusBefore);
  });
});
