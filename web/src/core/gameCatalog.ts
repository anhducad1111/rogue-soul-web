/**
 * Single source of truth for Rogue Soul 1 & Rogue Soul 2 catalog metadata,
 * SWF URLs, theme accents, logical stage geometry, and subpath-safe pathname
 * resolution.
 *
 * Pure TypeScript domain module: zero DOM, zero Ruffle, and zero JSON imports.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { GameId } from './solCodec';

export interface GameCatalogEntry {
  readonly id: GameId;
  readonly title: string;
  readonly shortLabel: 'RS1' | 'RS2';
  readonly releaseYear: number;
  readonly swfUrl: string;
  readonly defaultSwfPathname: string;
  readonly themeColor: string;
  readonly standardViewWidth: number;
  readonly widescreenViewWidth: number;
  readonly stageHeight: number;
  readonly settingsLogicalKey: string;
}

export const GAME_IDS: readonly GameId[] = ['rs1', 'rs2'] as const;

export const GAME_CATALOG: Readonly<Record<GameId, GameCatalogEntry>> = {
  rs1: {
    id: 'rs1',
    title: 'Rogue Soul 1',
    shortLabel: 'RS1',
    releaseYear: 2012,
    swfUrl: './game/rogue-soul-1-game.swf',
    defaultSwfPathname: '/game/rogue-soul-1-game.swf',
    themeColor: '#3730a3',
    standardViewWidth: 800,
    widescreenViewWidth: 1066,
    stageHeight: 600,
    settingsLogicalKey: '#gameSettings',
  },
  rs2: {
    id: 'rs2',
    title: 'Rogue Soul 2',
    shortLabel: 'RS2',
    releaseYear: 2014,
    swfUrl: './game/rogue-soul-2-game.swf',
    defaultSwfPathname: '/game/rogue-soul-2-game.swf',
    themeColor: '#b91c1c',
    standardViewWidth: 800,
    widescreenViewWidth: 1066,
    stageHeight: 600,
    settingsLogicalKey: '#settings/gameSettings',
  },
} as const;

export function getGameEntry(game: GameId): GameCatalogEntry {
  return GAME_CATALOG[game];
}

export function getGameTitle(game: GameId): string {
  return GAME_CATALOG[game].title;
}

export function getGameShortLabel(game: GameId): 'RS1' | 'RS2' {
  return GAME_CATALOG[game].shortLabel;
}

export function getGameSwfUrl(game: GameId): string {
  return GAME_CATALOG[game].swfUrl;
}

export function getGameThemeColor(game: GameId): string {
  return GAME_CATALOG[game].themeColor;
}

/**
 * Resolves a game's relative SWF URL against `baseHref` so subpath deployments
 * (e.g., GitHub Pages `/rogue-soul-web/`) derive exact Ruffle storage pathnames.
 * Falls back cleanly to `defaultSwfPathname` when `baseHref` is omitted or invalid.
 */
export function resolveGameSwfPathname(game: GameId, baseHref?: string): string {
  const entry = GAME_CATALOG[game];
  if (typeof baseHref === 'string' && baseHref.trim().length > 0) {
    try {
      return new URL(entry.swfUrl, baseHref).pathname;
    } catch {
      return entry.defaultSwfPathname;
    }
  }
  return entry.defaultSwfPathname;
}
