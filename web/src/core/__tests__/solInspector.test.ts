/**
 * Unit tests for read-only AMF0/AMF3 Raw `.sol` SharedObject inspector.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it, vi } from 'vitest';
import { buildRs1PresetSaveBundle } from '../rs1SaveBuilder';
import { buildPresetSaveBundle } from '../saveBuilder';
import type { StorageLike } from '../slotManager';
import {
  bytesToBase64,
  encodeSol,
  importRuffleSaveBundle,
  solAssoc,
  solSparseArray,
  type SolValue,
} from '../solCodec';
import { inspectRawSolEntries } from '../solInspector';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  get length(): number {
    return this.store.size;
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

const RS1_PREFIX = '127.0.0.1//game/rogue-soul-1-game.swf/';
const RS2_PREFIX = '127.0.0.1//game/rogue-soul-2-game.swf/';

describe('inspectRawSolEntries', () => {
  it('decodes RS2 & RS1 AMF3 SharedObject bundles into sorted field trees with exact metadata', () => {
    const storage = new MemoryStorage();
    storage.setItem('unrelated_key', 'hello');
    storage.setItem(`${RS2_PREFIX}#sgrg2/empty`, '');

    importRuffleSaveBundle(storage, buildPresetSaveBundle('allSkills'), RS2_PREFIX, 'rs2');
    importRuffleSaveBundle(storage, buildRs1PresetSaveBundle('challenges'), RS1_PREFIX, 'rs1');

    const rs2Entries = inspectRawSolEntries(storage, '/game/rogue-soul-2-game.swf', 'rs2');
    expect(rs2Entries.length).toBe(9);
    // Alphabetical logicalKey sort
    const rs2Keys = rs2Entries.map((e) => e.logicalKey);
    expect(rs2Keys).toEqual([...rs2Keys].sort((a, b) => a.localeCompare(b)));

    const ressource = rs2Entries.find((e) => e.logicalKey === '#sgrg2/ressource')!;
    expect(ressource.amfVersion).toBe(3);
    expect(ressource.solName).toBe('sgrg2/ressource');
    expect(ressource.byteLength).toBeGreaterThan(20);
    expect(ressource.decodeError).toBeNull();
    expect(ressource.fieldCount).toBeGreaterThan(0);

    const soulonsNode = ressource.fields.find((f) => f.key === 'soulons');
    expect(soulonsNode?.kind).toBe('number');
    expect(soulonsNode?.summary).toBe('25000');

    const rs1Entries = inspectRawSolEntries(storage, '/game/rogue-soul-1-game.swf', 'rs1');
    expect(rs1Entries.length).toBe(46);
    const rs1Info = rs1Entries.find((e) => e.logicalKey === '#rogueSoulBetaInfo')!;
    expect(rs1Info.amfVersion).toBe(3);
    expect(rs1Info.decodeError).toBeNull();
    expect(rs1Info.fields.some((f) => f.key === 'challengesUnlocked' && f.summary === 'true')).toBe(
      true,
    );
  });

  it('formats every AMF3 value kind, respects depth/child/string bounds, and handles corrupt entries without throwing', () => {
    const storage = new MemoryStorage();

    // Rich synthetic SOL covering every SolValue variant
    const richData: Record<string, SolValue> = {
      aNull: null,
      bUndef: undefined,
      cBoolTrue: true,
      cBoolFalse: false,
      dInt: 42,
      dNan: Number.NaN,
      dPosInf: Number.POSITIVE_INFINITY,
      dNegInf: Number.NEGATIVE_INFINITY,
      eShortStr: 'rogue',
      eLongStr: 'x'.repeat(60),
      fDate: new Date('2026-01-02T03:04:05.000Z'),
      fBadDate: new Date(Number.NaN),
      gBytes: new Uint8Array([1, 2, 3, 4]),
      hDenseArr: [1, 2, 3, 4],
      hSparseArr: solSparseArray({ 1: 'one', 3: 'three', 5: 'five' }, 6),
      iAssoc: solAssoc({ alpha: 1, beta: 2, gamma: 3 }),
      jDeepObj: {
        level1: {
          level2: {
            level3: 'deep',
          },
          arrAtMax: [10, 20],
          assocAtMax: solAssoc({ k: 'v' }),
        },
        k2: 2,
        k3: 3,
      },
    };

    const richBytes = encodeSol({ name: 'sgrg2/ressource', amfVersion: 3, data: richData });
    storage.setItem(`${RS2_PREFIX}#sgrg2/ressource`, bytesToBase64(richBytes));

    // Add a malformed Base64 entry and a malformed SOL binary entry
    storage.setItem(`${RS2_PREFIX}#sgrg2/zone`, '!!!not-valid-base64!!!');
    storage.setItem(`${RS2_PREFIX}#sgrg2/system`, bytesToBase64(new Uint8Array([0x01, 0x02, 0x03])));

    // Also verify swfPathMatch fallback when needle does not match any prefix
    const entries = inspectRawSolEntries(storage, '/nonexistent-path.swf', 'rs2', {
      maxDepth: 2,
      maxChildren: 2,
      maxStringLength: 20,
    });

    expect(entries).toHaveLength(3);

    const general = entries.find((e) => e.logicalKey === '#sgrg2/ressource')!;
    expect(general.decodeError).toBeNull();
    // Top-level fields capped at maxChildren = 2 + 1 truncated sentinel
    expect(general.fields).toHaveLength(3);
    expect(general.fields[2].kind).toBe('truncated');
    expect(general.fields[2].summary).toContain('more fields');

    // Re-inspect with larger maxChildren to inspect all formatted nodes & depth truncation
    const full = inspectRawSolEntries(storage, undefined, 'rs2', {
      maxDepth: 2,
      maxChildren: 20,
      maxStringLength: 20,
    }).find((e) => e.logicalKey === '#sgrg2/ressource')!;

    const byKey = new Map(full.fields.map((f) => [f.key, f]));
    expect(byKey.get('aNull')).toEqual({ key: 'aNull', kind: 'null', summary: 'null' });
    expect(byKey.get('bUndef')).toEqual({
      key: 'bUndef',
      kind: 'undefined',
      summary: 'undefined',
    });
    expect(byKey.get('cBoolTrue')?.summary).toBe('true');
    expect(byKey.get('cBoolFalse')?.summary).toBe('false');
    expect(byKey.get('dNan')?.summary).toBe('NaN');
    expect(byKey.get('dPosInf')?.summary).toBe('Infinity');
    expect(byKey.get('dNegInf')?.summary).toBe('-Infinity');
    expect(byKey.get('eShortStr')?.summary).toBe('"rogue"');
    expect(byKey.get('eLongStr')?.summary).toContain('… (60 chars)');
    expect(byKey.get('fDate')?.summary).toBe('2026-01-02T03:04:05.000Z');
    expect(byKey.get('fBadDate')?.summary).toBe('Invalid Date');
    expect(byKey.get('gBytes')?.summary).toBe('ByteArray(4 B)');
    expect(byKey.get('hDenseArr')?.summary).toBe('Array(4)');
    expect(byKey.get('hSparseArr')?.summary).toBe('Array(6, 3 set)');
    expect(byKey.get('hSparseArr')?.children?.map((c) => c.key)).toEqual(['[1]', '[3]', '[5]']);
    expect(byKey.get('iAssoc')?.kind).toBe('object');
    expect(byKey.get('iAssoc')?.summary).toBe('Object(3)');

    // Depth-bounded children inside jDeepObj (depth 0 -> level1 depth 1 -> level2/arrAtMax/assocAtMax depth 2 truncated)
    const level1 = byKey.get('jDeepObj')?.children?.find((c) => c.key === 'level1');
    expect(level1?.children?.find((c) => c.key === 'level2')?.summary).toBe('Object(1) {…}');
    expect(level1?.children?.find((c) => c.key === 'arrAtMax')?.summary).toBe('Array(2) […]');
    expect(level1?.children?.find((c) => c.key === 'assocAtMax')?.summary).toBe('Object(1) {…}');

    // Verify nested child truncation (maxChildren: 2 on array, assoc-array, and object)
    const narrow = inspectRawSolEntries(storage, undefined, 'rs2', {
      maxDepth: 4,
      maxChildren: 2,
      maxStringLength: 16,
    });
    expect(narrow.find((e) => e.logicalKey === '#sgrg2/ressource')?.fields[2].kind).toBe(
      'truncated',
    );

    const childTrunc = inspectRawSolEntries(
      {
        length: 1,
        key: (i) => (i === 0 ? `${RS2_PREFIX}#sgrg2/stats` : null),
        getItem: () =>
          bytesToBase64(
            encodeSol({
              name: 'sgrg2/stats',
              amfVersion: 3,
              data: {
                arr: [1, 2, 3],
                assoc: solAssoc({ a: 1, b: 2, c: 3 }),
                obj: { x: 1, y: 2, z: 3 },
              },
            }),
          ),
      },
      undefined,
      'rs2',
      { maxDepth: 4, maxChildren: 2 },
    );
    // Test with maxChildren = 3 so all 3 top keys show, then check with 4-elem nested structures
    const childTrunc2 = inspectRawSolEntries(
      {
        length: 2,
        key: (i) => (i === 0 ? null : `${RS2_PREFIX}#sgrg2/stats`),
        getItem: () =>
          bytesToBase64(
            encodeSol({
              name: 'sgrg2/stats',
              amfVersion: 3,
              data: {
                arr: [1, 2, 3, 4],
                assoc: solAssoc({ a: 1, b: 2, c: 3, d: 4 }),
                obj: { w: 1, x: 2, y: 3, z: 4 },
              },
            }),
          ),
      },
      undefined,
      'rs2',
      { maxDepth: 4, maxChildren: 3 },
    );
    expect(childTrunc).toHaveLength(1);
    const shopFields = new Map(childTrunc2[0].fields.map((f) => [f.key, f]));
    expect(shopFields.get('arr')?.children?.[3].kind).toBe('truncated');
    expect(shopFields.get('assoc')?.children?.[3].kind).toBe('truncated');
    expect(shopFields.get('obj')?.children?.[3].kind).toBe('truncated');

    // Corrupt entries report decodeError cleanly without throwing
    const badBase64 = entries.find((e) => e.logicalKey === '#sgrg2/zone')!;
    expect(badBase64.amfVersion).toBeNull();
    expect(badBase64.decodeError).toMatch(/Base64/i);

    const badSol = entries.find((e) => e.logicalKey === '#sgrg2/system')!;
    expect(badSol.amfVersion).toBeNull();
    expect(badSol.byteLength).toBe(3);
    expect(badSol.decodeError).not.toBeNull();
  });

  it('guards against circular AMF3 object back-references cleanly with a [Circular] sentinel node', () => {
    const enc = new TextEncoder();
    const nameBytes = enc.encode('sgrg2/stats');
    const propLoop = enc.encode('loop');
    const propSelf = enc.encode('self');

    const body: number[] = [
      (propLoop.length << 1) | 1,
      ...propLoop,
      0x0a, // AMF3 Object
      0x0b, // inline object, inline traits, dynamic=true, 0 sealed
      0x01, // empty class name
      (propSelf.length << 1) | 1,
      ...propSelf,
      0x0a, // AMF3 Object reference
      0x00, // reference index 0 (self-cycle!)
      0x01, // end dynamic properties
      0x00, // top-level entry terminator
    ];

    const inner: number[] = [
      0x54, 0x43, 0x53, 0x4f, // TCSO
      0x00, 0x04, 0x00, 0x00, 0x00, 0x00,
      (nameBytes.length >>> 8) & 0xff,
      nameBytes.length & 0xff,
      ...nameBytes,
      0x00, 0x00, 0x00, 0x03, // AMF3
      ...body,
    ];
    const full = new Uint8Array(6 + inner.length);
    full[0] = 0x00;
    full[1] = 0xbf;
    new DataView(full.buffer).setUint32(2, inner.length, false);
    full.set(inner, 6);

    const storage = new MemoryStorage();
    storage.setItem(`${RS2_PREFIX}#sgrg2/stats`, bytesToBase64(full));

    const inspected = inspectRawSolEntries(storage, undefined, 'rs2', { maxDepth: 4 });
    expect(inspected).toHaveLength(1);
    expect(inspected[0].decodeError).toBeNull();
    const loopNode = inspected[0].fields.find((f) => f.key === 'loop');
    expect(loopNode?.kind).toBe('object');
    expect(loopNode?.children?.[0]).toEqual({
      key: 'self',
      kind: 'truncated',
      summary: '[Circular]',
    });
  });

  it('clamps non-finite and extreme InspectRawSolOptions safely without throwing', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      `${RS2_PREFIX}#sgrg2/ressource`,
      bytesToBase64(encodeSol({ name: 'sgrg2/ressource', amfVersion: 3, data: { soulons: 100 } })),
    );

    const entries = inspectRawSolEntries(storage, undefined, 'rs2', {
      maxDepth: Number.NaN,
      maxChildren: -5,
      maxStringLength: Number.POSITIVE_INFINITY,
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].decodeError).toBeNull();
    expect(entries[0].fields[0]).toEqual({ key: 'soulons', kind: 'number', summary: '100' });
  });

  it('formats fallback decodeError strings cleanly when Base64 or SOL decoding throws non-Error values', () => {
    const validB64 = bytesToBase64(
      encodeSol({ name: 'sgrg2/ressource', amfVersion: 3, data: { soulons: 50 } }),
    );
    const storage = new MemoryStorage();
    storage.setItem(`${RS2_PREFIX}#sgrg2/ressource`, validB64);

    // 1. Non-Error throw inside Base64 decode -> fallback 'Base64 decode error'
    const origAtob = globalThis.atob;
    globalThis.atob = (() => {
      throw 'raw-base64-string-error';
    }) as typeof globalThis.atob;
    try {
      const res1 = inspectRawSolEntries(storage, undefined, 'rs2');
      expect(res1[0].decodeError).toBe('Base64 decode error');
    } finally {
      globalThis.atob = origAtob;
    }

    // 2. Non-Error throw inside SOL decode -> fallback 'SOL decode error'
    const decodeSpy = vi.spyOn(TextDecoder.prototype, 'decode').mockImplementationOnce(() => {
      throw 'raw-sol-string-error';
    });
    try {
      const res2 = inspectRawSolEntries(storage, undefined, 'rs2');
      expect(res2[0].decodeError).toBe('SOL decode error');
    } finally {
      decodeSpy.mockRestore();
    }
  });
});
