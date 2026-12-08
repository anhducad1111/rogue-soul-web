/**
 * Unit tests for zero-JSON Rogue Soul 1 AMF3 .sol save preset builder and custom patcher.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  applyRs1SavePatchToBundle,
  buildRs1PresetSaveBundle,
  RS1_AWARD_SPECS,
  type Rs1SavePresetId,
} from '../rs1SaveBuilder';
import { inspectRs1Saves } from '../rs1SaveInspector';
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

const PREFIX = '127.0.0.1/game/rogue-soul-1-game.swf/';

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
  importRuffleSaveBundle(storage, bundle, PREFIX, 'rs1');
  return inspectRs1Saves(storage, { swfPathMatch: 'rogue-soul-1-game.swf' });
}

describe('rs1SaveBuilder buildRs1PresetSaveBundle', () => {
  const ALL_PRESETS: readonly Rs1SavePresetId[] = [
    'fresh',
    'challenges',
    'collector',
    'maxed100',
  ];

  it('produces valid 46-container RS1 SaveBackupBundles with zero decode errors for every preset', () => {
    expect(RS1_AWARD_SPECS).toHaveLength(44);

    for (const preset of ALL_PRESETS) {
      const bundle = buildRs1PresetSaveBundle(preset);
      expect(() => validateSaveBackupBundle(bundle, 'rs1')).not.toThrow();
      expect(bundle.game).toBe('rogue-soul-1');
      // 2 system containers (#rogueSoulBetaStats, #rogueSoulBetaInfo) + 44 #award* files
      expect(Object.keys(bundle.entries)).toHaveLength(46);

      const summary = inspectBundle(bundle);
      expect(summary.hasSaveData).toBe(true);
      expect(summary.decodeErrors).toEqual([]);
    }
  });

  it('builds exact fresh, challenges, collector, and 100% maxed100 presets roundtripping cleanly through inspectRs1Saves', () => {
    const fresh = inspectBundle(buildRs1PresetSaveBundle('fresh'));
    expect(fresh.completionPercent).toBe(0);
    expect(fresh.awardsUnlocked).toBe(0);
    expect(fresh.medalsTotal).toBe(0);
    expect(fresh.equippedSkin).toBe('Default');
    expect(fresh.equippedWeapon).toBe('Rogue Dagger');
    expect(fresh.challengesUnlocked).toBe(false);
    expect(fresh.gameCompleted).toBe(false);

    const challenges = inspectBundle(buildRs1PresetSaveBundle('challenges'));
    expect(challenges.challengesUnlocked).toBe(true);
    expect(challenges.gameCompleted).toBe(true);
    expect(challenges.tutorialDone).toBe(true);
    expect(challenges.medalsTotal).toBe(4);
    expect(challenges.awardsUnlocked).toBe(9);
    expect(challenges.equippedSkin).toBe('Assassin');
    expect(challenges.equippedWeapon).toBe('Sword');

    const collector = inspectBundle(buildRs1PresetSaveBundle('collector'));
    expect(collector.medalsTotal).toBe(21);
    expect(collector.awardsUnlocked).toBe(28);
    expect(collector.completionPercent).toBe(Math.round((100 * 49) / 72));
    expect(collector.equippedSkin).toBe('Borin Hood');
    expect(collector.equippedWeapon).toBe('Scimitar');

    const maxedBundle = buildRs1PresetSaveBundle('maxed100');
    const maxed = inspectBundle(maxedBundle);
    expect(maxed.completionPercent).toBe(100);
    expect(maxed.medalsTotal).toBe(28);
    expect(maxed.awardsUnlocked).toBe(44);
    expect(maxed.equippedSkin).toBe('Soul Driver');
    expect(maxed.equippedWeapon).toBe('Claymore');
    expect(maxed.bestScore).toBe(18_500);
    expect(maxed.bestDistance).toBe(3_600);
    expect(maxed.challengesUnlocked).toBe(true);
    expect(maxed.gameCompleted).toBe(true);

    // Verify exact AS3 spelling #awardGoldFigther and AMF3 solAssoc encoding
    const goldFigther = decodeSol(base64ToBytes(maxedBundle.entries['#awardGoldFigther'])).data;
    expect(goldFigther).toEqual({ done: true, current: 1, isNew: false });

    const infoData = decodeSol(base64ToBytes(maxedBundle.entries['#rogueSoulBetaInfo'])).data;
    expect(infoData.controlsTab).toEqual({
      forwards: 39,
      backwards: 37,
      jump: 38,
      dropDown: 40,
      slide: 70,
      dagger: 71,
      parachute: 68,
    });
  });

  it('rejects unknown RS1 preset identifiers', () => {
    expect(() => buildRs1PresetSaveBundle('unknown' as Rs1SavePresetId)).toThrow(/Unknown RS1 save preset/);
  });
});

describe('rs1SaveBuilder applyRs1SavePatchToBundle', () => {
  it('patches stats, skin, weapon, flags, medals, and awards without mutating input bundle', () => {
    const fresh = buildRs1PresetSaveBundle('fresh');
    const snapshot = JSON.stringify(fresh);

    const patched = applyRs1SavePatchToBundle(fresh, {
      bestScore: 14_500.8,
      bestDistance: 3_100,
      bestZone: 6,
      bestCombo: 28,
      totalKills: 900,
      equippedSkin: 4, // Black
      equippedWeapon: 'scimitar', // alias normalized to 'cimitar'
      unlockChallenges: true,
      markGameCompleted: true,
      maxMedals: true,
      unlockAllAwards: true,
    });

    expect(JSON.stringify(fresh)).toBe(snapshot);
    expect(() => validateSaveBackupBundle(patched, 'rs1')).not.toThrow();

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.completionPercent).toBe(100);
    expect(summary.medalsTotal).toBe(28);
    expect(summary.awardsUnlocked).toBe(44);
    expect(summary.bestScore).toBe(14_500);
    expect(summary.bestDistance).toBe(3_100);
    expect(summary.bestZone).toBe(6);
    expect(summary.bestCombo).toBe(28);
    expect(summary.totalKills).toBe(900);
    expect(summary.equippedSkin).toBe('Black');
    expect(summary.equippedWeapon).toBe('Scimitar');
    expect(summary.gameCompleted).toBe(true);
    expect(summary.challengesUnlocked).toBe(true);
  });

  it('preserves #gameSettings passthrough and recovers cleanly from corrupt/partial/numeric-boolean bundles', () => {
    const settingsB64 = bytesToBase64(
      encodeSol({
        name: 'gameSettings',
        amfVersion: 3,
        data: { quality: 'high', currentLanguage: 'fr', muted: true },
      }),
    );

    const existingStats = bytesToBase64(
      encodeSol({
        name: 'rogueSoulBetaStats',
        amfVersion: 3,
        data: {
          equippedSkin: 2,
          equippedWeapon: 'axe',
          generalTab: [1, 2, 3], // Non-record array triggers asRecord null branch
        },
      }),
    );

    const existingInfo = bytesToBase64(
      encodeSol({
        name: 'rogueSoulBetaInfo',
        amfVersion: 3,
        data: {
          tutorialDone: 1,
          gameCompleted: 'bad-bool', // Triggers asBoolean fallback branch
          challengesUnlocked: 1,
          numHint: 3,
          controlsTab: solAssoc({ slide: 90 }),
        },
      }),
    );

    const existingAward = bytesToBase64(
      encodeSol({
        name: 'awardDove',
        amfVersion: 3,
        data: { done: 1, current: 0, isNew: 0 },
      }),
    );

    const partialAward = bytesToBase64(
      encodeSol({
        name: 'awardApples',
        amfVersion: 3,
        data: { done: false, current: 3, isNew: true },
      }),
    );

    const existing: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-1',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: PREFIX,
      entries: {
        '#gameSettings': settingsB64,
        '#rogueSoulBetaStats': existingStats,
        '#rogueSoulBetaInfo': existingInfo,
        '#awardDove': existingAward,
        '#awardApples': partialAward,
        '#awardCrow': 'CORRUPT!!!',
        '#awardEmpty': '',
        '#sgrg2/ressource': 'foreign-ignored',
      },
    };

    const patched = applyRs1SavePatchToBundle(existing, {
      bestScore: Number.NaN,
      bestDistance: -50,
      bestZone: Number.POSITIVE_INFINITY,
      bestCombo: -5,
      totalKills: Number.NaN,
      equippedSkin: Number.NaN,
      equippedWeapon: 'unknownWeapon',
    });

    expect(patched.entries['#gameSettings']).toBe(settingsB64);
    expect(patched.entries['#sgrg2/ressource']).toBeUndefined();

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.bestScore).toBe(0);
    expect(summary.bestDistance).toBe(0);
    expect(summary.equippedSkin).toBe('Default');
    expect(summary.equippedWeapon).toBe('Rogue Dagger');
    expect(summary.awardsUnlocked).toBe(1);
    expect(summary.tutorialDone).toBe(true);
    expect(summary.gameCompleted).toBe(false);
    expect(summary.challengesUnlocked).toBe(true);
    expect(summary.settings).toEqual({
      quality: 'high',
      language: 'fr',
      muted: true,
    });

    // Patching an empty/minimal bundle with no optional patch flags and missing entries/sourcePrefix succeeds cleanly
    const minimalPatched = applyRs1SavePatchToBundle(
      {
        schemaVersion: 1,
        game: 'rogue-soul-1',
        exportedAt: '2026-01-01T00:00:00.000Z',
        sourcePrefix: undefined as unknown as string,
        entries: undefined as unknown as Record<string, string>,
      },
      {
        bestDistance: Number.NaN,
        bestCombo: Number.POSITIVE_INFINITY,
        equippedWeapon: 'claymore',
      },
    );
    expect(inspectBundle(minimalPatched).equippedWeapon).toBe('Claymore');
    expect(inspectBundle(minimalPatched).bestDistance).toBe(0);
    expect(inspectBundle(minimalPatched).bestCombo).toBe(0);
  });

  it('falls back to zero when existing generalTab fields contain non-numeric values', () => {
    const badGeneralStats = bytesToBase64(
      encodeSol({
        name: 'rogueSoulBetaStats',
        amfVersion: 3,
        data: {
          equippedSkin: 'bad-skin-index',
          equippedWeapon: 999,
          generalTab: solAssoc({
            bestScore: 'corrupt-score',
            bestDistance: 1200,
          }),
        },
      }),
    );

    const patched = applyRs1SavePatchToBundle(
      {
        schemaVersion: 1,
        game: 'rogue-soul-1',
        exportedAt: '2026-01-01T00:00:00.000Z',
        sourcePrefix: PREFIX,
        entries: {
          '#rogueSoulBetaStats': badGeneralStats,
        },
      },
      {},
    );

    const summary = inspectBundle(patched);
    expect(summary.decodeErrors).toEqual([]);
    expect(summary.bestScore).toBe(0);
    expect(summary.bestDistance).toBe(1200);
    expect(summary.equippedSkin).toBe('Default');
    expect(summary.equippedWeapon).toBe('Rogue Dagger');
  });
});
