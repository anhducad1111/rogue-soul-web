/**
 * Unit tests for Rogue Soul 1 & 2 pure SpeedrunTimer with PB/Gold persistence.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../slotManager';
import {
  formatSpeedrunTime,
  formatSplitDelta,
  MAX_SPEEDRUN_RUN_HISTORY,
  SPEEDRUN_SPLIT_PRESETS,
  SPEEDRUN_STORAGE_KEY,
  SpeedrunTimer,
} from '../speedrunTimer';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

describe('formatSpeedrunTime & formatSplitDelta', () => {
  it('formats sub-hour, hour+, null, and negative/positive deltas cleanly', () => {
    expect(formatSpeedrunTime(null)).toBe('--:--.--');
    expect(formatSpeedrunTime(Number.NaN)).toBe('--:--.--');
    expect(formatSpeedrunTime(-100)).toBe('00:00.00');
    expect(formatSpeedrunTime(0)).toBe('00:00.00');
    expect(formatSpeedrunTime(65_430)).toBe('01:05.43');
    expect(formatSpeedrunTime(3_665_430)).toBe('1:01:05.43');

    expect(formatSplitDelta(null)).toBe('--');
    expect(formatSplitDelta(Number.POSITIVE_INFINITY)).toBe('--');
    expect(formatSplitDelta(0)).toBe('+0.00');
    expect(formatSplitDelta(1_240)).toBe('+1.24');
    expect(formatSplitDelta(-1_240)).toBe('-1.24');
    expect(formatSplitDelta(-62_300)).toBe('-1:02.30');
    expect(formatSplitDelta(125_050)).toBe('+2:05.05');
  });
});

describe('SpeedrunTimer lifecycle, PB/Gold tracking, and persistence', () => {
  it('runs a full RS1 split session, records PB/Gold segments, and compares a faster second run', () => {
    let clock = 10_000;
    const storage = new MemoryStorage();
    const timer = new SpeedrunTimer({
      initialGame: 'rs1',
      storage,
      now: () => clock,
    });

    expect(timer.getGame()).toBe('rs1');
    expect(SPEEDRUN_SPLIT_PRESETS.rs1.map((s) => s.label)).toEqual([
      '500m — Bronze',
      '1,000m — Silver',
      '1,500m — Zone 4',
      '2,000m — Gold',
      '3,000m — Platinum',
      '4,000m — Legend',
    ]);
    expect(SPEEDRUN_SPLIT_PRESETS.rs2).toHaveLength(10);

    // Split while idle is a safe no-op
    expect(timer.split()).toBe(false);
    timer.pause();
    timer.resume();

    const idleSnap = timer.getSnapshot();
    expect(idleSnap.status).toBe('idle');
    expect(idleSnap.elapsedMs).toBe(0);
    expect(idleSnap.personalBestMs).toBeNull();
    expect(idleSnap.sumOfBestMs).toBeNull();

    // Run 1: complete all 6 RS1 splits with pause/resume along the way
    timer.start();
    timer.start(); // Idempotent while already running
    clock += 10_000;
    expect(timer.split()).toBe(true); // d500 = 10s (seg 10s)

    clock += 5_000;
    timer.pause();
    clock += 30_000; // Paused time must NOT accumulate
    expect(timer.split()).toBe(false);
    timer.start(); // start() resumes cleanly when paused
    clock += 5_000;
    expect(timer.split()).toBe(true); // d1000 = 20s (seg 10s)

    for (let i = 2; i < 6; i += 1) {
      clock += 10_000;
      expect(timer.split()).toBe(true);
    }

    // Cannot split past final split
    expect(timer.split()).toBe(false);

    const run1Snap = timer.getSnapshot();
    expect(run1Snap.status).toBe('finished');
    expect(run1Snap.elapsedMs).toBe(60_000);
    expect(run1Snap.personalBestMs).toBe(60_000);
    expect(run1Snap.sumOfBestMs).toBe(60_000);
    expect(run1Snap.isNewPersonalBest).toBe(true);
    expect(run1Snap.splits[0].isGold).toBe(false); // First run sets baseline segments

    // Reload from storage to verify PB & best segments persisted
    const reloaded = new SpeedrunTimer({
      initialGame: 'rs1',
      storage,
      now: () => clock,
    });
    expect(reloaded.getSnapshot().personalBestMs).toBe(60_000);

    // Run 2: split 1 faster (Gold! 8s vs 10s), split 2 slower (14s -> total 22s vs 20s PB), then faster finish (55s)
    reloaded.start();
    clock += 8_000;
    reloaded.split();
    expect(reloaded.getSnapshot().splits[0].isGold).toBe(true);
    expect(reloaded.getSnapshot().splits[0].deltaMs).toBe(-2_000);

    clock += 14_000;
    // Live overrun delta before splitting when elapsed > PB for split 2 (22s > 20s)
    expect(reloaded.getSnapshot().totalDeltaMs).toBe(2_000);
    reloaded.split();
    expect(reloaded.getSnapshot().splits[1].isGold).toBe(false);
    expect(reloaded.getSnapshot().splits[1].deltaMs).toBe(2_000);

    // Finish remaining 4 splits in 8s each -> 22 + 32 = 54s (new PB!)
    for (let i = 2; i < 6; i += 1) {
      clock += 8_000;
      reloaded.split();
    }

    const run2Snap = reloaded.getSnapshot();
    expect(run2Snap.status).toBe('finished');
    expect(run2Snap.elapsedMs).toBe(54_000);
    expect(run2Snap.personalBestMs).toBe(54_000);
    expect(run2Snap.isNewPersonalBest).toBe(true);
    // Sum of best: 8 + 10 + 8 + 8 + 8 + 8 = 50s
    expect(run2Snap.sumOfBestMs).toBe(50_000);

    // Run 3: slower total (70s) keeps PB at 54s but still finishes cleanly
    reloaded.reset();
    expect(reloaded.getSnapshot().status).toBe('idle');
    reloaded.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 12_000;
      reloaded.split();
    }
    expect(reloaded.getSnapshot().personalBestMs).toBe(54_000);
    expect(reloaded.getSnapshot().isNewPersonalBest).toBe(false);
  });

  it('isolates RS1 vs RS2 records, supports clearPersonalBest, and validates export/import JSON', () => {
    let clock = 50_000;
    const storage = new MemoryStorage();
    const timer = new SpeedrunTimer({ storage, now: () => clock });
    expect(timer.getGame()).toBe('rs2');

    // Complete RS2 run (10 splits x 5s = 50s)
    timer.start();
    for (let i = 0; i < 10; i += 1) {
      clock += 5_000;
      timer.split();
    }
    expect(timer.getSnapshot().personalBestMs).toBe(50_000);

    // Switching to RS1 resets run state and exposes RS1 records (empty)
    timer.setGame('rs1');
    expect(timer.getGame()).toBe('rs1');
    expect(timer.getSnapshot().personalBestMs).toBeNull();
    timer.setGame('rs2');
    expect(timer.getSnapshot().personalBestMs).toBe(50_000);

    // Export and import into a fresh timer without storage
    const exported = timer.exportJson();
    const fresh = new SpeedrunTimer({ now: () => clock });
    expect(fresh.importJson(exported)).toBe(true);
    expect(fresh.getSnapshot().personalBestMs).toBe(50_000);

    // Reject malformed payloads atomically
    expect(fresh.importJson('')).toBe(false);
    expect(fresh.importJson('{bad json')).toBe(false);
    expect(fresh.importJson('[]')).toBe(false);
    expect(fresh.importJson(JSON.stringify({ format: 'wrong', schemaVersion: 1, games: {} }))).toBe(false);
    expect(fresh.importJson(JSON.stringify({ format: 'rogue-soul-speedrun', schemaVersion: 1, games: null }))).toBe(false);
    expect(fresh.getSnapshot().personalBestMs).toBe(50_000);

    // Import with missing/corrupt per-game sub-records sanitizes safely
    expect(
      fresh.importJson(
        JSON.stringify({
          format: 'rogue-soul-speedrun',
          schemaVersion: 1,
          games: { rs1: 'invalid', rs2: { personalBestMs: -10, pbSplitsMs: 'bad', bestSegmentsMs: [100] } },
        }),
      ),
    ).toBe(true);
    expect(fresh.getSnapshot().personalBestMs).toBeNull();

    // clearPersonalBest clears active or specified game cleanly
    timer.clearPersonalBest('rs1');
    expect(timer.getSnapshot().personalBestMs).toBe(50_000);
    timer.clearPersonalBest();
    expect(timer.getSnapshot().personalBestMs).toBeNull();

    // Handles throwing storage gracefully on load and save
    const throwingStorage: StorageLike = {
      length: 0,
      key: () => null,
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    const resilient = new SpeedrunTimer({ storage: throwingStorage, now: () => clock });
    resilient.clearPersonalBest();
    expect(resilient.getSnapshot().personalBestMs).toBeNull();

    // Corrupt persisted JSON in storage does not throw on boot
    storage.setItem(SPEEDRUN_STORAGE_KEY, '{corrupt');
    const recovered = new SpeedrunTimer({ storage, now: () => clock });
    expect(recovered.getSnapshot().personalBestMs).toBeNull();
  });

  it('tracks last 10 finished runs per game, preserves v1 import compatibility, clears history, and trims history on quota errors', () => {
    class QuotaStorage extends MemoryStorage {
      maxValueLength = Number.POSITIVE_INFINITY;
      override setItem(key: string, value: string): void {
        if (value.length > this.maxValueLength) {
          throw Object.assign(new Error('Quota exceeded'), {
            name: 'QuotaExceededError',
            code: 22,
          });
        }
        super.setItem(key, value);
      }
    }

    let clock = 100_000;
    const storage = new QuotaStorage();
    const timer = new SpeedrunTimer({ initialGame: 'rs1', storage, now: () => clock });

    expect(MAX_SPEEDRUN_RUN_HISTORY).toBe(10);
    expect(timer.getSnapshot().history).toEqual([]);

    // Complete 12 RS1 runs -> history keeps newest 10, newest-first, recording PB & non-PB deltas
    for (let runIdx = 0; runIdx < 12; runIdx += 1) {
      timer.start();
      const stepMs = runIdx === 5 ? 4_000 : 10_000 - runIdx * 100;
      for (let s = 0; s < 6; s += 1) {
        clock += stepMs;
        timer.split();
      }
    }

    const snap = timer.getSnapshot();
    expect(snap.history).toHaveLength(MAX_SPEEDRUN_RUN_HISTORY);
    // Run 6 (idx 5, 24s) was the fastest PB, subsequent runs had positive deltaToPbMs
    expect(snap.personalBestMs).toBe(24_000);
    expect(snap.history[0].isPersonalBest).toBe(false);
    expect(snap.history[0].deltaToPbMs).toBeGreaterThan(0);
    expect(snap.history[0].splitsMs).toHaveLength(6);
    expect(snap.history[0].segmentsMs).toHaveLength(6);

    // Reload from storage preserves history
    const reloaded = new SpeedrunTimer({ initialGame: 'rs1', storage, now: () => clock });
    expect(reloaded.getSnapshot().history).toHaveLength(MAX_SPEEDRUN_RUN_HISTORY);

    // clearPersonalBest resets PB while keeping run history; clearRunHistory clears history while keeping PB
    reloaded.clearPersonalBest();
    expect(reloaded.getSnapshot().personalBestMs).toBeNull();
    expect(reloaded.getSnapshot().history).toHaveLength(MAX_SPEEDRUN_RUN_HISTORY);

    // Record a fresh RS2 run so both games have history, then test quota trimming (non-active game first!)
    reloaded.setGame('rs2');
    reloaded.start();
    for (let s = 0; s < 10; s += 1) {
      clock += 2_000;
      reloaded.split();
    }
    expect(reloaded.getSnapshot().history).toHaveLength(1);

    const beforeLen = storage.getItem(SPEEDRUN_STORAGE_KEY)!.length;
    storage.maxValueLength = beforeLen - 400;
    // Complete one more RS2 run -> triggers quota eviction of inactive RS1 history first
    reloaded.start();
    for (let s = 0; s < 10; s += 1) {
      clock += 1_900;
      reloaded.split();
    }
    expect(reloaded.getSnapshot().history).toHaveLength(2);
    reloaded.setGame('rs1');
    expect(reloaded.getSnapshot().history.length).toBeLessThan(MAX_SPEEDRUN_RUN_HISTORY);

    // Extreme quota limit trims active game history too without throwing
    storage.maxValueLength = 10;
    reloaded.setGame('rs2');
    reloaded.start();
    for (let s = 0; s < 10; s += 1) {
      clock += 1_800;
      reloaded.split();
    }
    expect(reloaded.getSnapshot().history).toEqual([]);

    // Restore quota and test clearRunHistory + backward-compatible v1 JSON (no history key) & malformed history sanitization
    storage.maxValueLength = Number.POSITIVE_INFINITY;
    reloaded.start();
    for (let s = 0; s < 10; s += 1) {
      clock += 1_500;
      reloaded.split();
    }
    expect(reloaded.getSnapshot().history).toHaveLength(1);
    reloaded.clearRunHistory();
    expect(reloaded.getSnapshot().history).toEqual([]);
    expect(reloaded.getSnapshot().personalBestMs).toBe(15_000);

    // Backward-compatible v1 JSON (without history field) imports cleanly
    expect(
      reloaded.importJson(
        JSON.stringify({
          format: 'rogue-soul-speedrun',
          schemaVersion: 1,
          exportedAt: '2026-01-01T00:00:00.000Z',
          games: {
            rs1: { personalBestMs: 30_000, pbSplitsMs: [5000, 10000, 15000, 20000, 25000, 30000], bestSegmentsMs: [5000, 5000, 5000, 5000, 5000, 5000] },
            rs2: {
              personalBestMs: 40_000,
              pbSplitsMs: [4000],
              bestSegmentsMs: [4000],
              history: [
                'bad',
                { totalTimeMs: -5 },
                { id: '', totalTimeMs: 40_000, deltaToPbMs: -500, isPersonalBest: true, goldCount: 99, splitsMs: 'bad', segmentsMs: [4000] },
                { id: 'dup', totalTimeMs: 41_000, completedAt: '2026-01-01T00:00:00.000Z', deltaToPbMs: 'bad', isPersonalBest: 'bad', goldCount: 'bad', splitsMs: [4100], segmentsMs: 'bad' },
                { id: 'dup', totalTimeMs: 42_000 },
                ...Array.from({ length: 12 }, (_, idx) => ({ id: `h-${idx}`, totalTimeMs: 45_000 + idx })),
              ],
            },
          },
        }),
      ),
    ).toBe(true);

    reloaded.setGame('rs1');
    expect(reloaded.getSnapshot().history).toEqual([]);
    expect(reloaded.getSnapshot().personalBestMs).toBe(30_000);

    reloaded.setGame('rs2');
    const sanitizedHist = reloaded.getSnapshot().history;
    expect(sanitizedHist).toHaveLength(MAX_SPEEDRUN_RUN_HISTORY);
    expect(sanitizedHist[0].id).toBe('run-rs2-3');
    expect(sanitizedHist[0].goldCount).toBe(10); // Clamped to splitCount
    expect(sanitizedHist[1].id).toBe('dup');
    expect(sanitizedHist[1].deltaToPbMs).toBeNull();

    // Default zero-arg constructor uses live Date.now() cleanly; import with non-array bestSegmentsMs & non-string history id
    const defaultTimer = new SpeedrunTimer();
    defaultTimer.start();
    expect(defaultTimer.getSnapshot().status).toBe('running');
    expect(
      defaultTimer.importJson(
        JSON.stringify({
          format: 'rogue-soul-speedrun',
          schemaVersion: 1,
          games: {
            rs1: {
              personalBestMs: 10_000,
              pbSplitsMs: [10_000],
              bestSegmentsMs: 'not-array',
              history: [{ id: 123, totalTimeMs: 10_000 }],
            },
            rs2: {},
          },
        }),
      ),
    ).toBe(true);
    defaultTimer.setGame('rs1');
    expect(defaultTimer.getSnapshot().history[0].id).toBe('run-rs1-1');
  });

  it('isolates RS1 and RS2 personal bests and split presets independently across setGame()', () => {
    let clock = 50_000;
    const storage = new MemoryStorage();
    const timer = new SpeedrunTimer({ initialGame: 'rs1', storage, now: () => clock });

    timer.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 1_500;
      timer.split();
    }
    expect(timer.getSnapshot().personalBestMs).toBe(9_000);

    timer.setGame('rs2');
    expect(timer.getSnapshot().game).toBe('rs2');
    expect(timer.getSnapshot().personalBestMs).toBeNull();
    expect(timer.getSnapshot().splits).toHaveLength(10);

    timer.setGame('rs1');
    expect(timer.getSnapshot().personalBestMs).toBe(9_000);
    expect(timer.getSnapshot().splits).toHaveLength(6);
  });

  it('preserves exact elapsed time across pause/resume cycles and returns to idle cleanly on reset()', () => {
    let clock = 10_000;
    const timer = new SpeedrunTimer({ initialGame: 'rs2', now: () => clock });

    timer.start();
    clock += 2_500;
    timer.pause();
    expect(timer.getSnapshot().status).toBe('paused');
    clock += 10_000; // Paused time must not accumulate
    expect(timer.getSnapshot().elapsedMs).toBe(2_500);

    timer.resume();
    expect(timer.getSnapshot().status).toBe('running');
    clock += 1_500;
    expect(timer.getSnapshot().elapsedMs).toBe(4_000);

    timer.reset();
    expect(timer.getSnapshot().status).toBe('idle');
    expect(timer.getSnapshot().elapsedMs).toBe(0);
  });

  it('rejects malformed or wrong-format PB JSON imports without mutating existing records', () => {
    let clock = 1_000;
    const timer = new SpeedrunTimer({ initialGame: 'rs1', now: () => clock });
    timer.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 1_000;
      timer.split();
    }
    expect(timer.getSnapshot().personalBestMs).toBe(6_000);

    expect(timer.importJson('not-json')).toBe(false);
    expect(timer.importJson(JSON.stringify({ format: 'wrong', schemaVersion: 1 }))).toBe(false);
    expect(timer.importJson(JSON.stringify({ format: 'rogue-soul-speedrun', schemaVersion: 99 }))).toBe(false);
    expect(timer.getSnapshot().personalBestMs).toBe(6_000);
  });

  it('computes live ahead/behind totalDeltaMs when current split elapsed exceeds PB split time', () => {
    let clock = 0;
    const timer = new SpeedrunTimer({ initialGame: 'rs1', now: () => clock });
    timer.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 2_000;
      timer.split();
    }
    expect(timer.getSnapshot().personalBestMs).toBe(12_000);

    // Start second run and fall behind PB on split 0 (PB split 0 = 2_000ms)
    timer.reset();
    timer.start();
    clock += 3_500;
    const liveSnap = timer.getSnapshot();
    expect(liveSnap.totalDeltaMs).toBe(1_500);
    expect(liveSnap.splits[0].isCurrent).toBe(true);
  });

  it('computes sumOfBestMs from best segments across multiple partial-gold runs', () => {
    let clock = 0;
    const timer = new SpeedrunTimer({ initialGame: 'rs1', now: () => clock });
    timer.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 3_000;
      timer.split();
    }
    expect(timer.getSnapshot().sumOfBestMs).toBe(18_000);

    // Second run gets gold on split 0 (1_500ms) but slower overall
    timer.reset();
    timer.start();
    clock += 1_500;
    timer.split();
    for (let i = 1; i < 6; i += 1) {
      clock += 4_000;
      timer.split();
    }
    const snap = timer.getSnapshot();
    expect(snap.splits[0].isGold).toBe(true);
    expect(snap.sumOfBestMs).toBe(16_500);
    expect(snap.personalBestMs).toBe(18_000);
  });

  it('ignores split(), pause(), and resume() when called in invalid timer states', () => {
    let clock = 100;
    const timer = new SpeedrunTimer({ initialGame: 'rs2', now: () => clock });
    expect(timer.split()).toBe(false);
    timer.pause();
    expect(timer.getSnapshot().status).toBe('idle');
    timer.resume();
    expect(timer.getSnapshot().status).toBe('idle');

    timer.start();
    timer.pause();
    expect(timer.split()).toBe(false);
  });

  it('round-trips exportJson() and importJson() preserving both RS1 and RS2 histories and PBs', () => {
    let clock = 1_000;
    const src = new SpeedrunTimer({ initialGame: 'rs1', now: () => clock });
    src.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 1_200;
      src.split();
    }
    const exported = src.exportJson();

    const dest = new SpeedrunTimer({ initialGame: 'rs2', now: () => clock });
    expect(dest.importJson(exported)).toBe(true);
    dest.setGame('rs1');
    expect(dest.getSnapshot().personalBestMs).toBe(7_200);
    expect(dest.getSnapshot().history).toHaveLength(1);
  });
});
