/**
 * Keyboard remapper and HTML5 Gamepad state-diff mapper for Rogue Soul 2.
 * Pure domain logic with zero direct DOM or Ruffle player coupling.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type GameAction =
  | 'forwards'
  | 'backwards'
  | 'jump'
  | 'dropDown'
  | 'slide'
  | 'projectile'
  | 'pause'
  | 'confirm';

export type ControlPresetName = 'arrows' | 'wasd';

export interface RemappedKeyTarget {
  action: GameAction;
  flashKeyCode: number;
  flashCode: string;
  flashKey: string;
  isRemapped: boolean;
}

export interface GamepadSnapshot {
  buttons: readonly boolean[];
  axes: readonly number[];
}

export type GamepadActionState = Readonly<Record<GameAction, boolean>>;

export interface GamepadPollDelta {
  next: GamepadActionState;
  pressed: GameAction[];
  released: GameAction[];
}

interface FlashKeyDescriptor {
  flashKeyCode: number;
  flashCode: string;
  flashKey: string;
}

export const WEB_KEYBINDS_STORAGE_KEY = 'rs2_web_keybinds_v1';

export const ALL_GAME_ACTIONS: readonly GameAction[] = [
  'forwards',
  'backwards',
  'jump',
  'dropDown',
  'slide',
  'projectile',
  'pause',
  'confirm',
] as const;

export const FLASH_DEFAULT_KEYCODES: Readonly<Record<GameAction, number>> = {
  forwards: 39,
  backwards: 37,
  jump: 38,
  dropDown: 40,
  slide: 90,
  projectile: 88,
  pause: 80,
  confirm: 13,
};

export const FLASH_TARGET_KEYS: Readonly<Record<GameAction, FlashKeyDescriptor>> = {
  forwards: { flashKeyCode: 39, flashCode: 'ArrowRight', flashKey: 'ArrowRight' },
  backwards: { flashKeyCode: 37, flashCode: 'ArrowLeft', flashKey: 'ArrowLeft' },
  jump: { flashKeyCode: 38, flashCode: 'ArrowUp', flashKey: 'ArrowUp' },
  dropDown: { flashKeyCode: 40, flashCode: 'ArrowDown', flashKey: 'ArrowDown' },
  slide: { flashKeyCode: 90, flashCode: 'KeyZ', flashKey: 'z' },
  projectile: { flashKeyCode: 88, flashCode: 'KeyX', flashKey: 'x' },
  pause: { flashKeyCode: 80, flashCode: 'KeyP', flashKey: 'p' },
  confirm: { flashKeyCode: 13, flashCode: 'Enter', flashKey: 'Enter' },
};

export const PRESET_ARROWS: Readonly<Record<GameAction, string>> = {
  forwards: 'ArrowRight',
  backwards: 'ArrowLeft',
  jump: 'ArrowUp',
  dropDown: 'ArrowDown',
  slide: 'KeyZ',
  projectile: 'KeyX',
  pause: 'KeyP',
  confirm: 'Enter',
};

export const PRESET_WASD: Readonly<Record<GameAction, string>> = {
  forwards: 'KeyD',
  backwards: 'KeyA',
  jump: 'KeyW',
  dropDown: 'KeyS',
  slide: 'KeyK',
  projectile: 'KeyJ',
  pause: 'KeyP',
  confirm: 'Enter',
};

const SCROLL_PREVENTION_CODES = new Set<string>([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

interface SerializedKeybinds {
  version: 1;
  enabled: boolean;
  bindings: Record<GameAction, string>;
}

function matchesPreset(
  bindings: Readonly<Record<GameAction, string>>,
  preset: Readonly<Record<GameAction, string>>,
): boolean {
  return ALL_GAME_ACTIONS.every((action) => bindings[action] === preset[action]);
}

export class KeyRemapper {
  private bindings: Record<GameAction, string>;
  private enabled = true;

  constructor(initialPreset: ControlPresetName = 'arrows') {
    this.bindings = initialPreset === 'wasd' ? { ...PRESET_WASD } : { ...PRESET_ARROWS };
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  getBinding(action: GameAction): string {
    return this.bindings[action];
  }

  getAllBindings(): Record<GameAction, string> {
    return { ...this.bindings };
  }

  /**
   * Assigns a physical KeyboardEvent.code to an action.
   * If another action already holds that code, automatically swaps their bindings.
   */
  setBinding(action: GameAction, code: string): void {
    const trimmed = code.trim();
    if (trimmed.length === 0) {
      throw new Error('Key binding code cannot be empty');
    }

    const previousCode = this.bindings[action];
    if (previousCode === trimmed) {
      return;
    }

    for (const otherAction of ALL_GAME_ACTIONS) {
      if (otherAction !== action && this.bindings[otherAction] === trimmed) {
        this.bindings[otherAction] = previousCode;
        break;
      }
    }

    this.bindings[action] = trimmed;
  }

  applyPreset(preset: ControlPresetName): void {
    this.bindings = preset === 'wasd' ? { ...PRESET_WASD } : { ...PRESET_ARROWS };
  }

  reset(): void {
    this.applyPreset('arrows');
    this.enabled = true;
  }

  getActivePreset(): ControlPresetName | 'custom' {
    if (matchesPreset(this.bindings, PRESET_ARROWS)) {
      return 'arrows';
    }
    if (matchesPreset(this.bindings, PRESET_WASD)) {
      return 'wasd';
    }
    return 'custom';
  }

  /**
   * Resolves a physical browser KeyboardEvent.code into the target Rogue Soul 2 Flash key.
   * Returns null when remapping is disabled or the key is unbound.
   */
  resolveTargetKey(browserCode: string): RemappedKeyTarget | null {
    if (!this.enabled) {
      return null;
    }

    for (const action of ALL_GAME_ACTIONS) {
      if (this.bindings[action] === browserCode) {
        const descriptor = FLASH_TARGET_KEYS[action];
        return {
          action,
          flashKeyCode: descriptor.flashKeyCode,
          flashCode: descriptor.flashCode,
          flashKey: descriptor.flashKey,
          isRemapped: browserCode !== descriptor.flashCode,
        };
      }
    }

    return null;
  }

  /**
   * Returns true if the pressed key should call preventDefault() while the game stage
   * has focus to avoid scrolling the page.
   */
  shouldPreventBrowserDefault(browserCode: string): boolean {
    return SCROLL_PREVENTION_CODES.has(browserCode);
  }

  serialize(): string {
    const payload: SerializedKeybinds = {
      version: 1,
      enabled: this.enabled,
      bindings: this.getAllBindings(),
    };
    return JSON.stringify(payload);
  }

  deserialize(json: string): boolean {
    try {
      const parsed: unknown = JSON.parse(json);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return false;
      }
      const record = parsed as Record<string, unknown>;
      if (record.version !== 1) {
        return false;
      }
      if (typeof record.bindings !== 'object' || record.bindings === null || Array.isArray(record.bindings)) {
        return false;
      }
      const rawBindings = record.bindings as Record<string, unknown>;
      const nextBindings = { ...PRESET_ARROWS };
      const seenCodes = new Set<string>();

      for (const action of ALL_GAME_ACTIONS) {
        const val = rawBindings[action];
        if (typeof val !== 'string' || val.trim().length === 0) {
          return false;
        }
        const trimmed = val.trim();
        if (seenCodes.has(trimmed)) {
          return false;
        }
        seenCodes.add(trimmed);
        nextBindings[action] = trimmed;
      }

      this.bindings = nextBindings;
      if (typeof record.enabled === 'boolean') {
        this.enabled = record.enabled;
      }
      return true;
    } catch {
      return false;
    }
  }

  saveToStorage(storage: Pick<Storage, 'setItem'>): void {
    storage.setItem(WEB_KEYBINDS_STORAGE_KEY, this.serialize());
  }

  loadFromStorage(storage: Pick<Storage, 'getItem'>): boolean {
    const raw = storage.getItem(WEB_KEYBINDS_STORAGE_KEY);
    if (raw === null) {
      return false;
    }
    return this.deserialize(raw);
  }
}

export function createEmptyGamepadState(): GamepadActionState {
  return {
    forwards: false,
    backwards: false,
    jump: false,
    dropDown: false,
    slide: false,
    projectile: false,
    pause: false,
    confirm: false,
  };
}

/**
 * Pure state-diff mapper from a standard HTML5 Gamepad snapshot onto Rogue Soul 2 actions.
 *
 * Standard Gamepad button mapping:
 * - D-Pad (12=Up, 13=Down, 14=Left, 15=Right) + Left Stick (axes[0], axes[1]) -> movement & jump/dropDown
 * - A / Cross (0) -> jump
 * - B / Circle (1) or X / Square (2) -> slide
 * - Y / Triangle (3), RB (5), RT (7) -> projectile
 * - Select / Back (8) -> confirm
 * - Start / Options (9) -> pause
 */
export function pollGamepadDelta(
  prev: GamepadActionState,
  snapshot: GamepadSnapshot,
  deadzone = 0.35,
): GamepadPollDelta {
  const btn = (idx: number): boolean => Boolean(snapshot.buttons[idx]);
  const axisX = snapshot.axes[0] ?? 0;
  const axisY = snapshot.axes[1] ?? 0;

  const next: GamepadActionState = {
    forwards: btn(15) || axisX > deadzone,
    backwards: btn(14) || axisX < -deadzone,
    jump: btn(12) || btn(0) || axisY < -deadzone,
    dropDown: btn(13) || axisY > deadzone,
    slide: btn(1) || btn(2),
    projectile: btn(3) || btn(5) || btn(7),
    pause: btn(9),
    confirm: btn(8),
  };

  const pressed: GameAction[] = [];
  const released: GameAction[] = [];

  for (const action of ALL_GAME_ACTIONS) {
    if (!prev[action] && next[action]) {
      pressed.push(action);
    } else if (prev[action] && !next[action]) {
      released.push(action);
    }
  }

  return { next, pressed, released };
}
