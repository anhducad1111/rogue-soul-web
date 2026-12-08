/**
 * Three-slot save profile manager for Rogue Soul 2 Web Edition.
 * Snapshots, isolates, and restores Ruffle SharedObject localStorage entries
 * under a versioned localStorage manifest without DOM or Ruffle runtime coupling.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { inspectRuffleSaves } from './saveInspector';
import {
  clearRuffleGameSaves,
  exportRuffleSaveBundle,
  importRuffleSaveBundle,
  normalizeStoragePrefix,
  validateSaveBackupBundle,
  type SaveBackupBundle,
} from './solCodec';

export const SAVE_SLOTS_STORAGE_KEY = 'rs2_web_slots_v1';
export const MAX_SAVE_SLOTS = 3;

export type SaveSlotId = 1 | 2 | 3;

export type StorageLike = Pick<
  Storage,
  'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'
>;

export interface SaveSlotMeta {
  id: SaveSlotId;
  label: string;
  updatedAt: string | null;
  hasData: boolean;
  progressPercent: number;
  soulons: number;
  zonesCompleted: number;
}

export interface SlotEntryState {
  label: string;
  updatedAt: string | null;
  bundle: SaveBackupBundle | null;
}

export interface SlotStoreState {
  activeSlot: SaveSlotId;
  slots: Record<SaveSlotId, SlotEntryState>;
}

const VALID_SLOT_IDS: readonly SaveSlotId[] = [1, 2, 3];
const MAX_LABEL_LENGTH = 48;

function isValidSlotId(value: unknown): value is SaveSlotId {
  return value === 1 || value === 2 || value === 3;
}

function assertValidSlotId(slotId: SaveSlotId): void {
  if (!isValidSlotId(slotId)) {
    throw new Error(`Invalid save slot id: ${String(slotId)} (expected 1, 2, or 3)`);
  }
}

function defaultLabel(slotId: SaveSlotId): string {
  return `Slot ${slotId}`;
}

function createDefaultStoreState(): SlotStoreState {
  return {
    activeSlot: 1,
    slots: {
      1: { label: defaultLabel(1), updatedAt: null, bundle: null },
      2: { label: defaultLabel(2), updatedAt: null, bundle: null },
      3: { label: defaultLabel(3), updatedAt: null, bundle: null },
    },
  };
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

function filterGameEntries(entries: Record<string, string>): Record<string, string> {
  const filtered: Record<string, string> = {};
  for (const [logicalKey, value] of Object.entries(entries)) {
    if (logicalKey !== '#settings/gameSettings') {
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
      return keys[index];
    },
    getItem(key: string): string | null {
      return map.get(key) as string | null;
    },
  };
}

function sanitizeStoredBundle(candidate: unknown): SaveBackupBundle | null {
  if (candidate === null || candidate === undefined) {
    return null;
  }
  try {
    return validateSaveBackupBundle(candidate);
  } catch {
    return null;
  }
}

function parseStoreState(raw: string | null): SlotStoreState {
  if (raw === null || raw.trim().length === 0) {
    return createDefaultStoreState();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createDefaultStoreState();
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return createDefaultStoreState();
  }

  const record = parsed as Record<string, unknown>;
  const state = createDefaultStoreState();

  if (isValidSlotId(record.activeSlot)) {
    state.activeSlot = record.activeSlot;
  }

  const rawSlots = record.slots;
  if (typeof rawSlots === 'object' && rawSlots !== null && !Array.isArray(rawSlots)) {
    const slotMap = rawSlots as Record<string, unknown>;
    for (const id of VALID_SLOT_IDS) {
      const entry = slotMap[String(id)];
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        continue;
      }
      const slotRec = entry as Record<string, unknown>;
      const rawLabel = typeof slotRec.label === 'string' ? slotRec.label.trim() : '';
      const label =
        rawLabel.length > 0 ? rawLabel.slice(0, MAX_LABEL_LENGTH) : defaultLabel(id);
      const bundle = sanitizeStoredBundle(slotRec.bundle);
      const updatedAt =
        bundle !== null && typeof slotRec.updatedAt === 'string' && slotRec.updatedAt.length > 0
          ? slotRec.updatedAt
          : null;
      state.slots[id] = { label, updatedAt, bundle };
    }
  }

  return state;
}

/**
 * Manages three isolated Rogue Soul 2 save slots backed by StorageLike.
 */
export class SaveSlotManager {
  private readonly storage: StorageLike;
  private readonly swfPathMatch: string;
  private readonly targetPrefix: string;

  constructor(storage: StorageLike, swfPathMatch: string, targetPrefix: string) {
    this.storage = storage;
    this.swfPathMatch = swfPathMatch;
    this.targetPrefix = normalizeStoragePrefix(targetPrefix);
  }

  private loadState(): SlotStoreState {
    return parseStoreState(this.storage.getItem(SAVE_SLOTS_STORAGE_KEY));
  }

  private saveState(state: SlotStoreState): void {
    this.storage.setItem(SAVE_SLOTS_STORAGE_KEY, JSON.stringify(state));
  }

  /**
   * Returns the currently active save slot id (1, 2, or 3).
   */
  getActiveSlot(): SaveSlotId {
    return this.loadState().activeSlot;
  }

  /**
   * Snapshots live Ruffle game save entries into the active slot without
   * mutating unrelated keys or global #settings/gameSettings.
   */
  syncActiveSlotFromLive(): void {
    const state = this.loadState();
    const active = state.slots[state.activeSlot];
    const exported = exportRuffleSaveBundle(this.storage, this.swfPathMatch);
    const gameEntries = filterGameEntries(exported.entries);
    const hasLiveEntries = Object.keys(gameEntries).length > 0;

    if (!hasLiveEntries) {
      if (active.bundle !== null || active.updatedAt !== null) {
        active.bundle = null;
        active.updatedAt = null;
        this.saveState(state);
      }
      return;
    }

    const nextBundle: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: exported.exportedAt,
      sourcePrefix: exported.sourcePrefix || this.targetPrefix,
      entries: gameEntries,
    };

    const changed = !entriesEqual(active.bundle?.entries, nextBundle.entries);
    if (changed || active.updatedAt === null) {
      active.bundle = nextBundle;
      active.updatedAt = new Date().toISOString();
      this.saveState(state);
    }
  }

  /**
   * Syncs the active slot from live Ruffle storage and returns metadata
   * summaries for all 3 slots in ascending slot order.
   */
  listSlots(): SaveSlotMeta[] {
    this.syncActiveSlotFromLive();
    const state = this.loadState();

    return VALID_SLOT_IDS.map((id) => {
      const slot = state.slots[id];
      if (slot.bundle === null || Object.keys(slot.bundle.entries).length === 0) {
        return {
          id,
          label: slot.label,
          updatedAt: slot.updatedAt,
          hasData: false,
          progressPercent: 0,
          soulons: 0,
          zonesCompleted: 0,
        };
      }

      const summary = inspectRuffleSaves(
        createBundleReadStorage(slot.bundle, this.targetPrefix),
      );
      return {
        id,
        label: slot.label,
        updatedAt: slot.updatedAt,
        hasData: summary.hasSaveData,
        progressPercent: summary.overallProgressPercent,
        soulons: summary.soulons,
        zonesCompleted: summary.zonesCompleted,
      };
    });
  }

  /**
   * Switches active save slot atomically:
   * 1. Snapshots current active slot from live Ruffle storage.
   * 2. Clears live game save keys (preserving #settings/gameSettings).
   * 3. Imports target slot's stored bundle if non-empty.
   * 4. Persists the updated activeSlot pointer.
   */
  switchSlot(targetSlot: SaveSlotId): void {
    assertValidSlotId(targetSlot);
    this.syncActiveSlotFromLive();

    const state = this.loadState();
    if (targetSlot === state.activeSlot) {
      return;
    }

    clearRuffleGameSaves(this.storage, false);

    const targetBundle = state.slots[targetSlot].bundle;
    if (targetBundle !== null) {
      importRuffleSaveBundle(this.storage, targetBundle, this.targetPrefix);
    }

    state.activeSlot = targetSlot;
    this.saveState(state);
  }

  /**
   * Updates the display label of a slot (empty labels fall back to "Slot N").
   */
  renameSlot(slotId: SaveSlotId, label: string): void {
    assertValidSlotId(slotId);
    const state = this.loadState();
    const trimmed = label.trim().slice(0, MAX_LABEL_LENGTH);
    state.slots[slotId].label = trimmed.length > 0 ? trimmed : defaultLabel(slotId);
    this.saveState(state);
  }

  /**
   * Validates and imports a SaveBackupBundle into live Ruffle storage and
   * immediately records it into the active slot.
   * Throws without mutating storage if bundle validation fails.
   */
  applyBundleToActiveSlot(bundle: SaveBackupBundle): void {
    const validated = validateSaveBackupBundle(bundle);
    clearRuffleGameSaves(this.storage, false);
    importRuffleSaveBundle(this.storage, validated, this.targetPrefix);

    const state = this.loadState();
    const gameEntries = filterGameEntries(validated.entries);
    const storedBundle: SaveBackupBundle =
      Object.keys(gameEntries).length > 0
        ? {
            ...validated,
            sourcePrefix: validated.sourcePrefix || this.targetPrefix,
            entries: gameEntries,
          }
        : validated;

    state.slots[state.activeSlot].bundle = storedBundle;
    state.slots[state.activeSlot].updatedAt = new Date().toISOString();
    this.saveState(state);
  }

  /**
   * Clears a slot's stored bundle. If the slot is currently active,
   * also clears live Ruffle game save keys (preserving #settings/gameSettings).
   */
  clearSlot(slotId: SaveSlotId): void {
    assertValidSlotId(slotId);
    const state = this.loadState();
    state.slots[slotId].bundle = null;
    state.slots[slotId].updatedAt = null;
    if (slotId === state.activeSlot) {
      clearRuffleGameSaves(this.storage, false);
    }
    this.saveState(state);
  }
}
