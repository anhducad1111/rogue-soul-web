/**
 * Mocked-DOM unit tests for accessible `ConfirmDialog` (`role="alertdialog"`,
 * `aria-modal="true"`, focus trapping, Escape/backdrop dismissal, and safe
 * focus restoration).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../confirmDialog';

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
  public toggle(token: string, force?: boolean): boolean {
    const next = force ?? !this.set.has(token);
    if (next) {
      this.set.add(token);
    } else {
      this.set.delete(token);
    }
    return next;
  }
}

class MockDomNode {
  public readonly tagName: string;
  public id = '';
  public className = '';
  public textContent: string | null = '';
  public type = '';
  public hidden = false;
  public isConnected = true;
  public parentNode: MockDomNode | null = null;
  public readonly children: MockDomNode[] = [];
  public readonly dataset: Record<string, string> = {};
  public readonly classList = new MockClassList();
  public readonly attributes = new Map<string, string>();
  public readonly listeners = new Map<string, Set<EventHandler>>();
  public focusCalls = 0;
  public blurCalls = 0;
  public removed = false;

  public constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  public setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  public getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  public appendChild(child: MockDomNode): MockDomNode {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  public append(...nodes: MockDomNode[]): void {
    for (const node of nodes) {
      this.appendChild(node);
    }
  }

  public replaceChildren(...nodes: MockDomNode[]): void {
    this.children.length = 0;
    this.append(...nodes);
  }

  public remove(): void {
    this.removed = true;
    this.isConnected = false;
    this.parentNode = null;
  }

  public contains(target: unknown): boolean {
    if (target === this) {
      return true;
    }
    for (const child of this.children) {
      if (child.contains(target)) {
        return true;
      }
    }
    return false;
  }

  public closest(selector: string): MockDomNode | null {
    if (selector === '[aria-hidden="true"]') {
      let cur: MockDomNode | null = this;
      while (cur) {
        if (cur.getAttribute('aria-hidden') === 'true') {
          return cur;
        }
        cur = cur.parentNode;
      }
    }
    return null;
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
    for (const cb of this.listeners.get(event) ?? []) {
      cb(payload);
    }
  }

  public focus(): void {
    this.focusCalls += 1;
    mockDoc.activeElement = this;
  }

  public blur(): void {
    this.blurCalls += 1;
    if (mockDoc.activeElement === this) {
      mockDoc.activeElement = null;
    }
  }

  public findByTestId(testId: string): MockDomNode | null {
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
}

class MockHTMLElement extends MockDomNode {}
class MockSVGElement extends MockDomNode {}

interface MockDocument {
  activeElement: MockDomNode | null;
  createElement: (tag: string) => MockHTMLElement;
  createElementNS: (_ns: string, tag: string) => MockSVGElement;
}

interface MockWindow {
  listeners: Map<string, Set<EventHandler>>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  dispatchKeyDown: (opts: Partial<KeyboardEvent>) => {
    preventDefault: ReturnType<typeof vi.fn>;
    stopPropagation: ReturnType<typeof vi.fn>;
    stopImmediatePropagation: ReturnType<typeof vi.fn>;
  };
}

let mockDoc: MockDocument;
let mockWin: MockWindow;

beforeEach(() => {
  mockDoc = {
    activeElement: null,
    createElement: (tag: string) => new MockHTMLElement(tag),
    createElementNS: (_ns: string, tag: string) => new MockSVGElement(tag),
  };

  const listeners = new Map<string, Set<EventHandler>>();
  mockWin = {
    listeners,
    addEventListener: vi.fn((event: string, cb: EventHandler) => {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      bucket.add(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: EventHandler) => {
      listeners.get(event)?.delete(cb);
    }),
    dispatchKeyDown(opts: Partial<KeyboardEvent>) {
      const evt = {
        key: opts.key ?? '',
        code: opts.code ?? '',
        shiftKey: opts.shiftKey ?? false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        stopImmediatePropagation: vi.fn(),
      };
      for (const cb of [...(listeners.get('keydown') ?? [])]) {
        cb(evt);
      }
      return evt;
    },
  };

  vi.stubGlobal('HTMLElement', MockHTMLElement);
  vi.stubGlobal('SVGElement', MockSVGElement);
  vi.stubGlobal('document', mockDoc);
  vi.stubGlobal('window', mockWin);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ConfirmDialog', () => {
  it('constructs a hidden alertdialog with ARIA modal semantics', () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;
    const panel = backdrop.findByTestId('confirm-dialog')!;

    expect(dialog.isOpen()).toBe(false);
    expect(backdrop.hidden).toBe(true);
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(panel.getAttribute('role')).toBe('alertdialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('aria-labelledby')).toBe('confirm-dialog-title');
    expect(panel.getAttribute('aria-describedby')).toBe('confirm-dialog-message');
    dialog.destroy();
  });

  it('defaults to danger variant and focuses Cancel button to prevent accidental confirmation', async () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;
    const panel = backdrop.findByTestId('confirm-dialog')!;
    const cancelBtn = backdrop.findByTestId('confirm-dialog-cancel')!;
    const confirmBtn = backdrop.findByTestId('confirm-dialog-confirm')!;

    const promise = dialog.confirm({
      title: 'Reset Save',
      message: 'This clears active save data.',
    });

    expect(dialog.isOpen()).toBe(true);
    expect(backdrop.hidden).toBe(false);
    expect(backdrop.getAttribute('aria-hidden')).toBe('false');
    expect(backdrop.classList.contains('is-open')).toBe(true);
    expect(panel.dataset.variant).toBe('danger');
    expect(confirmBtn.className).toBe('btn btn-sm btn-danger');
    expect(mockDoc.activeElement).toBe(cancelBtn);

    cancelBtn.dispatch('click', { target: cancelBtn });
    expect(await promise).toBe(false);
    dialog.destroy();
  });

  it('focuses Confirm button on primary variant and applies custom labels', async () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;
    const panel = backdrop.findByTestId('confirm-dialog')!;
    const cancelBtn = backdrop.findByTestId('confirm-dialog-cancel')!;
    const confirmBtn = backdrop.findByTestId('confirm-dialog-confirm')!;

    const promise = dialog.confirm({
      title: 'Restore Collection',
      message: 'Apply validated collection backup?',
      confirmLabel: 'Restore Now',
      cancelLabel: 'Keep Current',
      variant: 'primary',
    });

    expect(panel.dataset.variant).toBe('primary');
    expect(confirmBtn.className).toBe('btn btn-sm btn-primary');
    expect(confirmBtn.textContent).toBe('Restore Now');
    expect(cancelBtn.textContent).toBe('Keep Current');
    expect(mockDoc.activeElement).toBe(confirmBtn);

    confirmBtn.dispatch('click', { target: confirmBtn });
    expect(await promise).toBe(true);
    expect(dialog.isOpen()).toBe(false);
    dialog.destroy();
  });

  it('dismisses with false on Escape keydown and stops event propagation', async () => {
    const dialog = new ConfirmDialog();
    const promise = dialog.confirm({ title: 'Confirm', message: 'Proceed?' });

    const evt = mockWin.dispatchKeyDown({ key: 'Escape', code: 'Escape' });
    expect(await promise).toBe(false);
    expect(evt.preventDefault).toHaveBeenCalledTimes(1);
    expect(evt.stopPropagation).toHaveBeenCalledTimes(1);
    expect(evt.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(dialog.isOpen()).toBe(false);
    dialog.destroy();
  });

  it('dismisses on backdrop click while ignoring clicks inside the dialog surface', async () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;
    const panel = backdrop.findByTestId('confirm-dialog')!;

    const promise = dialog.confirm({ title: 'Notice', message: 'Backdrop test' });

    // Click inside dialog box must NOT close
    backdrop.dispatch('click', { target: panel });
    expect(dialog.isOpen()).toBe(true);

    // Click directly on backdrop closes with false
    backdrop.dispatch('click', { target: backdrop });
    expect(await promise).toBe(false);
    expect(dialog.isOpen()).toBe(false);
    dialog.destroy();
  });

  it('traps Tab and Shift+Tab focus cyclically between Cancel and Confirm buttons', async () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;
    const cancelBtn = backdrop.findByTestId('confirm-dialog-cancel')!;
    const confirmBtn = backdrop.findByTestId('confirm-dialog-confirm')!;

    const promise = dialog.confirm({ title: 'Trap', message: 'Focus test', variant: 'danger' });
    expect(mockDoc.activeElement).toBe(cancelBtn);

    // Tab forward: Cancel -> Confirm -> Cancel
    const tab1 = mockWin.dispatchKeyDown({ key: 'Tab', shiftKey: false });
    expect(tab1.preventDefault).toHaveBeenCalledTimes(1);
    expect(mockDoc.activeElement).toBe(confirmBtn);

    mockWin.dispatchKeyDown({ key: 'Tab', shiftKey: false });
    expect(mockDoc.activeElement).toBe(cancelBtn);

    // Shift+Tab backward: Cancel -> Confirm -> Cancel
    mockWin.dispatchKeyDown({ key: 'Tab', shiftKey: true });
    expect(mockDoc.activeElement).toBe(confirmBtn);

    mockWin.dispatchKeyDown({ key: 'Tab', shiftKey: true });
    expect(mockDoc.activeElement).toBe(cancelBtn);

    dialog.cancel();
    expect(await promise).toBe(false);
    dialog.destroy();
  });

  it('resolves an active prompt as false when a new confirm() call supersedes it', async () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;
    const confirmBtn = backdrop.findByTestId('confirm-dialog-confirm')!;

    const first = dialog.confirm({ title: 'First', message: 'One' });
    const second = dialog.confirm({ title: 'Second', message: 'Two', variant: 'primary' });

    expect(await first).toBe(false);
    expect(dialog.isOpen()).toBe(true);

    confirmBtn.dispatch('click', { target: confirmBtn });
    expect(await second).toBe(true);
    dialog.destroy();
  });

  it('handles programmatic cancel() cleanly when open or already closed', async () => {
    const dialog = new ConfirmDialog();
    expect(() => dialog.cancel()).not.toThrow();

    const promise = dialog.confirm({ title: 'Cancel Me', message: 'Test' });
    dialog.cancel();
    expect(await promise).toBe(false);
    expect(dialog.isOpen()).toBe(false);
    dialog.destroy();
  });

  it('restores focus to connected visible triggers and skips disconnected or aria-hidden triggers', async () => {
    const dialog = new ConfirmDialog();
    const triggerBtn = new MockHTMLElement('button');
    triggerBtn.focus();

    const p1 = dialog.confirm({ title: 'One', message: 'Restore focus' });
    dialog.cancel();
    await p1;
    expect(mockDoc.activeElement).toBe(triggerBtn);
    expect(triggerBtn.focusCalls).toBe(2);

    // Wrap trigger inside aria-hidden container -> must NOT steal focus into hidden tree
    const hiddenParent = new MockHTMLElement('div');
    hiddenParent.setAttribute('aria-hidden', 'true');
    hiddenParent.appendChild(triggerBtn);
    mockDoc.activeElement = triggerBtn;

    const p2 = dialog.confirm({ title: 'Two', message: 'Hidden ancestor' });
    dialog.cancel();
    await p2;
    expect(triggerBtn.focusCalls).toBe(2);
    dialog.destroy();
  });

  it('cancels pending prompt, removes listeners/element, and stays closed after destroy()', async () => {
    const dialog = new ConfirmDialog();
    const backdrop = dialog.getElement() as unknown as MockHTMLElement;

    const pending = dialog.confirm({ title: 'Pending', message: 'Destroyed while open' });
    dialog.destroy();

    expect(await pending).toBe(false);
    expect(dialog.isOpen()).toBe(false);
    expect(backdrop.removed).toBe(true);
    expect(mockWin.removeEventListener).toHaveBeenCalled();

    // Idempotent second destroy and post-destroy confirm returns false immediately
    expect(() => dialog.destroy()).not.toThrow();
    expect(await dialog.confirm({ title: 'After', message: 'Should not open' })).toBe(false);
    expect(dialog.isOpen()).toBe(false);
  });
});
