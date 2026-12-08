# Rogue Soul 2 - Master Data Catalog & Economy Reference

**Author:** Duke Nguyen (`duc.nguyen@onethesis.com`)  
**Verification Basis:** Decompiled ActionScript 3 source (`SequenceManager.as`, `ScrollingManager.as`, `SoulonsManager.as`, `Upgrades.as`, `ShopItems.as`, `SkinManager.as`, `StarsManager.as`, `Missions.as`, `Challenge.as`, `ChallengesStats.as`, `Arena.as`, `ArenaStats.as`, `Survival.as`, `SurvivalStats.as`, `ZonesStats.as`, `Menu.as`, `Texts.as`).

---

## 1. Campaign Zones (Zones 0..10)

Campaign consists of **11** zones: Zone 0 (Tutorial) and Zones 1..10 (Main Campaign). Each Campaign Zone `1..10` contains 3 Missions (1 star each) and 3 Prisoners (1 star each) = **6 stars per zone** (**60 Campaign stars total**), plus 3 badges (`Complete`, `Perfect`, `100% Complete`), each awarding `SoulonsManager.badgeReward = 100 + 100 * zone` Soulons on first earn.

### Complete Zone Matrix

| Zone | Biome | Length (`m`) | Start Speed (+Fast) | Max Speed | Skill Unlock | Boss (`BOSS_ZONE`) | Loot Seq | Badge Reward (x3 max) | Sequences Pool (`SEQUENCES[z]`) | Prisoner Sequences (`PRISONERS[z]`) |
| :---: | :--- | ---: | :--- | ---: | :--- | :--- | :--- | ---: | :--- | :--- |
| **0** | `ruins` | 140 | `5.0` (fixed) | `5.0` | *(Tutorial)* | None | None | N/A | `Tuto1`, `Tuto2`, `Tuto3` (sequential) | *(none)* |
| **1** | `ruins` | 240 | `5.2` (`7.7`) | `9.5` | None | None | None | 200 (600) | `R1`, `R2`, `R3`, `R4`, `R23` | `Rp1`, `Rp2`, `Rp3` |
| **2** | `town` | 280 | `5.4` (`7.9`) | `10.0` | **Stomp** (`stomp`) | None | None | 300 (900) | `T1`, `T2`, `T3`, `T4`, `T5`, `T24` | `Tp1`, `Tp2`, `Tp3` |
| **3** | `village` | 325 | `5.6` (`8.1`) | `10.5` | **Double Jump** (`doubleJump`) | None | None | 400 (1,200) | `V1`, `V2`, `V3`, `V4`, `V5` | `Vp1`, `Vp2`, `Vp3` |
| **4** | `ruins` | 350 | `5.8` (`8.3`) | `11.0` | **Glide** (`glide`) | **The Black Captain** (`Knight`) | `SeqLoot1` | 500 (1,500) | `R1`, `R20`, `R5`, `R6`, `R7`, `R21` | `Rp4`, `Rp5`, `Rp1` |
| **5** | `town` | 375 | `6.0` (`8.5`) | `11.5` | None *(Challenges unlock post-Z5)* | None | None | 600 (1,800) | `T6`, `T7`, `T8`, `T9`, `T10`, `T11` | `Tp4`, `Tp5`, `Tp6` |
| **6** | `village` | 400 | `6.2` (`8.7`) | `12.0` | **Wall Run** (`runWall`) | None | None | 700 (2,100) | `V6`, `V7`, `V8`, `V9`, `V10`, `V16`, `C2` | `Vp5`, `Vp4`, `Vp6` |
| **7** | `ruins` | 425 | `6.4` (`8.9`) | `12.5` | None | **The Engineer** (`Engineer`) | `SeqLoot2` | 800 (2,400) | `R1`, `R2`, `R8`, `R9`, `R10`, `R11`, `R22` | `Rp3`, `Rp6`, `Rp7` |
| **8** | `town` | 450 | `6.6` (`9.1`) | `13.0` | None | None | None | 900 (2,700) | `T12`, `T13`, `T14`, `T15`, `T16`, `T17`, `T18` | `Tp8`, `Tp9`, `Tp7` |
| **9** | `village` | 475 | `6.8` (`9.3`) | `13.5` | None | None | None | 1,000 (3,000) | `V2`, `V5`, `V11`, `V12`, `V13`, `V14`, `V15`, `V20` | `Vp9`, `Vp7`, `Vp8` |
| **10** | `ruins` | 550 | `7.0` (`9.5`) | `14.0` | None *(Survival unlocks post-Z10)* | **Dark Zoul** (`Wizard`) | `SeqLoot3` | 1,100 (3,300) | `R4`, `R12`, `R13`, `R14`, `R15`, `R16`, `R17`, `R18`, `R19` | `Rp10`, `Rp8`, `Rp9` |

*Total first-time Campaign badge Soulons across Zones 1..10: `3 * (200 + 300 + ... + 1,100) = 19,500` Soulons. Prisoners trigger at `zoneLength * 0.25`, `0.50`, `0.75`.*

### Enemy Zone Unlock Matrix (`SequenceManager.ENEMY_ZONE`)

`1` = eligible to spawn from `EnemyBox` in Campaign; `0` = suppressed. All enemies are allowed in Survival and Challenges.

| Enemy Class | Z0 | Z1 | Z2 | Z3 | Z4 | Z5 | Z6 | Z7 | Z8 | Z9 | Z10 | Notes |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| `Soldier` / `Bandit` | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | Biome-skinned (`Bandit` in Ruins / 50% Village) |
| `Guard` / `Marauder` | 0 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | Biome-skinned (`Marauder` in Ruins / 50% Village) |
| `Archer` | 0 | 0 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | Introduces Zone 2 |
| `Captain` | 0 | 0 | 0 | 1 | **0** | 1 | 1 | 1 | 1 | 1 | 1 | Intentionally disabled in Zone 4 (Black Captain zone) |
| `Mage` | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | Introduces Zone 4 |
| `Brute` | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 1 | 1 | 1 | Introduces Zone 5 |
| `SoldierElite` | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 1 | 1 | Introduces Zone 6 |
| `Berserker` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 1 | Introduces Zone 7 |
| `Assassin` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 1 | Introduces Zone 7 |
| `GuardElite` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | Introduces Zone 8 |
| `Cultist` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | Exclusive to Zone 10 in Campaign |

### Item & Treasure Zone Unlock Matrix (`SequenceManager.ITEM_ZONE`)

Allowed in Campaign when `zone >= ITEM_ZONE[id]`. All items allowed in Survival and Challenges.

| Min Zone | Unlocked Items & Base Values (`Item.VALUES`) |
| :---: | :--- |
| **0** | `Coin` (Challenge), `Soulon1` (1), `Soulon2` (3), `Soulon3` (6) |
| **1** | `ArmorItem` (+1 armor pip) |
| **2** | `ProjectileItem` (+1 ammo; spawns `SeqProj` intro), `Purse` (15) |
| **3** | `Flower` (spawns `SeqFlower` intro), `Cup` (25), `Chest` (6 random zone loots) |
| **4** | `Lamp` (30) |
| **5** | `Helmet` (50) |
| **6** | `Crown` (60) |
| **7** | `Pearl` (10), `Sapphire` (80) |
| **8** | `Emerald` (100) |
| **9** | `Ruby` (150) |
| **10** | `Cross` (Sacred Cross, 1,000) |

---

## 2. Shop Economy: Upgrades & Shop Items

Total Soulons required to purchase every upgrade and item in the game: **223,396 Soulons**.

### Upgrades (`src.system.Upgrades` - 9 Upgrades, 80,930 Soulons Total)

Cost formula for level transition `lvl -> lvl + 1`: `cost(lvl) = baseCost * (lvl == 0 ? 1 : 2 * lvl)`. Multipliers by level: `[1x, 2x, 4x, 6x, 8x]` (sum `21x` for 5 levels, `13x` for 4 levels, `7x` for 3 levels, `1x` for 1 level).

| Key (`Upgrades.*`) | UI Title | Max Lvl | Base Cost | Cost Per Level (1 -> Max) | Total Cost | Exact Runtime Scaling Formula |
| :--- | :--- | :---: | ---: | :--- | ---: | :--- |
| `AGILITY` | Agility | 3 | 300 | 300 / 600 / 1,200 | 2,100 | `agility = 0.34 * lvl` (adds to Rogue forward/backward speed) |
| `AMMUNITION` | Ammunition | 5 | 550 | 550 / 1,100 / 2,200 / 3,300 / 4,400 | 11,550 | `projBase = lvl` (`0..5`); `projMax = 5 + 3 * lvl` (`5..20`) |
| `ARMOR` | Armor | 1 | 2,000 | 2,000 | 2,000 | `nbArmor = 1 + lvl` (`1 -> 2` hits) |
| `DEXTERITY` | Dexterity | 4 | 450 | 450 / 900 / 1,800 / 2,700 | 5,850 | Windup skip `dexterity = 1 + lvl`; proj speed `18 + 2 * lvl` (`18..26`) |
| `DODGE` | Dodge | 5 | 750 | 750 / 1,500 / 3,000 / 4,500 / 6,000 | 15,750 | `dodge = 2 * lvl` % (`0%..10%`) |
| `LUCK` | Luck | 5 | 650 | 650 / 1,300 / 2,600 / 3,900 / 5,200 | 13,650 | `luck = 4 * lvl` % added to item `POP_RATE` (`0%..20%`) |
| `PARACHUTE` | Gliding | 5 | 600 | 600 / 1,200 / 2,400 / 3,600 / 4,800 | 12,600 | Glide drain `3.15 - 0.37 * lvl` per frame (`3.15 -> 1.30`, ~1.38s -> 3.33s) |
| `PIERCING` | Piercing | 5 | 450 | 450 / 900 / 1,800 / 2,700 / 3,600 | 9,450 | `piercing = 4 * lvl` % (`0%..20%`) |
| `SOULONS` | Prospect | 5 | 380 | 380 / 760 / 1,520 / 2,280 / 3,040 | 7,980 | End-of-run multiplier `1 + 0.10 * lvl` (`1.0x..1.5x`) |
| **Subtotal** | **9 Upgrades** | **38** | - | - | **80,930** | |

### Shop Items (`src.system.ShopItems` - 11 Items, 142,466 Soulons Total)

| Key (`ShopItems.*`) | Category | UI Title | Cost | Exact Runtime Effect |
| :--- | :--- | :--- | ---: | :--- |
| `MOVE_DROP` | `move` | Drop Kick | 1,000 | Appends `"a6"` (`RogueAttack6`) to melee attack list |
| `MOVE_FLIP` | `move` | Back Flip | 1,000 | Appends `"a8"` (`RogueAttack8`) to melee attack list |
| `MOVE_HEADBUTT` | `move` | Headbutt | 1,000 | Appends `"a7"` (`RogueAttack7`) to melee attack list |
| `MOVE_STAB` | `move` | Stab | 1,000 | Appends `"a5"` (`RogueAttack5`) to melee attack list |
| `MOVE_UPSLASH` | `move` | Up Slash | 1,000 | Appends `"a9"` (`RogueAttack9`) to melee attack list |
| **Moves Subtotal** | **5 Moves** | - | **5,000** | |
| `SPRINGS` | `luxe` | Springs Boots | 3,500 | Saves Rogue once per run upon `y > 730` (`y=550`, `_jump(-40)`) |
| `AMULET` | `luxe` | Skullpted Amulet | 4,300 | Adds `+5` seconds (`BONUS_INC`) to all `BonusManager` power-ups |
| `TALISMAN` | `luxe` | Broken Soulon | 5,000 | Enables `rogue.canHit` during 45-frame post-hit recovery blink |
| `GAUNTLET` | `luxe` | Cursed Gauntlet | 6,666 | Adds `+1` second (`+30` frames) to `SoulonsManager` combo timer (`120 -> 150` f) |
| `STATUE` | `luxe` | Statues | 18,000 | 12% chance per sequence (`Math.random() < 0.12`, max 1/zone) to spawn decorative `SeqStatue` |
| `ARENA` | `luxe` | Arena | 100,000 | Unlocks the Boss Arena hub (`ArenaStats.unlock()`) on Overworld Map |
| **Black Market Subtotal** | **6 Items** | - | **137,466** | |
| **Shop Grand Total** | **9 Upgrades + 11 Items** | - | **223,396** | |

---

## 3. Skins Locker (`src.system.SkinManager` - 41 Skins, 108 Stars Total)

Total earnable stars in the game = **108** (**60** Campaign + **48** Challenges), which equals the exact sum of all 37 paid skins (`StarsManager.percentSpent = _spent / 108`). Skins unlock sequentially within each category (`indexBought[cat] + 1 == index`). Additionally, `ScreenSkins` gates visual row sections behind `SkinManager.STARS_TIER = [0, 0, 25, 60]` (**Tier I: 0**, **Tier II: 25 stars spent**, **Tier III: 60 stars spent**).

### Costumes (10 Skins - 27 Stars)

| Index | Asset ID | Label (`Rogue.costume`) | Display Name | Cost (Stars) |
| :---: | :--- | :--- | :--- | ---: |
| 1 | `CostDefault` | `default` | Old Suit | 0 (Free) |
| 2 | `CostHobo` | `hobo` | Like a Hobo | 3 |
| 3 | `CostAssassin` | `assassin` | Assassin | 3 |
| 4 | `CostSoldier` | `soldier` | Soldier | 3 |
| 5 | `CostHood` | `hood` | Borin Hood | 3 |
| 6 | `CostBig` | `big` | Barbare | 3 |
| 7 | `CostDeath` | `death` | Avenger | 3 |
| 8 | `CostGentleman` | `gentleman` | Gentleman | 3 |
| 9 | `CostBlack` | `black` | Wizard | 3 |
| 10 | `CostGold` | `gold` | Goldy | 3 |

### Weapons (16 Skins - 42 Stars)

| Index | Asset ID | Label (`Rogue.weapon`) | Display Name | Cost (Stars) | Audio Class (`Sounds.readRogueAttack`) |
| :---: | :--- | :--- | :--- | ---: | :--- |
| 1 | `WeapDefault` | `default` | Rusty Dagger | 0 (Free) | Blade (`atkSword1/2`) |
| 2 | `WeapSword2` | `sword2` | Orc's Blade | 2 | Blade |
| 3 | `WeapSpear` | `spear` | Trainning Spear | 2 | Blade |
| 4 | `WeapCimitar1` | `cimitar1` | Captain Cimitar | 2 | Blade |
| 5 | `WeapCane` | `cane` | Cane | 3 | Blunt (`weaponIsBlunt`) |
| 6 | `WeapDagger1` | `dagger1` | Sharp Dagger | 3 | Blade |
| 7 | `WeapAxe` | `axe` | Iron Axe | 3 | Blade |
| 8 | `WeapCimitar2` | `cimitar2` | Double Spear | 3 | Blade |
| 9 | `WeapUmbrella` | `umbrella` | Umbrella | 3 | Blade |
| 10 | `WeapBone` | `bone` | Bone | 3 | Blunt (`weaponIsBlunt`) |
| 11 | `WeapClaymore` | `claymore` | Claymore | 3 | Blade |
| 12 | `WeapShovel` | `shovel` | Shovel | 3 | Shovel (`atkShovel1/2`) |
| 13 | `WeapHammer` | `hammer` | Heavy Hammer | 3 | Blade *(not in `weaponIsBlunt`)* |
| 14 | `WeapScepter` | `scepter` | Golden Scepter | 3 | Blunt (`weaponIsBlunt`) |
| 15 | `WeapStaff` | `staff` | Staff | 3 | Magic (`weaponIsMagic`) |
| 16 | `WeapClaymore2` | `claymore2` | Cloudy Sword | 3 | Blade |

### Projectiles (8 Skins - 21 Stars)

| Index | Asset ID | Label (`Rogue.projectile`) | Display Name | Cost (Stars) | Special Behavior |
| :---: | :--- | :--- | :--- | ---: | :--- |
| 1 | `ProjDefault` | `default` | Dagger | 0 (Free) | Standard `throw` |
| 2 | `ProjApple` | `apple` | Apple | 3 | `atkDefault` hit SFX |
| 3 | `ProjShuriken` | `shuriken` | Shuriken | 3 | Standard `throw` |
| 4 | `ProjAxe` | `axe` | Throwing Axe | 3 | `throwHeavy` + looping `ProjFly` SFX |
| 5 | `ProjJavelin` | `javelin` | Javelin | 3 | Uses `throwJavelin` animation + `throwHeavy` |
| 6 | `ProjBomb` | `bomb` | Bomb | 3 | Explosion VFX particles + `bombHit` SFX |
| 7 | `ProjDuck` | `duck` | Plastic Duck | 3 | `DuckHit` squeak SFX |
| 8 | `ProjBow` | `bow` | Short Bow | 3 | Uses `throwBow` animation + `bowPull`/`bowShoot` |

### Parachutes (7 Skins - 18 Stars)

| Index | Asset ID | Label (`Rogue.parachute`) | Display Name | Cost (Stars) | Special Behavior |
| :---: | :--- | :--- | :--- | ---: | :--- |
| 1 | `ParaDefault` | `default` | Sand Parachute | 0 (Free) | Standard parachute animations & audio |
| 2 | `ParaHarlequin` | `harlequin` | Harlequin Glider | 3 | Standard parachute animations & audio |
| 3 | `ParaSoulgame` | `soulgame` | SoulGame Balloon | 3 | Standard parachute animations & audio |
| 4 | `ParaUmbrella` | `umbrella` | Umbrella | 3 | Standard parachute animations & audio |
| 5 | `ParaLeaf` | `leaf` | Giant Leaf | 3 | Standard parachute animations & audio |
| 6 | `ParaGolden` | `golden` | Golden Parachute | 3 | Standard parachute animations & audio |
| 7 | `ParaJet` | `jet` | Jetpack | 3 | Uses `startGlideJet`/`glideJet`/`stopGlideJet` & `JetStart`/`JetLoop` SFX |

---

## 4. Campaign Missions (`src.system.Missions` - 30 Missions)

Active only during Campaign (`!Challenge.running && !Survival.running`). Each completed mission awards 1 Star upon finishing the zone alive.

| Zone | Index | In-Game Instruction | Event Trigger (`AwardEvent.*`) | Target |
| :---: | :---: | :--- | :--- | :---: |
| **1** | 0 | Beat 8 enemies | `awardEnemyKilled` (`ENEMY_KILLED`) | 8 |
| **1** | 1 | Bounce 8 times on mushrooms | `awardBounce` (`BOUNCE`) | 8 |
| **1** | 2 | Beat 3 enemies while sliding | `awardEnemyKilledTackle` (`ENEMY_KILLED_TACKLE`) | 3 |
| **2** | 0 | Perform 4 stomps | `awardStomped` (`STOMPED`) | 4 |
| **2** | 1 | Beat 12 enemies | `awardEnemyKilled` (`ENEMY_KILLED`) | 12 |
| **2** | 2 | Shoot 4 enemies with projectiles | `awardEnemyKilledProj` (`ENEMY_KILLED_PROJ`) | 4 |
| **3** | 0 | Offer a flower to a Soulette | `awardFlowerGave` (`FLOWER_GAVE`) | 1 |
| **3** | 1 | Reach a x5 Combo | `awardComboX5` (`COMBO_ + "5"`) | 1 |
| **3** | 2 | Pick up a gold cup | `awardCupGot` (`CUP_GOT`) | 1 |
| **4** | 0 | Beat 5 enemies from behind | `awardEnemyBack` (`ENEMY_KILLED_BACK`) | 5 |
| **4** | 1 | Beat 4 Mages | `awardMageKilled` (`MAGE_KILLED`) | 4 |
| **4** | 2 | Glide for a total of 6 seconds | `awardParachuteTime6` (`PARACHUTE_TIME_ + "6"`) | 1 |
| **5** | 0 | Pick up 3 gold helmet | `awardHelmetGot` (`HELMET_GOT`) | 3 |
| **5** | 1 | Loot the chest at the windmill | `awardWindmillChest` (`WINDMILL_CHEST`) | 1 |
| **5** | 2 | Don't hurt anyone | `awardPercentKilled0` (`PERCENT_KILLED_ + "0"`) | 1 |
| **6** | 0 | Beat 25 enemies | `awardEnemyKilled` (`ENEMY_KILLED`) | 25 |
| **6** | 1 | Beat 1 enemy from very far | `awardEnemyKilledFar` (`ENEMY_KILLED_FAR`) | 1 |
| **6** | 2 | Stay above the ground for 20s | `awardTimeOnRoof20` (`TIME_ON_ROOF_ + "20"`) | 1 |
| **7** | 0 | Shoot 3 enemies while in air | `awardEnemyKilledProjAir` (`ENEMY_KILLED_PROJ_AIR`) | 3 |
| **7** | 1 | Pick up 5 sapphire | `awardSapphireGot` (`SAPPHIRE_GOT`) | 5 |
| **7** | 2 | Reach a x12 Combo | `awardComboX12` (`COMBO_ + "12"`) | 1 |
| **8** | 0 | Beat 2 Elite Spearmen | `awardGuardEliteKilled` (`GUARDELITE_KILLED`) | 2 |
| **8** | 1 | Jump beyond the top of the screen | `awardBeyondTopScreen` (`BEYOND_TOP_SCREEN`) | 1 |
| **8** | 2 | Use only projectiles to beat enemies | `awardNoCloseKill` (`NO_CLOSE_KILL`) | 1 |
| **9** | 0 | Pick up 3 rubies | `awardRubyGot` (`RUBY_GOT`) | 3 |
| **9** | 1 | Don't throw a single projectile | `awardNoProjKill` (`NO_PROJ`) | 1 |
| **9** | 2 | Reach a x25 Combo | `awardComboX25` (`COMBO_ + "25"`) | 1 |
| **10** | 0 | Pick up the Sacred Cross | `awardCrossGot` (`CROSS_GOT`) | 1 |
| **10** | 1 | Beat 5 Cultists | `awardCultistKilled` (`CULTIST_KILLED`) | 5 |
| **10** | 2 | Stay above the ground for 35s | `awardTimeOnRoof35` (`TIME_ON_ROOF_ + "35"`) | 1 |

---

## 5. Challenges, Arenas & Survival Modes

### Challenges (`Challenge.as` & `ChallengesStats.as` - 16 Challenges, 48 Stars, 64,400 Soulons)

- **Unlock Chain**: Completing Zone 5 unlocks Challenges `1, 4, 7, 10`. Achieving all 3 stars (`status == 4`) on Challenge `k` unlocks the next tier in that track (`1->2->3->13`, `4->5->6->14`, `7->8->9->15`, `10->11->12->16`).
- **Scoring & Star Thresholds**:
  - **Finite Challenges (1..12)**: `score = Math.round(got / (got + miss) * 100) * 10`. Star thresholds: **500 / 750 / 1,000** (50% / 75% / 100%).
  - **Endless Challenges (13..16)**: `score = got * GOT_COEF[type]`. Star thresholds: **5,000 / 7,500 / 10,000** (`Challenge.SCORE * 10`). Ending by death or exhausting `Challenge.life` invokes `winChallenge()`.

| ID | Name | Type | Biome | Speed (`start / inc / max`) | Lives | Score Coef | Star Thresholds | Star Rewards (1 / 2 / 3) | Subtotal | Sequences |
| :---: | :--- | :--- | :--- | :--- | :---: | ---: | :--- | :--- | ---: | :--- |
| **1** | Collector I | `collector` | `village` | `7.0` fixed | - | %*10 | 500 / 750 / 1,000 | 400 / 600 / 800 | 1,800 | `Cc1,Cc2,Cc4,Cc3,Cend` |
| **2** | Collector II | `collector` | `village` | `7.5` fixed | - | %*10 | 500 / 750 / 1,000 | 600 / 800 / 1,200 | 2,600 | `Cc8,Cc7,Cc5,Cc9,Cc6,Cend` |
| **3** | Collector III | `collector` | `village` | `7.5` fixed | - | %*10 | 500 / 750 / 1,000 | 800 / 1,200 / 2,000 | 4,000 | `Cc10,Cc11,Cc13,Cc12,Cend` |
| **4** | Hunter I | `hunter` | `ruins` | `7.0` fixed | - | %*10 | 500 / 750 / 1,000 | 400 / 600 / 800 | 1,800 | `Ch3,Ch1,Ch2,Ch4,Cend` |
| **5** | Hunter II | `hunter` | `ruins` | `7.0` fixed | - | %*10 | 500 / 750 / 1,000 | 600 / 800 / 1,200 | 2,600 | `Ch7,Ch5,Ch6,Ch8,Cend` |
| **6** | Hunter III | `hunter` | `ruins` | `7.0` fixed | - | %*10 | 500 / 750 / 1,000 | 800 / 1,200 / 2,000 | 4,000 | `Ch9,Ch13,Ch10,Ch12,Ch14,Ch11,Cend` |
| **7** | Acrobat I | `acrobat` | `ruins` | `8.0` fixed | - | %*10 | 500 / 750 / 1,000 | 400 / 600 / 800 | 1,800 | `Ca1,Ca2,Ca3,Ca4,Cend` |
| **8** | Acrobat II | `acrobat` | `ruins` | `9.0` fixed | - | %*10 | 500 / 750 / 1,000 | 600 / 800 / 1,200 | 2,600 | `Ca6,Ca5,Ca7,Ca8,Cend` |
| **9** | Acrobat III | `acrobat` | `ruins` | `10.0` fixed | - | %*10 | 500 / 750 / 1,000 | 800 / 1,200 / 2,000 | 4,000 | `Ca9,Ca10,Ca11,Ca12,Cend` |
| **10** | Marksman I | `marksman` | `town` | `6.0` fixed | - | %*10 | 500 / 750 / 1,000 | 400 / 600 / 800 | 1,800 | `Cm1,Cm3,Cm2,Cm1,Cend` |
| **11** | Marksman II | `marksman` | `town` | `6.5` fixed | - | %*10 | 500 / 750 / 1,000 | 600 / 800 / 1,200 | 2,600 | `Cm6,Cm5,Cm4,Cend` |
| **12** | Marksman III | `marksman` | `town` | `7.5` fixed | - | %*10 | 500 / 750 / 1,000 | 800 / 1,200 / 2,000 | 4,000 | `Cm8,Cm7,Cm9,Cm3,Cend` |
| **13** | Endless Collector | `collectorInfinite` | `village` | `9.0 / 0.001 / 13.0` | **25** | **20** | 5,000 / 7,500 / 10,000 | 1,200 / 2,500 / 4,000 | 7,700 | `Cc1..Cc13` (randomized) |
| **14** | Endless Hunter | `hunterInfinite` | `ruins` | `8.0 / 0.0008 / 14.0` | **0** *(die to end)* | **65** | 5,000 / 7,500 / 10,000 | 1,200 / 2,500 / 4,000 | 7,700 | `Ch1..Ch15` (randomized) |
| **15** | Endless Acrobat | `acrobatInfinite` | `ruins` | `9.0 / 0.00085 / 14.0` | **3** | **600** | 5,000 / 7,500 / 10,000 | 1,200 / 2,500 / 4,000 | 7,700 | `Ca1..Ca12` (randomized) |
| **16** | Endless Marksman | `marksmanInfinite` | `town` | `7.5 / 0.001 / 12.5` | **3** | **150** | 5,000 / 7,500 / 10,000 | 1,200 / 2,500 / 4,000 | 7,700 | `Cm1..Cm9` (randomized) |
| **Total** | **16 Challenges** | - | - | - | - | - | **48 Stars** | - | **64,400** | |

### Boss Arenas (`Arena.as` & `ArenaStats.as` - 5 Arenas, 5 Medals)

Unlocked by purchasing `ShopItems.ARENA` (100,000 Soulons). Arenas unlock linearly (`1 -> 2 -> 3 -> 4 -> 5`) upon victory (`status == 4`). Biome is `"arena"`, clouds disabled, boss music active.

| Arena | UI Name | Encounter Format | Boss Lineup | Notes |
| :---: | :--- | :--- | :--- | :--- |
| **1** | Boss Rush | Sequential (`_rushIndex`) | `Knight` -> `Engineer` -> `Wizard` | `Arena.inRush == true`: reduces Engineer delays (`_reduction = 30`) |
| **2** | Sword & Bombs | Simultaneous (2 bosses) | `Knight` + `Engineer` | Knight off-screen wrap distance increases to `x = 3500` |
| **3** | Darksom Duo | Simultaneous (2 bosses) | `Knight` + `Wizard` | Knight off-screen wrap distance increases to `x = 3500` |
| **4** | Under Fire | Simultaneous (2 bosses) | `Engineer` + `Wizard` | Dual airborne/ranged boss fight |
| **5** | Ultimate Fight | Simultaneous (3 bosses) | `Knight` + `Engineer` (5 HP) + `Wizard` | Engineer gains `+1` HP (`_lifeMax = 5`); win triggers `Screens.arenaComplete` |

### Survival Mode (`Survival.as` & `SurvivalStats.as`)

Unlocked after defeating Dark Zoul (Zone 10) and watching `Outro`.

- **Biome Cycle**: Cycles `["ruins", "town", "village"]` across zones (`Zone 1 = ruins`, `Zone 2 = town`, `Zone 3 = village`, `Zone 4 = ruins`, ...).
- **Zone Lengths (Dive Milestones)**:
  - Zone 1 ends at `FIRST_DIVE = 280` m.
  - Each subsequent zone adds `interval = 320 + 60 * (zone - 2)` m: Zone 2 = `320` m (total `600` m), Zone 3 = `380` m (total `980` m), Zone 4 = `440` m (total `1,420` m), Zone 5 = `500` m (total `1,920` m), Zone 6 = `560` m (total `2,480` m), etc.
- **Hardcore Mode**: Activates upon entering **Zone 6** (`HARDCORE_ZONE = 6`), spawning `SeqHardcore`, enabling `EnemyBox._hardcore` spawners, and switching sequence pools from `Survival.SEQUENCES[1..5]` to `Survival.HARD_SEQUENCES[biom]`.
- **Trophy Thresholds (`SurvivalStats`)**:

| Trophy Tier | Index | Distance (`bestSurvivalDistance`) | Loot Score (`bestSurvivalScore`) |
| :--- | :---: | ---: | ---: |
| **Bronze** | 1 | `500` m | `3,000` |
| **Silver** | 2 | `1,500` m | `7,000` |
| **Gold** | 3 | `2,500` m | `20,000` |
| **Platinum** | 4 | `4,000` m | `50,000` |

---

## 6. Overall 100% Completion Formula (`Menu.getOverallProgressRatio`)

The global completion bar displayed on `Screens.map` and `Screens.progress` computes `current / 174` (displayed as `int(ratio * 100) + "%"`). Reaching `ratio == 1.0` (`174 / 174`) triggers `Screens.congrats100`, unlocks `ButtonEnding`, and plays `CreditSecret`.

| Progress Component | Source Expression | Max Count | Weight | Max Points | Share |
| :--- | :--- | ---: | ---: | ---: | ---: |
| Campaign Zones Completed | `ZonesStats.lastZoneComplete` (`status >= 3`) | 10 | `3` (`COEF_LVL`) | **30** | 17.24% |
| Campaign Zones Perfect (No-Hit) | `ZonesStats.getNbPerfect()` | 10 | `1` | **10** | 5.75% |
| Campaign Prisoners Rescued | `ZonesStats.getNbComplete(ZonesStats.prisoners)` | 30 | `1` | **30** | 17.24% |
| Campaign Missions Completed | `ZonesStats.getNbComplete(ZonesStats.missions)` | 30 | `1` | **30** | 17.24% |
| Challenge Stars Earned | `ChallengesStats.totalNbStars` | 48 | `1` | **48** | 27.59% |
| Survival Distance Trophies | `SurvivalStats.getTrophyState("Distance")` | 4 | `2` (`COEF_TROPHY`) | **8** | 4.60% |
| Survival Score Trophies | `SurvivalStats.getTrophyState("Score")` | 4 | `2` (`COEF_TROPHY`) | **8** | 4.60% |
| Boss Arena Medals | `ArenaStats.totalNbMedals` (`status == 4`) | 5 | `2` (`COEF_MEDAL`) | **10** | 5.75% |
| **Grand Total** | **`current / total`** | - | - | **174** | **100.00%** |

*Note: Shop upgrades, Black Market items (other than purchasing Arena to earn Arena medals), Skins, and Soulbook entries do **not** contribute directly to the 174-point completion denominator.*
