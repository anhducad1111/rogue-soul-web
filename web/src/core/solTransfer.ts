/**
 * Native Adobe Flash / Flashpoint / Ruffle binary `.sol` SharedObject import
 * and export utilities for Rogue Soul 1 and Rogue Soul 2.
 *
 * Pure TypeScript domain module: zero DOM, zero Ruffle, and zero JSON imports.
 * Designed to stay isolated inside the lazy `profilesPanel` Vite chunk.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { getGameTitle } from './gameCatalog';
import {
  base64ToBytes,
  bytesToBase64,
  decodeSol,
  isRogueSoul1LogicalKey,
  isRogueSoul2LogicalKey,
  validateSaveBackupBundle,
  type GameId,
  type SaveBackupBundle,
  type SolDocument,
} from './solCodec';

export interface DetectedSolFile {
  readonly game: GameId;
  readonly logicalKey: string;
  readonly solName: string;
  readonly amfVersion: 0 | 3;
  readonly byteLength: number;
  readonly suggestedFileName: string;
}

export interface SolBinaryInput {
  readonly fileName?: string;
  readonly bytes: Uint8Array;
}

export interface SkippedSolFile {
  readonly fileName: string;
  readonly reason: string;
}

export interface MergedSolImportResult {
  readonly game: GameId;
  readonly bundle: SaveBackupBundle;
  readonly importedKeys: readonly string[];
  readonly skippedFiles: readonly SkippedSolFile[];
}

export interface ExtractedSolFile {
  readonly game: GameId;
  readonly logicalKey: string;
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly amfVersion: 0 | 3;
}

/**
 * Maps Adobe Flash Player leaf `.sol` names (where subdirectory segments like
 * `sgrg2/` or `interface/` live in OS folders rather than the `.sol` header)
 * back to canonical Ruffle logical keys.
 */
const RS2_FLASH_LEAF_TO_LOGICAL_KEY: Readonly<Record<string, string>> = {
  ressource: '#sgrg2/ressource',
  skins: '#sgrg2/skins',
  stats: '#sgrg2/stats',
  system: '#sgrg2/system',
  zone: '#sgrg2/zone',
  buttonGroupscostumes: '#interface/buttonGroupscostumes',
  buttonGroupsweapons: '#interface/buttonGroupsweapons',
  buttonGroupsprojectiles: '#interface/buttonGroupsprojectiles',
  buttonGroupsparachutes: '#interface/buttonGroupsparachutes',
};

function stripSolSuffixAndNormalize(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, '/');
  const withoutExt = trimmed.replace(/\.sol$/i, '');
  const hashIdx = withoutExt.lastIndexOf('#');
  const relevant = hashIdx >= 0 ? withoutExt.slice(hashIdx + 1) : withoutExt;
  return relevant.replace(/^\/+/, '').replace(/__/g, '/');
}

function getLeafName(normalized: string): string {
  const slashIdx = normalized.lastIndexOf('/');
  return slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
}

function resolveGameSettingsTarget(
  doc: SolDocument,
  preferredGame?: GameId,
): { game: GameId; logicalKey: string } {
  if (preferredGame === 'rs2') {
    return { game: 'rs2', logicalKey: '#settings/gameSettings' };
  }
  if (preferredGame === 'rs1') {
    return { game: 'rs1', logicalKey: '#gameSettings' };
  }
  const data = doc.data;
  if ('sounds' in data || 'music' in data || 'currLanguage' in data) {
    return { game: 'rs2', logicalKey: '#settings/gameSettings' };
  }
  return { game: 'rs1', logicalKey: '#gameSettings' };
}

function matchCandidateToGameAndKey(
  rawCandidate: string,
  doc: SolDocument,
  preferredGame?: GameId,
): { game: GameId; logicalKey: string } | null {
  const normalized = stripSolSuffixAndNormalize(rawCandidate);
  if (normalized.length === 0) {
    return null;
  }

  // Exact Ruffle full-path match (e.g. "sgrg2/ressource", "settings/gameSettings", "interface/buttonGroupscostumes")
  const directKey = `#${normalized}`;
  if (isRogueSoul2LogicalKey(directKey)) {
    return { game: 'rs2', logicalKey: directKey };
  }

  // Also check trailing RS2 prefix segments inside full filesystem paths (e.g. ".../sgrg2/ressource")
  const rs2SubpathMatch = /(sgrg2\/[^/]+|settings\/gameSettings|interface\/buttonGroups[^/]+)$/.exec(
    normalized,
  );
  if (rs2SubpathMatch !== null) {
    return { game: 'rs2', logicalKey: `#${rs2SubpathMatch[1]}` };
  }

  const leaf = getLeafName(normalized);
  if (leaf === 'gameSettings') {
    return resolveGameSettingsTarget(doc, preferredGame);
  }

  const rs2LeafKey = RS2_FLASH_LEAF_TO_LOGICAL_KEY[leaf];
  if (rs2LeafKey !== undefined) {
    return { game: 'rs2', logicalKey: rs2LeafKey };
  }

  const rs1LeafKey = `#${leaf}`;
  if (isRogueSoul1LogicalKey(rs1LeafKey)) {
    return { game: 'rs1', logicalKey: rs1LeafKey };
  }

  return null;
}

/**
 * Converts a canonical Ruffle logical SharedObject key into a cross-platform
 * flat `.sol` download filename (preserving subdirectory segments via `__` so
 * re-importing the exported file restores the exact logical key losslessly).
 */
export function logicalKeyToSolFileName(logicalKey: string): string {
  const stripped = logicalKey.replace(/^#/, '').replace(/\\/g, '/').replace(/^\/+/, '');
  const safe = stripped.replace(/\//g, '__').replace(/[^A-Za-z0-9_.-]/g, '_');
  return `${safe.length > 0 ? safe : 'save'}.sol`;
}

/**
 * Decodes a raw Adobe Flash / Ruffle `.sol` binary and identifies whether it
 * belongs to Rogue Soul 1 or Rogue Soul 2 along with its canonical Ruffle key.
 *
 * Throws a descriptive Error if the bytes are not a valid `.sol` file or do
 * not correspond to any recognized RS1 or RS2 SharedObject container.
 */
export function detectSolGameAndKey(
  bytes: Uint8Array,
  fileName?: string,
  preferredGame?: GameId,
): DetectedSolFile {
  const doc = decodeSol(bytes);

  const candidates: string[] = [];
  if (doc.name.trim().length > 0) {
    candidates.push(doc.name);
  }
  if (typeof fileName === 'string' && fileName.trim().length > 0) {
    candidates.push(fileName);
  }

  // Prefer explicit path information from fileName if doc.name is ambiguous ("gameSettings")
  if (
    stripSolSuffixAndNormalize(doc.name) === 'gameSettings' &&
    typeof fileName === 'string' &&
    fileName.trim().length > 0
  ) {
    const fileMatch = matchCandidateToGameAndKey(fileName, doc, preferredGame);
    if (fileMatch !== null) {
      return {
        game: fileMatch.game,
        logicalKey: fileMatch.logicalKey,
        solName: doc.name,
        amfVersion: doc.amfVersion,
        byteLength: bytes.byteLength,
        suggestedFileName: logicalKeyToSolFileName(fileMatch.logicalKey),
      };
    }
  }

  for (const candidate of candidates) {
    const match = matchCandidateToGameAndKey(candidate, doc, preferredGame);
    if (match !== null) {
      return {
        game: match.game,
        logicalKey: match.logicalKey,
        solName: doc.name,
        amfVersion: doc.amfVersion,
        byteLength: bytes.byteLength,
        suggestedFileName: logicalKeyToSolFileName(match.logicalKey),
      };
    }
  }

  const label = doc.name.trim() || fileName?.trim() || 'unnamed.sol';
  throw new Error(`Unrecognized Rogue Soul SharedObject "${label}"`);
}

/**
 * Merges one or more raw native `.sol` binary files into an existing (or fresh)
 * `SaveBackupBundle` for `targetGame`, validating every imported `.sol` payload
 * via `solCodec.ts` before returning.
 *
 * Throws if zero files match `targetGame` so callers never overwrite live saves
 * with an empty or foreign drop.
 */
export function mergeSolFilesIntoBundle(
  existingBundle: SaveBackupBundle | null,
  files: readonly SolBinaryInput[],
  targetGame: GameId,
  sourcePrefix = '',
): MergedSolImportResult {
  const bundleGame = targetGame === 'rs1' ? 'rogue-soul-1' : 'rogue-soul-2';
  const entries: Record<string, string> = {};

  if (existingBundle !== null && existingBundle.game === bundleGame) {
    for (const [key, value] of Object.entries(existingBundle.entries)) {
      entries[key] = value;
    }
  }

  const importedKeysSet = new Set<string>();
  const skippedFiles: SkippedSolFile[] = [];

  for (let i = 0; i < files.length; i += 1) {
    const item = files[i];
    const displayName =
      typeof item.fileName === 'string' && item.fileName.trim().length > 0
        ? item.fileName.trim()
        : `file-${i + 1}.sol`;

    let detected: DetectedSolFile;
    try {
      detected = detectSolGameAndKey(item.bytes, displayName, targetGame);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Invalid .sol binary';
      skippedFiles.push({ fileName: displayName, reason });
      continue;
    }

    if (detected.game !== targetGame) {
      skippedFiles.push({
        fileName: displayName,
        reason: `Belongs to ${getGameTitle(detected.game)}, expected ${getGameTitle(targetGame)}`,
      });
      continue;
    }

    entries[detected.logicalKey] = bytesToBase64(item.bytes);
    importedKeysSet.add(detected.logicalKey);
  }

  if (importedKeysSet.size === 0) {
    const detail =
      skippedFiles.length > 0
        ? skippedFiles.map((s) => `${s.fileName} (${s.reason})`).join('; ')
        : 'No .sol files provided';
    throw new Error(`No valid ${getGameTitle(targetGame)} .sol files found: ${detail}`);
  }

  const candidateBundle: SaveBackupBundle = {
    schemaVersion: 1,
    game: bundleGame,
    exportedAt: new Date().toISOString(),
    sourcePrefix: existingBundle?.sourcePrefix || sourcePrefix,
    entries,
  };

  const validated = validateSaveBackupBundle(candidateBundle, targetGame);

  return {
    game: targetGame,
    bundle: validated,
    importedKeys: Array.from(importedKeysSet).sort(),
    skippedFiles,
  };
}

/**
 * Decodes and validates a single Base64 Ruffle SharedObject payload into a
 * downloadable native `.sol` binary descriptor.
 */
export function extractSolFileFromBase64(
  logicalKey: string,
  rawBase64: string,
  game: GameId,
): ExtractedSolFile {
  const keyValid =
    game === 'rs1' ? isRogueSoul1LogicalKey(logicalKey) : isRogueSoul2LogicalKey(logicalKey);
  if (!keyValid) {
    throw new Error(`Invalid ${getGameTitle(game)} SharedObject key: "${logicalKey}"`);
  }
  const bytes = base64ToBytes(rawBase64);
  const doc = decodeSol(bytes);
  return {
    game,
    logicalKey,
    fileName: logicalKeyToSolFileName(logicalKey),
    bytes,
    amfVersion: doc.amfVersion,
  };
}

/**
 * Extracts all validated native `.sol` binaries from a `SaveBackupBundle`,
 * sorted deterministically by canonical logical key.
 */
export function extractSolFilesFromBundle(bundle: SaveBackupBundle): ExtractedSolFile[] {
  const validated = validateSaveBackupBundle(bundle);
  const game: GameId = validated.game === 'rogue-soul-1' ? 'rs1' : 'rs2';
  const keys = Object.keys(validated.entries).sort();

  return keys.map((logicalKey) =>
    extractSolFileFromBase64(logicalKey, validated.entries[logicalKey], game),
  );
}
