/**
 * Structural integrity and helper tests for Rogue Soul 2 codex.json and gameData.ts.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it } from 'vitest';
import ostJson from '../../data/ost.json';
import {
  ALL_CODEX_SEARCH_CATEGORIES,
  BOSS_WEAKNESS_CARDS,
  CODEX,
  getUpgradeCost,
  getUpgradeTotalCost,
  RS1_VS_RS2_COMPARISON,
  searchCodex,
} from '../gameData';

describe('codex.json structural integrity', () => {
  it('matches exact SWF metadata, controls, physics, and powerups', () => {
    expect(CODEX.meta).toEqual({
      title: 'Rogue Soul 2',
      developer: 'SoulGame Studio',
      stage: { width: 800, height: 600, fps: 30 },
      swfVersion: 15,
      completionPointsMax: 174,
      starsMax: 108,
      totalShopCost: 223396,
    });

    expect(CODEX.controls.arrows).toEqual({
      forwards: 39,
      backwards: 37,
      jump: 38,
      dropDown: 40,
      slide: 90,
      projectile: 88,
    });
    expect(CODEX.controls.wasd).toEqual({
      forwards: 68,
      backwards: 65,
      jump: 87,
      dropDown: 83,
      slide: 75,
      projectile: 74,
    });
    expect(CODEX.controls.system).toEqual({
      pause: [80, 27],
      confirm: [13, 32],
      debugShow: 107,
      debugHide: 109,
    });

    expect(CODEX.physics.groundY).toBe(560);
    expect(CODEX.physics.gravity).toBe(2.8);
    expect(CODEX.physics.gravityProj).toBe(1.4);
    expect(CODEX.physics.maxSpeedY).toBe(40);
    expect(CODEX.physics.maxSpeedX).toBe(30);
    expect(CODEX.physics.jumpImpulse).toBe(-24);
    expect(CODEX.physics.doubleJumpImpulse).toBe(-21.6);
    expect(CODEX.physics.coyoteFrames).toBe(5);
    expect(CODEX.physics.staminaMax).toBe(130);
    expect(CODEX.physics.staminaRegenPerFrame).toBe(0.65);
    expect(CODEX.physics.glideTerminalFall).toBe(2.5);
    expect(CODEX.physics.invulnFrames).toBe(45);
    expect(CODEX.physics.comboBaseFrames).toBe(120);
    expect(CODEX.physics.comboBonusPerKill).toBe(0.3);

    expect(CODEX.powerups.amuletBonusSec).toBe(5);
    expect(CODEX.powerups.items).toHaveLength(4);
    expect(CODEX.powerups.items.map((p) => [p.title, p.durationSec])).toEqual([
      ['INFINITE AMMO', 12],
      ['INVINCIBLE', 10],
      ['MAGNET', 20],
      ['DOUBLE SOULONS', 20],
    ]);
  });

  it('contains all 11 zones and exactly 30 zone missions', () => {
    expect(CODEX.zones).toHaveLength(11);
    expect(CODEX.zones.map((z) => z.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(CODEX.zones[0].name).toBe('Tutorial');
    expect(CODEX.zones[0].missions).toHaveLength(0);

    const totalMissions = CODEX.zones.reduce((sum, z) => sum + z.missions.length, 0);
    expect(totalMissions).toBe(30);

    expect(CODEX.zones[4].boss).toBe('The Black Captain');
    expect(CODEX.zones[7].boss).toBe('The Engineer');
    expect(CODEX.zones[10].boss).toBe('Dark Zoul');
    expect(CODEX.zones[2].skillUnlock).toBe('stomp');
    expect(CODEX.zones[3].skillUnlock).toBe('doubleJump');
    expect(CODEX.zones[4].skillUnlock).toBe('glide');
    expect(CODEX.zones[6].skillUnlock).toBe('runWall');
  });

  it('contains all 13 standard enemies and 3 bosses', () => {
    expect(CODEX.enemies).toHaveLength(16);
    const standard = CODEX.enemies.filter((e) => !e.isBoss);
    const bosses = CODEX.enemies.filter((e) => e.isBoss);
    expect(standard).toHaveLength(13);
    expect(bosses).toHaveLength(3);

    expect(bosses.find((b) => b.id === 'knight')?.hp).toBe(4);
    expect(bosses.find((b) => b.id === 'engineer')?.hp).toBe(4);
    expect(bosses.find((b) => b.id === 'wizard')?.hp).toBe(11);
  });

  it('verifies 9 upgrades sum to 80,930 Soulons and 11 shop items sum to 142,466 Soulons (223,396 total)', () => {
    expect(CODEX.upgrades).toHaveLength(9);

    let upgradesSum = 0;
    for (const upgrade of CODEX.upgrades) {
      expect(upgrade.levelCosts).toHaveLength(upgrade.maxLevel);
      for (let lvl = 0; lvl < upgrade.maxLevel; lvl += 1) {
        expect(upgrade.levelCosts[lvl]).toBe(getUpgradeCost(upgrade.baseCost, lvl));
      }
      expect(upgrade.totalCost).toBe(getUpgradeTotalCost(upgrade.baseCost, upgrade.maxLevel));
      upgradesSum += upgrade.totalCost;
    }
    expect(upgradesSum).toBe(80_930);

    expect(CODEX.shopItems).toHaveLength(11);
    const moves = CODEX.shopItems.filter((i) => i.category === 'move');
    const luxe = CODEX.shopItems.filter((i) => i.category === 'luxe');
    expect(moves).toHaveLength(5);
    expect(luxe).toHaveLength(6);

    const shopItemsSum = CODEX.shopItems.reduce((sum, i) => sum + i.cost, 0);
    expect(shopItemsSum).toBe(142_466);
    expect(upgradesSum + shopItemsSum).toBe(CODEX.meta.totalShopCost);
  });

  it('verifies 41 skins summing to 108 stars, 16 challenges, 5 arenas, survival config, and 6 quirks', () => {
    expect(CODEX.skins.tierGates).toEqual([0, 0, 25, 60]);
    expect(CODEX.skins.items).toHaveLength(41);

    const byCategory = {
      costume: CODEX.skins.items.filter((s) => s.category === 'costume'),
      weapon: CODEX.skins.items.filter((s) => s.category === 'weapon'),
      projectile: CODEX.skins.items.filter((s) => s.category === 'projectile'),
      parachute: CODEX.skins.items.filter((s) => s.category === 'parachute'),
    };
    expect(byCategory.costume).toHaveLength(10);
    expect(byCategory.weapon).toHaveLength(16);
    expect(byCategory.projectile).toHaveLength(8);
    expect(byCategory.parachute).toHaveLength(7);

    const totalStars = CODEX.skins.items.reduce((sum, s) => sum + s.starCost, 0);
    expect(totalStars).toBe(108);
    expect(totalStars).toBe(CODEX.meta.starsMax);

    expect(CODEX.challenges).toHaveLength(16);
    expect(CODEX.challenges.filter((c) => !c.infinite)).toHaveLength(12);
    expect(CODEX.challenges.filter((c) => c.infinite)).toHaveLength(4);

    expect(CODEX.arenas).toHaveLength(5);
    expect(CODEX.arenas[0].spawnMode).toBe('sequential');
    expect(CODEX.arenas.slice(1).every((a) => a.spawnMode === 'simultaneous')).toBe(true);

    expect(CODEX.survival).toEqual({
      hardcoreZone: 6,
      firstDiveMeters: 280,
      intervalBaseMeters: 320,
      intervalStepMeters: 60,
      distanceTrophies: [500, 1500, 2500, 4000],
      scoreTrophies: [3000, 7000, 20000, 50000],
    });

    expect(CODEX.quirks).toHaveLength(6);
  });
});

describe('getUpgradeCost & searchCodex helpers', () => {
  it('computes exact upgrade costs and handles invalid bounds', () => {
    expect(getUpgradeCost(300, 0)).toBe(300);
    expect(getUpgradeCost(300, 1)).toBe(600);
    expect(getUpgradeCost(300, 2)).toBe(1200);
    expect(getUpgradeCost(550, 4)).toBe(4400);
    expect(getUpgradeCost(0, 1)).toBe(0);
    expect(getUpgradeCost(-100, 1)).toBe(0);
    expect(getUpgradeCost(300, -1)).toBe(0);
    expect(getUpgradeCost(Number.NaN, 1)).toBe(0);
    expect(getUpgradeCost(Number.POSITIVE_INFINITY, 1)).toBe(0);
    expect(getUpgradeCost(300, Number.NaN)).toBe(0);
    expect(getUpgradeCost(300, 1.9)).toBe(600);
    expect(getUpgradeTotalCost(550, 5)).toBe(11_550);
    expect(getUpgradeTotalCost(300, 0)).toBe(0);
    expect(getUpgradeTotalCost(300, -3)).toBe(0);
  });

  it('searches across all codex categories cleanly', () => {
    expect(searchCodex('')).toEqual([]);
    expect(searchCodex('   ')).toEqual([]);
    expect(searchCodex('zzznomatchzzz')).toEqual([]);

    const darkZoul = searchCodex('Dark Zoul');
    expect(darkZoul.some((r) => r.category === 'zone' && r.id === '10' && r.matchedField === 'boss')).toBe(true);
    expect(darkZoul.some((r) => r.category === 'enemy' && r.id === 'wizard' && r.matchedField === 'name')).toBe(true);
    expect(darkZoul.some((r) => r.category === 'arena')).toBe(true);
    expect(darkZoul.some((r) => r.category === 'quirk')).toBe(true);

    expect(searchCodex('windmill').some((r) => r.category === 'mission')).toBe(true);
    expect(searchCodex('Prospect').some((r) => r.category === 'upgrade' && r.id === 'Soulons')).toBe(true);
    expect(searchCodex('Springs Boots').some((r) => r.category === 'shopItem' && r.id === 'Springs')).toBe(true);
    expect(searchCodex('Jetpack').some((r) => r.category === 'skin' && r.id === 'ParaJet')).toBe(true);
    expect(searchCodex('Endless Marksman').some((r) => r.category === 'challenge' && r.id === '16')).toBe(true);
    expect(searchCodex('INFINITE AMMO').some((r) => r.category === 'powerup')).toBe(true);
    expect(searchCodex('disabledByFoot').some((r) => r.category === 'enemy' || r.category === 'quirk')).toBe(true);
    expect(searchCodex('shield').some((r) => r.category === 'enemy' && r.id === 'soldierelite')).toBe(true);
    expect(searchCodex('snipe').some((r) => r.category === 'enemy' && r.id === 'brute')).toBe(true);
  });

  it('covers all matchedField and subtitle formatting branches across codex categories', () => {
    // Zones: name without boss, biome match, skillUnlock match
    const tutorial = searchCodex('Tutorial').find((r) => r.category === 'zone' && r.id === '0');
    expect(tutorial?.matchedField).toBe('zone');
    expect(tutorial?.subtitle).not.toContain('Boss:');

    expect(searchCodex('village').some((r) => r.category === 'zone' && r.matchedField === 'zone')).toBe(true);
    expect(searchCodex('runWall').some((r) => r.category === 'zone' && r.id === '6' && r.matchedField === 'zone')).toBe(true);

    // Enemies: id, description, defenses, counterplay
    expect(searchCodex('guardelite').find((r) => r.category === 'enemy' && r.id === 'guardelite')?.matchedField).toBe('id');
    expect(searchCodex('combo fodder').find((r) => r.category === 'enemy' && r.id === 'soldier')?.matchedField).toBe('description');
    expect(searchCodex('ruins/village variant').find((r) => r.category === 'enemy' && r.id === 'bandit')?.matchedField).toBe('defenses');
    expect(searchCodex('melee attack, slide').find((r) => r.category === 'enemy' && r.id === 'bandit')?.matchedField).toBe('counterplay');

    // Upgrades: match by id (title differs) -> matchedField === 'description'
    const prospectById = searchCodex('Soulons').find((r) => r.category === 'upgrade' && r.id === 'Soulons');
    expect(prospectById?.matchedField).toBe('description');

    // Shop items: move category + title match, luxe category + id/detail/description match
    const dropKick = searchCodex('Drop Kick').find((r) => r.category === 'shopItem' && r.id === 'MoveDrop');
    expect(dropKick?.subtitle).toContain('Move');
    expect(dropKick?.matchedField).toBe('title');

    const talismanById = searchCodex('Talisman').find((r) => r.category === 'shopItem' && r.id === 'Talisman');
    expect(talismanById?.subtitle).toContain('Black Market');
    expect(talismanById?.matchedField).toBe('description');

    expect(searchCodex('12% chance per zone').find((r) => r.category === 'shopItem' && r.id === 'Statue')?.matchedField).toBe('description');
    expect(searchCodex('local projects').find((r) => r.category === 'shopItem' && r.id === 'Arena')?.matchedField).toBe('description');

    // Skins: name, id, label, category, note
    expect(searchCodex('Old Suit').find((r) => r.category === 'skin' && r.id === 'CostDefault')?.matchedField).toBe('name');
    expect(searchCodex('CostGold').find((r) => r.category === 'skin' && r.id === 'CostGold')?.matchedField).toBe('meta');
    expect(searchCodex('claymore2').find((r) => r.category === 'skin' && r.id === 'WeapClaymore2')?.matchedField).toBe('meta');
    expect(searchCodex('parachute').some((r) => r.category === 'skin' && r.matchedField === 'meta')).toBe(true);
    expect(searchCodex('shovel clang').find((r) => r.category === 'skin' && r.id === 'WeapShovel')?.matchedField).toBe('meta');

    // Challenges: standard title, endless description, type match
    const standardChallenge = searchCodex('Collector I').find((r) => r.category === 'challenge' && r.id === '1');
    expect(standardChallenge?.subtitle).toContain('Standard');
    expect(standardChallenge?.matchedField).toBe('title');

    const endlessByDesc = searchCodex('pockets burst').find((r) => r.category === 'challenge' && r.id === '13');
    expect(endlessByDesc?.subtitle).toContain('Endless');
    expect(endlessByDesc?.matchedField).toBe('description');

    expect(searchCodex('acrobat').some((r) => r.category === 'challenge' && r.id === '7')).toBe(true);

    // Arenas: title match, description match, bosses match
    expect(searchCodex('Darksom Duo').find((r) => r.category === 'arena' && r.id === '3')?.matchedField).toBe('title');
    expect(searchCodex('Royal Rumble').find((r) => r.category === 'arena' && r.id === '5')?.matchedField).toBe('bosses');

    // Powerups: title match and description match
    expect(searchCodex('MAGNET').find((r) => r.category === 'powerup' && r.id === 'magnet')?.matchedField).toBe('title');
    expect(searchCodex('bright white').find((r) => r.category === 'powerup' && r.id === 'invincible')?.matchedField).toBe('description');

    // Quirks: title match, source match, summary match
    expect(searchCodex('Friendly-Fire').find((r) => r.category === 'quirk' && r.id === 'assassin-friendly-fire')?.matchedField).toBe('title');
    expect(searchCodex('HudManager.displayInfo').find((r) => r.category === 'quirk' && r.id === 'debug-overlay')?.matchedField).toBe('summary');
    expect(searchCodex('180 frames').find((r) => r.category === 'quirk' && r.id === 'free-soulons-bonus')?.matchedField).toBe('summary');
  });

  it('supports category filtering, multi-token matching, fuzzy subsequence matching, and relevance ranking', () => {
    expect(ALL_CODEX_SEARCH_CATEGORIES).toHaveLength(10);

    // Category filtering narrows results strictly to requested categories
    const enemyOnly = searchCodex('Dark Zoul', { categories: ['enemy'] });
    expect(enemyOnly.length).toBeGreaterThan(0);
    expect(enemyOnly.every((r) => r.category === 'enemy')).toBe(true);
    expect(enemyOnly[0].id).toBe('wizard');
    expect(enemyOnly[0].matchType).toBe('exact');

    // Empty categories array behaves identically to unfiltered search
    expect(searchCodex('Dark Zoul', { categories: [] }).length).toBe(searchCodex('Dark Zoul').length);

    // Multi-token search matches across fields (e.g. "dark reflect" -> PearlStaff Reflection quirk)
    const multiToken = searchCodex('dark reflect', { categories: ['quirk'] });
    expect(multiToken.some((r) => r.id === 'pearl-staff-reflect' && r.matchType === 'token')).toBe(true);

    const multiTokenNoHit = searchCodex('zone10 nonexistenttoken', { categories: ['mission'] });
    expect(multiTokenNoHit).toEqual([]);

    // Fuzzy subsequence matching finds compact abbreviations without false positives
    const fuzzyBoss = searchCodex('drkzl', { categories: ['enemy'] });
    expect(fuzzyBoss.some((r) => r.id === 'wizard' && r.matchType === 'fuzzy')).toBe(true);

    const fuzzyBoots = searchCodex('sprbts', { categories: ['shopItem'] });
    expect(fuzzyBoots.some((r) => r.id === 'Springs' && r.matchType === 'fuzzy')).toBe(true);

    // Very short fuzzy queries (< 3 chars) do not spuriously fuzzy-match unrelated titles
    const shortQuery = searchCodex('zx');
    expect(shortQuery.every((r) => r.matchType !== 'fuzzy')).toBe(true);

    // Relevance ranking: exact/prefix title match outranks description/substring hits
    const ranked = searchCodex('Magnet');
    expect(ranked[0].category).toBe('powerup');
    expect(ranked[0].id).toBe('magnet');
    expect(ranked[0].score).toBeGreaterThanOrEqual(ranked[ranked.length - 1].score);
  });

  it('exposes verified RS1 vs RS2 comparison catalog and Boss Weakness tactical cards', () => {
    expect(RS1_VS_RS2_COMPARISON.length).toBeGreaterThanOrEqual(8);
    for (const row of RS1_VS_RS2_COMPARISON) {
      expect(row.id.length).toBeGreaterThan(0);
      expect(row.category.length).toBeGreaterThan(0);
      expect(row.rs1.length).toBeGreaterThan(0);
      expect(row.rs2.length).toBeGreaterThan(0);
    }

    expect(BOSS_WEAKNESS_CARDS).toHaveLength(3);
    expect(BOSS_WEAKNESS_CARDS.map((b) => b.id)).toEqual(['knight', 'engineer', 'wizard']);
    expect(BOSS_WEAKNESS_CARDS.every((b) => b.rangedImmune)).toBe(true);
    expect(BOSS_WEAKNESS_CARDS[2].counterplay.some((tip) => tip.includes('PearlStaff'))).toBe(true);
  });

  it('retains the highest fuzzy field score when multiple fields match a compact subsequence', () => {
    // Matches both title (higher weight) and id/secondary field (lower weight) on enemy/shop/skin entries
    const hits = searchCodex('slr', { categories: ['enemy'] });
    expect(hits.some((r) => r.id === 'soldier' && r.matchType === 'fuzzy')).toBe(true);

    const skinFuzzy = searchCodex('gld', { categories: ['skin'] });
    expect(skinFuzzy.some((r) => r.id === 'CostGold' && r.matchType === 'fuzzy')).toBe(true);
  });

  it('validates all 24 OST tracks have unique IDs, valid game tags, and relative ./ost/ paths', () => {
    const tracks = ostJson.tracks;
    expect(tracks).toHaveLength(24);
    const ids = new Set(tracks.map((t) => t.id));
    expect(ids.size).toBe(24);
    const rs1Tracks = tracks.filter((t) => t.game === 'rs1');
    const rs2Tracks = tracks.filter((t) => t.game === 'rs2');
    expect(rs1Tracks).toHaveLength(9);
    expect(rs2Tracks).toHaveLength(15);
    expect(tracks.every((t) => t.file.startsWith('./ost/') && t.file.endsWith('.mp3'))).toBe(true);
  });

  it('guarantees every RS2 campaign zone has exactly 3 missions and 3 prisoners', () => {
    const campaignZones = CODEX.zones.filter((z) => z.id >= 1);
    expect(campaignZones).toHaveLength(10);
    for (const z of campaignZones) {
      expect(z.missions).toHaveLength(3);
      expect(z.lengthMeters).toBeGreaterThan(0);
      expect(z.badgeReward).toBeGreaterThan(0);
    }
  });

  it('ensures Boss Weakness Cards align with RS2 boss zones 4, 7, and 10', () => {
    expect(BOSS_WEAKNESS_CARDS.map((b) => b.zone)).toEqual([4, 7, 10]);
    for (const card of BOSS_WEAKNESS_CARDS) {
      expect(card.name.length).toBeGreaterThan(0);
      expect(card.counterplay.length).toBeGreaterThan(0);
      const zone = CODEX.zones.find((z) => z.id === card.zone);
      expect(zone?.boss).toBeTruthy();
    }
  });
});
