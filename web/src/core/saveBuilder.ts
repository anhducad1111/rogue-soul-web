/**
 * Rogue Soul 2 binary SharedObject (.sol) save preset builder and patcher.
 * Generates byte-exact AMF3 SaveBackupBundle payloads matching decompiled AS3
 * SaveManager.as, Upgrades.as, ShopItems.as, SkinManager.as, StatsManager.as,
 * ZonesStats.as, ChallengesStats.as, ArenaStats.as, ButtonWiki.as, and ButtonGroup.as.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import {
  RS2_ARROW_CONTROLS,
  RS2_SKIN_SCHEMA,
  RS2_STARS_MAX,
  type SkinCategory,
} from './rs2Schema';
import {
  base64ToBytes,
  bytesToBase64,
  decodeSol,
  encodeSol,
  isRogueSoul2LogicalKey,
  solAssoc,
  solSparseArray,
  type SaveBackupBundle,
  type SolValue,
} from './solCodec';

export type SavePresetId = 'fresh' | 'allSkills' | 'bossRush' | 'survival' | 'maxed100';

export interface CustomSavePatch {
  soulons?: number;
  starsAvailable?: number;
  unlockAllZones?: boolean;
  unlockAllSkills?: boolean;
  unlockArena?: boolean;
  unlockChallenges?: boolean;
  unlockSurvival?: boolean;
  maxUpgrades?: boolean;
  unlockAllSkins?: boolean;
}

interface UpgradeSpec {
  readonly id: string;
  readonly title: string;
  readonly maxLevel: number;
  readonly baseCost: number;
}

interface ShopItemSpec {
  readonly id: string;
  readonly title: string;
  readonly cost: number;
  readonly category: 'move' | 'luxe';
  readonly detail: string;
}

interface MutableSaveState {
  soulons: number;
  starsTotal: number;
  starsSpent: number;
  upgradeLevels: Record<string, number>;
  shopItemsBought: Record<string, boolean>;
  equipped: Record<SkinCategory, string>;
  skinsBought: Record<string, boolean>;
  skinCategoryIndex: Record<'Cost' | 'Weap' | 'Proj' | 'Para', number>;
  skills: Record<SkillKey, boolean>;
  generalTab: Record<string, number>;
  fastModeEnabled: boolean;
  gameCompleted: boolean;
  hasCongrats100: boolean;
  hasSelectedKeys: boolean;
  hasUsedShop: boolean;
  hasUsedSkins: boolean;
  pathState: number;
  skillDemoSeen: Record<DemoSkillKey, boolean>;
  wikiEnemies: Record<string, number>;
  wikiLoot: Record<string, number>;
  controlsTab: Record<string, number>;
  clickedExtLinkTab: Record<string, boolean>;
  zoneStatus: number[];
  zonePerfect: boolean[];
  zoneMissions: boolean[][];
  zonePrisoners: boolean[][];
  challengesStatus: Record<number, number>;
  challengesStars: Record<number, boolean[]>;
  arenaStatus: Record<number, number>;
  survivalUnlocked: boolean;
  buttonGroupIndices: Record<ButtonGroupKey, number>;
}

type SkillKey = 'doubleJump' | 'glide' | 'lockpick' | 'runWall' | 'stomp' | 'swing';
type DemoSkillKey = 'doubleJump' | 'stomp' | 'glide' | 'runWall';
type ButtonGroupKey = 'costumes' | 'weapons' | 'projectiles' | 'parachutes';

const MANAGED_LOGICAL_KEYS = new Set<string>([
  '#sgrg2/ressource',
  '#sgrg2/skins',
  '#sgrg2/stats',
  '#sgrg2/system',
  '#sgrg2/zone',
  '#interface/buttonGroupscostumes',
  '#interface/buttonGroupsweapons',
  '#interface/buttonGroupsprojectiles',
  '#interface/buttonGroupsparachutes',
]);

// Exact tuple metadata matching AS3 Upgrades.init()
const UPGRADE_SPECS: readonly UpgradeSpec[] = [
  { id: 'Agility', title: 'Agility', maxLevel: 3, baseCost: 300 },
  { id: 'Ammunition', title: 'Ammunition', maxLevel: 5, baseCost: 550 },
  { id: 'Armor', title: 'Armor', maxLevel: 1, baseCost: 2000 },
  { id: 'Dexterity', title: 'Dexterity', maxLevel: 4, baseCost: 450 },
  { id: 'Dodge', title: 'Dodge', maxLevel: 5, baseCost: 750 },
  { id: 'Luck', title: 'Luck', maxLevel: 5, baseCost: 650 },
  { id: 'Parachute', title: 'Gliding', maxLevel: 5, baseCost: 600 },
  { id: 'Piercing', title: 'Piercing', maxLevel: 5, baseCost: 450 },
  { id: 'Soulons', title: 'Prospect', maxLevel: 5, baseCost: 380 },
];

// Exact tuple metadata matching AS3 ShopItems.init()
const SHOP_ITEM_SPECS: readonly ShopItemSpec[] = [
  { id: 'MoveDrop', title: 'Drop Kick', cost: 1000, category: 'move', detail: '' },
  { id: 'MoveFlip', title: 'Back Flip', cost: 1000, category: 'move', detail: '' },
  { id: 'MoveHeadbutt', title: 'Headbutt', cost: 1000, category: 'move', detail: '' },
  { id: 'MoveStab', title: 'Stab', cost: 1000, category: 'move', detail: '' },
  { id: 'MoveUpSlash', title: 'Up Slash', cost: 1000, category: 'move', detail: '' },
  {
    id: 'Amulet',
    title: 'Skullpted Amulet',
    cost: 4300,
    category: 'luxe',
    detail: '+ 5 sec Powers-ups duration',
  },
  {
    id: 'Gauntlet',
    title: 'Cursed Gauntlet',
    cost: 6666,
    category: 'luxe',
    detail: '+ 1 sec Combos duration',
  },
  { id: 'Arena', title: 'Arena', cost: 100000, category: 'luxe', detail: '' },
  {
    id: 'Springs',
    title: 'Springs Boots',
    cost: 3500,
    category: 'luxe',
    detail: 'Prevents 1 death by falling into pits',
  },
  { id: 'Statue', title: 'Statues', cost: 18000, category: 'luxe', detail: '' },
  {
    id: 'Talisman',
    title: 'Broken Soulon',
    cost: 5000,
    category: 'luxe',
    detail: 'Lets you attack while recovering',
  },
];

const SKILL_KEYS: readonly SkillKey[] = [
  'doubleJump',
  'glide',
  'lockpick',
  'runWall',
  'stomp',
  'swing',
];

const PARKOUR_SKILL_KEYS: readonly DemoSkillKey[] = [
  'doubleJump',
  'stomp',
  'glide',
  'runWall',
];

// Exact 16 enemy keys matching AS3 ButtonWiki.init()
const WIKI_ENEMY_KEYS: readonly string[] = [
  'archer',
  'assassin',
  'bandit',
  'berserker',
  'brute',
  'captain',
  'cultist',
  'guard',
  'guardelite',
  'engineer',
  'knight',
  'mage',
  'marauder',
  'soldier',
  'soldierelite',
  'wizard',
];

// Exact 14 loot keys matching AS3 ButtonWiki.init()
const WIKI_LOOT_KEYS: readonly string[] = [
  'soulon1',
  'soulon2',
  'soulon3',
  'purse',
  'cup',
  'lamp',
  'helmet',
  'chest',
  'crown',
  'pearl',
  'sapphire',
  'emerald',
  'ruby',
  'cross',
];

// Exact 65 lifetime keys matching AS3 StatsManager.init() (_general)
const GENERAL_STAT_KEYS: readonly string[] = [
  'challengeBest1',
  'challengeBest2',
  'challengeBest3',
  'challengeBest4',
  'challengeBest5',
  'challengeBest6',
  'challengeBest7',
  'challengeBest8',
  'challengeBest9',
  'challengeBest10',
  'challengeBest11',
  'challengeBest12',
  'challengeBest13',
  'challengeBest14',
  'challengeBest15',
  'challengeBest16',
  'bestSurvivalZone',
  'bestSurvivalScore',
  'bestSurvivalDistance',
  'bestKilledClose',
  'bestKilledRange',
  'bestCombo',
  'bestHeight',
  'archerKilled',
  'assassinKilled',
  'banditKilled',
  'berserkerKilled',
  'bruteKilled',
  'captainKilled',
  'cultistKilled',
  'guardeliteKilled',
  'guardKilled',
  'knightKilled',
  'engineerKilled',
  'mageKilled',
  'marauderKilled',
  'soldiereliteKilled',
  'soldierKilled',
  'totalKilled',
  'wizardKilled',
  'soulon1Got',
  'soulon2Got',
  'soulon3Got',
  'purseGot',
  'cupGot',
  'lampGot',
  'helmetGot',
  'chestGot',
  'crownGot',
  'pearlGot',
  'sapphireGot',
  'emeraldGot',
  'rubyGot',
  'crossGot',
  'coinGot',
  'armoritemGot',
  'armorLost',
  'clothGot',
  'flowerGave',
  'flowerGot',
  'projectileitemGot',
  'timeGlide',
  'timePlayed',
  'doubleJumpPerformed',
  'diveDone',
];

const CONTROL_KEYS: readonly string[] = [
  'forwards',
  'backwards',
  'jump',
  'dropDown',
  'slide',
  'projectile',
  'parachute',
];

const SKIN_CATEGORY_TO_INDEX_KEY: Readonly<Record<SkinCategory, 'Cost' | 'Weap' | 'Proj' | 'Para'>> = {
  costume: 'Cost',
  weapon: 'Weap',
  projectile: 'Proj',
  parachute: 'Para',
};

const SKIN_CATEGORY_TO_BUTTON_GROUP: Readonly<Record<SkinCategory, ButtonGroupKey>> = {
  costume: 'costumes',
  weapon: 'weapons',
  projectile: 'projectiles',
  parachute: 'parachutes',
};

const ZONE_COUNT = 11; // Zones 0..10
const CHALLENGE_COUNT = 16; // Challenges 1..16
const ARENA_COUNT = 5; // Arenas 1..5
const TOTAL_SKIN_STARS = RS2_STARS_MAX; // 108

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function asRecord(value: SolValue): Record<string, SolValue> | null {
  if (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    !(value instanceof Uint8Array)
  ) {
    return value as Record<string, SolValue>;
  }
  return null;
}

function getIndexed(collection: SolValue, index: number): SolValue {
  if (Array.isArray(collection)) {
    return collection[index];
  }
  const rec = asRecord(collection);
  if (rec !== null) {
    return rec[String(index)];
  }
  return undefined;
}

function asNumber(value: SolValue, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: SolValue, fallback: boolean): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  return fallback;
}

function asString(value: SolValue, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function findSkinButtonIndex(category: SkinCategory, label: string): number {
  const match = RS2_SKIN_SCHEMA.find(
    (item) => item.category === category && item.label === label,
  );
  return match ? match.order - 1 : 0;
}

function syncButtonGroupIndices(state: MutableSaveState): void {
  const categories: readonly SkinCategory[] = ['costume', 'weapon', 'projectile', 'parachute'];
  for (const cat of categories) {
    const groupKey = SKIN_CATEGORY_TO_BUTTON_GROUP[cat];
    state.buttonGroupIndices[groupKey] = findSkinButtonIndex(cat, state.equipped[cat]);
  }
}

function recomputeSkinCategoryIndices(state: MutableSaveState): void {
  const highest: Record<'Cost' | 'Weap' | 'Proj' | 'Para', number> = {
    Cost: 1,
    Weap: 1,
    Proj: 1,
    Para: 1,
  };
  for (const skin of RS2_SKIN_SCHEMA) {
    if (state.skinsBought[skin.id]) {
      const key = SKIN_CATEGORY_TO_INDEX_KEY[skin.category];
      if (skin.order > highest[key]) {
        highest[key] = skin.order;
      }
    }
  }
  state.skinCategoryIndex = highest;
}

function createFreshState(): MutableSaveState {
  const upgradeLevels: Record<string, number> = {};
  for (const spec of UPGRADE_SPECS) {
    upgradeLevels[spec.id] = 0;
  }

  const shopItemsBought: Record<string, boolean> = {};
  for (const spec of SHOP_ITEM_SPECS) {
    shopItemsBought[spec.id] = false;
  }

  const skinsBought: Record<string, boolean> = {};
  for (const skin of RS2_SKIN_SCHEMA) {
    skinsBought[skin.id] = skin.starCost === 0;
  }

  const generalTab: Record<string, number> = {};
  for (const key of GENERAL_STAT_KEYS) {
    generalTab[key] = 0;
  }

  const wikiEnemies: Record<string, number> = {};
  for (const key of WIKI_ENEMY_KEYS) {
    wikiEnemies[key] = 0;
  }

  const wikiLoot: Record<string, number> = {};
  for (const key of WIKI_LOOT_KEYS) {
    wikiLoot[key] = 0;
  }

  const challengesStatus: Record<number, number> = {};
  const challengesStars: Record<number, boolean[]> = {};
  for (let c = 1; c <= CHALLENGE_COUNT; c += 1) {
    challengesStatus[c] = 1;
    challengesStars[c] = [false, false, false];
  }

  const arenaStatus: Record<number, number> = {};
  for (let a = 1; a <= ARENA_COUNT; a += 1) {
    arenaStatus[a] = 1;
  }

  const state: MutableSaveState = {
    soulons: 0,
    starsTotal: 0,
    starsSpent: 0,
    upgradeLevels,
    shopItemsBought,
    equipped: {
      costume: 'default',
      weapon: 'default',
      projectile: 'default',
      parachute: 'default',
    },
    skinsBought,
    skinCategoryIndex: { Cost: 1, Weap: 1, Proj: 1, Para: 1 },
    skills: {
      doubleJump: false,
      glide: false,
      lockpick: false,
      runWall: false,
      stomp: false,
      swing: false,
    },
    generalTab,
    fastModeEnabled: false,
    gameCompleted: false,
    hasCongrats100: false,
    hasSelectedKeys: false,
    hasUsedShop: false,
    hasUsedSkins: false,
    pathState: 0,
    skillDemoSeen: {
      doubleJump: false,
      stomp: false,
      glide: false,
      runWall: false,
    },
    wikiEnemies,
    wikiLoot,
    controlsTab: {
      forwards: RS2_ARROW_CONTROLS.forwards,
      backwards: RS2_ARROW_CONTROLS.backwards,
      jump: RS2_ARROW_CONTROLS.jump,
      dropDown: RS2_ARROW_CONTROLS.dropDown,
      slide: RS2_ARROW_CONTROLS.slide,
      projectile: RS2_ARROW_CONTROLS.projectile,
      parachute: 0,
    },
    clickedExtLinkTab: {},
    zoneStatus: [2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    zonePerfect: Array.from({ length: ZONE_COUNT }, () => false),
    zoneMissions: Array.from({ length: ZONE_COUNT }, () => [false, false, false]),
    zonePrisoners: Array.from({ length: ZONE_COUNT }, () => [false, false, false]),
    challengesStatus,
    challengesStars,
    arenaStatus,
    survivalUnlocked: false,
    buttonGroupIndices: {
      costumes: 0,
      weapons: 0,
      projectiles: 0,
      parachutes: 0,
    },
  };

  return state;
}

function encodeSolToBase64(name: string, data: Record<string, SolValue>): string {
  return bytesToBase64(encodeSol({ name, amfVersion: 3, data }));
}

function serializeStateToBundle(
  state: MutableSaveState,
  sourcePrefix = '',
  passthroughEntries: Record<string, string> = {},
): SaveBackupBundle {
  const upgradesEntries: Record<string, SolValue> = {};
  for (const spec of UPGRADE_SPECS) {
    upgradesEntries[spec.id] = [
      spec.title,
      clampInt(state.upgradeLevels[spec.id] ?? 0, 0, spec.maxLevel),
      spec.maxLevel,
      spec.baseCost,
    ];
  }

  const shopEntries: Record<string, SolValue> = {};
  for (const spec of SHOP_ITEM_SPECS) {
    shopEntries[spec.id] = [
      spec.title,
      Boolean(state.shopItemsBought[spec.id]),
      spec.cost,
      spec.category,
      spec.detail,
    ];
  }

  const skinsEntries: Record<string, SolValue> = {};
  for (const skin of RS2_SKIN_SCHEMA) {
    skinsEntries[skin.id] = [
      skin.name,
      skin.starCost,
      Boolean(state.skinsBought[skin.id]),
      skin.order,
    ];
  }

  const generalTabEntries: Record<string, SolValue> = {};
  for (const [k, v] of Object.entries(state.generalTab)) {
    generalTabEntries[k] = v;
  }

  const skillsEntries: Record<string, SolValue> = {};
  for (const skill of SKILL_KEYS) {
    skillsEntries[skill] = Boolean(state.skills[skill]);
  }

  const skillDemoEntries: Record<string, SolValue> = {};
  for (const skill of PARKOUR_SKILL_KEYS) {
    skillDemoEntries[skill] = Boolean(state.skillDemoSeen[skill]);
  }

  const wikiEnemyEntries: Record<string, SolValue> = {};
  for (const key of WIKI_ENEMY_KEYS) {
    wikiEnemyEntries[key] = clampInt(state.wikiEnemies[key] ?? 0, 0, 2);
  }
  const wikiLootEntries: Record<string, SolValue> = {};
  for (const key of WIKI_LOOT_KEYS) {
    wikiLootEntries[key] = clampInt(state.wikiLoot[key] ?? 0, 0, 2);
  }

  const controlsEntries: Record<string, SolValue> = {};
  for (const key of CONTROL_KEYS) {
    controlsEntries[key] = state.controlsTab[key] ?? 0;
  }

  const clickedExtEntries: Record<string, SolValue> = {};
  for (const [k, v] of Object.entries(state.clickedExtLinkTab)) {
    clickedExtEntries[k] = Boolean(v);
  }

  const challengesStatusEntries: Record<number, SolValue> = {};
  const challengesStarsEntries: Record<number, SolValue> = {};
  for (let c = 1; c <= CHALLENGE_COUNT; c += 1) {
    challengesStatusEntries[c] = clampInt(state.challengesStatus[c] ?? 1, 1, 4);
    const stars = state.challengesStars[c] ?? [false, false, false];
    challengesStarsEntries[c] = [Boolean(stars[0]), Boolean(stars[1]), Boolean(stars[2])];
  }

  const arenaStatusEntries: Record<number, SolValue> = {};
  for (let a = 1; a <= ARENA_COUNT; a += 1) {
    arenaStatusEntries[a] = clampInt(state.arenaStatus[a] ?? 1, 1, 4);
  }

  const entries: Record<string, string> = {
    ...passthroughEntries,
    '#sgrg2/ressource': encodeSolToBase64('sgrg2/ressource', {
      shopItems: solAssoc(shopEntries),
      upgrades: solAssoc(upgradesEntries),
      soulons: Math.max(0, Math.floor(state.soulons)),
      starsTotal: Math.max(0, Math.floor(state.starsTotal)),
      starsSpent: Math.max(0, Math.floor(state.starsSpent)),
    }),
    '#sgrg2/skins': encodeSolToBase64('sgrg2/skins', {
      skins: solAssoc(skinsEntries),
      index: solAssoc({
        Cost: state.skinCategoryIndex.Cost,
        Weap: state.skinCategoryIndex.Weap,
        Proj: state.skinCategoryIndex.Proj,
        Para: state.skinCategoryIndex.Para,
      }),
      costume: state.equipped.costume,
      weapon: state.equipped.weapon,
      projectile: state.equipped.projectile,
      parachute: state.equipped.parachute,
    }),
    '#sgrg2/stats': encodeSolToBase64('sgrg2/stats', {
      generalTab: solAssoc(generalTabEntries),
      skills: solAssoc(skillsEntries),
    }),
    '#sgrg2/system': encodeSolToBase64('sgrg2/system', {
      hasCongrats100: state.hasCongrats100,
      clickedExtLinkTab: solAssoc(clickedExtEntries),
      controlsTab: solAssoc(controlsEntries),
      fastModeEnabled: state.fastModeEnabled,
      gameCompleted: state.gameCompleted,
      hasSelectedKeys: state.hasSelectedKeys,
      hasUsedShop: state.hasUsedShop,
      hasUsedSkins: state.hasUsedSkins,
      pathState: clampInt(state.pathState, 0, 10),
      skillDemoSeen: solAssoc(skillDemoEntries),
      wikiStatus: solAssoc({
        enemies: solAssoc(wikiEnemyEntries),
        loot: solAssoc(wikiLootEntries),
      }),
    }),
    '#sgrg2/zone': encodeSolToBase64('sgrg2/zone', {
      zonePerfect: state.zonePerfect.map((v) => Boolean(v)),
      zoneMissions: state.zoneMissions.map((row) => [
        Boolean(row[0]),
        Boolean(row[1]),
        Boolean(row[2]),
      ]),
      zonePrisoners: state.zonePrisoners.map((row) => [
        Boolean(row[0]),
        Boolean(row[1]),
        Boolean(row[2]),
      ]),
      zoneStatus: state.zoneStatus.map((v) => clampInt(v, 1, 4)),
      challengesStars: solSparseArray(challengesStarsEntries, CHALLENGE_COUNT + 1),
      challengesStatus: solSparseArray(challengesStatusEntries, CHALLENGE_COUNT + 1),
      arenaStatus: solSparseArray(arenaStatusEntries, ARENA_COUNT + 1),
      survivalUnlocked: state.survivalUnlocked,
    }),
    '#interface/buttonGroupscostumes': encodeSolToBase64('interface/buttonGroupscostumes', {
      buttonIndex: state.buttonGroupIndices.costumes,
    }),
    '#interface/buttonGroupsweapons': encodeSolToBase64('interface/buttonGroupsweapons', {
      buttonIndex: state.buttonGroupIndices.weapons,
    }),
    '#interface/buttonGroupsprojectiles': encodeSolToBase64('interface/buttonGroupsprojectiles', {
      buttonIndex: state.buttonGroupIndices.projectiles,
    }),
    '#interface/buttonGroupsparachutes': encodeSolToBase64('interface/buttonGroupsparachutes', {
      buttonIndex: state.buttonGroupIndices.parachutes,
    }),
  };

  return {
    schemaVersion: 1,
    game: 'rogue-soul-2',
    exportedAt: new Date().toISOString(),
    sourcePrefix,
    entries,
  };
}

function tryDecodeContainer(
  entries: Record<string, string> | undefined,
  logicalKey: string,
): Record<string, SolValue> | null {
  const raw = entries?.[logicalKey];
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  try {
    return decodeSol(base64ToBytes(raw)).data;
  } catch {
    return null;
  }
}

function hydrateStateFromBundle(bundle: SaveBackupBundle): {
  state: MutableSaveState;
  passthroughEntries: Record<string, string>;
} {
  const state = createFreshState();
  const entries = bundle.entries ?? {};
  const passthroughEntries: Record<string, string> = {};

  for (const [logicalKey, rawValue] of Object.entries(entries)) {
    if (
      !MANAGED_LOGICAL_KEYS.has(logicalKey) &&
      isRogueSoul2LogicalKey(logicalKey) &&
      typeof rawValue === 'string' &&
      rawValue.trim().length > 0
    ) {
      passthroughEntries[logicalKey] = rawValue;
    }
  }

  // 1. sgrg2/ressource
  const ressource = tryDecodeContainer(entries, '#sgrg2/ressource');
  if (ressource !== null) {
    state.soulons = Math.max(0, Math.floor(asNumber(ressource.soulons, 0)));
    state.starsTotal = Math.max(0, Math.floor(asNumber(ressource.starsTotal, 0)));
    state.starsSpent = Math.max(0, Math.floor(asNumber(ressource.starsSpent, 0)));

    const upgradesMap = asRecord(ressource.upgrades);
    if (upgradesMap !== null) {
      for (const spec of UPGRADE_SPECS) {
        const tuple = upgradesMap[spec.id];
        if (tuple !== undefined) {
          state.upgradeLevels[spec.id] = clampInt(
            asNumber(getIndexed(tuple, 1), 0),
            0,
            spec.maxLevel,
          );
        }
      }
    }

    const shopMap = asRecord(ressource.shopItems);
    if (shopMap !== null) {
      for (const spec of SHOP_ITEM_SPECS) {
        const tuple = shopMap[spec.id];
        if (tuple !== undefined) {
          state.shopItemsBought[spec.id] = asBoolean(getIndexed(tuple, 1), false);
        }
      }
    }
  }

  // 2. sgrg2/skins
  const skinsDoc = tryDecodeContainer(entries, '#sgrg2/skins');
  if (skinsDoc !== null) {
    state.equipped.costume = asString(skinsDoc.costume, 'default');
    state.equipped.weapon = asString(skinsDoc.weapon, 'default');
    state.equipped.projectile = asString(skinsDoc.projectile, 'default');
    state.equipped.parachute = asString(skinsDoc.parachute, 'default');

    const skinsMap = asRecord(skinsDoc.skins);
    if (skinsMap !== null) {
      for (const skin of RS2_SKIN_SCHEMA) {
        const tuple = skinsMap[skin.id];
        if (tuple !== undefined) {
          state.skinsBought[skin.id] = asBoolean(getIndexed(tuple, 2), skin.starCost === 0);
        }
      }
    }
    recomputeSkinCategoryIndices(state);

    const indexMap = asRecord(skinsDoc.index);
    if (indexMap !== null) {
      state.skinCategoryIndex.Cost = Math.max(
        state.skinCategoryIndex.Cost,
        clampInt(asNumber(indexMap.Cost, 1), 1, 10),
      );
      state.skinCategoryIndex.Weap = Math.max(
        state.skinCategoryIndex.Weap,
        clampInt(asNumber(indexMap.Weap, 1), 1, 16),
      );
      state.skinCategoryIndex.Proj = Math.max(
        state.skinCategoryIndex.Proj,
        clampInt(asNumber(indexMap.Proj, 1), 1, 8),
      );
      state.skinCategoryIndex.Para = Math.max(
        state.skinCategoryIndex.Para,
        clampInt(asNumber(indexMap.Para, 1), 1, 7),
      );
    }
  }

  // 3. sgrg2/stats
  const statsDoc = tryDecodeContainer(entries, '#sgrg2/stats');
  if (statsDoc !== null) {
    const generalMap = asRecord(statsDoc.generalTab);
    if (generalMap !== null) {
      for (const [key, val] of Object.entries(generalMap)) {
        if (typeof val === 'number' && Number.isFinite(val)) {
          state.generalTab[key] = val;
        }
      }
    }

    const skillsMap = asRecord(statsDoc.skills);
    if (skillsMap !== null) {
      for (const skill of SKILL_KEYS) {
        if (skillsMap[skill] !== undefined) {
          state.skills[skill] = asBoolean(skillsMap[skill], false);
        }
      }
    }
  }

  // 4. sgrg2/system
  const systemDoc = tryDecodeContainer(entries, '#sgrg2/system');
  if (systemDoc !== null) {
    state.fastModeEnabled = asBoolean(systemDoc.fastModeEnabled, false);
    state.gameCompleted = asBoolean(systemDoc.gameCompleted, false);
    state.hasCongrats100 = asBoolean(systemDoc.hasCongrats100, false);
    state.hasSelectedKeys = asBoolean(systemDoc.hasSelectedKeys, false);
    state.hasUsedShop = asBoolean(systemDoc.hasUsedShop, false);
    state.hasUsedSkins = asBoolean(systemDoc.hasUsedSkins, false);
    state.pathState = clampInt(asNumber(systemDoc.pathState, 0), 0, 10);

    const demoMap = asRecord(systemDoc.skillDemoSeen);
    if (demoMap !== null) {
      for (const skill of PARKOUR_SKILL_KEYS) {
        if (demoMap[skill] !== undefined) {
          state.skillDemoSeen[skill] = asBoolean(demoMap[skill], false);
        }
      }
    }

    const wikiMap = asRecord(systemDoc.wikiStatus);
    if (wikiMap !== null) {
      const enemiesMap = asRecord(wikiMap.enemies);
      if (enemiesMap !== null) {
        for (const key of WIKI_ENEMY_KEYS) {
          if (enemiesMap[key] !== undefined) {
            state.wikiEnemies[key] = clampInt(asNumber(enemiesMap[key], 0), 0, 2);
          }
        }
      }
      const lootMap = asRecord(wikiMap.loot);
      if (lootMap !== null) {
        for (const key of WIKI_LOOT_KEYS) {
          if (lootMap[key] !== undefined) {
            state.wikiLoot[key] = clampInt(asNumber(lootMap[key], 0), 0, 2);
          }
        }
      }
    }

    const controlsMap = asRecord(systemDoc.controlsTab);
    if (controlsMap !== null) {
      for (const key of CONTROL_KEYS) {
        if (controlsMap[key] !== undefined) {
          state.controlsTab[key] = Math.max(0, Math.floor(asNumber(controlsMap[key], 0)));
        }
      }
    }

    const clickedMap = asRecord(systemDoc.clickedExtLinkTab);
    if (clickedMap !== null) {
      for (const [key, val] of Object.entries(clickedMap)) {
        state.clickedExtLinkTab[key] = asBoolean(val, false);
      }
    }
  }

  // 5. sgrg2/zone
  const zoneDoc = tryDecodeContainer(entries, '#sgrg2/zone');
  if (zoneDoc !== null) {
    for (let z = 0; z < ZONE_COUNT; z += 1) {
      const statusVal = getIndexed(zoneDoc.zoneStatus, z);
      if (statusVal !== undefined) {
        state.zoneStatus[z] = clampInt(asNumber(statusVal, z === 0 ? 2 : 1), 1, 4);
      }
      const perfectVal = getIndexed(zoneDoc.zonePerfect, z);
      if (perfectVal !== undefined) {
        state.zonePerfect[z] = asBoolean(perfectVal, false);
      }
      const missionRow = getIndexed(zoneDoc.zoneMissions, z);
      if (missionRow !== undefined) {
        state.zoneMissions[z] = [
          asBoolean(getIndexed(missionRow, 0), false),
          asBoolean(getIndexed(missionRow, 1), false),
          asBoolean(getIndexed(missionRow, 2), false),
        ];
      }
      const prisonerRow = getIndexed(zoneDoc.zonePrisoners, z);
      if (prisonerRow !== undefined) {
        state.zonePrisoners[z] = [
          asBoolean(getIndexed(prisonerRow, 0), false),
          asBoolean(getIndexed(prisonerRow, 1), false),
          asBoolean(getIndexed(prisonerRow, 2), false),
        ];
      }
    }

    for (let c = 1; c <= CHALLENGE_COUNT; c += 1) {
      const statusVal = getIndexed(zoneDoc.challengesStatus, c);
      if (statusVal !== undefined) {
        state.challengesStatus[c] = clampInt(asNumber(statusVal, 1), 1, 4);
      }
      const starsRow = getIndexed(zoneDoc.challengesStars, c);
      if (starsRow !== undefined) {
        state.challengesStars[c] = [
          asBoolean(getIndexed(starsRow, 0), false),
          asBoolean(getIndexed(starsRow, 1), false),
          asBoolean(getIndexed(starsRow, 2), false),
        ];
      }
    }

    for (let a = 1; a <= ARENA_COUNT; a += 1) {
      const statusVal = getIndexed(zoneDoc.arenaStatus, a);
      if (statusVal !== undefined) {
        state.arenaStatus[a] = clampInt(asNumber(statusVal, 1), 1, 4);
      }
    }

    state.survivalUnlocked = asBoolean(zoneDoc.survivalUnlocked, false);
  }

  // 6. Button group selection indices (synchronized with skins if absent)
  syncButtonGroupIndices(state);
  const groupKeys: readonly ButtonGroupKey[] = [
    'costumes',
    'weapons',
    'projectiles',
    'parachutes',
  ];
  for (const groupKey of groupKeys) {
    const doc = tryDecodeContainer(entries, `#interface/buttonGroups${groupKey}`);
    if (doc !== null && doc.buttonIndex !== undefined) {
      state.buttonGroupIndices[groupKey] = Math.floor(asNumber(doc.buttonIndex, 0));
    }
  }

  return { state, passthroughEntries };
}

function setAllParkourSkills(state: MutableSaveState): void {
  for (const skill of PARKOUR_SKILL_KEYS) {
    state.skills[skill] = true;
    state.skillDemoSeen[skill] = true;
  }
}

function maxAllUpgrades(state: MutableSaveState): void {
  for (const spec of UPGRADE_SPECS) {
    state.upgradeLevels[spec.id] = spec.maxLevel;
  }
  state.hasUsedShop = true;
}

function unlockFirstTierChallenges(state: MutableSaveState): void {
  // Mirrors ChallengesStats.unlock(): unlocks tier I of all 4 challenge categories.
  for (const id of [1, 4, 7, 10]) {
    state.challengesStatus[id] = Math.max(state.challengesStatus[id], 2);
  }
}

/**
 * Builds a complete, spec-compliant Rogue Soul 2 SaveBackupBundle for a named preset.
 */
export function buildPresetSaveBundle(preset: SavePresetId): SaveBackupBundle {
  const state = createFreshState();

  switch (preset) {
    case 'fresh': {
      // Exact clean initial state matching SaveManager.clearAll().
      break;
    }

    case 'allSkills': {
      // Zones 0..5 completed (status 3), Zone 6 unlocked (status 2), Zones 7..10 locked (1)
      state.zoneStatus = [3, 3, 3, 3, 3, 3, 2, 1, 1, 1, 1];
      setAllParkourSkills(state);
      unlockFirstTierChallenges(state);
      state.soulons = 25_000;
      state.starsTotal = 30;
      state.hasSelectedKeys = true;
      state.pathState = 6;
      break;
    }

    case 'bossRush': {
      // Zones 0..10 completed, Arena bought + all 5 Arenas unlocked, maxed upgrades,
      // Springs/Amulet/Talisman/Gauntlet bought, 50,000 Soulons, 60 Stars, all parkour skills.
      state.zoneStatus = [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3];
      setAllParkourSkills(state);
      unlockFirstTierChallenges(state);
      maxAllUpgrades(state);
      state.shopItemsBought.Arena = true;
      state.shopItemsBought.Springs = true;
      state.shopItemsBought.Amulet = true;
      state.shopItemsBought.Talisman = true;
      state.shopItemsBought.Gauntlet = true;
      for (let a = 1; a <= ARENA_COUNT; a += 1) {
        state.arenaStatus[a] = 2;
      }
      state.soulons = 50_000;
      state.starsTotal = 60;
      state.hasSelectedKeys = true;
      state.hasUsedShop = true;
      state.pathState = 10;
      break;
    }

    case 'survival': {
      // Zones 0..10 completed, Survival unlocked, all skills + maxed upgrades + Black Market items,
      // 100,000 Soulons, 80 Stars.
      state.zoneStatus = [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3];
      state.survivalUnlocked = true;
      setAllParkourSkills(state);
      unlockFirstTierChallenges(state);
      maxAllUpgrades(state);
      for (const spec of SHOP_ITEM_SPECS) {
        if (spec.category === 'luxe') {
          state.shopItemsBought[spec.id] = true;
        }
      }
      // Buying Arena unlocks Arena 1 per ShopItems.buy()
      state.arenaStatus[1] = 2;
      state.soulons = 100_000;
      state.starsTotal = 80;
      state.hasSelectedKeys = true;
      state.hasUsedShop = true;
      state.pathState = 10;
      break;
    }

    case 'maxed100': {
      // Complete 174/174 (100%) sandbox save.
      state.zoneStatus = [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4];
      state.zonePerfect = [
        false,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
      ];
      for (let z = 1; z < ZONE_COUNT; z += 1) {
        state.zoneMissions[z] = [true, true, true];
        state.zonePrisoners[z] = [true, true, true];
      }
      for (let c = 1; c <= CHALLENGE_COUNT; c += 1) {
        state.challengesStatus[c] = 4;
        state.challengesStars[c] = [true, true, true];
        state.generalTab[`challengeBest${c}`] = c >= 13 ? 10_000 : 1000;
      }
      for (let a = 1; a <= ARENA_COUNT; a += 1) {
        state.arenaStatus[a] = 4;
      }
      state.survivalUnlocked = true;
      state.generalTab.bestSurvivalDistance = 4500;
      state.generalTab.bestSurvivalScore = 60_000;
      state.generalTab.bestSurvivalZone = 8;
      state.generalTab.totalKilled = 1500;
      state.generalTab.bestCombo = 40;
      state.generalTab.timePlayed = 7200;

      setAllParkourSkills(state);
      maxAllUpgrades(state);
      for (const spec of SHOP_ITEM_SPECS) {
        state.shopItemsBought[spec.id] = true;
      }
      for (const skin of RS2_SKIN_SCHEMA) {
        state.skinsBought[skin.id] = true;
      }
      recomputeSkinCategoryIndices(state);
      state.equipped = {
        costume: 'gold',
        weapon: 'claymore2',
        projectile: 'bow',
        parachute: 'jet',
      };
      syncButtonGroupIndices(state);

      state.soulons = 250_000;
      state.starsTotal = 0;
      state.starsSpent = TOTAL_SKIN_STARS;

      for (const key of WIKI_ENEMY_KEYS) {
        state.wikiEnemies[key] = 2;
      }
      for (const key of WIKI_LOOT_KEYS) {
        state.wikiLoot[key] = 2;
      }

      state.hasCongrats100 = true;
      state.gameCompleted = true;
      state.hasSelectedKeys = true;
      state.hasUsedShop = true;
      state.hasUsedSkins = true;
      state.pathState = 10;
      break;
    }

    default: {
      const exhaustive: never = preset;
      throw new Error(`Unknown save preset: ${String(exhaustive)}`);
    }
  }

  return serializeStateToBundle(state);
}

/**
 * Decodes an existing SaveBackupBundle (falling back to a clean fresh state for missing
 * or corrupt containers), applies a CustomSavePatch, and re-encodes every container
 * to valid AMF3 .sol Base64 payloads without mutating the input bundle.
 */
export function applySavePatchToBundle(
  existing: SaveBackupBundle,
  patch: CustomSavePatch,
): SaveBackupBundle {
  const { state, passthroughEntries } = hydrateStateFromBundle(existing);

  if (patch.soulons !== undefined) {
    state.soulons = Number.isFinite(patch.soulons) ? Math.max(0, Math.floor(patch.soulons)) : 0;
  }

  if (patch.starsAvailable !== undefined) {
    state.starsTotal = Number.isFinite(patch.starsAvailable)
      ? Math.max(0, Math.floor(patch.starsAvailable))
      : 0;
  }

  if (patch.unlockAllZones) {
    for (let z = 0; z < ZONE_COUNT; z += 1) {
      state.zoneStatus[z] = Math.max(state.zoneStatus[z], 2);
    }
    state.pathState = 10;
    state.hasSelectedKeys = true;
  }

  if (patch.unlockAllSkills) {
    setAllParkourSkills(state);
    state.hasSelectedKeys = true;
  }

  if (patch.unlockArena) {
    state.shopItemsBought.Arena = true;
    for (let a = 1; a <= ARENA_COUNT; a += 1) {
      state.arenaStatus[a] = Math.max(state.arenaStatus[a], 2);
    }
    state.hasUsedShop = true;
  }

  if (patch.unlockChallenges) {
    for (let c = 1; c <= CHALLENGE_COUNT; c += 1) {
      state.challengesStatus[c] = Math.max(state.challengesStatus[c], 2);
    }
  }

  if (patch.unlockSurvival) {
    state.survivalUnlocked = true;
  }

  if (patch.maxUpgrades) {
    maxAllUpgrades(state);
  }

  if (patch.unlockAllSkins) {
    for (const skin of RS2_SKIN_SCHEMA) {
      state.skinsBought[skin.id] = true;
    }
    recomputeSkinCategoryIndices(state);
    state.starsSpent = Math.max(state.starsSpent, TOTAL_SKIN_STARS);
    state.hasUsedSkins = true;
  }

  return serializeStateToBundle(state, existing.sourcePrefix ?? '', passthroughEntries);
}
