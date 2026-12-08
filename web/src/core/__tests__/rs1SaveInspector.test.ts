/**
 * Unit tests for Rogue Soul 1 Ruffle save inspector and completion calculator.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  computeRs1CompletionPercent,
  inspectRs1Saves,
  mapRs1SkinLabel,
  mapRs1WeaponLabel,
  RS1_AWARDS_TOTAL,
  RS1_COMPLETION_MAX,
  RS1_MEDALS_MAX,
} from '../rs1SaveInspector';
import { bytesToBase64, encodeSol, solAssoc, type SolValue } from '../solCodec';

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

function makeSol(name: string, data: Record<string, SolValue>): string {
  return bytesToBase64(encodeSol({ name, amfVersion: 3, data }));
}

const ALL_44_AWARD_NAMES = [
  'WeaponBooks',
  'WeaponGuard',
  'WeaponSoldier',
  'WeaponArcher',
  'WeaponCaptain',
  'WeaponBrute',
  'WeaponAssassin',
  'WeaponKnight',
  'WeaponRogue1',
  'WeaponRogue2',
  'HelmetGuard',
  'HelmetSoldier',
  'HelmetArcher',
  'HelmetCaptain',
  'HelmetBrute',
  'Blindfold',
  'HelmetKnight',
  'TreasureTimer',
  'TreasureSoulons',
  'TreasureFlour',
  'TreasurePurse',
  'TreasurePadlock',
  'TreasureCup',
  'TreasureLamp',
  'TreasureHelmet',
  'TreasureChest',
  'WantedPlancard',
  'SwanFeather',
  'EagleFeather',
  'Dove',
  'Crow',
  'PrintCombo1',
  'PrintCombo2',
  'GoldFigther',
  'Haystack',
  'Apples',
  'FlowerPot',
  'SoulyPoster',
  'ParachuteBroken',
  'PoetryScroll',
  'Teddy',
  'BrokenBone',
  'Candle',
  'SoulGame',
] as const;

describe('RS1 helpers', () => {
  it('computes exact completion percentage matching AS3 Awards.percentAwardsWon()', () => {
    expect(RS1_AWARDS_TOTAL).toBe(44);
    expect(RS1_MEDALS_MAX).toBe(28);
    expect(RS1_COMPLETION_MAX).toBe(72);

    expect(computeRs1CompletionPercent(0, 0)).toBe(0);
    expect(computeRs1CompletionPercent(14, 22)).toBe(50);
    expect(computeRs1CompletionPercent(28, 44)).toBe(100);
    expect(computeRs1CompletionPercent(10, 15)).toBe(Math.round((100 * 25) / 72));
    // Clamps overflow / negative / NaN
    expect(computeRs1CompletionPercent(99, 99)).toBe(100);
    expect(computeRs1CompletionPercent(-5, Number.NaN)).toBe(0);
  });

  it('maps all 6 RS1 skins and 7 RS1 weapons cleanly with safe fallbacks', () => {
    expect(mapRs1SkinLabel(0)).toBe('Default');
    expect(mapRs1SkinLabel(1)).toBe('Assassin');
    expect(mapRs1SkinLabel(2)).toBe('White');
    expect(mapRs1SkinLabel(3)).toBe('Borin Hood');
    expect(mapRs1SkinLabel(4)).toBe('Black');
    expect(mapRs1SkinLabel(5)).toBe('Soul Driver');
    expect(mapRs1SkinLabel(99)).toBe('Default');
    expect(mapRs1SkinLabel(-1)).toBe('Default');
    expect(mapRs1SkinLabel('robin')).toBe('Borin Hood');
    expect(mapRs1SkinLabel('driver')).toBe('Soul Driver');
    expect(mapRs1SkinLabel('unknownSkin')).toBe('Default');
    expect(mapRs1SkinLabel(undefined)).toBe('Default');

    expect(mapRs1WeaponLabel('daggerRogue')).toBe('Rogue Dagger');
    expect(mapRs1WeaponLabel('spear')).toBe('Spear');
    expect(mapRs1WeaponLabel('sword')).toBe('Sword');
    expect(mapRs1WeaponLabel('cimitar')).toBe('Scimitar');
    expect(mapRs1WeaponLabel('scimitar')).toBe('Scimitar');
    expect(mapRs1WeaponLabel('axe')).toBe('Axe');
    expect(mapRs1WeaponLabel('daggerAssassin')).toBe('Assassin Dagger');
    expect(mapRs1WeaponLabel('claymore')).toBe('Claymore');
    expect(mapRs1WeaponLabel('customBlade')).toBe('customBlade');
    expect(mapRs1WeaponLabel(undefined)).toBe('Rogue Dagger');
    expect(mapRs1WeaponLabel('')).toBe('Rogue Dagger');
  });
});

describe('inspectRs1Saves', () => {
  const PREFIX = '127.0.0.1/game/roguesoul.swf/';

  it('returns clean default summary for empty storage', () => {
    const storage = new MemoryStorage();
    const summary = inspectRs1Saves(storage, { fallbackPrefix: PREFIX });

    expect(summary).toEqual({
      hasSaveData: false,
      storagePrefix: PREFIX,
      rawKeyCount: 0,
      completionPercent: 0,
      awardsUnlocked: 0,
      awardsTotal: 44,
      medalsTotal: 0,
      medals: {
        medalDistance: 0,
        medalReward: 0,
        medalchallenge1: 0,
        medalchallenge2: 0,
        medalchallenge3: 0,
        medalchallenge4: 0,
        medalchallenge5: 0,
      },
      awardProgress: {},
      bestScore: 0,
      bestDistance: 0,
      bestZone: 0,
      bestCombo: 0,
      totalKills: 0,
      timePlayedSeconds: 0,
      equippedSkin: 'Default',
      equippedWeapon: 'Rogue Dagger',
      tutorialDone: false,
      gameCompleted: false,
      challengesUnlocked: false,
      settings: {
        quality: 'medium',
        language: 'en',
        muted: false,
      },
      decodeErrors: [],
    });
  });

  it('returns empty prefix cleanly when neither storage nor fallbackPrefix provides one', () => {
    const storage = new MemoryStorage();
    const summary = inspectRs1Saves(storage);
    expect(summary.hasSaveData).toBe(false);
    expect(summary.storagePrefix).toBe('');
  });

  it('decodes a realistic mid-game RS1 save with medals, awards, stats, info, and settings', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      `${PREFIX}#rogueSoulBetaStats`,
      makeSol('rogueSoulBetaStats', {
        equipedSkin: 3,
        equipedWeapon: 'cimitar',
        generalTab: solAssoc({
          bestScore: 11_450.4,
          bestDistance: 2_380.6,
          bestZone: 5,
          bestCombo: 21,
          totalKilled: 348,
          timePlayed: 1_924.8,
          medalDistance: 3,
          medalReward: 3,
          medalchallenge1: 4,
          medalchallenge2: 2,
          medalchallenge3: 1,
          medalchallenge4: 0,
          medalchallenge5: 2,
          medalchallenge6: 4, // Must be ignored (only 7 official medals count toward 28)
        }),
      }),
    );
    storage.setItem(
      `${PREFIX}#rogueSoulBetaInfo`,
      makeSol('rogueSoulBetaInfo', {
        tutorialDone: true,
        gameCompleted: true,
        challengesUnlocked: 1,
      }),
    );
    storage.setItem(
      `${PREFIX}#gameSettings`,
      makeSol('gameSettings', {
        quality: 'high',
        currentLanguage: 'fr',
        muted: true,
      }),
    );

    // 3 completed awards + 1 in-progress (done: false)
    storage.setItem(`${PREFIX}#awardGoldFigther`, makeSol('awardGoldFigther', { done: true, current: 1 }));
    storage.setItem(`${PREFIX}#awardWeaponGuard`, makeSol('awardWeaponGuard', { done: true, current: 20 }));
    storage.setItem(`${PREFIX}#awardSoulGame`, makeSol('awardSoulGame', { done: true, current: 1 }));
    storage.setItem(`${PREFIX}#awardWeaponKnight`, makeSol('awardWeaponKnight', { done: false, current: 3 }));

    // RS2 key should be ignored completely
    storage.setItem('127.0.0.1/game/rogue-soul-2-game.swf/#sgrg2/ressource', makeSol('sgrg2/ressource', { soulons: 999 }));

    const summary = inspectRs1Saves(storage, { swfPathMatch: 'roguesoul.swf' });
    expect(summary.hasSaveData).toBe(true);
    expect(summary.storagePrefix).toBe(PREFIX);
    expect(summary.rawKeyCount).toBe(7);
    expect(summary.medalsTotal).toBe(15); // 3+3+4+2+1+0+2
    expect(summary.medals).toEqual({
      medalDistance: 3,
      medalReward: 3,
      medalchallenge1: 4,
      medalchallenge2: 2,
      medalchallenge3: 1,
      medalchallenge4: 0,
      medalchallenge5: 2,
    });
    expect(summary.awardsUnlocked).toBe(3);
    expect(summary.awardProgress).toEqual({
      GoldFigther: { done: true, current: 1 },
      WeaponGuard: { done: true, current: 20 },
      SoulGame: { done: true, current: 1 },
      WeaponKnight: { done: false, current: 3 },
    });
    expect(summary.awardsTotal).toBe(44);
    expect(summary.completionPercent).toBe(Math.round((100 * (15 + 3)) / 72)); // 25
    expect(summary.bestScore).toBe(11_450);
    expect(summary.bestDistance).toBe(2_381);
    expect(summary.bestZone).toBe(5);
    expect(summary.bestCombo).toBe(21);
    expect(summary.totalKills).toBe(348);
    expect(summary.timePlayedSeconds).toBe(1_925);
    expect(summary.equippedSkin).toBe('Borin Hood');
    expect(summary.equippedWeapon).toBe('Scimitar');
    expect(summary.tutorialDone).toBe(true);
    expect(summary.gameCompleted).toBe(true);
    expect(summary.challengesUnlocked).toBe(true);
    expect(summary.settings).toEqual({
      quality: 'high',
      language: 'fr',
      muted: true,
    });
    expect(summary.decodeErrors).toEqual([]);
  });

  it('computes 100% completion for all 7 maxed medals (28) and all 44 RS1 awards', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      `${PREFIX}#rogueSoulBetaStats`,
      makeSol('rogueSoulBetaStats', {
        equipedSkin: 5,
        equipedWeapon: 'claymore',
        generalTab: solAssoc({
          bestScore: 25_000,
          bestDistance: 4_500,
          bestZone: 6,
          bestCombo: 40,
          totalKilled: 2_500,
          timePlayed: 10_000,
          medalDistance: 9, // clamped to 4
          medalReward: 4,
          medalchallenge1: 4,
          medalchallenge2: 4,
          medalchallenge3: 4,
          medalchallenge4: 4,
          medalchallenge5: 4,
        }),
      }),
    );

    for (const awardName of ALL_44_AWARD_NAMES) {
      storage.setItem(
        `${PREFIX}#award${awardName}`,
        makeSol(`award${awardName}`, { done: true, current: 1, isNew: false }),
      );
    }

    const summary = inspectRs1Saves(storage);
    expect(summary.hasSaveData).toBe(true);
    expect(summary.medalsTotal).toBe(28);
    expect(summary.awardsUnlocked).toBe(44);
    expect(summary.completionPercent).toBe(100);
    expect(summary.equippedSkin).toBe('Soul Driver');
    expect(summary.equippedWeapon).toBe('Claymore');
    expect(summary.decodeErrors).toEqual([]);
  });

  it('handles #gameSettings alone as no gameplay save data and recovers from corrupt payloads', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      `${PREFIX}#gameSettings`,
      makeSol('gameSettings', { quality: 'low', currLanguage: 'en', muted: false }),
    );
    const settingsOnly = inspectRs1Saves(storage);
    expect(settingsOnly.hasSaveData).toBe(false);
    expect(settingsOnly.settings.quality).toBe('low');

    // Add corrupt entries + one valid award
    storage.setItem(`${PREFIX}#rogueSoulBetaStats`, '!!!BAD_BASE64!!!');
    storage.setItem(`${PREFIX}#rogueSoulBetaInfo`, bytesToBase64(new Uint8Array([1, 2, 3, 4])));
    storage.setItem(`${PREFIX}#awardDove`, makeSol('awardDove', { done: true }));
    storage.setItem(`${PREFIX}#awardEmpty`, '');

    const recovered = inspectRs1Saves(storage);
    expect(recovered.hasSaveData).toBe(true);
    expect(recovered.awardsUnlocked).toBe(1);
    expect(recovered.completionPercent).toBe(Math.round(100 / 72));
    expect(recovered.decodeErrors.sort()).toEqual([
      '#rogueSoulBetaInfo',
      '#rogueSoulBetaStats',
    ]);
  });

  it('derives default /game/rogue-soul-1-game.swf fallback prefix from global location and handles edge storage cases', () => {
    const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
    Object.defineProperty(globalThis, 'location', {
      value: { hostname: 'play.onethesis.test' },
      configurable: true,
      writable: true,
    });

    try {
      const emptySummary = inspectRs1Saves(new MemoryStorage());
      expect(emptySummary.storagePrefix).toBe('play.onethesis.test/game/rogue-soul-1-game.swf/');

      Object.defineProperty(globalThis, 'location', {
        value: {
          hostname: 'anhducad1111.github.io',
          href: 'https://anhducad1111.github.io/rogue-soul-web/',
        },
        configurable: true,
        writable: true,
      });
      const subpathSummary = inspectRs1Saves(new MemoryStorage());
      expect(subpathSummary.storagePrefix).toBe(
        'anhducad1111.github.io/rogue-soul-web/game/rogue-soul-1-game.swf/',
      );

      Object.defineProperty(globalThis, 'location', {
        value: {
          hostname: 'play.onethesis.test',
          href: ':::not-a-valid-url:::',
        },
        configurable: true,
        writable: true,
      });
      const badHrefSummary = inspectRs1Saves(new MemoryStorage());
      expect(badHrefSummary.storagePrefix).toBe('play.onethesis.test/game/rogue-soul-1-game.swf/');
    } finally {
      if (originalLocation) {
        Object.defineProperty(globalThis, 'location', originalLocation);
      } else {
        delete (globalThis as { location?: unknown }).location;
      }
    }

    // Flaky storage where key() returns null + non-matching swfPathMatch falls back to all RS1 keys
    const realStorage = new MemoryStorage();
    realStorage.setItem(
      `${PREFIX}#rogueSoulBetaStats`,
      makeSol('rogueSoulBetaStats', {
        equippedSkin: 'assassin',
        equippedWeapon: 'axe',
        generalTab: [1, 2, 3], // Non-record generalTab falls back safely
      }),
    );
    realStorage.setItem(
      `${PREFIX}#rogueSoulBetaInfo`,
      makeSol('rogueSoulBetaInfo', {
        tutorialDone: 'invalid-string',
        gameCompleted: 0,
        challengesUnlocked: null,
      }),
    );
    realStorage.setItem(`${PREFIX}#award`, makeSol('award', { done: true }));

    const flakyStorage: Pick<Storage, 'length' | 'key' | 'getItem'> = {
      get length() {
        return realStorage.length + 1;
      },
      key(index: number) {
        if (index === 0) {
          return null;
        }
        return realStorage.key(index - 1);
      },
      getItem(key: string) {
        return realStorage.getItem(key);
      },
    };

    const summary = inspectRs1Saves(flakyStorage, { swfPathMatch: 'no-match-swf' });
    expect(summary.hasSaveData).toBe(true);
    expect(summary.equippedSkin).toBe('Assassin');
    expect(summary.equippedWeapon).toBe('Axe');
    expect(summary.medalsTotal).toBe(0);
    expect(summary.awardsUnlocked).toBe(0);
    expect(summary.tutorialDone).toBe(false);
    expect(summary.gameCompleted).toBe(false);
    expect(summary.challengesUnlocked).toBe(false);
  });
});
