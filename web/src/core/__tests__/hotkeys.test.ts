/**
 * Unit tests for global shell keyboard hotkey resolution.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  GLOBAL_HOTKEY_REFERENCE,
  resolveGlobalHotkey,
  type HotkeyContext,
} from '../hotkeys';

const BASE_CTX: HotkeyContext = {
  isListeningForKeybind: false,
  isConfirmOpen: false,
  isHubOpen: false,
  isEditableTarget: false,
};

describe('resolveGlobalHotkey', () => {
  it('resolves all primary function hotkeys and F1/? shortcut sheet cleanly when stage is active', () => {
    expect(resolveGlobalHotkey({ code: 'F1' }, BASE_CTX)).toBe('toggleShortcutSheet');
    expect(resolveGlobalHotkey({ code: 'Slash', key: '?', shiftKey: true }, BASE_CTX)).toBe(
      'toggleShortcutSheet',
    );
    expect(resolveGlobalHotkey({ code: 'Slash', shiftKey: true }, BASE_CTX)).toBe(
      'toggleShortcutSheet',
    );
    expect(resolveGlobalHotkey({ code: 'Comma', key: '?', shiftKey: true }, BASE_CTX)).toBe(
      'toggleShortcutSheet',
    );
    expect(resolveGlobalHotkey({ code: 'KeyQ', key: '?' }, BASE_CTX)).toBe('toggleShortcutSheet');
    expect(resolveGlobalHotkey({ code: 'Slash', key: '/' }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F2' }, BASE_CTX)).toBe('toggleHub');
    expect(resolveGlobalHotkey({ code: 'F3' }, BASE_CTX)).toBe('toggleMute');
    expect(resolveGlobalHotkey({ code: 'F4' }, BASE_CTX)).toBe('toggleFullscreen');
    expect(resolveGlobalHotkey({ code: 'F6' }, BASE_CTX)).toBe('quickSave');
    expect(resolveGlobalHotkey({ code: 'F7' }, BASE_CTX)).toBe('togglePerfOverlay');
    expect(resolveGlobalHotkey({ code: 'F8' }, BASE_CTX)).toBe('toggleGodMode');
    expect(resolveGlobalHotkey({ code: 'F9' }, BASE_CTX)).toBe('speedrunSplit');
    expect(resolveGlobalHotkey({ code: 'F9', shiftKey: true }, BASE_CTX)).toBe('speedrunReset');
    expect(resolveGlobalHotkey({ code: 'F10' }, BASE_CTX)).toBe('captureSnapshot');
    expect(resolveGlobalHotkey({ code: 'KeyA' }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F5' }, BASE_CTX)).toBeNull();
    expect(GLOBAL_HOTKEY_REFERENCE).toHaveLength(11);
  });

  it('allows F1/?/F2/F3/F4/F6/F7/F8/F9/Shift+F9/F10 while Hub is open and resolves Escape for open Hub or ShortcutSheet', () => {
    const hubOpenCtx: HotkeyContext = { ...BASE_CTX, isHubOpen: true };

    expect(resolveGlobalHotkey({ code: 'F1' }, hubOpenCtx)).toBe('toggleShortcutSheet');
    expect(resolveGlobalHotkey({ code: 'Slash', key: '?', shiftKey: true }, hubOpenCtx)).toBe(
      'toggleShortcutSheet',
    );
    expect(resolveGlobalHotkey({ code: 'F2' }, hubOpenCtx)).toBe('toggleHub');
    expect(resolveGlobalHotkey({ code: 'F3' }, hubOpenCtx)).toBe('toggleMute');
    expect(resolveGlobalHotkey({ code: 'F4' }, hubOpenCtx)).toBe('toggleFullscreen');
    expect(resolveGlobalHotkey({ code: 'F6' }, hubOpenCtx)).toBe('quickSave');
    expect(resolveGlobalHotkey({ code: 'F7' }, hubOpenCtx)).toBe('togglePerfOverlay');
    expect(resolveGlobalHotkey({ code: 'F8' }, hubOpenCtx)).toBe('toggleGodMode');
    expect(resolveGlobalHotkey({ code: 'F9' }, hubOpenCtx)).toBe('speedrunSplit');
    expect(resolveGlobalHotkey({ code: 'F9', shiftKey: true }, hubOpenCtx)).toBe('speedrunReset');
    expect(resolveGlobalHotkey({ code: 'F10' }, hubOpenCtx)).toBe('captureSnapshot');

    // Escape closes Hub or open ShortcutSheet, but passes through to Flash when neither is open
    expect(resolveGlobalHotkey({ code: 'Escape' }, hubOpenCtx)).toBe('dismissOverlay');
    expect(resolveGlobalHotkey({ code: '', key: 'Escape' }, hubOpenCtx)).toBe('dismissOverlay');
    expect(
      resolveGlobalHotkey({ code: 'Escape' }, { ...BASE_CTX, isShortcutSheetOpen: true }),
    ).toBe('dismissOverlay');
    expect(resolveGlobalHotkey({ code: 'Escape' }, BASE_CTX)).toBeNull();
    expect(
      resolveGlobalHotkey({ code: 'Escape' }, { ...hubOpenCtx, hasActiveSearchText: true }),
    ).toBeNull();
  });

  it('never intercepts OS or browser modifier combinations (including Alt+F4 and Ctrl+F4)', () => {
    expect(resolveGlobalHotkey({ code: 'F1', ctrlKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F1', altKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F1', shiftKey: true }, BASE_CTX)).toBeNull();
    expect(
      resolveGlobalHotkey({ code: 'Slash', key: '?', ctrlKey: true, shiftKey: true }, BASE_CTX),
    ).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F4', altKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F4', ctrlKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F4', metaKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F4', shiftKey: true }, BASE_CTX)).toBeNull();

    expect(resolveGlobalHotkey({ code: 'F2', ctrlKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F3', shiftKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F6', altKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F7', shiftKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F7', altKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F8', metaKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F9', ctrlKey: true, shiftKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F10', shiftKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F10', altKey: true }, BASE_CTX)).toBeNull();
    expect(
      resolveGlobalHotkey({ code: 'Escape', shiftKey: true }, { ...BASE_CTX, isHubOpen: true }),
    ).toBeNull();
  });

  it('ignores repeated keydowns, editable typing targets, keybind capture, and open confirm dialogs', () => {
    expect(resolveGlobalHotkey({ code: 'F2', repeat: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F3', repeat: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F8', repeat: true }, BASE_CTX)).toBeNull();

    const editableCtx: HotkeyContext = { ...BASE_CTX, isHubOpen: true, isEditableTarget: true };
    expect(resolveGlobalHotkey({ code: 'F1' }, editableCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'Slash', key: '?', shiftKey: true }, editableCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F2' }, editableCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F3' }, editableCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F6' }, editableCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'Escape' }, editableCtx)).toBeNull();

    const listeningCtx: HotkeyContext = { ...BASE_CTX, isHubOpen: true, isListeningForKeybind: true };
    expect(resolveGlobalHotkey({ code: 'F1' }, listeningCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'Slash', key: '?', shiftKey: true }, listeningCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F2' }, listeningCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F4' }, listeningCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'Escape' }, listeningCtx)).toBeNull();

    const confirmOpenCtx: HotkeyContext = { ...BASE_CTX, isHubOpen: true, isConfirmOpen: true };
    expect(resolveGlobalHotkey({ code: 'F1' }, confirmOpenCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'Slash', key: '?', shiftKey: true }, confirmOpenCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F2' }, confirmOpenCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F8' }, confirmOpenCtx)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'Escape' }, confirmOpenCtx)).toBeNull();
  });

  it('ensures every GLOBAL_HOTKEY_REFERENCE entry has unique action, non-empty keys, and label', () => {
    const actions = new Set(GLOBAL_HOTKEY_REFERENCE.map((item) => item.action));
    expect(actions.size).toBe(GLOBAL_HOTKEY_REFERENCE.length);
    for (const entry of GLOBAL_HOTKEY_REFERENCE) {
      expect(entry.keys.trim().length).toBeGreaterThan(0);
      expect(entry.label.trim().length).toBeGreaterThan(0);
    }
  });

  it('rejects shifted non-F9/non-question keys and handles Escape cleanly when ShortcutSheet is closed', () => {
    expect(resolveGlobalHotkey({ code: 'KeyA', shiftKey: true }, BASE_CTX)).toBeNull();
    expect(resolveGlobalHotkey({ code: 'F6', shiftKey: true }, BASE_CTX)).toBeNull();
    expect(
      resolveGlobalHotkey({ code: 'Escape' }, { ...BASE_CTX, isShortcutSheetOpen: false }),
    ).toBeNull();
    expect(
      resolveGlobalHotkey(
        { code: 'Escape' },
        { ...BASE_CTX, isShortcutSheetOpen: true, hasActiveSearchText: true },
      ),
    ).toBeNull();
  });
});
