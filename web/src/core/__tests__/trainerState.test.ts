/**
 * Unit tests for Rogue Soul 1 & 2 live AS3 trainer state domain model.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import {
  clampScrollTempo,
  clampTrainerFps,
  createDefaultTrainerState,
  DEFAULT_TRAINER_STATE,
  parseTrainerStateJson,
  TRAINER_STANDARD_VIEW_WIDTH,
  TRAINER_WIDESCREEN_VIEW_WIDTH,
} from '../trainerState';

describe('trainerState defaults and clamping helpers', () => {
  it('provides frozen RS2 default state and builds game/widescreen defaults cleanly', () => {
    expect(Object.isFrozen(DEFAULT_TRAINER_STATE)).toBe(true);
    expect(DEFAULT_TRAINER_STATE).toEqual({
      game: 'rs2',
      connected: false,
      running: false,
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1,
      fps: 30,
      widescreen: false,
      viewWidth: TRAINER_STANDARD_VIEW_WIDTH,
      soulons: 0,
      stars: 0,
      nbArmor: 0,
      nbProj: 0,
    });

    const rs1Wide = createDefaultTrainerState('rs1', true);
    expect(rs1Wide.game).toBe('rs1');
    expect(rs1Wide.widescreen).toBe(true);
    expect(rs1Wide.viewWidth).toBe(TRAINER_WIDESCREEN_VIEW_WIDTH);
    expect(rs1Wide.connected).toBe(false);
  });

  it('clamps scroll tempo to [0.3, 1.5] and handles non-finite inputs', () => {
    expect(clampScrollTempo(0.3)).toBe(0.3);
    expect(clampScrollTempo(1.0)).toBe(1.0);
    expect(clampScrollTempo(1.5)).toBe(1.5);
    expect(clampScrollTempo(0.75)).toBe(0.75);
    expect(clampScrollTempo(0.05)).toBe(0.3);
    expect(clampScrollTempo(-2)).toBe(0.3);
    expect(clampScrollTempo(3.2)).toBe(1.5);
    expect(clampScrollTempo(Number.NaN)).toBe(1.0);
    expect(clampScrollTempo(Number.POSITIVE_INFINITY)).toBe(1.0);
  });

  it('clamps trainer FPS to integer [8, 60] and handles non-finite inputs', () => {
    expect(clampTrainerFps(8)).toBe(8);
    expect(clampTrainerFps(30)).toBe(30);
    expect(clampTrainerFps(60)).toBe(60);
    expect(clampTrainerFps(44.6)).toBe(45);
    expect(clampTrainerFps(1)).toBe(8);
    expect(clampTrainerFps(-10)).toBe(8);
    expect(clampTrainerFps(144)).toBe(60);
    expect(clampTrainerFps(Number.NaN)).toBe(30);
    expect(clampTrainerFps(Number.NEGATIVE_INFINITY)).toBe(30);
  });
});

describe('parseTrainerStateJson', () => {
  it('returns a fresh copy of fallback for null, undefined, empty, non-JSON, and non-object inputs', () => {
    const fallback = createDefaultTrainerState('rs2', false);

    for (const bad of [null, undefined, '', '   ', '{invalid', '[]', '"text"', '42', 'null']) {
      const result = parseTrainerStateJson(bad, fallback);
      expect(result).toEqual(fallback);
      expect(result).not.toBe(fallback);
    }
  });

  it('parses full AS3 rsTrainer telemetry JSON and clamps out-of-range values', () => {
    const fallback = createDefaultTrainerState('rs2', false);
    const raw = JSON.stringify({
      game: 'rs1',
      running: true,
      godMode: true,
      infiniteAmmo: true,
      infiniteStamina: true,
      scrollTempo: 2.4,
      fps: 5,
      widescreen: true,
      viewWidth: 1066.4,
      soulons: 12_345.9,
      stars: 18,
      nbArmor: 2,
      nbProj: 10,
    });

    const parsed = parseTrainerStateJson(raw, fallback);
    expect(parsed).toEqual({
      game: 'rs1',
      connected: true,
      running: true,
      godMode: true,
      infiniteAmmo: true,
      infiniteStamina: true,
      scrollTempo: 1.5,
      fps: 8,
      widescreen: true,
      viewWidth: 1066,
      soulons: 12_345,
      stars: 18,
      nbArmor: 2,
      nbProj: 10,
    });
  });

  it('honors explicit connected=false, derives viewWidth from widescreen, and falls back on bad field types', () => {
    const fallback: ReturnType<typeof createDefaultTrainerState> = {
      ...createDefaultTrainerState('rs2', false),
      soulons: 500,
      stars: 4,
      nbArmor: 1,
      nbProj: 3,
    };

    const raw = JSON.stringify({
      game: 'unknown',
      connected: false,
      widescreen: true,
      scrollTempo: 'fast',
      fps: null,
      soulons: -50,
      stars: 'invalid',
      nbArmor: 2.9,
      nbProj: -3,
    });

    const parsed = parseTrainerStateJson(raw, fallback);
    expect(parsed).toEqual({
      game: 'rs2',
      connected: false,
      running: false,
      godMode: false,
      infiniteAmmo: false,
      infiniteStamina: false,
      scrollTempo: 1,
      fps: 30,
      widescreen: true,
      viewWidth: TRAINER_WIDESCREEN_VIEW_WIDTH,
      soulons: 0,
      stars: 4,
      nbArmor: 2,
      nbProj: 0,
    });

    const standardFromFlag = parseTrainerStateJson(
      JSON.stringify({ widescreen: false }),
      createDefaultTrainerState('rs2', true),
    );
    expect(standardFromFlag.widescreen).toBe(false);
    expect(standardFromFlag.viewWidth).toBe(TRAINER_STANDARD_VIEW_WIDTH);

    const preserveWidth = parseTrainerStateJson(
      JSON.stringify({ godMode: true }),
      createDefaultTrainerState('rs2', true),
    );
    expect(preserveWidth.widescreen).toBe(true);
    expect(preserveWidth.viewWidth).toBe(TRAINER_WIDESCREEN_VIEW_WIDTH);
  });

  it('clamps extreme scrollTempo and fps values strictly within valid AS3 trainer bounds', () => {
    const fallback = createDefaultTrainerState('rs2', true);
    const low = parseTrainerStateJson(
      JSON.stringify({ scrollTempo: 0.01, fps: 1, viewWidth: 0 }),
      fallback,
    );
    expect(low.scrollTempo).toBe(0.3);
    expect(low.fps).toBe(8);
    expect(low.viewWidth).toBe(TRAINER_WIDESCREEN_VIEW_WIDTH);

    const high = parseTrainerStateJson(
      JSON.stringify({ scrollTempo: 9.9, fps: 240 }),
      fallback,
    );
    expect(high.scrollTempo).toBe(1.5);
    expect(high.fps).toBe(60);
  });

  it('returns fallback cleanly on null, empty, non-object, or corrupt JSON payloads', () => {
    const fallback = createDefaultTrainerState('rs1', false);
    expect(parseTrainerStateJson(null, fallback)).toEqual(fallback);
    expect(parseTrainerStateJson('', fallback)).toEqual(fallback);
    expect(parseTrainerStateJson('{broken', fallback)).toEqual(fallback);
    expect(parseTrainerStateJson('[1,2,3]', fallback)).toEqual(fallback);
  });
});
