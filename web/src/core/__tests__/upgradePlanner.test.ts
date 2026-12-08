/**
 * Unit tests and CODEX parity verification for pure RS2 Upgrade & Soulon Planner.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { CODEX } from '../gameData';
import { buildPresetSaveBundle } from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import type { StorageLike } from '../slotManager';
import { importRuffleSaveBundle } from '../solCodec';
import {
  computeUpgradePlan,
  computeUpgradeStepCost,
  createMaxedUpgradeTargets,
  extractCurrentUpgradeLevels,
  RS2_FARMABLE_ZONES,
  RS2_TOTAL_UPGRADE_LEVELS,
  RS2_TOTAL_UPGRADE_SOULONS,
  RS2_UPGRADE_SPECS,
} from '../upgradePlanner';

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

describe('upgradePlanner parity with CODEX', () => {
  it('matches all 9 upgrades, levelCosts, 38 total levels, 80,930 Soulons, and 10 farmable zones in codex.json', () => {
    expect(RS2_UPGRADE_SPECS).toHaveLength(CODEX.upgrades.length);
    let sumLevels = 0;
    let sumSoulons = 0;

    for (let i = 0; i < RS2_UPGRADE_SPECS.length; i += 1) {
      const spec = RS2_UPGRADE_SPECS[i];
      const codexEntry = CODEX.upgrades[i];
      expect(spec.id).toBe(codexEntry.id);
      expect(spec.title).toBe(codexEntry.title);
      expect(spec.maxLevel).toBe(codexEntry.maxLevel);
      expect(spec.levelCosts).toEqual(codexEntry.levelCosts);
      expect(spec.totalCost).toBe(codexEntry.totalCost);
      expect(spec.effectFormula).toBe(codexEntry.effectFormula);

      sumLevels += spec.maxLevel;
      sumSoulons += spec.totalCost;
    }

    expect(sumLevels).toBe(RS2_TOTAL_UPGRADE_LEVELS);
    expect(sumLevels).toBe(38);
    expect(sumSoulons).toBe(RS2_TOTAL_UPGRADE_SOULONS);
    expect(sumSoulons).toBe(80_930);

    const codexFarmable = CODEX.zones.filter((z) => z.badgeReward > 0);
    expect(RS2_FARMABLE_ZONES).toHaveLength(codexFarmable.length);
    for (let i = 0; i < RS2_FARMABLE_ZONES.length; i += 1) {
      const z = RS2_FARMABLE_ZONES[i];
      const cz = codexFarmable[i];
      expect(z.id).toBe(cz.id);
      expect(z.name).toBe(cz.name);
      expect(z.biome).toBe(cz.biome);
      expect(z.lengthMeters).toBe(cz.lengthMeters);
      expect(z.badgeReward).toBe(cz.badgeReward);
      expect(z.boss).toBe(cz.boss);
    }
  });
});

describe('computeUpgradePlan & farming recommendations', () => {
  it('computes fresh-to-max costs (80,930 S), shortfall, surplus, and top 3 farming zones accurately', () => {
    // Empty defaults -> 0/38 current, 0 cost, 0 shortfall
    const emptyPlan = computeUpgradePlan();
    expect(emptyPlan.currentLevelsTotal).toBe(0);
    expect(emptyPlan.targetLevelsTotal).toBe(0);
    expect(emptyPlan.totalCostSoulons).toBe(0);
    expect(emptyPlan.shortfallSoulons).toBe(0);
    expect(emptyPlan.allMaxedSoulonsRemaining).toBe(80_930);
    expect(emptyPlan.topFarmingZones.map((z) => z.zoneId)).toEqual([9, 10, 8]);
    expect(emptyPlan.topFarmingZones.every((z) => z.runsNeeded === 0)).toBe(true);

    // Fresh to Maxed All with 10,000 Soulons wallet -> 70,930 shortfall
    const maxedTargets = createMaxedUpgradeTargets();
    const fullPlan = computeUpgradePlan({
      currentLevels: extractCurrentUpgradeLevels(null),
      targetLevels: maxedTargets,
      walletSoulons: 10_000,
    });
    expect(fullPlan.currentLevelsTotal).toBe(0);
    expect(fullPlan.targetLevelsTotal).toBe(38);
    expect(fullPlan.levelsGained).toBe(38);
    expect(fullPlan.totalCostSoulons).toBe(80_930);
    expect(fullPlan.shortfallSoulons).toBe(70_930);
    expect(fullPlan.surplusSoulons).toBe(0);

    // Zone 9 (1000 S / 475m = 210.5 S/100m), Zone 10 (1100 S / 550m = 200.0), Zone 8 (900 S / 450m = 200.0)
    expect(fullPlan.topFarmingZones[0]).toMatchObject({
      zoneId: 9,
      badgeReward: 1000,
      soulonsPer100m: 210.5,
      runsNeeded: 71,
      isUnlocked: true,
    });
    expect(fullPlan.topFarmingZones[1]).toMatchObject({
      zoneId: 10,
      badgeReward: 1100,
      soulonsPer100m: 200,
      runsNeeded: 65,
    });
    expect(fullPlan.topFarmingZones[2]).toMatchObject({
      zoneId: 8,
      badgeReward: 900,
      soulonsPer100m: 200,
      runsNeeded: 79,
    });

    // Early-game player capped at Zone 4 sees Zones 4, 3, 2 ranked cleanly
    const earlyPlan = computeUpgradePlan({
      currentLevels: { Agility: 1, Armor: 0 },
      targetLevels: { Agility: 3, Armor: 1 },
      walletSoulons: 500,
      maxUnlockedZone: 4,
    });
    // Agility 1->3 = 600 + 1200 = 1800; Armor 0->1 = 2000; total = 3800; shortfall = 3300
    expect(earlyPlan.totalCostSoulons).toBe(3_800);
    expect(earlyPlan.shortfallSoulons).toBe(3_300);
    expect(earlyPlan.topFarmingZones.map((z) => z.zoneId)).toEqual([4, 3, 2]);
    expect(earlyPlan.topFarmingZones[0].runsNeeded).toBe(7); // ceil(3300 / 500)
  });

  it('hydrates cleanly from live RS2 save summaries and clamps out-of-range / non-finite targets safely', () => {
    const storage = new MemoryStorage();
    importRuffleSaveBundle(
      storage,
      buildPresetSaveBundle('bossRush'),
      '127.0.0.1/game/rogue-soul-2-game.swf/',
      'rs2',
    );
    const liveSummary = inspectRuffleSaves(storage, { swfPathMatch: 'rogue-soul-2-game.swf' });
    const current = extractCurrentUpgradeLevels(liveSummary);

    // bossRush has all 9 upgrades maxed -> 0 remaining cost, nextLevelCost null, surplus = wallet
    const maxedPlan = computeUpgradePlan({
      currentLevels: current,
      targetLevels: createMaxedUpgradeTargets(),
      walletSoulons: liveSummary.soulons,
    });
    expect(maxedPlan.currentLevelsTotal).toBe(38);
    expect(maxedPlan.allMaxedSoulonsRemaining).toBe(0);
    expect(maxedPlan.surplusSoulons).toBe(50_000);
    expect(maxedPlan.rows.every((r) => r.nextLevelCost === null)).toBe(true);

    // Non-finite and target < current inputs clamp cleanly
    expect(computeUpgradeStepCost(RS2_UPGRADE_SPECS[0], 2, 0)).toBe(0);
    expect(computeUpgradeStepCost(RS2_UPGRADE_SPECS[0], Number.NaN, 2)).toBe(900);
    const clampedPlan = computeUpgradePlan({
      currentLevels: { Agility: 2, Armor: Number.NaN },
      targetLevels: { Agility: 0, Armor: 99 },
      walletSoulons: Number.NaN,
      maxUnlockedZone: Number.NaN,
      maxRecommendations: 2,
    });
    expect(clampedPlan.rows[0].targetLevel).toBe(2); // never below current
    expect(clampedPlan.rows[2].targetLevel).toBe(1); // capped at maxLevel 1
    expect(clampedPlan.totalCostSoulons).toBe(2_000);
    expect(clampedPlan.topFarmingZones).toHaveLength(2);
  });

  it('computes single-step nextLevelCost and tie-breaks equal Soulons/100m zones by higher badgeReward', () => {
    // Zone 10 (1100 S / 550m = 200.0 S/100m) must rank ahead of Zone 8 (900 S / 450m = 200.0 S/100m)
    const plan = computeUpgradePlan({
      currentLevels: { Agility: 0, Armor: 0 },
      targetLevels: { Agility: 1, Armor: 0 },
      walletSoulons: 0,
      maxUnlockedZone: 10,
      maxRecommendations: 5,
    });
    const agility = plan.rows.find((r) => r.id === 'Agility');
    expect(agility?.nextLevelCost).toBe(300);
    expect(plan.totalCostSoulons).toBe(300);
    expect(plan.shortfallSoulons).toBe(300);
    expect(plan.topFarmingZones.slice(0, 3).map((z) => z.zoneId)).toEqual([9, 10, 8]);
    expect(plan.topFarmingZones[0].runsNeeded).toBe(1);
  });
});
