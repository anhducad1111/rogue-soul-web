/**
 * Accessible dark medieval confirmation modal dialog (`role="alertdialog"`,
 * `aria-modal="true"`) with keyboard focus trapping and Escape dismissal.
 *
 * Strictly zero innerHTML usage; all DOM and SVG icons are built with
 * createElement / createElementNS.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type ConfirmDialogVariant = 'danger' | 'primary';

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmDialogVariant;
}

interface SvgShapeSpec {
  readonly tag: 'path' | 'line' | 'circle' | 'polygon';
  readonly attrs: Readonly<Record<string, string>>;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const SHAPES_WARN: readonly SvgShapeSpec[] = [
  {
    tag: 'path',
    attrs: {
      d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z',
    },
  },
  { tag: 'line', attrs: { x1: '12', y1: '9', x2: '12', y2: '13' } },
  { tag: 'line', attrs: { x1: '12', y1: '17', x2: '12.01', y2: '17' } },
];

const SHAPES_SHIELD: readonly SvgShapeSpec[] = [
  { tag: 'path', attrs: { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z' } },
  { tag: 'path', attrs: { d: 'm9 12 2 2 4-4' } },
];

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

function createSvgIcon(shapes: readonly SvgShapeSpec[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    for (const [attr, value] of Object.entries(shape.attrs)) {
      el.setAttribute(attr, value);
    }
    svg.appendChild(el);
  }
  return svg;
}

export class ConfirmDialog {
  private readonly backdropEl: HTMLDivElement;
  private readonly dialogEl: HTMLDivElement;
  private readonly iconEl: HTMLSpanElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly messageEl: HTMLParagraphElement;
  private readonly cancelBtn: HTMLButtonElement;
  private readonly confirmBtn: HTMLButtonElement;

  private openState = false;
  private destroyed = false;
  private pendingResolve: ((accepted: boolean) => void) | null = null;
  private previousFocus: Element | null = null;

  private readonly handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === this.backdropEl) {
      this.finish(false);
    }
  };

  private readonly handleCancelClick = (): void => {
    this.finish(false);
  };

  private readonly handleConfirmClick = (): void => {
    this.finish(true);
  };

  private readonly handleWindowKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) {
      return;
    }

    if (event.code === 'Escape' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.finish(false);
      return;
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      const focusables: readonly HTMLButtonElement[] = [this.cancelBtn, this.confirmBtn];
      const currentIdx = focusables.indexOf(document.activeElement as HTMLButtonElement);
      const nextIdx = event.shiftKey
        ? currentIdx <= 0
          ? focusables.length - 1
          : currentIdx - 1
        : currentIdx === focusables.length - 1
          ? 0
          : currentIdx + 1;
      focusables[nextIdx]?.focus();
    }
  };

  public constructor() {
    this.backdropEl = createEl('div', 'confirm-dialog-backdrop');
    this.backdropEl.dataset.testid = 'confirm-dialog-backdrop';
    this.backdropEl.hidden = true;
    this.backdropEl.setAttribute('aria-hidden', 'true');

    this.dialogEl = createEl('div', 'confirm-dialog');
    this.dialogEl.dataset.testid = 'confirm-dialog';
    this.dialogEl.setAttribute('role', 'alertdialog');
    this.dialogEl.setAttribute('aria-modal', 'true');
    this.dialogEl.setAttribute('aria-labelledby', 'confirm-dialog-title');
    this.dialogEl.setAttribute('aria-describedby', 'confirm-dialog-message');

    const header = createEl('div', 'confirm-dialog-header');
    this.iconEl = createEl('span', 'confirm-dialog-icon');
    this.iconEl.setAttribute('aria-hidden', 'true');
    this.iconEl.appendChild(createSvgIcon(SHAPES_WARN));

    this.titleEl = createEl('h3', 'confirm-dialog-title');
    this.titleEl.id = 'confirm-dialog-title';
    header.append(this.iconEl, this.titleEl);

    this.messageEl = createEl('p', 'confirm-dialog-message');
    this.messageEl.id = 'confirm-dialog-message';

    const footer = createEl('div', 'confirm-dialog-footer');
    this.cancelBtn = createEl('button', 'btn btn-sm btn-ghost', 'Cancel');
    this.cancelBtn.type = 'button';
    this.cancelBtn.dataset.testid = 'confirm-dialog-cancel';

    this.confirmBtn = createEl('button', 'btn btn-sm btn-danger', 'Confirm');
    this.confirmBtn.type = 'button';
    this.confirmBtn.dataset.testid = 'confirm-dialog-confirm';

    footer.append(this.cancelBtn, this.confirmBtn);
    this.dialogEl.append(header, this.messageEl, footer);
    this.backdropEl.appendChild(this.dialogEl);

    this.backdropEl.addEventListener('click', this.handleBackdropClick);
    this.cancelBtn.addEventListener('click', this.handleCancelClick);
    this.confirmBtn.addEventListener('click', this.handleConfirmClick);
  }

  public getElement(): HTMLElement {
    return this.backdropEl;
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public confirm(opts: ConfirmDialogOptions): Promise<boolean> {
    if (this.destroyed) {
      return Promise.resolve(false);
    }

    if (this.pendingResolve !== null) {
      this.finish(false);
    }

    const variant: ConfirmDialogVariant = opts.variant ?? 'danger';
    this.previousFocus = document.activeElement;

    this.titleEl.textContent = opts.title;
    this.messageEl.textContent = opts.message;
    this.cancelBtn.textContent = opts.cancelLabel ?? 'Cancel';
    this.confirmBtn.textContent = opts.confirmLabel ?? 'Confirm';

    this.dialogEl.dataset.variant = variant;
    this.iconEl.replaceChildren(
      createSvgIcon(variant === 'danger' ? SHAPES_WARN : SHAPES_SHIELD),
    );
    this.confirmBtn.className =
      variant === 'danger' ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-primary';

    this.openState = true;
    this.backdropEl.hidden = false;
    this.backdropEl.setAttribute('aria-hidden', 'false');
    this.backdropEl.classList.add('is-open');

    window.addEventListener('keydown', this.handleWindowKeyDown, true);

    // Focus Cancel on destructive prompts to prevent accidental Enter confirmation.
    const initialTarget = variant === 'danger' ? this.cancelBtn : this.confirmBtn;
    initialTarget.focus();

    return new Promise<boolean>((resolve) => {
      this.pendingResolve = resolve;
    });
  }

  public cancel(): void {
    if (this.openState) {
      this.finish(false);
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    if (this.openState) {
      this.finish(false);
    }
    window.removeEventListener('keydown', this.handleWindowKeyDown, true);
    this.backdropEl.removeEventListener('click', this.handleBackdropClick);
    this.cancelBtn.removeEventListener('click', this.handleCancelClick);
    this.confirmBtn.removeEventListener('click', this.handleConfirmClick);
    this.backdropEl.remove();
  }

  private finish(accepted: boolean): void {
    const resolve = this.pendingResolve;
    this.pendingResolve = null;

    if (this.openState) {
      const activeEl = document.activeElement;
      if (
        (activeEl instanceof HTMLElement || activeEl instanceof SVGElement) &&
        this.backdropEl.contains(activeEl)
      ) {
        activeEl.blur();
      }
      this.openState = false;
      this.backdropEl.classList.remove('is-open');
      this.backdropEl.setAttribute('aria-hidden', 'true');
      this.backdropEl.hidden = true;
      window.removeEventListener('keydown', this.handleWindowKeyDown, true);

      const restoreTarget = this.previousFocus;
      this.previousFocus = null;
      if (
        restoreTarget instanceof HTMLElement &&
        restoreTarget.isConnected &&
        restoreTarget.closest('[aria-hidden="true"]') === null
      ) {
        restoreTarget.focus();
      }
    }

    resolve?.(accepted);
  }
}
