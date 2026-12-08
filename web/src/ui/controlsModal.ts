/**
 * Controls & Gamepad Remapper panel/modal for Rogue Soul 1 & 2.
 *
 * Supports both standalone modal presentation (`getElement()` / `open()` / `close()`)
 * and direct embedding inside the unified Hub Controls tab (`getEmbeddedElement()` /
 * `setEmbeddedActive()`).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import {
  ALL_GAME_ACTIONS,
  KeyRemapper,
  type ControlPresetName,
  type GameAction,
} from '../core/keyRemapper';

export interface ControlsModalDeps {
  remapper: KeyRemapper;
  onBindingsChanged: () => void;
  onToast: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface ActionMeta {
  label: string;
  description: string;
  gamepadChip: string;
}

const ACTION_METADATA: Readonly<Record<GameAction, ActionMeta>> = {
  forwards: {
    label: 'Move Right',
    description: 'Run forward and maintain momentum',
    gamepadChip: 'D-Pad / L-Stick →',
  },
  backwards: {
    label: 'Move Left',
    description: 'Slow down or turn backward',
    gamepadChip: 'D-Pad / L-Stick ←',
  },
  jump: {
    label: 'Jump / Glide',
    description: 'Jump, double jump, or hold to glide',
    gamepadChip: 'A / Cross · D-Pad ↑',
  },
  dropDown: {
    label: 'Drop / Stomp',
    description: 'Drop through platforms or ground stomp',
    gamepadChip: 'D-Pad / L-Stick ↓',
  },
  slide: {
    label: 'Slide / Roll',
    description: 'Low slide under hazards and enemies',
    gamepadChip: 'B / X',
  },
  projectile: {
    label: 'Throw Projectile',
    description: 'Fire equipped throwing weapon',
    gamepadChip: 'RB / RT / Y',
  },
  pause: {
    label: 'Pause',
    description: 'Open or close the in-game pause menu',
    gamepadChip: 'Start',
  },
  confirm: {
    label: 'Confirm / Select',
    description: 'Confirm dialogs and menu selections',
    gamepadChip: 'Select / Back',
  },
};

interface ShortcutEntry {
  label: string;
  keys: readonly string[];
}

const SHORTCUTS_REFERENCE: readonly ShortcutEntry[] = [
  { label: 'Command Hub', keys: ['F2'] },
  { label: 'Mute / Unmute Audio', keys: ['F3', 'M'] },
  { label: 'Toggle Fullscreen', keys: ['F4', 'F11'] },
  { label: 'Quick-Save Profile Sync', keys: ['F6'] },
  { label: 'Quick God Mode Toggle', keys: ['F8'] },
  { label: 'Dismiss Overlay / Pause', keys: ['Esc', 'P'] },
  { label: 'In-Game Debug HUD (FPS/MEM/Speed)', keys: ['Numpad +', 'Numpad -'] },
];

const KEY_CODE_LABELS: Readonly<Record<string, string>> = {
  ArrowUp: '↑ Up',
  ArrowDown: '↓ Down',
  ArrowLeft: '← Left',
  ArrowRight: '→ Right',
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Num Enter',
  Escape: 'Esc',
  Backspace: 'Backspace',
  Tab: 'Tab',
  ShiftLeft: 'L-Shift',
  ShiftRight: 'R-Shift',
  ControlLeft: 'L-Ctrl',
  ControlRight: 'R-Ctrl',
  AltLeft: 'L-Alt',
  AltRight: 'R-Alt',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
};

function formatKeyCode(code: string): string {
  const mapped = KEY_CODE_LABELS[code];
  if (mapped !== undefined) {
    return mapped;
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad') && code.length === 7) {
    return `Num ${code.slice(6)}`;
  }
  return code;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export class ControlsModal {
  private readonly deps: ControlsModalDeps;
  private readonly backdrop: HTMLDivElement;
  private readonly cardEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly footerEl: HTMLDivElement;
  private readonly embeddedHostEl: HTMLDivElement;
  private readonly embeddedHintEl: HTMLParagraphElement;
  private readonly arrowsBtn: HTMLButtonElement;
  private readonly wasdBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly doneBtn: HTMLButtonElement;
  private readonly gamepadStatusEl: HTMLDivElement;
  private readonly gamepadDotEl: HTMLSpanElement;
  private readonly gamepadLabelEl: HTMLSpanElement;
  private readonly gamepadNameEl: HTMLSpanElement;
  private readonly keycapButtons = new Map<GameAction, HTMLButtonElement>();
  private readonly keycapHandlers = new Map<GameAction, () => void>();

  private openState = false;
  private embeddedActive = false;
  private keyListenerAttached = false;
  private listeningAction: GameAction | null = null;
  private destroyed = false;

  constructor(deps: ControlsModalDeps) {
    this.deps = deps;

    this.backdrop = createEl('div', 'modal-backdrop');
    this.backdrop.dataset.testid = 'controls-modal';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');

    this.cardEl = createEl('div', 'modal-card');
    this.cardEl.setAttribute('role', 'dialog');
    this.cardEl.setAttribute('aria-modal', 'true');
    this.cardEl.setAttribute('aria-labelledby', 'controls-modal-title');
    this.backdrop.appendChild(this.cardEl);

    // Header
    const header = createEl('div', 'modal-header');
    const titleGroup = createEl('div', 'modal-title-group');
    const title = createEl('h2', 'modal-title', 'Controls & Gamepad');
    title.id = 'controls-modal-title';
    const subtitle = createEl(
      'p',
      'modal-subtitle',
      'Customize keyboard bindings and inspect standard HTML5 controller mappings',
    );
    titleGroup.append(title, subtitle);

    this.closeBtn = createEl('button', 'modal-close', '×');
    this.closeBtn.type = 'button';
    this.closeBtn.dataset.testid = 'controls-close';
    this.closeBtn.setAttribute('aria-label', 'Close controls modal');
    header.append(titleGroup, this.closeBtn);

    // Body
    this.bodyEl = createEl('div', 'modal-body');

    const flashNote = createEl('div', 'save-status-note');
    const noteStrong = createEl('strong', undefined, 'Flash Mapping Tip: ');
    const noteBody = document.createTextNode(
      'Keep in-game Flash controls at defaults (RS2: Arrows + Z/X · RS1: Arrows + F/G) so web key remapping, Touch Pad, and Gamepad translation map 1:1 across both games.',
    );
    flashNote.append(noteStrong, noteBody);
    this.bodyEl.appendChild(flashNote);

    // Preset bar & reset action
    const controlsHeaderRow = createEl('div', 'controls-header-row');
    const presetBar = createEl('div', 'preset-bar');
    presetBar.setAttribute('role', 'group');
    presetBar.setAttribute('aria-label', 'Control presets');

    this.arrowsBtn = createEl('button', 'preset-btn', 'Arrows + Z/X');
    this.arrowsBtn.type = 'button';
    this.arrowsBtn.dataset.testid = 'preset-arrows';

    this.wasdBtn = createEl('button', 'preset-btn', 'WASD + K/J');
    this.wasdBtn.type = 'button';
    this.wasdBtn.dataset.testid = 'preset-wasd';

    presetBar.append(this.arrowsBtn, this.wasdBtn);

    this.resetBtn = createEl('button', 'btn btn-sm btn-ghost', 'Reset Defaults');
    this.resetBtn.type = 'button';
    this.resetBtn.dataset.testid = 'preset-reset';

    controlsHeaderRow.append(presetBar, this.resetBtn);
    this.bodyEl.appendChild(controlsHeaderRow);

    // Gamepad status banner
    const gamepadBanner = createEl('div', 'gamepad-banner');
    this.gamepadStatusEl = createEl('div', 'gamepad-status');
    this.gamepadDotEl = createEl('span', 'status-dot');
    this.gamepadLabelEl = createEl('span', undefined, 'No Gamepad Connected');
    this.gamepadStatusEl.append(this.gamepadDotEl, this.gamepadLabelEl);

    this.gamepadNameEl = createEl(
      'span',
      'gamepad-name',
      'Connect a controller and press any button',
    );
    gamepadBanner.append(this.gamepadStatusEl, this.gamepadNameEl);
    this.bodyEl.appendChild(gamepadBanner);

    // Bindings list
    const bindingsSection = createEl('section');
    bindingsSection.appendChild(createEl('h3', 'section-heading', 'Action Bindings'));
    const bindingsList = createEl('div', 'bindings-list');

    for (const action of ALL_GAME_ACTIONS) {
      const meta = ACTION_METADATA[action];
      const row = createEl('div', 'binding-row');

      const info = createEl('div', 'binding-info');
      info.append(
        createEl('span', 'binding-action', meta.label),
        createEl('span', 'binding-desc', meta.description),
      );

      const inputs = createEl('div', 'binding-inputs');
      const keycapBtn = createEl('button', 'keycap-btn');
      keycapBtn.type = 'button';
      keycapBtn.dataset.testid = `keycap-${action}`;
      const onKeycapClick = (): void => {
        this.toggleListening(action);
      };
      keycapBtn.addEventListener('click', onKeycapClick);
      this.keycapButtons.set(action, keycapBtn);
      this.keycapHandlers.set(action, onKeycapClick);

      const gamepadChip = createEl('span', 'gamepad-chip', meta.gamepadChip);
      inputs.append(keycapBtn, gamepadChip);
      row.append(info, inputs);
      bindingsList.appendChild(row);
    }

    bindingsSection.appendChild(bindingsList);
    this.bodyEl.appendChild(bindingsSection);

    // Global Hotkeys & Fixed Shortcuts Reference
    const shortcutsSection = createEl('section');
    shortcutsSection.dataset.testid = 'global-hotkeys-card';
    shortcutsSection.appendChild(createEl('h3', 'section-heading', 'Global Hotkeys & Shortcuts'));
    const shortcutsGrid = createEl('div', 'shortcuts-reference');

    for (const entry of SHORTCUTS_REFERENCE) {
      const item = createEl('div', 'shortcut-item');
      item.appendChild(createEl('span', 'shortcut-label', entry.label));

      const keysWrap = createEl('span', 'shortcut-keys');
      entry.keys.forEach((keyText, index) => {
        if (index > 0) {
          keysWrap.appendChild(document.createTextNode('/'));
        }
        keysWrap.appendChild(createEl('kbd', undefined, keyText));
      });
      item.appendChild(keysWrap);
      shortcutsGrid.appendChild(item);
    }

    shortcutsSection.appendChild(shortcutsGrid);
    this.bodyEl.appendChild(shortcutsSection);

    // Footer (used in standalone modal mode)
    this.footerEl = createEl('div', 'modal-footer');
    const footerHint = createEl(
      'span',
      'modal-subtitle',
      'Click any keycap to rebind. Press Esc while listening to cancel.',
    );
    this.doneBtn = createEl('button', 'btn btn-primary', 'Done');
    this.doneBtn.type = 'button';
    this.footerEl.append(footerHint, this.doneBtn);

    this.cardEl.append(header, this.bodyEl, this.footerEl);

    // Embedded container (used inside the unified Hub Controls tab without backdrop)
    this.embeddedHostEl = createEl('div', 'hub-panel');
    this.embeddedHostEl.dataset.testid = 'controls-embedded';
    this.embeddedHintEl = createEl(
      'p',
      'modal-subtitle',
      'Click any keycap to rebind. Press Esc while listening to cancel.',
    );
    this.embeddedHostEl.appendChild(this.embeddedHintEl);

    // Event bindings
    this.backdrop.addEventListener('click', this.handleBackdropClick);
    this.closeBtn.addEventListener('click', this.handleCloseClick);
    this.doneBtn.addEventListener('click', this.handleCloseClick);
    this.arrowsBtn.addEventListener('click', this.handleArrowsPresetClick);
    this.wasdBtn.addEventListener('click', this.handleWasdPresetClick);
    this.resetBtn.addEventListener('click', this.handleResetClick);

    this.syncBindingsUi();
  }

  getElement(): HTMLElement {
    return this.backdrop;
  }

  /**
   * Returns a flat embeddable container hosting the Controls body cleanly
   * inside the unified Hub Controls tab without a nested modal backdrop.
   */
  getEmbeddedElement(): HTMLElement {
    if (this.bodyEl.parentElement !== this.embeddedHostEl) {
      this.bodyEl.style.padding = '0';
      this.bodyEl.style.overflow = 'visible';
      this.embeddedHostEl.insertBefore(this.bodyEl, this.embeddedHintEl);
    }
    this.syncBindingsUi();
    return this.embeddedHostEl;
  }

  /**
   * Enables or disables capture-phase key-rebind listening while embedded inside
   * the unified Hub Controls tab.
   */
  setEmbeddedActive(active: boolean): void {
    if (this.destroyed) {
      return;
    }
    this.embeddedActive = active;
    this.cancelListening();
    if (active) {
      this.syncBindingsUi();
    }
    this.updateKeyListener();
  }

  isListening(): boolean {
    return this.listeningAction !== null;
  }

  refresh(): void {
    this.syncBindingsUi();
  }

  open(): void {
    if (this.destroyed) {
      return;
    }
    if (this.bodyEl.parentElement !== this.cardEl) {
      this.bodyEl.style.padding = '';
      this.bodyEl.style.overflow = '';
      this.cardEl.insertBefore(this.bodyEl, this.footerEl);
    }
    this.cancelListening();
    this.syncBindingsUi();
    this.openState = true;
    this.backdrop.hidden = false;
    this.backdrop.classList.add('is-open');
    this.backdrop.setAttribute('aria-hidden', 'false');
    this.updateKeyListener();
  }

  close(): void {
    this.cancelListening();
    if (!this.openState) {
      return;
    }
    this.openState = false;
    this.backdrop.classList.remove('is-open');
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');
    this.updateKeyListener();
  }

  isOpen(): boolean {
    return this.openState;
  }

  setGamepadStatus(connected: boolean, name?: string): void {
    this.gamepadStatusEl.classList.toggle('is-connected', connected);
    this.gamepadDotEl.classList.toggle('is-connected', connected);

    if (connected) {
      this.gamepadLabelEl.textContent = 'Gamepad Connected';
      const trimmedName = name?.trim() ?? '';
      this.gamepadNameEl.textContent =
        trimmedName.length > 0 ? trimmedName : 'Standard HTML5 Controller';
      this.gamepadNameEl.title = this.gamepadNameEl.textContent;
    } else {
      this.gamepadLabelEl.textContent = 'No Gamepad Connected';
      this.gamepadNameEl.textContent = 'Connect a controller and press any button';
      this.gamepadNameEl.title = '';
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.embeddedActive = false;
    this.close();
    this.updateKeyListener();
    this.backdrop.removeEventListener('click', this.handleBackdropClick);
    this.closeBtn.removeEventListener('click', this.handleCloseClick);
    this.doneBtn.removeEventListener('click', this.handleCloseClick);
    this.arrowsBtn.removeEventListener('click', this.handleArrowsPresetClick);
    this.wasdBtn.removeEventListener('click', this.handleWasdPresetClick);
    this.resetBtn.removeEventListener('click', this.handleResetClick);
    for (const [action, btn] of this.keycapButtons.entries()) {
      const handler = this.keycapHandlers.get(action);
      if (handler !== undefined) {
        btn.removeEventListener('click', handler);
      }
    }
    this.keycapButtons.clear();
    this.keycapHandlers.clear();
    this.embeddedHostEl.remove();
    this.backdrop.remove();
  }

  private updateKeyListener(): void {
    const shouldListen = !this.destroyed && (this.openState || this.embeddedActive);
    if (shouldListen && !this.keyListenerAttached) {
      window.addEventListener('keydown', this.handleWindowKeyDown, true);
      this.keyListenerAttached = true;
    } else if (!shouldListen && this.keyListenerAttached) {
      window.removeEventListener('keydown', this.handleWindowKeyDown, true);
      this.keyListenerAttached = false;
    }
  }

  private readonly handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === this.backdrop) {
      this.close();
    }
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handleArrowsPresetClick = (): void => {
    this.applyPreset('arrows', 'Arrows + Z/X');
  };

  private readonly handleWasdPresetClick = (): void => {
    this.applyPreset('wasd', 'WASD + K/J');
  };

  private readonly handleResetClick = (): void => {
    this.cancelListening();
    this.deps.remapper.reset();
    this.syncBindingsUi();
    this.deps.onBindingsChanged();
    this.deps.onToast('Controls reset to default Arrows + Z/X bindings.', 'info');
  };

  private readonly handleWindowKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState && !this.embeddedActive) {
      return;
    }

    if (this.listeningAction !== null) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (event.repeat) {
        return;
      }

      if (event.code === 'Escape' || event.key === 'Escape') {
        this.cancelListening();
        return;
      }

      const code = event.code.trim();
      if (code.length === 0 || code === 'Unidentified') {
        return;
      }

      const targetAction = this.listeningAction;
      const swappedAction = this.findActionBoundTo(code, targetAction);

      try {
        this.deps.remapper.setBinding(targetAction, code);
      } catch (err) {
        this.cancelListening();
        const message = err instanceof Error ? err.message : 'Unable to assign key';
        this.deps.onToast(message, 'error');
        return;
      }

      this.listeningAction = null;
      this.syncBindingsUi();
      this.deps.onBindingsChanged();

      const actionLabel = ACTION_METADATA[targetAction].label;
      const keyLabel = formatKeyCode(code);
      if (swappedAction !== null) {
        const swappedLabel = ACTION_METADATA[swappedAction].label;
        this.deps.onToast(
          `Bound ${actionLabel} to ${keyLabel} (swapped with ${swappedLabel}).`,
          'success',
        );
      } else {
        this.deps.onToast(`Bound ${actionLabel} to ${keyLabel}.`, 'success');
      }
      return;
    }

    if (this.openState && (event.code === 'Escape' || event.key === 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  };

  private applyPreset(preset: ControlPresetName, label: string): void {
    this.cancelListening();
    this.deps.remapper.applyPreset(preset);
    this.syncBindingsUi();
    this.deps.onBindingsChanged();
    this.deps.onToast(`Applied ${label} control preset.`, 'success');
  }

  private toggleListening(action: GameAction): void {
    if (this.listeningAction === action) {
      this.cancelListening();
      return;
    }
    this.listeningAction = action;
    this.syncBindingsUi();
  }

  private cancelListening(): void {
    if (this.listeningAction === null) {
      return;
    }
    this.listeningAction = null;
    this.syncBindingsUi();
  }

  private findActionBoundTo(code: string, exclude: GameAction): GameAction | null {
    for (const action of ALL_GAME_ACTIONS) {
      if (action !== exclude && this.deps.remapper.getBinding(action) === code) {
        return action;
      }
    }
    return null;
  }

  private syncBindingsUi(): void {
    const activePreset = this.deps.remapper.getActivePreset();
    const isArrows = activePreset === 'arrows';
    const isWasd = activePreset === 'wasd';

    this.arrowsBtn.classList.toggle('is-active', isArrows);
    this.arrowsBtn.setAttribute('aria-pressed', String(isArrows));
    this.wasdBtn.classList.toggle('is-active', isWasd);
    this.wasdBtn.setAttribute('aria-pressed', String(isWasd));

    for (const action of ALL_GAME_ACTIONS) {
      const btn = this.keycapButtons.get(action);
      if (!btn) {
        continue;
      }
      const isListening = this.listeningAction === action;
      const rawCode = this.deps.remapper.getBinding(action);
      btn.classList.toggle('listening', isListening);
      btn.setAttribute('aria-pressed', String(isListening));
      if (isListening) {
        btn.textContent = 'Press a key...';
        btn.title = 'Press any key to assign, or Escape to cancel';
      } else {
        btn.textContent = formatKeyCode(rawCode);
        btn.title = `${ACTION_METADATA[action].label}: ${rawCode} (click to rebind)`;
      }
    }
  }
}
