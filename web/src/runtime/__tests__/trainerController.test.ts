/**
 * Unit tests for isolated AS3 ExternalInterface TrainerController.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it, vi } from 'vitest';
import type { GameId, SaveBackupBundle } from '../../core/solCodec';
import type { TrainerLoadout } from '../../core/trainerPresets';
import {
  TRAINER_STANDARD_VIEW_WIDTH,
  TRAINER_WIDESCREEN_VIEW_WIDTH,
  type TrainerState,
} from '../../core/trainerState';
import {
  hasActiveCheats,
  TRAINER_BACKOFF_SCHEDULE_MS,
  TrainerController,
  type TrainerPillSnapshot,
  type TrainerRuntimePort,
  type TrainerToastVariant,
} from '../trainerController';

interface ScheduledTask {
  id: number;
  delayMs: number;
  cb: () => void;
}

function createHarness(opts: { initialGame?: GameId; widescreen?: boolean } = {}) {
  let activeGame: GameId = opts.initialGame ?? 'rs2';
  let desiredWidescreen = opts.widescreen ?? true;
  let mounted = true;
  let bridgeReady = false;
  let nextTimerId = 1;
  const timers = new Map<number, ScheduledTask>();

  const callTrainer = vi.fn<TrainerRuntimePort['callTrainer']>(() => null);
  const stateUpdates: Array<{
    state: TrainerState;
    cheatsActive: boolean;
    pill: TrainerPillSnapshot;
  }> = [];
  const toasts: Array<{ message: string; variant?: TrainerToastVariant }> = [];
  const currencySyncs: GameId[] = [];
  const appliedBundles: SaveBackupBundle[] = [];
  const reloadMessages: string[] = [];

  const mockSaveBundle: SaveBackupBundle = {
    schemaVersion: 1,
    game: 'rogue-soul-2',
    exportedAt: '2026-01-01T00:00:00.000Z',
    sourcePrefix: '',
    entries: {},
  };
  const loadSaveBuilder = vi.fn<
    () => Promise<Pick<typeof import('../../core/saveBuilder'), 'buildPresetSaveBundle'>>
  >(async () => ({
    buildPresetSaveBundle: vi.fn(() => mockSaveBundle),
  }));

  const runtime: TrainerRuntimePort = {
    isMounted: () => mounted,
    hasTrainerBridge: () => bridgeReady,
    callTrainer: (action, arg) => callTrainer(action, arg),
  };

  const controller = new TrainerController({
    runtime,
    getActiveGame: () => activeGame,
    getDesiredWidescreen: () => desiredWidescreen,
    onStateChange: (state, cheatsActive, pill) => {
      stateUpdates.push({ state, cheatsActive, pill });
    },
    onCurrencySynced: (game) => {
      currencySyncs.push(game);
    },
    onToast: (message, variant) => {
      toasts.push({ message, variant });
    },
    onReloadRequired: async (msg) => {
      reloadMessages.push(msg);
    },
    applyRs2MaxedBundle: (bundle) => {
      appliedBundles.push(bundle);
    },
    loadSaveBuilder,
    scheduleTimeout: (cb, delayMs) => {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { id, delayMs, cb });
      return id;
    },
    clearScheduledTimeout: (id) => {
      timers.delete(id);
    },
  });

  const stepTimer = (): ScheduledTask | null => {
    const first = timers.values().next();
    if (first.done) {
      return null;
    }
    const task = first.value;
    timers.delete(task.id);
    task.cb();
    return task;
  };

  return {
    controller,
    callTrainer,
    stateUpdates,
    toasts,
    currencySyncs,
    appliedBundles,
    reloadMessages,
    loadSaveBuilder,
    timers,
    stepTimer,
    setGame: (game: GameId) => {
      activeGame = game;
    },
    setDesiredWidescreen: (ws: boolean) => {
      desiredWidescreen = ws;
    },
    setMounted: (val: boolean) => {
      mounted = val;
    },
    setBridgeReady: (val: boolean) => {
      bridgeReady = val;
    },
  };
}

const SAMPLE_LOADOUT: TrainerLoadout = {
  id: 'custom-boss',
  name: 'Boss Practice',
  description: 'God + Ammo · 0.65x · 24 FPS',
  builtIn: false,
  settings: {
    godMode: true,
    infiniteAmmo: true,
    infiniteStamina: false,
    scrollTempo: 0.65,
    fps: 24,
  },
};

describe('TrainerController', () => {
  it('initializes default game state and resets cleanly across resetForGame()', () => {
    const h = createHarness({ initialGame: 'rs2', widescreen: true });
    expect(h.controller.getState().game).toBe('rs2');
    expect(h.controller.getState().widescreen).toBe(true);
    expect(h.controller.isConnected()).toBe(false);
    expect(hasActiveCheats(h.controller.getState())).toBe(false);

    h.controller.resetForGame('rs1', false);
    expect(h.controller.getState().game).toBe('rs1');
    expect(h.controller.getState().widescreen).toBe(false);
    expect(h.controller.getState().viewWidth).toBe(TRAINER_STANDARD_VIEW_WIDTH);
    expect(h.stateUpdates).toHaveLength(1);
    expect(h.stateUpdates[0].pill.visible).toBe(false);
  });

  it('connects immediately on startHandshake() when bridge is ready and syncs desired widescreen', () => {
    const h = createHarness({ initialGame: 'rs2', widescreen: true });
    h.setBridgeReady(true);
    h.callTrainer.mockImplementation((action) => {
      if (action === 'getState') {
        return JSON.stringify({ game: 'rs2', connected: true, widescreen: false });
      }
      if (action === 'setWidescreen') {
        return JSON.stringify({
          game: 'rs2',
          connected: true,
          widescreen: true,
          viewWidth: 1066,
        });
      }
      return null;
    });

    h.controller.startHandshake();
    expect(h.controller.isConnected()).toBe(true);
    expect(h.controller.getState().viewWidth).toBe(1066);
    expect(h.timers.size).toBe(0);
    expect(h.callTrainer).toHaveBeenCalledWith('getState', undefined);
    expect(h.callTrainer).toHaveBeenCalledWith('setWidescreen', true);
  });

  it('follows exponential backoff schedule until bridge connects or attempts exhaust', () => {
    const h = createHarness();
    h.controller.startHandshake();

    const delays: number[] = [];
    let task = h.stepTimer();
    while (task !== null) {
      delays.push(task.delayMs);
      task = h.stepTimer();
    }
    expect(delays).toEqual([...TRAINER_BACKOFF_SCHEDULE_MS]);
    expect(h.controller.isConnected()).toBe(false);

    // Now start handshake again and bring bridge online on attempt 2
    h.controller.startHandshake();
    expect(h.timers.size).toBe(1);
    h.setBridgeReady(true);
    h.callTrainer.mockReturnValue(JSON.stringify({ connected: true, godMode: false }));
    h.stepTimer();
    expect(h.controller.isConnected()).toBe(true);
    expect(h.timers.size).toBe(0);
  });

  it('invalidates in-flight polling tokens cleanly on cancelPolling()', () => {
    const h = createHarness();
    h.controller.startHandshake();
    expect(h.timers.size).toBe(1);

    // Grab callback before cancel to prove stale token guard works even if invoked manually
    const staleTask = h.timers.values().next().value!;
    h.controller.cancelPolling();
    expect(h.timers.size).toBe(0);

    h.setBridgeReady(true);
    h.callTrainer.mockReturnValue(JSON.stringify({ connected: true }));
    staleTask.cb();
    expect(h.controller.isConnected()).toBe(false);
  });

  it('probes on demand via probeIfDisconnected() only when mounted and disconnected', () => {
    const h = createHarness();
    h.setMounted(false);
    h.controller.probeIfDisconnected();
    expect(h.timers.size).toBe(0);

    h.setMounted(true);
    h.controller.probeIfDisconnected();
    expect(h.timers.size).toBe(1);

    // Calling again while timer already armed does not double-schedule
    h.controller.probeIfDisconnected();
    expect(h.timers.size).toBe(1);
  });

  it('refreshes live state via refreshState() and returns false when bridge returns null', () => {
    const h = createHarness();
    expect(h.controller.refreshState()).toBe(false);

    h.callTrainer.mockReturnValue(JSON.stringify({ godMode: true, fps: 45, scrollTempo: 1.25 }));
    expect(h.controller.refreshState()).toBe(true);
    expect(h.controller.getState().godMode).toBe(true);
    expect(h.controller.getState().fps).toBe(45);
    expect(h.stateUpdates[h.stateUpdates.length - 1].cheatsActive).toBe(true);
    expect(h.stateUpdates[h.stateUpdates.length - 1].pill.visible).toBe(true);
  });

  it('executes commands, triggers currency sync on addSoulons/addStars, and warns when disconnected', () => {
    const h = createHarness({ initialGame: 'rs2' });
    expect(h.controller.executeCommand('addSoulons', 1000)).toBe(false);
    expect(h.toasts[0]).toEqual({
      message: 'Trainer bridge is not connected yet for Rogue Soul 2.',
      variant: 'warning',
    });

    h.callTrainer.mockReturnValue(JSON.stringify({ soulons: 1000, stars: 10 }));
    expect(h.controller.executeCommand('addSoulons', 1000)).toBe(true);
    expect(h.controller.executeCommand('addStars', 10)).toBe(true);
    expect(h.controller.executeCommand('refillArmor')).toBe(true);
    expect(h.currencySyncs).toEqual(['rs2', 'rs2']);
  });

  it('toggles F8 God Mode on/off and emits warning toast when bridge is not ready', () => {
    const h = createHarness({ initialGame: 'rs1' });
    expect(h.controller.toggleGodMode()).toBe(false);
    expect(h.toasts[0].variant).toBe('warning');

    h.callTrainer.mockReturnValueOnce(JSON.stringify({ godMode: true }));
    expect(h.controller.toggleGodMode()).toBe(true);
    expect(h.controller.getState().godMode).toBe(true);
    expect(h.toasts[1]).toEqual({ message: 'God Mode enabled (F8)', variant: 'success' });

    h.callTrainer.mockReturnValueOnce(JSON.stringify({ godMode: false }));
    expect(h.controller.toggleGodMode()).toBe(true);
    expect(h.controller.getState().godMode).toBe(false);
    expect(h.toasts[2]).toEqual({ message: 'God Mode disabled (F8)', variant: 'info' });
  });

  it('updates widescreen both via live bridge and offline fallback viewWidth', () => {
    const h = createHarness({ initialGame: 'rs2', widescreen: true });

    // Offline fallback -> updates viewWidth optimistically
    h.controller.setWidescreen(false);
    expect(h.controller.getState().widescreen).toBe(false);
    expect(h.controller.getState().viewWidth).toBe(TRAINER_STANDARD_VIEW_WIDTH);
    expect(h.toasts[0].message).toContain('Classic 4:3');

    // Connected bridge -> uses live response
    h.callTrainer.mockReturnValueOnce(
      JSON.stringify({ widescreen: true, viewWidth: TRAINER_WIDESCREEN_VIEW_WIDTH }),
    );
    h.controller.setWidescreen(true);
    expect(h.controller.getState().widescreen).toBe(true);
    expect(h.controller.getState().viewWidth).toBe(TRAINER_WIDESCREEN_VIEW_WIDTH);
    expect(h.toasts[1].message).toContain('Widescreen Extended');
  });

  it('applies all 5 trainer loadout commands atomically when connected', () => {
    const h = createHarness({ initialGame: 'rs2' });
    h.setBridgeReady(true);
    h.callTrainer.mockImplementation((action) => {
      if (action === 'getState' || action === 'setWidescreen') {
        return JSON.stringify({ connected: true });
      }
      return JSON.stringify({
        connected: true,
        godMode: true,
        infiniteAmmo: true,
        infiniteStamina: false,
        scrollTempo: 0.65,
        fps: 24,
      });
    });

    expect(h.controller.applyLoadout(SAMPLE_LOADOUT)).toBe(true);
    expect(h.callTrainer).toHaveBeenCalledWith('setGodMode', true);
    expect(h.callTrainer).toHaveBeenCalledWith('setInfiniteAmmo', true);
    expect(h.callTrainer).toHaveBeenCalledWith('setInfiniteStamina', false);
    expect(h.callTrainer).toHaveBeenCalledWith('setScrollTempo', 0.65);
    expect(h.callTrainer).toHaveBeenCalledWith('setFps', 24);
    expect(h.controller.getState().scrollTempo).toBe(0.65);
    expect(h.controller.getState().fps).toBe(24);
    expect(h.toasts[h.toasts.length - 1]).toEqual({
      message: 'Applied trainer loadout: Boss Practice',
      variant: 'success',
    });
  });

  it('warns without partial mutations when applyLoadout() fails on the first command', () => {
    const h = createHarness();
    expect(h.controller.applyLoadout(SAMPLE_LOADOUT)).toBe(false);
    expect(h.toasts[0].variant).toBe('warning');
    expect(h.toasts[0].message).toContain('not connected yet');
  });

  it('rolls back previously mutated settings in reverse order when applyLoadout() disconnects mid-sequence', () => {
    const h = createHarness();
    h.setBridgeReady(true);
    // Establish initial state (godMode=false, infiniteAmmo=false, infiniteStamina=false)
    h.callTrainer.mockReturnValue(JSON.stringify({ connected: true, godMode: false }));
    h.controller.startHandshake();
    h.callTrainer.mockClear();

    // Succeed on setGodMode & setInfiniteAmmo, then fail on setInfiniteStamina
    h.callTrainer.mockImplementation((action) => {
      if (action === 'setInfiniteStamina') {
        return null;
      }
      return JSON.stringify({ connected: true });
    });

    expect(h.controller.applyLoadout(SAMPLE_LOADOUT)).toBe(false);
    // Verify reverse rollback calls: setInfiniteAmmo(false), then setGodMode(false)
    const calls = h.callTrainer.mock.calls;
    expect(calls).toEqual([
      ['setGodMode', true],
      ['setInfiniteAmmo', true],
      ['setInfiniteStamina', false],
      ['setInfiniteAmmo', false],
      ['setGodMode', false],
    ]);
    expect(h.controller.getState().godMode).toBe(false);
    expect(h.toasts[h.toasts.length - 1].message).toContain('rolled back');
  });

  it('handles RS1 unlockAll (connected success + disconnected warning)', async () => {
    const h = createHarness({ initialGame: 'rs1' });
    await h.controller.unlockAll();
    expect(h.toasts[0].variant).toBe('warning');

    h.callTrainer.mockReturnValueOnce(JSON.stringify({ game: 'rs1', connected: true }));
    await h.controller.unlockAll();
    expect(h.callTrainer).toHaveBeenCalledWith('unlockAll', undefined);
    expect(h.currencySyncs).toEqual(['rs1']);
    expect(h.toasts[1]).toEqual({
      message: 'Rogue Soul 1: 100% Unlocked (44 Awards + 7 Platinum Medals)',
      variant: 'success',
    });
  });

  it('handles RS2 lazy unlockAll (success, saveBuilder import error, and post-destroy abort)', async () => {
    const h = createHarness({ initialGame: 'rs2' });
    await h.controller.unlockAll();
    expect(h.loadSaveBuilder).toHaveBeenCalledTimes(1);
    expect(h.appliedBundles).toHaveLength(1);
    expect(h.reloadMessages).toEqual(['Reloading Rogue Soul 2 (100% Unlocked)...']);
    expect(h.toasts[0].variant).toBe('success');

    // Import error triggers error toast cleanly
    h.loadSaveBuilder.mockRejectedValueOnce(new Error('network error'));
    await h.controller.unlockAll();
    expect(h.toasts[1]).toEqual({
      message: 'Failed to load RS2 save builder.',
      variant: 'error',
    });

    // Destroyed mid-import aborts without mutating bundles or reloading
    let resolveDeferred!: (
      val: Pick<typeof import('../../core/saveBuilder'), 'buildPresetSaveBundle'>,
    ) => void;
    h.loadSaveBuilder.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDeferred = resolve;
        }),
    );
    const pendingUnlock = h.controller.unlockAll();
    h.controller.destroy();
    resolveDeferred({ buildPresetSaveBundle: () => h.appliedBundles[0] });
    await pendingUnlock;
    expect(h.appliedBundles).toHaveLength(1);
  });

  it('cancels timers and turns all mutating calls into safe no-ops after destroy()', async () => {
    const h = createHarness();
    h.controller.startHandshake();
    expect(h.timers.size).toBe(1);

    h.controller.destroy();
    h.controller.destroy(); // Idempotent
    expect(h.timers.size).toBe(0);

    h.controller.startHandshake();
    h.controller.probeIfDisconnected();
    expect(h.timers.size).toBe(0);
    expect(h.controller.refreshState()).toBe(false);
    expect(h.controller.executeCommand('setGodMode', true)).toBe(false);
    expect(h.controller.toggleGodMode()).toBe(false);
    expect(h.controller.applyLoadout(SAMPLE_LOADOUT)).toBe(false);
    h.controller.setWidescreen(false);
    await h.controller.unlockAll();
    expect(h.toasts).toEqual([]);
  });
});
