/**
 * Self-contained HTML5 Audio OST Jukebox UI component for Rogue Soul 1 & 2.
 *
 * Presents extracted SWF soundtrack MP3 tracks from src/data/ost.json,
 * including cut tracks and optional per-game filtering (RS1 / RS2), with
 * transport controls, interactive scrubbing, loop toggling, and playback-state
 * callbacks so the host shell can coordinate game audio muting.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import ostJson from '../data/ost.json';
import type { OstPlaybackSnapshot } from './appShell';
import { AudioVisualizer } from './audioVisualizer';

export type { OstPlaybackSnapshot };

export const OST_FAVORITES_STORAGE_KEY = 'rs2_web_ost_favorites_v1';

export type OstTrackGame = 'rs1' | 'rs2';
export type OstGameFilter = 'all' | 'favorites' | 'rs2' | 'rs1';
export type OstRepeatMode = 'off' | 'all' | 'one';

export interface OstTrack {
  id: string;
  game?: OstTrackGame;
  characterId: number;
  title: string;
  context: string;
  file: string;
  durationSec: number;
  bytes: number;
  loop: boolean;
  unusedInGame: boolean;
}

export interface JukeboxPanelDeps {
  onPlaybackChange?: (playing: boolean) => void;
  onTrackStateChange?: (snapshot: OstPlaybackSnapshot) => void;
}

interface OstCatalogJson {
  tracks: OstTrack[];
}

interface SvgShapeSpec {
  readonly tag: 'path' | 'polygon' | 'rect' | 'line' | 'polyline';
  readonly attrs: Readonly<Record<string, string>>;
}

interface TrackRowRefs {
  readonly track: OstTrack;
  readonly game: OstTrackGame;
  readonly wrapper: HTMLDivElement;
  readonly button: HTMLButtonElement;
  readonly favButton: HTMLButtonElement;
  readonly indexEl: HTMLSpanElement;
  readonly onClick: () => void;
  readonly onFavClick: (event: MouseEvent) => void;
}

interface FilterButtonEntry {
  readonly filter: OstGameFilter;
  readonly button: HTMLButtonElement;
  readonly onClick: () => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ readonly id: OstGameFilter; readonly label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: '★ Favorites' },
  { id: 'rs2', label: 'Rogue Soul 2' },
  { id: 'rs1', label: 'Rogue Soul 1' },
];

function getTrackGame(track: OstTrack): OstTrackGame {
  return track.game === 'rs1' ? 'rs1' : 'rs2';
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SCRUBBER_STEPS = 1000;
const OST_TRACKS: readonly OstTrack[] = (ostJson as OstCatalogJson).tracks;

const PLAY_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '7 4 20 12 7 20 7 4' } },
];

const PAUSE_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'rect', attrs: { x: '6', y: '4', width: '4', height: '16', rx: '1' } },
  { tag: 'rect', attrs: { x: '14', y: '4', width: '4', height: '16', rx: '1' } },
];

const PREV_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '19 20 9 12 19 4 19 20' } },
  { tag: 'line', attrs: { x1: '5', y1: '19', x2: '5', y2: '5' } },
];

const NEXT_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '5 4 15 12 5 20 5 4' } },
  { tag: 'line', attrs: { x1: '19', y1: '5', x2: '19', y2: '19' } },
];

const STOP_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'rect', attrs: { x: '6', y: '6', width: '12', height: '12', rx: '1.5' } },
];

const LOOP_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'polyline', attrs: { points: '17 1 21 5 17 9' } },
  { tag: 'path', attrs: { d: 'M3 11V9a4 4 0 0 1 4-4h14' } },
  { tag: 'polyline', attrs: { points: '7 23 3 19 7 15' } },
  { tag: 'path', attrs: { d: 'M21 13v2a4 4 0 0 1-4 4H3' } },
];

const SHUFFLE_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'polyline', attrs: { points: '16 3 21 3 21 8' } },
  { tag: 'line', attrs: { x1: '4', y1: '20', x2: '21', y2: '3' } },
  { tag: 'polyline', attrs: { points: '21 16 21 21 16 21' } },
  { tag: 'line', attrs: { x1: '15', y1: '15', x2: '21', y2: '21' } },
  { tag: 'line', attrs: { x1: '4', y1: '4', x2: '9', y2: '9' } },
];

const VOLUME_SHAPES: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' } },
  { tag: 'path', attrs: { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' } },
];

const STAR_SHAPES: readonly SvgShapeSpec[] = [
  {
    tag: 'polygon',
    attrs: {
      points:
        '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2',
    },
  },
];

const DEFAULT_OST_VOLUME = 0.85;

function loadOstFavorites(validIds: ReadonlySet<string>): Set<string> {
  const favorites = new Set<string>();
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return favorites;
    }
    const raw = window.localStorage.getItem(OST_FAVORITES_STORAGE_KEY);
    if (!raw) {
      return favorites;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return favorites;
    }
    for (const item of parsed) {
      if (typeof item === 'string' && validIds.has(item)) {
        favorites.add(item);
      }
    }
  } catch {
    // Ignore storage read failures in private/restricted browser modes.
  }
  return favorites;
}

function persistOstFavorites(favorites: ReadonlySet<string>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(OST_FAVORITES_STORAGE_KEY, JSON.stringify([...favorites]));
  } catch {
    // Ignore storage quota or private browsing write failures.
  }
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

function createSvgIcon(
  shapes: readonly SvgShapeSpec[],
  mode: 'stroke' | 'fill' = 'stroke',
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');

  if (mode === 'fill') {
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('stroke', 'none');
  } else {
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
  }

  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    for (const [attr, value] of Object.entries(shape.attrs)) {
      el.setAttribute(attr, value);
    }
    svg.append(el);
  }
  return svg;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  return formatTime(Math.round(seconds));
}

function formatTrackNumber(index: number): string {
  return String(index + 1).padStart(2, '0');
}

export class JukeboxPanel {
  private readonly deps: JukeboxPanelDeps;
  private readonly tracks: readonly OstTrack[];
  private readonly audio: HTMLAudioElement;
  private readonly visualizer: AudioVisualizer;
  private readonly root: HTMLDivElement;

  private readonly statusBadgeEl: HTMLSpanElement;
  private readonly nowTitleEl: HTMLHeadingElement;
  private readonly nowContextEl: HTMLDivElement;
  private readonly nowGameBadgeEl: HTMLSpanElement;
  private readonly nowCutBadgeEl: HTMLSpanElement;
  private readonly nowCounterEl: HTMLSpanElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly stopBtn: HTMLButtonElement;
  private readonly shuffleBtn: HTMLButtonElement;
  private readonly repeatBtn: HTMLButtonElement;
  private readonly repeatLabelEl: HTMLSpanElement;
  private readonly scrubberEl: HTMLInputElement;
  private readonly timeEl: HTMLSpanElement;
  private readonly ostVolumeSlider: HTMLInputElement;
  private readonly ostVolumeReadout: HTMLSpanElement;
  private readonly emptyFavoritesEl: HTMLDivElement;
  private readonly trackRows: TrackRowRefs[] = [];
  private readonly filterButtons: FilterButtonEntry[] = [];
  private readonly favorites: Set<string>;

  private activeFilter: OstGameFilter = 'all';
  private currentIndex = 0;
  private loadedTrackId: string | null = null;
  private sessionActive = false;
  private playing = false;
  private lastEmittedSignature = '';
  private repeatMode: OstRepeatMode = 'all';
  private shuffleEnabled = false;
  private readonly shuffleHistory: number[] = [];
  private isScrubbing = false;
  private switchingTrack = false;
  private pendingSeekSec: number | null = null;
  private playRequestToken = 0;
  private destroyed = false;

  private readonly onPrevClick: () => void;
  private readonly onPlayClick: () => void;
  private readonly onNextClick: () => void;
  private readonly onStopClick: () => void;
  private readonly onShuffleClick: () => void;
  private readonly onRepeatClick: () => void;
  private readonly onOstVolumeInput: () => void;
  private readonly onScrubberStart: () => void;
  private readonly onScrubberInput: () => void;
  private readonly onScrubberEnd: () => void;
  private readonly onAudioPlay: () => void;
  private readonly onAudioPause: () => void;
  private readonly onAudioEnded: () => void;
  private readonly onAudioError: () => void;
  private readonly onAudioTimeUpdate: () => void;
  private readonly onAudioLoadedMetadata: () => void;

  public constructor(deps: JukeboxPanelDeps = {}) {
    this.deps = deps;
    this.tracks = OST_TRACKS;
    const validIds = new Set(this.tracks.map((track) => track.id));
    this.favorites = loadOstFavorites(validIds);

    this.audio = document.createElement('audio');
    this.audio.preload = 'metadata';
    this.audio.loop = false;
    this.audio.volume = DEFAULT_OST_VOLUME;
    this.visualizer = new AudioVisualizer(this.audio);

    this.root = createEl('div', 'jukebox-panel');
    this.root.dataset.testid = 'jukebox-panel';

    // Summary header
    const totalCount = this.tracks.length;
    const cutCount = this.tracks.filter((track) => track.unusedInGame).length;
    const hasRs1Tracks = this.tracks.some((track) => getTrackGame(track) === 'rs1');
    const hasRs2Tracks = this.tracks.some((track) => getTrackGame(track) === 'rs2');
    const hasBothGames = hasRs1Tracks && hasRs2Tracks;
    const cutLabel = cutCount === 1 ? '1 Unused Cut Track' : `${cutCount} Unused Cut Tracks`;
    const formatNote = hasBothGames ? 'RS1 & RS2' : '44.1 kHz Mono';
    const summaryText =
      cutCount > 0
        ? `${totalCount} Extracted MP3 Tracks · ${formatNote} · Includes ${cutLabel}`
        : `${totalCount} Extracted MP3 Tracks · ${formatNote}`;

    const metaBar = createEl('div', 'codex-section-meta');
    metaBar.append(createEl('span', undefined, summaryText));
    this.statusBadgeEl = createEl('span', 'progress-badge', 'Ready');
    metaBar.append(this.statusBadgeEl);
    this.root.append(metaBar);

    // Now Playing card
    const nowPlayingCard = createEl('section', 'jukebox-now-playing');
    nowPlayingCard.dataset.testid = 'jukebox-now-playing';
    nowPlayingCard.setAttribute('aria-label', 'OST Now Playing');

    const nowHeader = createEl('div', 'codex-card-header');
    nowHeader.style.marginBottom = '0';

    const titleWrap = createEl('div');
    titleWrap.style.minWidth = '0';
    this.nowTitleEl = createEl('h4', 'codex-card-title');
    this.nowTitleEl.dataset.testid = 'jukebox-now-title';
    this.nowContextEl = createEl('div', 'codex-card-subtitle');
    this.nowContextEl.dataset.testid = 'jukebox-now-context';
    titleWrap.append(this.nowTitleEl, this.nowContextEl);

    const badgeWrap = createEl('div');
    badgeWrap.style.display = 'flex';
    badgeWrap.style.alignItems = 'center';
    badgeWrap.style.gap = '6px';
    badgeWrap.style.flexShrink = '0';

    this.nowGameBadgeEl = createEl('span', 'stat-pill stat-pill--gold', 'RS2');
    this.nowGameBadgeEl.dataset.testid = 'jukebox-now-game';
    this.nowGameBadgeEl.hidden = this.tracks.length === 0;

    this.nowCutBadgeEl = createEl('span', 'jukebox-badge-cut', 'Cut / Unused');
    this.nowCutBadgeEl.dataset.testid = 'jukebox-now-cut-badge';
    this.nowCutBadgeEl.title = 'Cut / Unused — extracted from SWF DefineSound, never triggered in-game';
    this.nowCutBadgeEl.hidden = true;

    this.nowCounterEl = createEl('span', 'stat-pill stat-pill--gold');
    badgeWrap.append(this.nowGameBadgeEl, this.nowCutBadgeEl, this.nowCounterEl);

    nowHeader.append(titleWrap, badgeWrap);
    nowPlayingCard.append(nowHeader, this.visualizer.getElement());

    // Transport buttons row
    const transportRow = createEl('div', 'jukebox-controls');

    this.prevBtn = createEl('button', 'icon-btn');
    this.prevBtn.type = 'button';
    this.prevBtn.dataset.testid = 'jukebox-prev';
    this.prevBtn.setAttribute('aria-label', 'Previous track');
    this.prevBtn.title = 'Previous track';
    this.prevBtn.append(createSvgIcon(PREV_SHAPES, 'stroke'));

    this.playBtn = createEl('button', 'jukebox-play-btn');
    this.playBtn.type = 'button';
    this.playBtn.dataset.testid = 'jukebox-play';
    this.playBtn.setAttribute('aria-label', 'Play track');
    this.playBtn.setAttribute('aria-pressed', 'false');
    this.playBtn.title = 'Play';
    this.playBtn.append(createSvgIcon(PLAY_SHAPES, 'fill'));

    this.nextBtn = createEl('button', 'icon-btn');
    this.nextBtn.type = 'button';
    this.nextBtn.dataset.testid = 'jukebox-next';
    this.nextBtn.setAttribute('aria-label', 'Next track');
    this.nextBtn.title = 'Next track';
    this.nextBtn.append(createSvgIcon(NEXT_SHAPES, 'stroke'));

    this.stopBtn = createEl('button', 'icon-btn');
    this.stopBtn.type = 'button';
    this.stopBtn.dataset.testid = 'jukebox-stop';
    this.stopBtn.setAttribute('aria-label', 'Stop playback');
    this.stopBtn.title = 'Stop';
    this.stopBtn.append(createSvgIcon(STOP_SHAPES, 'fill'));

    this.shuffleBtn = createEl('button', 'icon-btn');
    this.shuffleBtn.type = 'button';
    this.shuffleBtn.dataset.testid = 'jukebox-shuffle';
    this.shuffleBtn.setAttribute('aria-label', 'Toggle shuffle');
    this.shuffleBtn.setAttribute('aria-pressed', 'false');
    this.shuffleBtn.title = 'Shuffle off';
    this.shuffleBtn.style.marginLeft = 'auto';
    this.shuffleBtn.append(createSvgIcon(SHUFFLE_SHAPES, 'stroke'));

    this.repeatBtn = createEl('button', 'cmd-btn jukebox-repeat-btn');
    this.repeatBtn.type = 'button';
    this.repeatBtn.dataset.testid = 'jukebox-repeat';
    this.repeatBtn.setAttribute('aria-label', 'Cycle repeat mode');
    this.repeatLabelEl = createEl('span', undefined, 'All');
    this.repeatBtn.append(createSvgIcon(LOOP_SHAPES, 'stroke'), this.repeatLabelEl);

    if (this.tracks.length === 0) {
      this.prevBtn.disabled = true;
      this.playBtn.disabled = true;
      this.nextBtn.disabled = true;
      this.stopBtn.disabled = true;
      this.shuffleBtn.disabled = true;
      this.repeatBtn.disabled = true;
    }

    transportRow.append(
      this.prevBtn,
      this.playBtn,
      this.nextBtn,
      this.stopBtn,
      this.shuffleBtn,
      this.repeatBtn,
    );
    nowPlayingCard.append(transportRow);

    // Scrubber & time readout row
    const scrubberRow = createEl('div', 'jukebox-controls');

    this.scrubberEl = createEl('input', 'jukebox-scrubber');
    this.scrubberEl.type = 'range';
    this.scrubberEl.min = '0';
    this.scrubberEl.max = String(SCRUBBER_STEPS);
    this.scrubberEl.step = '1';
    this.scrubberEl.value = '0';
    this.scrubberEl.dataset.testid = 'jukebox-scrubber';
    this.scrubberEl.setAttribute('aria-label', 'Seek track position');
    this.scrubberEl.disabled = this.tracks.length === 0;

    this.timeEl = createEl('span', 'jukebox-time', '00:00 / 00:00');
    this.timeEl.dataset.testid = 'jukebox-time';

    scrubberRow.append(this.scrubberEl, this.timeEl);
    nowPlayingCard.append(scrubberRow);

    // Independent OST Volume row
    const volumeRow = createEl('div', 'jukebox-volume-row');
    const volIcon = createEl('span', 'jukebox-volume-icon');
    volIcon.setAttribute('aria-hidden', 'true');
    volIcon.appendChild(createSvgIcon(VOLUME_SHAPES, 'stroke'));

    const volLabel = createEl('span', 'jukebox-volume-label', 'OST Vol');

    this.ostVolumeSlider = createEl('input', 'jukebox-scrubber');
    this.ostVolumeSlider.type = 'range';
    this.ostVolumeSlider.min = '0';
    this.ostVolumeSlider.max = '100';
    this.ostVolumeSlider.step = '1';
    this.ostVolumeSlider.value = String(Math.round(DEFAULT_OST_VOLUME * 100));
    this.ostVolumeSlider.dataset.testid = 'jukebox-volume';
    this.ostVolumeSlider.setAttribute('aria-label', 'OST Jukebox volume');
    this.ostVolumeSlider.disabled = this.tracks.length === 0;

    this.ostVolumeReadout = createEl(
      'span',
      'jukebox-time',
      `${Math.round(DEFAULT_OST_VOLUME * 100)}%`,
    );
    this.ostVolumeReadout.dataset.testid = 'jukebox-volume-readout';

    volumeRow.append(volIcon, volLabel, this.ostVolumeSlider, this.ostVolumeReadout);
    nowPlayingCard.append(volumeRow);
    this.root.append(nowPlayingCard);

    // Filter pills (All, Favorites, and per-game RS2/RS1 when both are present)
    const filterOptions = hasBothGames
      ? FILTER_OPTIONS
      : FILTER_OPTIONS.filter((opt) => opt.id === 'all' || opt.id === 'favorites');

    const filterBar = createEl('div', 'jukebox-filter-bar');
    filterBar.dataset.testid = 'jukebox-filter-bar';
    filterBar.setAttribute('role', 'group');
    filterBar.setAttribute('aria-label', 'Filter soundtrack tracks');
    filterBar.style.display = 'flex';
    filterBar.style.flexWrap = 'wrap';
    filterBar.style.alignItems = 'center';
    filterBar.style.gap = '6px';

    for (const option of filterOptions) {
      const filterBtn = createEl('button', 'codex-tab', option.label);
      filterBtn.type = 'button';
      filterBtn.dataset.testid =
        option.id === 'favorites' ? 'ost-filter-favorites' : `jukebox-filter-${option.id}`;
      const isActive = option.id === this.activeFilter;
      filterBtn.classList.toggle('is-active', isActive);
      filterBtn.setAttribute('aria-pressed', String(isActive));

      const onClick = (): void => {
        this.setGameFilter(option.id);
      };
      filterBtn.addEventListener('click', onClick);
      filterBar.append(filterBtn);
      this.filterButtons.push({
        filter: option.id,
        button: filterBtn,
        onClick,
      });
    }

    this.root.append(filterBar);

    this.emptyFavoritesEl = createEl(
      'div',
      'jukebox-empty-favorites',
      'No favorite tracks pinned yet — click the star icon on any track to save it here.',
    );
    this.emptyFavoritesEl.dataset.testid = 'jukebox-empty-favorites';
    this.emptyFavoritesEl.hidden = true;

    // Clickable playlist
    const trackListEl = createEl('div', 'jukebox-track-list');
    trackListEl.dataset.testid = 'jukebox-track-list';
    trackListEl.setAttribute('role', 'list');
    trackListEl.setAttribute('aria-label', 'Original Soundtrack Playlist');
    trackListEl.append(this.emptyFavoritesEl);

    this.tracks.forEach((track, index) => {
      const game = getTrackGame(track);
      const rowWrap = createEl('div', 'jukebox-track-row');
      rowWrap.setAttribute('role', 'listitem');

      const rowBtn = createEl('button', 'jukebox-track');
      rowBtn.type = 'button';
      rowBtn.dataset.testid = `jukebox-track-${track.id}`;
      rowBtn.dataset.game = game;
      rowBtn.title =
        `[${game.toUpperCase()}] ${track.title} — SWF DefineSound #${track.characterId} · ` +
        `${Math.round(track.bytes / 1024)} KB · ${track.loop ? 'Loop' : 'One-Shot'}`;

      const indexEl = createEl('span', 'jukebox-time', formatTrackNumber(index));
      indexEl.style.minWidth = '18px';

      const metaEl = createEl('span', 'jukebox-track-meta');

      const titleSpan = createEl('span', undefined, track.title);
      titleSpan.style.fontWeight = '600';
      titleSpan.style.fontSize = '12.5px';
      titleSpan.style.lineHeight = '1.25';
      titleSpan.style.overflow = 'hidden';
      titleSpan.style.textOverflow = 'ellipsis';
      titleSpan.style.whiteSpace = 'nowrap';

      const contextSpan = createEl('span', undefined, track.context);
      contextSpan.style.fontSize = '11px';
      contextSpan.style.color = 'var(--text-secondary)';
      contextSpan.style.lineHeight = '1.25';
      contextSpan.style.overflow = 'hidden';
      contextSpan.style.textOverflow = 'ellipsis';
      contextSpan.style.whiteSpace = 'nowrap';

      metaEl.append(titleSpan, contextSpan);
      rowBtn.append(indexEl, metaEl);

      const gamePill = createEl(
        'span',
        game === 'rs1' ? 'stat-pill stat-pill--crimson' : 'stat-pill stat-pill--gold',
        game === 'rs1' ? 'RS1' : 'RS2',
      );
      gamePill.style.fontSize = '10px';
      gamePill.style.padding = '1px 6px';
      gamePill.style.flexShrink = '0';
      rowBtn.append(gamePill);

      if (track.unusedInGame) {
        const cutBadge = createEl('span', 'jukebox-badge-cut', 'Cut / Unused');
        cutBadge.dataset.testid = 'ost-cut-badge';
        cutBadge.title = 'Cut / Unused — extracted from SWF DefineSound, never triggered in-game';
        rowBtn.append(cutBadge);
      }

      rowBtn.append(createEl('span', 'jukebox-time', formatDuration(track.durationSec)));

      const onClick = (): void => {
        this.handleTrackRowClick(index);
      };
      rowBtn.addEventListener('click', onClick);

      const isFav = this.favorites.has(track.id);
      const favBtn = createEl('button', 'jukebox-fav-btn');
      favBtn.type = 'button';
      favBtn.dataset.testid = `ost-fav-${track.id}`;
      favBtn.classList.toggle('is-favorited', isFav);
      favBtn.setAttribute('aria-pressed', String(isFav));
      favBtn.setAttribute(
        'aria-label',
        isFav ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`,
      );
      favBtn.title = isFav ? 'Remove from favorites' : 'Pin to favorites';
      favBtn.append(createSvgIcon(STAR_SHAPES, isFav ? 'fill' : 'stroke'));

      const onFavClick = (event: MouseEvent): void => {
        event.stopPropagation();
        this.toggleFavorite(track.id);
      };
      favBtn.addEventListener('click', onFavClick);

      rowWrap.append(rowBtn, favBtn);
      trackListEl.append(rowWrap);

      this.trackRows.push({
        track,
        game,
        wrapper: rowWrap,
        button: rowBtn,
        favButton: favBtn,
        indexEl,
        onClick,
        onFavClick,
      });
    });

    this.root.append(trackListEl);

    // Bind UI handlers
    this.onPrevClick = (): void => {
      this.stepFilteredTrack(-1);
    };
    this.onPlayClick = (): void => {
      if (this.playing) {
        this.pausePlayback();
      } else {
        this.startPlayback();
      }
    };
    this.onNextClick = (): void => {
      this.stepFilteredTrack(1);
    };
    this.onStopClick = (): void => {
      this.stop();
    };
    this.onShuffleClick = (): void => {
      this.shuffleEnabled = !this.shuffleEnabled;
      this.shuffleHistory.length = 0;
      this.updatePlaybackModeUi();
    };
    this.onRepeatClick = (): void => {
      const nextMode: OstRepeatMode =
        this.repeatMode === 'off' ? 'all' : this.repeatMode === 'all' ? 'one' : 'off';
      this.repeatMode = nextMode;
      this.audio.loop = nextMode === 'one';
      this.updatePlaybackModeUi();
    };
    this.onOstVolumeInput = (): void => {
      const pct = Math.max(0, Math.min(100, Math.round(Number(this.ostVolumeSlider.value))));
      this.audio.volume = pct / 100;
      this.ostVolumeReadout.textContent = `${pct}%`;
      this.ostVolumeSlider.setAttribute('aria-valuetext', `${pct}%`);
    };
    this.onScrubberStart = (): void => {
      this.isScrubbing = true;
    };
    this.onScrubberInput = (): void => {
      this.handleScrubberInput();
    };
    this.onScrubberEnd = (): void => {
      this.isScrubbing = false;
    };

    // Bind HTML5 Audio handlers
    this.onAudioPlay = (): void => {
      if (!this.destroyed && !this.audio.paused) {
        this.setPlayingState(true);
      }
    };
    this.onAudioPause = (): void => {
      if (!this.destroyed && !this.switchingTrack && this.audio.paused && !this.audio.ended) {
        this.setPlayingState(false);
      }
    };
    this.onAudioEnded = (): void => {
      if (this.destroyed) {
        return;
      }
      if (this.repeatMode === 'one') {
        this.selectTrack(this.currentIndex, true);
        return;
      }
      if (this.repeatMode === 'all') {
        this.stepFilteredTrack(1, true);
        return;
      }
      // Repeat: Off -> advance sequentially until end of filtered list, then stop
      if (!this.shuffleEnabled) {
        const visible = this.getFilteredIndices();
        const pos = visible.indexOf(this.currentIndex);
        if (pos >= 0 && pos + 1 < visible.length) {
          this.selectTrack(visible[pos + 1], true);
          return;
        }
      }
      this.setPlayingState(false);
      this.syncTimeFromAudio();
    };
    this.onAudioError = (): void => {
      if (!this.destroyed && this.audio.error !== null) {
        this.setPlayingState(false);
      }
    };
    this.onAudioTimeUpdate = (): void => {
      if (!this.destroyed && !this.isScrubbing) {
        this.syncTimeFromAudio();
      }
    };
    this.onAudioLoadedMetadata = (): void => {
      if (this.destroyed) {
        return;
      }
      if (this.pendingSeekSec !== null) {
        const duration = this.getEffectiveDuration();
        const clamped = Math.max(0, Math.min(this.pendingSeekSec, duration));
        this.pendingSeekSec = null;
        try {
          this.audio.currentTime = clamped;
        } catch {
          // Ignore seek failures on media elements that reject early seek.
        }
      }
      this.syncTimeFromAudio();
    };

    this.prevBtn.addEventListener('click', this.onPrevClick);
    this.playBtn.addEventListener('click', this.onPlayClick);
    this.nextBtn.addEventListener('click', this.onNextClick);
    this.stopBtn.addEventListener('click', this.onStopClick);
    this.shuffleBtn.addEventListener('click', this.onShuffleClick);
    this.repeatBtn.addEventListener('click', this.onRepeatClick);
    this.ostVolumeSlider.addEventListener('input', this.onOstVolumeInput);

    this.scrubberEl.addEventListener('pointerdown', this.onScrubberStart);
    this.scrubberEl.addEventListener('mousedown', this.onScrubberStart);
    this.scrubberEl.addEventListener('touchstart', this.onScrubberStart, { passive: true });
    this.scrubberEl.addEventListener('input', this.onScrubberInput);
    this.scrubberEl.addEventListener('change', this.onScrubberEnd);
    this.scrubberEl.addEventListener('pointerup', this.onScrubberEnd);
    this.scrubberEl.addEventListener('mouseup', this.onScrubberEnd);
    this.scrubberEl.addEventListener('touchend', this.onScrubberEnd);

    this.audio.addEventListener('play', this.onAudioPlay);
    this.audio.addEventListener('pause', this.onAudioPause);
    this.audio.addEventListener('ended', this.onAudioEnded);
    this.audio.addEventListener('error', this.onAudioError);
    this.audio.addEventListener('timeupdate', this.onAudioTimeUpdate);
    this.audio.addEventListener('loadedmetadata', this.onAudioLoadedMetadata);

    this.updateNowPlayingUi();
    this.updatePlaybackModeUi();
    this.syncPlaybackUi();
    this.updateTimeUi(0, this.getEffectiveDuration());
    this.registerMediaSessionHandlers();
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public togglePlayback(): void {
    if (this.destroyed) {
      return;
    }
    if (this.playing) {
      this.pausePlayback();
    } else {
      this.startPlayback();
    }
  }

  public nextTrack(): void {
    if (this.destroyed) {
      return;
    }
    this.stepFilteredTrack(1);
  }

  public prevTrack(): void {
    if (this.destroyed) {
      return;
    }
    this.stepFilteredTrack(-1);
  }

  public getPlaybackSnapshot(): OstPlaybackSnapshot {
    const track = this.getActiveTrack();
    return {
      active: this.sessionActive && track !== null,
      playing: this.playing && track !== null,
      trackId: track?.id ?? null,
      title: track?.title ?? '',
      game: track ? getTrackGame(track) : 'rs2',
      unusedInGame: track?.unusedInGame ?? false,
    };
  }

  public stop(): void {
    this.playRequestToken += 1;
    this.pendingSeekSec = null;
    this.isScrubbing = false;
    this.sessionActive = false;

    this.switchingTrack = true;
    try {
      this.audio.pause();
      if (this.loadedTrackId !== null) {
        try {
          this.audio.currentTime = 0;
        } catch {
          // Ignore currentTime reset errors before metadata loads.
        }
      }
    } finally {
      this.switchingTrack = false;
    }

    this.setPlayingState(false);
    this.updateTimeUi(0, this.getEffectiveDuration());
    this.emitTrackStateChange();
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stop();

    this.prevBtn.removeEventListener('click', this.onPrevClick);
    this.playBtn.removeEventListener('click', this.onPlayClick);
    this.nextBtn.removeEventListener('click', this.onNextClick);
    this.stopBtn.removeEventListener('click', this.onStopClick);
    this.shuffleBtn.removeEventListener('click', this.onShuffleClick);
    this.repeatBtn.removeEventListener('click', this.onRepeatClick);
    this.ostVolumeSlider.removeEventListener('input', this.onOstVolumeInput);

    this.scrubberEl.removeEventListener('pointerdown', this.onScrubberStart);
    this.scrubberEl.removeEventListener('mousedown', this.onScrubberStart);
    this.scrubberEl.removeEventListener('touchstart', this.onScrubberStart);
    this.scrubberEl.removeEventListener('input', this.onScrubberInput);
    this.scrubberEl.removeEventListener('change', this.onScrubberEnd);
    this.scrubberEl.removeEventListener('pointerup', this.onScrubberEnd);
    this.scrubberEl.removeEventListener('mouseup', this.onScrubberEnd);
    this.scrubberEl.removeEventListener('touchend', this.onScrubberEnd);

    for (const row of this.trackRows) {
      row.button.removeEventListener('click', row.onClick);
      row.favButton.removeEventListener('click', row.onFavClick);
    }
    this.trackRows.length = 0;

    for (const entry of this.filterButtons) {
      entry.button.removeEventListener('click', entry.onClick);
    }
    this.filterButtons.length = 0;

    this.audio.removeEventListener('play', this.onAudioPlay);
    this.audio.removeEventListener('pause', this.onAudioPause);
    this.audio.removeEventListener('ended', this.onAudioEnded);
    this.audio.removeEventListener('error', this.onAudioError);
    this.audio.removeEventListener('timeupdate', this.onAudioTimeUpdate);
    this.audio.removeEventListener('loadedmetadata', this.onAudioLoadedMetadata);

    try {
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // Ignore media teardown errors in headless or simulated DOM environments.
    }
    this.clearMediaSession();
    this.loadedTrackId = null;
    this.visualizer.destroy();
    this.root.remove();
  }

  private setGameFilter(filter: OstGameFilter): void {
    if (this.destroyed || this.activeFilter === filter) {
      return;
    }
    this.activeFilter = filter;
    for (const entry of this.filterButtons) {
      const isActive = entry.filter === filter;
      entry.button.classList.toggle('is-active', isActive);
      entry.button.setAttribute('aria-pressed', String(isActive));
    }
    this.syncPlaybackUi();
  }

  private matchesActiveFilter(track: OstTrack): boolean {
    if (this.activeFilter === 'all') {
      return true;
    }
    if (this.activeFilter === 'favorites') {
      return this.favorites.has(track.id);
    }
    return getTrackGame(track) === this.activeFilter;
  }

  private toggleFavorite(trackId: string): void {
    if (this.destroyed) {
      return;
    }
    if (this.favorites.has(trackId)) {
      this.favorites.delete(trackId);
    } else {
      this.favorites.add(trackId);
    }
    persistOstFavorites(this.favorites);
    this.syncPlaybackUi();
  }

  private emitTrackStateChange(): void {
    const snapshot = this.getPlaybackSnapshot();
    const signature = `${snapshot.active ? 1 : 0}|${snapshot.playing ? 1 : 0}|${snapshot.trackId ?? ''}|${snapshot.game}`;
    if (signature === this.lastEmittedSignature) {
      return;
    }
    this.lastEmittedSignature = signature;
    this.deps.onTrackStateChange?.(snapshot);
  }

  private getFilteredIndices(): number[] {
    const indices: number[] = [];
    for (let i = 0; i < this.tracks.length; i += 1) {
      if (this.matchesActiveFilter(this.tracks[i])) {
        indices.push(i);
      }
    }
    return indices;
  }

  private stepFilteredTrack(delta: -1 | 1, forceAutoplay?: boolean): void {
    const visible = this.getFilteredIndices();
    if (visible.length === 0) {
      return;
    }
    const shouldPlay = forceAutoplay ?? this.playing;

    if (this.shuffleEnabled && visible.length > 1) {
      if (delta < 0 && this.shuffleHistory.length > 0) {
        const previousIndex = this.shuffleHistory.pop();
        if (previousIndex !== undefined && visible.includes(previousIndex)) {
          this.selectTrack(previousIndex, shouldPlay);
          return;
        }
      }
      const candidates = visible.filter((idx) => idx !== this.currentIndex);
      if (candidates.length > 0) {
        if (delta > 0) {
          this.shuffleHistory.push(this.currentIndex);
          if (this.shuffleHistory.length > 24) {
            this.shuffleHistory.shift();
          }
        }
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        this.selectTrack(pick, shouldPlay);
        return;
      }
    }

    const pos = visible.indexOf(this.currentIndex);
    if (pos < 0) {
      const targetIndex = delta > 0 ? visible[0] : visible[visible.length - 1];
      this.selectTrack(targetIndex, shouldPlay);
      return;
    }
    const nextPos = (pos + delta + visible.length) % visible.length;
    this.selectTrack(visible[nextPos], shouldPlay);
  }

  private getActiveTrack(): OstTrack | null {
    return this.tracks[this.currentIndex] ?? null;
  }

  private getEffectiveDuration(): number {
    const mediaDuration = this.audio.duration;
    if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
      return mediaDuration;
    }
    return this.getActiveTrack()?.durationSec ?? 0;
  }

  private handleTrackRowClick(index: number): void {
    if (this.destroyed) {
      return;
    }
    if (index === this.currentIndex) {
      if (this.playing) {
        this.pausePlayback();
      } else {
        this.startPlayback();
      }
      return;
    }
    this.selectTrack(index, true);
  }

  private selectTrack(index: number, autoplay: boolean): void {
    if (this.destroyed || this.tracks.length === 0) {
      return;
    }
    const normalized = ((index % this.tracks.length) + this.tracks.length) % this.tracks.length;
    const track = this.tracks[normalized];
    if (!track) {
      return;
    }

    const wasPlaying = this.playing;
    this.currentIndex = normalized;
    this.pendingSeekSec = null;
    this.isScrubbing = false;

    this.switchingTrack = true;
    try {
      this.playRequestToken += 1;
      this.audio.pause();
      this.audio.src = track.file;
      this.audio.loop = this.repeatMode === 'one';
      this.loadedTrackId = track.id;
      try {
        this.audio.currentTime = 0;
      } catch {
        // Ignore currentTime reset errors before metadata loads.
      }
    } finally {
      this.switchingTrack = false;
    }

    this.updateNowPlayingUi();
    this.updatePlaybackModeUi();
    this.updateTimeUi(0, track.durationSec);

    if (autoplay) {
      this.startPlayback();
    } else if (wasPlaying) {
      this.setPlayingState(false);
    } else {
      this.syncPlaybackUi();
      this.emitTrackStateChange();
    }
  }

  private ensureTrackLoaded(track: OstTrack): void {
    if (this.loadedTrackId === track.id) {
      return;
    }
    this.switchingTrack = true;
    try {
      this.audio.src = track.file;
      this.audio.loop = this.repeatMode === 'one';
      this.loadedTrackId = track.id;
    } finally {
      this.switchingTrack = false;
    }
  }

  private startPlayback(): void {
    if (this.destroyed) {
      return;
    }
    const track = this.getActiveTrack();
    if (!track) {
      return;
    }

    this.ensureTrackLoaded(track);
    this.audio.loop = this.repeatMode === 'one';
    this.sessionActive = true;

    const requestToken = ++this.playRequestToken;
    this.setPlayingState(true);

    try {
      const playResult: unknown = this.audio.play();
      if (
        playResult !== null &&
        typeof playResult === 'object' &&
        'then' in playResult &&
        typeof (playResult as Promise<void>).then === 'function'
      ) {
        void (playResult as Promise<void>).catch(() => {
          if (!this.destroyed && requestToken === this.playRequestToken) {
            this.setPlayingState(false);
          }
        });
      }
    } catch {
      if (!this.destroyed && requestToken === this.playRequestToken) {
        this.setPlayingState(false);
      }
    }
  }

  private pausePlayback(): void {
    if (this.destroyed) {
      return;
    }
    this.playRequestToken += 1;
    this.audio.pause();
    this.setPlayingState(false);
  }

  private handleScrubberInput(): void {
    const track = this.getActiveTrack();
    if (!track) {
      return;
    }

    const duration = this.getEffectiveDuration();
    const ratio = Math.max(0, Math.min(1, Number(this.scrubberEl.value) / SCRUBBER_STEPS));
    const targetSec = ratio * duration;

    this.updateTimeUi(targetSec, duration, false);
    this.ensureTrackLoaded(track);

    if (this.audio.readyState >= 1 && Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      this.pendingSeekSec = null;
      try {
        this.audio.currentTime = Math.min(targetSec, this.audio.duration);
      } catch {
        // Ignore seek errors on unseekable media states.
      }
    } else {
      this.pendingSeekSec = targetSec;
    }
  }

  private setPlayingState(nextPlaying: boolean): void {
    const changed = this.playing !== nextPlaying;
    this.playing = nextPlaying;
    if (nextPlaying) {
      this.sessionActive = true;
    }
    this.visualizer.setActive(nextPlaying);
    this.syncPlaybackUi();
    this.syncMediaSessionMetadata();
    this.emitTrackStateChange();
    if (changed) {
      this.deps.onPlaybackChange?.(nextPlaying);
    }
  }

  private updateNowPlayingUi(): void {
    const track = this.getActiveTrack();
    if (!track) {
      this.nowTitleEl.textContent = 'No tracks available';
      this.nowContextEl.textContent = '';
      this.nowGameBadgeEl.hidden = true;
      this.nowCutBadgeEl.hidden = true;
      this.nowCounterEl.textContent = '0 / 0';
      return;
    }

    const game = getTrackGame(track);
    this.visualizer.setTheme(game);
    this.nowTitleEl.textContent = track.title;
    this.nowContextEl.textContent = track.context;
    this.nowGameBadgeEl.hidden = false;
    this.nowGameBadgeEl.textContent = game === 'rs1' ? 'RS1' : 'RS2';
    this.nowGameBadgeEl.className =
      game === 'rs1' ? 'stat-pill stat-pill--crimson' : 'stat-pill stat-pill--gold';
    this.nowCutBadgeEl.hidden = !track.unusedInGame;
    this.nowCounterEl.textContent = `${formatTrackNumber(this.currentIndex)} / ${this.tracks.length}`;
    this.syncMediaSessionMetadata();
  }

  private updatePlaybackModeUi(): void {
    this.shuffleBtn.classList.toggle('is-active', this.shuffleEnabled);
    this.shuffleBtn.setAttribute('aria-pressed', String(this.shuffleEnabled));
    this.shuffleBtn.title = this.shuffleEnabled ? 'Shuffle enabled' : 'Shuffle disabled';

    const repeatActive = this.repeatMode !== 'off';
    const repeatText =
      this.repeatMode === 'one' ? 'One' : this.repeatMode === 'all' ? 'All' : 'Off';
    this.repeatLabelEl.textContent = repeatText;
    this.repeatBtn.classList.toggle('is-active', repeatActive);
    this.repeatBtn.dataset.repeatMode = this.repeatMode;
    this.repeatBtn.setAttribute('aria-pressed', String(repeatActive));
    this.repeatBtn.title = `Repeat: ${repeatText} (click to cycle Off / All / One)`;
  }

  private registerMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
      return;
    }
    const ms = navigator.mediaSession;
    const bindAction = (action: MediaSessionAction, handler: MediaSessionActionHandler | null): void => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported MediaSession actions on specific browsers.
      }
    };
    bindAction('play', () => {
      this.startPlayback();
    });
    bindAction('pause', () => {
      this.pausePlayback();
    });
    bindAction('previoustrack', () => {
      this.stepFilteredTrack(-1);
    });
    bindAction('nexttrack', () => {
      this.stepFilteredTrack(1);
    });
    bindAction('stop', () => {
      this.stop();
    });
  }

  private syncMediaSessionMetadata(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
      return;
    }
    const ms = navigator.mediaSession;
    const track = this.getActiveTrack();
    if (track && typeof MediaMetadata === 'function') {
      const game = getTrackGame(track);
      try {
        let artworkSrc = './icon.svg';
        try {
          if (typeof window !== 'undefined' && window.location?.href) {
            artworkSrc = new URL('./icon.svg', window.location.href).href;
          }
        } catch {
          artworkSrc = './icon.svg';
        }
        ms.metadata = new MediaMetadata({
          title: track.title,
          artist: 'SoulGame Studio',
          album:
            game === 'rs1'
              ? 'Rogue Soul 1 Original Soundtrack'
              : 'Rogue Soul 2 Original Soundtrack',
          artwork: [{ src: artworkSrc, sizes: '512x512', type: 'image/svg+xml' }],
        });
      } catch {
        // Ignore MediaMetadata failures in restricted environments.
      }
    }
    try {
      ms.playbackState = this.playing ? 'playing' : this.loadedTrackId !== null ? 'paused' : 'none';
    } catch {
      // Ignore playbackState errors.
    }
  }

  private clearMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
      return;
    }
    const ms = navigator.mediaSession;
    const actions: readonly MediaSessionAction[] = [
      'play',
      'pause',
      'previoustrack',
      'nexttrack',
      'stop',
    ];
    for (const action of actions) {
      try {
        ms.setActionHandler(action, null);
      } catch {
        // Ignore unsupported actions during cleanup.
      }
    }
    try {
      ms.playbackState = 'none';
    } catch {
      // Ignore cleanup errors.
    }
  }

  private syncPlaybackUi(): void {
    this.playBtn.replaceChildren(
      createSvgIcon(this.playing ? PAUSE_SHAPES : PLAY_SHAPES, 'fill'),
    );
    this.playBtn.setAttribute('aria-label', this.playing ? 'Pause track' : 'Play track');
    this.playBtn.setAttribute('aria-pressed', this.playing ? 'true' : 'false');
    this.playBtn.title = this.playing ? 'Pause' : 'Play';
    this.playBtn.dataset.playing = this.playing ? 'true' : 'false';

    this.statusBadgeEl.textContent = this.playing ? 'Playing' : 'Ready';
    this.statusBadgeEl.className = this.playing ? 'progress-badge is-done' : 'progress-badge';

    for (const entry of this.filterButtons) {
      if (entry.filter === 'favorites') {
        entry.button.textContent =
          this.favorites.size > 0 ? `★ Favorites (${this.favorites.size})` : '★ Favorites';
      }
    }

    let visibleCounter = 0;
    this.trackRows.forEach((row, index) => {
      const matchesFilter = this.matchesActiveFilter(row.track);
      row.wrapper.hidden = !matchesFilter;
      const isSelected = index === this.currentIndex;
      const isRowPlaying = isSelected && this.playing;
      row.button.classList.toggle('is-playing', isRowPlaying);
      if (isSelected) {
        row.button.setAttribute('aria-current', 'true');
      } else {
        row.button.removeAttribute('aria-current');
      }

      const isFav = this.favorites.has(row.track.id);
      if (row.favButton.classList.contains('is-favorited') !== isFav) {
        row.favButton.classList.toggle('is-favorited', isFav);
        row.favButton.setAttribute('aria-pressed', String(isFav));
        row.favButton.setAttribute(
          'aria-label',
          isFav ? `Remove ${row.track.title} from favorites` : `Add ${row.track.title} to favorites`,
        );
        row.favButton.title = isFav ? 'Remove from favorites' : 'Pin to favorites';
        row.favButton.replaceChildren(createSvgIcon(STAR_SHAPES, isFav ? 'fill' : 'stroke'));
      }

      if (matchesFilter) {
        row.indexEl.textContent = isRowPlaying ? '▶' : formatTrackNumber(visibleCounter);
        visibleCounter += 1;
      }
    });

    this.emptyFavoritesEl.hidden = !(this.activeFilter === 'favorites' && visibleCounter === 0);
  }

  private syncTimeFromAudio(): void {
    const duration = this.getEffectiveDuration();
    const current = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    this.updateTimeUi(current, duration, true);
  }

  private updateTimeUi(currentSec: number, durationSec: number, updateScrubber = true): void {
    const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
    const roundedDuration = Math.round(safeDuration);
    const clampedCurrent = Math.max(0, Math.min(Math.floor(currentSec), roundedDuration));

    const currentText = formatTime(clampedCurrent);
    const totalText = formatTime(roundedDuration);
    this.timeEl.textContent = `${currentText} / ${totalText}`;
    this.scrubberEl.setAttribute('aria-valuetext', `${currentText} of ${totalText}`);

    if (updateScrubber) {
      const progress = safeDuration > 0 ? Math.max(0, Math.min(1, currentSec / safeDuration)) : 0;
      this.scrubberEl.value = String(Math.round(progress * SCRUBBER_STEPS));
    }
  }
}
