/**
 * Unit tests for built-in trainer presets and persistent TrainerLoadoutStore.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../slotManager';
import {
  BUILTIN_TRAINER_PRESETS,
  extractTrainerLoadoutSettings,
  matchesTrainerLoadout,
  MAX_CUSTOM_TRAINER_LOADOUTS,
  MAX_TRAINER_LOADOUT_NAME_LENGTH,
  TRAINER_LOADOUTS_STORAGE_KEY,
  TrainerLoadoutStore,
} from '../trainerPresets';
import { createDefaultTrainerState } from '../trainerState';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  maxValueLength = Number.POSITIVE_INFINITY;
  throwOnRead = false;
  forceWriteError: unknown = null;

  get length(): number {
    return this.store.size;
  }
  getItem(key: string): string | null {
    if (this.throwOnRead) {
      throw new Error('storage read denied');
    }
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    if (this.forceWriteError !== null) {
      throw this.forceWriteError;
    }
    if (value.length > this.maxValueLength) {
      throw Object.assign(new Error('Quota exceeded'), {
        name: 'QuotaExceededError',
        code: 22,
      });
    }
    this.store.set(key, value);
  }
}

describe('BUILTIN_TRAINER_PRESETS & state matching helpers', () => {
  it('exposes the 5 verified built-in presets and clamps/matches trainer state cleanly', () => {
    expect(BUILTIN_TRAINER_PRESETS.map((p) => p.name)).toEqual([
      'Vanilla',
      'Slow-Mo 0.65×',
      'Boss Practice',
      'Turbo 1.35×',
      'Sandbox God',
    ]);
    expect(BUILTIN_TRAINER_PRESETS.every((p) => p.builtIn)).toBe(true);

    const vanilla = BUILTIN_TRAINER_PRESETS[0];
    const defaultState = createDefaultTrainerState('rs2', true);
    expect(matchesTrainerLoadout(defaultState, vanilla)).toBe(true);
    expect(matchesTrainerLoadout(defaultState, BUILTIN_TRAINER_PRESETS[2])).toBe(false);

    const clamped = extractTrainerLoadoutSettings({
      godMode: true,
      infiniteAmmo: false,
      infiniteStamina: true,
      scrollTempo: 9.9,
      fps: 999,
    });
    expect(clamped).toEqual({
      godMode: true,
      infiniteAmmo: false,
      infiniteStamina: true,
      scrollTempo: 1.5,
      fps: 60,
    });
  });
});

describe('TrainerLoadoutStore persistence, deduplication, cap, and quota resilience', () => {
  it('saves, updates by case-insensitive name, caps at 8 custom loadouts, deletes, and reloads', () => {
    const storage = new MemoryStorage();
    const store = new TrainerLoadoutStore(storage);

    expect(store.listCustomLoadouts()).toEqual([]);
    expect(store.listAllLoadouts()).toHaveLength(5);
    expect(store.getById('builtin-boss-practice')?.name).toBe('Boss Practice');
    expect(store.getById('nonexistent')).toBeNull();
    expect(store.deleteCustomLoadout('builtin-vanilla')).toBe(false);

    // Save custom loadout with blank name fallback & check description summary
    const autoNamed = store.saveCustomLoadout('   ', {
      godMode: true,
      infiniteAmmo: true,
      infiniteStamina: true,
      scrollTempo: 0.75,
      fps: 24,
    });
    expect(autoNamed.name).toBe('Custom 1');
    expect(autoNamed.builtIn).toBe(false);
    expect(autoNamed.description).toBe('God + Ammo + Glide · 0.75× · 24 FPS');
    expect(store.getById(autoNamed.id)?.name).toBe('Custom 1');

    // Overwrite by case-insensitive name preserves ID and updates settings
    const updated = store.saveCustomLoadout('custom 1', {
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 0.5,
      fps: 20,
    });
    expect(updated.id).toBe(autoNamed.id);
    expect(updated.description).toBe('No assists · 0.50× · 20 FPS');
    expect(store.listCustomLoadouts()).toHaveLength(1);

    // Long name gets capped cleanly
    const longName = 'A'.repeat(MAX_TRAINER_LOADOUT_NAME_LENGTH + 20);
    const capped = store.saveCustomLoadout(longName, {
      godMode: true,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1.0,
      fps: 30,
    });
    expect(capped.name).toHaveLength(MAX_TRAINER_LOADOUT_NAME_LENGTH);

    // Fill beyond MAX_CUSTOM_TRAINER_LOADOUTS (8) -> oldest entries are evicted cleanly
    for (let i = 0; i < MAX_CUSTOM_TRAINER_LOADOUTS + 2; i += 1) {
      store.saveCustomLoadout(`Practice ${i + 1}`, {
        godMode: i % 2 === 0,
        infiniteAmmo: true,
        infiniteStamina: false,
        scrollTempo: 0.65,
        fps: 30,
      });
    }
    expect(store.listCustomLoadouts()).toHaveLength(MAX_CUSTOM_TRAINER_LOADOUTS);
    expect(store.listCustomLoadouts()[0].name).toBe('Practice 3');
    expect(store.listCustomLoadouts()[7].name).toBe('Practice 10');

    // Reload from storage verifies full round-trip persistence
    const reloaded = new TrainerLoadoutStore(storage);
    expect(reloaded.listCustomLoadouts()).toHaveLength(MAX_CUSTOM_TRAINER_LOADOUTS);
    expect(reloaded.listAllLoadouts()).toHaveLength(5 + MAX_CUSTOM_TRAINER_LOADOUTS);

    const firstId = reloaded.listCustomLoadouts()[0].id;
    expect(reloaded.deleteCustomLoadout(firstId)).toBe(true);
    expect(reloaded.deleteCustomLoadout(firstId)).toBe(false);
    expect(reloaded.listCustomLoadouts()).toHaveLength(MAX_CUSTOM_TRAINER_LOADOUTS - 1);

    reloaded.clearCustomLoadouts();
    expect(reloaded.listCustomLoadouts()).toEqual([]);
  });

  it('sanitizes malformed stored payloads, handles null/throwing storage, and trims oldest on quota error', () => {
    // Null storage works purely in memory
    const memStore = new TrainerLoadoutStore(null);
    memStore.saveCustomLoadout('In-Memory', {
      godMode: true,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1.0,
      fps: 30,
    });
    expect(memStore.listCustomLoadouts()).toHaveLength(1);

    // Throwing read & invalid JSON payloads do not throw
    const badStorage = new MemoryStorage();
    badStorage.throwOnRead = true;
    expect(new TrainerLoadoutStore(badStorage).listCustomLoadouts()).toEqual([]);
    badStorage.throwOnRead = false;

    badStorage.setItem(TRAINER_LOADOUTS_STORAGE_KEY, '{corrupt');
    expect(new TrainerLoadoutStore(badStorage).listCustomLoadouts()).toEqual([]);

    badStorage.setItem(TRAINER_LOADOUTS_STORAGE_KEY, '[]');
    expect(new TrainerLoadoutStore(badStorage).listCustomLoadouts()).toEqual([]);

    badStorage.setItem(
      TRAINER_LOADOUTS_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 99, custom: [] }),
    );
    expect(new TrainerLoadoutStore(badStorage).listCustomLoadouts()).toEqual([]);

    // Mixed valid/invalid entries get sanitized, deduplicated, and capped at 8
    const rawCustom = [
      'not-an-object',
      { id: 'bad-settings', name: 'NoSettings', settings: null },
      {
        id: 123,
        name: 456,
        settings: {
          godMode: 'bad',
          infiniteAmmo: 'bad',
          infiniteStamina: 'bad',
          scrollTempo: 'bad',
          fps: 'bad',
        },
      },
      { id: 'dup-id', name: 'First Dup', settings: { godMode: true, infiniteAmmo: true, infiniteStamina: false, scrollTempo: 0.8, fps: 40 } },
      { id: 'dup-id', name: 'Second Dup', settings: { godMode: false, infiniteAmmo: false, infiniteStamina: false, scrollTempo: 1.0, fps: 30 } },
      ...Array.from({ length: 10 }, (_, idx) => ({
        id: `extra-${idx}`,
        name: `Extra ${idx}`,
        settings: { godMode: false, infiniteAmmo: false, infiniteStamina: false, scrollTempo: 1.0, fps: 30 },
      })),
    ];
    badStorage.setItem(
      TRAINER_LOADOUTS_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, custom: rawCustom }),
    );
    const sanitized = new TrainerLoadoutStore(badStorage);
    const list = sanitized.listCustomLoadouts();
    expect(list).toHaveLength(MAX_CUSTOM_TRAINER_LOADOUTS);
    expect(list[0].id).toBe('custom-3');
    expect(list[0].name).toBe('Custom 3');
    expect(list[1].id).toBe('dup-id');
    expect(list[1].name).toBe('First Dup');

    // Quota exhaustion trims oldest custom loadouts until write succeeds
    const quotaStorage = new MemoryStorage();
    const quotaStore = new TrainerLoadoutStore(quotaStorage);
    quotaStore.saveCustomLoadout('Oldest', {
      godMode: true,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 0.7,
      fps: 30,
    });
    const oneEntryLen = quotaStorage.getItem(TRAINER_LOADOUTS_STORAGE_KEY)!.length;
    quotaStorage.maxValueLength = oneEntryLen + 30;
    quotaStore.saveCustomLoadout('Newest', {
      godMode: false,
      infiniteAmmo: true,
      infiniteStamina: false,
      scrollTempo: 1.2,
      fps: 45,
    });
    expect(quotaStore.listCustomLoadouts().map((l) => l.name)).toEqual(['Newest']);

    // Unrecoverable quota (0 length) and non-quota write errors fail silently without throwing
    quotaStorage.maxValueLength = 5;
    quotaStore.saveCustomLoadout('Unfit', {
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1.0,
      fps: 30,
    });
    expect(quotaStore.listCustomLoadouts()).toEqual([]);

    quotaStorage.maxValueLength = Number.POSITIVE_INFINITY;
    quotaStorage.forceWriteError = new Error('SecurityError');
    quotaStore.saveCustomLoadout('NonQuota', {
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1.0,
      fps: 30,
    });
    expect(quotaStore.listCustomLoadouts()).toHaveLength(1);
  });

  it('prevents deleting built-in presets and resolves built-in loadouts via getById()', () => {
    const store = new TrainerLoadoutStore(new MemoryStorage());
    expect(BUILTIN_TRAINER_PRESETS).toHaveLength(5);
    for (const preset of BUILTIN_TRAINER_PRESETS) {
      expect(store.getById(preset.id)?.name).toBe(preset.name);
      expect(store.deleteCustomLoadout(preset.id)).toBe(false);
    }
    expect(store.getById('does-not-exist')).toBeNull();
  });

  it('works cleanly with null storage in memory-only mode', () => {
    const store = new TrainerLoadoutStore(null);
    const saved = store.saveCustomLoadout('Memory Only', {
      godMode: true,
      infiniteAmmo: false,
      infiniteStamina: true,
      scrollTempo: 0.8,
      fps: 30,
    });
    expect(store.listCustomLoadouts()).toHaveLength(1);
    expect(store.getById(saved.id)?.name).toBe('Memory Only');
    expect(store.deleteCustomLoadout(saved.id)).toBe(true);
    expect(store.listCustomLoadouts()).toEqual([]);
  });
});
