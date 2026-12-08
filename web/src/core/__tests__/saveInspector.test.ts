/**
 * Unit tests for Rogue Soul 2 Ruffle save inspector and completion calculator.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { CODEX } from '../gameData';
import {
  computeOverallProgress,
  computeSurvivalTrophy,
  deriveDefaultStoragePrefix,
  inspectRuffleSaves,
} from '../saveInspector';
import { bytesToBase64 } from '../solCodec';

const UTF8_ENCODER = new TextEncoder();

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

/**
 * Minimal AMF3 .sol serializer for constructing realistic Rogue Soul 2 test fixtures.
 * Plain objects are encoded as AS3 associative arrays (0x09 with denseCount = 0),
 * matching Flash Player / Ruffle serialization of AS3 associative Arrays.
 */
function encodeAmf3Sol(name: string, entries: Record<string, unknown>): string {
  const bytes: number[] = [];
  const pushU8 = (v: number) => bytes.push(v & 0xff);
  const pushU16 = (v: number) => bytes.push((v >>> 8) & 0xff, v & 0xff);
  const pushU32 = (v: number) => {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, v, false);
    for (const b of new Uint8Array(buf)) pushU8(b);
  };
  const pushF64 = (v: number) => {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, v, false);
    for (const b of new Uint8Array(buf)) pushU8(b);
  };
  const pushU29 = (val: number) => {
    const u = val & 0x1fffffff;
    if (u < 0x80) pushU8(u);
    else if (u < 0x4000) {
      pushU8(((u >>> 7) & 0x7f) | 0x80);
      pushU8(u & 0x7f);
    } else if (u < 0x200000) {
      pushU8(((u >>> 14) & 0x7f) | 0x80);
      pushU8(((u >>> 7) & 0x7f) | 0x80);
      pushU8(u & 0x7f);
    } else {
      pushU8(((u >>> 22) & 0x7f) | 0x80);
      pushU8(((u >>> 15) & 0x7f) | 0x80);
      pushU8(((u >>> 8) & 0x7f) | 0x80);
      pushU8(u & 0xff);
    }
  };
  const pushStr = (s: string) => {
    const enc = UTF8_ENCODER.encode(s);
    pushU29((enc.length << 1) | 1);
    for (const b of enc) pushU8(b);
  };
  const pushVal = (v: unknown): void => {
    if (v === undefined) {
      pushU8(0x00);
    } else if (v === null) {
      pushU8(0x01);
    } else if (typeof v === 'boolean') {
      pushU8(v ? 0x03 : 0x02);
    } else if (typeof v === 'number') {
      if (Number.isInteger(v) && v >= -268_435_456 && v <= 268_435_455) {
        pushU8(0x04);
        pushU29(v);
      } else {
        pushU8(0x05);
        pushF64(v);
      }
    } else if (typeof v === 'string') {
      pushU8(0x06);
      pushStr(v);
    } else if (Array.isArray(v)) {
      pushU8(0x09);
      pushU29((v.length << 1) | 1);
      pushStr('');
      for (const item of v) pushVal(item);
    } else if (typeof v === 'object') {
      // AS3 associative Array (denseCount = 0)
      pushU8(0x09);
      pushU29(1);
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        pushStr(k);
        pushVal(val);
      }
      pushStr('');
    }
  };

  for (const [k, v] of Object.entries(entries)) {
    pushStr(k);
    pushVal(v);
    pushU8(0x00);
  }

  const body = new Uint8Array(bytes);
  const nameBytes = UTF8_ENCODER.encode(name);
  const inner: number[] = [
    0x54, 0x43, 0x53, 0x4f, // TCSO
    0x00, 0x04, 0x00, 0x00, 0x00, 0x00,
    (nameBytes.length >>> 8) & 0xff,
    nameBytes.length & 0xff,
    ...nameBytes,
    0x00, 0x00, 0x00, 0x03, // AMF3
    ...body,
  ];
  const full = new Uint8Array(6 + inner.length);
  full[0] = 0x00;
  full[1] = 0xbf;
  new DataView(full.buffer).setUint32(2, inner.length, false);
  full.set(inner, 6);
  // Keep helper references clean
  void pushU16;
  void pushU32;
  return bytesToBase64(full);
}

describe('computeSurvivalTrophy', () => {
  const distThresholds = CODEX.survival.distanceTrophies;
  const scoreThresholds = CODEX.survival.scoreTrophies;

  it('computes exact tiers 0..4 at every threshold boundary', () => {
    expect(computeSurvivalTrophy(-10, distThresholds)).toBe(0);
    expect(computeSurvivalTrophy(Number.NaN, distThresholds)).toBe(0);
    expect(computeSurvivalTrophy(0, distThresholds)).toBe(0);
    expect(computeSurvivalTrophy(499, distThresholds)).toBe(0);
    expect(computeSurvivalTrophy(500, distThresholds)).toBe(1);
    expect(computeSurvivalTrophy(1499, distThresholds)).toBe(1);
    expect(computeSurvivalTrophy(1500, distThresholds)).toBe(2);
    expect(computeSurvivalTrophy(2500, distThresholds)).toBe(3);
    expect(computeSurvivalTrophy(4000, distThresholds)).toBe(4);
    expect(computeSurvivalTrophy(99999, distThresholds)).toBe(4);

    expect(computeSurvivalTrophy(2999, scoreThresholds)).toBe(0);
    expect(computeSurvivalTrophy(3000, scoreThresholds)).toBe(1);
    expect(computeSurvivalTrophy(7000, scoreThresholds)).toBe(2);
    expect(computeSurvivalTrophy(20000, scoreThresholds)).toBe(3);
    expect(computeSurvivalTrophy(50000, scoreThresholds)).toBe(4);
  });
});

describe('computeOverallProgress', () => {
  it('matches Menu.getOverallProgressRatio() for 0%, mid-game, 100%, and out-of-range inputs', () => {
    const empty = computeOverallProgress({
      zonesCompleted: 0,
      zonesPerfect: 0,
      prisonersFreed: 0,
      missionsCompleted: 0,
      challengeStars: 0,
      survivalDistanceTrophy: 0,
      survivalScoreTrophy: 0,
      arenaMedals: 0,
    });
    expect(empty).toEqual({ points: 0, maxPoints: 174, percent: 0 });

    const mid = computeOverallProgress({
      zonesCompleted: 5, // 15
      zonesPerfect: 3, // 3
      prisonersFreed: 12, // 12
      missionsCompleted: 10, // 10
      challengeStars: 15, // 15
      survivalDistanceTrophy: 2, // 4
      survivalScoreTrophy: 1, // 2
      arenaMedals: 1, // 2 => total 63
    });
    expect(mid.points).toBe(63);
    expect(mid.maxPoints).toBe(174);
    expect(mid.percent).toBe(36.2);

    const full = computeOverallProgress({
      zonesCompleted: 10,
      zonesPerfect: 10,
      prisonersFreed: 30,
      missionsCompleted: 30,
      challengeStars: 48,
      survivalDistanceTrophy: 4,
      survivalScoreTrophy: 4,
      arenaMedals: 5,
    });
    expect(full).toEqual({ points: 174, maxPoints: 174, percent: 100 });

    // Clamps overflow / NaN / negative
    const clamped = computeOverallProgress({
      zonesCompleted: 99,
      zonesPerfect: -5,
      prisonersFreed: 100,
      missionsCompleted: Number.NaN,
      challengeStars: 999,
      survivalDistanceTrophy: 10,
      survivalScoreTrophy: -1,
      arenaMedals: 20,
    });
    expect(clamped.points).toBe(30 + 0 + 30 + 0 + 48 + 8 + 0 + 10);
  });
});

describe('deriveDefaultStoragePrefix', () => {
  it('formats standard Ruffle prefixes cleanly', () => {
    expect(deriveDefaultStoragePrefix('127.0.0.1')).toBe('127.0.0.1/game/rogue-soul-2-game.swf/');
    expect(deriveDefaultStoragePrefix('example.com', 'play/rs2.swf')).toBe('example.com/play/rs2.swf/');
    expect(deriveDefaultStoragePrefix('   ')).toBe('');
  });
});

describe('inspectRuffleSaves', () => {
  const PREFIX = '127.0.0.1/game/rogue-soul-2-game.swf/';

  it('returns clean default summary for empty storage', () => {
    const storage = new MemoryStorage();
    const summary = inspectRuffleSaves(storage, { fallbackPrefix: PREFIX });

    expect(summary.hasSaveData).toBe(false);
    expect(summary.storagePrefix).toBe(PREFIX);
    expect(summary.rawKeyCount).toBe(0);
    expect(summary.soulons).toBe(0);
    expect(summary.overallProgressPoints).toBe(0);
    expect(summary.overallProgressPercent).toBe(0);
    expect(summary.equipped).toEqual({
      costume: 'default',
      weapon: 'default',
      projectile: 'default',
      parachute: 'default',
    });
    expect(summary.upgrades).toHaveLength(9);
    expect(summary.upgrades.every((u) => u.level === 0)).toBe(true);
    expect(summary.skinsOwnedCount).toBe(4);
    expect(summary.skinsTotalCount).toBe(41);
    expect(summary.controls).toEqual(CODEX.controls.arrows);
    expect(summary.settings).toEqual({
      quality: 'medium',
      muted: false,
      sounds: true,
      music: true,
    });
    expect(summary.decodeErrors).toEqual([]);
  });

  it('decodes a realistic mid-game save with sparse 1-based AS3 arrays', () => {
    const storage = new MemoryStorage();

    storage.setItem(
      `${PREFIX}#sgrg2/ressource`,
      encodeAmf3Sol('sgrg2/ressource', {
        soulons: 12_450,
        starsTotal: 14,
        starsSpent: 9,
        upgrades: {
          Agility: ['Agility', 2, 3, 300],
          Ammunition: ['Ammunition', 3, 5, 550],
          Armor: ['Armor', 1, 1, 2000],
          Soulons: ['Prospect', 4, 5, 380],
        },
        shopItems: {
          MoveDrop: ['Drop Kick', true, 1000, 'move', ''],
          Amulet: ['Skullpted Amulet', true, 4300, 'luxe', '+ 5 sec'],
          Springs: ['Springs Boots', true, 3500, 'luxe', 'Pit rescue'],
          Arena: ['Arena', false, 100000, 'luxe', ''],
        },
      }),
    );

    storage.setItem(
      `${PREFIX}#sgrg2/skins`,
      encodeAmf3Sol('sgrg2/skins', {
        costume: 'assassin',
        weapon: 'axe',
        projectile: 'shuriken',
        parachute: 'leaf',
        skins: {
          CostDefault: ['Old Suit', 0, true, 1],
          CostHobo: ['Like a Hobo', 3, true, 2],
          CostAssassin: ['Assassin', 3, true, 3],
          WeapDefault: ['Rusty Dagger', 0, true, 1],
          WeapSword2: ["Orc's Blade", 2, true, 2],
          ProjDefault: ['Dagger', 0, true, 1],
          ParaDefault: ['Sand Parachute', 0, true, 1],
        },
      }),
    );

    // Sparse 1-based associative arrays for challengesStars and arenaStatus (how Ruffle stores AS3 sparse arrays)
    storage.setItem(
      `${PREFIX}#sgrg2/zone`,
      encodeAmf3Sol('sgrg2/zone', {
        zoneStatus: [3, 4, 3, 3, 3, 3, 2, 1, 1, 1, 1],
        zonePerfect: [false, true, true, false, false, true, false, false, false, false, false],
        zonePrisoners: [
          [false, false, false],
          [true, true, true],
          [true, true, false],
          [true, false, false],
          [false, false, false],
          [true, true, true],
        ],
        zoneMissions: [
          [false, false, false],
          [true, true, true],
          [true, false, false],
          [true, true, false],
        ],
        challengesStars: {
          '1': [true, true, true],
          '4': [true, true, false],
          '7': [true, false, false],
        },
        arenaStatus: {
          '1': 4,
          '2': 2,
          '3': 1,
          '4': 1,
          '5': 1,
        },
        survivalUnlocked: true,
      }),
    );

    storage.setItem(
      `${PREFIX}#sgrg2/stats`,
      encodeAmf3Sol('sgrg2/stats', {
        generalTab: {
          bestSurvivalDistance: 1620.4,
          bestSurvivalScore: 8450,
          bestSurvivalZone: 4,
          totalKilled: 412,
          bestCombo: 19,
          timePlayed: 1845.6,
        },
        skills: {
          stomp: true,
          doubleJump: true,
          glide: true,
          runWall: false,
          lockpick: false,
          swing: false,
        },
      }),
    );

    storage.setItem(
      `${PREFIX}#sgrg2/system`,
      encodeAmf3Sol('sgrg2/system', {
        controlsTab: {
          forwards: 68,
          backwards: 65,
          jump: 87,
          dropDown: 83,
          slide: 75,
          projectile: 74,
        },
      }),
    );

    storage.setItem(
      `${PREFIX}#settings/gameSettings`,
      encodeAmf3Sol('settings/gameSettings', {
        quality: 'high',
        muted: false,
        sounds: true,
        music: false,
      }),
    );

    const summary = inspectRuffleSaves(storage);
    expect(summary.hasSaveData).toBe(true);
    expect(summary.storagePrefix).toBe(PREFIX);
    expect(summary.rawKeyCount).toBe(6);
    expect(summary.soulons).toBe(12_450);
    expect(summary.starsAvailable).toBe(14);
    expect(summary.starsSpent).toBe(9);
    expect(summary.zonesCompleted).toBe(5);
    expect(summary.zonesPerfect).toBe(3);
    expect(summary.zoneDetails).toHaveLength(10);
    expect(summary.zoneDetails[0]).toEqual({
      zoneNumber: 1,
      unlocked: true,
      completed: true,
      perfect: true,
      prisoners: 3,
      missionsDone: 3,
      missionFlags: [true, true, true],
    });
    expect(summary.zoneDetails[1]).toEqual({
      zoneNumber: 2,
      unlocked: true,
      completed: true,
      perfect: true,
      prisoners: 2,
      missionsDone: 1,
      missionFlags: [true, false, false],
    });
    expect(summary.zoneDetails[2]).toEqual({
      zoneNumber: 3,
      unlocked: true,
      completed: true,
      perfect: false,
      prisoners: 1,
      missionsDone: 2,
      missionFlags: [true, true, false],
    });
    expect(summary.zoneDetails[5]).toEqual({
      zoneNumber: 6,
      unlocked: true,
      completed: false,
      perfect: false,
      prisoners: 0,
      missionsDone: 0,
      missionFlags: [false, false, false],
    });
    expect(summary.zoneDetails[6]).toEqual({
      zoneNumber: 7,
      unlocked: false,
      completed: false,
      perfect: false,
      prisoners: 0,
      missionsDone: 0,
      missionFlags: [false, false, false],
    });
    expect(summary.prisonersFreed).toBe(9);
    expect(summary.missionsCompleted).toBe(6);
    expect(summary.challengeStars).toBe(6);
    expect(summary.arenaMedals).toBe(1);
    expect(summary.survivalUnlocked).toBe(true);
    expect(summary.survivalBestDistance).toBe(1620);
    expect(summary.survivalBestScore).toBe(8450);
    expect(summary.survivalBestZone).toBe(4);
    expect(summary.survivalDistanceTrophy).toBe(2);
    expect(summary.survivalScoreTrophy).toBe(2);
    // Points: 5*3 + 3 + 9 + 6 + 6 + 2*2 + 2*2 + 1*2 = 15+3+9+6+6+4+4+2 = 49
    expect(summary.overallProgressPoints).toBe(49);
    expect(summary.overallProgressPercent).toBe(28.2);
    expect(summary.equipped).toEqual({
      costume: 'assassin',
      weapon: 'axe',
      projectile: 'shuriken',
      parachute: 'leaf',
    });
    expect(summary.upgrades.find((u) => u.id === 'Agility')?.level).toBe(2);
    expect(summary.upgrades.find((u) => u.id === 'Armor')?.level).toBe(1);
    expect(summary.shopItemsBought).toEqual(['MoveDrop', 'Amulet', 'Springs']);
    expect(summary.skinsOwnedCount).toBe(7);
    expect(summary.skillsUnlocked).toEqual(['stomp', 'doubleJump', 'glide']);
    expect(summary.totalKills).toBe(412);
    expect(summary.bestCombo).toBe(19);
    expect(summary.timePlayedSeconds).toBe(1846);
    expect(summary.controls).toEqual(CODEX.controls.wasd);
    expect(summary.settings).toEqual({
      quality: 'high',
      muted: false,
      sounds: true,
      music: false,
    });
    expect(summary.decodeErrors).toEqual([]);
  });

  it('computes 174/174 (100%) completion accurately for a maxed save', () => {
    const storage = new MemoryStorage();

    const fullUpgrades: Record<string, unknown> = {};
    for (const u of CODEX.upgrades) {
      fullUpgrades[u.id] = [u.title, u.maxLevel, u.maxLevel, u.baseCost];
    }
    const fullShop: Record<string, unknown> = {};
    for (const s of CODEX.shopItems) {
      fullShop[s.id] = [s.title, true, s.cost, s.category, s.detail];
    }
    const fullSkins: Record<string, unknown> = {};
    for (const sk of CODEX.skins.items) {
      fullSkins[sk.id] = [sk.name, sk.starCost, true, sk.order];
    }

    const fullChallenges: Record<string, boolean[]> = {};
    for (let c = 1; c <= 16; c += 1) {
      fullChallenges[String(c)] = [true, true, true];
    }
    const fullArena: Record<string, number> = {};
    for (let a = 1; a <= 5; a += 1) {
      fullArena[String(a)] = 4;
    }

    storage.setItem(
      `${PREFIX}#sgrg2/ressource`,
      encodeAmf3Sol('sgrg2/ressource', {
        soulons: 999_999,
        starsTotal: 0,
        starsSpent: 108,
        upgrades: fullUpgrades,
        shopItems: fullShop,
      }),
    );
    storage.setItem(
      `${PREFIX}#sgrg2/skins`,
      encodeAmf3Sol('sgrg2/skins', {
        costume: 'gold',
        weapon: 'claymore2',
        projectile: 'bow',
        parachute: 'jet',
        skins: fullSkins,
      }),
    );
    storage.setItem(
      `${PREFIX}#sgrg2/zone`,
      encodeAmf3Sol('sgrg2/zone', {
        zoneStatus: [3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
        zonePerfect: [false, true, true, true, true, true, true, true, true, true, true],
        zonePrisoners: [
          [false, false, false],
          ...Array.from({ length: 10 }, () => [true, true, true]),
        ],
        zoneMissions: [
          [false, false, false],
          ...Array.from({ length: 10 }, () => [true, true, true]),
        ],
        challengesStars: fullChallenges,
        arenaStatus: fullArena,
        survivalUnlocked: true,
      }),
    );
    storage.setItem(
      `${PREFIX}#sgrg2/stats`,
      encodeAmf3Sol('sgrg2/stats', {
        generalTab: {
          bestSurvivalDistance: 5200,
          bestSurvivalScore: 75_000,
          bestSurvivalZone: 12,
          totalKilled: 9999,
          bestCombo: 85,
          timePlayed: 36_000,
        },
        skills: {
          stomp: true,
          doubleJump: true,
          glide: true,
          runWall: true,
          lockpick: true,
          swing: true,
        },
      }),
    );

    const summary = inspectRuffleSaves(storage);
    expect(summary.overallProgressPoints).toBe(174);
    expect(summary.overallProgressPercent).toBe(100);
    expect(summary.zonesCompleted).toBe(10);
    expect(summary.zonesPerfect).toBe(10);
    expect(summary.prisonersFreed).toBe(30);
    expect(summary.missionsCompleted).toBe(30);
    expect(summary.challengeStars).toBe(48);
    expect(summary.arenaMedals).toBe(5);
    expect(summary.survivalDistanceTrophy).toBe(4);
    expect(summary.survivalScoreTrophy).toBe(4);
    expect(summary.skinsOwnedCount).toBe(41);
    expect(summary.shopItemsBought).toHaveLength(11);
    expect(summary.upgrades.every((u) => u.level === u.maxLevel)).toBe(true);
    expect(summary.skillsUnlocked).toHaveLength(6);
  });

  it('recovers gracefully from corrupted .sol payloads without throwing', () => {
    const storage = new MemoryStorage();
    storage.setItem(`${PREFIX}#sgrg2/ressource`, '!!!NOT_BASE64!!!');
    storage.setItem(`${PREFIX}#sgrg2/zone`, bytesToBase64(new Uint8Array([0xde, 0xad, 0xbe, 0xef])));
    storage.setItem(
      `${PREFIX}#sgrg2/stats`,
      encodeAmf3Sol('sgrg2/stats', {
        generalTab: { totalKilled: 55, bestCombo: 7 },
      }),
    );
    storage.setItem('unrelated_app_key', 'ignored');

    const summary = inspectRuffleSaves(storage, { swfPathMatch: 'rogue-soul-2-game.swf' });
    expect(summary.hasSaveData).toBe(true);
    expect(summary.totalKills).toBe(55);
    expect(summary.bestCombo).toBe(7);
    expect(summary.soulons).toBe(0);
    expect(summary.zonesCompleted).toBe(0);
    expect(summary.decodeErrors.sort()).toEqual(['#sgrg2/ressource', '#sgrg2/zone']);

    // Handles numeric booleans, sparse Storage returning null key/empty value, and global location fallback
    const sparse = {
      length: 3,
      key: (i: number) =>
        i === 0
          ? null
          : i === 1
            ? `${PREFIX}#sgrg2/ressource`
            : `${PREFIX}#sgrg2/zone`,
      getItem: (k: string) =>
        k.endsWith('#sgrg2/ressource')
          ? ''
          : encodeAmf3Sol('sgrg2/zone', {
              zoneStatus: [3, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1],
              zonePerfect: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
              zoneMissions: [[0, 0, 0], [1, 1, 0]],
              zonePrisoners: [[0, 0, 0], [1, 0, 0]],
              survivalUnlocked: 1,
            }),
    };
    const numericSummary = inspectRuffleSaves(sparse);
    expect(numericSummary.zonesPerfect).toBe(1);
    expect(numericSummary.missionsCompleted).toBe(2);
    expect(numericSummary.prisonersFreed).toBe(1);
    expect(numericSummary.survivalUnlocked).toBe(true);

    // Empty storage with globalThis.location.hostname derives root or subpath prefix cleanly
    const g = globalThis as { location?: { hostname?: string; href?: string } };
    const prevLocation = g.location;
    g.location = { hostname: '127.0.0.1' };
    try {
      const fallbackSummary = inspectRuffleSaves(new MemoryStorage());
      expect(fallbackSummary.storagePrefix).toBe('127.0.0.1/game/rogue-soul-2-game.swf/');

      g.location = {
        hostname: 'anhducad1111.github.io',
        href: 'https://anhducad1111.github.io/rogue-soul-web/',
      };
      const subpathSummary = inspectRuffleSaves(new MemoryStorage());
      expect(subpathSummary.storagePrefix).toBe(
        'anhducad1111.github.io/rogue-soul-web/game/rogue-soul-2-game.swf/',
      );

      g.location = { hostname: '127.0.0.1', href: ':::not-a-valid-url:::' };
      const malformedHrefSummary = inspectRuffleSaves(new MemoryStorage());
      expect(malformedHrefSummary.storagePrefix).toBe('127.0.0.1/game/rogue-soul-2-game.swf/');
    } finally {
      if (prevLocation === undefined) {
        delete g.location;
      } else {
        g.location = prevLocation;
      }
    }
  });
});
