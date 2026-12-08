/**
 * Unit tests for central RS1/RS2 gameCatalog metadata & subpath SWF pathname resolver.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  GAME_CATALOG,
  GAME_IDS,
  getGameEntry,
  getGameShortLabel,
  getGameSwfUrl,
  getGameThemeColor,
  getGameTitle,
  resolveGameSwfPathname,
} from '../gameCatalog';
import {
  TRAINER_STANDARD_VIEW_WIDTH,
  TRAINER_WIDESCREEN_VIEW_WIDTH,
} from '../trainerState';

describe('gameCatalog', () => {
  it('exposes complete verified metadata for both Rogue Soul 1 and Rogue Soul 2', () => {
    expect(GAME_IDS).toEqual(['rs1', 'rs2']);

    const rs1 = getGameEntry('rs1');
    expect(rs1).toEqual(GAME_CATALOG.rs1);
    expect(getGameTitle('rs1')).toBe('Rogue Soul 1');
    expect(getGameShortLabel('rs1')).toBe('RS1');
    expect(rs1.releaseYear).toBe(2012);
    expect(getGameSwfUrl('rs1')).toBe('./game/rogue-soul-1-game.swf');
    expect(rs1.defaultSwfPathname).toBe('/game/rogue-soul-1-game.swf');
    expect(getGameThemeColor('rs1')).toBe('#3730a3');
    expect(rs1.standardViewWidth).toBe(TRAINER_STANDARD_VIEW_WIDTH);
    expect(rs1.widescreenViewWidth).toBe(TRAINER_WIDESCREEN_VIEW_WIDTH);
    expect(rs1.stageHeight).toBe(600);
    expect(rs1.settingsLogicalKey).toBe('#gameSettings');

    const rs2 = getGameEntry('rs2');
    expect(rs2).toEqual(GAME_CATALOG.rs2);
    expect(getGameTitle('rs2')).toBe('Rogue Soul 2');
    expect(getGameShortLabel('rs2')).toBe('RS2');
    expect(rs2.releaseYear).toBe(2014);
    expect(getGameSwfUrl('rs2')).toBe('./game/rogue-soul-2-game.swf');
    expect(rs2.defaultSwfPathname).toBe('/game/rogue-soul-2-game.swf');
    expect(getGameThemeColor('rs2')).toBe('#b91c1c');
    expect(rs2.standardViewWidth).toBe(TRAINER_STANDARD_VIEW_WIDTH);
    expect(rs2.widescreenViewWidth).toBe(TRAINER_WIDESCREEN_VIEW_WIDTH);
    expect(rs2.stageHeight).toBe(600);
    expect(rs2.settingsLogicalKey).toBe('#settings/gameSettings');
  });

  it('resolves SWF pathnames cleanly for root origins, GitHub Pages subpaths, and invalid/missing baseHref', () => {
    expect(resolveGameSwfPathname('rs2', 'http://127.0.0.1:4173/')).toBe(
      '/game/rogue-soul-2-game.swf',
    );
    expect(resolveGameSwfPathname('rs1', 'https://anhducad1111.github.io/rogue-soul-web/')).toBe(
      '/rogue-soul-web/game/rogue-soul-1-game.swf',
    );
    expect(
      resolveGameSwfPathname('rs2', 'https://anhducad1111.github.io/rogue-soul-web/index.html'),
    ).toBe('/rogue-soul-web/game/rogue-soul-2-game.swf');

    // Missing, blank, or malformed baseHref safely falls back to defaultSwfPathname
    expect(resolveGameSwfPathname('rs1')).toBe('/game/rogue-soul-1-game.swf');
    expect(resolveGameSwfPathname('rs2', '')).toBe('/game/rogue-soul-2-game.swf');
    expect(resolveGameSwfPathname('rs2', '   ')).toBe('/game/rogue-soul-2-game.swf');
    expect(resolveGameSwfPathname('rs1', 'not-a-valid-url')).toBe('/game/rogue-soul-1-game.swf');
  });
});
