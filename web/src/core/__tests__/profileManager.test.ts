/**
 * Unit tests for unified Rogue Soul 1 & Rogue Soul 2 named PlayerProfileManager.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { WEB_KEYBINDS_STORAGE_KEY } from '../keyRemapper';
import {
  clampGamepadDeadzone,
  DEFAULT_GAMEPAD_DEADZONE,
  isQuotaExceededError,
  MAX_GAMEPAD_DEADZONE,
  MAX_ROLLING_BACKUPS_PER_GAME,
  MIN_GAMEPAD_DEADZONE,
  PlayerProfileManager,
  PROFILES_STORAGE_KEY,
  VALID_AMBIENT_VFX_INTENSITIES,
  VALID_PROFILE_AVATARS,
  VALID_VISUAL_FILTERS,
  type AmbientVfxIntensity,
  type ProfileAvatar,
  type ProfileExportEnvelope,
  type VisualFilterPreset,
} from '../profileManager';
import { inspectRs1Saves } from '../rs1SaveInspector';
import { applySavePatchToBundle, buildPresetSaveBundle } from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import { SAVE_SLOTS_STORAGE_KEY, type StorageLike } from '../slotManager';
import {
  bytesToBase64,
  clearRuffleGameSaves,
  encodeSol,
  importRuffleSaveBundle,
  solAssoc,
  type SaveBackupBundle,
  type SolValue,
} from '../solCodec';

const PATHS = {
  rs1SwfPath: 'roguesoul.swf',
  rs1Prefix: '127.0.0.1/game/roguesoul.swf/',
  rs2SwfPath: 'rogue-soul-2-game.swf',
  rs2Prefix: '127.0.0.1/game/rogue-soul-2-game.swf/',
};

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

function makeSolB64(name: string, data: Record<string, SolValue>): string {
  return bytesToBase64(encodeSol({ name, amfVersion: 3, data }));
}

function makeRs1Bundle(options: {
  bestScore: number;
  medalDistance?: number;
  awardsDone?: string[];
  includeSettings?: boolean;
}): SaveBackupBundle {
  const entries: Record<string, string> = {
    '#rogueSoulBetaStats': makeSolB64('rogueSoulBetaStats', {
      equipedSkin: 1,
      equipedWeapon: 'sword',
      generalTab: solAssoc({
        bestScore: options.bestScore,
        bestDistance: 1_200,
        bestZone: 4,
        medalDistance: options.medalDistance ?? 2,
      }),
    }),
    '#rogueSoulBetaInfo': makeSolB64('rogueSoulBetaInfo', {
      tutorialDone: true,
      gameCompleted: false,
      challengesUnlocked: false,
    }),
  };

  for (const award of options.awardsDone ?? ['GoldFigther']) {
    entries[`#award${award}`] = makeSolB64(`award${award}`, { done: true, current: 1 });
  }

  if (options.includeSettings) {
    entries['#gameSettings'] = makeSolB64('gameSettings', {
      quality: 'high',
      currentLanguage: 'en',
      muted: false,
    });
  }

  return {
    schemaVersion: 1,
    game: 'rogue-soul-1',
    exportedAt: '2026-01-01T00:00:00.000Z',
    sourcePrefix: PATHS.rs1Prefix,
    entries,
  };
}

describe('PlayerProfileManager bootstrap & legacy migration', () => {
  it('bootstraps a default "Duke" profile on empty storage and preserves pre-existing live RS1+RS2 saves', () => {
    const emptyStorage = new MemoryStorage();
    const emptyMgr = new PlayerProfileManager(emptyStorage, PATHS);
    expect(VALID_PROFILE_AVATARS).toEqual(['rogue', 'assassin', 'knight', 'mage', 'gold']);

    const active = emptyMgr.getActiveProfile();
    expect(active.name).toBe('Duke');
    expect(active.avatar).toBe('rogue');
    expect(active.rs1Bundle).toBeNull();
    expect(active.rs2Bundle).toBeNull();
    expect(active.preferences).toEqual({
      lastGame: 'rs2',
      widescreen: true,
      keybindsJson: null,
      visualFilter: 'off',
      ambientVfx: true,
      ambientVfxIntensity: 'subtle',
      highContrast: false,
      inputDisplay: false,
      uiSfx: false,
      gamepadDeadzone: DEFAULT_GAMEPAD_DEADZONE,
    });
    expect(VALID_VISUAL_FILTERS).toEqual(['off', 'torchlight', 'retro', 'night']);
    expect(VALID_AMBIENT_VFX_INTENSITIES).toEqual(['off', 'subtle', 'vivid']);
    expect(emptyMgr.getActiveProfileId()).toBe(active.id);

    // Pre-existing live RS1 + RS2 saves + keybinds get snapshotted automatically on first boot
    const liveStorage = new MemoryStorage();
    importRuffleSaveBundle(liveStorage, makeRs1Bundle({ bestScore: 7_500 }), PATHS.rs1Prefix, 'rs1');
    importRuffleSaveBundle(liveStorage, buildPresetSaveBundle('allSkills'), PATHS.rs2Prefix, 'rs2');
    liveStorage.setItem(WEB_KEYBINDS_STORAGE_KEY, '{"version":1,"enabled":true}');

    const liveMgr = new PlayerProfileManager(liveStorage, PATHS);
    const profiles = liveMgr.listProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0].name).toBe('Duke');
    expect(profiles[0].isActive).toBe(true);
    expect(profiles[0].rs1HasData).toBe(true);
    expect(profiles[0].rs1BestScore).toBe(7_500);
    expect(profiles[0].rs2HasData).toBe(true);
    expect(profiles[0].rs2Soulons).toBe(25_000);
    expect(profiles[0].preferences.keybindsJson).toBe('{"version":1,"enabled":true}');
  });

  it('migrates legacy rs2_web_slots_v1 slots cleanly into named profiles', () => {
    const storage = new MemoryStorage();
    const slot1Bundle = buildPresetSaveBundle('allSkills');
    const slot2Bundle = buildPresetSaveBundle('maxed100');

    storage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 2,
        slots: {
          '1': { label: 'Main Run', updatedAt: '2026-01-01T00:00:00.000Z', bundle: slot1Bundle },
          '2': { label: '100% Archive', updatedAt: '2026-01-02T00:00:00.000Z', bundle: slot2Bundle },
          '3': { label: 'Slot 3', updatedAt: null, bundle: null },
        },
      }),
    );

    const mgr = new PlayerProfileManager(storage, PATHS);
    const profiles = mgr.listProfiles();
    expect(profiles).toHaveLength(2);
    expect(profiles[0].name).toBe('Main Run');
    expect(profiles[0].isActive).toBe(false);
    expect(profiles[0].rs2Soulons).toBe(25_000);

    expect(profiles[1].name).toBe('100% Archive');
    expect(profiles[1].isActive).toBe(true);
    expect(profiles[1].rs2Soulons).toBe(250_000);
    expect(profiles[1].rs2ProgressPercent).toBe(100);

    // Live storage was hydrated with active migrated slot bundle
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(250_000);

    // Single empty default slot 1 migrates cleanly as "Duke"
    const singleSlotStorage = new MemoryStorage();
    singleSlotStorage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 1,
        slots: {
          '1': { label: 'Slot 1', updatedAt: null, bundle: null },
          '2': 'corrupt-entry',
        },
      }),
    );
    const singleMgr = new PlayerProfileManager(singleSlotStorage, PATHS);
    expect(singleMgr.getActiveProfile().name).toBe('Duke');

    // Corrupted legacy JSON and non-object legacy JSON fall back safely to clean default profile
    const corruptLegacyStorage = new MemoryStorage();
    corruptLegacyStorage.setItem(SAVE_SLOTS_STORAGE_KEY, '{broken');
    const corruptMgr = new PlayerProfileManager(corruptLegacyStorage, PATHS);
    expect(corruptMgr.getActiveProfile().name).toBe('Duke');

    const arrayLegacyStorage = new MemoryStorage();
    arrayLegacyStorage.setItem(SAVE_SLOTS_STORAGE_KEY, '[]');
    expect(new PlayerProfileManager(arrayLegacyStorage, PATHS).getActiveProfile().name).toBe('Duke');

    const missingSlotsLegacy = new MemoryStorage();
    missingSlotsLegacy.setItem(SAVE_SLOTS_STORAGE_KEY, JSON.stringify({ activeSlot: 1 }));
    expect(new PlayerProfileManager(missingSlotsLegacy, PATHS).getActiveProfile().name).toBe('Duke');

    // Legacy migration with active slot missing object + fresher live RS2 data prefers live RS2
    const livePrecedenceStorage = new MemoryStorage();
    importRuffleSaveBundle(livePrecedenceStorage, buildPresetSaveBundle('bossRush'), PATHS.rs2Prefix, 'rs2');
    livePrecedenceStorage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 1,
        slots: {
          '1': null,
          '2': { label: 'Side Run', updatedAt: '2026-01-01T00:00:00.000Z', bundle: slot1Bundle },
        },
      }),
    );
    const livePrecMgr = new PlayerProfileManager(livePrecedenceStorage, PATHS);
    const migratedProfiles = livePrecMgr.listProfiles();
    expect(migratedProfiles).toHaveLength(2);
    expect(migratedProfiles[0].isActive).toBe(true);
    expect(migratedProfiles[0].rs2Soulons).toBe(50_000);
    expect(migratedProfiles[1].name).toBe('Side Run');
  });
});

describe('PlayerProfileManager profile lifecycle, RS1+RS2 isolation, and preferences', () => {
  it('switches profiles while isolating both RS1 & RS2 saves and preserving global settings', () => {
    const storage = new MemoryStorage();
    const rs1SettingsB64 = makeSolB64('gameSettings', { quality: 'high', currentLanguage: 'fr', muted: true });
    const rs2SettingsB64 = makeSolB64('settings/gameSettings', { quality: 'high', muted: false, sounds: true, music: true });
    storage.setItem(`${PATHS.rs1Prefix}#gameSettings`, rs1SettingsB64);
    storage.setItem(`${PATHS.rs2Prefix}#settings/gameSettings`, rs2SettingsB64);
    storage.setItem('unrelated_flag', 'stay');

    const mgr = new PlayerProfileManager(storage, PATHS);
    const dukeId = mgr.getActiveProfileId();

    // Populate Duke with RS1 + RS2 saves
    mgr.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 6_400, medalDistance: 3 }));
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'));

    // Simulate Ruffle updating live RS2 storage directly while Duke is active
    importRuffleSaveBundle(
      storage,
      applySavePatchToBundle(buildPresetSaveBundle('allSkills'), { soulons: 42_000 }),
      PATHS.rs2Prefix,
      'rs2',
    );

    // Create a second profile ("Speedrun") and switch to it
    const speedrun = mgr.createProfile('  Speedrun  ', 'assassin');
    expect(speedrun.name).toBe('Speedrun');
    expect(speedrun.avatar).toBe('assassin');
    expect(mgr.getActiveProfileId()).toBe(dukeId); // createProfile does not switch

    const switched = mgr.switchProfile(speedrun.id);
    expect(switched.id).toBe(speedrun.id);
    expect(mgr.getActiveProfileId()).toBe(speedrun.id);

    // Live storage is now empty for RS1 & RS2 game saves, but global settings & unrelated keys survive!
    expect(inspectRs1Saves(storage, { swfPathMatch: PATHS.rs1SwfPath }).hasSaveData).toBe(false);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).hasSaveData).toBe(false);
    expect(storage.getItem(`${PATHS.rs1Prefix}#gameSettings`)).toBe(rs1SettingsB64);
    expect(storage.getItem(`${PATHS.rs2Prefix}#settings/gameSettings`)).toBe(rs2SettingsB64);
    expect(storage.getItem('unrelated_flag')).toBe('stay');

    // Give Speedrun its own distinct RS1 + RS2 saves
    mgr.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 15_200, medalDistance: 4, awardsDone: ['GoldFigther', 'Dove', 'Crow'] }));
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('bossRush'));

    // List both profiles and verify independent decoded summaries
    const summaries = mgr.listProfiles();
    expect(summaries).toHaveLength(2);
    const dukeSummary = summaries.find((p) => p.id === dukeId)!;
    const speedrunSummary = summaries.find((p) => p.id === speedrun.id)!;

    expect(dukeSummary.isActive).toBe(false);
    expect(dukeSummary.rs1HasData).toBe(true);
    expect(dukeSummary.rs1BestScore).toBe(6_400);
    expect(dukeSummary.rs2HasData).toBe(true);
    expect(dukeSummary.rs2Soulons).toBe(42_000); // Live edit was snapshotted before switch!

    expect(speedrunSummary.isActive).toBe(true);
    expect(speedrunSummary.rs1HasData).toBe(true);
    expect(speedrunSummary.rs1BestScore).toBe(15_200);
    expect(speedrunSummary.rs2HasData).toBe(true);
    expect(speedrunSummary.rs2Soulons).toBe(50_000);
    expect(speedrunSummary.rs2ZonesCompleted).toBe(10);

    // Switch back to Duke -> live RS1 & RS2 match Duke's exact saves
    mgr.switchProfile(dukeId);
    expect(inspectRs1Saves(storage, { swfPathMatch: PATHS.rs1SwfPath }).bestScore).toBe(6_400);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(42_000);

    // Switching to already-active profile is a safe no-op
    expect(mgr.switchProfile(dukeId).id).toBe(dukeId);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(42_000);
  });

  it('renames, updates preferences, syncs single game, clears single game, and deletes safely', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const firstId = mgr.getActiveProfileId();

    // Cannot delete the only remaining profile
    expect(mgr.deleteProfile(firstId)).toBe(false);

    // Rename & change avatar (blank name keeps existing name)
    mgr.renameProfile(firstId, 'Duke Nguyen', 'gold');
    expect(mgr.getActiveProfile().name).toBe('Duke Nguyen');
    expect(mgr.getActiveProfile().avatar).toBe('gold');
    mgr.renameProfile(firstId, '   ');
    expect(mgr.getActiveProfile().name).toBe('Duke Nguyen');

    // Update preferences partially
    mgr.updateActivePreferences({ lastGame: 'rs1', widescreen: true });
    expect(mgr.getActiveProfile().preferences).toEqual({
      lastGame: 'rs1',
      widescreen: true,
      keybindsJson: null,
      visualFilter: 'off',
      ambientVfx: true,
      ambientVfxIntensity: 'subtle',
      highContrast: false,
      inputDisplay: false,
      uiSfx: false,
      gamepadDeadzone: DEFAULT_GAMEPAD_DEADZONE,
    });
    mgr.updateActivePreferences({
      keybindsJson: '{"preset":"wasd"}',
      visualFilter: 'torchlight',
      ambientVfx: false,
      highContrast: true,
      inputDisplay: true,
      uiSfx: true,
      gamepadDeadzone: 0.22,
    });
    expect(mgr.getActiveProfile().preferences).toEqual({
      lastGame: 'rs1',
      widescreen: true,
      keybindsJson: '{"preset":"wasd"}',
      visualFilter: 'torchlight',
      ambientVfx: false,
      ambientVfxIntensity: 'off',
      highContrast: true,
      inputDisplay: true,
      uiSfx: true,
      gamepadDeadzone: 0.22,
    });

    // Apply both games, clear only RS1 -> RS2 stays intact
    mgr.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 3_300, includeSettings: true }));
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('survival'));
    mgr.clearActiveProfileGame('rs1');

    expect(mgr.getActiveProfile().rs1Bundle).toBeNull();
    expect(mgr.getActiveProfile().rs2Bundle).not.toBeNull();
    expect(inspectRs1Saves(storage, { swfPathMatch: PATHS.rs1SwfPath }).hasSaveData).toBe(false);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(100_000);

    // External wipe + single-game sync for both RS1 and RS2 + live RS1 mutation sync
    importRuffleSaveBundle(storage, makeRs1Bundle({ bestScore: 8_800 }), PATHS.rs1Prefix, 'rs1');
    mgr.syncLiveToActiveProfile('rs1');
    expect(mgr.getActiveProfile().rs1Bundle).not.toBeNull();
    clearRuffleGameSaves(storage, false, 'rs1');
    mgr.syncLiveToActiveProfile('rs1');
    expect(mgr.getActiveProfile().rs1Bundle).toBeNull();

    clearRuffleGameSaves(storage, false, 'rs2');
    mgr.syncLiveToActiveProfile('rs2');
    expect(mgr.getActiveProfile().rs2Bundle).toBeNull();

    // Create two more profiles with empty name fallback & duplicate name collision handling
    const second = mgr.createProfile('', 'knight');
    expect(second.name).toBe('Player 2');
    const third = mgr.createProfile('Duke Nguyen', 'mage');
    expect(third.id).not.toBe(firstId);

    // Put saves into second profile, then delete active (first) -> switches live to second!
    mgr.switchProfile(second.id);
    mgr.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 9_900 }));
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('maxed100'));
    mgr.switchProfile(firstId);

    // Delete inactive third profile -> active stays first
    expect(mgr.deleteProfile('nonexistent')).toBe(false);
    expect(mgr.deleteProfile(third.id)).toBe(true);
    expect(mgr.getActiveProfileId()).toBe(firstId);

    // Delete active first profile -> automatically activates second & imports its RS1+RS2 live!
    expect(mgr.deleteProfile(firstId)).toBe(true);
    expect(mgr.getActiveProfileId()).toBe(second.id);
    expect(inspectRs1Saves(storage, { swfPathMatch: PATHS.rs1SwfPath }).bestScore).toBe(9_900);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(250_000);

    // Clearing RS2 on active profile
    mgr.clearActiveProfileGame('rs2');
    expect(mgr.getActiveProfile().rs2Bundle).toBeNull();
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).hasSaveData).toBe(false);
    expect(inspectRs1Saves(storage, { swfPathMatch: PATHS.rs1SwfPath }).bestScore).toBe(9_900);
  });

  it('exports and imports profile envelopes cleanly and rejects invalid payloads atomically', () => {
    const storageA = new MemoryStorage();
    const mgrA = new PlayerProfileManager(storageA, PATHS);
    const idA = mgrA.getActiveProfileId();

    mgrA.renameProfile(idA, 'Duke Export', 'gold');
    mgrA.updateActivePreferences({
      lastGame: 'rs1',
      widescreen: true,
      keybindsJson: '{"v":1}',
      visualFilter: 'retro',
      ambientVfx: false,
    });
    mgrA.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 12_500 }));
    mgrA.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'));

    const envelope = mgrA.exportProfile(idA);
    expect(envelope.format).toBe('rogue-soul-profile');
    expect(envelope.schemaVersion).toBe(2);
    expect(envelope.profile.name).toBe('Duke Export');
    expect(envelope.profile.avatar).toBe('gold');
    expect(envelope.profile.rs1Bundle?.game).toBe('rogue-soul-1');
    expect(envelope.profile.rs2Bundle?.game).toBe('rogue-soul-2');

    // Importing into same manager creates a new non-colliding ID without overwriting original
    const duplicate = mgrA.importProfile(envelope);
    expect(duplicate.id).not.toBe(idA);
    expect(duplicate.name).toBe('Duke Export');
    expect(mgrA.listProfiles()).toHaveLength(2);

    // Importing into a fresh storage preserves original ID cleanly and can be switched to
    const storageB = new MemoryStorage();
    const mgrB = new PlayerProfileManager(storageB, PATHS);
    const restored = mgrB.importProfile({
      ...envelope,
      profile: { ...envelope.profile, id: 'custom-imported-id' },
    });
    expect(restored.id).toBe('custom-imported-id');

    mgrB.switchProfile(restored.id);
    expect(inspectRs1Saves(storageB, { swfPathMatch: PATHS.rs1SwfPath }).bestScore).toBe(12_500);
    expect(inspectRuffleSaves(storageB, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(25_000);
    expect(mgrB.getActiveProfile().preferences).toEqual({
      lastGame: 'rs1',
      widescreen: true,
      keybindsJson: '{"v":1}',
      visualFilter: 'retro',
      ambientVfx: false,
      ambientVfxIntensity: 'off',
      highContrast: false,
      inputDisplay: false,
      uiSfx: false,
      gamepadDeadzone: DEFAULT_GAMEPAD_DEADZONE,
    });

    // Importing a minimal envelope without avatar, id, or timestamps fills clean defaults
    const minimalImported = mgrB.importProfile({
      format: 'rogue-soul-profile',
      schemaVersion: 2,
      exportedAt: '2026-01-01T00:00:00.000Z',
      profile: {
        name: 'Minimal Hero',
        rs1Bundle: null,
        rs2Bundle: null,
      },
    });
    expect(minimalImported.avatar).toBe('rogue');
    expect(minimalImported.createdAt.length).toBeGreaterThan(0);
    expect(minimalImported.updatedAt.length).toBeGreaterThan(0);
    // Exporting an inactive profile works without syncing active live data into it
    const inactiveExport = mgrB.exportProfile(minimalImported.id);
    expect(inactiveExport.profile.name).toBe('Minimal Hero');

    // Reject invalid envelopes and cross-game bundles atomically
    const beforeCount = mgrB.listProfiles().length;
    expect(() => mgrB.importProfile(null)).toThrow(/JSON object/);
    expect(() => mgrB.importProfile({ format: 'wrong', schemaVersion: 2, profile: {} })).toThrow(/format/);
    expect(() =>
      mgrB.importProfile({ format: 'rogue-soul-profile', schemaVersion: 99, profile: {} }),
    ).toThrow(/schemaVersion/);
    expect(() =>
      mgrB.importProfile({ format: 'rogue-soul-profile', schemaVersion: 2, profile: null }),
    ).toThrow(/missing a profile/);
    expect(() =>
      mgrB.importProfile({
        format: 'rogue-soul-profile',
        schemaVersion: 2,
        profile: { name: '   ' },
      }),
    ).toThrow(/non-empty name/);
    expect(() =>
      mgrB.importProfile({
        format: 'rogue-soul-profile',
        schemaVersion: 2,
        profile: { name: 'Bad Avatar', avatar: 'alien' as ProfileAvatar },
      }),
    ).toThrow(/Invalid profile avatar/);

    const badCrossGameEnvelope: ProfileExportEnvelope = {
      format: 'rogue-soul-profile',
      schemaVersion: 2,
      exportedAt: '2026-01-01T00:00:00.000Z',
      profile: {
        ...envelope.profile,
        rs1Bundle: buildPresetSaveBundle('allSkills'), // Wrong game in rs1Bundle!
      },
    };
    expect(() => mgrB.importProfile(badCrossGameEnvelope)).toThrow(/game mismatch/);
    expect(mgrB.listProfiles()).toHaveLength(beforeCount);

    // Reject wrong game in applyBundleToActiveProfile atomically
    expect(() =>
      mgrB.applyBundleToActiveProfile('rs1', buildPresetSaveBundle('allSkills')),
    ).toThrow(/game mismatch/);
    expect(() => mgrB.exportProfile('missing-id')).toThrow(/not found/);
    expect(() => mgrB.switchProfile('missing-id')).toThrow(/not found/);
    expect(() => mgrB.renameProfile('missing-id', 'x')).toThrow(/not found/);
  });

  it('recovers cleanly from corrupted rs2_web_profiles_v2 JSON and invalid embedded entries', () => {
    const storage = new MemoryStorage();
    storage.setItem(PROFILES_STORAGE_KEY, '{corrupt json');
    const mgr = new PlayerProfileManager(storage, PATHS);
    expect(mgr.getActiveProfile().name).toBe('Duke');

    // Empty profiles array falls back cleanly
    storage.setItem(
      PROFILES_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 2, activeProfileId: 'x', profiles: [] }),
    );
    expect(mgr.getActiveProfile().name).toBe('Duke');

    // Partially malformed profiles array sanitizes cleanly
    storage.setItem(
      PROFILES_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        activeProfileId: 'nonexistent',
        profiles: [
          'invalid-entry',
          {
            id: 'dup',
            name: 'Valid Hero',
            avatar: 'unknown',
            rs1Bundle: { broken: true },
            rs2Bundle: null,
            preferences: 'bad',
          },
          {
            id: 'dup',
            name: '',
            avatar: 'knight',
          },
        ],
      }),
    );

    const list = mgr.listProfiles();
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe('dup');
    expect(list[0].isActive).toBe(true);
    expect(list[0].avatar).toBe('rogue');
    expect(list[0].rs1HasData).toBe(false);
    expect(list[1].id).not.toBe('dup');
    expect(list[1].name).toBe('Player 2');
    expect(list[1].avatar).toBe('knight');
  });

  it('handles edge cases across bundle sync, settings-only bundles, empty deletions, and malformed inputs', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const firstId = mgr.getActiveProfileId();

    // Non-alphanumeric profile name uses generic 'profile' ID prefix; invalid avatar falls back to 'rogue'
    const symbolProfile = mgr.createProfile('!!!', 'invalid-avatar' as ProfileAvatar);
    expect(symbolProfile.id).toBe('profile-1');
    expect(symbolProfile.avatar).toBe('rogue');

    // Invalid avatar on renameProfile leaves existing avatar unchanged
    mgr.renameProfile(symbolProfile.id, 'Renamed', 'bogus' as ProfileAvatar);
    const afterRename = mgr.listProfiles().find((p) => p.id === symbolProfile.id)!;
    expect(afterRename.name).toBe('Renamed');
    expect(afterRename.avatar).toBe('rogue');

    // updateActivePreferences supports clearing keybindsJson to null and ignores invalid values
    mgr.updateActivePreferences({ keybindsJson: '{"v":1}' });
    mgr.updateActivePreferences({
      lastGame: 'invalid' as 'rs1',
      keybindsJson: null,
    });
    expect(mgr.getActiveProfile().preferences.keybindsJson).toBeNull();
    expect(mgr.getActiveProfile().preferences.lastGame).toBe('rs2');

    // Settings-only RS1 bundle keeps validated bundle when gameEntries is empty
    const settingsOnlyRs1: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-1',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: '',
      entries: {
        '#gameSettings': makeSolB64('gameSettings', { quality: 'high', currentLanguage: 'en', muted: false }),
      },
    };
    mgr.applyBundleToActiveProfile('rs1', settingsOnlyRs1);
    expect(mgr.getActiveProfile().rs1Bundle?.entries['#gameSettings']).toBeDefined();

    // Sync with different key count vs same key count with updated payload
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('fresh'));
    mgr.syncLiveToActiveProfile('rs2'); // Identical -> clean no-op
    importRuffleSaveBundle(
      storage,
      applySavePatchToBundle(buildPresetSaveBundle('fresh'), { soulons: 1234 }),
      PATHS.rs2Prefix,
      'rs2',
    );
    mgr.syncLiveToActiveProfile('rs2'); // Same key count, mutated value -> updates bundle
    expect(mgr.listProfiles().find((p) => p.id === firstId)?.rs2Soulons).toBe(1234);

    // Deleting active profile when next profile has null RS1 & RS2 bundles clears live storage cleanly
    expect(mgr.deleteProfile(firstId)).toBe(true);
    expect(mgr.getActiveProfileId()).toBe(symbolProfile.id);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).hasSaveData).toBe(false);

    // Non-object & missing-profiles raw store states reset safely
    storage.setItem(PROFILES_STORAGE_KEY, '123');
    expect(mgr.getActiveProfile().name).toBe('Duke');

    storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify({ schemaVersion: 2 }));
    expect(mgr.getActiveProfile().name).toBe('Duke');

    // Invalid rs2Bundle inside importProfile rejects atomically without adding a profile
    const countBefore = mgr.listProfiles().length;
    expect(() =>
      mgr.importProfile({
        format: 'rogue-soul-profile',
        schemaVersion: 2,
        exportedAt: '2026-01-01T00:00:00.000Z',
        profile: {
          name: 'Corrupt RS2',
          rs1Bundle: null,
          rs2Bundle: makeRs1Bundle({ bestScore: 100 }),
        },
      }),
    ).toThrow(/game mismatch/);
    expect(mgr.listProfiles()).toHaveLength(countBefore);
  });

  it('persists visualFilter & ambientVfx per profile and sanitizes legacy/invalid visual preferences', () => {
    const storage = new MemoryStorage();
    // Simulate a legacy v2 stored profile that predates visualFilter & ambientVfx fields
    storage.setItem(
      PROFILES_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        activeProfileId: 'legacy-hero',
        profiles: [
          {
            id: 'legacy-hero',
            name: 'Legacy Hero',
            avatar: 'rogue',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            rs1Bundle: null,
            rs2Bundle: null,
            preferences: {
              lastGame: 'rs1',
              widescreen: false,
              keybindsJson: null,
            },
          },
          {
            id: 'invalid-prefs-hero',
            name: 'Invalid Visuals',
            avatar: 'knight',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            rs1Bundle: null,
            rs2Bundle: null,
            preferences: {
              lastGame: 'rs2',
              widescreen: true,
              keybindsJson: null,
              visualFilter: 'sepia-invalid',
              ambientVfx: 'yes',
            },
          },
        ],
      }),
    );

    const mgr = new PlayerProfileManager(storage, PATHS);
    expect(mgr.getActiveProfile().preferences).toEqual({
      lastGame: 'rs1',
      widescreen: false,
      keybindsJson: null,
      visualFilter: 'off',
      ambientVfx: true,
      ambientVfxIntensity: 'subtle',
      highContrast: false,
      inputDisplay: false,
      uiSfx: false,
      gamepadDeadzone: DEFAULT_GAMEPAD_DEADZONE,
    });

    expect(MIN_GAMEPAD_DEADZONE).toBe(0.1);
    expect(MAX_GAMEPAD_DEADZONE).toBe(0.5);
    expect(clampGamepadDeadzone(0.02)).toBe(0.1);
    expect(clampGamepadDeadzone(0.95)).toBe(0.5);
    expect(clampGamepadDeadzone(0.276)).toBe(0.28);
    expect(clampGamepadDeadzone(Number.NaN)).toBe(DEFAULT_GAMEPAD_DEADZONE);

    mgr.updateActivePreferences({ gamepadDeadzone: 0.01 });
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.1);
    mgr.updateActivePreferences({ gamepadDeadzone: 0.85 });
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.5);
    mgr.updateActivePreferences({ gamepadDeadzone: Number.NaN });
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.5);
    mgr.updateActivePreferences({ gamepadDeadzone: 0.25 });
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.25);

    const invalidHeroSummary = mgr.listProfiles().find((p) => p.id === 'invalid-prefs-hero')!;
    expect(invalidHeroSummary.preferences.visualFilter).toBe('off');
    expect(invalidHeroSummary.preferences.ambientVfx).toBe(true);

    // Cycle through all valid presets and verify invalid patches are ignored
    for (const preset of VALID_VISUAL_FILTERS) {
      mgr.updateActivePreferences({ visualFilter: preset });
      expect(mgr.getActiveProfile().preferences.visualFilter).toBe(preset);
    }
    mgr.updateActivePreferences({
      visualFilter: 'crt-bogus' as VisualFilterPreset,
      ambientVfx: false,
      uiSfx: true,
    });
    expect(mgr.getActiveProfile().preferences.visualFilter).toBe('night');
    expect(mgr.getActiveProfile().preferences.ambientVfx).toBe(false);
    expect(mgr.getActiveProfile().preferences.uiSfx).toBe(true);

    // Re-instantiating manager reloads persisted visual preferences cleanly
    const reloadedMgr = new PlayerProfileManager(storage, PATHS);
    expect(reloadedMgr.getActiveProfile().preferences.visualFilter).toBe('night');
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfx).toBe(false);
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfxIntensity).toBe('off');
    expect(reloadedMgr.getActiveProfile().preferences.highContrast).toBe(false);
    expect(reloadedMgr.getActiveProfile().preferences.uiSfx).toBe(true);
    expect(reloadedMgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.25);

    // Cycle ambientVfxIntensity & highContrast, verify legacy ambientVfx boolean stays synced
    for (const intensity of VALID_AMBIENT_VFX_INTENSITIES) {
      reloadedMgr.updateActivePreferences({ ambientVfxIntensity: intensity });
      expect(reloadedMgr.getActiveProfile().preferences.ambientVfxIntensity).toBe(intensity);
      expect(reloadedMgr.getActiveProfile().preferences.ambientVfx).toBe(intensity !== 'off');
    }
    // Invalid intensity ignored; boolean ambientVfx: true preserves 'vivid', false drops to 'off', true from 'off' restores 'subtle'
    reloadedMgr.updateActivePreferences({
      ambientVfxIntensity: 'nuclear' as AmbientVfxIntensity,
      highContrast: true,
    });
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfxIntensity).toBe('vivid');
    expect(reloadedMgr.getActiveProfile().preferences.highContrast).toBe(true);

    reloadedMgr.updateActivePreferences({ ambientVfx: true });
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfxIntensity).toBe('vivid');
    reloadedMgr.updateActivePreferences({ ambientVfx: false });
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfxIntensity).toBe('off');
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfx).toBe(false);
    reloadedMgr.updateActivePreferences({ ambientVfx: true });
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfxIntensity).toBe('subtle');
    expect(reloadedMgr.getActiveProfile().preferences.ambientVfx).toBe(true);

    // Legacy migration: ambientVfx: false without ambientVfxIntensity -> 'off'; ambientVfx: true -> 'subtle'; invalid highContrast -> false
    const migrationStorage = new MemoryStorage();
    migrationStorage.setItem(
      PROFILES_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        activeProfileId: 'legacy-off',
        profiles: [
          {
            id: 'legacy-off',
            name: 'Legacy Off',
            avatar: 'rogue',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            rs1Bundle: null,
            rs2Bundle: null,
            preferences: {
              lastGame: 'rs2',
              widescreen: true,
              keybindsJson: null,
              visualFilter: 'off',
              ambientVfx: false,
              highContrast: 'yes',
              inputDisplay: 'yes',
            },
          },
          {
            id: 'legacy-on',
            name: 'Legacy On',
            avatar: 'gold',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            rs1Bundle: null,
            rs2Bundle: null,
            preferences: {
              lastGame: 'rs1',
              widescreen: true,
              keybindsJson: null,
              visualFilter: 'torchlight',
              ambientVfx: true,
              ambientVfxIntensity: 'invalid-level',
              highContrast: true,
              inputDisplay: true,
            },
          },
        ],
      }),
    );

    const migrated = new PlayerProfileManager(migrationStorage, PATHS);
    expect(migrated.getActiveProfile().preferences.ambientVfxIntensity).toBe('off');
    expect(migrated.getActiveProfile().preferences.ambientVfx).toBe(false);
    expect(migrated.getActiveProfile().preferences.highContrast).toBe(false);
    expect(migrated.getActiveProfile().preferences.inputDisplay).toBe(false);

    const legacyOn = migrated.listProfiles().find((p) => p.id === 'legacy-on')!;
    expect(legacyOn.preferences.ambientVfxIntensity).toBe('subtle');
    expect(legacyOn.preferences.ambientVfx).toBe(true);
    expect(legacyOn.preferences.highContrast).toBe(true);
    expect(legacyOn.preferences.inputDisplay).toBe(true);
  });

  it('maintains rolling save backups (max 3 per game per profile), auto-captures before overwrite/clear, and restores cleanly', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const activeId = mgr.getActiveProfileId();

    expect(MAX_ROLLING_BACKUPS_PER_GAME).toBe(3);

    // Empty save returns null backup cleanly
    expect(mgr.createRollingBackup('rs2', 'Quick-Save')).toBeNull();
    expect(mgr.listRollingBackups()).toEqual([]);

    // Populate RS2 save & create 4 backups -> rolling window keeps only latest 3
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('fresh'));
    const b1 = mgr.createRollingBackup('rs2', 'First backup');
    expect(b1).not.toBeNull();

    // Overwrite with allSkills auto-captures a rolling backup before applying
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'), 'Before All Skills');
    const b2 = mgr.createRollingBackup('rs2', 'After All Skills');
    expect(b2).not.toBeNull();

    // Overwrite with bossRush auto-captures another backup -> total stays capped at 3!
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('bossRush'), 'Before Boss Rush');
    const rs2Backups = mgr.listRollingBackups(activeId, 'rs2');
    expect(rs2Backups).toHaveLength(3);
    expect(rs2Backups[0].reason).toBe('Before Boss Rush');
    expect(rs2Backups[1].reason).toBe('After All Skills');
    expect(rs2Backups[2].reason).toBe('Before All Skills');

    // Blank reason sanitizes to 'Manual backup'
    const blankReason = mgr.createRollingBackup('rs2', '   ');
    expect(blankReason?.reason).toBe('Manual backup');

    // RS1 backups have their own independent cap of 3
    mgr.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 4_200 }));
    const rs1Bk = mgr.createRollingBackup('rs1', 'RS1 Quick-Save');
    expect(rs1Bk).not.toBeNull();
    expect(mgr.listRollingBackups(activeId, 'rs1')).toHaveLength(1);
    expect(mgr.listRollingBackups(activeId)).toHaveLength(4); // 3 RS2 + 1 RS1

    // Clearing RS2 auto-captures the pre-clear save, and restoring brings it back live!
    mgr.clearActiveProfileGame('rs2');
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).hasSaveData).toBe(false);
    const preClearBackup = mgr.listRollingBackups(activeId, 'rs2')[0];
    expect(preClearBackup.reason).toBe('Before save clear');

    mgr.restoreRollingBackup(preClearBackup.id);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(50_000);

    // Restoring an RS1 backup on an inactive profile updates that profile without touching active live saves
    const second = mgr.createProfile('Runner', 'assassin');
    mgr.switchProfile(second.id);
    mgr.restoreRollingBackup(rs1Bk!.id);
    expect(mgr.listProfiles().find((p) => p.id === activeId)?.rs1BestScore).toBe(4_200);
    expect(inspectRs1Saves(storage, { swfPathMatch: PATHS.rs1SwfPath }).hasSaveData).toBe(false);

    // Delete individual backup and verify unknown IDs fail safely
    expect(mgr.deleteRollingBackup(rs1Bk!.id)).toBe(true);
    expect(mgr.deleteRollingBackup('nonexistent-bk')).toBe(false);
    expect(() => mgr.restoreRollingBackup('nonexistent-bk')).toThrow(/not found/);

    // Deleting a profile prunes its rolling backups cleanly
    expect(mgr.deleteProfile(activeId)).toBe(true);
    expect(mgr.listRollingBackups(activeId)).toEqual([]);

    // Sanitizes malformed rollingBackups entries stored in raw JSON
    const currentId = mgr.getActiveProfileId();
    const raw = JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!) as Record<string, unknown>;
    raw.rollingBackups = [
      'bad-entry',
      { id: 'x1', profileId: currentId, game: 'invalid', bundle: buildPresetSaveBundle('fresh') },
      { id: 'x2', profileId: 'missing-profile', game: 'rs2', bundle: buildPresetSaveBundle('fresh') },
      { id: 'x3', profileId: currentId, game: 'rs2', bundle: { corrupt: true } },
      { id: '', profileId: currentId, game: 'rs2', reason: 123, createdAt: '', bundle: buildPresetSaveBundle('fresh') },
      { id: 'valid-bk', profileId: currentId, game: 'rs2', reason: 'Valid', createdAt: '2026-01-01T00:00:00.000Z', bundle: buildPresetSaveBundle('allSkills') },
    ];
    storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(raw));

    const sanitized = mgr.listRollingBackups(currentId, 'rs2');
    expect(sanitized).toHaveLength(2);
    expect(sanitized[0].reason).toBe('Manual backup');
    expect(sanitized[1].id).toBe('valid-bk');
  });

  it('auto-evicts oldest rolling backups on QuotaExceededError (preferring inactive profiles) and re-throws when unrecoverable', () => {
    // Verify cross-browser quota error classifier
    expect(isQuotaExceededError(null)).toBe(false);
    expect(isQuotaExceededError('QuotaExceededError')).toBe(false);
    expect(isQuotaExceededError(new Error('Generic failure'))).toBe(false);
    const domQuota = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
    expect(isQuotaExceededError(domQuota)).toBe(true);
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: 1014 })).toBe(true);

    class QuotaBoundedStorage extends MemoryStorage {
      maxValueLength = Number.POSITIVE_INFINITY;
      forceError: unknown = null;

      override setItem(key: string, value: string): void {
        if (this.forceError !== null) {
          throw this.forceError;
        }
        if (key === PROFILES_STORAGE_KEY && value.length > this.maxValueLength) {
          const err = Object.assign(new Error('Storage quota exceeded'), {
            name: 'QuotaExceededError',
            code: 22,
          });
          throw err;
        }
        super.setItem(key, value);
      }
    }

    const storage = new QuotaBoundedStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const alphaId = mgr.getActiveProfileId();

    // Populate Alpha with RS2 save + 2 rolling backups
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'));
    const alphaOld = mgr.createRollingBackup('rs2', 'Alpha Old')!;
    const alphaNew = mgr.createRollingBackup('rs2', 'Alpha New')!;

    // Create Beta, switch to Beta, and populate RS2 save + 2 rolling backups
    const beta = mgr.createProfile('Beta', 'assassin');
    mgr.switchProfile(beta.id);
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('bossRush'));
    const betaOld = mgr.createRollingBackup('rs2', 'Beta Old')!;
    const betaNew = mgr.createRollingBackup('rs2', 'Beta New')!;

    const currentPayloadLen = storage.getItem(PROFILES_STORAGE_KEY)!.length;
    expect(mgr.listRollingBackups(alphaId, 'rs2').map((b) => b.id)).toEqual([
      alphaNew.id,
      alphaOld.id,
    ]);
    expect(mgr.listRollingBackups(beta.id, 'rs2').map((b) => b.id)).toEqual([
      betaNew.id,
      betaOld.id,
    ]);

    // Cap quota just below current payload length so saving triggers eviction of Alpha's oldest backup FIRST
    storage.maxValueLength = currentPayloadLen - 500;
    mgr.updateActivePreferences({ visualFilter: 'torchlight' });

    expect(mgr.getActiveProfile().preferences.visualFilter).toBe('torchlight');
    // Inactive Alpha's oldest backup must be evicted while active Beta's backups stay intact!
    const alphaAfterOne = mgr.listRollingBackups(alphaId, 'rs2');
    expect(alphaAfterOne.map((b) => b.id)).toEqual([alphaNew.id]);
    expect(mgr.listRollingBackups(beta.id, 'rs2').map((b) => b.id)).toEqual([
      betaNew.id,
      betaOld.id,
    ]);

    // Tighten quota so ALL inactive backups + active Beta's oldest backup must be evicted,
    // while keeping Beta's newest backup and both profiles' actual saves 100% intact.
    const stateWithOnlyBetaNew = JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!) as {
      rollingBackups: Array<{ id: string }>;
    };
    stateWithOnlyBetaNew.rollingBackups = stateWithOnlyBetaNew.rollingBackups.filter(
      (b) => b.id === betaNew.id,
    );
    storage.maxValueLength = JSON.stringify(stateWithOnlyBetaNew).length + 40;
    mgr.updateActivePreferences({ visualFilter: 'night' });

    expect(mgr.getActiveProfile().preferences.visualFilter).toBe('night');
    expect(mgr.listRollingBackups(alphaId, 'rs2')).toEqual([]);
    expect(mgr.listRollingBackups(beta.id, 'rs2').map((b) => b.id)).toEqual([betaNew.id]);
    // Both profiles' live/stored saves survive eviction untouched!
    expect(mgr.listProfiles().find((p) => p.id === alphaId)?.rs2HasData).toBe(true);
    expect(mgr.listProfiles().find((p) => p.id === beta.id)?.rs2Soulons).toBe(50_000);

    // If even 1 rolling backup exceeds quota, createRollingBackup evicts all backups and returns null safely
    const stateWithoutAnyBackups = JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!) as {
      rollingBackups: unknown[];
    };
    stateWithoutAnyBackups.rollingBackups = [];
    storage.maxValueLength = JSON.stringify(stateWithoutAnyBackups).length + 40;
    expect(mgr.createRollingBackup('rs2', 'Too Large To Keep')).toBeNull();
    expect(mgr.listRollingBackups(beta.id, 'rs2')).toEqual([]);

    // Non-quota errors re-throw immediately without evicting backups
    storage.maxValueLength = Number.POSITIVE_INFINITY;
    const kept = mgr.createRollingBackup('rs2', 'Must Survive Non-Quota Error')!;
    expect(kept).not.toBeNull();
    storage.forceError = new Error('SecurityError: storage disabled');
    expect(() => mgr.updateActivePreferences({ ambientVfx: false })).toThrow(/SecurityError/);
    storage.forceError = null;
    expect(mgr.listRollingBackups(beta.id, 'rs2').map((b) => b.id)).toEqual([kept.id]);

    // Unrecoverable full storage (0 rolling backups left) re-throws QuotaExceededError cleanly
    storage.maxValueLength = 10;
    expect(() => mgr.updateActivePreferences({ ambientVfx: false })).toThrow(/quota/i);
  });

  it('covers malformed storage sanitization, differing key-count syncs, symbol-only slugs, and settings-only bundles', () => {
    // 1. Corrupted store with non-string id/name/activeProfileId/preferences/rollingBackup fields
    const storage = new MemoryStorage();
    const validRs2 = buildPresetSaveBundle('fresh');
    storage.setItem(
      PROFILES_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        activeProfileId: 999,
        profiles: [
          {
            id: 42,
            name: null,
            avatar: 'rogue',
            createdAt: '',
            updatedAt: '',
            rs1Bundle: null,
            rs2Bundle: validRs2,
            preferences: {
              lastGame: 99,
              widescreen: 'yes',
              keybindsJson: 123,
              visualFilter: 'off',
              ambientVfx: true,
            },
          },
        ],
        rollingBackups: [
          {
            id: 123,
            profileId: 456,
            game: 'rs2',
            bundle: validRs2,
          },
          {
            id: 789,
            profileId: 'profile-player-1-1',
            game: 'rs2',
            reason: 'Non-string ID backup',
            createdAt: '2026-01-01T00:00:00.000Z',
            bundle: validRs2,
          },
        ],
      }),
    );

    const mgr = new PlayerProfileManager(storage, PATHS);
    const active = mgr.getActiveProfile();
    expect(active.name).toBe('Player 1');
    expect(active.preferences.lastGame).toBe('rs2');
    expect(active.preferences.widescreen).toBe(true);
    expect(mgr.listRollingBackups(active.id, 'rs2')).toHaveLength(1);

    // 2. Symbol-only profile names generate unique `profile-N` fallback IDs
    const sym1 = mgr.createProfile('!!!', 'knight');
    const sym2 = mgr.createProfile('@@@', 'mage');
    expect(sym1.id).toBe('profile-1');
    expect(sym2.id).toBe('profile-2');

    // 3. Differing live key counts trigger entriesEqual false path in syncLiveToActiveProfile
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'));
    storage.removeItem(`${PATHS.rs2Prefix}#interface/buttonGroupscostumes`);
    mgr.syncLiveToActiveProfile('rs2');
    expect(Object.keys(mgr.getActiveProfile().rs2Bundle!.entries)).not.toContain(
      '#interface/buttonGroupscostumes',
    );

    // 4. Applying a settings-only bundle preserves validated entries cleanly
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
    mgr.applyBundleToActiveProfile('rs2', settingsOnly);
    expect(mgr.getActiveProfile().rs2Bundle?.entries['#settings/gameSettings']).toBeDefined();

    // 5. Legacy v1 migration with invalid activeSlot & non-string/blank slot labels
    const legacyStorage = new MemoryStorage();
    legacyStorage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 99,
        slots: {
          '1': { label: 123, updatedAt: '', bundle: validRs2 },
          '2': { label: '   ', updatedAt: '2026-01-01T00:00:00.000Z', bundle: validRs2 },
          '3': { label: 'Slot Three', updatedAt: '2026-01-01T00:00:00.000Z', bundle: null },
        },
      }),
    );
    const migrated1 = new PlayerProfileManager(legacyStorage, PATHS);
    expect(migrated1.listProfiles().map((p) => p.name)).toEqual(['Slot 1', 'Slot 2']);

    // Legacy v1 migration with activeSlot === 3
    const legacyStorage3 = new MemoryStorage();
    legacyStorage3.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 3,
        slots: {
          '3': { label: 'Third Hero', updatedAt: '2026-01-01T00:00:00.000Z', bundle: null },
        },
      }),
    );
    const migrated3 = new PlayerProfileManager(legacyStorage3, PATHS);
    expect(migrated3.getActiveProfile().name).toBe('Third Hero');
  });

  it('snapshots prefix-less live SharedObject keys cleanly without breaking sourcePrefix detection', () => {
    const storage = new MemoryStorage();
    const validRs2 = buildPresetSaveBundle('allSkills');
    // Seed a prefix-less RS2 key directly (e.g., "#sgrg2/ressource")
    storage.setItem('#sgrg2/ressource', validRs2.entries['#sgrg2/ressource']);

    const mgr = new PlayerProfileManager(storage, PATHS);
    const active = mgr.getActiveProfile();
    expect(active.rs2Bundle).not.toBeNull();
    expect(active.rs2Bundle?.entries['#sgrg2/ressource']).toBe(validRs2.entries['#sgrg2/ressource']);
    expect(active.rs2Bundle?.sourcePrefix).toBe(PATHS.rs2Prefix);
  });

  it('synthesizes an active profile slot cleanly when legacy v1 activeSlot entry is corrupt', () => {
    // Case 1: activeSlot points to corrupt slot and all other slots are empty -> synthesizes Slot 2
    const emptyLegacy = new MemoryStorage();
    emptyLegacy.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 2,
        slots: {
          '1': { label: 'Slot 1', bundle: null },
          '2': 'corrupt-active-slot',
          '3': { label: 'Slot 3', bundle: null },
        },
      }),
    );
    const mgr1 = new PlayerProfileManager(emptyLegacy, PATHS);
    expect(mgr1.listProfiles()).toHaveLength(1);
    expect(mgr1.getActiveProfile().name).toBe('Slot 2');

    // Case 2: activeSlot points to corrupt slot while Slot 1 has valid RS2 data -> preserves both
    const nonActiveLegacy = new MemoryStorage();
    nonActiveLegacy.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        activeSlot: 2,
        slots: {
          '1': { label: 'Surviving Slot', updatedAt: '2026-01-01T00:00:00.000Z', bundle: buildPresetSaveBundle('bossRush') },
          '2': 'corrupt-active-slot',
        },
      }),
    );
    const mgr2 = new PlayerProfileManager(nonActiveLegacy, PATHS);
    const list2 = mgr2.listProfiles();
    expect(list2).toHaveLength(2);
    expect(list2[0].name).toBe('Surviving Slot');
    expect(list2[0].rs2Soulons).toBe(50_000);
    expect(mgr2.getActiveProfile().name).toBe('Slot 2');
  });

  it('captures rolling backups and clears games using stored profile bundles when live storage was wiped', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    mgr.applyBundleToActiveProfile('rs1', makeRs1Bundle({ bestScore: 6_500 }));
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'));

    // Wipe only live Ruffle keys directly from storage so snapshotLiveBundle returns null
    const keysToWipe: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k !== PROFILES_STORAGE_KEY) {
        keysToWipe.push(k);
      }
    }
    for (const k of keysToWipe) {
      storage.removeItem(k);
    }

    // createRollingBackup falls back cleanly to active.rs1Bundle / active.rs2Bundle
    const rs1Snap = mgr.createRollingBackup('rs1', 'From stored RS1');
    const rs2Snap = mgr.createRollingBackup('rs2', 'From stored RS2');
    expect(rs1Snap).not.toBeNull();
    expect(rs2Snap).not.toBeNull();

    // clearActiveProfileGame also falls back cleanly to stored bundles before clearing
    mgr.clearActiveProfileGame('rs1');
    mgr.clearActiveProfileGame('rs2');
    expect(mgr.getActiveProfile().rs1Bundle).toBeNull();
    expect(mgr.getActiveProfile().rs2Bundle).toBeNull();
    expect(mgr.listRollingBackups(mgr.getActiveProfileId(), 'rs1').length).toBeGreaterThanOrEqual(2);
    expect(mgr.listRollingBackups(mgr.getActiveProfileId(), 'rs2').length).toBeGreaterThanOrEqual(2);
  });

  it('restores and deletes rolling backups for an inactive profile without mutating live storage', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const firstId = mgr.getActiveProfileId();
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('allSkills'));
    const snap = mgr.createRollingBackup('rs2', 'First Profile Checkpoint')!;
    expect(snap).not.toBeNull();

    const second = mgr.createProfile('Second', 'assassin');
    mgr.switchProfile(second.id);
    mgr.applyBundleToActiveProfile('rs2', buildPresetSaveBundle('maxed100'));

    // Restore snapshot belonging to inactive first profile -> live storage stays maxed100 (250k)
    mgr.restoreRollingBackup(snap.id);
    expect(inspectRuffleSaves(storage, { swfPathMatch: PATHS.rs2SwfPath }).soulons).toBe(250_000);
    expect(mgr.deleteRollingBackup(snap.id)).toBe(true);
    expect(mgr.deleteRollingBackup('nonexistent-backup-id')).toBe(false);
    expect(mgr.listRollingBackups(firstId, 'rs2').some((b) => b.id === snap.id)).toBe(false);
  });

  it('persists and clamps gamepadDeadzone and uiSfx across profile updates and switches', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const firstId = mgr.getActiveProfileId();
    mgr.updateActivePreferences({ gamepadDeadzone: 0.99, uiSfx: true });
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.5);
    expect(mgr.getActiveProfile().preferences.uiSfx).toBe(true);

    const second = mgr.createProfile('Silent Pad', 'knight');
    mgr.switchProfile(second.id);
    mgr.updateActivePreferences({ gamepadDeadzone: 0.01, uiSfx: false });
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.1);
    expect(mgr.getActiveProfile().preferences.uiSfx).toBe(false);

    mgr.switchProfile(firstId);
    expect(mgr.getActiveProfile().preferences.gamepadDeadzone).toBe(0.5);
    expect(mgr.getActiveProfile().preferences.uiSfx).toBe(true);
  });

  it('prevents deleting the sole remaining profile and switches active profile when deleting current active', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const initialId = mgr.getActiveProfileId();
    expect(mgr.deleteProfile(initialId)).toBe(false);

    const second = mgr.createProfile('Backup Hero', 'gold');
    mgr.switchProfile(second.id);
    expect(mgr.deleteProfile(second.id)).toBe(true);
    expect(mgr.getActiveProfileId()).toBe(initialId);
    expect(mgr.listProfiles()).toHaveLength(1);
  });

  it('assigns unique profile IDs when importing duplicate profile exports repeatedly', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    const envelope = mgr.exportProfile(mgr.getActiveProfileId());

    const copy1 = mgr.importProfile(envelope);
    const copy2 = mgr.importProfile(envelope);
    expect(copy1.id).not.toBe(mgr.getActiveProfileId());
    expect(copy2.id).not.toBe(copy1.id);
    expect(mgr.listProfiles()).toHaveLength(3);
  });

  it('throws cleanly when requesting or renaming a non-existent profile ID', () => {
    const storage = new MemoryStorage();
    const mgr = new PlayerProfileManager(storage, PATHS);
    expect(() => mgr.switchProfile('missing-id')).toThrow(/not found/i);
    expect(() => mgr.renameProfile('missing-id', 'Ghost')).toThrow(/not found/i);
    expect(() => mgr.exportProfile('missing-id')).toThrow(/not found/i);
  });
});
