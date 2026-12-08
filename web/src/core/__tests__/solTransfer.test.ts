/**
 * Unit tests for native Adobe Flash / Flashpoint / Ruffle `.sol` binary import & export.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it, vi } from 'vitest';
import { buildRs1PresetSaveBundle } from '../rs1SaveBuilder';
import { inspectRs1Saves } from '../rs1SaveInspector';
import { buildPresetSaveBundle } from '../saveBuilder';
import { inspectRuffleSaves } from '../saveInspector';
import {
  base64ToBytes,
  encodeSol,
  importRuffleSaveBundle,
  type SaveBackupBundle,
  type SolValue,
} from '../solCodec';
import {
  detectSolGameAndKey,
  extractSolFileFromBase64,
  extractSolFilesFromBundle,
  logicalKeyToSolFileName,
  mergeSolFilesIntoBundle,
} from '../solTransfer';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

function makeSolBytes(name: string, data: Record<string, SolValue>): Uint8Array {
  return encodeSol({ name, amfVersion: 3, data });
}

describe('solTransfer detection & filename helpers', () => {
  it('generates safe flat .sol filenames and round-trips all RS2 (10) and RS1 (47) SharedObjects', () => {
    expect(logicalKeyToSolFileName('#sgrg2/ressource')).toBe('sgrg2__ressource.sol');
    expect(logicalKeyToSolFileName('#interface/buttonGroupscostumes')).toBe(
      'interface__buttonGroupscostumes.sol',
    );
    expect(logicalKeyToSolFileName('#rogueSoulBetaStats')).toBe('rogueSoulBetaStats.sol');
    expect(logicalKeyToSolFileName('#')).toBe('save.sol');

    const rs2Bundle = buildPresetSaveBundle('maxed100');
    const rs2Files = extractSolFilesFromBundle(rs2Bundle);
    expect(rs2Files.length).toBe(Object.keys(rs2Bundle.entries).length);
    for (const file of rs2Files) {
      const detected = detectSolGameAndKey(file.bytes, file.fileName);
      expect(detected.game).toBe('rs2');
      expect(detected.logicalKey).toBe(file.logicalKey);
      expect(detected.suggestedFileName).toBe(file.fileName);
      expect(detected.amfVersion).toBe(3);
      expect(detected.byteLength).toBe(file.bytes.byteLength);
    }

    const rs1Bundle = buildRs1PresetSaveBundle('maxed100');
    const rs1Files = extractSolFilesFromBundle(rs1Bundle);
    expect(rs1Files.length).toBe(Object.keys(rs1Bundle.entries).length);
    for (const file of rs1Files) {
      const detected = detectSolGameAndKey(file.bytes, file.fileName);
      expect(detected.game).toBe('rs1');
      expect(detected.logicalKey).toBe(file.logicalKey);
      expect(detected.suggestedFileName).toBe(file.fileName);
    }
  });

  it('detects native Adobe Flash Player leaf names, subpaths, and disambiguates RS1 vs RS2 gameSettings.sol', () => {
    // Native Flash Player writes leaf name "ressource" without "sgrg2/"
    const flashRessource = makeSolBytes('ressource', { soulons: 12_345 });
    expect(detectSolGameAndKey(flashRessource, 'ressource.sol')).toMatchObject({
      game: 'rs2',
      logicalKey: '#sgrg2/ressource',
      suggestedFileName: 'sgrg2__ressource.sol',
    });

    // Subpath folder drop from Flashpoint / Flash Player directory
    const flashSkins = makeSolBytes('skins', { costume: 'gold' });
    expect(
      detectSolGameAndKey(flashSkins, 'C:\\Flash\\#SharedObjects\\sgrg2\\skins.sol'),
    ).toMatchObject({
      game: 'rs2',
      logicalKey: '#sgrg2/skins',
    });

    // ButtonGroup leaf name
    const flashGroup = makeSolBytes('buttonGroupsweapons', { buttonIndex: 4 });
    expect(detectSolGameAndKey(flashGroup)).toMatchObject({
      game: 'rs2',
      logicalKey: '#interface/buttonGroupsweapons',
    });

    // Ambiguous "gameSettings.sol" disambiguated via:
    // 1) Explicit path ("settings/gameSettings.sol")
    const rs2SettingsByPath = makeSolBytes('gameSettings', { quality: 'high', muted: false });
    expect(
      detectSolGameAndKey(rs2SettingsByPath, 'settings/gameSettings.sol'),
    ).toMatchObject({
      game: 'rs2',
      logicalKey: '#settings/gameSettings',
    });

    // 2) RS2-only fields (sounds/music/currLanguage) when no preferredGame is supplied
    const rs2SettingsByData = makeSolBytes('gameSettings', {
      quality: 'high',
      sounds: true,
      music: false,
    });
    expect(detectSolGameAndKey(rs2SettingsByData)).toMatchObject({
      game: 'rs2',
      logicalKey: '#settings/gameSettings',
    });

    // 3) RS1-only fields (currentLanguage, no sounds/music) -> RS1
    const rs1SettingsByData = makeSolBytes('gameSettings', {
      quality: 'high',
      currentLanguage: 'en',
      muted: false,
    });
    expect(detectSolGameAndKey(rs1SettingsByData)).toMatchObject({
      game: 'rs1',
      logicalKey: '#gameSettings',
    });

    // 4) Explicit preferredGame overrides ambiguous leaf
    expect(detectSolGameAndKey(rs2SettingsByPath, 'gameSettings.sol', 'rs2').logicalKey).toBe(
      '#settings/gameSettings',
    );
    expect(detectSolGameAndKey(rs2SettingsByData, 'gameSettings.sol', 'rs1').logicalKey).toBe(
      '#gameSettings',
    );

    // Fallback to fileName when doc.name is empty or unrecognized (including nested RS2 paths & empty normalized)
    const unnamedAward = makeSolBytes('', { done: true, current: 1 });
    expect(detectSolGameAndKey(unnamedAward, 'awardDove.sol')).toMatchObject({
      game: 'rs1',
      logicalKey: '#awardDove',
    });
    expect(
      detectSolGameAndKey(unnamedAward, 'C:\\Flash\\#SharedObjects\\sgrg2\\zone.sol'),
    ).toMatchObject({
      game: 'rs2',
      logicalKey: '#sgrg2/zone',
    });
    expect(detectSolGameAndKey(makeSolBytes('#.sol', { done: true }), 'awardCrow.sol')).toMatchObject({
      game: 'rs1',
      logicalKey: '#awardCrow',
    });
  });

  it('rejects corrupt binaries, unrecognized SharedObjects, and disallowed extract keys', () => {
    expect(() => detectSolGameAndKey(new Uint8Array([0x01, 0x02, 0x03]))).toThrow();
    const foreignSol = makeSolBytes('analytics', { utma: '123' });
    expect(() => detectSolGameAndKey(foreignSol, 'analytics.sol')).toThrow(
      /Unrecognized Rogue Soul SharedObject/,
    );
    const unnamedForeign = makeSolBytes('', { foo: 1 });
    expect(() => detectSolGameAndKey(unnamedForeign)).toThrow(/unnamed\.sol/);
    expect(() => detectSolGameAndKey(unnamedForeign, 'other.sol')).toThrow(/other\.sol/);

    const validRs2 = buildPresetSaveBundle('fresh');
    expect(() =>
      extractSolFileFromBase64('#rogueSoulBetaStats', validRs2.entries['#sgrg2/ressource'], 'rs2'),
    ).toThrow(/Invalid Rogue Soul 2 SharedObject key/);
    expect(() =>
      extractSolFileFromBase64('#sgrg2/ressource', validRs2.entries['#sgrg2/ressource'], 'rs1'),
    ).toThrow(/Invalid Rogue Soul 1 SharedObject key/);
  });
});

describe('mergeSolFilesIntoBundle', () => {
  it('merges partial native .sol updates into an existing RS2 bundle while skipping foreign or corrupt files', () => {
    const existing = buildPresetSaveBundle('allSkills');
    const customRessource = makeSolBytes('ressource', { soulons: 77_777, starsTotal: 42 });
    const foreignRs1 = makeSolBytes('rogueSoulBetaStats', { equipedSkin: 2 });
    const corruptBytes = new Uint8Array([0xff, 0x00, 0x11]);

    const result = mergeSolFilesIntoBundle(
      existing,
      [
        { fileName: 'ressource.sol', bytes: customRessource },
        { fileName: 'rogueSoulBetaStats.sol', bytes: foreignRs1 },
        { fileName: 'broken.sol', bytes: corruptBytes },
      ],
      'rs2',
      '127.0.0.1/game/rogue-soul-2-game.swf/',
    );

    expect(result.game).toBe('rs2');
    expect(result.importedKeys).toEqual(['#sgrg2/ressource']);
    expect(result.skippedFiles).toHaveLength(2);
    expect(result.skippedFiles[0].reason).toContain('Rogue Soul 1');
    expect(result.skippedFiles[1].fileName).toBe('broken.sol');

    // Verify merged bundle preserves other existing RS2 entries and updates soulons
    const storage = new MemoryStorage();
    importRuffleSaveBundle(storage, result.bundle, '127.0.0.1/game/rogue-soul-2-game.swf/', 'rs2');
    const summary = inspectRuffleSaves(storage);
    expect(summary.soulons).toBe(77_777);
    expect(summary.starsAvailable).toBe(42);
    expect(summary.skillsUnlocked).toContain('doubleJump'); // preserved from existing allSkills
  });

  it('merges RS1 native .sol drops into a fresh/null bundle cleanly and throws atomically when nothing is valid', () => {
    const rs1Preset = buildRs1PresetSaveBundle('maxed100');
    const statsBytes = base64ToBytes(rs1Preset.entries['#rogueSoulBetaStats']);
    const doveBytes = base64ToBytes(rs1Preset.entries['#awardDove']);

    const merged = mergeSolFilesIntoBundle(
      null,
      [
        { bytes: statsBytes }, // Omitted fileName exercises fallback display label
        { fileName: 'awardDove.sol', bytes: doveBytes },
      ],
      'rs1',
      '127.0.0.1/game/rogue-soul-1-game.swf/',
    );

    expect(merged.game).toBe('rs1');
    expect(merged.importedKeys).toEqual(['#awardDove', '#rogueSoulBetaStats']);
    expect(merged.skippedFiles).toEqual([]);
    expect(merged.bundle.sourcePrefix).toBe('127.0.0.1/game/rogue-soul-1-game.swf/');

    const storage = new MemoryStorage();
    importRuffleSaveBundle(storage, merged.bundle, '127.0.0.1/game/rogue-soul-1-game.swf/', 'rs1');
    const summary = inspectRs1Saves(storage);
    expect(summary.hasSaveData).toBe(true);
    expect(summary.awardsUnlocked).toBe(1);

    // Mismatched existing bundle game is ignored rather than leaking keys across games
    const foreignExisting: SaveBackupBundle = buildPresetSaveBundle('fresh');
    const cleanRs1 = mergeSolFilesIntoBundle(
      foreignExisting,
      [{ fileName: 'awardDove.sol', bytes: doveBytes }],
      'rs1',
    );
    expect(Object.keys(cleanRs1.bundle.entries)).toEqual(['#awardDove']);

    // Throws atomically when no valid files match targetGame or list is empty
    expect(() => mergeSolFilesIntoBundle(null, [], 'rs2')).toThrow(/No \.sol files provided/);
    expect(() =>
      mergeSolFilesIntoBundle(null, [{ fileName: 'awardDove.sol', bytes: doveBytes }], 'rs2'),
    ).toThrow(/No valid Rogue Soul 2 \.sol files found/);
  });

  it('extracts leaf SharedObject names from nested non-standard folders cleanly', () => {
    const doveBytes = makeSolBytes('', { done: true, current: 1 });
    expect(detectSolGameAndKey(doveBytes, 'backups/2026/awardDove.sol')).toMatchObject({
      game: 'rs1',
      logicalKey: '#awardDove',
      suggestedFileName: 'awardDove.sol',
    });

    const ressourceLeaf = makeSolBytes('', { soulons: 500 });
    expect(detectSolGameAndKey(ressourceLeaf, 'exports/custom/ressource.sol')).toMatchObject({
      game: 'rs2',
      logicalKey: '#sgrg2/ressource',
    });
  });

  it('lets later files override earlier duplicates within the same mergeSolFilesIntoBundle call', () => {
    const first = makeSolBytes('ressource', { soulons: 1_000 });
    const second = makeSolBytes('ressource', { soulons: 9_999 });
    const merged = mergeSolFilesIntoBundle(
      null,
      [
        { fileName: 'ressource.sol', bytes: first },
        { fileName: 'sgrg2__ressource.sol', bytes: second },
      ],
      'rs2',
    );
    expect(merged.importedKeys).toEqual(['#sgrg2/ressource']);
    const storage = new MemoryStorage();
    importRuffleSaveBundle(storage, merged.bundle, '127.0.0.1/game/rogue-soul-2-game.swf/', 'rs2');
    expect(inspectRuffleSaves(storage).soulons).toBe(9_999);
  });

  it('extracts all files sorted deterministically by canonical logical key', () => {
    const bundle = buildPresetSaveBundle('allSkills');
    const extracted = extractSolFilesFromBundle(bundle);
    const keys = extracted.map((f) => f.logicalKey);
    expect(keys).toEqual([...keys].sort());
    expect(extracted.every((f) => f.bytes.byteLength > 16)).toBe(true);
  });

  it('records fallback Invalid .sol binary reason when decoding throws a non-Error value', () => {
    const validBytes = makeSolBytes('ressource', { soulons: 321 });
    const decodeSpy = vi.spyOn(TextDecoder.prototype, 'decode').mockImplementationOnce(() => {
      throw 'non-error-decoder-fault';
    });
    try {
      const merged = mergeSolFilesIntoBundle(
        null,
        [
          { fileName: 'glitch.sol', bytes: validBytes },
          { fileName: 'ressource.sol', bytes: validBytes },
        ],
        'rs2',
      );
      expect(merged.importedKeys).toEqual(['#sgrg2/ressource']);
      expect(merged.skippedFiles).toEqual([
        { fileName: 'glitch.sol', reason: 'Invalid .sol binary' },
      ]);
    } finally {
      decodeSpy.mockRestore();
    }
  });
});
