/**
 * Structural integrity and search tests for Rogue Soul 1 rs1Codex.json and rs1GameData.ts.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  ALL_RS1_SEARCH_CATEGORIES,
  getRs1ZoneDiveDistance,
  RS1_CODEX,
  searchRs1Codex,
} from '../rs1GameData';
import { RS1_AWARD_SPECS, RS1_VALID_WEAPON_IDS } from '../rs1SaveBuilder';
import { RS1_AWARDS_TOTAL, RS1_COMPLETION_MAX, RS1_MEDALS_MAX } from '../rs1SaveInspector';

describe('rs1Codex.json structural integrity', () => {
  it('matches verified RS1 AS3 metadata, controls, physics, and medal thresholds', () => {
    expect(RS1_CODEX.meta.completionPointsMax).toBe(RS1_COMPLETION_MAX);
    expect(RS1_CODEX.meta.medalsMax).toBe(RS1_MEDALS_MAX);
    expect(RS1_CODEX.meta.awardsTotal).toBe(RS1_AWARDS_TOTAL);
    expect(RS1_CODEX.meta.storyClearBounty).toBe(5000);

    expect(RS1_CODEX.controls).toEqual({
      forwards: 39,
      backwards: 37,
      jump: 38,
      dropDown: 40,
      slide: 70,
      dagger: 71,
      parachute: 68,
      pause: [80, 27],
      confirm: [13, 32],
    });

    expect(RS1_CODEX.medals.distance).toEqual([500, 1000, 2000, 3000]);
    expect(RS1_CODEX.medals.reward).toEqual([2000, 4000, 8000, 14000]);
    expect(RS1_CODEX.medals.challenge).toEqual([750, 1000, 1400, 1800]);
  });

  it('contains exact 7 enemies, 5 challenges, 6 skins, 7 weapons, 9 treasures, and all 44 awards', () => {
    expect(RS1_CODEX.enemies).toHaveLength(7);
    expect(RS1_CODEX.enemies.find((e) => e.id === 'knight')?.rangedImmune).toBe(true);
    expect(RS1_CODEX.enemies.find((e) => e.id === 'knight')?.bounty).toBe(200);

    expect(RS1_CODEX.challenges).toHaveLength(5);
    expect(RS1_CODEX.challenges.map((c) => c.title)).toEqual([
      'Treasures Hunt',
      'Battleground',
      'Daggers Master',
      'Watch Your Steps',
      'Deadly Path',
    ]);

    expect(RS1_CODEX.skins.map((s) => s.unlockPercent)).toEqual([0, 15, 30, 50, 75, 100]);
    expect(RS1_CODEX.weapons.map((w) => w.id)).toEqual([...RS1_VALID_WEAPON_IDS]);
    expect(RS1_CODEX.treasures).toHaveLength(9);

    expect(RS1_CODEX.awardCollections).toHaveLength(5);
    const flatAwards = RS1_CODEX.awardCollections.flatMap((c) => c.awards);
    expect(flatAwards).toHaveLength(44);
    expect(flatAwards.map((a) => ({ solName: a.solName, target: a.target }))).toEqual([
      ...RS1_AWARD_SPECS,
    ]);
  });

  it('computes exact RS1 zone dive milestones from SequenceManager.as', () => {
    expect(getRs1ZoneDiveDistance(0)).toBe(0);
    expect(getRs1ZoneDiveDistance(Number.NaN)).toBe(0);
    expect(getRs1ZoneDiveDistance(1)).toBe(200);
    expect(getRs1ZoneDiveDistance(2)).toBe(450); // 200 + 250
    expect(getRs1ZoneDiveDistance(3)).toBe(765); // 450 + 315
    expect(getRs1ZoneDiveDistance(4)).toBe(1145); // 765 + 380
  });
});

describe('searchRs1Codex', () => {
  it('searches across all RS1 categories with ranking, multi-token, and category filtering', () => {
    expect(ALL_RS1_SEARCH_CATEGORIES).toHaveLength(6);
    expect(searchRs1Codex('')).toEqual([]);
    expect(searchRs1Codex('   ')).toEqual([]);
    expect(searchRs1Codex('zzznomatch')).toEqual([]);

    const knight = searchRs1Codex('Black Captain');
    expect(knight[0].category).toBe('enemy');
    expect(knight[0].id).toBe('knight');

    expect(searchRs1Codex('Battleground', ['challenge'])[0].id).toBe('challenge2');
    expect(searchRs1Codex('GoldFigther', ['award'])[0].id).toBe('GoldFigther');
    expect(searchRs1Codex('Borin Hood', ['skin'])[0].id).toBe('robin');
    expect(searchRs1Codex('Claymore', ['weapon'])[0].id).toBe('claymore');
    expect(searchRs1Codex('Flour Bag', ['treasure'])[0].id).toBe('FlourBag');

    // Prefix & multi-token searches
    expect(searchRs1Codex('Dead', ['challenge']).some((r) => r.id === 'challenge5')).toBe(true);
    expect(searchRs1Codex('windmill flour', ['award']).some((r) => r.id === 'TreasureFlour')).toBe(true);
    expect(searchRs1Codex('ranged', ['enemy']).some((r) => r.id === 'knight')).toBe(true);
  });
});
