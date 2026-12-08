# Rogue Soul 2 - Ruffle Web Compatibility & Security Audit Report

**Author:** Duke Nguyen (`duc.nguyen@onethesis.com`)  
**Target Runtime:** Self-hosted Ruffle WebAssembly (`nightly.2026.12.8` / `nightly-2026-12-08`)  
**Verification Basis:** Exhaustive static scan of all 1,322 decompiled ActionScript 3 files (`re/decompiled/scripts/`), SWF tag inventory (`re/inventory/swf_inventory.json`), and live web host configuration (`web/index.html`).

---

## 1. Executive Verdict

- **Sitelock Status:** **ZERO SITELOCK.** The SWF runs cleanly from `localhost`, arbitrary HTTP(S) domains, or local self-hosted origins with no domain whitelist or lock screen.
- **Blocking Network Calls:** **ZERO** outside `kongregate.com`. On any non-Kongregate host, `Main._checkAPI()` immediately proceeds to Frame 2 (`_initialize()`) with zero external asset or API fetches required for gameplay.
- **Self-Hosting Safety:** Untouched archival SWFs are safe for offline/air-gapped hosting with `allowScriptAccess: false` and `openUrlMode: "confirm"`. The deployed patched web binaries (`web/public/game/`) neutralize all legacy Google Analytics (`GATracking`/`JavascriptProxy`), MochiBot, and Playtomic telemetry in AS3 bytecode, allowing the web host to enable `allowScriptAccess: true` exclusively for the local `rsTrainer` `ExternalInterface` bridge while retaining `openUrlMode: "confirm"`.

---

## 2. Sitelock & External Platform API Audit

### 2.1 Domain Inspection (`utils.Service` & `utils.KongregateAPI`)

Two methods parse `Global.stage.loaderInfo.url` to extract the second-level domain:
1. `Service.getDomain()` / `Service.domainIs(pUrl)`: Used only for debug display (`Main._displayDomain` via Numpad `+` on Preloader) and UTM query generation (`ButtonExtLink.getUrlCampaign()`). Never used to restrict execution.
2. `KongregateAPI.onKGG`: Checks `domain == "kongregate.com"`.

### 2.2 Critical Warning: Do NOT Spoof `kongregate.com`

If Ruffle's `base` or `spoofSwfUrl` is ever pointed at `kongregate.com`:
1. `KongregateAPI.loadAPI()` attempts to fetch and `Loader.load()` `paramObj.api_path || "http://www.kongregate.com/flash/API_AS3_Local.swf"`.
2. `Main._checkAPI()` enters the blocking branch (`if (KongregateAPI.onKGG && !KongregateAPI.isLoaded)`), displays `preloader.waitForApi`, and **halts indefinitely** waiting for `UtilsEvent.KGG_API_LOADED` if the Kongregate SWF fails CORS or network fetch.
3. Furthermore, `KongregateAPI.submit()` calls `kongregate.stats.submit(...)` with no null-guard whenever `onKGG` is true (11 stat channels in `Kgg.as`, `Enemy.as`, and `SoulonsManager.as`).

**Mandate:** Never set `spoofSwfUrl` to `kongregate.com`. Leaving the real host URL guarantees `KongregateAPI.onKGG == false`, turning all Kongregate hooks into safe no-ops.

---

## 3. External URLs, Analytics & `ExternalInterface` Audit

### 3.1 Google Analytics (`src.system.GATracking` & `com.google.analytics.*`)

- Initialized in `Main()` with tracking ID **`UA-55066621-1`**, mode **`"AS3"`**, `DEBUG = false`, session cap `MAX_REQUESTS = 500`.
- Dispatches pageviews (`/play`, `/main_menu`, `/shop`, `/skins`, `/soulbook`) and gameplay/click events via `GIFRequest.sendRequest()` -> `Loader.load(URLRequest("http(s)://www.google-analytics.com/__utm.gif?..."))`.
- **Legacy Endpoint Failure Behavior:** Universal Analytics (`UA-*`) was shut down by Google; requests fail with network/CORS/404 errors in modern browsers. `GIFRequest.sendRequest()` wraps `loader.load()` in `try/catch` and attaches `IOErrorEvent.IO_ERROR` (`onIOError`), which silently logs to the inactive debug console (`DEBUG = false`) and removes listeners. **Zero runtime impact on gameplay.**
- **ExternalInterface Usage:** In the untouched archival SWF, the **only** `ExternalInterface` calls reside in `com.google.analytics.external.JavascriptProxy` (`ExternalInterface.available`, `ExternalInterface.call`). Every call checks `isAvailable()` and wraps execution in `try / catch (e:SecurityError) / catch (e:Error)`. Setting Ruffle `allowScriptAccess: false` cleanly disables JS injection on untouched archives. In the deployed patched SWFs (`web/public/game/`), `GATracking` / `JavascriptProxy` (RS2) and MochiBot / Playtomic (RS1) are bytecode-neutralized, so `ExternalInterface` is used exclusively by `ExternalInterface.addCallback("rsTrainer", ...)` with `allowScriptAccess: true`.

### 3.2 Outbound `navigateToURL` Inventory (All 8 Call Sites)

| File & Location | Target URL | Window Target | Behavior / Risk Notes |
| :--- | :--- | :--- | :--- |
| `src/Main.as:213` | `http://www.notdoppler.com/?ref=roguesoul2` | `"_blank"` | Clicking `NotDopplerLogo` splash |
| `logos/NotDopplerButton.as:24` | `http://www.notdoppler.com/?ref=roguesoul2` | `"_blank"` | Sponsor badge; pauses game via `Main.game.deactivate()` if running |
| `src/system/ContextMenuManager.as:35` | `http://www.notdoppler.com/?ref=roguesoul2` | `"_blank"` | Right-click `"More Games"` custom context menu item |
| `logos/SoulGame2014.as:123` | `http://www.facebook.com/pages/SoulGame/266899053408193` | `"_blank"` | Clicking SoulGame splash logo |
| `src/interfaces/Menu.as:258` | `http://www.facebook.com/pages/SoulGame/266899053408193` | `"_blank"` | Unwired Facebook helper |
| `src/interfaces/Menu.as:422` | `http://www.notdoppler.com/roguesoul.php?ref=roguesoul2` | `"_blank"` | `"Rogue Soul 1"` promo button on Title screen |
| `interfaces/ButtonExtLink.as:50` | Social URLs on `ScreenFreeSoulons` (4x) & `ScreenTitleButtons2` (2x) | `"_blank"` | Clicking any of the 4 `ScreenFreeSoulons` buttons awards +500 Soulons after 180 frames (6s) even if user declines the confirmation dialog |
| **`interfaces/ButtonFbShare.as:20`** | **`http://www.facebook.com/share.php?u=` + `http://www.notdoppler.com/roguesoul2.php`** | ***(OMITTED!)*** | **Bug:** `_openPage(url, "_popup")` ignores `linkWindow` and invokes `navigateToURL(new URLRequest(url))` with **no `"_blank"` argument**. In browsers without `openUrlMode: "confirm"`, clicking the Facebook Share icon on Campaign, Challenge, or Survival result screens navigates the **current tab** away from the game! |

---

## 4. Flash API & Emulation Risk Matrix

| Flash API / Feature | Code / SWF Location | Risk | Technical Analysis & Ruffle Behavior |
| :--- | :--- | :---: | :--- |
| **`flash.globalization.CurrencyFormatter`** | `utils/Service.as:16,115` (`new CurrencyFormatter("en-US")`, `fractionalDigits=0`, `format(val, true).slice(1)`) | **High (PATCHED - P1)** | **Runtime-Verified Defect in Ruffle `nightly-2026-12-08`:** Ruffle's `CurrencyFormatter.format(val, true)` omits the leading `"$"` currency symbol, so `value.slice(1, value.length)` clipped the leading digit on every Soulon balance and price (`2000` rendered as `000`, `300` as `00`, `0` as blank). **Mitigation Applied (`P1`):** `web/public/game/rogue-soul-2-game.swf` replaces `utils.Service.formatUsCurrency(pValue:int)` with a pure AS3 US-thousands-comma formatter (`"0"`, `"300"`, `"2,000"`, `"100,000"`) and removes the unused `_cf` static `CurrencyFormatter` initializer. See Section 6 for build hashes and verification. |
| **`SoundMax` Null `SoundChannel` & `volumeMax = 1.5`** | `sounds/SoundMax.as:85-98`, `src/Main.as:123,189` | **Medium (PATCHED - P2)** | (1) `Settings.volumeMax = 1.5` drives `SoundMixer.soundTransform.volume = 1.5`; Web Audio gain nodes above `1.0` can clip loud SFX/music overlaps. (2) **Patched (`P2`):** `SoundMax._checkEnd()` now null-guards `this._channel` before calling `addEventListener(Event.SOUND_COMPLETE, ...)`, preventing `TypeError #1009` when all 32 sound channels saturate. (3) **Patched (`P2`):** `SoundMax._endFade()` now null-guards `this._tween`, removes `TweenEvent.MOTION_CHANGE` and `TweenEvent.MOTION_FINISH` listeners (replacing the dead `Event.ENTER_FRAME` removal), and clears `this._isFading = false`. |
| **`GIFRequest` (`Loader.load` to `__utm.gif`)** | `com/google/analytics/core/GIFRequest.as:236` | **Low** | Fires dead UA requests on menu navigation and run start/win/loss. Handled by `IOErrorEvent` listener; produces benign browser console CORS/network warnings (`logLevel: "warn"` keeps logs clean). |
| **`ButtonFbShare` Missing `"_blank"`** | `interfaces/ButtonFbShare.as:20` | **Medium (PATCHED - P3)** | Previously omitted the window target parameter, causing Share clicks on Result screens to navigate the active tab away from the game when URL confirmation is disabled. **Mitigation Applied (`P3`):** `_openPage()` now explicitly passes `"_blank"` to `navigateToURL(new URLRequest(url), "_blank")`, in addition to Ruffle's `openUrlMode: "confirm"`. |
| **`cacheAsBitmap`, `GlowFilter`/`BlurFilter`, `DefineMorphShape2`** | 7 `cacheAsBitmap` assignments, 13 `.filters` assignments, `138` `DefineMorphShape` + `63` `DefineMorphShape2` (`201` total) | **Low** | Vector-heavy scenes (Town pedestrians, particles, glow-filtered buttons, morph-tweened VFX) stress software renderers. Hardware WebGL/WebGPU acceleration in Ruffle renders at full 30 FPS; `quality: "high"` avoids blurry downsampling while `Menu._clickPlay()` temporarily drops `stage.quality = "low"` during the 20-frame `"toMap"` transition. |
| **Embedded `DefineFont3` (10 Fonts)** | `swf_inventory.json` (IDs `10,17,31,40..45,1418`) | **Low** | All UI/HUD fonts (`Mouse Memoirs`, `Verdana`, `Estrangelo Edessa`, etc.) are embedded as `DefineFont3` outlines with `DefineFontAlignZones`. Zero external font dependency; renders identically across Windows/macOS/Linux. |
| **`ByteArray` AMF3 Deep Clone (`Service.cloneObject`)** | `utils/Service.as:77-83`, `SaveManager.as` | **Low** | Heavy use of `ByteArray.writeObject()`/`readObject()` for associative `Array` snapshots and undo buffers (`*Temp`). Fully supported in Ruffle AVM2 AMF3 implementation. |
| **`SharedObject` Local Persistence** | 11 containers (`SaveManager`, `Settings`, `ButtonGroup`, GA `Buffer`) | **Low** | Persists reliably to `window.localStorage` as Base64 `.sol` payloads. Subject to browser origin/path scoping and private-browsing storage clearing. |

---

## 5. Self-Hosted Ruffle WASM Configuration

The deployed self-hosted web player (`web/index.html`, `web/src/runtime/rufflePlayer.ts`, and `web/public/ruffle/`) bundles Ruffle **`nightly.2026.12.8`** (`ruffle.js`, `ruffle_web_bg.T7LBBFOI.wasm`, `ruffle_web-wasm_mvp_bg.E6VRQMZH.wasm`) with the following runtime configuration:

```javascript
window.RufflePlayer = window.RufflePlayer || {};
window.RufflePlayer.config = {
  publicPath: resolvePublicPath('./ruffle/'), // Subpath-safe absolute URL on HTTP(S); './ruffle/' on file://
  autoplay: 'on',
  unmuteOverlay: 'visible',
  letterbox: 'on',
  quality: 'high',
  frameRate: null,           // Preserves SWF control over stage.frameRate (live 8-60 FPS trainer scaling)
  allowScriptAccess: true,   // Required for patched rsTrainer ExternalInterface bridge (legacy analytics stripped)
  contextMenu: 'rightClickOnly',
  openUrlMode: 'confirm',
  splashScreen: false,
  logLevel: 'warn'
};
```

### Option-by-Option Engineering Rationale

| Option | Configured Value | Engineering Rationale |
| :--- | :--- | :--- |
| `publicPath` | `resolvePublicPath('./ruffle/')` | Resolves `./ruffle/` against `window.location.href` on HTTP(S) so subpath deployments (e.g., GitHub Pages `/rogue-soul-web/`) load self-hosted WASM binaries reliably without CDN requests; stays `./ruffle/` under `file://`. |
| `autoplay` | `'on'` | Boots Frame 1 Preloader immediately without requiring an extra Ruffle click-to-start wrapper (the game already provides its own interactive `PLAY` button on Frame 1). |
| `unmuteOverlay` | `'visible'` | Displays Ruffle's unmute prompt if the browser's autoplay policy suspends Web Audio prior to first user gesture, ensuring `SoundMax` channels initialize audibly. |
| `letterbox` | `'on'` | Preserves exact viewport boundaries in Classic `4:3` (`800 x 600`) and masks off-stage geometry outside the dynamic `NO_SCALE` widescreen bounds. |
| `quality` | `'high'` | Matches the SWF's menu rendering quality (`Settings.bestQuality()` = `"high"`) for crisp `DefineFont3` typography and vector strokes (user-configurable via Hub -> Play). |
| `frameRate` | `null` | Keeps `stage.frameRate` under AS3 authority so the live `rsTrainer` bridge (`setFps`) can scale simulation speed smoothly from `8` to `60` FPS. |
| `allowScriptAccess` | `true` | Enables Ruffle's `ExternalInterface.addCallback("rsTrainer", ...)` bridge for the patched web SWFs. Legacy Google Analytics, MochiBot, and Playtomic trackers are bytecode-neutralized; untouched archival SWFs should keep `allowScriptAccess: false`. |
| `contextMenu` | `'rightClickOnly'` | Retains Ruffle right-click controls while respecting `ContextMenuManager` without interfering with in-game clicks. |
| `openUrlMode` | `'confirm'` | **Defense-in-depth mitigation:** Intercepts all outbound `navigateToURL` calls even beyond AS3 sponsor-stripping patches (`P3`, `S1–S4`, `A3`). |
| `splashScreen` | `false` | Suppresses Ruffle's loading banner so the web host's medieval cold-boot curtain transitions directly into `interfaces.Preloader`. |
| `logLevel` | `'warn'` | Suppresses verbose AVM2 debug noise while surfacing genuine emulation warnings; `RogueSoulRuntime.hasTrainerBridge()` further gates `ExternalInterface` probes until `rsTrainer` registers for zero boot warnings. |

### Subpath & Offline Service Worker Integrity (`rs2-web-v11`)

- `web/public/sw.js` (`rs2-web-v11`) resolves its fallback index URL (`new URL('./index.html', self.registration.scope)`) and asset route patterns relative to the Service Worker registration scope rather than site root `/`, preventing broken cache lookups on subpath hosts (such as `https://<user>.github.io/rogue-soul-web/`).
- `.swf` binaries and navigation requests use **Network-First** (`cache: 'no-cache'`, offline cache fallback) so bytecode rebuilds propagate immediately; immutable `.wasm`, `.mp3`, `.svg`, and all 21 content-hashed Vite `/assets/*-*.(js|css)` entry & lazy JS/CSS chunks (`IMMUTABLE_ASSET_PATTERN`) use **Cache-First**; HTTP `Range` requests pass straight through for `<audio>` seeking. Legacy `rs2-web-v1`..`rs2-web-v10` caches are purged automatically on Service Worker activation and page startup.

---

## 6. Applied Web Compatibility, Widescreen, Trainer & Sponsor Patchsets

To keep both archival binaries (`rogue-soul-2-game.swf` and `roguesoul.swf`) 100% unmodified while delivering verified, ad-free, widescreen-capable web binaries to `web/public/game/`, all ActionScript 3.0 bytecode patches are built reproducibly via [`re/scripts/build_patched_swf.py`](../scripts/build_patched_swf.py) (Rogue Soul 2) and [`re/scripts/build_patched_rs1_swf.py`](../scripts/build_patched_rs1_swf.py) (Rogue Soul 1) using **JPEXS FFDec `26.6.0`**.

### 6.1 Binary Integrity & Reproducibility Summary

| Game | Artifact | Path | File Size | SHA-256 | AS3 Scripts |
| :--- | :--- | :--- | :---: | :--- | :---: |
| **Rogue Soul 2** | **Original Archive (Untouched)** | `rogue-soul-2-game.swf` | `9,452,142` bytes | `a8adc1fc99ea96c2f5a07f3acaf1df307d04813bbf8cdfdcf3dd99cb263f8b15` | `1,322` |
| **Rogue Soul 2** | **Patched Web Binary (Deployed)** | `web/public/game/rogue-soul-2-game.swf` | `9,450,252` bytes | `948311eb0f7996928581f79d57e8f31014fe016ee18ab8e03aef5cee44d55be4` | `1,322` |
| **Rogue Soul 1** | **Original Archive (Untouched)** | `roguesoul.swf` | `5,576,486` bytes | `d374f9faf386c1a40ab2a4432f40b3753f488751462a923a2ce8d8991b34433e` | `792` |
| **Rogue Soul 1** | **Patched Web Binary (Deployed)** | `web/public/game/rogue-soul-1-game.swf` | `5,576,880` bytes | `5e2416a71cf080a077114abde80e762c25528a772c184e8dfb4746909a863d0f` | `792` |

- **Archival Immutability:** Both build scripts verify pre- and post-build SHA-256 digests against the original archival SWFs and refuse in-place overwrites.
- **Zero Compiler Errors:** Both builds execute with FFDec exit code `0`, zero compiler/runtime diagnostics, exact AS3 script count preservation (`1,322` for RS2, `792` for RS1), and automated re-decompilation verification across all patched classes (`47/47` in RS2, `38/38` in RS1).

### 6.2 Core Compatibility & Gameplay Bugfix Patches (RS2 P1..P6 & RS1 Layer A)

| ID | Severity | Class & Target Method | Root Cause | Applied AS3 Fix |
| :---: | :---: | :--- | :--- | :--- |
| **P1** | **Critical** | `utils.Service` (`_cf`, `formatUsCurrency`) | Ruffle `CurrencyFormatter.format(val, true)` omits the leading `"$"`, so `.slice(1)` stripped the first digit of every Soulon balance and price. | Removed `flash.globalization.*` import and `_cf` static initializer; reimplemented `formatUsCurrency(pValue:int)` as a pure AS3 US-thousands-comma formatter handling `0`, positive, and negative integers cleanly. |
| **P2** | **High** | `sounds.SoundMax` (`_checkEnd`, `_endFade`) | (1) `_checkEnd()` called `this._channel.addEventListener(...)` without a null check, throwing `TypeError #1009` when all 32 sound channels saturate. (2) `_endFade()` removed `Event.ENTER_FRAME` instead of the `TweenEvent` listeners registered in `fade()`. | Guarded `if(this._channel)` before attaching `Event.SOUND_COMPLETE` in `_checkEnd()`; guarded `if(this._tween)` in `_endFade()`, removed both `TweenEvent.MOTION_CHANGE` and `TweenEvent.MOTION_FINISH`, nulled `this._tween`, and reset `this._isFading = false`. |
| **P3** | **High** | `interfaces.ButtonFbShare` (`ButtonFbShare`, `_addListeners`, `_openPage`, `_click`) | Invoked `navigateToURL(new URLRequest(url))` with no window target, hijacking the active browser tab when Share was clicked on Result screens; exposed third-party Facebook share promo. | Retained explicit `"_blank"` target on `_openPage()`, hid `ButtonFbShare` (`visible = false; mouseEnabled = false; mouseChildren = false;`), and neutralized `_addListeners` and `_click`. |
| **P4** | **Medium** | `src.interfaces.Menu` (`_checkSurvival`, static init, promo handlers) | Stray debug assignment `SurvivalStats.unlocked = false;` immediately preceded `if(!SurvivalStats.unlocked)`, forcing the Survival Mode unlock popup to replay on every Zone 10 completion; also exposed external `ButtonRogueSoul1` and `ButtonFreeSoulons` promos. | Removed `SurvivalStats.unlocked = false;`; hid `ButtonRogueSoul1` and `ButtonFreeSoulons` (`visible = false; mouseEnabled = false; mouseChildren = false;`) and neutralized `_clickRogueSoul1`, `_clickFreeSoulons`, and `_clickFacebookLink`. |
| **P5** | **Medium** | `src.interfaces.Texts` (`init`) | Off-by-one indices read `TROPHY_SCORE[0..3]` (`0, 3000, 7000, 20000`) and `TROPHY_DISTANCE[0..3]` (`0, 500, 1500, 2500`) instead of tiers `1..4` (`3000..50000`, `500..4000`). | Updated `tooltipbestSurvivalScore0..3` and `tooltipbestSurvivalDistance0..3` to index `TROPHY_SCORE[1..4]` and `TROPHY_DISTANCE[1..4]`. |
| **P6** | **Medium** | `src.characters.enemies.Enemy` (`_chooseDeath`) | Checked `rogue.moveIs("atk1") || rogue.moveIs("atk4")` against nonexistent labels (`Rogue.MOVES` defines `"a1"`..`"a9"`), leaving every enemy's `die1` animation unreachable. | Changed move label checks to `rogue.moveIs("a1") || rogue.moveIs("a4")`, restoring `die1` death animations across all enemy classes. |

### 6.3 Third-Party Ad Removal & Personal Sponsor Plaque Patchset (RS2 & RS1)

All third-party NotDoppler portal promotions, `"MORE GAMES"` banners, HUD watermarks, sponsor splash animations, and external social share/follow promos have been stripped from both patched SWFs while preserving all original **SoulGame Studio** (`"Developed by SOULGAME"`, `SoulGame2014` / `SoulGameV1` splash, title studio logo, and `ScreenCredits`) attribution intact:

| Game | Patch ID | Class | Applied Change |
| :--- | :---: | :--- | :--- |
| **RS2** | **S1** | `logos.NotDopplerButton` | Strips all original child artwork on construction/stage attach. Inside `interfaces::Preloader` (`notDopplerLogoLink`, local bounds `-100..-50` to `+100..+50`), renders a programmatic medieval dark-charcoal/antique-gold beveled sponsor plaque (`DUKE NGUYEN` / `anhducad1111  •  Firmware & Systems`) with corner rivets, subtle hover highlight, and click target `https://anhducad1111.github.io` (`_blank`). Hides and disables all other `NotDopplerButton` subclasses (`notDopplerLink2` HUD/Pause watermarks, `NotdopplerTitle`, `Moregames`, `Moregame2`, and non-preloader `notDopplerLogoLink`). |
| **RS2** | **S2** | `interfaces.ButtonExtLink` | Hides all external social link subclasses (`ButtonFacebook`, `ButtonTwitter`, `ButtonFbBonus`, `ButtonTwBonus`) via `visible = false; mouseEnabled = false; mouseChildren = false;` and disables `_addListeners` / `_click` while preserving static `hasClicked` compatibility for `SaveManager`. |
| **RS2** | **P3** | `interfaces.ButtonFbShare` | Hides Facebook Share buttons on Campaign, Challenge, and Survival result screens and strips the share click handler. |
| **RS2** | **S3** | `ScreenTitleButtons2` | Hides `__id187_` (`ButtonFacebook`), `__id188_` (`ButtonTwitter`), and the orphaned bottom-right barrel (`Sprite` backing for `Moregame2`) while preserving the SoulGame Studio emblem and `ButtonClear`. |
| **RS2** | **P4** | `src.interfaces.Menu` | Hides `ButtonRogueSoul1` (Title) and `ButtonFreeSoulons` (World Map) and neutralizes `_clickRogueSoul1`, `_clickFreeSoulons`, and `_clickFacebookLink`. |
| **RS2** | **S4** | `src.system.ContextMenuManager` | Removes the NotDoppler `"More Games"` right-click item and installs SoulGame Studio developer credit alongside Duke Nguyen portfolio (`https://anhducad1111.github.io`) and GitHub (`https://github.com/anhducad1111`) links. |
| **RS2** | **W29** | `interfaces.Screen` | Adds `notDopplerLogoLink` to `_isSkippedBackgroundChild` so full-bleed Preloader widescreen expansion never stretches the sponsor plaque. |
| **RS2** | **W35** | `src.Main` | Skips the `NotDopplerLogo` splash in `_pressPlay()` / `_playLogoSponsor()`, transitioning directly to `_playLogoSoulGame()`, disables preloader mouse interaction on play, and neutralizes `_visitSponsor()`. |
| **RS1** | **A3** | `logos.NotDopplerButton` | Installs the identical Duke Nguyen dark-charcoal/antique-gold sponsor plaque inside `interfaces::Preloader` (`notDopplerLogoLink`, local bounds `-100..-50` to `+100..+50`) opening `https://anhducad1111.github.io` (`_blank`) while retaining the `if(Game.running) Game.deactivate()` pause guard. Hides all other `NotDopplerButton` instances (`notDopplerLink2` HUD watermark, `Moregames`, `Moregame2`, and non-preloader `notDopplerLogoLink`) plus their higher-depth orphaned sibling wooden picture-frame planks (`ScreenPause`, `ScreenGeneralStats`, `ScreenGameOverButtons`, `ScreenChallenges`, `ScreenChallengeResult`) and Title banner scroll rods (`Moregame2` in `Sprite 909`, matched via `!(sib is DisplayObjectContainer)` and `getBounds(parent)` right-side bounds `left > 100 && right > 220`), using strong `Event.FRAME_CONSTRUCTED`/`Event.ENTER_FRAME` listeners cleaned up on completion or `Event.REMOVED_FROM_STAGE`. |
| **RS1** | **B8d** | `interfaces.Screen` | Skips `notDopplerLogoLink` inside `expandContainerBackgrounds()` so Preloader widescreen layout keeps the sponsor plaque centered and unstretched. |
| **RS1** | **B8e** | `src.users.menu.Menu` | Hides `ButtonFacebook` on `Screens.titleButtons2` and neutralizes `_pressFacebookLink` and `_pressFacebookScore` while keeping `ButtonCredits`, `ButtonTuto`, and `ButtonClear` intact. |
| **RS1** | **D1** | `src.system.ContextMenuManager` | Removes the NotDoppler `"Play More Games"` item and installs SoulGame Studio developer credit alongside Duke Nguyen portfolio (`https://anhducad1111.github.io`) and GitHub (`https://github.com/anhducad1111`) links. |
| **RS1** | **C5** | `src.Main` | Skips `_playLogoNotDoppler()` / `NotDopplerLogo` splash animation on PLAY, proceeding directly to `_playLogoSoulGame()` -> `SoulGameV1` -> `startIntro()` -> Title screen, and neutralizes `clickNotDoppler()`. |

### 6.4 Reproducible Build & Verification Procedure

```powershell
# 1. Build and automatically verify the patched Rogue Soul 2 web SWF
python re/scripts/build_patched_swf.py --ffdec "<path-to-ffdec.jar>"

# 2. Build and automatically verify the patched Rogue Soul 1 web SWF
python re/scripts/build_patched_rs1_swf.py --ffdec "<path-to-ffdec.jar>"

# 3. Verify original archive immutability and deployed SWF digests
Get-FileHash -Algorithm SHA256 rogue-soul-2-game.swf, web/public/game/rogue-soul-2-game.swf, roguesoul.swf, web/public/game/rogue-soul-1-game.swf
```

Automated verification gates enforced by both build scripts on every run:
1. Pre- and post-build SHA-256 validation confirms `rogue-soul-2-game.swf` (`a8adc1fc...`) and `roguesoul.swf` (`d374f9fa...`) remain strictly unmodified (and refuses in-place overwrites).
2. FFDec `-replace` exit code must equal `0` with zero `ERROR`, `SEVERE`, `Exception`, `Cannot compile`, `CompilationException`, or `ParseException` diagnostics in stdout/stderr.
3. `ffdec.jar -dumpAS3` must report exact script counts (`1,322` for RS2, `792` for RS1).
4. `ffdec.jar -selectclass ... -export script` re-exports all patched classes (`47` in RS2, `38` in RS1) and asserts every expected patched expression is present and every forbidden legacy snippet is absent.
5. Staged build output is copied to `web/public/game/` only after all verification gates pass.
