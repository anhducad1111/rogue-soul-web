/**
 * Save Manager, 3-Slot Profile Switcher, Sandbox Presets & Live Inspector modal
 * for Rogue Soul 2.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { CODEX, type SkinCategory } from '../core/gameData';
import {
  applySavePatchToBundle,
  buildPresetSaveBundle,
  type CustomSavePatch,
  type SavePresetId,
} from '../core/saveBuilder';
import {
  deriveDefaultStoragePrefix,
  inspectRuffleSaves,
  type RogueSoul2SaveSummary,
} from '../core/saveInspector';
import {
  type SaveSlotId,
  type SaveSlotManager,
  type SaveSlotMeta,
} from '../core/slotManager';
import {
  exportRuffleSaveBundle,
  validateSaveBackupBundle,
} from '../core/solCodec';

export interface SaveModalDeps {
  swfPathname: string;
  slotManager: SaveSlotManager;
  onReloadRequired: () => Promise<void>;
  onSaveUpdated: (summary: RogueSoul2SaveSummary) => void;
  onSlotChanged?: (slotId: SaveSlotId) => void;
  onToast: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface SkillDescriptor {
  id: string;
  label: string;
}

interface PresetDescriptor {
  id: SavePresetId;
  label: string;
  detail: string;
}

interface SlotButtonEntry {
  button: HTMLButtonElement;
  forceDisabled: boolean;
}

const SKILL_CATALOG: readonly SkillDescriptor[] = [
  { id: 'stomp', label: 'Stomp' },
  { id: 'doubleJump', label: 'Double Jump' },
  { id: 'glide', label: 'Glide' },
  { id: 'runWall', label: 'Wall Run' },
  { id: 'lockpick', label: 'Lockpick' },
  { id: 'swing', label: 'Swing' },
];

const SAVE_PRESETS: readonly PresetDescriptor[] = [
  {
    id: 'fresh',
    label: 'Fresh Start',
    detail: 'Clean 0% campaign reset',
  },
  {
    id: 'allSkills',
    label: 'All Skills (Zone 6)',
    detail: 'All parkour skills, 25k Soulons, 30 ★',
  },
  {
    id: 'bossRush',
    label: 'Boss Rush / Arena',
    detail: 'All zones, 5 Arenas, maxed upgrades',
  },
  {
    id: 'survival',
    label: 'Survival Mode',
    detail: 'Survival unlocked, Black Market gear',
  },
  {
    id: 'maxed100',
    label: '100% Maxed Sandbox',
    detail: '174/174 complete, all skins & upgrades',
  },
];

const NUMBER_FORMATTER = new Intl.NumberFormat('en-US');

function formatNumber(value: number): string {
  return NUMBER_FORMATTER.format(Math.max(0, Math.round(value)));
}

function formatPlayTime(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  if (safeSeconds < 60) {
    return `${safeSeconds}s`;
  }
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function formatDateStamp(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function resolveSkinName(category: SkinCategory, label: string): string {
  const match = CODEX.skins.items.find(
    (item) => item.category === category && item.label === label,
  );
  return match ? match.name : label;
}

function isSaveSlotId(value: number): value is SaveSlotId {
  return value === 1 || value === 2 || value === 3;
}

function findPresetDescriptor(id: string | undefined): PresetDescriptor | null {
  if (!id) {
    return null;
  }
  return SAVE_PRESETS.find((item) => item.id === id) ?? null;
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

export class SaveModal {
  private readonly deps: SaveModalDeps;
  private readonly backdrop: HTMLDivElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly footerCloseBtn: HTMLButtonElement;

  // 3-Slot Save Switcher
  private readonly slotBar: HTMLDivElement;
  private readonly slotConfirmBar: HTMLDivElement;
  private readonly slotConfirmText: HTMLSpanElement;
  private readonly slotConfirmCancelBtn: HTMLButtonElement;
  private readonly slotConfirmClearBtn: HTMLButtonElement;
  private slotActionButtons: SlotButtonEntry[] = [];
  private lastSlots: SaveSlotMeta[] = [];
  private pendingClearSlotId: SaveSlotId | null = null;

  // Core Action Bar
  private readonly refreshBtn: HTMLButtonElement;
  private readonly exportBtn: HTMLButtonElement;
  private readonly importBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly confirmBar: HTMLDivElement;
  private readonly confirmText: HTMLSpanElement;
  private readonly confirmCancelBtn: HTMLButtonElement;
  private readonly confirmResetBtn: HTMLButtonElement;
  private readonly fileInput: HTMLInputElement;

  // Practice & Sandbox Presets
  private readonly presetGrid: HTMLDivElement;
  private readonly presetButtons: HTMLButtonElement[] = [];

  // Quick Custom Save Editor
  private readonly soulonsInput: HTMLInputElement;
  private readonly starsInput: HTMLInputElement;
  private readonly zonesCheckbox: HTMLInputElement;
  private readonly skillsCheckbox: HTMLInputElement;
  private readonly upgradesCheckbox: HTMLInputElement;
  private readonly arenaCheckbox: HTMLInputElement;
  private readonly survivalCheckbox: HTMLInputElement;
  private readonly sandboxApplyBtn: HTMLButtonElement;

  // Live Save Inspector Container
  private readonly contentContainer: HTMLDivElement;

  private openState = false;
  private busy = false;
  private destroyed = false;

  constructor(deps: SaveModalDeps) {
    this.deps = deps;

    this.backdrop = createEl('div', 'modal-backdrop');
    this.backdrop.dataset.testid = 'save-modal';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');

    const card = createEl('div', 'modal-card modal-card--wide');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'save-modal-title');
    this.backdrop.appendChild(card);

    // Header
    const header = createEl('div', 'modal-header');
    const titleGroup = createEl('div', 'modal-title-group');
    const title = createEl('h2', 'modal-title', 'Save Manager & Inspector');
    title.id = 'save-modal-title';
    const subtitle = createEl(
      'p',
      'modal-subtitle',
      '3-slot save profiles, practice presets, live AMF3/AMF0 SharedObject decoder, and JSON backups',
    );
    titleGroup.append(title, subtitle);

    this.closeBtn = createEl('button', 'modal-close', '×');
    this.closeBtn.type = 'button';
    this.closeBtn.dataset.testid = 'save-close';
    this.closeBtn.setAttribute('aria-label', 'Close save manager modal');
    header.append(titleGroup, this.closeBtn);

    // Body
    const body = createEl('div', 'modal-body');

    // 1. 3-Slot Save Switcher (top of .modal-body)
    const slotsSection = createEl('section');
    slotsSection.appendChild(createEl('h3', 'section-heading', 'Save Slots'));

    this.slotBar = createEl('div', 'slot-bar');
    this.slotBar.dataset.testid = 'slot-bar';
    slotsSection.appendChild(this.slotBar);

    this.slotConfirmBar = createEl('div', 'confirm-bar');
    this.slotConfirmBar.hidden = true;
    this.slotConfirmBar.style.marginTop = '10px';
    this.slotConfirmBar.setAttribute('role', 'alert');

    this.slotConfirmText = createEl('span', 'confirm-bar-text');
    const slotConfirmActions = createEl('div', 'confirm-bar-actions');

    this.slotConfirmCancelBtn = createEl('button', 'btn btn-sm btn-ghost', 'Cancel');
    this.slotConfirmCancelBtn.type = 'button';
    this.slotConfirmCancelBtn.dataset.testid = 'slot-clear-cancel';

    this.slotConfirmClearBtn = createEl('button', 'btn btn-sm btn-danger', 'Confirm Clear');
    this.slotConfirmClearBtn.type = 'button';
    this.slotConfirmClearBtn.dataset.testid = 'slot-clear-confirm';

    slotConfirmActions.append(this.slotConfirmCancelBtn, this.slotConfirmClearBtn);
    this.slotConfirmBar.append(this.slotConfirmText, slotConfirmActions);
    slotsSection.appendChild(this.slotConfirmBar);
    body.appendChild(slotsSection);

    // 2. Action Bar
    const actionsBar = createEl('div', 'save-actions');

    this.refreshBtn = createEl('button', 'btn btn-secondary', 'Refresh Live');
    this.refreshBtn.type = 'button';
    this.refreshBtn.dataset.testid = 'save-refresh';

    this.exportBtn = createEl('button', 'btn btn-primary', 'Export Backup (.json)');
    this.exportBtn.type = 'button';
    this.exportBtn.dataset.testid = 'save-export';

    this.importBtn = createEl('button', 'btn btn-secondary', 'Import Backup (.json)');
    this.importBtn.type = 'button';
    this.importBtn.dataset.testid = 'save-import';

    this.resetBtn = createEl('button', 'btn btn-danger', 'Reset Save');
    this.resetBtn.type = 'button';
    this.resetBtn.dataset.testid = 'save-reset';

    this.fileInput = createEl('input', 'save-file-input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,application/json';
    this.fileInput.dataset.testid = 'save-file-input';

    actionsBar.append(
      this.refreshBtn,
      this.exportBtn,
      this.importBtn,
      this.resetBtn,
      this.fileInput,
    );
    body.appendChild(actionsBar);

    // Inline two-step reset confirmation bar (no window.confirm)
    this.confirmBar = createEl('div', 'confirm-bar');
    this.confirmBar.hidden = true;
    this.confirmBar.setAttribute('role', 'alert');

    this.confirmText = createEl(
      'span',
      'confirm-bar-text',
      'Delete all Rogue Soul 2 progress in the active save slot and reload the player? Other slots, audio, and quality settings are preserved.',
    );
    const confirmActions = createEl('div', 'confirm-bar-actions');

    this.confirmCancelBtn = createEl('button', 'btn btn-sm btn-ghost', 'Cancel');
    this.confirmCancelBtn.type = 'button';
    this.confirmCancelBtn.dataset.testid = 'save-reset-cancel';

    this.confirmResetBtn = createEl('button', 'btn btn-sm btn-danger', 'Confirm Reset');
    this.confirmResetBtn.type = 'button';
    this.confirmResetBtn.dataset.testid = 'save-reset-confirm';

    confirmActions.append(this.confirmCancelBtn, this.confirmResetBtn);
    this.confirmBar.append(this.confirmText, confirmActions);
    body.appendChild(this.confirmBar);

    // 3. Practice & Sandbox Presets
    const presetsSection = createEl('section');
    presetsSection.appendChild(
      createEl('h3', 'section-heading', 'Practice & Sandbox Presets'),
    );
    const presetNote = createEl(
      'div',
      'save-status-note',
      'Loads a binary AMF3 .sol preset into the active save slot (switch to Slot 2 or 3 first to keep Slot 1 untouched).',
    );
    presetNote.style.marginBottom = '10px';
    presetsSection.appendChild(presetNote);

    this.presetGrid = createEl('div', 'preset-grid');
    for (const preset of SAVE_PRESETS) {
      const chip = createEl('button', 'preset-chip');
      chip.type = 'button';
      chip.dataset.testid = `preset-save-${preset.id}`;
      chip.dataset.presetId = preset.id;

      const chipTitle = createEl('span', undefined, preset.label);
      const chipDetail = createEl('span', 'modal-subtitle', preset.detail);
      chip.append(chipTitle, chipDetail);

      this.presetButtons.push(chip);
      this.presetGrid.appendChild(chip);
    }
    presetsSection.appendChild(this.presetGrid);
    body.appendChild(presetsSection);

    // 4. Quick Custom Save Editor
    const sandboxSection = createEl('section');
    sandboxSection.appendChild(createEl('h3', 'section-heading', 'Quick Custom Save Editor'));

    const sandboxEditor = createEl('div', 'sandbox-editor');

    const numericRow = createEl('div', 'sandbox-row');
    numericRow.style.justifyContent = 'flex-start';

    const soulonsLabel = createEl('label');
    soulonsLabel.style.display = 'inline-flex';
    soulonsLabel.style.alignItems = 'center';
    soulonsLabel.style.gap = '8px';
    this.soulonsInput = createEl('input', 'sandbox-input');
    this.soulonsInput.type = 'number';
    this.soulonsInput.min = '0';
    this.soulonsInput.step = '100';
    this.soulonsInput.dataset.testid = 'sandbox-soulons';
    soulonsLabel.append(createEl('span', undefined, 'Soulons'), this.soulonsInput);

    const starsLabel = createEl('label');
    starsLabel.style.display = 'inline-flex';
    starsLabel.style.alignItems = 'center';
    starsLabel.style.gap = '8px';
    this.starsInput = createEl('input', 'sandbox-input');
    this.starsInput.type = 'number';
    this.starsInput.min = '0';
    this.starsInput.step = '1';
    this.starsInput.dataset.testid = 'sandbox-stars';
    starsLabel.append(createEl('span', undefined, 'Available Stars'), this.starsInput);

    numericRow.append(soulonsLabel, starsLabel);

    const flagsRow = createEl('div', 'sandbox-row');
    flagsRow.style.justifyContent = 'flex-start';

    const buildCheckboxField = (
      labelText: string,
      testId: string,
    ): { field: HTMLLabelElement; input: HTMLInputElement } => {
      const field = createEl('label');
      field.style.display = 'inline-flex';
      field.style.alignItems = 'center';
      field.style.gap = '6px';
      field.style.cursor = 'pointer';
      const input = createEl('input');
      input.type = 'checkbox';
      input.dataset.testid = testId;
      field.append(input, createEl('span', undefined, labelText));
      return { field, input };
    };

    const zonesField = buildCheckboxField('Unlock All Zones', 'sandbox-zones');
    const skillsField = buildCheckboxField('Unlock All Skills', 'sandbox-skills');
    const upgradesField = buildCheckboxField('Max All Upgrades', 'sandbox-upgrades');
    const arenaField = buildCheckboxField('Unlock Arena', 'sandbox-arena');
    const survivalField = buildCheckboxField('Unlock Survival', 'sandbox-survival');

    this.zonesCheckbox = zonesField.input;
    this.skillsCheckbox = skillsField.input;
    this.upgradesCheckbox = upgradesField.input;
    this.arenaCheckbox = arenaField.input;
    this.survivalCheckbox = survivalField.input;

    flagsRow.append(
      zonesField.field,
      skillsField.field,
      upgradesField.field,
      arenaField.field,
      survivalField.field,
    );

    const applyRow = createEl('div', 'sandbox-row');
    const sandboxHint = createEl(
      'span',
      'modal-subtitle',
      'Exports live binary .sol data, applies selected changes to the active slot, and reloads.',
    );
    this.sandboxApplyBtn = createEl('button', 'btn btn-primary', 'Apply Custom Patch');
    this.sandboxApplyBtn.type = 'button';
    this.sandboxApplyBtn.dataset.testid = 'sandbox-apply';
    applyRow.append(sandboxHint, this.sandboxApplyBtn);

    sandboxEditor.append(numericRow, flagsRow, applyRow);
    sandboxSection.appendChild(sandboxEditor);
    body.appendChild(sandboxSection);

    // 5. Dynamic save inspector content container
    this.contentContainer = createEl('div');
    this.contentContainer.style.display = 'flex';
    this.contentContainer.style.flexDirection = 'column';
    this.contentContainer.style.gap = '16px';
    body.appendChild(this.contentContainer);

    // Footer
    const footer = createEl('div', 'modal-footer');
    const footerNote = createEl(
      'span',
      'modal-subtitle',
      'Saves are stored locally by Ruffle in browser localStorage.',
    );
    this.footerCloseBtn = createEl('button', 'btn btn-ghost', 'Close');
    this.footerCloseBtn.type = 'button';
    footer.append(footerNote, this.footerCloseBtn);

    card.append(header, body, footer);

    // Event bindings
    this.backdrop.addEventListener('click', this.handleBackdropClick);
    this.closeBtn.addEventListener('click', this.handleCloseClick);
    this.footerCloseBtn.addEventListener('click', this.handleCloseClick);
    this.slotBar.addEventListener('click', this.handleSlotBarClick);
    this.slotConfirmCancelBtn.addEventListener('click', this.handleSlotConfirmCancelClick);
    this.slotConfirmClearBtn.addEventListener('click', this.handleSlotConfirmClearClick);
    this.refreshBtn.addEventListener('click', this.handleRefreshClick);
    this.exportBtn.addEventListener('click', this.handleExportClick);
    this.importBtn.addEventListener('click', this.handleImportClick);
    this.resetBtn.addEventListener('click', this.handleResetRequestClick);
    this.confirmCancelBtn.addEventListener('click', this.handleConfirmCancelClick);
    this.confirmResetBtn.addEventListener('click', this.handleConfirmResetClick);
    this.fileInput.addEventListener('change', this.handleFileSelected);
    this.presetGrid.addEventListener('click', this.handlePresetGridClick);
    this.sandboxApplyBtn.addEventListener('click', this.handleSandboxApplyClick);

    // Initial render
    const initialSummary = this.inspectCurrentStorage();
    this.renderSlots();
    this.syncSandboxInputs(initialSummary);
    this.renderSummary(initialSummary);
  }

  getElement(): HTMLElement {
    return this.backdrop;
  }

  open(): void {
    if (this.destroyed) {
      return;
    }
    this.hideConfirmBars();
    this.resetSandboxCheckboxes();
    this.refresh();
    this.openState = true;
    this.backdrop.hidden = false;
    this.backdrop.classList.add('is-open');
    this.backdrop.setAttribute('aria-hidden', 'false');
    window.addEventListener('keydown', this.handleWindowKeyDown, true);
  }

  close(): void {
    if (this.busy) {
      return;
    }
    this.hideConfirmBars();
    if (!this.openState) {
      return;
    }
    this.openState = false;
    this.backdrop.classList.remove('is-open');
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');
    window.removeEventListener('keydown', this.handleWindowKeyDown, true);
  }

  isOpen(): boolean {
    return this.openState;
  }

  refresh(): RogueSoul2SaveSummary {
    const summary = this.inspectCurrentStorage();
    this.renderSlots();
    this.syncSandboxInputs(summary);
    this.renderSummary(summary);
    this.deps.onSaveUpdated(summary);
    return summary;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.busy = false;
    this.close();
    this.backdrop.removeEventListener('click', this.handleBackdropClick);
    this.closeBtn.removeEventListener('click', this.handleCloseClick);
    this.footerCloseBtn.removeEventListener('click', this.handleCloseClick);
    this.slotBar.removeEventListener('click', this.handleSlotBarClick);
    this.slotConfirmCancelBtn.removeEventListener('click', this.handleSlotConfirmCancelClick);
    this.slotConfirmClearBtn.removeEventListener('click', this.handleSlotConfirmClearClick);
    this.refreshBtn.removeEventListener('click', this.handleRefreshClick);
    this.exportBtn.removeEventListener('click', this.handleExportClick);
    this.importBtn.removeEventListener('click', this.handleImportClick);
    this.resetBtn.removeEventListener('click', this.handleResetRequestClick);
    this.confirmCancelBtn.removeEventListener('click', this.handleConfirmCancelClick);
    this.confirmResetBtn.removeEventListener('click', this.handleConfirmResetClick);
    this.fileInput.removeEventListener('change', this.handleFileSelected);
    this.presetGrid.removeEventListener('click', this.handlePresetGridClick);
    this.sandboxApplyBtn.removeEventListener('click', this.handleSandboxApplyClick);
    this.backdrop.remove();
  }

  private getSafeActiveSlot(): SaveSlotId {
    try {
      return this.deps.slotManager.getActiveSlot();
    } catch {
      return 1;
    }
  }

  private hideConfirmBars(): void {
    this.confirmBar.hidden = true;
    this.slotConfirmBar.hidden = true;
    this.pendingClearSlotId = null;
  }

  private syncSandboxInputs(summary: RogueSoul2SaveSummary): void {
    this.soulonsInput.value = String(summary.soulons);
    this.starsInput.value = String(summary.starsAvailable);
  }

  private resetSandboxCheckboxes(): void {
    this.zonesCheckbox.checked = false;
    this.skillsCheckbox.checked = false;
    this.upgradesCheckbox.checked = false;
    this.arenaCheckbox.checked = false;
    this.survivalCheckbox.checked = false;
  }

  private inspectCurrentStorage(): RogueSoul2SaveSummary {
    const fallbackPrefix = deriveDefaultStoragePrefix(
      window.location.hostname,
      this.deps.swfPathname,
    );
    try {
      return inspectRuffleSaves(window.localStorage, {
        swfPathMatch: this.deps.swfPathname,
        fallbackPrefix,
      });
    } catch {
      const emptyStorage: Pick<Storage, 'length' | 'key' | 'getItem'> = {
        length: 0,
        key: () => null,
        getItem: () => null,
      };
      return inspectRuffleSaves(emptyStorage, { fallbackPrefix });
    }
  }

  private setBusy(nextBusy: boolean): void {
    this.busy = nextBusy;
    this.refreshBtn.disabled = nextBusy;
    this.exportBtn.disabled = nextBusy;
    this.importBtn.disabled = nextBusy;
    this.resetBtn.disabled = nextBusy;
    this.confirmCancelBtn.disabled = nextBusy;
    this.confirmResetBtn.disabled = nextBusy;
    this.slotConfirmCancelBtn.disabled = nextBusy;
    this.slotConfirmClearBtn.disabled = nextBusy;
    this.closeBtn.disabled = nextBusy;
    this.footerCloseBtn.disabled = nextBusy;
    this.sandboxApplyBtn.disabled = nextBusy;
    this.soulonsInput.disabled = nextBusy;
    this.starsInput.disabled = nextBusy;
    this.zonesCheckbox.disabled = nextBusy;
    this.skillsCheckbox.disabled = nextBusy;
    this.upgradesCheckbox.disabled = nextBusy;
    this.arenaCheckbox.disabled = nextBusy;
    this.survivalCheckbox.disabled = nextBusy;

    for (const presetBtn of this.presetButtons) {
      presetBtn.disabled = nextBusy;
    }

    for (const entry of this.slotActionButtons) {
      entry.button.disabled = nextBusy || entry.forceDisabled;
    }
  }

  private renderSlots(): void {
    let slots: SaveSlotMeta[];
    let activeSlot: SaveSlotId;
    try {
      slots = this.deps.slotManager.listSlots();
      activeSlot = this.deps.slotManager.getActiveSlot();
    } catch {
      activeSlot = 1;
      slots = ([1, 2, 3] as const).map((id) => ({
        id,
        label: `Slot ${id}`,
        updatedAt: null,
        hasData: false,
        progressPercent: 0,
        soulons: 0,
        zonesCompleted: 0,
      }));
    }

    this.lastSlots = slots;
    this.slotActionButtons = [];
    this.slotBar.replaceChildren();

    for (const slot of slots) {
      const isActive = slot.id === activeSlot;
      const card = createEl('div', isActive ? 'slot-card is-active' : 'slot-card');
      card.dataset.testid = `slot-card-${slot.id}`;

      const cardHeader = createEl('div', 'slot-card-header');
      const labelEl = createEl('strong', undefined, slot.label);
      const badgeLabel = isActive ? 'ACTIVE' : slot.hasData ? 'SAVED' : 'EMPTY';
      const badgeEl = createEl('span', 'slot-card-badge', badgeLabel);
      cardHeader.append(labelEl, badgeEl);

      const meta = createEl('div', 'slot-card-meta');
      meta.append(
        createEl('span', undefined, `Progress: ${slot.progressPercent}%`),
        createEl('span', undefined, `Soulons: ${formatNumber(slot.soulons)}`),
        createEl('span', undefined, `Zones: ${slot.zonesCompleted}/10`),
      );

      const cardActions = createEl('div', 'save-actions');
      cardActions.style.marginTop = 'auto';

      const loadBtn = createEl(
        'button',
        isActive ? 'btn btn-sm btn-secondary' : 'btn btn-sm btn-primary',
        'Load Slot',
      );
      loadBtn.type = 'button';
      loadBtn.dataset.testid = `slot-switch-${slot.id}`;
      loadBtn.dataset.slotAction = 'switch';
      loadBtn.dataset.slotId = String(slot.id);
      loadBtn.disabled = isActive || this.busy;
      this.slotActionButtons.push({ button: loadBtn, forceDisabled: isActive });

      const clearBtn = createEl('button', 'btn btn-sm btn-danger', 'Clear');
      clearBtn.type = 'button';
      clearBtn.dataset.testid = `slot-clear-${slot.id}`;
      clearBtn.dataset.slotAction = 'clear';
      clearBtn.dataset.slotId = String(slot.id);
      clearBtn.disabled = this.busy;
      this.slotActionButtons.push({ button: clearBtn, forceDisabled: false });

      cardActions.append(loadBtn, clearBtn);
      card.append(cardHeader, meta, cardActions);
      this.slotBar.appendChild(card);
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

  private readonly handleWindowKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) {
      return;
    }
    if (event.code === 'Escape' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!this.confirmBar.hidden || !this.slotConfirmBar.hidden) {
        if (!this.busy) {
          this.hideConfirmBars();
        }
        return;
      }
      this.close();
    }
  };

  private readonly handleSlotBarClick = (event: MouseEvent): void => {
    if (this.busy) {
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const button = target.closest('button[data-slot-action]');
    if (!(button instanceof HTMLButtonElement) || button.disabled) {
      return;
    }
    const action = button.dataset.slotAction;
    const parsedSlotId = Number(button.dataset.slotId);
    if (!isSaveSlotId(parsedSlotId)) {
      return;
    }
    if (action === 'switch') {
      void this.executeSlotSwitch(parsedSlotId);
    } else if (action === 'clear') {
      this.handleSlotClearRequest(parsedSlotId);
    }
  };

  private async executeSlotSwitch(slotId: SaveSlotId): Promise<void> {
    if (this.busy || slotId === this.getSafeActiveSlot()) {
      return;
    }
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      this.deps.slotManager.switchSlot(slotId);
      this.deps.onSlotChanged?.(slotId);
      this.resetSandboxCheckboxes();
      this.refresh();
      await this.deps.onReloadRequired();
      this.deps.onToast(`Switched to Slot ${slotId} — reloading game...`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to switch save slot';
      this.deps.onToast(`Slot switch failed: ${message}`, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  private handleSlotClearRequest(slotId: SaveSlotId): void {
    if (this.busy) {
      return;
    }
    const slotMeta = this.lastSlots.find((item) => item.id === slotId);
    const activeSlot = this.getSafeActiveSlot();
    const isActive = slotId === activeSlot;
    const hasData = slotMeta?.hasData ?? false;

    if (!hasData) {
      void this.executeSlotClear(slotId, isActive, false);
      return;
    }

    this.confirmBar.hidden = true;
    this.pendingClearSlotId = slotId;
    const label = slotMeta?.label ?? `Slot ${slotId}`;
    this.slotConfirmText.textContent = isActive
      ? `Clear active ${label} (${slotMeta?.progressPercent ?? 0}% complete)? Live save progress will be deleted and the player will reload.`
      : `Clear ${label} (${slotMeta?.progressPercent ?? 0}% complete)? Stored save progress in this slot will be permanently deleted.`;
    this.slotConfirmBar.hidden = false;
  }

  private readonly handleSlotConfirmCancelClick = (): void => {
    if (this.busy) {
      return;
    }
    this.slotConfirmBar.hidden = true;
    this.pendingClearSlotId = null;
  };

  private readonly handleSlotConfirmClearClick = (): void => {
    if (this.busy || this.pendingClearSlotId === null) {
      return;
    }
    const slotId = this.pendingClearSlotId;
    const isActive = slotId === this.getSafeActiveSlot();
    void this.executeSlotClear(slotId, isActive, true);
  };

  private async executeSlotClear(
    slotId: SaveSlotId,
    isActive: boolean,
    hadData: boolean,
  ): Promise<void> {
    this.setBusy(true);
    try {
      this.deps.slotManager.clearSlot(slotId);
      this.hideConfirmBars();
      if (isActive) {
        this.resetSandboxCheckboxes();
      }
      this.refresh();

      if (isActive) {
        await this.deps.onReloadRequired();
        this.deps.onToast(
          hadData
            ? `Cleared Slot ${slotId} and reloaded the player.`
            : `Slot ${slotId} is empty. Player reloaded.`,
          hadData ? 'success' : 'info',
        );
      } else {
        this.deps.onToast(
          hadData ? `Cleared Slot ${slotId}.` : `Slot ${slotId} is already empty.`,
          hadData ? 'success' : 'info',
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to clear save slot';
      this.deps.onToast(`Clear slot failed: ${message}`, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  private readonly handlePresetGridClick = (event: MouseEvent): void => {
    if (this.busy) {
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const button = target.closest('button[data-preset-id]');
    if (!(button instanceof HTMLButtonElement) || button.disabled) {
      return;
    }
    const preset = findPresetDescriptor(button.dataset.presetId);
    if (!preset) {
      return;
    }
    void this.executePresetApply(preset);
  };

  private async executePresetApply(preset: PresetDescriptor): Promise<void> {
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const bundle = buildPresetSaveBundle(preset.id);
      this.deps.slotManager.applyBundleToActiveSlot(bundle);
      this.resetSandboxCheckboxes();
      const activeSlot = this.getSafeActiveSlot();
      const updated = this.refresh();
      await this.deps.onReloadRequired();

      this.deps.onToast(
        `Applied "${preset.label}" preset to Slot ${activeSlot} (${updated.overallProgressPercent}%). Player reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply save preset';
      this.deps.onToast(`Preset failed: ${message}`, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  private readonly handleSandboxApplyClick = (): void => {
    if (this.busy) {
      return;
    }

    const patch: CustomSavePatch = {};

    const rawSoulons = this.soulonsInput.value.trim();
    if (rawSoulons.length > 0) {
      const parsedSoulons = Number(rawSoulons);
      if (!Number.isFinite(parsedSoulons) || parsedSoulons < 0) {
        this.deps.onToast('Soulons must be a non-negative number.', 'error');
        return;
      }
      patch.soulons = Math.floor(parsedSoulons);
    }

    const rawStars = this.starsInput.value.trim();
    if (rawStars.length > 0) {
      const parsedStars = Number(rawStars);
      if (!Number.isFinite(parsedStars) || parsedStars < 0) {
        this.deps.onToast('Available Stars must be a non-negative number.', 'error');
        return;
      }
      patch.starsAvailable = Math.floor(parsedStars);
    }

    if (this.zonesCheckbox.checked) {
      patch.unlockAllZones = true;
    }
    if (this.skillsCheckbox.checked) {
      patch.unlockAllSkills = true;
    }
    if (this.upgradesCheckbox.checked) {
      patch.maxUpgrades = true;
    }
    if (this.arenaCheckbox.checked) {
      patch.unlockArena = true;
    }
    if (this.survivalCheckbox.checked) {
      patch.unlockSurvival = true;
    }

    void this.executeCustomPatch(patch);
  };

  private async executeCustomPatch(patch: CustomSavePatch): Promise<void> {
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const liveBundle = exportRuffleSaveBundle(window.localStorage, this.deps.swfPathname);
      const patched = applySavePatchToBundle(liveBundle, patch);
      this.deps.slotManager.applyBundleToActiveSlot(patched);
      this.resetSandboxCheckboxes();
      const activeSlot = this.getSafeActiveSlot();
      const updated = this.refresh();
      await this.deps.onReloadRequired();

      this.deps.onToast(
        `Applied custom patch to Slot ${activeSlot} (${formatNumber(updated.soulons)} Soulons, ${updated.starsAvailable} ★). Player reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply custom save patch';
      this.deps.onToast(`Custom patch failed: ${message}`, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  private readonly handleRefreshClick = (): void => {
    const summary = this.refresh();
    if (summary.hasSaveData) {
      this.deps.onToast(
        `Save telemetry refreshed (${summary.overallProgressPercent}% complete).`,
        'info',
      );
    } else {
      this.deps.onToast('No Rogue Soul 2 save data found in browser storage yet.', 'info');
    }
  };

  private readonly handleExportClick = (): void => {
    try {
      const bundle = exportRuffleSaveBundle(window.localStorage, this.deps.swfPathname);
      const entryCount = Object.keys(bundle.entries).length;
      if (entryCount === 0) {
        this.deps.onToast('No Rogue Soul 2 save entries available to export.', 'warning');
        return;
      }

      const json = JSON.stringify(bundle, null, 2);
      const filename = `rogue-soul-2-save-${formatDateStamp(new Date())}.json`;
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);

      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
      }

      this.deps.onToast(`Exported ${entryCount} save keys to ${filename}.`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected export error';
      this.deps.onToast(`Export failed: ${message}`, 'error');
    }
  };

  private readonly handleImportClick = (): void => {
    if (this.busy) {
      return;
    }
    this.hideConfirmBars();
    this.fileInput.value = '';
    this.fileInput.click();
  };

  private readonly handleFileSelected = (): void => {
    const file = this.fileInput.files?.[0];
    if (!file || this.busy) {
      return;
    }
    void this.importBackupFile(file);
  };

  private async importBackupFile(file: File): Promise<void> {
    this.setBusy(true);
    try {
      const rawText = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error('Selected file is not valid JSON');
      }

      const validated = validateSaveBackupBundle(parsed);
      const importedCount = Object.keys(validated.entries).length;
      this.deps.slotManager.applyBundleToActiveSlot(validated);
      this.resetSandboxCheckboxes();
      const activeSlot = this.getSafeActiveSlot();
      const updated = this.refresh();
      await this.deps.onReloadRequired();

      this.deps.onToast(
        `Imported ${importedCount} save keys into Slot ${activeSlot} (${updated.overallProgressPercent}%). Player reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to import backup file';
      this.deps.onToast(`Import failed: ${message}`, 'error');
    } finally {
      this.fileInput.value = '';
      this.setBusy(false);
    }
  }

  private readonly handleResetRequestClick = (): void => {
    if (this.busy) {
      return;
    }
    this.slotConfirmBar.hidden = true;
    this.pendingClearSlotId = null;
    const activeSlot = this.getSafeActiveSlot();
    this.confirmText.textContent = `Delete all Rogue Soul 2 progress in Slot ${activeSlot} and reload the player? Other slots, audio, and quality settings are preserved.`;
    this.confirmBar.hidden = false;
  };

  private readonly handleConfirmCancelClick = (): void => {
    if (this.busy) {
      return;
    }
    this.confirmBar.hidden = true;
  };

  private readonly handleConfirmResetClick = (): void => {
    if (this.busy) {
      return;
    }
    void this.executeSaveReset();
  };

  private async executeSaveReset(): Promise<void> {
    this.setBusy(true);
    try {
      const activeSlot = this.getSafeActiveSlot();
      this.deps.slotManager.clearSlot(activeSlot);
      this.hideConfirmBars();
      this.resetSandboxCheckboxes();
      this.refresh();
      await this.deps.onReloadRequired();

      this.deps.onToast(
        `Cleared Slot ${activeSlot} save data and reloaded the player.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to clear browser storage';
      this.deps.onToast(`Reset failed: ${message}`, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  private renderSummary(summary: RogueSoul2SaveSummary): void {
    this.contentContainer.replaceChildren();

    if (!summary.hasSaveData) {
      const note = createEl(
        'div',
        'save-status-note',
        'No Rogue Soul 2 save data detected in browser storage yet. Start playing to generate SharedObject files or import an existing .json backup.',
      );
      this.contentContainer.appendChild(note);
    }

    // 1. Metric Cards Grid
    const metricsGrid = createEl('div', 'save-metrics-grid');

    // Overall Completion
    const completionCard = createEl('div', 'metric-card metric-card--highlight');
    completionCard.appendChild(createEl('span', 'metric-label', 'Overall Completion'));
    const progressValue = createEl(
      'span',
      'metric-value',
      `${summary.overallProgressPercent}%`,
    );
    progressValue.dataset.testid = 'save-progress-value';
    const progressSub = createEl(
      'span',
      'metric-sub',
      `${summary.overallProgressPoints} / ${CODEX.meta.completionPointsMax} pts`,
    );
    const progressTrack = createEl('div', 'progress-track');
    const progressFill = createEl('div', 'progress-fill');
    const clampedPct = Math.max(0, Math.min(100, summary.overallProgressPercent));
    progressFill.style.width = `${clampedPct}%`;
    progressTrack.appendChild(progressFill);
    completionCard.append(progressValue, progressSub, progressTrack);
    metricsGrid.appendChild(completionCard);

    // Soulons
    const soulonsCard = createEl('div', 'metric-card');
    soulonsCard.append(
      createEl('span', 'metric-label', 'Soulons'),
      createEl('span', 'metric-value', formatNumber(summary.soulons)),
      createEl(
        'span',
        'metric-sub',
        `${summary.skinsOwnedCount} / ${summary.skinsTotalCount} Skins Owned`,
      ),
    );
    metricsGrid.appendChild(soulonsCard);

    // Stars
    const starsCard = createEl('div', 'metric-card');
    starsCard.append(
      createEl('span', 'metric-label', 'Stars'),
      createEl('span', 'metric-value', `${summary.starsAvailable + summary.starsSpent} / ${CODEX.meta.starsMax}`),
      createEl(
        'span',
        'metric-sub',
        `${summary.starsAvailable} avail / ${summary.starsSpent} spent / ${CODEX.meta.starsMax}`,
      ),
    );
    metricsGrid.appendChild(starsCard);

    // Campaign Zones
    const zonesCard = createEl('div', 'metric-card');
    zonesCard.append(
      createEl('span', 'metric-label', 'Campaign Zones'),
      createEl('span', 'metric-value', `${summary.zonesCompleted}/10`),
      createEl(
        'span',
        'metric-sub',
        `${summary.zonesPerfect} Perfect | ${summary.prisonersFreed}/30 Prisoners | ${summary.missionsCompleted}/30 Missions`,
      ),
    );
    metricsGrid.appendChild(zonesCard);

    // Combat Stats
    const combatCard = createEl('div', 'metric-card');
    combatCard.append(
      createEl('span', 'metric-label', 'Combat Stats'),
      createEl('span', 'metric-value', `${formatNumber(summary.totalKills)} Kills`),
      createEl(
        'span',
        'metric-sub',
        `Best Combo x${summary.bestCombo} | ${formatPlayTime(summary.timePlayedSeconds)}`,
      ),
    );
    metricsGrid.appendChild(combatCard);

    // End-Game Modes
    const endgameCard = createEl('div', 'metric-card');
    const survivalLine =
      summary.survivalUnlocked ||
      summary.survivalBestDistance > 0 ||
      summary.survivalBestScore > 0
        ? `Survival: ${formatNumber(summary.survivalBestDistance)}m / ${formatNumber(summary.survivalBestScore)} pts`
        : 'Survival: Locked';
    endgameCard.append(
      createEl('span', 'metric-label', 'End-Game Modes'),
      createEl(
        'span',
        'metric-value',
        `${summary.challengeStars}/48 ★ | ${summary.arenaMedals}/5 Arena`,
      ),
      createEl(
        'span',
        'metric-sub',
        `${summary.challengeStars}/48 Challenge ★ | ${summary.arenaMedals}/5 Arena Medals | ${survivalLine}`,
      ),
    );
    metricsGrid.appendChild(endgameCard);

    this.contentContainer.appendChild(metricsGrid);

    // 2. Equipped Loadout
    const loadoutSection = createEl('section');
    loadoutSection.appendChild(createEl('h3', 'section-heading', 'Equipped Loadout'));
    const loadoutGrid = createEl('div', 'save-records-grid');
    const loadoutRows: ReadonlyArray<readonly [string, string]> = [
      ['Costume', resolveSkinName('costume', summary.equipped.costume)],
      ['Weapon', resolveSkinName('weapon', summary.equipped.weapon)],
      ['Projectile', resolveSkinName('projectile', summary.equipped.projectile)],
      ['Parachute', resolveSkinName('parachute', summary.equipped.parachute)],
    ];
    for (const [slotLabel, valueText] of loadoutRows) {
      const row = createEl('div', 'save-record-row');
      row.append(createEl('span', undefined, slotLabel), createEl('span', undefined, valueText));
      loadoutGrid.appendChild(row);
    }
    loadoutSection.appendChild(loadoutGrid);
    this.contentContainer.appendChild(loadoutSection);

    // 3. Unlocked Skills
    const skillsSection = createEl('section');
    skillsSection.appendChild(
      createEl(
        'h3',
        'section-heading',
        `Unlocked Skills (${summary.skillsUnlocked.length} / ${SKILL_CATALOG.length})`,
      ),
    );
    const unlockedSet = new Set(summary.skillsUnlocked);
    const skillsWrap = createEl('div', 'codex-meta');
    for (const skill of SKILL_CATALOG) {
      const isUnlocked = unlockedSet.has(skill.id);
      const badge = createEl(
        'span',
        `progress-badge ${isUnlocked ? 'is-unlocked' : 'is-locked'}`,
        isUnlocked ? `✓ ${skill.label}` : skill.label,
      );
      skillsWrap.appendChild(badge);
    }
    skillsSection.appendChild(skillsWrap);
    this.contentContainer.appendChild(skillsSection);

    // 4. Upgrades Progress Table
    const upgradesSection = createEl('section');
    upgradesSection.appendChild(createEl('h3', 'section-heading', 'Upgrades Progress'));
    const table = createEl('table', 'data-table');
    const thead = createEl('thead');
    const headRow = createEl('tr');
    headRow.append(
      createEl('th', undefined, 'Upgrade'),
      createEl('th', undefined, 'Progress'),
      createEl('th', undefined, 'Level'),
    );
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = createEl('tbody');
    for (const upgrade of summary.upgrades) {
      const row = createEl('tr');
      row.appendChild(createEl('td', undefined, upgrade.title));

      const barCell = createEl('td');
      const track = createEl('div', 'progress-track');
      track.style.marginTop = '0';
      const fill = createEl('div', 'progress-fill');
      const ratio = upgrade.maxLevel > 0 ? (upgrade.level / upgrade.maxLevel) * 100 : 0;
      fill.style.width = `${Math.max(0, Math.min(100, ratio))}%`;
      track.appendChild(fill);
      barCell.appendChild(track);

      const levelText =
        upgrade.level >= upgrade.maxLevel
          ? `${upgrade.level} / ${upgrade.maxLevel} MAX`
          : `${upgrade.level} / ${upgrade.maxLevel}`;
      const levelCell = createEl('td', undefined, levelText);

      row.append(barCell, levelCell);
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    upgradesSection.appendChild(table);
    this.contentContainer.appendChild(upgradesSection);

    // 5. Shop Items Owned
    const shopSection = createEl('section');
    shopSection.appendChild(
      createEl(
        'h3',
        'section-heading',
        `Shop Items Owned (${summary.shopItemsBought.length} / ${CODEX.shopItems.length})`,
      ),
    );
    const boughtSet = new Set(summary.shopItemsBought);
    const shopWrap = createEl('div', 'codex-meta');
    for (const item of CODEX.shopItems) {
      const isOwned = boughtSet.has(item.id);
      const badge = createEl(
        'span',
        `progress-badge ${isOwned ? 'is-done' : 'is-locked'}`,
        isOwned ? `✓ ${item.title}` : item.title,
      );
      badge.title = item.detail;
      shopWrap.appendChild(badge);
    }
    shopSection.appendChild(shopWrap);
    this.contentContainer.appendChild(shopSection);

    // 6. Ruffle Storage Diagnostics
    const diagSection = createEl('section');
    diagSection.appendChild(createEl('h3', 'section-heading', 'Ruffle Storage Diagnostics'));
    const diagGrid = createEl('div', 'save-records-grid');

    const diagRows: ReadonlyArray<readonly [string, string]> = [
      ['Storage Prefix', summary.storagePrefix || '(none detected)'],
      ['Raw LSO Keys', `${summary.rawKeyCount}`],
      [
        'Flash Settings',
        `${summary.settings.quality.toUpperCase()} | ${summary.settings.muted ? 'Muted' : 'Audio On'}`,
      ],
      [
        'Survival Trophies',
        `Dist ${summary.survivalDistanceTrophy}/4 | Score ${summary.survivalScoreTrophy}/4`,
      ],
    ];
    for (const [label, value] of diagRows) {
      const row = createEl('div', 'save-record-row');
      const keyEl = createEl('span', undefined, label);
      const valEl = createEl('span', undefined, value);
      valEl.title = value;
      valEl.style.overflow = 'hidden';
      valEl.style.textOverflow = 'ellipsis';
      valEl.style.whiteSpace = 'nowrap';
      valEl.style.maxWidth = '65%';
      row.append(keyEl, valEl);
      diagGrid.appendChild(row);
    }
    diagSection.appendChild(diagGrid);

    if (summary.decodeErrors.length > 0) {
      const warningNote = createEl(
        'div',
        'save-status-note',
        `Decode warnings (${summary.decodeErrors.length}): failed to parse ${summary.decodeErrors.join(', ')}.`,
      );
      warningNote.style.marginTop = '8px';
      warningNote.style.borderColor = 'var(--border-crimson)';
      warningNote.style.color = '#fecaca';
      diagSection.appendChild(warningNote);
    }

    this.contentContainer.appendChild(diagSection);
  }
}
