/**
 * Pure speedrun split timer with Personal Best (PB) and Gold Segment
 * persistence for Rogue Soul 1 and Rogue Soul 2 Web Edition.
 *
 * Zero DOM or runtime coupling; supports injectable clock and StorageLike for
 * deterministic host-side unit testing.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { isQuotaExceededError } from './profileManager';
import type { StorageLike } from './slotManager';
import type { GameId } from './solCodec';

export const SPEEDRUN_STORAGE_KEY = 'rs2_web_speedrun_v1';
export const MAX_SPEEDRUN_RUN_HISTORY = 10;

export type SpeedrunStatus = 'idle' | 'running' | 'paused' | 'finished';

export interface SpeedrunSplitDefinition {
  readonly id: string;
  readonly label: string;
}

export interface SpeedrunSplitSnapshot {
  readonly id: string;
  readonly label: string;
  readonly splitTimeMs: number | null;
  readonly segmentTimeMs: number | null;
  readonly pbSplitTimeMs: number | null;
  readonly bestSegmentMs: number | null;
  readonly deltaMs: number | null;
  readonly isGold: boolean;
  readonly isCurrent: boolean;
}

export interface SpeedrunRunHistoryEntry {
  readonly id: string;
  readonly game: GameId;
  readonly completedAt: string;
  readonly totalTimeMs: number;
  readonly deltaToPbMs: number | null;
  readonly isPersonalBest: boolean;
  readonly goldCount: number;
  readonly splitsMs: readonly (number | null)[];
  readonly segmentsMs: readonly (number | null)[];
}

export interface SpeedrunSnapshot {
  readonly game: GameId;
  readonly status: SpeedrunStatus;
  readonly elapsedMs: number;
  readonly currentSplitIndex: number;
  readonly totalSplits: number;
  readonly personalBestMs: number | null;
  readonly sumOfBestMs: number | null;
  readonly totalDeltaMs: number | null;
  readonly isNewPersonalBest: boolean;
  readonly splits: readonly SpeedrunSplitSnapshot[];
  readonly history: readonly SpeedrunRunHistoryEntry[];
}

export interface SpeedrunGameRecord {
  personalBestMs: number | null;
  pbSplitsMs: Array<number | null>;
  bestSegmentsMs: Array<number | null>;
  history: SpeedrunRunHistoryEntry[];
}

export interface SpeedrunExportPayload {
  format: 'rogue-soul-speedrun';
  schemaVersion: 1;
  exportedAt: string;
  games: Record<GameId, SpeedrunGameRecord>;
}

export interface SpeedrunTimerOptions {
  initialGame?: GameId;
  storage?: StorageLike | null;
  now?: () => number;
}

export const SPEEDRUN_SPLIT_PRESETS: Readonly<Record<GameId, readonly SpeedrunSplitDefinition[]>> =
  Object.freeze({
    rs2: Object.freeze([
      { id: 'z1', label: 'Zone 1 — Ruins' },
      { id: 'z2', label: 'Zone 2 — Stomp' },
      { id: 'z3', label: 'Zone 3 — Double Jump' },
      { id: 'z4', label: 'Zone 4 — Black Captain' },
      { id: 'z5', label: 'Zone 5 — Town' },
      { id: 'z6', label: 'Zone 6 — Wall Run' },
      { id: 'z7', label: 'Zone 7 — Engineer' },
      { id: 'z8', label: 'Zone 8 — Citadel' },
      { id: 'z9', label: 'Zone 9 — Village' },
      { id: 'z10', label: 'Zone 10 — Dark Zoul' },
    ]),
    rs1: Object.freeze([
      { id: 'd500', label: '500m — Bronze' },
      { id: 'd1000', label: '1,000m — Silver' },
      { id: 'd1500', label: '1,500m — Zone 4' },
      { id: 'd2000', label: '2,000m — Gold' },
      { id: 'd3000', label: '3,000m — Platinum' },
      { id: 'd4000', label: '4,000m — Legend' },
    ]),
  });

function createEmptyGameRecord(game: GameId): SpeedrunGameRecord {
  const count = SPEEDRUN_SPLIT_PRESETS[game].length;
  return {
    personalBestMs: null,
    pbSplitsMs: Array.from({ length: count }, () => null),
    bestSegmentsMs: Array.from({ length: count }, () => null),
    history: [],
  };
}

function sanitizeTimeValue(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  return null;
}

function sanitizeSignedDelta(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  return null;
}

function cloneHistoryEntry(entry: SpeedrunRunHistoryEntry): SpeedrunRunHistoryEntry {
  return {
    id: entry.id,
    game: entry.game,
    completedAt: entry.completedAt,
    totalTimeMs: entry.totalTimeMs,
    deltaToPbMs: entry.deltaToPbMs,
    isPersonalBest: entry.isPersonalBest,
    goldCount: entry.goldCount,
    splitsMs: [...entry.splitsMs],
    segmentsMs: [...entry.segmentsMs],
  };
}

function sanitizeHistoryEntry(
  raw: unknown,
  game: GameId,
  splitCount: number,
  index: number,
): SpeedrunRunHistoryEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const totalTimeMs = sanitizeTimeValue(rec.totalTimeMs);
  if (totalTimeMs === null) {
    return null;
  }

  const rawId = typeof rec.id === 'string' ? rec.id.trim() : '';
  const id = rawId.length > 0 ? rawId : `run-${game}-${index + 1}`;
  const completedAt =
    typeof rec.completedAt === 'string' && rec.completedAt.trim().length > 0
      ? rec.completedAt
      : new Date(0).toISOString();
  const deltaToPbMs = sanitizeSignedDelta(rec.deltaToPbMs);
  const isPersonalBest = typeof rec.isPersonalBest === 'boolean' ? rec.isPersonalBest : false;
  const goldCount =
    typeof rec.goldCount === 'number' && Number.isFinite(rec.goldCount)
      ? Math.max(0, Math.min(splitCount, Math.floor(rec.goldCount)))
      : 0;

  const splitsMs = Array.from({ length: splitCount }, (_, idx) =>
    Array.isArray(rec.splitsMs) ? sanitizeTimeValue(rec.splitsMs[idx]) : null,
  );
  const segmentsMs = Array.from({ length: splitCount }, (_, idx) =>
    Array.isArray(rec.segmentsMs) ? sanitizeTimeValue(rec.segmentsMs[idx]) : null,
  );

  return {
    id,
    game,
    completedAt,
    totalTimeMs,
    deltaToPbMs,
    isPersonalBest,
    goldCount,
    splitsMs,
    segmentsMs,
  };
}

function sanitizeGameRecord(raw: unknown, game: GameId): SpeedrunGameRecord {
  const fallback = createEmptyGameRecord(game);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return fallback;
  }

  const rec = raw as Record<string, unknown>;
  const count = SPEEDRUN_SPLIT_PRESETS[game].length;
  const pbSplitsMs = Array.from({ length: count }, (_, idx) =>
    Array.isArray(rec.pbSplitsMs) ? sanitizeTimeValue(rec.pbSplitsMs[idx]) : null,
  );
  const bestSegmentsMs = Array.from({ length: count }, (_, idx) =>
    Array.isArray(rec.bestSegmentsMs) ? sanitizeTimeValue(rec.bestSegmentsMs[idx]) : null,
  );
  const personalBestMs = sanitizeTimeValue(rec.personalBestMs);

  const history: SpeedrunRunHistoryEntry[] = [];
  if (Array.isArray(rec.history)) {
    const seenIds = new Set<string>();
    for (let i = 0; i < rec.history.length; i += 1) {
      const entry = sanitizeHistoryEntry(rec.history[i], game, count, i);
      if (entry !== null && !seenIds.has(entry.id)) {
        seenIds.add(entry.id);
        history.push(entry);
      }
      if (history.length >= MAX_SPEEDRUN_RUN_HISTORY) {
        break;
      }
    }
  }

  return {
    personalBestMs,
    pbSplitsMs,
    bestSegmentsMs,
    history,
  };
}

function cloneGameRecord(record: SpeedrunGameRecord): SpeedrunGameRecord {
  return {
    personalBestMs: record.personalBestMs,
    pbSplitsMs: [...record.pbSplitsMs],
    bestSegmentsMs: [...record.bestSegmentsMs],
    history: record.history.map(cloneHistoryEntry),
  };
}

/**
 * Formats milliseconds as `MM:SS.cc` (or `H:MM:SS.cc` for runs >= 1 hour).
 */
export function formatSpeedrunTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return '--:--.--';
  }
  const safeMs = Math.max(0, Math.round(ms));
  const totalCentis = Math.floor(safeMs / 10);
  const centis = totalCentis % 100;
  const totalSec = Math.floor(totalCentis / 100);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hours = Math.floor(totalMin / 60);

  const cc = String(centis).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  const mm = String(min).padStart(2, '0');

  if (hours > 0) {
    return `${hours}:${mm}:${ss}.${cc}`;
  }
  return `${mm}:${ss}.${cc}`;
}

/**
 * Formats a split delta in milliseconds with leading sign (`-01.24`, `+00.52`, `-01:02.30`).
 */
export function formatSplitDelta(deltaMs: number | null): string {
  if (deltaMs === null || !Number.isFinite(deltaMs)) {
    return '--';
  }
  const sign = deltaMs < 0 ? '-' : '+';
  const absMs = Math.abs(Math.round(deltaMs));
  const totalCentis = Math.floor(absMs / 10);
  const centis = totalCentis % 100;
  const totalSec = Math.floor(totalCentis / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);

  const cc = String(centis).padStart(2, '0');
  if (min > 0) {
    return `${sign}${min}:${String(sec).padStart(2, '0')}.${cc}`;
  }
  return `${sign}${sec}.${cc}`;
}

export class SpeedrunTimer {
  private readonly storage: StorageLike | null;
  private readonly now: () => number;

  private game: GameId;
  private status: SpeedrunStatus = 'idle';
  private elapsedBaseMs = 0;
  private startedAtMs = 0;
  private currentSplitIndex = 0;
  private runSplitsMs: Array<number | null>;
  private runSegmentsMs: Array<number | null>;
  private runGoldFlags: boolean[];
  private isNewPersonalBest = false;
  private runSequence = 0;

  private records: Record<GameId, SpeedrunGameRecord>;

  public constructor(options: SpeedrunTimerOptions = {}) {
    this.storage = options.storage ?? null;
    this.now = options.now ?? (() => Date.now());
    this.game = options.initialGame === 'rs1' ? 'rs1' : 'rs2';

    this.records = {
      rs1: createEmptyGameRecord('rs1'),
      rs2: createEmptyGameRecord('rs2'),
    };
    this.loadFromStorage();

    const count = SPEEDRUN_SPLIT_PRESETS[this.game].length;
    this.runSplitsMs = Array.from({ length: count }, () => null);
    this.runSegmentsMs = Array.from({ length: count }, () => null);
    this.runGoldFlags = Array.from({ length: count }, () => false);
  }

  public getGame(): GameId {
    return this.game;
  }

  public setGame(game: GameId): void {
    const nextGame: GameId = game === 'rs1' ? 'rs1' : 'rs2';
    this.game = nextGame;
    this.reset();
  }

  public start(): void {
    if (this.status === 'running') {
      return;
    }
    if (this.status === 'paused') {
      this.resume();
      return;
    }

    const count = SPEEDRUN_SPLIT_PRESETS[this.game].length;
    this.runSplitsMs = Array.from({ length: count }, () => null);
    this.runSegmentsMs = Array.from({ length: count }, () => null);
    this.runGoldFlags = Array.from({ length: count }, () => false);
    this.currentSplitIndex = 0;
    this.elapsedBaseMs = 0;
    this.isNewPersonalBest = false;
    this.startedAtMs = this.now();
    this.status = 'running';
  }

  public pause(): void {
    if (this.status !== 'running') {
      return;
    }
    this.elapsedBaseMs = this.computeElapsedMs(this.now());
    this.status = 'paused';
  }

  public resume(): void {
    if (this.status !== 'paused') {
      return;
    }
    this.startedAtMs = this.now();
    this.status = 'running';
  }

  public reset(): void {
    const count = SPEEDRUN_SPLIT_PRESETS[this.game].length;
    this.status = 'idle';
    this.elapsedBaseMs = 0;
    this.startedAtMs = 0;
    this.currentSplitIndex = 0;
    this.isNewPersonalBest = false;
    this.runSplitsMs = Array.from({ length: count }, () => null);
    this.runSegmentsMs = Array.from({ length: count }, () => null);
    this.runGoldFlags = Array.from({ length: count }, () => false);
  }

  /**
   * Records the active split timestamp, updates Gold segments, and completes
   * the run + updates Personal Best when the final split is crossed.
   */
  public split(): boolean {
    if (this.status !== 'running') {
      return false;
    }

    const presets = SPEEDRUN_SPLIT_PRESETS[this.game];
    if (this.currentSplitIndex >= presets.length) {
      return false;
    }

    const elapsed = this.computeElapsedMs(this.now());
    const idx = this.currentSplitIndex;
    const prevSplit = idx > 0 ? (this.runSplitsMs[idx - 1] ?? 0) : 0;
    const segmentMs = Math.max(0, elapsed - prevSplit);

    this.runSplitsMs[idx] = elapsed;
    this.runSegmentsMs[idx] = segmentMs;

    const record = this.records[this.game];
    const prevBestSegment = record.bestSegmentsMs[idx];
    let recordsMutated = false;

    if (prevBestSegment === null || segmentMs < prevBestSegment) {
      this.runGoldFlags[idx] = prevBestSegment !== null;
      record.bestSegmentsMs[idx] = segmentMs;
      recordsMutated = true;
    } else {
      this.runGoldFlags[idx] = false;
    }

    this.currentSplitIndex += 1;

    if (this.currentSplitIndex >= presets.length) {
      this.elapsedBaseMs = elapsed;
      this.status = 'finished';

      const previousPbMs = record.personalBestMs;
      const deltaToPbMs = previousPbMs !== null ? elapsed - previousPbMs : null;
      const achievedPb = previousPbMs === null || elapsed < previousPbMs;
      if (achievedPb) {
        record.personalBestMs = elapsed;
        record.pbSplitsMs = [...this.runSplitsMs];
        this.isNewPersonalBest = true;
      }

      const goldCount = this.runGoldFlags.reduce((sum, flag) => sum + (flag ? 1 : 0), 0);
      const existingIds = new Set(record.history.map((item) => item.id));
      const completedEpoch = this.now();
      let runId: string;
      do {
        this.runSequence += 1;
        runId = `run-${this.game}-${completedEpoch}-${this.runSequence}`;
      } while (existingIds.has(runId));

      const historyEntry: SpeedrunRunHistoryEntry = {
        id: runId,
        game: this.game,
        completedAt: new Date(completedEpoch).toISOString(),
        totalTimeMs: elapsed,
        deltaToPbMs,
        isPersonalBest: achievedPb,
        goldCount,
        splitsMs: [...this.runSplitsMs],
        segmentsMs: [...this.runSegmentsMs],
      };

      record.history = [historyEntry, ...record.history].slice(0, MAX_SPEEDRUN_RUN_HISTORY);
      recordsMutated = true;
    }

    if (recordsMutated) {
      this.saveToStorage();
    }

    return true;
  }

  public clearPersonalBest(game?: GameId): void {
    const target: GameId = game ?? this.game;
    const count = SPEEDRUN_SPLIT_PRESETS[target].length;
    this.records[target].personalBestMs = null;
    this.records[target].pbSplitsMs = Array.from({ length: count }, () => null);
    this.records[target].bestSegmentsMs = Array.from({ length: count }, () => null);
    if (target === this.game) {
      this.isNewPersonalBest = false;
    }
    this.saveToStorage();
  }

  public clearRunHistory(game?: GameId): void {
    const target: GameId = game ?? this.game;
    this.records[target].history = [];
    this.saveToStorage();
  }

  public getSnapshot(nowOverride?: number): SpeedrunSnapshot {
    const presets = SPEEDRUN_SPLIT_PRESETS[this.game];
    const record = this.records[this.game];
    const elapsedMs = this.computeElapsedMs(nowOverride ?? this.now());

    let lastRecordedDelta: number | null = null;
    const splits: SpeedrunSplitSnapshot[] = presets.map((preset, idx) => {
      const splitTimeMs = this.runSplitsMs[idx];
      const segmentTimeMs = this.runSegmentsMs[idx];
      const pbSplitTimeMs = record.pbSplitsMs[idx];
      const bestSegmentMs = record.bestSegmentsMs[idx];
      const deltaMs =
        splitTimeMs !== null && pbSplitTimeMs !== null ? splitTimeMs - pbSplitTimeMs : null;

      if (deltaMs !== null) {
        lastRecordedDelta = deltaMs;
      }

      return {
        id: preset.id,
        label: preset.label,
        splitTimeMs,
        segmentTimeMs,
        pbSplitTimeMs,
        bestSegmentMs,
        deltaMs,
        isGold: this.runGoldFlags[idx],
        isCurrent:
          (this.status === 'running' || this.status === 'paused') &&
          idx === this.currentSplitIndex,
      };
    });

    let sumOfBestMs: number | null = null;
    if (record.bestSegmentsMs.every((seg) => seg !== null)) {
      sumOfBestMs = record.bestSegmentsMs.reduce<number>(
        (sum, seg) => sum + (seg ?? 0),
        0,
      );
    }

    let totalDeltaMs: number | null = lastRecordedDelta;
    if (
      (this.status === 'running' || this.status === 'paused') &&
      this.currentSplitIndex < presets.length
    ) {
      const currentPb = record.pbSplitsMs[this.currentSplitIndex];
      if (currentPb !== null && elapsedMs > currentPb) {
        totalDeltaMs = elapsedMs - currentPb;
      }
    }

    return {
      game: this.game,
      status: this.status,
      elapsedMs,
      currentSplitIndex: this.currentSplitIndex,
      totalSplits: presets.length,
      personalBestMs: record.personalBestMs,
      sumOfBestMs,
      totalDeltaMs,
      isNewPersonalBest: this.isNewPersonalBest,
      splits,
      history: record.history.map(cloneHistoryEntry),
    };
  }

  public exportJson(): string {
    const payload: SpeedrunExportPayload = {
      format: 'rogue-soul-speedrun',
      schemaVersion: 1,
      exportedAt: new Date(this.now()).toISOString(),
      games: {
        rs1: cloneGameRecord(this.records.rs1),
        rs2: cloneGameRecord(this.records.rs2),
      },
    };
    return JSON.stringify(payload);
  }

  public importJson(raw: string): boolean {
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      return false;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return false;
    }

    const rec = parsed as Record<string, unknown>;
    if (rec.format !== 'rogue-soul-speedrun' || rec.schemaVersion !== 1) {
      return false;
    }

    if (typeof rec.games !== 'object' || rec.games === null || Array.isArray(rec.games)) {
      return false;
    }

    const gamesObj = rec.games as Record<string, unknown>;
    this.records = {
      rs1: sanitizeGameRecord(gamesObj.rs1, 'rs1'),
      rs2: sanitizeGameRecord(gamesObj.rs2, 'rs2'),
    };
    this.saveToStorage();
    return true;
  }

  private computeElapsedMs(currentNow: number): number {
    if (this.status === 'running') {
      return Math.max(0, Math.round(this.elapsedBaseMs + Math.max(0, currentNow - this.startedAtMs)));
    }
    return Math.max(0, Math.round(this.elapsedBaseMs));
  }

  private loadFromStorage(): void {
    if (!this.storage) {
      return;
    }
    try {
      const raw = this.storage.getItem(SPEEDRUN_STORAGE_KEY);
      if (raw !== null) {
        this.importJson(raw);
      }
    } catch {
      // Ignore storage read errors and start with clean records.
    }
  }

  private saveToStorage(): void {
    if (!this.storage) {
      return;
    }
    const otherGame: GameId = this.game === 'rs1' ? 'rs2' : 'rs1';
    while (true) {
      try {
        this.storage.setItem(SPEEDRUN_STORAGE_KEY, this.exportJson());
        return;
      } catch (err: unknown) {
        if (!isQuotaExceededError(err)) {
          return;
        }
        if (this.records[otherGame].history.length > 0) {
          this.records[otherGame].history.pop();
        } else if (this.records[this.game].history.length > 0) {
          this.records[this.game].history.pop();
        } else {
          return;
        }
      }
    }
  }
}
