/**
 * Ruffle WebAssembly Dual-Game Runtime Adapter for Rogue Soul 1 & 2.
 *
 * Isolates all interactions with `window.RufflePlayer` and the `<ruffle-player>`
 * custom element from application UI and domain logic, including true full-viewport
 * widescreen `NO_SCALE` configuration, dynamic SWF switching, and live
 * `ExternalInterface` trainer bridging.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type RuffleQuality = 'low' | 'medium' | 'high' | 'best';

export type RuffleScaleMode = 'showAll' | 'exactFit' | 'noBorder' | 'noScale';

export interface RuffleConfig {
  publicPath?: string;
  autoplay?: 'on' | 'off' | 'auto';
  unmuteOverlay?: 'visible' | 'hidden';
  scale?: RuffleScaleMode;
  salign?: string;
  letterbox?: 'on' | 'off' | 'fullscreen';
  backgroundColor?: string | null;
  forceScale?: boolean;
  forceAlign?: boolean;
  frameRate?: number | null;
  quality?: RuffleQuality;
  allowScriptAccess?: boolean;
  contextMenu?: 'on' | 'rightClickOnly' | 'off';
  openUrlMode?: 'allow' | 'confirm' | 'deny';
  splashScreen?: boolean;
  logLevel?: 'error' | 'warn' | 'info' | 'debug' | 'trace';
  preferredRenderer?: 'wgpu-webgl' | 'webgpu' | 'webgl' | 'canvas' | null;
  [key: string]: unknown;
}

export interface RuffleLoadOptions extends RuffleConfig {
  url: string;
}

export interface RufflePlayerV1Api {
  load(options: string | RuffleLoadOptions): Promise<void>;
  reload(): Promise<void>;
  callExternalInterface?: (name: string, ...args: unknown[]) => unknown;
  volume: number;
  config?: RuffleConfig;
  readonly loadedConfig?: RuffleConfig | null;
  readonly isFullscreen?: boolean;
  readonly fullscreenEnabled?: boolean;
  requestFullscreen?: () => void;
  enterFullscreen?: () => void;
  exitFullscreen?: () => void;
  setFullscreen?: (isFull: boolean) => void;
}

export interface RufflePlayerElement extends HTMLElement {
  ruffle(version?: number): RufflePlayerV1Api;
  load?: (options: string | RuffleLoadOptions) => Promise<void>;
  reload?: () => Promise<void>;
  volume: number;
  config?: RuffleConfig;
  readonly isFullscreen?: boolean;
  enterFullscreen?: () => void;
  exitFullscreen?: () => void;
  setFullscreen?: (isFull: boolean) => void;
}

export interface RuffleSource {
  createPlayer(): RufflePlayerElement;
}

export interface RufflePublicAPI {
  config?: RuffleConfig;
  newest?: () => RuffleSource;
}

export interface RuntimeCallbacks {
  onReady?: () => void;
  onError?: (error: Error) => void;
  onVolumeChange?: (volume: number, muted: boolean) => void;
}

export interface SyntheticKeyboardEvent extends KeyboardEvent {
  readonly __rs2Synthetic?: boolean;
}

declare global {
  interface Window {
    RufflePlayer?: RufflePublicAPI;
  }
}

export const SYNTHETIC_KEY_MARKER = '__rs2Synthetic' as const;

export const RUNTIME_AUDIO_STORAGE_KEY = 'rs2_web_runtime_audio_v1' as const;

/**
 * Default player volume (0.85) prevents clipping caused by AS3 `Settings.volumeMax = 1.5`.
 */
export const DEFAULT_RUNTIME_VOLUME = 0.85;

export const DEFAULT_RUFFLE_CONFIG: Readonly<RuffleConfig> = Object.freeze({
  publicPath: './ruffle/',
  autoplay: 'on',
  unmuteOverlay: 'visible',
  scale: 'noScale',
  salign: 'tl',
  letterbox: 'off',
  backgroundColor: '#0a0908',
  forceScale: false,
  forceAlign: false,
  frameRate: null,
  quality: 'high',
  allowScriptAccess: true,
  contextMenu: 'rightClickOnly',
  openUrlMode: 'confirm',
  splashScreen: false,
  logLevel: 'warn',
  preferredRenderer: null,
});

/**
 * Returns true if the given event was dispatched by `RogueSoulRuntime.dispatchSyntheticKey`.
 */
export function isSyntheticKeyEvent(event: Event): boolean {
  return Boolean((event as SyntheticKeyboardEvent)[SYNTHETIC_KEY_MARKER]);
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_RUNTIME_VOLUME;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function toError(reason: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  return new Error(typeof reason === 'string' ? reason : String(reason));
}

interface TrainerHostElement extends RufflePlayerElement {
  rsTrainer?: (...args: unknown[]) => unknown;
}

export class RogueSoulRuntime {
  private readonly container: HTMLElement;
  private swfUrl: string;
  private readonly callbacks: RuntimeCallbacks;

  private player: RufflePlayerElement | null = null;
  private volume: number = DEFAULT_RUNTIME_VOLUME;
  private preMuteVolume: number = DEFAULT_RUNTIME_VOLUME;
  private muted = false;
  private quality: RuffleQuality = 'high';
  private destroyed = false;
  private focusRafId: number | null = null;

  public constructor(
    container: HTMLElement,
    swfUrl: string,
    callbacks: RuntimeCallbacks = {},
  ) {
    this.container = container;
    this.swfUrl = swfUrl;
    this.callbacks = callbacks;

    this.loadPersistedAudioState();
    this.applyGlobalConfig();
  }

  public async mount(): Promise<void> {
    this.destroyed = false;
    this.unmountPlayer();

    const ruffleGlobal = window.RufflePlayer;
    if (!ruffleGlobal || typeof ruffleGlobal.newest !== 'function') {
      const error = new Error(
        'Ruffle runtime is not available on window.RufflePlayer. Verify ./ruffle/ruffle.js loaded before mounting.',
      );
      this.callbacks.onError?.(error);
      throw error;
    }

    this.applyGlobalConfig();

    const source = ruffleGlobal.newest();
    const player = source.createPlayer();
    player.removeAttribute('width');
    player.removeAttribute('height');
    player.style.display = 'block';
    player.style.width = '100%';
    player.style.height = '100%';
    const config = this.buildConfig();
    player.config = config;

    this.container.appendChild(player);
    this.player = player;
    this.applyPlayerVolume();

    const loadOptions: RuffleLoadOptions = {
      ...config,
      url: this.swfUrl,
    };

    try {
      const api = this.getPlayerApi(player);
      if (api) {
        await api.load(loadOptions);
      } else if (typeof player.load === 'function') {
        await player.load(loadOptions);
      } else {
        throw new Error('Ruffle player instance does not expose a load() method.');
      }

      if (this.destroyed || this.player !== player) {
        return;
      }

      this.applyPlayerVolume();
      this.callbacks.onVolumeChange?.(this.getVolume(), this.isMuted());
      this.focus();
      this.callbacks.onReady?.();
    } catch (reason: unknown) {
      if (this.destroyed || this.player !== player) {
        return;
      }
      const error = toError(reason);
      this.unmountPlayer();
      this.callbacks.onError?.(error);
      throw error;
    }
  }

  /**
   * Unmounts the current `<ruffle-player>` and mounts a fresh instance so Flash
   * reloads SharedObjects from `localStorage` and picks up updated config options.
   */
  public async reload(): Promise<void> {
    this.unmountPlayer();
    await this.mount();
  }

  public getSwfUrl(): string {
    return this.swfUrl;
  }

  /**
   * Switches the active SWF movie by cleanly destroying the existing player
   * instance and mounting the new SWF URL.
   */
  public async switchSwf(newSwfUrl: string): Promise<void> {
    this.swfUrl = newSwfUrl;
    this.destroy();
    await this.mount();
  }

  /**
   * Returns true only after Ruffle has exposed the AS3 `ExternalInterface`
   * callback (`rsTrainer`) on the `<ruffle-player>` host element.
   */
  public hasTrainerBridge(): boolean {
    if (!this.player || !this.player.isConnected) {
      return false;
    }
    return typeof (this.player as TrainerHostElement).rsTrainer === 'function';
  }

  /**
   * Invokes the live AS3 `ExternalInterface` trainer callback (`rsTrainer`) on
   * the active Ruffle player without emitting unknown-interface warnings before
   * AS3 registers the callback.
   */
  public callTrainer(action: string, arg?: string | number | boolean): string | null {
    if (!this.hasTrainerBridge() || !this.player) {
      return null;
    }

    const args: unknown[] = arg !== undefined ? [action, arg] : [action];

    try {
      const api = this.getPlayerApi(this.player);
      if (api && typeof api.callExternalInterface === 'function') {
        const res = api.callExternalInterface('rsTrainer', ...args);
        return typeof res === 'string' ? res : null;
      }
    } catch {
      // Fall through to direct element callback property if V1 API invocation fails.
    }

    try {
      const host = this.player as TrainerHostElement;
      if (typeof host.rsTrainer === 'function') {
        const res = host.rsTrainer(...args);
        return typeof res === 'string' ? res : null;
      }
    } catch {
      return null;
    }

    return null;
  }

  public isTrainerReady(): boolean {
    return this.hasTrainerBridge() && this.callTrainer('getState') !== null;
  }

  public setVolume(vol: number): void {
    const clamped = clampUnit(vol);

    if (clamped === 0) {
      if (this.volume > 0) {
        this.preMuteVolume = this.volume;
      }
      this.volume = 0;
      this.muted = true;
    } else {
      this.volume = clamped;
      this.preMuteVolume = clamped;
      this.muted = false;
    }

    this.persistAudioState();
    this.applyPlayerVolume();
    this.callbacks.onVolumeChange?.(this.getVolume(), this.isMuted());
  }

  public toggleMute(persist = true): boolean {
    if (this.muted) {
      this.muted = false;
      this.volume = this.preMuteVolume > 0 ? this.preMuteVolume : DEFAULT_RUNTIME_VOLUME;
    } else {
      if (this.volume > 0) {
        this.preMuteVolume = this.volume;
      }
      this.muted = true;
    }

    if (persist) {
      this.persistAudioState();
    }
    this.applyPlayerVolume();
    this.callbacks.onVolumeChange?.(this.getVolume(), this.isMuted());
    return this.muted;
  }

  public getVolume(): number {
    return this.muted ? 0 : this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Updates Ruffle rendering quality in config.
   *
   * Self-hosted Ruffle applies `quality` during SWF instance creation (`load()`),
   * so updating config does not live-mutate an already loaded movie.
   * Pass `autoReload = true` to immediately reload the SWF with the new quality.
   *
   * @returns `true` if a reload was initiated to apply the quality immediately; `false` if deferred.
   */
  public setQuality(quality: RuffleQuality, autoReload = false): boolean {
    this.quality = quality;
    this.applyGlobalConfig();

    if (this.player) {
      this.player.config = {
        ...(this.player.config ?? {}),
        quality,
      };
    }

    if (autoReload && this.player !== null) {
      void this.reload();
      return true;
    }

    return false;
  }

  public getQuality(): RuffleQuality {
    return this.quality;
  }

  public async toggleFullscreen(targetEl?: HTMLElement): Promise<void> {
    const api = this.player ? this.getPlayerApi(this.player) : null;

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore browser fullscreen exit rejections (e.g. concurrent transition).
      }
      this.focus();
      return;
    }

    if (api?.isFullscreen || this.player?.isFullscreen) {
      if (typeof api?.exitFullscreen === 'function') {
        api.exitFullscreen();
      } else if (typeof this.player?.exitFullscreen === 'function') {
        this.player.exitFullscreen();
      }
      this.focus();
      return;
    }

    const fsTarget = targetEl ?? this.container;
    if (typeof fsTarget.requestFullscreen === 'function') {
      try {
        await fsTarget.requestFullscreen();
        this.focus();
        return;
      } catch {
        // Fall through to Ruffle's internal fullscreen API if standard request fails.
      }
    }

    if (typeof api?.requestFullscreen === 'function') {
      api.requestFullscreen();
    } else if (typeof api?.enterFullscreen === 'function') {
      api.enterFullscreen();
    } else if (typeof this.player?.enterFullscreen === 'function') {
      this.player.enterFullscreen();
    }

    this.focus();
  }

  public focus(): void {
    if (this.destroyed || !this.player || !this.player.isConnected || document.hidden) {
      return;
    }

    this.cancelPendingFocus();
    const targetPlayer = this.player;
    this.focusPlayerElements(targetPlayer);

    if (
      document.activeElement !== targetPlayer &&
      typeof window.requestAnimationFrame === 'function'
    ) {
      this.focusRafId = window.requestAnimationFrame(() => {
        this.focusRafId = null;
        if (
          this.destroyed ||
          document.hidden ||
          this.player !== targetPlayer ||
          !targetPlayer.isConnected
        ) {
          return;
        }
        this.focusPlayerElements(targetPlayer);
      });
    }
  }

  /**
   * Dispatches a synthetic keyboard event marked with non-enumerable `__rs2Synthetic = true`
   * so global key interceptors ignore it while Ruffle receives standard key/code/keyCode values.
   */
  public dispatchSyntheticKey(
    type: 'keydown' | 'keyup',
    keyCode: number,
    code: string,
    key: string,
  ): void {
    const event = new KeyboardEvent(type, {
      key,
      code,
      keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true,
      composed: true,
    });

    Object.defineProperty(event, 'keyCode', {
      value: keyCode,
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(event, 'which', {
      value: keyCode,
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(event, SYNTHETIC_KEY_MARKER, {
      value: true,
      configurable: false,
      enumerable: false,
      writable: false,
    });

    const shadowCanvas = this.player?.shadowRoot?.querySelector('canvas') ?? null;
    const target: EventTarget = shadowCanvas ?? this.player ?? window;
    target.dispatchEvent(event);
  }

  public isMounted(): boolean {
    return this.player !== null && this.player.isConnected;
  }

  public getPlayerElement(): RufflePlayerElement | null {
    return this.player;
  }

  /**
   * Captures the active Ruffle shadow-root `<canvas>` as a PNG Blob inside
   * `requestAnimationFrame` for WebGL/WebGPU readback reliability.
   * Returns `null` safely if unmounted, hidden, or readback is unavailable.
   */
  public async captureSnapshotPng(): Promise<Blob | null> {
    if (this.destroyed || !this.player || !this.player.isConnected || document.hidden) {
      return null;
    }

    const targetPlayer = this.player;

    const readCanvasBlob = (): Promise<Blob | null> =>
      new Promise<Blob | null>((resolve) => {
        if (this.destroyed || this.player !== targetPlayer || !targetPlayer.isConnected) {
          resolve(null);
          return;
        }

        const shadowCanvas =
          targetPlayer.shadowRoot?.querySelector('canvas') ??
          targetPlayer.querySelector('canvas') ??
          null;

        if (
          !(shadowCanvas instanceof HTMLCanvasElement) ||
          shadowCanvas.width === 0 ||
          shadowCanvas.height === 0
        ) {
          resolve(null);
          return;
        }

        try {
          shadowCanvas.toBlob((blob) => {
            resolve(blob);
          }, 'image/png');
        } catch {
          resolve(null);
        }
      });

    if (typeof window.requestAnimationFrame === 'function') {
      return new Promise<Blob | null>((resolve) => {
        window.requestAnimationFrame(() => {
          void readCanvasBlob().then(resolve);
        });
      });
    }

    return readCanvasBlob();
  }

  public destroy(): void {
    this.destroyed = true;
    this.cancelPendingFocus();
    this.unmountPlayer();
  }

  private resolvePublicPath(): string | undefined {
    const existingPublicPath = window.RufflePlayer?.config?.publicPath;
    const rawPath =
      typeof existingPublicPath === 'string' && existingPublicPath.length > 0
        ? existingPublicPath
        : DEFAULT_RUFFLE_CONFIG.publicPath;

    if (typeof rawPath !== 'string' || rawPath.length === 0) {
      return rawPath;
    }

    const protocol = window.location?.protocol ?? '';
    if (
      (protocol === 'http:' || protocol === 'https:') &&
      typeof window.location?.href === 'string' &&
      window.location.href.length > 0
    ) {
      try {
        return new URL(rawPath, window.location.href).href;
      } catch {
        return rawPath;
      }
    }

    return rawPath;
  }

  private buildConfig(): RuffleConfig {
    return {
      ...DEFAULT_RUFFLE_CONFIG,
      publicPath: this.resolvePublicPath(),
      quality: this.quality,
    };
  }

  private applyGlobalConfig(): void {
    const ruffleGlobal: RufflePublicAPI = window.RufflePlayer ?? {};
    window.RufflePlayer = ruffleGlobal;

    const existingConfig = ruffleGlobal.config ?? {};
    ruffleGlobal.config = {
      ...existingConfig,
      ...this.buildConfig(),
    };
  }

  private getPlayerApi(player: RufflePlayerElement): RufflePlayerV1Api | null {
    if (typeof player.ruffle === 'function') {
      return player.ruffle(1);
    }
    return null;
  }

  private loadPersistedAudioState(): void {
    try {
      const raw = window.localStorage.getItem(RUNTIME_AUDIO_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return;
      }
      const rec = parsed as Record<string, unknown>;
      if (typeof rec.preMuteVolume === 'number' && Number.isFinite(rec.preMuteVolume)) {
        const clampedPre = clampUnit(rec.preMuteVolume);
        if (clampedPre > 0) {
          this.preMuteVolume = clampedPre;
        }
      }
      if (typeof rec.volume === 'number' && Number.isFinite(rec.volume)) {
        this.volume = clampUnit(rec.volume);
        if (this.volume > 0) {
          this.preMuteVolume = this.volume;
        }
      }
      if (typeof rec.muted === 'boolean') {
        this.muted = rec.muted;
      }
      if (this.volume === 0) {
        this.muted = true;
      }
    } catch {
      // Ignore storage access or malformed JSON errors.
    }
  }

  private persistAudioState(): void {
    try {
      window.localStorage.setItem(
        RUNTIME_AUDIO_STORAGE_KEY,
        JSON.stringify({
          volume: this.volume,
          preMuteVolume: this.preMuteVolume,
          muted: this.muted,
        }),
      );
    } catch {
      // Ignore storage quota or restricted-mode errors.
    }
  }

  private applyPlayerVolume(): void {
    if (!this.player) {
      return;
    }

    const effectiveVolume = this.getVolume();
    try {
      const api = this.getPlayerApi(this.player);
      if (api && 'volume' in api) {
        api.volume = effectiveVolume;
      }
    } catch {
      // Ignore transient API volume errors prior to WASM initialization.
    }
    try {
      if (this.player.volume !== effectiveVolume) {
        this.player.volume = effectiveVolume;
      }
    } catch {
      // Ignore transient element volume errors prior to WASM initialization.
    }
  }

  private cancelPendingFocus(): void {
    if (this.focusRafId !== null) {
      window.cancelAnimationFrame(this.focusRafId);
      this.focusRafId = null;
    }
  }

  private focusPlayerElements(player: RufflePlayerElement): void {
    if (player.tabIndex < 0) {
      player.tabIndex = 0;
    }

    try {
      player.focus({ preventScroll: true });
    } catch {
      player.focus();
    }

    const shadowCanvas = player.shadowRoot?.querySelector('canvas') ?? null;
    if (shadowCanvas instanceof HTMLElement) {
      if (shadowCanvas.tabIndex < 0) {
        shadowCanvas.tabIndex = 0;
      }
      try {
        shadowCanvas.focus({ preventScroll: true });
      } catch {
        shadowCanvas.focus();
      }
    }
  }

  private unmountPlayer(): void {
    this.cancelPendingFocus();
    if (this.player) {
      this.player.remove();
      this.player = null;
    }
  }
}
