/**
 * Collapsible right-side Codex drawer UI component for Rogue Soul 2.
 * Pure presentation layer over reverse-engineered CODEX data and live save summaries.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/codex.css';
import {
  ALL_CODEX_SEARCH_CATEGORIES,
  BOSS_WEAKNESS_CARDS,
  CODEX,
  RS1_VS_RS2_COMPARISON,
  searchCodex,
  type ArenaEntry,
  type ChallengeEntry,
  type CodexMatchType,
  type CodexSearchCategory,
  type CodexSearchResult,
  type EnemyEntry,
  type ShopItemEntry,
  type SkinCategory,
  type SkinEntry,
  type UpgradeEntry,
  type ZoneEntry,
} from '../core/gameData';
import {
  simulateRs1Progression,
  simulateRs2Trajectory,
} from '../core/physicsCalc';
import {
  ALL_RS1_SEARCH_CATEGORIES,
  getRs1ZoneDiveDistance,
  RS1_CODEX,
  searchRs1Codex,
  type Rs1SearchCategory,
} from '../core/rs1GameData';
import {
  RS1_MEDAL_KEYS,
  type RogueSoul1SaveSummary,
  type Rs1MedalKey,
} from '../core/rs1SaveInspector';
import type { RogueSoul2SaveSummary } from '../core/saveInspector';
import type { GameId } from '../core/solCodec';
import {
  computeUpgradePlan,
  createMaxedUpgradeTargets,
  extractCurrentUpgradeLevels,
  RS2_TOTAL_UPGRADE_LEVELS,
  RS2_TOTAL_UPGRADE_SOULONS,
  type Rs2UpgradeId,
} from '../core/upgradePlanner';
import { JukeboxPanel, type OstPlaybackSnapshot } from './jukeboxPanel';

export type { OstPlaybackSnapshot };

export interface CodexDrawerDeps {
  onClose: () => void;
  onAudioPlaybackChange?: (playing: boolean) => void;
  onTrackStateChange?: (snapshot: OstPlaybackSnapshot) => void;
}

type CodexTabId =
  | 'zones'
  | 'enemies'
  | 'bosses'
  | 'upgrades'
  | 'shop'
  | 'skins'
  | 'challenges'
  | 'arena'
  | 'survival'
  | 'secrets'
  | 'rs1-enemies'
  | 'rs1-challenges'
  | 'rs1-awards'
  | 'rs1-gear'
  | 'rs1-physics'
  | 'compare'
  | 'ost';

interface TabDefinition {
  readonly id: CodexTabId;
  readonly label: string;
}

type PillVariant = 'default' | 'gold' | 'crimson' | 'emerald' | 'slate';
type BadgeState = 'default' | 'done' | 'unlocked' | 'partial' | 'locked';

const RS2_TABS: readonly TabDefinition[] = [
  { id: 'zones', label: 'Zones' },
  { id: 'enemies', label: 'Enemies' },
  { id: 'bosses', label: 'Bosses' },
  { id: 'upgrades', label: 'Upgrades' },
  { id: 'shop', label: 'Shop' },
  { id: 'skins', label: 'Skins' },
  { id: 'challenges', label: 'Challenges' },
  { id: 'arena', label: 'Arena' },
  { id: 'survival', label: 'Survival' },
  { id: 'secrets', label: 'Secrets' },
  { id: 'compare', label: 'RS1 vs RS2' },
  { id: 'ost', label: 'OST' },
];

const RS1_TABS: readonly TabDefinition[] = [
  { id: 'rs1-enemies', label: 'Enemies' },
  { id: 'rs1-challenges', label: 'Challenges' },
  { id: 'rs1-awards', label: 'Awards' },
  { id: 'rs1-gear', label: 'Gear & Loot' },
  { id: 'rs1-physics', label: 'Physics' },
  { id: 'compare', label: 'RS1 vs RS2' },
  { id: 'ost', label: 'OST' },
];

const RS1_SEARCH_CATEGORY_META: Readonly<
  Record<Rs1SearchCategory, { readonly label: string; readonly tab: CodexTabId; readonly variant: PillVariant }>
> = {
  enemy: { label: 'Enemy', tab: 'rs1-enemies', variant: 'crimson' },
  challenge: { label: 'Challenge', tab: 'rs1-challenges', variant: 'gold' },
  award: { label: 'Award', tab: 'rs1-awards', variant: 'emerald' },
  skin: { label: 'Skin', tab: 'rs1-gear', variant: 'emerald' },
  weapon: { label: 'Weapon', tab: 'rs1-gear', variant: 'gold' },
  treasure: { label: 'Treasure', tab: 'rs1-gear', variant: 'slate' },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Readonly<Record<string, string | number>>,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

const SKILL_LABELS: Readonly<Record<string, string>> = {
  stomp: 'Stomp',
  doubleJump: 'Double Jump',
  glide: 'Glide',
  runWall: 'Wall Run',
  lockpick: 'Lockpick',
  swing: 'Swing',
};

const BIOME_LABELS: Readonly<Record<'ruins' | 'town' | 'village', string>> = {
  ruins: 'Ruins',
  town: 'Town',
  village: 'Village',
};

const CHALLENGE_TYPE_LABELS: Readonly<Record<ChallengeEntry['type'], string>> = {
  collector: 'Collector',
  hunter: 'Hunter',
  acrobat: 'Acrobat',
  marksman: 'Marksman',
};

/**
 * Verified per-challenge scrolling speed profiles from decompiled Challenge.as.
 */
const CHALLENGE_SPEEDS: Readonly<Record<number, string>> = {
  1: '7.0 fixed',
  2: '7.5 fixed',
  3: '7.5 fixed',
  4: '7.0 fixed',
  5: '7.0 fixed',
  6: '7.0 fixed',
  7: '8.0 fixed',
  8: '9.0 fixed',
  9: '10.0 fixed',
  10: '6.0 fixed',
  11: '6.5 fixed',
  12: '7.5 fixed',
  13: '9.0 -> 13.0',
  14: '8.0 -> 14.0',
  15: '9.0 -> 14.0',
  16: '7.5 -> 12.5',
};

const BOSS_PHASE_NOTES: Readonly<Record<string, { hpLabel: string; scrollSpeed: string; extraPill?: string }>> = {
  knight: { hpLabel: '4 HP (Single Phase)', scrollSpeed: '6.0' },
  engineer: { hpLabel: '4 HP (5 HP Arena 5)', scrollSpeed: '7.0' },
  wizard: { hpLabel: '11 HP (P1: 4 -> P2: 8)', scrollSpeed: '7.5', extraPill: 'PearlStaff Reflect' },
};

const ARENA_TACTICS: Readonly<Record<number, string>> = {
  1: 'Sequential gauntlet (Knight -> Engineer -> Dark Zoul). Rush mode reduces Engineer attack delays.',
  2: 'Simultaneous 2v1. Watch ground shockwaves while tracking lobbed dynamite arcs; Knight wrap distance widens.',
  3: 'Simultaneous 2v1. Dodge Captain dashes while clearing Dark Zoul fireballs and thunderbolts.',
  4: 'Simultaneous 2v1 airborne and ranged pressure. Prioritize dodging dynamite before climbing to strike.',
  5: 'Simultaneous 3v1 Royal Rumble. Engineer gains +1 HP (5 HP total); victory unlocks Arena Complete.',
};

const SKIN_CATEGORIES: ReadonlyArray<{ readonly id: SkinCategory; readonly label: string }> = [
  { id: 'costume', label: 'Costumes' },
  { id: 'weapon', label: 'Weapons' },
  { id: 'projectile', label: 'Projectiles' },
  { id: 'parachute', label: 'Parachutes' },
];

const TROPHY_TIERS: readonly string[] = ['Bronze', 'Silver', 'Gold', 'Platinum'];
const SURVIVAL_BIOME_CYCLE: readonly ('ruins' | 'town' | 'village')[] = ['ruins', 'town', 'village'];

const SEARCH_CATEGORY_META: Readonly<
  Record<CodexSearchCategory, { readonly label: string; readonly tab: CodexTabId; readonly variant: PillVariant }>
> = {
  zone: { label: 'Zone', tab: 'zones', variant: 'gold' },
  mission: { label: 'Mission', tab: 'zones', variant: 'slate' },
  enemy: { label: 'Enemy', tab: 'enemies', variant: 'crimson' },
  upgrade: { label: 'Upgrade', tab: 'upgrades', variant: 'gold' },
  shopItem: { label: 'Shop', tab: 'shop', variant: 'gold' },
  skin: { label: 'Skin', tab: 'skins', variant: 'emerald' },
  challenge: { label: 'Challenge', tab: 'challenges', variant: 'slate' },
  arena: { label: 'Arena', tab: 'arena', variant: 'crimson' },
  powerup: { label: 'Power-Up', tab: 'secrets', variant: 'emerald' },
  quirk: { label: 'Secret', tab: 'secrets', variant: 'slate' },
};

const MATCH_TYPE_META: Readonly<
  Record<CodexMatchType, { readonly label: string; readonly variant: PillVariant }>
> = {
  exact: { label: 'Exact', variant: 'emerald' },
  prefix: { label: 'Prefix', variant: 'emerald' },
  substring: { label: 'Match', variant: 'gold' },
  token: { label: 'Multi-Token', variant: 'gold' },
  fuzzy: { label: 'Fuzzy', variant: 'slate' },
};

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

function createPill(text: string, variant: PillVariant = 'default'): HTMLSpanElement {
  const cls = variant === 'default' ? 'stat-pill' : `stat-pill stat-pill--${variant}`;
  return createEl('span', cls, text);
}

function createBadge(text: string, state: BadgeState = 'default'): HTMLSpanElement {
  const cls = state === 'default' ? 'progress-badge' : `progress-badge is-${state}`;
  return createEl('span', cls, text);
}

function appendMultilineText(container: HTMLElement, text: string): void {
  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    if (idx > 0) {
      container.append(document.createElement('br'));
    }
    container.append(document.createTextNode(line));
  });
}

function createLabeledLine(label: string, value: string): HTMLDivElement {
  const line = createEl('div');
  const strong = createEl('strong', undefined, `${label}: `);
  line.append(strong, document.createTextNode(value));
  return line;
}

function createCardHeader(
  title: string,
  subtitle?: string,
  trailing?: HTMLElement,
): HTMLDivElement {
  const header = createEl('div', 'codex-card-header');
  const titleWrap = createEl('div');
  titleWrap.append(createEl('h4', 'codex-card-title', title));
  if (subtitle !== undefined && subtitle.length > 0) {
    titleWrap.append(createEl('div', 'codex-card-subtitle', subtitle));
  }
  header.append(titleWrap);
  if (trailing !== undefined) {
    header.append(trailing);
  }
  return header;
}

function createTable(headers: readonly string[], rows: ReadonlyArray<readonly (string | HTMLElement)[]>): HTMLTableElement {
  const table = createEl('table', 'data-table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const label of headers) {
    headRow.append(createEl('th', undefined, label));
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const cell of row) {
      const td = document.createElement('td');
      if (typeof cell === 'string') {
        td.textContent = cell;
      } else {
        td.append(cell);
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  return table;
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

function formatSkillName(skill: string): string {
  return SKILL_LABELS[skill] ?? skill;
}

function formatBiome(biome: 'ruins' | 'town' | 'village'): string {
  return BIOME_LABELS[biome];
}

function formatTrophyTier(tier: number): string {
  if (tier <= 0) {
    return 'None';
  }
  return TROPHY_TIERS[Math.min(tier, TROPHY_TIERS.length) - 1] ?? 'Platinum';
}

function computeSummarySignature(summary: RogueSoul2SaveSummary | null): string {
  if (summary === null || !summary.hasSaveData) {
    return 'none';
  }
  const upgradeLevels = summary.upgrades.map((u) => u.level).join(',');
  const zoneSig = summary.zoneDetails
    .map(
      (z) =>
        `${z.completed ? 1 : 0}${z.perfect ? 1 : 0}${z.prisoners}${z.missionsDone}${z.missionFlags.map((f) => (f ? 1 : 0)).join('')}`,
    )
    .join(',');
  return [
    '1',
    summary.overallProgressPoints,
    summary.soulons,
    summary.starsAvailable,
    summary.starsSpent,
    summary.totalKills,
    summary.bestCombo,
    summary.zonesCompleted,
    summary.zonesPerfect,
    summary.missionsCompleted,
    summary.prisonersFreed,
    summary.challengeStars,
    summary.arenaMedals,
    summary.skinsOwnedCount,
    summary.shopItemsBought.length,
    summary.skillsUnlocked.length,
    summary.equipped.costume,
    summary.equipped.weapon,
    summary.equipped.projectile,
    summary.equipped.parachute,
    summary.survivalUnlocked ? '1' : '0',
    summary.survivalBestDistance,
    summary.survivalBestScore,
    summary.survivalBestZone,
    summary.survivalDistanceTrophy,
    summary.survivalScoreTrophy,
    upgradeLevels,
    zoneSig,
  ].join('|');
}

function computeRs1SummarySignature(summary: RogueSoul1SaveSummary | null): string {
  if (summary === null || !summary.hasSaveData) {
    return 'none';
  }
  const medalSig = RS1_MEDAL_KEYS.map((k) => summary.medals[k] ?? 0).join(',');
  const awardSig = Object.keys(summary.awardProgress)
    .sort()
    .map((k) => {
      const entry = summary.awardProgress[k];
      return `${k}:${entry.done ? 1 : 0}:${entry.current}`;
    })
    .join(',');
  return [
    '1',
    summary.completionPercent,
    summary.awardsUnlocked,
    summary.medalsTotal,
    summary.bestScore,
    summary.bestDistance,
    summary.bestZone,
    summary.bestCombo,
    summary.totalKills,
    summary.equippedSkin,
    summary.equippedWeapon,
    summary.tutorialDone ? '1' : '0',
    summary.gameCompleted ? '1' : '0',
    summary.challengesUnlocked ? '1' : '0',
    medalSig,
    awardSig,
  ].join('|');
}

export class CodexDrawer {
  private readonly deps: CodexDrawerDeps;
  private readonly root: HTMLElement;
  private readonly syncBadgeEl: HTMLSpanElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly gameRs2Btn: HTMLButtonElement;
  private readonly gameRs1Btn: HTMLButtonElement;
  private readonly searchInput: HTMLInputElement;
  private readonly searchClearBtn: HTMLButtonElement;
  private readonly tabsBarEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly jukeboxPanel: JukeboxPanel;
  private readonly tabButtons = new Map<CodexTabId, HTMLButtonElement>();
  private readonly tabClickHandlers = new Map<CodexTabId, () => void>();

  private open = false;
  private gameMode: GameId = 'rs2';
  private activeTab: CodexTabId = 'zones';
  private searchQuery = '';
  private readonly selectedSearchCategories = new Set<CodexSearchCategory>();
  private readonly selectedRs1SearchCategories = new Set<Rs1SearchCategory>();
  private summary: RogueSoul2SaveSummary | null = null;
  private rs1Summary: RogueSoul1SaveSummary | null = null;
  private lastSummarySignature = 'none';
  private lastRs1SummarySignature = 'none';
  private plannerTargets: Record<Rs2UpgradeId, number> | null = null;
  private rs2SimTempo = 1.0;
  private rs2SimFps = 30;
  private rs2SimAgility = 0;
  private rs2SimGlideLevel = 0;
  private rs2SimDoubleJump = true;
  private rs2SimGlide = true;
  private rs1SimTempo = 1.0;
  private rs1SimFps = 30;
  private rs1SimZones = 10;
  private dirty = false;

  private readonly onCloseClick: () => void;
  private readonly onGameRs2Click: () => void;
  private readonly onGameRs1Click: () => void;
  private readonly onSearchInput: () => void;
  private readonly onSearchKeyDown: (event: KeyboardEvent) => void;
  private readonly onSearchClearClick: () => void;
  private readonly onTabsKeyDown: (event: KeyboardEvent) => void;

  constructor(deps: CodexDrawerDeps) {
    this.deps = deps;
    this.jukeboxPanel = new JukeboxPanel({
      onPlaybackChange: deps.onAudioPlaybackChange,
      onTrackStateChange: deps.onTrackStateChange,
    });

    this.root = createEl('aside', 'codex-drawer');
    this.root.dataset.testid = 'codex-drawer';
    this.root.dataset.open = 'false';
    this.root.setAttribute('aria-label', 'Rogue Soul 2 Codex');
    this.root.setAttribute('aria-hidden', 'true');

    // Header
    const header = createEl('div', 'codex-header');
    const titleGroup = createEl('div', 'codex-title-group');
    titleGroup.append(createEl('h2', 'codex-title', 'Codex'));

    this.syncBadgeEl = createEl('span', 'codex-sync-badge', 'Offline DB');
    this.syncBadgeEl.dataset.testid = 'codex-sync-badge';
    titleGroup.append(this.syncBadgeEl);

    this.closeBtn = createEl('button', 'modal-close', '×');
    this.closeBtn.type = 'button';
    this.closeBtn.dataset.testid = 'codex-close';
    this.closeBtn.setAttribute('aria-label', 'Close Codex');

    header.append(titleGroup, this.closeBtn);

    // RS2 | RS1 Codex Game Database Toggle
    const gameToggle = createEl('div', 'codex-game-toggle');
    gameToggle.dataset.testid = 'codex-game-toggle';
    gameToggle.setAttribute('role', 'group');
    gameToggle.setAttribute('aria-label', 'Codex game database');

    this.gameRs2Btn = createEl('button', 'codex-game-btn is-active', 'Rogue Soul 2');
    this.gameRs2Btn.type = 'button';
    this.gameRs2Btn.dataset.testid = 'codex-game-rs2';
    this.gameRs2Btn.setAttribute('aria-pressed', 'true');

    this.gameRs1Btn = createEl('button', 'codex-game-btn', 'Rogue Soul 1');
    this.gameRs1Btn.type = 'button';
    this.gameRs1Btn.dataset.testid = 'codex-game-rs1';
    this.gameRs1Btn.setAttribute('aria-pressed', 'false');

    gameToggle.append(this.gameRs2Btn, this.gameRs1Btn);

    // Search Bar
    const searchWrap = createEl('div', 'codex-search-wrap');
    this.searchInput = createEl('input', 'codex-search');
    this.searchInput.type = 'text';
    this.searchInput.setAttribute('role', 'searchbox');
    this.searchInput.dataset.testid = 'codex-search';
    this.searchInput.placeholder = 'Search zones, enemies, upgrades, skins, secrets...';
    this.searchInput.setAttribute('aria-label', 'Search Codex');
    this.searchInput.autocomplete = 'off';
    this.searchInput.spellcheck = false;

    this.searchClearBtn = createEl('button', 'codex-search-clear', '×');
    this.searchClearBtn.type = 'button';
    this.searchClearBtn.dataset.testid = 'codex-search-clear';
    this.searchClearBtn.setAttribute('aria-label', 'Clear search');
    this.searchClearBtn.hidden = true;

    searchWrap.append(this.searchInput, this.searchClearBtn);

    // Tabs (WAI-ARIA roving tabindex)
    this.tabsBarEl = createEl('div', 'codex-tabs');
    this.tabsBarEl.setAttribute('role', 'tablist');
    this.tabsBarEl.setAttribute('aria-label', 'Codex categories');

    // Body
    this.bodyEl = createEl('div', 'codex-body');
    this.bodyEl.id = 'codex-tabpanel';
    this.bodyEl.dataset.testid = 'codex-body';
    this.bodyEl.setAttribute('role', 'tabpanel');
    this.bodyEl.setAttribute('aria-labelledby', `codex-tab-${this.activeTab}`);

    this.root.append(header, gameToggle, searchWrap, this.tabsBarEl, this.bodyEl);

    // Event listeners
    this.onCloseClick = (): void => {
      this.deps.onClose();
    };
    this.onGameRs2Click = (): void => {
      this.setGameMode('rs2');
    };
    this.onGameRs1Click = (): void => {
      this.setGameMode('rs1');
    };
    this.onSearchInput = (): void => {
      this.searchQuery = this.searchInput.value;
      this.searchClearBtn.hidden = this.searchQuery.length === 0;
      this.renderBody();
    };
    this.onSearchKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && this.searchQuery.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        this.clearSearch();
      }
    };
    this.onSearchClearClick = (): void => {
      this.clearSearch();
      this.searchInput.focus();
    };
    this.onTabsKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      ) {
        return;
      }
      event.preventDefault();
      const tabs = this.getActiveTabList();
      const currentIndex = tabs.findIndex((t) => t.id === this.activeTab);
      let nextIndex = currentIndex >= 0 ? currentIndex : 0;
      if (event.key === 'ArrowRight') {
        nextIndex = (nextIndex + 1) % tabs.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (nextIndex - 1 + tabs.length) % tabs.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = tabs.length - 1;
      }
      const nextTab = tabs[nextIndex];
      if (nextTab) {
        this.selectTab(nextTab.id);
        this.tabButtons.get(nextTab.id)?.focus();
      }
    };

    this.closeBtn.addEventListener('click', this.onCloseClick);
    this.gameRs2Btn.addEventListener('click', this.onGameRs2Click);
    this.gameRs1Btn.addEventListener('click', this.onGameRs1Click);
    this.searchInput.addEventListener('input', this.onSearchInput);
    this.searchInput.addEventListener('keydown', this.onSearchKeyDown);
    this.searchClearBtn.addEventListener('click', this.onSearchClearClick);
    this.tabsBarEl.addEventListener('keydown', this.onTabsKeyDown);

    this.rebuildTabButtons();
    this.renderBody();
  }

  getElement(): HTMLElement {
    return this.root;
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.root.classList.toggle('is-open', open);
    this.root.dataset.open = open ? 'true' : 'false';
    this.root.setAttribute('aria-hidden', open ? 'false' : 'true');

    if (open && this.dirty) {
      this.dirty = false;
      const prevScrollTop = this.bodyEl.scrollTop;
      this.renderBody();
      this.bodyEl.scrollTop = prevScrollTop;
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  setGameMode(game: GameId): void {
    if (this.gameMode === game) {
      return;
    }
    this.gameMode = game;
    const isRs1 = game === 'rs1';
    this.gameRs1Btn.classList.toggle('is-active', isRs1);
    this.gameRs1Btn.setAttribute('aria-pressed', String(isRs1));
    this.gameRs2Btn.classList.toggle('is-active', !isRs1);
    this.gameRs2Btn.setAttribute('aria-pressed', String(!isRs1));

    this.searchInput.placeholder = isRs1
      ? 'Search RS1 enemies, challenges, awards, skins, weapons, loot...'
      : 'Search zones, enemies, upgrades, skins, secrets...';

    const nextTabs = this.getActiveTabList();
    if (!nextTabs.some((t) => t.id === this.activeTab)) {
      this.activeTab = nextTabs[0].id;
    }
    this.rebuildTabButtons();
    this.updateHeaderSyncBadge();
    if (!this.open) {
      this.dirty = true;
      return;
    }
    this.renderBody();
    this.bodyEl.scrollTop = 0;
  }

  getGameMode(): GameId {
    return this.gameMode;
  }

  updateSaveSummary(summary: RogueSoul2SaveSummary | null): void {
    this.summary = summary;
    const nextSignature = computeSummarySignature(summary);
    if (nextSignature === this.lastSummarySignature) {
      return;
    }
    this.lastSummarySignature = nextSignature;
    this.updateHeaderSyncBadge();

    if (!this.open || this.gameMode !== 'rs2') {
      this.dirty = true;
      return;
    }

    this.dirty = false;
    const prevScrollTop = this.bodyEl.scrollTop;
    this.renderBody();
    this.bodyEl.scrollTop = prevScrollTop;
  }

  updateRs1SaveSummary(summary: RogueSoul1SaveSummary | null): void {
    this.rs1Summary = summary;
    const nextSignature = computeRs1SummarySignature(summary);
    if (nextSignature === this.lastRs1SummarySignature) {
      return;
    }
    this.lastRs1SummarySignature = nextSignature;
    this.updateHeaderSyncBadge();

    if (!this.open || this.gameMode !== 'rs1') {
      this.dirty = true;
      return;
    }

    this.dirty = false;
    const prevScrollTop = this.bodyEl.scrollTop;
    this.renderBody();
    this.bodyEl.scrollTop = prevScrollTop;
  }

  public toggleOstPlayback(): void {
    this.jukeboxPanel.togglePlayback();
  }

  public nextOstTrack(): void {
    this.jukeboxPanel.nextTrack();
  }

  public prevOstTrack(): void {
    this.jukeboxPanel.prevTrack();
  }

  public stopOstPlayback(): void {
    this.jukeboxPanel.stop();
  }

  public getOstPlaybackSnapshot(): OstPlaybackSnapshot {
    return this.jukeboxPanel.getPlaybackSnapshot();
  }

  public openOstTab(): void {
    this.selectTab('ost');
  }

  destroy(): void {
    this.closeBtn.removeEventListener('click', this.onCloseClick);
    this.gameRs2Btn.removeEventListener('click', this.onGameRs2Click);
    this.gameRs1Btn.removeEventListener('click', this.onGameRs1Click);
    this.searchInput.removeEventListener('input', this.onSearchInput);
    this.searchInput.removeEventListener('keydown', this.onSearchKeyDown);
    this.searchClearBtn.removeEventListener('click', this.onSearchClearClick);
    this.tabsBarEl.removeEventListener('keydown', this.onTabsKeyDown);

    this.clearTabButtonListeners();
    this.jukeboxPanel.destroy();
    this.root.remove();
  }

  private getActiveTabList(): readonly TabDefinition[] {
    return this.gameMode === 'rs1' ? RS1_TABS : RS2_TABS;
  }

  private clearTabButtonListeners(): void {
    for (const [tabId, btn] of this.tabButtons.entries()) {
      const handler = this.tabClickHandlers.get(tabId);
      if (handler !== undefined) {
        btn.removeEventListener('click', handler);
      }
    }
    this.tabButtons.clear();
    this.tabClickHandlers.clear();
  }

  private rebuildTabButtons(): void {
    this.clearTabButtonListeners();
    this.tabsBarEl.replaceChildren();

    const tabs = this.getActiveTabList();
    for (const tab of tabs) {
      const btn = createEl('button', 'codex-tab', tab.label);
      btn.type = 'button';
      btn.id = `codex-tab-${tab.id}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', 'codex-tabpanel');
      btn.dataset.testid = `codex-tab-${tab.id}`;
      const isSelected = tab.id === this.activeTab;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
      if (isSelected) {
        btn.classList.add('is-active');
      }

      const handler = (): void => {
        this.selectTab(tab.id);
      };
      btn.addEventListener('click', handler);
      this.tabButtons.set(tab.id, btn);
      this.tabClickHandlers.set(tab.id, handler);
      this.tabsBarEl.append(btn);
    }

    this.bodyEl.setAttribute('aria-labelledby', `codex-tab-${this.activeTab}`);
  }

  private getLiveSave(): RogueSoul2SaveSummary | null {
    return this.summary !== null && this.summary.hasSaveData ? this.summary : null;
  }

  private getLiveRs1Save(): RogueSoul1SaveSummary | null {
    return this.rs1Summary !== null && this.rs1Summary.hasSaveData ? this.rs1Summary : null;
  }

  private selectTab(tabId: CodexTabId): void {
    this.activeTab = tabId;
    if (this.searchQuery.length > 0) {
      this.searchQuery = '';
      this.searchInput.value = '';
      this.searchClearBtn.hidden = true;
    }
    for (const [id, btn] of this.tabButtons.entries()) {
      const active = id === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
    }
    this.bodyEl.setAttribute('aria-labelledby', `codex-tab-${tabId}`);
    this.renderBody();
    this.bodyEl.scrollTop = 0;
  }

  private clearSearch(): void {
    this.searchQuery = '';
    this.searchInput.value = '';
    this.searchClearBtn.hidden = true;
    this.renderBody();
    this.bodyEl.scrollTop = 0;
  }

  private updateHeaderSyncBadge(): void {
    if (this.gameMode === 'rs1') {
      const s1 = this.getLiveRs1Save();
      if (s1 !== null) {
        this.syncBadgeEl.textContent = `RS1 · ${s1.completionPercent}%`;
        this.syncBadgeEl.title =
          `Synced RS1 Save — ${s1.awardsUnlocked}/${s1.awardsTotal} awards · ` +
          `${s1.medalsTotal}/${RS1_CODEX.meta.medalsMax} medals · Best Score ${formatNumber(s1.bestScore)}`;
      } else {
        this.syncBadgeEl.textContent = 'RS1 DB';
        this.syncBadgeEl.title = 'Static reverse-engineered Rogue Soul 1 database (no active RS1 save detected)';
      }
      return;
    }

    const s = this.getLiveSave();
    if (s !== null) {
      this.syncBadgeEl.textContent = `Save · ${s.overallProgressPercent}%`;
      this.syncBadgeEl.title =
        `Synced Save — ${s.overallProgressPoints}/${CODEX.meta.completionPointsMax} pts · ` +
        `${formatNumber(s.soulons)} Soulons · ${s.starsAvailable} ★ available`;
    } else {
      this.syncBadgeEl.textContent = 'Offline DB';
      this.syncBadgeEl.title = 'Static reverse-engineered game database (no active save detected)';
    }
  }

  private renderBody(): void {
    this.dirty = false;
    const trimmed = this.searchQuery.trim();

    if (trimmed.length === 0 && this.activeTab === 'ost') {
      const jukeboxEl = this.jukeboxPanel.getElement();
      if (this.bodyEl.childElementCount !== 1 || this.bodyEl.firstElementChild !== jukeboxEl) {
        this.bodyEl.replaceChildren(jukeboxEl);
      }
      return;
    }

    const fragment = document.createDocumentFragment();

    if (trimmed.length > 0) {
      if (this.gameMode === 'rs1') {
        this.renderRs1SearchResults(fragment, trimmed);
      } else {
        this.renderSearchResults(fragment, trimmed);
      }
    } else {
      switch (this.activeTab) {
        case 'zones':
          this.renderZonesTab(fragment);
          break;
        case 'enemies':
          this.renderEnemiesTab(fragment);
          break;
        case 'bosses':
          this.renderBossesTab(fragment);
          break;
        case 'upgrades':
          this.renderUpgradesTab(fragment);
          break;
        case 'shop':
          this.renderShopTab(fragment);
          break;
        case 'skins':
          this.renderSkinsTab(fragment);
          break;
        case 'challenges':
          this.renderChallengesTab(fragment);
          break;
        case 'arena':
          this.renderArenaTab(fragment);
          break;
        case 'survival':
          this.renderSurvivalTab(fragment);
          break;
        case 'secrets':
          this.renderSecretsTab(fragment);
          break;
        case 'rs1-enemies':
          this.renderRs1EnemiesTab(fragment);
          break;
        case 'rs1-challenges':
          this.renderRs1ChallengesTab(fragment);
          break;
        case 'rs1-awards':
          this.renderRs1AwardsTab(fragment);
          break;
        case 'rs1-gear':
          this.renderRs1GearTab(fragment);
          break;
        case 'rs1-physics':
          this.renderRs1PhysicsTab(fragment);
          break;
        case 'compare':
          this.renderCompareTab(fragment);
          break;
      }
    }

    this.bodyEl.replaceChildren(fragment);
  }

  // ==========================================================================
  // Live Search Renderer
  // ==========================================================================

  private renderSearchResults(container: DocumentFragment, query: string): void {
    const activeCategories = Array.from(this.selectedSearchCategories);
    const results = searchCodex(
      query,
      activeCategories.length > 0 ? { categories: activeCategories } : undefined,
    );

    // Category filter chips
    const filtersRow = createEl('div', 'codex-search-filters');
    filtersRow.dataset.testid = 'codex-search-filters';
    filtersRow.setAttribute('role', 'group');
    filtersRow.setAttribute('aria-label', 'Filter search results by category');

    const allChip = createEl('button', 'codex-filter-chip', 'All');
    allChip.type = 'button';
    allChip.dataset.testid = 'codex-filter-all';
    const isAll = this.selectedSearchCategories.size === 0;
    allChip.classList.toggle('is-active', isAll);
    allChip.setAttribute('aria-pressed', String(isAll));
    allChip.addEventListener('click', () => {
      this.selectedSearchCategories.clear();
      this.renderBody();
    });
    filtersRow.appendChild(allChip);

    for (const category of ALL_CODEX_SEARCH_CATEGORIES) {
      const metaDef = SEARCH_CATEGORY_META[category];
      const chip = createEl('button', 'codex-filter-chip', metaDef.label);
      chip.type = 'button';
      chip.dataset.testid = `codex-filter-${category}`;
      const selected = this.selectedSearchCategories.has(category);
      chip.classList.toggle('is-active', selected);
      chip.setAttribute('aria-pressed', String(selected));
      chip.addEventListener('click', () => {
        if (this.selectedSearchCategories.has(category)) {
          this.selectedSearchCategories.delete(category);
        } else {
          this.selectedSearchCategories.add(category);
        }
        this.renderBody();
      });
      filtersRow.appendChild(chip);
    }
    container.append(filtersRow);

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl('span', undefined, `${results.length} match${results.length === 1 ? '' : 'es'} for "${query}"`),
      createBadge('Fuzzy Ranked', results.length > 0 ? 'partial' : 'locked'),
    );
    container.append(meta);

    if (results.length === 0) {
      container.append(
        createEl(
          'div',
          'codex-empty',
          activeCategories.length > 0
            ? `No codex entries matched "${query}" in the selected categories. Try clicking "All" or broadening your query.`
            : `No codex entries matched "${query}". Try searching for a zone, enemy, boss, upgrade, shop item, skin, challenge, or secret.`,
        ),
      );
      return;
    }

    const grouped = new Map<string, { label: string; tab: CodexTabId; variant: PillVariant; items: CodexSearchResult[] }>();

    for (const result of results) {
      const isBossMatch =
        result.category === 'enemy' &&
        CODEX.enemies.some((enemy) => enemy.id === result.id && enemy.isBoss);

      const groupKey = isBossMatch ? 'boss' : result.category;
      const baseMeta = SEARCH_CATEGORY_META[result.category];
      const groupMeta = isBossMatch
        ? { label: 'Boss', tab: 'bosses' as CodexTabId, variant: 'crimson' as PillVariant }
        : baseMeta;

      let group = grouped.get(groupKey);
      if (group === undefined) {
        group = {
          label: groupMeta.label,
          tab: groupMeta.tab,
          variant: groupMeta.variant,
          items: [],
        };
        grouped.set(groupKey, group);
      }
      group.items.push(result);
    }

    let firstGroup = true;
    for (const group of grouped.values()) {
      if (!firstGroup) {
        container.append(createEl('hr', 'divider'));
      }
      firstGroup = false;

      container.append(
        createEl('h3', 'section-heading', `${group.label} (${group.items.length})`),
      );

      const list = createEl('div', 'codex-list');
      for (const item of group.items) {
        const card = createEl('article', 'codex-card');
        const categoryPill = createPill(group.label, group.variant);
        card.append(createCardHeader(item.title, item.subtitle, categoryPill));

        const detail = this.getSearchResultDetail(item);
        if (detail !== null) {
          const desc = createEl('p', 'codex-card-desc');
          appendMultilineText(desc, detail);
          card.append(desc);
        }

        const metaRow = createEl('div', 'codex-meta');
        const matchMeta = MATCH_TYPE_META[item.matchType];
        const matchPill = createPill(matchMeta.label, matchMeta.variant);
        matchPill.title = `Relevance score: ${item.score}`;
        metaRow.append(matchPill, createPill(`Field: ${item.matchedField}`, 'slate'));

        const jumpBtn = createEl('button', 'btn btn-sm btn-ghost', `Open ${this.getTabLabel(group.tab)}`);
        jumpBtn.type = 'button';
        jumpBtn.addEventListener('click', () => {
          this.selectTab(group.tab);
        });
        metaRow.append(jumpBtn);

        card.append(metaRow);
        list.append(card);
      }
      container.append(list);
    }
  }

  private getTabLabel(tabId: CodexTabId): string {
    return (
      RS2_TABS.find((t) => t.id === tabId)?.label ??
      RS1_TABS.find((t) => t.id === tabId)?.label ??
      tabId
    );
  }

  private getSearchResultDetail(result: CodexSearchResult): string | null {
    switch (result.category) {
      case 'enemy': {
        const enemy = CODEX.enemies.find((e) => e.id === result.id);
        return enemy ? `${enemy.description} — Counterplay: ${enemy.counterplay}` : null;
      }
      case 'upgrade': {
        const upgrade = CODEX.upgrades.find((u) => u.id === result.id);
        return upgrade ? `${upgrade.description} (${upgrade.effectFormula})` : null;
      }
      case 'shopItem': {
        const item = CODEX.shopItems.find((s) => s.id === result.id);
        return item ? `${item.detail} — ${item.description}` : null;
      }
      case 'skin': {
        const skin = CODEX.skins.items.find((s) => s.id === result.id);
        return skin && skin.note.length > 0 ? skin.note : null;
      }
      case 'challenge': {
        const challenge = CODEX.challenges.find((c) => String(c.id) === result.id);
        return challenge ? `${challenge.description} (Prereq: ${challenge.prereq})` : null;
      }
      case 'arena': {
        const arena = CODEX.arenas.find((a) => String(a.id) === result.id);
        return arena ? arena.description : null;
      }
      case 'powerup': {
        const powerup = CODEX.powerups.items.find((p) => p.id === result.id);
        return powerup ? powerup.description : null;
      }
      case 'quirk': {
        const quirk = CODEX.quirks.find((q) => q.id === result.id);
        return quirk ? quirk.summary : null;
      }
      case 'zone':
      case 'mission':
        return null;
    }
  }

  // ==========================================================================
  // Tab 1: Zones (0..10)
  // ==========================================================================

  private renderZonesTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const totalMissions = CODEX.zones.reduce((sum, z) => sum + z.missions.length, 0);
    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${CODEX.zones.length} Zones · ${totalMissions} Missions`));

    if (live !== null) {
      const done = live.zonesCompleted;
      const state: BadgeState = done >= 10 ? 'done' : done > 0 ? 'partial' : 'locked';
      meta.append(createBadge(`Zones ${done}/10`, state));
    } else {
      meta.append(createBadge('60 Campaign ★', 'default'));
    }
    container.append(meta);

    // Live 10-Zone Campaign Route Checklist
    const routeSection = createEl('section', 'route-checklist-card');
    routeSection.dataset.testid = 'rs2-route-checklist';
    routeSection.setAttribute('aria-label', 'RS2 10-Zone Route Checklist');

    const routeHeader = createEl('div', 'route-checklist-header');
    const routeHeading = createEl('h3', 'section-heading', '10-Zone Route Checklist');
    routeHeading.style.marginBottom = '0';
    routeHeader.append(
      routeHeading,
      createPill(
        live !== null
          ? `${live.zonesCompleted}/10 Clear · ${live.zonesPerfect}/10 Perfect · ${live.prisonersFreed}/30 P · ${live.missionsCompleted}/30 M`
          : '10 Campaign Zones · 60 ★',
        live !== null && live.zonesPerfect >= 10 ? 'emerald' : 'gold',
      ),
    );

    const routeList = createEl('div', 'route-checklist-list');
    const campaignZones = CODEX.zones.filter((z) => z.id >= 1 && z.id <= 10);
    for (const z of campaignZones) {
      const detail = live?.zoneDetails.find((d) => d.zoneNumber === z.id) ?? null;
      const isPerfect = detail?.perfect ?? false;
      const isCleared = detail?.completed ?? (live !== null && z.id <= live.zonesCompleted);
      const isNext = !isCleared && live !== null && (detail?.unlocked ?? z.id === live.zonesCompleted + 1);

      const row = createEl(
        'div',
        isPerfect
          ? 'route-checklist-row is-perfect'
          : isCleared
            ? 'route-checklist-row is-cleared'
            : isNext
              ? 'route-checklist-row is-next'
              : 'route-checklist-row',
      );
      row.dataset.testid = `route-zone-${z.id}`;

      const nameEl = createEl('span', 'route-zone-name', `Z${z.id} · ${z.name}`);
      const statusText = isPerfect
        ? '★ Perfect'
        : isCleared
          ? '✓ Clear'
          : isNext
            ? 'Next'
            : live !== null
              ? 'Locked'
              : '—';
      const statusEl = createEl(
        'span',
        isPerfect
          ? 'route-status-tag is-perfect'
          : isCleared
            ? 'route-status-tag is-cleared'
            : isNext
              ? 'route-status-tag is-next'
              : 'route-status-tag',
        statusText,
      );

      const countsEl = createEl(
        'span',
        'route-counts',
        detail !== null
          ? `${detail.prisoners}/3 P · ${detail.missionsDone}/3 M`
          : `0/3 P · 0/3 M`,
      );

      row.append(nameEl, statusEl, countsEl);

      if (z.boss !== null) {
        const bossBtn = createEl('button', 'route-boss-btn', 'Boss ↗');
        bossBtn.type = 'button';
        bossBtn.dataset.testid = `route-boss-jump-${z.id}`;
        bossBtn.title = `Open Bosses tab — ${z.boss}`;
        bossBtn.addEventListener('click', () => {
          this.selectTab('bosses');
        });
        row.appendChild(bossBtn);
      }

      routeList.appendChild(row);
    }

    routeSection.append(routeHeader, routeList);
    container.append(routeSection);

    const list = createEl('div', 'codex-list');
    for (const zone of CODEX.zones) {
      list.append(this.createZoneCard(zone, live));
    }
    container.append(list);
  }

  private createZoneCard(zone: ZoneEntry, live: RogueSoul2SaveSummary | null): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-zone-${zone.id}`;

    const detail = live?.zoneDetails.find((d) => d.zoneNumber === zone.id) ?? null;

    let statusBadge: HTMLElement;
    if (live !== null) {
      if (zone.id === 0) {
        statusBadge = createBadge('Tutorial', 'unlocked');
      } else if (detail?.perfect) {
        statusBadge = createBadge('Perfect ★', 'done');
      } else if (detail?.completed || zone.id <= live.zonesCompleted) {
        statusBadge = createBadge('Cleared', 'done');
      } else if (detail?.unlocked || zone.id === live.zonesCompleted + 1) {
        statusBadge = createBadge('Next', 'partial');
      } else {
        statusBadge = createBadge('Locked', 'locked');
      }
    } else {
      statusBadge = createBadge(zone.id === 0 ? 'Zone 0' : `Zone ${zone.id}`, 'default');
    }

    const speedText =
      zone.startSpeed === zone.maxSpeed
        ? `${zone.startSpeed.toFixed(1)} fixed`
        : `${zone.startSpeed.toFixed(1)} -> ${zone.maxSpeed.toFixed(1)}`;

    card.append(createCardHeader(zone.name, `Length ${zone.lengthMeters} m · Speed ${speedText}`, statusBadge));

    const metaRow = createEl('div', 'codex-meta');
    metaRow.append(
      createPill(formatBiome(zone.biome), 'slate'),
      createPill(`${zone.lengthMeters} m`),
      createPill(`Spd ${speedText}`),
    );

    if (zone.badgeReward > 0) {
      metaRow.append(createPill(`Badge: ${formatNumber(zone.badgeReward)} Soulons`, 'gold'));
    }

    if (detail !== null) {
      metaRow.append(
        createPill(`Prisoners ${detail.prisoners}/3`, detail.prisoners >= 3 ? 'emerald' : 'slate'),
        createPill(`Missions ${detail.missionsDone}/3`, detail.missionsDone >= 3 ? 'emerald' : 'slate'),
      );
    }

    if (zone.skillUnlock !== null) {
      const unlocked = live !== null && live.skillsUnlocked.includes(zone.skillUnlock);
      metaRow.append(
        createPill(
          `Skill: ${formatSkillName(zone.skillUnlock)}${unlocked ? ' ✓' : ''}`,
          'emerald',
        ),
      );
    }

    if (zone.boss !== null) {
      metaRow.append(createPill(`Boss: ${zone.boss}`, 'crimson'));
    }

    card.append(metaRow);

    const notes = createEl('div', 'codex-card-notes');
    if (zone.missions.length === 0) {
      notes.textContent = 'Introductory tutorial run — no campaign missions or prisoners.';
    } else {
      notes.append(createEl('strong', undefined, 'Campaign Missions (3 ★):'));
      for (const mission of zone.missions) {
        const doneFlag = detail?.missionFlags[mission.index] ?? false;
        const prefix = detail !== null ? (doneFlag ? '✓ ' : '○ ') : `${mission.index + 1}. `;
        const line = createEl(
          'div',
          doneFlag ? 'route-mission-line is-done' : 'route-mission-line',
          `${prefix}${mission.instruction}`,
        );
        notes.append(line);
      }
    }
    card.append(notes);

    return card;
  }

  // ==========================================================================
  // Tab 2: Standard Enemies (13)
  // ==========================================================================

  private renderEnemiesTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const standardEnemies = CODEX.enemies.filter((e) => !e.isBoss);

    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${standardEnemies.length} Standard Enemies · Bestiary`));
    if (live !== null) {
      meta.append(
        createBadge(
          `${formatNumber(live.totalKills)} Kills · x${live.bestCombo}`,
          'partial',
        ),
      );
    }
    container.append(meta);

    const list = createEl('div', 'codex-list');
    for (const enemy of standardEnemies) {
      list.append(this.createEnemyCard(enemy));
    }
    container.append(list);
  }

  private createEnemyCard(enemy: EnemyEntry): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-enemy-${enemy.id}`;

    const bountyPill = createPill(`${formatNumber(enemy.soulons)} Soulons`, 'gold');
    const zoneLabel = enemy.firstZone === 0 ? 'Tutorial (Zone 0)' : `Zone ${enemy.firstZone}`;

    card.append(createCardHeader(enemy.name, `First appears: ${zoneLabel}`, bountyPill));

    const metaRow = createEl('div', 'codex-meta');
    metaRow.append(
      createPill(`${enemy.hp} HP`, 'crimson'),
      createPill(`${enemy.soulons} S Bounty`, 'gold'),
      createPill(zoneLabel, 'slate'),
    );
    card.append(metaRow);

    const desc = createEl('p', 'codex-card-desc');
    appendMultilineText(desc, enemy.description);
    card.append(desc);

    const notes = createEl('div', 'codex-card-notes');
    notes.append(
      createLabeledLine('Defenses', enemy.defenses),
      createLabeledLine('Counterplay', enemy.counterplay),
    );
    card.append(notes);

    return card;
  }

  // ==========================================================================
  // Tab 3: Bosses (3)
  // ==========================================================================

  private renderBossesTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const bosses = CODEX.enemies.filter((e) => e.isBoss);

    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${bosses.length} Multi-Phase Bosses · All Ranged-Immune`));

    if (live !== null) {
      const defeated = bosses.filter((b) => b.firstZone <= live.zonesCompleted).length;
      const state: BadgeState = defeated >= bosses.length ? 'done' : defeated > 0 ? 'partial' : 'locked';
      meta.append(createBadge(`Defeated ${defeated}/${bosses.length}`, state));
    }
    container.append(meta);

    // Boss Weakness Quick-Cards
    container.append(createEl('h3', 'section-heading', 'Boss Weakness Quick-Cards'));
    const weaknessGrid = createEl('div', 'boss-weakness-grid');
    weaknessGrid.dataset.testid = 'boss-weakness-cards';

    for (const cardData of BOSS_WEAKNESS_CARDS) {
      const qCard = createEl('article', 'boss-weakness-card');
      qCard.dataset.testid = `boss-weakness-${cardData.id}`;
      qCard.append(
        createCardHeader(
          cardData.name,
          `Zone ${cardData.zone} · ${cardData.as3Class}`,
          createPill(cardData.hpLabel, 'crimson'),
        ),
      );

      const pills = createEl('div', 'codex-meta');
      pills.append(createPill(`Scroll ${cardData.scrollSpeed}`, 'slate'));
      if (cardData.rangedImmune) {
        pills.append(createPill('Ranged-Immune', 'crimson'));
      }
      qCard.append(pills);

      const windowCallout = createEl('div', 'boss-window-callout');
      windowCallout.append(
        createEl('strong', undefined, 'Vulnerability Window: '),
        document.createTextNode(cardData.vulnerabilityWindow),
      );
      qCard.append(windowCallout);

      const attackNotes = createEl('div', 'codex-card-notes');
      attackNotes.append(
        createLabeledLine('Attacks', cardData.signatureAttacks.join(' · ')),
        createLabeledLine('Counterplay', cardData.counterplay.join(' · ')),
        createLabeledLine('Arena Note', cardData.arenaNote),
      );
      qCard.append(attackNotes);
      weaknessGrid.append(qCard);
    }
    container.append(weaknessGrid);

    const divider = createEl('hr', 'divider');
    divider.style.margin = '14px 0 12px';
    container.append(divider);

    container.append(createEl('h3', 'section-heading', 'Detailed Boss Profiles'));
    const list = createEl('div', 'codex-list');
    for (const boss of bosses) {
      list.append(this.createBossCard(boss, live));
    }
    container.append(list);
  }

  private createBossCard(boss: EnemyEntry, live: RogueSoul2SaveSummary | null): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-boss-${boss.id}`;

    const phaseInfo = BOSS_PHASE_NOTES[boss.id];
    const arenas = CODEX.arenas.filter((a) => a.bosses.includes(boss.name));

    let trailing: HTMLElement;
    if (live !== null) {
      const defeated = boss.firstZone <= live.zonesCompleted;
      trailing = createBadge(defeated ? 'Defeated' : 'Undefeated', defeated ? 'done' : 'locked');
    } else {
      trailing = createPill(`${boss.hp} HP`, 'crimson');
    }

    card.append(createCardHeader(boss.name, `Campaign Zone ${boss.firstZone} Boss`, trailing));

    const metaRow = createEl('div', 'codex-meta');
    metaRow.append(createPill(phaseInfo ? phaseInfo.hpLabel : `${boss.hp} HP`, 'crimson'));
    if (phaseInfo !== undefined) {
      metaRow.append(createPill(`Scroll ${phaseInfo.scrollSpeed}`, 'slate'));
      if (phaseInfo.extraPill !== undefined) {
        metaRow.append(createPill(phaseInfo.extraPill, 'gold'));
      }
    }
    metaRow.append(createPill('Ranged-Immune', 'slate'));

    for (const arena of arenas) {
      metaRow.append(createPill(`Arena ${arena.id}: ${arena.title}`, 'slate'));
    }
    card.append(metaRow);

    const desc = createEl('p', 'codex-card-desc');
    appendMultilineText(desc, boss.description);
    card.append(desc);

    const notes = createEl('div', 'codex-card-notes');
    notes.append(
      createLabeledLine('Phases & Defenses', boss.defenses),
      createLabeledLine('Counterplay', boss.counterplay),
    );
    card.append(notes);

    return card;
  }

  // ==========================================================================
  // Tab 4: Upgrades (9 Upgrades, 80,930 Soulons Total)
  // ==========================================================================

  private renderUpgradesTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const grandTotal = CODEX.upgrades.reduce((sum, u) => sum + u.totalCost, 0);
    const totalMaxLevels = CODEX.upgrades.reduce((sum, u) => sum + u.maxLevel, 0);

    const levelMap = new Map<string, number>();
    let ownedLevels = 0;
    let remainingSoulons = 0;

    if (live !== null) {
      for (const progress of live.upgrades) {
        levelMap.set(progress.id, progress.level);
      }
      for (const upgrade of CODEX.upgrades) {
        const current = levelMap.get(upgrade.id) ?? 0;
        ownedLevels += current;
        for (let lvl = current; lvl < upgrade.levelCosts.length; lvl += 1) {
          remainingSoulons += upgrade.levelCosts[lvl];
        }
      }
    }

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl('span', undefined, `${CODEX.upgrades.length} Upgrades · ${formatNumber(grandTotal)} Soulons Total`),
    );

    if (live !== null) {
      const state: BadgeState =
        ownedLevels >= totalMaxLevels ? 'done' : ownedLevels > 0 ? 'partial' : 'locked';
      meta.append(createBadge(`Lv ${ownedLevels}/${totalMaxLevels}`, state));
    } else {
      meta.append(createBadge(`${formatNumber(grandTotal)} S`, 'partial'));
    }
    container.append(meta);

    const formulaCard = createEl('div', 'codex-card');
    formulaCard.style.marginBottom = '10px';
    const formulaDesc = createEl(
      'p',
      'codex-card-desc',
      'Cost formula: baseCost × (level > 0 ? 2 × level : 1) — multipliers 1×, 2×, 4×, 6×, 8×.',
    );
    formulaDesc.style.marginTop = '0';
    formulaCard.append(formulaDesc);

    if (live !== null) {
      const formulaMeta = createEl('div', 'codex-meta');
      formulaMeta.append(
        createPill(`Wallet: ${formatNumber(live.soulons)} S`, 'gold'),
        createPill(
          remainingSoulons === 0
            ? 'All Upgrades Maxed'
            : `Remaining to Max: ${formatNumber(remainingSoulons)} S`,
          remainingSoulons === 0 ? 'emerald' : 'slate',
        ),
      );
      formulaCard.append(formulaMeta);
    }
    container.append(formulaCard);

    // Interactive RS2 Upgrade & Soulon Planner
    const plannerCard = createEl('section', 'upgrade-planner-card');
    plannerCard.dataset.testid = 'upgrade-planner';
    plannerCard.setAttribute('aria-label', 'Interactive Upgrade & Soulon Planner');
    this.renderUpgradePlannerInto(plannerCard, live);
    container.append(plannerCard);

    const list = createEl('div', 'codex-list');
    for (const upgrade of CODEX.upgrades) {
      const currentLevel = live !== null ? (levelMap.get(upgrade.id) ?? 0) : null;
      list.append(this.createUpgradeCard(upgrade, currentLevel));
    }
    container.append(list);
  }

  private renderUpgradePlannerInto(
    host: HTMLElement,
    live: RogueSoul2SaveSummary | null,
  ): void {
    const currentLevels = extractCurrentUpgradeLevels(live);
    if (this.plannerTargets === null) {
      this.plannerTargets = { ...currentLevels };
    } else {
      // Ensure planner targets stay >= current live save levels
      const keys = Object.keys(currentLevels) as Rs2UpgradeId[];
      for (const key of keys) {
        if (this.plannerTargets[key] < currentLevels[key]) {
          this.plannerTargets[key] = currentLevels[key];
        }
      }
    }

    const walletSoulons = live !== null ? live.soulons : 0;
    const maxUnlockedZone =
      live !== null ? Math.max(1, Math.min(10, live.zonesCompleted + 1)) : 10;

    const plan = computeUpgradePlan({
      currentLevels,
      targetLevels: this.plannerTargets,
      walletSoulons,
      maxUnlockedZone,
      maxRecommendations: 3,
    });

    const frag = document.createDocumentFragment();

    // Header + Max All / Reset to Live actions
    const header = createEl('div', 'planner-header');
    const titleBlock = createEl('div', 'planner-title-block');
    titleBlock.append(
      createEl('h3', 'section-heading planner-heading', 'Upgrade & Soulon Planner'),
      createEl(
        'span',
        'planner-subtitle',
        `Plan target levels (${RS2_TOTAL_UPGRADE_LEVELS} max · ${formatNumber(RS2_TOTAL_UPGRADE_SOULONS)} S total)`,
      ),
    );

    const actions = createEl('div', 'planner-actions');
    const maxAllBtn = createEl('button', 'btn btn-sm btn-primary', 'Max All');
    maxAllBtn.type = 'button';
    maxAllBtn.dataset.testid = 'planner-max-all';
    maxAllBtn.addEventListener('click', () => {
      this.plannerTargets = createMaxedUpgradeTargets();
      this.renderUpgradePlannerInto(host, this.getLiveSave());
    });

    const resetBtn = createEl('button', 'btn btn-sm btn-ghost', 'Reset to Live');
    resetBtn.type = 'button';
    resetBtn.dataset.testid = 'planner-reset';
    resetBtn.addEventListener('click', () => {
      this.plannerTargets = extractCurrentUpgradeLevels(this.getLiveSave());
      this.renderUpgradePlannerInto(host, this.getLiveSave());
    });

    actions.append(maxAllBtn, resetBtn);
    header.append(titleBlock, actions);
    frag.append(header);

    // Summary KPI strip
    const summaryStrip = createEl('div', 'planner-summary-grid');
    summaryStrip.dataset.testid = 'planner-summary';

    const buildKpi = (label: string, val: string, sub: string, tone?: string): HTMLDivElement => {
      const box = createEl('div', tone ? `planner-kpi ${tone}` : 'planner-kpi');
      box.append(
        createEl('span', 'planner-kpi-label', label),
        createEl('span', 'planner-kpi-val', val),
        createEl('span', 'planner-kpi-sub', sub),
      );
      return box;
    };

    summaryStrip.append(
      buildKpi(
        'Target Levels',
        `${plan.targetLevelsTotal}/${plan.maxLevelsTotal}`,
        plan.levelsGained > 0
          ? `+${plan.levelsGained} from Lv ${plan.currentLevelsTotal}`
          : `Current: Lv ${plan.currentLevelsTotal}`,
      ),
      buildKpi(
        'Plan Cost',
        `${formatNumber(plan.totalCostSoulons)} S`,
        `Wallet: ${formatNumber(plan.walletSoulons)} S`,
      ),
      buildKpi(
        plan.shortfallSoulons > 0 ? 'Shortfall' : 'Status',
        plan.shortfallSoulons > 0
          ? `-${formatNumber(plan.shortfallSoulons)} S`
          : 'Funded',
        plan.shortfallSoulons > 0
          ? 'Farm zones below'
          : `${formatNumber(plan.surplusSoulons)} S surplus`,
        plan.shortfallSoulons > 0 ? 'is-shortfall' : 'is-funded',
      ),
    );
    frag.append(summaryStrip);

    // 9-Upgrade Interactive Steppers
    const rowsWrap = createEl('div', 'planner-rows');
    for (const row of plan.rows) {
      const rowEl = createEl(
        'div',
        row.levelsToBuy > 0 ? 'planner-row is-planned' : 'planner-row',
      );
      rowEl.dataset.testid = `planner-row-${row.id}`;

      const info = createEl('div', 'planner-row-info');
      info.append(
        createEl('span', 'planner-row-title', row.title),
        createEl(
          'span',
          'planner-row-levels',
          `Lv ${row.currentLevel} → ${row.targetLevel}/${row.maxLevel}`,
        ),
      );

      const stepper = createEl('div', 'planner-stepper');
      const decBtn = createEl('button', 'planner-step-btn', '−');
      decBtn.type = 'button';
      decBtn.dataset.testid = `planner-dec-${row.id}`;
      decBtn.setAttribute('aria-label', `Decrease target level for ${row.title}`);
      decBtn.disabled = row.targetLevel <= row.currentLevel;
      decBtn.addEventListener('click', () => {
        if (!this.plannerTargets) return;
        this.plannerTargets[row.id] = Math.max(row.currentLevel, row.targetLevel - 1);
        this.renderUpgradePlannerInto(host, this.getLiveSave());
      });

      const targetVal = createEl('span', 'planner-step-val', String(row.targetLevel));

      const incBtn = createEl('button', 'planner-step-btn', '+');
      incBtn.type = 'button';
      incBtn.dataset.testid = `planner-inc-${row.id}`;
      incBtn.setAttribute('aria-label', `Increase target level for ${row.title}`);
      incBtn.disabled = row.targetLevel >= row.maxLevel;
      incBtn.addEventListener('click', () => {
        if (!this.plannerTargets) return;
        this.plannerTargets[row.id] = Math.min(row.maxLevel, row.targetLevel + 1);
        this.renderUpgradePlannerInto(host, this.getLiveSave());
      });

      stepper.append(decBtn, targetVal, incBtn);

      const costEl = createEl(
        'span',
        row.costSoulons > 0 ? 'planner-row-cost is-nonzero' : 'planner-row-cost',
        row.costSoulons > 0 ? `${formatNumber(row.costSoulons)} S` : '—',
      );

      rowEl.append(info, stepper, costEl);
      rowsWrap.append(rowEl);
    }
    frag.append(rowsWrap);

    // Top Farming Zones Table
    const farmSection = createEl('div', 'planner-farming');
    farmSection.dataset.testid = 'planner-farming-zones';
    farmSection.append(
      createEl(
        'div',
        'planner-farming-title',
        plan.shortfallSoulons > 0
          ? `Top Farming Zones (to cover ${formatNumber(plan.shortfallSoulons)} S shortfall)`
          : 'Top Farming Zones (Best Badge Reward Efficiency)',
      ),
    );

    const farmTable = createEl('div', 'planner-farm-list');
    for (const zone of plan.topFarmingZones) {
      const fRow = createEl('div', 'planner-farm-row');
      const zName = createEl('span', 'planner-farm-name', `Z${zone.zoneId} · ${zone.name}`);
      const zReward = createEl(
        'span',
        'planner-farm-reward',
        `${formatNumber(zone.badgeReward)} S (${zone.soulonsPer100m}/100m)`,
      );
      const zRuns = createEl(
        'span',
        zone.runsNeeded > 0 ? 'planner-farm-runs is-needed' : 'planner-farm-runs',
        zone.runsNeeded > 0
          ? `${zone.runsNeeded} run${zone.runsNeeded === 1 ? '' : 's'}`
          : zone.isUnlocked
            ? 'Unlocked'
            : 'Locked',
      );
      fRow.append(zName, zReward, zRuns);
      farmTable.append(fRow);
    }
    farmSection.append(farmTable);
    frag.append(farmSection);

    host.replaceChildren(frag);
  }

  private createUpgradeCard(upgrade: UpgradeEntry, currentLevel: number | null): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-upgrade-${upgrade.id}`;

    let trailing: HTMLElement;
    if (currentLevel !== null) {
      const state: BadgeState =
        currentLevel >= upgrade.maxLevel ? 'done' : currentLevel > 0 ? 'partial' : 'locked';
      trailing = createBadge(`Lv ${currentLevel}/${upgrade.maxLevel}`, state);
    } else {
      trailing = createPill(`Max Lv.${upgrade.maxLevel}`, 'gold');
    }

    card.append(
      createCardHeader(
        upgrade.title,
        `Base ${formatNumber(upgrade.baseCost)} · Total ${formatNumber(upgrade.totalCost)} Soulons`,
        trailing,
      ),
    );

    card.append(createEl('p', 'codex-card-desc', upgrade.description));

    const notes = createEl('div', 'codex-card-notes');
    notes.append(createLabeledLine('Scaling', upgrade.effectFormula));
    card.append(notes);

    const ladder = createEl('div', 'codex-meta');
    upgrade.levelCosts.forEach((cost, idx) => {
      let variant: PillVariant = 'default';
      if (currentLevel !== null) {
        if (idx < currentLevel) {
          variant = 'emerald';
        } else if (idx === currentLevel) {
          variant = 'gold';
        }
      }
      ladder.append(createPill(`Lv${idx + 1}: ${formatNumber(cost)}`, variant));
    });
    card.append(ladder);

    return card;
  }

  // ==========================================================================
  // Tab 5: Shop (6 Black Market + 5 Cosmetic Moves)
  // ==========================================================================

  private renderShopTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const blackMarket = CODEX.shopItems.filter((item) => item.category === 'luxe');
    const moves = CODEX.shopItems.filter((item) => item.category === 'move');

    const blackMarketTotal = blackMarket.reduce((sum, i) => sum + i.cost, 0);
    const movesTotal = moves.reduce((sum, i) => sum + i.cost, 0);
    const shopTotal = blackMarketTotal + movesTotal;

    const ownedSet = new Set<string>(live !== null ? live.shopItemsBought : []);

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl('span', undefined, `${CODEX.shopItems.length} Shop Items · ${formatNumber(shopTotal)} Soulons`),
    );

    if (live !== null) {
      const ownedCount = ownedSet.size;
      const state: BadgeState =
        ownedCount >= CODEX.shopItems.length ? 'done' : ownedCount > 0 ? 'partial' : 'locked';
      meta.append(createBadge(`Owned ${ownedCount}/${CODEX.shopItems.length}`, state));
    }
    container.append(meta);

    container.append(
      createEl(
        'h3',
        'section-heading',
        `Black Market (${blackMarket.length} Items · ${formatNumber(blackMarketTotal)} Soulons)`,
      ),
    );
    const luxeList = createEl('div', 'codex-list');
    for (const item of blackMarket) {
      luxeList.append(this.createShopCard(item, live !== null ? ownedSet.has(item.id) : null));
    }
    container.append(luxeList);

    const divider = createEl('hr', 'divider');
    divider.style.margin = '14px 0 12px';
    container.append(divider);

    container.append(
      createEl(
        'h3',
        'section-heading',
        `Cosmetic Moves (${moves.length} Items · ${formatNumber(movesTotal)} Soulons)`,
      ),
    );
    const moveList = createEl('div', 'codex-list');
    for (const item of moves) {
      moveList.append(this.createShopCard(item, live !== null ? ownedSet.has(item.id) : null));
    }
    container.append(moveList);
  }

  private createShopCard(item: ShopItemEntry, owned: boolean | null): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-shop-${item.id}`;

    const trailing =
      owned !== null
        ? createBadge(owned ? 'Owned' : 'Unowned', owned ? 'done' : 'locked')
        : createPill(`${formatNumber(item.cost)} Soulons`, 'gold');

    card.append(createCardHeader(item.title, item.detail, trailing));

    const metaRow = createEl('div', 'codex-meta');
    metaRow.append(
      createPill(`${formatNumber(item.cost)} Soulons`, 'gold'),
      createPill(item.category === 'luxe' ? 'Black Market' : 'Cosmetic Move', item.category === 'luxe' ? 'crimson' : 'slate'),
    );
    card.append(metaRow);

    card.append(createEl('p', 'codex-card-desc', item.description));

    return card;
  }

  // ==========================================================================
  // Tab 6: Skins (41 Skins, 108 Stars Total)
  // ==========================================================================

  private renderSkinsTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const totalStars = CODEX.skins.items.reduce((sum, s) => sum + s.starCost, 0);

    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${CODEX.skins.items.length} Skins · ${totalStars} ★ Total`));

    if (live !== null) {
      const state: BadgeState =
        live.skinsOwnedCount >= live.skinsTotalCount ? 'done' : live.skinsOwnedCount > 4 ? 'partial' : 'default';
      meta.append(createBadge(`Owned ${live.skinsOwnedCount}/${live.skinsTotalCount}`, state));
    } else {
      meta.append(createBadge('Tiers: 0 / 25 / 60 ★', 'partial'));
    }
    container.append(meta);

    // Tier unlock summary card
    const tierCard = createEl('div', 'codex-card');
    tierCard.style.marginBottom = '12px';
    tierCard.append(createCardHeader('Skin Locker Tier Rules', `Total Star Economy: ${totalStars} ★ (60 Campaign + 48 Challenge)`));

    const gates = CODEX.skins.tierGates;
    const spent = live !== null ? live.starsSpent : null;
    const tierPills = createEl('div', 'codex-meta');
    tierPills.append(
      createPill(`Tier 1-2: ${gates[0] ?? 0} ★ spent`, spent !== null ? 'emerald' : 'slate'),
      createPill(
        `Tier 3: ${gates[2] ?? 25} ★ spent`,
        spent !== null && spent >= (gates[2] ?? 25) ? 'emerald' : 'gold',
      ),
      createPill(
        `Tier 4: ${gates[3] ?? 60} ★ spent`,
        spent !== null && spent >= (gates[3] ?? 60) ? 'emerald' : 'gold',
      ),
    );
    if (live !== null) {
      tierPills.append(
        createPill(`Spent: ${live.starsSpent} ★`, 'gold'),
        createPill(`Available: ${live.starsAvailable} ★`, 'emerald'),
      );
    }
    tierCard.append(tierPills);
    tierCard.append(
      createEl(
        'p',
        'codex-card-desc',
        'Skins unlock sequentially within each slot. Higher display tiers unlock at 25 ★ and 60 ★ spent.',
      ),
    );
    container.append(tierCard);

    SKIN_CATEGORIES.forEach((category, idx) => {
      if (idx > 0) {
        const divider = createEl('hr', 'divider');
        divider.style.margin = '14px 0 12px';
        container.append(divider);
      }

      const items = CODEX.skins.items
        .filter((s) => s.category === category.id)
        .sort((a, b) => a.order - b.order);
      const catStars = items.reduce((sum, s) => sum + s.starCost, 0);

      container.append(
        createEl('h3', 'section-heading', `${category.label} (${items.length} · ${catStars} ★)`),
      );

      const list = createEl('div', 'codex-list');
      for (const skin of items) {
        const equipped = live !== null && live.equipped[skin.category] === skin.label;
        list.append(this.createSkinCard(skin, equipped));
      }
      container.append(list);
    });
  }

  private createSkinCard(skin: SkinEntry, isEquipped: boolean): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-skin-${skin.id}`;

    const costLabel = skin.starCost === 0 ? 'Starter (0 ★)' : `${skin.starCost} ★`;
    const trailing = isEquipped
      ? createBadge('Equipped', 'done')
      : createPill(costLabel, skin.starCost === 0 ? 'emerald' : 'gold');

    card.append(createCardHeader(`#${skin.order} ${skin.name}`, `${skin.id} · label: ${skin.label}`, trailing));

    if (isEquipped) {
      const metaRow = createEl('div', 'codex-meta');
      metaRow.append(
        createPill(costLabel, skin.starCost === 0 ? 'emerald' : 'gold'),
        createPill('Active Loadout', 'emerald'),
      );
      card.append(metaRow);
    }

    if (skin.note.length > 0) {
      const notes = createEl('div', 'codex-card-notes');
      notes.append(createLabeledLine('Audio / Visual', skin.note));
      card.append(notes);
    }

    return card;
  }

  // ==========================================================================
  // Tab 7: Challenges (12 Finite + 4 Endless, 64,400 Soulons Total)
  // ==========================================================================

  private renderChallengesTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const finite = CODEX.challenges.filter((c) => !c.infinite);
    const endless = CODEX.challenges.filter((c) => c.infinite);

    const finiteSoulons = finite.reduce(
      (sum, c) => sum + c.starRewards.reduce((acc, r) => acc + r, 0),
      0,
    );
    const endlessSoulons = endless.reduce(
      (sum, c) => sum + c.starRewards.reduce((acc, r) => acc + r, 0),
      0,
    );
    const totalSoulons = finiteSoulons + endlessSoulons;
    const maxStars = CODEX.challenges.length * 3;

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl(
        'span',
        undefined,
        `${CODEX.challenges.length} Challenges · ${maxStars} ★ · ${formatNumber(totalSoulons)} Soulons`,
      ),
    );

    if (live !== null) {
      const earned = live.challengeStars;
      const state: BadgeState = earned >= maxStars ? 'done' : earned > 0 ? 'partial' : 'locked';
      meta.append(createBadge(`Stars ${earned}/${maxStars}`, state));
    }
    container.append(meta);

    container.append(
      createEl(
        'h3',
        'section-heading',
        `Standard Challenges (${finite.length} Finite · ${formatNumber(finiteSoulons)} Soulons)`,
      ),
    );
    const finiteList = createEl('div', 'codex-list');
    for (const challenge of finite) {
      finiteList.append(this.createChallengeCard(challenge));
    }
    container.append(finiteList);

    const divider = createEl('hr', 'divider');
    divider.style.margin = '14px 0 12px';
    container.append(divider);

    container.append(
      createEl(
        'h3',
        'section-heading',
        `Endless Challenges (${endless.length} Infinite · ${formatNumber(endlessSoulons)} Soulons)`,
      ),
    );
    const endlessList = createEl('div', 'codex-list');
    for (const challenge of endless) {
      endlessList.append(this.createChallengeCard(challenge));
    }
    container.append(endlessList);
  }

  private createChallengeCard(challenge: ChallengeEntry): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-challenge-${challenge.id}`;

    const rewardTotal = challenge.starRewards.reduce((sum, r) => sum + r, 0);
    card.append(
      createCardHeader(
        `#${challenge.id} ${challenge.title}`,
        `Prereq: ${challenge.prereq}`,
        createPill(`${formatNumber(rewardTotal)} S`, 'gold'),
      ),
    );

    const metaRow = createEl('div', 'codex-meta');
    metaRow.append(
      createPill(CHALLENGE_TYPE_LABELS[challenge.type], 'slate'),
      createPill(challenge.infinite ? 'Endless' : 'Finite', challenge.infinite ? 'crimson' : 'default'),
      createPill(formatBiome(challenge.biome), 'slate'),
      createPill(`Speed ${CHALLENGE_SPEEDS[challenge.id] ?? 'Standard'}`),
    );
    card.append(metaRow);

    card.append(createEl('p', 'codex-card-desc', challenge.description));

    const thresholds = challenge.scoreThresholds
      .map((score, idx) => `${idx + 1}★ ${formatNumber(score)}`)
      .join(' · ');
    const rewards = challenge.starRewards
      .map((reward, idx) => `${idx + 1}★ ${formatNumber(reward)} S`)
      .join(' · ');

    const notes = createEl('div', 'codex-card-notes');
    notes.append(
      createLabeledLine('Score Thresholds', thresholds),
      createLabeledLine('Star Rewards', rewards),
    );
    card.append(notes);

    return card;
  }

  // ==========================================================================
  // Tab 8: Boss Arena (5 Battles)
  // ==========================================================================

  private renderArenaTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${CODEX.arenas.length} Boss Arenas · 5 Medals (10 Pts)`));

    if (live !== null) {
      const medals = live.arenaMedals;
      const state: BadgeState = medals >= 5 ? 'done' : medals > 0 ? 'partial' : 'locked';
      meta.append(createBadge(`Medals ${medals}/5`, state));
    }
    container.append(meta);

    const arenaUnlockCard = createEl('div', 'codex-card');
    arenaUnlockCard.style.marginBottom = '10px';
    const isArenaBought =
      live !== null && (live.shopItemsBought.includes('Arena') || live.arenaMedals > 0);
    arenaUnlockCard.append(
      createCardHeader(
        'Boss Arena Access',
        'Black Market unlock: 100,000 Soulons · Linear progression (1 -> 5)',
        live !== null
          ? createBadge(isArenaBought ? 'Unlocked' : 'Locked', isArenaBought ? 'done' : 'locked')
          : createPill('100,000 S', 'gold'),
      ),
    );
    container.append(arenaUnlockCard);

    const list = createEl('div', 'codex-list');
    for (const arena of CODEX.arenas) {
      list.append(this.createArenaCard(arena, live));
    }
    container.append(list);
  }

  private createArenaCard(arena: ArenaEntry, live: RogueSoul2SaveSummary | null): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-arena-${arena.id}`;

    const isSequential = arena.spawnMode === 'sequential';
    let trailing: HTMLElement;
    if (live !== null) {
      const won = arena.id <= live.arenaMedals;
      trailing = createBadge(won ? 'Medal Won' : 'Incomplete', won ? 'done' : 'locked');
    } else {
      trailing = createPill(isSequential ? 'Sequential' : 'Simultaneous', isSequential ? 'emerald' : 'crimson');
    }

    const lineupLabel = arena.bosses.join(isSequential ? ' -> ' : ' + ');
    card.append(createCardHeader(`Arena ${arena.id}: ${arena.title}`, lineupLabel, trailing));

    const metaRow = createEl('div', 'codex-meta');
    metaRow.append(
      createPill(isSequential ? 'Sequential' : 'Simultaneous', isSequential ? 'emerald' : 'crimson'),
    );
    for (const bossName of arena.bosses) {
      metaRow.append(createPill(bossName, 'crimson'));
    }
    card.append(metaRow);

    card.append(createEl('p', 'codex-card-desc', arena.description));

    const tactic = ARENA_TACTICS[arena.id];
    if (tactic !== undefined) {
      const notes = createEl('div', 'codex-card-notes');
      notes.append(createLabeledLine('Tactics', tactic));
      card.append(notes);
    }

    return card;
  }

  // ==========================================================================
  // Tab 9: Survival Mode
  // ==========================================================================

  private renderSurvivalTab(container: DocumentFragment): void {
    const live = this.getLiveSave();
    const cfg = CODEX.survival;

    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `Endless Survival · Hardcore Zone ${cfg.hardcoreZone}`));

    if (live !== null) {
      const unlocked = live.survivalUnlocked;
      meta.append(createBadge(unlocked ? 'Unlocked' : 'Locked (Beat Z10)', unlocked ? 'done' : 'locked'));
    } else {
      meta.append(createBadge('Unlocks Post-Z10', 'default'));
    }
    container.append(meta);

    // Personal Best card
    const pbCard = createEl('article', 'codex-card');
    pbCard.style.marginBottom = '12px';

    if (live !== null) {
      const reachedHardcore = live.survivalBestZone >= cfg.hardcoreZone;
      pbCard.append(
        createCardHeader(
          'Personal Best (Live Save)',
          live.survivalUnlocked ? 'Survival Mode Unlocked' : 'Complete Zone 10 to unlock Survival',
          createBadge(
            reachedHardcore ? `Hardcore Z${live.survivalBestZone}` : `Zone ${live.survivalBestZone}`,
            reachedHardcore ? 'done' : live.survivalBestZone > 0 ? 'partial' : 'locked',
          ),
        ),
      );

      const pbPills = createEl('div', 'codex-meta');
      pbPills.append(
        createPill(`Best Distance: ${formatNumber(live.survivalBestDistance)} m`, 'gold'),
        createPill(`Dist Trophy: ${formatTrophyTier(live.survivalDistanceTrophy)}`, live.survivalDistanceTrophy > 0 ? 'emerald' : 'slate'),
        createPill(`Best Score: ${formatNumber(live.survivalBestScore)}`, 'gold'),
        createPill(`Score Trophy: ${formatTrophyTier(live.survivalScoreTrophy)}`, live.survivalScoreTrophy > 0 ? 'emerald' : 'slate'),
      );
      pbCard.append(pbPills);
    } else {
      pbCard.append(
        createCardHeader('Personal Best', 'No active save detected', createBadge('Offline', 'locked')),
      );
      pbCard.append(
        createEl(
          'p',
          'codex-card-desc',
          'Play or import a save to sync Best Distance, Best Loot Score, Best Zone, and Trophy badges.',
        ),
      );
    }
    container.append(pbCard);

    // Trophy Thresholds Table
    container.append(createEl('h3', 'section-heading', 'Trophy Thresholds (16 Completion Pts)'));
    const trophyCard = createEl('div', 'codex-card');
    trophyCard.style.marginBottom = '12px';

    const distTrophy = live !== null ? live.survivalDistanceTrophy : 0;
    const scoreTrophy = live !== null ? live.survivalScoreTrophy : 0;

    const trophyRows = TROPHY_TIERS.map((tierName, idx) => {
      const tierNum = idx + 1;
      const distVal = cfg.distanceTrophies[idx] ?? 0;
      const scoreVal = cfg.scoreTrophies[idx] ?? 0;

      const distCell = live !== null
        ? createBadge(`${formatNumber(distVal)} m`, distTrophy >= tierNum ? 'done' : 'locked')
        : `${formatNumber(distVal)} m`;
      const scoreCell = live !== null
        ? createBadge(formatNumber(scoreVal), scoreTrophy >= tierNum ? 'done' : 'locked')
        : formatNumber(scoreVal);

      return [tierName, distCell, scoreCell];
    });

    trophyCard.append(createTable(['Trophy', 'Distance', 'Loot Score'], trophyRows));
    trophyCard.append(
      createEl(
        'p',
        'codex-card-desc',
        'Each trophy tier awards 2 completion points (4 Distance + 4 Score = 16 pts total). Note: original SWF tooltip displays an off-by-one shift; values above are the exact engine thresholds.',
      ),
    );
    container.append(trophyCard);

    // Dive Distance Scaling Progression Table
    container.append(createEl('h3', 'section-heading', 'Zone Dive Progression & Hardcore'));
    const progCard = createEl('div', 'codex-card');

    const formulaNotes = createEl('div', 'codex-card-notes');
    formulaNotes.style.marginTop = '0';
    formulaNotes.style.marginBottom = '10px';
    formulaNotes.append(
      createLabeledLine('Zone 1 Dive', `${cfg.firstDiveMeters} m`),
      createLabeledLine(
        'Zone N >= 2 Interval',
        `${cfg.intervalBaseMeters} + ${cfg.intervalStepMeters} × (N - 2) m`,
      ),
      createLabeledLine(
        'Hardcore Threshold',
        `Zone ${cfg.hardcoreZone} (activates hardcore enemy boxes & hard sequence pools)`,
      ),
    );
    progCard.append(formulaNotes);

    const progRows: Array<readonly (string | HTMLElement)[]> = [];
    let cumulative = 0;
    for (let z = 1; z <= 8; z += 1) {
      const interval =
        z === 1 ? cfg.firstDiveMeters : cfg.intervalBaseMeters + cfg.intervalStepMeters * (z - 2);
      cumulative += interval;
      const biome = SURVIVAL_BIOME_CYCLE[(z - 1) % SURVIVAL_BIOME_CYCLE.length];
      const isHardcore = z >= cfg.hardcoreZone;
      const zoneCell = isHardcore
        ? createPill(`Z${z} Hardcore`, 'crimson')
        : `Zone ${z}`;

      progRows.push([zoneCell, formatBiome(biome), `+${formatNumber(interval)} m`, `${formatNumber(cumulative)} m`]);
    }

    progCard.append(createTable(['Zone', 'Biome', 'Interval', 'Total Dive'], progRows));
    container.append(progCard);
  }

  // ==========================================================================
  // Tab 10: Secrets, Physics, Completion Formula & Power-Ups
  // ==========================================================================

  private renderSecretsTab(container: DocumentFragment): void {
    const p = CODEX.physics;
    const stage = CODEX.meta.stage;

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl('span', undefined, `AS3 Physics Sim · Power-Ups · ${CODEX.quirks.length} Quirks`),
      createBadge(`${stage.width}×${stage.height} @ ${stage.fps} FPS`, 'default'),
    );
    container.append(meta);

    // 0. Interactive AS3 Jump & Glide Trajectory Simulator
    container.append(this.buildRs2PhysicsSimulator());

    // 1. Physics & Simulation Constants
    container.append(createEl('h3', 'section-heading', 'Simulation & Physics Constants'));
    const physicsCard = createEl('div', 'codex-card');
    physicsCard.style.marginBottom = '12px';

    const coyoteMs = Math.round((p.coyoteFrames / stage.fps) * 1000);
    const invulnSec = (p.invulnFrames / stage.fps).toFixed(1);
    const comboSec = (p.comboBaseFrames / stage.fps).toFixed(1);

    physicsCard.append(
      createTable(
        ['Constant', 'Exact Value'],
        [
          ['Stage & Tick Rate', `${stage.width}×${stage.height} @ ${stage.fps} FPS (SWF v${CODEX.meta.swfVersion})`],
          ['Gravity / Proj Gravity', `${p.gravity} / ${p.gravityProj} px/f²`],
          ['Jump / Double Jump', `${p.jumpImpulse} / ${p.doubleJumpImpulse} px/f`],
          ['Coyote Time', `${p.coyoteFrames}f (${coyoteMs} ms)`],
          ['Stamina Max / Regen', `${p.staminaMax} / +${p.staminaRegenPerFrame} per f`],
          ['Glide Drain / Terminal', `-${p.glideCostBase}/f base / ${p.glideTerminalFall} px/f`],
          ['Base Speed X / Max X / Y', `${p.baseSpeedX} / ${p.maxSpeedX} / ${p.maxSpeedY} px/f`],
          ['Projectile Base Speed', `${p.projSpeedBase} px/f`],
          ['Recovery Invulnerability', `${p.invulnFrames}f (${invulnSec}s)`],
          ['Combo Window & Formula', `${p.comboBaseFrames}f (${comboSec}s) · 1 + ${p.comboBonusPerKill}×k`],
          ['Ground Y / Death Bounds', `y=${p.groundY} · x<${p.xDeath}, y>${p.yDeath}`],
        ],
      ),
    );
    container.append(physicsCard);

    // 2. 174-Point 100% Completion Formula
    container.append(
      createEl('h3', 'section-heading', `100% Completion Formula (${CODEX.meta.completionPointsMax} Pts)`),
    );
    const compCard = createEl('div', 'codex-card');
    compCard.style.marginBottom = '12px';

    const s = this.getLiveSave();
    const compRows: Array<readonly (string | HTMLElement)[]> = [
      ['Zones Completed (×3)', s ? `${s.zonesCompleted}/10` : '10 max', `${s ? s.zonesCompleted * 3 : 30} / 30`],
      ['Zones Perfect (×1)', s ? `${s.zonesPerfect}/10` : '10 max', `${s ? s.zonesPerfect : 10} / 10`],
      ['Prisoners Freed (×1)', s ? `${s.prisonersFreed}/30` : '30 max', `${s ? s.prisonersFreed : 30} / 30`],
      ['Campaign Missions (×1)', s ? `${s.missionsCompleted}/30` : '30 max', `${s ? s.missionsCompleted : 30} / 30`],
      ['Challenge Stars (×1)', s ? `${s.challengeStars}/48` : '48 max', `${s ? s.challengeStars : 48} / 48`],
      ['Survival Dist Trophies (×2)', s ? `${s.survivalDistanceTrophy}/4` : '4 max', `${s ? s.survivalDistanceTrophy * 2 : 8} / 8`],
      ['Survival Score Trophies (×2)', s ? `${s.survivalScoreTrophy}/4` : '4 max', `${s ? s.survivalScoreTrophy * 2 : 8} / 8`],
      ['Boss Arena Medals (×2)', s ? `${s.arenaMedals}/5` : '5 max', `${s ? s.arenaMedals * 2 : 10} / 10`],
      [
        'Grand Total',
        s ? `${s.overallProgressPercent}%` : '100%',
        `${s ? s.overallProgressPoints : CODEX.meta.completionPointsMax} / ${CODEX.meta.completionPointsMax}`,
      ],
    ];
    compCard.append(createTable(['Component', s ? 'Progress' : 'Max', 'Points'], compRows));
    container.append(compCard);

    // 3. Power-Ups Table
    container.append(
      createEl(
        'h3',
        'section-heading',
        `Power-Ups (+${CODEX.powerups.amuletBonusSec}s w/ Skullpted Amulet)`,
      ),
    );
    const powerupCard = createEl('div', 'codex-card');
    powerupCard.style.marginBottom = '12px';

    const powerupRows = CODEX.powerups.items.map((item) => [
      item.title,
      `${item.durationSec}s`,
      `${item.durationSec + CODEX.powerups.amuletBonusSec}s`,
    ]);
    powerupCard.append(createTable(['Power-Up', 'Base', '+Amulet'], powerupRows));

    const powerupNotes = createEl('div', 'codex-card-notes');
    for (const item of CODEX.powerups.items) {
      powerupNotes.append(createLabeledLine(item.title, item.description));
    }
    powerupCard.append(powerupNotes);
    container.append(powerupCard);

    // 4. Discovered AS3 Quirks & Secrets
    container.append(
      createEl('h3', 'section-heading', `AS3 Quirks & Secrets (${CODEX.quirks.length})`),
    );
    const quirkList = createEl('div', 'codex-list');
    for (const quirk of CODEX.quirks) {
      const card = createEl('article', 'codex-card');
      card.dataset.testid = `codex-quirk-${quirk.id}`;
      card.append(createCardHeader(quirk.title, quirk.source, createPill('AS3', 'slate')));
      card.append(createEl('p', 'codex-card-desc', quirk.summary));
      quirkList.append(card);
    }
    container.append(quirkList);
  }

  // ==========================================================================
  // Tab 11: RS1 vs RS2 Side-by-Side Comparison
  // ==========================================================================

  private renderCompareTab(container: DocumentFragment): void {
    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl(
        'span',
        undefined,
        `${RS1_VS_RS2_COMPARISON.length} Verified Engine & Design Differences`,
      ),
      createBadge('AS3 Verified', 'done'),
    );
    container.append(meta);

    const list = createEl('div', 'compare-list');
    list.dataset.testid = 'codex-compare-list';

    for (const row of RS1_VS_RS2_COMPARISON) {
      const card = createEl('article', 'compare-card');
      card.dataset.testid = `codex-compare-${row.id}`;
      card.appendChild(createEl('h4', 'compare-card-title', row.category));

      const cols = createEl('div', 'compare-cols');

      const rs1Col = createEl('div', 'compare-col compare-col--rs1');
      rs1Col.append(
        createPill('Rogue Soul 1', 'crimson'),
        createEl('p', 'compare-col-text', row.rs1),
      );

      const rs2Col = createEl('div', 'compare-col compare-col--rs2');
      rs2Col.append(
        createPill('Rogue Soul 2', 'gold'),
        createEl('p', 'compare-col-text', row.rs2),
      );

      cols.append(rs1Col, rs2Col);
      card.appendChild(cols);
      list.appendChild(card);
    }

    container.append(list);
  }

  // ==========================================================================
  // Rogue Soul 1 Live Search & Codex Tabs
  // ==========================================================================

  private renderRs1SearchResults(container: DocumentFragment, query: string): void {
    const activeCats = Array.from(this.selectedRs1SearchCategories);
    const results = searchRs1Codex(query, activeCats.length > 0 ? activeCats : undefined);

    const filtersRow = createEl('div', 'codex-search-filters');
    filtersRow.dataset.testid = 'codex-rs1-search-filters';
    filtersRow.setAttribute('role', 'group');
    filtersRow.setAttribute('aria-label', 'Filter RS1 search results by category');

    const allChip = createEl('button', 'codex-filter-chip', 'All');
    allChip.type = 'button';
    allChip.dataset.testid = 'codex-rs1-filter-all';
    const isAll = this.selectedRs1SearchCategories.size === 0;
    allChip.classList.toggle('is-active', isAll);
    allChip.setAttribute('aria-pressed', String(isAll));
    allChip.addEventListener('click', () => {
      this.selectedRs1SearchCategories.clear();
      this.renderBody();
    });
    filtersRow.appendChild(allChip);

    for (const category of ALL_RS1_SEARCH_CATEGORIES) {
      const catMeta = RS1_SEARCH_CATEGORY_META[category];
      const chip = createEl('button', 'codex-filter-chip', catMeta.label);
      chip.type = 'button';
      chip.dataset.testid = `codex-rs1-filter-${category}`;
      const selected = this.selectedRs1SearchCategories.has(category);
      chip.classList.toggle('is-active', selected);
      chip.setAttribute('aria-pressed', String(selected));
      chip.addEventListener('click', () => {
        if (this.selectedRs1SearchCategories.has(category)) {
          this.selectedRs1SearchCategories.delete(category);
        } else {
          this.selectedRs1SearchCategories.add(category);
        }
        this.renderBody();
      });
      filtersRow.appendChild(chip);
    }
    container.append(filtersRow);

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl('span', undefined, `${results.length} RS1 match${results.length === 1 ? '' : 'es'} for "${query}"`),
      createBadge('RS1 Search', results.length > 0 ? 'partial' : 'locked'),
    );
    container.append(meta);

    if (results.length === 0) {
      container.append(
        createEl(
          'div',
          'codex-empty',
          `No Rogue Soul 1 entries matched "${query}". Try searching for an enemy, challenge, award, skin, weapon, or treasure.`,
        ),
      );
      return;
    }

    const list = createEl('div', 'codex-list');
    for (const item of results) {
      const catMeta = RS1_SEARCH_CATEGORY_META[item.category];
      const card = createEl('article', 'codex-card');
      card.append(createCardHeader(item.title, item.subtitle, createPill(catMeta.label, catMeta.variant)));

      const metaRow = createEl('div', 'codex-meta');
      const jumpBtn = createEl('button', 'btn btn-sm btn-ghost', `Open ${this.getTabLabel(catMeta.tab)}`);
      jumpBtn.type = 'button';
      jumpBtn.addEventListener('click', () => {
        this.selectTab(catMeta.tab);
      });
      metaRow.append(jumpBtn);
      card.append(metaRow);
      list.append(card);
    }
    container.append(list);
  }

  private renderRs1EnemiesTab(container: DocumentFragment): void {
    const live = this.getLiveRs1Save();
    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${RS1_CODEX.enemies.length} Verified RS1 Enemies · Bestiary`));
    if (live !== null) {
      meta.append(
        createBadge(`${formatNumber(live.totalKills)} Kills · ×${live.bestCombo}`, 'partial'),
      );
    }
    container.append(meta);

    const list = createEl('div', 'codex-list');
    list.dataset.testid = 'codex-rs1-enemies';
    for (const enemy of RS1_CODEX.enemies) {
      const card = createEl('article', 'codex-card');
      card.dataset.testid = `codex-rs1-enemy-${enemy.id}`;
      card.append(
        createCardHeader(
          enemy.name,
          `${enemy.as3Class} · Debuts Zone ${enemy.firstZone}`,
          createPill(`${formatNumber(enemy.bounty)} S`, 'gold'),
        ),
      );

      const metaRow = createEl('div', 'codex-meta');
      metaRow.append(
        createPill(`Zone ${enemy.firstZone}+`, 'slate'),
        createPill(`${enemy.bounty} S Bounty`, 'gold'),
      );
      if (enemy.rangedImmune) {
        metaRow.append(createPill('Ranged-Immune', 'crimson'));
      }
      card.append(metaRow);

      const notes = createEl('div', 'codex-card-notes');
      notes.append(
        createLabeledLine('Counterplay', enemy.counterplay),
        createLabeledLine('Award Link', enemy.awardUnlock),
      );
      card.append(notes);
      list.append(card);
    }
    container.append(list);
  }

  private renderRs1ChallengesTab(container: DocumentFragment): void {
    const live = this.getLiveRs1Save();
    const meta = createEl('div', 'codex-section-meta');
    meta.append(createEl('span', undefined, `${RS1_CODEX.challenges.length} RS1 Challenges · 4 Medal Tiers Each`));
    if (live !== null) {
      meta.append(
        createBadge(
          live.challengesUnlocked ? 'Unlocked' : 'Locked',
          live.challengesUnlocked ? 'done' : 'locked',
        ),
      );
    }
    container.append(meta);

    const list = createEl('div', 'codex-list');
    list.dataset.testid = 'codex-rs1-challenges';
    for (const ch of RS1_CODEX.challenges) {
      const card = createEl('article', 'codex-card');
      card.dataset.testid = `codex-rs1-challenge-${ch.id}`;
      card.append(
        createCardHeader(
          `#${ch.index} ${ch.title}`,
          `Speed: ${ch.speedSummary}`,
          createPill(ch.hudLoadout, 'slate'),
        ),
      );
      card.append(createEl('p', 'codex-card-desc', ch.description));

      const tierText = ch.medalThresholds
        .map((val, idx) => `${TROPHY_TIERS[idx] ?? `T${idx + 1}`}: ${formatNumber(val)}`)
        .join(' · ');
      const notes = createEl('div', 'codex-card-notes');
      notes.append(
        createLabeledLine('Scoring', ch.scoringRule),
        createLabeledLine('Medal Tiers', tierText),
      );
      card.append(notes);
      list.append(card);
    }
    container.append(list);
  }

  private renderRs1AwardsTab(container: DocumentFragment): void {
    const live = this.getLiveRs1Save();
    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl(
        'span',
        undefined,
        `${RS1_CODEX.awardCollections.length} Collections · ${RS1_CODEX.meta.awardsTotal} Verified Awards`,
      ),
    );
    if (live !== null) {
      const state: BadgeState =
        live.awardsUnlocked >= live.awardsTotal
          ? 'done'
          : live.awardsUnlocked > 0
            ? 'partial'
            : 'locked';
      meta.append(createBadge(`${live.awardsUnlocked}/${live.awardsTotal} Awards · ${live.medalsTotal}/28 Medals`, state));
    }
    container.append(meta);

    // Live RS1 7-Medal Tier Progress Tracker (Bronze -> Silver -> Gold -> Platinum)
    const medalSection = createEl('section', 'rs1-medal-tracker');
    medalSection.dataset.testid = 'rs1-medal-tracker';
    medalSection.setAttribute('aria-label', 'RS1 7-Medal Tier Progress');

    const medalHeader = createEl('div', 'route-checklist-header');
    const medalHeading = createEl('h3', 'section-heading', '7-Medal Tier Progress');
    medalHeading.style.marginBottom = '0';
    medalHeader.append(
      medalHeading,
      createPill(
        `${live !== null ? live.medalsTotal : 0} / 28 Medals`,
        live !== null && live.medalsTotal >= 28 ? 'emerald' : 'gold',
      ),
    );

    const medalSpecs: ReadonlyArray<{
      readonly key: Rs1MedalKey;
      readonly label: string;
      readonly unit: string;
      readonly thresholds: readonly number[];
    }> = [
      { key: 'medalDistance', label: 'Distance Run', unit: 'm', thresholds: RS1_CODEX.medals.distance },
      { key: 'medalReward', label: 'Score Run', unit: ' pts', thresholds: RS1_CODEX.medals.reward },
      ...RS1_CODEX.challenges.slice(0, 5).map((ch, i) => ({
        key: `medalchallenge${i + 1}` as Rs1MedalKey,
        label: `Ch.${i + 1}: ${ch.title}`,
        unit: '',
        thresholds: ch.medalThresholds,
      })),
    ];

    const medalList = createEl('div', 'rs1-medal-list');
    const tierCodes = ['B', 'S', 'G', 'P'] as const;
    for (const spec of medalSpecs) {
      const earnedTier = Math.max(0, Math.min(4, live?.medals[spec.key] ?? 0));
      const row = createEl(
        'div',
        earnedTier >= 4 ? 'rs1-medal-row is-platinum' : 'rs1-medal-row',
      );
      row.dataset.testid = `rs1-medal-row-${spec.key}`;

      const labelEl = createEl('span', 'rs1-medal-label', spec.label);
      const pipsEl = createEl('span', 'rs1-medal-pips');
      pipsEl.setAttribute('aria-label', `${spec.label}: tier ${earnedTier} of 4`);
      tierCodes.forEach((code, idx) => {
        const pip = createEl(
          'span',
          idx < earnedTier ? `rs1-medal-pip is-earned is-tier-${idx + 1}` : 'rs1-medal-pip',
          code,
        );
        pip.title = `${TROPHY_TIERS[idx]}: ${formatNumber(spec.thresholds[idx] ?? 0)}${spec.unit}`;
        pipsEl.appendChild(pip);
      });

      const nextThreshold = spec.thresholds[earnedTier];
      const targetText =
        earnedTier >= 4
          ? 'Platinum ✓'
          : nextThreshold !== undefined
            ? `Next ${TROPHY_TIERS[earnedTier]}: ${formatNumber(nextThreshold)}${spec.unit}`
            : `Next: ${TROPHY_TIERS[earnedTier]}`;
      const targetEl = createEl('span', 'rs1-medal-next', targetText);

      row.append(labelEl, pipsEl, targetEl);
      medalList.appendChild(row);
    }

    medalSection.append(medalHeader, medalList);
    container.append(medalSection);

    RS1_CODEX.awardCollections.forEach((col, idx) => {
      if (idx > 0) {
        const divider = createEl('hr', 'divider');
        divider.style.margin = '14px 0 12px';
        container.append(divider);
      }
      container.append(
        createEl('h3', 'section-heading', `${col.title} (${col.awards.length})`),
      );
      const list = createEl('div', 'codex-list');
      for (const award of col.awards) {
        const prog = live?.awardProgress[award.solName] ?? null;
        const isDone = prog?.done ?? false;
        const currentVal = prog ? Math.max(0, prog.current) : 0;
        const targetVal = Math.max(1, award.target);
        const pct = isDone ? 100 : Math.max(0, Math.min(100, Math.round((currentVal / targetVal) * 100)));

        const card = createEl('article', 'codex-card');
        const trailing =
          live !== null
            ? isDone
              ? createBadge('Unlocked ✓', 'done')
              : createBadge(
                  `${formatNumber(Math.min(currentVal, award.target))} / ${formatNumber(award.target)}`,
                  currentVal > 0 ? 'partial' : 'locked',
                )
            : createPill(`Target: ${formatNumber(award.target)}`, 'gold');

        card.append(createCardHeader(award.title, `#${award.solName}`, trailing));
        card.append(createEl('p', 'codex-card-desc', award.description));

        if (live !== null) {
          const progWrap = createEl('div', 'rs1-award-progress');
          progWrap.dataset.testid = `rs1-award-progress-${award.solName}`;
          const track = createEl('div', 'rs1-award-track');
          const fill = createEl(
            'div',
            isDone ? 'rs1-award-fill is-done' : 'rs1-award-fill',
          );
          fill.style.width = `${pct}%`;
          track.appendChild(fill);
          const pctEl = createEl('span', 'rs1-award-pct', `${pct}%`);
          progWrap.append(track, pctEl);
          card.append(progWrap);
        }

        list.append(card);
      }
      container.append(list);
    });
  }

  private renderRs1GearTab(container: DocumentFragment): void {
    const live = this.getLiveRs1Save();
    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl(
        'span',
        undefined,
        `${RS1_CODEX.skins.length} Skins · ${RS1_CODEX.weapons.length} Weapons · ${RS1_CODEX.treasures.length} Treasures`,
      ),
    );
    if (live !== null) {
      meta.append(createBadge(`${live.equippedSkin} · ${live.equippedWeapon}`, 'unlocked'));
    }
    container.append(meta);

    // Skins
    container.append(createEl('h3', 'section-heading', 'Unlockable Skins (Completion Gates)'));
    const skinsList = createEl('div', 'codex-list');
    for (const skin of RS1_CODEX.skins) {
      const isEquipped = live !== null && live.equippedSkin.toLowerCase() === skin.name.toLowerCase();
      const isUnlocked = live !== null && live.completionPercent >= skin.unlockPercent;
      const card = createEl('article', 'codex-card');
      const trailing = isEquipped
        ? createBadge('Equipped', 'done')
        : live !== null
          ? createBadge(
              isUnlocked ? 'Unlocked' : `${skin.unlockPercent}% Req`,
              isUnlocked ? 'unlocked' : 'locked',
            )
          : createPill(skin.unlockPercent === 0 ? 'Starter (0%)' : `${skin.unlockPercent}%`, 'gold');
      card.append(createCardHeader(`#${skin.index + 1} ${skin.name}`, `id: ${skin.id}`, trailing));
      skinsList.append(card);
    }
    container.append(skinsList);

    const div1 = createEl('hr', 'divider');
    div1.style.margin = '14px 0 12px';
    container.append(div1);

    // Weapons
    container.append(createEl('h3', 'section-heading', 'Unlockable Weapons'));
    const weaponsList = createEl('div', 'codex-list');
    for (const weapon of RS1_CODEX.weapons) {
      const isEquipped = live !== null && live.equippedWeapon.toLowerCase() === weapon.name.toLowerCase();
      const card = createEl('article', 'codex-card');
      const trailing = isEquipped
        ? createBadge('Equipped', 'done')
        : createPill(weapon.unlockAward ? `#${weapon.unlockAward}` : 'Starter', 'gold');
      card.append(createCardHeader(weapon.name, `id: ${weapon.id}`, trailing));
      card.append(createEl('p', 'codex-card-desc', weapon.requirement));
      weaponsList.append(card);
    }
    container.append(weaponsList);

    const div2 = createEl('hr', 'divider');
    div2.style.margin = '14px 0 12px';
    container.append(div2);

    // Treasures
    container.append(createEl('h3', 'section-heading', 'Treasure Loot Table'));
    const lootCard = createEl('div', 'codex-card');
    lootCard.append(
      createTable(
        ['Item', 'Value', 'Source / Note'],
        RS1_CODEX.treasures.map((t) => [t.name, `${formatNumber(t.value)} S`, t.note]),
      ),
    );
    container.append(lootCard);
  }

  private buildRs2PhysicsSimulator(): HTMLElement {
    const section = createEl('section', 'physics-sim-card');
    section.dataset.testid = 'physics-sim';
    section.setAttribute('aria-label', 'Rogue Soul 2 AS3 Physics Trajectory Simulator');

    const header = createEl('div', 'physics-sim-header');
    const titleWrap = createEl('div', 'physics-sim-title-block');
    const heading = createEl('h3', 'section-heading physics-sim-heading', 'AS3 Physics & Trajectory Simulator');
    const subtitle = createEl(
      'span',
      'physics-sim-sub',
      'Exact AS3 frame integrator (Physics.as & Rogue.as)',
    );
    titleWrap.append(heading, subtitle);

    const actions = createEl('div', 'physics-sim-actions');
    const syncBtn = createEl('button', 'btn btn-sm btn-ghost', 'Sync Save');
    syncBtn.type = 'button';
    syncBtn.dataset.testid = 'physics-sim-sync';
    syncBtn.title = 'Load Agility & Gliding upgrade levels from live RS2 save';

    const resetBtn = createEl('button', 'btn btn-sm btn-ghost', 'Reset');
    resetBtn.type = 'button';
    resetBtn.dataset.testid = 'physics-sim-reset';
    actions.append(syncBtn, resetBtn);
    header.append(titleWrap, actions);

    // Controls
    const controlsGrid = createEl('div', 'physics-sim-controls');

    const makeRangeControl = (
      label: string,
      testId: string,
      min: number,
      max: number,
      step: number,
      value: number,
      formatVal: (v: number) => string,
    ): {
      wrap: HTMLLabelElement;
      input: HTMLInputElement;
      readout: HTMLSpanElement;
    } => {
      const wrap = createEl('label', 'physics-sim-control');
      const top = createEl('span', 'physics-sim-control-top');
      top.append(createEl('span', 'physics-sim-control-label', label));
      const readout = createEl('span', 'physics-sim-control-val', formatVal(value));
      top.append(readout);

      const input = createEl('input', 'jukebox-scrubber physics-sim-range');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.dataset.testid = testId;

      wrap.append(top, input);
      return { wrap, input, readout };
    };

    const tempoCtrl = makeRangeControl(
      'Scroll Tempo',
      'physics-sim-tempo',
      0.3,
      1.5,
      0.05,
      this.rs2SimTempo,
      (v) => `${v.toFixed(2).replace(/0$/, '')}×`,
    );
    const fpsCtrl = makeRangeControl(
      'Tick Rate',
      'physics-sim-fps',
      8,
      60,
      2,
      this.rs2SimFps,
      (v) => `${Math.round(v)} FPS`,
    );
    const agilityCtrl = makeRangeControl(
      'Agility Lv',
      'physics-sim-agility',
      0,
      3,
      1,
      this.rs2SimAgility,
      (v) => `Lv ${Math.round(v)}/3`,
    );
    const glideLvlCtrl = makeRangeControl(
      'Gliding Lv',
      'physics-sim-glide-lvl',
      0,
      5,
      1,
      this.rs2SimGlideLevel,
      (v) => `Lv ${Math.round(v)}/5`,
    );

    controlsGrid.append(tempoCtrl.wrap, fpsCtrl.wrap, agilityCtrl.wrap, glideLvlCtrl.wrap);

    // Toggle chips
    const togglesRow = createEl('div', 'physics-sim-toggles');
    const djBtn = createEl('button', 'codex-filter-chip', 'Double Jump');
    djBtn.type = 'button';
    djBtn.dataset.testid = 'physics-sim-dj';

    const glideBtn = createEl('button', 'codex-filter-chip', 'Parachute Glide');
    glideBtn.type = 'button';
    glideBtn.dataset.testid = 'physics-sim-glide';

    togglesRow.append(djBtn, glideBtn);

    // SVG Stage
    const svgHost = createEl('div', 'physics-sim-svg-wrap');
    const svgEl = createSvgEl('svg', {
      class: 'physics-sim-svg',
      role: 'img',
      'aria-label': 'Simulated Rogue Soul 2 jump trajectory curve',
    });
    svgEl.dataset.testid = 'physics-sim-svg';
    svgHost.append(svgEl);

    // KPI Grid
    const kpiGrid = createEl('div', 'physics-sim-kpis');
    kpiGrid.dataset.testid = 'physics-sim-kpis';

    const makeKpi = (label: string, testId: string): { card: HTMLDivElement; val: HTMLSpanElement; sub: HTMLSpanElement } => {
      const card = createEl('div', 'physics-sim-kpi');
      const lbl = createEl('span', 'physics-sim-kpi-label', label);
      const val = createEl('span', 'physics-sim-kpi-val', '--');
      val.dataset.testid = testId;
      const sub = createEl('span', 'physics-sim-kpi-sub', '');
      card.append(lbl, val, sub);
      return { card, val, sub };
    };

    const apexKpi = makeKpi('Peak Apex', 'physics-kpi-apex');
    const hangKpi = makeKpi('Hang Time', 'physics-kpi-hang');
    const spanKpi = makeKpi('Horiz. Span', 'physics-kpi-span');
    const winKpi = makeKpi('Coyote / Invuln', 'physics-kpi-windows');
    kpiGrid.append(apexKpi.card, hangKpi.card, spanKpi.card, winKpi.card);

    const updateView = (): void => {
      const res = simulateRs2Trajectory({
        doubleJump: this.rs2SimDoubleJump,
        glide: this.rs2SimGlide,
        glideLevel: this.rs2SimGlideLevel,
        agilityLevel: this.rs2SimAgility,
        scrollTempo: this.rs2SimTempo,
        fps: this.rs2SimFps,
      });

      tempoCtrl.input.value = String(res.params.scrollTempo);
      tempoCtrl.readout.textContent = `${res.params.scrollTempo.toFixed(2).replace(/0$/, '')}×`;
      fpsCtrl.input.value = String(res.params.fps);
      fpsCtrl.readout.textContent = `${res.params.fps} FPS`;
      agilityCtrl.input.value = String(res.params.agilityLevel);
      agilityCtrl.readout.textContent = `Lv ${res.params.agilityLevel}/3`;
      glideLvlCtrl.input.value = String(res.params.glideLevel);
      glideLvlCtrl.readout.textContent = `Lv ${res.params.glideLevel}/5`;
      glideLvlCtrl.input.disabled = !this.rs2SimGlide;

      djBtn.classList.toggle('is-active', this.rs2SimDoubleJump);
      djBtn.setAttribute('aria-pressed', String(this.rs2SimDoubleJump));
      glideBtn.classList.toggle('is-active', this.rs2SimGlide);
      glideBtn.setAttribute('aria-pressed', String(this.rs2SimGlide));

      // Render declarative SVG curve
      svgEl.setAttribute('viewBox', res.svgViewBox);
      svgEl.replaceChildren();

      const [, , vbW, vbH] = res.svgViewBox.split(' ').map(Number);
      const width = Number.isFinite(vbW) ? vbW : 360;
      const height = Number.isFinite(vbH) ? vbH : 150;
      const midY = Math.round(res.svgGroundY * 0.5);

      svgEl.append(
        createSvgEl('line', {
          x1: 12,
          y1: midY,
          x2: width - 12,
          y2: midY,
          class: 'physics-sim-grid',
        }),
        createSvgEl('line', {
          x1: 12,
          y1: res.svgGroundY,
          x2: width - 12,
          y2: res.svgGroundY,
          class: 'physics-sim-ground',
        }),
      );

      if (res.svgAreaPoints.length > 0) {
        svgEl.append(
          createSvgEl('polygon', {
            points: res.svgAreaPoints,
            class: 'physics-sim-area',
          }),
        );
      }

      if (res.svgPolylinePoints.length > 0) {
        svgEl.append(
          createSvgEl('polyline', {
            points: res.svgPolylinePoints,
            class: 'physics-sim-curve',
          }),
        );
      }

      if (res.svgDoubleJumpMarker) {
        svgEl.append(
          createSvgEl('circle', {
            cx: res.svgDoubleJumpMarker.x,
            cy: res.svgDoubleJumpMarker.y,
            r: 3.5,
            class: 'physics-sim-dot is-dj',
          }),
          createSvgEl(
            'text',
            {
              x: Math.min(width - 28, res.svgDoubleJumpMarker.x + 6),
              y: Math.max(12, res.svgDoubleJumpMarker.y - 4),
              class: 'physics-sim-label',
            },
            '2×J',
          ),
        );
      }

      svgEl.append(
        createSvgEl('circle', {
          cx: res.svgApexMarker.x,
          cy: res.svgApexMarker.y,
          r: 4,
          class: 'physics-sim-dot is-apex',
        }),
        createSvgEl(
          'text',
          {
            x: Math.min(width - 54, Math.max(14, res.svgApexMarker.x + 6)),
            y: Math.max(12, res.svgApexMarker.y - 5),
            class: 'physics-sim-label is-apex',
          },
          `${Math.round(res.apexHeightPx)}px`,
        ),
        createSvgEl(
          'text',
          {
            x: 14,
            y: height - 3,
            class: 'physics-sim-axis',
          },
          `0m · ${res.effectiveScrollPxPerFrame.toFixed(1)} px/f`,
        ),
        createSvgEl(
          'text',
          {
            x: width - 14,
            y: height - 3,
            'text-anchor': 'end',
            class: 'physics-sim-axis',
          },
          `${res.horizontalSpanMeters.toFixed(1)}m · ${res.hangTimeMs}ms`,
        ),
      );

      apexKpi.val.textContent = `${Math.round(res.apexHeightPx)} px`;
      apexKpi.sub.textContent = `Apex @ frame ${res.apexFrame}`;
      hangKpi.val.textContent = `${res.hangTimeMs} ms`;
      hangKpi.sub.textContent = `${res.hangTimeFrames}f · Glide ${res.glideDurationFrames}f`;
      spanKpi.val.textContent = `${res.horizontalSpanMeters.toFixed(1)} m`;
      spanKpi.sub.textContent = `${Math.round(res.horizontalSpanPx)} px · ${Math.round(res.staminaRemaining)} stam left`;
      winKpi.val.textContent = `${res.coyoteWindowMs} / ${res.invulnWindowMs} ms`;
      winKpi.sub.textContent = `Combo ${(res.comboWindowMs / 1000).toFixed(1)}s (+${((res.comboGauntletWindowMs - res.comboWindowMs) / 1000).toFixed(1)}s)`;
    };

    tempoCtrl.input.addEventListener('input', () => {
      this.rs2SimTempo = Number(tempoCtrl.input.value);
      updateView();
    });
    fpsCtrl.input.addEventListener('input', () => {
      this.rs2SimFps = Number(fpsCtrl.input.value);
      updateView();
    });
    agilityCtrl.input.addEventListener('input', () => {
      this.rs2SimAgility = Number(agilityCtrl.input.value);
      updateView();
    });
    glideLvlCtrl.input.addEventListener('input', () => {
      this.rs2SimGlideLevel = Number(glideLvlCtrl.input.value);
      updateView();
    });
    djBtn.addEventListener('click', () => {
      this.rs2SimDoubleJump = !this.rs2SimDoubleJump;
      updateView();
    });
    glideBtn.addEventListener('click', () => {
      this.rs2SimGlide = !this.rs2SimGlide;
      updateView();
    });
    syncBtn.addEventListener('click', () => {
      const live = this.getLiveSave();
      if (live) {
        const lvls = extractCurrentUpgradeLevels(live);
        this.rs2SimAgility = lvls.Agility;
        this.rs2SimGlideLevel = lvls.Parachute;
      }
      updateView();
    });
    resetBtn.addEventListener('click', () => {
      this.rs2SimTempo = 1.0;
      this.rs2SimFps = 30;
      this.rs2SimAgility = 0;
      this.rs2SimGlideLevel = 0;
      this.rs2SimDoubleJump = true;
      this.rs2SimGlide = true;
      updateView();
    });

    const liveSave = this.getLiveSave();
    syncBtn.disabled = liveSave === null;

    section.append(header, controlsGrid, togglesRow, svgHost, kpiGrid);
    updateView();
    return section;
  }

  private buildRs1PhysicsSimulator(): HTMLElement {
    const section = createEl('section', 'physics-sim-card physics-sim-card--rs1');
    section.dataset.testid = 'physics-sim';
    section.setAttribute('aria-label', 'Rogue Soul 1 Zone-Dive Speed Curve Simulator');

    const header = createEl('div', 'physics-sim-header');
    const titleWrap = createEl('div', 'physics-sim-title-block');
    const heading = createEl('h3', 'section-heading physics-sim-heading', 'RS1 Zone-Dive & Scroll Speed Simulator');
    const subtitle = createEl(
      'span',
      'physics-sim-sub',
      'Exact AS3 speed ramp & zone-dive progression (ScrollingManager.as)',
    );
    titleWrap.append(heading, subtitle);

    const resetBtn = createEl('button', 'btn btn-sm btn-ghost', 'Reset');
    resetBtn.type = 'button';
    resetBtn.dataset.testid = 'physics-sim-reset';
    header.append(titleWrap, resetBtn);

    const controlsGrid = createEl('div', 'physics-sim-controls physics-sim-controls--3col');

    const makeRangeControl = (
      label: string,
      testId: string,
      min: number,
      max: number,
      step: number,
      value: number,
      formatVal: (v: number) => string,
    ): {
      wrap: HTMLLabelElement;
      input: HTMLInputElement;
      readout: HTMLSpanElement;
    } => {
      const wrap = createEl('label', 'physics-sim-control');
      const top = createEl('span', 'physics-sim-control-top');
      top.append(createEl('span', 'physics-sim-control-label', label));
      const readout = createEl('span', 'physics-sim-control-val', formatVal(value));
      top.append(readout);

      const input = createEl('input', 'jukebox-scrubber physics-sim-range');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.dataset.testid = testId;

      wrap.append(top, input);
      return { wrap, input, readout };
    };

    const tempoCtrl = makeRangeControl(
      'Scroll Tempo',
      'physics-sim-rs1-tempo',
      0.3,
      1.5,
      0.05,
      this.rs1SimTempo,
      (v) => `${v.toFixed(2).replace(/0$/, '')}×`,
    );
    const fpsCtrl = makeRangeControl(
      'Tick Rate',
      'physics-sim-rs1-fps',
      8,
      60,
      2,
      this.rs1SimFps,
      (v) => `${Math.round(v)} FPS`,
    );
    const zonesCtrl = makeRangeControl(
      'Zones',
      'physics-sim-rs1-zones',
      4,
      15,
      1,
      this.rs1SimZones,
      (v) => `Z1–Z${Math.round(v)}`,
    );

    controlsGrid.append(tempoCtrl.wrap, fpsCtrl.wrap, zonesCtrl.wrap);

    const svgHost = createEl('div', 'physics-sim-svg-wrap');
    const svgEl = createSvgEl('svg', {
      class: 'physics-sim-svg',
      role: 'img',
      'aria-label': 'Simulated Rogue Soul 1 zone-dive and scroll speed progression curve',
    });
    svgEl.dataset.testid = 'physics-sim-svg';
    svgHost.append(svgEl);

    const kpiGrid = createEl('div', 'physics-sim-kpis');
    kpiGrid.dataset.testid = 'physics-sim-kpis';

    const makeKpi = (label: string, testId: string): { card: HTMLDivElement; val: HTMLSpanElement; sub: HTMLSpanElement } => {
      const card = createEl('div', 'physics-sim-kpi');
      const lbl = createEl('span', 'physics-sim-kpi-label', label);
      const val = createEl('span', 'physics-sim-kpi-val', '--');
      val.dataset.testid = testId;
      const sub = createEl('span', 'physics-sim-kpi-sub', '');
      card.append(lbl, val, sub);
      return { card, val, sub };
    };

    const capKpi = makeKpi('Max Speed Cap', 'physics-kpi-cap');
    const distKpi = makeKpi('Total Dive Dist', 'physics-kpi-dist');
    const timeKpi = makeKpi('Est. Run Time', 'physics-kpi-time');
    const comboKpi = makeKpi('Combo Window', 'physics-kpi-combo');
    kpiGrid.append(capKpi.card, distKpi.card, timeKpi.card, comboKpi.card);

    const updateView = (): void => {
      const res = simulateRs1Progression({
        zones: this.rs1SimZones,
        scrollTempo: this.rs1SimTempo,
        fps: this.rs1SimFps,
      });

      tempoCtrl.input.value = String(res.params.scrollTempo);
      tempoCtrl.readout.textContent = `${res.params.scrollTempo.toFixed(2).replace(/0$/, '')}×`;
      fpsCtrl.input.value = String(res.params.fps);
      fpsCtrl.readout.textContent = `${res.params.fps} FPS`;
      zonesCtrl.input.value = String(res.params.zones);
      zonesCtrl.readout.textContent = `Z1–Z${res.params.zones}`;

      svgEl.setAttribute('viewBox', res.svgViewBox);
      svgEl.replaceChildren();

      const [, , vbW, vbH] = res.svgViewBox.split(' ').map(Number);
      const width = Number.isFinite(vbW) ? vbW : 360;
      const height = Number.isFinite(vbH) ? vbH : 150;
      const groundY = height - 16;

      svgEl.append(
        createSvgEl('line', {
          x1: 12,
          y1: Math.round(groundY * 0.5),
          x2: width - 12,
          y2: Math.round(groundY * 0.5),
          class: 'physics-sim-grid',
        }),
        createSvgEl('line', {
          x1: 12,
          y1: groundY,
          x2: width - 12,
          y2: groundY,
          class: 'physics-sim-ground',
        }),
      );

      if (res.svgDivePolylinePoints.length > 0) {
        svgEl.append(
          createSvgEl('polyline', {
            points: res.svgDivePolylinePoints,
            class: 'physics-sim-curve is-rs1-dive',
          }),
        );
      }

      if (res.svgSpeedPolylinePoints.length > 0) {
        svgEl.append(
          createSvgEl('polyline', {
            points: res.svgSpeedPolylinePoints,
            class: 'physics-sim-curve is-rs1-speed',
          }),
        );
      }

      svgEl.append(
        createSvgEl(
          'text',
          { x: 14, y: 13, class: 'physics-sim-label is-apex' },
          '— Speed Cap',
        ),
        createSvgEl(
          'text',
          { x: 96, y: 13, class: 'physics-sim-label is-rs1-dive' },
          '— Dive Distance',
        ),
        createSvgEl(
          'text',
          { x: 14, y: height - 3, class: 'physics-sim-axis' },
          `Z1 (${res.startScrollPxPerFrame.toFixed(1)} px/f)`,
        ),
        createSvgEl(
          'text',
          { x: width - 14, y: height - 3, 'text-anchor': 'end', class: 'physics-sim-axis' },
          `Z${res.params.zones} · ${formatNumber(res.totalDistanceMeters)}m`,
        ),
      );

      capKpi.val.textContent = `${res.capScrollPxPerFrame.toFixed(1)} px/f`;
      capKpi.sub.textContent = `${Math.round(res.capScrollPxPerSec)} px/s`;
      distKpi.val.textContent = `${formatNumber(res.totalDistanceMeters)} m`;
      distKpi.sub.textContent = `Across ${res.params.zones} zones`;
      timeKpi.val.textContent = `${res.totalEstimatedTimeSec.toFixed(1)} s`;
      timeKpi.sub.textContent = `Start ${res.startScrollPxPerFrame.toFixed(1)} px/f`;
      comboKpi.val.textContent = `${res.comboWindowMs} ms`;
      comboKpi.sub.textContent = `${res.comboWindowFrames} frames @ ${res.params.fps} FPS`;
    };

    tempoCtrl.input.addEventListener('input', () => {
      this.rs1SimTempo = Number(tempoCtrl.input.value);
      updateView();
    });
    fpsCtrl.input.addEventListener('input', () => {
      this.rs1SimFps = Number(fpsCtrl.input.value);
      updateView();
    });
    zonesCtrl.input.addEventListener('input', () => {
      this.rs1SimZones = Number(zonesCtrl.input.value);
      updateView();
    });
    resetBtn.addEventListener('click', () => {
      this.rs1SimTempo = 1.0;
      this.rs1SimFps = 30;
      this.rs1SimZones = 10;
      updateView();
    });

    section.append(header, controlsGrid, svgHost, kpiGrid);
    updateView();
    return section;
  }

  private renderRs1PhysicsTab(container: DocumentFragment): void {
    const p = RS1_CODEX.physics;
    const stage = RS1_CODEX.meta.stage;

    const meta = createEl('div', 'codex-section-meta');
    meta.append(
      createEl('span', undefined, 'AS3 Physics Sim, Medal Thresholds & Zone Dive Curve'),
      createBadge(`${stage.width}×${stage.height} @ ${stage.fps} FPS`, 'default'),
    );
    container.append(meta);

    container.append(this.buildRs1PhysicsSimulator());

    container.append(createEl('h3', 'section-heading', 'RS1 Physics & Scroll Constants'));
    const physCard = createEl('div', 'codex-card');
    physCard.style.marginBottom = '12px';
    physCard.append(
      createTable(
        ['Constant', 'Exact Value'],
        [
          ['Stage & Tick Rate', `${stage.width}×${stage.height} @ ${stage.fps} FPS`],
          ['Gravity / Ground Y', `${p.gravity} px/f² · y=${p.groundY}`],
          ['Max Speed X / Y', `${p.maxSpeedX} / ${p.maxSpeedY} px/f`],
          ['Scroll Start / Max', `${p.speedStart} -> ${p.maxSpeed} px/f (+${p.maxSpeedPitch}/zone)`],
          ['Combo Formula & Window', `${p.baseKillScore} + ${p.comboStepBonus}/kill · ${p.comboWindowFrames}f`],
          ['Death Bounds', `x < ${p.xDeath} · y > ${p.yDeath}`],
          ['Completion Max', `${RS1_CODEX.meta.completionPointsMax} pts (${RS1_CODEX.meta.awardsTotal} Awards + ${RS1_CODEX.meta.medalsMax} Medals)`],
        ],
      ),
    );
    container.append(physCard);

    container.append(createEl('h3', 'section-heading', 'Run Medal Thresholds (Awards.as)'));
    const medalCard = createEl('div', 'codex-card');
    medalCard.style.marginBottom = '12px';
    medalCard.append(
      createTable(
        ['Tier', 'Distance Medal', 'Reward (Score) Medal'],
        TROPHY_TIERS.map((tier, idx) => [
          tier,
          `${formatNumber(RS1_CODEX.medals.distance[idx] ?? 0)} m`,
          formatNumber(RS1_CODEX.medals.reward[idx] ?? 0),
        ]),
      ),
    );
    container.append(medalCard);

    container.append(createEl('h3', 'section-heading', 'Zone Dive Distance Curve (SequenceManager.as)'));
    const diveCard = createEl('div', 'codex-card');
    const diveRows: Array<readonly string[]> = [];
    for (let z = 1; z <= 10; z += 1) {
      const total = getRs1ZoneDiveDistance(z);
      const prev = z === 1 ? 0 : getRs1ZoneDiveDistance(z - 1);
      diveRows.push([`Zone ${z}`, `+${formatNumber(total - prev)} m`, `${formatNumber(total)} m`]);
    }
    diveCard.append(createTable(['Zone', 'Interval', 'Cumulative Dive'], diveRows));
    container.append(diveCard);
  }
}
