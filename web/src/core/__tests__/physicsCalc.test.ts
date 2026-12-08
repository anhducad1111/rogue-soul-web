/**
 * Unit tests and JSON codex parity checks for deterministic AS3 physics and
 * progression simulation in `physicsCalc.ts`.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import codexJson from '../../data/codex.json';
import rs1CodexJson from '../../data/rs1Codex.json';
import {
  computeRs1ZoneDiveDistance,
  computeRs2ForwardVelocity,
  computeRs2GlideDrain,
  RS1_PHYSICS_CONSTANTS,
  RS2_PHYSICS_CONSTANTS,
  simulateRs1Progression,
  simulateRs2Trajectory,
} from '../physicsCalc';
import { getRs1ZoneDiveDistance } from '../rs1GameData';

describe('physicsCalc — AS3 codex JSON parity', () => {
  it('matches every Rogue Soul 2 physics constant in codex.json', () => {
    const p = codexJson.physics;
    const stage = codexJson.meta.stage;

    expect(RS2_PHYSICS_CONSTANTS.stageWidth).toBe(stage.width);
    expect(RS2_PHYSICS_CONSTANTS.stageHeight).toBe(stage.height);
    expect(RS2_PHYSICS_CONSTANTS.baseFps).toBe(stage.fps);
    expect(RS2_PHYSICS_CONSTANTS.groundY).toBe(p.groundY);
    expect(RS2_PHYSICS_CONSTANTS.gravity).toBe(p.gravity);
    expect(RS2_PHYSICS_CONSTANTS.gravityProj).toBe(p.gravityProj);
    expect(RS2_PHYSICS_CONSTANTS.maxSpeedY).toBe(p.maxSpeedY);
    expect(RS2_PHYSICS_CONSTANTS.maxSpeedX).toBe(p.maxSpeedX);
    expect(RS2_PHYSICS_CONSTANTS.xDeath).toBe(p.xDeath);
    expect(RS2_PHYSICS_CONSTANTS.yDeath).toBe(p.yDeath);
    expect(RS2_PHYSICS_CONSTANTS.baseSpeedX).toBe(p.baseSpeedX);
    expect(RS2_PHYSICS_CONSTANTS.projSpeedBase).toBe(p.projSpeedBase);
    expect(RS2_PHYSICS_CONSTANTS.glideCostBase).toBe(p.glideCostBase);
    expect(RS2_PHYSICS_CONSTANTS.jumpImpulse).toBe(p.jumpImpulse);
    expect(RS2_PHYSICS_CONSTANTS.doubleJumpImpulse).toBe(p.doubleJumpImpulse);
    expect(RS2_PHYSICS_CONSTANTS.coyoteFrames).toBe(p.coyoteFrames);
    expect(RS2_PHYSICS_CONSTANTS.staminaMax).toBe(p.staminaMax);
    expect(RS2_PHYSICS_CONSTANTS.staminaRegenPerFrame).toBe(p.staminaRegenPerFrame);
    expect(RS2_PHYSICS_CONSTANTS.glideTerminalFall).toBe(p.glideTerminalFall);
    expect(RS2_PHYSICS_CONSTANTS.invulnFrames).toBe(p.invulnFrames);
    expect(RS2_PHYSICS_CONSTANTS.comboBaseFrames).toBe(p.comboBaseFrames);
    expect(RS2_PHYSICS_CONSTANTS.comboBonusPerKill).toBe(p.comboBonusPerKill);
  });

  it('matches every Rogue Soul 1 physics constant in rs1Codex.json', () => {
    const p = rs1CodexJson.physics;
    const stage = rs1CodexJson.meta.stage;

    expect(RS1_PHYSICS_CONSTANTS.stageWidth).toBe(stage.width);
    expect(RS1_PHYSICS_CONSTANTS.stageHeight).toBe(stage.height);
    expect(RS1_PHYSICS_CONSTANTS.baseFps).toBe(stage.fps);
    expect(RS1_PHYSICS_CONSTANTS.groundY).toBe(p.groundY);
    expect(RS1_PHYSICS_CONSTANTS.gravity).toBe(p.gravity);
    expect(RS1_PHYSICS_CONSTANTS.maxSpeedY).toBe(p.maxSpeedY);
    expect(RS1_PHYSICS_CONSTANTS.maxSpeedX).toBe(p.maxSpeedX);
    expect(RS1_PHYSICS_CONSTANTS.xDeath).toBe(p.xDeath);
    expect(RS1_PHYSICS_CONSTANTS.yDeath).toBe(p.yDeath);
    expect(RS1_PHYSICS_CONSTANTS.speedTuto).toBe(p.speedTuto);
    expect(RS1_PHYSICS_CONSTANTS.speedStart).toBe(p.speedStart);
    expect(RS1_PHYSICS_CONSTANTS.maxSpeedStart).toBe(p.maxSpeedStart);
    expect(RS1_PHYSICS_CONSTANTS.maxSpeed).toBe(p.maxSpeed);
    expect(RS1_PHYSICS_CONSTANTS.maxSpeedPitch).toBe(p.maxSpeedPitch);
    expect(RS1_PHYSICS_CONSTANTS.increaseStart).toBe(p.increaseStart);
    expect(RS1_PHYSICS_CONSTANTS.increasePitch).toBe(p.increasePitch);
    expect(RS1_PHYSICS_CONSTANTS.firstDiveMeters).toBe(p.firstDiveMeters);
    expect(RS1_PHYSICS_CONSTANTS.intervalBaseMeters).toBe(p.intervalBaseMeters);
    expect(RS1_PHYSICS_CONSTANTS.intervalPitchMeters).toBe(p.intervalPitchMeters);
    expect(RS1_PHYSICS_CONSTANTS.beginningMeters).toBe(p.beginningMeters);
    expect(RS1_PHYSICS_CONSTANTS.baseKillScore).toBe(p.baseKillScore);
    expect(RS1_PHYSICS_CONSTANTS.comboStepBonus).toBe(p.comboStepBonus);
    expect(RS1_PHYSICS_CONSTANTS.comboWindowFrames).toBe(p.comboWindowFrames);
  });

  it('matches getRs1ZoneDiveDistance across Zones 1..12 and handles invalid zones', () => {
    expect(computeRs1ZoneDiveDistance(0)).toBe(0);
    expect(computeRs1ZoneDiveDistance(-3)).toBe(0);
    expect(computeRs1ZoneDiveDistance(Number.NaN)).toBe(0);
    for (let z = 1; z <= 12; z += 1) {
      expect(computeRs1ZoneDiveDistance(z)).toBe(getRs1ZoneDiveDistance(z));
    }
  });
});

describe('physicsCalc — RS2 helper formulas', () => {
  it('computes exact glide stamina drain for levels 0..5 with clamping', () => {
    expect(computeRs2GlideDrain(0)).toBe(3.15);
    expect(computeRs2GlideDrain(1)).toBe(2.78);
    expect(computeRs2GlideDrain(5)).toBe(1.3);
    expect(computeRs2GlideDrain(-4)).toBe(3.15);
    expect(computeRs2GlideDrain(99)).toBe(1.3);
    expect(computeRs2GlideDrain(Number.NaN)).toBe(3.15);
  });

  it('computes exact AS3 forward velocity across Agility 0..3 and scroll speeds', () => {
    // At agility=0, scroll=7: 2.15 + 0 + 7 / 2.1 = 5.4833... -> 5.48
    expect(computeRs2ForwardVelocity(0, 7)).toBe(5.48);
    // At agility=3 (1.02), scroll=7: 2.15 + 1.02 + 7 / (2.1 - 0.34) = 7.1472... -> 7.15
    expect(computeRs2ForwardVelocity(3, 7)).toBe(7.15);
    expect(computeRs2ForwardVelocity(3, 14)).toBeGreaterThan(computeRs2ForwardVelocity(0, 14));
    expect(computeRs2ForwardVelocity(Number.NaN, Number.NaN)).toBe(5.48);
  });
});

describe('physicsCalc — simulateRs2Trajectory', () => {
  it('simulates default double-jump arc with deterministic apex, timing, and SVG polyline', () => {
    const res = simulateRs2Trajectory();

    expect(res.params).toEqual({
      doubleJump: true,
      glide: false,
      glideLevel: 0,
      agilityLevel: 0,
      scrollSpeed: 7,
      scrollTempo: 1,
      fps: 30,
      holdForward: true,
      startingStamina: 130,
    });
    expect(res.points[0].frame).toBe(0);
    expect(res.points[0].heightPx).toBe(0);
    expect(res.points[0].worldY).toBe(560);
    expect(res.points[res.points.length - 1].phase).toBe('land');
    expect(res.points[res.points.length - 1].heightPx).toBe(0);
    expect(res.apexHeightPx).toBeGreaterThan(180);
    expect(res.apexFrame).toBeGreaterThan(8);
    expect(res.hangTimeFrames).toBeGreaterThan(25);
    expect(res.hangTimeMs).toBe(Math.round((res.hangTimeFrames / 30) * 1000));
    expect(res.glideActivated).toBe(false);
    expect(res.glideDurationFrames).toBe(0);
    expect(res.staminaRemaining).toBe(130);
    expect(res.coyoteWindowMs).toBe(167);
    expect(res.invulnWindowMs).toBe(1500);
    expect(res.comboWindowMs).toBe(4000);
    expect(res.comboGauntletWindowMs).toBe(5000);
    expect(res.svgViewBox).toBe('0 0 320 120');
    expect(res.svgGroundY).toBe(108);
    expect(res.svgPolylinePoints.split(' ')).toHaveLength(res.points.length);
    expect(res.svgAreaPoints.startsWith('12,108 ')).toBe(true);
    expect(res.svgApexMarker.y).toBe(12);
    expect(res.svgDoubleJumpMarker).not.toBeNull();
  });

  it('simulates single-jump arc without double jump and without holding forward', () => {
    const single = simulateRs2Trajectory({ doubleJump: false, holdForward: false });
    const withDouble = simulateRs2Trajectory({ doubleJump: true, holdForward: true });

    expect(single.svgDoubleJumpMarker).toBeNull();
    expect(single.forwardVelocityPxPerFrame).toBe(0);
    expect(single.apexHeightPx).toBeLessThan(withDouble.apexHeightPx);
    expect(single.hangTimeFrames).toBeLessThan(withDouble.hangTimeFrames);
    expect(single.horizontalSpanPx).toBeLessThan(withDouble.horizontalSpanPx);
    expect(single.horizontalSpanMeters).toBeGreaterThan(0);
  });

  it('extends glide duration and hang time from Gliding Lvl 0 to Lvl 5', () => {
    const glide0 = simulateRs2Trajectory({ doubleJump: true, glide: true, glideLevel: 0 });
    const glide5 = simulateRs2Trajectory({ doubleJump: true, glide: true, glideLevel: 5 });

    expect(glide0.glideActivated).toBe(true);
    expect(glide5.glideActivated).toBe(true);
    expect(glide0.glideDrainPerFrame).toBe(3.15);
    expect(glide5.glideDrainPerFrame).toBe(1.3);
    // Lvl 0 runs out of stamina mid-air (~42 frames, staminaRemaining === 0);
    // Lvl 5 glides all the way to ground touchdown (~90 frames) with stamina left over!
    expect(glide0.glideDurationFrames).toBeGreaterThanOrEqual(41);
    expect(glide0.glideDurationFrames).toBeLessThanOrEqual(43);
    expect(glide5.glideDurationFrames).toBeGreaterThan(80);
    expect(glide5.glideDurationMs).toBe(Math.round((glide5.glideDurationFrames / 30) * 1000));
    expect(glide5.hangTimeFrames).toBeGreaterThan(glide0.hangTimeFrames);
    expect(glide5.horizontalSpanPx).toBeGreaterThan(glide0.horizontalSpanPx);
    expect(glide0.staminaRemaining).toBe(0);
    expect(glide5.staminaRemaining).toBeGreaterThan(0);
  });

  it('supports single jump directly into glide when doubleJump is disabled', () => {
    const res = simulateRs2Trajectory({ doubleJump: false, glide: true, glideLevel: 2 });
    expect(res.svgDoubleJumpMarker).toBeNull();
    expect(res.glideActivated).toBe(true);
    expect(res.glideDurationFrames).toBeGreaterThan(40);
    expect(res.points.some((pt) => pt.phase === 'glide')).toBe(true);
  });

  it('locks out glide when starting stamina is below 4x drain threshold', () => {
    // At Lvl 0, drain=3.15 -> min stamina = 12.6
    const blocked = simulateRs2Trajectory({
      doubleJump: true,
      glide: true,
      glideLevel: 0,
      startingStamina: 10,
    });
    expect(blocked.glideActivated).toBe(false);
    expect(blocked.glideDurationFrames).toBe(0);
    expect(blocked.staminaRemaining).toBe(10);

    // Same 10 stamina at Lvl 5 (drain=1.30 -> min=5.2) succeeds briefly
    const allowed = simulateRs2Trajectory({
      doubleJump: true,
      glide: true,
      glideLevel: 5,
      startingStamina: 10,
    });
    expect(allowed.glideActivated).toBe(true);
    expect(allowed.glideDurationFrames).toBeGreaterThan(0);
    expect(allowed.staminaRemaining).toBe(0);
  });

  it('scales real-time windows and horizontal velocity across Trainer Tempo and FPS', () => {
    const slow = simulateRs2Trajectory({
      scrollTempo: 0.5,
      fps: 15,
      agilityLevel: 0,
      scrollSpeed: 10,
    });
    const fast = simulateRs2Trajectory({
      scrollTempo: 1.5,
      fps: 60,
      agilityLevel: 3,
      scrollSpeed: 10,
    });

    expect(slow.coyoteWindowMs).toBe(333);
    expect(fast.coyoteWindowMs).toBe(83);
    expect(slow.invulnWindowMs).toBe(3000);
    expect(fast.invulnWindowMs).toBe(750);
    expect(slow.effectiveScrollPxPerFrame).toBe(5);
    expect(fast.effectiveScrollPxPerFrame).toBe(15);
    expect(fast.effectiveScrollPxPerSec).toBe(900);
    expect(fast.horizontalSpanPx).toBeGreaterThan(slow.horizontalSpanPx);
  });

  it('clamps extreme or non-finite parameters safely', () => {
    const res = simulateRs2Trajectory({
      glideLevel: -99,
      agilityLevel: 99,
      scrollSpeed: 999,
      scrollTempo: 99,
      fps: 999,
      startingStamina: Number.POSITIVE_INFINITY,
      svgWidth: 10,
      svgHeight: 9999,
      svgPadding: -5,
    });

    expect(res.params.glideLevel).toBe(0);
    expect(res.params.agilityLevel).toBe(3);
    expect(res.params.scrollSpeed).toBe(14);
    expect(res.params.scrollTempo).toBe(1.5);
    expect(res.params.fps).toBe(60);
    expect(res.params.startingStamina).toBe(130);
    expect(res.svgViewBox).toBe('0 0 80 480');
    expect(res.svgGroundY).toBe(480);
  });
});

describe('physicsCalc — simulateRs1Progression', () => {
  it('computes 10-zone RS1 dive distance curve, speed caps, and combo window at defaults', () => {
    const res = simulateRs1Progression();

    expect(res.params).toEqual({ zones: 10, scrollTempo: 1, fps: 30 });
    expect(res.zonePoints).toHaveLength(10);
    expect(res.zonePoints[0]).toMatchObject({
      zone: 1,
      intervalMeters: 200,
      cumulativeDiveMeters: 200,
      baseMaxSpeedPxPerFrame: 9,
      effectiveMaxSpeedPxPerFrame: 9,
      effectiveMaxSpeedPxPerSec: 270,
      accelerationPerFrame: 0.0015,
    });
    expect(res.zonePoints[1].cumulativeDiveMeters).toBe(450);
    expect(res.zonePoints[1].baseMaxSpeedPxPerFrame).toBe(9.9);
    // Speed cap hits 14.0 at Zone 7 and remains capped
    expect(res.zonePoints[5].baseMaxSpeedPxPerFrame).toBe(13.5);
    expect(res.zonePoints[6].baseMaxSpeedPxPerFrame).toBe(14);
    expect(res.zonePoints[9].baseMaxSpeedPxPerFrame).toBe(14);
    expect(res.totalDistanceMeters).toBe(getRs1ZoneDiveDistance(10));
    expect(res.comboWindowFrames).toBe(110);
    expect(res.comboWindowMs).toBe(3667);
    expect(res.startScrollPxPerFrame).toBe(7);
    expect(res.capScrollPxPerFrame).toBe(14);
    expect(res.capScrollPxPerSec).toBe(420);
    expect(res.totalEstimatedTimeSec).toBeGreaterThan(200);
    expect(res.svgViewBox).toBe('0 0 320 120');
    expect(res.svgSpeedPolylinePoints.split(' ')).toHaveLength(10);
    expect(res.svgDivePolylinePoints.split(' ')).toHaveLength(10);
  });

  it('handles single-zone progression and Trainer Tempo/FPS scaling', () => {
    const single = simulateRs1Progression({
      zones: 1,
      scrollTempo: 0.5,
      fps: 60,
      svgWidth: 200,
      svgHeight: 100,
      svgPadding: 10,
    });

    expect(single.zonePoints).toHaveLength(1);
    expect(single.totalDistanceMeters).toBe(200);
    expect(single.comboWindowMs).toBe(1833);
    expect(single.startScrollPxPerFrame).toBe(3.5);
    expect(single.capScrollPxPerFrame).toBe(7);
    expect(single.capScrollPxPerSec).toBe(420);
    expect(single.svgViewBox).toBe('0 0 200 100');
    // Single point centered horizontally at x = 10 + 0.5 * 180 = 100
    expect(single.svgSpeedPolylinePoints.startsWith('100,')).toBe(true);
    expect(single.svgDivePolylinePoints).toBe('100,10');
  });
});
