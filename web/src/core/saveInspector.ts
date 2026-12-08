/**
 * Rogue Soul 2 Ruffle SharedObject save inspector and progress calculator.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { resolveGameSwfPathname } from './gameCatalog';
import {
  RS2_ARROW_CONTROLS,
  RS2_SHOP_ITEM_IDS,
  RS2_SKIN_SCHEMA,
  RS2_SURVIVAL_DISTANCE_TROPHIES,
  RS2_SURVIVAL_SCORE_TROPHIES,
  RS2_UPGRADE_SCHEMA,
} from './rs2Schema';
import {
  base64ToBytes,
  decodeSol,
  normalizeStoragePrefix,
  parseRuffleStorageKey,
  type SolDocument,
  type SolValue,
} from './solCodec';

export interface OverallProgressInput {
  zonesCompleted: number;
  zonesPerfect: number;
  prisonersFreed: number;
  missionsCompleted: number;
  challengeStars: number;
  survivalDistanceTrophy: number;
  survivalScoreTrophy: number;
  arenaMedals: number;
}

export interface OverallProgressResult {
  points: number;
  maxPoints: number;
  percent: number;
}

export interface EquippedSkins {
  costume: string;
  weapon: string;
  projectile: string;
  parachute: string;
}

export interface UpgradeProgress {
  id: string;
  title: string;
  level: number;
  maxLevel: number;
}

export interface GameSettingsSummary {
  quality: string;
  muted: boolean;
  sounds: boolean;
  music: boolean;
}

export interface Rs2ZoneProgressDetail {
  readonly zoneNumber: number;
  readonly unlocked: boolean;
  readonly completed: boolean;
  readonly perfect: boolean;
  readonly prisoners: number;
  readonly missionsDone: number;
  readonly missionFlags: readonly [boolean, boolean, boolean];
}

export interface RogueSoul2SaveSummary {
  hasSaveData: boolean;
  storagePrefix: string;
  rawKeyCount: number;
  soulons: number;
  starsAvailable: number;
  starsSpent: number;
  overallProgressPoints: number;
  overallProgressPercent: number;
  zonesCompleted: number;
  zonesPerfect: number;
  zoneDetails: readonly Rs2ZoneProgressDetail[];
  prisonersFreed: number;
  missionsCompleted: number;
  challengeStars: number;
  arenaMedals: number;
  survivalUnlocked: boolean;
  survivalBestDistance: number;
  survivalBestScore: number;
  survivalBestZone: number;
  survivalDistanceTrophy: number;
  survivalScoreTrophy: number;
  equipped: EquippedSkins;
  upgrades: UpgradeProgress[];
  shopItemsBought: string[];
  skinsOwnedCount: number;
  skinsTotalCount: number;
  skillsUnlocked: string[];
  totalKills: number;
  bestCombo: number;
  timePlayedSeconds: number;
  controls: Record<string, number>;
  settings: GameSettingsSummary;
  decodeErrors: string[];
}

export interface SaveInspectOptions {
  swfPathMatch?: string;
  fallbackPrefix?: string;
}

const KNOWN_SKILLS = ['stomp', 'doubleJump', 'glide', 'runWall', 'lockpick', 'swing'] as const;

const COEF_LVL = 3;
const COEF_TROPHY = 2;
const COEF_MEDAL = 2;
const MAX_PROGRESS_POINTS = 174;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  const rounded = Math.floor(value);
  return Math.max(min, Math.min(max, rounded));
}

function asRecord(value: SolValue): Record<string, SolValue> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date) && !(value instanceof Uint8Array)) {
    return value as Record<string, SolValue>;
  }
  return null;
}

/**
 * Retrieves an indexed element from either a dense JS array or an associative
 * object (Flash/Ruffle serializes sparse 1-based AS3 arrays as associative objects).
 */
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

function asNumber(value: SolValue, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return fallback;
}

function asBoolean(value: SolValue, fallback = false): boolean {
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

/**
 * Computes the survival trophy tier (0..thresholds.length) for a given metric value.
 * Mirrors AS3 SurvivalStats.getTrophyState():
 *   distance thresholds: [500, 1500, 2500, 4000] -> 0..4
 *   score thresholds:    [3000, 7000, 20000, 50000] -> 0..4
 */
export function computeSurvivalTrophy(value: number, thresholds: readonly number[]): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  for (let i = thresholds.length - 1; i >= 0; i -= 1) {
    if (value >= thresholds[i]) {
      return i + 1;
    }
  }
  return 0;
}

/**
 * Exact 0..174 overall completion formula from AS3 Menu.getOverallProgressRatio().
 */
export function computeOverallProgress(input: OverallProgressInput): OverallProgressResult {
  const zonesCompleted = clampInt(input.zonesCompleted, 0, 10);
  const zonesPerfect = clampInt(input.zonesPerfect, 0, 10);
  const prisonersFreed = clampInt(input.prisonersFreed, 0, 30);
  const missionsCompleted = clampInt(input.missionsCompleted, 0, 30);
  const challengeStars = clampInt(input.challengeStars, 0, 48);
  const survivalDistanceTrophy = clampInt(input.survivalDistanceTrophy, 0, 4);
  const survivalScoreTrophy = clampInt(input.survivalScoreTrophy, 0, 4);
  const arenaMedals = clampInt(input.arenaMedals, 0, 5);

  const points =
    zonesCompleted * COEF_LVL +
    zonesPerfect +
    prisonersFreed +
    missionsCompleted +
    challengeStars +
    survivalDistanceTrophy * COEF_TROPHY +
    survivalScoreTrophy * COEF_TROPHY +
    arenaMedals * COEF_MEDAL;

  const percent = Math.round((points / MAX_PROGRESS_POINTS) * 1000) / 10;

  return {
    points,
    maxPoints: MAX_PROGRESS_POINTS,
    percent,
  };
}

/**
 * Derives the standard Ruffle localStorage key prefix from a host and SWF pathname.
 */
export function deriveDefaultStoragePrefix(
  hostname: string,
  swfPathname = '/game/rogue-soul-2-game.swf',
): string {
  const cleanHost = hostname.trim();
  if (cleanHost.length === 0) {
    return '';
  }
  const cleanPath = swfPathname.startsWith('/') ? swfPathname : `/${swfPathname}`;
  return normalizeStoragePrefix(`${cleanHost}${cleanPath}`);
}

function detectFallbackPrefix(explicitFallback?: string): string {
  if (explicitFallback !== undefined && explicitFallback.trim().length > 0) {
    return normalizeStoragePrefix(explicitFallback);
  }
  const maybeGlobal = globalThis as { location?: { hostname?: string; href?: string } };
  if (
    maybeGlobal.location &&
    typeof maybeGlobal.location.hostname === 'string' &&
    maybeGlobal.location.hostname.length > 0
  ) {
    const swfPathname = resolveGameSwfPathname('rs2', maybeGlobal.location.href);
    return deriveDefaultStoragePrefix(maybeGlobal.location.hostname, swfPathname);
  }
  return '';
}

function countZoneTriplets(matrix: SolValue): number {
  let count = 0;
  for (let zone = 0; zone <= 10; zone += 1) {
    const row = getIndexed(matrix, zone);
    if (row === undefined) {
      continue;
    }
    for (let slot = 0; slot < 3; slot += 1) {
      if (asBoolean(getIndexed(row, slot), false)) {
        count += 1;
      }
    }
  }
  return Math.min(count, 30);
}

/**
 * Reads and decodes all Rogue Soul 2 SharedObjects from a Storage implementation
 * and produces a strongly typed RogueSoul2SaveSummary.
 */
export function inspectRuffleSaves(
  storage: Pick<Storage, 'length' | 'key' | 'getItem'>,
  options?: SaveInspectOptions,
): RogueSoul2SaveSummary {
  const matchedEntries: Array<{ prefix: string; logicalKey: string; raw: string }> = [];

  for (let i = 0; i < storage.length; i += 1) {
    const fullKey = storage.key(i);
    if (fullKey === null) {
      continue;
    }
    const parsed = parseRuffleStorageKey(fullKey);
    if (parsed === null) {
      continue;
    }
    const raw = storage.getItem(fullKey);
    if (raw === null || raw.length === 0) {
      continue;
    }
    matchedEntries.push({
      prefix: parsed.prefix,
      logicalKey: parsed.logicalKey,
      raw,
    });
  }

  let selected = matchedEntries;
  if (options?.swfPathMatch && options.swfPathMatch.trim().length > 0) {
    const needle = options.swfPathMatch.trim().toLowerCase();
    const filtered = matchedEntries.filter((e) => e.prefix.toLowerCase().includes(needle));
    if (filtered.length > 0) {
      selected = filtered;
    }
  }

  const docs = new Map<string, SolDocument>();
  const decodeErrors: string[] = [];
  let detectedPrefix = '';

  for (const entry of selected) {
    if (detectedPrefix === '' && entry.prefix.length > 0) {
      detectedPrefix = entry.prefix;
    }
    try {
      const bytes = base64ToBytes(entry.raw);
      const doc = decodeSol(bytes);
      docs.set(entry.logicalKey, doc);
    } catch {
      decodeErrors.push(entry.logicalKey);
    }
  }

  const ressource = docs.get('#sgrg2/ressource')?.data;
  const skins = docs.get('#sgrg2/skins')?.data;
  const stats = docs.get('#sgrg2/stats')?.data;
  const system = docs.get('#sgrg2/system')?.data;
  const zone = docs.get('#sgrg2/zone')?.data;
  const gameSettings = docs.get('#settings/gameSettings')?.data;

  const hasSaveData =
    ressource !== undefined ||
    skins !== undefined ||
    stats !== undefined ||
    system !== undefined ||
    zone !== undefined;

  // Resources
  const soulons = Math.max(0, Math.floor(asNumber(ressource?.soulons, 0)));
  const starsAvailable = Math.max(0, Math.floor(asNumber(ressource?.starsTotal, 0)));
  const starsSpent = Math.max(0, Math.floor(asNumber(ressource?.starsSpent, 0)));

  // Upgrades
  const upgradesMap = asRecord(ressource?.upgrades);
  const upgrades: UpgradeProgress[] = RS2_UPGRADE_SCHEMA.map((u) => {
    const tuple = upgradesMap?.[u.id];
    const level = clampInt(asNumber(getIndexed(tuple, 1), 0), 0, u.maxLevel);
    return {
      id: u.id,
      title: u.title,
      level,
      maxLevel: u.maxLevel,
    };
  });

  // Shop Items
  const shopMap = asRecord(ressource?.shopItems);
  const shopItemsBought: string[] = [];
  for (const itemId of RS2_SHOP_ITEM_IDS) {
    const tuple = shopMap?.[itemId];
    if (asBoolean(getIndexed(tuple, 1), false)) {
      shopItemsBought.push(itemId);
    }
  }

  // Skins
  const equipped: EquippedSkins = {
    costume: asString(skins?.costume, 'default'),
    weapon: asString(skins?.weapon, 'default'),
    projectile: asString(skins?.projectile, 'default'),
    parachute: asString(skins?.parachute, 'default'),
  };

  const skinsMap = asRecord(skins?.skins);
  let skinsOwnedCount = 0;
  for (const skin of RS2_SKIN_SCHEMA) {
    const tuple = skinsMap?.[skin.id];
    if (tuple !== undefined) {
      if (asBoolean(getIndexed(tuple, 2), false)) {
        skinsOwnedCount += 1;
      }
    } else if (skin.starCost === 0) {
      skinsOwnedCount += 1;
    }
  }

  // Zones (matching ZonesStats.lastZoneComplete, getNbPerfect, getNbComplete)
  let zonesCompleted = 0;
  let zonesPerfect = 0;
  const zoneDetails: Rs2ZoneProgressDetail[] = [];
  for (let z = 1; z <= 10; z += 1) {
    const status = asNumber(getIndexed(zone?.zoneStatus, z), 0);
    const unlocked = status >= 2;
    const completed = status >= 3;
    const perfect = asBoolean(getIndexed(zone?.zonePerfect, z), false);
    if (completed) {
      zonesCompleted = z;
    }
    if (perfect) {
      zonesPerfect += 1;
    }

    const prisonerRow = getIndexed(zone?.zonePrisoners, z);
    let prisoners = 0;
    for (let slot = 0; slot < 3; slot += 1) {
      if (asBoolean(getIndexed(prisonerRow, slot), false)) {
        prisoners += 1;
      }
    }

    const missionRow = getIndexed(zone?.zoneMissions, z);
    const m0 = asBoolean(getIndexed(missionRow, 0), false);
    const m1 = asBoolean(getIndexed(missionRow, 1), false);
    const m2 = asBoolean(getIndexed(missionRow, 2), false);
    const missionsDone = (m0 ? 1 : 0) + (m1 ? 1 : 0) + (m2 ? 1 : 0);

    zoneDetails.push({
      zoneNumber: z,
      unlocked,
      completed,
      perfect,
      prisoners,
      missionsDone,
      missionFlags: [m0, m1, m2],
    });
  }

  const prisonersFreed = countZoneTriplets(zone?.zonePrisoners);
  const missionsCompleted = countZoneTriplets(zone?.zoneMissions);

  // Challenges (indices 1..16, 3 stars each)
  let challengeStars = 0;
  for (let c = 1; c <= 16; c += 1) {
    const row = getIndexed(zone?.challengesStars, c);
    if (row === undefined) {
      continue;
    }
    for (let s = 0; s < 3; s += 1) {
      if (asBoolean(getIndexed(row, s), false)) {
        challengeStars += 1;
      }
    }
  }

  // Arenas (indices 1..5, status === 4 means medal won)
  let arenaMedals = 0;
  for (let a = 1; a <= 5; a += 1) {
    if (asNumber(getIndexed(zone?.arenaStatus, a), 0) === 4) {
      arenaMedals += 1;
    }
  }

  // Survival & general stats
  const generalTab = asRecord(stats?.generalTab);
  const survivalUnlocked = asBoolean(zone?.survivalUnlocked, false);
  const survivalBestDistance = Math.max(0, Math.round(asNumber(generalTab?.bestSurvivalDistance, 0)));
  const survivalBestScore = Math.max(0, Math.round(asNumber(generalTab?.bestSurvivalScore, 0)));
  const survivalBestZone = Math.max(0, Math.floor(asNumber(generalTab?.bestSurvivalZone, 0)));
  const survivalDistanceTrophy = computeSurvivalTrophy(
    survivalBestDistance,
    RS2_SURVIVAL_DISTANCE_TROPHIES,
  );
  const survivalScoreTrophy = computeSurvivalTrophy(
    survivalBestScore,
    RS2_SURVIVAL_SCORE_TROPHIES,
  );

  const totalKills = Math.max(0, Math.floor(asNumber(generalTab?.totalKilled, 0)));
  const bestCombo = Math.max(0, Math.floor(asNumber(generalTab?.bestCombo, 0)));
  const timePlayedSeconds = Math.max(0, Math.round(asNumber(generalTab?.timePlayed, 0)));

  // Skills
  const skillsMap = asRecord(stats?.skills);
  const skillsUnlocked: string[] = [];
  if (skillsMap !== null) {
    for (const skill of KNOWN_SKILLS) {
      if (asBoolean(skillsMap[skill], false)) {
        skillsUnlocked.push(skill);
      }
    }
  }

  // Controls (default to Arrows preset when absent)
  const controls: Record<string, number> = {
    forwards: RS2_ARROW_CONTROLS.forwards,
    backwards: RS2_ARROW_CONTROLS.backwards,
    jump: RS2_ARROW_CONTROLS.jump,
    dropDown: RS2_ARROW_CONTROLS.dropDown,
    slide: RS2_ARROW_CONTROLS.slide,
    projectile: RS2_ARROW_CONTROLS.projectile,
  };
  const savedControls = asRecord(system?.controlsTab);
  if (savedControls !== null) {
    for (const [action, rawCode] of Object.entries(savedControls)) {
      const code = asNumber(rawCode, 0);
      if (code > 0) {
        controls[action] = code;
      }
    }
  }

  // Settings (default values match system/Settings.as)
  const settings: GameSettingsSummary = {
    quality: asString(gameSettings?.quality, 'medium'),
    muted: asBoolean(gameSettings?.muted, false),
    sounds: asBoolean(gameSettings?.sounds, true),
    music: asBoolean(gameSettings?.music, true),
  };

  // Overall progress (0..174)
  const progress = computeOverallProgress({
    zonesCompleted,
    zonesPerfect,
    prisonersFreed,
    missionsCompleted,
    challengeStars,
    survivalDistanceTrophy,
    survivalScoreTrophy,
    arenaMedals,
  });

  return {
    hasSaveData,
    storagePrefix: detectedPrefix || detectFallbackPrefix(options?.fallbackPrefix),
    rawKeyCount: selected.length,
    soulons,
    starsAvailable,
    starsSpent,
    overallProgressPoints: progress.points,
    overallProgressPercent: progress.percent,
    zonesCompleted,
    zonesPerfect,
    zoneDetails,
    prisonersFreed,
    missionsCompleted,
    challengeStars,
    arenaMedals,
    survivalUnlocked,
    survivalBestDistance,
    survivalBestScore,
    survivalBestZone,
    survivalDistanceTrophy,
    survivalScoreTrophy,
    equipped,
    upgrades,
    shopItemsBought,
    skinsOwnedCount,
    skinsTotalCount: RS2_SKIN_SCHEMA.length,
    skillsUnlocked,
    totalKills,
    bestCombo,
    timePlayedSeconds,
    controls,
    settings,
    decodeErrors,
  };
}
