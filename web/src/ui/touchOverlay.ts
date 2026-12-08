/**
 * Multi-touch virtual arcade overlay for Rogue Soul 2 Web Edition.
 *
 * Pure UI presentation and pointer-tracking component with zero Ruffle DOM
 * coupling. Emits normalized GameAction press/release callbacks via
 * Pointer Events with per-pointer capture and per-action reference counting.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/touch.css';

import type { GameAction } from '../core/keyRemapper';

export interface TouchOverlayDeps {
  onActionChange: (action: GameAction, pressed: boolean) => void;
}

interface SvgShapeSpec {
  readonly tag: 'path' | 'polyline' | 'line' | 'rect';
  readonly attrs: Readonly<Record<string, string>>;
}

interface SvgIconSpec {
  readonly strokeWidth: string;
  readonly shapes: readonly SvgShapeSpec[];
}

interface TouchButtonSpec {
  readonly action: GameAction;
  readonly label: string;
  readonly ariaLabel: string;
  readonly icon: SvgIconSpec;
  readonly variantClasses?: readonly string[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const HAPTIC_PULSE_MS = 12;

function triggerHapticPulse(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(HAPTIC_PULSE_MS);
    } catch {
      // Ignore vibration rejections on restricted browsers or desktop devices.
    }
  }
}

const ICON_ARROW_LEFT: SvgIconSpec = {
  strokeWidth: '2.4',
  shapes: [{ tag: 'polyline', attrs: { points: '15 18 9 12 15 6' } }],
};

const ICON_ARROW_RIGHT: SvgIconSpec = {
  strokeWidth: '2.4',
  shapes: [{ tag: 'polyline', attrs: { points: '9 18 15 12 9 6' } }],
};

const ICON_ARROW_DOWN: SvgIconSpec = {
  strokeWidth: '2.4',
  shapes: [{ tag: 'polyline', attrs: { points: '6 9 12 15 18 9' } }],
};

const ICON_JUMP: SvgIconSpec = {
  strokeWidth: '2.4',
  shapes: [
    { tag: 'polyline', attrs: { points: '18 15 12 9 6 15' } },
    { tag: 'polyline', attrs: { points: '17 9 12 4 7 9' } },
  ],
};

const ICON_SLIDE: SvgIconSpec = {
  strokeWidth: '2.2',
  shapes: [
    { tag: 'path', attrs: { d: 'M4 17h12l4-4' } },
    { tag: 'polyline', attrs: { points: '16 11 20 13 18 17' } },
    { tag: 'line', attrs: { x1: '4', y1: '12', x2: '11', y2: '12' } },
  ],
};

const ICON_THROW: SvgIconSpec = {
  strokeWidth: '2.2',
  shapes: [
    { tag: 'path', attrs: { d: 'M14.5 4.5L19.5 9.5L9.5 19.5H4.5V14.5L14.5 4.5Z' } },
    { tag: 'line', attrs: { x1: '12', y1: '7', x2: '17', y2: '12' } },
  ],
};

const ICON_PAUSE: SvgIconSpec = {
  strokeWidth: '2.4',
  shapes: [
    { tag: 'rect', attrs: { x: '6', y: '4', width: '4', height: '16', rx: '1' } },
    { tag: 'rect', attrs: { x: '14', y: '4', width: '4', height: '16', rx: '1' } },
  ],
};

function createSvgIcon(spec: SvgIconSpec): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', spec.strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const shape of spec.shapes) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    for (const [attr, value] of Object.entries(shape.attrs)) {
      el.setAttribute(attr, value);
    }
    svg.appendChild(el);
  }
  return svg;
}

const LEFT_CLUSTER_BUTTONS: readonly TouchButtonSpec[] = [
  {
    action: 'backwards',
    label: 'Left',
    ariaLabel: 'Move Left',
    icon: ICON_ARROW_LEFT,
  },
  {
    action: 'forwards',
    label: 'Right',
    ariaLabel: 'Move Right',
    icon: ICON_ARROW_RIGHT,
  },
  {
    action: 'dropDown',
    label: 'Drop / Stomp',
    ariaLabel: 'Drop or Stomp',
    icon: ICON_ARROW_DOWN,
    variantClasses: ['touch-btn--wide'],
  },
];

const RIGHT_CLUSTER_BUTTONS: readonly TouchButtonSpec[] = [
  {
    action: 'slide',
    label: 'Slide',
    ariaLabel: 'Slide',
    icon: ICON_SLIDE,
  },
  {
    action: 'projectile',
    label: 'Throw',
    ariaLabel: 'Throw Projectile',
    icon: ICON_THROW,
    variantClasses: ['touch-btn--accent'],
  },
  {
    action: 'jump',
    label: 'Jump / Glide',
    ariaLabel: 'Jump or Glide',
    icon: ICON_JUMP,
    variantClasses: ['touch-btn--primary', 'touch-btn--wide'],
  },
];

const PAUSE_BUTTON_SPEC: TouchButtonSpec = {
  action: 'pause',
  label: 'Pause',
  ariaLabel: 'Pause Game',
  icon: ICON_PAUSE,
  variantClasses: ['touch-btn--pause'],
};

export class TouchOverlay {
  private readonly deps: TouchOverlayDeps;
  private readonly root: HTMLDivElement;
  private readonly buttons = new Map<GameAction, HTMLButtonElement>();
  private readonly activePointers = new Map<number, GameAction>();
  private readonly actionRefCounts = new Map<GameAction, number>();
  private readonly cleanups: Array<() => void> = [];

  private visible = false;
  private destroyed = false;

  private readonly handleWindowBlur = (): void => {
    this.releaseAll();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.releaseAll();
    }
  };

  public constructor(deps: TouchOverlayDeps) {
    this.deps = deps;

    this.root = document.createElement('div');
    this.root.className = 'touch-overlay';
    this.root.dataset.testid = 'touch-overlay';
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Touch Controls');
    this.root.setAttribute('aria-hidden', 'true');
    this.root.hidden = true;

    const pauseBtn = this.createTouchButton(PAUSE_BUTTON_SPEC);

    const leftCluster = document.createElement('div');
    leftCluster.className = 'touch-cluster touch-cluster--left';
    leftCluster.setAttribute('role', 'group');
    leftCluster.setAttribute('aria-label', 'Movement controls');
    for (const spec of LEFT_CLUSTER_BUTTONS) {
      leftCluster.appendChild(this.createTouchButton(spec));
    }

    const rightCluster = document.createElement('div');
    rightCluster.className = 'touch-cluster touch-cluster--right';
    rightCluster.setAttribute('role', 'group');
    rightCluster.setAttribute('aria-label', 'Action controls');
    for (const spec of RIGHT_CLUSTER_BUTTONS) {
      rightCluster.appendChild(this.createTouchButton(spec));
    }

    this.root.append(pauseBtn, leftCluster, rightCluster);

    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public setVisible(visible: boolean): void {
    if (this.destroyed || this.visible === visible) {
      return;
    }

    if (!visible) {
      this.releaseAll();
    }

    this.visible = visible;
    this.root.hidden = !visible;
    this.root.classList.toggle('is-visible', visible);
    this.root.setAttribute('aria-hidden', String(!visible));
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public releaseAll(): void {
    if (this.activePointers.size === 0 && this.actionRefCounts.size === 0) {
      return;
    }

    const activeActions = Array.from(this.actionRefCounts.keys());
    this.activePointers.clear();
    this.actionRefCounts.clear();

    for (const button of this.buttons.values()) {
      button.classList.remove('is-pressed');
      button.setAttribute('aria-pressed', 'false');
    }

    for (const action of activeActions) {
      this.deps.onActionChange(action, false);
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.releaseAll();
    this.destroyed = true;
    this.visible = false;

    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.buttons.clear();
    this.root.remove();
  }

  private createTouchButton(spec: TouchButtonSpec): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'touch-btn';
    if (spec.variantClasses) {
      button.classList.add(...spec.variantClasses);
    }
    button.dataset.testid = `touch-btn-${spec.action}`;
    button.dataset.action = spec.action;
    button.setAttribute('aria-label', spec.ariaLabel);
    button.setAttribute('aria-pressed', 'false');
    button.tabIndex = -1;
    button.draggable = false;

    const rippleEl = document.createElement('span');
    rippleEl.className = 'touch-btn-ripple';
    rippleEl.setAttribute('aria-hidden', 'true');

    const iconWrap = document.createElement('span');
    iconWrap.className = 'touch-btn-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.appendChild(createSvgIcon(spec.icon));

    const labelEl = document.createElement('span');
    labelEl.className = 'touch-btn-label';
    labelEl.textContent = spec.label;

    button.append(rippleEl, iconWrap, labelEl);
    this.buttons.set(spec.action, button);

    const onRippleAnimationEnd = (): void => {
      rippleEl.classList.remove('is-rippling');
    };
    rippleEl.addEventListener('animationend', onRippleAnimationEnd);

    const onPointerDown = (event: PointerEvent): void => {
      if (this.destroyed || !this.visible) {
        return;
      }
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (typeof button.setPointerCapture === 'function') {
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic or already-ended pointers may reject pointer capture.
        }
      }

      const rect = button.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const localX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
        const localY = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
        rippleEl.style.left = `${localX}px`;
        rippleEl.style.top = `${localY}px`;
        rippleEl.classList.remove('is-rippling');
        void rippleEl.offsetWidth;
        rippleEl.classList.add('is-rippling');
      }

      this.pressPointer(event.pointerId, spec.action);
    };

    const onPointerEnd = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      this.releasePointer(event.pointerId);
    };

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    button.addEventListener('pointerdown', onPointerDown);
    button.addEventListener('pointerup', onPointerEnd);
    button.addEventListener('pointercancel', onPointerEnd);
    button.addEventListener('lostpointercapture', onPointerEnd);
    button.addEventListener('contextmenu', onContextMenu);

    this.cleanups.push(() => {
      rippleEl.removeEventListener('animationend', onRippleAnimationEnd);
      button.removeEventListener('pointerdown', onPointerDown);
      button.removeEventListener('pointerup', onPointerEnd);
      button.removeEventListener('pointercancel', onPointerEnd);
      button.removeEventListener('lostpointercapture', onPointerEnd);
      button.removeEventListener('contextmenu', onContextMenu);
    });

    return button;
  }

  private pressPointer(pointerId: number, action: GameAction): void {
    const existingAction = this.activePointers.get(pointerId);
    if (existingAction === action) {
      return;
    }
    if (existingAction !== undefined) {
      this.releasePointer(pointerId);
    }

    this.activePointers.set(pointerId, action);
    const nextCount = (this.actionRefCounts.get(action) ?? 0) + 1;
    this.actionRefCounts.set(action, nextCount);

    if (nextCount === 1) {
      const button = this.buttons.get(action);
      if (button) {
        button.classList.add('is-pressed');
        button.setAttribute('aria-pressed', 'true');
      }
      triggerHapticPulse();
      this.deps.onActionChange(action, true);
    }
  }

  private releasePointer(pointerId: number): void {
    const action = this.activePointers.get(pointerId);
    if (action === undefined) {
      return;
    }

    this.activePointers.delete(pointerId);
    const currentCount = this.actionRefCounts.get(action) ?? 0;
    const nextCount = Math.max(0, currentCount - 1);

    if (nextCount === 0) {
      this.actionRefCounts.delete(action);
      const button = this.buttons.get(action);
      if (button) {
        button.classList.remove('is-pressed');
        button.setAttribute('aria-pressed', 'false');
      }
      this.deps.onActionChange(action, false);
    } else {
      this.actionRefCounts.set(action, nextCount);
    }
  }
}
