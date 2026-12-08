/**
 * Pure global keyboard hotkey resolver for Rogue Soul Collection Web Edition.
 *
 * Isolates shell-level shortcut resolution from DOM events and Ruffle runtime
 * state, guarding against editable fields, active keybind capture, open modal
 * confirmation dialogs, repeated keydowns, and OS/browser modifier combos
 * (such as Alt+F4).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type HotkeyAction =
  | 'toggleShortcutSheet'
  | 'toggleHub'
  | 'toggleMute'
  | 'toggleFullscreen'
  | 'quickSave'
  | 'togglePerfOverlay'
  | 'toggleGodMode'
  | 'speedrunSplit'
  | 'speedrunReset'
  | 'captureSnapshot'
  | 'dismissOverlay';

export interface HotkeyInput {
  code: string;
  key?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
}

export interface HotkeyContext {
  isListeningForKeybind: boolean;
  isConfirmOpen: boolean;
  isHubOpen: boolean;
  isEditableTarget: boolean;
  hasActiveSearchText?: boolean;
  isShortcutSheetOpen?: boolean;
}

export interface HotkeyBindingMeta {
  readonly keys: string;
  readonly action: HotkeyAction;
  readonly label: string;
}

export const GLOBAL_HOTKEY_REFERENCE: readonly HotkeyBindingMeta[] = Object.freeze([
  { keys: 'F1 / ?', action: 'toggleShortcutSheet', label: 'Show Keyboard Shortcuts' },
  { keys: 'F2', action: 'toggleHub', label: 'Toggle Command Hub' },
  { keys: 'F3', action: 'toggleMute', label: 'Mute / Unmute Game Audio' },
  { keys: 'F4', action: 'toggleFullscreen', label: 'Toggle Fullscreen' },
  { keys: 'F6', action: 'quickSave', label: 'Quick-Save Sync & Backup' },
  { keys: 'F7', action: 'togglePerfOverlay', label: 'Toggle FPS / Frame-Time HUD' },
  { keys: 'F8', action: 'toggleGodMode', label: 'Toggle Trainer God Mode' },
  { keys: 'F9', action: 'speedrunSplit', label: 'Speedrun Start / Split' },
  { keys: 'Shift+F9', action: 'speedrunReset', label: 'Speedrun Timer Reset' },
  { keys: 'F10', action: 'captureSnapshot', label: 'Capture Stage PNG Snapshot' },
  { keys: 'Esc', action: 'dismissOverlay', label: 'Close Hub / Cancel Modal' },
]);

const FUNCTION_KEY_ACTIONS: Readonly<Record<string, HotkeyAction>> = {
  F1: 'toggleShortcutSheet',
  F2: 'toggleHub',
  F3: 'toggleMute',
  F4: 'toggleFullscreen',
  F6: 'quickSave',
  F7: 'togglePerfOverlay',
  F8: 'toggleGodMode',
  F9: 'speedrunSplit',
  F10: 'captureSnapshot',
};

/**
 * Resolves a keyboard input into a global shell HotkeyAction, or null when the
 * event should pass through untouched to the active control or Flash stage.
 */
export function resolveGlobalHotkey(
  event: HotkeyInput,
  ctx: HotkeyContext,
): HotkeyAction | null {
  if (
    ctx.isListeningForKeybind ||
    ctx.isConfirmOpen ||
    ctx.isEditableTarget ||
    event.repeat === true
  ) {
    return null;
  }

  if (
    event.ctrlKey === true ||
    event.altKey === true ||
    event.metaKey === true
  ) {
    return null;
  }

  if (event.shiftKey === true) {
    if (event.code === 'F9') {
      return 'speedrunReset';
    }
    if (event.key === '?' || event.code === 'Slash') {
      return 'toggleShortcutSheet';
    }
    return null;
  }

  if (event.key === '?') {
    return 'toggleShortcutSheet';
  }

  if (event.code === 'Escape' || event.key === 'Escape') {
    if ((!ctx.isHubOpen && ctx.isShortcutSheetOpen !== true) || ctx.hasActiveSearchText === true) {
      return null;
    }
    return 'dismissOverlay';
  }

  return FUNCTION_KEY_ACTIONS[event.code] ?? null;
}
