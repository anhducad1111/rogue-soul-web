/**
 * Lightweight zero-JSON Rogue Soul 2 schema constants shared by save inspection,
 * save building, and profile panels so initial bundles stay decoupled from the
 * full Codex encyclopedia JSON (`codex.json` / `comparison.json`).
 *
 * Parity with `CODEX` in `codex.json` is verified mechanically in
 * `src/core/__tests__/rs2Schema.test.ts`.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type SkinCategory = 'costume' | 'weapon' | 'projectile' | 'parachute';

export interface Rs2UpgradeSchemaEntry {
  readonly id: string;
  readonly title: string;
  readonly maxLevel: number;
}

export interface Rs2SkinSchemaEntry {
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly category: SkinCategory;
  readonly starCost: number;
  readonly order: number;
}

export const RS2_COMPLETION_POINTS_MAX = 174 as const;
export const RS2_STARS_MAX = 108 as const;

export const RS2_ARROW_CONTROLS: Readonly<
  Record<'forwards' | 'backwards' | 'jump' | 'dropDown' | 'slide' | 'projectile', number>
> = Object.freeze({
  forwards: 39,
  backwards: 37,
  jump: 38,
  dropDown: 40,
  slide: 90,
  projectile: 88,
});

export const RS2_SURVIVAL_DISTANCE_TROPHIES: readonly number[] = Object.freeze([
  500, 1500, 2500, 4000,
]);

export const RS2_SURVIVAL_SCORE_TROPHIES: readonly number[] = Object.freeze([
  3000, 7000, 20000, 50000,
]);

export const RS2_UPGRADE_SCHEMA: readonly Rs2UpgradeSchemaEntry[] = Object.freeze([
  { id: 'Agility', title: 'AGILITY', maxLevel: 3 },
  { id: 'Ammunition', title: 'AMMUNITION', maxLevel: 5 },
  { id: 'Armor', title: 'ARMOR', maxLevel: 1 },
  { id: 'Dexterity', title: 'DEXTERITY', maxLevel: 4 },
  { id: 'Dodge', title: 'DODGE', maxLevel: 5 },
  { id: 'Luck', title: 'LUCK', maxLevel: 5 },
  { id: 'Parachute', title: 'GLIDING', maxLevel: 5 },
  { id: 'Piercing', title: 'PIERCING', maxLevel: 5 },
  { id: 'Soulons', title: 'PROSPECT', maxLevel: 5 },
]);

export const RS2_SHOP_ITEM_IDS: readonly string[] = Object.freeze([
  'MoveDrop',
  'MoveFlip',
  'MoveHeadbutt',
  'MoveStab',
  'MoveUpSlash',
  'Amulet',
  'Gauntlet',
  'Arena',
  'Springs',
  'Statue',
  'Talisman',
]);

export const RS2_SKIN_SCHEMA: readonly Rs2SkinSchemaEntry[] = Object.freeze([
  { id: 'CostDefault', label: 'default', name: 'Old Suit', category: 'costume', starCost: 0, order: 1 },
  { id: 'CostHobo', label: 'hobo', name: 'Like a Hobo', category: 'costume', starCost: 3, order: 2 },
  { id: 'CostAssassin', label: 'assassin', name: 'Assassin', category: 'costume', starCost: 3, order: 3 },
  { id: 'CostSoldier', label: 'soldier', name: 'Soldier', category: 'costume', starCost: 3, order: 4 },
  { id: 'CostHood', label: 'hood', name: 'Borin Hood', category: 'costume', starCost: 3, order: 5 },
  { id: 'CostBig', label: 'big', name: 'Barbare', category: 'costume', starCost: 3, order: 6 },
  { id: 'CostDeath', label: 'death', name: 'Avenger', category: 'costume', starCost: 3, order: 7 },
  { id: 'CostGentleman', label: 'gentleman', name: 'Gentleman', category: 'costume', starCost: 3, order: 8 },
  { id: 'CostBlack', label: 'black', name: 'Wizard', category: 'costume', starCost: 3, order: 9 },
  { id: 'CostGold', label: 'gold', name: 'Goldy', category: 'costume', starCost: 3, order: 10 },

  { id: 'WeapDefault', label: 'default', name: 'Rusty Dagger', category: 'weapon', starCost: 0, order: 1 },
  { id: 'WeapSword2', label: 'sword2', name: "Orc's Blade", category: 'weapon', starCost: 2, order: 2 },
  { id: 'WeapSpear', label: 'spear', name: 'Trainning Spear', category: 'weapon', starCost: 2, order: 3 },
  { id: 'WeapCimitar1', label: 'cimitar1', name: 'Captain Cimitar', category: 'weapon', starCost: 2, order: 4 },
  { id: 'WeapCane', label: 'cane', name: 'Cane', category: 'weapon', starCost: 3, order: 5 },
  { id: 'WeapDagger1', label: 'dagger1', name: 'Sharp Dagger', category: 'weapon', starCost: 3, order: 6 },
  { id: 'WeapAxe', label: 'axe', name: 'Iron Axe', category: 'weapon', starCost: 3, order: 7 },
  { id: 'WeapCimitar2', label: 'cimitar2', name: 'Double Spear', category: 'weapon', starCost: 3, order: 8 },
  { id: 'WeapUmbrella', label: 'umbrella', name: 'Umbrella', category: 'weapon', starCost: 3, order: 9 },
  { id: 'WeapBone', label: 'bone', name: 'Bone', category: 'weapon', starCost: 3, order: 10 },
  { id: 'WeapClaymore', label: 'claymore', name: 'Claymore', category: 'weapon', starCost: 3, order: 11 },
  { id: 'WeapShovel', label: 'shovel', name: 'Shovel', category: 'weapon', starCost: 3, order: 12 },
  { id: 'WeapHammer', label: 'hammer', name: 'Heavy Hammer', category: 'weapon', starCost: 3, order: 13 },
  { id: 'WeapScepter', label: 'scepter', name: 'Golden Scepter', category: 'weapon', starCost: 3, order: 14 },
  { id: 'WeapStaff', label: 'staff', name: 'Staff', category: 'weapon', starCost: 3, order: 15 },
  { id: 'WeapClaymore2', label: 'claymore2', name: 'Cloudy Sword', category: 'weapon', starCost: 3, order: 16 },

  { id: 'ProjDefault', label: 'default', name: 'Dagger', category: 'projectile', starCost: 0, order: 1 },
  { id: 'ProjApple', label: 'apple', name: 'Apple', category: 'projectile', starCost: 3, order: 2 },
  { id: 'ProjShuriken', label: 'shuriken', name: 'Shuriken', category: 'projectile', starCost: 3, order: 3 },
  { id: 'ProjAxe', label: 'axe', name: 'Throwing Axe', category: 'projectile', starCost: 3, order: 4 },
  { id: 'ProjJavelin', label: 'javelin', name: 'Javelin', category: 'projectile', starCost: 3, order: 5 },
  { id: 'ProjBomb', label: 'bomb', name: 'Bomb', category: 'projectile', starCost: 3, order: 6 },
  { id: 'ProjDuck', label: 'duck', name: 'Plastic Duck', category: 'projectile', starCost: 3, order: 7 },
  { id: 'ProjBow', label: 'bow', name: 'Short Bow', category: 'projectile', starCost: 3, order: 8 },

  { id: 'ParaDefault', label: 'default', name: 'Sand Parachute', category: 'parachute', starCost: 0, order: 1 },
  { id: 'ParaHarlequin', label: 'harlequin', name: 'Harlequin Glider', category: 'parachute', starCost: 3, order: 2 },
  { id: 'ParaSoulgame', label: 'soulgame', name: 'SoulGame Balloon', category: 'parachute', starCost: 3, order: 3 },
  { id: 'ParaUmbrella', label: 'umbrella', name: 'Umbrella', category: 'parachute', starCost: 3, order: 4 },
  { id: 'ParaLeaf', label: 'leaf', name: 'Giant Leaf', category: 'parachute', starCost: 3, order: 5 },
  { id: 'ParaGolden', label: 'golden', name: 'Golden Parachute', category: 'parachute', starCost: 3, order: 6 },
  { id: 'ParaJet', label: 'jet', name: 'Jetpack', category: 'parachute', starCost: 3, order: 7 },
]);
