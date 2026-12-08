/**
 * Event-driven live Input Display HUD for Rogue Soul 1 & 2 Web Edition.
 *
 * Renders a compact 6-keycap medieval overlay (Left, Right, Jump, Drop, Slide,
 * Throw) highlighting active keyboard, gamepad, and touch inputs in real time
 * with ZERO requestAnimationFrame overhead and strictly pointer-events: none.
 *
 * Automatically shifts upward when the on-screen Touch Pad is active so it
 * never overlaps touch clusters, SpeedrunOverlay, or the floating corner dock.
 *
 * Zero innerHTML usage.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { GameAction } from '../core/keyRemapper';

export type InputDisplayAction =
  | 'backwards'
  | 'forwards'
  | 'jump'
  | 'dropDown'
  | 'slide'
  | 'projectile';

export type InputSource = 'keyboard' | 'gamepad' | 'touch';

export interface InputOverlayOptions {
  visible?: boolean;
  touchPadActive?: boolean;
  bindings?: Partial<Record<GameAction, string>>;
  onVisibilityChange?: (visible: boolean) => void;
}

interface KeycapSpec {
  readonly action: InputDisplayAction;
  readonly defaultGlyph: string;
  readonly sublabel: string;
  readonly wide?: boolean;
}

interface KeycapRefs {
  readonly cell: HTMLDivElement;
  readonly glyphEl: HTMLSpanElement;
  readonly sources: Set<InputSource>;
}

const KEYCAP_SPECS: readonly KeycapSpec[] = [
  { action: 'backwards', defaultGlyph: '←', sublabel: 'LEFT' },
  { action: 'forwards', defaultGlyph: '→', sublabel: 'RIGHT' },
  { action: 'jump', defaultGlyph: '↑', sublabel: 'JUMP' },
  { action: 'dropDown', defaultGlyph: '↓', sublabel: 'DROP' },
  { action: 'slide', defaultGlyph: 'Z', sublabel: 'SLIDE', wide: true },
  { action: 'projectile', defaultGlyph: 'X', sublabel: 'THROW', wide: true },
];

const DISPLAY_ACTION_SET = new Set<string>(KEYCAP_SPECS.map((spec) => spec.action));

function isDisplayAction(action: GameAction): action is InputDisplayAction {
  return DISPLAY_ACTION_SET.has(action);
}

function formatKeyCodeGlyph(code: string | undefined, fallback: string): string {
  if (!code || code.trim().length === 0) {
    return fallback;
  }
  switch (code) {
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'Space':
      return 'SPC';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'SHF';
    case 'ControlLeft':
    case 'ControlRight':
      return 'CTL';
    case 'AltLeft':
    case 'AltRight':
      return 'ALT';
    case 'Enter':
    case 'NumpadEnter':
      return 'ENT';
    case 'Tab':
      return 'TAB';
    case 'Backspace':
      return 'BSP';
    case 'Slash':
      return '/';
    case 'Period':
      return '.';
    case 'Comma':
      return ',';
    case 'Semicolon':
      return ';';
    case 'Quote':
      return "'";
    case 'BracketLeft':
      return '[';
    case 'BracketRight':
      return ']';
    default:
      break;
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad')) {
    return `N${code.slice(6).slice(0, 2).toUpperCase()}`;
  }
  return code.slice(0, 3).toUpperCase();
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

export class InputOverlay {
  private readonly root: HTMLDivElement;
  private readonly keycaps = new Map<InputDisplayAction, KeycapRefs>();
  private readonly onVisibilityChange?: (visible: boolean) => void;

  private visible = false;
  private touchPadActive = false;
  private destroyed = false;

  public constructor(opts: InputOverlayOptions = {}) {
    this.onVisibilityChange = opts.onVisibilityChange;

    this.root = createEl('div', 'input-overlay');
    this.root.dataset.testid = 'input-overlay';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.hidden = true;

    const strip = createEl('div', 'input-overlay-strip');

    for (const spec of KEYCAP_SPECS) {
      const cell = createEl(
        'div',
        spec.wide ? 'input-keycap input-keycap--wide' : 'input-keycap',
      );
      cell.dataset.testid = `input-key-${spec.action}`;
      cell.dataset.action = spec.action;

      const glyphEl = createEl('span', 'input-keycap-glyph', spec.defaultGlyph);
      const subEl = createEl('span', 'input-keycap-sub', spec.sublabel);
      cell.append(glyphEl, subEl);
      strip.appendChild(cell);

      this.keycaps.set(spec.action, {
        cell,
        glyphEl,
        sources: new Set<InputSource>(),
      });
    }

    this.root.appendChild(strip);

    if (opts.bindings) {
      this.setBindings(opts.bindings);
    }
    if (opts.touchPadActive) {
      this.setTouchPadActive(true);
    }
    if (opts.visible) {
      this.setVisible(true);
    }
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public setVisible(visible: boolean): void {
    if (this.destroyed || this.visible === visible) {
      return;
    }
    this.visible = visible;
    this.root.hidden = !visible;
    this.root.classList.toggle('is-visible', visible);
    if (!visible) {
      this.clearAll();
    }
    this.onVisibilityChange?.(visible);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggleVisible(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  public setTouchPadActive(active: boolean): void {
    if (this.destroyed || this.touchPadActive === active) {
      return;
    }
    this.touchPadActive = active;
    this.root.classList.toggle('has-touch-pad', active);
  }

  public setBindings(bindings: Partial<Record<GameAction, string>>): void {
    if (this.destroyed) {
      return;
    }
    for (const spec of KEYCAP_SPECS) {
      const refs = this.keycaps.get(spec.action);
      if (!refs) {
        continue;
      }
      refs.glyphEl.textContent = formatKeyCodeGlyph(
        bindings[spec.action],
        spec.defaultGlyph,
      );
    }
  }

  public setActionActive(
    action: GameAction,
    active: boolean,
    source: InputSource = 'keyboard',
  ): void {
    if (this.destroyed || !isDisplayAction(action)) {
      return;
    }
    const refs = this.keycaps.get(action);
    if (!refs) {
      return;
    }
    const wasActive = refs.sources.size > 0;
    if (active) {
      refs.sources.add(source);
    } else {
      refs.sources.delete(source);
    }
    const isNowActive = refs.sources.size > 0;
    if (wasActive !== isNowActive) {
      refs.cell.classList.toggle('is-active', isNowActive);
    }
  }

  public clearSource(source: InputSource): void {
    if (this.destroyed) {
      return;
    }
    for (const refs of this.keycaps.values()) {
      if (refs.sources.delete(source) && refs.sources.size === 0) {
        refs.cell.classList.remove('is-active');
      }
    }
  }

  public clearAll(): void {
    if (this.destroyed) {
      return;
    }
    for (const refs of this.keycaps.values()) {
      if (refs.sources.size > 0) {
        refs.sources.clear();
        refs.cell.classList.remove('is-active');
      }
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.keycaps.clear();
    this.root.remove();
  }
}
