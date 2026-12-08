/**
 * Reverse-engineered Rogue Soul 1 game database types and search helpers.
 *
 * Strictly imported only by lazy-loaded Codex UI modules so `rs1Codex.json`
 * stays isolated inside the on-demand Codex Vite chunk.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import rs1CodexJson from '../data/rs1Codex.json';

export interface Rs1CodexMeta {
  title: string;
  developer: string;
  stage: {
    width: number;
    height: number;
    fps: number;
  };
  completionPointsMax: number;
  medalsMax: number;
  awardsTotal: number;
  storyClearBounty: number;
}

export interface Rs1ControlsData {
  forwards: number;
  backwards: number;
  jump: number;
  dropDown: number;
  slide: number;
  dagger: number;
  parachute: number;
  pause: number[];
  confirm: number[];
}

export interface Rs1PhysicsData {
  groundY: number;
  gravity: number;
  maxSpeedY: number;
  maxSpeedX: number;
  xDeath: number;
  yDeath: number;
  speedTuto: number;
  speedStart: number;
  maxSpeedStart: number;
  maxSpeed: number;
  maxSpeedPitch: number;
  increaseStart: number;
  increasePitch: number;
  firstDiveMeters: number;
  intervalBaseMeters: number;
  intervalPitchMeters: number;
  beginningMeters: number;
  baseKillScore: number;
  comboStepBonus: number;
  comboWindowFrames: number;
}

export interface Rs1MedalsData {
  distance: number[];
  reward: number[];
  challenge: number[];
}

export interface Rs1EnemyEntry {
  id: string;
  name: string;
  as3Class: string;
  firstZone: number;
  bounty: number;
  rangedImmune: boolean;
  awardUnlock: string;
  counterplay: string;
}

export interface Rs1ChallengeEntry {
  id: string;
  index: number;
  title: string;
  speedSummary: string;
  hudLoadout: string;
  scoringRule: string;
  medalThresholds: number[];
  description: string;
}

export interface Rs1SkinEntry {
  index: number;
  id: string;
  name: string;
  unlockPercent: number;
}

export interface Rs1WeaponEntry {
  id: string;
  name: string;
  unlockAward: string | null;
  requirement: string;
}

export interface Rs1TreasureEntry {
  id: string;
  name: string;
  value: number;
  note: string;
}

export interface Rs1AwardEntry {
  solName: string;
  title: string;
  target: number;
  description: string;
}

export interface Rs1AwardCollection {
  id: string;
  title: string;
  awards: Rs1AwardEntry[];
}

export interface Rs1CodexData {
  meta: Rs1CodexMeta;
  controls: Rs1ControlsData;
  physics: Rs1PhysicsData;
  medals: Rs1MedalsData;
  enemies: Rs1EnemyEntry[];
  challenges: Rs1ChallengeEntry[];
  skins: Rs1SkinEntry[];
  weapons: Rs1WeaponEntry[];
  treasures: Rs1TreasureEntry[];
  awardCollections: Rs1AwardCollection[];
}

export type Rs1SearchCategory =
  | 'enemy'
  | 'challenge'
  | 'award'
  | 'skin'
  | 'weapon'
  | 'treasure';

export const ALL_RS1_SEARCH_CATEGORIES: readonly Rs1SearchCategory[] = Object.freeze([
  'enemy',
  'challenge',
  'award',
  'skin',
  'weapon',
  'treasure',
]);

export interface Rs1SearchResult {
  category: Rs1SearchCategory;
  id: string;
  title: string;
  subtitle: string;
  score: number;
}

export const RS1_CODEX: Rs1CodexData = rs1CodexJson as Rs1CodexData;

/**
 * Computes the exact Rogue Soul 1 dive distance threshold (in meters) at the
 * end of a 1-based zone index (`zoneNumber >= 1`), matching `SequenceManager.as`:
 * Zone 1 -> 200m; Zone N -> prev + 250 + 65 * (N - 2).
 */
export function getRs1ZoneDiveDistance(zoneNumber: number): number {
  if (!Number.isFinite(zoneNumber) || zoneNumber < 1) {
    return 0;
  }
  const zone = Math.floor(zoneNumber);
  let distance = RS1_CODEX.physics.firstDiveMeters;
  let interval = RS1_CODEX.physics.intervalBaseMeters;
  for (let z = 2; z <= zone; z += 1) {
    distance += interval;
    interval += RS1_CODEX.physics.intervalPitchMeters;
  }
  return distance;
}

function matchScore(needle: string, tokens: readonly string[], fields: readonly string[]): number {
  let best = 0;
  const lowered = fields.map((f) => f.toLowerCase());

  for (let i = 0; i < lowered.length; i += 1) {
    const weight = i === 0 ? 1.3 : 1.0;
    const text = lowered[i];
    if (text === needle) {
      best = Math.max(best, Math.round(100 * weight));
    } else if (text.startsWith(needle)) {
      best = Math.max(best, Math.round(90 * weight));
    } else if (text.includes(needle)) {
      best = Math.max(best, Math.round(75 * weight));
    }
  }

  if (best > 0) {
    return best;
  }

  if (tokens.length > 1) {
    const combined = lowered.join(' ');
    if (tokens.every((token) => combined.includes(token))) {
      return 60;
    }
  }

  return 0;
}

/**
 * Case-insensitive ranked search across Rogue Soul 1 enemies, challenges,
 * awards, skins, weapons, and treasures.
 */
export function searchRs1Codex(
  query: string,
  categories?: readonly Rs1SearchCategory[],
): Rs1SearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [];
  }

  const allowed =
    categories !== undefined && categories.length > 0
      ? new Set<Rs1SearchCategory>(categories)
      : null;
  const allow = (cat: Rs1SearchCategory): boolean => allowed === null || allowed.has(cat);

  const tokens = needle.split(/\s+/).filter((token) => token.length > 0);
  const results: Rs1SearchResult[] = [];

  if (allow('enemy')) {
    for (const enemy of RS1_CODEX.enemies) {
      const score = matchScore(needle, tokens, [
        enemy.name,
        enemy.id,
        enemy.as3Class,
        enemy.awardUnlock,
        enemy.counterplay,
        enemy.rangedImmune ? 'ranged immune' : '',
      ]);
      if (score > 0) {
        results.push({
          category: 'enemy',
          id: enemy.id,
          title: enemy.name,
          subtitle: `Zone ${enemy.firstZone}+ · ${enemy.bounty} pts${enemy.rangedImmune ? ' · Ranged Immune' : ''}`,
          score,
        });
      }
    }
  }

  if (allow('challenge')) {
    for (const ch of RS1_CODEX.challenges) {
      const score = matchScore(needle, tokens, [
        ch.title,
        ch.id,
        ch.scoringRule,
        ch.description,
      ]);
      if (score > 0) {
        results.push({
          category: 'challenge',
          id: ch.id,
          title: ch.title,
          subtitle: `Challenge #${ch.index} · ${ch.speedSummary}`,
          score,
        });
      }
    }
  }

  if (allow('award')) {
    for (const col of RS1_CODEX.awardCollections) {
      for (const award of col.awards) {
        const score = matchScore(needle, tokens, [
          award.title,
          award.solName,
          col.title,
          award.description,
        ]);
        if (score > 0) {
          results.push({
            category: 'award',
            id: award.solName,
            title: award.title,
            subtitle: `${col.title} · Target ${award.target}`,
            score,
          });
        }
      }
    }
  }

  if (allow('skin')) {
    for (const skin of RS1_CODEX.skins) {
      const score = matchScore(needle, tokens, [skin.name, skin.id]);
      if (score > 0) {
        results.push({
          category: 'skin',
          id: skin.id,
          title: skin.name,
          subtitle: `RS1 Costume · Unlocks at ${skin.unlockPercent}%`,
          score,
        });
      }
    }
  }

  if (allow('weapon')) {
    for (const weapon of RS1_CODEX.weapons) {
      const score = matchScore(needle, tokens, [
        weapon.name,
        weapon.id,
        weapon.requirement,
      ]);
      if (score > 0) {
        results.push({
          category: 'weapon',
          id: weapon.id,
          title: weapon.name,
          subtitle: weapon.requirement,
          score,
        });
      }
    }
  }

  if (allow('treasure')) {
    for (const treasure of RS1_CODEX.treasures) {
      const score = matchScore(needle, tokens, [
        treasure.name,
        treasure.id,
        treasure.note,
      ]);
      if (score > 0) {
        results.push({
          category: 'treasure',
          id: treasure.id,
          title: treasure.name,
          subtitle: `${treasure.value} Soulons · ${treasure.note}`,
          score,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return results;
}
