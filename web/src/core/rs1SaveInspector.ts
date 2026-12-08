/**
 * Rogue Soul 1 Ruffle SharedObject save inspector and completion calculator.
 * Decodes #rogueSoulBetaStats, #rogueSoulBetaInfo, #gameSettings, and all 44
 * #award* SharedObjects without DOM or Ruffle runtime coupling.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { resolveGameSwfPathname } from './gameCatalog';
import { deriveDefaultStoragePrefix, type SaveInspectOptions } from './saveInspector';
import {
  base64ToBytes,
  decodeSol,
  normalizeStoragePrefix,
  parseRuffleStorageKey,
  type SolDocument,
  type SolValue,
} from './solCodec';

export const RS1_AWARDS_TOTAL = 44;
export const RS1_MEDALS_MAX = 28;
export const RS1_COMPLETION_MAX = RS1_MEDALS_MAX + RS1_AWARDS_TOTAL; // 72

export const RS1_MEDAL_KEYS = [
  'medalDistance',
  'medalReward',
  'medalchallenge1',
  'medalchallenge2',
  'medalchallenge3',
  'medalchallenge4',
  'medalchallenge5',
] as const;

export type Rs1MedalKey = (typeof RS1_MEDAL_KEYS)[number];

export interface Rs1AwardProgressEntry {
  readonly done: boolean;
  readonly current: number;
}

export const RS1_SKIN_LABELS: readonly string[] = [
  'Default',
  'Assassin',
  'White',
  'Borin Hood',
  'Black',
  'Soul Driver',
] as const;

const RS1_SKIN_ID_TO_LABEL: Readonly<Record<string, string>> = {
  default: 'Default',
  assassin: 'Assassin',
  white: 'White',
  robin: 'Borin Hood',
  black: 'Black',
  driver: 'Soul Driver',
};

export const RS1_WEAPON_LABELS: Readonly<Record<string, string>> = {
  daggerRogue: 'Rogue Dagger',
  spear: 'Spear',
  sword: 'Sword',
  cimitar: 'Scimitar',
  scimitar: 'Scimitar',
  axe: 'Axe',
  daggerAssassin: 'Assassin Dagger',
  claymore: 'Claymore',
};

export interface RogueSoul1SettingsSummary {
  quality: string;
  language: string;
  muted: boolean;
}

export interface RogueSoul1SaveSummary {
  hasSaveData: boolean;
  storagePrefix: string;
  rawKeyCount: number;
  completionPercent: number;
  awardsUnlocked: number;
  awardsTotal: number;
  medalsTotal: number;
  medals: Readonly<Record<Rs1MedalKey, number>>;
  awardProgress: Readonly<Record<string, Rs1AwardProgressEntry>>;
  bestScore: number;
  bestDistance: number;
  bestZone: number;
  bestCombo: number;
  totalKills: number;
  timePlayedSeconds: number;
  equippedSkin: string;
  equippedWeapon: string;
  tutorialDone: boolean;
  gameCompleted: boolean;
  challengesUnlocked: boolean;
  settings: RogueSoul1SettingsSummary;
  decodeErrors: string[];
}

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

function asNumber(value: SolValue, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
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
    const swfPathname = resolveGameSwfPathname('rs1', maybeGlobal.location.href);
    return deriveDefaultStoragePrefix(maybeGlobal.location.hostname, swfPathname);
  }
  return '';
}

/**
 * Exact Rogue Soul 1 completion percentage from AS3 Awards.percentAwardsWon():
 * Math.round(100 * (medalsTotal + awardsUnlocked) / 72).
 */
export function computeRs1CompletionPercent(medalsTotal: number, awardsUnlocked: number): number {
  const safeMedals = clampInt(medalsTotal, 0, RS1_MEDALS_MAX);
  const safeAwards = clampInt(awardsUnlocked, 0, RS1_AWARDS_TOTAL);
  return Math.round((100 * (safeMedals + safeAwards)) / RS1_COMPLETION_MAX);
}

/**
 * Maps an AS3 Rogue Soul 1 skin index (0..5) or internal label into a human-readable skin name.
 */
export function mapRs1SkinLabel(raw: SolValue): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const idx = Math.floor(raw);
    if (idx >= 0 && idx < RS1_SKIN_LABELS.length) {
      return RS1_SKIN_LABELS[idx];
    }
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const normalized = raw.trim().toLowerCase();
    const mapped = RS1_SKIN_ID_TO_LABEL[normalized];
    if (mapped !== undefined) {
      return mapped;
    }
  }
  return RS1_SKIN_LABELS[0];
}

/**
 * Maps an AS3 Rogue Soul 1 equipped weapon ID into a human-readable weapon label.
 */
export function mapRs1WeaponLabel(raw: SolValue): string {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const key = raw.trim();
    return RS1_WEAPON_LABELS[key] ?? key;
  }
  return RS1_WEAPON_LABELS.daggerRogue;
}

/**
 * Reads and decodes all Rogue Soul 1 SharedObjects from a Storage implementation
 * and produces a strongly typed RogueSoul1SaveSummary.
 */
export function inspectRs1Saves(
  storage: Pick<Storage, 'length' | 'key' | 'getItem'>,
  options?: SaveInspectOptions,
): RogueSoul1SaveSummary {
  const matchedEntries: Array<{ prefix: string; logicalKey: string; raw: string }> = [];

  for (let i = 0; i < storage.length; i += 1) {
    const fullKey = storage.key(i);
    if (fullKey === null) {
      continue;
    }
    const parsed = parseRuffleStorageKey(fullKey, 'rs1');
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
    const filtered = matchedEntries.filter((entry) =>
      entry.prefix.toLowerCase().includes(needle),
    );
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

  const statsDoc = docs.get('#rogueSoulBetaStats')?.data;
  const infoDoc = docs.get('#rogueSoulBetaInfo')?.data;
  const settingsDoc = docs.get('#gameSettings')?.data;

  // Count unlocked awards & per-award progress across all decoded #award* SharedObjects
  let hasAnyAwardDoc = false;
  let awardsUnlocked = 0;
  const awardProgress: Record<string, Rs1AwardProgressEntry> = {};
  for (const [logicalKey, doc] of docs.entries()) {
    if (logicalKey.startsWith('#award') && logicalKey.length > '#award'.length) {
      hasAnyAwardDoc = true;
      const solName = logicalKey.slice('#award'.length);
      const done = doc.data.done === true;
      const current = Math.max(0, Math.floor(asNumber(doc.data.current, 0)));
      awardProgress[solName] = { done, current };
      if (done) {
        awardsUnlocked += 1;
      }
    }
  }
  awardsUnlocked = Math.min(awardsUnlocked, RS1_AWARDS_TOTAL);

  const hasSaveData =
    statsDoc !== undefined || infoDoc !== undefined || hasAnyAwardDoc;

  // General stats & 7 medals (each clamped 0..4, sum 0..28)
  const generalTab = asRecord(statsDoc?.generalTab);
  const medals: Record<Rs1MedalKey, number> = {
    medalDistance: 0,
    medalReward: 0,
    medalchallenge1: 0,
    medalchallenge2: 0,
    medalchallenge3: 0,
    medalchallenge4: 0,
    medalchallenge5: 0,
  };
  let medalsTotal = 0;
  for (const medalKey of RS1_MEDAL_KEYS) {
    const tier = clampInt(asNumber(generalTab?.[medalKey], 0), 0, 4);
    medals[medalKey] = tier;
    medalsTotal += tier;
  }

  const bestScore = Math.max(0, Math.round(asNumber(generalTab?.bestScore, 0)));
  const bestDistance = Math.max(0, Math.round(asNumber(generalTab?.bestDistance, 0)));
  const bestZone = Math.max(0, Math.floor(asNumber(generalTab?.bestZone, 0)));
  const bestCombo = Math.max(0, Math.floor(asNumber(generalTab?.bestCombo, 0)));
  const totalKills = Math.max(0, Math.floor(asNumber(generalTab?.totalKilled, 0)));
  const timePlayedSeconds = Math.max(0, Math.round(asNumber(generalTab?.timePlayed, 0)));

  // AS3 SaveManager spells these fields with a single "p": equipedSkin / equipedWeapon
  const rawSkin = statsDoc?.equipedSkin ?? statsDoc?.equippedSkin;
  const rawWeapon = statsDoc?.equipedWeapon ?? statsDoc?.equippedWeapon;
  const equippedSkin = mapRs1SkinLabel(rawSkin);
  const equippedWeapon = mapRs1WeaponLabel(rawWeapon);

  // System info flags
  const tutorialDone = asBoolean(infoDoc?.tutorialDone, false);
  const gameCompleted = asBoolean(infoDoc?.gameCompleted, false);
  const challengesUnlocked = asBoolean(infoDoc?.challengesUnlocked, false);

  // Settings (default values match RS1 system/Settings.as)
  const settings: RogueSoul1SettingsSummary = {
    quality: asString(settingsDoc?.quality, 'medium'),
    language: asString(settingsDoc?.currentLanguage ?? settingsDoc?.currLanguage, 'en'),
    muted: asBoolean(settingsDoc?.muted, false),
  };

  const completionPercent = computeRs1CompletionPercent(medalsTotal, awardsUnlocked);

  return {
    hasSaveData,
    storagePrefix: detectedPrefix || detectFallbackPrefix(options?.fallbackPrefix),
    rawKeyCount: selected.length,
    completionPercent,
    awardsUnlocked,
    awardsTotal: RS1_AWARDS_TOTAL,
    medalsTotal,
    medals,
    awardProgress,
    bestScore,
    bestDistance,
    bestZone,
    bestCombo,
    totalKills,
    timePlayedSeconds,
    equippedSkin,
    equippedWeapon,
    tutorialDone,
    gameCompleted,
    challengesUnlocked,
    settings,
    decodeErrors,
  };
}
