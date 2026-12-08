/**
 * Unified named player profile manager for Rogue Soul 1 & Rogue Soul 2 Web Edition.
 * Stores both RS1 and RS2 Ruffle SharedObject save bundles plus per-profile preferences
 * under a versioned localStorage manifest with automatic migration from rs2_web_slots_v1.
 * Pure TypeScript with zero DOM or Ruffle runtime coupling.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { WEB_KEYBINDS_STORAGE_KEY } from './keyRemapper';
import { inspectRs1Saves } from './rs1SaveInspector';
import { inspectRuffleSaves } from './saveInspector';
import { SAVE_SLOTS_STORAGE_KEY, type StorageLike } from './slotManager';
import {
  clearRuffleGameSaves,
  exportRuffleSaveBundle,
  importRuffleSaveBundle,
  normalizeStoragePrefix,
  validateSaveBackupBundle,
  type GameId,
  type SaveBackupBundle,
} from './solCodec';

export const PROFILES_STORAGE_KEY = 'rs2_web_profiles_v2';

export type ProfileAvatar = 'rogue' | 'assassin' | 'knight' | 'mage' | 'gold';

export const VALID_PROFILE_AVATARS: readonly ProfileAvatar[] = [
  'rogue',
  'assassin',
  'knight',
  'mage',
  'gold',
] as const;

export type VisualFilterPreset = 'off' | 'torchlight' | 'retro' | 'night';

export const VALID_VISUAL_FILTERS: readonly VisualFilterPreset[] = [
  'off',
  'torchlight',
  'retro',
  'night',
] as const;

export type AmbientVfxIntensity = 'off' | 'subtle' | 'vivid';

export const VALID_AMBIENT_VFX_INTENSITIES = [
  'off',
  'subtle',
  'vivid',
] as const;

export const MIN_GAMEPAD_DEADZONE = 0.1;
export const MAX_GAMEPAD_DEADZONE = 0.5;
export const DEFAULT_GAMEPAD_DEADZONE = 0.35;

export function clampGamepadDeadzone(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_GAMEPAD_DEADZONE;
  }
  const clamped = Math.min(MAX_GAMEPAD_DEADZONE, Math.max(MIN_GAMEPAD_DEADZONE, value));
  return Math.round(clamped * 100) / 100;
}

export interface ProfilePaths {
  rs1SwfPath: string;
  rs1Prefix: string;
  rs2SwfPath: string;
  rs2Prefix: string;
}

export interface ProfilePreferences {
  lastGame: GameId;
  widescreen: boolean;
  keybindsJson: string | null;
  visualFilter: VisualFilterPreset;
  ambientVfx: boolean;
  ambientVfxIntensity: AmbientVfxIntensity;
  highContrast: boolean;
  inputDisplay: boolean;
  uiSfx: boolean;
  gamepadDeadzone: number;
}

export interface PlayerProfileRecord {
  id: string;
  name: string;
  avatar: ProfileAvatar;
  createdAt: string;
  updatedAt: string;
  rs1Bundle: SaveBackupBundle | null;
  rs2Bundle: SaveBackupBundle | null;
  preferences: ProfilePreferences;
}

export interface PlayerProfileSummary {
  id: string;
  name: string;
  avatar: ProfileAvatar;
  isActive: boolean;
  updatedAt: string;
  rs1CompletionPercent: number;
  rs1BestScore: number;
  rs1HasData: boolean;
  rs2ProgressPercent: number;
  rs2Soulons: number;
  rs2ZonesCompleted: number;
  rs2HasData: boolean;
  preferences: ProfilePreferences;
}

export interface ProfileExportEnvelope {
  format: 'rogue-soul-profile';
  schemaVersion: 2;
  exportedAt: string;
  profile: PlayerProfileRecord;
}

export const MAX_ROLLING_BACKUPS_PER_GAME = 3;

export interface RollingBackupSnapshot {
  id: string;
  profileId: string;
  game: GameId;
  createdAt: string;
  reason: string;
  bundle: SaveBackupBundle;
}

interface ProfileStoreState {
  schemaVersion: 2;
  activeProfileId: string;
  profiles: PlayerProfileRecord[];
  rollingBackups: RollingBackupSnapshot[];
}

const MAX_PROFILE_NAME_LENGTH = 48;
const MAX_BACKUP_REASON_LENGTH = 80;
const DEFAULT_PROFILE_NAME = 'Duke';
const LEGACY_SLOT_IDS = [1, 2, 3] as const;

/**
 * Detects browser storage quota exhaustion errors across Chromium, Firefox, and WebKit.
 */
export function isQuotaExceededError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const candidate = err as { name?: unknown; code?: unknown };
  return (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    candidate.code === 22 ||
    candidate.code === 1014
  );
}

function findOldestEvictableBackupIndex(
  backups: readonly RollingBackupSnapshot[],
  activeProfileId: string,
): number {
  for (let i = backups.length - 1; i >= 0; i -= 1) {
    if (backups[i].profileId !== activeProfileId) {
      return i;
    }
  }
  return backups.length - 1;
}

function isValidAvatar(value: unknown): value is ProfileAvatar {
  return (
    value === 'rogue' ||
    value === 'assassin' ||
    value === 'knight' ||
    value === 'mage' ||
    value === 'gold'
  );
}

function isValidGameId(value: unknown): value is GameId {
  return value === 'rs1' || value === 'rs2';
}

function isValidVisualFilter(value: unknown): value is VisualFilterPreset {
  return (
    value === 'off' ||
    value === 'torchlight' ||
    value === 'retro' ||
    value === 'night'
  );
}

function isValidAmbientVfxIntensity(value: unknown): value is AmbientVfxIntensity {
  return value === 'off' || value === 'subtle' || value === 'vivid';
}

function createDefaultPreferences(keybindsJson: string | null = null): ProfilePreferences {
  return {
    lastGame: 'rs2',
    widescreen: true,
    keybindsJson,
    visualFilter: 'off',
    ambientVfx: true,
    ambientVfxIntensity: 'subtle',
    highContrast: false,
    inputDisplay: false,
    uiSfx: false,
    gamepadDeadzone: DEFAULT_GAMEPAD_DEADZONE,
  };
}

function sanitizePreferences(raw: unknown): ProfilePreferences {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return createDefaultPreferences();
  }
  const rec = raw as Record<string, unknown>;
  const ambientVfxIntensity: AmbientVfxIntensity = isValidAmbientVfxIntensity(
    rec.ambientVfxIntensity,
  )
    ? rec.ambientVfxIntensity
    : typeof rec.ambientVfx === 'boolean'
      ? rec.ambientVfx
        ? 'subtle'
        : 'off'
      : 'subtle';
  return {
    lastGame: isValidGameId(rec.lastGame) ? rec.lastGame : 'rs2',
    widescreen: typeof rec.widescreen === 'boolean' ? rec.widescreen : true,
    keybindsJson: typeof rec.keybindsJson === 'string' ? rec.keybindsJson : null,
    visualFilter: isValidVisualFilter(rec.visualFilter) ? rec.visualFilter : 'off',
    ambientVfx: ambientVfxIntensity !== 'off',
    ambientVfxIntensity,
    highContrast: typeof rec.highContrast === 'boolean' ? rec.highContrast : false,
    inputDisplay: typeof rec.inputDisplay === 'boolean' ? rec.inputDisplay : false,
    uiSfx: typeof rec.uiSfx === 'boolean' ? rec.uiSfx : false,
    gamepadDeadzone:
      typeof rec.gamepadDeadzone === 'number' && Number.isFinite(rec.gamepadDeadzone)
        ? clampGamepadDeadzone(rec.gamepadDeadzone)
        : DEFAULT_GAMEPAD_DEADZONE,
  };
}

function cloneBundle(bundle: SaveBackupBundle | null): SaveBackupBundle | null {
  if (bundle === null) {
    return null;
  }
  return {
    schemaVersion: 1,
    game: bundle.game,
    exportedAt: bundle.exportedAt,
    sourcePrefix: bundle.sourcePrefix,
    entries: { ...bundle.entries },
  };
}

function cloneProfileRecord(record: PlayerProfileRecord): PlayerProfileRecord {
  return {
    id: record.id,
    name: record.name,
    avatar: record.avatar,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    rs1Bundle: cloneBundle(record.rs1Bundle),
    rs2Bundle: cloneBundle(record.rs2Bundle),
    preferences: { ...record.preferences },
  };
}

function cloneRollingBackup(snapshot: RollingBackupSnapshot): RollingBackupSnapshot {
  return {
    id: snapshot.id,
    profileId: snapshot.profileId,
    game: snapshot.game,
    createdAt: snapshot.createdAt,
    reason: snapshot.reason,
    bundle: cloneBundle(snapshot.bundle) as SaveBackupBundle,
  };
}

function sanitizeBackupReason(raw: string): string {
  const trimmed = raw.trim().slice(0, MAX_BACKUP_REASON_LENGTH);
  return trimmed.length > 0 ? trimmed : 'Manual backup';
}

function pruneRollingBackups(
  backups: readonly RollingBackupSnapshot[],
  validProfileIds: ReadonlySet<string>,
): RollingBackupSnapshot[] {
  const perKeyCounts = new Map<string, number>();
  const kept: RollingBackupSnapshot[] = [];

  for (const snapshot of backups) {
    if (!validProfileIds.has(snapshot.profileId)) {
      continue;
    }
    const key = `${snapshot.profileId}:${snapshot.game}`;
    const count = perKeyCounts.get(key) ?? 0;
    if (count >= MAX_ROLLING_BACKUPS_PER_GAME) {
      continue;
    }
    perKeyCounts.set(key, count + 1);
    kept.push(snapshot);
  }

  return kept;
}

function sanitizeRollingBackups(
  raw: unknown,
  validProfileIds: ReadonlySet<string>,
  now: string,
): RollingBackupSnapshot[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const seenIds = new Set<string>();
  const parsed: RollingBackupSnapshot[] = [];

  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const item = entry as Record<string, unknown>;
    if (!isValidGameId(item.game)) {
      continue;
    }
    const profileId = typeof item.profileId === 'string' ? item.profileId.trim() : '';
    if (!validProfileIds.has(profileId)) {
      continue;
    }
    const bundle = sanitizeStoredBundle(item.bundle, item.game);
    if (bundle === null) {
      continue;
    }
    const rawId = typeof item.id === 'string' ? item.id.trim() : '';
    const id =
      rawId.length > 0 && !seenIds.has(rawId)
        ? rawId
        : `bk-${item.game}-${parsed.length + 1}`;
    seenIds.add(id);

    const createdAt =
      typeof item.createdAt === 'string' && item.createdAt.length > 0 ? item.createdAt : now;
    const reason =
      typeof item.reason === 'string' ? sanitizeBackupReason(item.reason) : 'Manual backup';

    parsed.push({
      id,
      profileId,
      game: item.game,
      createdAt,
      reason,
      bundle,
    });
  }

  return pruneRollingBackups(parsed, validProfileIds);
}

function entriesEqual(
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

function filterGameEntries(
  entries: Record<string, string>,
  gameId: GameId,
): Record<string, string> {
  const settingsKey = gameId === 'rs1' ? '#gameSettings' : '#settings/gameSettings';
  const filtered: Record<string, string> = {};
  for (const [logicalKey, value] of Object.entries(entries)) {
    if (logicalKey !== settingsKey) {
      filtered[logicalKey] = value;
    }
  }
  return filtered;
}

function createBundleReadStorage(
  bundle: SaveBackupBundle,
  fallbackPrefix: string,
): Pick<Storage, 'length' | 'key' | 'getItem'> {
  const prefix = normalizeStoragePrefix(bundle.sourcePrefix || fallbackPrefix);
  const map = new Map<string, string>();
  for (const [logicalKey, rawValue] of Object.entries(bundle.entries)) {
    map.set(`${prefix}${logicalKey}`, rawValue);
  }
  const keys = Array.from(map.keys());
  return {
    get length(): number {
      return keys.length;
    },
    key(index: number): string | null {
      return keys[index] ?? null;
    },
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
  };
}

function sanitizeStoredBundle(
  candidate: unknown,
  expectedGameId: GameId,
): SaveBackupBundle | null {
  if (candidate === null || candidate === undefined) {
    return null;
  }
  try {
    return validateSaveBackupBundle(candidate, expectedGameId);
  } catch {
    return null;
  }
}

function sanitizeProfileName(raw: string, fallback: string): string {
  const trimmed = raw.trim().slice(0, MAX_PROFILE_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

function generateUniqueProfileId(existingIds: ReadonlySet<string>, baseName: string): string {
  const slug = baseName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const prefix = slug.length > 0 ? `profile-${slug}` : 'profile';

  let counter = 1;
  while (existingIds.has(`${prefix}-${counter}`)) {
    counter += 1;
  }
  return `${prefix}-${counter}`;
}

function parseStoreState(raw: string | null): ProfileStoreState | null {
  if (raw === null || raw.trim().length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.profiles)) {
    return null;
  }

  const now = new Date().toISOString();
  const seenIds = new Set<string>();
  const profiles: PlayerProfileRecord[] = [];

  for (const entry of record.profiles) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const item = entry as Record<string, unknown>;
    const rawId = typeof item.id === 'string' ? item.id.trim() : '';
    const rawName = typeof item.name === 'string' ? item.name : '';
    const name = sanitizeProfileName(rawName, `Player ${profiles.length + 1}`);
    const id =
      rawId.length > 0 && !seenIds.has(rawId)
        ? rawId
        : generateUniqueProfileId(seenIds, name);
    seenIds.add(id);

    const avatar: ProfileAvatar = isValidAvatar(item.avatar) ? item.avatar : 'rogue';
    const createdAt =
      typeof item.createdAt === 'string' && item.createdAt.length > 0 ? item.createdAt : now;
    const updatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt.length > 0 ? item.updatedAt : createdAt;

    profiles.push({
      id,
      name,
      avatar,
      createdAt,
      updatedAt,
      rs1Bundle: sanitizeStoredBundle(item.rs1Bundle, 'rs1'),
      rs2Bundle: sanitizeStoredBundle(item.rs2Bundle, 'rs2'),
      preferences: sanitizePreferences(item.preferences),
    });
  }

  if (profiles.length === 0) {
    return null;
  }

  const requestedActive =
    typeof record.activeProfileId === 'string' ? record.activeProfileId : '';
  const activeProfileId = profiles.some((p) => p.id === requestedActive)
    ? requestedActive
    : profiles[0].id;
  const rollingBackups = sanitizeRollingBackups(record.rollingBackups, seenIds, now);

  return {
    schemaVersion: 2,
    activeProfileId,
    profiles,
    rollingBackups,
  };
}

/**
 * Manages named player profiles storing isolated Rogue Soul 1 and Rogue Soul 2
 * save bundles alongside per-profile preferences.
 */
export class PlayerProfileManager {
  private readonly storage: StorageLike;
  private readonly paths: {
    rs1SwfPath: string;
    rs1Prefix: string;
    rs2SwfPath: string;
    rs2Prefix: string;
  };
  private backupSequence = 0;

  constructor(storage: StorageLike, paths: ProfilePaths) {
    this.storage = storage;
    this.paths = {
      rs1SwfPath: paths.rs1SwfPath,
      rs1Prefix: normalizeStoragePrefix(paths.rs1Prefix),
      rs2SwfPath: paths.rs2SwfPath,
      rs2Prefix: normalizeStoragePrefix(paths.rs2Prefix),
    };

    this.ensureInitialized();
  }

  private getSwfPath(gameId: GameId): string {
    return gameId === 'rs1' ? this.paths.rs1SwfPath : this.paths.rs2SwfPath;
  }

  private getPrefix(gameId: GameId): string {
    return gameId === 'rs1' ? this.paths.rs1Prefix : this.paths.rs2Prefix;
  }

  private snapshotLiveBundle(gameId: GameId): SaveBackupBundle | null {
    const exported = exportRuffleSaveBundle(this.storage, this.getSwfPath(gameId), gameId);
    const gameEntries = filterGameEntries(exported.entries, gameId);
    if (Object.keys(gameEntries).length === 0) {
      return null;
    }
    return {
      schemaVersion: 1,
      game: gameId === 'rs1' ? 'rogue-soul-1' : 'rogue-soul-2',
      exportedAt: exported.exportedAt,
      sourcePrefix: exported.sourcePrefix || this.getPrefix(gameId),
      entries: gameEntries,
    };
  }

  private createBootstrapState(): ProfileStoreState {
    const now = new Date().toISOString();
    const liveRs1 = this.snapshotLiveBundle('rs1');
    const liveRs2 = this.snapshotLiveBundle('rs2');
    const liveKeybinds = this.storage.getItem(WEB_KEYBINDS_STORAGE_KEY);

    const migrated = this.tryMigrateLegacySlots(now, liveRs1, liveRs2, liveKeybinds);
    if (migrated !== null) {
      return migrated;
    }

    const defaultProfile: PlayerProfileRecord = {
      id: 'profile-duke-1',
      name: DEFAULT_PROFILE_NAME,
      avatar: 'rogue',
      createdAt: now,
      updatedAt: now,
      rs1Bundle: liveRs1,
      rs2Bundle: liveRs2,
      preferences: createDefaultPreferences(liveKeybinds),
    };

    return {
      schemaVersion: 2,
      activeProfileId: defaultProfile.id,
      profiles: [defaultProfile],
      rollingBackups: [],
    };
  }

  private tryMigrateLegacySlots(
    now: string,
    liveRs1: SaveBackupBundle | null,
    liveRs2: SaveBackupBundle | null,
    liveKeybinds: string | null,
  ): ProfileStoreState | null {
    const rawLegacy = this.storage.getItem(SAVE_SLOTS_STORAGE_KEY);
    if (rawLegacy === null || rawLegacy.trim().length === 0) {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawLegacy);
    } catch {
      return null;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const rec = parsed as Record<string, unknown>;
    const rawSlots = rec.slots;
    if (typeof rawSlots !== 'object' || rawSlots === null || Array.isArray(rawSlots)) {
      return null;
    }

    const activeSlot: 1 | 2 | 3 =
      rec.activeSlot === 1 || rec.activeSlot === 2 || rec.activeSlot === 3
        ? rec.activeSlot
        : 1;
    const slotMap = rawSlots as Record<string, unknown>;

    const candidates: Array<{
      slotId: 1 | 2 | 3;
      label: string;
      updatedAt: string;
      bundle: SaveBackupBundle | null;
    }> = [];

    for (const slotId of LEGACY_SLOT_IDS) {
      const entry = slotMap[String(slotId)];
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        if (slotId === activeSlot) {
          candidates.push({
            slotId,
            label: `Slot ${slotId}`,
            updatedAt: now,
            bundle: null,
          });
        }
        continue;
      }
      const slotRec = entry as Record<string, unknown>;
      const rawLabel = typeof slotRec.label === 'string' ? slotRec.label.trim() : '';
      const label =
        rawLabel.length > 0 ? rawLabel.slice(0, MAX_PROFILE_NAME_LENGTH) : `Slot ${slotId}`;
      const bundle = sanitizeStoredBundle(slotRec.bundle, 'rs2');
      const updatedAt =
        typeof slotRec.updatedAt === 'string' && slotRec.updatedAt.length > 0
          ? slotRec.updatedAt
          : now;

      if (slotId === activeSlot || bundle !== null) {
        candidates.push({ slotId, label, updatedAt, bundle });
      }
    }

    if (candidates.length === 0) {
      return null;
    }

    const seenIds = new Set<string>();
    const profiles: PlayerProfileRecord[] = [];
    let activeProfileId = '';

    candidates.forEach((slot, index) => {
      const isActive = slot.slotId === activeSlot;
      const resolvedName =
        candidates.length === 1 && slot.label === 'Slot 1'
          ? DEFAULT_PROFILE_NAME
          : slot.label;
      const id = generateUniqueProfileId(seenIds, resolvedName);
      seenIds.add(id);

      let rs2Bundle = slot.bundle;
      if (isActive) {
        if (liveRs2 !== null) {
          rs2Bundle = liveRs2;
        } else if (slot.bundle !== null) {
          // Ensure live Ruffle storage matches the migrated active slot bundle.
          importRuffleSaveBundle(this.storage, slot.bundle, this.paths.rs2Prefix, 'rs2');
          rs2Bundle = slot.bundle;
        }
      }

      const profile: PlayerProfileRecord = {
        id,
        name: resolvedName,
        avatar: VALID_PROFILE_AVATARS[index % VALID_PROFILE_AVATARS.length],
        createdAt: slot.updatedAt,
        updatedAt: slot.updatedAt,
        rs1Bundle: isActive ? liveRs1 : null,
        rs2Bundle,
        preferences: createDefaultPreferences(isActive ? liveKeybinds : null),
      };

      profiles.push(profile);
      if (isActive) {
        activeProfileId = profile.id;
      }
    });

    return {
      schemaVersion: 2,
      activeProfileId: activeProfileId || profiles[0].id,
      profiles,
      rollingBackups: [],
    };
  }

  private ensureInitialized(): ProfileStoreState {
    const existing = parseStoreState(this.storage.getItem(PROFILES_STORAGE_KEY));
    if (existing !== null) {
      return existing;
    }
    const bootstrapped = this.createBootstrapState();
    this.saveState(bootstrapped);
    return bootstrapped;
  }

  private loadState(): ProfileStoreState {
    return this.ensureInitialized();
  }

  private saveState(state: ProfileStoreState): void {
    while (true) {
      try {
        this.storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(state));
        return;
      } catch (err: unknown) {
        if (!isQuotaExceededError(err) || state.rollingBackups.length === 0) {
          throw err;
        }
        const evictIndex = findOldestEvictableBackupIndex(
          state.rollingBackups,
          state.activeProfileId,
        );
        state.rollingBackups.splice(evictIndex, 1);
      }
    }
  }

  private findProfileOrThrow(state: ProfileStoreState, id: string): PlayerProfileRecord {
    const found = state.profiles.find((profile) => profile.id === id);
    if (!found) {
      throw new Error(`Player profile not found: "${id}"`);
    }
    return found;
  }

  /**
   * Returns the active player profile identifier.
   */
  getActiveProfileId(): string {
    return this.loadState().activeProfileId;
  }

  /**
   * Returns a cloned snapshot of the active player profile record.
   */
  getActiveProfile(): PlayerProfileRecord {
    const state = this.loadState();
    const active = this.findProfileOrThrow(state, state.activeProfileId);
    return cloneProfileRecord(active);
  }

  /**
   * Snapshots live Ruffle game saves into the active profile for the specified game,
   * or both RS1 and RS2 when gameId is omitted. Preserves global settings keys.
   */
  syncLiveToActiveProfile(gameId?: GameId): void {
    const state = this.loadState();
    const active = this.findProfileOrThrow(state, state.activeProfileId);
    const gamesToSync: readonly GameId[] = gameId !== undefined ? [gameId] : ['rs1', 'rs2'];
    let dirty = false;

    for (const game of gamesToSync) {
      const liveBundle = this.snapshotLiveBundle(game);
      const currentBundle = game === 'rs1' ? active.rs1Bundle : active.rs2Bundle;

      if (liveBundle === null) {
        if (currentBundle !== null) {
          if (game === 'rs1') {
            active.rs1Bundle = null;
          } else {
            active.rs2Bundle = null;
          }
          dirty = true;
        }
      } else if (!entriesEqual(currentBundle?.entries, liveBundle.entries)) {
        if (game === 'rs1') {
          active.rs1Bundle = liveBundle;
        } else {
          active.rs2Bundle = liveBundle;
        }
        dirty = true;
      }
    }

    if (dirty) {
      active.updatedAt = new Date().toISOString();
      this.saveState(state);
    }
  }

  /**
   * Syncs live RS1 and RS2 saves into the active profile and returns decoded
   * summaries for all player profiles.
   */
  listProfiles(): PlayerProfileSummary[] {
    this.syncLiveToActiveProfile();
    const state = this.loadState();

    return state.profiles.map((profile) => {
      let rs1CompletionPercent = 0;
      let rs1BestScore = 0;
      let rs1HasData = false;

      if (profile.rs1Bundle !== null && Object.keys(profile.rs1Bundle.entries).length > 0) {
        const rs1Summary = inspectRs1Saves(
          createBundleReadStorage(profile.rs1Bundle, this.paths.rs1Prefix),
        );
        rs1CompletionPercent = rs1Summary.completionPercent;
        rs1BestScore = rs1Summary.bestScore;
        rs1HasData = rs1Summary.hasSaveData;
      }

      let rs2ProgressPercent = 0;
      let rs2Soulons = 0;
      let rs2ZonesCompleted = 0;
      let rs2HasData = false;

      if (profile.rs2Bundle !== null && Object.keys(profile.rs2Bundle.entries).length > 0) {
        const rs2Summary = inspectRuffleSaves(
          createBundleReadStorage(profile.rs2Bundle, this.paths.rs2Prefix),
        );
        rs2ProgressPercent = rs2Summary.overallProgressPercent;
        rs2Soulons = rs2Summary.soulons;
        rs2ZonesCompleted = rs2Summary.zonesCompleted;
        rs2HasData = rs2Summary.hasSaveData;
      }

      return {
        id: profile.id,
        name: profile.name,
        avatar: profile.avatar,
        isActive: profile.id === state.activeProfileId,
        updatedAt: profile.updatedAt,
        rs1CompletionPercent,
        rs1BestScore,
        rs1HasData,
        rs2ProgressPercent,
        rs2Soulons,
        rs2ZonesCompleted,
        rs2HasData,
        preferences: { ...profile.preferences },
      };
    });
  }

  /**
   * Creates a new empty player profile without changing the currently active profile.
   */
  createProfile(name: string, avatar: ProfileAvatar = 'rogue'): PlayerProfileRecord {
    const state = this.loadState();
    const resolvedName = sanitizeProfileName(name, `Player ${state.profiles.length + 1}`);
    const resolvedAvatar: ProfileAvatar = isValidAvatar(avatar) ? avatar : 'rogue';
    const existingIds = new Set(state.profiles.map((p) => p.id));
    const now = new Date().toISOString();

    const created: PlayerProfileRecord = {
      id: generateUniqueProfileId(existingIds, resolvedName),
      name: resolvedName,
      avatar: resolvedAvatar,
      createdAt: now,
      updatedAt: now,
      rs1Bundle: null,
      rs2Bundle: null,
      preferences: createDefaultPreferences(),
    };

    state.profiles.push(created);
    this.saveState(state);
    return cloneProfileRecord(created);
  }

  /**
   * Updates the display name and optionally avatar of an existing profile.
   */
  renameProfile(id: string, name: string, avatar?: ProfileAvatar): void {
    const state = this.loadState();
    const profile = this.findProfileOrThrow(state, id);
    const trimmed = name.trim().slice(0, MAX_PROFILE_NAME_LENGTH);
    if (trimmed.length > 0) {
      profile.name = trimmed;
    }
    if (avatar !== undefined && isValidAvatar(avatar)) {
      profile.avatar = avatar;
    }
    profile.updatedAt = new Date().toISOString();
    this.saveState(state);
  }

  /**
   * Deletes a player profile. Returns false if the profile does not exist or is
   * the only remaining profile. If the active profile is deleted, switches live
   * RS1 and RS2 storage to the next remaining profile.
   */
  deleteProfile(id: string): boolean {
    const state = this.loadState();
    if (state.profiles.length <= 1) {
      return false;
    }
    const index = state.profiles.findIndex((p) => p.id === id);
    if (index < 0) {
      return false;
    }

    const deletingActive = state.activeProfileId === id;
    state.profiles.splice(index, 1);
    const remainingIds = new Set(state.profiles.map((p) => p.id));
    state.rollingBackups = pruneRollingBackups(state.rollingBackups, remainingIds);

    if (deletingActive) {
      const nextActive = state.profiles[0];
      clearRuffleGameSaves(this.storage, false, 'rs1');
      clearRuffleGameSaves(this.storage, false, 'rs2');

      if (nextActive.rs1Bundle !== null) {
        importRuffleSaveBundle(this.storage, nextActive.rs1Bundle, this.paths.rs1Prefix, 'rs1');
      }
      if (nextActive.rs2Bundle !== null) {
        importRuffleSaveBundle(this.storage, nextActive.rs2Bundle, this.paths.rs2Prefix, 'rs2');
      }
      state.activeProfileId = nextActive.id;
    }

    this.saveState(state);
    return true;
  }

  /**
   * Atomically switches the active profile:
   * 1. Snapshots current live RS1 + RS2 saves into the outgoing active profile.
   * 2. Clears live RS1 + RS2 game saves (preserving #gameSettings & #settings/gameSettings).
   * 3. Imports the target profile's RS1 + RS2 bundles into live storage.
   * 4. Persists the updated activeProfileId and returns the target profile record.
   */
  switchProfile(targetId: string): PlayerProfileRecord {
    this.syncLiveToActiveProfile();
    const state = this.loadState();
    const target = this.findProfileOrThrow(state, targetId);

    if (target.id === state.activeProfileId) {
      return cloneProfileRecord(target);
    }

    clearRuffleGameSaves(this.storage, false, 'rs1');
    clearRuffleGameSaves(this.storage, false, 'rs2');

    if (target.rs1Bundle !== null) {
      importRuffleSaveBundle(this.storage, target.rs1Bundle, this.paths.rs1Prefix, 'rs1');
    }
    if (target.rs2Bundle !== null) {
      importRuffleSaveBundle(this.storage, target.rs2Bundle, this.paths.rs2Prefix, 'rs2');
    }

    state.activeProfileId = target.id;
    this.saveState(state);
    return cloneProfileRecord(target);
  }

  /**
   * Applies a partial update to the active profile's stored preferences.
   */
  updateActivePreferences(patch: Partial<ProfilePreferences>): void {
    const state = this.loadState();
    const active = this.findProfileOrThrow(state, state.activeProfileId);

    if (patch.lastGame !== undefined && isValidGameId(patch.lastGame)) {
      active.preferences.lastGame = patch.lastGame;
    }
    if (typeof patch.widescreen === 'boolean') {
      active.preferences.widescreen = patch.widescreen;
    }
    if (patch.keybindsJson === null || typeof patch.keybindsJson === 'string') {
      active.preferences.keybindsJson = patch.keybindsJson;
    }
    if (patch.visualFilter !== undefined && isValidVisualFilter(patch.visualFilter)) {
      active.preferences.visualFilter = patch.visualFilter;
    }
    if (
      patch.ambientVfxIntensity !== undefined &&
      isValidAmbientVfxIntensity(patch.ambientVfxIntensity)
    ) {
      active.preferences.ambientVfxIntensity = patch.ambientVfxIntensity;
      active.preferences.ambientVfx = patch.ambientVfxIntensity !== 'off';
    } else if (typeof patch.ambientVfx === 'boolean') {
      active.preferences.ambientVfx = patch.ambientVfx;
      active.preferences.ambientVfxIntensity = patch.ambientVfx
        ? active.preferences.ambientVfxIntensity === 'off'
          ? 'subtle'
          : active.preferences.ambientVfxIntensity
        : 'off';
    }
    if (typeof patch.highContrast === 'boolean') {
      active.preferences.highContrast = patch.highContrast;
    }
    if (typeof patch.inputDisplay === 'boolean') {
      active.preferences.inputDisplay = patch.inputDisplay;
    }
    if (typeof patch.uiSfx === 'boolean') {
      active.preferences.uiSfx = patch.uiSfx;
    }
    if (typeof patch.gamepadDeadzone === 'number' && Number.isFinite(patch.gamepadDeadzone)) {
      active.preferences.gamepadDeadzone = clampGamepadDeadzone(patch.gamepadDeadzone);
    }

    active.updatedAt = new Date().toISOString();
    this.saveState(state);
  }

  private pushRollingBackupInState(
    state: ProfileStoreState,
    profileId: string,
    gameId: GameId,
    reason: string,
    bundle: SaveBackupBundle,
  ): RollingBackupSnapshot {
    const now = new Date().toISOString();
    const existingIds = new Set(state.rollingBackups.map((b) => b.id));
    let id: string;
    do {
      this.backupSequence += 1;
      id = `bk-${gameId}-${Date.now()}-${this.backupSequence}`;
    } while (existingIds.has(id));

    const snapshot: RollingBackupSnapshot = {
      id,
      profileId,
      game: gameId,
      createdAt: now,
      reason: sanitizeBackupReason(reason),
      bundle: cloneBundle(bundle) as SaveBackupBundle,
    };

    const validProfileIds = new Set(state.profiles.map((p) => p.id));
    state.rollingBackups = pruneRollingBackups(
      [snapshot, ...state.rollingBackups],
      validProfileIds,
    );
    return snapshot;
  }

  /**
   * Captures a rolling backup snapshot (max 3 per game per profile) of the
   * active profile's current live or stored save for `gameId`.
   * Returns `null` when no save data exists yet for `gameId`.
   */
  createRollingBackup(gameId: GameId, reason: string): RollingBackupSnapshot | null {
    const state = this.loadState();
    const active = this.findProfileOrThrow(state, state.activeProfileId);
    const liveBundle = this.snapshotLiveBundle(gameId);
    const sourceBundle = liveBundle ?? (gameId === 'rs1' ? active.rs1Bundle : active.rs2Bundle);
    if (sourceBundle === null || Object.keys(sourceBundle.entries).length === 0) {
      return null;
    }

    const snapshot = this.pushRollingBackupInState(state, active.id, gameId, reason, sourceBundle);
    this.saveState(state);
    if (!state.rollingBackups.some((item) => item.id === snapshot.id)) {
      return null;
    }
    return cloneRollingBackup(snapshot);
  }

  /**
   * Lists rolling save backups newest-first for `profileId` (defaults to active profile)
   * and optional `gameId`.
   */
  listRollingBackups(profileId?: string, gameId?: GameId): RollingBackupSnapshot[] {
    const state = this.loadState();
    const targetProfileId = profileId ?? state.activeProfileId;

    return state.rollingBackups
      .filter(
        (item) =>
          item.profileId === targetProfileId && (gameId === undefined || item.game === gameId),
      )
      .map(cloneRollingBackup);
  }

  /**
   * Restores a rolling backup snapshot into its owning profile (and into live
   * Ruffle storage when that profile is active).
   */
  restoreRollingBackup(snapshotId: string): RollingBackupSnapshot {
    const state = this.loadState();
    const snapshot = state.rollingBackups.find((item) => item.id === snapshotId);
    if (!snapshot) {
      throw new Error(`Rolling backup not found: "${snapshotId}"`);
    }

    const targetProfile = this.findProfileOrThrow(state, snapshot.profileId);
    const validated = validateSaveBackupBundle(snapshot.bundle, snapshot.game);
    const prefix = this.getPrefix(snapshot.game);

    if (targetProfile.id === state.activeProfileId) {
      clearRuffleGameSaves(this.storage, false, snapshot.game);
      importRuffleSaveBundle(this.storage, validated, prefix, snapshot.game);
    }

    if (snapshot.game === 'rs1') {
      targetProfile.rs1Bundle = validated;
    } else {
      targetProfile.rs2Bundle = validated;
    }
    targetProfile.updatedAt = new Date().toISOString();
    this.saveState(state);
    return cloneRollingBackup(snapshot);
  }

  /**
   * Deletes a rolling backup snapshot by ID. Returns true if removed, false if not found.
   */
  deleteRollingBackup(snapshotId: string): boolean {
    const state = this.loadState();
    const index = state.rollingBackups.findIndex((item) => item.id === snapshotId);
    if (index < 0) {
      return false;
    }
    state.rollingBackups.splice(index, 1);
    this.saveState(state);
    return true;
  }

  /**
   * Strictly validates a SaveBackupBundle for the requested game, automatically
   * captures a rolling backup of any pre-existing save, writes the new bundle
   * into live Ruffle storage, and records it into the active profile.
   * Throws without mutating storage if validation fails.
   */
  applyBundleToActiveProfile(
    gameId: GameId,
    bundle: SaveBackupBundle,
    backupReason = 'Before save overwrite',
  ): void {
    const validated = validateSaveBackupBundle(bundle, gameId);
    const prefix = this.getPrefix(gameId);

    const state = this.loadState();
    const active = this.findProfileOrThrow(state, state.activeProfileId);
    const existingBundle =
      this.snapshotLiveBundle(gameId) ?? (gameId === 'rs1' ? active.rs1Bundle : active.rs2Bundle);
    if (existingBundle !== null && Object.keys(existingBundle.entries).length > 0) {
      this.pushRollingBackupInState(state, active.id, gameId, backupReason, existingBundle);
    }

    clearRuffleGameSaves(this.storage, false, gameId);
    importRuffleSaveBundle(this.storage, validated, prefix, gameId);

    const gameEntries = filterGameEntries(validated.entries, gameId);
    const storedBundle: SaveBackupBundle =
      Object.keys(gameEntries).length > 0
        ? {
            ...validated,
            sourcePrefix: validated.sourcePrefix || prefix,
            entries: gameEntries,
          }
        : validated;

    if (gameId === 'rs1') {
      active.rs1Bundle = storedBundle;
    } else {
      active.rs2Bundle = storedBundle;
    }
    active.updatedAt = new Date().toISOString();
    this.saveState(state);
  }

  /**
   * Automatically captures a rolling backup, then clears live Ruffle saves and
   * stored snapshot for a single game on the active profile without affecting
   * the other game or global settings.
   */
  clearActiveProfileGame(gameId: GameId): void {
    const state = this.loadState();
    const active = this.findProfileOrThrow(state, state.activeProfileId);
    const existingBundle =
      this.snapshotLiveBundle(gameId) ?? (gameId === 'rs1' ? active.rs1Bundle : active.rs2Bundle);
    if (existingBundle !== null && Object.keys(existingBundle.entries).length > 0) {
      this.pushRollingBackupInState(state, active.id, gameId, 'Before save clear', existingBundle);
    }

    clearRuffleGameSaves(this.storage, false, gameId);

    if (gameId === 'rs1') {
      active.rs1Bundle = null;
    } else {
      active.rs2Bundle = null;
    }
    active.updatedAt = new Date().toISOString();
    this.saveState(state);
  }

  /**
   * Exports a player profile (both RS1 & RS2 bundles + preferences) as a versioned envelope.
   */
  exportProfile(id: string): ProfileExportEnvelope {
    const currentActiveId = this.getActiveProfileId();
    if (id === currentActiveId) {
      this.syncLiveToActiveProfile();
    }
    const state = this.loadState();
    const profile = this.findProfileOrThrow(state, id);

    return {
      format: 'rogue-soul-profile',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      profile: cloneProfileRecord(profile),
    };
  }

  /**
   * Validates a ProfileExportEnvelope and imports it as a new profile cleanly.
   * Throws without mutating storage if the envelope or any embedded .sol bundle is invalid.
   */
  importProfile(raw: unknown): PlayerProfileRecord {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error('Profile export envelope must be a JSON object');
    }

    const envelope = raw as Record<string, unknown>;
    if (envelope.format !== 'rogue-soul-profile') {
      throw new Error(
        `Unsupported profile export format: "${String(envelope.format)}"`,
      );
    }
    if (envelope.schemaVersion !== 2) {
      throw new Error(
        `Unsupported profile schemaVersion: ${String(envelope.schemaVersion)}`,
      );
    }
    if (
      typeof envelope.profile !== 'object' ||
      envelope.profile === null ||
      Array.isArray(envelope.profile)
    ) {
      throw new Error('Profile export envelope is missing a profile object');
    }

    const rawProfile = envelope.profile as Record<string, unknown>;
    if (typeof rawProfile.name !== 'string' || rawProfile.name.trim().length === 0) {
      throw new Error('Imported profile must have a non-empty name');
    }
    const name = rawProfile.name.trim().slice(0, MAX_PROFILE_NAME_LENGTH);

    let avatar: ProfileAvatar = 'rogue';
    if (rawProfile.avatar !== undefined) {
      if (!isValidAvatar(rawProfile.avatar)) {
        throw new Error(`Invalid profile avatar: "${String(rawProfile.avatar)}"`);
      }
      avatar = rawProfile.avatar;
    }

    let rs1Bundle: SaveBackupBundle | null = null;
    if (rawProfile.rs1Bundle !== null && rawProfile.rs1Bundle !== undefined) {
      rs1Bundle = validateSaveBackupBundle(rawProfile.rs1Bundle, 'rs1');
    }

    let rs2Bundle: SaveBackupBundle | null = null;
    if (rawProfile.rs2Bundle !== null && rawProfile.rs2Bundle !== undefined) {
      rs2Bundle = validateSaveBackupBundle(rawProfile.rs2Bundle, 'rs2');
    }

    const preferences = sanitizePreferences(rawProfile.preferences);
    const state = this.loadState();
    const existingIds = new Set(state.profiles.map((p) => p.id));
    const requestedId = typeof rawProfile.id === 'string' ? rawProfile.id.trim() : '';
    const id =
      requestedId.length > 0 && !existingIds.has(requestedId)
        ? requestedId
        : generateUniqueProfileId(existingIds, name);

    const now = new Date().toISOString();
    const createdAt =
      typeof rawProfile.createdAt === 'string' && rawProfile.createdAt.length > 0
        ? rawProfile.createdAt
        : now;
    const updatedAt =
      typeof rawProfile.updatedAt === 'string' && rawProfile.updatedAt.length > 0
        ? rawProfile.updatedAt
        : now;

    const imported: PlayerProfileRecord = {
      id,
      name,
      avatar,
      createdAt,
      updatedAt,
      rs1Bundle,
      rs2Bundle,
      preferences,
    };

    state.profiles.push(imported);
    this.saveState(state);
    return cloneProfileRecord(imported);
  }
}
