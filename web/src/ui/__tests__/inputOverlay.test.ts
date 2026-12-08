/**
 * Mocked-DOM unit tests for event-driven `InputOverlay` (zero-RAF keycap
 * highlights, multi-source reference counting, touch-pad shift, live binding
 * glyph formatting, and clean teardown).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputOverlay } from '../inputOverlay';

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

class MockElement {
  public readonly tagName: string;
  public className = '';
  public textContent: string | null = '';
  public hidden = false;
  public removed = false;
  public readonly children: MockElement[] = [];
  public readonly dataset: Record<string, string> = {};
  public readonly classList = new MockClassList();
  public readonly attributes = new Map<string, string>();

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
}

let rafSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  rafSpy = vi.fn();
  vi.stubGlobal('document', {
    createElement: (tag: string) => new MockElement(tag),
  });
  vi.stubGlobal('window', {
    requestAnimationFrame: rafSpy,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('InputOverlay', () => {
  it('constructs a hidden 6-keycap strip with aria-hidden="true" and zero RAF calls', () => {
    const overlay = new InputOverlay();
    const root = overlay.getElement() as unknown as MockElement;

    expect(overlay.isVisible()).toBe(false);
    expect(root.hidden).toBe(true);
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.findByTestId('input-key-backwards')?.children[0].textContent).toBe('←');
    expect(root.findByTestId('input-key-forwards')?.children[0].textContent).toBe('→');
    expect(root.findByTestId('input-key-jump')?.children[0].textContent).toBe('↑');
    expect(root.findByTestId('input-key-dropDown')?.children[0].textContent).toBe('↓');
    expect(root.findByTestId('input-key-slide')?.children[0].textContent).toBe('Z');
    expect(root.findByTestId('input-key-projectile')?.children[0].textContent).toBe('X');
    expect(rafSpy).not.toHaveBeenCalled();
    overlay.destroy();
  });

  it('applies initial visible, touchPadActive, bindings options and notifies onVisibilityChange', () => {
    const onVisibilityChange = vi.fn();
    const overlay = new InputOverlay({
      visible: true,
      touchPadActive: true,
      bindings: { jump: 'Space', slide: 'ShiftLeft', projectile: 'KeyE' },
      onVisibilityChange,
    });
    const root = overlay.getElement() as unknown as MockElement;

    expect(overlay.isVisible()).toBe(true);
    expect(root.hidden).toBe(false);
    expect(root.classList.contains('is-visible')).toBe(true);
    expect(root.classList.contains('has-touch-pad')).toBe(true);
    expect(root.findByTestId('input-key-jump')?.children[0].textContent).toBe('SPC');
    expect(root.findByTestId('input-key-slide')?.children[0].textContent).toBe('SHF');
    expect(root.findByTestId('input-key-projectile')?.children[0].textContent).toBe('E');
    expect(onVisibilityChange).toHaveBeenCalledWith(true);
    overlay.destroy();
  });

  it('formats standard, modifier, punctuation, digit, numpad, and fallback key codes into glyphs', () => {
    const overlay = new InputOverlay();
    const root = overlay.getElement() as unknown as MockElement;

    overlay.setBindings({
      backwards: 'KeyA',
      forwards: 'Digit9',
      jump: 'NumpadAdd',
      dropDown: 'ControlRight',
      slide: 'Slash',
      projectile: 'F12',
    });
    expect(root.findByTestId('input-key-backwards')?.children[0].textContent).toBe('A');
    expect(root.findByTestId('input-key-forwards')?.children[0].textContent).toBe('9');
    expect(root.findByTestId('input-key-jump')?.children[0].textContent).toBe('NAD');
    expect(root.findByTestId('input-key-dropDown')?.children[0].textContent).toBe('CTL');
    expect(root.findByTestId('input-key-slide')?.children[0].textContent).toBe('/');
    expect(root.findByTestId('input-key-projectile')?.children[0].textContent).toBe('F12');

    overlay.setBindings({
      backwards: 'AltLeft',
      forwards: 'Enter',
      jump: 'Tab',
      dropDown: 'Backspace',
      slide: 'BracketLeft',
      projectile: '   ', // falls back to default glyph 'X'
    });
    expect(root.findByTestId('input-key-backwards')?.children[0].textContent).toBe('ALT');
    expect(root.findByTestId('input-key-forwards')?.children[0].textContent).toBe('ENT');
    expect(root.findByTestId('input-key-jump')?.children[0].textContent).toBe('TAB');
    expect(root.findByTestId('input-key-dropDown')?.children[0].textContent).toBe('BSP');
    expect(root.findByTestId('input-key-slide')?.children[0].textContent).toBe('[');
    expect(root.findByTestId('input-key-projectile')?.children[0].textContent).toBe('X');
    overlay.destroy();
  });

  it('ref-counts simultaneous keyboard, gamepad, and touch presses on the same keycap', () => {
    const overlay = new InputOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockElement;
    const jumpCap = root.findByTestId('input-key-jump')!;

    overlay.setActionActive('jump', true, 'keyboard');
    overlay.setActionActive('jump', true, 'gamepad');
    overlay.setActionActive('jump', true, 'touch');
    expect(jumpCap.classList.contains('is-active')).toBe(true);

    // Releasing keyboard and gamepad keeps keycap active while touch is still held
    overlay.setActionActive('jump', false, 'keyboard');
    overlay.setActionActive('jump', false, 'gamepad');
    expect(jumpCap.classList.contains('is-active')).toBe(true);

    overlay.setActionActive('jump', false, 'touch');
    expect(jumpCap.classList.contains('is-active')).toBe(false);
    overlay.destroy();
  });

  it('ignores non-display actions like pause and confirm safely', () => {
    const overlay = new InputOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockElement;

    expect(() => overlay.setActionActive('pause', true, 'keyboard')).not.toThrow();
    expect(() => overlay.setActionActive('confirm', true, 'gamepad')).not.toThrow();
    for (const action of ['backwards', 'forwards', 'jump', 'dropDown', 'slide', 'projectile']) {
      expect(root.findByTestId(`input-key-${action}`)?.classList.contains('is-active')).toBe(false);
    }
    overlay.destroy();
  });

  it('clears only the targeted input source on clearSource()', () => {
    const overlay = new InputOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockElement;
    const fwdCap = root.findByTestId('input-key-forwards')!;
    const slideCap = root.findByTestId('input-key-slide')!;

    overlay.setActionActive('forwards', true, 'keyboard');
    overlay.setActionActive('forwards', true, 'gamepad');
    overlay.setActionActive('slide', true, 'keyboard');

    overlay.clearSource('keyboard');
    expect(fwdCap.classList.contains('is-active')).toBe(true);
    expect(slideCap.classList.contains('is-active')).toBe(false);

    overlay.clearSource('gamepad');
    expect(fwdCap.classList.contains('is-active')).toBe(false);
    overlay.destroy();
  });

  it('clears all active keycaps on clearAll() and when hidden via setVisible(false) / toggleVisible()', () => {
    const overlay = new InputOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockElement;
    const jumpCap = root.findByTestId('input-key-jump')!;
    const throwCap = root.findByTestId('input-key-projectile')!;

    overlay.setActionActive('jump', true, 'keyboard');
    overlay.setActionActive('projectile', true, 'touch');
    overlay.clearAll();
    expect(jumpCap.classList.contains('is-active')).toBe(false);
    expect(throwCap.classList.contains('is-active')).toBe(false);

    overlay.setActionActive('jump', true, 'gamepad');
    expect(overlay.toggleVisible()).toBe(false);
    expect(root.hidden).toBe(true);
    expect(jumpCap.classList.contains('is-active')).toBe(false);
    expect(overlay.toggleVisible()).toBe(true);
    overlay.destroy();
  });

  it('toggles .has-touch-pad idempotently via setTouchPadActive()', () => {
    const overlay = new InputOverlay();
    const root = overlay.getElement() as unknown as MockElement;

    overlay.setTouchPadActive(true);
    overlay.setTouchPadActive(true);
    expect(root.classList.contains('has-touch-pad')).toBe(true);

    overlay.setTouchPadActive(false);
    overlay.setTouchPadActive(false);
    expect(root.classList.contains('has-touch-pad')).toBe(false);
    overlay.destroy();
  });

  it('removes root element and ignores all subsequent operations after destroy()', () => {
    const overlay = new InputOverlay({ visible: true });
    const root = overlay.getElement() as unknown as MockElement;

    overlay.destroy();
    expect(root.removed).toBe(true);
    expect(() => overlay.destroy()).not.toThrow();
    expect(() => overlay.setVisible(false)).not.toThrow();
    expect(() => overlay.setTouchPadActive(true)).not.toThrow();
    expect(() => overlay.setBindings({ jump: 'KeyW' })).not.toThrow();
    expect(() => overlay.setActionActive('jump', true, 'keyboard')).not.toThrow();
    expect(() => overlay.clearSource('keyboard')).not.toThrow();
    expect(() => overlay.clearAll()).not.toThrow();
  });
});
