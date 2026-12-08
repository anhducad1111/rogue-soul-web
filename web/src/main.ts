/**
 * Composition root for Rogue Soul Collection (Rogue Soul 1 & 2) Web Edition.
 *
 * Wires the self-hosted Ruffle dual-game runtime, unified PlayerProfileManager,
 * dual-game keyboard remapper and HTML5 Gamepad bridge, multi-touch virtual
 * overlay, full-viewport AppShell with floating Command Hub, live AS3
 * ExternalInterface TrainerPanel, ProfilesPanel, ControlsModal, CodexDrawer
 * with OST jukebox audio ducking, and offline PWA Service Worker.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './ui/styles.css';

import {
  ALL_GAME_ACTIONS,
  createEmptyGamepadState,
  FLASH_DEFAULT_KEYCODES,
  FLASH_TARGET_KEYS,
  KeyRemapper,
  pollGamepadDelta,
  WEB_KEYBINDS_STORAGE_KEY,
  type GameAction,
  type GamepadActionState,
  type GamepadSnapshot,
  type RemappedKeyTarget,
} from './core/keyRemapper';
import {
  PlayerProfileManager,
  type PlayerProfileRecord,
} from './core/profileManager';
import { buildPresetSaveBundle } from './core/saveBuilder';
import {
  deriveDefaultStoragePrefix,
  inspectRuffleSaves,
  type RogueSoul2SaveSummary,
} from './core/saveInspector';
import type { StorageLike } from './core/slotManager';
import type { GameId } from './core/solCodec';
import {
  createDefaultTrainerState,
  parseTrainerStateJson,
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  type TrainerState,
} from './core/trainerState';
import {
  isSyntheticKeyEvent,
  RogueSoulRuntime,
  type RuffleQuality,
} from './runtime/rufflePlayer';
import { AppShell, type HubTabId, type ToastVariant } from './ui/appShell';
import { CodexDrawer } from './ui/codexDrawer';
import { ControlsModal } from './ui/controlsModal';
import { ProfilesPanel } from './ui/profilesPanel';
import { TouchOverlay } from './ui/touchOverlay';
import { TrainerPanel } from './ui/trainerPanel';

const SWF_URLS: Readonly<Record<GameId, string>> = {
  rs1: './game/rogue-soul-1-game.swf',
  rs2: './game/rogue-soul-2-game.swf',
};

const RS1_SWF_PATHNAME = new URL(SWF_URLS.rs1, window.location.href).pathname;
const RS2_SWF_PATHNAME = new URL(SWF_URLS.rs2, window.location.href).pathname;

const CODEX_SAVE_POLL_INTERVAL_MS = 10_000;
const TRAINER_POLL_INTERVAL_MS = 250;
const TRAINER_POLL_MAX_RETRIES = 10;
const RESIZE_DEBOUNCE_MS = 120;

interface TargetKeySpec {
  readonly flashKeyCode: number;
  readonly flashCode: string;
  readonly flashKey: string;
}

const RS1_ACTION_OVERRIDES: Readonly<Partial<Record<GameAction, TargetKeySpec>>> = {
  slide: { flashKeyCode: 70, flashCode: 'KeyF', flashKey: 'f' },
  projectile: { flashKeyCode: 71, flashCode: 'KeyG', flashKey: 'g' },
};

const EMPTY_STORAGE: StorageLike = {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function getGameTitle(game: GameId): string {
  return game === 'rs1' ? 'Rogue Soul 1' : 'Rogue Soul 2';
}

function getTargetKeyForGame(game: GameId, action: GameAction): TargetKeySpec {
  if (game === 'rs1') {
    const override = RS1_ACTION_OVERRIDES[action];
    if (override !== undefined) {
      return override;
    }
  }
  const base = FLASH_TARGET_KEYS[action];
  return {
    flashKeyCode: FLASH_DEFAULT_KEYCODES[action],
    flashCode: base.flashCode,
    flashKey: base.flashKey,
  };
}

function resolveProfileWidescreen(profile: PlayerProfileRecord): boolean {
  return typeof profile.preferences.widescreen === 'boolean'
    ? profile.preferences.widescreen
    : true;
}

function hasActiveCheats(state: TrainerState): boolean {
  return (
    state.godMode ||
    state.infiniteAmmo ||
    state.infiniteStamina ||
    Math.abs(state.scrollTempo - TRAINER_DEFAULT_SCROLL_TEMPO) > 0.001 ||
    state.fps !== TRAINER_DEFAULT_FPS
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }

  if (target.isContentEditable) {
    return true;
  }

  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null;
}

function getSafeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getFirstConnectedGamepad(): Gamepad | null {
  if (typeof navigator.getGamepads !== 'function') {
    return null;
  }

  const pads = navigator.getGamepads();
  for (let i = 0; i < pads.length; i += 1) {
    const pad = pads[i];
    if (pad !== null && pad.connected) {
      return pad;
    }
  }

  return null;
}

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  if (!appRoot) {
    throw new Error('Root mount element #app not found.');
  }

  const storage = getSafeLocalStorage();
  const rs1Prefix = deriveDefaultStoragePrefix(window.location.hostname, RS1_SWF_PATHNAME);
  const rs2Prefix = deriveDefaultStoragePrefix(window.location.hostname, RS2_SWF_PATHNAME);

  // Domain services
  const profileManager = new PlayerProfileManager(storage ?? EMPTY_STORAGE, {
    rs1SwfPath: RS1_SWF_PATHNAME,
    rs1Prefix,
    rs2SwfPath: RS2_SWF_PATHNAME,
    rs2Prefix,
  });

  const initialProfile = profileManager.getActiveProfile();
  let activeGame: GameId = initialProfile.preferences.lastGame === 'rs1' ? 'rs1' : 'rs2';
  let widescreenEnabled: boolean = resolveProfileWidescreen(initialProfile);
  let trainerState: TrainerState = createDefaultTrainerState(activeGame, widescreenEnabled);

  const remapper = new KeyRemapper('arrows');
  const applyKeybindsFromProfile = (profile: PlayerProfileRecord): void => {
    const profileKeybinds = profile.preferences.keybindsJson;
    if (profileKeybinds !== null && remapper.deserialize(profileKeybinds)) {
      if (storage) {
        try {
          remapper.saveToStorage(storage);
        } catch {
          // Ignore storage persistence errors.
        }
      }
      return;
    }

    const legacyKeybinds = storage?.getItem(WEB_KEYBINDS_STORAGE_KEY) ?? null;
    if (legacyKeybinds !== null && remapper.deserialize(legacyKeybinds)) {
      return;
    }

    remapper.reset();
  };
  applyKeybindsFromProfile(initialProfile);

  // Runtime & UI component references
  let runtime!: RogueSoulRuntime;
  let appShell!: AppShell;
  let trainerPanel!: TrainerPanel;
  let profilesPanel!: ProfilesPanel;
  let controlsModal!: ControlsModal;
  let codexDrawer!: CodexDrawer;
  let touchOverlay!: TouchOverlay;

  let codexPollTimerId: number | null = null;
  let trainerPollTimerId: number | null = null;
  let trainerPollToken = 0;
  let resizeTimerId: number | null = null;
  let mutedForJukebox = false;

  // Track held synthetic inputs so keys never stick on blur, hub open, or game switch
  const activeSyntheticKeyboard = new Map<string, RemappedKeyTarget>();
  let gamepadState: GamepadActionState = createEmptyGamepadState();
  let connectedGamepadId: string | null = null;
  let gamepadRafId: number | null = null;

  const releaseAllKeyboardSyntheticKeys = (): void => {
    for (const target of activeSyntheticKeyboard.values()) {
      runtime.dispatchSyntheticKey(
        'keyup',
        target.flashKeyCode,
        target.flashCode,
        target.flashKey,
      );
    }
    activeSyntheticKeyboard.clear();
  };

  const releaseAllGamepadActions = (): void => {
    for (const action of ALL_GAME_ACTIONS) {
      if (gamepadState[action]) {
        const target = getTargetKeyForGame(activeGame, action);
        runtime.dispatchSyntheticKey('keyup', target.flashKeyCode, target.flashCode, target.flashKey);
      }
    }
    gamepadState = createEmptyGamepadState();
  };

  const releaseAllSyntheticInputs = (): void => {
    releaseAllKeyboardSyntheticKeys();
    releaseAllGamepadActions();
    touchOverlay.releaseAll();
  };

  const cancelTrainerPolling = (): void => {
    trainerPollToken += 1;
    if (trainerPollTimerId !== null) {
      window.clearTimeout(trainerPollTimerId);
      trainerPollTimerId = null;
    }
  };

  const applyTrainerState = (next: TrainerState): void => {
    trainerState = next;
    trainerPanel.updateState(trainerState);
    appShell.setCheatIndicator(hasActiveCheats(trainerState));
    appShell.setWidescreenDisplay(trainerState.widescreen, trainerState.viewWidth);
  };

  const refreshTrainerState = (): boolean => {
    const raw = runtime.callTrainer('getState');
    if (raw === null) {
      return false;
    }
    const parsed = parseTrainerStateJson(raw, {
      ...trainerState,
      game: activeGame,
      connected: true,
    });
    applyTrainerState(parsed);
    return true;
  };

  const startTrainerBridgeHandshake = (): void => {
    cancelTrainerPolling();
    const token = trainerPollToken;
    let retriesRemaining = TRAINER_POLL_MAX_RETRIES;

    const pollOnce = (): void => {
      if (token !== trainerPollToken) {
        return;
      }

      const raw = runtime.callTrainer('getState');
      if (raw !== null) {
        const activeProfile = profileManager.getActiveProfile();
        const desiredWidescreen = resolveProfileWidescreen(activeProfile);
        widescreenEnabled = desiredWidescreen;

        const afterWidescreenRaw = runtime.callTrainer('setWidescreen', desiredWidescreen);
        const parsed = parseTrainerStateJson(afterWidescreenRaw ?? raw, {
          ...trainerState,
          game: activeGame,
          widescreen: desiredWidescreen,
          connected: true,
        });
        applyTrainerState(parsed);
        return;
      }

      if (retriesRemaining > 0) {
        retriesRemaining -= 1;
        trainerPollTimerId = window.setTimeout(pollOnce, TRAINER_POLL_INTERVAL_MS);
      }
    };

    pollOnce();
  };

  const setTouchOverlayVisible = (visible: boolean): void => {
    touchOverlay.setVisible(visible);
    appShell.setTouchButtonActive(visible);
  };

  const refreshSaveSummary = (): RogueSoul2SaveSummary => {
    const liveStorage = getSafeLocalStorage() ?? EMPTY_STORAGE;
    try {
      profileManager.syncLiveToActiveProfile();
    } catch {
      // Ignore storage write failures during background profile mirroring.
    }
    const summary = inspectRuffleSaves(liveStorage, {
      swfPathMatch: RS2_SWF_PATHNAME,
      fallbackPrefix: rs2Prefix,
    });
    codexDrawer.updateSaveSummary(summary);
    return summary;
  };

  const stopCodexSaveHeartbeat = (): void => {
    if (codexPollTimerId !== null) {
      window.clearInterval(codexPollTimerId);
      codexPollTimerId = null;
    }
  };

  const startCodexSaveHeartbeat = (): void => {
    stopCodexSaveHeartbeat();
    codexPollTimerId = window.setInterval(() => {
      if (appShell.isHubOpen() && appShell.getActiveHubTab() === 'codex') {
        refreshSaveSummary();
      } else {
        stopCodexSaveHeartbeat();
      }
    }, CODEX_SAVE_POLL_INTERVAL_MS);
  };

  const syncEmbeddedPanels = (hubOpen: boolean, tab: HubTabId): void => {
    controlsModal.setEmbeddedActive(hubOpen && tab === 'controls');
    codexDrawer.setOpen(hubOpen && tab === 'codex');

    if (hubOpen) {
      releaseAllSyntheticInputs();
      refreshTrainerState();

      if (tab === 'profiles') {
        profilesPanel.refresh();
      }

      if (tab === 'codex') {
        refreshSaveSummary();
        startCodexSaveHeartbeat();
      } else {
        stopCodexSaveHeartbeat();
      }
    } else {
      stopCodexSaveHeartbeat();
      runtime.focus();
    }
  };

  const mountGame = async (statusMessage: string): Promise<void> => {
    releaseAllSyntheticInputs();
    cancelTrainerPolling();
    appShell.setLoading(true, statusMessage);
    try {
      await runtime.mount();
    } catch {
      // Error UI and toast notification are handled by runtime.onError.
    }
  };

  const reloadGame = async (statusMessage: string): Promise<void> => {
    releaseAllSyntheticInputs();
    cancelTrainerPolling();
    applyTrainerState(createDefaultTrainerState(activeGame, widescreenEnabled));
    appShell.setLoading(true, statusMessage);
    try {
      await runtime.reload();
    } catch {
      // Error UI and toast notification are handled by runtime.onError.
    }
  };

  const switchActiveGame = async (targetGame: GameId, notifyToast = true): Promise<void> => {
    if (targetGame === activeGame && runtime.isMounted()) {
      return;
    }

    releaseAllSyntheticInputs();
    cancelTrainerPolling();

    try {
      profileManager.syncLiveToActiveProfile(activeGame);
    } catch {
      // Ignore storage write failures when snapshotting outgoing game saves.
    }

    activeGame = targetGame;

    try {
      profileManager.updateActivePreferences({ lastGame: targetGame });
    } catch {
      // Ignore storage write failures when saving lastGame preference.
    }

    const currentProfile = profileManager.getActiveProfile();
    widescreenEnabled = resolveProfileWidescreen(currentProfile);

    appShell.setActiveGameDisplay(targetGame);
    applyTrainerState(createDefaultTrainerState(targetGame, widescreenEnabled));
    profilesPanel.refresh();

    const title = getGameTitle(targetGame);
    appShell.setLoading(true, `Loading ${title}...`);
    try {
      await runtime.switchSwf(SWF_URLS[targetGame]);
      if (notifyToast) {
        appShell.showToast(`Switched to ${title}`, 'info');
      }
    } catch {
      // Error UI and toast notification are handled by runtime.onError.
    }
  };

  const handleTrainerCommand = (action: string, arg?: string | number | boolean): void => {
    const raw = runtime.callTrainer(action, arg);
    if (raw === null) {
      appShell.showToast(
        `Trainer bridge is not connected yet for ${getGameTitle(activeGame)}.`,
        'warning',
      );
      return;
    }

    const parsed = parseTrainerStateJson(raw, {
      ...trainerState,
      game: activeGame,
      connected: true,
    });
    applyTrainerState(parsed);

    if (action === 'addSoulons' || action === 'addStars') {
      try {
        profileManager.syncLiveToActiveProfile(activeGame);
      } catch {
        // Ignore storage write failures during trainer currency grants.
      }
      profilesPanel.refresh();
      if (activeGame === 'rs2') {
        refreshSaveSummary();
      }
    }
  };

  const handleUnlockAll = async (): Promise<void> => {
    if (activeGame === 'rs1') {
      const raw = runtime.callTrainer('unlockAll');
      if (raw === null) {
        appShell.showToast(
          'Rogue Soul 1 trainer bridge is not ready yet. Wait for the title screen and retry.',
          'warning',
        );
        return;
      }

      const parsed = parseTrainerStateJson(raw, {
        ...trainerState,
        game: 'rs1',
        connected: true,
      });
      applyTrainerState(parsed);

      try {
        profileManager.syncLiveToActiveProfile('rs1');
      } catch {
        // Ignore storage write failures.
      }
      profilesPanel.refresh();
      appShell.showToast(
        'Rogue Soul 1: 100% Unlocked (44 Awards + 7 Platinum Medals)',
        'success',
      );
      return;
    }

    const maxedBundle = buildPresetSaveBundle('maxed100');
    profileManager.applyBundleToActiveProfile('rs2', maxedBundle);
    refreshSaveSummary();
    profilesPanel.refresh();
    appShell.showToast('Rogue Soul 2: 100% Unlocked — reloading...', 'success');
    await reloadGame('Reloading Rogue Soul 2 (100% Unlocked)...');
    profilesPanel.refresh();
  };

  const handleToast = (message: string, variant?: ToastVariant): void => {
    appShell.showToast(message, variant);
  };

  appShell = new AppShell(appRoot, {
    onSwitchGame: (game: GameId) => {
      void switchActiveGame(game, true);
    },
    onWidescreenChange: (enabled: boolean) => {
      widescreenEnabled = enabled;
      try {
        profileManager.updateActivePreferences({ widescreen: enabled });
      } catch {
        // Ignore storage persistence errors.
      }

      const raw = runtime.callTrainer('setWidescreen', enabled);
      if (raw !== null) {
        const parsed = parseTrainerStateJson(raw, {
          ...trainerState,
          game: activeGame,
          widescreen: enabled,
          connected: true,
        });
        applyTrainerState(parsed);
      } else {
        applyTrainerState({
          ...trainerState,
          widescreen: enabled,
          viewWidth: enabled ? 1067 : 800,
        });
      }

      appShell.showToast(
        enabled ? 'Viewport set to Widescreen Extended' : 'Viewport set to Classic 4:3',
        'info',
      );
    },
    onVolumeChange: (volume: number) => {
      mutedForJukebox = false;
      runtime.setVolume(volume);
    },
    onMuteToggle: () => {
      mutedForJukebox = false;
      const muted = runtime.toggleMute();
      const volumePct = Math.round(runtime.getVolume() * 100);
      appShell.showToast(muted ? 'Audio muted' : `Audio unmuted (${volumePct}%)`, 'info');
    },
    onQualityChange: (quality: RuffleQuality) => {
      const reloaded = runtime.setQuality(quality, false);
      appShell.setQualityDisplay(quality);
      if (!reloaded) {
        appShell.showToast(
          `Quality set to ${quality.toUpperCase()} — click Reload Game to apply.`,
          'info',
        );
      }
    },
    onToggleFullscreen: () => {
      void runtime.toggleFullscreen(appShell.getFullscreenTarget());
    },
    onToggleTouch: () => {
      const nextVisible = !touchOverlay.isVisible();
      setTouchOverlayVisible(nextVisible);
      appShell.showToast(
        nextVisible ? 'Touch controls enabled' : 'Touch controls hidden',
        'info',
      );
    },
    onReloadGame: () => {
      void reloadGame(`Reloading ${getGameTitle(activeGame)}...`);
    },
    onHubOpenChange: (open: boolean) => {
      syncEmbeddedPanels(open, appShell.getActiveHubTab());
    },
    onHubTabChange: (tab: HubTabId) => {
      syncEmbeddedPanels(appShell.isHubOpen(), tab);
    },
    onStageClick: () => {
      if (!appShell.isHubOpen()) {
        runtime.focus();
      }
    },
  });

  trainerPanel = new TrainerPanel({
    onCommand: handleTrainerCommand,
    onUnlockAll: handleUnlockAll,
  });

  profilesPanel = new ProfilesPanel({
    profileManager,
    getActiveGame: () => activeGame,
    rs1SwfPath: RS1_SWF_PATHNAME,
    rs2SwfPath: RS2_SWF_PATHNAME,
    onProfileSwitched: async (profile: PlayerProfileRecord) => {
      appShell.setActiveProfileDisplay(profile.name);

      // Restore switched profile keybindings
      releaseAllKeyboardSyntheticKeys();
      if (profile.preferences.keybindsJson !== null) {
        remapper.deserialize(profile.preferences.keybindsJson);
      } else {
        remapper.reset();
      }
      const liveStorage = getSafeLocalStorage();
      if (liveStorage) {
        try {
          remapper.saveToStorage(liveStorage);
        } catch {
          // Ignore storage persistence errors.
        }
      }
      controlsModal.refresh();

      widescreenEnabled = resolveProfileWidescreen(profile);
      appShell.setWidescreenDisplay(widescreenEnabled);

      const targetGame: GameId = profile.preferences.lastGame === 'rs1' ? 'rs1' : 'rs2';
      if (targetGame !== activeGame) {
        await switchActiveGame(targetGame, false);
      } else {
        await reloadGame(`Loading ${getGameTitle(activeGame)} for ${profile.name}...`);
      }

      refreshSaveSummary();
    },
    onGameReloadRequired: async () => {
      await reloadGame(`Reloading ${getGameTitle(activeGame)} with updated save data...`);
    },
    onSaveUpdated: () => {
      refreshSaveSummary();
    },
    onToast: handleToast,
  });

  controlsModal = new ControlsModal({
    remapper,
    onBindingsChanged: () => {
      releaseAllKeyboardSyntheticKeys();
      const serialized = remapper.serialize();
      const liveStorage = getSafeLocalStorage();
      if (liveStorage) {
        try {
          remapper.saveToStorage(liveStorage);
        } catch {
          appShell.showToast('Could not persist keybindings to localStorage.', 'warning');
        }
      }
      try {
        profileManager.updateActivePreferences({ keybindsJson: serialized });
      } catch {
        // Ignore profile preference write errors.
      }
    },
    onToast: handleToast,
  });

  codexDrawer = new CodexDrawer({
    onClose: () => {
      appShell.setHubOpen(false);
    },
    onAudioPlaybackChange: (playing: boolean) => {
      if (playing) {
        if (!runtime.isMuted()) {
          runtime.toggleMute();
          mutedForJukebox = true;
          appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
          appShell.showToast('Game audio muted while previewing OST', 'info');
        }
      } else if (mutedForJukebox) {
        if (runtime.isMuted()) {
          runtime.toggleMute();
          appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
        }
        mutedForJukebox = false;
      }
    },
  });

  touchOverlay = new TouchOverlay({
    onActionChange: (action: GameAction, pressed: boolean) => {
      if (pressed && (appShell.isHubOpen() || controlsModal.isOpen())) {
        return;
      }
      const target = getTargetKeyForGame(activeGame, action);
      runtime.dispatchSyntheticKey(
        pressed ? 'keydown' : 'keyup',
        target.flashKeyCode,
        target.flashCode,
        target.flashKey,
      );
    },
  });

  appShell.attachTouchOverlay(touchOverlay.getElement());
  appShell.attachTrainerPanel(trainerPanel.getElement());
  appShell.attachProfilesPanel(profilesPanel.getElement());
  appShell.attachControlsPanel(controlsModal.getEmbeddedElement());
  appShell.attachCodexPanel(codexDrawer.getElement());

  runtime = new RogueSoulRuntime(appShell.getMountElement(), SWF_URLS[activeGame], {
    onReady: () => {
      appShell.setLoading(false);
      appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
      appShell.setQualityDisplay(runtime.getQuality());
      refreshSaveSummary();
      profilesPanel.refresh();
      startTrainerBridgeHandshake();
      if (!appShell.isHubOpen()) {
        runtime.focus();
      }
    },
    onError: (error: Error) => {
      cancelTrainerPolling();
      appShell.setError(error.message);
      appShell.showToast(`Failed to start ${getGameTitle(activeGame)} runtime.`, 'error');
    },
    onVolumeChange: (volume: number, muted: boolean) => {
      appShell.setVolumeDisplay(volume, muted);
    },
  });

  // Initial UI display state
  appShell.setActiveGameDisplay(activeGame);
  appShell.setActiveProfileDisplay(initialProfile.name);
  appShell.setWidescreenDisplay(widescreenEnabled);
  appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
  appShell.setQualityDisplay(runtime.getQuality());
  applyTrainerState(trainerState);

  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  setTouchOverlayVisible(isCoarsePointer);

  // Global keyboard interception (capture phase)
  const handleGlobalKeyEvent = (event: KeyboardEvent): void => {
    if (isSyntheticKeyEvent(event)) {
      return;
    }

    // Let ControlsModal capture key-rebind presses uninterrupted
    if (controlsModal.isListening()) {
      return;
    }

    const isKeyDown = event.type === 'keydown';

    // F2 toggles the unified Command Hub (without Ctrl/Alt/Meta)
    if (event.code === 'F2' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (isKeyDown && !event.repeat) {
        appShell.setHubOpen(!appShell.isHubOpen());
      }
      return;
    }

    // Escape closes the unified Command Hub when open and not listening for keybinds
    if (isKeyDown && (event.code === 'Escape' || event.key === 'Escape') && appShell.isHubOpen()) {
      const target = event.target;
      if (
        target instanceof HTMLInputElement &&
        target.dataset.testid === 'codex-search' &&
        target.value.length > 0
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) {
        appShell.setHubOpen(false);
        runtime.focus();
      }
      return;
    }

    const isBlockedByUi =
      appShell.isHubOpen() ||
      controlsModal.isOpen() ||
      isEditableElement(event.target) ||
      isEditableElement(document.activeElement);

    // Always release any previously held synthetic key even if focus moved or Hub opened
    if (!isKeyDown) {
      const heldTarget = activeSyntheticKeyboard.get(event.code);
      if (heldTarget) {
        activeSyntheticKeyboard.delete(event.code);
        runtime.dispatchSyntheticKey(
          'keyup',
          heldTarget.flashKeyCode,
          heldTarget.flashCode,
          heldTarget.flashKey,
        );
        if (!isBlockedByUi) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
    }

    if (isBlockedByUi) {
      return;
    }

    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    // M shortcut toggles web runtime audio mute when Hub is closed & not remapped
    if (isKeyDown && event.code === 'KeyM' && !remapper.resolveTargetKey(event.code)) {
      event.preventDefault();
      if (!event.repeat) {
        mutedForJukebox = false;
        const muted = runtime.toggleMute();
        const volumePct = Math.round(runtime.getVolume() * 100);
        appShell.showToast(muted ? 'Audio muted' : `Audio unmuted (${volumePct}%)`, 'info');
      }
      return;
    }

    // Prevent browser scrolling on Arrow keys, Space, PageUp/Down, Home/End
    if (remapper.shouldPreventBrowserDefault(event.code)) {
      event.preventDefault();
    }

    const remapped = remapper.resolveTargetKey(event.code);
    if (remapped) {
      const gameTarget = getTargetKeyForGame(activeGame, remapped.action);
      if (gameTarget.flashCode !== event.code) {
        event.preventDefault();
        event.stopImmediatePropagation();

        const targetPayload: RemappedKeyTarget = {
          action: remapped.action,
          flashKeyCode: gameTarget.flashKeyCode,
          flashCode: gameTarget.flashCode,
          flashKey: gameTarget.flashKey,
          isRemapped: true,
        };

        if (isKeyDown) {
          activeSyntheticKeyboard.set(event.code, targetPayload);
        }

        runtime.dispatchSyntheticKey(
          isKeyDown ? 'keydown' : 'keyup',
          targetPayload.flashKeyCode,
          targetPayload.flashCode,
          targetPayload.flashKey,
        );
      }
    }
  };

  window.addEventListener('keydown', handleGlobalKeyEvent, { capture: true });
  window.addEventListener('keyup', handleGlobalKeyEvent, { capture: true });

  // HTML5 Gamepad bridge (dual-game keycode adapted)
  const syncGamepadConnection = (pad: Gamepad | null, notifyToast: boolean): void => {
    const nextId = pad ? pad.id : null;
    if (nextId === connectedGamepadId) {
      return;
    }

    const wasConnected = connectedGamepadId !== null;
    connectedGamepadId = nextId;

    const isConnected = pad !== null;
    appShell.setGamepadConnected(isConnected);
    controlsModal.setGamepadStatus(isConnected, pad?.id);

    if (!isConnected) {
      releaseAllGamepadActions();
    }

    if (notifyToast) {
      if (isConnected) {
        appShell.showToast(`Gamepad connected: ${pad.id}`, 'success');
      } else if (wasConnected) {
        appShell.showToast('Gamepad disconnected', 'warning');
      }
    }
  };

  const pollGamepadFrame = (): void => {
    const pad = getFirstConnectedGamepad();
    syncGamepadConnection(pad, true);

    if (pad !== null) {
      if (appShell.isHubOpen() || controlsModal.isOpen() || !runtime.isMounted()) {
        releaseAllGamepadActions();
      } else {
        const snapshot: GamepadSnapshot = {
          buttons: pad.buttons.map((button) => button.pressed || button.value > 0.5),
          axes: pad.axes,
        };
        const delta = pollGamepadDelta(gamepadState, snapshot);
        gamepadState = delta.next;

        for (const action of delta.pressed) {
          const target = getTargetKeyForGame(activeGame, action);
          runtime.dispatchSyntheticKey(
            'keydown',
            target.flashKeyCode,
            target.flashCode,
            target.flashKey,
          );
        }

        for (const action of delta.released) {
          const target = getTargetKeyForGame(activeGame, action);
          runtime.dispatchSyntheticKey(
            'keyup',
            target.flashKeyCode,
            target.flashCode,
            target.flashKey,
          );
        }
      }
    }

    gamepadRafId = window.requestAnimationFrame(pollGamepadFrame);
  };

  const handleGamepadConnected = (event: GamepadEvent): void => {
    syncGamepadConnection(event.gamepad, true);
  };

  const handleGamepadDisconnected = (): void => {
    syncGamepadConnection(getFirstConnectedGamepad(), true);
  };

  window.addEventListener('gamepadconnected', handleGamepadConnected);
  window.addEventListener('gamepaddisconnected', handleGamepadDisconnected);

  // Debounced window resize refreshes live trainer viewport dimensions
  const handleWindowResize = (): void => {
    if (resizeTimerId !== null) {
      window.clearTimeout(resizeTimerId);
    }
    resizeTimerId = window.setTimeout(() => {
      resizeTimerId = null;
      if (runtime.isMounted()) {
        refreshTrainerState();
      }
    }, RESIZE_DEBOUNCE_MS);
  };

  // Sync save progress & prevent stuck synthetic inputs on window blur / cross-tab storage
  const handleWindowBlur = (): void => {
    releaseAllSyntheticInputs();
    refreshSaveSummary();
  };

  const handleStorageEvent = (): void => {
    const latestProfile = profileManager.getActiveProfile();
    appShell.setActiveProfileDisplay(latestProfile.name);
    profilesPanel.refresh();
    refreshSaveSummary();
  };

  const handleBeforeUnload = (): void => {
    cancelTrainerPolling();
    stopCodexSaveHeartbeat();
    if (resizeTimerId !== null) {
      window.clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }
    if (gamepadRafId !== null) {
      window.cancelAnimationFrame(gamepadRafId);
      gamepadRafId = null;
    }
    window.removeEventListener('keydown', handleGlobalKeyEvent, { capture: true });
    window.removeEventListener('keyup', handleGlobalKeyEvent, { capture: true });
    window.removeEventListener('gamepadconnected', handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', handleGamepadDisconnected);
    window.removeEventListener('resize', handleWindowResize);
    window.removeEventListener('blur', handleWindowBlur);
    window.removeEventListener('storage', handleStorageEvent);
    window.removeEventListener('beforeunload', handleBeforeUnload);
  };

  window.addEventListener('resize', handleWindowResize);
  window.addEventListener('blur', handleWindowBlur);
  window.addEventListener('storage', handleStorageEvent);
  window.addEventListener('beforeunload', handleBeforeUnload);

  // Initial sync & runtime boot
  syncGamepadConnection(getFirstConnectedGamepad(), false);
  gamepadRafId = window.requestAnimationFrame(pollGamepadFrame);
  refreshSaveSummary();
  profilesPanel.refresh();

  const purgeLegacySwCaches = async (): Promise<void> => {
    if ('caches' in window) {
      try {
        const names = await window.caches.keys();
        await Promise.all(
          names
            .filter((name) => name !== 'rs2-web-v5')
            .map((name) => window.caches.delete(name)),
        );
      } catch {
        // Ignore cache cleanup errors.
      }
    }
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
        await reg.update();
      } catch {
        // Ignore SW registration failure in restricted environments.
      }
    }
  };

  void purgeLegacySwCaches().finally(() => {
    void mountGame(`Loading ${getGameTitle(activeGame)}...`);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
