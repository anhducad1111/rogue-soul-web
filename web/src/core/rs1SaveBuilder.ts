/**
 * Zero-JSON Rogue Soul 1 binary SharedObject (.sol) save preset builder and patcher.
 *
 * Encodes exact AMF3 SaveBackupBundle payloads matching decompiled AS3
 * SaveManager.as, StatsManager.as, Awards.as, system/Award.as, Keys.as, and Menu.as.
 * Strictly zero JSON imports so `rs1Codex.json` stays isolated in the lazy Codex chunk.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { RS1_MEDAL_KEYS } from './rs1SaveInspector';
import {
  base64ToBytes,
  bytesToBase64,
  decodeSol,
  encodeSol,
  isRogueSoul1LogicalKey,
  solAssoc,
  type SaveBackupBundle,
  type SolValue,
} from './solCodec';

export type Rs1SavePresetId = 'fresh' | 'challenges' | 'collector' | 'maxed100';

export type Rs1WeaponId =
  | 'daggerRogue'
  | 'spear'
  | 'sword'
  | 'cimitar'
  | 'axe'
  | 'daggerAssassin'
  | 'claymore';

export const RS1_VALID_WEAPON_IDS: readonly Rs1WeaponId[] = Object.freeze([
  'daggerRogue',
  'spear',
  'sword',
  'cimitar',
  'axe',
  'daggerAssassin',
  'claymore',
]);

export interface Rs1CustomSavePatch {
  bestScore?: number;
  bestDistance?: number;
  bestZone?: number;
  bestCombo?: number;
  totalKills?: number;
  equippedSkin?: number;
  equippedWeapon?: string;
  unlockChallenges?: boolean;
  markGameCompleted?: boolean;
  maxMedals?: boolean;
  unlockAllAwards?: boolean;
}

export interface Rs1AwardSpec {
  readonly solName: string;
  readonly target: number;
}

// Exact 44 awards matching decompiled Awards.as:56-99 (preserving AS3 spelling GoldFigther)
export const RS1_AWARD_SPECS: readonly Rs1AwardSpec[] = Object.freeze([
  { solName: 'WeaponBooks', target: 25 },
  { solName: 'WeaponGuard', target: 20 },
  { solName: 'WeaponSoldier', target: 60 },
  { solName: 'WeaponArcher', target: 100 },
  { solName: 'WeaponCaptain', target: 50 },
  { solName: 'WeaponBrute', target: 50 },
  { solName: 'WeaponAssassin', target: 10 },
  { solName: 'WeaponKnight', target: 5 },
  { solName: 'WeaponRogue1', target: 1 },
  { solName: 'WeaponRogue2', target: 1 },
  { solName: 'HelmetGuard', target: 1 },
  { solName: 'HelmetSoldier', target: 1 },
  { solName: 'HelmetArcher', target: 1 },
  { solName: 'HelmetCaptain', target: 1 },
  { solName: 'HelmetBrute', target: 1 },
  { solName: 'Blindfold', target: 1 },
  { solName: 'HelmetKnight', target: 1 },
  { solName: 'TreasureTimer', target: 1 },
  { solName: 'TreasureSoulons', target: 15 },
  { solName: 'TreasureFlour', target: 1 },
  { solName: 'TreasurePurse', target: 12 },
  { solName: 'TreasurePadlock', target: 1 },
  { solName: 'TreasureCup', target: 30 },
  { solName: 'TreasureLamp', target: 40 },
  { solName: 'TreasureHelmet', target: 50 },
  { solName: 'TreasureChest', target: 60 },
  { solName: 'WantedPlancard', target: 1 },
  { solName: 'SwanFeather', target: 1 },
  { solName: 'EagleFeather', target: 1 },
  { solName: 'Dove', target: 1 },
  { solName: 'Crow', target: 1 },
  { solName: 'PrintCombo1', target: 1 },
  { solName: 'PrintCombo2', target: 1 },
  { solName: 'GoldFigther', target: 1 },
  { solName: 'Haystack', target: 1 },
  { solName: 'Apples', target: 8 },
  { solName: 'FlowerPot', target: 15 },
  { solName: 'SoulyPoster', target: 50 },
  { solName: 'ParachuteBroken', target: 1 },
  { solName: 'PoetryScroll', target: 1 },
  { solName: 'Teddy', target: 15 },
  { solName: 'BrokenBone', target: 100 },
  { solName: 'Candle', target: 1 },
  { solName: 'SoulGame', target: 1 },
]);

// Exact 37 _general keys matching decompiled StatsManager.as:73-109
const RS1_GENERAL_STAT_KEYS: readonly string[] = [
  'bestZone',
  'bestScore',
  'bestDistance',
  'bestKilledClose',
  'bestKilledRange',
  'bestTreasureStolen',
  'bestCombo',
  'bestHeight',
  'bestScorechallenge1',
  'bestScorechallenge2',
  'bestScorechallenge3',
  'bestScorechallenge4',
  'bestScorechallenge5',
  'guardKilled',
  'soldierKilled',
  'archerKilled',
  'captainKilled',
  'bruteKilled',
  'assassinKilled',
  'knightKilled',
  'totalKilled',
  'diveDone',
  'chestOpened',
  'doubleJumpPerformed',
  'timeInParachute',
  'clothGot',
  'armorLost',
  'flowerGave',
  'timePlayed',
  'medalDistance',
  'medalReward',
  'medalchallenge1',
  'medalchallenge2',
  'medalchallenge3',
  'medalchallenge4',
  'medalchallenge5',
  'medalchallenge6',
];

const RS1_CONTROL_DEFAULTS: Readonly<Record<string, number>> = {
  forwards: 39,
  backwards: 37,
  jump: 38,
  dropDown: 40,
  slide: 70,
  dagger: 71,
  parachute: 68,
};

const VALID_WEAPON_SET: ReadonlySet<string> = new Set(RS1_VALID_WEAPON_IDS);

const MANAGED_RS1_KEYS: ReadonlySet<string> = new Set([
  '#rogueSoulBetaStats',
  '#rogueSoulBetaInfo',
  ...RS1_AWARD_SPECS.map((spec) => `#award${spec.solName}`),
]);

interface MutableRs1AwardState {
  done: boolean;
  current: number;
  isNew: boolean;
}

interface MutableRs1SaveState {
  equipedSkin: number;
  equipedWeapon: Rs1WeaponId;
  generalTab: Record<string, number>;
  tutorialDone: boolean;
  gameCompleted: boolean;
  challengesUnlocked: boolean;
  numHint: number;
  controlsTab: Record<string, number>;
  awards: Record<string, MutableRs1AwardState>;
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

function normalizeWeaponId(raw: unknown): Rs1WeaponId {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'scimitar') {
      return 'cimitar';
    }
    if (VALID_WEAPON_SET.has(trimmed)) {
      return trimmed as Rs1WeaponId;
    }
  }
  return 'daggerRogue';
}

function createFreshRs1State(): MutableRs1SaveState {
  const generalTab: Record<string, number> = {};
  for (const key of RS1_GENERAL_STAT_KEYS) {
    generalTab[key] = 0;
  }

  const awards: Record<string, MutableRs1AwardState> = {};
  for (const spec of RS1_AWARD_SPECS) {
    awards[spec.solName] = { done: false, current: 0, isNew: false };
  }

  return {
    equipedSkin: 0,
    equipedWeapon: 'daggerRogue',
    generalTab,
    tutorialDone: false,
    gameCompleted: false,
    challengesUnlocked: false,
    numHint: 0,
    controlsTab: { ...RS1_CONTROL_DEFAULTS },
    awards,
  };
}

function encodeSolToBase64(name: string, data: Record<string, SolValue>): string {
  return bytesToBase64(encodeSol({ name, amfVersion: 3, data }));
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

function serializeRs1StateToBundle(
  state: MutableRs1SaveState,
  sourcePrefix = '',
  passthroughEntries: Record<string, string> = {},
): SaveBackupBundle {
  const generalEntries: Record<string, SolValue> = {};
  for (const [k, v] of Object.entries(state.generalTab)) {
    generalEntries[k] = v;
  }

  const controlEntries: Record<string, SolValue> = {};
  for (const [k, v] of Object.entries(state.controlsTab)) {
    controlEntries[k] = v;
  }

  const entries: Record<string, string> = {
    ...passthroughEntries,
    '#rogueSoulBetaStats': encodeSolToBase64('rogueSoulBetaStats', {
      equipedSkin: clampInt(state.equipedSkin, 0, 5),
      equipedWeapon: state.equipedWeapon,
      generalTab: solAssoc(generalEntries),
    }),
    '#rogueSoulBetaInfo': encodeSolToBase64('rogueSoulBetaInfo', {
      tutorialDone: state.tutorialDone,
      gameCompleted: state.gameCompleted,
      challengesUnlocked: state.challengesUnlocked,
      numHint: Math.max(0, Math.floor(state.numHint)),
      controlsTab: solAssoc(controlEntries),
    }),
  };

  for (const spec of RS1_AWARD_SPECS) {
    const awardState = state.awards[spec.solName];
    entries[`#award${spec.solName}`] = encodeSolToBase64(`award${spec.solName}`, {
      done: awardState.done,
      current: clampInt(awardState.current, 0, spec.target),
      isNew: awardState.isNew,
    });
  }

  return {
    schemaVersion: 1,
    game: 'rogue-soul-1',
    exportedAt: new Date().toISOString(),
    sourcePrefix,
    entries,
  };
}

function hydrateRs1StateFromBundle(bundle: SaveBackupBundle): {
  state: MutableRs1SaveState;
  passthroughEntries: Record<string, string>;
} {
  const state = createFreshRs1State();
  const entries = bundle.entries ?? {};
  const passthroughEntries: Record<string, string> = {};

  for (const [logicalKey, rawValue] of Object.entries(entries)) {
    if (
      !MANAGED_RS1_KEYS.has(logicalKey) &&
      isRogueSoul1LogicalKey(logicalKey) &&
      typeof rawValue === 'string' &&
      rawValue.trim().length > 0
    ) {
      passthroughEntries[logicalKey] = rawValue;
    }
  }

  const statsDoc = tryDecodeContainer(entries, '#rogueSoulBetaStats');
  if (statsDoc !== null) {
    const rawSkin = statsDoc.equipedSkin ?? statsDoc.equippedSkin;
    state.equipedSkin = clampInt(asNumber(rawSkin, 0), 0, 5);
    state.equipedWeapon = normalizeWeaponId(statsDoc.equipedWeapon ?? statsDoc.equippedWeapon);

    const generalMap = asRecord(statsDoc.generalTab);
    if (generalMap !== null) {
      for (const [key, val] of Object.entries(generalMap)) {
        if (typeof val === 'number' && Number.isFinite(val)) {
          state.generalTab[key] = val;
        }
      }
    }
  }

  const infoDoc = tryDecodeContainer(entries, '#rogueSoulBetaInfo');
  if (infoDoc !== null) {
    state.tutorialDone = asBoolean(infoDoc.tutorialDone, false);
    state.gameCompleted = asBoolean(infoDoc.gameCompleted, false);
    state.challengesUnlocked = asBoolean(infoDoc.challengesUnlocked, false);
    state.numHint = Math.max(0, Math.floor(asNumber(infoDoc.numHint, 0)));

    const controlsMap = asRecord(infoDoc.controlsTab);
    if (controlsMap !== null) {
      for (const key of Object.keys(RS1_CONTROL_DEFAULTS)) {
        if (controlsMap[key] !== undefined) {
          state.controlsTab[key] = Math.max(0, Math.floor(asNumber(controlsMap[key], RS1_CONTROL_DEFAULTS[key])));
        }
      }
    }
  }

  for (const spec of RS1_AWARD_SPECS) {
    const awardDoc = tryDecodeContainer(entries, `#award${spec.solName}`);
    if (awardDoc !== null) {
      const done = asBoolean(awardDoc.done, false);
      const current = clampInt(
        asNumber(awardDoc.current, done ? spec.target : 0),
        0,
        spec.target,
      );
      state.awards[spec.solName] = {
        done,
        current: done ? spec.target : current,
        isNew: asBoolean(awardDoc.isNew, false),
      };
    }
  }

  return { state, passthroughEntries };
}

function markAwardsDone(state: MutableRs1SaveState, solNames: readonly string[]): void {
  const byName = new Map(RS1_AWARD_SPECS.map((s) => [s.solName, s.target]));
  for (const name of solNames) {
    const target = byName.get(name);
    if (target !== undefined) {
      state.awards[name] = { done: true, current: target, isNew: false };
    }
  }
}

/**
 * Builds a complete, spec-compliant Rogue Soul 1 SaveBackupBundle for a named preset.
 */
export function buildRs1PresetSaveBundle(preset: Rs1SavePresetId): SaveBackupBundle {
  const state = createFreshRs1State();

  switch (preset) {
    case 'fresh': {
      break;
    }

    case 'challenges': {
      state.equipedSkin = 1; // Assassin
      state.equipedWeapon = 'sword';
      state.tutorialDone = true;
      state.gameCompleted = true;
      state.challengesUnlocked = true;
      state.generalTab.bestScore = 6_500;
      state.generalTab.bestDistance = 1_450;
      state.generalTab.bestZone = 5;
      state.generalTab.bestCombo = 14;
      state.generalTab.totalKilled = 220;
      state.generalTab.guardKilled = 40;
      state.generalTab.soldierKilled = 80;
      state.generalTab.archerKilled = 45;
      state.generalTab.captainKilled = 25;
      state.generalTab.bruteKilled = 15;
      state.generalTab.assassinKilled = 10;
      state.generalTab.knightKilled = 5;
      state.generalTab.timePlayed = 900;
      state.generalTab.medalDistance = 2; // Silver (1000m)
      state.generalTab.medalReward = 2; // Silver (4000)
      markAwardsDone(state, [
        'WeaponBooks',
        'WeaponGuard',
        'WeaponSoldier',
        'TreasureTimer',
        'TreasureSoulons',
        'TreasurePadlock',
        'WantedPlancard',
        'PrintCombo1',
        'Haystack',
      ]);
      break;
    }

    case 'collector': {
      state.equipedSkin = 3; // Borin Hood
      state.equipedWeapon = 'cimitar';
      state.tutorialDone = true;
      state.gameCompleted = true;
      state.challengesUnlocked = true;
      state.generalTab.bestScore = 10_500;
      state.generalTab.bestDistance = 2_350;
      state.generalTab.bestZone = 6;
      state.generalTab.bestCombo = 22;
      state.generalTab.totalKilled = 650;
      state.generalTab.guardKilled = 120;
      state.generalTab.soldierKilled = 180;
      state.generalTab.archerKilled = 130;
      state.generalTab.captainKilled = 90;
      state.generalTab.bruteKilled = 70;
      state.generalTab.assassinKilled = 40;
      state.generalTab.knightKilled = 20;
      state.generalTab.timePlayed = 3_600;
      state.generalTab.bestScorechallenge1 = 1_500;
      state.generalTab.bestScorechallenge2 = 1_500;
      state.generalTab.bestScorechallenge3 = 1_450;
      state.generalTab.bestScorechallenge4 = 1_450;
      state.generalTab.bestScorechallenge5 = 1_420;
      for (const medalKey of RS1_MEDAL_KEYS) {
        state.generalTab[medalKey] = 3; // Gold across all 7 official medals (21/28)
      }
      markAwardsDone(
        state,
        RS1_AWARD_SPECS.slice(0, 28).map((s) => s.solName),
      );
      break;
    }

    case 'maxed100': {
      state.equipedSkin = 5; // Soul Driver
      state.equipedWeapon = 'claymore';
      state.tutorialDone = true;
      state.gameCompleted = true;
      state.challengesUnlocked = true;
      state.generalTab.bestScore = 18_500;
      state.generalTab.bestDistance = 3_600;
      state.generalTab.bestZone = 7;
      state.generalTab.bestCombo = 35;
      state.generalTab.bestKilledClose = 90;
      state.generalTab.bestKilledRange = 45;
      state.generalTab.bestTreasureStolen = 9_500;
      state.generalTab.bestHeight = 140;
      state.generalTab.totalKilled = 1_500;
      state.generalTab.guardKilled = 250;
      state.generalTab.soldierKilled = 350;
      state.generalTab.archerKilled = 260;
      state.generalTab.captainKilled = 200;
      state.generalTab.bruteKilled = 180;
      state.generalTab.assassinKilled = 160;
      state.generalTab.knightKilled = 100;
      state.generalTab.diveDone = 80;
      state.generalTab.chestOpened = 90;
      state.generalTab.doubleJumpPerformed = 320;
      state.generalTab.timeInParachute = 600;
      state.generalTab.clothGot = 120;
      state.generalTab.flowerGave = 60;
      state.generalTab.timePlayed = 7_200;
      state.generalTab.bestScorechallenge1 = 2_100;
      state.generalTab.bestScorechallenge2 = 2_400;
      state.generalTab.bestScorechallenge3 = 2_000;
      state.generalTab.bestScorechallenge4 = 2_200;
      state.generalTab.bestScorechallenge5 = 1_950;
      for (const medalKey of RS1_MEDAL_KEYS) {
        state.generalTab[medalKey] = 4; // Platinum across all 7 official medals (28/28)
      }
      markAwardsDone(
        state,
        RS1_AWARD_SPECS.map((s) => s.solName),
      );
      break;
    }

    default: {
      const exhaustive: never = preset;
      throw new Error(`Unknown RS1 save preset: ${String(exhaustive)}`);
    }
  }

  return serializeRs1StateToBundle(state);
}

/**
 * Decodes an existing RS1 SaveBackupBundle (preserving #gameSettings passthrough
 * and falling back cleanly on corrupt/missing containers), applies a custom patch,
 * and re-encodes every container to valid AMF3 .sol Base64 without mutating input.
 */
export function applyRs1SavePatchToBundle(
  existing: SaveBackupBundle,
  patch: Rs1CustomSavePatch,
): SaveBackupBundle {
  const { state, passthroughEntries } = hydrateRs1StateFromBundle(existing);

  if (patch.bestScore !== undefined) {
    state.generalTab.bestScore = Number.isFinite(patch.bestScore)
      ? Math.max(0, Math.floor(patch.bestScore))
      : 0;
  }
  if (patch.bestDistance !== undefined) {
    state.generalTab.bestDistance = Number.isFinite(patch.bestDistance)
      ? Math.max(0, Math.floor(patch.bestDistance))
      : 0;
  }
  if (patch.bestZone !== undefined) {
    state.generalTab.bestZone = Number.isFinite(patch.bestZone)
      ? Math.max(0, Math.floor(patch.bestZone))
      : 0;
  }
  if (patch.bestCombo !== undefined) {
    state.generalTab.bestCombo = Number.isFinite(patch.bestCombo)
      ? Math.max(0, Math.floor(patch.bestCombo))
      : 0;
  }
  if (patch.totalKills !== undefined) {
    state.generalTab.totalKilled = Number.isFinite(patch.totalKills)
      ? Math.max(0, Math.floor(patch.totalKills))
      : 0;
  }
  if (patch.equippedSkin !== undefined) {
    state.equipedSkin = clampInt(patch.equippedSkin, 0, 5);
  }
  if (patch.equippedWeapon !== undefined) {
    state.equipedWeapon = normalizeWeaponId(patch.equippedWeapon);
  }
  if (patch.unlockChallenges) {
    state.challengesUnlocked = true;
    state.tutorialDone = true;
  }
  if (patch.markGameCompleted) {
    state.gameCompleted = true;
    state.challengesUnlocked = true;
    state.tutorialDone = true;
  }
  if (patch.maxMedals) {
    for (const medalKey of RS1_MEDAL_KEYS) {
      state.generalTab[medalKey] = 4;
    }
  }
  if (patch.unlockAllAwards) {
    markAwardsDone(
      state,
      RS1_AWARD_SPECS.map((s) => s.solName),
    );
  }

  return serializeRs1StateToBundle(state, existing.sourcePrefix ?? '', passthroughEntries);
}
