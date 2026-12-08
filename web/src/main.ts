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
  getGameSwfUrl,
  getGameThemeColor,
  getGameTitle,
  resolveGameSwfPathname,
} from './core/gameCatalog';
import {
  resolveGlobalHotkey,
  type HotkeyAction,
  type HotkeyContext,
} from './core/hotkeys';
import {
  FLASH_DEFAULT_KEYCODES,
  FLASH_TARGET_KEYS,
  KeyRemapper,
  WEB_KEYBINDS_STORAGE_KEY,
  type GameAction,
  type RemappedKeyTarget,
} from './core/keyRemapper';
import {
  clampGamepadDeadzone,
  PlayerProfileManager,
  type AmbientVfxIntensity,
  type PlayerProfileRecord,
  type VisualFilterPreset,
} from './core/profileManager';
import { inspectRs1Saves, type RogueSoul1SaveSummary } from './core/rs1SaveInspector';
import {
  deriveDefaultStoragePrefix,
  inspectRuffleSaves,
  type RogueSoul2SaveSummary,
} from './core/saveInspector';
import { formatPlayTelemetry } from './core/saveTelemetry';
import type { StorageLike } from './core/slotManager';
import type { GameId } from './core/solCodec';
import { SpeedrunTimer, type SpeedrunExportPayload } from './core/speedrunTimer';
import type { TrainerLoadout } from './core/trainerPresets';
import {
  createDefaultTrainerState,
  parseTrainerStateJson,
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  TRAINER_STANDARD_VIEW_WIDTH,
  TRAINER_WIDESCREEN_VIEW_WIDTH,
  type TrainerState,
} from './core/trainerState';
import { GamepadController } from './runtime/gamepadController';
import {
  isSyntheticKeyEvent,
  RogueSoulRuntime,
  type RuffleQuality,
} from './runtime/rufflePlayer';
import { AmbientVfxLayer } from './ui/ambientVfx';
import {
  AppShell,
  type HubTabId,
  type ToastVariant,
} from './ui/appShell';
import type { CodexDrawer } from './ui/codexDrawer';
import type { ConfirmDialogOptions } from './ui/confirmDialog';
import type { ControlsModal } from './ui/controlsModal';
import { InputOverlay } from './ui/inputOverlay';
import { PerfOverlay } from './ui/perfOverlay';
import type { ProfilesPanel } from './ui/profilesPanel';
import { ShortcutSheet } from './ui/shortcutSheet';
import { SpeedrunOverlay } from './ui/speedrunOverlay';
import { TouchOverlay } from './ui/touchOverlay';
import type { TrainerPanel } from './ui/trainerPanel';
import { UiSfxEngine } from './ui/uiSfx';

const RS1_SWF_PATHNAME = resolveGameSwfPathname('rs1', window.location.href);
const RS2_SWF_PATHNAME = resolveGameSwfPathname('rs2', window.location.href);

const CODEX_SAVE_POLL_INTERVAL_MS = 10_000;
const TRAINER_BACKOFF_SCHEDULE_MS: readonly number[] = [
  250, 250, 500, 500, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
  1000,
];
const RESIZE_DEBOUNCE_MS = 120;

const LEGACY_SW_CACHE_NAMES: ReadonlySet<string> = new Set([
  'rs2-web-v1',
  'rs2-web-v2',
  'rs2-web-v3',
  'rs2-web-v4',
  'rs2-web-v5',
  'rs2-web-v6',
  'rs2-web-v7',
  'rs2-web-v8',
  'rs2-web-v9',
]);

interface TargetKeySpec {
  readonly flashKeyCode: number;
  readonly flashCode: string;
  readonly flashKey: string;
}

const RS1_ACTION_OVERRIDES: Readonly<Partial<Record<GameAction, TargetKeySpec>>> = {
  slide: { flashKeyCode: 70, flashCode: 'KeyF', flashKey: 'f' },
  projectile: { flashKeyCode: 71, flashCode: 'KeyG', flashKey: 'g' },
};

const VISUAL_FILTER_LABELS: Readonly<Record<VisualFilterPreset, string>> = {
  off: 'Original',
  torchlight: 'Torchlight',
  retro: 'Crisp Retro',
  night: 'Night',
};

const AMBIENT_VFX_INTENSITY_LABELS: Readonly<Record<AmbientVfxIntensity, string>> = {
  off: 'Off',
  subtle: 'Subtle',
  vivid: 'Vivid',
};

function syncDocumentThemeColor(game: GameId): void {
  const color = getGameThemeColor(game);
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  if (meta.content !== color) {
    meta.content = color;
  }
}

const EMPTY_STORAGE: StorageLike = {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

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
  let visualFilter: VisualFilterPreset = initialProfile.preferences.visualFilter;
  let ambientVfxIntensity: AmbientVfxIntensity = initialProfile.preferences.ambientVfxIntensity;
  let highContrastEnabled: boolean = initialProfile.preferences.highContrast;
  let inputDisplayEnabled: boolean = initialProfile.preferences.inputDisplay;
  let uiSfxEnabled: boolean = initialProfile.preferences.uiSfx;
  let gamepadDeadzone: number = clampGamepadDeadzone(initialProfile.preferences.gamepadDeadzone);
  let trainerState: TrainerState = createDefaultTrainerState(activeGame, widescreenEnabled);
  const speedrunTimer = new SpeedrunTimer({
    initialGame: activeGame,
    storage,
  });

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
  let gamepadController!: GamepadController;
  let appShell!: AppShell;
  let ambientVfx!: AmbientVfxLayer;
  let inputOverlay!: InputOverlay;
  let perfOverlay!: PerfOverlay;
  let speedrunOverlay!: SpeedrunOverlay;
  let shortcutSheet!: ShortcutSheet;
  let uiSfx!: UiSfxEngine;
  let closeTrophyPreview: (() => void) | null = null;
  let trainerPanel: TrainerPanel | null = null;
  let trainerPanelPromise: Promise<TrainerPanel | null> | null = null;
  let profilesPanel: ProfilesPanel | null = null;
  let profilesPanelPromise: Promise<ProfilesPanel | null> | null = null;
  let controlsModal: ControlsModal | null = null;
  let controlsModalPromise: Promise<ControlsModal | null> | null = null;
  let codexDrawer: CodexDrawer | null = null;
  let codexDrawerPromise: Promise<CodexDrawer | null> | null = null;
  let latestSaveSummary: RogueSoul2SaveSummary | null = null;
  let latestRs1SaveSummary: RogueSoul1SaveSummary | null = null;
  let touchOverlay!: TouchOverlay;

  let codexPollTimerId: number | null = null;
  let trainerPollTimerId: number | null = null;
  let trainerPollToken = 0;
  let loadGeneration = 0;
  let resizeTimerId: number | null = null;
  let mutedForJukebox = false;
  let exportingTrophyCard = false;
  let tornDown = false;

  // Track held synthetic inputs & keycap display states so keys never stick on blur/hub/switch
  const activeSyntheticKeyboard = new Map<string, RemappedKeyTarget>();
  const activeInputDisplayKeys = new Map<string, GameAction>();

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
    activeInputDisplayKeys.clear();
    inputOverlay?.clearSource('keyboard');
  };

  const releaseAllSyntheticInputs = (): void => {
    releaseAllKeyboardSyntheticKeys();
    gamepadController.releaseAllActions();
    touchOverlay.releaseAll();
    inputOverlay?.clearAll();
  };

  const isGamepadTesterActive = (): boolean =>
    controlsModal !== null &&
    appShell.isHubOpen() &&
    appShell.getActiveHubTab() === 'controls' &&
    !appShell.isConfirmOpen() &&
    !shortcutSheet.isOpen() &&
    closeTrophyPreview === null;

  const cancelTrainerPolling = (): void => {
    trainerPollToken += 1;
    if (trainerPollTimerId !== null) {
      window.clearTimeout(trainerPollTimerId);
      trainerPollTimerId = null;
    }
  };

  const applyTrainerState = (next: TrainerState): void => {
    trainerState = next;
    trainerPanel?.updateState(trainerState);
    const cheatsActive = hasActiveCheats(trainerState);
    appShell.setCheatIndicator(cheatsActive);
    appShell.setTrainerPillState({
      visible:
        cheatsActive ||
        Math.abs(next.scrollTempo - TRAINER_DEFAULT_SCROLL_TEMPO) >= 0.025 ||
        next.fps !== TRAINER_DEFAULT_FPS,
      godMode: next.godMode,
      infiniteAmmo: next.infiniteAmmo,
      infiniteStamina: next.infiniteStamina,
      scrollTempo: next.scrollTempo,
      fps: next.fps,
    });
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

  const tryConnectTrainerBridge = (): boolean => {
    if (!runtime.hasTrainerBridge()) {
      return false;
    }

    const raw = runtime.callTrainer('getState');
    if (raw === null) {
      return false;
    }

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
    cancelTrainerPolling();
    return true;
  };

  const startTrainerBridgeHandshake = (): void => {
    cancelTrainerPolling();
    const token = trainerPollToken;
    let attemptIndex = 0;

    const pollOnce = (): void => {
      trainerPollTimerId = null;
      if (tornDown || token !== trainerPollToken) {
        return;
      }

      if (tryConnectTrainerBridge()) {
        return;
      }

      if (attemptIndex < TRAINER_BACKOFF_SCHEDULE_MS.length) {
        const delayMs = TRAINER_BACKOFF_SCHEDULE_MS[attemptIndex];
        attemptIndex += 1;
        trainerPollTimerId = window.setTimeout(pollOnce, delayMs);
      }
    };

    pollOnce();
  };

  const probeTrainerBridgeIfDisconnected = (): void => {
    if (trainerState.connected || !runtime.isMounted()) {
      return;
    }
    if (!tryConnectTrainerBridge() && trainerPollTimerId === null) {
      startTrainerBridgeHandshake();
    }
  };

  const setTouchOverlayVisible = (visible: boolean): void => {
    touchOverlay.setVisible(visible);
    appShell.setTouchButtonActive(visible);
    inputOverlay.setTouchPadActive(visible);
  };

  const refreshPlayTelemetry = (
    rs2Summary?: RogueSoul2SaveSummary,
    rs1Summary?: RogueSoul1SaveSummary,
  ): void => {
    const liveStorage = getSafeLocalStorage() ?? EMPTY_STORAGE;
    const profile = profileManager.getActiveProfile();

    if (activeGame === 'rs1') {
      const rs1 =
        rs1Summary ??
        inspectRs1Saves(liveStorage, {
          swfPathMatch: RS1_SWF_PATHNAME,
          fallbackPrefix: rs1Prefix,
        });
      latestRs1SaveSummary = rs1;
      appShell.setPlayTelemetry(
        formatPlayTelemetry({
          profileName: profile.name,
          avatar: profile.avatar,
          game: 'rs1',
          rs1Summary: rs1,
        }),
      );
      return;
    }

    const rs2 =
      rs2Summary ??
      inspectRuffleSaves(liveStorage, {
        swfPathMatch: RS2_SWF_PATHNAME,
        fallbackPrefix: rs2Prefix,
      });
    latestSaveSummary = rs2;
    appShell.setPlayTelemetry(
      formatPlayTelemetry({
        profileName: profile.name,
        avatar: profile.avatar,
        game: 'rs2',
        rs2Summary: rs2,
      }),
    );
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
    const rs1Summary = inspectRs1Saves(liveStorage, {
      swfPathMatch: RS1_SWF_PATHNAME,
      fallbackPrefix: rs1Prefix,
    });
    latestSaveSummary = summary;
    latestRs1SaveSummary = rs1Summary;
    codexDrawer?.updateSaveSummary(summary);
    codexDrawer?.updateRs1SaveSummary(rs1Summary);
    refreshPlayTelemetry(summary, rs1Summary);
    return summary;
  };

  const confirmWithFocusRecovery = async (opts: ConfirmDialogOptions): Promise<boolean> => {
    const confirmed = await appShell.confirm(opts);
    if (!tornDown && !appShell.isHubOpen()) {
      runtime.focus();
      gamepadController.startPolling();
    }
    return confirmed;
  };

  const createLazyLoadingPlaceholder = (message: string, testId: string): HTMLElement => {
    const box = document.createElement('div');
    box.className = 'codex-lazy-loading';
    box.dataset.testid = testId;

    const spinner = document.createElement('div');
    spinner.className = 'codex-lazy-spinner';
    spinner.setAttribute('aria-hidden', 'true');

    const label = document.createElement('p');
    label.textContent = message;

    box.append(spinner, label);
    return box;
  };

  const createLazyErrorPlaceholder = (message: string, onRetry: () => void): HTMLElement => {
    const box = document.createElement('div');
    box.className = 'codex-lazy-loading is-error';
    box.dataset.testid = 'lazy-panel-error';

    const label = document.createElement('p');
    label.textContent = message;

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-sm btn-primary';
    retryBtn.dataset.testid = 'lazy-panel-retry';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', onRetry);

    box.append(label, retryBtn);
    return box;
  };

  const ensureTrainerPanelLoaded = (): Promise<TrainerPanel | null> => {
    if (trainerPanel !== null) {
      return Promise.resolve(trainerPanel);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (trainerPanelPromise !== null) {
      return trainerPanelPromise;
    }

    appShell.attachTrainerPanel(
      createLazyLoadingPlaceholder('Loading Live AS3 Trainer...', 'trainer-lazy-loading'),
    );

    trainerPanelPromise = Promise.all([
      import('./ui/trainerPanel'),
      import('./core/trainerPresets'),
    ])
      .then(([{ TrainerPanel: TrainerPanelCtor }, { TrainerLoadoutStore: TrainerLoadoutStoreCtor }]) => {
        if (tornDown) {
          return null;
        }
        const loadoutStore = new TrainerLoadoutStoreCtor(storage);

        const panel = new TrainerPanelCtor({
          onCommand: handleTrainerCommand,
          onUnlockAll: handleUnlockAll,
          requestConfirm: confirmWithFocusRecovery,
          loadoutStore,
          onApplyLoadout: handleApplyTrainerLoadout,
          onLoadoutSaved: (loadout) => {
            appShell.showToast(`Saved trainer loadout: ${loadout.name}`, 'success');
          },
          onLoadoutDeleted: (loadout) => {
            appShell.showToast(`Removed trainer loadout: ${loadout.name}`, 'info');
          },
        });

        trainerPanel = panel;
        appShell.attachTrainerPanel(panel.getElement());
        panel.updateState(trainerState);
        return panel;
      })
      .catch(() => {
        trainerPanelPromise = null;
        if (!tornDown) {
          appShell.attachTrainerPanel(
            createLazyErrorPlaceholder(
              'Failed to load Live AS3 Trainer panel.',
              () => {
                void ensureTrainerPanelLoaded();
              },
            ),
          );
          appShell.showToast('Failed to load Live AS3 Trainer panel.', 'error');
        }
        return null;
      });

    return trainerPanelPromise;
  };

  const ensureProfilesPanelLoaded = (): Promise<ProfilesPanel | null> => {
    if (profilesPanel !== null) {
      return Promise.resolve(profilesPanel);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (profilesPanelPromise !== null) {
      return profilesPanelPromise;
    }

    appShell.attachProfilesPanel(
      createLazyLoadingPlaceholder('Loading Profiles & Save Sandbox...', 'profiles-lazy-loading'),
    );

    profilesPanelPromise = import('./ui/profilesPanel')
      .then(({ ProfilesPanel: ProfilesPanelCtor }) => {
        if (tornDown) {
          return null;
        }
        const panel = new ProfilesPanelCtor({
          profileManager,
          getActiveGame: () => activeGame,
          rs1SwfPath: RS1_SWF_PATHNAME,
          rs2SwfPath: RS2_SWF_PATHNAME,
          onRenameProfile: (profileId: string, newName: string) => {
            if (profileId === profileManager.getActiveProfileId()) {
              appShell.setActiveProfileDisplay(newName);
              refreshPlayTelemetry();
            }
          },
          requestConfirm: confirmWithFocusRecovery,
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
            controlsModal?.refresh();
            const switchedBindings = remapper.getAllBindings();
            inputOverlay.setBindings(switchedBindings);
            shortcutSheet.setBindings(switchedBindings);

            widescreenEnabled = resolveProfileWidescreen(profile);
            appShell.setWidescreenDisplay(widescreenEnabled);

            visualFilter = profile.preferences.visualFilter;
            ambientVfxIntensity = profile.preferences.ambientVfxIntensity;
            highContrastEnabled = profile.preferences.highContrast;
            inputDisplayEnabled = profile.preferences.inputDisplay;
            uiSfxEnabled = profile.preferences.uiSfx;
            gamepadDeadzone = clampGamepadDeadzone(profile.preferences.gamepadDeadzone);
            appShell.setVisualFilter(visualFilter);
            appShell.setAmbientVfxIntensityDisplay(ambientVfxIntensity);
            appShell.setHighContrast(highContrastEnabled);
            appShell.setUiSfxDisplay(uiSfxEnabled);
            uiSfx.setEnabled(uiSfxEnabled);
            inputOverlay.setVisible(inputDisplayEnabled);
            appShell.setInputHudButtonActive(inputDisplayEnabled);
            ambientVfx.setIntensity(ambientVfxIntensity);
            controlsModal?.setDeadzone(gamepadDeadzone);

            const targetGame: GameId = profile.preferences.lastGame === 'rs1' ? 'rs1' : 'rs2';
            if (targetGame !== activeGame) {
              await switchActiveGame(targetGame, false);
            } else {
              syncActiveGameTheme(activeGame);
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
          onExportTrophyCard: () => {
            void handleExportTrophyCard();
          },
          onToast: handleToast,
        });

        profilesPanel = panel;
        appShell.attachProfilesPanel(panel.getElement());
        panel.refresh();
        return panel;
      })
      .catch(() => {
        profilesPanelPromise = null;
        if (!tornDown) {
          appShell.attachProfilesPanel(
            createLazyErrorPlaceholder(
              'Failed to load Profiles & Save Sandbox panel.',
              () => {
                void ensureProfilesPanelLoaded();
              },
            ),
          );
          appShell.showToast('Failed to load Profiles panel.', 'error');
        }
        return null;
      });

    return profilesPanelPromise;
  };

  const ensureControlsModalLoaded = (): Promise<ControlsModal | null> => {
    if (controlsModal !== null) {
      return Promise.resolve(controlsModal);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (controlsModalPromise !== null) {
      return controlsModalPromise;
    }

    appShell.attachControlsPanel(
      createLazyLoadingPlaceholder('Loading Controls & Gamepad Tester...', 'controls-lazy-loading'),
    );

    controlsModalPromise = import('./ui/controlsModal')
      .then(({ ControlsModal: ControlsModalCtor }) => {
        if (tornDown) {
          return null;
        }
        const modal = new ControlsModalCtor({
          remapper,
          onBindingsChanged: () => {
            releaseAllKeyboardSyntheticKeys();
            const updatedBindings = remapper.getAllBindings();
            inputOverlay.setBindings(updatedBindings);
            shortcutSheet.setBindings(updatedBindings);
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
          onDeadzoneChange: (deadzone: number) => {
            gamepadDeadzone = clampGamepadDeadzone(deadzone);
            try {
              profileManager.updateActivePreferences({ gamepadDeadzone });
            } catch {
              // Ignore storage persistence errors.
            }
          },
          onToast: handleToast,
        });

        controlsModal = modal;
        appShell.attachControlsPanel(modal.getEmbeddedElement());
        modal.setDeadzone(gamepadDeadzone);
        const padId = gamepadController.getConnectedGamepadId();
        modal.setGamepadStatus(padId !== null, padId ?? undefined);
        modal.setEmbeddedActive(appShell.isHubOpen() && appShell.getActiveHubTab() === 'controls');
        if (isGamepadTesterActive()) {
          gamepadController.startPolling();
        }
        return modal;
      })
      .catch(() => {
        controlsModalPromise = null;
        if (!tornDown) {
          appShell.attachControlsPanel(
            createLazyErrorPlaceholder(
              'Failed to load Controls & Gamepad panel.',
              () => {
                void ensureControlsModalLoaded();
              },
            ),
          );
          appShell.showToast('Failed to load Controls panel.', 'error');
        }
        return null;
      });

    return controlsModalPromise;
  };

  const ensureCodexDrawerLoaded = (): Promise<CodexDrawer | null> => {
    if (codexDrawer !== null) {
      return Promise.resolve(codexDrawer);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (codexDrawerPromise !== null) {
      return codexDrawerPromise;
    }

    appShell.attachCodexPanel(
      createLazyLoadingPlaceholder('Loading Codex & OST Jukebox...', 'codex-lazy-loading'),
    );

    codexDrawerPromise = import('./ui/codexDrawer')
      .then(({ CodexDrawer: CodexDrawerCtor }) => {
        if (tornDown) {
          return null;
        }
        const drawer = new CodexDrawerCtor({
          onClose: () => {
            appShell.setHubOpen(false);
          },
          onAudioPlaybackChange: (playing: boolean) => {
            if (playing) {
              if (!runtime.isMuted()) {
                runtime.toggleMute(false);
                mutedForJukebox = true;
                appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
                appShell.showToast('Game audio muted while previewing OST', 'info');
              }
            } else if (mutedForJukebox) {
              if (runtime.isMuted()) {
                runtime.toggleMute(false);
                appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
              }
              mutedForJukebox = false;
            }
          },
        });

        codexDrawer = drawer;
        appShell.attachCodexPanel(drawer.getElement());
        if (latestSaveSummary !== null) {
          drawer.updateSaveSummary(latestSaveSummary);
        }
        if (latestRs1SaveSummary !== null) {
          drawer.updateRs1SaveSummary(latestRs1SaveSummary);
        }
        drawer.setGameMode(activeGame);
        drawer.setOpen(appShell.isHubOpen() && appShell.getActiveHubTab() === 'codex');
        return drawer;
      })
      .catch(() => {
        codexDrawerPromise = null;
        if (!tornDown) {
          appShell.attachCodexPanel(
            createLazyErrorPlaceholder(
              'Failed to load Codex & OST panel.',
              () => {
                void ensureCodexDrawerLoaded();
              },
            ),
          );
          appShell.showToast('Failed to load Codex & OST panel.', 'error');
        }
        return null;
      });

    return codexDrawerPromise;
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
    controlsModal?.setEmbeddedActive(hubOpen && tab === 'controls');

    if (hubOpen) {
      releaseAllSyntheticInputs();
      if (tab === 'controls' && controlsModal === null) {
        void ensureControlsModalLoaded();
      }
      if (isGamepadTesterActive()) {
        gamepadController.startPolling();
      } else {
        gamepadController.stopPolling();
        controlsModal?.updateGamepadTelemetry(null);
      }

      if (tab === 'play') {
        refreshPlayTelemetry();
      }
      if (tab === 'trainer') {
        probeTrainerBridgeIfDisconnected();
        if (trainerPanel === null) {
          void ensureTrainerPanelLoaded();
        }
      }
      refreshTrainerState();

      if (tab === 'profiles') {
        if (profilesPanel !== null) {
          profilesPanel.refresh();
        } else {
          void ensureProfilesPanelLoaded();
        }
      }

      if (tab === 'codex') {
        if (codexDrawer !== null) {
          codexDrawer.setOpen(true);
        } else {
          void ensureCodexDrawerLoaded();
        }
        refreshSaveSummary();
        startCodexSaveHeartbeat();
      } else {
        codexDrawer?.setOpen(false);
        stopCodexSaveHeartbeat();
      }
    } else {
      codexDrawer?.setOpen(false);
      controlsModal?.updateGamepadTelemetry(null);
      stopCodexSaveHeartbeat();
      gamepadController.startPolling();
      runtime.focus();
    }
  };

  const mountGame = async (statusMessage: string): Promise<void> => {
    const generation = ++loadGeneration;
    releaseAllSyntheticInputs();
    cancelTrainerPolling();
    appShell.setLoading(true, statusMessage);
    try {
      await runtime.mount();
      if (generation !== loadGeneration) {
        return;
      }
    } catch {
      if (generation !== loadGeneration) {
        return;
      }
      // Error UI and toast notification are handled by runtime.onError.
    }
  };

  const reloadGame = async (statusMessage: string): Promise<void> => {
    const generation = ++loadGeneration;
    releaseAllSyntheticInputs();
    cancelTrainerPolling();
    applyTrainerState(createDefaultTrainerState(activeGame, widescreenEnabled));
    appShell.setLoading(true, statusMessage);
    try {
      await runtime.reload();
      if (generation !== loadGeneration) {
        return;
      }
    } catch {
      if (generation !== loadGeneration) {
        return;
      }
      // Error UI and toast notification are handled by runtime.onError.
    }
  };

  const syncActiveGameTheme = (game: GameId): void => {
    appShell.setActiveGameDisplay(game);
    ambientVfx.setTheme(game);
    syncDocumentThemeColor(game);
  };

  const switchActiveGame = async (targetGame: GameId, notifyToast = true): Promise<void> => {
    if (targetGame === activeGame && runtime.isMounted()) {
      return;
    }

    const generation = ++loadGeneration;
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

    syncActiveGameTheme(targetGame);
    speedrunOverlay.setGame(targetGame);
    codexDrawer?.setGameMode(targetGame);
    applyTrainerState(createDefaultTrainerState(targetGame, widescreenEnabled));
    profilesPanel?.refresh();
    refreshPlayTelemetry();

    const title = getGameTitle(targetGame);
    try {
      await appShell.playTransitionCurtain(title, async () => {
        if (generation !== loadGeneration) {
          return;
        }
        appShell.setLoading(false);
        await runtime.switchSwf(getGameSwfUrl(targetGame));
      });
      if (generation !== loadGeneration) {
        return;
      }
      if (notifyToast) {
        appShell.showToast(`Switched to ${title}`, 'info');
      }
    } catch {
      if (generation !== loadGeneration) {
        return;
      }
      // Error UI and toast notification are handled by runtime.onError.
    }
  };

  const handleApplyTrainerLoadout = (loadout: TrainerLoadout): void => {
    probeTrainerBridgeIfDisconnected();
    const { settings } = loadout;
    const commands: ReadonlyArray<readonly [string, boolean | number]> = [
      ['setGodMode', settings.godMode],
      ['setInfiniteAmmo', settings.infiniteAmmo],
      ['setInfiniteStamina', settings.infiniteStamina],
      ['setScrollTempo', settings.scrollTempo],
      ['setFps', settings.fps],
    ];

    let lastRaw: string | null = null;
    for (const [action, arg] of commands) {
      const raw = runtime.callTrainer(action, arg);
      if (raw === null) {
        if (lastRaw === null) {
          trainerPanel?.updateState(trainerState);
          appShell.showToast(
            `Trainer bridge is not connected yet for ${getGameTitle(activeGame)}.`,
            'warning',
          );
          return;
        }
        break;
      }
      lastRaw = raw;
    }

    const parsed = parseTrainerStateJson(lastRaw, {
      ...trainerState,
      game: activeGame,
      godMode: settings.godMode,
      infiniteAmmo: settings.infiniteAmmo,
      infiniteStamina: settings.infiniteStamina,
      scrollTempo: settings.scrollTempo,
      fps: settings.fps,
      connected: true,
    });
    applyTrainerState(parsed);
    appShell.showToast(`Applied trainer loadout: ${loadout.name}`, 'success');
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
      profilesPanel?.refresh();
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
      refreshSaveSummary();
      profilesPanel?.refresh();
      appShell.showToast(
        'Rogue Soul 1: 100% Unlocked (44 Awards + 7 Platinum Medals)',
        'success',
      );
      return;
    }

    let buildPresetSaveBundle: (typeof import('./core/saveBuilder'))['buildPresetSaveBundle'];
    try {
      ({ buildPresetSaveBundle } = await import('./core/saveBuilder'));
    } catch {
      if (!tornDown) {
        appShell.showToast('Failed to load RS2 save builder.', 'error');
      }
      return;
    }
    if (tornDown) {
      return;
    }

    const maxedBundle = buildPresetSaveBundle('maxed100');
    profileManager.applyBundleToActiveProfile('rs2', maxedBundle);
    refreshSaveSummary();
    profilesPanel?.refresh();
    appShell.showToast('Rogue Soul 2: 100% Unlocked — reloading...', 'success');
    await reloadGame('Reloading Rogue Soul 2 (100% Unlocked)...');
    profilesPanel?.refresh();
  };

  const handleToast = (message: string, variant?: ToastVariant): void => {
    appShell.showToast(message, variant);
  };

  const handleCaptureSnapshot = async (): Promise<void> => {
    const blob = await runtime.captureSnapshotPng();
    if (!blob) {
      appShell.showToast('Unable to capture stage snapshot right now.', 'warning');
      return;
    }

    appShell.triggerShutterFlash();
    uiSfx.playShutter();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `rogue-soul-${activeGame}-${stamp}.png`;
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      appShell.showToast(`Saved ${getGameTitle(activeGame)} PNG snapshot`, 'success');
    } finally {
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1_000);
    }
  };

  const handleExportTrophyCard = async (): Promise<void> => {
    if (tornDown || exportingTrophyCard) {
      return;
    }
    exportingTrophyCard = true;
    try {
      const rs2 = refreshSaveSummary();
      const rs1 =
        latestRs1SaveSummary ??
        inspectRs1Saves(getSafeLocalStorage() ?? EMPTY_STORAGE, {
          swfPathMatch: RS1_SWF_PATHNAME,
          fallbackPrefix: rs1Prefix,
        });
      const profile = profileManager.getActiveProfile();

      let rs1SpeedrunPbMs: number | null = null;
      let rs2SpeedrunPbMs: number | null = null;
      try {
        const exported = JSON.parse(speedrunTimer.exportJson()) as SpeedrunExportPayload;
        rs1SpeedrunPbMs = exported.games?.rs1?.personalBestMs ?? null;
        rs2SpeedrunPbMs = exported.games?.rs2?.personalBestMs ?? null;
      } catch {
        // Ignore speedrun serialization failures.
      }

      const { renderTrophyCardPng, openTrophyCardPreviewModal } = await import('./ui/trophyCard');
      if (tornDown) {
        return;
      }

      const blob = await renderTrophyCardPng({
        profileName: profile.name,
        avatar: profile.avatar,
        activeGame,
        rs2CompletionPercent: rs2.overallProgressPercent,
        rs2CompletionPoints: rs2.overallProgressPoints,
        rs2Soulons: rs2.soulons,
        rs2Stars: rs2.starsAvailable + rs2.starsSpent,
        rs2ZonesCompleted: rs2.zonesCompleted,
        rs2ZonesPerfect: rs2.zonesPerfect,
        rs2ArenaMedals: rs2.arenaMedals,
        rs2SkinsOwned: rs2.skinsOwnedCount,
        rs2TotalKills: rs2.totalKills,
        rs2SpeedrunPbMs,
        rs1CompletionPercent: rs1.completionPercent,
        rs1AwardsUnlocked: rs1.awardsUnlocked,
        rs1MedalsTotal: rs1.medalsTotal,
        rs1BestScore: rs1.bestScore,
        rs1BestDistance: rs1.bestDistance,
        rs1SpeedrunPbMs,
      });

      if (!blob) {
        appShell.showToast('Unable to render Trophy Card PNG in this browser.', 'warning');
        return;
      }

      releaseAllSyntheticInputs();
      gamepadController.stopPolling();
      closeTrophyPreview?.();
      uiSfx.playSave();
      closeTrophyPreview = openTrophyCardPreviewModal(blob, profile.name, handleToast, () => {
        closeTrophyPreview = null;
        if (!tornDown && !appShell.isHubOpen() && !appShell.isConfirmOpen() && !shortcutSheet.isOpen()) {
          runtime.focus();
          gamepadController.startPolling();
        }
      });
    } catch {
      if (!tornDown) {
        appShell.showToast('Failed to export Trophy Card PNG.', 'error');
      }
    } finally {
      exportingTrophyCard = false;
    }
  };

  const toggleShortcutSheet = (): void => {
    if (shortcutSheet.isOpen()) {
      uiSfx.playToggle(false);
      shortcutSheet.close();
    } else {
      closeTrophyPreview?.();
      releaseAllSyntheticInputs();
      gamepadController.stopPolling();
      uiSfx.playToggle(true);
      shortcutSheet.open();
    }
  };

  appShell = new AppShell(appRoot, {
    onSwitchGame: (game: GameId) => {
      uiSfx.playTab();
      void switchActiveGame(game, true);
    },
    onWidescreenChange: (enabled: boolean) => {
      uiSfx.playToggle(enabled);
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
          viewWidth: enabled ? TRAINER_WIDESCREEN_VIEW_WIDTH : TRAINER_STANDARD_VIEW_WIDTH,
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
      uiSfx.playClick();
      const reloaded = runtime.setQuality(quality, false);
      appShell.setQualityDisplay(quality);
      if (!reloaded) {
        appShell.showToast(
          `Quality set to ${quality.toUpperCase()} — click Reload Game to apply.`,
          'info',
        );
      }
    },
    onVisualFilterChange: (preset: VisualFilterPreset) => {
      uiSfx.playClick();
      visualFilter = preset;
      try {
        profileManager.updateActivePreferences({ visualFilter: preset });
      } catch {
        // Ignore storage persistence errors.
      }
      appShell.setVisualFilter(preset);
      appShell.showToast(`Visual filter: ${VISUAL_FILTER_LABELS[preset]}`, 'info');
    },
    onAmbientVfxIntensityChange: (intensity: AmbientVfxIntensity) => {
      uiSfx.playClick();
      ambientVfxIntensity = intensity;
      try {
        profileManager.updateActivePreferences({ ambientVfxIntensity: intensity });
      } catch {
        // Ignore storage persistence errors.
      }
      ambientVfx.setIntensity(intensity);
      appShell.setAmbientVfxIntensityDisplay(intensity);
      appShell.showToast(
        `Ambient embers: ${AMBIENT_VFX_INTENSITY_LABELS[intensity]}`,
        'info',
      );
    },
    onHighContrastChange: (enabled: boolean) => {
      uiSfx.playToggle(enabled);
      highContrastEnabled = enabled;
      try {
        profileManager.updateActivePreferences({ highContrast: enabled });
      } catch {
        // Ignore storage persistence errors.
      }
      appShell.setHighContrast(enabled);
      appShell.showToast(
        enabled ? 'High Contrast UI enabled' : 'High Contrast UI disabled',
        'info',
      );
    },
    onUiSfxChange: (enabled: boolean) => {
      uiSfxEnabled = enabled;
      uiSfx.setEnabled(enabled);
      try {
        profileManager.updateActivePreferences({ uiSfx: enabled });
      } catch {
        // Ignore storage persistence errors.
      }
      appShell.setUiSfxDisplay(enabled);
      if (enabled) {
        uiSfx.playToggle(true);
      }
      appShell.showToast(enabled ? 'UI Micro-SFX enabled' : 'UI Micro-SFX muted', 'info');
    },
    onToggleShortcutSheet: () => {
      toggleShortcutSheet();
    },
    onToggleFullscreen: () => {
      uiSfx.playClick();
      void runtime.toggleFullscreen(appShell.getFullscreenTarget());
    },
    onToggleTouch: () => {
      const nextVisible = !touchOverlay.isVisible();
      uiSfx.playToggle(nextVisible);
      setTouchOverlayVisible(nextVisible);
      appShell.showToast(
        nextVisible ? 'Touch controls enabled' : 'Touch controls hidden',
        'info',
      );
    },
    onCaptureSnapshot: () => {
      void handleCaptureSnapshot();
    },
    onExportTrophyCard: () => {
      uiSfx.playClick();
      void handleExportTrophyCard();
    },
    onToggleSpeedrun: () => {
      const visible = speedrunOverlay.toggleVisible();
      uiSfx.playToggle(visible);
      appShell.showToast(
        visible ? 'Speedrun timer shown (F9 to start/split)' : 'Speedrun timer hidden',
        'info',
      );
    },
    onToggleInputHud: () => {
      inputDisplayEnabled = !inputOverlay.isVisible();
      uiSfx.playToggle(inputDisplayEnabled);
      inputOverlay.setVisible(inputDisplayEnabled);
      try {
        profileManager.updateActivePreferences({ inputDisplay: inputDisplayEnabled });
      } catch {
        // Ignore storage persistence errors.
      }
      appShell.showToast(
        inputDisplayEnabled ? 'Live Input HUD shown' : 'Live Input HUD hidden',
        'info',
      );
    },
    onTogglePerfHud: () => {
      const visible = perfOverlay.toggleVisible();
      uiSfx.playToggle(visible);
      appShell.showToast(
        visible ? 'FPS / Frame-Time HUD shown (F7)' : 'FPS / Frame-Time HUD hidden',
        'info',
      );
    },
    onReloadGame: () => {
      uiSfx.playClick();
      void reloadGame(`Reloading ${getGameTitle(activeGame)}...`);
    },
    onHubOpenChange: (open: boolean) => {
      uiSfx.playToggle(open);
      syncEmbeddedPanels(open, appShell.getActiveHubTab());
    },
    onHubTabChange: (tab: HubTabId) => {
      uiSfx.playTab();
      syncEmbeddedPanels(appShell.isHubOpen(), tab);
    },
    onStageClick: () => {
      probeTrainerBridgeIfDisconnected();
      if (!appShell.isHubOpen()) {
        runtime.focus();
      }
    },
  });

  touchOverlay = new TouchOverlay({
    onActionChange: (action: GameAction, pressed: boolean) => {
      if (
        pressed &&
        (appShell.isHubOpen() ||
          appShell.isConfirmOpen() ||
          shortcutSheet.isOpen() ||
          closeTrophyPreview !== null ||
          controlsModal?.isOpen() === true)
      ) {
        return;
      }
      inputOverlay.setActionActive(action, pressed, 'touch');
      const target = getTargetKeyForGame(activeGame, action);
      runtime.dispatchSyntheticKey(
        pressed ? 'keydown' : 'keyup',
        target.flashKeyCode,
        target.flashCode,
        target.flashKey,
      );
    },
  });

  uiSfx = new UiSfxEngine({
    enabled: uiSfxEnabled,
    muted: false,
  });

  shortcutSheet = new ShortcutSheet({
    bindings: remapper.getAllBindings(),
    onClose: () => {
      if (
        !tornDown &&
        !appShell.isHubOpen() &&
        !appShell.isConfirmOpen() &&
        closeTrophyPreview === null
      ) {
        runtime.focus();
        gamepadController.startPolling();
      }
    },
  });

  ambientVfx = new AmbientVfxLayer({
    intensity: ambientVfxIntensity,
    theme: activeGame,
  });

  inputOverlay = new InputOverlay({
    visible: inputDisplayEnabled,
    touchPadActive: false,
    bindings: remapper.getAllBindings(),
    onVisibilityChange: (visible: boolean) => {
      appShell.setInputHudButtonActive(visible);
    },
  });

  perfOverlay = new PerfOverlay({
    visible: false,
    onVisibilityChange: (visible: boolean) => {
      appShell.setPerfHudButtonActive(visible);
    },
  });

  speedrunOverlay = new SpeedrunOverlay({
    timer: speedrunTimer,
    onVisibilityChange: (visible: boolean) => {
      appShell.setSpeedrunButtonActive(visible);
    },
    onToast: (message: string, variant?: ToastVariant) => {
      if (message.startsWith('New Personal Best!')) {
        uiSfx.playPbFanfare();
      }
      handleToast(message, variant);
    },
    requestConfirm: confirmWithFocusRecovery,
  });

  appShell.attachAmbientVfx(ambientVfx.getElement());
  appShell.attachInputOverlay(inputOverlay.getElement());
  appShell.attachPerfOverlay(perfOverlay.getElement());
  appShell.attachSpeedrunOverlay(speedrunOverlay.getElement());
  appShell.attachTouchOverlay(touchOverlay.getElement());
  appShell.attachShortcutSheet(shortcutSheet.getElement());

  gamepadController = new GamepadController({
    getDeadzone: () => gamepadDeadzone,
    isGameplayInputBlocked: () =>
      appShell.isHubOpen() ||
      appShell.isConfirmOpen() ||
      shortcutSheet.isOpen() ||
      closeTrophyPreview !== null ||
      controlsModal?.isOpen() === true,
    isTesterActive: isGamepadTesterActive,
    isRuntimeReady: () => runtime.isMounted(),
    onActionChange: (action, pressed) => {
      inputOverlay.setActionActive(action, pressed, 'gamepad');
      const target = getTargetKeyForGame(activeGame, action);
      runtime.dispatchSyntheticKey(
        pressed ? 'keydown' : 'keyup',
        target.flashKeyCode,
        target.flashCode,
        target.flashKey,
      );
    },
    onConnectionChange: (connected, padId, notifyToast) => {
      appShell.setGamepadConnected(connected);
      controlsModal?.setGamepadStatus(connected, padId ?? undefined);
      if (notifyToast) {
        if (connected && padId) {
          appShell.showToast(`Gamepad connected: ${padId}`, 'success');
        } else if (!connected) {
          appShell.showToast('Gamepad disconnected', 'warning');
        }
      }
    },
    onTelemetry: (frame) => {
      controlsModal?.updateGamepadTelemetry(frame);
    },
  });

  runtime = new RogueSoulRuntime(appShell.getMountElement(), getGameSwfUrl(activeGame), {
    onReady: () => {
      appShell.setLoading(false);
      appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
      appShell.setQualityDisplay(runtime.getQuality());
      refreshSaveSummary();
      profilesPanel?.refresh();
      startTrainerBridgeHandshake();
      if (!appShell.isHubOpen()) {
        gamepadController.startPolling();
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
      uiSfx.setMuted(muted);
      uiSfx.setVolume(volume);
    },
  });

  // Initial UI display state
  syncActiveGameTheme(activeGame);
  appShell.setActiveProfileDisplay(initialProfile.name);
  appShell.setWidescreenDisplay(widescreenEnabled);
  appShell.setVisualFilter(visualFilter);
  appShell.setAmbientVfxIntensityDisplay(ambientVfxIntensity);
  appShell.setHighContrast(highContrastEnabled);
  appShell.setUiSfxDisplay(uiSfxEnabled);
  uiSfx.setMuted(runtime.isMuted());
  uiSfx.setVolume(runtime.getVolume());
  appShell.setInputHudButtonActive(inputOverlay.isVisible());
  appShell.setPerfHudButtonActive(perfOverlay.isVisible());
  appShell.setSpeedrunButtonActive(speedrunOverlay.isVisible());
  appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
  appShell.setQualityDisplay(runtime.getQuality());
  applyTrainerState(trainerState);

  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  setTouchOverlayVisible(isCoarsePointer);

  const executeGlobalHotkey = (action: HotkeyAction): void => {
    switch (action) {
      case 'toggleShortcutSheet': {
        toggleShortcutSheet();
        break;
      }
      case 'toggleHub': {
        appShell.setHubOpen(!appShell.isHubOpen());
        break;
      }
      case 'toggleMute': {
        mutedForJukebox = false;
        const muted = runtime.toggleMute();
        const volumePct = Math.round(runtime.getVolume() * 100);
        appShell.showToast(muted ? 'Audio muted' : `Audio unmuted (${volumePct}%)`, 'info');
        break;
      }
      case 'toggleFullscreen': {
        void runtime.toggleFullscreen(appShell.getFullscreenTarget());
        break;
      }
      case 'quickSave': {
        refreshSaveSummary();
        try {
          profileManager.createRollingBackup(activeGame, 'Quick-Save');
        } catch {
          // Ignore storage quota errors during optional rolling backup capture.
        }
        profilesPanel?.refresh();
        appShell.triggerQuickSavePulse();
        uiSfx.playSave();
        const activeName = profileManager.getActiveProfile().name;
        appShell.showToast(`Quick-saved ${getGameTitle(activeGame)} to ${activeName}`, 'success');
        break;
      }
      case 'togglePerfOverlay': {
        const visible = perfOverlay.toggleVisible();
        uiSfx.playToggle(visible);
        appShell.showToast(
          visible ? 'FPS / Frame-Time HUD shown (F7)' : 'FPS / Frame-Time HUD hidden',
          'info',
        );
        break;
      }
      case 'toggleGodMode': {
        probeTrainerBridgeIfDisconnected();
        const nextGodMode = !trainerState.godMode;
        const raw = runtime.callTrainer('setGodMode', nextGodMode);
        if (raw === null) {
          appShell.showToast(
            `Trainer bridge is not ready yet for ${getGameTitle(activeGame)}.`,
            'warning',
          );
          return;
        }
        const parsed = parseTrainerStateJson(raw, {
          ...trainerState,
          game: activeGame,
          godMode: nextGodMode,
          connected: true,
        });
        applyTrainerState(parsed);
        appShell.showToast(
          parsed.godMode ? 'God Mode enabled (F8)' : 'God Mode disabled (F8)',
          parsed.godMode ? 'success' : 'info',
        );
        break;
      }
      case 'speedrunSplit': {
        speedrunOverlay.triggerStartOrSplit();
        break;
      }
      case 'speedrunReset': {
        speedrunOverlay.triggerReset();
        break;
      }
      case 'captureSnapshot': {
        void handleCaptureSnapshot();
        break;
      }
      case 'dismissOverlay': {
        if (closeTrophyPreview !== null) {
          closeTrophyPreview();
        } else if (shortcutSheet.isOpen()) {
          shortcutSheet.close();
        } else if (appShell.isConfirmOpen()) {
          appShell.dismissConfirm();
        } else if (appShell.isHubOpen()) {
          appShell.setHubOpen(false);
          runtime.focus();
        }
        break;
      }
    }
  };

  // Global keyboard interception (capture phase)
  const handleGlobalKeyEvent = (event: KeyboardEvent): void => {
    if (isSyntheticKeyEvent(event)) {
      return;
    }

    // Let ControlsModal capture key-rebind presses uninterrupted
    if (controlsModal?.isListening() === true) {
      return;
    }

    const isKeyDown = event.type === 'keydown';
    const target = event.target;
    const isEditable =
      isEditableElement(target) || isEditableElement(document.activeElement);
    const hasActiveSearchText =
      target instanceof HTMLInputElement &&
      target.dataset.testid === 'codex-search' &&
      target.value.length > 0;

    const hotkeyCtx: HotkeyContext = {
      isListeningForKeybind: false,
      isConfirmOpen: appShell.isConfirmOpen(),
      isHubOpen: appShell.isHubOpen(),
      isEditableTarget: isEditable,
      hasActiveSearchText,
      isShortcutSheetOpen: shortcutSheet.isOpen() || closeTrophyPreview !== null,
    };

    // Match hotkeys ignoring repeat so browser defaults (F3 Find, F6 address bar, etc.) stay suppressed
    const previewAction = resolveGlobalHotkey(
      {
        code: event.code,
        key: event.key,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: false,
      },
      hotkeyCtx,
    );

    if (previewAction !== null) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (isKeyDown) {
        const action = resolveGlobalHotkey(event, hotkeyCtx);
        if (action !== null) {
          executeGlobalHotkey(action);
        }
      }
      return;
    }

    const isBlockedByUi =
      appShell.isHubOpen() ||
      appShell.isConfirmOpen() ||
      shortcutSheet.isOpen() ||
      closeTrophyPreview !== null ||
      controlsModal?.isOpen() === true ||
      isEditable;

    // Always release any previously held synthetic key or keycap highlight even if focus moved or Hub opened
    if (!isKeyDown) {
      const displayAction = activeInputDisplayKeys.get(event.code);
      if (displayAction) {
        activeInputDisplayKeys.delete(event.code);
        inputOverlay.setActionActive(displayAction, false, 'keyboard');
      }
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
      if (isKeyDown) {
        activeInputDisplayKeys.set(event.code, remapped.action);
        inputOverlay.setActionActive(remapped.action, true, 'keyboard');
      }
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

  // Sync save progress & prevent stuck synthetic inputs on blur, tab hide, or page exit
  const handleWindowBlur = (): void => {
    releaseAllSyntheticInputs();
    refreshSaveSummary();
  };

  const handleVisibilityChange = (): void => {
    if (document.hidden) {
      releaseAllSyntheticInputs();
      controlsModal?.updateGamepadTelemetry(null);
      gamepadController.stopPolling();
      refreshSaveSummary();
    } else {
      gamepadController.syncConnection(false);
      gamepadController.startPolling();
    }
  };

  const handlePageHide = (): void => {
    releaseAllSyntheticInputs();
    controlsModal?.updateGamepadTelemetry(null);
    gamepadController.stopPolling();
    refreshSaveSummary();
  };

  const handleStorageEvent = (): void => {
    const latestProfile = profileManager.getActiveProfile();
    appShell.setActiveProfileDisplay(latestProfile.name);
    visualFilter = latestProfile.preferences.visualFilter;
    ambientVfxIntensity = latestProfile.preferences.ambientVfxIntensity;
    highContrastEnabled = latestProfile.preferences.highContrast;
    inputDisplayEnabled = latestProfile.preferences.inputDisplay;
    uiSfxEnabled = latestProfile.preferences.uiSfx;
    gamepadDeadzone = clampGamepadDeadzone(latestProfile.preferences.gamepadDeadzone);
    syncActiveGameTheme(activeGame);
    appShell.setVisualFilter(visualFilter);
    appShell.setAmbientVfxIntensityDisplay(ambientVfxIntensity);
    appShell.setHighContrast(highContrastEnabled);
    appShell.setUiSfxDisplay(uiSfxEnabled);
    uiSfx.setEnabled(uiSfxEnabled);
    inputOverlay.setVisible(inputDisplayEnabled);
    appShell.setInputHudButtonActive(inputDisplayEnabled);
    ambientVfx.setIntensity(ambientVfxIntensity);
    controlsModal?.setDeadzone(gamepadDeadzone);
    profilesPanel?.refresh();
    refreshSaveSummary();
  };

  const handleBeforeUnload = (): void => {
    if (tornDown) {
      return;
    }
    tornDown = true;

    releaseAllSyntheticInputs();
    try {
      profileManager.syncLiveToActiveProfile();
    } catch {
      // Ignore storage write failures during teardown.
    }

    cancelTrainerPolling();
    stopCodexSaveHeartbeat();
    gamepadController.destroy();
    if (resizeTimerId !== null) {
      window.clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }

    window.removeEventListener('keydown', handleGlobalKeyEvent, { capture: true });
    window.removeEventListener('keyup', handleGlobalKeyEvent, { capture: true });
    window.removeEventListener('resize', handleWindowResize);
    window.removeEventListener('blur', handleWindowBlur);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('storage', handleStorageEvent);
    window.removeEventListener('beforeunload', handleBeforeUnload);

    runtime.destroy();
    closeTrophyPreview?.();
    closeTrophyPreview = null;
    uiSfx.destroy();
    shortcutSheet.destroy();
    ambientVfx.destroy();
    inputOverlay.destroy();
    perfOverlay.destroy();
    speedrunOverlay.destroy();
    touchOverlay.destroy();
    trainerPanel?.destroy();
    trainerPanel = null;
    profilesPanel?.destroy();
    profilesPanel = null;
    controlsModal?.destroy();
    controlsModal = null;
    codexDrawer?.destroy();
    codexDrawer = null;
    appShell.destroy();
  };

  window.addEventListener('resize', handleWindowResize);
  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('storage', handleStorageEvent);
  window.addEventListener('beforeunload', handleBeforeUnload);

  // Initial sync & non-blocking runtime boot
  gamepadController.syncConnection(false);
  refreshSaveSummary();

  void mountGame(`Loading ${getGameTitle(activeGame)}...`);

  const registerServiceWorkerAndCleanupLegacyCaches = async (): Promise<void> => {
    const tasks: Promise<unknown>[] = [];

    if ('caches' in window) {
      tasks.push(
        window.caches
          .keys()
          .then((names) =>
            Promise.all(
              names
                .filter((name) => LEGACY_SW_CACHE_NAMES.has(name))
                .map((name) => window.caches.delete(name)),
            ),
          )
          .catch(() => undefined),
      );
    }

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      tasks.push(
        navigator.serviceWorker
          .register('./sw.js', { updateViaCache: 'none' })
          .then((reg) => reg.update())
          .catch(() => undefined),
      );
    }

    await Promise.all(tasks);
  };

  void registerServiceWorkerAndCleanupLegacyCaches();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
