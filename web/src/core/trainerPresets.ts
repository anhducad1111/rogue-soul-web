/**
 * Built-in trainer presets and persistent custom loadout store for
 * Rogue Soul 1 and Rogue Soul 2 Web Edition.
 *
 * Pure TypeScript with zero DOM or Ruffle coupling.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { isQuotaExceededError } from './profileManager';
import type { StorageLike } from './slotManager';
import {
  clampScrollTempo,
  clampTrainerFps,
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  type TrainerState,
} from './trainerState';

export const TRAINER_LOADOUTS_STORAGE_KEY = 'rs2_web_trainer_loadouts_v1';
export const MAX_CUSTOM_TRAINER_LOADOUTS = 8;
export const MAX_TRAINER_LOADOUT_NAME_LENGTH = 36;

export interface TrainerLoadoutSettings {
  readonly godMode: boolean;
  readonly infiniteAmmo: boolean;
  readonly infiniteStamina: boolean;
  readonly scrollTempo: number;
  readonly fps: number;
}

export interface TrainerLoadout {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly builtIn: boolean;
  readonly settings: TrainerLoadoutSettings;
}

export type TrainerLoadoutStateSlice = Pick<
  TrainerState,
  'godMode' | 'infiniteAmmo' | 'infiniteStamina' | 'scrollTempo' | 'fps'
>;

interface PersistedLoadoutsPayload {
  schemaVersion: 1;
  custom: TrainerLoadout[];
}

export const BUILTIN_TRAINER_PRESETS: readonly TrainerLoadout[] = Object.freeze([
  Object.freeze({
    id: 'builtin-vanilla',
    name: 'Vanilla',
    description: 'Default 1.00× scroll & 30 FPS physics with all assists off.',
    builtIn: true,
    settings: Object.freeze({
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: TRAINER_DEFAULT_SCROLL_TEMPO,
      fps: TRAINER_DEFAULT_FPS,
    }),
  }),
  Object.freeze({
    id: 'builtin-slowmo',
    name: 'Slow-Mo 0.65×',
    description: 'Reduced 0.65× world scroll speed for routing & platforming practice.',
    builtIn: true,
    settings: Object.freeze({
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 0.65,
      fps: TRAINER_DEFAULT_FPS,
    }),
  }),
  Object.freeze({
    id: 'builtin-boss-practice',
    name: 'Boss Practice',
    description: 'God Mode & Infinite Ammo enabled at standard 1.00× tempo.',
    builtIn: true,
    settings: Object.freeze({
      godMode: true,
      infiniteAmmo: true,
      infiniteStamina: false,
      scrollTempo: TRAINER_DEFAULT_SCROLL_TEMPO,
      fps: TRAINER_DEFAULT_FPS,
    }),
  }),
  Object.freeze({
    id: 'builtin-turbo',
    name: 'Turbo 1.35×',
    description: 'High-intensity 1.35× scroll speed at 45 FPS.',
    builtIn: true,
    settings: Object.freeze({
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1.35,
      fps: 45,
    }),
  }),
  Object.freeze({
    id: 'builtin-sandbox-god',
    name: 'Sandbox God',
    description: 'God Mode, Infinite Ammo & Infinite Glide active simultaneously.',
    builtIn: true,
    settings: Object.freeze({
      godMode: true,
      infiniteAmmo: true,
      infiniteStamina: true,
      scrollTempo: TRAINER_DEFAULT_SCROLL_TEMPO,
      fps: TRAINER_DEFAULT_FPS,
    }),
  }),
]);

function roundTempo(value: number): number {
  return Math.round(clampScrollTempo(value) * 100) / 100;
}

/**
 * Extracts and clamps the loadout-relevant settings from a live TrainerState.
 */
export function extractTrainerLoadoutSettings(
  state: TrainerLoadoutStateSlice,
): TrainerLoadoutSettings {
  return {
    godMode: Boolean(state.godMode),
    infiniteAmmo: Boolean(state.infiniteAmmo),
    infiniteStamina: Boolean(state.infiniteStamina),
    scrollTempo: roundTempo(state.scrollTempo),
    fps: clampTrainerFps(state.fps),
  };
}

/**
 * Returns true if the live trainer state matches a loadout's exact settings.
 */
export function matchesTrainerLoadout(
  state: TrainerLoadoutStateSlice,
  loadout: TrainerLoadout,
): boolean {
  const s = loadout.settings;
  return (
    state.godMode === s.godMode &&
    state.infiniteAmmo === s.infiniteAmmo &&
    state.infiniteStamina === s.infiniteStamina &&
    Math.abs(roundTempo(state.scrollTempo) - roundTempo(s.scrollTempo)) < 0.005 &&
    clampTrainerFps(state.fps) === clampTrainerFps(s.fps)
  );
}

function summarizeSettings(settings: TrainerLoadoutSettings): string {
  const flags: string[] = [];
  if (settings.godMode) {
    flags.push('God');
  }
  if (settings.infiniteAmmo) {
    flags.push('Ammo');
  }
  if (settings.infiniteStamina) {
    flags.push('Glide');
  }
  const assistText = flags.length > 0 ? flags.join(' + ') : 'No assists';
  return `${assistText} · ${settings.scrollTempo.toFixed(2)}× · ${settings.fps} FPS`;
}

function cloneLoadout(loadout: TrainerLoadout): TrainerLoadout {
  return {
    id: loadout.id,
    name: loadout.name,
    description: loadout.description,
    builtIn: loadout.builtIn,
    settings: { ...loadout.settings },
  };
}

function sanitizeCustomLoadout(raw: unknown, fallbackIndex: number): TrainerLoadout | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.settings !== 'object' || rec.settings === null || Array.isArray(rec.settings)) {
    return null;
  }
  const s = rec.settings as Record<string, unknown>;
  const settings: TrainerLoadoutSettings = {
    godMode: typeof s.godMode === 'boolean' ? s.godMode : false,
    infiniteAmmo: typeof s.infiniteAmmo === 'boolean' ? s.infiniteAmmo : false,
    infiniteStamina: typeof s.infiniteStamina === 'boolean' ? s.infiniteStamina : false,
    scrollTempo:
      typeof s.scrollTempo === 'number'
        ? roundTempo(s.scrollTempo)
        : TRAINER_DEFAULT_SCROLL_TEMPO,
    fps: typeof s.fps === 'number' ? clampTrainerFps(s.fps) : TRAINER_DEFAULT_FPS,
  };

  const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
  const name =
    rawName.length > 0
      ? rawName.slice(0, MAX_TRAINER_LOADOUT_NAME_LENGTH)
      : `Custom ${fallbackIndex + 1}`;
  const rawId = typeof rec.id === 'string' ? rec.id.trim() : '';
  const id =
    rawId.length > 0 && !rawId.startsWith('builtin-')
      ? rawId
      : `custom-${fallbackIndex + 1}`;

  return {
    id,
    name,
    description: summarizeSettings(settings),
    builtIn: false,
    settings,
  };
}

export class TrainerLoadoutStore {
  private readonly storage: StorageLike | null;
  private customLoadouts: TrainerLoadout[] = [];
  private sequence = 0;

  public constructor(storage: StorageLike | null = null) {
    this.storage = storage;
    this.loadFromStorage();
  }

  public listCustomLoadouts(): TrainerLoadout[] {
    return this.customLoadouts.map(cloneLoadout);
  }

  public listAllLoadouts(): TrainerLoadout[] {
    return [...BUILTIN_TRAINER_PRESETS.map(cloneLoadout), ...this.listCustomLoadouts()];
  }

  public getById(id: string): TrainerLoadout | null {
    const builtIn = BUILTIN_TRAINER_PRESETS.find((preset) => preset.id === id);
    if (builtIn) {
      return cloneLoadout(builtIn);
    }
    const custom = this.customLoadouts.find((item) => item.id === id);
    return custom ? cloneLoadout(custom) : null;
  }

  /**
   * Saves a custom trainer loadout (updating an existing custom entry with the
   * same case-insensitive name, or appending up to MAX_CUSTOM_TRAINER_LOADOUTS).
   */
  public saveCustomLoadout(
    rawName: string,
    rawSettings: TrainerLoadoutStateSlice,
  ): TrainerLoadout {
    const settings = extractTrainerLoadoutSettings(rawSettings);
    const trimmed = rawName.trim().slice(0, MAX_TRAINER_LOADOUT_NAME_LENGTH);
    const name = trimmed.length > 0 ? trimmed : `Custom ${this.customLoadouts.length + 1}`;
    const lowerName = name.toLowerCase();

    const existingIdx = this.customLoadouts.findIndex(
      (item) => item.name.toLowerCase() === lowerName,
    );

    let saved: TrainerLoadout;
    if (existingIdx >= 0) {
      const existing = this.customLoadouts[existingIdx];
      saved = {
        id: existing.id,
        name,
        description: summarizeSettings(settings),
        builtIn: false,
        settings,
      };
      this.customLoadouts[existingIdx] = saved;
    } else {
      const existingIds = new Set(this.customLoadouts.map((item) => item.id));
      let id: string;
      do {
        this.sequence += 1;
        id = `custom-${Date.now()}-${this.sequence}`;
      } while (existingIds.has(id));

      saved = {
        id,
        name,
        description: summarizeSettings(settings),
        builtIn: false,
        settings,
      };
      this.customLoadouts.push(saved);
      while (this.customLoadouts.length > MAX_CUSTOM_TRAINER_LOADOUTS) {
        this.customLoadouts.shift();
      }
    }

    this.saveToStorage();
    return cloneLoadout(saved);
  }

  /**
   * Deletes a custom loadout by ID. Built-in presets cannot be deleted.
   */
  public deleteCustomLoadout(id: string): boolean {
    const idx = this.customLoadouts.findIndex((item) => item.id === id);
    if (idx < 0) {
      return false;
    }
    this.customLoadouts.splice(idx, 1);
    this.saveToStorage();
    return true;
  }

  public clearCustomLoadouts(): void {
    this.customLoadouts = [];
    this.saveToStorage();
  }

  private loadFromStorage(): void {
    if (!this.storage) {
      return;
    }
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(TRAINER_LOADOUTS_STORAGE_KEY);
    } catch {
      return;
    }
    if (!raw) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return;
    }
    const rec = parsed as Record<string, unknown>;
    if (rec.schemaVersion !== 1 || !Array.isArray(rec.custom)) {
      return;
    }

    const seenIds = new Set<string>();
    const sanitized: TrainerLoadout[] = [];
    for (let i = 0; i < rec.custom.length; i += 1) {
      const item = sanitizeCustomLoadout(rec.custom[i], i);
      if (item !== null && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        sanitized.push(item);
      }
      if (sanitized.length >= MAX_CUSTOM_TRAINER_LOADOUTS) {
        break;
      }
    }
    this.customLoadouts = sanitized;
  }

  private saveToStorage(): void {
    if (!this.storage) {
      return;
    }
    while (true) {
      const payload: PersistedLoadoutsPayload = {
        schemaVersion: 1,
        custom: this.customLoadouts,
      };
      try {
        this.storage.setItem(TRAINER_LOADOUTS_STORAGE_KEY, JSON.stringify(payload));
        return;
      } catch (err: unknown) {
        if (!isQuotaExceededError(err) || this.customLoadouts.length === 0) {
          return;
        }
        this.customLoadouts.shift();
      }
    }
  }
}
