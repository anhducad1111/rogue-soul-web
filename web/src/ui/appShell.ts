/**
 * Full-Viewport Application Shell & Unified Command Hub UI for Rogue Soul 1 & 2.
 *
 * Eliminates the permanent top bar so the Flash game stage occupies 100% of the
 * viewport. Provides a compact floating corner Menu button (`F2`) that opens a
 * slide-in Command Hub overlay hosting the Dual-Game Switcher, Play/Viewport
 * controls, Live Trainer, Player Profiles, Controls & Gamepad remapper, and the
 * Reverse-Engineered Codex & OST Jukebox.
 *
 * Strictly decoupled from the Ruffle runtime adapter. Zero innerHTML usage.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type {
  AmbientVfxIntensity,
  ProfileAvatar,
  VisualFilterPreset,
} from '../core/profileManager';
import type { GameId } from '../core/solCodec';
import {
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  TRAINER_STANDARD_VIEW_WIDTH,
  TRAINER_WIDESCREEN_VIEW_WIDTH,
} from '../core/trainerState';
import type { RuffleQuality } from '../runtime/rufflePlayer';
import { ConfirmDialog, type ConfirmDialogOptions } from './confirmDialog';

export type { ConfirmDialogOptions };

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export type HubTabId = 'play' | 'trainer' | 'profiles' | 'controls' | 'codex';

export interface TrainerPillState {
  visible: boolean;
  godMode: boolean;
  infiniteAmmo: boolean;
  infiniteStamina: boolean;
  scrollTempo: number;
  fps: number;
}

export interface PlayTelemetryInfo {
  profileName: string;
  avatar: ProfileAvatar;
  game: GameId;
  progressPercent: number;
  primaryStat: string;
  secondaryStat: string;
}

export interface OstPlaybackSnapshot {
  readonly active: boolean;
  readonly playing: boolean;
  readonly trackId: string | null;
  readonly title: string;
  readonly game: GameId;
  readonly unusedInGame: boolean;
}

export interface AppShellCallbacks {
  onSwitchGame: (game: GameId) => void;
  onWidescreenChange: (enabled: boolean) => void;
  onVolumeChange: (volume: number) => void;
  onMuteToggle: () => void;
  onQualityChange: (quality: RuffleQuality) => void;
  onToggleFullscreen: () => void;
  onToggleTouch: () => void;
  onReloadGame: () => void;
  onHubOpenChange: (open: boolean) => void;
  onHubTabChange: (tab: HubTabId) => void;
  onOpenHubTab?: (tab: HubTabId) => void;
  onStageClick: () => void;
  onVisualFilterChange?: (preset: VisualFilterPreset) => void;
  onAmbientVfxChange?: (enabled: boolean) => void;
  onAmbientVfxIntensityChange?: (intensity: AmbientVfxIntensity) => void;
  onHighContrastChange?: (enabled: boolean) => void;
  onCaptureSnapshot?: () => void;
  onToggleSpeedrun?: () => void;
  onToggleInputHud?: () => void;
  onTogglePerfHud?: () => void;
  onExportTrophyCard?: () => void;
  onUiSfxChange?: (enabled: boolean) => void;
  onToggleShortcutSheet?: () => void;
  onOstMiniOpen?: () => void;
  onOstMiniToggle?: () => void;
  onOstMiniNext?: () => void;
  onOstMiniStop?: () => void;
}

interface QualityOption {
  readonly value: RuffleQuality;
  readonly label: string;
}

interface HubTabDef {
  readonly id: HubTabId;
  readonly label: string;
}

interface VisualFilterOption {
  readonly id: VisualFilterPreset;
  readonly label: string;
  readonly description: string;
}

interface SvgShapeSpec {
  readonly tag: 'path' | 'polygon' | 'rect' | 'line' | 'polyline';
  readonly attrs: Readonly<Record<string, string>>;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const VISUAL_FILTER_OPTIONS: readonly VisualFilterOption[] = [
  { id: 'off', label: 'Off', description: 'Original untouched Flash rendering' },
  { id: 'torchlight', label: 'Torchlight', description: 'Warm amber torchlight glow & vignette' },
  { id: 'retro', label: 'Crisp Retro', description: 'High-contrast arcade grade & bezel' },
  { id: 'night', label: 'Night', description: 'Moonlit indigo stealth atmosphere' },
];

const AMBIENT_INTENSITY_OPTIONS: ReadonlyArray<{
  readonly id: AmbientVfxIntensity;
  readonly label: string;
}> = [
  { id: 'off', label: 'Off' },
  { id: 'subtle', label: 'Subtle' },
  { id: 'vivid', label: 'Vivid' },
];

const QUALITY_OPTIONS: readonly QualityOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'best', label: 'Best' },
];

const HUB_TABS: readonly HubTabDef[] = [
  { id: 'play', label: 'Play' },
  { id: 'trainer', label: 'Trainer' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'controls', label: 'Controls' },
  { id: 'codex', label: 'Codex & OST' },
];

const TOAST_DURATION_MS = 3400;
const TOAST_EXIT_MS = 240;
const MAX_VISIBLE_TOASTS = 3;

const AVATAR_MEDALLION_STYLES: Readonly<
  Record<ProfileAvatar, { readonly letter: string; readonly bg: string; readonly border: string; readonly color: string }>
> = {
  rogue: {
    letter: 'R',
    bg: 'radial-gradient(circle at 30% 30%, rgba(220, 38, 38, 0.36), rgba(15, 17, 24, 0.94))',
    border: 'rgba(220, 38, 38, 0.58)',
    color: '#fecaca',
  },
  assassin: {
    letter: 'A',
    bg: 'radial-gradient(circle at 30% 30%, rgba(34, 197, 94, 0.32), rgba(13, 20, 18, 0.94))',
    border: 'rgba(34, 197, 94, 0.55)',
    color: '#bbf7d0',
  },
  knight: {
    letter: 'K',
    bg: 'radial-gradient(circle at 30% 30%, rgba(56, 189, 248, 0.32), rgba(13, 19, 28, 0.94))',
    border: 'rgba(56, 189, 248, 0.55)',
    color: '#bae6fd',
  },
  mage: {
    letter: 'M',
    bg: 'radial-gradient(circle at 30% 30%, rgba(168, 85, 247, 0.34), rgba(20, 14, 28, 0.94))',
    border: 'rgba(168, 85, 247, 0.58)',
    color: '#e9d5ff',
  },
  gold: {
    letter: 'G',
    bg: 'radial-gradient(circle at 30% 30%, rgba(226, 179, 104, 0.38), rgba(24, 19, 11, 0.94))',
    border: 'rgba(226, 179, 104, 0.72)',
    color: '#fde68a',
  },
};

const SHAPES_VOLUME_ON: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' } },
  { tag: 'path', attrs: { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' } },
  { tag: 'path', attrs: { d: 'M19.07 4.93a10 10 0 0 1 0 14.14' } },
];

const SHAPES_VOLUME_MUTED: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' } },
  { tag: 'line', attrs: { x1: '23', y1: '9', x2: '17', y2: '15' } },
  { tag: 'line', attrs: { x1: '17', y1: '9', x2: '23', y2: '15' } },
];

const SHAPES_FULLSCREEN: readonly SvgShapeSpec[] = [
  { tag: 'polyline', attrs: { points: '15 3 21 3 21 9' } },
  { tag: 'polyline', attrs: { points: '9 21 3 21 3 15' } },
  { tag: 'line', attrs: { x1: '21', y1: '3', x2: '14', y2: '10' } },
  { tag: 'line', attrs: { x1: '3', y1: '21', x2: '10', y2: '14' } },
];

const SHAPES_TOUCH: readonly SvgShapeSpec[] = [
  { tag: 'rect', attrs: { x: '5', y: '2', width: '14', height: '20', rx: '2', ry: '2' } },
  { tag: 'line', attrs: { x1: '12', y1: '18', x2: '12.01', y2: '18' } },
];

const SHAPES_RELOAD: readonly SvgShapeSpec[] = [
  { tag: 'polyline', attrs: { points: '23 4 23 10 17 10' } },
  { tag: 'path', attrs: { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' } },
];

const SHAPES_CURTAIN_CREST: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '12 2 20 7 20 15 12 22 4 15 4 7 12 2' } },
  { tag: 'line', attrs: { x1: '12', y1: '6', x2: '12', y2: '17' } },
  { tag: 'polyline', attrs: { points: '9 13 12 10 15 13' } },
];

const SHAPES_CAMERA: readonly SvgShapeSpec[] = [
  {
    tag: 'path',
    attrs: {
      d: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z',
    },
  },
  { tag: 'path', attrs: { d: 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z' } },
];

const SHAPES_OST_PLAY: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '7 4 20 12 7 20 7 4' } },
];

const SHAPES_OST_PAUSE: readonly SvgShapeSpec[] = [
  { tag: 'rect', attrs: { x: '6', y: '4', width: '4', height: '16', rx: '1' } },
  { tag: 'rect', attrs: { x: '14', y: '4', width: '4', height: '16', rx: '1' } },
];

const SHAPES_OST_NEXT: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '5 4 15 12 5 20 5 4' } },
  { tag: 'line', attrs: { x1: '19', y1: '5', x2: '19', y2: '19' } },
];

const SHAPES_OST_STOP: readonly SvgShapeSpec[] = [
  { tag: 'rect', attrs: { x: '6', y: '6', width: '12', height: '12', rx: '1.5' } },
];

const SHAPES_TIMER: readonly SvgShapeSpec[] = [
  { tag: 'line', attrs: { x1: '10', y1: '2', x2: '14', y2: '2' } },
  { tag: 'line', attrs: { x1: '12', y1: '14', x2: '15', y2: '11' } },
  { tag: 'path', attrs: { d: 'M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z' } },
];

const SHAPES_CONTRAST: readonly SvgShapeSpec[] = [
  { tag: 'path', attrs: { d: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z' } },
  { tag: 'path', attrs: { d: 'M12 2a10 10 0 0 1 0 20Z' } },
];

const SHAPES_CHEVRON_RIGHT: readonly SvgShapeSpec[] = [
  { tag: 'polyline', attrs: { points: '9 18 15 12 9 6' } },
];

const SHAPES_BOOT_CREST: readonly SvgShapeSpec[] = [
  { tag: 'path', attrs: { d: 'M12 2 20 5.5V12c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V5.5L12 2Z' } },
  { tag: 'line', attrs: { x1: '8.5', y1: '8.5', x2: '15.5', y2: '15.5' } },
  { tag: 'line', attrs: { x1: '15.5', y1: '8.5', x2: '8.5', y2: '15.5' } },
  { tag: 'polyline', attrs: { points: '10 12 12 9.5 14 12' } },
];

const SHAPES_KEYCAP: readonly SvgShapeSpec[] = [
  { tag: 'rect', attrs: { x: '2', y: '5', width: '20', height: '14', rx: '2', ry: '2' } },
  { tag: 'line', attrs: { x1: '6', y1: '9', x2: '6.01', y2: '9' } },
  { tag: 'line', attrs: { x1: '10', y1: '9', x2: '10.01', y2: '9' } },
  { tag: 'line', attrs: { x1: '14', y1: '9', x2: '14.01', y2: '9' } },
  { tag: 'line', attrs: { x1: '18', y1: '9', x2: '18.01', y2: '9' } },
  { tag: 'line', attrs: { x1: '7', y1: '14', x2: '17', y2: '14' } },
];

const SHAPES_ACTIVITY: readonly SvgShapeSpec[] = [
  { tag: 'polyline', attrs: { points: '22 12 18 12 15 21 9 3 6 12 2 12' } },
];

const SHAPES_TROPHY: readonly SvgShapeSpec[] = [
  { tag: 'path', attrs: { d: 'M8 21h8' } },
  { tag: 'path', attrs: { d: 'M12 17v4' } },
  { tag: 'path', attrs: { d: 'M7 4h10v6a5 5 0 0 1-10 0V4Z' } },
  { tag: 'path', attrs: { d: 'M17 6h3v2a3 3 0 0 1-3 3' } },
  { tag: 'path', attrs: { d: 'M7 6H4v2a3 3 0 0 0 3 3' } },
];

const SHAPES_HELP: readonly SvgShapeSpec[] = [
  { tag: 'path', attrs: { d: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z' } },
  { tag: 'path', attrs: { d: 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3' } },
  { tag: 'line', attrs: { x1: '12', y1: '17', x2: '12.01', y2: '17' } },
];

const SHAPES_SPARK_SFX: readonly SvgShapeSpec[] = [
  { tag: 'polygon', attrs: { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' } },
  { tag: 'path', attrs: { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' } },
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

function isRuffleQuality(value: string): value is RuffleQuality {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'best';
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

export class AppShell {
  private readonly root: HTMLElement;
  private readonly callbacks: AppShellCallbacks;

  private readonly shellEl: HTMLDivElement;
  private readonly stageViewportEl: HTMLElement;
  private readonly stageFrameEl: HTMLDivElement;
  private readonly ruffleMountEl: HTMLDivElement;
  private readonly stageVignetteEl: HTMLDivElement;
  private readonly stageOverlayEl: HTMLDivElement;
  private readonly shutterFlashEl: HTMLDivElement;
  private readonly transitionCurtainEl: HTMLDivElement;
  private readonly transitionLabelEl: HTMLDivElement;
  private readonly srAnnouncerEl: HTMLDivElement;
  private readonly toastContainerEl: HTMLDivElement;

  // Floating Corner Dock (OST Mini-Player Pill + Trainer Status Pill + Menu FAB)
  private readonly floatingDockEl: HTMLDivElement;
  private readonly ostMiniEl: HTMLDivElement;
  private readonly ostMiniOpenBtn: HTMLButtonElement;
  private readonly ostMiniDotEl: HTMLSpanElement;
  private readonly ostMiniGameEl: HTMLSpanElement;
  private readonly ostMiniTitleEl: HTMLSpanElement;
  private readonly ostMiniToggleBtn: HTMLButtonElement;
  private readonly ostMiniNextBtn: HTMLButtonElement;
  private readonly ostMiniStopBtn: HTMLButtonElement;
  private readonly trainerPillEl: HTMLDivElement;
  private readonly trainerPillOpenBtn: HTMLButtonElement;
  private readonly trainerPillBadgesEl: HTMLSpanElement;
  private readonly trainerPillCollapseBtn: HTMLButtonElement;
  private readonly menuFabEl: HTMLButtonElement;
  private readonly fabGameEl: HTMLSpanElement;
  private readonly fabProfileEl: HTMLSpanElement;
  private readonly fabCheatDotEl: HTMLSpanElement;
  private readonly confirmDialog: ConfirmDialog;

  // Unified Hub Overlay
  private readonly hubBackdropEl: HTMLDivElement;
  private readonly hubDrawerEl: HTMLElement;
  private readonly hubCloseBtn: HTMLButtonElement;
  private readonly switchRs1Btn: HTMLButtonElement;
  private readonly switchRs2Btn: HTMLButtonElement;
  private readonly hubBodyEl: HTMLDivElement;
  private readonly hubTabsBarEl: HTMLDivElement;
  private readonly hubTabButtons = new Map<HubTabId, HTMLButtonElement>();
  private readonly hubPanels = new Map<HubTabId, HTMLDivElement>();
  private readonly gamepadDotEl: HTMLSpanElement;

  // Play Tab Controls
  private readonly playTelemetryBtn: HTMLButtonElement;
  private readonly playTelemetryAvatarEl: HTMLSpanElement;
  private readonly playTelemetryNameEl: HTMLSpanElement;
  private readonly playTelemetryGameEl: HTMLSpanElement;
  private readonly playTelemetryPctEl: HTMLSpanElement;
  private readonly playTelemetryStatsEl: HTMLSpanElement;
  private readonly playTelemetryFillEl: HTMLDivElement;
  private readonly widescreenBtn: HTMLButtonElement;
  private readonly classicBtn: HTMLButtonElement;
  private readonly viewportResBadgeEl: HTMLSpanElement;
  private readonly visualFilterBtns = new Map<VisualFilterPreset, HTMLButtonElement>();
  private readonly ambientIntensityBtns = new Map<AmbientVfxIntensity, HTMLButtonElement>();
  private readonly highContrastToggleBtn: HTMLButtonElement;
  private readonly highContrastStateEl: HTMLSpanElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly volumeSlider: HTMLInputElement;
  private readonly volumeReadout: HTMLSpanElement;
  private readonly uiSfxToggleBtn: HTMLButtonElement;
  private readonly uiSfxStateEl: HTMLSpanElement;
  private readonly qualitySelect: HTMLSelectElement;
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly touchBtn: HTMLButtonElement;
  private readonly snapshotBtn: HTMLButtonElement;
  private readonly speedrunBtn: HTMLButtonElement;
  private readonly inputHudBtn: HTMLButtonElement;
  private readonly perfHudBtn: HTMLButtonElement;
  private readonly trophyCardBtn: HTMLButtonElement;
  private readonly shortcutsBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;

  // Attached slot contents
  private ambientVfxEl: HTMLElement | null = null;
  private speedrunOverlayEl: HTMLElement | null = null;
  private inputOverlayEl: HTMLElement | null = null;
  private perfOverlayEl: HTMLElement | null = null;
  private shortcutSheetEl: HTMLElement | null = null;
  private touchOverlayEl: HTMLElement | null = null;
  private trainerPanelEl: HTMLElement | null = null;
  private profilesPanelEl: HTMLElement | null = null;
  private controlsPanelEl: HTMLElement | null = null;
  private codexPanelEl: HTMLElement | null = null;

  private readonly toastTimers = new Map<HTMLElement, number>();
  private readonly transitionTimers = new Set<number>();
  private loadingFadeTimer: number | null = null;
  private shutterFlashTimer: number | null = null;
  private savePulseTimer: number | null = null;
  private loadingToken = 0;
  private hubOpen = false;
  private activeHubTab: HubTabId = 'play';
  private activeGame: GameId = 'rs2';
  private visualFilter: VisualFilterPreset = 'off';
  private ambientVfxIntensity: AmbientVfxIntensity = 'subtle';
  private highContrast = false;
  private uiSfxEnabled = false;
  private ostMiniState: OstPlaybackSnapshot | null = null;
  private trainerPillCollapsed = false;
  private trainerPillState: TrainerPillState = {
    visible: false,
    godMode: false,
    infiniteAmmo: false,
    infiniteStamina: false,
    scrollTempo: TRAINER_DEFAULT_SCROLL_TEMPO,
    fps: TRAINER_DEFAULT_FPS,
  };
  private transitionToken = 0;
  private destroyed = false;

  private readonly handleFullscreenChange = (): void => {
    const isFs = document.fullscreenElement !== null;
    this.fullscreenBtn.classList.toggle('is-active', isFs);
    this.fullscreenBtn.setAttribute('aria-pressed', String(isFs));
  };

  private readonly handleHubTabsKeyDown = (event: KeyboardEvent): void => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) {
      return;
    }
    event.preventDefault();
    const currentIndex = HUB_TABS.findIndex((t) => t.id === this.activeHubTab);
    let nextIndex = currentIndex >= 0 ? currentIndex : 0;
    if (event.key === 'ArrowRight') {
      nextIndex = (nextIndex + 1) % HUB_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (nextIndex - 1 + HUB_TABS.length) % HUB_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = HUB_TABS.length - 1;
    }
    const nextTab = HUB_TABS[nextIndex];
    if (nextTab) {
      this.setActiveHubTab(nextTab.id);
      this.hubTabButtons.get(nextTab.id)?.focus();
    }
  };

  public constructor(root: HTMLElement, callbacks: AppShellCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.shellEl = createEl('div', 'app-shell');
    this.shellEl.dataset.activeGame = this.activeGame;

    // 1. Full-viewport Game Stage
    this.stageViewportEl = createEl('main', 'stage-viewport');
    this.stageViewportEl.setAttribute('aria-label', 'Game Stage');

    this.stageFrameEl = createEl('div', 'stage-frame');

    this.ruffleMountEl = createEl('div', 'ruffle-mount');
    this.ruffleMountEl.id = 'ruffle-mount';
    this.ruffleMountEl.dataset.visualFilter = this.visualFilter;

    this.stageVignetteEl = createEl('div', 'stage-vignette');
    this.stageVignetteEl.dataset.testid = 'stage-vignette';
    this.stageVignetteEl.dataset.visualFilter = this.visualFilter;
    this.stageVignetteEl.setAttribute('aria-hidden', 'true');

    this.stageOverlayEl = createEl('div', 'stage-overlay');
    this.stageOverlayEl.dataset.testid = 'stage-overlay';
    this.stageOverlayEl.setAttribute('role', 'status');
    this.stageOverlayEl.setAttribute('aria-live', 'polite');

    this.shutterFlashEl = createEl('div', 'stage-shutter-flash');
    this.shutterFlashEl.dataset.testid = 'stage-shutter-flash';
    this.shutterFlashEl.setAttribute('aria-hidden', 'true');

    this.transitionCurtainEl = createEl('div', 'stage-transition-curtain');
    this.transitionCurtainEl.dataset.testid = 'stage-transition-curtain';
    this.transitionCurtainEl.setAttribute('aria-hidden', 'true');
    this.transitionCurtainEl.hidden = true;

    const curtainInner = createEl('div', 'stage-transition-inner');
    const curtainCrest = createEl('div', 'stage-transition-crest');
    curtainCrest.appendChild(createSvgIcon(SHAPES_CURTAIN_CREST));
    this.transitionLabelEl = createEl('div', 'stage-transition-label');
    const curtainRule = createEl('div', 'stage-transition-rule');
    curtainInner.append(curtainCrest, this.transitionLabelEl, curtainRule);
    this.transitionCurtainEl.appendChild(curtainInner);

    this.stageFrameEl.append(this.ruffleMountEl, this.stageVignetteEl, this.stageOverlayEl);
    this.stageViewportEl.append(
      this.stageFrameEl,
      this.shutterFlashEl,
      this.transitionCurtainEl,
    );

    // 2. Floating Corner Dock (OST Mini-Player Pill + Active Trainer Status Pill + Menu FAB)
    this.floatingDockEl = createEl('div', 'floating-corner-dock');
    this.floatingDockEl.dataset.testid = 'floating-corner-dock';

    this.ostMiniEl = createEl('div', 'ost-mini-player');
    this.ostMiniEl.dataset.testid = 'ost-mini-player';
    this.ostMiniEl.setAttribute('role', 'region');
    this.ostMiniEl.setAttribute('aria-label', 'OST mini player');
    this.ostMiniEl.hidden = true;

    this.ostMiniOpenBtn = createEl('button', 'ost-mini-main');
    this.ostMiniOpenBtn.type = 'button';
    this.ostMiniOpenBtn.dataset.testid = 'ost-mini-open';
    this.ostMiniOpenBtn.title = 'Open OST Jukebox in Codex';
    this.ostMiniOpenBtn.setAttribute('aria-label', 'Open OST Jukebox');

    this.ostMiniDotEl = createEl('span', 'ost-mini-dot');
    this.ostMiniDotEl.setAttribute('aria-hidden', 'true');

    this.ostMiniGameEl = createEl('span', 'ost-mini-game', 'RS2');
    this.ostMiniTitleEl = createEl('span', 'ost-mini-title', '');
    this.ostMiniTitleEl.dataset.testid = 'ost-mini-title';
    this.ostMiniOpenBtn.append(this.ostMiniDotEl, this.ostMiniGameEl, this.ostMiniTitleEl);

    const ostMiniControls = createEl('span', 'ost-mini-controls');

    this.ostMiniToggleBtn = createEl('button', 'ost-mini-btn');
    this.ostMiniToggleBtn.type = 'button';
    this.ostMiniToggleBtn.dataset.testid = 'ost-mini-toggle';
    this.ostMiniToggleBtn.title = 'Pause OST';
    this.ostMiniToggleBtn.setAttribute('aria-label', 'Pause OST');
    this.ostMiniToggleBtn.appendChild(createSvgIcon(SHAPES_OST_PAUSE));

    this.ostMiniNextBtn = createEl('button', 'ost-mini-btn');
    this.ostMiniNextBtn.type = 'button';
    this.ostMiniNextBtn.dataset.testid = 'ost-mini-next';
    this.ostMiniNextBtn.title = 'Next OST track';
    this.ostMiniNextBtn.setAttribute('aria-label', 'Next OST track');
    this.ostMiniNextBtn.appendChild(createSvgIcon(SHAPES_OST_NEXT));

    this.ostMiniStopBtn = createEl('button', 'ost-mini-btn ost-mini-btn--stop');
    this.ostMiniStopBtn.type = 'button';
    this.ostMiniStopBtn.dataset.testid = 'ost-mini-stop';
    this.ostMiniStopBtn.title = 'Stop OST playback';
    this.ostMiniStopBtn.setAttribute('aria-label', 'Stop OST playback');
    this.ostMiniStopBtn.appendChild(createSvgIcon(SHAPES_OST_STOP));

    ostMiniControls.append(this.ostMiniToggleBtn, this.ostMiniNextBtn, this.ostMiniStopBtn);
    this.ostMiniEl.append(this.ostMiniOpenBtn, ostMiniControls);

    this.trainerPillEl = createEl('div', 'trainer-status-pill');
    this.trainerPillEl.dataset.testid = 'trainer-status-pill';
    this.trainerPillEl.setAttribute('role', 'status');
    this.trainerPillEl.setAttribute('aria-live', 'polite');
    this.trainerPillEl.hidden = true;

    this.trainerPillOpenBtn = createEl('button', 'trainer-pill-main');
    this.trainerPillOpenBtn.type = 'button';
    this.trainerPillOpenBtn.dataset.testid = 'trainer-pill-open';
    this.trainerPillOpenBtn.title = 'Open Live Trainer controls';
    this.trainerPillOpenBtn.setAttribute('aria-label', 'Open Trainer tab');

    const pillDot = createEl('span', 'trainer-pill-dot');
    pillDot.setAttribute('aria-hidden', 'true');
    this.trainerPillBadgesEl = createEl('span', 'trainer-pill-badges');
    this.trainerPillOpenBtn.append(pillDot, this.trainerPillBadgesEl);

    this.trainerPillCollapseBtn = createEl('button', 'trainer-pill-toggle', '−');
    this.trainerPillCollapseBtn.type = 'button';
    this.trainerPillCollapseBtn.dataset.testid = 'trainer-pill-collapse';
    this.trainerPillCollapseBtn.title = 'Collapse trainer status chip';
    this.trainerPillCollapseBtn.setAttribute('aria-label', 'Collapse trainer status chip');
    this.trainerPillCollapseBtn.setAttribute('aria-expanded', 'true');

    this.trainerPillEl.append(this.trainerPillOpenBtn, this.trainerPillCollapseBtn);

    this.menuFabEl = createEl('button', 'menu-fab');
    this.menuFabEl.type = 'button';
    this.menuFabEl.dataset.testid = 'btn-menu-fab';
    this.menuFabEl.title = 'Open Rogue Soul Hub (F2)';
    this.menuFabEl.setAttribute('aria-label', 'Toggle Rogue Soul Hub menu');
    this.menuFabEl.setAttribute('aria-expanded', 'false');
    this.menuFabEl.setAttribute('aria-controls', 'rogue-soul-hub-drawer');

    this.fabGameEl = createEl('span', 'menu-fab-game', 'RS2');
    this.fabGameEl.dataset.testid = 'menu-fab-game';

    this.fabProfileEl = createEl('span', 'menu-fab-profile', 'Duke');
    this.fabProfileEl.dataset.testid = 'menu-fab-profile';

    this.fabCheatDotEl = createEl('span', 'menu-fab-cheat-dot is-hidden');
    this.fabCheatDotEl.dataset.testid = 'menu-fab-cheat-dot';
    this.fabCheatDotEl.setAttribute('aria-hidden', 'true');

    const fabIcon = createEl('span', 'menu-fab-icon', '☰');
    fabIcon.setAttribute('aria-hidden', 'true');

    const fabLabel = createEl('span', 'menu-fab-label', 'Menu');
    const fabHint = createEl('span', 'menu-fab-hint', 'F2');

    this.menuFabEl.append(
      this.fabGameEl,
      this.fabProfileEl,
      this.fabCheatDotEl,
      fabIcon,
      fabLabel,
      fabHint,
    );

    this.floatingDockEl.append(this.ostMiniEl, this.trainerPillEl, this.menuFabEl);

    // 3. Unified Command Hub Overlay
    this.hubBackdropEl = createEl('div', 'hub-backdrop');
    this.hubBackdropEl.dataset.testid = 'hub-backdrop';
    this.hubBackdropEl.setAttribute('aria-hidden', 'true');

    this.hubDrawerEl = createEl('aside', 'hub-drawer');
    this.hubDrawerEl.id = 'rogue-soul-hub-drawer';
    this.hubDrawerEl.dataset.testid = 'hub-drawer';
    this.hubDrawerEl.setAttribute('role', 'dialog');
    this.hubDrawerEl.setAttribute('aria-label', 'Rogue Soul Hub');
    this.hubDrawerEl.setAttribute('aria-hidden', 'true');

    // Hub Header
    const hubHeader = createEl('div', 'hub-header');

    const titleRow = createEl('div', 'hub-title-row');
    const titleWrap = createEl('div');
    titleWrap.append(
      createEl('h2', 'hub-title', 'Rogue Soul Hub'),
      createEl('p', 'hub-subtitle', 'F2 to toggle · Esc to resume'),
    );

    this.hubCloseBtn = createEl('button', 'modal-close', '×');
    this.hubCloseBtn.type = 'button';
    this.hubCloseBtn.dataset.testid = 'hub-close';
    this.hubCloseBtn.setAttribute('aria-label', 'Close Hub');

    titleRow.append(titleWrap, this.hubCloseBtn);

    // Dual-Game Switcher
    const switcher = createEl('div', 'hub-game-switcher');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', 'Active Game');

    this.switchRs1Btn = createEl('button', 'game-switch-btn', 'Rogue Soul 1');
    this.switchRs1Btn.type = 'button';
    this.switchRs1Btn.dataset.testid = 'switch-game-rs1';
    this.switchRs1Btn.setAttribute('aria-pressed', 'false');

    this.switchRs2Btn = createEl('button', 'game-switch-btn is-active', 'Rogue Soul 2');
    this.switchRs2Btn.type = 'button';
    this.switchRs2Btn.dataset.testid = 'switch-game-rs2';
    this.switchRs2Btn.setAttribute('aria-pressed', 'true');

    switcher.append(this.switchRs1Btn, this.switchRs2Btn);
    hubHeader.append(titleRow, switcher);

    // Hub Navigation Tabs (5 tabs, WAI-ARIA roving tabindex + GPU slide indicator)
    this.hubTabsBarEl = createEl('div', 'hub-tabs');
    this.hubTabsBarEl.setAttribute('role', 'tablist');
    this.hubTabsBarEl.setAttribute('aria-label', 'Hub sections');
    this.hubTabsBarEl.style.setProperty('--hub-tab-index', '0');

    const tabIndicatorTrack = createEl('div', 'hub-tab-indicator-track');
    tabIndicatorTrack.setAttribute('aria-hidden', 'true');
    const tabIndicator = createEl('span', 'hub-tab-indicator');
    tabIndicatorTrack.appendChild(tabIndicator);
    this.hubTabsBarEl.appendChild(tabIndicatorTrack);

    this.gamepadDotEl = createEl('span', 'status-dot');
    this.gamepadDotEl.dataset.testid = 'gamepad-status-dot';
    this.gamepadDotEl.setAttribute('aria-hidden', 'true');
    this.gamepadDotEl.title = 'No gamepad connected';

    for (const tabDef of HUB_TABS) {
      const btn = createEl('button', 'hub-tab');
      btn.type = 'button';
      btn.id = `hub-tab-${tabDef.id}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', `hub-panel-${tabDef.id}`);
      btn.dataset.testid = `hub-tab-${tabDef.id}`;
      const isSelected = tabDef.id === this.activeHubTab;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
      btn.tabIndex = isSelected ? 0 : -1;
      btn.append(createEl('span', undefined, tabDef.label));

      if (tabDef.id === 'controls') {
        btn.append(this.gamepadDotEl);
      }

      btn.addEventListener('click', () => {
        this.setActiveHubTab(tabDef.id);
      });

      this.hubTabButtons.set(tabDef.id, btn);
      this.hubTabsBarEl.appendChild(btn);
    }

    // Hub Body & 5 Panel Slots
    this.hubBodyEl = createEl('div', 'hub-body');
    this.hubBodyEl.dataset.testid = 'hub-body';

    const playPanel = createEl('div', 'hub-panel');
    playPanel.id = 'hub-panel-play';
    playPanel.dataset.testid = 'hub-panel-play';
    playPanel.setAttribute('role', 'tabpanel');
    playPanel.setAttribute('aria-labelledby', 'hub-tab-play');

    // Play Panel -> Active Profile Telemetry Card
    this.playTelemetryBtn = createEl('button', 'play-telemetry-card');
    this.playTelemetryBtn.type = 'button';
    this.playTelemetryBtn.dataset.testid = 'play-telemetry-card';
    this.playTelemetryBtn.title = 'Open Player Profiles & Save Inspector';

    this.playTelemetryAvatarEl = createEl('span', 'play-telemetry-avatar', 'R');
    this.playTelemetryAvatarEl.setAttribute('aria-hidden', 'true');

    const telemetryBody = createEl('div', 'play-telemetry-body');
    const telemetryTop = createEl('div', 'play-telemetry-top');
    this.playTelemetryNameEl = createEl('span', 'play-telemetry-name', 'Duke');
    this.playTelemetryGameEl = createEl('span', 'stat-pill stat-pill--gold', 'RS2');
    this.playTelemetryPctEl = createEl('span', 'play-telemetry-pct', '0%');
    telemetryTop.append(
      this.playTelemetryNameEl,
      this.playTelemetryGameEl,
      this.playTelemetryPctEl,
    );

    this.playTelemetryStatsEl = createEl(
      'span',
      'play-telemetry-stats',
      'Active profile ready · Click to manage saves & backups',
    );

    const telemetryTrack = createEl('div', 'play-telemetry-track');
    this.playTelemetryFillEl = createEl('div', 'play-telemetry-fill');
    this.playTelemetryFillEl.style.width = '0%';
    telemetryTrack.appendChild(this.playTelemetryFillEl);

    telemetryBody.append(telemetryTop, this.playTelemetryStatsEl, telemetryTrack);

    const telemetryCta = createEl('span', 'play-telemetry-cta');
    telemetryCta.setAttribute('aria-hidden', 'true');
    telemetryCta.append(createEl('span', undefined, 'Profiles'), createSvgIcon(SHAPES_CHEVRON_RIGHT));

    this.playTelemetryBtn.append(this.playTelemetryAvatarEl, telemetryBody, telemetryCta);

    // Play Panel -> Viewport Mode Section
    const viewportSection = createEl('section', 'play-section');
    viewportSection.appendChild(createEl('h3', 'section-heading', 'Viewport Mode'));

    const viewportRow = createEl('div', 'play-control-row');
    const modeToggleGroup = createEl('div', 'mode-toggle-group');
    modeToggleGroup.setAttribute('role', 'group');
    modeToggleGroup.setAttribute('aria-label', 'Viewport aspect mode');

    this.widescreenBtn = createEl('button', 'mode-btn is-active', 'Widescreen Extended');
    this.widescreenBtn.type = 'button';
    this.widescreenBtn.dataset.testid = 'viewport-widescreen';
    this.widescreenBtn.setAttribute('aria-pressed', 'true');

    this.classicBtn = createEl('button', 'mode-btn', 'Classic 4:3');
    this.classicBtn.type = 'button';
    this.classicBtn.dataset.testid = 'viewport-classic';
    this.classicBtn.setAttribute('aria-pressed', 'false');

    modeToggleGroup.append(this.widescreenBtn, this.classicBtn);

    this.viewportResBadgeEl = createEl(
      'span',
      'stat-pill stat-pill--gold',
      `${TRAINER_WIDESCREEN_VIEW_WIDTH} × 600 Extended`,
    );
    this.viewportResBadgeEl.dataset.testid = 'viewport-resolution';

    viewportRow.append(modeToggleGroup, this.viewportResBadgeEl);

    const viewportNote = createEl(
      'div',
      'save-status-note',
      `Widescreen Extended reveals extra horizontal terrain across the viewport; Classic 4:3 restores the original ${TRAINER_STANDARD_VIEW_WIDTH} × 600 stage frame.`,
    );

    viewportSection.append(viewportRow, viewportNote);

    // Play Panel -> Visual Atmosphere Section
    const atmosphereSection = createEl('section', 'play-section');
    atmosphereSection.appendChild(createEl('h3', 'section-heading', 'Visual Atmosphere'));

    const filterGroup = createEl('div', 'filter-preset-group');
    filterGroup.setAttribute('role', 'group');
    filterGroup.setAttribute('aria-label', 'Visual filter preset');

    for (const option of VISUAL_FILTER_OPTIONS) {
      const btn = createEl('button', 'filter-pill-btn');
      btn.type = 'button';
      btn.dataset.testid = `filter-${option.id}`;
      btn.title = option.description;
      const isSelected = option.id === this.visualFilter;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));

      const swatch = createEl('span', `filter-swatch filter-swatch--${option.id}`);
      swatch.dataset.testid = `filter-swatch-${option.id}`;
      swatch.setAttribute('aria-hidden', 'true');
      const label = createEl('span', 'filter-pill-label', option.label);
      btn.append(swatch, label);

      btn.addEventListener('click', () => {
        btn.blur();
        this.setVisualFilter(option.id);
        this.callbacks.onVisualFilterChange?.(option.id);
      });
      this.visualFilterBtns.set(option.id, btn);
      filterGroup.appendChild(btn);
    }

    const ambientRow = createEl('div', 'play-control-row');
    const ambientMeta = createEl('div', 'atmosphere-toggle-meta');
    ambientMeta.append(
      createEl('span', 'atmosphere-toggle-title', 'Ambient Embers'),
      createEl('span', 'atmosphere-toggle-sub', 'Edge-framed medieval torch motes'),
    );

    const intensityGroup = createEl('div', 'ambient-intensity-group');
    intensityGroup.setAttribute('role', 'group');
    intensityGroup.setAttribute('aria-label', 'Ambient ember intensity');

    for (const opt of AMBIENT_INTENSITY_OPTIONS) {
      const btn = createEl('button', 'ambient-intensity-btn', opt.label);
      btn.type = 'button';
      btn.dataset.testid = `ambient-vfx-${opt.id}`;
      const isSelected = opt.id === this.ambientVfxIntensity;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.addEventListener('click', () => {
        btn.blur();
        this.setAmbientVfxIntensityDisplay(opt.id);
        this.callbacks.onAmbientVfxIntensityChange?.(opt.id);
        this.callbacks.onAmbientVfxChange?.(opt.id !== 'off');
      });
      this.ambientIntensityBtns.set(opt.id, btn);
      intensityGroup.appendChild(btn);
    }

    ambientRow.append(ambientMeta, intensityGroup);

    const contrastRow = createEl('div', 'play-control-row');
    const contrastMeta = createEl('div', 'atmosphere-toggle-meta');
    contrastMeta.append(
      createEl('span', 'atmosphere-toggle-title', 'High Contrast UI'),
      createEl('span', 'atmosphere-toggle-sub', 'WCAG AAA borders & text clarity'),
    );

    this.highContrastToggleBtn = createEl('button', 'cmd-btn atmosphere-toggle-btn');
    this.highContrastToggleBtn.type = 'button';
    this.highContrastToggleBtn.dataset.testid = 'toggle-high-contrast';
    this.highContrastToggleBtn.title = 'Toggle WCAG AAA high-contrast UI mode';
    this.highContrastToggleBtn.setAttribute('aria-pressed', 'false');
    this.highContrastStateEl = createEl('span', undefined, 'Off');
    this.highContrastToggleBtn.append(createSvgIcon(SHAPES_CONTRAST), this.highContrastStateEl);

    contrastRow.append(contrastMeta, this.highContrastToggleBtn);
    atmosphereSection.append(filterGroup, ambientRow, contrastRow);

    // Play Panel -> Audio Section
    const audioSection = createEl('section', 'play-section');
    audioSection.appendChild(createEl('h3', 'section-heading', 'Audio'));

    const audioRow = createEl('div', 'play-control-row');
    audioRow.appendChild(createEl('span', undefined, 'Master Volume'));

    const audioControl = createEl('div', 'audio-control');
    audioControl.style.flex = '1';
    audioControl.style.maxWidth = '270px';

    this.muteBtn = createEl('button', 'icon-btn');
    this.muteBtn.type = 'button';
    this.muteBtn.dataset.testid = 'btn-mute';
    this.muteBtn.title = 'Mute / Unmute (M)';
    this.muteBtn.setAttribute('aria-label', 'Mute audio');
    this.muteBtn.setAttribute('aria-pressed', 'false');
    this.muteBtn.appendChild(createSvgIcon(SHAPES_VOLUME_ON));

    this.volumeSlider = createEl('input', 'volume-slider');
    this.volumeSlider.type = 'range';
    this.volumeSlider.dataset.testid = 'volume-slider';
    this.volumeSlider.min = '0';
    this.volumeSlider.max = '100';
    this.volumeSlider.step = '1';
    this.volumeSlider.value = '85';
    this.volumeSlider.style.flex = '1';
    this.volumeSlider.setAttribute('aria-label', 'Master volume');

    this.volumeReadout = createEl('span', 'volume-readout', '85%');
    this.volumeReadout.dataset.testid = 'volume-readout';

    audioControl.append(this.muteBtn, this.volumeSlider, this.volumeReadout);
    audioRow.appendChild(audioControl);

    const uiSfxRow = createEl('div', 'play-control-row');
    const uiSfxMeta = createEl('div', 'atmosphere-toggle-meta');
    uiSfxMeta.append(
      createEl('span', 'atmosphere-toggle-title', 'UI Micro-SFX'),
      createEl('span', 'atmosphere-toggle-sub', 'Subtle Web Audio clicks & chimes'),
    );

    this.uiSfxToggleBtn = createEl('button', 'cmd-btn atmosphere-toggle-btn');
    this.uiSfxToggleBtn.type = 'button';
    this.uiSfxToggleBtn.dataset.testid = 'toggle-ui-sfx';
    this.uiSfxToggleBtn.title = 'Toggle procedural UI sound effects';
    this.uiSfxToggleBtn.setAttribute('aria-pressed', 'false');
    this.uiSfxStateEl = createEl('span', undefined, 'Off');
    this.uiSfxToggleBtn.append(createSvgIcon(SHAPES_SPARK_SFX), this.uiSfxStateEl);

    uiSfxRow.append(uiSfxMeta, this.uiSfxToggleBtn);
    audioSection.append(audioRow, uiSfxRow);

    // Play Panel -> Display & Input Section
    const displaySection = createEl('section', 'play-section');
    displaySection.appendChild(createEl('h3', 'section-heading', 'Display & Input'));

    const qualityRow = createEl('div', 'play-control-row');
    qualityRow.appendChild(createEl('span', undefined, 'Flash Quality'));

    this.qualitySelect = createEl('select', 'quality-select');
    this.qualitySelect.dataset.testid = 'quality-select';
    this.qualitySelect.title = 'Flash rendering quality';
    this.qualitySelect.setAttribute('aria-label', 'Rendering quality');
    for (const optionDef of QUALITY_OPTIONS) {
      const opt = createEl('option', undefined, optionDef.label);
      opt.value = optionDef.value;
      if (optionDef.value === 'high') {
        opt.selected = true;
      }
      this.qualitySelect.appendChild(opt);
    }
    qualityRow.appendChild(this.qualitySelect);

    const actionsGrid = createEl('div', 'trainer-quick-grid');

    this.fullscreenBtn = this.createCommandButton(
      'btn-fullscreen',
      SHAPES_FULLSCREEN,
      'Fullscreen',
      'Toggle Fullscreen',
    );
    this.fullscreenBtn.setAttribute('aria-pressed', 'false');

    this.touchBtn = this.createCommandButton(
      'btn-touch',
      SHAPES_TOUCH,
      'Touch Pad',
      'Toggle On-Screen Touch Controls',
    );
    this.touchBtn.setAttribute('aria-pressed', 'false');

    this.snapshotBtn = this.createCommandButton(
      'btn-snapshot',
      SHAPES_CAMERA,
      'Snapshot PNG',
      'Capture Stage PNG Snapshot (F10)',
    );

    this.speedrunBtn = this.createCommandButton(
      'btn-speedrun',
      SHAPES_TIMER,
      'Speedrun Timer',
      'Toggle Speedrun Split Timer (F9)',
    );
    this.speedrunBtn.setAttribute('aria-pressed', 'false');

    this.inputHudBtn = this.createCommandButton(
      'btn-input-hud',
      SHAPES_KEYCAP,
      'Input HUD',
      'Toggle Live Input Keycap Overlay',
    );
    this.inputHudBtn.setAttribute('aria-pressed', 'false');

    this.perfHudBtn = this.createCommandButton(
      'btn-perf-hud',
      SHAPES_ACTIVITY,
      'FPS Meter',
      'Toggle FPS & Frame-Time HUD (F7)',
    );
    this.perfHudBtn.setAttribute('aria-pressed', 'false');

    this.trophyCardBtn = this.createCommandButton(
      'btn-trophy-card',
      SHAPES_TROPHY,
      'Trophy Card',
      'Preview & Export Shareable Completion Trophy Card PNG',
    );
    this.trophyCardBtn.classList.add('cmd-btn--gold');

    this.shortcutsBtn = this.createCommandButton(
      'btn-shortcuts',
      SHAPES_HELP,
      'Shortcuts (F1)',
      'Show Keyboard & Controller Shortcut Reference (F1 / ?)',
    );

    this.reloadBtn = this.createCommandButton(
      'btn-reload',
      SHAPES_RELOAD,
      'Reload Game',
      'Reload Flash Runtime',
    );
    this.reloadBtn.classList.add('cmd-btn--accent');
    this.reloadBtn.style.gridColumn = 'span 2';

    actionsGrid.append(
      this.fullscreenBtn,
      this.touchBtn,
      this.snapshotBtn,
      this.speedrunBtn,
      this.inputHudBtn,
      this.perfHudBtn,
      this.trophyCardBtn,
      this.shortcutsBtn,
      this.reloadBtn,
    );
    displaySection.append(qualityRow, actionsGrid);

    playPanel.append(
      this.playTelemetryBtn,
      viewportSection,
      atmosphereSection,
      audioSection,
      displaySection,
    );

    // Mountable slot panels for Trainer, Profiles, Controls, Codex
    const trainerPanelSlot = createEl('div', 'hub-panel');
    trainerPanelSlot.id = 'hub-panel-trainer';
    trainerPanelSlot.dataset.testid = 'hub-panel-trainer';
    trainerPanelSlot.setAttribute('role', 'tabpanel');
    trainerPanelSlot.setAttribute('aria-labelledby', 'hub-tab-trainer');
    trainerPanelSlot.hidden = true;

    const profilesPanelSlot = createEl('div', 'hub-panel');
    profilesPanelSlot.id = 'hub-panel-profiles';
    profilesPanelSlot.dataset.testid = 'hub-panel-profiles';
    profilesPanelSlot.setAttribute('role', 'tabpanel');
    profilesPanelSlot.setAttribute('aria-labelledby', 'hub-tab-profiles');
    profilesPanelSlot.hidden = true;

    const controlsPanelSlot = createEl('div', 'hub-panel');
    controlsPanelSlot.id = 'hub-panel-controls';
    controlsPanelSlot.dataset.testid = 'hub-panel-controls';
    controlsPanelSlot.setAttribute('role', 'tabpanel');
    controlsPanelSlot.setAttribute('aria-labelledby', 'hub-tab-controls');
    controlsPanelSlot.hidden = true;

    const codexPanelSlot = createEl('div', 'hub-panel');
    codexPanelSlot.id = 'hub-panel-codex';
    codexPanelSlot.dataset.testid = 'hub-panel-codex';
    codexPanelSlot.setAttribute('role', 'tabpanel');
    codexPanelSlot.setAttribute('aria-labelledby', 'hub-tab-codex');
    codexPanelSlot.hidden = true;

    this.hubPanels.set('play', playPanel);
    this.hubPanels.set('trainer', trainerPanelSlot);
    this.hubPanels.set('profiles', profilesPanelSlot);
    this.hubPanels.set('controls', controlsPanelSlot);
    this.hubPanels.set('codex', codexPanelSlot);

    this.hubBodyEl.append(
      playPanel,
      trainerPanelSlot,
      profilesPanelSlot,
      controlsPanelSlot,
      codexPanelSlot,
    );

    const hubFooter = createEl('footer', 'hub-footer');
    hubFooter.dataset.testid = 'hub-footer';
    const sponsorLink = document.createElement('a');
    sponsorLink.className = 'hub-footer-link';
    sponsorLink.href = 'https://anhducad1111.github.io';
    sponsorLink.target = '_blank';
    sponsorLink.rel = 'noopener noreferrer';
    sponsorLink.textContent = 'Duke Nguyen (anhducad1111)';
    hubFooter.append(
      createEl('span', undefined, 'Web Edition by '),
      sponsorLink,
      createEl('span', undefined, ' · Original game by SoulGame Studio'),
    );

    this.hubDrawerEl.append(hubHeader, this.hubTabsBarEl, this.hubBodyEl, hubFooter);

    // 4. Screen-Reader Live Announcer, Confirm Dialog & Toast Container
    this.srAnnouncerEl = createEl('div', 'sr-only');
    this.srAnnouncerEl.dataset.testid = 'sr-announcer';
    this.srAnnouncerEl.setAttribute('role', 'status');
    this.srAnnouncerEl.setAttribute('aria-live', 'polite');
    this.srAnnouncerEl.setAttribute('aria-atomic', 'true');

    this.confirmDialog = new ConfirmDialog();

    this.toastContainerEl = createEl('div', 'toast-container');
    this.toastContainerEl.dataset.testid = 'toast-container';
    this.toastContainerEl.setAttribute('aria-live', 'polite');
    this.toastContainerEl.setAttribute('aria-atomic', 'false');

    this.shellEl.append(
      this.stageViewportEl,
      this.floatingDockEl,
      this.hubBackdropEl,
      this.hubDrawerEl,
      this.srAnnouncerEl,
      this.confirmDialog.getElement(),
      this.toastContainerEl,
    );
    this.root.replaceChildren(this.shellEl);

    this.bindEvents();
    this.setLoading(true, 'Loading Rogue Soul 2...');
  }

  public getMountElement(): HTMLElement {
    return this.ruffleMountEl;
  }

  public getFullscreenTarget(): HTMLElement {
    return this.shellEl;
  }

  public setHubOpen(open: boolean): void {
    if (this.hubOpen === open) {
      return;
    }
    if (!open) {
      const activeEl = document.activeElement;
      if (
        (activeEl instanceof HTMLElement || activeEl instanceof SVGElement) &&
        this.hubDrawerEl.contains(activeEl)
      ) {
        activeEl.blur();
      }
    }
    this.hubOpen = open;
    this.hubBackdropEl.classList.toggle('is-open', open);
    this.hubBackdropEl.setAttribute('aria-hidden', String(!open));
    this.hubDrawerEl.classList.toggle('is-open', open);
    this.hubDrawerEl.setAttribute('aria-hidden', String(!open));
    this.menuFabEl.classList.toggle('is-open', open);
    this.menuFabEl.setAttribute('aria-expanded', String(open));
    this.renderOstMiniPlayer();
    this.announce(open ? 'Rogue Soul Hub opened.' : 'Rogue Soul Hub closed.');
    this.callbacks.onHubOpenChange(open);

    if (open) {
      window.requestAnimationFrame(() => {
        if (!this.destroyed && this.hubOpen && !this.confirmDialog.isOpen()) {
          this.hubTabButtons.get(this.activeHubTab)?.focus();
        }
      });
    }
  }

  public announce(message: string): void {
    const trimmed = message.trim();
    if (this.destroyed || trimmed.length === 0) {
      return;
    }
    this.srAnnouncerEl.textContent = '';
    window.requestAnimationFrame(() => {
      if (!this.destroyed) {
        this.srAnnouncerEl.textContent = trimmed;
      }
    });
  }

  public isHubOpen(): boolean {
    return this.hubOpen;
  }

  public setActiveHubTab(tab: HubTabId): void {
    const changed = this.activeHubTab !== tab;
    this.activeHubTab = tab;

    for (const [id, btn] of this.hubTabButtons.entries()) {
      const isSelected = id === tab;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
      btn.tabIndex = isSelected ? 0 : -1;
    }

    const tabIndex = HUB_TABS.findIndex((t) => t.id === tab);
    if (tabIndex >= 0) {
      this.hubTabsBarEl.style.setProperty('--hub-tab-index', String(tabIndex));
    }

    for (const [id, panel] of this.hubPanels.entries()) {
      panel.hidden = id !== tab;
    }

    this.hubBodyEl.scrollTop = 0;
    if (changed) {
      this.callbacks.onHubTabChange(tab);
    }
  }

  public getActiveHubTab(): HubTabId {
    return this.activeHubTab;
  }

  public setActiveGameDisplay(game: GameId): void {
    const changed = this.activeGame !== game;
    this.activeGame = game;
    this.shellEl.dataset.activeGame = game;
    const isRs1 = game === 'rs1';

    this.fabGameEl.textContent = isRs1 ? 'RS1' : 'RS2';

    this.switchRs1Btn.classList.toggle('is-active', isRs1);
    this.switchRs1Btn.setAttribute('aria-pressed', String(isRs1));
    this.switchRs2Btn.classList.toggle('is-active', !isRs1);
    this.switchRs2Btn.setAttribute('aria-pressed', String(!isRs1));

    if (changed) {
      this.announce(`Active game switched to ${isRs1 ? 'Rogue Soul 1' : 'Rogue Soul 2'}.`);
    }
  }

  public setActiveProfileDisplay(name: string): void {
    const trimmed = name.trim();
    this.fabProfileEl.textContent = trimmed;
    this.fabProfileEl.title = trimmed.length > 0 ? `Active profile: ${trimmed}` : '';
  }

  public setPlayTelemetry(info: PlayTelemetryInfo): void {
    const clampedPct = Math.max(0, Math.min(100, Math.round(info.progressPercent)));
    const spec = AVATAR_MEDALLION_STYLES[info.avatar] ?? AVATAR_MEDALLION_STYLES.rogue;
    const isRs1 = info.game === 'rs1';

    this.playTelemetryAvatarEl.textContent = spec.letter;
    this.playTelemetryAvatarEl.style.background = spec.bg;
    this.playTelemetryAvatarEl.style.borderColor = spec.border;
    this.playTelemetryAvatarEl.style.color = spec.color;

    this.playTelemetryNameEl.textContent = info.profileName;
    this.playTelemetryGameEl.textContent = isRs1 ? 'RS1' : 'RS2';
    this.playTelemetryGameEl.className = isRs1
      ? 'stat-pill stat-pill--crimson'
      : 'stat-pill stat-pill--gold';
    this.playTelemetryPctEl.textContent = `${clampedPct}%`;
    this.playTelemetryStatsEl.textContent = `${info.primaryStat} · ${info.secondaryStat}`;
    this.playTelemetryFillEl.style.width = `${clampedPct}%`;
  }

  public setCheatIndicator(active: boolean): void {
    this.fabCheatDotEl.classList.toggle('is-hidden', !active);
    this.fabCheatDotEl.title = active ? 'Trainer cheats active' : '';
  }

  public setTrainerPillState(state: TrainerPillState): void {
    this.trainerPillState = { ...state };
    this.renderTrainerPill();
  }

  public setOstMiniPlayerState(snapshot: OstPlaybackSnapshot | null): void {
    this.ostMiniState = snapshot && snapshot.active && snapshot.trackId !== null ? { ...snapshot } : null;
    this.renderOstMiniPlayer();
  }

  public confirm(opts: ConfirmDialogOptions): Promise<boolean> {
    return this.confirmDialog.confirm(opts);
  }

  public isConfirmOpen(): boolean {
    return this.confirmDialog.isOpen();
  }

  public dismissConfirm(): void {
    this.confirmDialog.cancel();
  }

  public setWidescreenDisplay(enabled: boolean, viewWidth?: number): void {
    this.widescreenBtn.classList.toggle('is-active', enabled);
    this.widescreenBtn.setAttribute('aria-pressed', String(enabled));
    this.classicBtn.classList.toggle('is-active', !enabled);
    this.classicBtn.setAttribute('aria-pressed', String(!enabled));
    this.stageFrameEl.classList.toggle('is-classic-43', !enabled);

    const resolvedWidth =
      viewWidth !== undefined && Number.isFinite(viewWidth) && viewWidth > 0
        ? Math.round(viewWidth)
        : enabled
          ? TRAINER_WIDESCREEN_VIEW_WIDTH
          : TRAINER_STANDARD_VIEW_WIDTH;

    this.viewportResBadgeEl.textContent = enabled
      ? `${resolvedWidth} × 600 Extended`
      : `${resolvedWidth} × 600 Classic 4:3`;
  }

  public setVolumeDisplay(volume: number, muted: boolean): void {
    const pct = muted ? 0 : Math.round(clampUnit(volume) * 100);
    const effectivelyMuted = muted || pct === 0;

    this.volumeSlider.value = String(pct);
    this.volumeReadout.textContent = `${pct}%`;

    this.muteBtn.classList.toggle('is-muted', effectivelyMuted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
    this.muteBtn.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
    this.muteBtn.replaceChildren(
      createSvgIcon(effectivelyMuted ? SHAPES_VOLUME_MUTED : SHAPES_VOLUME_ON),
    );
  }

  public setQualityDisplay(quality: RuffleQuality): void {
    this.qualitySelect.value = quality;
  }

  public setVisualFilter(preset: VisualFilterPreset): void {
    this.visualFilter = preset;
    this.ruffleMountEl.dataset.visualFilter = preset;
    this.stageVignetteEl.dataset.visualFilter = preset;

    for (const [id, btn] of this.visualFilterBtns.entries()) {
      const active = id === preset;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  public setAmbientVfxDisplay(enabled: boolean): void {
    this.setAmbientVfxIntensityDisplay(
      enabled ? (this.ambientVfxIntensity === 'off' ? 'subtle' : this.ambientVfxIntensity) : 'off',
    );
  }

  public setAmbientVfxIntensityDisplay(intensity: AmbientVfxIntensity): void {
    this.ambientVfxIntensity = intensity;
    for (const [id, btn] of this.ambientIntensityBtns.entries()) {
      const active = id === intensity;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  public setHighContrast(enabled: boolean): void {
    this.highContrast = enabled;
    if (enabled) {
      this.shellEl.dataset.contrast = 'high';
    } else {
      delete this.shellEl.dataset.contrast;
    }
    this.highContrastToggleBtn.classList.toggle('is-active', enabled);
    this.highContrastToggleBtn.setAttribute('aria-pressed', String(enabled));
    this.highContrastStateEl.textContent = enabled ? 'On' : 'Off';
  }

  public setUiSfxDisplay(enabled: boolean): void {
    this.uiSfxEnabled = enabled;
    this.uiSfxToggleBtn.classList.toggle('is-active', enabled);
    this.uiSfxToggleBtn.setAttribute('aria-pressed', String(enabled));
    this.uiSfxStateEl.textContent = enabled ? 'On' : 'Off';
  }

  public attachShortcutSheet(el: HTMLElement): void {
    if (this.shortcutSheetEl && this.shortcutSheetEl !== el) {
      this.shortcutSheetEl.remove();
    }
    this.shortcutSheetEl = el;
    this.shellEl.insertBefore(el, this.confirmDialog.getElement());
  }

  public attachAmbientVfx(canvas: HTMLElement): void {
    if (this.ambientVfxEl && this.ambientVfxEl !== canvas) {
      this.ambientVfxEl.remove();
    }
    this.ambientVfxEl = canvas;
    this.stageViewportEl.insertBefore(canvas, this.transitionCurtainEl);
  }

  public async playTransitionCurtain(
    label: string,
    work: () => Promise<void>,
  ): Promise<void> {
    if (this.destroyed) {
      await work();
      return;
    }

    const token = ++this.transitionToken;
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.transitionLabelEl.textContent = label;
    this.transitionCurtainEl.hidden = false;
    this.transitionCurtainEl.setAttribute('aria-hidden', 'false');

    if (reducedMotion) {
      this.transitionCurtainEl.classList.add('is-visible');
    } else {
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          if (!this.destroyed && token === this.transitionToken) {
            this.transitionCurtainEl.classList.add('is-visible');
          }
          resolve();
        });
      });
      await this.sleepTransition(180);
    }

    try {
      await work();
    } finally {
      if (!this.destroyed && token === this.transitionToken) {
        this.transitionCurtainEl.classList.remove('is-visible');
        if (!reducedMotion) {
          await this.sleepTransition(220);
        }
        if (!this.destroyed && token === this.transitionToken) {
          this.transitionCurtainEl.hidden = true;
          this.transitionCurtainEl.setAttribute('aria-hidden', 'true');
        }
      }
    }
  }

  public setTouchButtonActive(active: boolean): void {
    this.touchBtn.classList.toggle('is-active', active);
    this.touchBtn.setAttribute('aria-pressed', String(active));
  }

  public setSpeedrunButtonActive(active: boolean): void {
    this.speedrunBtn.classList.toggle('is-active', active);
    this.speedrunBtn.setAttribute('aria-pressed', String(active));
  }

  public setInputHudButtonActive(active: boolean): void {
    this.inputHudBtn.classList.toggle('is-active', active);
    this.inputHudBtn.setAttribute('aria-pressed', String(active));
  }

  public setPerfHudButtonActive(active: boolean): void {
    this.perfHudBtn.classList.toggle('is-active', active);
    this.perfHudBtn.setAttribute('aria-pressed', String(active));
  }

  public attachSpeedrunOverlay(el: HTMLElement): void {
    if (this.speedrunOverlayEl && this.speedrunOverlayEl !== el) {
      this.speedrunOverlayEl.remove();
    }
    this.speedrunOverlayEl = el;
    this.stageViewportEl.appendChild(el);
  }

  public attachInputOverlay(el: HTMLElement): void {
    if (this.inputOverlayEl && this.inputOverlayEl !== el) {
      this.inputOverlayEl.remove();
    }
    this.inputOverlayEl = el;
    this.stageViewportEl.appendChild(el);
  }

  public attachPerfOverlay(el: HTMLElement): void {
    if (this.perfOverlayEl && this.perfOverlayEl !== el) {
      this.perfOverlayEl.remove();
    }
    this.perfOverlayEl = el;
    this.stageViewportEl.appendChild(el);
  }

  public triggerShutterFlash(): void {
    if (this.destroyed) {
      return;
    }
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      return;
    }
    this.shutterFlashEl.classList.remove('is-flashing');
    void this.shutterFlashEl.offsetWidth;
    this.shutterFlashEl.classList.add('is-flashing');
    if (this.shutterFlashTimer !== null) {
      window.clearTimeout(this.shutterFlashTimer);
    }
    this.shutterFlashTimer = window.setTimeout(() => {
      this.shutterFlashTimer = null;
      if (!this.destroyed) {
        this.shutterFlashEl.classList.remove('is-flashing');
      }
    }, 200);
  }

  public triggerQuickSavePulse(): void {
    if (this.destroyed) {
      return;
    }
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      return;
    }
    this.menuFabEl.classList.remove('is-save-pulse');
    void this.menuFabEl.offsetWidth;
    this.menuFabEl.classList.add('is-save-pulse');
    if (this.savePulseTimer !== null) {
      window.clearTimeout(this.savePulseTimer);
    }
    this.savePulseTimer = window.setTimeout(() => {
      this.savePulseTimer = null;
      if (!this.destroyed) {
        this.menuFabEl.classList.remove('is-save-pulse');
      }
    }, 660);
  }

  public setGamepadConnected(connected: boolean): void {
    this.gamepadDotEl.classList.toggle('is-connected', connected);
    this.gamepadDotEl.title = connected ? 'Gamepad connected' : 'No gamepad connected';
    const controlsTabBtn = this.hubTabButtons.get('controls');
    if (controlsTabBtn) {
      controlsTabBtn.title = connected
        ? 'Controls & Gamepad (Controller connected)'
        : 'Controls & Gamepad';
    }
  }

  public attachTrainerPanel(el: HTMLElement): void {
    if (this.trainerPanelEl && this.trainerPanelEl !== el) {
      this.trainerPanelEl.remove();
    }
    this.trainerPanelEl = el;
    this.hubPanels.get('trainer')?.replaceChildren(el);
  }

  public attachProfilesPanel(el: HTMLElement): void {
    if (this.profilesPanelEl && this.profilesPanelEl !== el) {
      this.profilesPanelEl.remove();
    }
    this.profilesPanelEl = el;
    this.hubPanels.get('profiles')?.replaceChildren(el);
  }

  public attachControlsPanel(el: HTMLElement): void {
    if (this.controlsPanelEl && this.controlsPanelEl !== el) {
      this.controlsPanelEl.remove();
    }
    this.controlsPanelEl = el;
    this.hubPanels.get('controls')?.replaceChildren(el);
  }

  public attachCodexPanel(el: HTMLElement): void {
    if (this.codexPanelEl && this.codexPanelEl !== el) {
      this.codexPanelEl.remove();
    }
    this.codexPanelEl = el;
    el.style.position = 'static';
    el.style.width = '100%';
    this.hubPanels.get('codex')?.replaceChildren(el);
  }

  public attachTouchOverlay(el: HTMLElement): void {
    if (this.touchOverlayEl && this.touchOverlayEl !== el) {
      this.touchOverlayEl.remove();
    }
    this.touchOverlayEl = el;
    this.stageViewportEl.appendChild(el);
  }

  public setLoading(loading: boolean, message = 'Loading Rogue Soul 2...'): void {
    const token = ++this.loadingToken;
    if (this.loadingFadeTimer !== null) {
      window.clearTimeout(this.loadingFadeTimer);
      this.loadingFadeTimer = null;
    }

    if (!loading) {
      if (this.stageOverlayEl.hidden) {
        return;
      }
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        this.stageOverlayEl.classList.remove('is-fading-out');
        this.stageOverlayEl.hidden = true;
        this.stageOverlayEl.replaceChildren();
        return;
      }
      this.stageOverlayEl.classList.add('is-fading-out');
      this.loadingFadeTimer = window.setTimeout(() => {
        this.loadingFadeTimer = null;
        if (!this.destroyed && token === this.loadingToken) {
          this.stageOverlayEl.classList.remove('is-fading-out');
          this.stageOverlayEl.hidden = true;
          this.stageOverlayEl.replaceChildren();
        }
      }, 220);
      return;
    }

    this.stageOverlayEl.classList.remove('is-fading-out');
    const bootCard = createEl('div', 'stage-boot-card');
    bootCard.dataset.testid = 'stage-boot-card';

    const crestWrap = createEl('div', 'stage-boot-crest');
    crestWrap.setAttribute('aria-hidden', 'true');
    crestWrap.appendChild(createSvgIcon(SHAPES_BOOT_CREST));

    const gameHeading = message.includes('Rogue Soul 1') ? 'Rogue Soul 1' : 'Rogue Soul 2';
    const titleEl = createEl('div', 'stage-boot-title', gameHeading);
    const statusText = createEl('div', 'stage-status-text', message);

    const barTrack = createEl('div', 'stage-boot-bar');
    barTrack.setAttribute('aria-hidden', 'true');
    barTrack.appendChild(createEl('div', 'stage-boot-bar-fill'));

    bootCard.append(crestWrap, titleEl, statusText, barTrack);
    this.stageOverlayEl.replaceChildren(bootCard);
    this.stageOverlayEl.hidden = false;
  }

  public setError(message: string): void {
    this.loadingToken += 1;
    if (this.loadingFadeTimer !== null) {
      window.clearTimeout(this.loadingFadeTimer);
      this.loadingFadeTimer = null;
    }
    this.stageOverlayEl.classList.remove('is-fading-out');
    const card = createEl('div', 'stage-error-card');
    card.dataset.testid = 'stage-error-card';

    const heading = createEl('div', 'section-heading', 'Runtime Load Failed');

    const detail = createEl('p', undefined, message);
    detail.style.margin = '0 0 14px';
    detail.style.fontSize = '13px';

    const retryBtn = createEl('button', 'btn btn-primary', 'Retry');
    retryBtn.type = 'button';
    retryBtn.dataset.testid = 'btn-retry-load';
    retryBtn.addEventListener('click', () => {
      retryBtn.blur();
      this.callbacks.onReloadGame();
    });

    card.append(heading, detail, retryBtn);
    this.stageOverlayEl.replaceChildren(card);
    this.stageOverlayEl.hidden = false;
  }

  public showToast(message: string, variant: ToastVariant = 'info'): void {
    while (this.toastContainerEl.childElementCount >= MAX_VISIBLE_TOASTS) {
      this.evictToast(this.toastContainerEl.firstElementChild);
    }

    const toast = createEl('div', `toast toast--${variant}`);
    toast.dataset.testid = 'toast';
    toast.style.setProperty('--toast-duration', `${TOAST_DURATION_MS}ms`);

    const toastMsg = createEl('span', 'toast-message', message);
    const toastProgress = createEl('span', 'toast-progress');
    toastProgress.setAttribute('aria-hidden', 'true');
    toast.append(toastMsg, toastProgress);

    this.toastContainerEl.appendChild(toast);

    window.requestAnimationFrame(() => {
      if (toast.isConnected) {
        toast.classList.add('is-visible');
      }
    });

    const hideTimer = window.setTimeout(() => {
      this.toastTimers.delete(toast);
      toast.classList.remove('is-visible');

      const removeTimer = window.setTimeout(() => {
        this.toastTimers.delete(toast);
        toast.remove();
      }, TOAST_EXIT_MS);

      this.toastTimers.set(toast, removeTimer);
    }, TOAST_DURATION_MS);

    this.toastTimers.set(toast, hideTimer);
  }

  public destroy(): void {
    this.destroyed = true;
    this.transitionToken += 1;
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    this.hubTabsBarEl.removeEventListener('keydown', this.handleHubTabsKeyDown);

    for (const timerId of this.toastTimers.values()) {
      window.clearTimeout(timerId);
    }
    this.toastTimers.clear();

    for (const timerId of this.transitionTimers) {
      window.clearTimeout(timerId);
    }
    this.transitionTimers.clear();

    if (this.loadingFadeTimer !== null) {
      window.clearTimeout(this.loadingFadeTimer);
      this.loadingFadeTimer = null;
    }

    if (this.shutterFlashTimer !== null) {
      window.clearTimeout(this.shutterFlashTimer);
      this.shutterFlashTimer = null;
    }

    if (this.savePulseTimer !== null) {
      window.clearTimeout(this.savePulseTimer);
      this.savePulseTimer = null;
    }

    this.confirmDialog.destroy();

    this.ambientVfxEl?.remove();
    this.ambientVfxEl = null;

    this.speedrunOverlayEl?.remove();
    this.speedrunOverlayEl = null;

    this.inputOverlayEl?.remove();
    this.inputOverlayEl = null;

    this.perfOverlayEl?.remove();
    this.perfOverlayEl = null;

    this.shortcutSheetEl?.remove();
    this.shortcutSheetEl = null;

    this.touchOverlayEl?.remove();
    this.touchOverlayEl = null;

    this.trainerPanelEl?.remove();
    this.trainerPanelEl = null;

    this.profilesPanelEl?.remove();
    this.profilesPanelEl = null;

    this.controlsPanelEl?.remove();
    this.controlsPanelEl = null;

    this.codexPanelEl?.remove();
    this.codexPanelEl = null;

    this.shellEl.remove();
  }

  private bindEvents(): void {
    this.menuFabEl.addEventListener('click', () => {
      this.menuFabEl.blur();
      this.setHubOpen(!this.hubOpen);
    });

    this.ostMiniOpenBtn.addEventListener('click', () => {
      this.ostMiniOpenBtn.blur();
      this.setActiveHubTab('codex');
      this.setHubOpen(true);
      if (this.callbacks.onOstMiniOpen) {
        this.callbacks.onOstMiniOpen();
      } else {
        this.callbacks.onOpenHubTab?.('codex');
      }
    });

    this.ostMiniToggleBtn.addEventListener('click', (event: MouseEvent) => {
      event.stopPropagation();
      this.ostMiniToggleBtn.blur();
      this.callbacks.onOstMiniToggle?.();
    });

    this.ostMiniNextBtn.addEventListener('click', (event: MouseEvent) => {
      event.stopPropagation();
      this.ostMiniNextBtn.blur();
      this.callbacks.onOstMiniNext?.();
    });

    this.ostMiniStopBtn.addEventListener('click', (event: MouseEvent) => {
      event.stopPropagation();
      this.ostMiniStopBtn.blur();
      this.callbacks.onOstMiniStop?.();
    });

    this.trainerPillOpenBtn.addEventListener('click', () => {
      this.trainerPillOpenBtn.blur();
      this.setActiveHubTab('trainer');
      this.setHubOpen(true);
      this.callbacks.onOpenHubTab?.('trainer');
    });

    this.trainerPillCollapseBtn.addEventListener('click', (event: MouseEvent) => {
      event.stopPropagation();
      this.trainerPillCollapseBtn.blur();
      this.trainerPillCollapsed = !this.trainerPillCollapsed;
      this.renderTrainerPill();
    });

    this.hubBackdropEl.addEventListener('click', () => {
      this.setHubOpen(false);
    });

    this.hubCloseBtn.addEventListener('click', () => {
      this.hubCloseBtn.blur();
      this.setHubOpen(false);
    });

    this.switchRs1Btn.addEventListener('click', () => {
      this.switchRs1Btn.blur();
      if (this.activeGame !== 'rs1') {
        this.callbacks.onSwitchGame('rs1');
      }
    });

    this.switchRs2Btn.addEventListener('click', () => {
      this.switchRs2Btn.blur();
      if (this.activeGame !== 'rs2') {
        this.callbacks.onSwitchGame('rs2');
      }
    });

    this.widescreenBtn.addEventListener('click', () => {
      this.widescreenBtn.blur();
      this.callbacks.onWidescreenChange(true);
    });

    this.playTelemetryBtn.addEventListener('click', () => {
      this.playTelemetryBtn.blur();
      this.setActiveHubTab('profiles');
      this.callbacks.onOpenHubTab?.('profiles');
    });

    this.classicBtn.addEventListener('click', () => {
      this.classicBtn.blur();
      this.callbacks.onWidescreenChange(false);
    });

    this.highContrastToggleBtn.addEventListener('click', () => {
      this.highContrastToggleBtn.blur();
      const next = !this.highContrast;
      this.setHighContrast(next);
      this.callbacks.onHighContrastChange?.(next);
      this.announce(`High contrast mode ${next ? 'enabled' : 'disabled'}.`);
    });

    this.muteBtn.addEventListener('click', () => {
      this.muteBtn.blur();
      this.callbacks.onMuteToggle();
    });

    this.uiSfxToggleBtn.addEventListener('click', () => {
      this.uiSfxToggleBtn.blur();
      const next = !this.uiSfxEnabled;
      this.setUiSfxDisplay(next);
      this.callbacks.onUiSfxChange?.(next);
      this.announce(`UI sound effects ${next ? 'enabled' : 'disabled'}.`);
    });

    this.volumeSlider.addEventListener('input', () => {
      const raw = Number(this.volumeSlider.value);
      this.callbacks.onVolumeChange(clampUnit(raw / 100));
    });

    this.volumeSlider.addEventListener('change', () => {
      this.volumeSlider.blur();
    });

    this.qualitySelect.addEventListener('change', () => {
      const selected = this.qualitySelect.value;
      this.qualitySelect.blur();
      if (isRuffleQuality(selected)) {
        this.callbacks.onQualityChange(selected);
      }
    });

    this.fullscreenBtn.addEventListener('click', () => {
      this.fullscreenBtn.blur();
      this.callbacks.onToggleFullscreen();
    });

    this.touchBtn.addEventListener('click', () => {
      this.touchBtn.blur();
      this.callbacks.onToggleTouch();
    });

    this.snapshotBtn.addEventListener('click', () => {
      this.snapshotBtn.blur();
      this.callbacks.onCaptureSnapshot?.();
    });

    this.speedrunBtn.addEventListener('click', () => {
      this.speedrunBtn.blur();
      this.callbacks.onToggleSpeedrun?.();
    });

    this.inputHudBtn.addEventListener('click', () => {
      this.inputHudBtn.blur();
      this.callbacks.onToggleInputHud?.();
    });

    this.perfHudBtn.addEventListener('click', () => {
      this.perfHudBtn.blur();
      this.callbacks.onTogglePerfHud?.();
    });

    this.trophyCardBtn.addEventListener('click', () => {
      this.trophyCardBtn.blur();
      this.callbacks.onExportTrophyCard?.();
    });

    this.shortcutsBtn.addEventListener('click', () => {
      this.shortcutsBtn.blur();
      this.callbacks.onToggleShortcutSheet?.();
    });

    this.reloadBtn.addEventListener('click', () => {
      this.reloadBtn.blur();
      this.callbacks.onReloadGame();
    });

    this.stageViewportEl.addEventListener('click', (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !this.stageOverlayEl.hidden && this.stageOverlayEl.contains(target)) {
        return;
      }
      if (
        target &&
        !this.transitionCurtainEl.hidden &&
        this.transitionCurtainEl.contains(target)
      ) {
        return;
      }
      if (target && this.touchOverlayEl && this.touchOverlayEl.contains(target)) {
        return;
      }
      if (target && this.speedrunOverlayEl && this.speedrunOverlayEl.contains(target)) {
        return;
      }
      this.callbacks.onStageClick();
    });

    document.addEventListener('fullscreenchange', this.handleFullscreenChange);
    this.hubTabsBarEl.addEventListener('keydown', this.handleHubTabsKeyDown);
  }

  private renderTrainerPill(): void {
    const s = this.trainerPillState;
    const chips: string[] = [];
    if (s.godMode) {
      chips.push('GOD');
    }
    if (s.infiniteAmmo) {
      chips.push('AMMO');
    }
    if (s.infiniteStamina) {
      chips.push('GLIDE');
    }
    if (Math.abs(s.scrollTempo - TRAINER_DEFAULT_SCROLL_TEMPO) >= 0.025) {
      chips.push(`${s.scrollTempo.toFixed(2).replace(/0$/, '')}×`);
    }
    if (s.fps !== TRAINER_DEFAULT_FPS) {
      chips.push(`${s.fps} FPS`);
    }

    const shouldShow = s.visible && chips.length > 0;
    this.trainerPillEl.hidden = !shouldShow;
    if (!shouldShow) {
      return;
    }

    this.trainerPillEl.classList.toggle('is-collapsed', this.trainerPillCollapsed);
    this.trainerPillCollapseBtn.textContent = this.trainerPillCollapsed ? '+' : '−';
    this.trainerPillCollapseBtn.title = this.trainerPillCollapsed
      ? 'Expand active trainer mods'
      : 'Collapse trainer status chip';
    this.trainerPillCollapseBtn.setAttribute(
      'aria-label',
      this.trainerPillCollapsed ? 'Expand trainer status chip' : 'Collapse trainer status chip',
    );
    this.trainerPillCollapseBtn.setAttribute('aria-expanded', String(!this.trainerPillCollapsed));

    this.trainerPillBadgesEl.replaceChildren();
    if (this.trainerPillCollapsed) {
      this.trainerPillBadgesEl.appendChild(
        createEl('span', 'trainer-pill-chip trainer-pill-chip--summary', `${chips.length} Mod${chips.length === 1 ? '' : 's'}`),
      );
    } else {
      for (const chip of chips) {
        const cls =
          chip === 'GOD' ? 'trainer-pill-chip trainer-pill-chip--crimson' : 'trainer-pill-chip';
        this.trainerPillBadgesEl.appendChild(createEl('span', cls, chip));
      }
    }
  }

  private renderOstMiniPlayer(): void {
    const state = this.ostMiniState;
    const shouldShow = !this.hubOpen && state !== null && state.active && state.trackId !== null;
    this.ostMiniEl.hidden = !shouldShow;
    if (!shouldShow || state === null) {
      return;
    }

    this.ostMiniEl.classList.toggle('is-playing', state.playing);
    this.ostMiniEl.dataset.ostGame = state.game;
    this.ostMiniGameEl.textContent = state.game === 'rs1' ? 'RS1' : 'RS2';
    this.ostMiniTitleEl.textContent = state.title;
    this.ostMiniOpenBtn.title = `${state.title} (${state.playing ? 'Playing' : 'Paused'}) — click to open OST Jukebox`;

    this.ostMiniToggleBtn.replaceChildren(
      createSvgIcon(state.playing ? SHAPES_OST_PAUSE : SHAPES_OST_PLAY),
    );
    const toggleLabel = state.playing ? 'Pause OST' : 'Resume OST';
    this.ostMiniToggleBtn.title = toggleLabel;
    this.ostMiniToggleBtn.setAttribute('aria-label', toggleLabel);
    this.ostMiniToggleBtn.setAttribute('aria-pressed', String(state.playing));
  }

  private sleepTransition(ms: number): Promise<void> {
    if (ms <= 0 || this.destroyed) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const id = window.setTimeout(() => {
        this.transitionTimers.delete(id);
        resolve();
      }, ms);
      this.transitionTimers.add(id);
    });
  }

  private evictToast(toast: Element | null): void {
    if (toast instanceof HTMLElement) {
      const timerId = this.toastTimers.get(toast);
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
        this.toastTimers.delete(toast);
      }
    }
    toast?.remove();
  }

  private createCommandButton(
    testId: string,
    iconShapes: readonly SvgShapeSpec[],
    label: string,
    title: string,
  ): HTMLButtonElement {
    const button = createEl('button', 'cmd-btn');
    button.type = 'button';
    button.dataset.testid = testId;
    button.title = title;
    button.append(createSvgIcon(iconShapes), createEl('span', undefined, label));
    return button;
  }
}
