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
import type { SpeedrunExportPayload, SpeedrunTimer } from './core/speedrunTimer';
import { GamepadController } from './runtime/gamepadController';
import {
  isSyntheticKeyEvent,
  RogueSoulRuntime,
  type RuffleQuality,
} from './runtime/rufflePlayer';
import { TrainerController } from './runtime/trainerController';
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
import type { ShortcutSheet } from './ui/shortcutSheet';
import type { SpeedrunOverlay } from './ui/speedrunOverlay';
import type { TouchOverlay } from './ui/touchOverlay';
import type { TrainerPanel } from './ui/trainerPanel';
import { UiSfxEngine } from './ui/uiSfx';

const RS1_SWF_PATHNAME = resolveGameSwfPathname('rs1', window.location.href);
const RS2_SWF_PATHNAME = resolveGameSwfPathname('rs2', window.location.href);

const CODEX_SAVE_POLL_INTERVAL_MS = 10_000;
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
  'rs2-web-v10',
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
  let trainerController!: TrainerController;
  let gamepadController!: GamepadController;
  let appShell!: AppShell;
  let ambientVfx!: AmbientVfxLayer;
  let inputOverlay!: InputOverlay;
  let perfOverlay!: PerfOverlay;
  let uiSfx!: UiSfxEngine;
  let closeTrophyPreview: (() => void) | null = null;
  let speedrunTimer: SpeedrunTimer | null = null;
  let speedrunOverlay: SpeedrunOverlay | null = null;
  let speedrunOverlayPromise: Promise<SpeedrunOverlay | null> | null = null;
  let shortcutSheet: ShortcutSheet | null = null;
  let shortcutSheetPromise: Promise<ShortcutSheet | null> | null = null;
  let touchOverlay: TouchOverlay | null = null;
  let touchOverlayPromise: Promise<TouchOverlay | null> | null = null;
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

  let codexPollTimerId: number | null = null;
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
    touchOverlay?.releaseAll();
    inputOverlay?.clearAll();
  };

  const isGamepadTesterActive = (): boolean =>
    controlsModal !== null &&
    appShell.isHubOpen() &&
    appShell.getActiveHubTab() === 'controls' &&
    !appShell.isConfirmOpen() &&
    shortcutSheet?.isOpen() !== true &&
    closeTrophyPreview === null;

  const ensureTouchOverlayLoaded = (): Promise<TouchOverlay | null> => {
    if (touchOverlay !== null) {
      return Promise.resolve(touchOverlay);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (touchOverlayPromise !== null) {
      return touchOverlayPromise;
    }

    touchOverlayPromise = import('./ui/touchOverlay')
      .then(({ TouchOverlay: TouchOverlayCtor }) => {
        if (tornDown) {
          return null;
        }
        const overlay = new TouchOverlayCtor({
          onActionChange: (action: GameAction, pressed: boolean) => {
            if (
              pressed &&
              (appShell.isHubOpen() ||
                appShell.isConfirmOpen() ||
                shortcutSheet?.isOpen() === true ||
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
        touchOverlay = overlay;
        appShell.attachTouchOverlay(overlay.getElement());
        return overlay;
      })
      .catch(() => {
        touchOverlayPromise = null;
        if (!tornDown) {
          appShell.showToast('Failed to load Touch controls overlay.', 'error');
        }
        return null;
      });

    return touchOverlayPromise;
  };

  const setTouchOverlayVisible = (visible: boolean): void => {
    if (!visible) {
      touchOverlay?.setVisible(false);
      appShell.setTouchButtonActive(false);
      inputOverlay.setTouchPadActive(false);
      return;
    }
    if (touchOverlay !== null) {
      touchOverlay.setVisible(true);
      appShell.setTouchButtonActive(true);
      inputOverlay.setTouchPadActive(true);
      return;
    }
    void ensureTouchOverlayLoaded().then((overlay) => {
      if (!overlay || tornDown) {
        return;
      }
      overlay.setVisible(true);
      appShell.setTouchButtonActive(true);
      inputOverlay.setTouchPadActive(true);
    });
  };

  const ensureShortcutSheetLoaded = (): Promise<ShortcutSheet | null> => {
    if (shortcutSheet !== null) {
      return Promise.resolve(shortcutSheet);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (shortcutSheetPromise !== null) {
      return shortcutSheetPromise;
    }

    shortcutSheetPromise = import('./ui/shortcutSheet')
      .then(({ ShortcutSheet: ShortcutSheetCtor }) => {
        if (tornDown) {
          return null;
        }
        const sheet = new ShortcutSheetCtor({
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
        shortcutSheet = sheet;
        appShell.attachShortcutSheet(sheet.getElement());
        return sheet;
      })
      .catch(() => {
        shortcutSheetPromise = null;
        if (!tornDown) {
          appShell.showToast('Failed to load Keyboard Shortcuts sheet.', 'error');
        }
        return null;
      });

    return shortcutSheetPromise;
  };

  const ensureSpeedrunOverlayLoaded = (): Promise<SpeedrunOverlay | null> => {
    if (speedrunOverlay !== null) {
      return Promise.resolve(speedrunOverlay);
    }
    if (tornDown) {
      return Promise.resolve(null);
    }
    if (speedrunOverlayPromise !== null) {
      return speedrunOverlayPromise;
    }

    speedrunOverlayPromise = Promise.all([
      import('./core/speedrunTimer'),
      import('./ui/speedrunOverlay'),
    ])
      .then(([{ SpeedrunTimer: SpeedrunTimerCtor }, { SpeedrunOverlay: SpeedrunOverlayCtor }]) => {
        if (tornDown) {
          return null;
        }
        const timer = new SpeedrunTimerCtor({
          initialGame: activeGame,
          storage,
        });
        speedrunTimer = timer;
        const overlay = new SpeedrunOverlayCtor({
          timer,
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
        speedrunOverlay = overlay;
        appShell.attachSpeedrunOverlay(overlay.getElement());
        return overlay;
      })
      .catch(() => {
        speedrunOverlayPromise = null;
        if (!tornDown) {
          appShell.showToast('Failed to load Speedrun Split Timer HUD.', 'error');
        }
        return null;
      });

    return speedrunOverlayPromise;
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
          onCommand: (action, arg) => {
            trainerController.executeCommand(action, arg);
          },
          onUnlockAll: () => trainerController.unlockAll(),
          requestConfirm: confirmWithFocusRecovery,
          loadoutStore,
          onApplyLoadout: (loadout) => {
            trainerController.applyLoadout(loadout);
          },
          onLoadoutSaved: (loadout) => {
            appShell.showToast(`Saved trainer loadout: ${loadout.name}`, 'success');
          },
          onLoadoutDeleted: (loadout) => {
            appShell.showToast(`Removed trainer loadout: ${loadout.name}`, 'info');
          },
        });

        trainerPanel = panel;
        appShell.attachTrainerPanel(panel.getElement());
        panel.updateState(trainerController.getState());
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

  const applyProfilePreferences = (
    profile: PlayerProfileRecord,
    preferStorageKeybinds: boolean,
  ): void => {
    appShell.setActiveProfileDisplay(profile.name);

    releaseAllKeyboardSyntheticKeys();
    const liveStorage = getSafeLocalStorage();
    const storedKeybinds = preferStorageKeybinds
      ? liveStorage?.getItem(WEB_KEYBINDS_STORAGE_KEY) ?? null
      : null;

    if (storedKeybinds !== null && remapper.deserialize(storedKeybinds)) {
      // Restored explicit keybinds section from collection backup.
    } else if (profile.preferences.keybindsJson !== null) {
      remapper.deserialize(profile.preferences.keybindsJson);
    } else {
      remapper.reset();
    }

    if (liveStorage) {
      try {
        remapper.saveToStorage(liveStorage);
      } catch {
        // Ignore storage persistence errors.
      }
    }

    controlsModal?.refresh();
    const updatedBindings = remapper.getAllBindings();
    inputOverlay.setBindings(updatedBindings);
    shortcutSheet?.setBindings(updatedBindings);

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
            applyProfilePreferences(profile, false);

            const targetGame: GameId = profile.preferences.lastGame === 'rs1' ? 'rs1' : 'rs2';
            if (targetGame !== activeGame) {
              await switchActiveGame(targetGame, false);
            } else {
              syncActiveGameTheme(activeGame);
              await reloadGame(`Loading ${getGameTitle(activeGame)} for ${profile.name}...`);
            }

            refreshSaveSummary();
          },
          onCollectionRestored: async () => {
            const liveStorage = getSafeLocalStorage();
            const restoredProfile = profileManager.getActiveProfile();
            applyProfilePreferences(restoredProfile, true);

            if (speedrunTimer !== null) {
              const rawSpeedrun = liveStorage?.getItem('rs2_web_speedrun_v1') ?? null;
              if (rawSpeedrun !== null) {
                speedrunTimer.importJson(rawSpeedrun);
              } else {
                speedrunTimer.clearPersonalBest('rs1');
                speedrunTimer.clearRunHistory('rs1');
                speedrunTimer.clearPersonalBest('rs2');
                speedrunTimer.clearRunHistory('rs2');
                liveStorage?.removeItem('rs2_web_speedrun_v1');
              }
              speedrunOverlay?.refresh();
            }

            if (trainerPanel !== null) {
              trainerPanel.destroy();
              trainerPanel = null;
              trainerPanelPromise = null;
            }

            if (codexDrawer !== null) {
              if (mutedForJukebox && runtime.isMuted()) {
                runtime.toggleMute(false);
                appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
                mutedForJukebox = false;
              }
              codexDrawer.destroy();
              codexDrawer = null;
              codexDrawerPromise = null;
              appShell.setOstMiniPlayerState(null);
            }

            const targetGame: GameId =
              restoredProfile.preferences.lastGame === 'rs1' ? 'rs1' : 'rs2';
            if (targetGame !== activeGame) {
              await switchActiveGame(targetGame, false);
            } else {
              syncActiveGameTheme(activeGame);
              await reloadGame(
                `Reloading ${getGameTitle(activeGame)} with restored collection...`,
              );
            }

            refreshSaveSummary();
            profilesPanel?.refresh();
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
            shortcutSheet?.setBindings(updatedBindings);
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
          onTrackStateChange: (snapshot) => {
            if (!tornDown) {
              appShell.setOstMiniPlayerState(snapshot);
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
        trainerController.probeIfDisconnected();
        if (trainerPanel === null) {
          void ensureTrainerPanelLoaded();
        }
      }
      trainerController.refreshState();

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
    trainerController.cancelPolling();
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
    trainerController.resetForGame(activeGame, widescreenEnabled);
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
    trainerController.cancelPolling();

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
    speedrunOverlay?.setGame(targetGame);
    codexDrawer?.setGameMode(targetGame);
    trainerController.resetForGame(targetGame, widescreenEnabled);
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
        let timerForExport = speedrunTimer;
        if (timerForExport === null) {
          const { SpeedrunTimer: SpeedrunTimerCtor } = await import('./core/speedrunTimer');
          if (tornDown) {
            return;
          }
          timerForExport = new SpeedrunTimerCtor({ initialGame: activeGame, storage });
        }
        const exported = JSON.parse(timerForExport.exportJson()) as SpeedrunExportPayload;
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
        if (
          !tornDown &&
          !appShell.isHubOpen() &&
          !appShell.isConfirmOpen() &&
          shortcutSheet?.isOpen() !== true
        ) {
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
    if (shortcutSheet !== null) {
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
      return;
    }

    void ensureShortcutSheetLoaded().then((sheet) => {
      if (!sheet || tornDown || sheet.isOpen()) {
        return;
      }
      closeTrophyPreview?.();
      releaseAllSyntheticInputs();
      gamepadController.stopPolling();
      uiSfx.playToggle(true);
      sheet.open();
    });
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
      trainerController.setWidescreen(enabled);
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
      void runtime.toggleFullscreen(appShell.getFullscreenTarget()).catch(() => undefined);
    },
    onToggleTouch: () => {
      const nextVisible = touchOverlay?.isVisible() !== true;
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
      if (speedrunOverlay !== null) {
        const visible = speedrunOverlay.toggleVisible();
        uiSfx.playToggle(visible);
        appShell.showToast(
          visible ? 'Speedrun timer shown (F9 to start/split)' : 'Speedrun timer hidden',
          'info',
        );
        return;
      }
      void ensureSpeedrunOverlayLoaded().then((overlay) => {
        if (!overlay || tornDown) {
          return;
        }
        const visible = overlay.toggleVisible();
        uiSfx.playToggle(visible);
        appShell.showToast(
          visible ? 'Speedrun timer shown (F9 to start/split)' : 'Speedrun timer hidden',
          'info',
        );
      });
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
      trainerController.probeIfDisconnected();
      if (!appShell.isHubOpen()) {
        runtime.focus();
      }
    },
    onOstMiniOpen: () => {
      uiSfx.playTab();
      if (codexDrawer !== null) {
        codexDrawer.openOstTab();
      } else {
        void ensureCodexDrawerLoaded().then((drawer) => {
          if (drawer && !tornDown) {
            drawer.openOstTab();
          }
        });
      }
    },
    onOstMiniToggle: () => {
      uiSfx.playClick();
      codexDrawer?.toggleOstPlayback();
    },
    onOstMiniNext: () => {
      uiSfx.playClick();
      codexDrawer?.nextOstTrack();
    },
    onOstMiniStop: () => {
      uiSfx.playToggle(false);
      codexDrawer?.stopOstPlayback();
      appShell.setOstMiniPlayerState(null);
    },
  });

  uiSfx = new UiSfxEngine({
    enabled: uiSfxEnabled,
    muted: false,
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

  appShell.attachAmbientVfx(ambientVfx.getElement());
  appShell.attachInputOverlay(inputOverlay.getElement());
  appShell.attachPerfOverlay(perfOverlay.getElement());

  gamepadController = new GamepadController({
    getDeadzone: () => gamepadDeadzone,
    isGameplayInputBlocked: () =>
      appShell.isHubOpen() ||
      appShell.isConfirmOpen() ||
      shortcutSheet?.isOpen() === true ||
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
      trainerController.startHandshake();
      if (!appShell.isHubOpen()) {
        gamepadController.startPolling();
        runtime.focus();
      }
    },
    onError: (error: Error) => {
      trainerController.cancelPolling();
      appShell.setError(error.message);
      appShell.showToast(`Failed to start ${getGameTitle(activeGame)} runtime.`, 'error');
    },
    onVolumeChange: (volume: number, muted: boolean) => {
      appShell.setVolumeDisplay(volume, muted);
      uiSfx.setMuted(muted);
      uiSfx.setVolume(volume);
    },
  });

  trainerController = new TrainerController({
    runtime,
    getActiveGame: () => activeGame,
    getDesiredWidescreen: () => {
      const desired = resolveProfileWidescreen(profileManager.getActiveProfile());
      widescreenEnabled = desired;
      return desired;
    },
    onStateChange: (state, cheatsActive, pillState) => {
      trainerPanel?.updateState(state);
      appShell.setCheatIndicator(cheatsActive);
      appShell.setTrainerPillState(pillState);
      appShell.setWidescreenDisplay(state.widescreen, state.viewWidth);
    },
    onCurrencySynced: (game) => {
      try {
        profileManager.syncLiveToActiveProfile(game);
      } catch {
        // Ignore storage write failures during trainer currency/unlock sync.
      }
      profilesPanel?.refresh();
      refreshSaveSummary();
    },
    onToast: handleToast,
    onReloadRequired: async (statusMsg) => {
      await reloadGame(statusMsg);
      profilesPanel?.refresh();
    },
    applyRs2MaxedBundle: (maxedBundle) => {
      profileManager.applyBundleToActiveProfile('rs2', maxedBundle);
      refreshSaveSummary();
      profilesPanel?.refresh();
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
  appShell.setSpeedrunButtonActive(false);
  appShell.setVolumeDisplay(runtime.getVolume(), runtime.isMuted());
  appShell.setQualityDisplay(runtime.getQuality());
  trainerController.resetForGame(activeGame, widescreenEnabled);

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
        void runtime.toggleFullscreen(appShell.getFullscreenTarget()).catch(() => undefined);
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
        trainerController.toggleGodMode();
        break;
      }
      case 'speedrunSplit': {
        if (speedrunOverlay !== null) {
          speedrunOverlay.triggerStartOrSplit();
        } else {
          void ensureSpeedrunOverlayLoaded().then((overlay) => {
            if (!overlay || tornDown) {
              return;
            }
            overlay.triggerStartOrSplit();
          });
        }
        break;
      }
      case 'speedrunReset': {
        if (speedrunOverlay !== null) {
          speedrunOverlay.triggerReset();
        } else {
          void ensureSpeedrunOverlayLoaded().then((overlay) => {
            if (!overlay || tornDown) {
              return;
            }
            overlay.triggerReset();
          });
        }
        break;
      }
      case 'captureSnapshot': {
        void handleCaptureSnapshot();
        break;
      }
      case 'dismissOverlay': {
        if (closeTrophyPreview !== null) {
          closeTrophyPreview();
        } else if (shortcutSheet?.isOpen() === true) {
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
      isShortcutSheetOpen: shortcutSheet?.isOpen() === true || closeTrophyPreview !== null,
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
      shortcutSheet?.isOpen() === true ||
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
        trainerController.refreshState();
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

    trainerController.destroy();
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
    shortcutSheet?.destroy();
    shortcutSheet = null;
    ambientVfx.destroy();
    inputOverlay.destroy();
    perfOverlay.destroy();
    speedrunOverlay?.destroy();
    speedrunOverlay = null;
    speedrunTimer = null;
    touchOverlay?.destroy();
    touchOverlay = null;
    trainerPanel?.destroy();
    trainerPanel = null;
    profilesPanel?.destroy();
    profilesPanel = null;
    controlsModal?.destroy();
    controlsModal = null;
    appShell.setOstMiniPlayerState(null);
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
