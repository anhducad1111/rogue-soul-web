/**
 * Unit tests for pure save-telemetry and rolling-backup diff formatting helpers.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { buildRs1PresetSaveBundle } from '../rs1SaveBuilder';
import { inspectRs1Saves } from '../rs1SaveInspector';
import { buildPresetSaveBundle } from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import { formatBackupDiffPreview, formatPlayTelemetry } from '../saveTelemetry';
import type { StorageLike } from '../slotManager';
import { importRuffleSaveBundle, type GameId, type SaveBackupBundle } from '../solCodec';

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

function inspectRs2Bundle(bundle: SaveBackupBundle) {
  const storage = new MemoryStorage();
  importRuffleSaveBundle(storage, bundle, '127.0.0.1/game/rogue-soul-2-game.swf/', 'rs2');
  return inspectRuffleSaves(storage, { swfPathMatch: 'rogue-soul-2-game.swf' });
}

function inspectRs1Bundle(bundle: SaveBackupBundle) {
  const storage = new MemoryStorage();
  importRuffleSaveBundle(storage, bundle, '127.0.0.1/game/rogue-soul-1-game.swf/', 'rs1');
  return inspectRs1Saves(storage, { swfPathMatch: 'rogue-soul-1-game.swf' });
}

describe('formatPlayTelemetry', () => {
  it('formats empty/null and populated RS1 and RS2 summaries cleanly', () => {
    expect(
      formatPlayTelemetry({
        profileName: 'Duke',
        avatar: 'rogue',
        game: 'rs1',
      }),
    ).toEqual({
      profileName: 'Duke',
      avatar: 'rogue',
      game: 'rs1',
      progressPercent: 0,
      primaryStat: 'New Run',
      secondaryStat: '0/44 Awards · 0 Medals',
    });

    expect(
      formatPlayTelemetry({
        profileName: 'Duke',
        avatar: 'gold',
        game: 'rs2',
      }),
    ).toEqual({
      profileName: 'Duke',
      avatar: 'gold',
      game: 'rs2',
      progressPercent: 0,
      primaryStat: '0 Soulons',
      secondaryStat: 'Zones 0/10 · 0/174 pts',
    });

    const emptyRs1 = inspectRs1Saves(new MemoryStorage());
    expect(
      formatPlayTelemetry({
        profileName: 'Scout',
        avatar: 'knight',
        game: 'rs1',
        rs1Summary: emptyRs1,
      }).primaryStat,
    ).toBe('New Run');

    const maxedRs1 = inspectRs1Bundle(buildRs1PresetSaveBundle('maxed100'));
    expect(
      formatPlayTelemetry({
        profileName: 'Legend',
        avatar: 'assassin',
        game: 'rs1',
        rs1Summary: maxedRs1,
      }),
    ).toEqual({
      profileName: 'Legend',
      avatar: 'assassin',
      game: 'rs1',
      progressPercent: 100,
      primaryStat: '18,500 Best',
      secondaryStat: '44/44 Awards · 28 Medals',
    });

    const maxedRs2 = inspectRs2Bundle(buildPresetSaveBundle('maxed100'));
    expect(
      formatPlayTelemetry({
        profileName: 'Legend',
        avatar: 'mage',
        game: 'rs2',
        rs2Summary: { ...maxedRs2, soulons: Number.NaN },
      }),
    ).toEqual({
      profileName: 'Legend',
      avatar: 'mage',
      game: 'rs2',
      progressPercent: 100,
      primaryStat: '0 Soulons',
      secondaryStat: 'Zones 10/10 · 174/174 pts',
    });

    expect(
      formatPlayTelemetry({
        profileName: 'Legend',
        avatar: 'mage',
        game: 'rs2',
        rs2Summary: maxedRs2,
      }).primaryStat,
    ).toBe('250,000 Soulons');
  });
});

describe('formatBackupDiffPreview', () => {
  it('formats fallback copy when snapshot or summaries are absent and full RS1/RS2 diffs when present', () => {
    const games: readonly GameId[] = ['rs1', 'rs2'];
    for (const game of games) {
      const noSnap = formatBackupDiffPreview({ game });
      expect(noSnap).toContain('Restoring this snapshot will replace your current live');
      expect(noSnap).not.toContain('\n');

      const blankReason = formatBackupDiffPreview({ game, snapshot: { reason: '   ' } });
      expect(blankReason).toContain('Restoring this snapshot');
    }

    const curRs2 = inspectRs2Bundle(buildPresetSaveBundle('fresh'));
    const bakRs2 = inspectRs2Bundle(buildPresetSaveBundle('bossRush'));
    const rs2Diff = formatBackupDiffPreview({
      game: 'rs2',
      snapshot: { reason: 'Before Fresh Start' },
      currentRs2: curRs2,
      backupRs2: bakRs2,
    });
    expect(rs2Diff).toContain('Restore "Before Fresh Start" snapshot?');
    expect(rs2Diff).toContain('Rogue Soul 2');
    expect(rs2Diff).toContain('Soulons: 0 → 50,000');
    expect(rs2Diff).toContain('Zones: 0/10 → 10/10');

    const curRs1 = inspectRs1Bundle(buildRs1PresetSaveBundle('fresh'));
    const bakRs1 = inspectRs1Bundle(buildRs1PresetSaveBundle('maxed100'));
    const rs1Diff = formatBackupDiffPreview({
      game: 'rs1',
      snapshot: { reason: 'Quick-Save' },
      currentRs1: curRs1,
      backupRs1: bakRs1,
    });
    expect(rs1Diff).toContain('Restore "Quick-Save" snapshot?');
    expect(rs1Diff).toContain('Rogue Soul 1');
    expect(rs1Diff).toContain('Completion: 0% → 100%');
    expect(rs1Diff).toContain('Best Score: 0 → 18,500');
    expect(rs1Diff).toContain('Distance: 0m → 3,600m');
  });
});
