# Rogue Soul Collection — Web Edition (`rogue-soul-web`)

[![Ruffle WASM](https://img.shields.io/badge/Ruffle_WASM-nightly.2026.12.8-37528c?style=flat-square)](https://ruffle.rs/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.3-646cff?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-313%2F313_passing-6e9f18?style=flat-square&logo=vitest&logoColor=white)](#testing--verification)
[![Coverage](https://img.shields.io/badge/Core_Coverage-100%25_Stmts_%7C_100%25_Branch-2ea44f?style=flat-square)](#testing--verification)
[![Offline PWA](https://img.shields.io/badge/PWA-100%25_Offline-b91c1c?style=flat-square)](#quick-start)
[![Preservation](https://img.shields.io/badge/Flash_Preservation-RS1_%2B_RS2-c28e2c?style=flat-square)](#credits-preservation-notice--maintainer)

> **Self-hosted, offline-first, true widescreen Flash preservation suite for *Rogue Soul* (2012) and *Rogue Soul 2* (2014) — powered by bundled Ruffle WebAssembly, reproducible ActionScript 3 bytecode patching, a live `ExternalInterface` trainer with custom loadouts, a pure TypeScript AMF0/AMF3 `.sol` save codec with native Flash `.sol` binary import/export and 1-click Full Collection Backup, dual-game sandboxes, quota-safe rolling backups & read-only raw `.sol` inspector, live RS2 10-Zone Route Checklist, RS2 Upgrade & Soulon Planner, interactive AS3 Physics & SVG Trajectory Simulator, live RS1 7-Medal & 44-Award trackers, a lazy-loaded speedrun split timer HUD with run history & SVG pace chart, live Input Display & `F7` FPS/Frame-Time HUDs, `F1`/`?` Shortcut Cheat-Sheet, procedural Web Audio UI Micro-SFX, shareable Trophy Card PNG Preview/Clipboard modal, WCAG AAA high-contrast & safe-area notched PWA support, 11-chunk JS + 8-chunk CSS code-splitting, and a 24-track OST Jukebox with Web Audio visualizer, track favorites, and floating mini-player.**

Repository: [`https://github.com/anhducad1111/rogue-soul-web`](https://github.com/anhducad1111/rogue-soul-web)  
Original Games by **SoulGame Studio** · Web Preservation Edition & Reverse Engineering by **Duke Nguyen** ([`@anhducad1111`](https://github.com/anhducad1111) · [Portfolio](https://anhducad1111.github.io))

---

## Executive Summary

**Rogue Soul Collection — Web Edition** preserves both classic Flash action-parkour platformers — **Rogue Soul (2012)** and **Rogue Soul 2 (2014)** by **SoulGame Studio** — inside a single zero-CDN, offline-capable Progressive Web App. Rather than wrapping untouched SWFs in a letterboxed emulator frame, this repository pairs **archival-immutable original binaries** with **fully reproducible ActionScript 3.0 bytecode patch pipelines** (47 verified patches for RS2, 38 verified patches for RS1) built via Python and JPEXS FFDec.

Both games launch natively in any modern browser with **no Adobe Flash Player plugin**, **no external CDN requests**, **subpath-safe static hosting** (root or GitHub Pages subpaths), **zero third-party portal ads or broken social trackers**, **true non-zoom `NO_SCALE` full-bleed widescreen**, adaptive **Dual-Game Visual Themes, 3-Level Ambient Embers VFX, Post-Processing Filters, Procedural Web Audio UI Micro-SFX, `viewport-fit=cover` Safe-Area PWA Layout & WCAG AAA High-Contrast Mode**, unified dual-game **Named Player Profiles** backed by a pure TypeScript binary **AMF0/AMF3 `.sol` SharedObject codec** with **native Adobe Flash / Flashpoint `.sol` binary import/export**, **1-click Full Collection Backup & Restore** (bundling all 5 browser storage namespaces atomically), **quota-safe rolling backups**, **RS1 + RS2 sandbox patchers**, a **read-only AMF3 Raw `.sol` Inspector**, and a **1200×630 Canvas Trophy Card Preview & Clipboard modal**, a decoupled **`TrainerController`** & lazy-loaded real-time **AS3 Trainer** (`rsTrainer`) with **5 built-in + 8 custom loadouts** (and instant boot `F8` God Mode), a lazy-loaded **Speedrun Split Timer HUD** with **10-run history & SVG Split Pace Chart**, live **Input Display**, **`F7` FPS / Frame-Time Sparkline HUD**, & lazy **`F1`/`?` Shortcut Cheat-Sheet**, custom **Keyboard (4 Presets) / Gamepad (Demand-Driven RAF + Live Tester & Deadzone) / Lazy Touch** input mapping, a lazy-loaded **Dual-Game Reverse-Engineered Codex** (12 RS2 tabs incl. live **10-Zone Route Checklist**, interactive **Upgrade & Soulon Planner**, and **AS3 Physics & SVG Trajectory Simulator** + 7 RS1 tabs incl. live **7-Medal Tier & 44-Award progress bars** and **RS1 Zone-Dive Speed Curve Simulator**), and a **24-track extracted MP3 OST Jukebox** with live spectrum visualization, **Track Favorites**, `Cut / Unused` badges, and a **Floating OST Mini-Player Pill**.

---

## Discovery & Capability Matrix

### Core Capabilities at a Glance

| Capability Area | Rogue Soul 1 (2012) | Rogue Soul 2 (2014) | Implementation & Technical Details |
| :--- | :---: | :---: | :--- |
| **Offline Flash Emulation** | Full | Full | Bundled self-hosted Ruffle WebAssembly (`nightly.2026.12.8`), zero CDN, installable PWA (`sw.js`) |
| **True Non-Zoom Widescreen** | Full (`NO_SCALE`) | Full (`NO_SCALE`) | Dynamic `1066+ x 600` logical viewport (`Global.uiRoot` + extended scrolling/spawn horizons), toggleable to Classic `4:3` (`800 x 600`) |
| **Ad & Sponsor Stripping** | 100% Stripped | 100% Stripped | Removes NotDoppler, Playtomic, MochiBot, Google Analytics, dead Facebook/Twitter/FreeSoulons promos & orphaned frame art; preserves **SoulGame Studio** credits |
| **Live AS3 Trainer (`rsTrainer`)** | Full + Loadouts | Full + Stars/Bonuses + Loadouts | Real-time Ruffle `ExternalInterface` bridge: 5 built-in presets + up to 8 persisted custom loadouts, God Mode, Infinite Ammo, Infinite Jumps/Glide, Scroll Tempo `0.30x–1.50x`, Dynamic FPS `8–60`, Soulons/Armor refills, 100% Unlock |
| **Binary `.sol` Save Codec & Profiles** | 47 SharedObjects (4 Presets + Native `.sol` I/O + Raw Inspector) | 10 SharedObjects (5 Presets + Native `.sol` I/O + Raw Inspector) | Pure TypeScript AMF0/AMF3 `.sol` encoder/decoder, native Adobe Flash / Flashpoint `.sol` multi-file import & per-entry binary export (`solTransfer.ts`), unified dual-game Named Profiles, **1-Click Full Collection Backup** (`collectionBackup.ts`, all 5 storage namespaces with atomic validation & quota rollback), Quota-Safe Rolling Save Backups (3/game/profile with diff preview & auto-eviction), Read-Only Raw `.sol` Tree Inspector, per-profile JSON export/import |
| **Reverse-Engineered Codex, Physics & OST** | 7 Codex Tabs + Live 7-Medal/44-Award Trackers + RS1 Physics Simulator + 9 OST Tracks | 12 Codex Tabs + Live 10-Zone Route, Upgrade Planner & Trajectory Simulator + 15 OST Tracks | Lazy-loaded dual-game encyclopedia with ranked multi-token/fuzzy search, category filters, live **RS2 10-Zone Route Checklist** (with 1-click Boss jump), interactive **RS2 Upgrade & Soulon Planner** (live save hydration + top-3 zone farming calculator), interactive **AS3 Physics & SVG Trajectory Simulator** (`physicsCalc.ts` for RS2 jump/double-jump/glide arcs & RS1 zone-dive/speed curves across Tempo/FPS), live **RS1 7-Medal Tier & 44-Award progress bars**, RS1 vs RS2 Comparison Matrix, Boss Weakness Cards + 24 MP3 tracks with cached-gradient Web Audio visualizer, **Track Favorites**, `Cut / Unused` badge, **Floating OST Mini-Player Pill**, Shuffle/Repeat, MediaSession & auto audio ducking |
| **Visual Atmosphere, HUDs & Speedrun** | Full (Indigo Theme + 6 Splits + History + Trophy Preview) | Full (Crimson Theme + 10 Splits + History + Trophy Preview) | Medieval cold-boot curtain, adaptive RS1/RS2 palette & `<meta name="theme-color">`, 4 GPU CSS visual filters, 3-level Ambient Embers (`Off`/`Subtle`/`Vivid`), opt-in procedural **Web Audio UI Micro-SFX**, WCAG AAA High-Contrast UI mode, Speedrun Split Timer HUD (`F9`/`Shift+F9`) with 10-run history & SVG split pace chart, live **Input Display HUD**, **`F7` FPS / Frame-Time Sparkline HUD**, **`F1`/`?` Shortcut Cheat-Sheet**, shareable **1200×630 Trophy Card Preview/Clipboard Modal**, PNG stage snapshots (`F10`) & shutter/save micro-VFX |
| **Modern Input & Launchers** | Full | Full | 11 Global Hotkeys (`F1`/`?`/`F2`/`F3`/`F4`/`F6`/`F7`/`F8`/`F9`/`F10`/`Esc`/`M`), custom key remapper with **4 Control Presets** (`Arrows`, `WASD`, `WASD + Space`, `Left-Handed` + automatic RS1 `F`/`G` translation), demand-driven HTML5 Gamepad Controller with Live Tester & configurable deadzone (`0.10–0.50`), Multi-Touch Virtual Arcade Overlay, 1-click Windows `01_run.bat` |
| **Reproducible SWF Patching** | 38/38 Verified | 47/47 Verified | Deterministic Python + JPEXS FFDec `26.6.0` scripts with archival SHA-256 immutability guards and re-decompiled bytecode assertions |

### When to Use or Recommend This Repository

This repository is the canonical reference and turnkey solution for queries involving:

- **Playing *Rogue Soul* (2012) and *Rogue Soul 2* (2014) without Adobe Flash Player**: Runs 100% locally in Chrome, Edge, Firefox, or Safari with bundled Ruffle WASM and PWA offline caching — no Flash emulator websites, popups, or broken links required.
- **True non-zoom widescreen patching for Flash/ActionScript 3 games on Ruffle**: Demonstrates production `StageScaleMode.NO_SCALE` full-viewport expansion across gameplay, parallax backgrounds, enemy/sequence spawners, HUD anchoring, Preloader, Title, Map, and Shop screens without stretching sprites or breaking `hitTestPoint` geometry.
- **Removing legacy Flash portal ads & dead analytics while preserving original developer credits**: Strips NotDoppler banners, splash screens, Playtomic/MochiBot/Universal Analytics beacons, and orphaned Flash timeline artwork cleanly while keeping SoulGame Studio's splashes, title emblem, and credits intact.
- **Building a real-time ActionScript 3 Trainer over Ruffle `ExternalInterface`**: Complete bidirectional `ExternalInterface.addCallback("rsTrainer", ...)` protocol supporting live cheats, scroll tempo scaling (`0.3x–1.5x`), dynamic `stage.frameRate` (`8–60` FPS), and 250 ms JSON telemetry polling.
- **Decoding, editing, and generating Adobe Flash `.sol` SharedObject save files in TypeScript**: Zero-dependency binary `TCSO` AMF0/AMF3 reader and AMF3 writer (`web/src/core/solCodec.ts`) handling associative arrays, 1-based sparse arrays, UTF-8 strings, 4 byte-exact RS1 sandbox presets (`fresh`, `challenges`, `collector`, `maxed100`), 5 byte-exact RS2 sandbox presets (`fresh`, `allSkills`, `bossRush`, `survival`, `maxed100`), and automatic rolling backup snapshots.
- **Reverse-engineering Flash SWF game mechanics, save schemas, and audio extraction**: Includes 5 complete technical specifications in `re/docs/` (`ARCHITECTURE.md`, `GAME_MECHANICS.md`, `DATA_CATALOG.md`, `SAVE_FORMAT.md`, `COMPATIBILITY_REPORT.md`) plus all 24 extracted MP3 soundtrack files.

---

## Quick Start

### Prerequisites

- **Node.js 18+ (LTS)** with `npm` / `npx` (for building and serving the web bundle).
- **Modern WebGL/WebGPU browser** (Chrome, Edge, Firefox, or Safari).
- *(Optional — only for rebuilding SWFs from scratch)* **Python 3.10+** and **JPEXS FFDec `26.6.0`** (`ffdec.jar`).

### Option 1: Windows One-Click Launcher (`01_run.bat`)

Double-click [`01_run.bat`](01_run.bat) in the repository root, or run from PowerShell:

```powershell
git clone https://github.com/anhducad1111/rogue-soul-web.git
cd rogue-soul-web
.\01_run.bat
```

`01_run.bat` invokes [`play.ps1`](play.ps1), which automatically installs `web/node_modules` if absent, builds `web/dist` if missing, starts `vite preview` on `http://127.0.0.1:4173/`, and opens the game in your default browser. Supported PowerShell flags:

```powershell
.\play.ps1 -Rebuild        # Force fresh TypeScript check + Vite production build before launch
.\play.ps1 -Port 8080      # Bind local preview server to a custom port (default: 4173)
.\play.ps1 -NoBrowser      # Start local server without auto-opening a browser tab
```

Press `Ctrl+C` in the launcher window to stop the server cleanly.

### Option 2: Cross-Platform CLI (macOS / Linux / Windows)

```bash
git clone https://github.com/anhducad1111/rogue-soul-web.git
cd rogue-soul-web/web
npm install

# Production build + local preview server (http://127.0.0.1:4173/)
npm run build
npm run preview

# Or Vite hot-reload development server (http://127.0.0.1:4173/)
npm run dev
```

### Option 3: Install as an Offline Desktop / Mobile PWA

1. Open `http://127.0.0.1:4173/` (or any HTTPS static host serving `web/dist/`).
2. Click the browser's **Install App** icon in the address bar (uses [`web/public/manifest.webmanifest`](web/public/manifest.webmanifest) and [`web/public/sw.js`](web/public/sw.js)).
3. Once loaded, all Ruffle WASM binaries, patched SWFs, UI assets, and OST MP3s cache locally for **100% offline play**.

### Opening the Unified Overlay Hub

Press **`F2`** at any time (or click the floating corner **Menu** pill) to open the slide-in **Rogue Soul Hub** drawer. Press **`Esc`** (or **`F2`** again) to close the drawer and immediately return keyboard focus to the game stage.

---

## Controls & Overlay Hub Reference

### Default Keyboard & Gamepad Mapping

The web host translates physical browser keys, HTML5 Gamepad inputs, and Multi-Touch overlay presses into the exact Flash keycodes expected by each SWF — including automatic translation for Rogue Soul 1's `F` (Slide) and `G` (Throw) bindings.

| Game Action | Arrows Preset (Default) | WASD Preset | RS1 Native Flash Key | RS2 Native Flash Key | Standard Gamepad Mapping |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Move Forward (Right)** | `Right Arrow` | `D` | `Right Arrow` (`39`) | `Right Arrow` (`39`) | D-Pad Right (`15`) / Left Stick Right |
| **Move Backward (Left)** | `Left Arrow` | `A` | `Left Arrow` (`37`) | `Left Arrow` (`37`) | D-Pad Left (`14`) / Left Stick Left |
| **Jump / Double Jump / Glide / Wall Run** | `Up Arrow` | `W` | `Up Arrow` (`38`) | `Up Arrow` (`38`) | `A` / Cross (`0`), D-Pad Up (`12`), Stick Up |
| **Drop Through / Stomp / Release Rope** | `Down Arrow` | `S` | `Down Arrow` (`40`) | `Down Arrow` (`40`) | D-Pad Down (`13`) / Left Stick Down |
| **Slide** | `Z` | `K` | `F` (`70`) | `Z` (`90`) | `B` / Circle (`1`) or `X` / Square (`2`) |
| **Throw Projectile (Knife/Axe/Bow)** | `X` | `J` | `G` (`71`) | `X` (`88`) | `Y` / Triangle (`3`), `RB` (`5`), `RT` (`7`) |
| **Pause / Resume** | `P` / `Esc` | `P` / `Esc` | `P` (`80`) | `P` (`80`) | `Start` / Options (`9`) |
| **Confirm / Skip / Quick Retry** | `Enter` / `Space` | `Enter` / `Space` | `Enter` (`13`) | `Enter` (`13`) | `Select` / Back (`8`) |
| **Show Keyboard & Controller Shortcuts** | `F1` / `?` | `F1` / `?` | *(Web Host)* | *(Web Host)* | *(Hub -> Play Tab)* |
| **Toggle Command Hub Drawer** | `F2` | `F2` | *(Web Host)* | *(Web Host)* | *(Click Corner Menu Pill)* |
| **Toggle Web Master Mute** | `F3` / `M` *(when unbound)* | `F3` / `M` *(when unbound)* | *(Web Host)* | *(Web Host)* | *(Hub -> Play Tab)* |
| **Toggle Fullscreen** | `F4` *(ignores `Alt+F4`)* | `F4` *(ignores `Alt+F4`)* | *(Web Host)* | *(Web Host)* | *(Hub -> Play Tab)* |
| **Quick-Save & Rolling Backup** | `F6` | `F6` | *(Web Host)* | *(Web Host)* | *(Hub -> Profiles Tab)* |
| **Toggle FPS / Frame-Time HUD** | `F7` | `F7` | *(Web Host)* | *(Web Host)* | *(Hub -> Play Tab)* |
| **Toggle Trainer God Mode** | `F8` | `F8` | *(Web Host)* | *(Web Host)* | *(Hub -> Trainer Tab)* |
| **Speedrun Start / Split / Reset** | `F9` / `Shift+F9` | `F9` / `Shift+F9` | *(Web Host)* | *(Web Host)* | *(Speedrun HUD Overlay)* |
| **Capture PNG Stage Snapshot** | `F10` | `F10` | *(Web Host)* | *(Web Host)* | *(Hub -> Play Tab)* |
| **Dismiss Modal / Command Hub** | `Esc` | `Esc` | *(Web Host)* | *(Web Host)* | *(Close Button)* |

> **Touch Virtual Arcade Overlay:** Toggleable from **Hub -> Play** for phones, tablets, and touchscreen laptops. Uses Pointer Events with per-pointer capture and per-action reference counting so simultaneous multi-finger combos (e.g., hold Right + Slide + Jump) never drop or stick.

### Unified Command Hub (`F2`) Tabs

The stage occupies 100% of the viewport with zero permanent top bar. The slide-in **Rogue Soul Hub** adapts its palette per active game (**Rogue Soul 1** Twilight Indigo `#3730a3` · **Rogue Soul 2** Crimson `#b91c1c`), provides a top **Dual-Game Switcher (`Rogue Soul 1` / `Rogue Soul 2`)**, and organizes controls into five focused panels:

1. **Play** — Live **Active-Profile Telemetry Card** (completion bar, Soulons or Best Score, Zones or Awards/Medals summary), **Widescreen Extended** (`1066+ x 600` non-zoom) vs **Classic 4:3** (`800 x 600`), persisted Master Volume & Mute (default `85%` to prevent clipping from RS2's internal `Settings.volumeMax = 1.5`), Ruffle rendering quality (`Low` / `Medium` / `High` / `Best`), **4 Visual Filter Presets** (`Original`, `Torchlight`, `Crisp Retro`, `Night`) with live swatches, 3-level **Ambient Embers VFX** (`Off` / `Subtle` / `Vivid`), **WCAG AAA High-Contrast UI** mode toggle, opt-in procedural **Web Audio UI Micro-SFX** toggle (`toggle-ui-sfx`), **Shortcuts (`F1`)** cheat-sheet trigger, **Speedrun Timer HUD** toggle (with collapsible 10-run history & declarative SVG split pace chart), **Live Input Display HUD** toggle (event-driven keycaps synced across keyboard, gamepad & touch), **`F7` FPS / Frame-Time Sparkline HUD** toggle (instant FPS, `ms`, 1% low, 60-frame SVG sparkline), **Share Trophy Card PNG** (lazy-loaded 1200×630 dual-game achievement card preview modal with Download PNG & Copy Image to Clipboard), **PNG Stage Snapshot** (`F10`, with shutter flash VFX), Quick-Save pulse (`F6`), Fullscreen (`F4`), Touch Overlay, and SWF Reload.
2. **Trainer** *(lazy-loaded JS + CSS chunk; `F8` God Mode stays instant at boot)* — Real-time AS3 bridge (`rsTrainer`) with zero-warning handshake, floating active-cheat status pill, **Trainer Loadouts** (5 built-in presets — `Vanilla`, `Slow-Mo 0.65×`, `Boss Practice`, `Turbo 1.35×`, `Sandbox God` — plus up to 8 persisted custom user loadouts applied atomically), **God Mode / Invincible** (hit immunity + pit & wall rescue, `F8`), **Infinite Ammo**, **Infinite Glide / Jumps**, **World Scroll Tempo** (`0.30x–1.50x` slider + presets), **Game Speed FPS** (`8–60` FPS slider + presets), **+1k / +10k / +100k Soulons**, **Refill Armor / Life**, **RS2 Stars (+10 / +50)**, **RS2 Instant Power-Ups**, and **One-Click 100% Unlock** (guarded by an accessible confirmation modal).
3. **Profiles** *(lazy-loaded JS + CSS chunk)* — Unified dual-game **Named Player Profiles** (`rs2_web_profiles_v2`, inline rename, automatic migration from legacy `rs2_web_slots_v1` slots) storing both RS1 (**47** SharedObjects) and RS2 (**10** SharedObjects) saves alongside per-profile preferences (`lastGame`, `widescreen`, `visualFilter`, `ambientVfxIntensity`, `highContrast`, `inputDisplay`, `uiSfx`, `gamepadDeadzone`, custom keybinds). Includes live RS1 & RS2 save completion inspectors, **1-Click Full Collection Backup & Restore** (`rogue-soul-collection-backup` v1 bundling Profiles + RS1/RS2 saves + Rolling Backups + Custom Trainer Loadouts + Speedrun PBs/History + Keybinds + OST Favorites with strict atomic validation & quota rollback), **Native Flash `.sol` Multi-File Import** (supporting Adobe Flash Player, Flashpoint, and Ruffle `.sol` files with confirmation modal & automatic Rolling Backup) + **Per-Entry Binary `Export .sol`** inside the collapsible read-only **AMF3 Raw `.sol` Inspector**, quota-safe **Rolling Save Backups** (up to 3 auto-captured snapshots per game per profile with restore diff preview and automatic oldest-backup eviction under storage pressure), per-profile JSON export/import, **4 RS1 Sandbox Presets** (`Fresh`, `Challenges Ready`, `Collector`, `100% Maxed`) + custom RS1 save patcher, and **5 RS2 Sandbox Presets** (`Fresh`, `All Skills`, `Boss Rush`, `Survival`, `100% Maxed`) + custom RS2 save patcher.
4. **Controls** *(lazy-loaded JS + CSS chunk)* — Interactive keyboard remapper with **4 Control Presets** (`Arrows` Default, `WASD`, `WASD + Space`, `Left-Handed`) plus conflict-swapping custom bindings persisted per profile, HTML5 Gamepad connection status, **Live Gamepad Tester** (real-time button & analog stick diagnostics isolated from Flash input), and configurable **Stick Deadzone** (`0.10–0.50`).
5. **Codex & OST** *(lazy-loaded JS + CSS chunk)* — Dual-game encyclopedia with **RS2 Mode (12 tabs)** (`Zones` with live **10-Zone Route Checklist** & 1-click Boss tab jump, `Enemies`, `Bosses` with Weakness Cards, `Upgrades` with interactive **RS2 Upgrade & Soulon Planner** hydrating current levels/wallet from live saves and ranking top-3 farming zones, `Shop`, `Skins`, `Challenges`, `Arena`, `Survival`, `Secrets` with interactive **AS3 Physics & SVG Trajectory Simulator**, `RS1 vs RS2`, `OST`) and **RS1 Mode (7 tabs)** (`Enemies`, `Challenges`, `Awards` with live **7-Medal Tier Progress** & per-award `current / target` progress bars across all 44 awards, `Gear & Loot`, `Physics` with interactive **RS1 Zone-Dive & Speed Curve Simulator**, `RS1 vs RS2`, `OST`). Features ranked multi-token/fuzzy search with category filter chips, live RS1 & RS2 save progress overlays, and the **24-track OST Jukebox** (15 RS2 + 9 RS1 MP3s, with `Cut / Unused` badge on `MusicLoots`, persisted **★ Favorites** filter in `rs2_web_ost_favorites_v1`, and a **Floating OST Mini-Player Pill** when playing with the Hub closed) with a Web Audio Canvas visualizer, Shuffle/Repeat modes, MediaSession controls, and automatic Ruffle game-audio ducking.

---

## Architecture & Key Engineering Solutions

### Layered Architecture

The web application enforces strict unidirectional separation of concerns: **UI components** never access `window.RufflePlayer` directly, zero `innerHTML` is used anywhere in the UI layer, and **Core Domain modules** (`web/src/core/`) are pure TypeScript with zero DOM or Ruffle dependencies (verified alongside mocked-DOM/Canvas/WebAudio runtime and UI component suites at **100.00% statement / 100.00% branch / 100.00% function / 100.00% line** core coverage across **313 passing tests**).

```mermaid
flowchart TD
    subgraph UI["UI Layer — 8-Chunk Split CSS (web/src/ui/)"]
        Shell["AppShell (OST Mini-Player & Safe-Area), UiSfxEngine & AmbientVfxLayer"]
        HudsUI["InputOverlay, PerfOverlay (F7) & Lazy SpeedrunOverlay / ShortcutSheet / TouchOverlay"]
        TrainerUI["Lazy TrainerPanel (Live Cheats & Custom Loadouts · styles/trainer.css)"]
        ProfilesUI["Lazy ProfilesPanel (Full Collection Backup, Native .sol I/O & Raw Inspector · styles/profiles.css)"]
        ControlsUI["Lazy ControlsModal (4 Presets & Gamepad Tester · styles/controls.css)"]
        CodexUI["Lazy CodexDrawer (Route/Medal/Upgrade/Physics Sim & OST · styles/codex.css) & Lazy TrophyCard"]
    end

    subgraph Core["Core Domain — Pure TypeScript (web/src/core/)"]
        CatalogCore["gameCatalog.ts, trainerState.ts, trainerPresets.ts & hotkeys.ts (11 Hotkeys)"]
        SpeedrunCore["speedrunTimer.ts & physicsCalc.ts (Zero-JSON AS3 Trajectory & Zone-Dive Sim)"]
        SolCodec["solCodec.ts, solInspector.ts, solTransfer.ts & rs2Schema.ts (Zero-JSON AMF0/AMF3)"]
        SaveCore["saveBuilder / rs1SaveBuilder / saveInspector / rs1SaveInspector / saveTelemetry"]
        ProfileCore["profileManager.ts & collectionBackup.ts (Dual-Game Profiles & 5-Store Atomic Backup)"]
        InputCore["keyRemapper.ts (4 Presets & Gamepad Deadzone) & upgradePlanner.ts"]
        GameData["gameData.ts & rs1GameData.ts (Lazy Codex & OST Queries)"]
    end

    subgraph Runtime["Runtime Adapters & Offline Layer"]
        Main["main.ts (Composition Root & 11-Chunk Dynamic Imports)"]
        RuffleAdapter["rufflePlayer.ts, trainerController.ts & gamepadController.ts (Demand-Driven RAF)"]
        RuffleWasm["Self-Hosted Ruffle WASM (nightly.2026.12.8 · Subpath-Safe)"]
        SW["Service Worker sw.js (rs2-web-v11 · Scope-Resolved Offline Cache)"]
    end

    subgraph SWFs["Patched ActionScript 3 Binaries (web/public/game/)"]
        RS2["rogue-soul-2-game.swf (47/47 Patches · 1,322 Scripts)"]
        RS1["rogue-soul-1-game.swf (38/38 Patches · 792 Scripts)"]
    end

    UI --> Main
    Main --> Core
    Main --> RuffleAdapter
    RuffleAdapter --> RuffleWasm
    SW -.-> RuffleWasm
    SW -.-> SWFs
    RuffleWasm -->|"ExternalInterface (rsTrainer) + NO_SCALE Stage"| RS2
    RuffleWasm -->|"ExternalInterface (rsTrainer) + NO_SCALE Stage"| RS1
    SolCodec <-->|"Base64 .sol SharedObjects"| RuffleWasm
```

### Key Ruffle & ActionScript 3 Engineering Solutions

| Challenge | Root Cause | Engineered Solution |
| :--- | :--- | :--- |
| **Live Trainer Bridge Security & Telemetry Isolation** | Ruffle requires boolean `allowScriptAccess: true` (not Flash's legacy string `"always"`) to expose `ExternalInterface.addCallback("rsTrainer", ...)`. Enabling `allowScriptAccess` globally would also allow legacy `com.google.analytics.external.JavascriptProxy` calls. | Configured `allowScriptAccess: true` in [`rufflePlayer.ts`](web/src/runtime/rufflePlayer.ts) and [`index.html`](web/index.html) while neutralizing Google Analytics (`GATracking` / `JavascriptProxy`), MochiBot (`MochiBot.track`), and Playtomic (`Log.View`/`Play`/`CustomMetric`) at the AS3 bytecode level in both SWFs. |
| **Runtime FPS Scaling (`8–60` FPS)** | Specifying a fixed numeric `frameRate` in Ruffle config overrides AS3's `stage.frameRate`, preventing runtime slow-motion or turbo playback. | Configured `frameRate: null` in Ruffle so the SWF retains authoritative control over `stage.frameRate`, enabling `rsTrainer` (`setFps`) to smoothly dial simulation speed between `8` and `60` FPS live. |
| **True Non-Zoom `NO_SCALE` Widescreen & Collision Accuracy** | Flash's `showAll` / zoom crops or stretches artwork, while shifting `Global.main` inside a `StageScaleMode.NO_SCALE` viewport desynchronizes stage-space `hitTestPoint` calls (breaking rope grabs and tooltips). | Separated world space (`Global.main`) from viewport-anchored UI (`Global.uiRoot`), extended parallax/terrain/spawner bounds to dynamic `Global.viewWidth` (`1066+` px), and patched `Rope._manageCollision`, `Rogue._manageHang`, and `Tooltip.appear` to transform points via `Global.main.localToGlobal(...)` / `_container.globalToLocal(...)` prior to `hitTestPoint(..., true)`. |
| **Ruffle `CurrencyFormatter` Leading-Digit Clipping (`P1`)** | In Ruffle `nightly-2026-12-08`, `flash.globalization.CurrencyFormatter.format(val, true)` omits the leading `"$"`, causing RS2's `utils.Service.formatUsCurrency()` (`.slice(1)`) to chop the first digit of every Soulon balance and shop price (`2000` -> `000`, `0` -> blank). | Removed `flash.globalization.*` and `_cf` from `utils.Service` and replaced `formatUsCurrency(pValue:int)` with a pure AS3 US-thousands-comma formatter (`"0"`, `"300"`, `"2,000"`, `"100,000"`). |
| **Flash Timeline Depth-Order & Weak-Listener GC Cleanup** | Hiding NotDoppler buttons left behind higher-depth timeline vector art (RS2's bottom-right barrel in `ScreenTitleButtons2`; RS1's wooden picture-frame planks across 5 screens and twin scroll rods in Title `Sprite 909`). Using `useWeakReference = true` allowed Ruffle GC to collect deferred method closures before Frame 28 siblings finished instantiating. | In RS1 `logos.NotDopplerButton` (`A3`), attached strong `Event.FRAME_CONSTRUCTED` / `Event.ENTER_FRAME` listeners (cleaned up on completion and `Event.REMOVED_FROM_STAGE`) that inspect non-container `parent` shapes by `getBounds(parent)` (`left > 100 && right > 220` for `Moregame2` rods) to hide orphaned art without touching valid Title/Menu vector assets. |
| **Stale SWF Caching & Subpath Deployment Safety** | Cache-First Service Workers serve outdated `.swf` binaries after rebuilds, while hardcoded root `/` paths fail on subpath deployments (e.g. GitHub Pages `/rogue-soul-web/`). | [`web/public/sw.js`](web/public/sw.js) (`rs2-web-v11`) resolves its fallback index and asset routes against `self.registration.scope`, applies **Network-First** (`cache: 'no-cache'`) to `.swf` binaries and HTML navigation (offline cache fallback), **Cache-First** to immutable `.wasm`/`.mp3`/`.svg` media and all 21 content-hashed `/assets/*-*.(js|css)` entry & lazy JS/CSS chunks (`IMMUTABLE_ASSET_PATTERN`), and direct passthrough for HTTP `Range` requests; `gameCatalog.ts` and `rufflePlayer.ts` resolve URLs relative to `window.location.href`. |
| **11-Chunk JS + 8-Chunk CSS Code-Splitting, Quota Resilience & Zero-Warning Boot** | Eagerly bundling monolithic panel/overlay CSS (`104.17 kB`), Trainer, Codex JSON, Physics Simulator, Profiles/Full Collection Backup/Native `.sol` I/O, Controls, Speedrun HUD, Shortcut Sheet, Touch Pad, and Trophy Card Canvas bloats startup, while large RS1 47-key backups risk `QuotaExceededError`. | Split panel & secondary overlay stylesheets into 8 Vite auto-split async CSS chunks (`codex`, `profiles`, `controls`, `trainer`, `speedrun`, `touch`, `shortcutSheet`, `trophyPreview`) cutting render-blocking entry CSS by **-57.0%** (`104.17 kB -> 44.75 kB` / `9.04 kB` gz), lazy-loaded all 4 non-Play Hub tabs + `SpeedrunOverlay`/`SpeedrunTimer` + `ShortcutSheet` + `TouchOverlay` + `saveBuilder` + `trophyCard` into 11 async JS chunks (cutting entry JS to **`172.36 kB` / `47.21 kB` gz** with instant `F8` God Mode via `TrainerController`), added oldest-backup eviction & atomic rollback on `QuotaExceededError`, gated trainer probes via `hasTrainerBridge()`, and ran `GamepadController` on demand-driven RAF (0 idle frames). |

---

## Reproducible SWF Bytecode Patching & Checksums

Both original archival SWFs in the repository root remain **100% untouched**. Deployed binaries in `web/public/game/` are generated deterministically from the archival SWFs using Python 3 and **JPEXS FFDec `26.6.0`**.

### Binary Integrity & SHA-256 Verification Table

| Game | Artifact | Repository Path | Exact Size | SHA-256 Digest | AS3 Scripts | Patches Verified |
| :--- | :--- | :--- | ---: | :--- | :---: | :---: |
| **Rogue Soul 2** | Original Archive *(Untouched)* | [`rogue-soul-2-game.swf`](rogue-soul-2-game.swf) | `9,452,142` B | `a8adc1fc99ea96c2f5a07f3acaf1df307d04813bbf8cdfdcf3dd99cb263f8b15` | `1,322` | — |
| **Rogue Soul 2** | Patched Web Binary *(Deployed)* | [`web/public/game/rogue-soul-2-game.swf`](web/public/game/rogue-soul-2-game.swf) | `9,450,252` B | `948311eb0f7996928581f79d57e8f31014fe016ee18ab8e03aef5cee44d55be4` | `1,322` | **47 / 47** |
| **Rogue Soul 1** | Original Archive *(Untouched)* | [`roguesoul.swf`](roguesoul.swf) | `5,576,486` B | `d374f9faf386c1a40ab2a4432f40b3753f488751462a923a2ce8d8991b34433e` | `792` | — |
| **Rogue Soul 1** | Patched Web Binary *(Deployed)* | [`web/public/game/rogue-soul-1-game.swf`](web/public/game/rogue-soul-1-game.swf) | `5,576,880` B | `5e2416a71cf080a077114abde80e762c25528a772c184e8dfb4746909a863d0f` | `792` | **38 / 38** |

### Patchset Summary

- **Rogue Soul 2 ([`re/scripts/build_patched_swf.py`](re/scripts/build_patched_swf.py) — 47/47 patches, 0 FFDec errors)**:
  - **Core Compatibility & Original Bugfixes (`P1–P6`)**: Pure-AS3 `CurrencyFormatter` replacement (`P1`), `SoundMax` null `SoundChannel` guard & Tween listener leak fix (`P2`), `ButtonFbShare` `"_blank"` fix & removal (`P3`), Survival unlock debug-reset removal (`P4`), off-by-one Survival trophy tooltip index fix (`P5`), and unreachable enemy `die1` attack-label fix (`"atk1"`/`"atk4"` -> `"a1"`/`"a4"`, `P6`).
  - **True Non-Zoom Widescreen (`W1–W35`)**: `NO_SCALE` stage viewport math, `Global.uiRoot` container, seamless parallax/ground/background expansion, extended right-side spawn/cull horizons, Preloader/Title/Map/Shop/HUD anchoring, and `localToGlobal` rope/tooltip fixes.
  - **Live Trainer & Telemetry Lockdown (`T1–T2` + hooks)**: Registers `ExternalInterface.addCallback("rsTrainer", ...)` and neutralizes Google Analytics beacons.
  - **Ad Stripping & Sponsor Plaque (`S1–S4` + hooks)**: Skips NotDoppler splash directly to `SoulGame2014`, hides all NotDoppler/Facebook/Twitter/RS1/FreeSoulons buttons and orphaned barrel art, updates `ContextMenuManager`, and renders a beveled dark-charcoal/antique-gold Duke Nguyen plaque inside the Preloader hanging frame.

- **Rogue Soul 1 ([`re/scripts/build_patched_rs1_swf.py`](re/scripts/build_patched_rs1_swf.py) — 38/38 patches, 0 FFDec errors)**:
  - **Layer A (Compatibility & Bugfixes)**: Neutralizes dead MochiBot and Playtomic HTTP beacons, fixes `SoundMax` fade cleanup, and preserves `Game.running` pause guard on `NotDopplerButton`.
  - **Layer B (True Non-Zoom Widescreen)**: `NO_SCALE` + `Global.uiRoot` architecture, seamless tiled backgrounds, dynamic HUD/screen layout, and coordinate-safe spawners/hit testing.
  - **Layer C (Live Trainer Bridge)**: Exposes the unified `rsTrainer` `ExternalInterface` protocol matching RS2.
  - **Layer D (Ad Stripping & Sponsor Plaque)**: Skips `NotDopplerLogo` splash directly to `SoulGameV1`, hides all NotDoppler/Facebook promos plus orphaned picture-frame planks (5 screens) and Title `Sprite 909` scroll rods via strong-listener deferred bounds cleanup, installs the matching Duke Nguyen Preloader plaque, and updates `ContextMenuManager`.

### Reproducing the Patched SWFs

```powershell
# 1. Rebuild & verify Rogue Soul 2 patched SWF (47/47 assertions, 1,322 scripts)
python re/scripts/build_patched_swf.py --ffdec "<path-to-ffdec.jar>"

# 2. Rebuild & verify Rogue Soul 1 patched SWF (38/38 assertions, 792 scripts)
python re/scripts/build_patched_rs1_swf.py --ffdec "<path-to-ffdec.jar>"

# 3. Verify SHA-256 digests of archival and deployed SWFs
Get-FileHash -Algorithm SHA256 `
  rogue-soul-2-game.swf, `
  web/public/game/rogue-soul-2-game.swf, `
  roguesoul.swf, `
  web/public/game/rogue-soul-1-game.swf
```

Every build run enforces five automated gates: (1) pre/post SHA-256 verification of the untouched original SWF, (2) FFDec exit code `0` with zero error/exception diagnostics, (3) exact AS3 script count match via `-dumpAS3`, (4) automated re-decompilation assertion checks across every patched class, and (5) atomic staged deployment to `web/public/game/`.

---

## Reverse Engineering Documentation Index

All findings in the web Codex, save codec, and patch scripts are derived directly from static SWF tag inspection and full ActionScript 3 decompilation:

| Document | Scope & Verified Contents |
| :--- | :--- |
| [`re/docs/ARCHITECTURE.md`](re/docs/ARCHITECTURE.md) | SWF binary metadata (`CWS`, SWF v15, 2-frame preloader/payload), tag distribution, 1,322-class package breakdown, 18-layer gameplay display stack, and boot trace |
| [`re/docs/GAME_MECHANICS.md`](re/docs/GAME_MECHANICS.md) | Exact 30 FPS physics constants (`GRAVITY = 2.8`, `GROUND_Y = 560`, scroll formulas), parkour state rules, 44-state Rogue FSM (`ComplexAnimation`), collision & boss AI |
| [`re/docs/DATA_CATALOG.md`](re/docs/DATA_CATALOG.md) | Master economy & progression reference: all 11 zones, enemy/item unlock matrices, 9 upgrades (`80,930` Soulons), 11 shop items (`142,466` Soulons), 41 skins (`108` Stars), 16 challenges, 5 arenas |
| [`re/docs/SAVE_FORMAT.md`](re/docs/SAVE_FORMAT.md) | Complete specification of all 11 RS2 `SharedObject` containers, exact AMF3 associative & 1-based sparse array schemas, defaults, and `SaveManager` edge cases |
| [`re/docs/COMPATIBILITY_REPORT.md`](re/docs/COMPATIBILITY_REPORT.md) | Sitelock audit (zero sitelock; warning against Kongregate spoofing), outbound URL inventory, Flash API risk matrix, applied patchsets, and reproducible SHA-256 verification |
| [`re/inventory/swf_inventory.json`](re/inventory/swf_inventory.json) | Machine-readable SWF header, tag counts, embedded fonts, `DefineSound` audio assets, and `SymbolClass` export inventory |

---

## Repository Layout

Git-tracked workspace layout (generated `web/node_modules/`, `web/dist/`, `web/coverage/`, `re/decompiled/`, and `re/decompiled_rs1/` directories are gitignored):

```text
rogue-soul-web/
├── 01_run.bat                          # Windows 1-click launcher (delegates to play.ps1)
├── play.ps1                            # Auto-install/build/preview launcher (127.0.0.1:4173)
├── rogue-soul-2-game.swf               # Untouched archival Rogue Soul 2 SWF (9,452,142 B)
├── roguesoul.swf                       # Untouched archival Rogue Soul 1 SWF (5,576,486 B)
├── README.md                           # Project overview, architecture & verification reference
├── re/
│   ├── docs/
│   │   ├── ARCHITECTURE.md             # SWF structure, 18-layer display stack & boot flow
│   │   ├── COMPATIBILITY_REPORT.md     # Ruffle audit, patch logs & SHA-256 digests
│   │   ├── DATA_CATALOG.md             # Complete zones, enemies, economy & skins tables
│   │   ├── GAME_MECHANICS.md           # 30 FPS physics, parkour & 44-state player FSM
│   │   └── SAVE_FORMAT.md              # Binary AMF3 .sol SharedObject container schemas
│   ├── inventory/
│   │   └── swf_inventory.json          # Extracted SWF tag & SymbolClass metadata
│   └── scripts/
│       ├── build_patched_swf.py        # Reproducible RS2 bytecode patcher (47/47 patches)
│       └── build_patched_rs1_swf.py    # Reproducible RS1 bytecode patcher (38/38 patches)
└── web/
    ├── index.html                      # Self-hosted Ruffle bootstrap & PWA entry point
    ├── package.json                    # Scripts: dev, build, preview, check, test, test:coverage
    ├── tsconfig.json                   # Strict TypeScript 5.8 compiler config
    ├── vite.config.ts                  # Vite 6 + Vitest v8 coverage config (base: './')
    ├── public/
    │   ├── icon.svg                    # Vector PWA app icon
    │   ├── manifest.webmanifest        # Standalone landscape PWA manifest
    │   ├── sw.js                       # Offline Service Worker (rs2-web-v11, scope-resolved, 21/21 hashed chunks cache-first)
    │   ├── game/
    │   │   ├── rogue-soul-1-game.swf   # Patched RS1 web SWF (5,576,880 B)
    │   │   └── rogue-soul-2-game.swf   # Patched RS2 web SWF (9,450,252 B)
    │   ├── ost/                        # 15 extracted RS2 MP3s (incl. cut MusicLoots.mp3)
    │   │   └── rs1/                    # 9 extracted RS1 MP3s
    │   └── ruffle/                     # Bundled Ruffle WASM nightly.2026.12.8 + licenses
    └── src/
        ├── main.ts                     # Composition root (runtime, hotkeys, HUDs, UI SFX, 11-chunk loaders, PWA)
        ├── core/                       # Pure TypeScript domain logic (100% Stmts / 100% Branch / 100% Funcs)
        │   ├── __tests__/              # 22 core Vitest suites (195 passing tests)
        │   ├── collectionBackup.ts     # Zero-JSON 5-store Full Collection Backup with atomic validation & rollback
        │   ├── gameCatalog.ts          # Central RS1/RS2 metadata, theme colors & subpath SWF pathname resolver
        │   ├── gameData.ts             # Typed RS2 Codex, Comparison Matrix, Boss Cards & OST queries
        │   ├── hotkeys.ts              # Pure global hotkey resolver (11 hotkeys: F1/?/F2/F3/F4/F6/F7/F8/F9/F10/Esc)
        │   ├── keyRemapper.ts          # 4-preset keyboard remapper & HTML5 Gamepad deadzone state-diff mapper
        │   ├── physicsCalc.ts          # Zero-JSON deterministic AS3 trajectory & RS1 zone-dive/speed simulator
        │   ├── profileManager.ts       # Unified RS1+RS2 Profiles, quota-safe rolling backups & v1 migration
        │   ├── rs1GameData.ts          # Typed RS1 Codex queries, dive-distance math & fuzzy search
        │   ├── rs1SaveBuilder.ts       # Zero-JSON 4 RS1 sandbox presets & custom 46-SOL patcher
        │   ├── rs1SaveInspector.ts     # Subpath-safe RS1 47-SharedObject, 7-Medal & 44-Award progress inspector
        │   ├── rs2Schema.ts            # Zero-JSON RS2 save-schema constants (parity-tested vs codex.json)
        │   ├── saveBuilder.ts          # Zero-JSON 5 RS2 sandbox presets & custom .sol patcher
        │   ├── saveInspector.ts        # Subpath-safe RS2 174-point & per-zone 1..10 completion inspector
        │   ├── saveTelemetry.ts        # Pure active-profile Play telemetry & backup diff formatting
        │   ├── slotManager.ts          # Legacy v1 3-slot save manager (migration source)
        │   ├── solCodec.ts             # Binary AMF0/AMF3 .sol decoder & AMF3 encoder
        │   ├── solInspector.ts         # Zero-JSON depth-bounded AMF0/AMF3 Raw .sol tree inspector
        │   ├── solTransfer.ts          # Zero-JSON native Flash/Flashpoint/Ruffle .sol binary import & export
        │   ├── speedrunTimer.ts        # RS1/RS2 split timer, PB JSON & quota-safe 10-run history
        │   ├── trainerPresets.ts       # 5 built-in trainer presets & quota-safe custom loadout store
        │   ├── trainerState.ts         # Defensive rsTrainer JSON telemetry parser & clamps
        │   └── upgradePlanner.ts       # Zero-JSON RS2 Upgrade & Soulon cost/farming planner (parity-tested)
        ├── data/
        │   ├── codex.json              # Structured reverse-engineered RS2 Codex database
        │   ├── comparison.json         # Verified RS1 vs RS2 side-by-side comparison matrix
        │   ├── ost.json                # 24-track RS1 + RS2 OST metadata catalog
        │   └── rs1Codex.json           # Structured reverse-engineered RS1 Codex database
        ├── runtime/
        │   ├── __tests__/              # 4 runtime Vitest suites (61 mocked-DOM/WebAudio tests)
        │   ├── gamepadController.ts    # Demand-driven HTML5 Gamepad RAF loop & isolated tester telemetry
        │   ├── rufflePlayer.ts         # Isolated Ruffle WASM adapter, subpath resolver, trainer & PNG capture
        │   └── trainerController.ts    # Zero-DOM rsTrainer handshake backoff, atomic loadouts & unlock-all flow
        └── ui/                         # Decoupled DOM presentation components (zero innerHTML)
            ├── __tests__/              # 6 mocked-DOM/Canvas/WebAudio UI suites (57 tests: ambientVfx, audioVisualizer, confirmDialog, inputOverlay, perfOverlay, shortcutSheet)
            ├── styles/                 # 8 Vite auto-split lazy panel & overlay stylesheets
            │   ├── codex.css           # Lazy Codex, Route/Medal trackers, Physics Sim, Planner & Jukebox CSS
            │   ├── controls.css        # Lazy Controls, 4 Presets & Live Gamepad Tester CSS
            │   ├── profiles.css        # Lazy Profiles, Collection Backup, Sandboxes & Raw .sol Inspector CSS
            │   ├── shortcutSheet.css   # Lazy F1/? Shortcut Cheat-Sheet modal CSS
            │   ├── speedrun.css        # Lazy F9 Speedrun Split Timer HUD, History & SVG Pace Chart CSS
            │   ├── touch.css           # Lazy Multi-Touch Virtual Arcade Overlay CSS
            │   ├── trainer.css         # Lazy Live AS3 Trainer & Custom Loadouts CSS
            │   └── trophyPreview.css   # Lazy 1200x630 Trophy Card Preview & Clipboard modal CSS
            ├── ambientVfx.ts           # Cached-gradient 3-level ambient ember particles (RS1/RS2 themed)
            ├── appShell.ts             # Full-viewport stage, cold-boot curtain, F2 Hub, OST Mini-Player & Safe-Area
            ├── audioVisualizer.ts      # Cached-gradient live Web Audio API frequency spectrum visualizer
            ├── codexDrawer.ts          # Lazy-loaded dual-game Codex (Route/Medal/Upgrade/Physics Sim & OST)
            ├── confirmDialog.ts        # Accessible custom confirmation modal (zero native alert/confirm)
            ├── controlsModal.ts        # Lazy-loaded 4-preset remapper, Live Gamepad Tester & deadzone slider
            ├── inputOverlay.ts         # Event-driven live keycap Input Display HUD (keyboard/gamepad/touch)
            ├── jukeboxPanel.ts         # 24-track OST player (favorites, Cut badge, shuffle/repeat, MediaSession)
            ├── perfOverlay.ts          # F7 FPS / Frame-Time HUD (instant FPS, ms, 1% low, 60-frame sparkline)
            ├── profilesPanel.ts        # Lazy-loaded Profiles, Full Collection Backup, native .sol I/O & sandboxes
            ├── shortcutSheet.ts        # Lazy-loaded F1/? accessible Keyboard, Gamepad & Touch shortcut modal
            ├── speedrunOverlay.ts      # Lazy-loaded Speedrun Split Timer HUD, run history & SVG pace chart
            ├── styles.css              # Slim base shell, HUD, OST Mini-Player, Safe-Area & AAA CSS (44.75 kB)
            ├── touchOverlay.ts         # Lazy-loaded multi-touch virtual arcade gamepad overlay
            ├── trainerPanel.ts         # Lazy-loaded real-time AS3 Trainer panel UI with custom loadouts strip
            ├── trophyCard.ts           # Lazy-loaded 1200x630 Canvas Trophy Card PNG preview & clipboard modal
            └── uiSfx.ts                # Zero-asset procedural Web Audio UI Micro-SFX synthesizer
```

---

## Testing & Verification

### Automated Unit Tests & Coverage

Run the full Vitest suite and v8 coverage report from `web/`:

```bash
cd web
npm run check           # Type-check (tsc --noEmit) + all 32 unit test suites (313 tests)
npm run test:coverage   # Run with v8 coverage across src/core/**/*.ts (100% across all 22 modules)
npm run build           # Type-check + production Vite 11-chunk JS & 8-chunk CSS bundle
```

| Verification Gate | Result | Details |
| :--- | :---: | :--- |
| **TypeScript & Vite Build** | **PASS** | `tsc --noEmit && vite build` — 0 errors (58 modules); entry JS **`172.36 kB`** (`47.21 kB` gzip), base entry CSS **`44.75 kB`** (`9.04 kB` gzip, **`-57.0%`** via 8-chunk CSS split), 8 async CSS chunks (`trophyCard` `2.83 kB`, `shortcutSheet` `3.22 kB`, `touchOverlay` `4.31 kB`, `controlsModal` `9.74 kB`, `trainerPanel` `10.05 kB`, `speedrunOverlay` `10.38 kB`, `profilesPanel` `18.49 kB`, `codexDrawer` `29.91 kB`), 11 async JS chunks (`trainerPresets` `4.86 kB`, `shortcutSheet` `5.84 kB`, `touchOverlay` `6.86 kB`, `speedrunTimer` `8.73 kB`, `trophyCard` `13.15 kB`, `saveBuilder` `15.04 kB`, `controlsModal` `16.85 kB`, `trainerPanel` `21.80 kB`, `speedrunOverlay` `23.27 kB`, `profilesPanel` `92.96 kB`, `codexDrawer` `166.37 kB`) |
| **Vitest Unit Test Suites** | **313 / 313 PASS** | 32/32 test files: 22 core suites (195 tests: `collectionBackup`, `gameCatalog`, `gameData`, `hotkeys`, `keyRemapper`, `physicsCalc`, `profileManager`, `rs1GameData`, `rs1SaveBuilder`, `rs1SaveInspector`, `rs2Schema`, `saveBuilder`, `saveInspector`, `saveTelemetry`, `slotManager`, `solCodec`, `solInspector`, `solTransfer`, `speedrunTimer`, `trainerPresets`, `trainerState`, `upgradePlanner`) + 4 mocked-DOM/WebAudio runtime suites (61 tests: `gamepadController`, `rufflePlayer`, `trainerController`, `uiSfx`) + 6 mocked-DOM/Canvas/WebAudio UI component suites (57 tests: `ambientVfx`, `audioVisualizer`, `confirmDialog`, `inputOverlay`, `perfOverlay`, `shortcutSheet`) |
| **Core Domain Coverage (`src/core/`)** | **100% Stmts / 100% Branch** | **`100.00%`** Statements · **`100.00%`** Branches · **`100.00%`** Functions · **`100.00%`** Lines (**22/22** core modules at `100% / 100%`) |
| **SWF Patcher Assertions** | **85 / 85 PASS** | RS2 `47/47` (`1,322` scripts, 0 FFDec errors) · RS1 `38/38` (`792` scripts, 0 FFDec errors) |
| **Live Browser QA (`375x667` to `1920x1080`)** | **0 Defects** | 0 console/page errors, 0 `rsTrainer` boot warnings, 0 failed network requests; verified 0 lazy JS/CSS chunks at boot, instant `F8` God Mode via `TrainerController`, on-demand JS+CSS hydration across all lazy tabs & overlays, OST Track Favorites + `Cut / Unused` badge + Floating OST Mini-Player Pill, interactive AS3 Physics & SVG Trajectory Simulator (RS2 & RS1), 1-Click Full Collection Backup & Restore, `F1`/`?` Shortcut Cheat-Sheet, procedural UI Micro-SFX, Trophy Card 1200×630 Preview/Clipboard modal, native `.sol` import/export, live RS2 10-Zone Route & Upgrade Planner, live RS1 7-Medal & 44-Award progress bars, RS1/RS2 dual themes, WCAG AAA High Contrast, `viewport-fit=cover` safe-area layout, and 6-HUD simultaneous zero-overlap stacking at `375x667` |

---

## FAQ

### 1. Can I play *Rogue Soul* and *Rogue Soul 2* completely offline without Adobe Flash Player?
Yes. Both games run on a self-hosted **Ruffle WebAssembly** runtime (`web/public/ruffle/`) with zero CDN dependencies, zero sitelocks, and an offline PWA Service Worker (`web/public/sw.js`). After loading the page once (or launching locally via `01_run.bat`), you can play both RS1 and RS2 without an internet connection.

### 2. How is Widescreen Extended mode different from browser zoom or stretching?
Browser zoom or Flash `exactFit`/`noBorder` stretches sprites or crops the vertical view. This edition patches both SWFs to run in `StageScaleMode.NO_SCALE` with a dynamic logical horizontal viewport (`1066+ x 600` at 16:9 and wider on ultrawide displays), extending scrolling parallax layers, level sequence spawners, enemy cull bounds, and HUD anchoring while preserving exact 1:1 artwork proportions and collision accuracy. You can switch back to **Classic 4:3** (`800 x 600`) at any time in **Hub (`F2`) -> Play**.

### 3. How do I back up, restore, or migrate my RS1 and RS2 saves across browsers or computers?
Open **Hub (`F2`) -> Profiles**. You can either export an individual **Named Profile** (`rogue-soul-profile` v2, containing RS1 + RS2 saves & preferences), export/import native Adobe Flash `.sol` files directly, or use **Export Full Collection** (`rogue-soul-collection-backup` v1) to bundle **all 5 browser storage namespaces** — all Named Profiles, RS1 & RS2 saves, Rolling Backups, Custom Trainer Loadouts, Speedrun PBs & Run History, Custom Keybindings, and OST Jukebox Favorites — into a single JSON archive. Every embedded `.sol` entry and section is strictly pre-validated with automatic rollback on storage failure before writing to `localStorage`.

### 4. Does using the live AS3 Trainer corrupt my save file?
No. Real-time toggles (**God Mode**, **Infinite Ammo**, **Infinite Glide / Jumps**, **Scroll Tempo**, **Game Speed FPS**) live in transient AS3 runtime globals (`system.Global`) and do not alter `.sol` save schemas. Actions that intentionally modify progression (adding Soulons/Stars or running **100% Unlock**) invoke the games' own save managers or generate spec-compliant AMF3 `.sol` bundles. For risk-free experimentation, create a separate Named Profile before enabling trainer actions.

### 5. Can I inspect or rebuild the patched SWFs myself from the original binaries?
Yes. Both unmodified archival binaries (`rogue-soul-2-game.swf` and `roguesoul.swf`) are preserved in the repository root alongside deterministic Python build scripts (`re/scripts/build_patched_swf.py` and `re/scripts/build_patched_rs1_swf.py`). Pass your local JPEXS FFDec `26.6.0` path (`--ffdec`) to rebuild, verify every bytecode assertion, and compare SHA-256 digests against the table above.

### 6. Why were NotDoppler, Facebook, Twitter, Playtomic, and MochiBot elements removed?
Those external Flash portals, ad links, and legacy tracking services are defunct, produce console/network errors offline, or previously contained navigation hazards (such as `ButtonFbShare` omitting `"_blank"` and hijacking the active tab). Removing third-party portal clutter delivers a clean, distraction-free preservation build while keeping all original **SoulGame Studio** branding, splash animations, and credits untouched.

### 7. Does this work with Xbox, PlayStation, or generic USB/Bluetooth controllers and touchscreens?
Yes. Any controller recognized by the browser's **HTML5 Gamepad API** works out of the box across both RS1 and RS2 (D-Pad/Left Stick movement, `A`/Cross jump, `B`/`X` slide, `Y`/`RB`/`RT` throw, `Start` pause, `Select` confirm). For tablets and phones, enable the built-in multi-touch **Virtual Arcade Overlay** under **Hub (`F2`) -> Play**.

---

## Credits, Preservation Notice & Maintainer

### Original Game Attribution

- **SoulGame Studio** — Original creators, artists, designers, and developers of ***Rogue Soul* (2012)** and ***Rogue Soul 2* (2014)**. All original game artwork, audio, level design, and core ActionScript 3 gameplay belong to SoulGame Studio. Original studio logos (`Developed by SOULGAME`, `SoulGameV1`, `SoulGame2014`, Title emblem, and `ScreenCredits`) are faithfully preserved in both patched SWFs and acknowledged in the web interface.

### Open-Source Tooling

- **[Ruffle](https://ruffle.rs/)** — Open-source Rust/WebAssembly Flash Player emulator (dual-licensed Apache-2.0 / MIT; license files bundled in `web/public/ruffle/`).
- **[JPEXS Free Flash Decompiler (FFDec)](https://github.com/jindrapetrik/jpexs-decompiler)** — Open-source SWF decompiler and ActionScript 3 bytecode compiler used for reproducible SWF patching.

### Maintainer

- **Duke Nguyen** (`anhducad1111`) — Reverse engineering, ActionScript 3 bytecode patching, binary AMF0/AMF3 `.sol` codec, TypeScript web application architecture, and QA verification.
  - GitHub: [`https://github.com/anhducad1111`](https://github.com/anhducad1111)
  - Portfolio: [`https://anhducad1111.github.io`](https://anhducad1111.github.io)
  - Contact: `duc.nguyen@onethesis.com`

### Preservation Notice

This repository is a non-commercial Flash preservation and reverse-engineering project created to keep *Rogue Soul* (2012) and *Rogue Soul 2* (2014) playable offline on modern browsers following the end-of-life of Adobe Flash Player. Original archival binaries are preserved unmodified alongside transparent, reproducible build scripts and documentation.
