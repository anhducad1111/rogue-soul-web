# Rogue Soul 2 - Game Mechanics, Physics & AI Specification

**Author:** Duke Nguyen (`duc.nguyen@onethesis.com`)  
**Simulation Tick Rate:** Fixed 30 FPS (`Event.ENTER_FRAME`-driven physics and timers)  
**Verification Basis:** Decompiled ActionScript 3 source (`src/system/Physics.as`, `src/system/Keys.as`, `src/game/ScrollingManager.as`, `src/characters/Rogue.as`, `src/characters/enemies/*.as`, `src/elements/*.as`, `src/interactiveBoxes/*.as`).

---

## 1. Input System & Keybindings

Controls are read through `src.system.Keys` backed by `StatsManager.controls` (`StatsTab`) and rebound via `interfaces.KeyInputComp` + `system.KeysControl`.

### Preset & Fixed Bindings

| Action / Function | `StatsManager.controls` Key | Arrows Preset (Default) | WASD Preset | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Move Forward (Right) | `forwards` | Right Arrow (`39`) | `D` (`68`) | Held (`Keys.rightHold`) |
| Move Backward (Left) | `backwards` | Left Arrow (`37`) | `A` (`65`) | Held (`Keys.leftHold`) |
| Jump / Double Jump / Glide / Wall Run | `jump` | Up Arrow (`38`) | `W` (`87`) | Edge-triggered jump + held glide/wall-run |
| Drop Through Platform / Release Rope / Stomp | `dropDown` | Down Arrow (`40`) | `S` (`83`) | Held suppresses one-way floor landings |
| Slide | `slide` | `Z` (`90`) | `K` (`75`) | Grounded only |
| Throw Projectile | `projectile` | `X` (`88`) | `J` (`74`) | Edge-triggered (`_projHold`) |
| *(Unused Legacy Key)* | `parachute` | *(unassigned, `0`)* | *(unassigned, `0`)* | Registered in `StatsManager.init()`, never bound or read |
| Pause / Resume Toggle | *(fixed)* | `P` (`80`) or `Esc` (`27`) | `P` (`80`) or `Esc` (`27`) | Ignored while `pauseLocked` or `Keys.pauseHold` |
| Confirm / Skip / Quick Retry | *(fixed)* | `Enter` (`13`) or `Space` (`32`) | `Enter` (`13`) or `Space` (`32`) | Result screens, `newItem`, `enterZone` |
| Skip `SoulGame2014` Logo | *(fixed)* | `Esc` (`27`) | `Esc` (`27`) | `logos.SoulGame2014._skip()` |
| Debug HUD / Preloader Domain | *(fixed)* | Numpad `+` (`107`) / Numpad `-` (`109`) | Numpad `+` (`107`) / Numpad `-` (`109`) | `+` shows FPS/Mem/Speed (or Preloader domain); `-` hides |

### Custom Keybinding Rules (`KeyInputComp` & `KeysControl`)

- **Allowed Key Codes (`KeysControl.isValide`)**: Digits `0-9` (`48..57`), Letters `A-Z` (`65..90`), Arrow keys (`37..40`), `Space` (`32`), `Ctrl` (`17`), `Shift` (`16`), `Backspace` (`8`). Any other key plays `Sounds.error` and flashes `"INVALID KEY"`.
- **Conflict Resolution (`_checkKeyConflict`)**: When binding key code `C` to action `A`, if another action `B != A` already holds `C`, `StatsManager.controls.copy(B, A)` swaps `A`'s previous key code into `B` before assigning `C` to `A`. Rebinding sets `Menu.hasSelectedKeys = true` and flushes `sgrg2/system`.

---

## 2. Global Physics & World Scrolling

### Core Constants (`src.system.Physics`)

| Constant | Value | Meaning |
| :--- | ---: | :--- |
| `GROUND_Y` | `560` px | Baseline ground plane Y-coordinate (`Game._floor.y`) |
| `GRAVITY` | `2.8` px/frame^2 | Standard vertical acceleration on characters |
| `GRAVITY_PROJ` | `1.4` px/frame^2 | Base vertical acceleration on gravity-enabled projectiles |
| `Y_SPEED_MAX` | `40` px/frame | Terminal vertical velocity clamp (`[-40, +40]`) |
| `X_SPEED_MAX` | `30` px/frame | Maximum combined horizontal scroll speed (`_speed + _boostValue`) |
| `X_DEATH` | `-170` px | Left off-screen kill / cull boundary |
| `Y_DEATH` | `730` px (`600 + 130`) | Bottom pit kill boundary (or Springs Boots trigger) |

### World Scrolling & Distance Formula (`src.game.ScrollingManager`)

All world sequences and scrolling elements advance left by `ScrollingManager.speed = _speed + _boostValue` pixels per frame. Every active tick executes:

$$\Delta d = \frac{\text{speed}}{48}, \qquad \text{speed}_{\text{root}} \leftarrow \min(\text{speed}_{\text{root}} + \text{increase},\; \text{maxSpeed})$$

| Mode | Initial Speed (`_speed`) | Acceleration (`_increase` / frame) | Max Speed (`_maxSpeed`) |
| :--- | :--- | :--- | :--- |
| **Tutorial (Zone 0)** | `5.0` (`SPEED_TUTO`) | `0` | N/A (constant) |
| **Campaign (Zones 1..10)** | `5.0 + 0.2 * zone` (+ `2.5` if Fast Mode) | `0.0008` (+ `0.00016` if Fast Mode) | `9.0 + 0.5 * zone` (up to `14.0` at Zone 10) |
| **Survival (Zone 1)** | `8.0` (`Survival.SPEED_START`) | `0.001` (`Survival.INCREASE_START`) | `9.0` (`Survival.MAX_SPEED_START`) |
| **Survival (Zone N >= 2)** | Reset to `0.8`, accelerated by `+0.25/f` to `8.0` (+ `2.5` Fast Mode) | `+0.00015` per zone (`INCREASE_PITCH`) | `+0.5` per zone, capped at `14.0` (`MAX_SPEED`) |
| **Challenges (Finite 1..12)** | Fixed per challenge (`6.0` to `10.0`) via `blockSpeedAt()` | `0` (`-1`) | Fixed (`-1`) |
| **Challenges (Endless 13..16)** | `7.5` to `9.0` | `0.0008` to `0.001` | `12.5` to `14.0` |
| **Boss Fights** | Locked via `blockSpeedAt`: Knight `6.0`, Engineer `7.0`, Wizard `7.5` | `0` | Locked |

- **Boosts (`startBoost(val, dec)`)**: Adds `val` to `_boostValue` clamped so `_speed + _boostValue <= 30`, then subtracts `dec` each frame until `< dec`.
- **Progress Gauge (`distanceDone`)**: `clamp(100 * distance / zoneLength, 0, 100)` (or `(distance - Survival.prevDive) / Survival.zoneLenght` in Survival).

---

## 3. Player Movement & Traversal Mechanics (`src.characters.Rogue`)

Player spawns at `(150, 475)` with `scaleX = scaleY = 0.8`. Standing hitbox: `HitBox(x=5, y=-(4.8*h)/2, scaleX=2.1, scaleY=4.8)`.

### Horizontal Movement

- **Forward (Right, while `x < 730`)**:
  $$v_x^+ = 2.15 + \text{Upgrades.agility} + \frac{\text{ScrollingManager.speed}}{2.1 - \text{Upgrades.agility} / 3}$$
  where `Upgrades.agility = 0.34 * lvl` (levels `0..3`, max `+1.02`).
- **Backward (Left, while `x > 30`)**:
  $$v_x^- = \text{ScrollingManager.speed} + 2.25 + 1.5 \times \text{Upgrades.agility}$$
  Triggers `"walk"` animation while grounded; returns to run when released, right is pressed, or `x < 40`.
- **Run Threshold**: `ScrollingManager.speed >= 10` selects `"runFast"`, otherwise `"runSlow"`.

### Vertical & Parkour Mechanics

| Mechanic | Unlock Zone | Exact Physics & State Rules |
| :--- | :---: | :--- |
| **Jump** | Base (Z0) | `_speedY = -24` (`_jumpStrenght`). Available when `_onGround`, `_onRope`, or during **5-frame coyote time** (`_jumpDelay = Delay(5, 1, 0, 1)` started upon walking off a ledge without jumping). Disallowed while `_onWall`. |
| **Double Jump** | Zone 3 | `_speedY = -24 * 0.9 = -21.6`. Once per airtime (`!_hasDoubleJumped`), stamina cost `0`. Allowed after frame `4` of `"jumpBackFlip"` or to exit a wall run. |
| **Drop Through** | Base (Z0) | Pressing Down on a non-solid `Block` (`!Block.lastFloor.solidFloor`) triggers `_startGravity()` and sets `_hasGoneDown = true`. Holding Down prevents landing on non-solid, non-bouncing platforms. |
| **Slide** | Base (Z0) | Grounded only. Adds scroll boost `+4` decaying by `4 / totalFrames` per frame. Shrinks hitbox vertically to `_hitBox.scaleY = 2` (repositioned to `-height * 0.5`), restores on slide end (`_hitBox.reinitialize()`), zeroes `ScrollingManager.boostValue`. Spawns dust particles (`DustGenerator`). |
| **Stomp** | Zone 2 | Pressing Down midair (not gliding/wall-running/on-rope, and either `!_hasBounced` or `_speedY > -18`). Plays `"stomp"` and adds `GRAVITY * 3` (`+8.4/f^2`) in `_manageMove` on top of standard `GRAVITY` (`+2.8/f^2`) in `_manageGravity`, yielding **`+11.2 px/frame^2`** total downward acceleration (clamped at `+40`). Landing triggers camera shake `(0, 8)` and dispatches `AwardEvent.STOMPED`. |
| **Glide / Jetpack** | Zone 4 | Requires `_skills["glide"]`, `!_isTired`, `_hasDoubleJumped`, `stamina >= parachuteCost * 4`, and (if in `"doubleJump"`) `currentFrame > 14`. Holding Up enters `"startGlide"` (`"startGlideJet"` when `parachute == "jet"`) -> `"glide"` (`"glideJet"`), resetting `_speedY = 0`. Gravity transitions to terminal fall speed `Y_SPEED_MAX / 16 = 2.5 px/frame` (`pitch = 0.2` when falling, `0.6` when rising). **Stamina**: `STAMINA_MAX = 130`, passive regen `0.65/frame` (`_manageStamina`), full reset to `130` on landing (`_step`), drain per glide frame = `3.15 - 0.37 * lvl` (lvl 0: `3.15/f`, lvl 5: `1.30/f`). Running dry sets `_isTired = true`, triggers `FilterFade`, and blocks re-glide until landing. |
| **Fan Updraft (`Fan`)** | World | While `rogue.gliding`, `|rogue.x - fan.x| < fan.width * 0.62`, `distY < 300`, and `rogue.y - 90 < fan.y`, `Fan._manage()` invokes `rogue.propulse(-0.8 - clamp(300 / distY, 0, 3.2))` **twice per frame** (net `-1.6` to `-8.0 px/f^2`, each call clamped to `[-12, +40]`). |
| **Wall Run (`WallRunable`)** | Zone 6 | Requires `_skills["runWall"]` and holding Up while overlapping `WallRunable` (`rogueR + 30 < wallR`, `rogue.y < wallBottom + 20`). Disables gravity, moves upward `y -= 5.5` per frame until `onTop` (`rogue.y < wallTop + 20`), applies continuous scroll boost `(6, 1)`. Exiting (releasing Up or leaving wall) triggers `_jump(-8)`. Stamina cost `_runWallCost = 0`. |
| **Rope Hang (`Rope`)** | World | Triggers when descending (`_speedY > 0`), airborne, `!Keys.downHold`, `rogue.x < ropeEnd`, and `hitTestPoint(x, y - 75, true)` matches. Snaps player vertically via trigonometry: `angle = (rot + rot/50) * pi/180`, `y = ropeY + tan(angle) * |ropeX - x| + 75`. Applies continuous scroll boost `startBoost(0.23 + clamp(rot/27, 0.35, 1.5), 0.23)`. Leaving rope halves `boostValue` (`*= 0.5`). |
| **Swing Bar (`SwingPoint`)** | World | Triggers midair when `!Keys.downHold` and `rogue.y - hitBox.h/3 >= pointY`. Snaps player to `(pointX, pointY + 75)`, locks movement during `"swing"`, then automatically launches `_jumpBackFlip()` with `_speedY = -27`, adding `+ScrollingManager.speed` horizontal recovery while `x < 730`. |
| **Bounce Platforms** | World | Landing on a `Block` with `boucing = true` calls `rogue.bounce(parent)`: `strength = -(power + _speedY / coef)`, clamped to `[-40 + reduction, 40 - reduction]` where `reduction = 0` if stomping else `8` (max `-40` stomping, `-32` normal). Parameters `[power, coef]`: `Stall`, `StallEmpty`, `Champi` = `[20, 1.9]`; `Sign` = `[24, 4.5]`. |
| **Springs Boots Recovery** | Shop (`luxe`) | Once per run (`ShopItems.hasSprings && !_hasUsedSprings`): crossing `y > Y_DEATH (730)` teleports player to `y = 550` and calls `_jump(-Y_SPEED_MAX - 10)` (clamped by `_jump` to `-40 px/frame`), setting `_hasUsedSprings = true`. |

---

## 4. Player FSM (`animations.ComplexAnimation`)

`Rogue` inherits from `Character -> ComplexAnimation -> PauseObject` and registers **44** named states in `MOVES`:

- **Melee Attacks (10)**: `a1` (`RogueAttack1`) .. `a9` (`RogueAttack9`), `aBack` (`RogueAttackBack`)
- **Ranged Throws (3)**: `throw` (`RogueThrow`), `throwBow` (`RogueThrowBow`), `throwJavelin` (`RogueThrowJavelin`)
- **Ground Locomotion (6)**: `wait`, `walk`, `runSlow`, `runFast`, `stop`, `step`
- **Aerial & Parkour (16)**: `jump`, `fall` (aliases `RogueJump`), `doubleJump`, `slide`, `stomp`, `startGlide`, `glide`, `stopGlide`, `startGlideJet`, `glideJet`, `stopGlideJet`, `hang`, `runWall`, `swing`, `jumpBackFlip`, `leaveHay`
- **Cinematic / Status (9)**: `dive`, `dive2`, `dive3`, `dodge`, `hit`, `stumble`, `die`, `killBoss`, `win`

### Transition Guards & Blocking States

`ComplexAnimation._play(pMove, pCheckEnd, pFunction, pCountForbiden, pBlocking, pCheckIdentity)` enforces three transition gates:
1. **Identity Guard**: Rejects re-entering the same MoveClip class if `pCheckIdentity == true`.
2. **Blocking Guard**: Rejects ALL transitions while `currentMove.blocking == true && !moveEnded`. Only two Rogue moves pass `pBlocking = true`: **`"die"`** and **`"killBoss"`**.
3. **FORBID Table**: When `pCountForbiden == true`, rejects transitioning into `pMove` if the currently active move is in `FORBID[pMove]` (while `!moveEnded` or `pCheckEnd == true`):

| Target State(s) | Forbidden Source States (`FORBID[target]`) |
| :--- | :--- |
| `slide` | `die`, `jump` |
| `startGlide`, `startGlideJet` | `die`, `glide`, `stopGlide`, `glideJet`, `stopGlideJet`, `throwJavelin`, `throw`, `throwBow` |
| `hit` | `die`, `hang`, `swing`, `slide`, `glide`, `startGlide`, `glideJet`, `stopGlideJet` |
| `doubleJump` | `die`, `throw`, `throwJavelin`, `throwBow`, `hit` |
| `jump` | `die`, `a1..a9`, `aBack`, `throw`, `throwJavelin`, `throwBow`, `hit`, `swing`, `jumpBackFlip` |
| `fall` | `die`, `a1..a9`, `aBack`, `throw`, `throwJavelin`, `throwBow`, `hit`, `slide` |
| `step` | `die`, `a1..a9`, `aBack`, `throw`, `throwJavelin`, `throwBow`, `hit`, `slide`, `leaveHay` |
| `stop` | `die`, `a1..a9`, `aBack`, `throw`, `throwJavelin`, `throwBow`, `hit`, `slide` |
| `a1..a9`, `aBack` | `die`, `slide`, `swing`, `doubleJump`, `jumpBackFlip`, `hang`, `startGlide`, `glide`, `glideJet`, `stopGlideJet`, `hit`, `stomp` |
| `throw`, `throwBow`, `throwJavelin` | `die`, `hang`, `swing`, `jumpBackFlip`, `startGlide`, `startGlideJet`, `runWall` |

---

## 5. Combat, Projectiles, Power-Ups & Combo System

### Health, Armor, Recovery & Dodge

- **Armor Pips**: Initial `HudManager.nbArmor = 1 + Upgrades.armor` (`1` base hit buffer, `2` with Armor upgrade). Taking an un-dodged hit when `nbArmor > 0` decrements `nbArmor`, plays `"hit"`, and starts **45-frame recovery invulnerability** (`_recoverDelay = Delay(45, 1, 0, 1)` + alpha blink tween `alpha 0.2 <-> 1.0`). Taking a hit when `nbArmor == 0` kills the player immediately.
- **Dodge (`Upgrades.dodge`)**: Before applying damage, rolls `Maths.rand(100) <= Upgrades.dodge` (`2% * lvl`, max `10%` at lvl 5). Success plays `"dodge"`, displays `"DODGED"`, and starts `_recoverDelay` pre-advanced to `counter = 20` (**25 frames** of invulnerability).
- **Auto-Melee Contact**: Player has no manual melee button. Overlapping an `Enemy.hitBox` while `rogue.canHit` is true automatically kills standard enemies (or damages vulnerable bosses).
  - `canHit = (!_recoverTween || ShopItems.hasTalisman) && !_dead`: During recovery blinking, melee attacks are disabled **unless** the player owns the Black Market item **Broken Soulon (`Talisman`)**.
  - Attacking an enemy from behind (`rogue.x > enemy._x + 20`) triggers `"aBack"` and dispatches `AwardEvent.ENEMY_KILLED_BACK`.
  - Default melee pool is `["a1", "a2", "a3", "a4"]`; purchasing moves in the Shop appends `"a6"` (Drop Kick), `"a8"` (Back Flip), `"a7"` (Headbutt), `"a5"` (Stab), `"a9"` (Up Slash).
  - **Enemy Attack Foot-Cancel (`EnemyAttack._disabledByFoot`)**: If an attack hitbox has `disabledByFoot = true` and `rogue.speedY > 3`, descending onto it cancels the enemy attack hitbox harmlessly.

### Thrown Projectiles (`RogueProj`)

- **Trigger**: Pressing `Keys.proj` while `HudManager.nbProj > 0 || BonusManager.infiniteProj.active` plays `throw`, `throwBow` (`"bow"`), or `throwJavelin` (`"javelin"`).
- **Throw Windup Acceleration**: `currentMove.gotoAndPlay(1 + Upgrades.dexterity)` where `Upgrades.dexterity = 1 + lvl` (skipping `2..6` initial windup frames for levels `0..4`).
- **Launch Velocity**: Spawned at `(x + 70, y - 34)` on animation label `"throwed"` with horizontal speed:
  $$v_{\text{proj}} = 18 + 2 \times \text{lvl}_{\text{Dexterity}}$$
  (`PROJ_SPEED_BASE + Upgrades.strenght`; range `18` to `26` px/frame). Culled past `x > 1750`.
- **Piercing (`Upgrades.piercing`)**: On hitting a range-vulnerable enemy, rolls `Maths.rand(100) <= 4 * lvl` (max `20%` at lvl 5). On success, displays `"PIERCING"` and skips `PROJECTILE_COLLIDE`, letting the projectile continue through additional enemies.

### Power-Ups (`src.game.BonusManager` & `src.game.Bonus`)

Triggered exclusively by delivering a `Flower` to a `Soulette` (`Soulette._receiveFlower()`), selecting 1 of 4 power-ups uniformly at random:

| Power-Up | Title Banner | Base Duration | With Amulet (`+5s`) | Gameplay Effect |
| :--- | :--- | ---: | ---: | :--- |
| `infiniteProj` | `"INFINITE AMMO"` | `12` s (360 f) | `17` s (510 f) | Throws do not decrement `HudManager.nbProj` |
| `invincible` | `"INVINCIBLE"` | `10` s (300 f) | `15` s (450 f) | Ignores `_getHit()`; materializes `HolyBridge` over all `Hole` pits |
| `magnet` | `"MAGNET"` | `20` s (600 f) | `25` s (750 f) | Attracts non-Armor items within `_x <= 700` toward Rogue |
| `doubleCoin` | `"DOUBLE SOULONS"` | `20` s (600 f) | `25` s (750 f) | Doubles all `SoulonsManager.increase()` loot and kill Soulons |

### Combo & Soulon Multiplier (`src.game.SoulonsManager`)

- **Combo Window**: `COMBO_DELAY = 120` frames (`4.0` s), extended to **`150` frames (`5.0` s)** with Cursed Gauntlet (`ShopItems.GAUNTLET`, `+30` frames).
- **Kill Payout Formula**: On each kill, prior to incrementing `_combo`:
  $$\text{payout} = \left\lfloor \text{baseValue} \times (1 + \text{combo} \times 0.3) \right\rfloor \times (\text{doubleCoin} \;?\; 2 : 1)$$
- **Reset Conditions**: Timer expiry, taking damage (`Rogue._getHit`), or starting a boss encounter (`SequenceManager.createBoss`).
- **End-of-Run Multiplier**: `gameTotalUpgraded = (loot + kills) * Upgrades.soulons`, where `Upgrades.soulons = 1 + 0.10 * lvl` (`1.0x` to `1.5x`).

---

## 6. Complete Enemy & Boss Roster

All standard enemies inherit from `Enemy` (`scale = 0.7`, `_SPEED = 7`, default `HitBox(0, -46, 5, 6.8)`), die in 1 hit, and trigger reaction when `|rogue.x - x| <= _baseX + speed * _coefX` and `|rogue.y - y| <= _distActionY` with `rogue.x < x`.

### Standard Enemies (13 Roster Entries across 11 Classes)

| Soulbook Name | AS3 Class | Kill Soulons | Trigger (`_baseX`, `_coefX`, `_distActionY`) | Vulnerabilities & Behavioral Notes |
| :--- | :--- | ---: | :--- | :--- |
| **Soldier** | `Soldier` | 5 | `172`, `11`, `150` | Melee slash; runs `_runDistance` left then waits. Town (100%) / Village (50%). |
| **Bandit** | `Soldier` (skin) | 5 | `172`, `11`, `150` | Skin variant of `Soldier` (`toString() == "Bandit"`). Ruins (100%) / Village (50%). |
| **Spearman** | `Guard` | 5 | `145`, `10`, `150` | Taller hitbox (`scaleY * 1.2`); spear thrust. Town (100%) / Village (50%). |
| **Marauder** | `Guard` (skin) | 5 | `145`, `10`, `150` | Skin variant of `Guard` (`toString() == "Marauder"`). Ruins (100%) / Village (50%). |
| **Archer** | `Archer` | 7 | On sight (`_x < 775`), `400` | Stationary (`_runDistance=0`); notches on sight, fires parabolic `ArrowGraph` (`power = 28 + distY/55 + rand(6)-3`, angle `73`, gravity enabled). |
| **Captain** | `Captain` | 10 | `220`, `12.8`, `220` | Taller hitbox (`scaleY * 1.3`); lunges `-200` px over 30 frames (`TweenPause`) on `"sound"` label. |
| **Mage** | `Mage` | 10 | On sight (`_x < 775`), `150` | Multi-react (`_multiReact=true`). **Immune to Slide** (`!rogue.moveIs("slide")`; plays `"dodge"`). Casts horizontal `Fireball` (`speed=8`, scrolling). Faster recovery at high speed (`reduc = (speedRoot - 7) * 2.8`). |
| **Brute** | `Brute` | 10 | Stage 1: `200`, `15`, `270`; Stage 2: `120`, `8.5`, `150` | Two-stage trigger: winds up `"prepare"` at Stage 1, swings heavy axe at Stage 2. |
| **Assassin** | `Assassin` | 15 | `140`, `14`, `130` | Ambush spawn (`"appear"`). If Rogue is higher (`rogue.y + 50 < y`), slides (`impactX=-17`); else leaps (`impactX=-15, impactY=-27`). Throws `EnemyDagger` (`speed=22`, **`canHitEnemy=true`**; friendly fire capable). |
| **Elite Soldier** | `SoldierElite` | 20 | `135`, `11`, `150` | Multi-react, double-strike (`SoldierAttackDouble`). **Immune to projectiles while blocking (`wait`)** (`!moveIs("wait")`). |
| **Elite Spearman** | `GuardElite` | 25 | `130`, `9`, `250` | Multi-react. Branches attack by elevation: `attackDown` if `rogue.y - 70 > y`, else `attackDouble`. |
| **Cultist** | `Cultist` (`extends Mage`) | 30 | On sight (`_x < 775`), `600` | Inherits Mage slide-dodge immunity & multi-react. Fires `DarkBlast` (`speed=10`, scrolling). |
| **Berserker** | `Berserker` | 30 | `730`, `1`, `600` | **Immune to all projectiles** (`_canBeHitRange = false`). Charges continuously left at `-8 px/f` (+ world scroll) with screen-shake footsteps. |

### Multi-Phase Bosses (3 Bosses, All Ranged-Immune)

All `Boss` subclasses override `_canBeHitRange() = false`, display a `BossLife` HUD bar, and receive 45 frames of invulnerability (`_recover()`) after each hit.

| Boss Name | AS3 Class | Zone | HP | Scroll Speed | Attack Patterns & Vulnerability Windows |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **The Black Captain** | `Knight` | 4 | **4 HP** | `6.0` | **Vulnerable** to melee except during `"jump*"` and `"attackSlash"`. Triggers `attackWave` (launches ground `Shockwave`, speed `18`, `-180` deg) -> `attackMulti` when `x < 760` or `|dx| < 120`. If player passes behind (`x < rogue.x - 75`), executes `jumpSalto` back right. On taking a hit: bounces Rogue `(15, 10)` with knockback `-25`, jumps back (`jumpHit`), then performs high-speed `attackSlash` (`impactX = -57`). Wraps off-screen left (`x < -100`) back to `x = 1000` (or `3500` in non-rush Arenas). |
| **The Engineer** | `Engineer` | 7 | **4 HP** (**5 HP** in Arena 5) | `7.0` | Flies at `Y_BASE = 172`, oscillating between `x = 350..450` (`SPEED_X_MAX = 15`). **Vulnerable** except during `attackCharge`, `preSpecial`, `attackSpecial`. Throws 3 aimed gravity `Dynamite` arcs (`gravityCoef = 1.1`, `angle = clamp(-90 +/- dx/3, -120, -60)`), rises off-screen (`y = -75`), displays `NewAlert` at `y = 510`, and charges horizontally across ground (`impactX = +/-45`), spawning alternating `SeqEngineer1` / `SeqEngineer2` bounce-platform chunks afterward so Rogue can reach him. On taking a hit, retreats to `(400, 150)` and fans 5 `Dynamite` (`angle = -30 * i`, `i=1..5`). |
| **Dark Zoul** | `Wizard` | 10 | **4 + 8 HP** (**11 total hits**) | `7.5` | Protected by `MagicShield` (repulses Rogue within `115` px with `bounce(17, 10)` and `impactX = +/-45`). **Melee-vulnerable only in `getWeak` / `waitWeak`**. **Phase 1 (Hits 1..3 + Transition Hit 4)**: Teleports 4 times casting fanned `FireballMedium` (`7 - _life` orbs, `20` deg spread, speed `11`), 5th cycle casts `attackThunder` (`ThunderBolt` left/right at ground speed `15`), then teleports to `(750, 560)` for `attackBeam` (spawns `SeqWizard`), ending in 60-frame `waitWeak`. Hits 1..3 trigger `_nbAtkSpecial = _lifeMax - _life` (`1..3`) meteor volleys (5x `FireballBig`, speed `40`, gravity `1.0`). **Phase 2 (Transition on 4th hit)**: When `_life <= 1 && !_lastPhase`, resets `_lifeMax = 8`, `_life = 8`, and `super._getHit()` drops `_life` immediately to `7`. Loops `attackMulti` firing `FireballBig` at random heights `[530, 490, 440]` (speed `25 - _life * 1.5`); every 6th shot (`_nbBallsSent > 4`) is a **`PearlStaff`**. Touching `PearlStaff` deals **zero damage** (`EnemyAttack` ignores `PearlStaff`) and reflects it in a 10-frame tween into Wizard (`wizard.forceHit()`), accounting for Hits 5..10 (`_life`: `7 -> 1`). At `_life == 1`, Wizard enters `waitWeak` for **Hit 11** (final melee strike). |

---

## 7. Interactive World Elements & Boxes

| Element / Box | Class | Behavior & Exact Constants |
| :--- | :--- | :--- |
| **Collision Block** | `Block` | Modular `floor`, `wall`, `roof`, `solidFloor`, `boucing` flags. Floor landing tolerance `blockTop + 40` (`Y_SPEED_MAX`); wall snap tolerance `30` (`X_SPEED_MAX`); roof stop sets `speedY = 1`. |
| **Enemy Spawner** | `EnemyBox` | Authoring placeholder inside sequences. Filters enabled enemy flags via `SequenceManager.checkEnemyAllowed()`, gates `_hardcore` spawns behind `Survival.hardcoreMode`, spawns 1 random allowed class if `Math.random() * 100 < popRate`, then self-removes. |
| **Bear Trap** | `BearTrap` | Triggers when grounded inside `[x - 20, x + 5]`. Forces `"stumble"` animation, locks controls, drags player left at `-ScrollingManager.speed` until animation completes. |
| **Fragile Bridge** | `BridgeFragile` | Stepping on `floor` starts break timer `29 - ScrollingManager.speedRoot * 2.75` frames, plays `"break"` animation, and removes `floor` on `"removeFloor"` label. |
| **Closing Gate** | `Gate` | Lowers `Grid` + solid `BlockBox` from `-openingHeight` toward `0` at `0.85 + ScrollingManager.speed * 0.1` px/frame. |
| **Pit / Hole** | `Hole` | Active zone `[holeX - w/2 + 125, holeX + w/2 - 125]`. Shifts `Main.game.floor.y` down by `+400` px while player is above pit (unless `BonusManager.invincible.active`, which activates `HolyBridge`). |
| **Chest** | `Chest` | Unlocked from Zone 3 (`ITEM_ZONE["Chest"] = 3`). Contact spawns 6 random zone-allowed loot items (`Delay(2, 1, 1, 6)`), never repeating the immediately prior index. |
| **Flower & Soulette** | `Flower`, `Soulette` | Unlocked Zone 3; max 1 active on screen. Holding `Flower` (`Hand.hasFlower`) enables `Soulette` spawns (`75%` rate). Contact grants random `BonusManager` power-up; passing `x + 200` loses the flower (`FlowerLost`). |
| **Prisoner** | `Prisoner` | Spawns at `1/4`, `2/4`, `3/4` of `ZONES_LENGHTS[zone]` if not yet rescued. Displays edge `HelpAlert`; contact breaks cage, triggers `rogue.attack()`, records `ZonesStats.completePrisoner`. |
| **Dive Point** | `DivePoint` | End-of-zone trigger (`rogue.x >= x + parent.x`). Snaps Rogue into biome dive (`dive`/`dive2`/`dive3`), dispatches `NO_CLOSE_KILL`, `NO_PROJ`, `DIVE_POINT_GOT`, `PERCENT_KILLED_<n>`, and on landing completes Campaign zone or advances Survival zone. |
| **Target** | `Target` | Marksman Challenge target; optional vertical oscillation at `4 px/f` over `moveHeight`. Hit increments `Challenge.got`; passing `X_DEATH` increments `Challenge.miss` and calls `Challenge.looseLife()`. |
| **Items & Pickups** | `Item` | Base pop rate: `ArmorItem = 40%`, `ProjectileItem = 40%` (`+ Upgrades.luck`, i.e. `+4% * lvl`; halved for Armor and `0.75x` for Projectiles in Survival; `0%` when maxed; max 1 `ArmorItem` on screen). Treasure values: `soulon1=1`, `soulon2=3`, `soulon3=6`, `pearl=10`, `purse=15`, `cup=25`, `lamp=30`, `helmet=50`, `crown=60`, `sapphire=80`, `emerald=100`, `ruby=150`, `cross=1000`. |
| **Decorative Props** | `Bird`, `Cloth`, `ClothesBox` | `Bird` takes flight when `|dx| < 240 && |dy| < 150`. `Cloth` detaches from clotheslines when touched while `rogue.onRope`, incrementing `clothGot`. |

---

## 8. Verified Original AS3 Implementation Bugs & Quirks

Static verification of the decompiled scripts reveals the following defects shipped in the retail SWF:

1. **Unreachable `"die1"` Enemy Death Animation (`Enemy.as:126`)**:
   - `_chooseDeath()` tests `rogue.moveIs("atk1") || rogue.moveIs("atk4") ? "die1" : "die2"`.
   - `Rogue.MOVES` defines attack keys as `"a1"` through `"a9"` (never `"atk1"`/`"atk4"`), so every non-slide kill permanently defaults to `"die2"`.
2. **Dead Randomized Melee Attack Pattern (`Rogue.as:364-370`)**:
   - `_createAttackPattern()` shuffles `this._atkMoves` into `this._attackPattern`, and `attack()` bounds-checks against `this._attackPattern.length`, but plays `this._atkMoves[this._attackIndex]` instead of `this._attackPattern[this._attackIndex]`. Melee animations therefore cycle strictly sequentially.
3. **Always-Retriggered Survival Unlock Screen (`Menu.as:161-170`)**:
   - `_checkSurvival()` executes `SurvivalStats.unlocked = false;` immediately prior to `if(!SurvivalStats.unlocked)`, forcing `Screens.survivalUnlocked` to re-trigger on every Zone 10 completion.
4. **Operator Precedence Bug in `CutsceneManager.as:48`**:
   - `if(!pClass != Outro)` evaluates `(!pClass)` to `false` (for any non-null `Class`), and `false != Outro` is always `true`. Forest ambience therefore plays during the `Outro` cutscene as well.
5. **Operator Precedence Bug Silencing `ENEMY_HITS` (`Enemy.as:172`)**:
   - `if(!this is Engineer)` evaluates `(!this)` to `false`, and `false is Engineer` is always `false`. None of the 14 `Hit1..Hit14` sound effects in `Sounds.ENEMY_HITS` ever play.
6. **Survival Trophy Tooltip Off-by-One (`Texts.as:129-136`)**:
   - `SurvivalStats.TROPHY_SCORE = [0, 3000, 7000, 20000, 50000]` and `TROPHY_DISTANCE = [0, 500, 1500, 2500, 4000]` are 1-indexed, but `Texts.init()` reads indices `0..3` instead of `1..4`, displaying `0` for Bronze and shifting Silver/Gold/Platinum thresholds down by one tier.
7. **Dead Branch in `EnemyBox.as:62`**:
   - `if(this is Assassin) { this._popRate += 16; }` is unreachable because `EnemyBox extends MovieClip` and cannot be an `Assassin`.
8. **Unused `AGILITY_INC` Constant (`Upgrades.as:34,180`)**:
   - `AGILITY_INC` is declared as `0.4`, but `Upgrades.agility` hardcodes `0.34 * getLevel(AGILITY)`.
9. **Off-by-One in `ZonesStats.totalNbStars` (`ZonesStats.as:373`)**:
   - Loop condition `for(var i:int = 0; i < NB_ZONE; i++)` sums Zones `0..9` and omits Zone `10` (mitigated because live stars are tracked via `StarsManager.total`).
10. **Uncaught Null `SoundChannel` on Loop (`SoundMax.as:85-86`)**:
    - `_checkEnd()` calls `this._channel = play(...)` and immediately invokes `this._channel.addEventListener(...)` without a null check (unlike `read()` and `_resume()`). Also `_endFade()` removes `Event.ENTER_FRAME` instead of `TweenEvent.MOTION_CHANGE`/`MOTION_FINISH`.
11. **Duplicate Stat Registration & Unused Control Key (`StatsManager.as:45,72-73`)**:
    - `_game.create("engineerKilled")` is called twice; `_controls.create("parachute")` is initialized to `0` and never bound.
