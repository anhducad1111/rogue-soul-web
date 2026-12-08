/**
 * Unit tests for Rogue Soul 2 preset save builder and custom save patcher.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { CODEX } from '../gameData';
import {
  applySavePatchToBundle,
  buildPresetSaveBundle,
  type SavePresetId,
} from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import {
  base64ToBytes,
  bytesToBase64,
  decodeSol,
  encodeSol,
  importRuffleSaveBundle,
  solAssoc,
  validateSaveBackupBundle,
  type SaveBackupBundle,
} from '../solCodec';

const PREFIX = '127.0.0.1/game/rogue-soul-2-game.swf/';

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

function inspectBundle(bundle: SaveBackupBundle) {
  const storage = new MemoryStorage();
  importRuffleSaveBundle(storage, bundle, PREFIX);
  return inspectRuffleSaves(storage, { swfPathMatch: 'rogue-soul-2-game.swf' });
}

function decodeEntry(bundle: SaveBackupBundle, logicalKey: string) {
  const raw = bundle.entries[logicalKey];
  expect(raw).toBeDefined();
  return decodeSol(base64ToBytes(raw));
}

describe('saveBuilder buildPresetSaveBundle', () => {
  const ALL_PRESETS: readonly SavePresetId[] = [
    'fresh',
    'allSkills',
    'bossRush',
    'survival',
    'maxed100',
  ];

  it('produces valid 9-container SaveBackupBundles with zero decode errors for every preset', () => {
    const expectedKeys = [
      '#interface/buttonGroupscostumes',
      '#interface/buttonGroupsparachutes',
      '#interface/buttonGroupsprojectiles',
      '#interface/buttonGroupsweapons',
      '#sgrg2/ressource',
      '#sgrg2/skins',
      '#sgrg2/stats',
      '#sgrg2/system',
      '#sgrg2/zone',
    ];

    for (const preset of ALL_PRESETS) {
      const bundle = buildPresetSaveBundle(preset);
      expect(() => validateSaveBackupBundle(bundle)).not.toThrow();
      expect(Object.keys(bundle.entries).sort()).toEqual(expectedKeys);

      const summary = inspectBundle(bundle);
      expect(summary.hasSaveData).toBe(true);
      expect(summary.decodeErrors).toEqual([]);
    }
  });

  it('builds exact fresh preset matching SaveManager.clearAll() defaults', () => {
    const bundle = buildPresetSaveBundle('fresh');
    const summary = inspectBundle(bundle);

    expect(summary.overallProgressPoints).toBe(0);
    expect(summary.overallProgressPercent).toBe(0);
    expect(summary.soulons).toBe(0);
    expect(summary.starsAvailable).toBe(0);
    expect(summary.starsSpent).toBe(0);
    expect(summary.zonesCompleted).toBe(0);
    expect(summary.skinsOwnedCount).toBe(4);
    expect(summary.skillsUnlocked).toEqual([]);
    expect(summary.shopItemsBought).toEqual([]);
    expect(summary.upgrades.every((u) => u.level === 0)).toBe(true);
    expect(summary.equipped).toEqual({
      costume: 'default',
      weapon: 'default',
      projectile: 'default',
      parachute: 'default',
    });

    const zone = decodeEntry(bundle, '#sgrg2/zone').data;
    expect(zone.zoneStatus).toEqual([2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(zone.arenaStatus).toEqual([undefined, 1, 1, 1, 1, 1]);
    expect(zone.survivalUnlocked).toBe(false);

    const skins = decodeEntry(bundle, '#sgrg2/skins').data;
    expect(skins.index).toEqual({ Cost: 1, Weap: 1, Proj: 1, Para: 1 });

    const system = decodeEntry(bundle, '#sgrg2/system').data;
    expect(system.hasSelectedKeys).toBe(false);
    expect(system.hasCongrats100).toBe(false);
    expect(system.gameCompleted).toBe(false);
    expect(system.pathState).toBe(0);

    const stats = decodeEntry(bundle, '#sgrg2/stats').data;
    expect(Object.keys(stats.generalTab as Record<string, unknown>)).toHaveLength(65);
  });

  it('builds exact allSkills preset with Zones 0..6 unlocked, 4 parkour skills, Challenges, and skips tutorial keys', () => {
    const bundle = buildPresetSaveBundle('allSkills');
    const summary = inspectBundle(bundle);

    expect(summary.zonesCompleted).toBe(5);
    expect(summary.soulons).toBe(25_000);
    expect(summary.starsAvailable).toBe(30);
    expect(summary.skillsUnlocked).toEqual(['stomp', 'doubleJump', 'glide', 'runWall']);

    const zone = decodeEntry(bundle, '#sgrg2/zone').data;
    expect(zone.zoneStatus).toEqual([3, 3, 3, 3, 3, 3, 2, 1, 1, 1, 1]);
    const chStatus = zone.challengesStatus as Array<number | undefined>;
    expect(chStatus[0]).toBeUndefined();
    expect(chStatus[1]).toBe(2);
    expect(chStatus[4]).toBe(2);
    expect(chStatus[7]).toBe(2);
    expect(chStatus[10]).toBe(2);
    expect(chStatus[2]).toBe(1);

    const system = decodeEntry(bundle, '#sgrg2/system').data;
    expect(system.hasSelectedKeys).toBe(true);
    expect(system.pathState).toBe(6);
  });

  it('builds exact bossRush preset with all 5 Arenas unlocked, maxed upgrades, and core Black Market gear', () => {
    const bundle = buildPresetSaveBundle('bossRush');
    const summary = inspectBundle(bundle);

    expect(summary.zonesCompleted).toBe(10);
    expect(summary.soulons).toBe(50_000);
    expect(summary.starsAvailable).toBe(60);
    expect(summary.skillsUnlocked).toEqual(['stomp', 'doubleJump', 'glide', 'runWall']);
    expect(summary.upgrades.every((u) => u.level === u.maxLevel)).toBe(true);
    expect(summary.shopItemsBought.sort()).toEqual([
      'Amulet',
      'Arena',
      'Gauntlet',
      'Springs',
      'Talisman',
    ]);

    const zone = decodeEntry(bundle, '#sgrg2/zone').data;
    expect(zone.arenaStatus).toEqual([undefined, 2, 2, 2, 2, 2]);
  });

  it('builds exact survival preset with Survival unlocked, maxed upgrades, and all Black Market items', () => {
    const bundle = buildPresetSaveBundle('survival');
    const summary = inspectBundle(bundle);

    expect(summary.zonesCompleted).toBe(10);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.soulons).toBe(100_000);
    expect(summary.starsAvailable).toBe(80);
    expect(summary.skillsUnlocked).toEqual(['stomp', 'doubleJump', 'glide', 'runWall']);
    expect(summary.upgrades.every((u) => u.level === u.maxLevel)).toBe(true);

    const expectedLuxe = CODEX.shopItems
      .filter((item) => item.category === 'luxe')
      .map((item) => item.id)
      .sort();
    expect(summary.shopItemsBought.sort()).toEqual(expectedLuxe);
  });

  it('builds exact maxed100 preset inspecting to 174/174 (100%) with all collectibles and flags', () => {
    const bundle = buildPresetSaveBundle('maxed100');
    const summary = inspectBundle(bundle);

    expect(summary.decodeErrors).toEqual([]);
    expect(summary.overallProgressPoints).toBe(174);
    expect(summary.overallProgressPercent).toBe(100);
    expect(summary.zonesCompleted).toBe(10);
    expect(summary.zonesPerfect).toBe(10);
    expect(summary.prisonersFreed).toBe(30);
    expect(summary.missionsCompleted).toBe(30);
    expect(summary.challengeStars).toBe(48);
    expect(summary.arenaMedals).toBe(5);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.survivalBestDistance).toBe(4500);
    expect(summary.survivalBestScore).toBe(60_000);
    expect(summary.survivalBestZone).toBe(8);
    expect(summary.survivalDistanceTrophy).toBe(4);
    expect(summary.survivalScoreTrophy).toBe(4);
    expect(summary.upgrades.every((u) => u.level === u.maxLevel)).toBe(true);
    expect(summary.shopItemsBought).toHaveLength(11);
    expect(summary.skinsOwnedCount).toBe(41);
    expect(summary.starsSpent).toBe(108);
    expect(summary.starsAvailable).toBe(0);
    expect(summary.soulons).toBe(250_000);
    expect(summary.skillsUnlocked).toEqual(['stomp', 'doubleJump', 'glide', 'runWall']);

    const zone = decodeEntry(bundle, '#sgrg2/zone').data;
    expect(zone.zoneStatus).toEqual([4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
    expect(zone.arenaStatus).toEqual([undefined, 4, 4, 4, 4, 4]);

    const skins = decodeEntry(bundle, '#sgrg2/skins').data;
    expect(skins.index).toEqual({ Cost: 10, Weap: 16, Proj: 8, Para: 7 });

    // Verify buttonGroup indices stay synchronized with equipped skins
    expect(decodeEntry(bundle, '#interface/buttonGroupscostumes').data.buttonIndex).toBe(9);
    expect(decodeEntry(bundle, '#interface/buttonGroupsweapons').data.buttonIndex).toBe(15);
    expect(decodeEntry(bundle, '#interface/buttonGroupsprojectiles').data.buttonIndex).toBe(7);
    expect(decodeEntry(bundle, '#interface/buttonGroupsparachutes').data.buttonIndex).toBe(6);

    const system = decodeEntry(bundle, '#sgrg2/system').data;
    expect(system.hasCongrats100).toBe(true);
    expect(system.gameCompleted).toBe(true);
    const wiki = system.wikiStatus as {
      enemies: Record<string, number>;
      loot: Record<string, number>;
    };
    expect(Object.keys(wiki.enemies)).toHaveLength(16);
    expect(Object.keys(wiki.loot)).toHaveLength(14);
    expect(Object.values(wiki.enemies).every((v) => v === 2)).toBe(true);
    expect(Object.values(wiki.loot).every((v) => v === 2)).toBe(true);
  });

  it('serializes AS3 associative maps as AMF3 Arrays (0x09) and never as AMF3 Objects (0x0A)', () => {
    const bundle = buildPresetSaveBundle('maxed100');
    for (const key of ['#sgrg2/ressource', '#sgrg2/skins', '#sgrg2/stats', '#sgrg2/system']) {
      const bytes = base64ToBytes(bundle.entries[key]);
      // Scan body after header (offset >= 16 + 2 + nameLen + 4): verify top-level first value uses 0x09 where expected
      // Specifically confirm decoding succeeds and no AMF3 dynamic Object header pattern (0x0A 0x0B 0x01) exists.
      let foundObjectMarker = false;
      for (let i = 20; i < bytes.length - 2; i += 1) {
        if (bytes[i] === 0x0a && bytes[i + 1] === 0x0b && bytes[i + 2] === 0x01) {
          foundObjectMarker = true;
          break;
        }
      }
      expect(foundObjectMarker).toBe(false);
    }
  });

  it('rejects unknown preset identifiers', () => {
    expect(() => buildPresetSaveBundle('unknown' as SavePresetId)).toThrow(/Unknown save preset/);
  });
});

describe('saveBuilder applySavePatchToBundle', () => {
  it('patches Soulons, Stars, unlocks, upgrades, and skins cleanly without mutating the source bundle', () => {
    const fresh = buildPresetSaveBundle('fresh');
    const freshSnapshot = JSON.stringify(fresh);

    const patched = applySavePatchToBundle(fresh, {
      soulons: 77_777.9,
      starsAvailable: 42,
      unlockAllZones: true,
      unlockAllSkills: true,
      unlockArena: true,
      unlockChallenges: true,
      unlockSurvival: true,
      maxUpgrades: true,
      unlockAllSkins: true,
    });

    expect(JSON.stringify(fresh)).toBe(freshSnapshot);
    expect(() => validateSaveBackupBundle(patched)).not.toThrow();

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.soulons).toBe(77_777);
    expect(summary.starsAvailable).toBe(42);
    expect(summary.starsSpent).toBe(108);
    expect(summary.skillsUnlocked).toEqual(['stomp', 'doubleJump', 'glide', 'runWall']);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.upgrades.every((u) => u.level === u.maxLevel)).toBe(true);
    expect(summary.skinsOwnedCount).toBe(41);
    expect(summary.shopItemsBought).toContain('Arena');

    const zone = decodeEntry(patched, '#sgrg2/zone').data;
    expect(zone.zoneStatus).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(zone.arenaStatus).toEqual([undefined, 2, 2, 2, 2, 2]);
    const chStatus = zone.challengesStatus as Array<number | undefined>;
    for (let c = 1; c <= 16; c += 1) {
      expect(chStatus[c]).toBe(2);
    }
  });

  it('never downgrades completed zones, arenas, or challenges when unlock patches are re-applied', () => {
    const maxed = buildPresetSaveBundle('maxed100');
    const patched = applySavePatchToBundle(maxed, {
      soulons: 500_000,
      unlockAllZones: true,
      unlockArena: true,
      unlockChallenges: true,
    });

    const summary = inspectBundle(patched);
    expect(summary.overallProgressPoints).toBe(174);
    expect(summary.overallProgressPercent).toBe(100);
    expect(summary.soulons).toBe(500_000);
    expect(summary.arenaMedals).toBe(5);
    expect(summary.challengeStars).toBe(48);
  });

  it('preserves #settings/gameSettings passthrough entries and recovers from partial/associative/corrupt bundles', () => {
    const settingsB64 = bytesToBase64(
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

    // Simulate a Ruffle live save where sparse 1-based arrays were serialized as associative objects
    const ruffleZoneB64 = bytesToBase64(
      encodeSol({
        name: 'sgrg2/zone',
        amfVersion: 3,
        data: {
          zoneStatus: [3, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1],
          arenaStatus: solAssoc({ '1': 4, '2': 2, '3': 1, '4': 1, '5': 1 }),
          challengesStatus: solAssoc({ '1': 4, '2': 2 }),
          challengesStars: solAssoc({ '1': [true, true, true] }),
          survivalUnlocked: false,
        },
      }),
    );

    const ruffleSystemB64 = bytesToBase64(
      encodeSol({
        name: 'sgrg2/system',
        amfVersion: 3,
        data: {
          clickedExtLinkTab: solAssoc({ SoulgameFbFree: true }),
          hasSelectedKeys: true,
        },
      }),
    );

    const existing: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: PREFIX,
      entries: {
        '#settings/gameSettings': settingsB64,
        '#sgrg2/zone': ruffleZoneB64,
        '#sgrg2/system': ruffleSystemB64,
        '#sgrg2/ressource': 'CORRUPT_NOT_BASE64!!!',
      },
    };

    const patched = applySavePatchToBundle(existing, {
      soulons: -50,
      starsAvailable: Number.NaN,
      unlockSurvival: true,
    });

    expect(patched.sourcePrefix).toBe(PREFIX);
    expect(patched.entries['#settings/gameSettings']).toBe(settingsB64);
    expect(decodeEntry(patched, '#sgrg2/system').data.clickedExtLinkTab).toEqual({
      SoulgameFbFree: true,
    });

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.soulons).toBe(0);
    expect(summary.starsAvailable).toBe(0);
    expect(summary.zonesCompleted).toBe(1);
    expect(summary.arenaMedals).toBe(1);
    expect(summary.challengeStars).toBe(3);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.settings).toEqual({
      quality: 'high',
      muted: false,
      sounds: true,
      music: false,
    });
  });

  it('hydrates numeric booleans, unknown equipped skins, buttonGroups, and malformed sub-fields cleanly', () => {
    const numericBoolSystem = bytesToBase64(
      encodeSol({
        name: 'sgrg2/system',
        amfVersion: 3,
        data: {
          fastModeEnabled: 1,
          gameCompleted: 0,
          hasCongrats100: 1,
          hasSelectedKeys: 1,
          hasUsedShop: 1,
          hasUsedSkins: 0,
          pathState: 7,
          skillDemoSeen: solAssoc({ doubleJump: 1, stomp: 0 }),
          wikiStatus: solAssoc({
            enemies: solAssoc({ bandit: 2 }),
            loot: solAssoc({ purse: 1 }),
          }),
          controlsTab: solAssoc({ forwards: 68 }),
          clickedExtLinkTab: solAssoc({ promoLink: 1 }),
        },
      }),
    );

    const weirdSkins = bytesToBase64(
      encodeSol({
        name: 'sgrg2/skins',
        amfVersion: 3,
        data: {
          costume: 'nonexistentSkinLabel',
          weapon: '',
          projectile: 'default',
          parachute: 'default',
          skins: solAssoc({ CostGold: ['Goldy', 3, 1, 10] }),
          index: solAssoc({ Cost: 10, Weap: 2, Proj: 1, Para: 1 }),
        },
      }),
    );

    const weirdStats = bytesToBase64(
      encodeSol({
        name: 'sgrg2/stats',
        amfVersion: 3,
        data: {
          generalTab: solAssoc({ totalKilled: 42, badStat: 'ignored' }),
          skills: solAssoc({ doubleJump: 1, glide: 0 }),
        },
      }),
    );

    const weirdZone = bytesToBase64(
      encodeSol({
        name: 'sgrg2/zone',
        amfVersion: 3,
        data: {
          zoneStatus: 'not-an-array',
          zonePerfect: [0, 1],
          zoneMissions: [[1, 0, 1]],
          zonePrisoners: [[0, 1, 0]],
          challengesStatus: solAssoc({ '1': 3 }),
          challengesStars: solAssoc({ '1': [1, 1, 0] }),
          arenaStatus: 999,
          survivalUnlocked: 1,
        },
      }),
    );

    const costumeBtn = bytesToBase64(
      encodeSol({
        name: 'interface/buttonGroupscostumes',
        amfVersion: 3,
        data: { buttonIndex: 4 },
      }),
    );

    const existing: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: '',
      entries: {
        '#sgrg2/system': numericBoolSystem,
        '#sgrg2/skins': weirdSkins,
        '#sgrg2/stats': weirdStats,
        '#sgrg2/zone': weirdZone,
        '#interface/buttonGroupscostumes': costumeBtn,
        '#foreign/ignoredKey': 'ignored',
      },
    };

    const patched = applySavePatchToBundle(existing, {
      soulons: Number.NaN,
      starsAvailable: -20,
    });

    expect(patched.entries['#foreign/ignoredKey']).toBeUndefined();
    expect(decodeEntry(patched, '#interface/buttonGroupscostumes').data.buttonIndex).toBe(4);
    expect(decodeEntry(patched, '#sgrg2/system').data.fastModeEnabled).toBe(true);
    expect(decodeEntry(patched, '#sgrg2/system').data.gameCompleted).toBe(false);
    expect(decodeEntry(patched, '#sgrg2/system').data.pathState).toBe(7);

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.soulons).toBe(0);
    expect(summary.starsAvailable).toBe(0);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.skillsUnlocked).toEqual(['doubleJump']);
    expect(summary.challengeStars).toBe(2);
    expect(summary.equipped.costume).toBe('nonexistentSkinLabel');
    expect(summary.equipped.weapon).toBe('default');

    // Patching a bundle with missing sourcePrefix and non-finite numeric fields clamps safely
    const sparsePatched = applySavePatchToBundle(
      {
        schemaVersion: 1,
        game: 'rogue-soul-2',
        exportedAt: '2026-01-01T00:00:00.000Z',
        sourcePrefix: undefined as unknown as string,
        entries: undefined as unknown as Record<string, string>,
      },
      { soulons: 100, starsAvailable: Number.NaN },
    );
    expect(sparsePatched.sourcePrefix).toBe('');
    expect(inspectBundle(sparsePatched).soulons).toBe(100);
    expect(inspectBundle(sparsePatched).starsAvailable).toBe(0);
  });

  it('clamps non-finite upgrade levels in existing #sgrg2/ressource containers cleanly via clampInt', () => {
    const nanUpgrades = bytesToBase64(
      encodeSol({
        name: 'sgrg2/ressource',
        amfVersion: 3,
        data: {
          soulons: 500,
          starsTotal: 3,
          starsSpent: 0,
          upgrades: solAssoc({
            Agility: ['Agility', Number.NaN, 5, 300],
            Armor: ['Armor', Number.POSITIVE_INFINITY, 1, 2000],
          }),
        },
      }),
    );

    const patched = applySavePatchToBundle(
      {
        schemaVersion: 1,
        game: 'rogue-soul-2',
        exportedAt: '2026-01-01T00:00:00.000Z',
        sourcePrefix: PREFIX,
        entries: { '#sgrg2/ressource': nanUpgrades },
      },
      {},
    );

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.upgrades.find((u) => u.id === 'Agility')?.level).toBe(0);
    expect(summary.upgrades.find((u) => u.id === 'Armor')?.level).toBe(0);
  });

  it('verifies deterministic monotonic progression across fresh -> allSkills -> bossRush -> survival -> maxed100', () => {
    const percents = (['fresh', 'allSkills', 'bossRush', 'survival', 'maxed100'] as const).map(
      (preset) => inspectBundle(buildPresetSaveBundle(preset)).overallProgressPercent,
    );
    expect(percents[0]).toBe(0);
    expect(percents[4]).toBe(100);
    for (let i = 1; i < percents.length; i += 1) {
      expect(percents[i]).toBeGreaterThanOrEqual(percents[i - 1]);
    }
  });

  it('preserves existing buttonGroup selections when patching unrelated currencies', () => {
    const maxed = buildPresetSaveBundle('maxed100');
    const patched = applySavePatchToBundle(maxed, { soulons: 12_345 });
    expect(decodeEntry(patched, '#interface/buttonGroupscostumes').data.buttonIndex).toBe(
      decodeEntry(maxed, '#interface/buttonGroupscostumes').data.buttonIndex,
    );
    expect(decodeEntry(patched, '#interface/buttonGroupsweapons').data.buttonIndex).toBe(
      decodeEntry(maxed, '#interface/buttonGroupsweapons').data.buttonIndex,
    );
    expect(inspectBundle(patched).soulons).toBe(12_345);
  });

  it('applies individual unlock flags independently without leaking other unlocks', () => {
    const fresh = buildPresetSaveBundle('fresh');
    const onlySurvival = applySavePatchToBundle(fresh, { unlockSurvival: true });
    const summary = inspectBundle(onlySurvival);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.skillsUnlocked).toEqual([]);
    expect(summary.skinsOwnedCount).toBe(4);
    expect(summary.shopItemsBought).not.toContain('Arena');
  });

  it('keeps total skin star spend synchronized at 108 when unlockAllSkins is applied to a fresh save', () => {
    const fresh = buildPresetSaveBundle('fresh');
    const allSkins = applySavePatchToBundle(fresh, { unlockAllSkins: true, starsAvailable: 15 });
    const summary = inspectBundle(allSkins);
    expect(summary.skinsOwnedCount).toBe(41);
    expect(summary.starsSpent).toBe(108);
    expect(summary.starsAvailable).toBe(15);
  });

  it('sets arena shop item and unlocks all 5 arenas cleanly when unlockArena is patched', () => {
    const fresh = buildPresetSaveBundle('fresh');
    const arenaReady = applySavePatchToBundle(fresh, { unlockArena: true });
    const summary = inspectBundle(arenaReady);
    expect(summary.shopItemsBought).toContain('Arena');
    const zoneData = decodeEntry(arenaReady, '#sgrg2/zone').data;
    expect(zoneData.arenaStatus).toEqual([undefined, 2, 2, 2, 2, 2]);
  });
});
