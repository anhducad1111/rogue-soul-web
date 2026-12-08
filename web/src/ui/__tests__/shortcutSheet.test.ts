/**
 * Mocked-DOM unit tests for `ShortcutSheet` (`F1` / `?` accessible keyboard,
 * gamepad & touch shortcut reference modal).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLOBAL_HOTKEY_REFERENCE } from '../../core/hotkeys';
import { ALL_GAME_ACTIONS } from '../../core/keyRemapper';
import { ShortcutSheet } from '../shortcutSheet';

type EventHandler = (event: unknown) => void;

class MockClassList {
  private readonly set = new Set<string>();
  public add(...tokens: string[]): void {
    for (const t of tokens) {
      this.set.add(t);
    }
  }
  public remove(...tokens: string[]): void {
    for (const t of tokens) {
      this.set.delete(t);
    }
  }
  public contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockFragment {
  public readonly isFragment = true;
  public readonly children: MockElement[] = [];
  public appendChild(node: MockElement): MockElement {
    this.children.push(node);
    return node;
  }
}

class MockElement {
  public readonly tagName: string;
  public id = '';
  public className = '';
  public textContent: string | null = '';
  public type = '';
  public hidden = false;
  public removed = false;
  public focusCalls = 0;
  public readonly children: MockElement[] = [];
  public readonly dataset: Record<string, string> = {};
  public readonly classList = new MockClassList();
  public readonly attributes = new Map<string, string>();
  public readonly listeners = new Map<string, Set<EventHandler>>();

  public constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  public setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  public getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  public appendChild(child: MockElement): MockElement {
    this.children.push(child);
    return child;
  }

  public append(...nodes: MockElement[]): void {
    for (const node of nodes) {
      this.appendChild(node);
    }
  }

  public replaceChildren(...nodes: Array<MockElement | MockFragment>): void {
    this.children.length = 0;
    for (const node of nodes) {
      if ('isFragment' in node && node.isFragment) {
        this.children.push(...node.children);
      } else {
        this.children.push(node as MockElement);
      }
    }
  }

  public addEventListener(event: string, cb: EventHandler): void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(cb);
  }

  public removeEventListener(event: string, cb: EventHandler): void {
    this.listeners.get(event)?.delete(cb);
  }

  public dispatch(event: string, payload: unknown): void {
    for (const cb of [...(this.listeners.get(event) ?? [])]) {
      cb(payload);
    }
  }

  public focus(): void {
    this.focusCalls += 1;
    mockDoc.activeElement = this;
  }

  public remove(): void {
    this.removed = true;
  }

  public findByTestId(testId: string): MockElement | null {
    if (this.dataset.testid === testId) {
      return this;
    }
    for (const child of this.children) {
      const hit = child.findByTestId(testId);
      if (hit) {
        return hit;
      }
    }
    return null;
  }

  public findAllByClass(cls: string): MockElement[] {
    const out: MockElement[] = [];
    if (this.className.split(' ').includes(cls)) {
      out.push(this);
    }
    for (const child of this.children) {
      out.push(...child.findAllByClass(cls));
    }
    return out;
  }
}

let mockDoc: {
  activeElement: MockElement | null;
  createElement: (tag: string) => MockElement;
  createDocumentFragment: () => MockFragment;
};
let rafCallbacks: FrameRequestCallback[];

function flushRaf(): void {
  const queue = [...rafCallbacks];
  rafCallbacks.length = 0;
  for (const cb of queue) {
    cb(16);
  }
}

beforeEach(() => {
  rafCallbacks = [];
  mockDoc = {
    activeElement: null,
    createElement: (tag: string) => new MockElement(tag),
    createDocumentFragment: () => new MockFragment(),
  };

  vi.stubGlobal('document', mockDoc);
  vi.stubGlobal('window', {
    requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ShortcutSheet', () => {
  it('constructs a hidden ARIA dialog with all 4 sections and 11 global hotkey rows', () => {
    const sheet = new ShortcutSheet();
    const backdrop = sheet.getElement() as unknown as MockElement;
    const dialog = backdrop.children[0];
    const cards = backdrop.findAllByClass('shortcut-sheet-card');
    const controlsList = backdrop.findByTestId('shortcut-sheet-controls')!;

    expect(sheet.isOpen()).toBe(false);
    expect(backdrop.hidden).toBe(true);
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('shortcut-sheet-title');
    expect(cards).toHaveLength(4);
    // Card 1: Global Hotkeys
    expect(cards[0].findAllByClass('shortcut-sheet-row')).toHaveLength(
      GLOBAL_HOTKEY_REFERENCE.length,
    );
    // Card 2: Gameplay Controls (8 actions)
    expect(controlsList.children).toHaveLength(ALL_GAME_ACTIONS.length);
    // Card 3: Gamepad Mapping (6 rows), Card 4: Touch & Stage Tools (4 rows)
    expect(cards[2].findAllByClass('shortcut-sheet-row')).toHaveLength(6);
    expect(cards[3].findAllByClass('shortcut-sheet-row')).toHaveLength(4);
    sheet.destroy();
  });

  it('opens cleanly, focuses close button on RAF, and ignores duplicate open() calls', () => {
    const sheet = new ShortcutSheet();
    const backdrop = sheet.getElement() as unknown as MockElement;
    const closeBtn = backdrop.findByTestId('shortcut-sheet-close')!;

    sheet.open();
    sheet.open(); // duplicate must be ignored
    expect(sheet.isOpen()).toBe(true);
    expect(backdrop.hidden).toBe(false);
    expect(backdrop.getAttribute('aria-hidden')).toBe('false');
    expect(rafCallbacks).toHaveLength(1);

    flushRaf();
    expect(backdrop.classList.contains('is-open')).toBe(true);
    expect(mockDoc.activeElement).toBe(closeBtn);
    expect(closeBtn.focusCalls).toBe(1);
    sheet.destroy();
  });

  it('closes via close button, Done button, and close() while invoking onClose once', () => {
    const onClose = vi.fn();
    const sheet = new ShortcutSheet({ onClose });
    const backdrop = sheet.getElement() as unknown as MockElement;
    const closeBtn = backdrop.findByTestId('shortcut-sheet-close')!;
    const doneBtn = backdrop.findByTestId('shortcut-sheet-done')!;

    sheet.open();
    flushRaf();
    closeBtn.dispatch('click', {});
    expect(sheet.isOpen()).toBe(false);
    expect(backdrop.hidden).toBe(true);
    expect(backdrop.classList.contains('is-open')).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Second close while already closed does not re-fire onClose
    sheet.close();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Done button also closes cleanly
    sheet.open();
    doneBtn.dispatch('click', {});
    expect(sheet.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
    sheet.destroy();
  });

  it('toggles open/closed state cleanly via toggle()', () => {
    const sheet = new ShortcutSheet();
    expect(sheet.toggle()).toBe(true);
    expect(sheet.isOpen()).toBe(true);
    expect(sheet.toggle()).toBe(false);
    expect(sheet.isOpen()).toBe(false);
    sheet.destroy();
  });

  it('syncs and formats live gameplay keybindings via setBindings()', () => {
    const sheet = new ShortcutSheet({
      bindings: {
        backwards: 'KeyA',
        forwards: 'KeyD',
        jump: 'Space',
        dropDown: 'Digit2',
        slide: 'ShiftLeft',
        projectile: 'ControlRight',
        pause: 'AltLeft',
        confirm: 'NumpadEnter',
      },
    });
    const backdrop = sheet.getElement() as unknown as MockElement;
    const controlsList = backdrop.findByTestId('shortcut-sheet-controls')!;
    const readKeys = () => controlsList.children.map((row) => row.children[0].textContent);

    expect(readKeys()).toEqual(['D', 'A', 'Space', '2', 'Shift', 'Ctrl', 'Alt', 'Enter']);

    sheet.setBindings({
      forwards: 'ArrowRight',
      backwards: 'ArrowLeft',
      jump: 'ArrowUp',
      dropDown: 'ArrowDown',
      slide: 'F12',
      projectile: '   ',
    });
    expect(readKeys().slice(0, 6)).toEqual(['→ Right', '← Left', '↑ Up', '↓ Down', 'F12', '—']);
    sheet.destroy();
  });

  it('dismisses on Escape keydown and backdrop click while ignoring clicks inside dialog', () => {
    const onClose = vi.fn();
    const sheet = new ShortcutSheet({ onClose });
    const backdrop = sheet.getElement() as unknown as MockElement;
    const dialog = backdrop.children[0];

    sheet.open();
    const escEvt = {
      key: 'Escape',
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };
    dialog.dispatch('keydown', escEvt);
    expect(sheet.isOpen()).toBe(false);
    expect(escEvt.preventDefault).toHaveBeenCalledTimes(1);
    expect(escEvt.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Click inside dialog stays open; click on backdrop closes
    sheet.open();
    backdrop.dispatch('click', { target: dialog });
    expect(sheet.isOpen()).toBe(true);
    backdrop.dispatch('click', { target: backdrop });
    expect(sheet.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
    sheet.destroy();
  });

  it('traps Tab and Shift+Tab focus cyclically between close and Done buttons', () => {
    const sheet = new ShortcutSheet();
    const backdrop = sheet.getElement() as unknown as MockElement;
    const dialog = backdrop.children[0];
    const closeBtn = backdrop.findByTestId('shortcut-sheet-close')!;
    const doneBtn = backdrop.findByTestId('shortcut-sheet-done')!;

    sheet.open();
    flushRaf();
    expect(mockDoc.activeElement).toBe(closeBtn);

    const tab1 = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    dialog.dispatch('keydown', tab1);
    expect(tab1.preventDefault).toHaveBeenCalledTimes(1);
    expect(mockDoc.activeElement).toBe(doneBtn);

    dialog.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault: vi.fn() });
    expect(mockDoc.activeElement).toBe(closeBtn);

    dialog.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault: vi.fn() });
    expect(mockDoc.activeElement).toBe(doneBtn);

    dialog.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault: vi.fn() });
    expect(mockDoc.activeElement).toBe(closeBtn);
    sheet.destroy();
  });

  it('skips deferred RAF focus when closed before the frame fires', () => {
    const sheet = new ShortcutSheet();
    const backdrop = sheet.getElement() as unknown as MockElement;
    const closeBtn = backdrop.findByTestId('shortcut-sheet-close')!;

    sheet.open();
    sheet.close();
    flushRaf();

    expect(backdrop.classList.contains('is-open')).toBe(false);
    expect(closeBtn.focusCalls).toBe(0);
    sheet.destroy();
  });

  it('ignores keydown events while closed', () => {
    const onClose = vi.fn();
    const sheet = new ShortcutSheet({ onClose });
    const dialog = (sheet.getElement() as unknown as MockElement).children[0];
    const escEvt = { key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() };

    dialog.dispatch('keydown', escEvt);
    expect(escEvt.preventDefault).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    sheet.destroy();
  });

  it('removes listeners and element idempotently on destroy() and ignores post-destroy calls', () => {
    const sheet = new ShortcutSheet();
    const backdrop = sheet.getElement() as unknown as MockElement;

    sheet.destroy();
    expect(backdrop.removed).toBe(true);
    expect(() => sheet.destroy()).not.toThrow();

    sheet.open();
    expect(sheet.isOpen()).toBe(false);
    expect(() => sheet.setBindings({ jump: 'KeyW' })).not.toThrow();
    expect(() => sheet.close()).not.toThrow();
  });
});
