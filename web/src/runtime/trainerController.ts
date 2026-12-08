/**
 * Isolated AS3 ExternalInterface Trainer controller for Rogue Soul 1 & 2.
 *
 * Encapsulates exponential-backoff bridge handshakes, state synchronization,
 * F8 God Mode toggling, live widescreen updates, atomic loadout application
 * with rollback on partial mid-sequence failure, and RS1/RS2 100% unlock flows.
 *
 * Zero DOM or UI component imports for fast, deterministic unit testing.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { getGameTitle } from '../core/gameCatalog';
import type { GameId, SaveBackupBundle } from '../core/solCodec';
import type { TrainerLoadout } from '../core/trainerPresets';
import {
  createDefaultTrainerState,
  parseTrainerStateJson,
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  TRAINER_STANDARD_VIEW_WIDTH,
  TRAINER_WIDESCREEN_VIEW_WIDTH,
  type TrainerState,
} from '../core/trainerState';

export type TrainerToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface TrainerPillSnapshot {
  readonly visible: boolean;
  readonly godMode: boolean;
  readonly infiniteAmmo: boolean;
  readonly infiniteStamina: boolean;
  readonly scrollTempo: number;
  readonly fps: number;
}

export interface TrainerRuntimePort {
  isMounted(): boolean;
  hasTrainerBridge(): boolean;
  callTrainer(action: string, arg?: string | number | boolean): string | null;
}

export interface TrainerControllerDeps {
  runtime: TrainerRuntimePort;
  getActiveGame: () => GameId;
  getDesiredWidescreen: () => boolean;
  onStateChange: (
    state: TrainerState,
    cheatsActive: boolean,
    pillState: TrainerPillSnapshot,
  ) => void;
  onCurrencySynced?: (game: GameId) => void;
  onToast: (message: string, variant?: TrainerToastVariant) => void;
  onReloadRequired: (statusMessage: string) => Promise<void>;
  applyRs2MaxedBundle: (bundle: SaveBackupBundle) => void;
  loadSaveBuilder?: () => Promise<
    Pick<typeof import('../core/saveBuilder'), 'buildPresetSaveBundle'>
  >;
  scheduleTimeout?: (cb: () => void, delayMs: number) => number;
  clearScheduledTimeout?: (id: number) => void;
}

export const TRAINER_BACKOFF_SCHEDULE_MS: readonly number[] = Object.freeze([
  250, 250, 500, 500, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
  1000,
]);

/**
 * Returns true when any assist toggle, scroll tempo modifier, or FPS override
 * deviates from vanilla gameplay defaults.
 */
export function hasActiveCheats(state: TrainerState): boolean {
  return (
    state.godMode ||
    state.infiniteAmmo ||
    state.infiniteStamina ||
    Math.abs(state.scrollTempo - TRAINER_DEFAULT_SCROLL_TEMPO) > 0.001 ||
    state.fps !== TRAINER_DEFAULT_FPS
  );
}

function buildPillSnapshot(state: TrainerState, cheatsActive: boolean): TrainerPillSnapshot {
  return {
    visible:
      cheatsActive ||
      Math.abs(state.scrollTempo - TRAINER_DEFAULT_SCROLL_TEMPO) >= 0.025 ||
      state.fps !== TRAINER_DEFAULT_FPS,
    godMode: state.godMode,
    infiniteAmmo: state.infiniteAmmo,
    infiniteStamina: state.infiniteStamina,
    scrollTempo: state.scrollTempo,
    fps: state.fps,
  };
}

export class TrainerController {
  private readonly deps: TrainerControllerDeps;
  private readonly scheduleTimeoutFn: (cb: () => void, delayMs: number) => number;
  private readonly clearTimeoutFn: (id: number) => void;

  private state: TrainerState;
  private pollTimerId: number | null = null;
  private pollToken = 0;
  private destroyed = false;

  public constructor(deps: TrainerControllerDeps) {
    this.deps = deps;
    this.scheduleTimeoutFn =
      deps.scheduleTimeout ?? ((cb, delayMs) => window.setTimeout(cb, delayMs));
    this.clearTimeoutFn = deps.clearScheduledTimeout ?? ((id) => window.clearTimeout(id));
    this.state = createDefaultTrainerState(deps.getActiveGame(), deps.getDesiredWidescreen());
  }

  public getState(): TrainerState {
    return this.state;
  }

  public isConnected(): boolean {
    return this.state.connected;
  }

  public resetForGame(game: GameId, widescreen: boolean): void {
    this.cancelPolling();
    this.applyState(createDefaultTrainerState(game, widescreen));
  }

  public cancelPolling(): void {
    this.pollToken += 1;
    if (this.pollTimerId !== null) {
      this.clearTimeoutFn(this.pollTimerId);
      this.pollTimerId = null;
    }
  }

  public startHandshake(): void {
    if (this.destroyed) {
      return;
    }
    this.cancelPolling();
    const token = this.pollToken;
    let attemptIndex = 0;

    const pollOnce = (): void => {
      this.pollTimerId = null;
      if (this.destroyed || token !== this.pollToken) {
        return;
      }

      if (this.tryConnectBridge()) {
        return;
      }

      if (attemptIndex < TRAINER_BACKOFF_SCHEDULE_MS.length) {
        const delayMs = TRAINER_BACKOFF_SCHEDULE_MS[attemptIndex];
        attemptIndex += 1;
        this.pollTimerId = this.scheduleTimeoutFn(pollOnce, delayMs);
      }
    };

    pollOnce();
  }

  public probeIfDisconnected(): void {
    if (this.destroyed || this.state.connected || !this.deps.runtime.isMounted()) {
      return;
    }
    if (!this.tryConnectBridge() && this.pollTimerId === null) {
      this.startHandshake();
    }
  }

  public refreshState(): boolean {
    if (this.destroyed) {
      return false;
    }
    const raw = this.deps.runtime.callTrainer('getState');
    if (raw === null) {
      return false;
    }
    const parsed = parseTrainerStateJson(raw, {
      ...this.state,
      game: this.deps.getActiveGame(),
      connected: true,
    });
    this.applyState(parsed);
    return true;
  }

  public executeCommand(action: string, arg?: string | number | boolean): boolean {
    if (this.destroyed) {
      return false;
    }
    const activeGame = this.deps.getActiveGame();
    const raw = this.deps.runtime.callTrainer(action, arg);
    if (raw === null) {
      this.deps.onToast(
        `Trainer bridge is not connected yet for ${getGameTitle(activeGame)}.`,
        'warning',
      );
      return false;
    }

    const parsed = parseTrainerStateJson(raw, {
      ...this.state,
      game: activeGame,
      connected: true,
    });
    this.applyState(parsed);

    if (action === 'addSoulons' || action === 'addStars') {
      this.deps.onCurrencySynced?.(activeGame);
    }
    return true;
  }

  public toggleGodMode(): boolean {
    if (this.destroyed) {
      return false;
    }
    this.probeIfDisconnected();
    const activeGame = this.deps.getActiveGame();
    const nextGodMode = !this.state.godMode;
    const raw = this.deps.runtime.callTrainer('setGodMode', nextGodMode);
    if (raw === null) {
      this.deps.onToast(
        `Trainer bridge is not ready yet for ${getGameTitle(activeGame)}.`,
        'warning',
      );
      return false;
    }

    const parsed = parseTrainerStateJson(raw, {
      ...this.state,
      game: activeGame,
      godMode: nextGodMode,
      connected: true,
    });
    this.applyState(parsed);
    this.deps.onToast(
      parsed.godMode ? 'God Mode enabled (F8)' : 'God Mode disabled (F8)',
      parsed.godMode ? 'success' : 'info',
    );
    return true;
  }

  public setWidescreen(enabled: boolean): void {
    if (this.destroyed) {
      return;
    }
    const activeGame = this.deps.getActiveGame();
    const raw = this.deps.runtime.callTrainer('setWidescreen', enabled);
    if (raw !== null) {
      const parsed = parseTrainerStateJson(raw, {
        ...this.state,
        game: activeGame,
        widescreen: enabled,
        connected: true,
      });
      this.applyState(parsed);
    } else {
      this.applyState({
        ...this.state,
        widescreen: enabled,
        viewWidth: enabled ? TRAINER_WIDESCREEN_VIEW_WIDTH : TRAINER_STANDARD_VIEW_WIDTH,
      });
    }

    this.deps.onToast(
      enabled ? 'Viewport set to Widescreen Extended' : 'Viewport set to Classic 4:3',
      'info',
    );
  }

  public applyLoadout(loadout: TrainerLoadout): boolean {
    if (this.destroyed) {
      return false;
    }
    this.probeIfDisconnected();
    const activeGame = this.deps.getActiveGame();
    const previousState = this.state;
    const { settings } = loadout;
    const commands: ReadonlyArray<readonly [string, boolean | number, boolean | number]> = [
      ['setGodMode', settings.godMode, previousState.godMode],
      ['setInfiniteAmmo', settings.infiniteAmmo, previousState.infiniteAmmo],
      ['setInfiniteStamina', settings.infiniteStamina, previousState.infiniteStamina],
      ['setScrollTempo', settings.scrollTempo, previousState.scrollTempo],
      ['setFps', settings.fps, previousState.fps],
    ];

    let lastRaw: string | null = null;
    const appliedCommands: Array<readonly [string, boolean | number]> = [];

    for (const [action, targetVal, prevVal] of commands) {
      const raw = this.deps.runtime.callTrainer(action, targetVal);
      if (raw === null) {
        if (appliedCommands.length === 0) {
          this.applyState(previousState);
          this.deps.onToast(
            `Trainer bridge is not connected yet for ${getGameTitle(activeGame)}.`,
            'warning',
          );
          return false;
        }
        // Roll back previously applied commands in reverse order to avoid partial loadout drift.
        for (let i = appliedCommands.length - 1; i >= 0; i -= 1) {
          const [rbAction, rbVal] = appliedCommands[i];
          this.deps.runtime.callTrainer(rbAction, rbVal);
        }
        this.applyState(previousState);
        this.deps.onToast(
          `Trainer bridge disconnected while applying "${loadout.name}" — changes rolled back.`,
          'warning',
        );
        return false;
      }
      appliedCommands.push([action, prevVal]);
      lastRaw = raw;
    }

    const parsed = parseTrainerStateJson(lastRaw, {
      ...previousState,
      game: activeGame,
      godMode: settings.godMode,
      infiniteAmmo: settings.infiniteAmmo,
      infiniteStamina: settings.infiniteStamina,
      scrollTempo: settings.scrollTempo,
      fps: settings.fps,
      connected: true,
    });
    this.applyState(parsed);
    this.deps.onToast(`Applied trainer loadout: ${loadout.name}`, 'success');
    return true;
  }

  public async unlockAll(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    const activeGame = this.deps.getActiveGame();
    if (activeGame === 'rs1') {
      const raw = this.deps.runtime.callTrainer('unlockAll');
      if (raw === null) {
        this.deps.onToast(
          'Rogue Soul 1 trainer bridge is not ready yet. Wait for the title screen and retry.',
          'warning',
        );
        return;
      }

      const parsed = parseTrainerStateJson(raw, {
        ...this.state,
        game: 'rs1',
        connected: true,
      });
      this.applyState(parsed);
      this.deps.onCurrencySynced?.('rs1');
      this.deps.onToast(
        'Rogue Soul 1: 100% Unlocked (44 Awards + 7 Platinum Medals)',
        'success',
      );
      return;
    }

    let buildPresetSaveBundle: (typeof import('../core/saveBuilder'))['buildPresetSaveBundle'];
    try {
      const loader = this.deps.loadSaveBuilder ?? (() => import('../core/saveBuilder'));
      ({ buildPresetSaveBundle } = await loader());
    } catch {
      if (!this.destroyed) {
        this.deps.onToast('Failed to load RS2 save builder.', 'error');
      }
      return;
    }
    if (this.destroyed) {
      return;
    }

    const maxedBundle = buildPresetSaveBundle('maxed100');
    this.deps.applyRs2MaxedBundle(maxedBundle);
    this.deps.onToast('Rogue Soul 2: 100% Unlocked — reloading...', 'success');
    await this.deps.onReloadRequired('Reloading Rogue Soul 2 (100% Unlocked)...');
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.cancelPolling();
  }

  private tryConnectBridge(): boolean {
    if (!this.deps.runtime.hasTrainerBridge()) {
      return false;
    }

    const raw = this.deps.runtime.callTrainer('getState');
    if (raw === null) {
      return false;
    }

    const activeGame = this.deps.getActiveGame();
    const desiredWidescreen = this.deps.getDesiredWidescreen();
    const afterWidescreenRaw = this.deps.runtime.callTrainer('setWidescreen', desiredWidescreen);
    const parsed = parseTrainerStateJson(afterWidescreenRaw ?? raw, {
      ...this.state,
      game: activeGame,
      widescreen: desiredWidescreen,
      connected: true,
    });
    this.applyState(parsed);
    this.cancelPolling();
    return true;
  }

  private applyState(next: TrainerState): void {
    this.state = next;
    const cheatsActive = hasActiveCheats(next);
    this.deps.onStateChange(next, cheatsActive, buildPillSnapshot(next, cheatsActive));
  }
}
