/**
 * Unit tests for demand-driven HTML5 GamepadController runtime adapter.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it, vi } from 'vitest';
import type { GameAction } from '../../core/keyRemapper';
import {
  GamepadController,
  type GamepadLike,
  type GamepadTelemetryFrame,
} from '../gamepadController';

class FakeEventTarget {
  private readonly listeners = new Map<string, Set<EventListener>>();

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, payload: Record<string, unknown> = {}): void {
    const evt = { type, ...payload } as unknown as Event;
    for (const fn of this.listeners.get(type) ?? []) {
      fn(evt);
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function makePad(
  id: string,
  opts: {
    connected?: boolean;
    pressedButtons?: number[];
    analogValues?: Record<number, number>;
    axes?: number[];
  } = {},
): GamepadLike {
  const buttons = Array.from({ length: 16 }, (_, idx) => ({
    pressed: opts.pressedButtons?.includes(idx) ?? false,
    value: opts.analogValues?.[idx] ?? (opts.pressedButtons?.includes(idx) ? 1 : 0),
  }));
  return {
    id,
    connected: opts.connected ?? true,
    buttons,
    axes: opts.axes ?? [0, 0, 0, 0],
  };
}

function createHarness(initialPads: (GamepadLike | null)[] = []) {
  let pads = initialPads;
  let deadzone = 0.35;
  let blocked = false;
  let testerActive = false;
  let runtimeReady = true;
  let hidden = false;
  let nextRafId = 1;
  const rafQueue = new Map<number, () => void>();
  const eventTarget = new FakeEventTarget();

  const actions: Array<{ action: GameAction; pressed: boolean }> = [];
  const connections: Array<{ connected: boolean; padId: string | null; notifyToast: boolean }> = [];
  const telemetryFrames: Array<GamepadTelemetryFrame | null> = [];

  const controller = new GamepadController({
    getDeadzone: () => deadzone,
    isGameplayInputBlocked: () => blocked,
    isTesterActive: () => testerActive,
    isRuntimeReady: () => runtimeReady,
    onActionChange: (action, pressed) => {
      actions.push({ action, pressed });
    },
    onConnectionChange: (connected, padId, notifyToast) => {
      connections.push({ connected, padId, notifyToast });
    },
    onTelemetry: (frame) => {
      telemetryFrames.push(
        frame ? { buttons: [...frame.buttons], axes: [...frame.axes], deadzone: frame.deadzone } : null,
      );
    },
    getGamepads: () => pads,
    isDocumentHidden: () => hidden,
    requestFrame: (cb) => {
      const id = nextRafId;
      nextRafId += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      rafQueue.delete(id);
    },
    eventTarget: eventTarget as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
  });

  const stepFrame = (): boolean => {
    const first = rafQueue.entries().next();
    if (first.done) {
      return false;
    }
    const [id, cb] = first.value;
    rafQueue.delete(id);
    cb();
    return true;
  };

  return {
    controller,
    eventTarget,
    actions,
    connections,
    telemetryFrames,
    rafQueue,
    stepFrame,
    setPads: (next: (GamepadLike | null)[]) => {
      pads = next;
    },
    setDeadzone: (val: number) => {
      deadzone = val;
    },
    setBlocked: (val: boolean) => {
      blocked = val;
    },
    setTesterActive: (val: boolean) => {
      testerActive = val;
    },
    setRuntimeReady: (val: boolean) => {
      runtimeReady = val;
    },
    setHidden: (val: boolean) => {
      hidden = val;
    },
  };
}

describe('GamepadController', () => {
  it('stays completely idle (0 RAF scheduled) when no gamepad is connected', () => {
    const h = createHarness([]);
    h.controller.syncConnection(false);
    h.controller.startPolling();
    expect(h.controller.getConnectedGamepadId()).toBeNull();
    expect(h.rafQueue.size).toBe(0);
    expect(h.connections).toEqual([]);
  });

  it('connects via hot-plug event, schedules demand-driven RAF, and emits press/release deltas', () => {
    const pad = makePad('Xbox Wireless Controller', { pressedButtons: [0], axes: [0.85, 0] });
    const h = createHarness([pad]);

    h.eventTarget.dispatch('gamepadconnected', { gamepad: pad });
    expect(h.controller.getConnectedGamepadId()).toBe('Xbox Wireless Controller');
    expect(h.connections).toEqual([
      { connected: true, padId: 'Xbox Wireless Controller', notifyToast: true },
    ]);
    expect(h.rafQueue.size).toBe(1);

    // Frame 1: jump (button 0) + forwards (axisX 0.85 > 0.35) pressed
    expect(h.stepFrame()).toBe(true);
    expect(h.actions).toEqual([
      { action: 'forwards', pressed: true },
      { action: 'jump', pressed: true },
    ]);

    // Frame 2: release jump, press analog RT (button 7 value 0.75 > 0.5 -> projectile)
    h.setPads([makePad('Xbox Wireless Controller', { analogValues: { 7: 0.75 }, axes: [0.85, 0] })]);
    expect(h.stepFrame()).toBe(true);
    expect(h.actions.slice(2)).toEqual([
      { action: 'projectile', pressed: true },
      { action: 'jump', pressed: false },
    ]);
  });

  it('respects configurable deadzone dynamically across frames', () => {
    const h = createHarness([makePad('Pad', { axes: [0.25, 0] })]);
    h.controller.syncConnection(false);

    // Default deadzone 0.35 suppresses 0.25 deflection
    h.stepFrame();
    expect(h.actions).toEqual([]);

    // Lower deadzone to 0.15 -> 0.25 now triggers forwards
    h.setDeadzone(0.15);
    h.stepFrame();
    expect(h.actions).toEqual([{ action: 'forwards', pressed: true }]);
  });

  it('suppresses all Flash action emissions while Controls-tab tester mode is active and streams telemetry frames', () => {
    const h = createHarness([makePad('DualSense', { pressedButtons: [0, 1], axes: [0.9, -0.8] })]);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.actions).toEqual([
      { action: 'forwards', pressed: true },
      { action: 'jump', pressed: true },
      { action: 'slide', pressed: true },
    ]);

    // Switch into Controls-tab Gamepad Tester (even while Hub blocks normal gameplay)
    h.setBlocked(true);
    h.setTesterActive(true);
    h.actions.length = 0;

    h.stepFrame();
    // Held gameplay actions are immediately released and zero new presses occur
    expect(h.actions).toEqual([
      { action: 'forwards', pressed: false },
      { action: 'jump', pressed: false },
      { action: 'slide', pressed: false },
    ]);
    const lastFrame = h.telemetryFrames[h.telemetryFrames.length - 1];
    expect(lastFrame).not.toBeNull();
    expect(lastFrame?.buttons[0]).toBe(true);
    expect(lastFrame?.buttons[1]).toBe(true);
    expect(lastFrame?.axes).toEqual([0.9, -0.8]);
    expect(lastFrame?.deadzone).toBe(0.35);
    // Polling continues while tester is open
    expect(h.rafQueue.size).toBe(1);
  });

  it('pauses RAF polling and releases held actions when Hub blocks gameplay or document is hidden', () => {
    const h = createHarness([makePad('Pad', { pressedButtons: [0] })]);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.actions).toEqual([{ action: 'jump', pressed: true }]);

    h.setBlocked(true);
    h.stepFrame();
    expect(h.actions[1]).toEqual({ action: 'jump', pressed: false });
    expect(h.rafQueue.size).toBe(0); // Zero idle RAF burn while Hub is open

    // Resuming gameplay re-arms RAF cleanly
    h.setBlocked(false);
    h.controller.startPolling();
    expect(h.rafQueue.size).toBe(1);

    // Document hidden releases actions and stops RAF
    h.stepFrame();
    h.setHidden(true);
    h.stepFrame();
    expect(h.rafQueue.size).toBe(0);
    expect(h.actions[h.actions.length - 1]).toEqual({ action: 'jump', pressed: false });
  });

  it('releases actions safely if runtime is not mounted yet', () => {
    const h = createHarness([makePad('Pad', { pressedButtons: [0] })]);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.actions).toEqual([{ action: 'jump', pressed: true }]);

    h.setRuntimeReady(false);
    h.stepFrame();
    expect(h.actions[1]).toEqual({ action: 'jump', pressed: false });
    expect(h.rafQueue.size).toBe(1);
  });

  it('handles hot-unplug, mid-poll disconnect, and controller ID swap cleanly', () => {
    const h = createHarness([makePad('Pad A', { pressedButtons: [0] })]);
    h.controller.syncConnection(false);
    h.stepFrame();

    // Swap to Pad B mid-poll
    h.setPads([makePad('Pad B', { pressedButtons: [0] })]);
    h.stepFrame();
    expect(h.controller.getConnectedGamepadId()).toBe('Pad B');
    expect(h.connections[h.connections.length - 1]).toEqual({
      connected: true,
      padId: 'Pad B',
      notifyToast: true,
    });

    // Mid-poll disappearance releases held actions, clears telemetry, stops RAF, and notifies disconnect
    h.setPads([null]);
    h.stepFrame();
    expect(h.controller.getConnectedGamepadId()).toBeNull();
    expect(h.rafQueue.size).toBe(0);
    expect(h.actions[h.actions.length - 1]).toEqual({ action: 'jump', pressed: false });
    expect(h.connections[h.connections.length - 1]).toEqual({
      connected: false,
      padId: null,
      notifyToast: true,
    });

    // Disconnect event fires safely when another controller remains attached
    const padC = makePad('Pad C');
    h.setPads([padC]);
    h.eventTarget.dispatch('gamepaddisconnected');
    expect(h.controller.getConnectedGamepadId()).toBe('Pad C');
  });

  it('unsubscribes listeners, cancels RAF, releases held inputs, and ignores post-destroy calls', () => {
    const h = createHarness([makePad('Pad', { pressedButtons: [1] })]);
    expect(h.eventTarget.listenerCount('gamepadconnected')).toBe(1);
    expect(h.eventTarget.listenerCount('gamepaddisconnected')).toBe(1);

    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.rafQueue.size).toBe(1);

    h.controller.destroy();
    h.controller.destroy(); // Idempotent
    expect(h.eventTarget.listenerCount('gamepadconnected')).toBe(0);
    expect(h.eventTarget.listenerCount('gamepaddisconnected')).toBe(0);
    expect(h.rafQueue.size).toBe(0);
    expect(h.actions[h.actions.length - 1]).toEqual({ action: 'slide', pressed: false });

    // Post-destroy calls are safe no-ops
    h.controller.syncConnection(true);
    h.controller.startPolling();
    expect(h.rafQueue.size).toBe(0);
  });

  it('handles missing navigator.getGamepads and null eventTarget gracefully', () => {
    const onTelemetry = vi.fn();
    const ctrl = new GamepadController({
      getDeadzone: () => 0.35,
      isGameplayInputBlocked: () => false,
      isTesterActive: () => false,
      isRuntimeReady: () => true,
      onActionChange: vi.fn(),
      onConnectionChange: vi.fn(),
      onTelemetry,
      isDocumentHidden: () => false,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      eventTarget: null,
    });
    ctrl.syncConnection(false);
    expect(ctrl.getConnectedGamepadId()).toBeNull();
    ctrl.destroy();
    expect(onTelemetry).toHaveBeenCalledWith(null);
  });

  it('maps left-stick negative X, negative Y, and positive Y deflections against deadzone', () => {
    const h = createHarness([makePad('StickPad', { axes: [-0.8, -0.7] })]);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.actions).toEqual([
      { action: 'backwards', pressed: true },
      { action: 'jump', pressed: true },
    ]);

    h.actions.length = 0;
    h.setPads([makePad('StickPad', { axes: [0, 0.9] })]);
    h.stepFrame();
    expect(h.actions).toEqual([
      { action: 'dropDown', pressed: true },
      { action: 'backwards', pressed: false },
      { action: 'jump', pressed: false },
    ]);
  });

  it('maps D-pad directions, slide (B/X), projectile (Y/RB), Start (pause), and Select (confirm)', () => {
    const h = createHarness([
      makePad('DpadController', { pressedButtons: [2, 3, 8, 9, 12, 13, 14, 15] }),
    ]);
    h.controller.syncConnection(false);
    h.stepFrame();

    const pressed = new Set(h.actions.filter((a) => a.pressed).map((a) => a.action));
    expect(pressed).toEqual(
      new Set([
        'forwards',
        'backwards',
        'jump',
        'dropDown',
        'slide',
        'projectile',
        'pause',
        'confirm',
      ]),
    );
  });

  it('skips disconnected pad slots and binds to the first connected pad in navigator.getGamepads()', () => {
    const disconnected = makePad('Ghost Pad', { connected: false, pressedButtons: [0] });
    const active = makePad('Active Pad', { connected: true, pressedButtons: [1] });
    const h = createHarness([null, disconnected, active]);

    h.controller.syncConnection(false);
    expect(h.controller.getConnectedGamepadId()).toBe('Active Pad');
    h.stepFrame();
    expect(h.actions).toEqual([{ action: 'slide', pressed: true }]);
  });

  it('releases all currently held actions immediately when releaseAllActions() is invoked', () => {
    const h = createHarness([makePad('Pad', { pressedButtons: [0, 1, 5] })]);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.actions).toHaveLength(3);

    h.actions.length = 0;
    h.controller.releaseAllActions();
    expect(h.actions).toEqual([
      { action: 'jump', pressed: false },
      { action: 'slide', pressed: false },
      { action: 'projectile', pressed: false },
    ]);

    // Second call with nothing held is a clean no-op
    h.actions.length = 0;
    h.controller.releaseAllActions();
    expect(h.actions).toEqual([]);
  });

  it('cancels scheduled animation frame cleanly via stopPolling() without disconnecting pad', () => {
    const h = createHarness([makePad('Pad', { pressedButtons: [0] })]);
    h.controller.syncConnection(false);
    expect(h.rafQueue.size).toBe(1);

    h.controller.stopPolling();
    expect(h.rafQueue.size).toBe(0);
    expect(h.controller.getConnectedGamepadId()).toBe('Pad');

    // Calling startPolling() again resumes cleanly
    h.controller.startPolling();
    expect(h.rafQueue.size).toBe(1);
  });

  it('enforces strict > 0.5 threshold on analog trigger RT (button 7) for projectile actions', () => {
    const h = createHarness([makePad('TriggerPad', { analogValues: { 7: 0.5 } })]);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.actions).toEqual([]);

    h.setPads([makePad('TriggerPad', { analogValues: { 7: 0.51 } })]);
    h.stepFrame();
    expect(h.actions).toEqual([{ action: 'projectile', pressed: true }]);
  });

  it('clears tester telemetry to null on hot-unplug while Controls tester is active', () => {
    const h = createHarness([makePad('DualSense', { pressedButtons: [0] })]);
    h.setBlocked(true);
    h.setTesterActive(true);
    h.controller.syncConnection(false);
    h.stepFrame();
    expect(h.telemetryFrames[h.telemetryFrames.length - 1]).not.toBeNull();

    h.setPads([]);
    h.eventTarget.dispatch('gamepaddisconnected');
    expect(h.telemetryFrames[h.telemetryFrames.length - 1]).toBeNull();
    expect(h.controller.getConnectedGamepadId()).toBeNull();
  });
});
