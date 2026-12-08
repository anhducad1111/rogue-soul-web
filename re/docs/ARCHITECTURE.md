# Rogue Soul 2 - System Architecture Specification

**Author:** Duke Nguyen (`duc.nguyen@onethesis.com`)  
**Target Binary:** `rogue-soul-2-game.swf`  
**Verification Basis:** Static SWF tag inventory (`re/inventory/swf_inventory.json`) and decompiled ActionScript 3 source (`re/decompiled/scripts/`).

---

## 1. SWF Binary Metadata & Asset Inventory

| Property | Value |
| :--- | :--- |
| File Name | `rogue-soul-2-game.swf` |
| SHA-256 | `a8adc1fc99ea96c2f5a07f3acaf1df307d04813bbf8cdfdcf3dd99cb263f8b15` |
| Container Signature | `CWS` (zlib-compressed SWF) |
| SWF Version | `15` (Flash Player 11.2 target) |
| Stage Geometry | `800 x 600` px |
| Frame Rate | `30.0` FPS |
| Timeline Frames | `2` (Frame 1: Preloader, Frame 2: Game payload & class exports) |
| Background Color | `#ffffff` |
| Compressed Size | `9,452,142` bytes (9.01 MiB) |
| Uncompressed Size | `12,013,394` bytes (11.46 MiB; 78.68% ratio) |
| `FileAttributes` (`0x00000008`) | `actionScript3=true`, `useNetwork=false`, `useDirectBlit=false`, `useGPU=false`, `hasMetadata=false` |
| Debugger Tag | `EnableDebugger2` present (`1` tag; `trace()` statements retained) |
| ActionScript Bytecode (`DoABC`) | `2` blocks: Block 0 = `1,096,979` B (`flags=1`), Block 1 = `97,055` B (`flags=1`); total `1,194,034` B |
| `SymbolClass` Exports | `2` tags exporting `1,092` AS3 symbol linkages |

### SWF Tag Distribution

| Tag Category | SWF Tag(s) | Count | Notes |
| :--- | :--- | ---: | :--- |
| Sprites / Clips | `DefineSprite` | 1,216 | Vector animations, screens, sequences, UI widgets |
| Static Shapes | `DefineShape` (123), `DefineShape2` (38), `DefineShape3` (121), `DefineShape4` (689) | 971 | Primary vector artwork |
| Morph Shapes | `DefineMorphShape` (138), `DefineMorphShape2` (63) | 201 | Shape-tweened VFX and character frames |
| Audio | `DefineSound` (176), `SoundStreamHead2` (1) | 177 | All 176 `DefineSound` assets encoded as MP3 |
| Typography | `DefineFont3` (10), `DefineFontAlignZones` (10), `DefineFontName` (10) | 30 | 10 embedded vector fonts |
| Text Instances | `DefineEditText` (255), `DefineText` (61), `CSMTextSettings` (316) | 632 | Dynamic HUD/menu text fields and static labels |
| Scaling & Buttons | `DefineScalingGrid` (92), `DefineButton2` (5) | 97 | 9-slice UI panels and Flash buttons |
| Bitmaps | `DefineBitsLossless2` (6), `DefineBits` (1), `JPEGTables` (1) | 8 | Minimal raster usage; vector-first rendering |
| Control / Code | `DoABC` (2), `SymbolClass` (2), `ShowFrame` (2), `FileAttributes` (1), `SetBackgroundColor` (1), `EnableDebugger2` (1), `DefineSceneAndFrameLabelData` (1), `PlaceObject2` (1), `End` (1) | 12 | Two-frame preloader/payload structure |

---

## 2. Package & Class Architecture

Decompilation yields **1,322** `.as` files across 18 functional package namespaces plus Flash timeline stubs and third-party libraries.

| Package | Files | Architectural Role & Key Classes |
| :--- | ---: | :--- |
| `src` | 1 | Document class entry point (`Main`) managing preloader, boot splash flow, save hydration, and debug hotkeys |
| `src.game` | 11 | Gameplay orchestration and mode controllers: `Game`, `ScrollingManager`, `SequenceManager`, `SoulonsManager`, `BonusManager`, `Bonus`, `CutsceneManager`, `NpcGenerator`, `Arena`, `Challenge`, `Survival` |
| `src.characters` | 7 | Actor base hierarchy and player controller: `Character`, `CharacterPart`, `Rogue`, `RogueChest`, `Hand`, `Projectile`, `RogueProj` |
| `src.characters.enemies` | 16 | Base `Enemy`, `Boss`, 11 concrete standard enemy classes (`Soldier`, `SoldierElite`, `Guard`, `GuardElite`, `Archer`, `Captain`, `Mage`, `Brute`, `Assassin`, `Berserker`, `Cultist`), and 3 bosses (`Knight`, `Engineer`, `Wizard`) |
| `src.elements` | 18 | World entities & hazards (`Element`, `DynamicElement`, `BearTrap`, `Bird`, `BridgeFragile`, `Chest`, `Cloth`, `DivePoint`, `Fan`, `Flower`, `Gate`, `Hole`, `Item`, `Prisoner`, `Soulette`, `SwingPoint`, `Target`, `WallRunable`) |
| `src.elements.scrolling` | 4 | Parallax and segment scroll base classes (`ScrollingElement`, `Background`, `ForeElement`, `Sequence`) |
| `src.interactiveBoxes` | 7 | Collision primitives and spawners (`Block`, `BoucingPlatform`, `ClothesBox`, `EnemyAttack`, `EnemyBox`, `HitBox`, `Rope`) |
| `src.interfaces` | 22 | Menu state controller (`Menu`), 48-screen registry (`Screens`), `HudManager`, result sequencers (`GameResult`, `ChallengeResult`, `SurvivalResult`), localization (`Texts`, `TextFields`), and specialized buttons (`ButtonZone`, `ButtonChallenge`, `ButtonArena`, `ButtonStage`, `ButtonSkin`, `ButtonBaseShop`, `ButtonUpgrade`, `ButtonShopItem`, `ButtonWiki`, `ButtonWikiInfo`, `ButtonFastMode`, `ButtonHelp`, `ButtonOptions`, `InfoBox`) |
| `src.system` | 18 | Persistence (`SaveManager`), progression stats (`ZonesStats`, `ChallengesStats`, `ArenaStats`, `SurvivalStats`, `StatsManager`), economy & inventory (`Upgrades`, `ShopItems`, `SkinManager`, `StarsManager`), missions (`Missions`, `Mission`), physics/controls/audio (`Physics`, `Keys`, `Sounds`), telemetry/platform (`GATracking`, `Kgg`, `ContextMenuManager`) |
| `src.events` | 4 | Custom event constants (`AwardEvent`, `CharacterEvent`, `InterfacesEvent`, `SequenceEvent`) |
| `system` | 7 | Reusable engine core: `GameCore`, `Global`, `Settings`, `KeysControl`, `StatsTab`, `SystemEvent`, `TextLanguage` |
| `utils` | 7 | Math, timers, deep cloning, platform wrappers: `Maths`, `Delay`, `Service`, `Bitmap`, `MemoryManager`, `KongregateAPI`, `UtilsEvent` |
| `interfaces` (+ `interfaces.buttons`) | 19 | Generic UI framework: `Screen`, `Preloader`, `ButtonCore`, `ButtonMax`, `ButtonGroup`, `ButtonClose`, `ButtonExtLink`, `ButtonFbShare`, `ButtonMusic`, `ButtonQuality`, `ButtonSounds`, `KeyInputComp`, `KeyInfo`, `TextFieldMax`, `TextFieldComp`, `Tooltip`, `TooltipComp`, `InterfaceEvent`, `ButtonFormat` |
| `logos` | 2 | Splash/sponsor interactive clips (`SoulGame2014`, `NotDopplerButton`) |
| `sounds` | 1 | Audio channel and fade abstraction (`SoundMax extends Sound`) |
| `effects` | 12 | Screen transitions, shakes, particles, filters (`BlackScreen`, `FlashScreen`, `Effects`, `Particle`, `LightParticle`, `Dust`, `DustGenerator`, `CloudsGenerator`, `BlurFade`, `FilterFade`, `Filters`, `Colors`) |
| `animations` | 8 | Pause-aware animation FSM and tween wrappers (`ComplexAnimation`, `AnimationMax`, `AnimationLoop`, `AnimationPlay`, `AnimationStop`, `AnimationEvent`, `PauseObject`, `TweenPause`) |
| `com.greensock.*` | 32 | GreenSock TweenLite / TweenMax animation engine and easing/filter plugins |
| `com.google.analytics.*` | 68 | Google Analytics for Flash AS3 (`4.3as`, `GATracker`, `GIFRequest`, `Buffer`, `JavascriptProxy`) |
| `fl.*` | 5 | Adobe Flash IDE `fl.motion.Color` and `fl.transitions.Tween` / `Regular` easing |
| `RogueSoul2_fla` | 30 | Flash CS/Animate generated timeline scripts for nested MovieClips (`mainFrame_4`, `frameResult_929`, `tooltipTier2_999`, etc.) |
| `(default)` | 1,023 | Exported `SymbolClass` asset stubs (screens, animations, sequences, sounds, fonts, particles, icons) |

### In-Game Display Stack (`Game._addGraphics`)

When a run starts, `Game._addGraphics()` clears `Global.main` and `Global.stage` (index `>= 1`), shows `Screens.hud` on `Global.stage`, and constructs an 18-layer display stack on `Global.main` (bottom to top):

1. `Background(Bg3, coef=0)` - Static sky backdrop
2. `Background(Bg2, coef=0.25)` - Far parallax layer
3. `Background(Bg1, coef=0.42)` - Mid-far parallax layer
4. `Background(Bg0, coef=0.64)` - Mid-near parallax layer
5. `CloudsGenerator.clouds` - Procedural clouds (suppressed in Ruins biome and Arenas)
6. `Background(Ground, coef=1.0)` - Scrolling ground strip
7. `_npc` - Background town pedestrians (`NpcGenerator`, `scrollingCoef=0.8`, Town biome only)
8. `_floor` (`BlockBox`, `width=1600`, `x=400`, `y=560`, `solidFloor=true`)
9. `SunEffect` (`x=700`, `y=200`)
10. `_sequences` - Active scrolling level `Sequence` chunks (enemies, items, traps, platforms, roofs)
11. `_boss` - Active `Boss` instance(s)
12. `_effects` - Rear VFX layer (particles, armor break, boss alerts)
13. `_rogue` - Player actor (`Rogue`)
14. `_projectiles` - Player and enemy `Projectile` instances
15. `_effectsFore` - Foreground VFX layer (projectile trails)
16. `_particles` - Additional foreground particle container
17. `_foreground` - Foreground architectural masks (`ForeElement`, `HayDive`, `BushDive`, `ArcadesForeGlass`)
18. `_popUp` - World-space popup layer

---

## 3. Boot Sequence (Frame 1 to Gameplay)

The SWF uses a standard two-frame Flash preloader architecture controlled by `src.Main`.

### Step-by-Step Initialization Trace

1. **Frame 1 Construction (`Main()`)**:
   - Calls `stop()`, assigns `Global.stage = stage` and `Global.main = this`, allocates singleton `_game = new Game()`.
   - Locates child `Preloader` instance, runs `GATracking.init(Global.stage)` (`UA-55066621-1`, mode `"AS3"`, `DEBUG=false`), removes stray stage children above index 0, initializes `ContextMenuManager`, invokes `KongregateAPI.loadAPI()`, attaches `_displayDomain` (Numpad `+` shows `Kgg:<bool>/dom:<domain>` on preloader), and calls `_loadGame()` (`Preloader.setLoaderInfo(loaderInfo)`).
2. **Load Completion (`_checkAPI()`)**:
   - On `Preloader` `Event.COMPLETE`, checks `KongregateAPI.onKGG && !KongregateAPI.isLoaded`.
   - If hosted on `kongregate.com` and API SWF has not completed loading, displays `preloader.waitForApi` and waits for `UtilsEvent.KGG_API_LOADED`. Otherwise invokes `_initialize()` immediately.
3. **Frame 2 Hydration (`_initialize()`)**:
   - Calls `gotoAndStop(2)`, loading Frame 2 `DoABC` classes and symbol exports.
   - Initializes `StatsManager.init()`, `Texts.init()`, `Mission.condition` (`!Challenge.running && !Survival.running`).
   - Registers global UI SFX on `TextFieldMax`, `ButtonCore`, and `TooltipComp`.
   - Loads `Settings.load()`, sets `Settings.volumeMax = 1.5`, registers 5 `ButtonMax` formats (`ButtonSmall`, `ButtonTab`, `ButtonTabSmall`, `ButtonTitle`, `ButtonMedium`).
   - Hydrates all persistent save modules via `SaveManager`: `loadSkins()`, `loadRessource()`, `loadStats()`, `loadSystemInfo()`, `loadArenaStats()`, `loadChallengesStats()`, `loadSurvivalStats()`, `loadZoneStats()`.
   - Sets `ButtonQuality.directApply = false`, constructs the 4 skin `ButtonGroup` sets (`Menu.defineButtonsSkins()`), binds `Tooltip`, calls `Missions.init()`, registers `CloudsGenerator.graphics = [Cloud0, Cloud1]`, applies mute (`Settings.applyMute()`), binds Numpad `+/-` debug HUD toggle (`_debug`), and animates the `PLAY` button onto the preloader (`x=400, y=550`).
4. **Splash & Intro Cutscene (`_pressPlay()` -> `_initializeMenu()`)**:
   - Clicking `PLAY` removes `_displayDomain`, clears stage, tracks `/play`, sets `Settings.volumeMax = 1`, and plays `NotDopplerLogo`.
   - On `AnimationEvent.COMPLETE`, restores `Settings.volumeMax = 1.5` and plays `SoulGame2014` (skippable via `Esc`).
   - On `SystemEvent.SOULGAME_LOGO_END`, `startIntro()` calls `CutsceneManager.create(Intro, _initializeMenu)` with a 30-frame `BlackScreen` fade-in and a `ButtonSkip` appearing after 60 frames.
   - When `Intro` finishes or is skipped, `_initializeMenu()` calls `Menu.initialize()` and tracks `/main_menu`.
5. **Title -> Overworld Map -> Active Gameplay**:
   - `Menu.initialize()` plays `MusicTitle`, sets `Settings.bestQuality()` (`"high"`), displays `Screens.title`, `Screens.titleButtons`, and `Screens.titleButtons2`.
   - Clicking `PLAY` (`Menu._clickPlay()`) temporarily drops `stage.quality = "low"`, plays `Screens.title.anime` `"toMap"` transition, and after 20 frames invokes `Menu.openMap(false)`.
   - `Menu.openMap()` displays `Screens.map`, updates map counters/badges, submits Kongregate stats, triggers path/skill unlock animations when returning from a victory, and enables entry to Campaign (`Game.start()`), Challenges (`Game.startChallenge()`), Survival (`Game.startSurvival()`), and Arena (`Game.startArena()`), all extending `system.GameCore`.

```mermaid
flowchart TD
    F1["Frame 1: Main() + Preloader"] --> KGG{"KongregateAPI.onKGG and !isLoaded?"}
    KGG -->|Yes| WaitAPI["Show waitForApi + wait KGG_API_LOADED"]
    KGG -->|No| Init["Main._initialize(): gotoAndStop(2)"]
    WaitAPI --> Init
    Init --> Hydrate["Hydrate Settings, SaveManager (8 loads), Skins, Missions"]
    Hydrate --> PlayBtn["Preloader PLAY Button (400, 550)"]
    PlayBtn --> ND["NotDopplerLogo (volumeMax=1.0)"]
    ND --> SG["SoulGame2014 (volumeMax=1.5, Esc to skip)"]
    SG --> Intro["CutsceneManager: Intro (Skip after 60f)"]
    Intro --> Title["Menu.initialize(): Screens.title + titleButtons"]
    Title -->|"PLAY (20f toMap)"| Map["Menu.openMap(): Screens.map (Overworld)"]
    Map -->|"Zone 0..10"| GameStart["Game.start() / GameCore"]
    Map -->|"Challenges"| ChalStart["Game.startChallenge()"]
    Map -->|"Survival"| SurvStart["Game.startSurvival()"]
    Map -->|"Arenas"| ArenaStart["Game.startArena()"]
    GameStart -->|"Win / Lose"| Results["GameResult / CutsceneManager / openMap"]
    ChalStart -->|"Win / Lose"| ChalRes["ChallengeResult -> Screens.challenges"]
    SurvStart -->|"Lose"| SurvRes["SurvivalResult -> openMap"]
    ArenaStart -->|"Win / Lose"| ArenaRes["Screens.victory / arenaComplete -> enterArena"]
```

---

## 4. UI Flow Graph (All 48 Screens)

`src.interfaces.Screens` statically instantiates all **48** `Screen` display containers at startup.

### Complete 48-Screen Registry

| Group | Static Property (`Screens.*`) | Backing Symbol Class | Role / Trigger |
| :--- | :--- | :--- | :--- |
| **Title & Meta (6)** | `title` | `ScreenTitle` | Title screen backdrop and `"toMap"` transition clip |
| | `titleButtons` | `Screen` | Dynamic container for `PLAY`, `OPTIONS`, `CREDITS` buttons |
| | `titleButtons2` | `ScreenTitleButtons2` | Clear Save, Rogue Soul 1 link, Facebook/Twitter buttons |
| | `options` | `ScreenOptions` | Quality selector, audio toggles, `KeyInputComp` rebind panel |
| | `credits` | `ScreenCredits` | Credits modal (dispatches `AwardEvent.OPEN_CREDITS`) |
| | `congrats100` | `ScreenCongrats100` | 100% completion celebration; closing launches `CreditSecret` |
| **Overworld & Entry (7)** | `map` | `ScreenMap` | Overworld map hub (`ButtonZone` 0..10, road progress, mode hubs) |
| | `enterZone` | `ScreenEnterZone` | Pre-run Campaign Zone briefing (badges, 3 missions, 3 prisoners, `START`) |
| | `challenges` | `ScreenChallenges` | 16-challenge selection grid (`ButtonChallenge` 1..16) |
| | `enterChallenge` | `ScreenEnterChallenge` | Challenge briefing, star score targets, best score, `START` |
| | `enterSurvival` | `ScreenEnterSurvival` | Survival hub: best distance/score/zone, trophy tiers, `START` |
| | `enterArena` | `ScreenEnterArena` | 5-Arena selection modal (`ButtonArena` 1..5) |
| | `progress` | `ScreenProgress` | Global completion breakdown bars and overall percentage |
| **Shop System (4)** | `shop` | `ScreenShop` | Shop frame (`UPGRADES` / `BLACK MARKET` / `MOVES` tabs, `buttonPurchase`) |
| | `shopUpgrades` | `ScreenShopUpgrades` | Tab 0: 9 multi-level stat upgrades |
| | `shopLuxury` | `ScreenShopLuxury` | Tab 1: 6 Black Market (`luxe`) items |
| | `shopMoves` | `ScreenShopMoves` | Tab 2: 5 melee attack animations (`move`) |
| **Skins (2)** | `skins` | `ScreenSkins` | 41-skin locker (`costumes`, `weapons`, `projectiles`, `parachutes`, tier tooltips) |
| | `confirmBuySkin` | `ScreenConfirmBuySkin` | Popover confirmation showing star cost before purchasing a skin |
| **Soulbook Wiki (4)** | `soulbook` | `ScreenSoulbook` | Encyclopedia container (`ENEMIES` / `LOOT` / `HELP` tabs) |
| | `soulbookEnemy` | `ScreenBookEnemy` | Tab 0: 16 enemy entries (13 standard + 3 bosses) |
| | `soulbookLoot` | `ScreenBookLoot` | Tab 1: 14 loot/treasure entries |
| | `soulbookHelp` | `ScreenBookHelp` | Tab 2: Controls, moves, items, and gameplay rules reference |
| **In-Game & Pause (5)** | `hud` | `Screen` | Active HUD root container (`HudManager`) |
| | `pause` | `ScreenPause` | Pause overlay (`RESUME`, `Restart`, `Back to Map`, Options/Audio) |
| | `missionsPause` | `ScreenMissionsPause` | Side drawer shown during Campaign pause listing zone missions/prisoners |
| | `countdown` | `ScreenCountdown` | 36-frame (1.2s) unpause countdown overlay (`Game.resumeCd()`) |
| | `tutorial` | `Screen` | Instantiated empty container (unused; tutorial prompts use `TutoSign` sequences) |
| **Results & Victory (9)** | `gameResult` | `ScreenGameResult` | Campaign win/loss breakdown (prisoners, missions, Soulons, badges) |
| | `gameResultTexts` | `Screen` | Instantiated empty container (unused; `GameResult` attaches texts directly to `gameResult`) |
| | `challengeResult` | `ScreenChallengeResult` | Challenge score, got/miss stats, star animation, Soulon rewards |
| | `survivalResult` | `ScreenSurvivalResult` | Survival distance, loot score, trophies, new records, Soulon transfer |
| | `victory` | `ScreenVictory` | Animated `"VICTORY!"` banner after boss kills and Arenas 1..4 |
| | `arenaComplete` | `ScreenArenaComplete` | Special victory banner for Arena 5 (Ultimate Fight) completion |
| | `gameWonButtons` | `ScreenGameWonButtons` | Post-victory bottom bar (`CONTINUE` -> map; `Restart` enabled only in Challenges) |
| | `gameFailedButtons` | `ScreenGameFailedButtons` | Post-defeat bottom bar (`RESTART`, `Back to Map`) |
| | `gameContinueButtons` | `ScreenGameContinueButtons` | Boss defeat retry bar (`CONTINUE!` with remaining credits, `Restart`, `Map`) |
| **Unlock Popups & Prompts (11)** | `keysChoice` | `ScreenKeysChoice` | First-time tutorial control preset modal (Arrows vs WASD) |
| | `controlsAlert` | `ScreenControlsAlert` | Post-tutorial reminder modal before returning to map |
| | `newSkill` | `ScreenNewSkill` | Unlock demo modal for Stomp (Z2), Double Jump (Z3), Glide (Z4), Wall Run (Z6) |
| | `newItem` | `ScreenNewItem` | First-pickup modal for `armoritem`, `projectileitem`, and `flower` |
| | `challengesUnlocked` | `ScreenChallengesUnlocked` | Unlock splash triggered on closing `newSkill` / map check at `lastZoneComplete >= 5` |
| | `survivalUnlocked` | `ScreenSurvivalUnlocked` | Unlock splash triggered after Zone 10 `Outro` cutscene |
| | `newData` | `ScreenNewData` | Sliding toast (`y=75`) on first Soulbook entry unlock |
| | `newMission` | `ScreenNewMission` | Sliding toast (`y=115`) on mid-run mission completion |
| | `freeSoulons` | `ScreenFreeSoulons` | Social link bonus modal (+500 Soulons per first click, 4 links = 2,000 max) |
| | `confirmation` | `ScreenConfirmation` | Generic Yes/No dialog (clear save, mid-run quit, mid-run restart) |
| | `notification` | `ScreenNotification` | Generic text notification modal (`Menu.notify()`) |

### HUD Layout (`src.interfaces.HudManager`)

`Screens.hud` hosts 6 child layers populated in `HudManager.start()`:

1. **`_hudLeft` (`HudLeft`)**: Top-left cluster containing:
   - `armorIcon`: Frame `nbArmor + 1` (1 base pip + 1 optional pip via `Upgrades.armor`; `slot2.visible = (Upgrades.armor == 1)`).
   - `projIcon` / `projShadow` / `projNb` / `frameProj` / `flame` / `projEffect`: Equipped projectile icon, count (`nbProj/projMax`, or bare count in Challenges), golden frame/flame while `BonusManager.infiniteProj.active`, shake/empty flash on zero ammo.
   - `soulonIcon` / `soulons`: Formatted run Soulons (`Service.formatUsCurrency`), or Challenge `got/(got+miss)` (finite) / `Challenge.score` (endless).
   - `distance`: Visible only in Survival (`ScrollingManager.distance + "m"`).
   - `challengeLife`: Visible only in Endless Challenges with `Challenge.life != 0` (`life + " x"` + type icon).
   - `springsIcon`: Visible when `ShopItems.hasSprings && !rogue.hasUsedSprings`.
2. **`_distCnt` (`DistanceCnt`)**: Centered top progress bar (`x=400, y=29`), hidden in Challenges. Marker position: `point.x = -(cntWidth * 0.5) + ScrollingManager.distanceDone * cntWidth * 0.01` where `cntWidth = _distCnt.width - 20`.
3. **`_bonus`**: Active power-up icons arranged horizontally at `y = 60`, `x = 40 + 65 * childIndex`, with vertical depleting bar (`scaleY = 1 - delay.progress`) and 3-second flashing expiry warning.
4. **`_infoBoxes`**: Floating world/screen text (`"+ <val>"`, `"DODGED"`, `"PIERCING"`, power-up titles).
5. **`_comboBoxes`**: Centered combo banner (`x=400, y=80`) and depleting `ComboBar` (`x=400, y=118`, `scaleX = (delayMax - counter) / delayMax`).
6. **`_texts`**: Debug telemetry overlay (initially `alpha = 0`, shown with Numpad `+` `107`, hidden with Numpad `-` `109`):
   - `TextFields.speedCnt` (`x=120, y=12`): `"speed:" + floor(ScrollingManager.speed * 100) / 100`
   - `TextFields.memCnt` (`x=650, y=590`): `"Mem:" + MB` (`System.totalMemory / 1048576`)
   - `TextFields.fpsCnt` (`x=750, y=590`): `"<n>fps"` sampled every `1000` ms via `MemoryManager`.

---

## 5. Audio Architecture

All **176** `DefineSound` tags in the SWF are MP3-encoded (mono, 16-bit, 44.1 kHz or 22.05 kHz). Every exported sound class extends `sounds.SoundMax` (a subclass of `flash.media.Sound`).

### Classification & `SoundMax` Runtime Behavior

- **Music vs SFX Partition**: `SoundMax()` classifies instances via `this._isMusic = String(this).substr(0, 5) == "Music"` (using overridden `toString()` which extracts the class name from `[object ClassName]`).
  - **15 Music tracks** (`Music*`): 14 wired in `src.system.Sounds`, 1 unused (`MusicLoots`).
  - **161 SFX assets**: 155 referenced across `Sounds.as`, `SoulGame2014`, `Item`, `RogueProj`, etc.; 6 unreferenced in ActionScript.
- **Volume Ceiling**: `Settings.volumeMax` sets global `SoundMixer.soundTransform` gain to **`1.5`** during normal gameplay and `1.0` during the `NotDopplerLogo` splash (overdriving individual `SoundChannel` volumes by +50% on Flash Player).
- **Looping & Pause/Resume**:
  - `read(pVolume, pStartTimeMs, pLoop, pMustPause)` stops any active channel on the same `SoundMax`, stores parameters, calls `play(startTime, 0, _mixer)`, and listens for `Event.SOUND_COMPLETE`. Manual loop tracking in `_checkEnd` restarts playback when `_nbLoop == -1` (infinite) or `_loopCnt < _nbLoop`.
  - On `SystemEvent.GAME_PAUSED`, `_pause()` saves `_channel.position` and stops playback. On `GAME_RESUMED`, `_resume()` restarts at `_positionTemp + (this._isMusic ? 120 : 0)` ms to compensate for MP3 frame seek lag.
  - Fading (`fade(durationS, fromVol, toVol, stopAfterFade)`) uses `fl.transitions.Tween` on `_mixer.volume`.

### Music Track Inventory (15 Tracks)

| DefineSound ID | Symbol Name | Rate / Ch | Payload (B) | Usage in `src.system.Sounds` |
| ---: | :--- | :--- | ---: | :--- |
| 95 | `MusicVillage` | 44100 Hz / 1 | 775,842 | `_villageMusic` - Village biome runs (Zones 3, 6, 9; Survival) |
| 96 | `MusicVictory` | 44100 Hz / 1 | 41,602 | `_victoryMusic` - Boss defeat & Arenas 1..4 victory (`playVictory`, vol `0.85`) |
| 97 | `MusicTutorial` | 44100 Hz / 1 | 275,810 | `_tutoMusic` - Zone 0 tutorial & ending cutscene (`playEndMusic`, vol `0.5`) |
| 98 | `MusicTown` | 44100 Hz / 1 | 817,858 | `_townMusic` - Town biome runs (Zones 2, 5, 8; Survival) |
| 99 | `MusicTitle` | 44100 Hz / 1 | 332,594 | `_titleMusic` - Title screen & Overworld Map (fade `0.12 -> 0.9` in 1.5s) |
| 100 | `MusicRuins` | 44100 Hz / 1 | 700,338 | `_ruinsMusic` - Ruins biome runs (Zones 1, 4, 7, 10; Survival) |
| 101 | `MusicLoots` | 44100 Hz / 1 | 191,778 | **Unused** (identical payload size to `MusicCredits`) |
| 102 | `MusicGameOver2` | 44100 Hz / 1 | 58,450 | `_gameOverMusic2` - Boss defeat with `0` continue credits (vol `0.68`) |
| 103 | `MusicGameOver1` | 44100 Hz / 1 | 58,450 | `_gameOverMusic1` - Standard defeat / boss defeat with credits `>= 1` (vol `0.76`) |
| 104 | `MusicBoss` | 44100 Hz / 1 | 610,898 | `_bossMusic` - All 3 campaign bosses and all 5 Arenas (vol `0.89`) |
| 105 | `Music100Complete` | 44100 Hz / 1 | 60,738 | `_successMusic` - 100% completion modal & Arena 5 victory (vol `0.8`) |
| 161 | `MusicCredits` | 44100 Hz / 1 | 191,778 | `_creditMusic` - Secret ending credits (`CreditSecret`, vol `0.75`) |
| 168 | `MusicChallenge2` | 44100 Hz / 1 | 426,818 | `_challengeMusic2` - Hunter & Acrobat challenges |
| 169 | `MusicChallenge` | 44100 Hz / 1 | 383,138 | `_challengeMusic` - Collector & Marksman challenges |
| 170 | `MusicChallengeEnd` | 44100 Hz / 1 | 37,442 | `_challengeEndMusic` - Challenge win (vol `0.4`) and loss (vol `0.6`) |

### Unused `DefineSound` Assets (7 Total)

The following 7 embedded MP3 symbols have zero ActionScript instantiations or references outside their generated stub class:

| DefineSound ID | Symbol Name | Rate / Ch | Payload (B) | Notes |
| ---: | :--- | :--- | ---: | :--- |
| 58 | `TakeParachut` | 22050 Hz / 1 | 3,252 | Legacy pickup SFX; glide is a permanent zone skill |
| 60 | `TakeFeatherEagle` | 44100 Hz / 1 | 12,898 | Duplicate payload size of `TakeFeather` (ID 61) |
| 62 | `TakeBonus` | 44100 Hz / 1 | 12,690 | Power-ups use `Sounds.notification` instead |
| 70 | `StompSound` | 44100 Hz / 1 | 11,234 | `Sounds.stomp` instantiates `new AtkOther()` instead of `StompSound` |
| 71 | `SoundLetter` | 22050 Hz / 1 | 2,862 | Replaced by `TypedLetter` (ID 48) |
| 77 | `Silence` | 44100 Hz / 1 | 1,666 | Silent MP3 placeholder |
| 101 | `MusicLoots` | 44100 Hz / 1 | 191,778 | Unreferenced music track (same byte size as `MusicCredits`) |

---

## 6. Embedded Fonts (`DefineFont3`)

The SWF embeds **10** `DefineFont3` vector fonts (all paired with `DefineFontAlignZones` and `DefineFontName`), preventing OS font substitution in Flash Player and Ruffle.

| Font ID | Embedded Font Name | Export Symbol | Primary Usage |
| ---: | :--- | :--- | :--- |
| 10 | `Mouse Memoirs` | `Mouse` | Primary display font in `Texts.as` (buttons, titles, HUD popups, combos, results, tooltips, notifications) |
| 17 | `Arial Bold` | *(none)* | Timeline static/dynamic text fields inside SWF sprites |
| 31 | `Verdana` | `Verdana` | `Texts.cleanSmall` (12 pt debug FPS/Mem/Speed counters) and `Texts.invalidKey` (20 pt error label) |
| 40 | `Arial Black` | `ArialBlack` | Exported bold display font for Flash timeline UI fields |
| 41 | `Verdana Bold` | `VerdanaBold` | Exported bold sans-serif for timeline UI labels |
| 42 | `DHF Semangat 2012 Demo Bold` | `DHF` | Exported stylized brush/display font for banners and splash graphics |
| 43 | `Finger Paint` | `Finger` | Exported hand-painted display font for headings and badges |
| 44 | `Estrangelo Edessa` | `EstrangeloEdessa` | `Texts.keyFunction`, `Texts.keyInfo`, `Texts.keyName` (keybinding UI labels) |
| 45 | `Jolly Lodger` | `Jolly` | Instantiated in `Texts.as` (`private static var jolly:Font = new Jolly()`) and timeline headers |
| 1418 | `Huxtable-Regular` | *(none)* | Timeline text fields in secondary screens/credits |

---

## 7. Web Host Layered Architecture (`web/`)

Both patched SWFs (`web/public/game/rogue-soul-2-game.swf` and `rogue-soul-1-game.swf`) are hosted inside a strictly decoupled three-layer TypeScript + Vite 6 web application:

- **UI Layer (`web/src/ui/`) — Zero `innerHTML`, Zero Direct Ruffle Access, 8-Chunk CSS Code-Splitting**:
  - Eager shell, HUDs & audio: `appShell.ts` (full-viewport stage, cold-boot curtain, `F2` Command Hub, Floating OST Mini-Player Pill, `viewport-fit=cover` + `env(safe-area-inset-*)` mobile PWA padding, 4 visual filters, WCAG AAA High-Contrast mode, Shutter/Quick-Save micro-VFX), `ambientVfx.ts` (3-level RS1/RS2 themed embers), `uiSfx.ts` (zero-asset procedural Web Audio UI micro-SFX synth), `inputOverlay.ts` (live keycap HUD), `perfOverlay.ts` (`F7` FPS / frame-time sparkline HUD), `confirmDialog.ts` (verified alongside `inputOverlay`, `perfOverlay`, `shortcutSheet`, `ambientVfx`, and `audioVisualizer` by 6 mocked-DOM/Canvas/WebAudio UI suites / 57 tests), and slim base `styles.css` (`44.75 kB`, `-57.0%` vs monolithic baseline, including non-overlapping `375x667` 6-HUD stacking).
  - Lazy-loaded feature surfaces (11 async JS chunks + 8 auto-split CSS chunks under `web/src/ui/styles/`): `trainerPanel.ts` + `trainerPresets.ts` (`styles/trainer.css` — live cheats + custom loadouts, while `F8` God Mode stays instant at boot via `TrainerController`), `codexDrawer.ts` (`styles/codex.css` — 12 RS2 + 7 RS1 Codex tabs, live RS2 10-Zone Route Checklist, RS2 Upgrade & Soulon Planner, interactive AS3 Physics & SVG Trajectory Simulator via `physicsCalc.ts`, live RS1 7-Medal & 44-Award progress bars, `jukeboxPanel.ts` with Track Favorites & `Cut / Unused` badges + `audioVisualizer.ts`), `profilesPanel.ts` (`styles/profiles.css` — Named Profiles, 1-click Full Collection Backup via `collectionBackup.ts`, rolling backups, RS1/RS2 sandboxes, Raw `.sol` inspector & native `.sol` binary import/export), `controlsModal.ts` (`styles/controls.css` — 4 presets, key remapper, Live Gamepad Tester, deadzone slider), `speedrunOverlay.ts` + `speedrunTimer.ts` (`styles/speedrun.css` — `F9` split timer, 10-run history, SVG pace chart), `shortcutSheet.ts` (`styles/shortcutSheet.css` — `F1`/`?` accessible reference modal), `touchOverlay.ts` (`styles/touch.css` — multi-touch arcade pad), `saveBuilder` (RS2 `.sol` generator), and `trophyCard.ts` (`styles/trophyPreview.css` — 1200×630 Canvas Trophy Card PNG preview modal with Download PNG & Clipboard copy).
- **Core Domain Layer (`web/src/core/`) — Pure TypeScript (Zero DOM / Zero Ruffle)**:
  - 22 pure modules (`collectionBackup`, `gameCatalog`, `solCodec`, `solInspector`, `solTransfer`, `rs2Schema`, `saveBuilder`, `saveInspector`, `rs1SaveBuilder`, `rs1SaveInspector`, `profileManager`, `slotManager`, `saveTelemetry`, `upgradePlanner`, `physicsCalc`, `keyRemapper`, `hotkeys`, `trainerState`, `trainerPresets`, `speedrunTimer`, `gameData`, `rs1GameData`) verified by 22 core Vitest suites (195 tests), 4 mocked-DOM/WebAudio runtime suites (61 tests), and 6 mocked-DOM/Canvas/WebAudio UI suites (57 tests) = **32 suites / 313 passing tests**, with **`100.00%` Statements / `100.00%` Branches / `100.00%` Functions / `100.00%` Lines** across all **22/22** core modules.
- **Runtime Adapter & Offline Layer (`web/src/runtime/`, `web/src/main.ts`, `web/public/sw.js`)**:
  - `rufflePlayer.ts` (`RogueSoulRuntime`): subpath-safe `resolvePublicPath()`, zero-warning `hasTrainerBridge()` gating, persisted/transient audio ducking, guarded fullscreen transitions, shadow-canvas focus recovery, and RAF-synchronized PNG stage snapshots (`F10`).
  - `trainerController.ts` (`TrainerController`): zero-DOM `rsTrainer` handshake backoff, token-invalidated retry cancellation, instant `F8` God Mode, atomic loadout rollback, and RS1/RS2 100% unlock orchestration.
  - `gamepadController.ts` (`GamepadController`): demand-driven HTML5 Gamepad RAF loop (0 idle RAF burn when disconnected, hidden, or paused in Hub; isolated Controls-tab tester telemetry).
  - `sw.js` (`rs2-web-v11`): scope-resolved offline Service Worker using Network-First for `.swf`/navigation and Cache-First for immutable `.wasm`/`.mp3`/`.svg` and all 21 hashed `/assets/*-*.(js|css)` entry & lazy bundles.
