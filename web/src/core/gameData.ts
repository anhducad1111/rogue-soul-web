/**
 * Reverse-engineered Rogue Soul 2 game database types and query helpers.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import codexJson from '../data/codex.json';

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

export type SkinCategory = 'costume' | 'weapon' | 'projectile' | 'parachute';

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

export interface CodexSearchResult {
  category: CodexSearchCategory;
  id: string;
  title: string;
  subtitle: string;
  matchedField: string;
}

export const CODEX: CodexData = codexJson as CodexData;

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

/**
 * Case-insensitive full-text search across all codex collections.
 */
export function searchCodex(query: string): CodexSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [];
  }

  const results: CodexSearchResult[] = [];

  for (const zone of CODEX.zones) {
    if (
      zone.name.toLowerCase().includes(needle) ||
      zone.biome.toLowerCase().includes(needle) ||
      (zone.boss !== null && zone.boss.toLowerCase().includes(needle)) ||
      (zone.skillUnlock !== null && zone.skillUnlock.toLowerCase().includes(needle))
    ) {
      results.push({
        category: 'zone',
        id: String(zone.id),
        title: zone.name,
        subtitle: `${zone.biome} · ${zone.lengthMeters}m${zone.boss ? ` · Boss: ${zone.boss}` : ''}`,
        matchedField: zone.boss && zone.boss.toLowerCase().includes(needle) ? 'boss' : 'zone',
      });
    }
    for (const mission of zone.missions) {
      if (mission.instruction.toLowerCase().includes(needle)) {
        results.push({
          category: 'mission',
          id: `${zone.id}:${mission.index}`,
          title: mission.instruction,
          subtitle: `${zone.name} Mission #${mission.index + 1}`,
          matchedField: 'instruction',
        });
      }
    }
  }

  for (const enemy of CODEX.enemies) {
    const matchedField = enemy.name.toLowerCase().includes(needle)
      ? 'name'
      : enemy.id.toLowerCase().includes(needle)
        ? 'id'
        : enemy.description.toLowerCase().includes(needle)
          ? 'description'
          : enemy.defenses.toLowerCase().includes(needle)
            ? 'defenses'
            : enemy.counterplay.toLowerCase().includes(needle)
              ? 'counterplay'
              : null;
    if (matchedField !== null) {
      results.push({
        category: 'enemy',
        id: enemy.id,
        title: enemy.name,
        subtitle: enemy.isBoss
          ? `Boss · ${enemy.hp} HP · Zone ${enemy.firstZone}`
          : `${enemy.soulons} Soulons · Zone ${enemy.firstZone}`,
        matchedField,
      });
    }
  }

  for (const upgrade of CODEX.upgrades) {
    if (
      upgrade.title.toLowerCase().includes(needle) ||
      upgrade.id.toLowerCase().includes(needle) ||
      upgrade.description.toLowerCase().includes(needle) ||
      upgrade.effectFormula.toLowerCase().includes(needle)
    ) {
      results.push({
        category: 'upgrade',
        id: upgrade.id,
        title: upgrade.title,
        subtitle: `Max Lv.${upgrade.maxLevel} · Total ${upgrade.totalCost.toLocaleString()} Soulons`,
        matchedField: upgrade.title.toLowerCase().includes(needle) ? 'title' : 'description',
      });
    }
  }

  for (const item of CODEX.shopItems) {
    if (
      item.title.toLowerCase().includes(needle) ||
      item.id.toLowerCase().includes(needle) ||
      item.detail.toLowerCase().includes(needle) ||
      item.description.toLowerCase().includes(needle)
    ) {
      results.push({
        category: 'shopItem',
        id: item.id,
        title: item.title,
        subtitle: `${item.category === 'luxe' ? 'Black Market' : 'Move'} · ${item.cost.toLocaleString()} Soulons`,
        matchedField: item.title.toLowerCase().includes(needle) ? 'title' : 'description',
      });
    }
  }

  for (const skin of CODEX.skins.items) {
    if (
      skin.name.toLowerCase().includes(needle) ||
      skin.id.toLowerCase().includes(needle) ||
      skin.label.toLowerCase().includes(needle) ||
      skin.category.toLowerCase().includes(needle) ||
      skin.note.toLowerCase().includes(needle)
    ) {
      results.push({
        category: 'skin',
        id: skin.id,
        title: skin.name,
        subtitle: `${skin.category} · ${skin.starCost} Stars`,
        matchedField: skin.name.toLowerCase().includes(needle) ? 'name' : 'meta',
      });
    }
  }

  for (const challenge of CODEX.challenges) {
    if (
      challenge.title.toLowerCase().includes(needle) ||
      challenge.type.toLowerCase().includes(needle) ||
      challenge.description.toLowerCase().includes(needle)
    ) {
      results.push({
        category: 'challenge',
        id: String(challenge.id),
        title: challenge.title,
        subtitle: `${challenge.infinite ? 'Endless' : 'Standard'} ${challenge.type} · ${challenge.biome}`,
        matchedField: challenge.title.toLowerCase().includes(needle) ? 'title' : 'description',
      });
    }
  }

  for (const arena of CODEX.arenas) {
    if (
      arena.title.toLowerCase().includes(needle) ||
      arena.description.toLowerCase().includes(needle) ||
      arena.bosses.some((b) => b.toLowerCase().includes(needle))
    ) {
      results.push({
        category: 'arena',
        id: String(arena.id),
        title: arena.title,
        subtitle: `${arena.spawnMode} · ${arena.bosses.join(' + ')}`,
        matchedField: arena.title.toLowerCase().includes(needle) ? 'title' : 'bosses',
      });
    }
  }

  for (const powerup of CODEX.powerups.items) {
    if (
      powerup.title.toLowerCase().includes(needle) ||
      powerup.description.toLowerCase().includes(needle)
    ) {
      results.push({
        category: 'powerup',
        id: powerup.id,
        title: powerup.title,
        subtitle: `${powerup.durationSec}s (+${CODEX.powerups.amuletBonusSec}s with Amulet)`,
        matchedField: powerup.title.toLowerCase().includes(needle) ? 'title' : 'description',
      });
    }
  }

  for (const quirk of CODEX.quirks) {
    if (
      quirk.title.toLowerCase().includes(needle) ||
      quirk.summary.toLowerCase().includes(needle) ||
      quirk.source.toLowerCase().includes(needle)
    ) {
      results.push({
        category: 'quirk',
        id: quirk.id,
        title: quirk.title,
        subtitle: quirk.source,
        matchedField: quirk.title.toLowerCase().includes(needle) ? 'title' : 'summary',
      });
    }
  }

  return results;
}
