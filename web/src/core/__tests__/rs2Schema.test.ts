/**
 * Parity verification tests ensuring lightweight zero-JSON `rs2Schema.ts`
 * stays 100% identical to full `codex.json` (`CODEX`) with zero drift.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import { CODEX } from '../gameData';
import {
  RS2_ARROW_CONTROLS,
  RS2_COMPLETION_POINTS_MAX,
  RS2_SHOP_ITEM_IDS,
  RS2_SKIN_SCHEMA,
  RS2_STARS_MAX,
  RS2_SURVIVAL_DISTANCE_TROPHIES,
  RS2_SURVIVAL_SCORE_TROPHIES,
  RS2_UPGRADE_SCHEMA,
} from '../rs2Schema';

describe('rs2Schema parity with CODEX', () => {
  it('matches meta limits, arrow controls, and survival trophy thresholds verbatim', () => {
    expect(RS2_COMPLETION_POINTS_MAX).toBe(CODEX.meta.completionPointsMax);
    expect(RS2_STARS_MAX).toBe(CODEX.meta.starsMax);
    expect(RS2_ARROW_CONTROLS).toEqual(CODEX.controls.arrows);
    expect(RS2_SURVIVAL_DISTANCE_TROPHIES).toEqual(CODEX.survival.distanceTrophies);
    expect(RS2_SURVIVAL_SCORE_TROPHIES).toEqual(CODEX.survival.scoreTrophies);
  });

  it('matches all 9 upgrades, 11 shop item IDs, and 41 skin entries verbatim', () => {
    expect(RS2_UPGRADE_SCHEMA).toEqual(
      CODEX.upgrades.map(({ id, title, maxLevel }) => ({ id, title, maxLevel })),
    );
    expect(RS2_SHOP_ITEM_IDS).toEqual(CODEX.shopItems.map((item) => item.id));
    expect(RS2_SKIN_SCHEMA).toEqual(
      CODEX.skins.items.map(({ id, label, name, category, starCost, order }) => ({
        id,
        label,
        name,
        category,
        starCost,
        order,
      })),
    );
  });
});
