/**
 * Live AS3 trainer bridge domain state and defensive JSON parser shared by
 * Rogue Soul 1 and Rogue Soul 2. Pure TypeScript with zero DOM/Ruffle coupling.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { GameId } from './solCodec';

export const TRAINER_SCROLL_TEMPO_MIN = 0.3;
export const TRAINER_SCROLL_TEMPO_MAX = 1.5;
export const TRAINER_DEFAULT_SCROLL_TEMPO = 1.0;

export const TRAINER_FPS_MIN = 8;
export const TRAINER_FPS_MAX = 60;
export const TRAINER_DEFAULT_FPS = 30;

export const TRAINER_STANDARD_VIEW_WIDTH = 800;
export const TRAINER_WIDESCREEN_VIEW_WIDTH = 1066;

export interface TrainerState {
  game: GameId;
  connected: boolean;
  running: boolean;
  godMode: boolean;
  infiniteAmmo: boolean;
  infiniteStamina: boolean;
  scrollTempo: number;
  fps: number;
  widescreen: boolean;
  viewWidth: number;
  soulons: number;
  stars: number;
  nbArmor: number;
  nbProj: number;
}

/**
 * Creates a clean disconnected default TrainerState for the specified game and aspect mode.
 */
export function createDefaultTrainerState(game: GameId, widescreen = false): TrainerState {
  const isWidescreen = Boolean(widescreen);
  return {
    game,
    connected: false,
    running: false,
    godMode: false,
    infiniteAmmo: false,
    infiniteStamina: false,
    scrollTempo: TRAINER_DEFAULT_SCROLL_TEMPO,
    fps: TRAINER_DEFAULT_FPS,
    widescreen: isWidescreen,
    viewWidth: isWidescreen ? TRAINER_WIDESCREEN_VIEW_WIDTH : TRAINER_STANDARD_VIEW_WIDTH,
    soulons: 0,
    stars: 0,
    nbArmor: 0,
    nbProj: 0,
  };
}

export const DEFAULT_TRAINER_STATE: Readonly<TrainerState> = Object.freeze(
  createDefaultTrainerState('rs2', false),
);

/**
 * Clamps scroll tempo multiplier to the safe playable range [0.3, 1.5].
 * Non-finite inputs fall back to 1.0.
 */
export function clampScrollTempo(value: number): number {
  if (!Number.isFinite(value)) {
    return TRAINER_DEFAULT_SCROLL_TEMPO;
  }
  return Math.min(TRAINER_SCROLL_TEMPO_MAX, Math.max(TRAINER_SCROLL_TEMPO_MIN, value));
}

/**
 * Clamps Flash stage frame rate to the safe range [8, 60] FPS (integer).
 * Non-finite inputs fall back to 30 FPS.
 */
export function clampTrainerFps(value: number): number {
  if (!Number.isFinite(value)) {
    return TRAINER_DEFAULT_FPS;
  }
  return Math.min(TRAINER_FPS_MAX, Math.max(TRAINER_FPS_MIN, Math.round(value)));
}

function readNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  return fallback;
}

/**
 * Parses a JSON telemetry snapshot returned by the AS3 `rsTrainer` bridge into a
 * normalized TrainerState, falling back safely on missing, malformed, or out-of-range fields.
 */
export function parseTrainerStateJson(
  raw: string | null | undefined,
  fallback: TrainerState,
): TrainerState {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ...fallback };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...fallback };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ...fallback };
  }

  const rec = parsed as Record<string, unknown>;
  const game: GameId =
    rec.game === 'rs1' || rec.game === 'rs2' ? rec.game : fallback.game;
  const connected = typeof rec.connected === 'boolean' ? rec.connected : true;
  const running = typeof rec.running === 'boolean' ? rec.running : fallback.running;
  const godMode = typeof rec.godMode === 'boolean' ? rec.godMode : fallback.godMode;
  const infiniteAmmo =
    typeof rec.infiniteAmmo === 'boolean' ? rec.infiniteAmmo : fallback.infiniteAmmo;
  const infiniteStamina =
    typeof rec.infiniteStamina === 'boolean'
      ? rec.infiniteStamina
      : fallback.infiniteStamina;

  const scrollTempo =
    typeof rec.scrollTempo === 'number' && Number.isFinite(rec.scrollTempo)
      ? clampScrollTempo(rec.scrollTempo)
      : clampScrollTempo(fallback.scrollTempo);

  const fps =
    typeof rec.fps === 'number' && Number.isFinite(rec.fps)
      ? clampTrainerFps(rec.fps)
      : clampTrainerFps(fallback.fps);

  const widescreen =
    typeof rec.widescreen === 'boolean' ? rec.widescreen : fallback.widescreen;

  let viewWidth: number;
  if (typeof rec.viewWidth === 'number' && Number.isFinite(rec.viewWidth) && rec.viewWidth > 0) {
    viewWidth = Math.round(rec.viewWidth);
  } else if (typeof rec.widescreen === 'boolean') {
    viewWidth = rec.widescreen ? TRAINER_WIDESCREEN_VIEW_WIDTH : TRAINER_STANDARD_VIEW_WIDTH;
  } else {
    viewWidth = fallback.viewWidth;
  }

  return {
    game,
    connected,
    running,
    godMode,
    infiniteAmmo,
    infiniteStamina,
    scrollTempo,
    fps,
    widescreen,
    viewWidth,
    soulons: readNonNegativeInt(rec.soulons, fallback.soulons),
    stars: readNonNegativeInt(rec.stars, fallback.stars),
    nbArmor: readNonNegativeInt(rec.nbArmor, fallback.nbArmor),
    nbProj: readNonNegativeInt(rec.nbProj, fallback.nbProj),
  };
}
