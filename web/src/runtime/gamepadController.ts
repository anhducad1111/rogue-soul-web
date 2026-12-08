/**
 * Demand-driven HTML5 Gamepad lifecycle and RAF polling controller for
 * Rogue Soul 1 and Rogue Soul 2 Web Edition.
 *
 * Isolates controller hot-plug detection, preallocated button sampling,
 * deadzone state diffing, Controls-tab live telemetry mode (zero Flash key
 * emission), and safe teardown from the application composition root.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import {
  ALL_GAME_ACTIONS,
  createEmptyGamepadState,
  pollGamepadDelta,
  type GameAction,
  type GamepadActionState,
  type GamepadSnapshot,
} from '../core/keyRemapper';

export interface GamepadTelemetryFrame {
  readonly buttons: readonly boolean[];
  readonly axes: readonly number[];
  readonly deadzone: number;
}

export interface GamepadLike {
  readonly id: string;
  readonly connected: boolean;
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly axes: readonly number[];
}

export interface GamepadControllerDeps {
  getDeadzone: () => number;
  isGameplayInputBlocked: () => boolean;
  isTesterActive: () => boolean;
  isRuntimeReady: () => boolean;
  onActionChange: (action: GameAction, pressed: boolean) => void;
  onConnectionChange: (connected: boolean, padId: string | null, notifyToast: boolean) => void;
  onTelemetry: (frame: GamepadTelemetryFrame | null) => void;
  getGamepads?: () => readonly (GamepadLike | null)[];
  isDocumentHidden?: () => boolean;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
  eventTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
}

function defaultGetGamepads(): readonly (GamepadLike | null)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  const raw = navigator.getGamepads();
  const list: (GamepadLike | null)[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    list.push(raw[i]);
  }
  return list;
}

function defaultIsDocumentHidden(): boolean {
  return typeof document !== 'undefined' ? document.hidden : false;
}

function defaultRequestFrame(cb: () => void): number {
  return window.requestAnimationFrame(cb);
}

function defaultCancelFrame(id: number): void {
  window.cancelAnimationFrame(id);
}

export class GamepadController {
  private readonly deps: GamepadControllerDeps;
  private readonly getGamepads: () => readonly (GamepadLike | null)[];
  private readonly isDocumentHidden: () => boolean;
  private readonly requestFrame: (cb: () => void) => number;
  private readonly cancelFrame: (id: number) => void;
  private readonly eventTarget: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;

  private readonly buttonsBuffer: boolean[] = [];
  private actionState: GamepadActionState = createEmptyGamepadState();
  private connectedGamepadId: string | null = null;
  private rafId: number | null = null;
  private destroyed = false;

  public constructor(deps: GamepadControllerDeps) {
    this.deps = deps;
    this.getGamepads = deps.getGamepads ?? defaultGetGamepads;
    this.isDocumentHidden = deps.isDocumentHidden ?? defaultIsDocumentHidden;
    this.requestFrame = deps.requestFrame ?? defaultRequestFrame;
    this.cancelFrame = deps.cancelFrame ?? defaultCancelFrame;
    this.eventTarget =
      deps.eventTarget !== undefined
        ? deps.eventTarget
        : typeof window !== 'undefined'
          ? window
          : null;

    if (this.eventTarget) {
      this.eventTarget.addEventListener('gamepadconnected', this.handleGamepadConnected);
      this.eventTarget.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    }
  }

  public getConnectedGamepadId(): string | null {
    return this.connectedGamepadId;
  }

  public syncConnection(notifyToast = false): void {
    if (this.destroyed) {
      return;
    }
    this.syncWithGamepad(this.getFirstConnectedGamepad(), notifyToast);
  }

  public startPolling(): void {
    if (
      this.destroyed ||
      this.rafId !== null ||
      this.isDocumentHidden() ||
      this.connectedGamepadId === null
    ) {
      return;
    }
    const testerActive = this.deps.isTesterActive();
    if (!testerActive && this.deps.isGameplayInputBlocked()) {
      return;
    }
    this.rafId = this.requestFrame(this.pollFrame);
  }

  public stopPolling(): void {
    if (this.rafId !== null) {
      this.cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  public releaseAllActions(): void {
    for (const action of ALL_GAME_ACTIONS) {
      if (this.actionState[action]) {
        this.deps.onActionChange(action, false);
      }
    }
    this.actionState = createEmptyGamepadState();
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stopPolling();
    this.releaseAllActions();
    this.deps.onTelemetry(null);
    if (this.eventTarget) {
      this.eventTarget.removeEventListener('gamepadconnected', this.handleGamepadConnected);
      this.eventTarget.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    }
  }

  private getFirstConnectedGamepad(): GamepadLike | null {
    const pads = this.getGamepads();
    for (let i = 0; i < pads.length; i += 1) {
      const pad = pads[i];
      if (pad !== null && pad.connected) {
        return pad;
      }
    }
    return null;
  }

  private syncWithGamepad(pad: GamepadLike | null, notifyToast: boolean): void {
    const nextId = pad ? pad.id : null;
    const changed = nextId !== this.connectedGamepadId;

    if (changed) {
      const wasConnected = this.connectedGamepadId !== null;
      this.connectedGamepadId = nextId;
      const isConnected = pad !== null;

      if (!isConnected) {
        this.releaseAllActions();
        this.deps.onTelemetry(null);
        this.stopPolling();
      }

      this.deps.onConnectionChange(isConnected, nextId, notifyToast && (isConnected || wasConnected));
    }

    if (pad !== null) {
      this.startPolling();
    }
  }

  private readonly handleGamepadConnected = (event: Event): void => {
    const pad = (event as { gamepad?: GamepadLike | null }).gamepad ?? this.getFirstConnectedGamepad();
    this.syncWithGamepad(pad ?? null, true);
  };

  private readonly handleGamepadDisconnected = (): void => {
    this.syncWithGamepad(this.getFirstConnectedGamepad(), true);
  };

  private readonly pollFrame = (): void => {
    this.rafId = null;

    if (this.destroyed || this.isDocumentHidden()) {
      this.releaseAllActions();
      this.deps.onTelemetry(null);
      return;
    }

    const pad = this.getFirstConnectedGamepad();
    if (pad === null) {
      this.syncWithGamepad(null, true);
      return;
    }

    if (pad.id !== this.connectedGamepadId) {
      this.syncWithGamepad(pad, true);
    }

    const buttonCount = pad.buttons.length;
    this.buttonsBuffer.length = buttonCount;
    for (let i = 0; i < buttonCount; i += 1) {
      const button = pad.buttons[i];
      this.buttonsBuffer[i] = button.pressed || button.value > 0.5;
    }

    const deadzone = this.deps.getDeadzone();
    if (this.deps.isTesterActive()) {
      this.releaseAllActions();
      this.deps.onTelemetry({
        buttons: this.buttonsBuffer,
        axes: pad.axes,
        deadzone,
      });
      this.startPolling();
      return;
    }

    if (this.deps.isGameplayInputBlocked()) {
      this.releaseAllActions();
      this.deps.onTelemetry(null);
      return;
    }

    if (this.deps.isRuntimeReady()) {
      const snapshot: GamepadSnapshot = {
        buttons: this.buttonsBuffer,
        axes: pad.axes,
      };
      const delta = pollGamepadDelta(this.actionState, snapshot, deadzone);
      this.actionState = delta.next;

      for (const action of delta.pressed) {
        this.deps.onActionChange(action, true);
      }
      for (const action of delta.released) {
        this.deps.onActionChange(action, false);
      }
    } else {
      this.releaseAllActions();
    }

    this.startPolling();
  };
}
