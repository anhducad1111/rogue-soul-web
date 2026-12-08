/**
 * Reverse-engineered Rogue Soul 2 game database types and query helpers.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import codexJson from '../data/codex.json';
import comparisonJson from '../data/comparison.json';
import type { SkinCategory } from './rs2Schema';

export type { SkinCategory };

export interface StageMeta {
  width: number;
  height: number;
  fps: number;
}

export interface CodexMeta {
  title: string;
  developer: string;
  stage: StageMeta;
  swfVersion: number;
  completionPointsMax: number;
  starsMax: number;
  totalShopCost: number;
}

export interface ControlPreset {
  forwards: number;
  backwards: number;
  jump: number;
  dropDown: number;
  slide: number;
  projectile: number;
}

export interface SystemControls {
  pause: number[];
  confirm: number[];
  debugShow: number;
  debugHide: number;
}

export interface KeyCodeRange {
  label: string;
  min: number;
  max: number;
}

export interface KeyCodeSingle {
  label: string;
  code: number;
}

export interface ControlsData {
  arrows: ControlPreset;
  wasd: ControlPreset;
  system: SystemControls;
  validRebindKeyCodes: {
    ranges: KeyCodeRange[];
    singles: KeyCodeSingle[];
  };
}

export interface PhysicsConstants {
  groundY: number;
  gravity: number;
  gravityProj: number;
  maxSpeedY: number;
  maxSpeedX: number;
  xDeath: number;
  yDeath: number;
  baseSpeedX: number;
  projSpeedBase: number;
  glideCostBase: number;
  jumpImpulse: number;
  doubleJumpImpulse: number;
  coyoteFrames: number;
  staminaMax: number;
  staminaRegenPerFrame: number;
  glideTerminalFall: number;
  invulnFrames: number;
  comboBaseFrames: number;
  comboBonusPerKill: number;
}

export interface PowerupEntry {
  id: string;
  title: string;
  durationSec: number;
  description: string;
}

export interface PowerupsData {
  amuletBonusSec: number;
  items: PowerupEntry[];
}

export interface MissionEntry {
  index: number;
  instruction: string;
  event: string;
  target: number;
}

export interface ZoneEntry {
  id: number;
  name: string;
  biome: 'ruins' | 'town' | 'village';
  lengthMeters: number;
  startSpeed: number;
  maxSpeed: number;
  skillUnlock: string | null;
  boss: string | null;
  badgeReward: number;
  missions: MissionEntry[];
}

export interface EnemyEntry {
  id: string;
  name: string;
  isBoss: boolean;
  hp: number;
  soulons: number;
  firstZone: number;
  description: string;
  defenses: string;
  counterplay: string;
}

export interface UpgradeEntry {
  id: string;
  title: string;
  maxLevel: number;
  baseCost: number;
  levelCosts: number[];
  totalCost: number;
  description: string;
  effectFormula: string;
}

export type ShopItemCategory = 'move' | 'luxe';

export interface ShopItemEntry {
  id: string;
  title: string;
  category: ShopItemCategory;
  cost: number;
  detail: string;
  description: string;
}

export interface SkinEntry {
  id: string;
  label: string;
  name: string;
  category: SkinCategory;
  starCost: number;
  order: number;
  note: string;
}

export interface SkinsData {
  tierGates: number[];
  items: SkinEntry[];
}

export type ChallengeType = 'collector' | 'hunter' | 'acrobat' | 'marksman';

export interface ChallengeEntry {
  id: number;
  title: string;
  type: ChallengeType;
  infinite: boolean;
  biome: 'ruins' | 'town' | 'village';
  prereq: string;
  scoreThresholds: number[];
  starRewards: number[];
  description: string;
}

export type ArenaSpawnMode = 'sequential' | 'simultaneous';

export interface ArenaEntry {
  id: number;
  title: string;
  bosses: string[];
  spawnMode: ArenaSpawnMode;
  description: string;
}

export interface SurvivalConfig {
  hardcoreZone: number;
  firstDiveMeters: number;
  intervalBaseMeters: number;
  intervalStepMeters: number;
  distanceTrophies: number[];
  scoreTrophies: number[];
}

export interface QuirkEntry {
  id: string;
  title: string;
  source: string;
  summary: string;
}

export interface CodexData {
  meta: CodexMeta;
  controls: ControlsData;
  physics: PhysicsConstants;
  powerups: PowerupsData;
  zones: ZoneEntry[];
  enemies: EnemyEntry[];
  upgrades: UpgradeEntry[];
  shopItems: ShopItemEntry[];
  skins: SkinsData;
  challenges: ChallengeEntry[];
  arenas: ArenaEntry[];
  survival: SurvivalConfig;
  quirks: QuirkEntry[];
}

export type CodexSearchCategory =
  | 'zone'
  | 'mission'
  | 'enemy'
  | 'upgrade'
  | 'shopItem'
  | 'skin'
  | 'challenge'
  | 'arena'
  | 'powerup'
  | 'quirk';

export const ALL_CODEX_SEARCH_CATEGORIES: readonly CodexSearchCategory[] = Object.freeze([
  'zone',
  'mission',
  'enemy',
  'upgrade',
  'shopItem',
  'skin',
  'challenge',
  'arena',
  'powerup',
  'quirk',
]);

export type CodexMatchType = 'exact' | 'prefix' | 'substring' | 'token' | 'fuzzy';

export interface CodexSearchOptions {
  categories?: readonly CodexSearchCategory[];
}

export interface CodexSearchResult {
  category: CodexSearchCategory;
  id: string;
  title: string;
  subtitle: string;
  matchedField: string;
  score: number;
  matchType: CodexMatchType;
}

export interface ComparisonRow {
  readonly id: string;
  readonly category: string;
  readonly rs1: string;
  readonly rs2: string;
}

export interface BossWeaknessCard {
  readonly id: string;
  readonly name: string;
  readonly as3Class: string;
  readonly zone: number;
  readonly hpLabel: string;
  readonly scrollSpeed: number;
  readonly rangedImmune: boolean;
  readonly vulnerabilityWindow: string;
  readonly signatureAttacks: readonly string[];
  readonly counterplay: readonly string[];
  readonly arenaNote: string;
}

interface ComparisonCatalogData {
  comparisonRows: ComparisonRow[];
  bossWeaknessCards: BossWeaknessCard[];
}

export const CODEX: CodexData = codexJson as CodexData;

const COMPARISON_DATA = comparisonJson as ComparisonCatalogData;
export const RS1_VS_RS2_COMPARISON: readonly ComparisonRow[] = Object.freeze(
  COMPARISON_DATA.comparisonRows,
);
export const BOSS_WEAKNESS_CARDS: readonly BossWeaknessCard[] = Object.freeze(
  COMPARISON_DATA.bossWeaknessCards,
);

/**
 * Exact cost formula from AS3 Upgrades.getCost():
 *   coef = currentLevel > 0 ? 2 * currentLevel : 1
 *   cost = baseCost * coef
 */
export function getUpgradeCost(baseCost: number, currentLevel: number): number {
  if (!Number.isFinite(baseCost) || baseCost <= 0 || !Number.isFinite(currentLevel) || currentLevel < 0) {
    return 0;
  }
  const lvl = Math.floor(currentLevel);
  const coef = lvl > 0 ? 2 * lvl : 1;
  return baseCost * coef;
}

/**
 * Sums the Soulon cost across all levels 0 .. maxLevel - 1 for an upgrade.
 */
export function getUpgradeTotalCost(baseCost: number, maxLevel: number): number {
  let total = 0;
  const levels = Math.max(0, Math.floor(maxLevel));
  for (let lvl = 0; lvl < levels; lvl += 1) {
    total += getUpgradeCost(baseCost, lvl);
  }
  return total;
}

interface SearchFieldSpec {
  readonly field: string;
  readonly text: string;
  readonly weight: number;
  readonly allowFuzzy?: boolean;
}

interface FieldMatchScore {
  readonly score: number;
  readonly matchedField: string;
  readonly matchType: CodexMatchType;
}

function computeSubsequenceScore(compactNeedle: string, textLower: string): number {
  if (compactNeedle.length < 3 || textLower.length < compactNeedle.length) {
    return 0;
  }

  let qi = 0;
  let firstIdx = -1;
  let lastIdx = -1;
  let boundaryHits = 0;

  for (let ti = 0; ti < textLower.length && qi < compactNeedle.length; ti += 1) {
    if (textLower[ti] === compactNeedle[qi]) {
      if (firstIdx < 0) {
        firstIdx = ti;
      }
      lastIdx = ti;
      if (ti === 0 || /[\s\-_/]/.test(textLower[ti - 1])) {
        boundaryHits += 1;
      }
      qi += 1;
    }
  }

  if (qi < compactNeedle.length || firstIdx < 0) {
    return 0;
  }

  const span = lastIdx - firstIdx + 1;
  const compactness = compactNeedle.length / span;
  if (compactness < 0.35) {
    return 0;
  }

  const boundaryBonus = Math.min(12, boundaryHits * 4);
  return Math.round(25 + compactness * 24 + boundaryBonus);
}

function scoreSearchFields(
  needle: string,
  tokens: readonly string[],
  compactNeedle: string,
  fields: readonly SearchFieldSpec[],
): FieldMatchScore | null {
  let best: FieldMatchScore | null = null;
  const lowered = fields.map((spec) => ({
    ...spec,
    lower: spec.text.toLowerCase(),
  }));

  // 1. Direct full-query match (exact > prefix > substring)
  for (const item of lowered) {
    if (item.lower.length === 0) {
      continue;
    }

    let baseScore = 0;
    let matchType: CodexMatchType | null = null;
    if (item.lower === needle) {
      baseScore = 100;
      matchType = 'exact';
    } else if (item.lower.startsWith(needle)) {
      baseScore = 90;
      matchType = 'prefix';
    } else if (item.lower.includes(needle)) {
      baseScore = 75;
      matchType = 'substring';
    }

    if (matchType !== null) {
      const weighted = Math.round(baseScore * item.weight);
      if (best === null || weighted > best.score) {
        best = {
          score: weighted,
          matchedField: item.field,
          matchType,
        };
      }
    }
  }

  if (best !== null) {
    return best;
  }

  // 2. Multi-token match across all candidate fields
  if (tokens.length > 1) {
    const combined = lowered.map((item) => item.lower).join(' ');
    if (tokens.every((token) => combined.includes(token))) {
      let primaryHits = 0;
      let firstMatchedField = lowered[0].field;
      let foundFirst = false;

      for (const token of tokens) {
        if (lowered[0].lower.includes(token)) {
          primaryHits += 1;
        }
        if (!foundFirst) {
          const hit = lowered.find((item) => item.lower.includes(token));
          if (hit) {
            firstMatchedField = hit.field;
            foundFirst = true;
          }
        }
      }

      const ratio = primaryHits / tokens.length;
      return {
        score: Math.round(58 + ratio * 14),
        matchedField: firstMatchedField,
        matchType: 'token',
      };
    }
  }

  // 3. Fuzzy ordered subsequence match on primary/high-signal fields
  if (compactNeedle.length >= 3) {
    for (const item of lowered) {
      if (!item.allowFuzzy || item.lower.length === 0) {
        continue;
      }
      const subScore = computeSubsequenceScore(compactNeedle, item.lower);
      if (subScore > 0) {
        const weighted = Math.round(subScore * item.weight);
        if (best === null || weighted > best.score) {
          best = {
            score: weighted,
            matchedField: item.field,
            matchType: 'fuzzy',
          };
        }
      }
    }
  }

  return best;
}

/**
 * Case-insensitive multi-token and fuzzy-ranked search across all codex collections,
 * with optional category filtering.
 */
export function searchCodex(
  query: string,
  options?: CodexSearchOptions,
): CodexSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [];
  }

  const allowedCategories =
    options?.categories !== undefined && options.categories.length > 0
      ? new Set<CodexSearchCategory>(options.categories)
      : null;

  const isCategoryAllowed = (category: CodexSearchCategory): boolean =>
    allowedCategories === null || allowedCategories.has(category);

  const tokens = needle.split(/\s+/).filter((token) => token.length > 0);
  const compactNeedle = needle.replace(/[^a-z0-9]/g, '');
  const results: CodexSearchResult[] = [];

  if (isCategoryAllowed('zone') || isCategoryAllowed('mission')) {
    for (const zone of CODEX.zones) {
      if (isCategoryAllowed('zone')) {
        const fields: SearchFieldSpec[] = [
          { field: 'zone', text: zone.name, weight: 1.25, allowFuzzy: true },
          { field: 'zone', text: zone.biome, weight: 1.0 },
        ];
        if (zone.boss !== null) {
          fields.push({ field: 'boss', text: zone.boss, weight: 1.3, allowFuzzy: true });
        }
        if (zone.skillUnlock !== null) {
          fields.push({ field: 'zone', text: zone.skillUnlock, weight: 1.15, allowFuzzy: true });
        }

        const match = scoreSearchFields(needle, tokens, compactNeedle, fields);
        if (match !== null) {
          results.push({
            category: 'zone',
            id: String(zone.id),
            title: zone.name,
            subtitle: `${zone.biome} · ${zone.lengthMeters}m${zone.boss ? ` · Boss: ${zone.boss}` : ''}`,
            matchedField: match.matchedField,
            score: match.score,
            matchType: match.matchType,
          });
        }
      }

      if (isCategoryAllowed('mission')) {
        for (const mission of zone.missions) {
          const match = scoreSearchFields(needle, tokens, compactNeedle, [
            { field: 'instruction', text: mission.instruction, weight: 1.15, allowFuzzy: true },
          ]);
          if (match !== null) {
            results.push({
              category: 'mission',
              id: `${zone.id}:${mission.index}`,
              title: mission.instruction,
              subtitle: `${zone.name} Mission #${mission.index + 1}`,
              matchedField: match.matchedField,
              score: match.score,
              matchType: match.matchType,
            });
          }
        }
      }
    }
  }

  if (isCategoryAllowed('enemy')) {
    for (const enemy of CODEX.enemies) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'name', text: enemy.name, weight: 1.35, allowFuzzy: true },
        { field: 'id', text: enemy.id, weight: 1.2, allowFuzzy: true },
        { field: 'description', text: enemy.description, weight: 0.95 },
        { field: 'defenses', text: enemy.defenses, weight: 0.95 },
        { field: 'counterplay', text: enemy.counterplay, weight: 0.9 },
      ]);
      if (match !== null) {
        results.push({
          category: 'enemy',
          id: enemy.id,
          title: enemy.name,
          subtitle: enemy.isBoss
            ? `Boss · ${enemy.hp} HP · Zone ${enemy.firstZone}`
            : `${enemy.soulons} Soulons · Zone ${enemy.firstZone}`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('upgrade')) {
    for (const upgrade of CODEX.upgrades) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'title', text: upgrade.title, weight: 1.3, allowFuzzy: true },
        { field: 'description', text: upgrade.id, weight: 1.15, allowFuzzy: true },
        { field: 'description', text: upgrade.description, weight: 0.95 },
        { field: 'description', text: upgrade.effectFormula, weight: 0.9 },
      ]);
      if (match !== null) {
        results.push({
          category: 'upgrade',
          id: upgrade.id,
          title: upgrade.title,
          subtitle: `Max Lv.${upgrade.maxLevel} · Total ${upgrade.totalCost.toLocaleString()} Soulons`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('shopItem')) {
    for (const item of CODEX.shopItems) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'title', text: item.title, weight: 1.3, allowFuzzy: true },
        { field: 'description', text: item.id, weight: 1.15, allowFuzzy: true },
        { field: 'description', text: item.detail, weight: 0.95 },
        { field: 'description', text: item.description, weight: 0.9 },
      ]);
      if (match !== null) {
        results.push({
          category: 'shopItem',
          id: item.id,
          title: item.title,
          subtitle: `${item.category === 'luxe' ? 'Black Market' : 'Move'} · ${item.cost.toLocaleString()} Soulons`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('skin')) {
    for (const skin of CODEX.skins.items) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'name', text: skin.name, weight: 1.3, allowFuzzy: true },
        { field: 'meta', text: skin.id, weight: 1.15, allowFuzzy: true },
        { field: 'meta', text: skin.label, weight: 1.1 },
        { field: 'meta', text: skin.category, weight: 1.0 },
        { field: 'meta', text: skin.note, weight: 0.9 },
      ]);
      if (match !== null) {
        results.push({
          category: 'skin',
          id: skin.id,
          title: skin.name,
          subtitle: `${skin.category} · ${skin.starCost} Stars`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('challenge')) {
    for (const challenge of CODEX.challenges) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'title', text: challenge.title, weight: 1.3, allowFuzzy: true },
        { field: 'description', text: challenge.type, weight: 1.1 },
        { field: 'description', text: challenge.description, weight: 0.9 },
      ]);
      if (match !== null) {
        results.push({
          category: 'challenge',
          id: String(challenge.id),
          title: challenge.title,
          subtitle: `${challenge.infinite ? 'Endless' : 'Standard'} ${challenge.type} · ${challenge.biome}`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('arena')) {
    for (const arena of CODEX.arenas) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'title', text: arena.title, weight: 1.3, allowFuzzy: true },
        { field: 'bosses', text: arena.bosses.join(' '), weight: 1.15, allowFuzzy: true },
        { field: 'bosses', text: arena.description, weight: 0.95 },
      ]);
      if (match !== null) {
        results.push({
          category: 'arena',
          id: String(arena.id),
          title: arena.title,
          subtitle: `${arena.spawnMode} · ${arena.bosses.join(' + ')}`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('powerup')) {
    for (const powerup of CODEX.powerups.items) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'title', text: powerup.title, weight: 1.3, allowFuzzy: true },
        { field: 'description', text: powerup.description, weight: 0.95 },
      ]);
      if (match !== null) {
        results.push({
          category: 'powerup',
          id: powerup.id,
          title: powerup.title,
          subtitle: `${powerup.durationSec}s (+${CODEX.powerups.amuletBonusSec}s with Amulet)`,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  if (isCategoryAllowed('quirk')) {
    for (const quirk of CODEX.quirks) {
      const match = scoreSearchFields(needle, tokens, compactNeedle, [
        { field: 'title', text: quirk.title, weight: 1.3, allowFuzzy: true },
        { field: 'summary', text: quirk.source, weight: 1.05 },
        { field: 'summary', text: quirk.summary, weight: 0.95 },
      ]);
      if (match !== null) {
        results.push({
          category: 'quirk',
          id: quirk.id,
          title: quirk.title,
          subtitle: quirk.source,
          matchedField: match.matchedField,
          score: match.score,
          matchType: match.matchType,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return results;
}
