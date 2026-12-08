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
});
