/**
 * Unit tests for Rogue Soul 2 three-slot save profile manager.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { applySavePatchToBundle, buildPresetSaveBundle } from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import {
  MAX_SAVE_SLOTS,
  SAVE_SLOTS_STORAGE_KEY,
  SaveSlotManager,
  type SaveSlotId,
  type StorageLike,
} from '../slotManager';
import {
  bytesToBase64,
  clearRuffleGameSaves,
  encodeSol,
  importRuffleSaveBundle,
  type SaveBackupBundle,
} from '../solCodec';

const SWF_MATCH = 'rogue-soul-2-game.swf';
const PREFIX = '127.0.0.1/game/rogue-soul-2-game.swf/';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  get length(): number {
    return this.store.size;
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

function makeSettingsB64(): string {
  return bytesToBase64(
    encodeSol({
      name: 'settings/gameSettings',
      amfVersion: 3,
      data: {
        quality: 'high',
        currLanguage: 'en',
        muted: false,
        sounds: true,
        music: false,
      },
    }),
  );
}

describe('SaveSlotManager', () => {
  it('initializes with Slot 1 active and 3 clean empty slots', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);

    expect(MAX_SAVE_SLOTS).toBe(3);
    expect(manager.getActiveSlot()).toBe(1);

    const slots = manager.listSlots();
    expect(slots).toHaveLength(3);
    expect(slots).toEqual([
      {
        id: 1,
        label: 'Slot 1',
        updatedAt: null,
        hasData: false,
        progressPercent: 0,
        soulons: 0,
        zonesCompleted: 0,
      },
      {
        id: 2,
        label: 'Slot 2',
        updatedAt: null,
        hasData: false,
        progressPercent: 0,
        soulons: 0,
        zonesCompleted: 0,
      },
      {
        id: 3,
        label: 'Slot 3',
        updatedAt: null,
        hasData: false,
        progressPercent: 0,
        soulons: 0,
        zonesCompleted: 0,
      },
    ]);
  });

  it('migrates pre-existing live Ruffle saves into Slot 1 automatically on first inspection', () => {
    const storage = new MemoryStorage();
    const existingBundle = buildPresetSaveBundle('allSkills');
    importRuffleSaveBundle(storage, existingBundle, PREFIX);

    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);
    const slots = manager.listSlots();

    expect(slots[0].hasData).toBe(true);
    expect(slots[0].soulons).toBe(25_000);
    expect(slots[0].zonesCompleted).toBe(5);
    expect(slots[0].updatedAt).not.toBeNull();
    expect(slots[1].hasData).toBe(false);
    expect(slots[2].hasData).toBe(false);

    // Subsequent listSlots() with unchanged live data keeps updatedAt stable
    const firstTimestamp = slots[0].updatedAt;
    const slotsAgain = manager.listSlots();
    expect(slotsAgain[0].updatedAt).toBe(firstTimestamp);
  });

  it('isolates all 3 slots across switchSlot(), live edits, and preserves settings and unrelated keys', () => {
    const storage = new MemoryStorage();
    const settingsB64 = makeSettingsB64();
    storage.setItem(`${PREFIX}#settings/gameSettings`, settingsB64);
    storage.setItem('rs2_web_keybinds_v1', '{"preset":"wasd"}');

    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);

    // Slot 1: apply allSkills
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('allSkills'));
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).soulons).toBe(25_000);

    // Simulate Ruffle updating live storage while Slot 1 is active
    const progressedSlot1 = applySavePatchToBundle(buildPresetSaveBundle('allSkills'), {
      soulons: 31_500,
    });
    importRuffleSaveBundle(storage, progressedSlot1, PREFIX);

    // Switch to Slot 2 -> snapshots 31,500 into Slot 1, clears live game keys, preserves settings & keybinds
    manager.switchSlot(2);
    expect(manager.getActiveSlot()).toBe(2);
    expect(storage.getItem(`${PREFIX}#settings/gameSettings`)).toBe(settingsB64);
    expect(storage.getItem('rs2_web_keybinds_v1')).toBe('{"preset":"wasd"}');
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).hasSaveData).toBe(false);

    // Apply bossRush into Slot 2
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('bossRush'));
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).soulons).toBe(50_000);

    // Switch to Slot 3 and apply maxed100
    manager.switchSlot(3);
    expect(manager.getActiveSlot()).toBe(3);
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('maxed100'));

    // Inspect all 3 slots simultaneously
    const allSlots = manager.listSlots();
    expect(allSlots[0].hasData).toBe(true);
    expect(allSlots[0].soulons).toBe(31_500);
    expect(allSlots[0].zonesCompleted).toBe(5);

    expect(allSlots[1].hasData).toBe(true);
    expect(allSlots[1].soulons).toBe(50_000);
    expect(allSlots[1].zonesCompleted).toBe(10);

    expect(allSlots[2].hasData).toBe(true);
    expect(allSlots[2].soulons).toBe(250_000);
    expect(allSlots[2].progressPercent).toBe(100);
    expect(allSlots[2].zonesCompleted).toBe(10);

    // Switch back to Slot 1 and verify live storage matches Slot 1's 31,500 Soulons snapshot
    manager.switchSlot(1);
    expect(manager.getActiveSlot()).toBe(1);
    const liveSummary = inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH });
    expect(liveSummary.soulons).toBe(31_500);
    expect(liveSummary.zonesCompleted).toBe(5);
    expect(storage.getItem(`${PREFIX}#settings/gameSettings`)).toBe(settingsB64);

    // Switching to the already-active slot is a safe no-op
    manager.switchSlot(1);
    expect(manager.getActiveSlot()).toBe(1);
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).soulons).toBe(31_500);
  });

  it('renames slots cleanly with fallback and max length trimming', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);

    manager.renameSlot(1, '  Speedrun Any%  ');
    manager.renameSlot(2, '   ');
    manager.renameSlot(3, 'A'.repeat(80));

    const slots = manager.listSlots();
    expect(slots[0].label).toBe('Speedrun Any%');
    expect(slots[1].label).toBe('Slot 2');
    expect(slots[2].label).toHaveLength(48);
  });

  it('clears inactive and active slots properly while preserving labels and global settings', () => {
    const storage = new MemoryStorage();
    const settingsB64 = makeSettingsB64();
    storage.setItem(`${PREFIX}#settings/gameSettings`, settingsB64);

    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);
    manager.renameSlot(1, 'Main Run');
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('allSkills'));
    manager.switchSlot(2);
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('maxed100'));

    // Clear inactive Slot 1 -> Slot 2 remains live and intact
    manager.clearSlot(1);
    let slots = manager.listSlots();
    expect(slots[0].label).toBe('Main Run');
    expect(slots[0].hasData).toBe(false);
    expect(slots[0].updatedAt).toBeNull();
    expect(slots[1].hasData).toBe(true);
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).overallProgressPercent).toBe(
      100,
    );

    // Clear active Slot 2 -> wipes live Ruffle game saves while keeping #settings/gameSettings
    manager.clearSlot(2);
    slots = manager.listSlots();
    expect(slots[1].hasData).toBe(false);
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).hasSaveData).toBe(false);
    expect(storage.getItem(`${PREFIX}#settings/gameSettings`)).toBe(settingsB64);
  });

  it('clears active slot snapshot when live Ruffle saves are wiped externally', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);

    manager.applyBundleToActiveSlot(buildPresetSaveBundle('bossRush'));
    expect(manager.listSlots()[0].hasData).toBe(true);

    clearRuffleGameSaves(storage, false);
    manager.syncActiveSlotFromLive();

    const slot1 = manager.listSlots()[0];
    expect(slot1.hasData).toBe(false);
    expect(slot1.updatedAt).toBeNull();
  });

  it('rejects invalid bundles atomically and invalid slot ids cleanly', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('allSkills'));

    const invalidBundle: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: '',
      entries: {
        '#sgrg2/ressource': 'NOT_VALID_BASE64!!!',
      },
    };

    expect(() => manager.applyBundleToActiveSlot(invalidBundle)).toThrow();
    // Active slot and live storage remain untouched
    expect(inspectRuffleSaves(storage, { swfPathMatch: SWF_MATCH }).soulons).toBe(25_000);

    expect(() => manager.switchSlot(4 as SaveSlotId)).toThrow(/Invalid save slot/);
    expect(() => manager.renameSlot(0 as SaveSlotId, 'x')).toThrow(/Invalid save slot/);
    expect(() => manager.clearSlot(99 as SaveSlotId)).toThrow(/Invalid save slot/);
  });

  it('recovers gracefully from corrupted rs2_web_slots_v1 JSON and corrupted per-slot bundles', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_SLOTS_STORAGE_KEY, '{broken json');
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);

    expect(manager.getActiveSlot()).toBe(1);
    expect(manager.listSlots().every((s) => !s.hasData)).toBe(true);

    // Non-object root JSON
    storage.setItem(SAVE_SLOTS_STORAGE_KEY, '[]');
    expect(manager.getActiveSlot()).toBe(1);

    // Valid wrapper with one valid slot and one corrupted slot bundle
    const validBundle = buildPresetSaveBundle('survival');
    storage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 2,
        slots: {
          '1': { label: 'Corrupt Slot', updatedAt: '2026-01-01T00:00:00.000Z', bundle: { bad: true } },
          '2': { label: 'Good Survival', updatedAt: '2026-01-02T00:00:00.000Z', bundle: validBundle },
          '3': 'not-an-object',
        },
      }),
    );
    importRuffleSaveBundle(storage, validBundle, PREFIX);

    expect(manager.getActiveSlot()).toBe(2);
    const slots = manager.listSlots();
    expect(slots[0].label).toBe('Corrupt Slot');
    expect(slots[0].hasData).toBe(false);
    expect(slots[0].updatedAt).toBeNull();
    expect(slots[1].label).toBe('Good Survival');
    expect(slots[1].hasData).toBe(true);
    expect(slots[1].soulons).toBe(100_000);
    expect(slots[2].label).toBe('Slot 3');
    expect(slots[2].hasData).toBe(false);

    // Non-string & whitespace labels fall back to default "Slot N"
    storage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 1,
        slots: {
          '1': { label: 99, updatedAt: null, bundle: null },
          '2': { label: '   ', updatedAt: null, bundle: null },
        },
      }),
    );
    const labelSlots = manager.listSlots();
    expect(labelSlots[0].label).toBe('Slot 1');
    expect(labelSlots[1].label).toBe('Slot 2');

    // Differing key counts in live storage trigger entriesEqual length-mismatch branch
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('allSkills'));
    storage.removeItem(`${PREFIX}#interface/buttonGroupscostumes`);
    manager.syncActiveSlotFromLive();
    expect(manager.listSlots()[0].hasData).toBe(true);

    // Prefix-less live key exercises fallback to targetPrefix in syncActiveSlotFromLive
    const noPrefixStorage = new MemoryStorage();
    noPrefixStorage.setItem(
      '#sgrg2/ressource',
      buildPresetSaveBundle('fresh').entries['#sgrg2/ressource'],
    );
    const noPrefixMgr = new SaveSlotManager(noPrefixStorage, SWF_MATCH, PREFIX);
    noPrefixMgr.syncActiveSlotFromLive();
    expect(noPrefixMgr.listSlots()[0].hasData).toBe(true);

    // Applying a settings-only bundle stores validated bundle when gameEntries is empty
    const settingsOnly: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: '',
      entries: {
        '#settings/gameSettings': bytesToBase64(
          encodeSol({
            name: 'settings/gameSettings',
            amfVersion: 3,
            data: { quality: 'high', muted: false, sounds: true, music: true },
          }),
        ),
      },
    };
    manager.applyBundleToActiveSlot(settingsOnly);
    expect(storage.getItem(`${PREFIX}#settings/gameSettings`)).toBe(
      settingsOnly.entries['#settings/gameSettings'],
    );
  });

  it('handles switching to the already-active slot as an idempotent live sync', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('bossRush'));

    manager.switchSlot(1);
    const active = manager.listSlots().find((s) => s.id === 1)!;
    expect(active.id).toBe(1);
    expect(active.hasData).toBe(true);
    expect(active.soulons).toBe(50_000);
  });

  it('trims and clamps overly long custom slot labels while preserving slot isolation', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);
    const longLabel = '   ' + 'A'.repeat(80) + '   ';
    manager.renameSlot(2, longLabel);

    const slot2 = manager.listSlots().find((s) => s.id === 2)!;
    expect(slot2.label).toHaveLength(48);
    expect(slot2.label.startsWith('AAAA')).toBe(true);
  });

  it('clears an inactive slot cleanly without altering active slot live Ruffle saves', () => {
    const storage = new MemoryStorage();
    const manager = new SaveSlotManager(storage, SWF_MATCH, PREFIX);
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('bossRush'));
    manager.switchSlot(2);
    manager.applyBundleToActiveSlot(buildPresetSaveBundle('allSkills'));
    manager.switchSlot(1);

    manager.clearSlot(2);
    expect(manager.listSlots().find((s) => s.id === 2)?.hasData).toBe(false);
    expect(manager.listSlots().find((s) => s.id === 1)?.soulons).toBe(50_000);
  });
});
