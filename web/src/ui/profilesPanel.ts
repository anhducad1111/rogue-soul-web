/**
 * Unified Dual-Game Player Profiles & Live Save Inspector Panel for
 * Rogue Soul 1 & Rogue Soul 2.
 *
 * Manages named dual-game profiles (create, switch, export, import, delete),
 * live AMF3/AMF0 SharedObject telemetry for the active game (RS1 or RS2),
 * RS2 sandbox presets and custom binary save patching, and guarded active-game
 * save resets.
 *
 * Strictly decoupled from the Ruffle runtime adapter; all persistence flows
 * through `PlayerProfileManager` and injected callback dependencies.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/profiles.css';
import {
  RS2_COMPLETION_POINTS_MAX,
  RS2_STARS_MAX,
} from '../core/rs2Schema';
import {
  MAX_ROLLING_BACKUPS_PER_GAME,
  VALID_PROFILE_AVATARS,
  type PlayerProfileManager,
  type PlayerProfileRecord,
  type PlayerProfileSummary,
  type ProfileAvatar,
  type RollingBackupSnapshot,
} from '../core/profileManager';
import {
  applyRs1SavePatchToBundle,
  buildRs1PresetSaveBundle,
  RS1_VALID_WEAPON_IDS,
  type Rs1CustomSavePatch,
  type Rs1SavePresetId,
} from '../core/rs1SaveBuilder';
import {
  inspectRs1Saves,
  RS1_MEDALS_MAX,
  RS1_SKIN_LABELS,
  RS1_WEAPON_LABELS,
  type RogueSoul1SaveSummary,
} from '../core/rs1SaveInspector';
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
import { formatBackupDiffPreview } from '../core/saveTelemetry';
import { exportRuffleSaveBundle, type GameId } from '../core/solCodec';
import {
  inspectRawSolEntries,
  type RawSolEntry,
  type RawSolFieldNode,
} from '../core/solInspector';
import {
  importCollectionBackup,
  parseCollectionBackup,
  serializeCollectionBackup,
  type CollectionBackupSummary,
} from '../core/collectionBackup';
import {
  extractSolFileFromBase64,
  mergeSolFilesIntoBundle,
  type SolBinaryInput,
} from '../core/solTransfer';
import type { ConfirmDialogOptions } from './confirmDialog';

export type { CollectionBackupSummary };

export interface ProfilesPanelDeps {
  profileManager: PlayerProfileManager;
  getActiveGame: () => GameId;
  rs1SwfPath: string;
  rs2SwfPath: string;
  onProfileSwitched: (profile: PlayerProfileRecord) => Promise<void>;
  onGameReloadRequired: () => Promise<void>;
  onSaveUpdated: () => void;
  onToast: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
  onRenameProfile?: (profileId: string, newName: string) => void;
  onExportTrophyCard?: () => void;
  onCollectionRestored?: (summary: CollectionBackupSummary) => Promise<void> | void;
  requestConfirm?: (opts: ConfirmDialogOptions) => Promise<boolean>;
}

interface AvatarStyleSpec {
  readonly letter: string;
  readonly label: string;
  readonly borderColor: string;
  readonly background: string;
  readonly color: string;
}

interface PresetDescriptor {
  readonly id: SavePresetId;
  readonly label: string;
  readonly detail: string;
}

interface Rs1PresetDescriptor {
  readonly id: Rs1SavePresetId;
  readonly label: string;
  readonly detail: string;
}

interface ProfileButtonEntry {
  readonly button: HTMLButtonElement;
  readonly forceDisabled: boolean;
}

interface AvatarOptionEntry {
  readonly avatar: ProfileAvatar;
  readonly button: HTMLButtonElement;
  readonly onClick: () => void;
}

const AVATAR_SPECS: Readonly<Record<ProfileAvatar, AvatarStyleSpec>> = {
  rogue: {
    letter: 'R',
    label: 'Rogue',
    borderColor: 'rgba(220, 38, 38, 0.58)',
    background: 'radial-gradient(circle at 30% 30%, rgba(220, 38, 38, 0.36), rgba(15, 17, 24, 0.94))',
    color: '#fecaca',
  },
  assassin: {
    letter: 'A',
    label: 'Assassin',
    borderColor: 'rgba(34, 197, 94, 0.55)',
    background: 'radial-gradient(circle at 30% 30%, rgba(34, 197, 94, 0.32), rgba(13, 20, 18, 0.94))',
    color: '#bbf7d0',
  },
  knight: {
    letter: 'K',
    label: 'Knight',
    borderColor: 'rgba(56, 189, 248, 0.55)',
    background: 'radial-gradient(circle at 30% 30%, rgba(56, 189, 248, 0.32), rgba(13, 19, 28, 0.94))',
    color: '#bae6fd',
  },
  mage: {
    letter: 'M',
    label: 'Mage',
    borderColor: 'rgba(168, 85, 247, 0.58)',
    background: 'radial-gradient(circle at 30% 30%, rgba(168, 85, 247, 0.34), rgba(20, 14, 28, 0.94))',
    color: '#e9d5ff',
  },
  gold: {
    letter: 'G',
    label: 'Gold',
    borderColor: 'rgba(226, 179, 104, 0.72)',
    background: 'radial-gradient(circle at 30% 30%, rgba(226, 179, 104, 0.38), rgba(24, 19, 11, 0.94))',
    color: '#fde68a',
  },
};

const RS2_SAVE_PRESETS: readonly PresetDescriptor[] = [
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

const RS1_SAVE_PRESETS: readonly Rs1PresetDescriptor[] = [
  {
    id: 'fresh',
    label: 'Fresh Start',
    detail: 'Clean 0% reset, Default skin & Rogue Dagger',
  },
  {
    id: 'challenges',
    label: 'Challenges Unlocked',
    detail: 'Story complete, all 5 challenges ready',
  },
  {
    id: 'collector',
    label: 'Collector Midgame',
    detail: 'Midgame medals, awards, Scimitar & White skin',
  },
  {
    id: 'maxed100',
    label: '100% Maxed RS1',
    detail: '44/44 awards, 28/28 medals, all skins & weapons',
  },
];

const NUMBER_FORMATTER = new Intl.NumberFormat('en-US');

const EMPTY_READ_STORAGE: Pick<Storage, 'length' | 'key' | 'getItem'> = {
  length: 0,
  key: () => null,
  getItem: () => null,
};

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

function toProfileSlug(name: string, fallbackId: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug.length > 0 ? slug : fallbackId;
}

function findPresetDescriptor(id: string | undefined): PresetDescriptor | null {
  if (!id) {
    return null;
  }
  return RS2_SAVE_PRESETS.find((preset) => preset.id === id) ?? null;
}

function findRs1PresetDescriptor(id: string | undefined): Rs1PresetDescriptor | null {
  if (!id) {
    return null;
  }
  return RS1_SAVE_PRESETS.find((preset) => preset.id === id) ?? null;
}

function buildBundleReadStorage(
  entries: Readonly<Record<string, string>>,
  prefix: string,
): Pick<Storage, 'length' | 'key' | 'getItem'> {
  const keys = Object.keys(entries);
  const fullMap = new Map<string, string>();
  for (const key of keys) {
    fullMap.set(`${prefix}${key}`, entries[key]);
  }
  const fullKeys = Array.from(fullMap.keys());
  return {
    get length(): number {
      return fullKeys.length;
    },
    key(index: number): string | null {
      return fullKeys[index] ?? null;
    },
    getItem(k: string): string | null {
      return fullMap.get(k) ?? null;
    },
  };
}

function formatBackupTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const mon = date.toLocaleString('en-US', { month: 'short' });
  const day = date.getDate();
  return `${mon} ${day}, ${hh}:${mm}:${ss}`;
}

function getGameTitle(gameId: GameId): string {
  return gameId === 'rs1' ? 'Rogue Soul 1' : 'Rogue Soul 2';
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

function applyAvatarStyles(el: HTMLElement, avatar: ProfileAvatar): void {
  const spec = AVATAR_SPECS[avatar];
  el.textContent = spec.letter;
  el.style.borderColor = spec.borderColor;
  el.style.background = spec.background;
  el.style.color = spec.color;
  el.style.fontFamily = 'var(--font-display)';
  el.style.fontWeight = '800';
}

function getSafeReadStorage(): Pick<Storage, 'length' | 'key' | 'getItem'> {
  try {
    return window.localStorage;
  } catch {
    return EMPTY_READ_STORAGE;
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createRawSolChevronSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'raw-sol-chevron');

  const poly = document.createElementNS(SVG_NS, 'polyline');
  poly.setAttribute('points', '9 18 15 12 9 6');
  svg.appendChild(poly);
  return svg;
}

function formatByteLength(bytes: number): string {
  const safe = Math.max(0, Math.round(bytes));
  if (safe < 1024) {
    return `${safe} B`;
  }
  return `${(safe / 1024).toFixed(1)} KB`;
}

function fieldNodeMatchesQuery(node: RawSolFieldNode, query: string): boolean {
  if (
    node.key.toLowerCase().includes(query) ||
    node.summary.toLowerCase().includes(query)
  ) {
    return true;
  }
  if (node.children) {
    for (const child of node.children) {
      if (fieldNodeMatchesQuery(child, query)) {
        return true;
      }
    }
  }
  return false;
}

function entryMatchesQuery(entry: RawSolEntry, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  if (
    entry.logicalKey.toLowerCase().includes(query) ||
    entry.solName.toLowerCase().includes(query) ||
    entry.fullKey.toLowerCase().includes(query)
  ) {
    return true;
  }
  if (entry.decodeError && entry.decodeError.toLowerCase().includes(query)) {
    return true;
  }
  for (const field of entry.fields) {
    if (fieldNodeMatchesQuery(field, query)) {
      return true;
    }
  }
  return false;
}

function buildRawSolFieldItem(node: RawSolFieldNode, query: string): HTMLLIElement {
  const hasChildren = node.children !== undefined && node.children.length > 0;
  const selfMatch =
    query.length > 0 &&
    (node.key.toLowerCase().includes(query) || node.summary.toLowerCase().includes(query));

  if (!hasChildren) {
    const li = createEl('li', selfMatch ? 'raw-sol-leaf is-match' : 'raw-sol-leaf');
    const keyEl = createEl('span', 'raw-sol-field-key', node.key);
    const sepEl = createEl('span', 'raw-sol-field-sep', ': ');
    const valEl = createEl('span', `raw-sol-field-val raw-sol-kind-${node.kind}`, node.summary);
    li.append(keyEl, sepEl, valEl);
    return li;
  }

  const li = createEl('li', 'raw-sol-branch');
  const details = createEl('details', 'raw-sol-node');
  const childQuery = selfMatch ? '' : query;
  if (query.length > 0 && !selfMatch) {
    details.open = true;
  }

  const summary = createEl('summary', selfMatch ? 'raw-sol-node-summary is-match' : 'raw-sol-node-summary');
  summary.append(
    createEl('span', 'raw-sol-field-key', node.key),
    createEl('span', 'raw-sol-field-sep', ': '),
    createEl('span', `raw-sol-field-val raw-sol-kind-${node.kind}`, node.summary),
  );

  const ul = createEl('ul', 'raw-sol-tree');
  for (const child of node.children ?? []) {
    if (childQuery.length > 0 && !fieldNodeMatchesQuery(child, childQuery)) {
      continue;
    }
    ul.appendChild(buildRawSolFieldItem(child, childQuery));
  }

  details.append(summary, ul);
  li.appendChild(details);
  return li;
}

export class ProfilesPanel {
  private readonly deps: ProfilesPanelDeps;
  private readonly root: HTMLDivElement;

  // Section 1: Player Profiles
  private readonly profileListEl: HTMLDivElement;
  private readonly deleteConfirmBar: HTMLDivElement;
  private readonly deleteConfirmText: HTMLSpanElement;
  private readonly deleteConfirmCancelBtn: HTMLButtonElement;
  private readonly deleteConfirmBtn: HTMLButtonElement;
  private readonly createFormEl: HTMLFormElement;
  private readonly newNameInput: HTMLInputElement;
  private readonly createBtn: HTMLButtonElement;
  private readonly importProfileBtn: HTMLButtonElement;
  private readonly trophyCardBtn: HTMLButtonElement;
  private readonly importFileInput: HTMLInputElement;
  private readonly dropzoneEl: HTMLDivElement;
  private readonly collectionExportBtn: HTMLButtonElement;
  private readonly collectionImportBtn: HTMLButtonElement;
  private readonly collectionImportInput: HTMLInputElement;
  private readonly avatarOptions: AvatarOptionEntry[] = [];
  private profileActionButtons: ProfileButtonEntry[] = [];
  private cachedProfiles: PlayerProfileSummary[] = [];
  private selectedAvatar: ProfileAvatar = 'rogue';
  private pendingDeleteProfileId: string | null = null;
  private editingProfileId: string | null = null;
  private dropzoneDragDepth = 0;

  // Section 2: Active Game Save Inspector & Tools
  private readonly inspectorHeadingEl: HTMLHeadingElement;
  private readonly refreshBtn: HTMLButtonElement;
  private readonly telemetryContainerEl: HTMLDivElement;

  // RS2-only tools (presets + custom patcher)
  private readonly rs2ToolsContainerEl: HTMLDivElement;
  private readonly presetGridEl: HTMLDivElement;
  private readonly presetButtons: HTMLButtonElement[] = [];
  private readonly soulonsInput: HTMLInputElement;
  private readonly starsInput: HTMLInputElement;
  private readonly zonesCheckbox: HTMLInputElement;
  private readonly skillsCheckbox: HTMLInputElement;
  private readonly upgradesCheckbox: HTMLInputElement;
  private readonly arenaCheckbox: HTMLInputElement;
  private readonly challengesCheckbox: HTMLInputElement;
  private readonly survivalCheckbox: HTMLInputElement;
  private readonly skinsCheckbox: HTMLInputElement;
  private readonly sandboxApplyBtn: HTMLButtonElement;

  // RS1-only tools (presets + custom patcher)
  private readonly rs1ToolsContainerEl: HTMLDivElement;
  private readonly rs1PresetGridEl: HTMLDivElement;
  private readonly rs1PresetButtons: HTMLButtonElement[] = [];
  private readonly rs1ScoreInput: HTMLInputElement;
  private readonly rs1DistanceInput: HTMLInputElement;
  private readonly rs1KillsInput: HTMLInputElement;
  private readonly rs1ZoneInput: HTMLInputElement;
  private readonly rs1ComboInput: HTMLInputElement;
  private readonly rs1SkinSelect: HTMLSelectElement;
  private readonly rs1WeaponSelect: HTMLSelectElement;
  private readonly rs1ChallengesCheckbox: HTMLInputElement;
  private readonly rs1CompletedCheckbox: HTMLInputElement;
  private readonly rs1MedalsCheckbox: HTMLInputElement;
  private readonly rs1AwardsCheckbox: HTMLInputElement;
  private readonly rs1SandboxApplyBtn: HTMLButtonElement;

  // Rolling Backups
  private readonly backupsHeaderTitleEl: HTMLHeadingElement;
  private readonly createBackupBtn: HTMLButtonElement;
  private readonly backupsListEl: HTMLDivElement;
  private backupActionButtons: HTMLButtonElement[] = [];

  // Read-Only AMF3/AMF0 Raw .sol Inspector (collapsible)
  private readonly rawSolToggleBtn: HTMLButtonElement;
  private readonly rawSolBadgeEl: HTMLSpanElement;
  private readonly rawSolPanelEl: HTMLDivElement;
  private readonly rawSolFilterInput: HTMLInputElement;
  private readonly rawSolRefreshBtn: HTMLButtonElement;
  private readonly rawSolMetaEl: HTMLDivElement;
  private readonly rawSolListEl: HTMLDivElement;
  private rawSolExpanded = false;
  private rawSolFilterQuery = '';
  private rawSolCachedEntries: RawSolEntry[] = [];

  // Clear Active Game Save & Native .sol Binary Import
  private readonly solImportBtn: HTMLButtonElement;
  private readonly solImportInput: HTMLInputElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly resetConfirmBar: HTMLDivElement;
  private readonly resetConfirmText: HTMLSpanElement;
  private readonly resetConfirmCancelBtn: HTMLButtonElement;
  private readonly resetConfirmBtn: HTMLButtonElement;

  private lastRenderedGame: GameId | null = null;
  private busy = false;
  private destroyed = false;

  public constructor(deps: ProfilesPanelDeps) {
    this.deps = deps;

    this.root = createEl('div', 'hub-panel');
    this.root.dataset.testid = 'profiles-panel';

    // =========================================================================
    // Section 1: Player Profiles (Dual-Game RS1 + RS2)
    // =========================================================================
    const profilesSection = createEl('section');
    profilesSection.style.display = 'flex';
    profilesSection.style.flexDirection = 'column';
    profilesSection.style.gap = '10px';
    profilesSection.appendChild(
      createEl('h3', 'section-heading', 'Player Profiles (RS1 & RS2)'),
    );

    this.profileListEl = createEl('div', 'profile-list');
    this.profileListEl.dataset.testid = 'profile-list';
    profilesSection.appendChild(this.profileListEl);

    // Inline profile delete confirmation bar
    this.deleteConfirmBar = createEl('div', 'confirm-bar');
    this.deleteConfirmBar.hidden = true;
    this.deleteConfirmBar.dataset.testid = 'profile-delete-confirm-bar';
    this.deleteConfirmBar.setAttribute('role', 'alert');

    this.deleteConfirmText = createEl('span', 'confirm-bar-text');
    const deleteConfirmActions = createEl('div', 'confirm-bar-actions');

    this.deleteConfirmCancelBtn = createEl('button', 'btn btn-sm btn-ghost', 'Cancel');
    this.deleteConfirmCancelBtn.type = 'button';
    this.deleteConfirmCancelBtn.dataset.testid = 'profile-delete-cancel';

    this.deleteConfirmBtn = createEl('button', 'btn btn-sm btn-danger', 'Confirm Delete');
    this.deleteConfirmBtn.type = 'button';
    this.deleteConfirmBtn.dataset.testid = 'profile-delete-confirm';

    deleteConfirmActions.append(this.deleteConfirmCancelBtn, this.deleteConfirmBtn);
    this.deleteConfirmBar.append(this.deleteConfirmText, deleteConfirmActions);
    profilesSection.appendChild(this.deleteConfirmBar);

    // Create New Profile Form
    this.createFormEl = createEl('form', 'profile-create-form');
    this.createFormEl.dataset.testid = 'profile-create-form';

    this.newNameInput = createEl('input', 'profile-input');
    this.newNameInput.type = 'text';
    this.newNameInput.placeholder = 'New player name...';
    this.newNameInput.maxLength = 48;
    this.newNameInput.autocomplete = 'off';
    this.newNameInput.dataset.testid = 'profile-new-name';
    this.newNameInput.setAttribute('aria-label', 'New player name');

    const avatarRow = createEl('div', 'profile-avatar-picker');
    avatarRow.setAttribute('role', 'group');
    avatarRow.setAttribute('aria-label', 'Profile avatar');

    const avatarLabel = createEl('span', 'metric-label', 'Avatar');
    avatarLabel.style.marginRight = '4px';
    avatarRow.appendChild(avatarLabel);

    for (const avatar of VALID_PROFILE_AVATARS) {
      const spec = AVATAR_SPECS[avatar];
      const optBtn = createEl('button', 'profile-avatar-opt');
      optBtn.type = 'button';
      optBtn.dataset.testid = `profile-avatar-${avatar}`;
      optBtn.dataset.avatar = avatar;
      optBtn.title = spec.label;
      optBtn.setAttribute('aria-label', `${spec.label} avatar`);
      optBtn.setAttribute('aria-pressed', avatar === this.selectedAvatar ? 'true' : 'false');
      applyAvatarStyles(optBtn, avatar);
      optBtn.style.fontSize = '14px';
      if (avatar === this.selectedAvatar) {
        optBtn.classList.add('is-selected');
      }

      const onClick = (): void => {
        if (this.destroyed || this.busy) {
          return;
        }
        this.selectAvatar(avatar);
      };
      optBtn.addEventListener('click', onClick);
      avatarRow.appendChild(optBtn);
      this.avatarOptions.push({ avatar, button: optBtn, onClick });
    }

    const createActionsRow = createEl('div', 'save-actions');

    this.createBtn = createEl('button', 'btn btn-sm btn-primary', 'Create & Switch');
    this.createBtn.type = 'submit';
    this.createBtn.dataset.testid = 'profile-create-btn';

    this.importProfileBtn = createEl(
      'button',
      'btn btn-sm btn-secondary',
      'Import Profile (.json)',
    );
    this.importProfileBtn.type = 'button';
    this.importProfileBtn.dataset.testid = 'profile-import-btn';

    this.trophyCardBtn = createEl(
      'button',
      'btn btn-sm btn-secondary',
      'Trophy Card PNG',
    );
    this.trophyCardBtn.type = 'button';
    this.trophyCardBtn.dataset.testid = 'profiles-trophy-card';
    this.trophyCardBtn.title = 'Export Shareable Completion Trophy Card PNG';

    this.importFileInput = createEl('input', 'save-file-input');
    this.importFileInput.type = 'file';
    this.importFileInput.accept = '.json,application/json';
    this.importFileInput.dataset.testid = 'profile-import-input';

    createActionsRow.append(
      this.createBtn,
      this.importProfileBtn,
      this.trophyCardBtn,
      this.importFileInput,
    );

    this.dropzoneEl = createEl('div', 'profile-dropzone');
    this.dropzoneEl.dataset.testid = 'profile-dropzone';
    this.dropzoneEl.setAttribute('role', 'button');
    this.dropzoneEl.tabIndex = 0;
    this.dropzoneEl.setAttribute('aria-label', 'Drop a profile JSON file here or click to import');
    this.dropzoneEl.append(
      createEl('span', 'profile-dropzone-title', 'Drop profile .json here to import'),
      createEl('span', 'profile-dropzone-sub', 'or click to browse exported player backups'),
    );

    this.createFormEl.append(this.newNameInput, avatarRow, createActionsRow, this.dropzoneEl);
    profilesSection.appendChild(this.createFormEl);

    // 1b. Unified Full Collection Backup (All Profiles, RS1/RS2 Saves, Backups, Loadouts, Speedruns, Keybinds & OST Favorites)
    const collectionCard = createEl('section', 'collection-backup-card');
    collectionCard.dataset.testid = 'collection-backup-card';
    collectionCard.setAttribute('aria-label', 'Full Collection Backup');

    const collectionHeader = createEl('div', 'collection-backup-header');
    const collectionTitle = createEl('h4', 'collection-backup-title', 'Full Collection Backup');
    const collectionSub = createEl(
      'p',
      'collection-backup-sub',
      'Export or restore all profiles, RS1 & RS2 saves, rolling backups, custom loadouts, speedrun PBs/history, keybinds, and OST favorites in one .json file.',
    );
    collectionHeader.append(collectionTitle, collectionSub);

    const collectionActions = createEl('div', 'save-actions');
    this.collectionExportBtn = createEl('button', 'btn btn-sm btn-secondary', 'Export Full Collection');
    this.collectionExportBtn.type = 'button';
    this.collectionExportBtn.dataset.testid = 'collection-export-btn';

    this.collectionImportBtn = createEl('button', 'btn btn-sm btn-primary', 'Import Full Collection');
    this.collectionImportBtn.type = 'button';
    this.collectionImportBtn.dataset.testid = 'collection-import-btn';

    this.collectionImportInput = createEl('input', 'save-file-input');
    this.collectionImportInput.type = 'file';
    this.collectionImportInput.accept = '.json,application/json';
    this.collectionImportInput.dataset.testid = 'collection-import-input';

    collectionActions.append(
      this.collectionExportBtn,
      this.collectionImportBtn,
      this.collectionImportInput,
    );
    collectionCard.append(collectionHeader, collectionActions);
    profilesSection.appendChild(collectionCard);

    this.root.appendChild(profilesSection);

    this.root.appendChild(createEl('hr', 'divider'));

    // =========================================================================
    // Section 2: Active Game Save Inspector & Tools
    // =========================================================================
    const inspectorSection = createEl('section');
    inspectorSection.style.display = 'flex';
    inspectorSection.style.flexDirection = 'column';
    inspectorSection.style.gap = '12px';

    const inspectorHeader = createEl('div');
    inspectorHeader.style.display = 'flex';
    inspectorHeader.style.alignItems = 'center';
    inspectorHeader.style.justifyContent = 'space-between';
    inspectorHeader.style.gap = '8px';

    this.inspectorHeadingEl = createEl(
      'h3',
      'section-heading',
      `Live Save Telemetry — ${getGameTitle(this.deps.getActiveGame())}`,
    );
    this.inspectorHeadingEl.style.marginBottom = '0';
    this.inspectorHeadingEl.dataset.testid = 'save-inspector-heading';

    this.refreshBtn = createEl('button', 'btn btn-sm btn-secondary', 'Refresh');
    this.refreshBtn.type = 'button';
    this.refreshBtn.dataset.testid = 'save-refresh';

    inspectorHeader.append(this.inspectorHeadingEl, this.refreshBtn);
    inspectorSection.appendChild(inspectorHeader);

    // Dynamic telemetry metrics container
    this.telemetryContainerEl = createEl('div');
    this.telemetryContainerEl.style.display = 'flex';
    this.telemetryContainerEl.style.flexDirection = 'column';
    this.telemetryContainerEl.style.gap = '10px';
    inspectorSection.appendChild(this.telemetryContainerEl);

    // RS2-only tools container (Sandbox Presets + Custom Save Patcher)
    this.rs2ToolsContainerEl = createEl('div');
    this.rs2ToolsContainerEl.dataset.testid = 'rs2-save-tools';
    this.rs2ToolsContainerEl.style.display = 'flex';
    this.rs2ToolsContainerEl.style.flexDirection = 'column';
    this.rs2ToolsContainerEl.style.gap = '12px';

    // 2a. RS2 Sandbox Presets
    const presetsWrap = createEl('div');
    presetsWrap.appendChild(createEl('h4', 'section-heading', 'RS2 Sandbox Presets'));

    this.presetGridEl = createEl('div', 'preset-grid');
    for (const preset of RS2_SAVE_PRESETS) {
      const chip = createEl('button', 'preset-chip');
      chip.type = 'button';
      chip.dataset.testid = `preset-save-${preset.id}`;
      chip.dataset.presetId = preset.id;

      const chipTitle = createEl('span', undefined, preset.label);
      const chipDetail = createEl('span', 'modal-subtitle', preset.detail);
      chip.append(chipTitle, chipDetail);

      this.presetButtons.push(chip);
      this.presetGridEl.appendChild(chip);
    }
    presetsWrap.appendChild(this.presetGridEl);
    this.rs2ToolsContainerEl.appendChild(presetsWrap);

    // 2b. Custom RS2 Save Patcher
    const patcherWrap = createEl('div');
    patcherWrap.appendChild(createEl('h4', 'section-heading', 'Custom RS2 Save Patcher'));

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
    starsLabel.append(createEl('span', undefined, 'Stars'), this.starsInput);

    numericRow.append(soulonsLabel, starsLabel);

    const flagsRow = createEl('div', 'sandbox-row');
    flagsRow.style.justifyContent = 'flex-start';

    const buildCheckbox = (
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

    const zonesField = buildCheckbox('Unlock All Zones', 'sandbox-zones');
    const skillsField = buildCheckbox('Unlock All Skills', 'sandbox-skills');
    const upgradesField = buildCheckbox('Max Upgrades', 'sandbox-upgrades');
    const arenaField = buildCheckbox('Unlock Arena', 'sandbox-arena');
    const challengesField = buildCheckbox('Unlock Challenges', 'sandbox-challenges');
    const survivalField = buildCheckbox('Unlock Survival', 'sandbox-survival');
    const skinsField = buildCheckbox('Unlock All Skins', 'sandbox-skins');

    this.zonesCheckbox = zonesField.input;
    this.skillsCheckbox = skillsField.input;
    this.upgradesCheckbox = upgradesField.input;
    this.arenaCheckbox = arenaField.input;
    this.challengesCheckbox = challengesField.input;
    this.survivalCheckbox = survivalField.input;
    this.skinsCheckbox = skinsField.input;

    flagsRow.append(
      zonesField.field,
      skillsField.field,
      upgradesField.field,
      arenaField.field,
      challengesField.field,
      survivalField.field,
      skinsField.field,
    );

    const applyRow = createEl('div', 'sandbox-row');
    const patchHint = createEl(
      'span',
      'modal-subtitle',
      'Patches active profile RS2 .sol saves and reloads.',
    );
    this.sandboxApplyBtn = createEl('button', 'btn btn-sm btn-primary', 'Apply Custom Patch');
    this.sandboxApplyBtn.type = 'button';
    this.sandboxApplyBtn.dataset.testid = 'sandbox-apply';
    applyRow.append(patchHint, this.sandboxApplyBtn);

    sandboxEditor.append(numericRow, flagsRow, applyRow);
    patcherWrap.appendChild(sandboxEditor);
    this.rs2ToolsContainerEl.appendChild(patcherWrap);
    inspectorSection.appendChild(this.rs2ToolsContainerEl);

    // RS1-only tools container (RS1 Sandbox Presets + Custom RS1 Save Patcher)
    this.rs1ToolsContainerEl = createEl('div');
    this.rs1ToolsContainerEl.dataset.testid = 'rs1-save-tools';
    this.rs1ToolsContainerEl.style.display = 'flex';
    this.rs1ToolsContainerEl.style.flexDirection = 'column';
    this.rs1ToolsContainerEl.style.gap = '12px';

    const rs1PresetsWrap = createEl('div');
    rs1PresetsWrap.appendChild(createEl('h4', 'section-heading', 'RS1 Sandbox Presets'));

    this.rs1PresetGridEl = createEl('div', 'preset-grid');
    for (const preset of RS1_SAVE_PRESETS) {
      const chip = createEl('button', 'preset-chip');
      chip.type = 'button';
      chip.dataset.testid = `rs1-preset-save-${preset.id}`;
      chip.dataset.rs1PresetId = preset.id;
      chip.append(
        createEl('span', undefined, preset.label),
        createEl('span', 'modal-subtitle', preset.detail),
      );
      this.rs1PresetButtons.push(chip);
      this.rs1PresetGridEl.appendChild(chip);
    }
    rs1PresetsWrap.appendChild(this.rs1PresetGridEl);
    this.rs1ToolsContainerEl.appendChild(rs1PresetsWrap);

    const rs1PatcherWrap = createEl('div');
    rs1PatcherWrap.appendChild(createEl('h4', 'section-heading', 'Custom RS1 Save Patcher'));
    const rs1Editor = createEl('div', 'sandbox-editor');
    rs1Editor.dataset.testid = 'rs1-sandbox-editor';

    const buildRs1NumField = (
      labelText: string,
      testId: string,
      step: string,
    ): { label: HTMLLabelElement; input: HTMLInputElement } => {
      const label = createEl('label');
      label.style.display = 'inline-flex';
      label.style.alignItems = 'center';
      label.style.gap = '6px';
      const input = createEl('input', 'sandbox-input');
      input.type = 'number';
      input.min = '0';
      input.step = step;
      input.style.minWidth = '96px';
      input.style.width = '106px';
      input.dataset.testid = testId;
      label.append(createEl('span', undefined, labelText), input);
      return { label, input };
    };

    const rs1NumRow = createEl('div', 'sandbox-row');
    rs1NumRow.style.justifyContent = 'flex-start';
    const scoreField = buildRs1NumField('Score', 'rs1-sandbox-score', '100');
    const distField = buildRs1NumField('Dist (m)', 'rs1-sandbox-distance', '50');
    const killsField = buildRs1NumField('Kills', 'rs1-sandbox-kills', '10');
    const zoneField = buildRs1NumField('Zone', 'rs1-sandbox-zone', '1');
    const comboField = buildRs1NumField('Combo', 'rs1-sandbox-combo', '1');

    this.rs1ScoreInput = scoreField.input;
    this.rs1DistanceInput = distField.input;
    this.rs1KillsInput = killsField.input;
    this.rs1ZoneInput = zoneField.input;
    this.rs1ComboInput = comboField.input;
    rs1NumRow.append(
      scoreField.label,
      distField.label,
      killsField.label,
      zoneField.label,
      comboField.label,
    );

    const rs1SelectRow = createEl('div', 'sandbox-row');
    rs1SelectRow.style.justifyContent = 'flex-start';

    const skinSelectLabel = createEl('label');
    skinSelectLabel.style.display = 'inline-flex';
    skinSelectLabel.style.alignItems = 'center';
    skinSelectLabel.style.gap = '6px';
    this.rs1SkinSelect = createEl('select', 'sandbox-select');
    this.rs1SkinSelect.dataset.testid = 'rs1-sandbox-skin';
    RS1_SKIN_LABELS.forEach((labelText, idx) => {
      const opt = createEl('option', undefined, labelText);
      opt.value = String(idx);
      this.rs1SkinSelect.appendChild(opt);
    });
    skinSelectLabel.append(createEl('span', undefined, 'Skin'), this.rs1SkinSelect);

    const weaponSelectLabel = createEl('label');
    weaponSelectLabel.style.display = 'inline-flex';
    weaponSelectLabel.style.alignItems = 'center';
    weaponSelectLabel.style.gap = '6px';
    this.rs1WeaponSelect = createEl('select', 'sandbox-select');
    this.rs1WeaponSelect.dataset.testid = 'rs1-sandbox-weapon';
    for (const weaponId of RS1_VALID_WEAPON_IDS) {
      const opt = createEl('option', undefined, RS1_WEAPON_LABELS[weaponId] ?? weaponId);
      opt.value = weaponId;
      this.rs1WeaponSelect.appendChild(opt);
    }
    weaponSelectLabel.append(createEl('span', undefined, 'Weapon'), this.rs1WeaponSelect);
    rs1SelectRow.append(skinSelectLabel, weaponSelectLabel);

    const rs1FlagsRow = createEl('div', 'sandbox-row');
    rs1FlagsRow.style.justifyContent = 'flex-start';
    const rs1ChalField = buildCheckbox('Unlock Challenges', 'rs1-sandbox-challenges');
    const rs1DoneField = buildCheckbox('Mark Story Complete', 'rs1-sandbox-completed');
    const rs1MedalsField = buildCheckbox('Max Medals (28/28)', 'rs1-sandbox-medals');
    const rs1AwardsField = buildCheckbox('Unlock All 44 Awards', 'rs1-sandbox-awards');
    this.rs1ChallengesCheckbox = rs1ChalField.input;
    this.rs1CompletedCheckbox = rs1DoneField.input;
    this.rs1MedalsCheckbox = rs1MedalsField.input;
    this.rs1AwardsCheckbox = rs1AwardsField.input;
    rs1FlagsRow.append(
      rs1ChalField.field,
      rs1DoneField.field,
      rs1MedalsField.field,
      rs1AwardsField.field,
    );

    const rs1ApplyRow = createEl('div', 'sandbox-row');
    rs1ApplyRow.append(
      createEl('span', 'modal-subtitle', 'Patches active profile RS1 .sol saves and reloads.'),
    );
    this.rs1SandboxApplyBtn = createEl('button', 'btn btn-sm btn-primary', 'Apply RS1 Patch');
    this.rs1SandboxApplyBtn.type = 'button';
    this.rs1SandboxApplyBtn.dataset.testid = 'rs1-sandbox-apply';
    rs1ApplyRow.appendChild(this.rs1SandboxApplyBtn);

    rs1Editor.append(rs1NumRow, rs1SelectRow, rs1FlagsRow, rs1ApplyRow);
    rs1PatcherWrap.appendChild(rs1Editor);
    this.rs1ToolsContainerEl.appendChild(rs1PatcherWrap);
    inspectorSection.appendChild(this.rs1ToolsContainerEl);

    // 2b-bis. Automatic Rolling Save Backups (RS1 & RS2, Last 3)
    const backupsSection = createEl('div', 'rolling-backups-section');
    backupsSection.dataset.testid = 'rolling-backups-section';

    const backupsHeader = createEl('div', 'rolling-backups-header');
    this.backupsHeaderTitleEl = createEl(
      'h4',
      'section-heading',
      `Rolling Save Backups (Last ${MAX_ROLLING_BACKUPS_PER_GAME})`,
    );
    this.backupsHeaderTitleEl.style.marginBottom = '0';

    this.createBackupBtn = createEl('button', 'btn btn-sm btn-secondary', 'Snapshot Now');
    this.createBackupBtn.type = 'button';
    this.createBackupBtn.dataset.testid = 'backup-create-btn';

    backupsHeader.append(this.backupsHeaderTitleEl, this.createBackupBtn);

    this.backupsListEl = createEl('div', 'rolling-backup-list');
    this.backupsListEl.dataset.testid = 'rolling-backup-list';

    backupsSection.append(backupsHeader, this.backupsListEl);
    inspectorSection.appendChild(backupsSection);

    // 2b-ter. Collapsible Read-Only AMF3 / AMF0 Raw .sol Inspector
    const rawSolSection = createEl('div', 'raw-sol-section');

    this.rawSolToggleBtn = createEl('button', 'raw-sol-toggle');
    this.rawSolToggleBtn.type = 'button';
    this.rawSolToggleBtn.dataset.testid = 'raw-sol-inspector-toggle';
    this.rawSolToggleBtn.setAttribute('aria-expanded', 'false');
    this.rawSolToggleBtn.setAttribute('aria-controls', 'raw-sol-inspector-body');

    const rawSolTitleWrap = createEl('span', 'raw-sol-toggle-title');
    rawSolTitleWrap.append(
      createRawSolChevronSvg(),
      createEl('span', undefined, 'AMF3 / AMF0 Raw .sol Inspector'),
    );
    this.rawSolBadgeEl = createEl('span', 'stat-pill stat-pill--slate', 'Read-only');
    this.rawSolToggleBtn.append(rawSolTitleWrap, this.rawSolBadgeEl);

    this.rawSolPanelEl = createEl('div', 'raw-sol-panel');
    this.rawSolPanelEl.id = 'raw-sol-inspector-body';
    this.rawSolPanelEl.dataset.testid = 'raw-sol-inspector';
    this.rawSolPanelEl.hidden = true;

    const rawSolToolbar = createEl('div', 'raw-sol-toolbar');
    this.rawSolFilterInput = createEl('input', 'raw-sol-filter');
    this.rawSolFilterInput.type = 'search';
    this.rawSolFilterInput.placeholder = 'Filter SharedObject keys or field values...';
    this.rawSolFilterInput.autocomplete = 'off';
    this.rawSolFilterInput.dataset.testid = 'raw-sol-filter';
    this.rawSolFilterInput.setAttribute('aria-label', 'Filter raw SOL keys and fields');

    this.rawSolRefreshBtn = createEl('button', 'btn btn-sm btn-ghost', 'Re-scan');
    this.rawSolRefreshBtn.type = 'button';
    this.rawSolRefreshBtn.dataset.testid = 'raw-sol-refresh';

    rawSolToolbar.append(this.rawSolFilterInput, this.rawSolRefreshBtn);

    this.rawSolMetaEl = createEl('div', 'raw-sol-meta');
    this.rawSolListEl = createEl('div', 'raw-sol-list');
    this.rawSolListEl.dataset.testid = 'raw-sol-list';

    this.rawSolPanelEl.append(rawSolToolbar, this.rawSolMetaEl, this.rawSolListEl);
    rawSolSection.append(this.rawSolToggleBtn, this.rawSolPanelEl);
    inspectorSection.appendChild(rawSolSection);

    // 2c. Native Flash .sol Import + Clear Active Game Save + Inline Confirm Bar
    const dangerRow = createEl('div', 'save-actions');

    this.solImportBtn = createEl('button', 'btn btn-sm btn-secondary', 'Import .sol Files');
    this.solImportBtn.type = 'button';
    this.solImportBtn.dataset.testid = 'sol-import-btn';
    this.solImportBtn.title = 'Import native Flash Player, Flashpoint, or Ruffle .sol save files';

    this.solImportInput = createEl('input', 'save-file-input');
    this.solImportInput.type = 'file';
    this.solImportInput.accept = '.sol,application/octet-stream';
    this.solImportInput.multiple = true;
    this.solImportInput.dataset.testid = 'sol-import-input';

    this.resetBtn = createEl('button', 'btn btn-sm btn-danger', 'Clear Active Game Save');
    this.resetBtn.type = 'button';
    this.resetBtn.dataset.testid = 'save-reset';
    dangerRow.append(this.solImportBtn, this.solImportInput, this.resetBtn);
    inspectorSection.appendChild(dangerRow);

    this.resetConfirmBar = createEl('div', 'confirm-bar');
    this.resetConfirmBar.hidden = true;
    this.resetConfirmBar.dataset.testid = 'save-reset-confirm-bar';
    this.resetConfirmBar.setAttribute('role', 'alert');

    this.resetConfirmText = createEl('span', 'confirm-bar-text');
    const resetConfirmActions = createEl('div', 'confirm-bar-actions');

    this.resetConfirmCancelBtn = createEl('button', 'btn btn-sm btn-ghost', 'Cancel');
    this.resetConfirmCancelBtn.type = 'button';
    this.resetConfirmCancelBtn.dataset.testid = 'save-reset-cancel';

    this.resetConfirmBtn = createEl('button', 'btn btn-sm btn-danger', 'Confirm Clear');
    this.resetConfirmBtn.type = 'button';
    this.resetConfirmBtn.dataset.testid = 'save-reset-confirm';

    resetConfirmActions.append(this.resetConfirmCancelBtn, this.resetConfirmBtn);
    this.resetConfirmBar.append(this.resetConfirmText, resetConfirmActions);
    inspectorSection.appendChild(this.resetConfirmBar);

    this.root.appendChild(inspectorSection);

    // Bind events
    this.profileListEl.addEventListener('click', this.handleProfileListClick);
    this.deleteConfirmCancelBtn.addEventListener('click', this.handleDeleteCancelClick);
    this.deleteConfirmBtn.addEventListener('click', this.handleDeleteConfirmClick);
    this.createFormEl.addEventListener('submit', this.handleCreateFormSubmit);
    this.importProfileBtn.addEventListener('click', this.handleImportBtnClick);
    this.trophyCardBtn.addEventListener('click', this.handleTrophyCardClick);
    this.importFileInput.addEventListener('change', this.handleImportFileChange);
    this.collectionExportBtn.addEventListener('click', this.handleCollectionExportClick);
    this.collectionImportBtn.addEventListener('click', this.handleCollectionImportBtnClick);
    this.collectionImportInput.addEventListener('change', this.handleCollectionImportChange);
    this.dropzoneEl.addEventListener('click', this.handleImportBtnClick);
    this.dropzoneEl.addEventListener('keydown', this.handleDropzoneKeyDown);
    this.dropzoneEl.addEventListener('dragenter', this.handleDropzoneDragEnter);
    this.dropzoneEl.addEventListener('dragover', this.handleDropzoneDragOver);
    this.dropzoneEl.addEventListener('dragleave', this.handleDropzoneDragLeave);
    this.dropzoneEl.addEventListener('drop', this.handleDropzoneDrop);
    this.refreshBtn.addEventListener('click', this.handleRefreshClick);
    this.presetGridEl.addEventListener('click', this.handlePresetGridClick);
    this.sandboxApplyBtn.addEventListener('click', this.handleSandboxApplyClick);
    this.rs1PresetGridEl.addEventListener('click', this.handleRs1PresetGridClick);
    this.rs1SandboxApplyBtn.addEventListener('click', this.handleRs1SandboxApplyClick);
    this.createBackupBtn.addEventListener('click', this.handleCreateBackupClick);
    this.backupsListEl.addEventListener('click', this.handleBackupsListClick);
    this.rawSolToggleBtn.addEventListener('click', this.handleRawSolToggleClick);
    this.rawSolFilterInput.addEventListener('input', this.handleRawSolFilterInput);
    this.rawSolRefreshBtn.addEventListener('click', this.handleRawSolRefreshClick);
    this.rawSolListEl.addEventListener('click', this.handleRawSolListClick);
    this.solImportBtn.addEventListener('click', this.handleSolImportBtnClick);
    this.solImportInput.addEventListener('change', this.handleSolImportInputChange);
    this.resetBtn.addEventListener('click', this.handleResetRequestClick);
    this.resetConfirmCancelBtn.addEventListener('click', this.handleResetCancelClick);
    this.resetConfirmBtn.addEventListener('click', this.handleResetConfirmClick);

    this.refresh();
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public refresh(): void {
    if (this.destroyed) {
      return;
    }

    const activeGame = this.deps.getActiveGame();
    if (this.lastRenderedGame !== null && this.lastRenderedGame !== activeGame) {
      this.resetConfirmBar.hidden = true;
    }
    this.lastRenderedGame = activeGame;

    this.renderProfiles();
    this.renderActiveGameInspector(activeGame);
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.busy = false;

    this.profileListEl.removeEventListener('click', this.handleProfileListClick);
    this.deleteConfirmCancelBtn.removeEventListener('click', this.handleDeleteCancelClick);
    this.deleteConfirmBtn.removeEventListener('click', this.handleDeleteConfirmClick);
    this.createFormEl.removeEventListener('submit', this.handleCreateFormSubmit);
    this.importProfileBtn.removeEventListener('click', this.handleImportBtnClick);
    this.trophyCardBtn.removeEventListener('click', this.handleTrophyCardClick);
    this.importFileInput.removeEventListener('change', this.handleImportFileChange);
    this.collectionExportBtn.removeEventListener('click', this.handleCollectionExportClick);
    this.collectionImportBtn.removeEventListener('click', this.handleCollectionImportBtnClick);
    this.collectionImportInput.removeEventListener('change', this.handleCollectionImportChange);
    this.dropzoneEl.removeEventListener('click', this.handleImportBtnClick);
    this.dropzoneEl.removeEventListener('keydown', this.handleDropzoneKeyDown);
    this.dropzoneEl.removeEventListener('dragenter', this.handleDropzoneDragEnter);
    this.dropzoneEl.removeEventListener('dragover', this.handleDropzoneDragOver);
    this.dropzoneEl.removeEventListener('dragleave', this.handleDropzoneDragLeave);
    this.dropzoneEl.removeEventListener('drop', this.handleDropzoneDrop);
    this.refreshBtn.removeEventListener('click', this.handleRefreshClick);
    this.presetGridEl.removeEventListener('click', this.handlePresetGridClick);
    this.sandboxApplyBtn.removeEventListener('click', this.handleSandboxApplyClick);
    this.rs1PresetGridEl.removeEventListener('click', this.handleRs1PresetGridClick);
    this.rs1SandboxApplyBtn.removeEventListener('click', this.handleRs1SandboxApplyClick);
    this.createBackupBtn.removeEventListener('click', this.handleCreateBackupClick);
    this.backupsListEl.removeEventListener('click', this.handleBackupsListClick);
    this.rawSolToggleBtn.removeEventListener('click', this.handleRawSolToggleClick);
    this.rawSolFilterInput.removeEventListener('input', this.handleRawSolFilterInput);
    this.rawSolRefreshBtn.removeEventListener('click', this.handleRawSolRefreshClick);
    this.rawSolListEl.removeEventListener('click', this.handleRawSolListClick);
    this.solImportBtn.removeEventListener('click', this.handleSolImportBtnClick);
    this.solImportInput.removeEventListener('change', this.handleSolImportInputChange);
    this.rawSolCachedEntries = [];
    this.resetBtn.removeEventListener('click', this.handleResetRequestClick);
    this.resetConfirmCancelBtn.removeEventListener('click', this.handleResetCancelClick);
    this.resetConfirmBtn.removeEventListener('click', this.handleResetConfirmClick);

    for (const opt of this.avatarOptions) {
      opt.button.removeEventListener('click', opt.onClick);
    }
    this.avatarOptions.length = 0;
    this.profileActionButtons.length = 0;
    this.backupActionButtons.length = 0;

    this.root.remove();
  }

  private selectAvatar(avatar: ProfileAvatar): void {
    this.selectedAvatar = avatar;
    for (const opt of this.avatarOptions) {
      const selected = opt.avatar === avatar;
      opt.button.classList.toggle('is-selected', selected);
      opt.button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
  }

  private hideConfirmBars(): void {
    this.deleteConfirmBar.hidden = true;
    this.pendingDeleteProfileId = null;
    this.resetConfirmBar.hidden = true;
  }

  private resetSandboxCheckboxes(): void {
    this.zonesCheckbox.checked = false;
    this.skillsCheckbox.checked = false;
    this.upgradesCheckbox.checked = false;
    this.arenaCheckbox.checked = false;
    this.challengesCheckbox.checked = false;
    this.survivalCheckbox.checked = false;
    this.skinsCheckbox.checked = false;
    this.rs1ChallengesCheckbox.checked = false;
    this.rs1CompletedCheckbox.checked = false;
    this.rs1MedalsCheckbox.checked = false;
    this.rs1AwardsCheckbox.checked = false;
  }

  private setBusy(nextBusy: boolean): void {
    this.busy = nextBusy;
    this.newNameInput.disabled = nextBusy;
    this.createBtn.disabled = nextBusy;
    this.importProfileBtn.disabled = nextBusy;
    this.trophyCardBtn.disabled = nextBusy;
    this.collectionExportBtn.disabled = nextBusy;
    this.collectionImportBtn.disabled = nextBusy;
    this.dropzoneEl.classList.toggle('is-disabled', nextBusy);
    this.dropzoneEl.setAttribute('aria-disabled', String(nextBusy));
    this.deleteConfirmCancelBtn.disabled = nextBusy;
    this.deleteConfirmBtn.disabled = nextBusy;
    this.refreshBtn.disabled = nextBusy;
    this.sandboxApplyBtn.disabled = nextBusy;
    this.soulonsInput.disabled = nextBusy;
    this.starsInput.disabled = nextBusy;
    this.zonesCheckbox.disabled = nextBusy;
    this.skillsCheckbox.disabled = nextBusy;
    this.upgradesCheckbox.disabled = nextBusy;
    this.arenaCheckbox.disabled = nextBusy;
    this.challengesCheckbox.disabled = nextBusy;
    this.survivalCheckbox.disabled = nextBusy;
    this.skinsCheckbox.disabled = nextBusy;
    this.rs1ScoreInput.disabled = nextBusy;
    this.rs1DistanceInput.disabled = nextBusy;
    this.rs1KillsInput.disabled = nextBusy;
    this.rs1ZoneInput.disabled = nextBusy;
    this.rs1ComboInput.disabled = nextBusy;
    this.rs1SkinSelect.disabled = nextBusy;
    this.rs1WeaponSelect.disabled = nextBusy;
    this.rs1ChallengesCheckbox.disabled = nextBusy;
    this.rs1CompletedCheckbox.disabled = nextBusy;
    this.rs1MedalsCheckbox.disabled = nextBusy;
    this.rs1AwardsCheckbox.disabled = nextBusy;
    this.rs1SandboxApplyBtn.disabled = nextBusy;
    this.solImportBtn.disabled = nextBusy;
    this.resetBtn.disabled = nextBusy;
    this.createBackupBtn.disabled = nextBusy;
    this.rawSolRefreshBtn.disabled = nextBusy;
    this.resetConfirmCancelBtn.disabled = nextBusy;
    this.resetConfirmBtn.disabled = nextBusy;

    for (const opt of this.avatarOptions) {
      opt.button.disabled = nextBusy;
    }

    for (const presetBtn of this.presetButtons) {
      presetBtn.disabled = nextBusy;
    }

    for (const presetBtn of this.rs1PresetButtons) {
      presetBtn.disabled = nextBusy;
    }

    for (const entry of this.profileActionButtons) {
      entry.button.disabled = nextBusy || entry.forceDisabled;
    }

    for (const btn of this.backupActionButtons) {
      btn.disabled = nextBusy;
    }
  }

  private inspectLiveRs1(): RogueSoul1SaveSummary {
    const fallbackPrefix = deriveDefaultStoragePrefix(
      window.location.hostname,
      this.deps.rs1SwfPath,
    );
    return inspectRs1Saves(getSafeReadStorage(), {
      swfPathMatch: this.deps.rs1SwfPath,
      fallbackPrefix,
    });
  }

  private inspectLiveRs2(): RogueSoul2SaveSummary {
    const fallbackPrefix = deriveDefaultStoragePrefix(
      window.location.hostname,
      this.deps.rs2SwfPath,
    );
    return inspectRuffleSaves(getSafeReadStorage(), {
      swfPathMatch: this.deps.rs2SwfPath,
      fallbackPrefix,
    });
  }

  private renderProfiles(): void {
    let profiles: PlayerProfileSummary[];
    try {
      profiles = this.deps.profileManager.listProfiles();
    } catch {
      profiles = [];
    }

    this.cachedProfiles = profiles;
    this.profileActionButtons = [];
    this.profileListEl.replaceChildren();

    const canDeleteAny = profiles.length > 1;

    for (const profile of profiles) {
      const card = createEl('div', profile.isActive ? 'profile-card is-active' : 'profile-card');
      card.dataset.testid = `profile-card-${profile.id}`;
      card.style.flexWrap = 'wrap';

      const avatarEl = createEl('span', 'profile-avatar');
      avatarEl.setAttribute('aria-hidden', 'true');
      avatarEl.title = AVATAR_SPECS[profile.avatar].label;
      applyAvatarStyles(avatarEl, profile.avatar);
      avatarEl.style.fontSize = '16px';

      const infoEl = createEl('div', 'profile-info');
      infoEl.style.minWidth = '175px';

      const isEditing = this.editingProfileId === profile.id;
      const nameRow = createEl('div', 'profile-name-row');

      if (isEditing) {
        const renameRow = createEl('div', 'profile-rename-row');
        const renameInput = createEl('input', 'profile-rename-input');
        renameInput.type = 'text';
        renameInput.value = profile.name;
        renameInput.maxLength = 48;
        renameInput.autocomplete = 'off';
        renameInput.dataset.testid = 'profile-rename-input';
        renameInput.setAttribute('aria-label', `Rename profile ${profile.name}`);

        const saveRenameBtn = createEl('button', 'btn btn-sm btn-primary', 'Save');
        saveRenameBtn.type = 'button';
        saveRenameBtn.dataset.testid = 'profile-rename-save';

        const cancelRenameBtn = createEl('button', 'btn btn-sm btn-ghost', 'Cancel');
        cancelRenameBtn.type = 'button';
        cancelRenameBtn.dataset.testid = 'profile-rename-cancel';

        const commitRename = (): void => {
          this.commitInlineRename(profile.id, renameInput.value);
        };
        const cancelRename = (): void => {
          this.editingProfileId = null;
          this.renderProfiles();
        };

        saveRenameBtn.addEventListener('click', commitRename);
        cancelRenameBtn.addEventListener('click', cancelRename);
        renameInput.addEventListener('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            commitRename();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            cancelRename();
          }
        });

        renameRow.append(renameInput, saveRenameBtn, cancelRenameBtn);
        nameRow.appendChild(renameRow);

        window.requestAnimationFrame(() => {
          if (renameInput.isConnected) {
            renameInput.focus();
            renameInput.select();
          }
        });
      } else {
        const nameEl = createEl('span', 'profile-name', profile.name);
        nameRow.appendChild(nameEl);

        if (profile.isActive) {
          const activePill = createEl('span', 'stat-pill stat-pill--gold', 'ACTIVE');
          activePill.style.fontSize = '10px';
          activePill.style.fontWeight = '700';
          nameRow.appendChild(activePill);
        }
      }

      const statsRow = createEl('div', 'profile-stats-row');
      const rs1Pill = createEl(
        'span',
        profile.rs1HasData ? 'stat-pill stat-pill--emerald' : 'stat-pill stat-pill--slate',
        `RS1: ${profile.rs1CompletionPercent}%`,
      );
      const rs2Pill = createEl(
        'span',
        profile.rs2HasData ? 'stat-pill stat-pill--gold' : 'stat-pill stat-pill--slate',
        `RS2: ${profile.rs2ProgressPercent}% • ${formatNumber(profile.rs2Soulons)} Soulons`,
      );
      statsRow.append(rs1Pill, rs2Pill);

      const dualBars = createEl('div', 'profile-progress-bars');
      dualBars.dataset.testid = `profile-bars-${profile.id}`;

      const buildMiniBar = (
        gameLabel: string,
        percent: number,
        fillVariant: 'rs1' | 'rs2',
      ): HTMLDivElement => {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        const row = createEl('div', 'profile-progress-row');
        row.appendChild(createEl('span', 'profile-progress-label', gameLabel));
        const track = createEl('div', 'profile-progress-track');
        track.setAttribute('role', 'progressbar');
        track.setAttribute('aria-label', `${profile.name} ${gameLabel} completion`);
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', '100');
        track.setAttribute('aria-valuenow', String(clamped));
        const fill = createEl('div', `profile-progress-fill profile-progress-fill--${fillVariant}`);
        fill.style.width = `${clamped}%`;
        track.appendChild(fill);
        row.append(track, createEl('span', 'profile-progress-pct', `${clamped}%`));
        return row;
      };

      dualBars.append(
        buildMiniBar('RS1', profile.rs1CompletionPercent, 'rs1'),
        buildMiniBar('RS2', profile.rs2ProgressPercent, 'rs2'),
      );

      infoEl.append(nameRow, statsRow, dualBars);

      const actionsEl = createEl('div', 'profile-actions');
      actionsEl.style.marginLeft = 'auto';

      const switchBtn = createEl(
        'button',
        profile.isActive ? 'btn btn-sm btn-secondary' : 'btn btn-sm btn-primary',
        'Switch',
      );
      switchBtn.type = 'button';
      switchBtn.dataset.testid = `profile-switch-${profile.id}`;
      switchBtn.dataset.profileAction = 'switch';
      switchBtn.dataset.profileId = profile.id;
      switchBtn.disabled = profile.isActive || this.busy;
      this.profileActionButtons.push({ button: switchBtn, forceDisabled: profile.isActive });

      const renameBtn = createEl('button', 'btn btn-sm btn-ghost', 'Rename');
      renameBtn.type = 'button';
      renameBtn.dataset.testid = `profile-rename-${profile.id}`;
      renameBtn.dataset.profileAction = 'rename';
      renameBtn.dataset.profileId = profile.id;
      renameBtn.disabled = this.busy || isEditing;
      this.profileActionButtons.push({ button: renameBtn, forceDisabled: isEditing });

      const exportBtn = createEl('button', 'btn btn-sm btn-secondary', 'Export');
      exportBtn.type = 'button';
      exportBtn.dataset.testid = `profile-export-${profile.id}`;
      exportBtn.dataset.profileAction = 'export';
      exportBtn.dataset.profileId = profile.id;
      exportBtn.disabled = this.busy;
      this.profileActionButtons.push({ button: exportBtn, forceDisabled: false });

      const deleteBtn = createEl('button', 'btn btn-sm btn-danger', 'Delete');
      deleteBtn.type = 'button';
      deleteBtn.dataset.testid = `profile-delete-${profile.id}`;
      deleteBtn.dataset.profileAction = 'delete';
      deleteBtn.dataset.profileId = profile.id;
      const deleteDisabled = !canDeleteAny;
      deleteBtn.disabled = deleteDisabled || this.busy;
      this.profileActionButtons.push({ button: deleteBtn, forceDisabled: deleteDisabled });

      actionsEl.append(switchBtn, renameBtn, exportBtn, deleteBtn);
      card.append(avatarEl, infoEl, actionsEl);
      this.profileListEl.appendChild(card);
    }

    if (
      this.pendingDeleteProfileId !== null &&
      !profiles.some((p) => p.id === this.pendingDeleteProfileId)
    ) {
      this.deleteConfirmBar.hidden = true;
      this.pendingDeleteProfileId = null;
    }
  }

  private renderActiveGameInspector(activeGame: GameId): void {
    this.inspectorHeadingEl.textContent = `Live Save Telemetry — ${getGameTitle(activeGame)}`;
    this.rs2ToolsContainerEl.hidden = activeGame !== 'rs2';
    this.rs1ToolsContainerEl.hidden = activeGame !== 'rs1';

    if (activeGame === 'rs2') {
      const summary = this.inspectLiveRs2();
      this.soulonsInput.value = String(summary.soulons);
      this.starsInput.value = String(summary.starsAvailable);
      this.renderRs2Metrics(summary);
    } else {
      const summary = this.inspectLiveRs1();
      this.rs1ScoreInput.value = String(summary.bestScore);
      this.rs1DistanceInput.value = String(summary.bestDistance);
      this.rs1KillsInput.value = String(summary.totalKills);
      this.rs1ZoneInput.value = String(summary.bestZone);
      this.rs1ComboInput.value = String(summary.bestCombo);
      const skinIdx = RS1_SKIN_LABELS.findIndex(
        (lbl) => lbl.toLowerCase() === summary.equippedSkin.toLowerCase(),
      );
      this.rs1SkinSelect.value = String(skinIdx >= 0 ? skinIdx : 0);
      const weaponMatch = RS1_VALID_WEAPON_IDS.find(
        (id) => (RS1_WEAPON_LABELS[id] ?? id).toLowerCase() === summary.equippedWeapon.toLowerCase(),
      );
      this.rs1WeaponSelect.value = weaponMatch ?? 'daggerRogue';
      this.renderRs1Metrics(summary);
    }
    this.renderRollingBackups(activeGame);
    if (this.rawSolExpanded) {
      this.scanAndRenderRawSolInspector(activeGame);
    } else {
      this.rawSolCachedEntries = [];
      this.rawSolBadgeEl.textContent = 'Read-only';
      this.rawSolBadgeEl.className = 'stat-pill stat-pill--slate';
    }
  }

  private scanAndRenderRawSolInspector(activeGame: GameId): void {
    const swfPath = activeGame === 'rs1' ? this.deps.rs1SwfPath : this.deps.rs2SwfPath;
    this.rawSolCachedEntries = inspectRawSolEntries(getSafeReadStorage(), swfPath, activeGame);
    this.renderRawSolEntriesList(activeGame);
  }

  private renderRawSolEntriesList(activeGame: GameId): void {
    const entries = this.rawSolCachedEntries;
    const totalBytes = entries.reduce((acc, item) => acc + item.byteLength, 0);
    this.rawSolBadgeEl.textContent =
      entries.length > 0
        ? `${entries.length} key${entries.length === 1 ? '' : 's'} · ${formatByteLength(totalBytes)}`
        : '0 keys';
    this.rawSolBadgeEl.className =
      entries.length > 0 ? 'stat-pill stat-pill--gold' : 'stat-pill stat-pill--slate';

    const query = this.rawSolFilterQuery.trim().toLowerCase();
    const filtered = entries.filter((entry) => entryMatchesQuery(entry, query));

    this.rawSolMetaEl.textContent =
      query.length > 0
        ? `Showing ${filtered.length} of ${entries.length} ${getGameTitle(activeGame)} SharedObjects (${formatByteLength(totalBytes)} total)`
        : `${entries.length} live ${getGameTitle(activeGame)} SharedObject${entries.length === 1 ? '' : 's'} · ${formatByteLength(totalBytes)} decoded (read-only)`;

    this.rawSolListEl.replaceChildren();

    if (entries.length === 0) {
      this.rawSolListEl.appendChild(
        createEl(
          'div',
          'save-status-note',
          `No live ${getGameTitle(activeGame)} SharedObject (.sol) entries found in storage yet. Play a run or apply a preset above.`,
        ),
      );
      return;
    }

    if (filtered.length === 0) {
      this.rawSolListEl.appendChild(
        createEl(
          'div',
          'save-status-note',
          `No SharedObject keys or fields matched "${this.rawSolFilterQuery.trim()}".`,
        ),
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const entry of filtered) {
      const details = createEl('details', 'raw-sol-entry');
      details.dataset.testid = `raw-sol-entry-${entry.logicalKey}`;
      if (query.length > 0) {
        details.open = true;
      }

      const summary = createEl('summary', 'raw-sol-entry-summary');
      const keyEl = createEl('span', 'raw-sol-key', entry.logicalKey);
      const badges = createEl('span', 'raw-sol-badges');

      const amfLabel =
        entry.amfVersion === 3 ? 'AMF3' : entry.amfVersion === 0 ? 'AMF0' : 'RAW';
      const amfBadge = createEl(
        'span',
        entry.amfVersion === 3
          ? 'raw-sol-badge raw-sol-badge--amf3'
          : entry.amfVersion === 0
            ? 'raw-sol-badge raw-sol-badge--amf0'
            : 'raw-sol-badge raw-sol-badge--err',
        amfLabel,
      );
      const sizeBadge = createEl('span', 'raw-sol-badge', formatByteLength(entry.byteLength));
      const fieldsBadge = createEl(
        'span',
        'raw-sol-badge',
        `${entry.fieldCount} field${entry.fieldCount === 1 ? '' : 's'}`,
      );
      badges.append(amfBadge, sizeBadge, fieldsBadge);
      summary.append(keyEl, badges);

      const body = createEl('div', 'raw-sol-entry-body');
      const metaRow = createEl('div', 'raw-sol-entry-header-bar');
      const keyMeta = createEl(
        'div',
        'raw-sol-entry-meta',
        `SOL: ${entry.solName || '(unnamed)'} · Key: ${entry.fullKey}`,
      );
      keyMeta.title = entry.fullKey;

      const exportSolBtn = createEl(
        'button',
        'btn btn-sm btn-ghost raw-sol-export-btn',
        'Export .sol',
      );
      exportSolBtn.type = 'button';
      exportSolBtn.dataset.testid = `raw-sol-export-${entry.logicalKey}`;
      exportSolBtn.dataset.solExportLogicalKey = entry.logicalKey;
      exportSolBtn.dataset.solExportFullKey = entry.fullKey;
      exportSolBtn.title = `Download native binary ${entry.logicalKey} .sol file`;

      metaRow.append(keyMeta, exportSolBtn);
      body.appendChild(metaRow);

      if (entry.decodeError !== null) {
        body.appendChild(createEl('div', 'raw-sol-error', `Decode error: ${entry.decodeError}`));
      } else if (entry.fields.length === 0) {
        body.appendChild(createEl('div', 'raw-sol-empty', '(empty SharedObject)'));
      } else {
        const tree = createEl('ul', 'raw-sol-tree');
        const entrySelfMatch =
          query.length > 0 &&
          (entry.logicalKey.toLowerCase().includes(query) ||
            entry.solName.toLowerCase().includes(query));
        const fieldQuery = entrySelfMatch ? '' : query;

        for (const field of entry.fields) {
          if (fieldQuery.length > 0 && !fieldNodeMatchesQuery(field, fieldQuery)) {
            continue;
          }
          tree.appendChild(buildRawSolFieldItem(field, fieldQuery));
        }
        body.appendChild(tree);
      }

      details.append(summary, body);
      frag.appendChild(details);
    }

    this.rawSolListEl.appendChild(frag);
  }

  private renderRollingBackups(activeGame: GameId): void {
    this.backupsHeaderTitleEl.textContent = `${getGameTitle(activeGame)} Rolling Backups (Last ${MAX_ROLLING_BACKUPS_PER_GAME})`;
    this.backupActionButtons = [];
    this.backupsListEl.replaceChildren();

    let backups: RollingBackupSnapshot[];
    try {
      const activeId = this.deps.profileManager.getActiveProfileId();
      backups = this.deps.profileManager.listRollingBackups(activeId, activeGame);
    } catch {
      backups = [];
    }

    if (backups.length === 0) {
      this.backupsListEl.appendChild(
        createEl(
          'div',
          'save-status-note',
          `No ${getGameTitle(activeGame)} snapshots yet. Automatic rolling backups (up to ${MAX_ROLLING_BACKUPS_PER_GAME}) are captured before presets, patches, clears, and F6 Quick-Save.`,
        ),
      );
      return;
    }

    backups.forEach((snap, idx) => {
      const row = createEl('div', 'rolling-backup-row');
      row.dataset.testid = `backup-row-${idx}`;

      const meta = createEl('div', 'rolling-backup-meta');
      const titleLine = createEl('div', 'rolling-backup-title-line');
      titleLine.append(
        createEl('span', 'stat-pill stat-pill--gold', snap.reason),
        createEl('span', 'rolling-backup-time', formatBackupTimestamp(snap.createdAt)),
      );
      const keyCount = Object.keys(snap.bundle.entries).length;
      const subLine = createEl(
        'span',
        'rolling-backup-sub',
        `${keyCount} SharedObject key${keyCount === 1 ? '' : 's'}`,
      );
      meta.append(titleLine, subLine);

      const actions = createEl('div', 'rolling-backup-actions');
      const restoreBtn = createEl('button', 'btn btn-sm btn-secondary', 'Restore');
      restoreBtn.type = 'button';
      restoreBtn.dataset.testid = `backup-restore-${idx}`;
      restoreBtn.dataset.backupAction = 'restore';
      restoreBtn.dataset.backupId = snap.id;
      restoreBtn.disabled = this.busy;

      const deleteBtn = createEl('button', 'btn btn-sm btn-ghost', 'Remove');
      deleteBtn.type = 'button';
      deleteBtn.dataset.testid = `backup-delete-${idx}`;
      deleteBtn.dataset.backupAction = 'delete';
      deleteBtn.dataset.backupId = snap.id;
      deleteBtn.disabled = this.busy;

      this.backupActionButtons.push(restoreBtn, deleteBtn);
      actions.append(restoreBtn, deleteBtn);
      row.append(meta, actions);
      this.backupsListEl.appendChild(row);
    });
  }

  private renderRs2Metrics(summary: RogueSoul2SaveSummary): void {
    this.telemetryContainerEl.replaceChildren();

    if (!summary.hasSaveData) {
      this.telemetryContainerEl.appendChild(
        createEl(
          'div',
          'save-status-note',
          'No Rogue Soul 2 save data found for the active profile yet. Play a run or apply a preset below.',
        ),
      );
    }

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
      `${summary.overallProgressPoints} / ${RS2_COMPLETION_POINTS_MAX} pts`,
    );
    const progressTrack = createEl('div', 'progress-track');
    const progressFill = createEl('div', 'progress-fill');
    progressFill.style.width = `${Math.max(0, Math.min(100, summary.overallProgressPercent))}%`;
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
        `${summary.skinsOwnedCount} / ${summary.skinsTotalCount} Skins`,
      ),
    );
    metricsGrid.appendChild(soulonsCard);

    // Stars
    const starsCard = createEl('div', 'metric-card');
    starsCard.append(
      createEl('span', 'metric-label', 'Stars'),
      createEl(
        'span',
        'metric-value',
        `${summary.starsAvailable + summary.starsSpent} / ${RS2_STARS_MAX}`,
      ),
      createEl(
        'span',
        'metric-sub',
        `${summary.starsAvailable} avail · ${summary.starsSpent} spent`,
      ),
    );
    metricsGrid.appendChild(starsCard);

    // Zones
    const zonesCard = createEl('div', 'metric-card');
    zonesCard.append(
      createEl('span', 'metric-label', 'Zones'),
      createEl('span', 'metric-value', `${summary.zonesCompleted} / 10`),
      createEl(
        'span',
        'metric-sub',
        `${summary.zonesPerfect} Perfect · ${summary.prisonersFreed}/30 Prisoners · ${summary.missionsCompleted}/30 Missions`,
      ),
    );
    metricsGrid.appendChild(zonesCard);

    // Kills
    const killsCard = createEl('div', 'metric-card');
    killsCard.append(
      createEl('span', 'metric-label', 'Kills'),
      createEl('span', 'metric-value', formatNumber(summary.totalKills)),
      createEl(
        'span',
        'metric-sub',
        `Combo ×${summary.bestCombo} · ${formatPlayTime(summary.timePlayedSeconds)}`,
      ),
    );
    metricsGrid.appendChild(killsCard);

    // Challenge / Arena / Survival Summary
    const endgameCard = createEl('div', 'metric-card');
    const survivalLabel =
      summary.survivalUnlocked ||
      summary.survivalBestDistance > 0 ||
      summary.survivalBestScore > 0
        ? `Survival: ${formatNumber(summary.survivalBestDistance)}m / ${formatNumber(summary.survivalBestScore)} pts`
        : 'Survival: Locked';
    endgameCard.append(
      createEl('span', 'metric-label', 'Challenge / Arena / Survival'),
      createEl(
        'span',
        'metric-value',
        `${summary.challengeStars}/48 ★ · ${summary.arenaMedals}/5 Arena`,
      ),
      createEl('span', 'metric-sub', survivalLabel),
    );
    metricsGrid.appendChild(endgameCard);

    this.telemetryContainerEl.appendChild(metricsGrid);

    if (summary.decodeErrors.length > 0) {
      const warn = createEl(
        'div',
        'save-status-note',
        `Decode warnings (${summary.decodeErrors.length}): ${summary.decodeErrors.join(', ')}.`,
      );
      warn.style.borderColor = 'var(--border-crimson)';
      warn.style.color = '#fecaca';
      this.telemetryContainerEl.appendChild(warn);
    }
  }

  private renderRs1Metrics(summary: RogueSoul1SaveSummary): void {
    this.telemetryContainerEl.replaceChildren();

    if (!summary.hasSaveData) {
      this.telemetryContainerEl.appendChild(
        createEl(
          'div',
          'save-status-note',
          'No Rogue Soul 1 save data found for the active profile yet. Start playing to generate SharedObjects.',
        ),
      );
    }

    const metricsGrid = createEl('div', 'save-metrics-grid');

    // Completion %
    const completionCard = createEl('div', 'metric-card metric-card--highlight');
    completionCard.appendChild(createEl('span', 'metric-label', 'Completion %'));
    const progressValue = createEl(
      'span',
      'metric-value',
      `${summary.completionPercent}%`,
    );
    progressValue.dataset.testid = 'save-progress-value';
    const progressSub = createEl(
      'span',
      'metric-sub',
      `${summary.awardsUnlocked}/${summary.awardsTotal} Awards · ${summary.medalsTotal}/${RS1_MEDALS_MAX} Medals`,
    );
    const progressTrack = createEl('div', 'progress-track');
    const progressFill = createEl('div', 'progress-fill');
    progressFill.style.width = `${Math.max(0, Math.min(100, summary.completionPercent))}%`;
    progressTrack.appendChild(progressFill);
    completionCard.append(progressValue, progressSub, progressTrack);
    metricsGrid.appendChild(completionCard);

    // Best Score
    const bestScoreCard = createEl('div', 'metric-card');
    bestScoreCard.append(
      createEl('span', 'metric-label', 'Best Score'),
      createEl('span', 'metric-value', formatNumber(summary.bestScore)),
      createEl('span', 'metric-sub', `Best Combo ×${summary.bestCombo}`),
    );
    metricsGrid.appendChild(bestScoreCard);

    // Best Distance (m)
    const bestDistanceCard = createEl('div', 'metric-card');
    bestDistanceCard.append(
      createEl('span', 'metric-label', 'Best Distance (m)'),
      createEl('span', 'metric-value', `${formatNumber(summary.bestDistance)} m`),
      createEl('span', 'metric-sub', `Time: ${formatPlayTime(summary.timePlayedSeconds)}`),
    );
    metricsGrid.appendChild(bestDistanceCard);

    // Best Zone
    const bestZoneCard = createEl('div', 'metric-card');
    bestZoneCard.append(
      createEl('span', 'metric-label', 'Best Zone'),
      createEl('span', 'metric-value', `Zone ${summary.bestZone}`),
      createEl('span', 'metric-sub', `${summary.rawKeyCount} LSO Keys`),
    );
    metricsGrid.appendChild(bestZoneCard);

    // Total Kills
    const totalKillsCard = createEl('div', 'metric-card');
    totalKillsCard.append(
      createEl('span', 'metric-label', 'Total Kills'),
      createEl('span', 'metric-value', formatNumber(summary.totalKills)),
      createEl('span', 'metric-sub', 'Enemies Defeated'),
    );
    metricsGrid.appendChild(totalKillsCard);

    // Skin & Weapon
    const loadoutCard = createEl('div', 'metric-card');
    const skinValueEl = createEl('span', 'metric-value', summary.equippedSkin);
    skinValueEl.style.fontSize = '15px';
    loadoutCard.append(
      createEl('span', 'metric-label', 'Skin & Weapon'),
      skinValueEl,
      createEl('span', 'metric-sub', `Weapon: ${summary.equippedWeapon}`),
    );
    metricsGrid.appendChild(loadoutCard);

    this.telemetryContainerEl.appendChild(metricsGrid);

    // Status Badges (Tutorial, Game Completed, Challenges Unlocked)
    const badgesRow = createEl('div', 'codex-meta');
    badgesRow.style.marginTop = '2px';

    const tutorialBadge = createEl(
      'span',
      `progress-badge ${summary.tutorialDone ? 'is-done' : 'is-locked'}`,
      summary.tutorialDone ? '✓ Tutorial' : 'Tutorial',
    );
    const completedBadge = createEl(
      'span',
      `progress-badge ${summary.gameCompleted ? 'is-done' : 'is-locked'}`,
      summary.gameCompleted ? '✓ Game Completed' : 'Game Completed',
    );
    const challengesBadge = createEl(
      'span',
      `progress-badge ${summary.challengesUnlocked ? 'is-unlocked' : 'is-locked'}`,
      summary.challengesUnlocked ? '✓ Challenges Unlocked' : 'Challenges Unlocked',
    );

    badgesRow.append(tutorialBadge, completedBadge, challengesBadge);
    this.telemetryContainerEl.appendChild(badgesRow);

    if (summary.decodeErrors.length > 0) {
      const warn = createEl(
        'div',
        'save-status-note',
        `Decode warnings (${summary.decodeErrors.length}): ${summary.decodeErrors.join(', ')}.`,
      );
      warn.style.borderColor = 'var(--border-crimson)';
      warn.style.color = '#fecaca';
      this.telemetryContainerEl.appendChild(warn);
    }
  }

  // ===========================================================================
  // Event Handlers
  // ===========================================================================

  private readonly handleProfileListClick = (event: MouseEvent): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const button = target.closest('button[data-profile-action]');
    if (!(button instanceof HTMLButtonElement) || button.disabled) {
      return;
    }
    const action = button.dataset.profileAction;
    const profileId = button.dataset.profileId;
    if (!action || !profileId) {
      return;
    }

    if (action === 'switch') {
      void this.executeSwitchProfile(profileId);
    } else if (action === 'rename') {
      this.editingProfileId = profileId;
      this.renderProfiles();
    } else if (action === 'export') {
      this.executeExportProfile(profileId);
    } else if (action === 'delete') {
      void this.requestDeleteProfile(profileId);
    }
  };

  private commitInlineRename(profileId: string, rawName: string): void {
    if (this.destroyed || this.busy) {
      return;
    }
    const trimmed = rawName.trim().slice(0, 48);
    if (trimmed.length === 0) {
      this.deps.onToast('Profile name cannot be empty.', 'warning');
      return;
    }
    try {
      this.deps.profileManager.renameProfile(profileId, trimmed);
      this.editingProfileId = null;
      this.refresh();
      this.deps.onRenameProfile?.(profileId, trimmed);
      this.deps.onToast(`Renamed profile to "${trimmed}".`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to rename player profile';
      this.deps.onToast(`Rename failed: ${message}`, 'error');
    }
  }

  private async executeSwitchProfile(profileId: string): Promise<void> {
    if (this.busy) {
      return;
    }
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const switched = this.deps.profileManager.switchProfile(profileId);
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onProfileSwitched(switched);
      if (!this.destroyed) {
        this.refresh();
      }
      this.deps.onToast(`Switched to profile "${switched.name}".`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to switch player profile';
      this.deps.onToast(`Profile switch failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private executeExportProfile(profileId: string): void {
    try {
      const envelope = this.deps.profileManager.exportProfile(profileId);
      const slug = toProfileSlug(envelope.profile.name, envelope.profile.id);
      const filename = `rogue-soul-profile-${slug}.json`;
      const json = JSON.stringify(envelope, null, 2);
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

      this.deps.onToast(
        `Exported profile "${envelope.profile.name}" to ${filename}.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to export player profile';
      this.deps.onToast(`Export failed: ${message}`, 'error');
    }
  }

  private async requestDeleteProfile(profileId: string): Promise<void> {
    if (this.cachedProfiles.length <= 1) {
      return;
    }
    const summary = this.cachedProfiles.find((item) => item.id === profileId);
    if (!summary) {
      return;
    }

    const message = summary.isActive
      ? `Delete active profile "${summary.name}"? Its RS1 and RS2 saves will be permanently removed and another profile will be loaded.`
      : `Delete profile "${summary.name}"? Its stored RS1 and RS2 saves will be permanently removed.`;

    if (this.deps.requestConfirm) {
      const approved = await this.deps.requestConfirm({
        title: `Delete "${summary.name}"?`,
        message,
        confirmLabel: 'Delete Profile',
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (approved && !this.destroyed && !this.busy) {
        await this.executeDeleteProfile(profileId);
      }
      return;
    }

    this.resetConfirmBar.hidden = true;
    this.pendingDeleteProfileId = profileId;
    this.deleteConfirmText.textContent = message;
    this.deleteConfirmBar.hidden = false;
  }

  private readonly handleDeleteCancelClick = (): void => {
    if (this.busy) {
      return;
    }
    this.deleteConfirmBar.hidden = true;
    this.pendingDeleteProfileId = null;
  };

  private readonly handleDeleteConfirmClick = (): void => {
    if (this.destroyed || this.busy || this.pendingDeleteProfileId === null) {
      return;
    }
    void this.executeDeleteProfile(this.pendingDeleteProfileId);
  };

  private async executeDeleteProfile(profileId: string): Promise<void> {
    this.setBusy(true);
    try {
      const targetMeta = this.cachedProfiles.find((p) => p.id === profileId);
      const targetName = targetMeta?.name ?? profileId;
      const wasActive = this.deps.profileManager.getActiveProfileId() === profileId;

      const deleted = this.deps.profileManager.deleteProfile(profileId);
      this.hideConfirmBars();

      if (!deleted) {
        this.deps.onToast('Cannot delete the only remaining player profile.', 'warning');
        return;
      }

      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();

      if (wasActive) {
        const nextActive = this.deps.profileManager.getActiveProfile();
        await this.deps.onProfileSwitched(nextActive);
        if (!this.destroyed) {
          this.refresh();
        }
        this.deps.onToast(
          `Deleted profile "${targetName}" and switched to "${nextActive.name}".`,
          'success',
        );
      } else {
        this.deps.onToast(`Deleted profile "${targetName}".`, 'success');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete player profile';
      this.deps.onToast(`Delete failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleCreateFormSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (this.destroyed || this.busy) {
      return;
    }
    void this.executeCreateProfile();
  };

  private async executeCreateProfile(): Promise<void> {
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const created = this.deps.profileManager.createProfile(
        this.newNameInput.value,
        this.selectedAvatar,
      );
      const switched = this.deps.profileManager.switchProfile(created.id);
      this.newNameInput.value = '';
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onProfileSwitched(switched);
      if (!this.destroyed) {
        this.refresh();
      }
      this.deps.onToast(`Created and switched to profile "${switched.name}".`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create player profile';
      this.deps.onToast(`Create profile failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleImportBtnClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    this.hideConfirmBars();
    this.importFileInput.value = '';
    this.importFileInput.click();
  };

  private readonly handleImportFileChange = (): void => {
    const file = this.importFileInput.files?.[0];
    if (!file || this.destroyed || this.busy) {
      return;
    }
    void this.executeImportProfileFile(file);
  };

  private readonly handleDropzoneKeyDown = (event: KeyboardEvent): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.handleImportBtnClick();
    }
  };

  private readonly handleDropzoneDragEnter = (event: DragEvent): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    event.preventDefault();
    this.dropzoneDragDepth += 1;
    this.dropzoneEl.classList.add('is-dragover');
  };

  private readonly handleDropzoneDragOver = (event: DragEvent): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  private readonly handleDropzoneDragLeave = (event: DragEvent): void => {
    event.preventDefault();
    this.dropzoneDragDepth = Math.max(0, this.dropzoneDragDepth - 1);
    if (this.dropzoneDragDepth === 0) {
      this.dropzoneEl.classList.remove('is-dragover');
    }
  };

  private readonly handleDropzoneDrop = (event: DragEvent): void => {
    event.preventDefault();
    this.dropzoneDragDepth = 0;
    this.dropzoneEl.classList.remove('is-dragover');
    if (this.destroyed || this.busy) {
      return;
    }
    const file = event.dataTransfer?.files?.[0];
    if (!file) {
      return;
    }
    void this.executeImportProfileFile(file);
  };

  private async executeImportProfileFile(file: File): Promise<void> {
    this.setBusy(true);
    try {
      const rawText = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error('Selected file is not valid JSON');
      }

      const imported = this.deps.profileManager.importProfile(parsed);
      this.refresh();
      this.deps.onSaveUpdated();
      this.deps.onToast(
        `Imported profile "${imported.name}". Click Switch to load its saves.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to import profile file';
      this.deps.onToast(`Profile import failed: ${message}`, 'error');
    } finally {
      this.importFileInput.value = '';
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleRefreshClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    this.refresh();
    this.deps.onSaveUpdated();

    const activeGame = this.deps.getActiveGame();
    if (activeGame === 'rs2') {
      const summary = this.inspectLiveRs2();
      this.deps.onToast(
        summary.hasSaveData
          ? `Rogue Soul 2 telemetry refreshed (${summary.overallProgressPercent}% complete).`
          : 'No Rogue Soul 2 save data detected in browser storage yet.',
        'info',
      );
    } else {
      const summary = this.inspectLiveRs1();
      this.deps.onToast(
        summary.hasSaveData
          ? `Rogue Soul 1 telemetry refreshed (${summary.completionPercent}% complete).`
          : 'No Rogue Soul 1 save data detected in browser storage yet.',
        'info',
      );
    }
  };

  private readonly handlePresetGridClick = (event: MouseEvent): void => {
    if (this.destroyed || this.busy) {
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
    void this.executeApplyRs2Preset(preset);
  };

  private async executeApplyRs2Preset(preset: PresetDescriptor): Promise<void> {
    if (
      this.deps.requestConfirm &&
      (preset.id === 'fresh' || preset.id === 'maxed100')
    ) {
      const approved = await this.deps.requestConfirm({
        title: `Apply "${preset.label}" Preset?`,
        message:
          preset.id === 'fresh'
            ? 'This will overwrite your active profile Rogue Soul 2 progress with a clean 0% campaign reset and reload the game.'
            : 'This will overwrite your active profile Rogue Soul 2 save with a 100% maxed sandbox (174/174 pts, all skins & upgrades) and reload the game.',
        confirmLabel: `Apply ${preset.label}`,
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!approved || this.destroyed || this.busy) {
        return;
      }
    }

    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const bundle = buildPresetSaveBundle(preset.id);
      this.deps.profileManager.applyBundleToActiveProfile('rs2', bundle);
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      const updated = this.inspectLiveRs2();
      this.deps.onToast(
        `Applied "${preset.label}" preset (${updated.overallProgressPercent}%). Reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply save preset';
      this.deps.onToast(`Preset failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleSandboxApplyClick = (): void => {
    if (this.destroyed || this.busy) {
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
        this.deps.onToast('Stars must be a non-negative number.', 'error');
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
    if (this.challengesCheckbox.checked) {
      patch.unlockChallenges = true;
    }
    if (this.survivalCheckbox.checked) {
      patch.unlockSurvival = true;
    }
    if (this.skinsCheckbox.checked) {
      patch.unlockAllSkins = true;
    }

    void this.executeCustomRs2Patch(patch);
  };

  private async executeCustomRs2Patch(patch: CustomSavePatch): Promise<void> {
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const liveBundle = exportRuffleSaveBundle(
        getSafeReadStorage(),
        this.deps.rs2SwfPath,
        'rs2',
      );
      const patched = applySavePatchToBundle(liveBundle, patch);
      this.deps.profileManager.applyBundleToActiveProfile('rs2', patched);
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      const updated = this.inspectLiveRs2();
      this.deps.onToast(
        `Applied custom RS2 patch (${formatNumber(updated.soulons)} Soulons, ${updated.starsAvailable} ★). Reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply custom save patch';
      this.deps.onToast(`Custom patch failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleRs1PresetGridClick = (event: MouseEvent): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const button = target.closest('button[data-rs1-preset-id]');
    if (!(button instanceof HTMLButtonElement) || button.disabled) {
      return;
    }
    const preset = findRs1PresetDescriptor(button.dataset.rs1PresetId);
    if (!preset) {
      return;
    }
    void this.executeApplyRs1Preset(preset);
  };

  private async executeApplyRs1Preset(preset: Rs1PresetDescriptor): Promise<void> {
    if (
      this.deps.requestConfirm &&
      (preset.id === 'fresh' || preset.id === 'maxed100')
    ) {
      const approved = await this.deps.requestConfirm({
        title: `Apply RS1 "${preset.label}" Preset?`,
        message:
          preset.id === 'fresh'
            ? 'This will overwrite your active profile Rogue Soul 1 save with a clean 0% reset and reload the game. An automatic rolling backup will be saved first.'
            : 'This will overwrite your active profile Rogue Soul 1 save with 44/44 awards, 28/28 medals, and all skins & weapons, then reload. An automatic rolling backup will be saved first.',
        confirmLabel: `Apply ${preset.label}`,
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!approved || this.destroyed || this.busy) {
        return;
      }
    }

    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const bundle = buildRs1PresetSaveBundle(preset.id);
      this.deps.profileManager.applyBundleToActiveProfile('rs1', bundle, `Before ${preset.label}`);
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      const updated = this.inspectLiveRs1();
      this.deps.onToast(
        `Applied RS1 "${preset.label}" preset (${updated.completionPercent}%). Reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply RS1 save preset';
      this.deps.onToast(`RS1 preset failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleRs1SandboxApplyClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    const patch: Rs1CustomSavePatch = {};

    const parseNonNeg = (input: HTMLInputElement, label: string): number | null | 'error' => {
      const raw = input.value.trim();
      if (raw.length === 0) {
        return null;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        this.deps.onToast(`${label} must be a non-negative number.`, 'error');
        return 'error';
      }
      return Math.floor(parsed);
    };

    const score = parseNonNeg(this.rs1ScoreInput, 'Best Score');
    if (score === 'error') return;
    if (score !== null) patch.bestScore = score;

    const dist = parseNonNeg(this.rs1DistanceInput, 'Best Distance');
    if (dist === 'error') return;
    if (dist !== null) patch.bestDistance = dist;

    const kills = parseNonNeg(this.rs1KillsInput, 'Total Kills');
    if (kills === 'error') return;
    if (kills !== null) patch.totalKills = kills;

    const zone = parseNonNeg(this.rs1ZoneInput, 'Best Zone');
    if (zone === 'error') return;
    if (zone !== null) patch.bestZone = zone;

    const combo = parseNonNeg(this.rs1ComboInput, 'Best Combo');
    if (combo === 'error') return;
    if (combo !== null) patch.bestCombo = combo;

    patch.equippedSkin = Number(this.rs1SkinSelect.value);
    patch.equippedWeapon = this.rs1WeaponSelect.value;

    if (this.rs1ChallengesCheckbox.checked) {
      patch.unlockChallenges = true;
    }
    if (this.rs1CompletedCheckbox.checked) {
      patch.markGameCompleted = true;
    }
    if (this.rs1MedalsCheckbox.checked) {
      patch.maxMedals = true;
    }
    if (this.rs1AwardsCheckbox.checked) {
      patch.unlockAllAwards = true;
    }

    void this.executeCustomRs1Patch(patch);
  };

  private async executeCustomRs1Patch(patch: Rs1CustomSavePatch): Promise<void> {
    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const liveBundle = exportRuffleSaveBundle(
        getSafeReadStorage(),
        this.deps.rs1SwfPath,
        'rs1',
      );
      const patched = applyRs1SavePatchToBundle(liveBundle, patch);
      this.deps.profileManager.applyBundleToActiveProfile('rs1', patched, 'Before Custom Patch');
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      const updated = this.inspectLiveRs1();
      this.deps.onToast(
        `Applied custom RS1 patch (${updated.completionPercent}% · ${formatNumber(updated.bestScore)} score). Reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply RS1 save patch';
      this.deps.onToast(`RS1 custom patch failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleCreateBackupClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    const activeGame = this.deps.getActiveGame();
    try {
      const created = this.deps.profileManager.createRollingBackup(activeGame, 'Manual Snapshot');
      this.refresh();
      if (created) {
        this.deps.onToast(`Saved ${getGameTitle(activeGame)} snapshot backup.`, 'success');
      } else {
        this.deps.onToast(
          `No live ${getGameTitle(activeGame)} save data available to snapshot yet.`,
          'info',
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create save backup';
      this.deps.onToast(`Backup failed: ${message}`, 'error');
    }
  };

  private readonly handleBackupsListClick = (event: MouseEvent): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const btn = target.closest('button[data-backup-action]');
    if (!(btn instanceof HTMLButtonElement) || btn.disabled) {
      return;
    }
    const action = btn.dataset.backupAction;
    const snapshotId = btn.dataset.backupId;
    if (!action || !snapshotId) {
      return;
    }

    if (action === 'restore') {
      void this.executeRestoreBackup(snapshotId);
    } else if (action === 'delete') {
      try {
        this.deps.profileManager.deleteRollingBackup(snapshotId);
        this.refresh();
        this.deps.onToast('Removed rolling backup snapshot.', 'info');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to delete snapshot';
        this.deps.onToast(`Remove failed: ${message}`, 'error');
      }
    }
  };

  private buildRestoreDiffPreview(snapshot: RollingBackupSnapshot | undefined): string {
    const activeGame = this.deps.getActiveGame();
    if (!snapshot) {
      return formatBackupDiffPreview({ game: activeGame, snapshot: null });
    }

    try {
      const swfPath = activeGame === 'rs1' ? this.deps.rs1SwfPath : this.deps.rs2SwfPath;
      const prefix = deriveDefaultStoragePrefix(window.location.hostname, swfPath);
      const backupStorage = buildBundleReadStorage(snapshot.bundle.entries, prefix);

      if (activeGame === 'rs2') {
        const currentRs2 = this.inspectLiveRs2();
        const backupRs2 = inspectRuffleSaves(backupStorage, {
          swfPathMatch: swfPath,
          fallbackPrefix: prefix,
        });
        return formatBackupDiffPreview({
          game: 'rs2',
          snapshot,
          currentRs2,
          backupRs2,
        });
      }

      const currentRs1 = this.inspectLiveRs1();
      const backupRs1 = inspectRs1Saves(backupStorage, {
        swfPathMatch: swfPath,
        fallbackPrefix: prefix,
      });
      return formatBackupDiffPreview({
        game: 'rs1',
        snapshot,
        currentRs1,
        backupRs1,
      });
    } catch {
      return formatBackupDiffPreview({ game: activeGame, snapshot });
    }
  }

  private async executeRestoreBackup(snapshotId: string): Promise<void> {
    const activeGame = this.deps.getActiveGame();
    if (this.deps.requestConfirm) {
      let targetSnap: RollingBackupSnapshot | undefined;
      try {
        const activeId = this.deps.profileManager.getActiveProfileId();
        targetSnap = this.deps.profileManager
          .listRollingBackups(activeId, activeGame)
          .find((snap) => snap.id === snapshotId);
      } catch {
        targetSnap = undefined;
      }

      const approved = await this.deps.requestConfirm({
        title: `Restore ${getGameTitle(activeGame)} Backup?`,
        message: this.buildRestoreDiffPreview(targetSnap),
        confirmLabel: 'Restore Snapshot',
        cancelLabel: 'Cancel',
        variant: 'primary',
      });
      if (!approved || this.destroyed || this.busy) {
        return;
      }
    }

    this.setBusy(true);
    try {
      this.hideConfirmBars();
      const restored = this.deps.profileManager.restoreRollingBackup(snapshotId);
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      this.deps.onToast(
        `Restored "${restored.reason}" snapshot and reloaded ${getGameTitle(restored.game)}.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to restore backup snapshot';
      this.deps.onToast(`Restore failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleTrophyCardClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    this.trophyCardBtn.blur();
    this.deps.onExportTrophyCard?.();
  };

  private readonly handleRawSolToggleClick = (): void => {
    if (this.destroyed) {
      return;
    }
    this.rawSolToggleBtn.blur();
    this.rawSolExpanded = !this.rawSolExpanded;
    this.rawSolPanelEl.hidden = !this.rawSolExpanded;
    this.rawSolToggleBtn.classList.toggle('is-expanded', this.rawSolExpanded);
    this.rawSolToggleBtn.setAttribute('aria-expanded', String(this.rawSolExpanded));
    if (this.rawSolExpanded) {
      this.scanAndRenderRawSolInspector(this.deps.getActiveGame());
    }
  };

  private readonly handleRawSolFilterInput = (): void => {
    if (this.destroyed || !this.rawSolExpanded) {
      return;
    }
    this.rawSolFilterQuery = this.rawSolFilterInput.value;
    this.renderRawSolEntriesList(this.deps.getActiveGame());
  };

  private readonly handleRawSolRefreshClick = (): void => {
    if (this.destroyed || this.busy || !this.rawSolExpanded) {
      return;
    }
    this.rawSolRefreshBtn.blur();
    this.scanAndRenderRawSolInspector(this.deps.getActiveGame());
  };

  private readonly handleRawSolListClick = (event: MouseEvent): void => {
    if (this.destroyed) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const btn = target.closest('button[data-sol-export-logical-key]');
    if (!(btn instanceof HTMLButtonElement)) {
      return;
    }
    btn.blur();

    const logicalKey = btn.dataset.solExportLogicalKey;
    const fullKey = btn.dataset.solExportFullKey;
    if (!logicalKey || !fullKey) {
      return;
    }

    try {
      const rawBase64 = getSafeReadStorage().getItem(fullKey);
      if (!rawBase64) {
        this.deps.onToast(`SharedObject "${logicalKey}" is no longer in storage.`, 'warning');
        return;
      }
      const activeGame = this.deps.getActiveGame();
      const extracted = extractSolFileFromBase64(logicalKey, rawBase64, activeGame);
      const byteCopy = new Uint8Array(extracted.bytes.byteLength);
      byteCopy.set(extracted.bytes);
      const blob = new Blob([byteCopy], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = extracted.fileName;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
      }
      this.deps.onToast(
        `Exported ${extracted.fileName} (${formatByteLength(extracted.bytes.byteLength)}).`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to export .sol file';
      this.deps.onToast(`Export .sol failed: ${message}`, 'error');
    }
  };

  private readonly handleSolImportBtnClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    this.solImportBtn.blur();
    this.solImportInput.value = '';
    this.solImportInput.click();
  };

  private readonly handleSolImportInputChange = (): void => {
    const fileList = this.solImportInput.files;
    if (!fileList || fileList.length === 0 || this.destroyed || this.busy) {
      return;
    }
    const files = Array.from(fileList);
    this.solImportInput.value = '';
    void this.executeNativeSolImport(files);
  };

  private async executeNativeSolImport(files: File[]): Promise<void> {
    const activeGame = this.deps.getActiveGame();
    const swfPath = activeGame === 'rs1' ? this.deps.rs1SwfPath : this.deps.rs2SwfPath;
    const fallbackPrefix = deriveDefaultStoragePrefix(window.location.hostname, swfPath);

    let inputs: SolBinaryInput[];
    try {
      inputs = await Promise.all(
        files.map(async (file) => ({
          fileName: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read selected .sol files';
      this.deps.onToast(`Import .sol failed: ${message}`, 'error');
      return;
    }

    if (this.destroyed) {
      return;
    }

    let merged;
    try {
      const liveBundle = exportRuffleSaveBundle(getSafeReadStorage(), swfPath, activeGame);
      merged = mergeSolFilesIntoBundle(liveBundle, inputs, activeGame, fallbackPrefix);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid or incompatible .sol file';
      this.deps.onToast(`Import .sol failed: ${message}`, 'error');
      return;
    }

    if (this.deps.requestConfirm) {
      const keySummary =
        merged.importedKeys.length <= 4
          ? merged.importedKeys.join(', ')
          : `${merged.importedKeys.slice(0, 4).join(', ')} (+${merged.importedKeys.length - 4} more)`;
      const skippedNote =
        merged.skippedFiles.length > 0
          ? `\nSkipped (${merged.skippedFiles.length}): ${merged.skippedFiles.map((s) => `${s.fileName} (${s.reason})`).join('; ')}`
          : '';
      const approved = await this.deps.requestConfirm({
        title: `Import ${merged.importedKeys.length} Native .sol File${merged.importedKeys.length === 1 ? '' : 's'}?`,
        message:
          `Merge into active ${getGameTitle(activeGame)} save and reload runtime?\n` +
          `Keys: ${keySummary}\n` +
          `An automatic rolling backup will be captured before applying.${skippedNote}`,
        confirmLabel: 'Import & Reload',
        cancelLabel: 'Cancel',
        variant: 'primary',
      });
      if (!approved || this.destroyed || this.busy) {
        return;
      }
    }

    this.setBusy(true);
    try {
      this.hideConfirmBars();
      this.deps.profileManager.applyBundleToActiveProfile(
        activeGame,
        merged.bundle,
        'Before .sol Import',
      );
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      const skippedSuffix =
        merged.skippedFiles.length > 0 ? ` (${merged.skippedFiles.length} skipped)` : '';
      this.deps.onToast(
        `Imported ${merged.importedKeys.length} ${getGameTitle(activeGame)} .sol key${merged.importedKeys.length === 1 ? '' : 's'}${skippedSuffix} and reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply imported .sol files';
      this.deps.onToast(`Import .sol failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private readonly handleResetRequestClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    this.deleteConfirmBar.hidden = true;
    this.pendingDeleteProfileId = null;

    const activeGame = this.deps.getActiveGame();
    const activeProfile = this.cachedProfiles.find((p) => p.isActive);
    const profileLabel = activeProfile ? `"${activeProfile.name}"` : 'the active profile';
    const otherGameTitle = activeGame === 'rs1' ? 'Rogue Soul 2' : 'Rogue Soul 1';
    const message = `Clear all ${getGameTitle(activeGame)} save data for ${profileLabel} and reload? ${otherGameTitle} saves and settings are preserved.`;

    if (this.deps.requestConfirm) {
      void this.deps
        .requestConfirm({
          title: `Clear ${getGameTitle(activeGame)} Save?`,
          message,
          confirmLabel: 'Clear Save',
          cancelLabel: 'Cancel',
          variant: 'danger',
        })
        .then((approved) => {
          if (approved && !this.destroyed && !this.busy) {
            void this.executeClearActiveGameSave();
          }
        });
      return;
    }

    this.resetConfirmText.textContent = message;
    this.resetConfirmBar.hidden = false;
  };

  private readonly handleResetCancelClick = (): void => {
    if (this.busy) {
      return;
    }
    this.resetConfirmBar.hidden = true;
  };

  private readonly handleResetConfirmClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    void this.executeClearActiveGameSave();
  };

  private readonly handleCollectionExportClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    try {
      this.deps.profileManager.syncLiveToActiveProfile();
      const json = serializeCollectionBackup(window.localStorage);
      const parsed = parseCollectionBackup(json);
      const stamp = parsed.exportedAt.slice(0, 10);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `rogue-soul-collection-backup-${stamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      const s = parsed.summary;
      this.deps.onToast(
        `Exported Full Collection (${s.profileCount} profile${s.profileCount === 1 ? '' : 's'}, ${s.rollingBackupCount} backup${s.rollingBackupCount === 1 ? '' : 's'}, ${s.customLoadoutCount} loadout${s.customLoadoutCount === 1 ? '' : 's'}, ${s.ostFavoriteCount} OST fav${s.ostFavoriteCount === 1 ? '' : 's'}).`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to export full collection';
      this.deps.onToast(`Collection export failed: ${message}`, 'error');
    }
  };

  private readonly handleCollectionImportBtnClick = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    this.collectionImportInput.value = '';
    this.collectionImportInput.click();
  };

  private readonly handleCollectionImportChange = (): void => {
    if (this.destroyed || this.busy) {
      return;
    }
    const file = this.collectionImportInput.files?.[0];
    this.collectionImportInput.value = '';
    if (!file) {
      return;
    }
    void this.importCollectionFromFile(file);
  };

  private async importCollectionFromFile(file: File): Promise<void> {
    let raw: string;
    try {
      raw = await file.text();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read collection backup file';
      this.deps.onToast(`Collection import failed: ${message}`, 'error');
      return;
    }

    let parsedSummary: CollectionBackupSummary;
    try {
      const envelope = parseCollectionBackup(raw);
      parsedSummary = envelope.summary;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid collection backup JSON';
      this.deps.onToast(`Invalid collection backup: ${message}`, 'error');
      return;
    }

    const activeLabel = parsedSummary.activeProfileName ?? 'Active Profile';
    const confirmMsg =
      `Restore full collection from "${file.name}"? Contains ${parsedSummary.profileCount} profile${parsedSummary.profileCount === 1 ? '' : 's'} ` +
      `(active: "${activeLabel}"), ${parsedSummary.rs2SavesCount} RS2 & ${parsedSummary.rs1SavesCount} RS1 save${parsedSummary.rs1SavesCount === 1 ? '' : 's'}, ` +
      `${parsedSummary.rollingBackupCount} rolling backup${parsedSummary.rollingBackupCount === 1 ? '' : 's'}, ${parsedSummary.customLoadoutCount} custom loadout${parsedSummary.customLoadoutCount === 1 ? '' : 's'}, ` +
      `${parsedSummary.speedrunHistoryCount} speedrun run${parsedSummary.speedrunHistoryCount === 1 ? '' : 's'}, and ${parsedSummary.ostFavoriteCount} OST favorite${parsedSummary.ostFavoriteCount === 1 ? '' : 's'}. ` +
      'This replaces current browser collection data and reloads the game.';

    if (this.deps.requestConfirm) {
      const approved = await this.deps.requestConfirm({
        title: 'Restore Full Collection Backup?',
        message: confirmMsg,
        confirmLabel: 'Restore Collection',
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!approved || this.destroyed || this.busy) {
        return;
      }
    }

    this.setBusy(true);
    try {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
      const paths = {
        rs1SwfPath: this.deps.rs1SwfPath,
        rs1Prefix: deriveDefaultStoragePrefix(hostname, this.deps.rs1SwfPath),
        rs2SwfPath: this.deps.rs2SwfPath,
        rs2Prefix: deriveDefaultStoragePrefix(hostname, this.deps.rs2SwfPath),
      };
      const restored = importCollectionBackup(window.localStorage, raw, paths);
      this.hideConfirmBars();
      this.refresh();
      this.deps.onSaveUpdated();
      if (this.deps.onCollectionRestored) {
        await this.deps.onCollectionRestored(restored);
      } else {
        await this.deps.onGameReloadRequired();
      }
      this.deps.onToast(
        `Restored Full Collection (${restored.profileCount} profile${restored.profileCount === 1 ? '' : 's'}, ${restored.customLoadoutCount} loadout${restored.customLoadoutCount === 1 ? '' : 's'}, ${restored.ostFavoriteCount} OST fav${restored.ostFavoriteCount === 1 ? '' : 's'}).`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to restore collection backup';
      this.deps.onToast(`Collection restore failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }

  private async executeClearActiveGameSave(): Promise<void> {
    this.setBusy(true);
    try {
      const activeGame = this.deps.getActiveGame();
      this.deps.profileManager.clearActiveProfileGame(activeGame);
      this.hideConfirmBars();
      this.resetSandboxCheckboxes();
      this.refresh();
      this.deps.onSaveUpdated();
      await this.deps.onGameReloadRequired();
      this.deps.onToast(
        `Cleared ${getGameTitle(activeGame)} save data and reloaded.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to clear game save data';
      this.deps.onToast(`Clear save failed: ${message}`, 'error');
    } finally {
      if (!this.destroyed) {
        this.setBusy(false);
      }
    }
  }
}
