/**
 * Unified Full-Collection Backup & Restore for Rogue Soul 1 & Rogue Soul 2 Web Edition.
 *
 * Bundles all 5 browser persistence namespaces into a single versioned JSON envelope:
 * - Profiles + RS1/RS2 .sol bundles + Rolling Backups (`rs2_web_profiles_v2`)
 * - Custom Trainer Loadouts (`rs2_web_trainer_loadouts_v1`)
 * - Speedrun PBs, Gold Segments & Run History (`rs2_web_speedrun_v1`)
 * - Custom Keyboard Bindings (`rs2_web_keybinds_v1`)
 * - OST Jukebox Favorites (`rs2_web_ost_favorites_v1`)
 *
 * Strictly zero DOM, zero JSON imports, and atomic pre-validation with rollback
 * on storage write failure so malformed or quota-exceeded imports never corrupt data.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { KeyRemapper, WEB_KEYBINDS_STORAGE_KEY } from './keyRemapper';
import {
  PROFILES_STORAGE_KEY,
  type PlayerProfileRecord,
  type ProfilePaths,
  type RollingBackupSnapshot,
} from './profileManager';
import type { StorageLike } from './slotManager';
import {
  clearRuffleGameSaves,
  importRuffleSaveBundle,
  validateSaveBackupBundle,
  type GameId,
} from './solCodec';
import {
  SPEEDRUN_STORAGE_KEY,
  type SpeedrunExportPayload,
  type SpeedrunGameRecord,
} from './speedrunTimer';
import {
  TRAINER_LOADOUTS_STORAGE_KEY,
  type TrainerLoadout,
} from './trainerPresets';

export const COLLECTION_BACKUP_FORMAT = 'rogue-soul-collection-backup' as const;
export const COLLECTION_BACKUP_SCHEMA_VERSION = 1 as const;
export const OST_FAVORITES_STORAGE_KEY = 'rs2_web_ost_favorites_v1';

export interface CollectionProfilesSection {
  schemaVersion: 2;
  activeProfileId: string;
  profiles: PlayerProfileRecord[];
  rollingBackups: RollingBackupSnapshot[];
}

export interface CollectionTrainerLoadoutsSection {
  schemaVersion: 1;
  custom: TrainerLoadout[];
}

export interface CollectionKeybindsSection {
  version: 1;
  enabled: boolean;
  bindings: Record<string, string>;
}

export interface CollectionBackupSections {
  profiles: CollectionProfilesSection | null;
  trainerLoadouts: CollectionTrainerLoadoutsSection | null;
  speedrun: SpeedrunExportPayload | null;
  keybinds: CollectionKeybindsSection | null;
  ostFavorites: string[] | null;
}

export interface CollectionBackupSummary {
  readonly profileCount: number;
  readonly activeProfileName: string | null;
  readonly rs1SavesCount: number;
  readonly rs2SavesCount: number;
  readonly rollingBackupCount: number;
  readonly customLoadoutCount: number;
  readonly speedrunHistoryCount: number;
  readonly hasSpeedrunPb: boolean;
  readonly hasKeybinds: boolean;
  readonly ostFavoriteCount: number;
}

export interface CollectionBackupEnvelope {
  format: typeof COLLECTION_BACKUP_FORMAT;
  schemaVersion: typeof COLLECTION_BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  sections: CollectionBackupSections;
  summary: CollectionBackupSummary;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidGameId(value: unknown): value is GameId {
  return value === 'rs1' || value === 'rs2';
}

function validateProfilesSection(raw: unknown): CollectionProfilesSection {
  if (!isPlainRecord(raw)) {
    throw new Error('Collection backup "profiles" section must be an object');
  }
  if (raw.schemaVersion !== 2) {
    throw new Error(
      `Unsupported profiles schemaVersion in collection backup: ${String(raw.schemaVersion)}`,
    );
  }
  if (!Array.isArray(raw.profiles) || raw.profiles.length === 0) {
    throw new Error('Collection backup "profiles" section must contain at least one profile');
  }

  const seenIds = new Set<string>();
  const validatedProfiles: PlayerProfileRecord[] = [];

  for (let i = 0; i < raw.profiles.length; i += 1) {
    const entry = raw.profiles[i];
    if (!isPlainRecord(entry)) {
      throw new Error(`Profile entry #${i + 1} must be an object`);
    }
    if (typeof entry.id !== 'string' || entry.id.trim().length === 0) {
      throw new Error(`Profile entry #${i + 1} is missing a valid id`);
    }
    const id = entry.id.trim();
    if (seenIds.has(id)) {
      throw new Error(`Duplicate profile id "${id}" in collection backup`);
    }
    seenIds.add(id);

    if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
      throw new Error(`Profile "${id}" must have a non-empty name`);
    }

    const rs1Bundle =
      entry.rs1Bundle !== null && entry.rs1Bundle !== undefined
        ? validateSaveBackupBundle(entry.rs1Bundle, 'rs1')
        : null;
    const rs2Bundle =
      entry.rs2Bundle !== null && entry.rs2Bundle !== undefined
        ? validateSaveBackupBundle(entry.rs2Bundle, 'rs2')
        : null;

    validatedProfiles.push({
      ...(entry as unknown as PlayerProfileRecord),
      id,
      name: entry.name.trim(),
      rs1Bundle,
      rs2Bundle,
    });
  }

  if (typeof raw.activeProfileId !== 'string' || !seenIds.has(raw.activeProfileId.trim())) {
    throw new Error('Collection backup activeProfileId does not match any profile');
  }

  const validatedBackups: RollingBackupSnapshot[] = [];
  if (raw.rollingBackups !== undefined) {
    if (!Array.isArray(raw.rollingBackups)) {
      throw new Error('Collection backup "rollingBackups" must be an array');
    }
    for (let i = 0; i < raw.rollingBackups.length; i += 1) {
      const snap = raw.rollingBackups[i];
      if (!isPlainRecord(snap)) {
        throw new Error(`Rolling backup #${i + 1} must be an object`);
      }
      if (!isValidGameId(snap.game)) {
        throw new Error(`Rolling backup #${i + 1} has invalid game "${String(snap.game)}"`);
      }
      if (typeof snap.profileId !== 'string' || !seenIds.has(snap.profileId)) {
        throw new Error(`Rolling backup #${i + 1} references unknown profileId`);
      }
      const bundle = validateSaveBackupBundle(snap.bundle, snap.game);
      validatedBackups.push({
        ...(snap as unknown as RollingBackupSnapshot),
        game: snap.game,
        bundle,
      });
    }
  }

  return {
    schemaVersion: 2,
    activeProfileId: raw.activeProfileId.trim(),
    profiles: validatedProfiles,
    rollingBackups: validatedBackups,
  };
}

function validateTrainerLoadoutsSection(raw: unknown): CollectionTrainerLoadoutsSection {
  if (!isPlainRecord(raw)) {
    throw new Error('Collection backup "trainerLoadouts" section must be an object');
  }
  if (raw.schemaVersion !== 1) {
    throw new Error(
      `Unsupported trainerLoadouts schemaVersion: ${String(raw.schemaVersion)}`,
    );
  }
  if (!Array.isArray(raw.custom)) {
    throw new Error('Collection backup "trainerLoadouts.custom" must be an array');
  }

  for (let i = 0; i < raw.custom.length; i += 1) {
    const item = raw.custom[i];
    if (!isPlainRecord(item) || !isPlainRecord(item.settings)) {
      throw new Error(`Custom trainer loadout #${i + 1} is malformed`);
    }
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      throw new Error(`Custom trainer loadout #${i + 1} is missing a valid id`);
    }
    const s = item.settings;
    if (
      typeof s.godMode !== 'boolean' ||
      typeof s.infiniteAmmo !== 'boolean' ||
      typeof s.infiniteStamina !== 'boolean' ||
      typeof s.scrollTempo !== 'number' ||
      !Number.isFinite(s.scrollTempo) ||
      typeof s.fps !== 'number' ||
      !Number.isFinite(s.fps)
    ) {
      throw new Error(`Custom trainer loadout #${i + 1} contains invalid settings`);
    }
  }

  return {
    schemaVersion: 1,
    custom: (raw.custom as TrainerLoadout[]).map((item) => ({
      ...item,
      settings: { ...item.settings },
    })),
  };
}

function validateSpeedrunGameRecord(raw: unknown, game: GameId): SpeedrunGameRecord {
  if (!isPlainRecord(raw)) {
    throw new Error(`Speedrun record for "${game}" must be an object`);
  }
  if (
    !Array.isArray(raw.pbSplitsMs) ||
    !Array.isArray(raw.bestSegmentsMs) ||
    !Array.isArray(raw.history)
  ) {
    throw new Error(`Speedrun record for "${game}" is missing split or history arrays`);
  }
  return {
    personalBestMs:
      typeof raw.personalBestMs === 'number' && Number.isFinite(raw.personalBestMs)
        ? Math.round(raw.personalBestMs)
        : null,
    pbSplitsMs: [...(raw.pbSplitsMs as Array<number | null>)],
    bestSegmentsMs: [...(raw.bestSegmentsMs as Array<number | null>)],
    history: [...(raw.history as SpeedrunGameRecord['history'])],
  };
}

function validateSpeedrunSection(raw: unknown): SpeedrunExportPayload {
  if (!isPlainRecord(raw)) {
    throw new Error('Collection backup "speedrun" section must be an object');
  }
  if (raw.format !== 'rogue-soul-speedrun' || raw.schemaVersion !== 1) {
    throw new Error('Collection backup "speedrun" section has invalid format or schemaVersion');
  }
  if (!isPlainRecord(raw.games)) {
    throw new Error('Collection backup "speedrun.games" must be an object');
  }
  const rs1 = validateSpeedrunGameRecord(raw.games.rs1, 'rs1');
  const rs2 = validateSpeedrunGameRecord(raw.games.rs2, 'rs2');

  return {
    format: 'rogue-soul-speedrun',
    schemaVersion: 1,
    exportedAt:
      typeof raw.exportedAt === 'string' && raw.exportedAt.length > 0
        ? raw.exportedAt
        : new Date().toISOString(),
    games: { rs1, rs2 },
  };
}

function validateKeybindsSection(raw: unknown): CollectionKeybindsSection {
  if (!isPlainRecord(raw)) {
    throw new Error('Collection backup "keybinds" section must be an object');
  }
  const remapper = new KeyRemapper();
  if (!remapper.deserialize(JSON.stringify(raw))) {
    throw new Error('Collection backup "keybinds" section failed KeyRemapper validation');
  }
  return {
    version: 1,
    enabled: remapper.isEnabled(),
    bindings: remapper.getAllBindings(),
  };
}

function validateOstFavoritesSection(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new Error('Collection backup "ostFavorites" section must be an array of track IDs');
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new Error(`OST favorite entry #${i + 1} must be a non-empty string`);
    }
    const trimmed = entry.trim();
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

function computeCollectionSummary(sections: CollectionBackupSections): CollectionBackupSummary {
  const profilesSection = sections.profiles;
  const profiles = profilesSection ? profilesSection.profiles : [];
  const activeProfileName = profilesSection
    ? (profiles.find((p) => p.id === profilesSection.activeProfileId) as PlayerProfileRecord).name
    : null;

  let rs1SavesCount = 0;
  let rs2SavesCount = 0;
  for (const profile of profiles) {
    if (profile.rs1Bundle !== null) {
      rs1SavesCount += 1;
    }
    if (profile.rs2Bundle !== null) {
      rs2SavesCount += 1;
    }
  }

  const speedrun = sections.speedrun;
  const speedrunHistoryCount = speedrun
    ? speedrun.games.rs1.history.length + speedrun.games.rs2.history.length
    : 0;
  const hasSpeedrunPb = speedrun
    ? speedrun.games.rs1.personalBestMs !== null || speedrun.games.rs2.personalBestMs !== null
    : false;

  return {
    profileCount: profiles.length,
    activeProfileName,
    rs1SavesCount,
    rs2SavesCount,
    rollingBackupCount: profilesSection ? profilesSection.rollingBackups.length : 0,
    customLoadoutCount: sections.trainerLoadouts ? sections.trainerLoadouts.custom.length : 0,
    speedrunHistoryCount,
    hasSpeedrunPb,
    hasKeybinds: sections.keybinds !== null,
    ostFavoriteCount: sections.ostFavorites ? sections.ostFavorites.length : 0,
  };
}

function readOptionalValidatedSection<T>(
  storage: Pick<StorageLike, 'getItem'>,
  key: string,
  validator: (parsed: unknown) => T,
): T | null {
  const raw = storage.getItem(key);
  if (raw === null || raw.trim().length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return validator(parsed);
  } catch {
    return null;
  }
}

/**
 * Exports all 5 web-edition storage namespaces into a single versioned
 * `rogue-soul-collection-backup` v1 envelope.
 *
 * Callers running inside the live browser host should call
 * `profileManager.syncLiveToActiveProfile()` beforehand so live Ruffle saves
 * are flushed into `rs2_web_profiles_v2` prior to export.
 */
export function exportCollectionBackup(
  storage: Pick<StorageLike, 'getItem'>,
  nowIso: string = new Date().toISOString(),
): CollectionBackupEnvelope {
  const sections: CollectionBackupSections = {
    profiles: readOptionalValidatedSection(storage, PROFILES_STORAGE_KEY, validateProfilesSection),
    trainerLoadouts: readOptionalValidatedSection(
      storage,
      TRAINER_LOADOUTS_STORAGE_KEY,
      validateTrainerLoadoutsSection,
    ),
    speedrun: readOptionalValidatedSection(storage, SPEEDRUN_STORAGE_KEY, validateSpeedrunSection),
    keybinds: readOptionalValidatedSection(storage, WEB_KEYBINDS_STORAGE_KEY, validateKeybindsSection),
    ostFavorites: readOptionalValidatedSection(
      storage,
      OST_FAVORITES_STORAGE_KEY,
      validateOstFavoritesSection,
    ),
  };

  return {
    format: COLLECTION_BACKUP_FORMAT,
    schemaVersion: COLLECTION_BACKUP_SCHEMA_VERSION,
    exportedAt: nowIso,
    sections,
    summary: computeCollectionSummary(sections),
  };
}

/**
 * Serializes the full collection backup as pretty-printed JSON ready for download.
 */
export function serializeCollectionBackup(
  storage: Pick<StorageLike, 'getItem'>,
  nowIso?: string,
): string {
  return JSON.stringify(exportCollectionBackup(storage, nowIso), null, 2);
}

/**
 * Strictly validates a full-collection backup payload (JSON string or parsed object)
 * without mutating any storage. Throws a descriptive Error if the envelope or any
 * embedded `.sol` bundle, loadout, speedrun record, keybind map, or OST favorite is invalid.
 */
export function parseCollectionBackup(raw: string | unknown): CollectionBackupEnvelope {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      throw new Error('Invalid collection backup JSON');
    }
  }

  if (!isPlainRecord(candidate)) {
    throw new Error('Collection backup envelope must be a JSON object');
  }
  if (candidate.format !== COLLECTION_BACKUP_FORMAT) {
    throw new Error(`Unsupported collection backup format: "${String(candidate.format)}"`);
  }
  if (candidate.schemaVersion !== COLLECTION_BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported collection backup schemaVersion: ${String(candidate.schemaVersion)}`,
    );
  }
  if (!isPlainRecord(candidate.sections)) {
    throw new Error('Collection backup envelope is missing "sections" object');
  }

  const rawSections = candidate.sections;
  const sections: CollectionBackupSections = {
    profiles:
      rawSections.profiles !== null && rawSections.profiles !== undefined
        ? validateProfilesSection(rawSections.profiles)
        : null,
    trainerLoadouts:
      rawSections.trainerLoadouts !== null && rawSections.trainerLoadouts !== undefined
        ? validateTrainerLoadoutsSection(rawSections.trainerLoadouts)
        : null,
    speedrun:
      rawSections.speedrun !== null && rawSections.speedrun !== undefined
        ? validateSpeedrunSection(rawSections.speedrun)
        : null,
    keybinds:
      rawSections.keybinds !== null && rawSections.keybinds !== undefined
        ? validateKeybindsSection(rawSections.keybinds)
        : null,
    ostFavorites:
      rawSections.ostFavorites !== null && rawSections.ostFavorites !== undefined
        ? validateOstFavoritesSection(rawSections.ostFavorites)
        : null,
  };

  if (
    sections.profiles === null &&
    sections.trainerLoadouts === null &&
    sections.speedrun === null &&
    sections.keybinds === null &&
    sections.ostFavorites === null
  ) {
    throw new Error('Collection backup contains no restorable sections');
  }

  const exportedAt =
    typeof candidate.exportedAt === 'string' && candidate.exportedAt.length > 0
      ? candidate.exportedAt
      : new Date().toISOString();

  return {
    format: COLLECTION_BACKUP_FORMAT,
    schemaVersion: COLLECTION_BACKUP_SCHEMA_VERSION,
    exportedAt,
    sections,
    summary: computeCollectionSummary(sections),
  };
}

/**
 * Atomically validates and restores a full-collection backup into storage.
 *
 * 1. Validates the entire envelope and all embedded `.sol` bundles BEFORE any write.
 * 2. Snapshots existing keys and rolls them back if any storage write fails
 *    (for example on browser `QuotaExceededError`).
 * 3. When `paths` is provided and the backup contains profiles, clears and hydrates
 *    live RS1 & RS2 Ruffle SharedObject keys from the restored active profile.
 */
export function importCollectionBackup(
  storage: StorageLike,
  raw: string | unknown,
  paths?: ProfilePaths,
): CollectionBackupSummary {
  const envelope = parseCollectionBackup(raw);
  const { sections } = envelope;

  const entriesToApply: Array<{ key: string; value: string | null }> = [
    {
      key: PROFILES_STORAGE_KEY,
      value: sections.profiles !== null ? JSON.stringify(sections.profiles) : null,
    },
    {
      key: TRAINER_LOADOUTS_STORAGE_KEY,
      value: sections.trainerLoadouts !== null ? JSON.stringify(sections.trainerLoadouts) : null,
    },
    {
      key: SPEEDRUN_STORAGE_KEY,
      value: sections.speedrun !== null ? JSON.stringify(sections.speedrun) : null,
    },
    {
      key: WEB_KEYBINDS_STORAGE_KEY,
      value: sections.keybinds !== null ? JSON.stringify(sections.keybinds) : null,
    },
    {
      key: OST_FAVORITES_STORAGE_KEY,
      value: sections.ostFavorites !== null ? JSON.stringify(sections.ostFavorites) : null,
    },
  ];

  const previousSnapshots = entriesToApply.map((entry) => ({
    key: entry.key,
    previous: storage.getItem(entry.key),
  }));

  try {
    for (const entry of entriesToApply) {
      if (entry.value !== null) {
        storage.setItem(entry.key, entry.value);
      } else {
        storage.removeItem(entry.key);
      }
    }

    if (paths && sections.profiles !== null) {
      const profilesSection = sections.profiles;
      const activeProfile = profilesSection.profiles.find(
        (profile) => profile.id === profilesSection.activeProfileId,
      ) as PlayerProfileRecord;
      clearRuffleGameSaves(storage, false, 'rs1');
      if (activeProfile.rs1Bundle !== null) {
        importRuffleSaveBundle(storage, activeProfile.rs1Bundle, paths.rs1SwfPath, 'rs1');
      }
      clearRuffleGameSaves(storage, false, 'rs2');
      if (activeProfile.rs2Bundle !== null) {
        importRuffleSaveBundle(storage, activeProfile.rs2Bundle, paths.rs2SwfPath, 'rs2');
      }
    }
  } catch (err: unknown) {
    for (const snap of previousSnapshots) {
      if (snap.previous !== null) {
        storage.setItem(snap.key, snap.previous);
      } else {
        storage.removeItem(snap.key);
      }
    }
    throw err;
  }

  return envelope.summary;
}
