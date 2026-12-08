/**
 * Collapsible right-side Codex drawer UI component for Rogue Soul 2.
 * Pure presentation layer over reverse-engineered CODEX data and live save summaries.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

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
import type { RogueSoul2SaveSummary } from '../core/saveInspector';
import { JukeboxPanel } from './jukeboxPanel';

export interface CodexDrawerDeps {
  onClose: () => void;
  onAudioPlaybackChange?: (playing: boolean) => void;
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
  | 'compare'
  | 'ost';

interface TabDefinition {
  readonly id: CodexTabId;
  readonly label: string;
}

type PillVariant = 'default' | 'gold' | 'crimson' | 'emerald' | 'slate';
type BadgeState = 'default' | 'done' | 'unlocked' | 'partial' | 'locked';

const TABS: readonly TabDefinition[] = [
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
  ].join('|');
}

export class CodexDrawer {
  private readonly deps: CodexDrawerDeps;
  private readonly root: HTMLElement;
  private readonly syncBadgeEl: HTMLSpanElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly searchInput: HTMLInputElement;
  private readonly searchClearBtn: HTMLButtonElement;
  private readonly tabsBarEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly jukeboxPanel: JukeboxPanel;
  private readonly tabButtons = new Map<CodexTabId, HTMLButtonElement>();
  private readonly tabClickHandlers = new Map<CodexTabId, () => void>();

  private open = false;
  private activeTab: CodexTabId = 'zones';
  private searchQuery = '';
  private readonly selectedSearchCategories = new Set<CodexSearchCategory>();
  private summary: RogueSoul2SaveSummary | null = null;
  private lastSummarySignature = 'none';
  private dirty = false;

  private readonly onCloseClick: () => void;
  private readonly onSearchInput: () => void;
  private readonly onSearchKeyDown: (event: KeyboardEvent) => void;
  private readonly onSearchClearClick: () => void;
  private readonly onTabsKeyDown: (event: KeyboardEvent) => void;

  constructor(deps: CodexDrawerDeps) {
    this.deps = deps;
    this.jukeboxPanel = new JukeboxPanel({
      onPlaybackChange: deps.onAudioPlaybackChange,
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

    for (const tab of TABS) {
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

    // Body
    this.bodyEl = createEl('div', 'codex-body');
    this.bodyEl.id = 'codex-tabpanel';
    this.bodyEl.dataset.testid = 'codex-body';
    this.bodyEl.setAttribute('role', 'tabpanel');
    this.bodyEl.setAttribute('aria-labelledby', `codex-tab-${this.activeTab}`);

    this.root.append(header, searchWrap, this.tabsBarEl, this.bodyEl);

    // Event listeners
    this.onCloseClick = (): void => {
      this.deps.onClose();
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
      const currentIndex = TABS.findIndex((t) => t.id === this.activeTab);
      let nextIndex = currentIndex >= 0 ? currentIndex : 0;
      if (event.key === 'ArrowRight') {
        nextIndex = (nextIndex + 1) % TABS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (nextIndex - 1 + TABS.length) % TABS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = TABS.length - 1;
      }
      const nextTab = TABS[nextIndex];
      if (nextTab) {
        this.selectTab(nextTab.id);
        this.tabButtons.get(nextTab.id)?.focus();
      }
    };

    this.closeBtn.addEventListener('click', this.onCloseClick);
    this.searchInput.addEventListener('input', this.onSearchInput);
    this.searchInput.addEventListener('keydown', this.onSearchKeyDown);
    this.searchClearBtn.addEventListener('click', this.onSearchClearClick);
    this.tabsBarEl.addEventListener('keydown', this.onTabsKeyDown);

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

  updateSaveSummary(summary: RogueSoul2SaveSummary | null): void {
    this.summary = summary;
    const nextSignature = computeSummarySignature(summary);
    if (nextSignature === this.lastSummarySignature) {
      return;
    }
    this.lastSummarySignature = nextSignature;
    this.updateHeaderSyncBadge();

    if (!this.open) {
      this.dirty = true;
      return;
    }

    this.dirty = false;
    const prevScrollTop = this.bodyEl.scrollTop;
    this.renderBody();
    this.bodyEl.scrollTop = prevScrollTop;
  }

  destroy(): void {
    this.closeBtn.removeEventListener('click', this.onCloseClick);
    this.searchInput.removeEventListener('input', this.onSearchInput);
    this.searchInput.removeEventListener('keydown', this.onSearchKeyDown);
    this.searchClearBtn.removeEventListener('click', this.onSearchClearClick);
    this.tabsBarEl.removeEventListener('keydown', this.onTabsKeyDown);

    for (const [tabId, btn] of this.tabButtons.entries()) {
      const handler = this.tabClickHandlers.get(tabId);
      if (handler !== undefined) {
        btn.removeEventListener('click', handler);
      }
    }
    this.tabButtons.clear();
    this.tabClickHandlers.clear();
    this.jukeboxPanel.destroy();
    this.root.remove();
  }

  private getLiveSave(): RogueSoul2SaveSummary | null {
    return this.summary !== null && this.summary.hasSaveData ? this.summary : null;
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
      this.renderSearchResults(fragment, trimmed);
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
    return TABS.find((t) => t.id === tabId)?.label ?? tabId;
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

    if (live !== null) {
      const syncCard = createEl('div', 'codex-card');
      const pills = createEl('div', 'codex-meta');
      pills.style.marginTop = '0';
      pills.append(
        createPill(`Cleared: ${live.zonesCompleted}/10`, live.zonesCompleted >= 10 ? 'emerald' : 'gold'),
        createPill(`Perfect: ${live.zonesPerfect}/10`, live.zonesPerfect >= 10 ? 'emerald' : 'slate'),
        createPill(`Missions: ${live.missionsCompleted}/30`, live.missionsCompleted >= 30 ? 'emerald' : 'slate'),
        createPill(`Prisoners: ${live.prisonersFreed}/30`, live.prisonersFreed >= 30 ? 'emerald' : 'slate'),
      );
      syncCard.append(pills);
      const wrap = createEl('div', 'codex-list');
      wrap.style.marginBottom = '10px';
      wrap.append(syncCard);
      container.append(wrap);
    }

    const list = createEl('div', 'codex-list');
    for (const zone of CODEX.zones) {
      list.append(this.createZoneCard(zone, live));
    }
    container.append(list);
  }

  private createZoneCard(zone: ZoneEntry, live: RogueSoul2SaveSummary | null): HTMLElement {
    const card = createEl('article', 'codex-card');
    card.dataset.testid = `codex-zone-${zone.id}`;

    let statusBadge: HTMLElement;
    if (live !== null) {
      if (zone.id === 0) {
        statusBadge = createBadge('Tutorial', 'unlocked');
      } else if (zone.id <= live.zonesCompleted) {
        statusBadge = createBadge('Cleared', 'done');
      } else if (zone.id === live.zonesCompleted + 1) {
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
        const line = createEl('div', undefined, `${mission.index + 1}. ${mission.instruction}`);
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

    const list = createEl('div', 'codex-list');
    for (const upgrade of CODEX.upgrades) {
      const currentLevel = live !== null ? (levelMap.get(upgrade.id) ?? 0) : null;
      list.append(this.createUpgradeCard(upgrade, currentLevel));
    }
    container.append(list);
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
      createEl('span', undefined, `Engine Constants · Power-Ups · ${CODEX.quirks.length} Quirks`),
      createBadge(`${stage.width}×${stage.height} @ ${stage.fps} FPS`, 'default'),
    );
    container.append(meta);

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
}
