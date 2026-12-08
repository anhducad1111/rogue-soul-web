/**
 * Unit tests for Full-Collection Backup & Restore (`collectionBackup.ts`),
 * verifying 5-section round-trips, strict atomic validation, live Ruffle
 * hydration, and storage quota rollback.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  COLLECTION_BACKUP_FORMAT,
  COLLECTION_BACKUP_SCHEMA_VERSION,
  exportCollectionBackup,
  importCollectionBackup,
  OST_FAVORITES_STORAGE_KEY,
  parseCollectionBackup,
  serializeCollectionBackup,
} from '../collectionBackup';
import { KeyRemapper, WEB_KEYBINDS_STORAGE_KEY } from '../keyRemapper';
import {
  PlayerProfileManager,
  PROFILES_STORAGE_KEY,
  type ProfilePaths,
} from '../profileManager';
import { buildRs1PresetSaveBundle } from '../rs1SaveBuilder';
import { inspectRs1Saves } from '../rs1SaveInspector';
import { buildPresetSaveBundle } from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import type { StorageLike } from '../slotManager';
import { importRuffleSaveBundle } from '../solCodec';
import { SPEEDRUN_STORAGE_KEY, SpeedrunTimer } from '../speedrunTimer';
import { TRAINER_LOADOUTS_STORAGE_KEY, TrainerLoadoutStore } from '../trainerPresets';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  public failOnSetKey: string | null = null;

  get length(): number {
    return this.store.size;
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys());
    return keys[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failOnSetKey === key) {
      const err = new Error('Storage quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  snapshot(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [k, v] of this.store.entries()) {
      result[k] = v;
    }
    return result;
  }
}

const TEST_PATHS: ProfilePaths = {
  rs1SwfPath: 'http://localhost:5173/game/rogue-soul-1.swf',
  rs1Prefix: 'localhost/game/rogue-soul-1.swf',
  rs2SwfPath: 'http://localhost:5173/game/rogue-soul-2.swf',
  rs2Prefix: 'localhost/game/rogue-soul-2.swf',
};

function seedPopulatedStorage(): MemoryStorage {
  const storage = new MemoryStorage();

  // 1. Live saves + Profiles + Rolling Backups
  const rs1Bundle = buildRs1PresetSaveBundle('maxed100');
  const rs2Bundle = buildPresetSaveBundle('maxed100');
  importRuffleSaveBundle(storage, rs1Bundle, TEST_PATHS.rs1SwfPath, 'rs1');
  importRuffleSaveBundle(storage, rs2Bundle, TEST_PATHS.rs2SwfPath, 'rs2');

  const manager = new PlayerProfileManager(storage, TEST_PATHS);
  manager.createProfile('Speedrunner', 'assassin');
  manager.createRollingBackup('rs2', 'Pre-boss safety');

  // 2. Custom Trainer Loadouts
  const loadoutStore = new TrainerLoadoutStore(storage);
  loadoutStore.saveCustomLoadout('Dark Zoul Lab', {
    godMode: true,
    infiniteAmmo: false,
    infiniteStamina: true,
    scrollTempo: 0.75,
    fps: 45,
  });

  // 3. Speedrun PB & Run History
  let clock = 1000;
  const timer = new SpeedrunTimer({
    initialGame: 'rs1',
    storage,
    now: () => clock,
  });
  timer.start();
  for (let i = 0; i < 6; i += 1) {
    clock += 10_000;
    timer.split();
  }

  // 4. Key Bindings
  const remapper = new KeyRemapper('wasdSpace');
  remapper.setBinding('projectile', 'KeyF');
  storage.setItem(WEB_KEYBINDS_STORAGE_KEY, remapper.serialize());

  // 5. OST Favorites
  storage.setItem(OST_FAVORITES_STORAGE_KEY, JSON.stringify(['rs2-title', 'rs1-run', 'rs2-title']));

  return storage;
}

describe('collectionBackup — export, parse, and import round-trip', () => {
  it('exports all 5 storage namespaces and restores them atomically into a clean browser', () => {
    const source = seedPopulatedStorage();
    const json = serializeCollectionBackup(source, '2026-12-09T05:10:00.000Z');
    const parsed = parseCollectionBackup(json);

    expect(parsed.format).toBe(COLLECTION_BACKUP_FORMAT);
    expect(parsed.schemaVersion).toBe(COLLECTION_BACKUP_SCHEMA_VERSION);
    expect(parsed.exportedAt).toBe('2026-12-09T05:10:00.000Z');
    expect(parsed.summary).toEqual({
      profileCount: 2,
      activeProfileName: 'Duke',
      rs1SavesCount: 1,
      rs2SavesCount: 1,
      rollingBackupCount: 1,
      customLoadoutCount: 1,
      speedrunHistoryCount: 1,
      hasSpeedrunPb: true,
      hasKeybinds: true,
      ostFavoriteCount: 2, // deduplicated
    });

    const target = new MemoryStorage();
    const summary = importCollectionBackup(target, json, TEST_PATHS);
    expect(summary).toEqual(parsed.summary);

    // Verify live Ruffle saves hydrated from restored active profile ("Duke")
    const rs1Summary = inspectRs1Saves(target);
    expect(rs1Summary.hasSaveData).toBe(true);
    expect(rs1Summary.completionPercent).toBe(100);
    const rs2Summary = inspectRuffleSaves(target);
    expect(rs2Summary.hasSaveData).toBe(true);

    // Verify all 5 namespaces load cleanly through their domain classes
    const restoredProfiles = new PlayerProfileManager(target, TEST_PATHS);
    expect(restoredProfiles.listProfiles()).toHaveLength(2);
    expect(restoredProfiles.listRollingBackups()).toHaveLength(1);

    const restoredLoadouts = new TrainerLoadoutStore(target);
    expect(restoredLoadouts.listCustomLoadouts()).toHaveLength(1);
    expect(restoredLoadouts.listCustomLoadouts()[0].name).toBe('Dark Zoul Lab');

    const restoredSpeedrun = new SpeedrunTimer({ initialGame: 'rs1', storage: target });
    expect(restoredSpeedrun.getSnapshot().personalBestMs).toBe(60_000);
    expect(restoredSpeedrun.getSnapshot().history).toHaveLength(1);

    const restoredRemapper = new KeyRemapper();
    expect(restoredRemapper.deserialize(target.getItem(WEB_KEYBINDS_STORAGE_KEY) ?? '')).toBe(true);
    expect(restoredRemapper.getBinding('projectile')).toBe('KeyF');

    expect(JSON.parse(target.getItem(OST_FAVORITES_STORAGE_KEY) ?? '[]')).toEqual([
      'rs2-title',
      'rs1-run',
    ]);
  });

  it('handles empty storage export and ignores corrupt optional keys during export', () => {
    const empty = new MemoryStorage();
    const emptyEnv = exportCollectionBackup(empty);
    expect(emptyEnv.summary).toEqual({
      profileCount: 0,
      activeProfileName: null,
      rs1SavesCount: 0,
      rs2SavesCount: 0,
      rollingBackupCount: 0,
      customLoadoutCount: 0,
      speedrunHistoryCount: 0,
      hasSpeedrunPb: false,
      hasKeybinds: false,
      ostFavoriteCount: 0,
    });

    empty.setItem(OST_FAVORITES_STORAGE_KEY, '{not-json');
    empty.setItem(WEB_KEYBINDS_STORAGE_KEY, '   ');
    const stillClean = exportCollectionBackup(empty);
    expect(stillClean.sections.ostFavorites).toBeNull();
    expect(stillClean.sections.keybinds).toBeNull();
  });

  it('supports partial collection imports, removing stale absent optional keys, and profiles with null bundles', () => {
    const target = seedPopulatedStorage();

    // Import an object containing ONLY ostFavorites (clears other 4 optional keys cleanly)
    const partialSummary = importCollectionBackup(target, {
      format: COLLECTION_BACKUP_FORMAT,
      schemaVersion: 1,
      sections: {
        ostFavorites: ['rs2-boss-1'],
      },
    });
    expect(partialSummary.ostFavoriteCount).toBe(1);
    expect(partialSummary.profileCount).toBe(0);
    expect(target.getItem(PROFILES_STORAGE_KEY)).toBeNull();
    expect(target.getItem(TRAINER_LOADOUTS_STORAGE_KEY)).toBeNull();
    expect(target.getItem(SPEEDRUN_STORAGE_KEY)).toBeNull();
    expect(target.getItem(WEB_KEYBINDS_STORAGE_KEY)).toBeNull();
    expect(JSON.parse(target.getItem(OST_FAVORITES_STORAGE_KEY) ?? '[]')).toEqual(['rs2-boss-1']);

    // Import profiles where active profile has null rs1Bundle & null rs2Bundle, with paths -> clears live Ruffle keys
    const freshStorage = new MemoryStorage();
    importRuffleSaveBundle(
      freshStorage,
      buildPresetSaveBundle('maxed100'),
      TEST_PATHS.rs2SwfPath,
      'rs2',
    );
    const bareProfilesBackup = {
      format: COLLECTION_BACKUP_FORMAT,
      schemaVersion: 1,
      exportedAt: '',
      sections: {
        profiles: {
          schemaVersion: 2,
          activeProfileId: 'p1',
          profiles: [
            {
              id: 'p1',
              name: 'Clean Runner',
              avatar: 'rogue',
              createdAt: '2026-12-09T00:00:00.000Z',
              updatedAt: '2026-12-09T00:00:00.000Z',
              rs1Bundle: null,
              rs2Bundle: null,
              preferences: {},
            },
          ],
        },
        speedrun: {
          format: 'rogue-soul-speedrun',
          schemaVersion: 1,
          exportedAt: '',
          games: {
            rs1: { personalBestMs: null, pbSplitsMs: [], bestSegmentsMs: [], history: [] },
            rs2: { personalBestMs: 12345.4, pbSplitsMs: [], bestSegmentsMs: [], history: [] },
          },
        },
      },
    };
    const res = importCollectionBackup(freshStorage, bareProfilesBackup, TEST_PATHS);
    expect(res.activeProfileName).toBe('Clean Runner');
    expect(res.rs1SavesCount).toBe(0);
    expect(res.rs2SavesCount).toBe(0);
    expect(res.hasSpeedrunPb).toBe(true);
    expect(inspectRuffleSaves(freshStorage).hasSaveData).toBe(false);
  });

  it('rolls back all keys if storage throws QuotaExceededError mid-import', () => {
    const source = seedPopulatedStorage();
    const json = serializeCollectionBackup(source);

    const target = new MemoryStorage();
    target.setItem(PROFILES_STORAGE_KEY, '{"existing":true}');
    target.setItem(OST_FAVORITES_STORAGE_KEY, '["old-track"]');
    const before = target.snapshot();

    // Fail on the 3rd key (SPEEDRUN_STORAGE_KEY) after writing profiles and trainerLoadouts
    target.failOnSetKey = SPEEDRUN_STORAGE_KEY;
    expect(() => importCollectionBackup(target, json, TEST_PATHS)).toThrow('Storage quota exceeded');
    expect(target.snapshot()).toEqual(before);
  });

  it('does not mutate target storage when validation fails on malformed envelopes or sections', () => {
    const target = seedPopulatedStorage();
    const before = target.snapshot();

    const invalidCases: Array<[string, string | unknown, string]> = [
      ['bad JSON string', '{broken', 'Invalid collection backup JSON'],
      ['non-object root', [], 'must be a JSON object'],
      [
        'wrong format',
        { format: 'wrong', schemaVersion: 1, sections: {} },
        'Unsupported collection backup format',
      ],
      [
        'wrong version',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 99, sections: {} },
        'Unsupported collection backup schemaVersion',
      ],
      [
        'missing sections',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1 },
        'missing "sections" object',
      ],
      [
        'all sections null',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1, sections: {} },
        'no restorable sections',
      ],
      [
        'profiles not object',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1, sections: { profiles: 'bad' } },
        '"profiles" section must be an object',
      ],
      [
        'profiles bad schemaVersion',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { profiles: { schemaVersion: 1, profiles: [] } },
        },
        'Unsupported profiles schemaVersion',
      ],
      [
        'profiles empty array',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { profiles: { schemaVersion: 2, profiles: [] } },
        },
        'at least one profile',
      ],
      [
        'profile entry not object',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { profiles: { schemaVersion: 2, activeProfileId: 'a', profiles: ['bad'] } },
        },
        'Profile entry #1 must be an object',
      ],
      [
        'profile missing id',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: { schemaVersion: 2, activeProfileId: 'a', profiles: [{ id: ' ', name: 'A' }] },
          },
        },
        'missing a valid id',
      ],
      [
        'duplicate profile id',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'p1',
              profiles: [
                { id: 'p1', name: 'A' },
                { id: 'p1', name: 'B' },
              ],
            },
          },
        },
        'Duplicate profile id "p1"',
      ],
      [
        'profile empty name',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: { schemaVersion: 2, activeProfileId: 'p1', profiles: [{ id: 'p1', name: '' }] },
          },
        },
        'must have a non-empty name',
      ],
      [
        'activeProfileId mismatch',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'ghost',
              profiles: [{ id: 'p1', name: 'Duke' }],
            },
          },
        },
        'activeProfileId does not match',
      ],
      [
        'corrupt embedded rs2Bundle',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'p1',
              profiles: [{ id: 'p1', name: 'Duke', rs2Bundle: { schemaVersion: 99 } }],
            },
          },
        },
        'Unsupported save backup schemaVersion',
      ],
      [
        'rollingBackups not array',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'p1',
              profiles: [{ id: 'p1', name: 'Duke' }],
              rollingBackups: 'bad',
            },
          },
        },
        '"rollingBackups" must be an array',
      ],
      [
        'rollingBackup not object',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'p1',
              profiles: [{ id: 'p1', name: 'Duke' }],
              rollingBackups: [null],
            },
          },
        },
        'Rolling backup #1 must be an object',
      ],
      [
        'rollingBackup invalid game',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'p1',
              profiles: [{ id: 'p1', name: 'Duke' }],
              rollingBackups: [{ game: 'rs3', profileId: 'p1' }],
            },
          },
        },
        'invalid game',
      ],
      [
        'rollingBackup unknown profileId',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            profiles: {
              schemaVersion: 2,
              activeProfileId: 'p1',
              profiles: [{ id: 'p1', name: 'Duke' }],
              rollingBackups: [{ game: 'rs2', profileId: 'unknown' }],
            },
          },
        },
        'unknown profileId',
      ],
      [
        'trainerLoadouts not object',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { trainerLoadouts: [] },
        },
        '"trainerLoadouts" section must be an object',
      ],
      [
        'trainerLoadouts bad schemaVersion',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { trainerLoadouts: { schemaVersion: 2, custom: [] } },
        },
        'Unsupported trainerLoadouts schemaVersion',
      ],
      [
        'trainerLoadouts custom not array',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { trainerLoadouts: { schemaVersion: 1, custom: {} } },
        },
        '"trainerLoadouts.custom" must be an array',
      ],
      [
        'trainerLoadouts malformed entry',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { trainerLoadouts: { schemaVersion: 1, custom: [null] } },
        },
        'Custom trainer loadout #1 is malformed',
      ],
      [
        'trainerLoadouts missing id',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            trainerLoadouts: { schemaVersion: 1, custom: [{ id: '', settings: {} }] },
          },
        },
        'Custom trainer loadout #1 is missing a valid id',
      ],
      [
        'trainerLoadouts invalid settings',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            trainerLoadouts: {
              schemaVersion: 1,
              custom: [{ id: 'c1', name: 'Bad', settings: { godMode: 'yes' } }],
            },
          },
        },
        'contains invalid settings',
      ],
      [
        'speedrun not object',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1, sections: { speedrun: 42 } },
        '"speedrun" section must be an object',
      ],
      [
        'speedrun invalid format',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { speedrun: { format: 'wrong', schemaVersion: 1, games: {} } },
        },
        'invalid format or schemaVersion',
      ],
      [
        'speedrun games not object',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            speedrun: { format: 'rogue-soul-speedrun', schemaVersion: 1, games: null },
          },
        },
        '"speedrun.games" must be an object',
      ],
      [
        'speedrun game record not object',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            speedrun: {
              format: 'rogue-soul-speedrun',
              schemaVersion: 1,
              games: { rs1: null, rs2: {} },
            },
          },
        },
        'Speedrun record for "rs1" must be an object',
      ],
      [
        'speedrun game record missing arrays',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: {
            speedrun: {
              format: 'rogue-soul-speedrun',
              schemaVersion: 1,
              games: {
                rs1: { pbSplitsMs: 'bad', bestSegmentsMs: [], history: [] },
                rs2: { pbSplitsMs: [], bestSegmentsMs: [], history: [] },
              },
            },
          },
        },
        'missing split or history arrays',
      ],
      [
        'keybinds not object',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1, sections: { keybinds: 'bad' } },
        '"keybinds" section must be an object',
      ],
      [
        'keybinds invalid remapper payload',
        {
          format: COLLECTION_BACKUP_FORMAT,
          schemaVersion: 1,
          sections: { keybinds: { version: 99, bindings: {} } },
        },
        'failed KeyRemapper validation',
      ],
      [
        'ostFavorites not array',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1, sections: { ostFavorites: {} } },
        '"ostFavorites" section must be an array',
      ],
      [
        'ostFavorites invalid entry',
        { format: COLLECTION_BACKUP_FORMAT, schemaVersion: 1, sections: { ostFavorites: [' '] } },
        'OST favorite entry #1 must be a non-empty string',
      ],
    ];

    for (const [, payload, expectedError] of invalidCases) {
      expect(() => importCollectionBackup(target, payload, TEST_PATHS)).toThrow(expectedError);
    }

    expect(target.snapshot()).toEqual(before);
  });
});
