# Rogue Soul 2 - Save Format & Local SharedObject Specification

**Author:** Duke Nguyen (`duc.nguyen@onethesis.com`)  
**Persistence Mechanism:** Flash `flash.net.SharedObject` (`.sol` AMF3 binary envelopes; Base64-encoded in `window.localStorage` under Ruffle Web)  
**Verification Basis:** Decompiled ActionScript 3 source (`SaveManager.as`, `Settings.as`, `ButtonGroup.as`, `StatsManager.as`, `Upgrades.as`, `ShopItems.as`, `SkinManager.as`, `ZonesStats.as`, `ChallengesStats.as`, `ArenaStats.as`, `SurvivalStats.as`, `ButtonWiki.as`, `com/google/analytics/core/Buffer.as`).

---

## 1. SharedObject Container Inventory (11 Containers)

Across the entire SWF, exactly **11** local `SharedObject` instances are opened via `SharedObject.getLocal(...)`:

| # | SharedObject Name | Local Path | Owner Class | Static / Instance Handle | Purpose |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `sgrg2/ressource` | *(default)* | `src.system.SaveManager` | `_ressource` | Soulons, stars, 9 upgrade levels, 11 shop items |
| 2 | `sgrg2/skins` | *(default)* | `src.system.SaveManager` | `_skins` | 4 equipped skin labels, 41 unlock records, 4 category unlock counters |
| 3 | `sgrg2/stats` | *(default)* | `src.system.SaveManager` | `_stats` | 58 lifetime statistics (`generalTab`) and 6 Rogue skills |
| 4 | `sgrg2/system` | *(default)* | `src.system.SaveManager` | `_system` | Onboarding flags, controls, Soulbook status, Fast Mode, external link claims |
| 5 | `sgrg2/zone` | *(default)* | `src.system.SaveManager` | `_levels` | Campaign zones (0..10), Challenges (1..16), Arenas (1..5), Survival unlock |
| 6 | `settings/gameSettings` | *(default)* | `system.Settings` | `_saveFile` | Stage quality, mute, music, SFX, language |
| 7 | `interface/buttonGroupscostumes` | *(default)* | `interfaces.ButtonGroup` | `Menu._costumeGroup._saveFile` | Selected UI index in Costumes skin row |
| 8 | `interface/buttonGroupsweapons` | *(default)* | `interfaces.ButtonGroup` | `Menu._weaponGroup._saveFile` | Selected UI index in Weapons skin row |
| 9 | `interface/buttonGroupsprojectiles` | *(default)* | `interfaces.ButtonGroup` | `Menu._projectileGroup._saveFile` | Selected UI index in Projectiles skin row |
| 10 | `interface/buttonGroupsparachutes` | *(default)* | `interfaces.ButtonGroup` | `Menu._parachuteGroup._saveFile` | Selected UI index in Parachutes skin row |
| 11 | `analytics` | `"/"` | `com.google.analytics.core.Buffer` | `_SO` | Google Analytics AS3 `4.3as` persistent visitor/session cookies (`utma`..`utmz`) |

*Note: `ButtonGroup` concatenates `"interface/buttonGroups" + this._saveId` with no slash separator. Non-skin groups (`_shopGroup`, `_wikiGroup`) pass `pSaveId = ""` and do not allocate a `SharedObject`.*

---

## 2. Exact Container Schemas & Defaults

### 2.1 `sgrg2/ressource` (`SaveManager._ressource`)

| Property | AS3 Type | Default | Structure & Semantics |
| :--- | :--- | :--- | :--- |
| `soulons` | `int` | `0` | Current spendable Soulons (`SoulonsManager.total`) |
| `starsTotal` | `int` | `0` | Current unspent Stars (`StarsManager.total`) |
| `starsSpent` | `int` | `0` | Cumulative Stars spent on Skins (`StarsManager.spent`; drives Tier II `25` / Tier III `60` gates) |
| `upgrades` | Associative `Array` | `Upgrades.init()` | 9 named keys (`Agility`, `Ammunition`, `Armor`, `Dexterity`, `Dodge`, `Luck`, `Parachute`, `Piercing`, `Soulons`), each storing 4-element dense `Array`: `[title:String, level:int, maxLevel:int, baseCost:int]` |
| `shopItems` | Associative `Array` | `ShopItems.init()` | 11 named keys (`MoveDrop`, `MoveFlip`, `MoveHeadbutt`, `MoveStab`, `MoveUpSlash`, `Amulet`, `Gauntlet`, `Arena`, `Springs`, `Statue`, `Talisman`), each storing 5-element dense `Array`: `[title:String, bought:Boolean, cost:int, category:String, detail:String]` |

### 2.2 `sgrg2/skins` (`SaveManager._skins`)

| Property | AS3 Type | Default | Structure & Semantics |
| :--- | :--- | :--- | :--- |
| `costume` | `String` | `"default"` | Equipped `Rogue.costume` label |
| `weapon` | `String` | `"default"` | Equipped `Rogue.weapon` label |
| `projectile` | `String` | `"default"` | Equipped `Rogue.projectile` label |
| `parachute` | `String` | `"default"` | Equipped `Rogue.parachute` label |
| `skins` | Associative `Array` | `SkinManager.init()` | 41 named keys (`CostDefault`..`CostGold`, `WeapDefault`..`WeapClaymore2`, `ProjDefault`..`ProjBow`, `ParaDefault`..`ParaJet`), each storing 4-element dense `Array`: `[displayName:String, starCost:int, bought:Boolean, index:int]` |
| `index` | Associative `Array` | `{"Cost":1,"Weap":1,"Proj":1,"Para":1}` | Highest sequentially purchased 1-based index per category (`SkinManager.indexBought`) |

*Warning (`SaveManager.loadSkins`, lines 143-158): If `skins` is defined in the `.sol` file but `index` is `undefined`, the fallback `SkinManager.init()` overwrites the already-loaded `SkinManager.data`.*

### 2.3 `sgrg2/stats` (`SaveManager._stats`)

| Property | AS3 Type | Default | Structure & Semantics |
| :--- | :--- | :--- | :--- |
| `skills` | Associative `Array` | 6 keys = `false` | `doubleJump`, `glide`, `lockpick`, `runWall`, `stomp`, `swing` (`Boolean`). (`lockpick` and `swing` remain `false`; only `stomp`, `doubleJump`, `glide`, `runWall` unlock via `NEW_SKILL_ZONE`.) |
| `generalTab` | Associative `Array` | 58 keys = `0` | `StatsManager.general.tab` lifetime metrics (`Number`/`int`): `challengeBest1`..`challengeBest16` (16), `bestSurvivalZone`, `bestSurvivalScore`, `bestSurvivalDistance`, `bestKilledClose`, `bestKilledRange`, `bestCombo`, `bestHeight`, 17 kill counters (`archerKilled`, `assassinKilled`, `banditKilled`, `berserkerKilled`, `bruteKilled`, `captainKilled`, `cultistKilled`, `guardeliteKilled`, `guardKilled`, `knightKilled`, `engineerKilled`, `mageKilled`, `marauderKilled`, `soldiereliteKilled`, `soldierKilled`, `totalKilled`, `wizardKilled`), 15 item counters (`soulon1Got`, `soulon2Got`, `soulon3Got`, `purseGot`, `cupGot`, `lampGot`, `helmetGot`, `chestGot`, `crownGot`, `pearlGot`, `sapphireGot`, `emeraldGot`, `rubyGot`, `crossGot`, `coinGot`), and 10 misc counters (`armoritemGot`, `armorLost`, `clothGot`, `flowerGave`, `flowerGot`, `projectileitemGot`, `timeGlide`, `timePlayed`, `doubleJumpPerformed`, `diveDone`). |

### 2.4 `sgrg2/system` (`SaveManager._system`)

| Property | AS3 Type | Default | Structure & Semantics |
| :--- | :--- | :--- | :--- |
| `fastModeEnabled` | `Boolean` | `false` | `ButtonFastMode.enabled` toggle state |
| `gameCompleted` | `Boolean` | `false` | `Main.game.completed` (written/loaded; never mutated to `true` in retail scripts) |
| `hasCongrats100` | `Boolean` | `false` | True after 100% completion modal shown (`Menu.hasCongrats100`); enables `ButtonEnding` |
| `hasSelectedKeys` | `Boolean` | `false` | True after initial Arrows/WASD choice or custom rebind (`Menu.hasSelectedKeys`) |
| `hasUsedShop` | `Boolean` | `false` | Suppresses shop tutorial arrow on map (`Menu.hasUsedShop`) |
| `hasUsedSkins` | `Boolean` | `false` | Suppresses skins tutorial arrow on map (`Menu.hasUsedSkins`) |
| `pathState` | `int` | `0` | Last map road unlock animation played (`0..10`; `Menu.pathState`) |
| `skillDemoSeen` | Associative `Array` | 4 keys = `false` | `doubleJump`, `stomp`, `glide`, `runWall` (`Boolean`) |
| `wikiStatus` | Nested Associative `Array` | All `0` (`LOCK`) | `wikiStatus["enemies"][<16 keys>]` and `wikiStatus["loot"][<14 keys>]`; values: `0=LOCK`, `1=NEW`, `2=SEEN` |
| `controlsTab` | Associative `Array` | Arrows preset | `forwards:39`, `backwards:37`, `jump:38`, `dropDown:40`, `slide:90`, `projectile:88`, `parachute:0` |
| `clickedExtLinkTab` | Associative `Array` | `[]` (empty) | Populated lazily by `ScreenFreeSoulons` (`SoulgameFbFree`, `SoulgameTwFree`, `SponsorFbFree`, `SponsorTwFree`: `Boolean`); each first click awards +500 Soulons |

### 2.5 `sgrg2/zone` (`SaveManager._levels`)

| Property | AS3 Type | Indexing | Default | Structure & Semantics |
| :--- | :--- | :--- | :--- | :--- |
| `zoneStatus` | Dense `Array` | `0..10` (11 elems) | `[2, 1, 1, ..., 1]` | `1=Locked`, `2=Unlocked`, `3=Completed`, `4=100% (Perfect + 3 Missions + 3 Prisoners)` |
| `zonePerfect` | Dense `Array` | `0..10` (11 elems) | `[false x 11]` | True when zone completed with `nbHitTaken == 0` |
| `zoneMissions` | 2D Dense `Array` | `0..10` x `0..2` | `[[false,false,false] x 11]` | Mission completion booleans per zone |
| `zonePrisoners` | 2D Dense `Array` | `0..10` x `0..2` | `[[false,false,false] x 11]` | Prisoner rescue booleans per zone |
| `challengesStatus` | **1-based Sparse `Array`** | **`1..16`** (`[0]=undefined`) | `[undef, 1, 1, ..., 1]` | `1=Locked`, `2=Unlocked (New!)`, `3=Played`, `4=All 3 Stars` |
| `challengesStars` | **1-based Sparse 2D `Array`** | **`1..16`** x `0..2` | `[undef, [f,f,f], ...]` | Star booleans per challenge |
| `arenaStatus` | **1-based Sparse `Array`** | **`1..5`** (`[0]=undefined`) | `[undef, 1, 1, 1, 1, 1]` | `1=Locked`, `2=Unlocked (New!)`, `3=Played`, `4=Medal Won` |
| `survivalUnlocked` | `Boolean` | scalar | `false` | True after Zone 10 `Outro` unlocks Survival |

### 2.6 `settings/gameSettings` (`Settings._saveFile`)

| Property | AS3 Type | Default | Allowed Values |
| :--- | :--- | :--- | :--- |
| `quality` | `String` | `"medium"` | `"low"`, `"medium"`, `"high"` |
| `currLanguage` | `String` | `"en"` | `"en"` (`Settings.EN`), `"fr"` (`Settings.FR`; only English dictionary is populated in `Texts.init()`) |
| `muted` | `Boolean` | `false` | Master mute toggle (`SoundMixer.soundTransform`) |
| `sounds` | `Boolean` | `true` | SFX toggle |
| `music` | `Boolean` | `true` | Music toggle |

### 2.7 `interface/buttonGroups{costumes,weapons,projectiles,parachutes}`

| Property | AS3 Type | Default | Semantics |
| :--- | :--- | :--- | :--- |
| `buttonIndex` | `int` | `0` | 0-based selected button index within the category row (`-1` if unselected). Must stay consistent with `sgrg2/skins` equipped label if edited externally. |

### 2.8 `analytics` (localPath `"/"`, `com.google.analytics.core.Buffer`)

| Property | AS3 Type | Fields Stored |
| :--- | :--- | :--- |
| `utma` | `Object` | `domainHash`, `sessionId`, `firstTime`, `lastTime`, `currentTime`, `sessionCount` (2-year expiry) |
| `utmb` | `Object` | `domainHash`, `trackCount`, `token`, `lastTime` (30-min session timeout) |
| `utmc` | *(deleted on load)* | Explicitly removed if present (`delete _SO.data.utmc`) |
| `utmk` | `Object` | `hash` (integrity checksum across cookie strings) |
| `utmv` | `Object` | `domainHash`, `value` (custom segment) |
| `utmz` | `Object` | `domainHash`, `campaignCreation`, `campaignSessions`, `responseCount`, `campaignTracking` (6-month expiry) |

---

## 3. Critical Binary Serialization & Runtime Details

### 3.1 Flash `.sol` Binary Envelope (AMF3)

All `SharedObject` files produced by Flash Player 11+ and Ruffle follow the `.sol` v3 (AMF3) wire format:

```text
Offset  Size    Field
0x00    2 B     Magic header: 0x00 0xBF
0x02    4 B     Payload length (uint32 big-endian, bytes following offset 0x06)
0x06    4 B     Tag: "TCSO" (0x54 0x43 0x53 0x4F)
0x0A    6 B     Padding: 0x00 0x04 0x00 0x00 0x00 0x00
0x10    2 B     SharedObject name byte length (uint16 BE)
0x12    N B     SharedObject name (UTF-8, e.g. "sgrg2/ressource")
...     4 B     AMF version marker: 0x00 0x00 0x00 0x03 (AMF3)
...     var     Repeated entries until EOF:
                  - AMF3 U29-length UTF-8 string (property name)
                  - AMF3 typed value (0x01=null, 0x02=false, 0x03=true, 0x04=int, 0x05=double, 0x06=string, 0x09=Array, 0x0A=Object)
                  - 0x00 trailing terminator byte after each top-level property
```

### 3.2 AMF3 Associative Arrays (`length == 0` with Named Keys)

Rogue Soul 2 extensively uses ActionScript `Array` objects as string-keyed dictionaries (`upgrades`, `shopItems`, `skins`, `index`, `generalTab`, `skills`, `skillDemoSeen`, `wikiStatus`, `controlsTab`, `clickedExtLinkTab`).

- In AMF3 (`marker = 0x09`), an `Array` encodes:
  1. `U29A-value = (denseLength << 1) | 1` (for associative-only arrays, `denseLength == 0`, so header byte is `0x01`).
  2. Sequence of `(UTF-8-vr key, value)` pairs terminated by an empty string (`0x01`).
  3. `denseLength` sequential dense elements.
- **Parser/Serializer Warning**: Converting an AMF3 associative `Array` (`0x09`) into an AMF3 anonymous `Object` (`0x0A`) breaks `SaveManager` or `for`-loops that type-check or clone `Array` instances. External save editors **must** re-encode associative maps as AMF3 `Array` (`0x09`, dense length `0`, associative portion populated), NOT `Object` (`0x0A`).

### 3.3 1-Based Sparse Arrays (`arenaStatus`, `challengesStatus`, `challengesStars`)

`ArenaStats.init()` and `ChallengesStats.init()` loop `for (var i:int = 1; i <= N; i++)`, leaving index `0` unset (`undefined`).

- In AMF3, because index `0` is absent, Flash/Ruffle cannot serialize indices `1..N` in the dense section (which requires contiguous indices starting at `0`). Instead, AMF3 serializes `denseLength = 0` and writes indices `"1"`, `"2"`, ..., `"16"` into the **associative portion** as string keys!
- By contrast, `zoneStatus`, `zonePerfect`, `zoneMissions`, and `zonePrisoners` initialize `i = 0..10` and serialize in the **dense portion** (`denseLength = 11`).
- Save tools inspecting or mutating `sgrg2/zone` must handle both dense `0..10` arrays and associative `"1".."16"` / `"1".."5"` arrays without shifting indices to 0-based.

### 3.4 Direct Aliasing vs Deep Cloning (`Service.cloneObject`)

`Service.cloneObject()` performs an in-memory AMF round-trip via `ByteArray.writeObject()` / `readObject()`. `SaveManager` applies this inconsistently:

- **Deep-Cloned on Load & Save**: `arenaStatus`, `challengesStatus`, `challengesStars`, `upgrades`, `shopItems`, `skins`, `index`, `generalTab`, `zoneStatus`, `zonePerfect`, `zoneMissions`, `zonePrisoners`.
- **Directly Aliased to `SharedObject.data` on Load**:
  - `sgrg2/stats.skills` (aliased on load, cloned on save).
  - `sgrg2/system.skillDemoSeen`, `wikiStatus`, `controlsTab`, `clickedExtLinkTab` (aliased on BOTH load and save).
- **Consequence**: Mutating `ButtonWiki.status`, `StatsManager.controls.tab`, `Menu.skillDemoSeen`, `ButtonExtLink.hasClicked`, or `Rogue.skills` immediately mutates the in-memory `SharedObject.data` object; any unrelated `flush()` on that container persists those changes even if the owning setter did not explicitly invoke `save*()`.

### 3.5 Ruffle Web `localStorage` Mapping

When hosted under Ruffle Web, `SharedObject` containers are stored in browser `window.localStorage` under keys derived from the SWF URL host, path, and SharedObject name:

```text
Key format:   <host><swf-directory-or-path>/#<so-name>
Value format: Base64-encoded raw Flash .sol (AMF3) bytes
```

Example keys for `http://localhost:4173/game/rogue-soul-2-game.swf`:
- `localhost/game/rogue-soul-2-game.swf/#sgrg2/ressource`
- `localhost/game/rogue-soul-2-game.swf/#sgrg2/skins`
- `localhost/game/rogue-soul-2-game.swf/#sgrg2/stats`
- `localhost/game/rogue-soul-2-game.swf/#sgrg2/system`
- `localhost/game/rogue-soul-2-game.swf/#sgrg2/zone`
- `localhost/game/rogue-soul-2-game.swf/#settings/gameSettings`
- `localhost/game/rogue-soul-2-game.swf/#interface/buttonGroupscostumes`
- `localhost/game/rogue-soul-2-game.swf/#interface/buttonGroupsweapons`
- `localhost/game/rogue-soul-2-game.swf/#interface/buttonGroupsprojectiles`
- `localhost/game/rogue-soul-2-game.swf/#interface/buttonGroupsparachutes`
- `localhost/#analytics` *(localPath `"/"` scopes to host root)*

*Note: Changing the deployed hostname or SWF URL path changes the `localStorage` key prefix and isolates existing saves unless migrated or configured consistently.*

---

## 4. Web Host Codec, Profiles & Subpath-Safe Storage Integration

The TypeScript web host (`web/src/core/`) interacts with both **Rogue Soul 2** (`10` gameplay/settings SharedObjects) and **Rogue Soul 1** (`47` SharedObjects: `rogueSoulBetaStats`, `rogueSoulBetaInfo`, `gameSettings`, and `44` `award*` containers) through zero-dependency pure domain modules:

| Module (`web/src/core/`) | Responsibility | Key Implementation Guarantees |
| :--- | :--- | :--- |
| `solCodec.ts` | Binary AMF0/AMF3 `.sol` decoder & AMF3 encoder | Preserves `TCSO` headers, AMF3 associative `Array` (`0x09`, dense length `0`), 1-based sparse arrays (`arenaStatus`, `challengesStatus`, `challengesStars`), and UTF-8 strings cleanly across round-trips. |
| `solInspector.ts` | Read-only AMF0/AMF3 Raw `.sol` Tree Inspector | Depth-bounded, zero-JSON inspection of live Ruffle `localStorage` entries with byte lengths, AMF version badges, circular reference guards, and malformed-entry resilience (isolated inside lazy `profilesPanel` chunk). |
| `solTransfer.ts` | Native Adobe Flash / Flashpoint `.sol` Binary Import & Export | Zero-JSON bidirectional `.sol` transfer (isolated inside lazy `profilesPanel` chunk): recognizes Ruffle full paths (`sgrg2/ressource`), flat exported names (`sgrg2__ressource.sol`), and Adobe Flash Player leaf names (`ressource.sol`, `buttonGroups*.sol`, disambiguated `gameSettings.sol`) with atomic `solCodec.ts` validation and single-entry `.sol` export. |
| `saveInspector.ts` & `rs1SaveInspector.ts` | Live completion & progress calculators | Uses central `gameCatalog.ts` (`resolveGameSwfPathname`) for subpath-safe SWF key matching; computes RS2 174-point completion plus per-zone `zoneDetails` (Zones 1..10 clear/perfect/prisoners/missions) and RS1 44-award / 28-medal progress plus per-medal `medals` (`0..4`) and per-award `awardProgress`. |
| `saveBuilder.ts` & `rs1SaveBuilder.ts` | Zero-JSON Sandbox Preset Generators & Patchers | Generates byte-exact `.sol` bundles for 5 RS2 presets (`fresh`, `allSkills`, `bossRush`, `survival`, `maxed100`) and 4 RS1 presets (`fresh`, `challenges`, `collector`, `maxed100`) plus custom field patches while preserving global `gameSettings`. |
| `profileManager.ts` | Unified Dual-Game Named Profiles (`rs2_web_profiles_v2`) | Isolates RS1 + RS2 saves and per-profile preferences (`widescreen`, `visualFilter`, `ambientVfxIntensity`, `highContrast`, `inputDisplay`, `uiSfx`, `gamepadDeadzone`, custom keybinds); auto-migrates legacy `rs2_web_slots_v1`; maintains up to 3 rolling backups per game per profile with automatic oldest-backup eviction on `QuotaExceededError`. |
| `collectionBackup.ts` | Unified 1-Click Full Collection Backup (`rogue-soul-collection-backup` v1) | Zero-JSON module isolated inside lazy `profilesPanel` chunk: bundles all 5 browser storage namespaces (`rs2_web_profiles_v2`, `rs2_web_trainer_loadouts_v1`, `rs2_web_speedrun_v1`, `rs2_web_keybinds_v1`, `rs2_web_ost_favorites_v1`), strictly pre-validating every embedded RS1/RS2 `.sol` bundle and section before writing, rolling back all keys on `QuotaExceededError`, and hydrating live Ruffle storage for the restored active profile. |
| `saveTelemetry.ts` | Pure telemetry & backup diff formatting | Formats active-profile Play tab HUD metrics and pre-restore rolling backup diff previews without DOM dependencies. |
