/**
 * Unit tests for KeyRemapper and HTML5 Gamepad state-diff mapper.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  CONTROL_PRESET_CATALOG,
  createEmptyGamepadState,
  FLASH_DEFAULT_KEYCODES,
  getPresetBindings,
  KeyRemapper,
  pollGamepadDelta,
  PRESET_ARROWS,
  PRESET_LEFT_HANDED,
  PRESET_WASD,
  PRESET_WASD_SPACE,
  WEB_KEYBINDS_STORAGE_KEY,
  type ControlPresetName,
} from '../keyRemapper';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

describe('KeyRemapper', () => {
  it('initializes with Arrows preset and supports WASD switching & reset', () => {
    const remapper = new KeyRemapper();
    expect(remapper.getAllBindings()).toEqual(PRESET_ARROWS);
    expect(remapper.getActivePreset()).toBe('arrows');
    expect(remapper.isEnabled()).toBe(true);

    remapper.applyPreset('wasd');
    expect(remapper.getAllBindings()).toEqual(PRESET_WASD);
    expect(remapper.getActivePreset()).toBe('wasd');
    expect(remapper.getBinding('forwards')).toBe('KeyD');
    expect(remapper.getBinding('slide')).toBe('KeyK');
    expect(remapper.getBinding('projectile')).toBe('KeyJ');

    const wasdInit = new KeyRemapper('wasd');
    expect(wasdInit.getActivePreset()).toBe('wasd');

    // Verify all 4 control presets in CONTROL_PRESET_CATALOG have 8 distinct keys & roundtrip cleanly
    expect(CONTROL_PRESET_CATALOG.map((p) => p.id)).toEqual([
      'arrows',
      'wasd',
      'wasdSpace',
      'leftHanded',
    ]);
    for (const preset of CONTROL_PRESET_CATALOG) {
      const codes = Object.values(preset.bindings);
      expect(new Set(codes).size).toBe(8);
      remapper.applyPreset(preset.id);
      expect(remapper.getActivePreset()).toBe(preset.id);
      expect(remapper.getAllBindings()).toEqual(preset.bindings);
    }

    expect(getPresetBindings('wasdSpace')).toEqual(PRESET_WASD_SPACE);
    expect(getPresetBindings('leftHanded')).toEqual(PRESET_LEFT_HANDED);
    expect(getPresetBindings('unknown' as ControlPresetName)).toEqual(PRESET_ARROWS);

    const spaceInit = new KeyRemapper('wasdSpace');
    expect(spaceInit.resolveTargetKey('Space')?.action).toBe('jump');
    expect(spaceInit.resolveTargetKey('ShiftLeft')?.action).toBe('slide');
    expect(spaceInit.resolveTargetKey('KeyE')?.action).toBe('projectile');

    const leftInit = new KeyRemapper('leftHanded');
    expect(leftInit.resolveTargetKey('KeyI')?.action).toBe('jump');
    expect(leftInit.resolveTargetKey('KeyL')?.action).toBe('forwards');

    remapper.setEnabled(false);
    remapper.reset();
    expect(remapper.getActivePreset()).toBe('arrows');
    expect(remapper.isEnabled()).toBe(true);
  });

  it('rebinds custom keys with automatic conflict swap and validates input', () => {
    const remapper = new KeyRemapper();

    // Custom non-conflicting key
    remapper.setBinding('jump', 'Space');
    expect(remapper.getBinding('jump')).toBe('Space');
    expect(remapper.getActivePreset()).toBe('custom');

    // No-op self assignment keeps state unchanged
    remapper.setBinding('jump', 'Space');
    expect(remapper.getBinding('jump')).toBe('Space');

    // Conflicting assignment swaps the two actions atomically
    expect(remapper.getBinding('slide')).toBe('KeyZ');
    expect(remapper.getBinding('projectile')).toBe('KeyX');
    remapper.setBinding('slide', 'KeyX');
    expect(remapper.getBinding('slide')).toBe('KeyX');
    expect(remapper.getBinding('projectile')).toBe('KeyZ');

    // Empty/whitespace code is rejected
    expect(() => remapper.setBinding('jump', '   ')).toThrow(/cannot be empty/);
  });

  it('resolves physical browser keys to Rogue Soul 2 Flash keyCodes cleanly', () => {
    const remapper = new KeyRemapper('arrows');

    // Native Arrows key reports isRemapped: false
    expect(remapper.resolveTargetKey('ArrowUp')).toEqual({
      action: 'jump',
      flashKeyCode: FLASH_DEFAULT_KEYCODES.jump,
      flashCode: 'ArrowUp',
      flashKey: 'ArrowUp',
      isRemapped: false,
    });

    // Unbound key returns null
    expect(remapper.resolveTargetKey('KeyQ')).toBeNull();

    // WASD preset maps KeyW -> ArrowUp (keyCode 38) with isRemapped: true
    remapper.applyPreset('wasd');
    expect(remapper.resolveTargetKey('KeyW')).toEqual({
      action: 'jump',
      flashKeyCode: 38,
      flashCode: 'ArrowUp',
      flashKey: 'ArrowUp',
      isRemapped: true,
    });
    expect(remapper.resolveTargetKey('KeyK')).toEqual({
      action: 'slide',
      flashKeyCode: 90,
      flashCode: 'KeyZ',
      flashKey: 'z',
      isRemapped: true,
    });
    expect(remapper.resolveTargetKey('KeyJ')).toEqual({
      action: 'projectile',
      flashKeyCode: 88,
      flashCode: 'KeyX',
      flashKey: 'x',
      isRemapped: true,
    });

    // Disabled remapper returns null
    remapper.setEnabled(false);
    expect(remapper.resolveTargetKey('KeyW')).toBeNull();
  });

  it('identifies scroll-inducing keys for preventDefault', () => {
    const remapper = new KeyRemapper();
    expect(remapper.shouldPreventBrowserDefault('ArrowUp')).toBe(true);
    expect(remapper.shouldPreventBrowserDefault('ArrowDown')).toBe(true);
    expect(remapper.shouldPreventBrowserDefault('ArrowLeft')).toBe(true);
    expect(remapper.shouldPreventBrowserDefault('ArrowRight')).toBe(true);
    expect(remapper.shouldPreventBrowserDefault('Space')).toBe(true);
    expect(remapper.shouldPreventBrowserDefault('PageDown')).toBe(true);
    expect(remapper.shouldPreventBrowserDefault('KeyZ')).toBe(false);
    expect(remapper.shouldPreventBrowserDefault('Enter')).toBe(false);
    expect(remapper.shouldPreventBrowserDefault('Tab')).toBe(false);
  });

  it('serializes, deserializes, persists to storage, and rejects malformed payloads', () => {
    const storage = new MemoryStorage();
    const writer = new KeyRemapper('wasd');
    writer.setBinding('jump', 'Space');
    writer.setEnabled(false);
    writer.saveToStorage(storage);

    expect(storage.getItem(WEB_KEYBINDS_STORAGE_KEY)).not.toBeNull();

    const reader = new KeyRemapper('arrows');
    expect(reader.loadFromStorage(storage)).toBe(true);
    expect(reader.getBinding('jump')).toBe('Space');
    expect(reader.getBinding('forwards')).toBe('KeyD');
    expect(reader.isEnabled()).toBe(false);

    // Empty storage returns false
    const emptyStorage = new MemoryStorage();
    expect(reader.loadFromStorage(emptyStorage)).toBe(false);

    // Malformed payloads return false and do not corrupt state
    expect(reader.deserialize('{bad json')).toBe(false);
    expect(reader.deserialize('null')).toBe(false);
    expect(reader.deserialize('[]')).toBe(false);
    expect(reader.deserialize(JSON.stringify({ version: 2, bindings: PRESET_ARROWS }))).toBe(false);
    expect(reader.deserialize(JSON.stringify({ version: 1, bindings: null }))).toBe(false);
    expect(
      reader.deserialize(
        JSON.stringify({
          version: 1,
          bindings: { ...PRESET_ARROWS, jump: '' },
        }),
      ),
    ).toBe(false);
    expect(
      reader.deserialize(
        JSON.stringify({
          version: 1,
          bindings: { ...PRESET_ARROWS, slide: 'ArrowRight' }, // duplicate
        }),
      ),
    ).toBe(false);

    // Original state remains intact after rejected payloads
    expect(reader.getBinding('jump')).toBe('Space');
    expect(reader.getBinding('forwards')).toBe('KeyD');
  });
});

describe('pollGamepadDelta', () => {
  const makeButtons = (activeIndices: number[]): boolean[] => {
    const arr = Array.from({ length: 16 }, () => false);
    for (const idx of activeIndices) {
      arr[idx] = true;
    }
    return arr;
  };

  it('detects press, hold, and release transitions across D-pad, face buttons, triggers, and axes', () => {
    const idle = createEmptyGamepadState();

    // Deadzone filter: axis values within deadzone (0.35) do not trigger
    const withinDeadzone = pollGamepadDelta(idle, {
      buttons: makeButtons([]),
      axes: [0.34, -0.34],
    });
    expect(withinDeadzone.pressed).toEqual([]);
    expect(withinDeadzone.released).toEqual([]);

    // Press right (stick) + A (jump) + X (slide) + RB (projectile) + Start (pause)
    const step1 = pollGamepadDelta(idle, {
      buttons: makeButtons([0, 2, 5, 9]),
      axes: [0.8, 0],
    });
    expect(step1.pressed).toEqual(['forwards', 'jump', 'slide', 'projectile', 'pause']);
    expect(step1.released).toEqual([]);
    expect(step1.next.forwards).toBe(true);
    expect(step1.next.jump).toBe(true);

    // Hold same buttons: zero new pressed/released events
    const step2 = pollGamepadDelta(step1.next, {
      buttons: makeButtons([0, 2, 5, 9]),
      axes: [0.9, 0],
    });
    expect(step2.pressed).toEqual([]);
    expect(step2.released).toEqual([]);

    // Release jump/slide/pause, switch to left D-pad + down stick + B (slide) + Y (projectile) + Select (confirm)
    const step3 = pollGamepadDelta(step2.next, {
      buttons: makeButtons([1, 3, 8, 14]),
      axes: [0, 0.75],
    });
    expect(step3.pressed).toEqual(['backwards', 'dropDown', 'confirm']);
    expect(step3.released).toEqual(['forwards', 'jump', 'pause']);
    // slide remained held (X -> B) and projectile remained held (RB -> Y)
    expect(step3.next.slide).toBe(true);
    expect(step3.next.projectile).toBe(true);

    // Release all
    const step4 = pollGamepadDelta(step3.next, {
      buttons: [],
      axes: [],
    });
    expect(step4.pressed).toEqual([]);
    expect(step4.released).toEqual(['backwards', 'dropDown', 'slide', 'projectile', 'confirm']);
  });

  it('respects custom deadzone values and skips analog trigger values at or below 0.5', () => {
    const idle = createEmptyGamepadState();
    const tight = pollGamepadDelta(idle, { buttons: [], axes: [0.2, 0] }, 0.15);
    expect(tight.pressed).toEqual(['forwards']);

    const wide = pollGamepadDelta(idle, { buttons: [], axes: [0.45, 0] }, 0.5);
    expect(wide.pressed).toEqual([]);
  });

  it('supports conflict-swapping rebinds across all actions without dropping or duplicating keys', () => {
    const remapper = new KeyRemapper('wasd');
    remapper.setBinding('jump', 'KeyD'); // swaps with forwards
    expect(remapper.getBinding('jump')).toBe('KeyD');
    expect(remapper.getBinding('forwards')).toBe('KeyW');

    const all = Object.values(remapper.getAllBindings());
    expect(new Set(all).size).toBe(all.length);
  });

  it('resets back to Arrows defaults cleanly from Left-Handed (IJKL) preset', () => {
    const remapper = new KeyRemapper('leftHanded');
    expect(remapper.getBinding('forwards')).toBe('KeyL');
    remapper.reset();
    expect(remapper.getAllBindings()).toEqual(PRESET_ARROWS);
  });
});
