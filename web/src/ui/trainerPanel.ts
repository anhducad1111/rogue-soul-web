/**
 * Live AS3 Trainer Panel UI for Rogue Soul 1 & Rogue Soul 2.
 *
 * Provides real-time bridge telemetry, core cheat toggles, world scroll tempo
 * and frame rate controls, currency/combat refills, RS2-only star and power-up
 * triggers, and one-click 100% progression unlock.
 *
 * Strictly decoupled from the Ruffle runtime adapter; all runtime actions flow
 * through injected callback dependencies.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/trainer.css';
import {
  extractTrainerLoadoutSettings,
  MAX_CUSTOM_TRAINER_LOADOUTS,
  MAX_TRAINER_LOADOUT_NAME_LENGTH,
  matchesTrainerLoadout,
  TrainerLoadoutStore,
  type TrainerLoadout,
} from '../core/trainerPresets';
import {
  clampScrollTempo,
  clampTrainerFps,
  createDefaultTrainerState,
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  TRAINER_FPS_MAX,
  TRAINER_FPS_MIN,
  TRAINER_SCROLL_TEMPO_MAX,
  TRAINER_SCROLL_TEMPO_MIN,
  type TrainerState,
} from '../core/trainerState';

import type { ConfirmDialogOptions } from './confirmDialog';

export interface TrainerPanelDeps {
  onCommand: (action: string, arg?: string | number | boolean) => void;
  onUnlockAll: () => Promise<void>;
  requestConfirm?: (opts: ConfirmDialogOptions) => Promise<boolean>;
  loadoutStore?: TrainerLoadoutStore;
  onApplyLoadout?: (loadout: TrainerLoadout) => void;
  onLoadoutSaved?: (loadout: TrainerLoadout) => void;
  onLoadoutDeleted?: (loadout: TrainerLoadout) => void;
}

interface TempoPreset {
  readonly label: string;
  readonly value: number;
  readonly testId: string;
}

interface FpsPreset {
  readonly label: string;
  readonly value: number;
  readonly testId: string;
}

interface BonusDescriptor {
  readonly id: number;
  readonly label: string;
  readonly testId: string;
}

interface ToggleCardRefs {
  readonly button: HTMLButtonElement;
  readonly descEl: HTMLSpanElement;
  readonly pillEl: HTMLSpanElement;
}

interface PresetButtonEntry<T extends number> {
  readonly value: T;
  readonly button: HTMLButtonElement;
  readonly onClick: () => void;
}

interface ActionButtonBinding {
  readonly button: HTMLButtonElement;
  readonly onClick: () => void;
}

const TEMPO_PRESETS: readonly TempoPreset[] = [
  { label: '0.5× Slow', value: 0.5, testId: 'trainer-tempo-0.5' },
  { label: '0.75× Chill', value: 0.75, testId: 'trainer-tempo-0.75' },
  { label: '1.0× Normal', value: 1.0, testId: 'trainer-tempo-1.0' },
  { label: '1.3× Turbo', value: 1.3, testId: 'trainer-tempo-1.3' },
];

const FPS_PRESETS: readonly FpsPreset[] = [
  { label: '15 FPS (0.5×)', value: 15, testId: 'trainer-fps-15' },
  { label: '22 FPS', value: 22, testId: 'trainer-fps-22' },
  { label: '30 FPS', value: 30, testId: 'trainer-fps-30' },
  { label: '45 FPS', value: 45, testId: 'trainer-fps-45' },
];

const RS2_BONUSES: readonly BonusDescriptor[] = [
  { id: 0, label: 'Infinite Ammo', testId: 'trainer-bonus-0' },
  { id: 1, label: 'Invincible', testId: 'trainer-bonus-1' },
  { id: 2, label: 'Magnet', testId: 'trainer-bonus-2' },
  { id: 3, label: 'Double Soulons', testId: 'trainer-bonus-3' },
];

const TEMPO_MATCH_EPSILON = 0.025;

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

function createToggleCard(
  testId: string,
  title: string,
  description: string,
  fullSpan = false,
): ToggleCardRefs {
  const button = createEl('button', 'trainer-toggle-card');
  button.type = 'button';
  button.dataset.testid = testId;
  button.setAttribute('aria-pressed', 'false');
  if (fullSpan) {
    button.style.gridColumn = '1 / -1';
  }

  const info = createEl('span', 'trainer-toggle-info');
  const titleEl = createEl('span', 'trainer-toggle-title', title);
  const descEl = createEl('span', 'trainer-toggle-desc', description);
  info.append(titleEl, descEl);

  const pillEl = createEl('span', 'switch-pill');
  pillEl.setAttribute('aria-hidden', 'true');

  button.append(info, pillEl);
  return { button, descEl, pillEl };
}

function setToggleCardState(refs: ToggleCardRefs, active: boolean): void {
  refs.button.classList.toggle('is-on', active);
  refs.button.setAttribute('aria-pressed', active ? 'true' : 'false');
  refs.pillEl.classList.toggle('is-on', active);
}

export class TrainerPanel {
  private readonly deps: TrainerPanelDeps;
  private readonly loadoutStore: TrainerLoadoutStore;
  private readonly root: HTMLDivElement;

  // Connection Status Bar
  private readonly statusBarEl: HTMLDivElement;
  private readonly statusDotEl: HTMLSpanElement;
  private readonly statusTextEl: HTMLSpanElement;
  private readonly statusModeEl: HTMLSpanElement;

  // Loadouts Preset Strip & Custom Save Form
  private readonly loadoutsCountEl: HTMLSpanElement;
  private readonly loadoutsStripEl: HTMLDivElement;
  private readonly loadoutSaveFormEl: HTMLFormElement;
  private readonly loadoutNameInputEl: HTMLInputElement;
  private readonly loadoutSaveBtnEl: HTMLButtonElement;
  private readonly loadoutChipButtons = new Map<string, HTMLButtonElement>();
  private renderedLoadouts: TrainerLoadout[] = [];

  // Core Cheat Toggles
  private readonly godModeRefs: ToggleCardRefs;
  private readonly infAmmoRefs: ToggleCardRefs;
  private readonly infStaminaRefs: ToggleCardRefs;

  // Game Tempo Sliders & Presets
  private readonly tempoValueEl: HTMLSpanElement;
  private readonly tempoSliderEl: HTMLInputElement;
  private readonly tempoPresetEntries: PresetButtonEntry<number>[] = [];

  private readonly fpsValueEl: HTMLSpanElement;
  private readonly fpsSliderEl: HTMLInputElement;
  private readonly fpsPresetEntries: PresetButtonEntry<number>[] = [];

  // Action Buttons
  private readonly actionBindings: ActionButtonBinding[] = [];
  private readonly rs2SectionEl: HTMLElement;
  private readonly unlockNoteEl: HTMLDivElement;
  private readonly unlockAllBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  private state: TrainerState;
  private draggingTempo = false;
  private draggingFps = false;
  private unlockBusy = false;
  private destroyed = false;

  // Bound event listeners
  private readonly handleGodModeClick: () => void;
  private readonly handleInfAmmoClick: () => void;
  private readonly handleInfStaminaClick: () => void;

  private readonly handleTempoDragStart: () => void;
  private readonly handleTempoInput: () => void;
  private readonly handleTempoDragEnd: () => void;

  private readonly handleFpsDragStart: () => void;
  private readonly handleFpsInput: () => void;
  private readonly handleFpsDragEnd: () => void;

  private readonly handleUnlockAllClick: () => void;
  private readonly handleResetClick: () => void;
  private readonly handleLoadoutsStripClick: (event: MouseEvent) => void;
  private readonly handleLoadoutSaveSubmit: (event: SubmitEvent) => void;
  private readonly handleLoadoutNameKeyDown: (event: KeyboardEvent) => void;

  public constructor(deps: TrainerPanelDeps) {
    this.deps = deps;
    this.loadoutStore = deps.loadoutStore ?? new TrainerLoadoutStore(null);
    this.state = createDefaultTrainerState('rs2', false);

    this.root = createEl('div', 'hub-panel');
    this.root.dataset.testid = 'trainer-panel';

    // 1. Connection Status Bar
    this.statusBarEl = createEl('div', 'trainer-status-bar is-offline');
    this.statusBarEl.dataset.testid = 'trainer-status';
    this.statusBarEl.setAttribute('role', 'status');
    this.statusBarEl.setAttribute('aria-live', 'polite');

    const statusLeft = createEl('span');
    statusLeft.style.display = 'inline-flex';
    statusLeft.style.alignItems = 'center';
    statusLeft.style.gap = '8px';
    statusLeft.style.minWidth = '0';

    this.statusDotEl = createEl('span', 'trainer-status-dot');
    this.statusDotEl.setAttribute('aria-hidden', 'true');

    this.statusTextEl = createEl('span', undefined, 'Connecting to game runtime...');
    statusLeft.append(this.statusDotEl, this.statusTextEl);

    this.statusModeEl = createEl('span', 'stat-pill', 'Offline');
    this.statusBarEl.append(statusLeft, this.statusModeEl);
    this.root.appendChild(this.statusBarEl);

    // 1b. Quick Loadouts & Custom Presets
    const loadoutsSection = createEl('section', 'trainer-loadouts-section');

    const loadoutsHeader = createEl('div', 'trainer-loadouts-header');
    const loadoutsHeading = createEl('h3', 'section-heading', 'Trainer Loadouts');
    loadoutsHeading.style.marginBottom = '0';
    this.loadoutsCountEl = createEl(
      'span',
      'stat-pill stat-pill--slate',
      `0 / ${MAX_CUSTOM_TRAINER_LOADOUTS} Custom`,
    );
    loadoutsHeader.append(loadoutsHeading, this.loadoutsCountEl);

    this.loadoutsStripEl = createEl('div', 'trainer-loadouts-strip');
    this.loadoutsStripEl.dataset.testid = 'trainer-loadouts';
    this.loadoutsStripEl.setAttribute('role', 'group');
    this.loadoutsStripEl.setAttribute('aria-label', 'Trainer loadouts');

    this.loadoutSaveFormEl = createEl('form', 'trainer-loadout-form');
    this.loadoutNameInputEl = createEl('input', 'trainer-loadout-input');
    this.loadoutNameInputEl.type = 'text';
    this.loadoutNameInputEl.maxLength = MAX_TRAINER_LOADOUT_NAME_LENGTH;
    this.loadoutNameInputEl.placeholder = 'Save current setup as custom loadout...';
    this.loadoutNameInputEl.autocomplete = 'off';
    this.loadoutNameInputEl.dataset.testid = 'trainer-loadout-name';
    this.loadoutNameInputEl.setAttribute('aria-label', 'Custom loadout name');

    this.loadoutSaveBtnEl = createEl('button', 'btn btn-sm btn-secondary', 'Save Loadout');
    this.loadoutSaveBtnEl.type = 'submit';
    this.loadoutSaveBtnEl.dataset.testid = 'trainer-save-loadout';

    this.loadoutSaveFormEl.append(this.loadoutNameInputEl, this.loadoutSaveBtnEl);
    loadoutsSection.append(loadoutsHeader, this.loadoutsStripEl, this.loadoutSaveFormEl);
    this.root.appendChild(loadoutsSection);

    // 2. Core Cheats (3 Toggle Cards)
    const cheatsSection = createEl('section');
    cheatsSection.appendChild(createEl('h3', 'section-heading', 'Core Cheats'));

    const toggleGrid = createEl('div', 'trainer-toggle-grid');

    this.godModeRefs = createToggleCard(
      'trainer-godmode',
      'God Mode / Invincible',
      'Blocks all hits + pit & wall rescue',
      true,
    );
    this.infAmmoRefs = createToggleCard(
      'trainer-infammo',
      'Infinite Ammo',
      'Unlimited Projectiles',
    );
    this.infStaminaRefs = createToggleCard(
      'trainer-infstamina',
      'Infinite Glide / Jumps',
      'Unlimited Stamina, Glide & Jumps',
    );

    toggleGrid.append(
      this.godModeRefs.button,
      this.infAmmoRefs.button,
      this.infStaminaRefs.button,
    );
    cheatsSection.appendChild(toggleGrid);
    this.root.appendChild(cheatsSection);

    // 3. Game Tempo Controls (2 Slider Cards)
    const tempoSection = createEl('section');
    tempoSection.style.display = 'flex';
    tempoSection.style.flexDirection = 'column';
    tempoSection.style.gap = '10px';
    tempoSection.appendChild(createEl('h3', 'section-heading', 'Game Tempo Controls'));

    // Slider Card A: World Scroll Tempo
    const tempoCard = createEl('div', 'trainer-slider-card');
    const tempoHeader = createEl('div', 'trainer-slider-header');
    tempoHeader.appendChild(createEl('span', undefined, 'World Scroll Tempo'));
    this.tempoValueEl = createEl('span', 'trainer-slider-value', '1.00×');
    tempoHeader.appendChild(this.tempoValueEl);

    this.tempoSliderEl = createEl('input', 'trainer-slider');
    this.tempoSliderEl.type = 'range';
    this.tempoSliderEl.min = TRAINER_SCROLL_TEMPO_MIN.toFixed(2);
    this.tempoSliderEl.max = TRAINER_SCROLL_TEMPO_MAX.toFixed(2);
    this.tempoSliderEl.step = '0.05';
    this.tempoSliderEl.value = TRAINER_DEFAULT_SCROLL_TEMPO.toFixed(2);
    this.tempoSliderEl.dataset.testid = 'trainer-tempo';
    this.tempoSliderEl.setAttribute('aria-label', 'World Scroll Tempo');

    const tempoPresetsRow = createEl('div');
    tempoPresetsRow.style.display = 'grid';
    tempoPresetsRow.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
    tempoPresetsRow.style.gap = '6px';

    for (const preset of TEMPO_PRESETS) {
      const btn = createEl('button', 'mode-btn', preset.label);
      btn.type = 'button';
      btn.dataset.testid = preset.testId;
      btn.setAttribute('aria-pressed', 'false');
      const onClick = (): void => {
        if (this.destroyed) {
          return;
        }
        const clamped = clampScrollTempo(preset.value);
        this.state = { ...this.state, scrollTempo: clamped };
        this.syncTempoUi(clamped, true);
        this.deps.onCommand('setScrollTempo', clamped);
      };
      btn.addEventListener('click', onClick);
      tempoPresetsRow.appendChild(btn);
      this.tempoPresetEntries.push({ value: preset.value, button: btn, onClick });
    }

    tempoCard.append(tempoHeader, this.tempoSliderEl, tempoPresetsRow);

    // Slider Card B: Game Speed FPS
    const fpsCard = createEl('div', 'trainer-slider-card');
    const fpsHeader = createEl('div', 'trainer-slider-header');
    fpsHeader.appendChild(createEl('span', undefined, 'Game Speed FPS'));
    this.fpsValueEl = createEl('span', 'trainer-slider-value', `${TRAINER_DEFAULT_FPS} FPS`);
    fpsHeader.appendChild(this.fpsValueEl);

    this.fpsSliderEl = createEl('input', 'trainer-slider');
    this.fpsSliderEl.type = 'range';
    this.fpsSliderEl.min = String(TRAINER_FPS_MIN);
    this.fpsSliderEl.max = String(TRAINER_FPS_MAX);
    this.fpsSliderEl.step = '2';
    this.fpsSliderEl.value = String(TRAINER_DEFAULT_FPS);
    this.fpsSliderEl.dataset.testid = 'trainer-fps';
    this.fpsSliderEl.setAttribute('aria-label', 'Game Speed FPS');

    const fpsPresetsRow = createEl('div');
    fpsPresetsRow.style.display = 'grid';
    fpsPresetsRow.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
    fpsPresetsRow.style.gap = '6px';

    for (const preset of FPS_PRESETS) {
      const btn = createEl('button', 'mode-btn', preset.label);
      btn.type = 'button';
      btn.dataset.testid = preset.testId;
      btn.setAttribute('aria-pressed', 'false');
      const onClick = (): void => {
        if (this.destroyed) {
          return;
        }
        const clamped = clampTrainerFps(preset.value);
        this.state = { ...this.state, fps: clamped };
        this.syncFpsUi(clamped, true);
        this.deps.onCommand('setFps', clamped);
      };
      btn.addEventListener('click', onClick);
      fpsPresetsRow.appendChild(btn);
      this.fpsPresetEntries.push({ value: preset.value, button: btn, onClick });
    }

    fpsCard.append(fpsHeader, this.fpsSliderEl, fpsPresetsRow);
    tempoSection.append(tempoCard, fpsCard);
    this.root.appendChild(tempoSection);

    // 4. Resources & Combat Actions
    const resourcesSection = createEl('section');
    resourcesSection.appendChild(createEl('h3', 'section-heading', 'Resources & Combat'));

    const quickGrid = createEl('div', 'trainer-quick-grid');
    quickGrid.append(
      this.createActionButton(
        '+1,000 Soulons',
        'trainer-add-1k',
        'trainer-action-btn trainer-action-btn--gold',
        'addSoulons',
        1000,
      ),
      this.createActionButton(
        '+10,000 Soulons',
        'trainer-add-10k',
        'trainer-action-btn trainer-action-btn--gold',
        'addSoulons',
        10000,
      ),
      this.createActionButton(
        '+100,000 Soulons',
        'trainer-add-100k',
        'trainer-action-btn trainer-action-btn--gold',
        'addSoulons',
        100000,
      ),
      this.createActionButton(
        'Refill Armor / Life',
        'trainer-refill-armor',
        'trainer-action-btn',
        'refillArmor',
      ),
    );
    resourcesSection.appendChild(quickGrid);
    this.root.appendChild(resourcesSection);

    // 5. RS2-Only Section (hidden cleanly when game === 'rs1')
    this.rs2SectionEl = createEl('section');
    this.rs2SectionEl.dataset.testid = 'trainer-rs2-section';
    this.rs2SectionEl.style.display = 'flex';
    this.rs2SectionEl.style.flexDirection = 'column';
    this.rs2SectionEl.style.gap = '10px';

    const starsHeading = createEl('h3', 'section-heading', 'Stars & Instant Power-Ups (RS2)');
    starsHeading.style.marginBottom = '0';

    const starsGrid = createEl('div', 'trainer-quick-grid');
    starsGrid.append(
      this.createActionButton(
        '+10 Stars',
        'trainer-add-10stars',
        'trainer-action-btn trainer-action-btn--gold',
        'addStars',
        10,
      ),
      this.createActionButton(
        '+50 Stars',
        'trainer-add-50stars',
        'trainer-action-btn trainer-action-btn--gold',
        'addStars',
        50,
      ),
    );

    const bonusLabel = createEl('div', 'metric-label', 'Instant Power-Ups');
    const bonusGrid = createEl('div', 'trainer-bonus-grid');
    for (const bonus of RS2_BONUSES) {
      bonusGrid.appendChild(
        this.createActionButton(
          bonus.label,
          bonus.testId,
          'trainer-action-btn',
          'triggerBonus',
          bonus.id,
        ),
      );
    }

    this.rs2SectionEl.append(starsHeading, starsGrid, bonusLabel, bonusGrid);
    this.root.appendChild(this.rs2SectionEl);

    // 6. Progression Shortcut & Reset
    const progressionSection = createEl('section');
    progressionSection.style.display = 'flex';
    progressionSection.style.flexDirection = 'column';
    progressionSection.style.gap = '8px';
    progressionSection.appendChild(createEl('h3', 'section-heading', 'Progression & Defaults'));

    this.unlockNoteEl = createEl(
      'div',
      'save-status-note',
      'Applies a 100% maxed sandbox save (174/174 pts, all skins & upgrades) to the active profile.',
    );

    const progressionGrid = createEl('div', 'trainer-quick-grid');

    this.unlockAllBtn = createEl(
      'button',
      'trainer-action-btn trainer-action-btn--gold',
      'Unlock All 100%',
    );
    this.unlockAllBtn.type = 'button';
    this.unlockAllBtn.dataset.testid = 'trainer-unlock-all';

    this.resetBtn = createEl(
      'button',
      'trainer-action-btn trainer-action-btn--crimson',
      'Reset Trainer Defaults',
    );
    this.resetBtn.type = 'button';
    this.resetBtn.dataset.testid = 'trainer-reset';

    progressionGrid.append(this.unlockAllBtn, this.resetBtn);
    progressionSection.append(this.unlockNoteEl, progressionGrid);
    this.root.appendChild(progressionSection);

    // Bind handlers
    this.handleGodModeClick = (): void => {
      if (this.destroyed) {
        return;
      }
      this.deps.onCommand('setGodMode', !this.state.godMode);
    };

    this.handleInfAmmoClick = (): void => {
      if (this.destroyed) {
        return;
      }
      this.deps.onCommand('setInfiniteAmmo', !this.state.infiniteAmmo);
    };

    this.handleInfStaminaClick = (): void => {
      if (this.destroyed) {
        return;
      }
      this.deps.onCommand('setInfiniteStamina', !this.state.infiniteStamina);
    };

    this.handleTempoDragStart = (): void => {
      this.draggingTempo = true;
    };

    this.handleTempoInput = (): void => {
      if (this.destroyed) {
        return;
      }
      const nextTempo = clampScrollTempo(Number(this.tempoSliderEl.value));
      this.state = { ...this.state, scrollTempo: nextTempo };
      this.syncTempoUi(nextTempo, false);
      this.deps.onCommand('setScrollTempo', nextTempo);
    };

    this.handleTempoDragEnd = (): void => {
      this.draggingTempo = false;
    };

    this.handleFpsDragStart = (): void => {
      this.draggingFps = true;
    };

    this.handleFpsInput = (): void => {
      if (this.destroyed) {
        return;
      }
      const nextFps = clampTrainerFps(Number(this.fpsSliderEl.value));
      this.state = { ...this.state, fps: nextFps };
      this.syncFpsUi(nextFps, false);
      this.deps.onCommand('setFps', nextFps);
    };

    this.handleFpsDragEnd = (): void => {
      this.draggingFps = false;
    };

    this.handleUnlockAllClick = (): void => {
      if (this.destroyed || this.unlockBusy) {
        return;
      }
      void this.executeUnlockAll();
    };

    this.handleResetClick = (): void => {
      if (this.destroyed) {
        return;
      }
      this.state = {
        ...this.state,
        godMode: false,
        infiniteAmmo: false,
        infiniteStamina: false,
        scrollTempo: TRAINER_DEFAULT_SCROLL_TEMPO,
        fps: TRAINER_DEFAULT_FPS,
      };
      this.renderState();
      this.deps.onCommand('setGodMode', false);
      this.deps.onCommand('setInfiniteAmmo', false);
      this.deps.onCommand('setInfiniteStamina', false);
      this.deps.onCommand('setScrollTempo', TRAINER_DEFAULT_SCROLL_TEMPO);
      this.deps.onCommand('setFps', TRAINER_DEFAULT_FPS);
    };

    this.handleLoadoutsStripClick = (event: MouseEvent): void => {
      if (this.destroyed) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const btn = target.closest('button[data-loadout-action]');
      if (!(btn instanceof HTMLButtonElement)) {
        return;
      }
      const action = btn.dataset.loadoutAction;
      const loadoutId = btn.dataset.loadoutId;
      if (!action || !loadoutId) {
        return;
      }
      btn.blur();

      const loadout = this.loadoutStore.getById(loadoutId);
      if (!loadout) {
        return;
      }

      if (action === 'apply') {
        this.applyLoadout(loadout);
      } else if (action === 'delete' && !loadout.builtIn) {
        const deleted = this.loadoutStore.deleteCustomLoadout(loadout.id);
        if (deleted) {
          this.renderLoadouts();
          this.deps.onLoadoutDeleted?.(loadout);
        }
      }
    };

    this.handleLoadoutSaveSubmit = (event: SubmitEvent): void => {
      event.preventDefault();
      if (this.destroyed) {
        return;
      }
      const rawName = this.loadoutNameInputEl.value;
      const settings = extractTrainerLoadoutSettings(this.state);
      const saved = this.loadoutStore.saveCustomLoadout(rawName, settings);
      this.loadoutNameInputEl.value = '';
      this.loadoutNameInputEl.blur();
      this.renderLoadouts();
      this.deps.onLoadoutSaved?.(saved);
    };

    this.handleLoadoutNameKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.loadoutNameInputEl.value = '';
        this.loadoutNameInputEl.blur();
      }
    };

    this.godModeRefs.button.addEventListener('click', this.handleGodModeClick);
    this.infAmmoRefs.button.addEventListener('click', this.handleInfAmmoClick);
    this.infStaminaRefs.button.addEventListener('click', this.handleInfStaminaClick);

    this.tempoSliderEl.addEventListener('pointerdown', this.handleTempoDragStart);
    this.tempoSliderEl.addEventListener('mousedown', this.handleTempoDragStart);
    this.tempoSliderEl.addEventListener('touchstart', this.handleTempoDragStart, {
      passive: true,
    });
    this.tempoSliderEl.addEventListener('input', this.handleTempoInput);
    this.tempoSliderEl.addEventListener('change', this.handleTempoDragEnd);
    this.tempoSliderEl.addEventListener('pointerup', this.handleTempoDragEnd);
    this.tempoSliderEl.addEventListener('pointercancel', this.handleTempoDragEnd);
    this.tempoSliderEl.addEventListener('mouseup', this.handleTempoDragEnd);
    this.tempoSliderEl.addEventListener('touchend', this.handleTempoDragEnd);
    this.tempoSliderEl.addEventListener('blur', this.handleTempoDragEnd);

    this.fpsSliderEl.addEventListener('pointerdown', this.handleFpsDragStart);
    this.fpsSliderEl.addEventListener('mousedown', this.handleFpsDragStart);
    this.fpsSliderEl.addEventListener('touchstart', this.handleFpsDragStart, {
      passive: true,
    });
    this.fpsSliderEl.addEventListener('input', this.handleFpsInput);
    this.fpsSliderEl.addEventListener('change', this.handleFpsDragEnd);
    this.fpsSliderEl.addEventListener('pointerup', this.handleFpsDragEnd);
    this.fpsSliderEl.addEventListener('pointercancel', this.handleFpsDragEnd);
    this.fpsSliderEl.addEventListener('mouseup', this.handleFpsDragEnd);
    this.fpsSliderEl.addEventListener('touchend', this.handleFpsDragEnd);
    this.fpsSliderEl.addEventListener('blur', this.handleFpsDragEnd);

    this.unlockAllBtn.addEventListener('click', this.handleUnlockAllClick);
    this.resetBtn.addEventListener('click', this.handleResetClick);
    this.loadoutsStripEl.addEventListener('click', this.handleLoadoutsStripClick);
    this.loadoutSaveFormEl.addEventListener('submit', this.handleLoadoutSaveSubmit);
    this.loadoutNameInputEl.addEventListener('keydown', this.handleLoadoutNameKeyDown);

    this.renderLoadouts();
    this.renderState();
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public updateState(state: TrainerState): void {
    if (this.destroyed) {
      return;
    }
    this.state = { ...state };
    this.renderState();
  }

  public refreshLoadouts(): void {
    if (this.destroyed) {
      return;
    }
    this.renderLoadouts();
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.godModeRefs.button.removeEventListener('click', this.handleGodModeClick);
    this.infAmmoRefs.button.removeEventListener('click', this.handleInfAmmoClick);
    this.infStaminaRefs.button.removeEventListener('click', this.handleInfStaminaClick);

    this.tempoSliderEl.removeEventListener('pointerdown', this.handleTempoDragStart);
    this.tempoSliderEl.removeEventListener('mousedown', this.handleTempoDragStart);
    this.tempoSliderEl.removeEventListener('touchstart', this.handleTempoDragStart);
    this.tempoSliderEl.removeEventListener('input', this.handleTempoInput);
    this.tempoSliderEl.removeEventListener('change', this.handleTempoDragEnd);
    this.tempoSliderEl.removeEventListener('pointerup', this.handleTempoDragEnd);
    this.tempoSliderEl.removeEventListener('pointercancel', this.handleTempoDragEnd);
    this.tempoSliderEl.removeEventListener('mouseup', this.handleTempoDragEnd);
    this.tempoSliderEl.removeEventListener('touchend', this.handleTempoDragEnd);
    this.tempoSliderEl.removeEventListener('blur', this.handleTempoDragEnd);

    this.fpsSliderEl.removeEventListener('pointerdown', this.handleFpsDragStart);
    this.fpsSliderEl.removeEventListener('mousedown', this.handleFpsDragStart);
    this.fpsSliderEl.removeEventListener('touchstart', this.handleFpsDragStart);
    this.fpsSliderEl.removeEventListener('input', this.handleFpsInput);
    this.fpsSliderEl.removeEventListener('change', this.handleFpsDragEnd);
    this.fpsSliderEl.removeEventListener('pointerup', this.handleFpsDragEnd);
    this.fpsSliderEl.removeEventListener('pointercancel', this.handleFpsDragEnd);
    this.fpsSliderEl.removeEventListener('mouseup', this.handleFpsDragEnd);
    this.fpsSliderEl.removeEventListener('touchend', this.handleFpsDragEnd);
    this.fpsSliderEl.removeEventListener('blur', this.handleFpsDragEnd);

    for (const entry of this.tempoPresetEntries) {
      entry.button.removeEventListener('click', entry.onClick);
    }
    this.tempoPresetEntries.length = 0;

    for (const entry of this.fpsPresetEntries) {
      entry.button.removeEventListener('click', entry.onClick);
    }
    this.fpsPresetEntries.length = 0;

    for (const binding of this.actionBindings) {
      binding.button.removeEventListener('click', binding.onClick);
    }
    this.actionBindings.length = 0;

    this.unlockAllBtn.removeEventListener('click', this.handleUnlockAllClick);
    this.resetBtn.removeEventListener('click', this.handleResetClick);
    this.loadoutsStripEl.removeEventListener('click', this.handleLoadoutsStripClick);
    this.loadoutSaveFormEl.removeEventListener('submit', this.handleLoadoutSaveSubmit);
    this.loadoutNameInputEl.removeEventListener('keydown', this.handleLoadoutNameKeyDown);
    this.loadoutChipButtons.clear();
    this.renderedLoadouts = [];

    this.root.remove();
  }

  private applyLoadout(loadout: TrainerLoadout): void {
    const { settings } = loadout;
    this.state = {
      ...this.state,
      godMode: settings.godMode,
      infiniteAmmo: settings.infiniteAmmo,
      infiniteStamina: settings.infiniteStamina,
      scrollTempo: settings.scrollTempo,
      fps: settings.fps,
    };
    this.renderState();

    if (this.deps.onApplyLoadout) {
      this.deps.onApplyLoadout(loadout);
      return;
    }

    this.deps.onCommand('setGodMode', settings.godMode);
    this.deps.onCommand('setInfiniteAmmo', settings.infiniteAmmo);
    this.deps.onCommand('setInfiniteStamina', settings.infiniteStamina);
    this.deps.onCommand('setScrollTempo', settings.scrollTempo);
    this.deps.onCommand('setFps', settings.fps);
  }

  private renderLoadouts(): void {
    const allLoadouts = this.loadoutStore.listAllLoadouts();
    const customCount = allLoadouts.reduce((acc, item) => acc + (item.builtIn ? 0 : 1), 0);
    this.loadoutsCountEl.textContent = `${customCount} / ${MAX_CUSTOM_TRAINER_LOADOUTS} Custom`;
    this.loadoutsCountEl.className =
      customCount > 0 ? 'stat-pill stat-pill--gold' : 'stat-pill stat-pill--slate';

    this.renderedLoadouts = allLoadouts;
    this.loadoutChipButtons.clear();

    const frag = document.createDocumentFragment();
    for (const loadout of allLoadouts) {
      const wrap = createEl(
        'div',
        loadout.builtIn ? 'trainer-loadout-item' : 'trainer-loadout-item is-custom',
      );

      const applyBtn = createEl(
        'button',
        loadout.builtIn ? 'trainer-loadout-chip' : 'trainer-loadout-chip is-custom',
        loadout.name,
      );
      applyBtn.type = 'button';
      applyBtn.dataset.testid = `trainer-loadout-${loadout.id}`;
      applyBtn.dataset.loadoutAction = 'apply';
      applyBtn.dataset.loadoutId = loadout.id;
      applyBtn.title = loadout.description;
      applyBtn.setAttribute('aria-pressed', 'false');
      this.loadoutChipButtons.set(loadout.id, applyBtn);
      wrap.appendChild(applyBtn);

      if (!loadout.builtIn) {
        const delBtn = createEl('button', 'trainer-loadout-delete', '×');
        delBtn.type = 'button';
        delBtn.dataset.testid = `trainer-loadout-delete-${loadout.id}`;
        delBtn.dataset.loadoutAction = 'delete';
        delBtn.dataset.loadoutId = loadout.id;
        delBtn.title = `Delete custom loadout "${loadout.name}"`;
        delBtn.setAttribute('aria-label', `Delete custom loadout ${loadout.name}`);
        wrap.appendChild(delBtn);
      }

      frag.appendChild(wrap);
    }

    this.loadoutsStripEl.replaceChildren(frag);
    this.syncLoadoutActiveStates();
  }

  private syncLoadoutActiveStates(): void {
    for (const loadout of this.renderedLoadouts) {
      const btn = this.loadoutChipButtons.get(loadout.id);
      if (!btn) {
        continue;
      }
      const active = matchesTrainerLoadout(this.state, loadout);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  private createActionButton(
    label: string,
    testId: string,
    className: string,
    action: string,
    arg?: string | number | boolean,
  ): HTMLButtonElement {
    const button = createEl('button', className, label);
    button.type = 'button';
    button.dataset.testid = testId;
    const onClick = (): void => {
      if (this.destroyed) {
        return;
      }
      if (arg !== undefined) {
        this.deps.onCommand(action, arg);
      } else {
        this.deps.onCommand(action);
      }
    };
    button.addEventListener('click', onClick);
    this.actionBindings.push({ button, onClick });
    return button;
  }

  private async executeUnlockAll(): Promise<void> {
    if (this.deps.requestConfirm) {
      const isRs1 = this.state.game === 'rs1';
      const approved = await this.deps.requestConfirm({
        title: `Unlock All 100% (${isRs1 ? 'Rogue Soul 1' : 'Rogue Soul 2'})?`,
        message: isRs1
          ? 'This will overwrite the active profile Rogue Soul 1 save with all 44 awards, 7 Platinum medals, and every skin/weapon unlocked, then reload.'
          : 'This will overwrite the active profile Rogue Soul 2 save with a 100% maxed sandbox (174/174 pts, all skins & upgrades), then reload.',
        confirmLabel: 'Unlock 100%',
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!approved || this.destroyed) {
        return;
      }
    }

    this.unlockBusy = true;
    this.unlockAllBtn.disabled = true;
    this.unlockAllBtn.textContent = 'Unlocking...';
    try {
      await this.deps.onUnlockAll();
    } finally {
      if (!this.destroyed) {
        this.unlockBusy = false;
        this.unlockAllBtn.disabled = false;
        this.unlockAllBtn.textContent = 'Unlock All 100%';
      }
    }
  }

  private syncTempoUi(tempo: number, updateSlider: boolean): void {
    const clamped = clampScrollTempo(tempo);
    if (updateSlider) {
      this.tempoSliderEl.value = clamped.toFixed(2);
    }
    this.tempoValueEl.textContent = `${clamped.toFixed(2)}×`;
    this.tempoSliderEl.setAttribute('aria-valuetext', `${clamped.toFixed(2)}x scroll speed`);

    for (const entry of this.tempoPresetEntries) {
      const isActive = Math.abs(clamped - entry.value) < TEMPO_MATCH_EPSILON;
      entry.button.classList.toggle('is-active', isActive);
      entry.button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }

  private syncFpsUi(fps: number, updateSlider: boolean): void {
    const clamped = clampTrainerFps(fps);
    if (updateSlider) {
      this.fpsSliderEl.value = String(clamped);
    }
    this.fpsValueEl.textContent = `${clamped} FPS`;
    this.fpsSliderEl.setAttribute('aria-valuetext', `${clamped} frames per second`);

    for (const entry of this.fpsPresetEntries) {
      const isActive = clamped === entry.value;
      entry.button.classList.toggle('is-active', isActive);
      entry.button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }

  private renderState(): void {
    const { state } = this;
    const isRs1 = state.game === 'rs1';
    const gameLabel = isRs1 ? 'RS1' : 'RS2';

    // Connection Status Bar
    this.statusBarEl.classList.toggle('is-connected', state.connected);
    this.statusBarEl.classList.toggle('is-offline', !state.connected);
    if (state.connected) {
      this.statusTextEl.textContent = `Live Bridge Connected • ${gameLabel} • ${state.viewWidth}×600 @ ${state.fps} FPS`;
      this.statusModeEl.textContent = state.running ? 'In Run' : 'Standby';
      this.statusModeEl.className = state.running
        ? 'stat-pill stat-pill--emerald'
        : 'stat-pill stat-pill--gold';
    } else {
      this.statusTextEl.textContent = 'Connecting to game runtime...';
      this.statusModeEl.textContent = 'Offline';
      this.statusModeEl.className = 'stat-pill';
    }

    // Core Cheats
    setToggleCardState(this.godModeRefs, state.godMode);
    setToggleCardState(this.infAmmoRefs, state.infiniteAmmo);
    setToggleCardState(this.infStaminaRefs, state.infiniteStamina);

    this.infAmmoRefs.descEl.textContent = isRs1 ? 'Unlimited Daggers' : 'Unlimited Projectiles';
    this.infStaminaRefs.descEl.textContent = isRs1
      ? 'Unlimited Parachute & Double Jumps'
      : 'Unlimited Stamina, Glide & Jumps';

    // Sliders & Presets
    this.syncTempoUi(state.scrollTempo, !this.draggingTempo);
    this.syncFpsUi(state.fps, !this.draggingFps);
    this.syncLoadoutActiveStates();

    // RS2-only section visibility
    this.rs2SectionEl.hidden = isRs1;

    // Progression helper copy
    this.unlockNoteEl.textContent = isRs1
      ? 'Unlocks all 44 awards, 7 Platinum medals, and every skin, weapon & challenge in Rogue Soul 1.'
      : 'Applies a 100% maxed sandbox save (174/174 pts, all skins & upgrades) to the active profile.';
  }
}
