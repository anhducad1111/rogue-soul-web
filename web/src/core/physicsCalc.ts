/**
 * Pure deterministic AS3 physics simulator and progression calculator for
 * Rogue Soul 1 and Rogue Soul 2 Web Edition.
 *
 * Strictly zero DOM, zero Ruffle runtime, and zero JSON imports so UI callers
 * (such as the lazy Codex drawer) never inflate the main entry bundle.
 *
 * All constants mirror decompiled ActionScript 3 source (`src/system/Physics.as`,
 * `src/characters/Rogue.as`, `src/game/ScrollingManager.as`, `src/system/Upgrades.as`)
 * and are verified for parity against `codex.json` and `rs1Codex.json` in unit tests.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import {
  clampScrollTempo,
  clampTrainerFps,
  TRAINER_DEFAULT_FPS,
  TRAINER_DEFAULT_SCROLL_TEMPO,
  TRAINER_SCROLL_TEMPO_MAX,
} from './trainerState';

export const RS2_PHYSICS_CONSTANTS = Object.freeze({
  stageWidth: 800,
  stageHeight: 600,
  baseFps: 30,
  groundY: 560,
  gravity: 2.8,
  gravityProj: 1.4,
  maxSpeedY: 40,
  maxSpeedX: 30,
  xDeath: -170,
  yDeath: 730,
  baseSpeedX: 2.15,
  agilityPerLevel: 0.34,
  agilityMaxLevel: 3,
  projSpeedBase: 18,
  projSpeedPerDexLevel: 2,
  dexterityMaxLevel: 4,
  glideCostBase: 3.15,
  glideCostReductionPerLevel: 0.37,
  glideMaxLevel: 5,
  jumpImpulse: -24,
  doubleJumpImpulse: -21.6,
  coyoteFrames: 5,
  staminaMax: 130,
  staminaRegenPerFrame: 0.65,
  glideTerminalFall: 2.5,
  glideFallPitch: 0.2,
  glideMinStaminaFactor: 4,
  invulnFrames: 45,
  dodgeInvulnFrames: 25,
  comboBaseFrames: 120,
  comboGauntletBonusFrames: 30,
  comboBonusPerKill: 0.3,
  defaultCampaignScrollSpeed: 7.0,
  minScrollSpeed: 5.0,
  maxScrollSpeed: 14.0,
  pixelsPerMeter: 48,
} as const);

export const RS1_PHYSICS_CONSTANTS = Object.freeze({
  stageWidth: 800,
  stageHeight: 600,
  baseFps: 30,
  groundY: 560,
  gravity: 2.8,
  maxSpeedY: 40,
  maxSpeedX: 30,
  xDeath: -170,
  yDeath: 730,
  speedTuto: 6,
  speedStart: 7,
  maxSpeedStart: 9,
  maxSpeed: 14,
  maxSpeedPitch: 0.9,
  increaseStart: 0.0015,
  increasePitch: 0.00025,
  firstDiveMeters: 200,
  intervalBaseMeters: 250,
  intervalPitchMeters: 65,
  beginningMeters: 80,
  baseKillScore: 10,
  comboStepBonus: 5,
  comboWindowFrames: 110,
  pixelsPerMeter: 48,
} as const);

export type TrajectoryPhase = 'jump' | 'double-jump' | 'glide' | 'fall' | 'land';

export interface Rs2TrajectoryParams {
  doubleJump?: boolean;
  glide?: boolean;
  glideLevel?: number;
  agilityLevel?: number;
  scrollSpeed?: number;
  scrollTempo?: number;
  fps?: number;
  holdForward?: boolean;
  startingStamina?: number;
  svgWidth?: number;
  svgHeight?: number;
  svgPadding?: number;
}

export interface ResolvedRs2TrajectoryParams {
  readonly doubleJump: boolean;
  readonly glide: boolean;
  readonly glideLevel: number;
  readonly agilityLevel: number;
  readonly scrollSpeed: number;
  readonly scrollTempo: number;
  readonly fps: number;
  readonly holdForward: boolean;
  readonly startingStamina: number;
}

export interface TrajectoryPoint {
  readonly frame: number;
  readonly xPx: number;
  readonly heightPx: number;
  readonly worldY: number;
  readonly vy: number;
  readonly stamina: number;
  readonly phase: TrajectoryPhase;
}

export interface SvgCoord {
  readonly x: number;
  readonly y: number;
}

export interface Rs2TrajectoryResult {
  readonly params: ResolvedRs2TrajectoryParams;
  readonly points: readonly TrajectoryPoint[];
  readonly apexHeightPx: number;
  readonly apexFrame: number;
  readonly hangTimeFrames: number;
  readonly hangTimeMs: number;
  readonly glideDurationFrames: number;
  readonly glideDurationMs: number;
  readonly glideDrainPerFrame: number;
  readonly glideMinStaminaRequired: number;
  readonly glideActivated: boolean;
  readonly horizontalSpanPx: number;
  readonly horizontalSpanMeters: number;
  readonly effectiveScrollPxPerFrame: number;
  readonly effectiveScrollPxPerSec: number;
  readonly forwardVelocityPxPerFrame: number;
  readonly coyoteWindowMs: number;
  readonly invulnWindowMs: number;
  readonly comboWindowMs: number;
  readonly comboGauntletWindowMs: number;
  readonly staminaRemaining: number;
  readonly svgViewBox: string;
  readonly svgGroundY: number;
  readonly svgPolylinePoints: string;
  readonly svgAreaPoints: string;
  readonly svgApexMarker: SvgCoord;
  readonly svgDoubleJumpMarker: SvgCoord | null;
}

export interface Rs1ProgressionParams {
  zones?: number;
  scrollTempo?: number;
  fps?: number;
  svgWidth?: number;
  svgHeight?: number;
  svgPadding?: number;
}

export interface ResolvedRs1ProgressionParams {
  readonly zones: number;
  readonly scrollTempo: number;
  readonly fps: number;
}

export interface Rs1ZonePoint {
  readonly zone: number;
  readonly intervalMeters: number;
  readonly cumulativeDiveMeters: number;
  readonly baseMaxSpeedPxPerFrame: number;
  readonly effectiveMaxSpeedPxPerFrame: number;
  readonly effectiveMaxSpeedPxPerSec: number;
  readonly accelerationPerFrame: number;
  readonly estimatedZoneDurationSec: number;
}

export interface Rs1ProgressionResult {
  readonly params: ResolvedRs1ProgressionParams;
  readonly zonePoints: readonly Rs1ZonePoint[];
  readonly comboWindowFrames: number;
  readonly comboWindowMs: number;
  readonly startScrollPxPerFrame: number;
  readonly capScrollPxPerFrame: number;
  readonly capScrollPxPerSec: number;
  readonly totalDistanceMeters: number;
  readonly totalEstimatedTimeSec: number;
  readonly svgViewBox: string;
  readonly svgSpeedPolylinePoints: string;
  readonly svgDivePolylinePoints: string;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampNumber(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function framesToMs(frames: number, fps: number): number {
  return Math.round((frames / fps) * 1000);
}

/**
 * Computes Rogue Soul 2 glide stamina drain per frame for Gliding upgrade level 0..5.
 * Exact AS3 formula: `3.15 - 0.37 * level`.
 */
export function computeRs2GlideDrain(glideLevel: number): number {
  const lvl = clampInt(glideLevel, 0, RS2_PHYSICS_CONSTANTS.glideMaxLevel, 0);
  return roundTo(
    RS2_PHYSICS_CONSTANTS.glideCostBase - RS2_PHYSICS_CONSTANTS.glideCostReductionPerLevel * lvl,
    2,
  );
}

/**
 * Computes Rogue Soul 2 forward horizontal movement velocity (px/frame) when holding Right.
 * Exact AS3 formula from `Rogue._manageMove`:
 * `2.15 + agility + scrollSpeed / (2.1 - agility / 3)` where `agility = 0.34 * level`.
 */
export function computeRs2ForwardVelocity(agilityLevel: number, scrollSpeed: number): number {
  const lvl = clampInt(agilityLevel, 0, RS2_PHYSICS_CONSTANTS.agilityMaxLevel, 0);
  const speed = clampNumber(
    scrollSpeed,
    0,
    RS2_PHYSICS_CONSTANTS.maxSpeedX,
    RS2_PHYSICS_CONSTANTS.defaultCampaignScrollSpeed,
  );
  const agility = lvl * RS2_PHYSICS_CONSTANTS.agilityPerLevel;
  return roundTo(RS2_PHYSICS_CONSTANTS.baseSpeedX + agility + speed / (2.1 - agility / 3), 2);
}

/**
 * Computes cumulative dive distance (meters) for a Rogue Soul 1 zone (1-indexed).
 * Exact AS3 SequenceManager formula:
 * Zone 1 -> 200 m; Zone N -> prev + 250 + 65 * (N - 2).
 */
export function computeRs1ZoneDiveDistance(zoneNumber: number): number {
  if (!Number.isFinite(zoneNumber) || zoneNumber < 1) {
    return 0;
  }
  const zone = Math.floor(zoneNumber);
  let distance = RS1_PHYSICS_CONSTANTS.firstDiveMeters;
  let interval = RS1_PHYSICS_CONSTANTS.intervalBaseMeters;
  for (let z = 2; z <= zone; z += 1) {
    distance += interval;
    interval += RS1_PHYSICS_CONSTANTS.intervalPitchMeters;
  }
  return distance;
}

/**
 * Simulates a deterministic Rogue Soul 2 jump / double-jump / glide trajectory
 * frame-by-frame using verified AS3 physics constants and Trainer Tempo/FPS scaling.
 */
export function simulateRs2Trajectory(params: Rs2TrajectoryParams = {}): Rs2TrajectoryResult {
  const doubleJump = params.doubleJump ?? true;
  const glide = params.glide ?? false;
  const glideLevel = clampInt(params.glideLevel, 0, RS2_PHYSICS_CONSTANTS.glideMaxLevel, 0);
  const agilityLevel = clampInt(params.agilityLevel, 0, RS2_PHYSICS_CONSTANTS.agilityMaxLevel, 0);
  const scrollSpeed = roundTo(
    clampNumber(
      params.scrollSpeed,
      RS2_PHYSICS_CONSTANTS.minScrollSpeed,
      RS2_PHYSICS_CONSTANTS.maxScrollSpeed,
      RS2_PHYSICS_CONSTANTS.defaultCampaignScrollSpeed,
    ),
    2,
  );
  const scrollTempo = roundTo(
    clampScrollTempo(params.scrollTempo ?? TRAINER_DEFAULT_SCROLL_TEMPO),
    2,
  );
  const fps = clampTrainerFps(params.fps ?? TRAINER_DEFAULT_FPS);
  const holdForward = params.holdForward ?? true;
  const startingStamina = roundTo(
    clampNumber(
      params.startingStamina,
      0,
      RS2_PHYSICS_CONSTANTS.staminaMax,
      RS2_PHYSICS_CONSTANTS.staminaMax,
    ),
    1,
  );
  const svgWidth = clampInt(params.svgWidth, 80, 1200, 320);
  const svgHeight = clampInt(params.svgHeight, 48, 480, 120);
  const svgPadding = clampInt(params.svgPadding, 0, 32, 12);

  const effectiveScrollPxPerFrame = roundTo(scrollSpeed * scrollTempo, 2);
  const forwardVelocityPxPerFrame = holdForward
    ? computeRs2ForwardVelocity(agilityLevel, effectiveScrollPxPerFrame)
    : 0;
  const worldStepPxPerFrame = effectiveScrollPxPerFrame + forwardVelocityPxPerFrame;

  const glideDrainPerFrame = computeRs2GlideDrain(glideLevel);
  const glideMinStaminaRequired = roundTo(
    glideDrainPerFrame * RS2_PHYSICS_CONSTANTS.glideMinStaminaFactor,
    2,
  );

  let frame = 0;
  let xPx = 0;
  let heightPx = 0;
  let vy: number = RS2_PHYSICS_CONSTANTS.jumpImpulse;
  let stamina = startingStamina;
  let usedDoubleJump = false;
  let doubleJumpFrameIndex: number | null = null;
  let gliding = false;
  let glideActivated = false;
  let isTired = false;
  let glideDurationFrames = 0;
  let apexHeightPx = 0;
  let apexFrame = 0;
  let apexIndex = 0;

  const points: TrajectoryPoint[] = [
    {
      frame: 0,
      xPx: 0,
      heightPx: 0,
      worldY: RS2_PHYSICS_CONSTANTS.groundY,
      vy,
      stamina,
      phase: 'jump',
    },
  ];

  // Loop termination is mathematically guaranteed because stamina drains >= 1.30/frame
  // while gliding and gravity accelerates downward by +2.8 px/frame^2 otherwise.
  while (heightPx > 0 || frame === 0) {
    frame += 1;
    let phase: TrajectoryPhase;

    if (doubleJump && !usedDoubleJump && vy >= 0) {
      usedDoubleJump = true;
      doubleJumpFrameIndex = points.length - 1;
      vy = RS2_PHYSICS_CONSTANTS.doubleJumpImpulse;
      phase = 'double-jump';
    } else if (glide && !isTired && (!doubleJump || usedDoubleJump) && vy >= 0) {
      if (!gliding) {
        if (stamina >= glideMinStaminaRequired) {
          gliding = true;
          glideActivated = true;
          vy = 0;
        } else {
          isTired = true;
        }
      }

      if (gliding) {
        stamina = Math.max(0, stamina - glideDrainPerFrame);
        vy = Math.min(
          RS2_PHYSICS_CONSTANTS.glideTerminalFall,
          vy + RS2_PHYSICS_CONSTANTS.glideFallPitch,
        );
        glideDurationFrames += 1;
        if (stamina <= 0) {
          gliding = false;
          isTired = true;
        }
        phase = 'glide';
      } else {
        phase = 'fall';
      }
    } else if (vy < 0) {
      phase = usedDoubleJump ? 'double-jump' : 'jump';
    } else {
      phase = 'fall';
    }

    xPx += worldStepPxPerFrame;
    const nextHeight = heightPx - vy;

    if (nextHeight <= 0) {
      heightPx = 0;
      points.push({
        frame,
        xPx: roundTo(xPx, 1),
        heightPx: 0,
        worldY: RS2_PHYSICS_CONSTANTS.groundY,
        vy: roundTo(vy, 2),
        stamina: roundTo(stamina, 1),
        phase: 'land',
      });
      break;
    }

    heightPx = nextHeight;
    if (heightPx > apexHeightPx) {
      apexHeightPx = heightPx;
      apexFrame = frame;
      apexIndex = points.length;
    }

    points.push({
      frame,
      xPx: roundTo(xPx, 1),
      heightPx: roundTo(heightPx, 1),
      worldY: roundTo(RS2_PHYSICS_CONSTANTS.groundY - heightPx, 1),
      vy: roundTo(vy, 2),
      stamina: roundTo(stamina, 1),
      phase,
    });

    if (!gliding) {
      vy = Math.min(RS2_PHYSICS_CONSTANTS.maxSpeedY, vy + RS2_PHYSICS_CONSTANTS.gravity);
    }
  }

  const plotW = Math.max(1, svgWidth - svgPadding * 2);
  const plotH = Math.max(1, svgHeight - svgPadding * 2);
  const svgGroundY = roundTo(svgHeight - svgPadding, 1);
  const maxX = Math.max(1, xPx);
  const maxY = Math.max(1, apexHeightPx);

  const toSvg = (point: TrajectoryPoint): SvgCoord => ({
    x: roundTo(svgPadding + (point.xPx / maxX) * plotW, 1),
    y: roundTo(svgGroundY - (point.heightPx / maxY) * plotH, 1),
  });

  const svgCoords = points.map(toSvg);
  const svgPolylinePoints = svgCoords.map((pt) => `${pt.x},${pt.y}`).join(' ');
  const firstCoord = svgCoords[0];
  const lastCoord = svgCoords[svgCoords.length - 1];
  const svgAreaPoints = `${firstCoord.x},${svgGroundY} ${svgPolylinePoints} ${lastCoord.x},${svgGroundY}`;
  const svgApexMarker = svgCoords[apexIndex];
  const svgDoubleJumpMarker =
    doubleJumpFrameIndex !== null ? svgCoords[doubleJumpFrameIndex] : null;

  const horizontalSpanPx = roundTo(xPx, 1);

  return {
    params: {
      doubleJump,
      glide,
      glideLevel,
      agilityLevel,
      scrollSpeed,
      scrollTempo,
      fps,
      holdForward,
      startingStamina,
    },
    points,
    apexHeightPx: roundTo(apexHeightPx, 1),
    apexFrame,
    hangTimeFrames: frame,
    hangTimeMs: framesToMs(frame, fps),
    glideDurationFrames,
    glideDurationMs: framesToMs(glideDurationFrames, fps),
    glideDrainPerFrame,
    glideMinStaminaRequired,
    glideActivated,
    horizontalSpanPx,
    horizontalSpanMeters: roundTo(horizontalSpanPx / RS2_PHYSICS_CONSTANTS.pixelsPerMeter, 2),
    effectiveScrollPxPerFrame,
    effectiveScrollPxPerSec: roundTo(effectiveScrollPxPerFrame * fps, 1),
    forwardVelocityPxPerFrame,
    coyoteWindowMs: framesToMs(RS2_PHYSICS_CONSTANTS.coyoteFrames, fps),
    invulnWindowMs: framesToMs(RS2_PHYSICS_CONSTANTS.invulnFrames, fps),
    comboWindowMs: framesToMs(RS2_PHYSICS_CONSTANTS.comboBaseFrames, fps),
    comboGauntletWindowMs: framesToMs(
      RS2_PHYSICS_CONSTANTS.comboBaseFrames + RS2_PHYSICS_CONSTANTS.comboGauntletBonusFrames,
      fps,
    ),
    staminaRemaining: roundTo(stamina, 1),
    svgViewBox: `0 0 ${svgWidth} ${svgHeight}`,
    svgGroundY,
    svgPolylinePoints,
    svgAreaPoints,
    svgApexMarker,
    svgDoubleJumpMarker,
  };
}

/**
 * Simulates Rogue Soul 1 zone-dive distance milestones, speed cap ramp, and
 * real-time combo window across Trainer Scroll Tempo (0.3x..1.5x) and FPS (8..60).
 */
export function simulateRs1Progression(params: Rs1ProgressionParams = {}): Rs1ProgressionResult {
  const zones = clampInt(params.zones, 1, 15, 10);
  const scrollTempo = roundTo(
    clampScrollTempo(params.scrollTempo ?? TRAINER_DEFAULT_SCROLL_TEMPO),
    2,
  );
  const fps = clampTrainerFps(params.fps ?? TRAINER_DEFAULT_FPS);
  const svgWidth = clampInt(params.svgWidth, 80, 1200, 320);
  const svgHeight = clampInt(params.svgHeight, 48, 480, 120);
  const svgPadding = clampInt(params.svgPadding, 0, 32, 12);

  const zonePoints: Rs1ZonePoint[] = [];
  let prevDive = 0;
  let totalEstimatedTimeSec = 0;

  for (let zone = 1; zone <= zones; zone += 1) {
    const cumulativeDiveMeters = computeRs1ZoneDiveDistance(zone);
    const intervalMeters = cumulativeDiveMeters - prevDive;
    prevDive = cumulativeDiveMeters;

    const baseMaxSpeedPxPerFrame = Math.min(
      RS1_PHYSICS_CONSTANTS.maxSpeed,
      roundTo(
        RS1_PHYSICS_CONSTANTS.maxSpeedStart + RS1_PHYSICS_CONSTANTS.maxSpeedPitch * (zone - 1),
        2,
      ),
    );
    const effectiveMaxSpeedPxPerFrame = roundTo(baseMaxSpeedPxPerFrame * scrollTempo, 2);
    const effectiveMaxSpeedPxPerSec = roundTo(effectiveMaxSpeedPxPerFrame * fps, 1);
    const accelerationPerFrame = roundTo(
      RS1_PHYSICS_CONSTANTS.increaseStart + RS1_PHYSICS_CONSTANTS.increasePitch * (zone - 1),
      5,
    );
    const avgBaseSpeed = (RS1_PHYSICS_CONSTANTS.speedStart + baseMaxSpeedPxPerFrame) / 2;
    const effectiveAvgSpeedPxPerSec = avgBaseSpeed * scrollTempo * fps;
    const estimatedZoneDurationSec = roundTo(
      (intervalMeters * RS1_PHYSICS_CONSTANTS.pixelsPerMeter) / effectiveAvgSpeedPxPerSec,
      1,
    );
    totalEstimatedTimeSec += estimatedZoneDurationSec;

    zonePoints.push({
      zone,
      intervalMeters,
      cumulativeDiveMeters,
      baseMaxSpeedPxPerFrame,
      effectiveMaxSpeedPxPerFrame,
      effectiveMaxSpeedPxPerSec,
      accelerationPerFrame,
      estimatedZoneDurationSec,
    });
  }

  const plotW = Math.max(1, svgWidth - svgPadding * 2);
  const plotH = Math.max(1, svgHeight - svgPadding * 2);
  const baselineY = svgHeight - svgPadding;
  const maxScaledSpeed = RS1_PHYSICS_CONSTANTS.maxSpeed * TRAINER_SCROLL_TEMPO_MAX;
  const maxDive = zonePoints[zonePoints.length - 1].cumulativeDiveMeters;

  const xForIndex = (index: number): number => {
    const ratio = zones === 1 ? 0.5 : index / (zones - 1);
    return roundTo(svgPadding + ratio * plotW, 1);
  };

  const svgSpeedPolylinePoints = zonePoints
    .map((pt, idx) => {
      const x = xForIndex(idx);
      const y = roundTo(baselineY - (pt.effectiveMaxSpeedPxPerFrame / maxScaledSpeed) * plotH, 1);
      return `${x},${y}`;
    })
    .join(' ');

  const svgDivePolylinePoints = zonePoints
    .map((pt, idx) => {
      const x = xForIndex(idx);
      const y = roundTo(baselineY - (pt.cumulativeDiveMeters / maxDive) * plotH, 1);
      return `${x},${y}`;
    })
    .join(' ');

  const startScrollPxPerFrame = roundTo(RS1_PHYSICS_CONSTANTS.speedStart * scrollTempo, 2);
  const capScrollPxPerFrame = roundTo(RS1_PHYSICS_CONSTANTS.maxSpeed * scrollTempo, 2);

  return {
    params: {
      zones,
      scrollTempo,
      fps,
    },
    zonePoints,
    comboWindowFrames: RS1_PHYSICS_CONSTANTS.comboWindowFrames,
    comboWindowMs: framesToMs(RS1_PHYSICS_CONSTANTS.comboWindowFrames, fps),
    startScrollPxPerFrame,
    capScrollPxPerFrame,
    capScrollPxPerSec: roundTo(capScrollPxPerFrame * fps, 1),
    totalDistanceMeters: maxDive,
    totalEstimatedTimeSec: roundTo(totalEstimatedTimeSec, 1),
    svgViewBox: `0 0 ${svgWidth} ${svgHeight}`,
    svgSpeedPolylinePoints,
    svgDivePolylinePoints,
  };
}
