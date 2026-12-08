/**
 * Pure Rogue Soul 2 Upgrade & Soulon Cost Planner.
 *
 * Strictly zero JSON imports (designed for the lazy `codexDrawer` chunk; exact
 * upgrade cost schedules & zone rewards are parity-verified against `codex.json`
 * in `src/core/__tests__/upgradePlanner.test.ts`).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { RogueSoul2SaveSummary } from './saveInspector';

export type Rs2UpgradeId =
  | 'Agility'
  | 'Ammunition'
  | 'Armor'
  | 'Dexterity'
  | 'Dodge'
  | 'Luck'
  | 'Parachute'
  | 'Piercing'
  | 'Soulons';

export interface UpgradeSpec {
  readonly id: Rs2UpgradeId;
  readonly title: string;
  readonly maxLevel: number;
  readonly levelCosts: readonly number[];
  readonly totalCost: number;
  readonly effectFormula: string;
}

export interface FarmableZoneSpec {
  readonly id: number;
  readonly name: string;
  readonly biome: 'ruins' | 'town' | 'village';
  readonly lengthMeters: number;
  readonly badgeReward: number;
  readonly boss: string | null;
}

export interface PlannedUpgradeRow {
  readonly id: Rs2UpgradeId;
  readonly title: string;
  readonly currentLevel: number;
  readonly targetLevel: number;
  readonly maxLevel: number;
  readonly levelsToBuy: number;
  readonly costSoulons: number;
  readonly nextLevelCost: number | null;
  readonly effectFormula: string;
}

export interface FarmingZoneRecommendation {
  readonly zoneId: number;
  readonly name: string;
  readonly biome: 'ruins' | 'town' | 'village';
  readonly badgeReward: number;
  readonly lengthMeters: number;
  readonly soulonsPer100m: number;
  readonly runsNeeded: number;
  readonly boss: string | null;
  readonly isUnlocked: boolean;
}

export interface UpgradePlanInput {
  readonly currentLevels?: Readonly<Partial<Record<string, number>>>;
  readonly targetLevels?: Readonly<Partial<Record<string, number>>>;
  readonly walletSoulons?: number;
  readonly maxUnlockedZone?: number;
  readonly maxRecommendations?: number;
}

export interface UpgradePlanResult {
  readonly rows: readonly PlannedUpgradeRow[];
  readonly currentLevelsTotal: number;
  readonly targetLevelsTotal: number;
  readonly maxLevelsTotal: number;
  readonly levelsGained: number;
  readonly totalCostSoulons: number;
  readonly walletSoulons: number;
  readonly shortfallSoulons: number;
  readonly surplusSoulons: number;
  readonly allMaxedSoulonsRemaining: number;
  readonly topFarmingZones: readonly FarmingZoneRecommendation[];
}

export const RS2_UPGRADE_SPECS: readonly UpgradeSpec[] = Object.freeze([
  Object.freeze({
    id: 'Agility',
    title: 'AGILITY',
    maxLevel: 3,
    levelCosts: Object.freeze([300, 600, 1200]),
    totalCost: 2100,
    effectFormula: '+0.34 horizontal speed per level (base 2.15)',
  }),
  Object.freeze({
    id: 'Ammunition',
    title: 'AMMUNITION',
    maxLevel: 5,
    levelCosts: Object.freeze([550, 1100, 2200, 3300, 4400]),
    totalCost: 11550,
    effectFormula: 'start = level, max = 5 + 3 * level',
  }),
  Object.freeze({
    id: 'Armor',
    title: 'ARMOR',
    maxLevel: 1,
    levelCosts: Object.freeze([2000]),
    totalCost: 2000,
    effectFormula: 'armor hits = 1 + level (up to 2 armor points)',
  }),
  Object.freeze({
    id: 'Dexterity',
    title: 'DEXTERITY',
    maxLevel: 4,
    levelCosts: Object.freeze([450, 900, 1800, 2700]),
    totalCost: 5850,
    effectFormula: 'throw start frame = 2 + level; projectile speed = 18 + 2 * level',
  }),
  Object.freeze({
    id: 'Dodge',
    title: 'DODGE',
    maxLevel: 5,
    levelCosts: Object.freeze([750, 1500, 3000, 4500, 6000]),
    totalCost: 15750,
    effectFormula: '2% dodge chance per level (max 10%)',
  }),
  Object.freeze({
    id: 'Luck',
    title: 'LUCK',
    maxLevel: 5,
    levelCosts: Object.freeze([650, 1300, 2600, 3900, 5200]),
    totalCost: 13650,
    effectFormula: '+4% item drop rate per level (max +20%)',
  }),
  Object.freeze({
    id: 'Parachute',
    title: 'GLIDING',
    maxLevel: 5,
    levelCosts: Object.freeze([600, 1200, 2400, 3600, 4800]),
    totalCost: 12600,
    effectFormula: 'glide stamina cost = 3.15 - 0.37 * level per frame (~1.5s + 1s per level)',
  }),
  Object.freeze({
    id: 'Piercing',
    title: 'PIERCING',
    maxLevel: 5,
    levelCosts: Object.freeze([450, 900, 1800, 2700, 3600]),
    totalCost: 9450,
    effectFormula: '4% pierce chance per level (max 20%)',
  }),
  Object.freeze({
    id: 'Soulons',
    title: 'PROSPECT',
    maxLevel: 5,
    levelCosts: Object.freeze([380, 760, 1520, 2280, 3040]),
    totalCost: 7980,
    effectFormula: 'multiplier = 100% + 10% * level (max 150%)',
  }),
]);

export const RS2_TOTAL_UPGRADE_LEVELS = 38;
export const RS2_TOTAL_UPGRADE_SOULONS = 80_930;

export const RS2_FARMABLE_ZONES: readonly FarmableZoneSpec[] = Object.freeze([
  Object.freeze({ id: 1, name: 'Zone 1', biome: 'ruins', lengthMeters: 240, badgeReward: 200, boss: null }),
  Object.freeze({ id: 2, name: 'Zone 2', biome: 'town', lengthMeters: 280, badgeReward: 300, boss: null }),
  Object.freeze({ id: 3, name: 'Zone 3', biome: 'village', lengthMeters: 325, badgeReward: 400, boss: null }),
  Object.freeze({ id: 4, name: 'Zone 4', biome: 'ruins', lengthMeters: 350, badgeReward: 500, boss: 'The Black Captain' }),
  Object.freeze({ id: 5, name: 'Zone 5', biome: 'town', lengthMeters: 375, badgeReward: 600, boss: null }),
  Object.freeze({ id: 6, name: 'Zone 6', biome: 'village', lengthMeters: 400, badgeReward: 700, boss: null }),
  Object.freeze({ id: 7, name: 'Zone 7', biome: 'ruins', lengthMeters: 425, badgeReward: 800, boss: 'The Engineer' }),
  Object.freeze({ id: 8, name: 'Zone 8', biome: 'town', lengthMeters: 450, badgeReward: 900, boss: null }),
  Object.freeze({ id: 9, name: 'Zone 9', biome: 'village', lengthMeters: 475, badgeReward: 1000, boss: null }),
  Object.freeze({ id: 10, name: 'Zone 10', biome: 'ruins', lengthMeters: 550, badgeReward: 1100, boss: 'Dark Zoul' }),
]);

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.floor(value)));
}

/**
 * Computes exact cumulative Soulon cost to raise an upgrade from `fromLevel` to `toLevel`.
 */
export function computeUpgradeStepCost(
  spec: UpgradeSpec,
  fromLevel: number,
  toLevel: number,
): number {
  const start = clampInt(fromLevel, 0, spec.maxLevel, 0);
  const end = clampInt(toLevel, start, spec.maxLevel, start);
  let total = 0;
  for (let lvl = start; lvl < end; lvl += 1) {
    total += spec.levelCosts[lvl];
  }
  return total;
}

/**
 * Extracts a normalized current-level map for all 9 RS2 upgrades from a live save summary.
 */
export function extractCurrentUpgradeLevels(
  summary: Pick<RogueSoul2SaveSummary, 'upgrades'> | null | undefined,
): Record<Rs2UpgradeId, number> {
  const map = {} as Record<Rs2UpgradeId, number>;
  const lookup = new Map<string, number>();
  if (summary) {
    for (const u of summary.upgrades) {
      lookup.set(u.id, u.level);
    }
  }
  for (const spec of RS2_UPGRADE_SPECS) {
    map[spec.id] = clampInt(lookup.get(spec.id), 0, spec.maxLevel, 0);
  }
  return map;
}

/**
 * Returns a target-level map with all 9 upgrades maxed to their cap (38/38 levels).
 */
export function createMaxedUpgradeTargets(): Record<Rs2UpgradeId, number> {
  const map = {} as Record<Rs2UpgradeId, number>;
  for (const spec of RS2_UPGRADE_SPECS) {
    map[spec.id] = spec.maxLevel;
  }
  return map;
}

/**
 * Computes a complete RS2 Upgrade & Soulon plan including per-upgrade costs,
 * remaining total to max, wallet shortfall/surplus, and top farming zones.
 */
export function computeUpgradePlan(input: UpgradePlanInput = {}): UpgradePlanResult {
  const walletSoulons = clampInt(input.walletSoulons, 0, Number.MAX_SAFE_INTEGER, 0);
  const maxUnlockedZone = clampInt(input.maxUnlockedZone, 1, 10, 10);
  const maxRecommendations = clampInt(input.maxRecommendations, 1, 10, 3);

  const rows: PlannedUpgradeRow[] = [];
  let currentLevelsTotal = 0;
  let targetLevelsTotal = 0;
  let totalCostSoulons = 0;
  let allMaxedSoulonsRemaining = 0;

  for (const spec of RS2_UPGRADE_SPECS) {
    const rawCurrent = input.currentLevels?.[spec.id];
    const currentLevel = clampInt(rawCurrent, 0, spec.maxLevel, 0);
    const rawTarget = input.targetLevels?.[spec.id];
    const targetLevel = clampInt(rawTarget, currentLevel, spec.maxLevel, currentLevel);
    const costSoulons = computeUpgradeStepCost(spec, currentLevel, targetLevel);
    const maxRemaining = computeUpgradeStepCost(spec, currentLevel, spec.maxLevel);
    const nextLevelCost =
      currentLevel < spec.maxLevel ? spec.levelCosts[currentLevel] : null;

    currentLevelsTotal += currentLevel;
    targetLevelsTotal += targetLevel;
    totalCostSoulons += costSoulons;
    allMaxedSoulonsRemaining += maxRemaining;

    rows.push({
      id: spec.id,
      title: spec.title,
      currentLevel,
      targetLevel,
      maxLevel: spec.maxLevel,
      levelsToBuy: targetLevel - currentLevel,
      costSoulons,
      nextLevelCost,
      effectFormula: spec.effectFormula,
    });
  }

  const shortfallSoulons = Math.max(0, totalCostSoulons - walletSoulons);
  const surplusSoulons = Math.max(0, walletSoulons - totalCostSoulons);

  const eligibleZones = RS2_FARMABLE_ZONES.filter((z) => z.id <= maxUnlockedZone);
  const rankedZones: FarmingZoneRecommendation[] = eligibleZones
    .map((zone) => {
      const soulonsPer100m = Math.round(((zone.badgeReward * 100) / zone.lengthMeters) * 10) / 10;
      const runsNeeded =
        shortfallSoulons > 0 ? Math.ceil(shortfallSoulons / zone.badgeReward) : 0;
      return {
        zoneId: zone.id,
        name: zone.name,
        biome: zone.biome,
        badgeReward: zone.badgeReward,
        lengthMeters: zone.lengthMeters,
        soulonsPer100m,
        runsNeeded,
        boss: zone.boss,
        isUnlocked: zone.id <= maxUnlockedZone,
      };
    })
    .sort((a, b) => {
      if (b.soulonsPer100m !== a.soulonsPer100m) {
        return b.soulonsPer100m - a.soulonsPer100m;
      }
      return b.badgeReward - a.badgeReward;
    })
    .slice(0, maxRecommendations);

  return {
    rows,
    currentLevelsTotal,
    targetLevelsTotal,
    maxLevelsTotal: RS2_TOTAL_UPGRADE_LEVELS,
    levelsGained: targetLevelsTotal - currentLevelsTotal,
    totalCostSoulons,
    walletSoulons,
    shortfallSoulons,
    surplusSoulons,
    allMaxedSoulonsRemaining,
    topFarmingZones: rankedZones,
  };
}
