/**
 * Accessible Keyboard Shortcut Cheat-Sheet Overlay (`F1` / `?`) for
 * Rogue Soul 1 & 2 Web Edition.
 *
 * Groups Global Hotkeys (from `GLOBAL_HOTKEY_REFERENCE`), live-synced Gameplay
 * Controls, Gamepad mappings, and Touch/Stage tips in a medieval dialog with
 * Tab focus trapping and Escape/backdrop dismissal.
 *
 * Zero innerHTML usage.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/shortcutSheet.css';

import { GLOBAL_HOTKEY_REFERENCE } from '../core/hotkeys';
import {
  ALL_GAME_ACTIONS,
  PRESET_ARROWS,
  type GameAction,
} from '../core/keyRemapper';

export interface ShortcutSheetDeps {
  bindings?: Partial<Record<GameAction, string>>;
  onClose?: () => void;
}

const ACTION_LABELS: Readonly<Record<GameAction, string>> = {
  backwards: 'Move Left',
  forwards: 'Move Right',
  jump: 'Jump / Parachute',
  dropDown: 'Drop Down',
  slide: 'Slide / Dagger',
  projectile: 'Throw Dagger',
  pause: 'Pause Game',
  confirm: 'Confirm / Select',
};

const GAMEPAD_ROWS: ReadonlyArray<{ readonly keys: string; readonly label: string }> = [
  { keys: 'L-Stick / D-Pad', label: 'Move, Jump & Drop' },
  { keys: 'A / Cross', label: 'Jump / Glide' },
  { keys: 'B / Circle', label: 'Slide / Roll' },
  { keys: 'X / Square', label: 'Throw Dagger' },
  { keys: 'Start / Options', label: 'Pause Run' },
  { keys: 'Back / Select', label: 'Confirm / Menu' },
];

const TOUCH_TIPS: ReadonlyArray<{ readonly keys: string; readonly label: string }> = [
  { keys: 'Left Cluster', label: 'Move Left, Right, Drop & Slide' },
  { keys: 'Right Cluster', label: 'Jump / Parachute & Throw Dagger' },
  { keys: 'Play -> Widescreen', label: 'Native NO_SCALE extended viewport' },
  { keys: 'Play -> Trophy Card', label: 'Render & copy 1200×630 PNG card' },
];

function formatBindingLabel(code: string | undefined): string {
  if (!code || code.trim().length === 0) {
    return '—';
  }
  switch (code) {
    case 'ArrowLeft':
      return '← Left';
    case 'ArrowRight':
      return '→ Right';
    case 'ArrowUp':
      return '↑ Up';
    case 'ArrowDown':
      return '↓ Down';
    case 'Space':
      return 'Space';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'Shift';
    case 'ControlLeft':
    case 'ControlRight':
      return 'Ctrl';
    case 'AltLeft':
    case 'AltRight':
      return 'Alt';
    case 'Enter':
    case 'NumpadEnter':
      return 'Enter';
    default:
      break;
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  return code;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined && className.length > 0) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function buildShortcutRow(keysText: string, labelText: string): HTMLDivElement {
  const row = createEl('div', 'shortcut-sheet-row');
  row.append(
    createEl('kbd', undefined, keysText),
    createEl('span', 'shortcut-sheet-label', labelText),
  );
  return row;
}

export class ShortcutSheet {
  private readonly deps: ShortcutSheetDeps;
  private readonly backdrop: HTMLDivElement;
  private readonly dialogEl: HTMLDivElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly doneBtn: HTMLButtonElement;
  private readonly gameplayListEl: HTMLDivElement;

  private bindings: Record<GameAction, string>;
  private openState = false;
  private destroyed = false;

  private readonly handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === this.backdrop) {
      this.close();
    }
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handleDialogKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'Tab') {
      const focusables = [this.closeBtn, this.doneBtn];
      const active = document.activeElement;
      const idx = focusables.indexOf(active as HTMLButtonElement);
      event.preventDefault();
      if (event.shiftKey) {
        const prev = idx <= 0 ? focusables[focusables.length - 1] : focusables[idx - 1];
        prev.focus();
      } else {
        const next = idx < 0 || idx >= focusables.length - 1 ? focusables[0] : focusables[idx + 1];
        next.focus();
      }
    }
  };

  public constructor(deps: ShortcutSheetDeps = {}) {
    this.deps = deps;
    this.bindings = { ...PRESET_ARROWS, ...deps.bindings };

    this.backdrop = createEl('div', 'shortcut-sheet-backdrop');
    this.backdrop.dataset.testid = 'shortcut-sheet';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');

    this.dialogEl = createEl('div', 'shortcut-sheet-dialog');
    this.dialogEl.setAttribute('role', 'dialog');
    this.dialogEl.setAttribute('aria-modal', 'true');
    this.dialogEl.setAttribute('aria-labelledby', 'shortcut-sheet-title');

    // Header
    const header = createEl('div', 'shortcut-sheet-header');
    const titleWrap = createEl('div');
    const titleEl = createEl('h2', 'shortcut-sheet-title', 'Keyboard & Controller Shortcuts');
    titleEl.id = 'shortcut-sheet-title';
    const subEl = createEl(
      'p',
      'shortcut-sheet-sub',
      'Press F1 or ? anytime to toggle this reference · Esc to return to stage',
    );
    titleWrap.append(titleEl, subEl);

    this.closeBtn = createEl('button', 'modal-close', '×');
    this.closeBtn.type = 'button';
    this.closeBtn.dataset.testid = 'shortcut-sheet-close';
    this.closeBtn.setAttribute('aria-label', 'Close keyboard shortcuts');
    header.append(titleWrap, this.closeBtn);

    // 4-Section Grid Body
    const body = createEl('div', 'shortcut-sheet-grid');

    // Card 1: Global Hotkeys
    const globalCard = createEl('section', 'shortcut-sheet-card');
    globalCard.appendChild(createEl('h3', 'section-heading', 'Global Hotkeys'));
    const globalList = createEl('div', 'shortcut-sheet-list');
    for (const ref of GLOBAL_HOTKEY_REFERENCE) {
      globalList.appendChild(buildShortcutRow(ref.keys, ref.label));
    }
    globalCard.appendChild(globalList);

    // Card 2: Active Gameplay Controls (synced dynamically)
    const gameplayCard = createEl('section', 'shortcut-sheet-card');
    gameplayCard.appendChild(createEl('h3', 'section-heading', 'Active Gameplay Controls'));
    this.gameplayListEl = createEl('div', 'shortcut-sheet-list');
    this.gameplayListEl.dataset.testid = 'shortcut-sheet-controls';
    gameplayCard.appendChild(this.gameplayListEl);

    // Card 3: Gamepad Mapping
    const gamepadCard = createEl('section', 'shortcut-sheet-card');
    gamepadCard.appendChild(createEl('h3', 'section-heading', 'Gamepad Mapping'));
    const gamepadList = createEl('div', 'shortcut-sheet-list');
    for (const item of GAMEPAD_ROWS) {
      gamepadList.appendChild(buildShortcutRow(item.keys, item.label));
    }
    gamepadCard.appendChild(gamepadList);

    // Card 4: Touch & Stage Reference
    const touchCard = createEl('section', 'shortcut-sheet-card');
    touchCard.appendChild(createEl('h3', 'section-heading', 'Touch & Stage Tools'));
    const touchList = createEl('div', 'shortcut-sheet-list');
    for (const item of TOUCH_TIPS) {
      touchList.appendChild(buildShortcutRow(item.keys, item.label));
    }
    touchCard.appendChild(touchList);

    body.append(globalCard, gameplayCard, gamepadCard, touchCard);

    // Footer
    const footer = createEl('div', 'shortcut-sheet-footer');
    footer.appendChild(
      createEl('span', 'shortcut-sheet-hint', 'Remap keys or switch presets in Hub → Controls'),
    );
    this.doneBtn = createEl('button', 'btn btn-sm btn-primary', 'Done');
    this.doneBtn.type = 'button';
    this.doneBtn.dataset.testid = 'shortcut-sheet-done';
    footer.appendChild(this.doneBtn);

    this.dialogEl.append(header, body, footer);
    this.backdrop.appendChild(this.dialogEl);

    this.backdrop.addEventListener('click', this.handleBackdropClick);
    this.closeBtn.addEventListener('click', this.handleCloseClick);
    this.doneBtn.addEventListener('click', this.handleCloseClick);
    this.dialogEl.addEventListener('keydown', this.handleDialogKeyDown);

    this.renderGameplayControls();
  }

  public getElement(): HTMLElement {
    return this.backdrop;
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(): void {
    if (this.destroyed || this.openState) {
      return;
    }
    this.openState = true;
    this.backdrop.hidden = false;
    this.backdrop.setAttribute('aria-hidden', 'false');
    window.requestAnimationFrame(() => {
      if (!this.destroyed && this.openState) {
        this.backdrop.classList.add('is-open');
        this.closeBtn.focus();
      }
    });
  }

  public close(): void {
    if (this.destroyed || !this.openState) {
      return;
    }
    this.openState = false;
    this.backdrop.classList.remove('is-open');
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');
    this.deps.onClose?.();
  }

  public toggle(): boolean {
    if (this.openState) {
      this.close();
    } else {
      this.open();
    }
    return this.openState;
  }

  public setBindings(bindings: Partial<Record<GameAction, string>>): void {
    if (this.destroyed) {
      return;
    }
    this.bindings = { ...PRESET_ARROWS, ...bindings };
    this.renderGameplayControls();
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.openState = false;
    this.backdrop.removeEventListener('click', this.handleBackdropClick);
    this.closeBtn.removeEventListener('click', this.handleCloseClick);
    this.doneBtn.removeEventListener('click', this.handleCloseClick);
    this.dialogEl.removeEventListener('keydown', this.handleDialogKeyDown);
    this.backdrop.remove();
  }

  private renderGameplayControls(): void {
    const frag = document.createDocumentFragment();
    for (const action of ALL_GAME_ACTIONS) {
      frag.appendChild(
        buildShortcutRow(formatBindingLabel(this.bindings[action]), ACTION_LABELS[action]),
      );
    }
    this.gameplayListEl.replaceChildren(frag);
  }
}
