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
import { AudioVisualizer } from './audioVisualizer';

export type OstTrackGame = 'rs1' | 'rs2';
export type OstGameFilter = 'all' | 'rs2' | 'rs1';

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
  readonly button: HTMLButtonElement;
  readonly indexEl: HTMLSpanElement;
  readonly onClick: () => void;
}

interface FilterButtonEntry {
  readonly filter: OstGameFilter;
  readonly button: HTMLButtonElement;
  readonly onClick: () => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ readonly id: OstGameFilter; readonly label: string }> = [
  { id: 'all', label: 'All' },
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
  private readonly loopBtn: HTMLButtonElement;
  private readonly scrubberEl: HTMLInputElement;
  private readonly timeEl: HTMLSpanElement;
  private readonly trackRows: TrackRowRefs[] = [];
  private readonly filterButtons: FilterButtonEntry[] = [];

  private activeFilter: OstGameFilter = 'all';
  private currentIndex = 0;
  private loadedTrackId: string | null = null;
  private playing = false;
  private loopEnabled: boolean;
  private loopOverriddenByUser = false;
  private isScrubbing = false;
  private switchingTrack = false;
  private pendingSeekSec: number | null = null;
  private playRequestToken = 0;
  private destroyed = false;

  private readonly onPrevClick: () => void;
  private readonly onPlayClick: () => void;
  private readonly onNextClick: () => void;
  private readonly onStopClick: () => void;
  private readonly onLoopClick: () => void;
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
    this.loopEnabled = this.tracks[0]?.loop ?? true;

    this.audio = document.createElement('audio');
    this.audio.preload = 'metadata';
    this.audio.loop = this.loopEnabled;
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

    this.nowCutBadgeEl = createEl('span', 'jukebox-badge-cut', 'CUT TRACK');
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

    this.loopBtn = createEl('button', 'cmd-btn');
    this.loopBtn.type = 'button';
    this.loopBtn.dataset.testid = 'jukebox-loop';
    this.loopBtn.setAttribute('aria-label', 'Toggle track loop');
    this.loopBtn.style.marginLeft = 'auto';
    this.loopBtn.append(createSvgIcon(LOOP_SHAPES, 'stroke'), createEl('span', undefined, 'Loop'));

    if (this.tracks.length === 0) {
      this.prevBtn.disabled = true;
      this.playBtn.disabled = true;
      this.nextBtn.disabled = true;
      this.stopBtn.disabled = true;
      this.loopBtn.disabled = true;
    }

    transportRow.append(this.prevBtn, this.playBtn, this.nextBtn, this.stopBtn, this.loopBtn);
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
    this.root.append(nowPlayingCard);

    // Subtle game filter pills when soundtrack contains both RS1 and RS2 tracks
    if (hasBothGames) {
      const filterBar = createEl('div', 'jukebox-filter-bar');
      filterBar.dataset.testid = 'jukebox-filter-bar';
      filterBar.setAttribute('role', 'group');
      filterBar.setAttribute('aria-label', 'Filter soundtrack by game');
      filterBar.style.display = 'flex';
      filterBar.style.flexWrap = 'wrap';
      filterBar.style.alignItems = 'center';
      filterBar.style.gap = '6px';

      for (const option of FILTER_OPTIONS) {
        const filterBtn = createEl('button', 'codex-tab', option.label);
        filterBtn.type = 'button';
        filterBtn.dataset.testid = `jukebox-filter-${option.id}`;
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
    }

    // Clickable playlist
    const trackListEl = createEl('div', 'jukebox-track-list');
    trackListEl.dataset.testid = 'jukebox-track-list';
    trackListEl.setAttribute('role', 'list');
    trackListEl.setAttribute('aria-label', 'Original Soundtrack Playlist');

    this.tracks.forEach((track, index) => {
      const game = getTrackGame(track);
      const rowBtn = createEl('button', 'jukebox-track');
      rowBtn.type = 'button';
      rowBtn.setAttribute('role', 'listitem');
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
        rowBtn.append(createEl('span', 'jukebox-badge-cut', 'CUT TRACK'));
      }

      rowBtn.append(createEl('span', 'jukebox-time', formatDuration(track.durationSec)));

      const onClick = (): void => {
        this.handleTrackRowClick(index);
      };
      rowBtn.addEventListener('click', onClick);
      trackListEl.append(rowBtn);

      this.trackRows.push({
        track,
        game,
        button: rowBtn,
        indexEl,
        onClick,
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
    this.onLoopClick = (): void => {
      this.loopOverriddenByUser = true;
      this.loopEnabled = !this.loopEnabled;
      this.audio.loop = this.loopEnabled;
      this.updateLoopUi();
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
    this.loopBtn.addEventListener('click', this.onLoopClick);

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
    this.updateLoopUi();
    this.syncPlaybackUi();
    this.updateTimeUi(0, this.getEffectiveDuration());
  }

  public getElement(): HTMLElement {
    return this.root;
  }

  public stop(): void {
    this.playRequestToken += 1;
    this.pendingSeekSec = null;
    this.isScrubbing = false;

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
    this.loopBtn.removeEventListener('click', this.onLoopClick);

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

  private getFilteredIndices(): number[] {
    const indices: number[] = [];
    for (let i = 0; i < this.tracks.length; i += 1) {
      if (this.activeFilter === 'all' || getTrackGame(this.tracks[i]) === this.activeFilter) {
        indices.push(i);
      }
    }
    return indices;
  }

  private stepFilteredTrack(delta: -1 | 1): void {
    const visible = this.getFilteredIndices();
    if (visible.length === 0) {
      return;
    }
    const pos = visible.indexOf(this.currentIndex);
    if (pos < 0) {
      const targetIndex = delta > 0 ? visible[0] : visible[visible.length - 1];
      this.selectTrack(targetIndex, this.playing);
      return;
    }
    const nextPos = (pos + delta + visible.length) % visible.length;
    this.selectTrack(visible[nextPos], this.playing);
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

    if (!this.loopOverriddenByUser) {
      this.loopEnabled = track.loop;
    }

    this.switchingTrack = true;
    try {
      this.playRequestToken += 1;
      this.audio.pause();
      this.audio.src = track.file;
      this.audio.loop = this.loopEnabled;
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
    this.updateLoopUi();
    this.updateTimeUi(0, track.durationSec);

    if (autoplay) {
      this.startPlayback();
    } else if (wasPlaying) {
      this.setPlayingState(false);
    } else {
      this.syncPlaybackUi();
    }
  }

  private ensureTrackLoaded(track: OstTrack): void {
    if (this.loadedTrackId === track.id) {
      return;
    }
    this.switchingTrack = true;
    try {
      this.audio.src = track.file;
      this.audio.loop = this.loopEnabled;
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
    this.audio.loop = this.loopEnabled;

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
    this.visualizer.setActive(nextPlaying);
    this.syncPlaybackUi();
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
  }

  private updateLoopUi(): void {
    this.loopBtn.classList.toggle('is-active', this.loopEnabled);
    this.loopBtn.setAttribute('aria-pressed', this.loopEnabled ? 'true' : 'false');
    this.loopBtn.title = this.loopEnabled ? 'Loop enabled (click to disable)' : 'Loop disabled (click to enable)';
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

    let visibleCounter = 0;
    this.trackRows.forEach((row, index) => {
      const matchesFilter = this.activeFilter === 'all' || row.game === this.activeFilter;
      row.button.hidden = !matchesFilter;
      const isSelected = index === this.currentIndex;
      const isRowPlaying = isSelected && this.playing;
      row.button.classList.toggle('is-playing', isRowPlaying);
      if (isSelected) {
        row.button.setAttribute('aria-current', 'true');
      } else {
        row.button.removeAttribute('aria-current');
      }
      if (matchesFilter) {
        row.indexEl.textContent = isRowPlaying ? '▶' : formatTrackNumber(visibleCounter);
        visibleCounter += 1;
      }
    });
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
