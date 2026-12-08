/**
 * Read-only AMF0/AMF3 Raw `.sol` SharedObject inspector for Rogue Soul 1 & 2.
 *
 * Scans live Ruffle localStorage entries for the requested game, decodes each
 * binary `.sol` payload using `solCodec.ts`, and produces a sorted, depth-bounded
 * field tree suitable for safe declarative DOM rendering (zero innerHTML, zero JSON imports).
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { StorageLike } from './slotManager';
import {
  base64ToBytes,
  decodeSol,
  parseRuffleStorageKey,
  type GameId,
  type SolValue,
} from './solCodec';

export type RawSolFieldKind =
  | 'null'
  | 'undefined'
  | 'boolean'
  | 'number'
  | 'string'
  | 'date'
  | 'bytes'
  | 'array'
  | 'object'
  | 'truncated';

export interface RawSolFieldNode {
  readonly key: string;
  readonly kind: RawSolFieldKind;
  readonly summary: string;
  readonly children?: readonly RawSolFieldNode[];
}

export interface RawSolEntry {
  readonly fullKey: string;
  readonly logicalKey: string;
  readonly solName: string;
  readonly amfVersion: 0 | 3 | null;
  readonly byteLength: number;
  readonly fieldCount: number;
  readonly decodeError: string | null;
  readonly fields: readonly RawSolFieldNode[];
}

export interface InspectRawSolOptions {
  readonly maxDepth?: number;
  readonly maxChildren?: number;
  readonly maxStringLength?: number;
}

const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_CHILDREN = 80;
const DEFAULT_MAX_STRING_LENGTH = 120;

interface ResolvedOptions {
  readonly maxDepth: number;
  readonly maxChildren: number;
  readonly maxStringLength: number;
}

function resolveOptions(options?: InspectRawSolOptions): ResolvedOptions {
  const maxDepth =
    options?.maxDepth !== undefined && Number.isFinite(options.maxDepth)
      ? Math.max(1, Math.min(8, Math.floor(options.maxDepth)))
      : DEFAULT_MAX_DEPTH;
  const maxChildren =
    options?.maxChildren !== undefined && Number.isFinite(options.maxChildren)
      ? Math.max(1, Math.min(500, Math.floor(options.maxChildren)))
      : DEFAULT_MAX_CHILDREN;
  const maxStringLength =
    options?.maxStringLength !== undefined && Number.isFinite(options.maxStringLength)
      ? Math.max(16, Math.min(1000, Math.floor(options.maxStringLength)))
      : DEFAULT_MAX_STRING_LENGTH;
  return { maxDepth, maxChildren, maxStringLength };
}

function formatNumberValue(value: number): string {
  if (Number.isNaN(value)) {
    return 'NaN';
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? 'Infinity' : '-Infinity';
  }
  return String(value);
}

function formatStringValue(value: string, maxLen: number): string {
  if (value.length <= maxLen) {
    return JSON.stringify(value);
  }
  return `${JSON.stringify(value.slice(0, maxLen))}… (${value.length} chars)`;
}

function buildFieldNode(
  key: string,
  value: SolValue,
  depth: number,
  options: ResolvedOptions,
  ancestors: WeakSet<object>,
): RawSolFieldNode {
  if (value === null) {
    return { key, kind: 'null', summary: 'null' };
  }
  if (value === undefined) {
    return { key, kind: 'undefined', summary: 'undefined' };
  }
  if (typeof value === 'boolean') {
    return { key, kind: 'boolean', summary: value ? 'true' : 'false' };
  }
  if (typeof value === 'number') {
    return { key, kind: 'number', summary: formatNumberValue(value) };
  }
  if (typeof value === 'string') {
    return { key, kind: 'string', summary: formatStringValue(value, options.maxStringLength) };
  }
  if (value instanceof Date) {
    const summary = Number.isFinite(value.getTime()) ? value.toISOString() : 'Invalid Date';
    return { key, kind: 'date', summary };
  }
  if (value instanceof Uint8Array) {
    return { key, kind: 'bytes', summary: `ByteArray(${value.byteLength} B)` };
  }

  if (ancestors.has(value)) {
    return { key, kind: 'truncated', summary: '[Circular]' };
  }

  if (Array.isArray(value)) {
    let definedCount = 0;
    for (let i = 0; i < value.length; i += 1) {
      if (value[i] !== undefined) {
        definedCount += 1;
      }
    }
    const summary =
      definedCount === value.length
        ? `Array(${value.length})`
        : `Array(${value.length}, ${definedCount} set)`;

    if (depth >= options.maxDepth) {
      return { key, kind: 'array', summary: `${summary} […]` };
    }

    ancestors.add(value);
    const children: RawSolFieldNode[] = [];
    let skipped = 0;
    for (let i = 0; i < value.length; i += 1) {
      const elem = value[i];
      if (elem === undefined && definedCount < value.length) {
        continue;
      }
      if (children.length < options.maxChildren) {
        children.push(buildFieldNode(`[${i}]`, elem, depth + 1, options, ancestors));
      } else {
        skipped += 1;
      }
    }
    if (skipped > 0) {
      children.push({
        key: '…',
        kind: 'truncated',
        summary: `+${skipped} more items`,
      });
    }
    ancestors.delete(value);

    return {
      key,
      kind: 'array',
      summary,
      children,
    };
  }

  const record = value as Record<string, SolValue>;
  const keys = Object.keys(record).sort();
  const summary = `Object(${keys.length})`;
  if (depth >= options.maxDepth) {
    return { key, kind: 'object', summary: `${summary} {…}` };
  }

  ancestors.add(record);
  const children: RawSolFieldNode[] = [];
  const limit = Math.min(keys.length, options.maxChildren);
  for (let i = 0; i < limit; i += 1) {
    const childKey = keys[i];
    children.push(buildFieldNode(childKey, record[childKey], depth + 1, options, ancestors));
  }
  if (keys.length > limit) {
    children.push({
      key: '…',
      kind: 'truncated',
      summary: `+${keys.length - limit} more keys`,
    });
  }
  ancestors.delete(record);

  return {
    key,
    kind: 'object',
    summary,
    children,
  };
}

/**
 * Inspects all live Ruffle SharedObject `.sol` entries in `storage` for the
 * specified game, returning sorted metadata and depth-bounded decoded field trees.
 */
export function inspectRawSolEntries(
  storage: Pick<StorageLike, 'length' | 'key' | 'getItem'>,
  swfPathMatch: string | undefined,
  gameId: GameId,
  options?: InspectRawSolOptions,
): RawSolEntry[] {
  const resolved = resolveOptions(options);
  const matched: Array<{
    fullKey: string;
    prefix: string;
    logicalKey: string;
    rawValue: string;
  }> = [];

  for (let i = 0; i < storage.length; i += 1) {
    const fullKey = storage.key(i);
    if (fullKey === null) {
      continue;
    }
    const parsed = parseRuffleStorageKey(fullKey, gameId);
    if (parsed === null) {
      continue;
    }
    const rawValue = storage.getItem(fullKey);
    if (rawValue === null || rawValue.length === 0) {
      continue;
    }
    matched.push({
      fullKey,
      prefix: parsed.prefix,
      logicalKey: parsed.logicalKey,
      rawValue,
    });
  }

  let selected = matched;
  if (swfPathMatch && swfPathMatch.trim().length > 0) {
    const needle = swfPathMatch.trim().toLowerCase();
    const filtered = matched.filter((entry) => entry.prefix.toLowerCase().includes(needle));
    if (filtered.length > 0) {
      selected = filtered;
    }
  }

  const results: RawSolEntry[] = selected.map((item) => {
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(item.rawValue);
    } catch (err: unknown) {
      return {
        fullKey: item.fullKey,
        logicalKey: item.logicalKey,
        solName: '',
        amfVersion: null,
        byteLength: 0,
        fieldCount: 0,
        decodeError: err instanceof Error ? err.message : 'Base64 decode error',
        fields: [],
      };
    }

    try {
      const doc = decodeSol(bytes);
      const topKeys = Object.keys(doc.data).sort();
      const ancestors = new WeakSet<object>();
      const fields: RawSolFieldNode[] = [];
      const limit = Math.min(topKeys.length, resolved.maxChildren);
      for (let i = 0; i < limit; i += 1) {
        const k = topKeys[i];
        fields.push(buildFieldNode(k, doc.data[k], 0, resolved, ancestors));
      }
      if (topKeys.length > limit) {
        fields.push({
          key: '…',
          kind: 'truncated',
          summary: `+${topKeys.length - limit} more fields`,
        });
      }

      return {
        fullKey: item.fullKey,
        logicalKey: item.logicalKey,
        solName: doc.name,
        amfVersion: doc.amfVersion,
        byteLength: bytes.byteLength,
        fieldCount: topKeys.length,
        decodeError: null,
        fields,
      };
    } catch (err: unknown) {
      return {
        fullKey: item.fullKey,
        logicalKey: item.logicalKey,
        solName: '',
        amfVersion: null,
        byteLength: bytes.byteLength,
        fieldCount: 0,
        decodeError: err instanceof Error ? err.message : 'SOL decode error',
        fields: [],
      };
    }
  });

  results.sort((a, b) => a.logicalKey.localeCompare(b.logicalKey));
  return results;
}
