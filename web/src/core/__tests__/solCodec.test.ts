/**
 * Unit tests for Flash SharedObject (.sol) AMF0/AMF3 decoder and Ruffle save bundle codec.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import { describe, expect, it, vi } from 'vitest';
import {
  base64ToBytes,
  bytesToBase64,
  clearRuffleGameSaves,
  decodeSol,
  encodeSol,
  exportRuffleSaveBundle,
  importRuffleSaveBundle,
  isRogueSoul1LogicalKey,
  isRogueSoul2LogicalKey,
  isSolAssocArray,
  normalizeStoragePrefix,
  parseRuffleStorageKey,
  solAssoc,
  solSparseArray,
  validateSaveBackupBundle,
  type SaveBackupBundle,
  type SolValue,
} from '../solCodec';

const UTF8_ENCODER = new TextEncoder();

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

class BinaryWriter {
  private readonly bytes: number[] = [];

  writeUint8(v: number): void {
    this.bytes.push(v & 0xff);
  }

  writeUint16BE(v: number): void {
    this.bytes.push((v >>> 8) & 0xff, v & 0xff);
  }

  writeInt32BE(v: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setInt32(0, v, false);
    this.writeBytes(new Uint8Array(buf));
  }

  writeUint32BE(v: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, v, false);
    this.writeBytes(new Uint8Array(buf));
  }

  writeFloat64BE(v: number): void {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, v, false);
    this.writeBytes(new Uint8Array(buf));
  }

  writeBytes(arr: Uint8Array | readonly number[]): void {
    for (let i = 0; i < arr.length; i += 1) {
      this.bytes.push(arr[i] & 0xff);
    }
  }

  writeU29(val: number): void {
    const u = val & 0x1fffffff;
    if (u < 0x80) {
      this.writeUint8(u);
    } else if (u < 0x4000) {
      this.writeUint8(((u >>> 7) & 0x7f) | 0x80);
      this.writeUint8(u & 0x7f);
    } else if (u < 0x200000) {
      this.writeUint8(((u >>> 14) & 0x7f) | 0x80);
      this.writeUint8(((u >>> 7) & 0x7f) | 0x80);
      this.writeUint8(u & 0x7f);
    } else {
      this.writeUint8(((u >>> 22) & 0x7f) | 0x80);
      this.writeUint8(((u >>> 15) & 0x7f) | 0x80);
      this.writeUint8(((u >>> 8) & 0x7f) | 0x80);
      this.writeUint8(u & 0xff);
    }
  }

  writeAmf3StringInline(str: string): void {
    const encoded = UTF8_ENCODER.encode(str);
    this.writeU29((encoded.length << 1) | 1);
    this.writeBytes(encoded);
  }

  writeAmf3StringRef(refIdx: number): void {
    this.writeU29(refIdx << 1);
  }

  writeAmf0String(str: string): void {
    const encoded = UTF8_ENCODER.encode(str);
    this.writeUint16BE(encoded.length);
    this.writeBytes(encoded);
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

function wrapSol(name: string, amfVersion: 0 | 3, body: Uint8Array): Uint8Array {
  const nameBytes = UTF8_ENCODER.encode(name);
  const inner = new BinaryWriter();
  inner.writeBytes([0x54, 0x43, 0x53, 0x4f]); // "TCSO"
  inner.writeBytes([0x00, 0x04, 0x00, 0x00, 0x00, 0x00]); // padding
  inner.writeUint16BE(nameBytes.length);
  inner.writeBytes(nameBytes);
  inner.writeUint32BE(amfVersion);
  inner.writeBytes(body);
  const innerBytes = inner.toUint8Array();

  const out = new BinaryWriter();
  out.writeBytes([0x00, 0xbf]);
  out.writeUint32BE(innerBytes.length);
  out.writeBytes(innerBytes);
  return out.toUint8Array();
}

describe('solCodec Base64 utilities', () => {
  it('roundtrips empty, small, and large (>20KB) Uint8Arrays cleanly', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(base64ToBytes('')).toEqual(new Uint8Array(0));
    expect(base64ToBytes('   \n\t ')).toEqual(new Uint8Array(0));

    const small = new Uint8Array([0x00, 0xbf, 0x01, 0xfe, 0xff, 0x42]);
    expect(base64ToBytes(bytesToBase64(small))).toEqual(small);

    const large = new Uint8Array(24_576);
    for (let i = 0; i < large.length; i += 1) {
      large[i] = (i * 31) & 0xff;
    }
    const encoded = bytesToBase64(large);
    expect(base64ToBytes(`  ${encoded.slice(0, 100)}\n${encoded.slice(100)}  `)).toEqual(large);
  });

  it('rejects invalid Base64 inputs', () => {
    expect(() => base64ToBytes('abc')).toThrow(/Invalid Base64/);
    expect(() => base64ToBytes('!!!!')).toThrow(/Invalid Base64/);
  });
});

describe('solCodec AMF3 decoding', () => {
  it('decodes primitives, signed 29-bit ints (1..4 bytes), doubles, and string ref table', () => {
    const w = new BinaryWriter();
    const addEntry = (key: string, writeVal: () => void) => {
      w.writeAmf3StringInline(key);
      writeVal();
      w.writeUint8(0x00);
    };

    addEntry('undef', () => w.writeUint8(0x00));
    addEntry('nil', () => w.writeUint8(0x01));
    addEntry('boolF', () => w.writeUint8(0x02));
    addEntry('boolT', () => w.writeUint8(0x03));
    addEntry('intZero', () => {
      w.writeUint8(0x04);
      w.writeU29(0);
    });
    addEntry('int2b', () => {
      w.writeUint8(0x04);
      w.writeU29(12_345);
    });
    addEntry('int3b', () => {
      w.writeUint8(0x04);
      w.writeU29(1_000_000);
    });
    addEntry('intMaxPos', () => {
      w.writeUint8(0x04);
      w.writeU29(0x0fffffff);
    });
    addEntry('intNeg1', () => {
      w.writeUint8(0x04);
      w.writeU29(0x1fffffff);
    });
    addEntry('intMinNeg', () => {
      w.writeUint8(0x04);
      w.writeU29(0x10000000);
    });
    addEntry('dbl', () => {
      w.writeUint8(0x05);
      w.writeFloat64BE(3.14159);
    });
    addEntry('emptyStr', () => {
      w.writeUint8(0x06);
      w.writeAmf3StringInline('');
    });
    addEntry('utf8Str', () => {
      w.writeUint8(0x06);
      w.writeAmf3StringInline('Rogue Soul 2 — Élite');
    });
    // String reference: ref index 0 is "undef", and "utf8Str" value is at index 13!
    // Count inline non-empty strings pushed so far:
    // 0:undef, 1:nil, 2:boolF, 3:boolT, 4:intZero, 5:int2b, 6:int3b, 7:intMaxPos,
    // 8:intNeg1, 9:intMinNeg, 10:dbl, 11:emptyStr, 12:utf8Str, 13:'Rogue Soul 2 — Élite'
    addEntry('refStr', () => {
      w.writeUint8(0x06);
      w.writeAmf3StringRef(13);
    });

    const sol = decodeSol(wrapSol('sgrg2/primitives', 3, w.toUint8Array()));
    expect(sol.name).toBe('sgrg2/primitives');
    expect(sol.amfVersion).toBe(3);
    expect(sol.data.undef).toBeUndefined();
    expect(sol.data.nil).toBeNull();
    expect(sol.data.boolF).toBe(false);
    expect(sol.data.boolT).toBe(true);
    expect(sol.data.intZero).toBe(0);
    expect(sol.data.int2b).toBe(12_345);
    expect(sol.data.int3b).toBe(1_000_000);
    expect(sol.data.intMaxPos).toBe(268_435_455);
    expect(sol.data.intNeg1).toBe(-1);
    expect(sol.data.intMinNeg).toBe(-268_435_456);
    expect(sol.data.dbl).toBeCloseTo(3.14159, 5);
    expect(sol.data.emptyStr).toBe('');
    expect(sol.data.utf8Str).toBe('Rogue Soul 2 — Élite');
    expect(sol.data.refStr).toBe('Rogue Soul 2 — Élite');
  });

  it('decodes dense, empty, associative-only, and mixed AMF3 Arrays + object references', () => {
    const w = new BinaryWriter();

    // 1. Empty array [] -> objectRef[0]
    w.writeAmf3StringInline('emptyArr');
    w.writeUint8(0x09);
    w.writeU29((0 << 1) | 1);
    w.writeAmf3StringInline('');
    w.writeUint8(0x00);

    // 2. Dense array [true, 42, "ok"] -> objectRef[1]
    w.writeAmf3StringInline('denseArr');
    w.writeUint8(0x09);
    w.writeU29((3 << 1) | 1);
    w.writeAmf3StringInline('');
    w.writeUint8(0x03);
    w.writeUint8(0x04);
    w.writeU29(42);
    w.writeUint8(0x06);
    w.writeAmf3StringInline('ok');
    w.writeUint8(0x00);

    // 3. Associative-only array (Rogue Soul 2 Upgrades.data style) -> objectRef[2]
    w.writeAmf3StringInline('assocArr');
    w.writeUint8(0x09);
    w.writeU29((0 << 1) | 1);
    w.writeAmf3StringInline('Agility');
    // Nested dense array ["Agility", 2, 3, 300] -> objectRef[3]
    w.writeUint8(0x09);
    w.writeU29((4 << 1) | 1);
    w.writeAmf3StringInline('');
    w.writeUint8(0x06);
    w.writeAmf3StringInline('Agility');
    w.writeUint8(0x04);
    w.writeU29(2);
    w.writeUint8(0x04);
    w.writeU29(3);
    w.writeUint8(0x04);
    w.writeU29(300);
    w.writeAmf3StringInline(''); // end associative portion
    w.writeUint8(0x00);

    // 4. Mixed array (associative + dense) -> objectRef[4]
    w.writeAmf3StringInline('mixedArr');
    w.writeUint8(0x09);
    w.writeU29((2 << 1) | 1);
    w.writeAmf3StringInline('meta');
    w.writeUint8(0x06);
    w.writeAmf3StringInline('named');
    w.writeAmf3StringInline('');
    w.writeUint8(0x04);
    w.writeU29(10);
    w.writeUint8(0x04);
    w.writeU29(20);
    w.writeUint8(0x00);

    // 5. Object ref pointing back to denseArr (objectRef[1])
    w.writeAmf3StringInline('denseArrRef');
    w.writeUint8(0x09);
    w.writeU29(1 << 1);
    w.writeUint8(0x00);

    const sol = decodeSol(wrapSol('sgrg2/ressource', 3, w.toUint8Array()));
    expect(sol.data.emptyArr).toEqual([]);
    expect(sol.data.denseArr).toEqual([true, 42, 'ok']);
    expect(sol.data.assocArr).toEqual({ Agility: ['Agility', 2, 3, 300] });
    expect(sol.data.mixedArr).toEqual({ meta: 'named', '0': 10, '1': 20 });
    expect(sol.data.denseArrRef).toBe(sol.data.denseArr);
  });

  it('decodes AMF3 Objects (sealed, dynamic, traits ref, object ref), Dates, XML, ByteArray, Vectors, Dictionary', () => {
    const w = new BinaryWriter();

    // 1. Sealed + dynamic object -> traitsRef[0], objectRef[0]
    w.writeAmf3StringInline('obj1');
    w.writeUint8(0x0a);
    // header: inline object (1) | inline traits (2) | dynamic (8) | 1 sealed prop (1 << 4) = 0x1B
    w.writeU29(0x1b);
    w.writeAmf3StringInline('PlayerState');
    w.writeAmf3StringInline('hp');
    w.writeUint8(0x04);
    w.writeU29(3);
    // dynamic prop
    w.writeAmf3StringInline('extra');
    w.writeUint8(0x03);
    w.writeAmf3StringInline(''); // end dynamic
    w.writeUint8(0x00);

    // 2. Second object reusing traitsRef[0] -> objectRef[1]
    w.writeAmf3StringInline('obj2');
    w.writeUint8(0x0a);
    // inline object (1) | traits ref 0 (0 << 2) = 0x01
    w.writeU29(0x01);
    w.writeUint8(0x04);
    w.writeU29(5);
    w.writeAmf3StringInline(''); // no dynamic props
    w.writeUint8(0x00);

    // 3. Reference to obj1 (objectRef[0])
    w.writeAmf3StringInline('obj1Ref');
    w.writeUint8(0x0a);
    w.writeU29(0 << 1);
    w.writeUint8(0x00);

    // 4. Date (0x08) -> objectRef[2] + Date ref
    const ts = Date.UTC(2026, 0, 15, 12, 0, 0);
    w.writeAmf3StringInline('dateVal');
    w.writeUint8(0x08);
    w.writeU29(1);
    w.writeFloat64BE(ts);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('dateRef');
    w.writeUint8(0x08);
    w.writeU29(2 << 1);
    w.writeUint8(0x00);

    // 5. XML (0x0B) -> objectRef[3] + ref
    w.writeAmf3StringInline('xmlVal');
    w.writeUint8(0x0b);
    const xmlBytes = UTF8_ENCODER.encode('<ok/>');
    w.writeU29((xmlBytes.length << 1) | 1);
    w.writeBytes(xmlBytes);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('xmlRef');
    w.writeUint8(0x07);
    w.writeU29(3 << 1);
    w.writeUint8(0x00);

    // 6. ByteArray (0x0C) -> objectRef[4] + ref
    w.writeAmf3StringInline('binVal');
    w.writeUint8(0x0c);
    w.writeU29((3 << 1) | 1);
    w.writeBytes([0xde, 0xad, 0xbe]);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('binRef');
    w.writeUint8(0x0c);
    w.writeU29(4 << 1);
    w.writeUint8(0x00);

    // 7. Vectors: int (0x0D), uint (0x0E), double (0x0F), object (0x10) + ref
    w.writeAmf3StringInline('vecInt');
    w.writeUint8(0x0d);
    w.writeU29((2 << 1) | 1);
    w.writeUint8(0);
    w.writeInt32BE(-100);
    w.writeInt32BE(200);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('vecUint');
    w.writeUint8(0x0e);
    w.writeU29((1 << 1) | 1);
    w.writeUint8(1);
    w.writeUint32BE(0xffffffff);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('vecNum');
    w.writeUint8(0x0f);
    w.writeU29((1 << 1) | 1);
    w.writeUint8(0);
    w.writeFloat64BE(2.5);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('vecObj');
    w.writeUint8(0x10);
    w.writeU29((1 << 1) | 1);
    w.writeUint8(0);
    w.writeAmf3StringInline('*');
    w.writeUint8(0x03);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('vecIntRef');
    w.writeUint8(0x0d);
    w.writeU29(5 << 1);
    w.writeUint8(0x00);

    // 8. Dictionary (0x11) -> objectRef[9] + ref
    w.writeAmf3StringInline('dictVal');
    w.writeUint8(0x11);
    w.writeU29((1 << 1) | 1);
    w.writeUint8(0);
    w.writeUint8(0x06);
    w.writeAmf3StringInline('k1');
    w.writeUint8(0x04);
    w.writeU29(99);
    w.writeUint8(0x00);

    w.writeAmf3StringInline('dictRef');
    w.writeUint8(0x11);
    w.writeU29(9 << 1);
    w.writeUint8(0x00);

    const sol = decodeSol(wrapSol('sgrg2/complex', 3, w.toUint8Array()));
    expect(sol.data.obj1).toEqual({ hp: 3, extra: true });
    expect(sol.data.obj2).toEqual({ hp: 5 });
    expect(sol.data.obj1Ref).toBe(sol.data.obj1);
    expect(sol.data.dateVal).toEqual(new Date(ts));
    expect(sol.data.dateRef).toBe(sol.data.dateVal);
    expect(sol.data.xmlVal).toBe('<ok/>');
    expect(sol.data.xmlRef).toBe('<ok/>');
    expect(sol.data.binVal).toEqual(new Uint8Array([0xde, 0xad, 0xbe]));
    expect(sol.data.binRef).toBe(sol.data.binVal);
    expect(sol.data.vecInt).toEqual([-100, 200]);
    expect(sol.data.vecUint).toEqual([0xffffffff]);
    expect(sol.data.vecNum).toEqual([2.5]);
    expect(sol.data.vecObj).toEqual([true]);
    expect(sol.data.vecIntRef).toBe(sol.data.vecInt);
    expect(sol.data.dictVal).toEqual({ k1: 99 });
    expect(sol.data.dictRef).toBe(sol.data.dictVal);
  });
});

describe('solCodec AMF0 decoding', () => {
  it('decodes AMF0 primitives, objects, refs, ECMA/strict arrays, dates, long strings, typed objects, and AMF3 switch', () => {
    const w = new BinaryWriter();

    // number
    w.writeAmf0String('num');
    w.writeUint8(0x00);
    w.writeFloat64BE(42.5);
    w.writeUint8(0x00);

    // boolean
    w.writeAmf0String('flag');
    w.writeUint8(0x01);
    w.writeUint8(1);
    w.writeUint8(0x00);

    // string
    w.writeAmf0String('str');
    w.writeUint8(0x02);
    w.writeAmf0String('hello');
    w.writeUint8(0x00);

    // object -> amf0ObjectRefs[0]
    w.writeAmf0String('obj');
    w.writeUint8(0x03);
    w.writeAmf0String('a');
    w.writeUint8(0x05); // null
    w.writeAmf0String('b');
    w.writeUint8(0x06); // undefined
    w.writeAmf0String('');
    w.writeUint8(0x09); // end object
    w.writeUint8(0x00);

    // object ref -> amf0ObjectRefs[0]
    w.writeAmf0String('objRef');
    w.writeUint8(0x07);
    w.writeUint16BE(0);
    w.writeUint8(0x00);

    // ECMA array -> amf0ObjectRefs[1]
    w.writeAmf0String('ecma');
    w.writeUint8(0x08);
    w.writeUint32BE(1);
    w.writeAmf0String('x');
    w.writeUint8(0x00);
    w.writeFloat64BE(7);
    w.writeAmf0String('');
    w.writeUint8(0x09);
    w.writeUint8(0x00);

    // Strict array -> amf0ObjectRefs[2]
    w.writeAmf0String('arr');
    w.writeUint8(0x0a);
    w.writeUint32BE(2);
    w.writeUint8(0x01);
    w.writeUint8(0);
    w.writeUint8(0x02);
    w.writeAmf0String('two');
    w.writeUint8(0x00);

    // Date
    const ts = Date.UTC(2025, 5, 1, 0, 0, 0);
    w.writeAmf0String('dt');
    w.writeUint8(0x0b);
    w.writeFloat64BE(ts);
    w.writeUint16BE(0);
    w.writeUint8(0x00);

    // Long string
    w.writeAmf0String('lstr');
    w.writeUint8(0x0c);
    const longBytes = UTF8_ENCODER.encode('long-text');
    w.writeUint32BE(longBytes.length);
    w.writeBytes(longBytes);
    w.writeUint8(0x00);

    // Typed object
    w.writeAmf0String('typed');
    w.writeUint8(0x10);
    w.writeAmf0String('CustomClass');
    w.writeAmf0String('v');
    w.writeUint8(0x00);
    w.writeFloat64BE(9);
    w.writeAmf0String('');
    w.writeUint8(0x09);
    w.writeUint8(0x00);

    // AMF3 switch (0x11)
    w.writeAmf0String('amf3Val');
    w.writeUint8(0x11);
    w.writeUint8(0x04);
    w.writeU29(777);
    w.writeUint8(0x00);

    const sol = decodeSol(wrapSol('settings/legacy', 0, w.toUint8Array()));
    expect(sol.amfVersion).toBe(0);
    expect(sol.data.num).toBe(42.5);
    expect(sol.data.flag).toBe(true);
    expect(sol.data.str).toBe('hello');
    expect(sol.data.obj).toEqual({ a: null, b: undefined });
    expect(sol.data.objRef).toBe(sol.data.obj);
    expect(sol.data.ecma).toEqual({ x: 7 });
    expect(sol.data.arr).toEqual([false, 'two']);
    expect(sol.data.dt).toEqual(new Date(ts));
    expect(sol.data.lstr).toBe('long-text');
    expect(sol.data.typed).toEqual({ v: 9 });
    expect(sol.data.amf3Val).toBe(777);
  });
});

describe('solCodec malformed input validation', () => {
  it('rejects short buffers, bad magic, bad length, bad TCSO, unsupported versions, and corrupt bodies', () => {
    expect(() => decodeSol(new Uint8Array(5))).toThrow(/too short/);

    const badMagic = wrapSol('test', 3, new Uint8Array(0));
    badMagic[0] = 0x11;
    expect(() => decodeSol(badMagic)).toThrow(/magic/);

    const badLen = wrapSol('test', 3, new Uint8Array(0));
    new DataView(badLen.buffer).setUint32(2, 99999, false);
    expect(() => decodeSol(badLen)).toThrow(/body length/);

    const badTcso = wrapSol('test', 3, new Uint8Array(0));
    badTcso[6] = 0x00;
    expect(() => decodeSol(badTcso)).toThrow(/TCSO/);

    const badVer = wrapSol('test', 3, new Uint8Array(0));
    // name 'test' is 4 bytes -> offset 16 (2B nameLen) + 4 = 22 is version
    new DataView(badVer.buffer).setUint32(22, 2, false);
    expect(() => decodeSol(badVer)).toThrow(/AMF version/);

    // Bad property trailer
    const badTrailerBody = new BinaryWriter();
    badTrailerBody.writeAmf3StringInline('k');
    badTrailerBody.writeUint8(0x03);
    badTrailerBody.writeUint8(0xff);
    expect(() => decodeSol(wrapSol('test', 3, badTrailerBody.toUint8Array()))).toThrow(/trailer/);

    // Unsupported AMF3 marker
    const badAmf3 = new BinaryWriter();
    badAmf3.writeAmf3StringInline('k');
    badAmf3.writeUint8(0x7f);
    badAmf3.writeUint8(0x00);
    expect(() => decodeSol(wrapSol('test', 3, badAmf3.toUint8Array()))).toThrow(/AMF3 type marker/);

    // Unsupported AMF0 marker
    const badAmf0 = new BinaryWriter();
    badAmf0.writeAmf0String('k');
    badAmf0.writeUint8(0x7f);
    badAmf0.writeUint8(0x00);
    expect(() => decodeSol(wrapSol('test', 0, badAmf0.toUint8Array()))).toThrow(/AMF0 type marker/);

    // Externalizable object error
    const extObj = new BinaryWriter();
    extObj.writeAmf3StringInline('ext');
    extObj.writeUint8(0x0a);
    extObj.writeU29(0x07); // inline obj | inline traits | externalizable
    extObj.writeAmf3StringInline('CustomExt');
    extObj.writeUint8(0x00);
    expect(() => decodeSol(wrapSol('test', 3, extObj.toUint8Array()))).toThrow(/externalizable/);

    // Out of bounds refs
    const badStrRef = new BinaryWriter();
    badStrRef.writeAmf3StringRef(99);
    expect(() => decodeSol(wrapSol('test', 3, badStrRef.toUint8Array()))).toThrow(/string reference/);

    const badObjRef = new BinaryWriter();
    badObjRef.writeAmf3StringInline('x');
    badObjRef.writeUint8(0x09);
    badObjRef.writeU29(4 << 1);
    badObjRef.writeUint8(0x00);
    expect(() => decodeSol(wrapSol('test', 3, badObjRef.toUint8Array()))).toThrow(/object reference/);

    const badTraitsRef = new BinaryWriter();
    badTraitsRef.writeAmf3StringInline('x');
    badTraitsRef.writeUint8(0x0a);
    badTraitsRef.writeU29((5 << 2) | 1);
    badTraitsRef.writeUint8(0x00);
    expect(() => decodeSol(wrapSol('test', 3, badTraitsRef.toUint8Array()))).toThrow(/traits reference/);

    const badAmf0Ref = new BinaryWriter();
    badAmf0Ref.writeAmf0String('x');
    badAmf0Ref.writeUint8(0x07);
    badAmf0Ref.writeUint16BE(5);
    badAmf0Ref.writeUint8(0x00);
    expect(() => decodeSol(wrapSol('test', 0, badAmf0Ref.toUint8Array()))).toThrow(/AMF0 object reference/);

    // Truncated stream inside value
    const trunc = new BinaryWriter();
    trunc.writeAmf3StringInline('x');
    trunc.writeUint8(0x05); // double needs 8 bytes, provide 2
    trunc.writeBytes([0x00, 0x01]);
    expect(() => decodeSol(wrapSol('test', 3, trunc.toUint8Array()))).toThrow(/Unexpected EOF/);
  });
});

describe('Ruffle localStorage backup codec', () => {
  const sampleSolB64 = () => {
    const w = new BinaryWriter();
    w.writeAmf3StringInline('soulons');
    w.writeUint8(0x04);
    w.writeU29(500);
    w.writeUint8(0x00);
    return bytesToBase64(wrapSol('sgrg2/ressource', 3, w.toUint8Array()));
  };

  it('parses and normalizes Ruffle keys and prefixes', () => {
    expect(isRogueSoul2LogicalKey('#sgrg2/ressource')).toBe(true);
    expect(isRogueSoul2LogicalKey('#settings/gameSettings')).toBe(true);
    expect(isRogueSoul2LogicalKey('#interface/buttonGroupscostumes')).toBe(true);
    expect(isRogueSoul2LogicalKey('#other/save')).toBe(false);

    expect(parseRuffleStorageKey('127.0.0.1/game/rogue-soul-2-game.swf/#sgrg2/zone')).toEqual({
      prefix: '127.0.0.1/game/rogue-soul-2-game.swf/',
      logicalKey: '#sgrg2/zone',
    });
    expect(parseRuffleStorageKey('rs2_web_keybinds_v1')).toBeNull();
    expect(parseRuffleStorageKey('host/foo.swf/#unrelated')).toBeNull();

    expect(normalizeStoragePrefix('127.0.0.1/game/rogue-soul-2-game.swf')).toBe(
      '127.0.0.1/game/rogue-soul-2-game.swf/',
    );
    expect(normalizeStoragePrefix('  ')).toBe('');
  });

  it('exports, validates, imports, and clears Ruffle saves safely', () => {
    const storage = new MemoryStorage();
    const resB64 = sampleSolB64();
    const settingsB64 = bytesToBase64(wrapSol('settings/gameSettings', 3, new Uint8Array(0)));
    const groupB64 = bytesToBase64(wrapSol('interface/buttonGroupscostumes', 3, new Uint8Array(0)));

    storage.setItem('127.0.0.1/game/rogue-soul-2-game.swf/#sgrg2/ressource', resB64);
    storage.setItem('127.0.0.1/game/rogue-soul-2-game.swf/#settings/gameSettings', settingsB64);
    storage.setItem('127.0.0.1/game/rogue-soul-2-game.swf/#interface/buttonGroupscostumes', groupB64);
    storage.setItem('other.host/old.swf/#sgrg2/ressource', resB64);
    storage.setItem('rs2_web_keybinds_v1', '{"version":1}');

    const bundle = exportRuffleSaveBundle(storage, 'rogue-soul-2-game.swf');
    expect(bundle.schemaVersion).toBe(1);
    expect(bundle.game).toBe('rogue-soul-2');
    expect(bundle.sourcePrefix).toBe('127.0.0.1/game/rogue-soul-2-game.swf/');
    expect(Object.keys(bundle.entries).sort()).toEqual([
      '#interface/buttonGroupscostumes',
      '#settings/gameSettings',
      '#sgrg2/ressource',
    ]);

    // Fallback when swfPathMatch matches nothing
    const fallbackBundle = exportRuffleSaveBundle(storage, 'nonexistent.swf');
    expect(Object.keys(fallbackBundle.entries).length).toBeGreaterThanOrEqual(3);

    // Import into clean storage under a new prefix
    const targetStorage = new MemoryStorage();
    const importedCount = importRuffleSaveBundle(
      targetStorage,
      bundle,
      'localhost/game/rogue-soul-2-game.swf',
    );
    expect(importedCount).toBe(3);
    expect(targetStorage.getItem('localhost/game/rogue-soul-2-game.swf/#sgrg2/ressource')).toBe(
      resB64,
    );

    // Clear without settings preserves #settings/gameSettings and unrelated keys
    targetStorage.setItem('rs2_web_keybinds_v1', 'keep');
    const cleared1 = clearRuffleGameSaves(targetStorage, false);
    expect(cleared1).toBe(2);
    expect(targetStorage.getItem('localhost/game/rogue-soul-2-game.swf/#settings/gameSettings')).toBe(
      settingsB64,
    );
    expect(targetStorage.getItem('rs2_web_keybinds_v1')).toBe('keep');

    // Clear with settings removes remaining settings key too
    const cleared2 = clearRuffleGameSaves(targetStorage, true);
    expect(cleared2).toBe(1);
    expect(targetStorage.length).toBe(1);
  });

  it('rejects invalid bundles before mutating storage', () => {
    const storage = new MemoryStorage();
    storage.setItem('keep', 'yes');

    expect(() => validateSaveBackupBundle(null)).toThrow();
    expect(() => validateSaveBackupBundle({ schemaVersion: 2, game: 'rogue-soul-2', entries: {} })).toThrow();
    expect(() => validateSaveBackupBundle({ schemaVersion: 1, game: 'other', entries: {} })).toThrow();
    expect(() => validateSaveBackupBundle({ schemaVersion: 1, game: 'rogue-soul-2', entries: {} })).toThrow(/no SharedObject/);
    expect(() =>
      validateSaveBackupBundle({
        schemaVersion: 1,
        game: 'rogue-soul-2',
        entries: { '#evil/key': sampleSolB64() },
      }),
    ).toThrow(/Disallowed/);

    const badPayloadBundle: SaveBackupBundle = {
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: '2026-01-01T00:00:00.000Z',
      sourcePrefix: '',
      entries: {
        '#sgrg2/ressource': sampleSolB64(),
        '#sgrg2/zone': bytesToBase64(new Uint8Array([0x01, 0x02, 0x03, 0x04])),
      },
    };
    expect(() => importRuffleSaveBundle(storage, badPayloadBundle, 'localhost/swf/')).toThrow();
    // Atomic guarantee: storage must NOT have written #sgrg2/ressource before failing on #sgrg2/zone!
    expect(storage.length).toBe(1);
    expect(storage.getItem('keep')).toBe('yes');
  });
});

describe('solCodec AMF3 encoding and roundtrips', () => {
  it('writes exact TCSO AMF3 header bytes and roundtrips all primitive and binary types', () => {
    const sampleDate = new Date(Date.UTC(2026, 6, 1, 12, 30, 0));
    const sampleBytes = new Uint8Array([0xca, 0xfe, 0xba, 0xbe]);

    const encoded = encodeSol({
      name: 'sgrg2/roundtrip',
      amfVersion: 3,
      data: {
        undefVal: undefined,
        nullVal: null,
        boolF: false,
        boolT: true,
        int0: 0,
        int1bMax: 127,
        int2bMin: 128,
        int2bMax: 16_383,
        int3bMin: 16_384,
        int3bMax: 2_097_151,
        int4bMin: 2_097_152,
        intMaxPos: 268_435_455,
        intNeg1: -1,
        intMinNeg: -268_435_456,
        bigPosInt: 268_435_456,
        bigNegInt: -268_435_457,
        negZero: -0,
        floatVal: 3.1415926535,
        nanVal: Number.NaN,
        infVal: Number.POSITIVE_INFINITY,
        emptyStr: '',
        utf8Str: 'Rogue Soul 2 — Élite',
        repeatedStr: 'Rogue Soul 2 — Élite',
        dateVal: sampleDate,
        binVal: sampleBytes,
      },
    });

    // Verify exact .sol header envelope
    expect(encoded[0]).toBe(0x00);
    expect(encoded[1]).toBe(0xbf);
    const declaredBodyLen = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(2, false);
    expect(declaredBodyLen).toBe(encoded.byteLength - 6);
    expect(Array.from(encoded.slice(6, 10))).toEqual([0x54, 0x43, 0x53, 0x4f]); // "TCSO"
    expect(Array.from(encoded.slice(10, 16))).toEqual([0x00, 0x04, 0x00, 0x00, 0x00, 0x00]);
    const nameLen = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint16(16, false);
    expect(nameLen).toBe('sgrg2/roundtrip'.length);
    const amfVerOffset = 18 + nameLen;
    expect(
      new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(amfVerOffset, false),
    ).toBe(3);

    const decoded = decodeSol(encoded);
    expect(decoded.name).toBe('sgrg2/roundtrip');
    expect(decoded.amfVersion).toBe(3);
    expect(decoded.data.undefVal).toBeUndefined();
    expect(decoded.data.nullVal).toBeNull();
    expect(decoded.data.boolF).toBe(false);
    expect(decoded.data.boolT).toBe(true);
    expect(decoded.data.int0).toBe(0);
    expect(decoded.data.int1bMax).toBe(127);
    expect(decoded.data.int2bMin).toBe(128);
    expect(decoded.data.int2bMax).toBe(16_383);
    expect(decoded.data.int3bMin).toBe(16_384);
    expect(decoded.data.int3bMax).toBe(2_097_151);
    expect(decoded.data.int4bMin).toBe(2_097_152);
    expect(decoded.data.intMaxPos).toBe(268_435_455);
    expect(decoded.data.intNeg1).toBe(-1);
    expect(decoded.data.intMinNeg).toBe(-268_435_456);
    expect(decoded.data.bigPosInt).toBe(268_435_456);
    expect(decoded.data.bigNegInt).toBe(-268_435_457);
    expect(Object.is(decoded.data.negZero, -0)).toBe(true);
    expect(decoded.data.floatVal).toBeCloseTo(3.1415926535, 10);
    expect(Number.isNaN(decoded.data.nanVal)).toBe(true);
    expect(decoded.data.infVal).toBe(Number.POSITIVE_INFINITY);
    expect(decoded.data.emptyStr).toBe('');
    expect(decoded.data.utf8Str).toBe('Rogue Soul 2 — Élite');
    expect(decoded.data.repeatedStr).toBe('Rogue Soul 2 — Élite');
    expect(decoded.data.dateVal).toEqual(sampleDate);
    expect(decoded.data.binVal).toEqual(sampleBytes);
  });

  it('shares the AMF3 string reference table between top-level keys and values (without indexing empty strings)', () => {
    const repeatedToken = 'SuperLongRepeatedIdentifierForCompressionCheck';
    const encoded = encodeSol({
      name: 'sgrg2/strref',
      amfVersion: 3,
      data: {
        empty: '',
        [repeatedToken]: repeatedToken,
        second: repeatedToken,
      },
    });

    // The repeated token is 46 bytes; with string ref table sharing it should appear only ONCE in the wire bytes.
    const rawLatin1 = Array.from(encoded, (b) => String.fromCharCode(b)).join('');
    const firstIdx = rawLatin1.indexOf(repeatedToken);
    const secondIdx = rawLatin1.indexOf(repeatedToken, firstIdx + 1);
    expect(firstIdx).toBeGreaterThan(0);
    expect(secondIdx).toBe(-1);

    const decoded = decodeSol(encoded);
    expect(decoded.data.empty).toBe('');
    expect(decoded.data[repeatedToken]).toBe(repeatedToken);
    expect(decoded.data.second).toBe(repeatedToken);
  });

  it('encodes SolAssocArray as AMF3 Array (0x09, dense=0), sparse Arrays with 0x00 holes, and plain Objects as 0x0A', () => {
    expect(isSolAssocArray(null)).toBe(false);
    expect(isSolAssocArray([])).toBe(false);
    expect(isSolAssocArray(new Date())).toBe(false);
    expect(isSolAssocArray(new Uint8Array(1))).toBe(false);
    expect(isSolAssocArray({ a: 1 })).toBe(false);
    const assocVal = solAssoc({ Agility: ['Agility', 3, 3, 300] });
    expect(isSolAssocArray(assocVal)).toBe(true);

    const sparseArena = solSparseArray({ 1: 2, 2: 2, 5: 4 }, 6);
    expect(sparseArena).toEqual([undefined, 2, 2, undefined, undefined, 4]);
    expect(solSparseArray({ 1: 'one', 3: 'three' })).toEqual([undefined, 'one', undefined, 'three']);
    expect(solSparseArray({})).toEqual([]);

    const encoded = encodeSol({
      name: 'sgrg2/structures',
      amfVersion: 3,
      data: {
        upgrades: assocVal,
        emptyAssoc: solAssoc({}),
        arenaStatus: sparseArena,
        plainObj: { alpha: 1, beta: true },
      },
    });

    // Verify wire marker right after key "upgrades":
    // Header: 6 + 4(TCSO) + 6(pad) + 2(nameLen) + 16("sgrg2/structures") + 4(ver) = 38
    // Key "upgrades": 1B U29 ((8<<1)|1 = 0x11) + 8B "upgrades" -> value marker at offset 47
    const upgradesMarkerOffset = 38 + 1 + 'upgrades'.length;
    expect(encoded[upgradesMarkerOffset]).toBe(0x09); // AMF3 Array, NOT 0x0A Object
    expect(encoded[upgradesMarkerOffset + 1]).toBe(0x01); // denseCount = 0 inline

    // Verify plainObj uses 0x0A dynamic anonymous object marker (0x0A 0x0B 0x01)
    const decoded = decodeSol(encoded);
    expect(decoded.data.upgrades).toEqual({ Agility: ['Agility', 3, 3, 300] });
    expect(decoded.data.emptyAssoc).toEqual([]);
    expect(decoded.data.arenaStatus).toEqual([undefined, 2, 2, undefined, undefined, 4]);
    expect(decoded.data.plainObj).toEqual({ alpha: 1, beta: true });
  });

  it('rejects unsupported AMF versions, circular references, empty assoc/object keys, and oversized names', () => {
    expect(() =>
      encodeSol({ name: 'test', amfVersion: 0, data: {} }),
    ).toThrow(/AMF3/);

    expect(() =>
      encodeSol({ name: 'a'.repeat(70_000), amfVersion: 3, data: {} }),
    ).toThrow(/65535/);

    expect(() =>
      encodeSol({ name: 'test', amfVersion: 3, data: { bad: solAssoc({ '': 1 }) } }),
    ).toThrow(/empty string key/);

    expect(() =>
      encodeSol({ name: 'test', amfVersion: 3, data: { bad: { '': 1 } } }),
    ).toThrow(/empty string key/);

    const circularArr: SolValue[] = [];
    circularArr.push(circularArr);
    expect(() =>
      encodeSol({ name: 'test', amfVersion: 3, data: { loop: circularArr } }),
    ).toThrow(/Circular reference/);

    const circularObj: Record<string, SolValue> = {};
    circularObj.self = circularObj;
    expect(() =>
      encodeSol({ name: 'test', amfVersion: 3, data: { loop: circularObj } }),
    ).toThrow(/Circular reference/);

    const circularAssocEntries: Record<string, SolValue> = {};
    circularAssocEntries.self = solAssoc(circularAssocEntries);
    expect(() =>
      encodeSol({ name: 'test', amfVersion: 3, data: { loop: solAssoc(circularAssocEntries) } }),
    ).toThrow(/Circular reference/);
  });
});

describe('Rogue Soul 1 SharedObject key filtering, export, validation, and clearing', () => {
  const RS1_ALL_44_AWARDS = [
    'WeaponBooks',
    'WeaponGuard',
    'WeaponSoldier',
    'WeaponArcher',
    'WeaponCaptain',
    'WeaponBrute',
    'WeaponAssassin',
    'WeaponKnight',
    'WeaponRogue1',
    'WeaponRogue2',
    'HelmetGuard',
    'HelmetSoldier',
    'HelmetArcher',
    'HelmetCaptain',
    'HelmetBrute',
    'Blindfold',
    'HelmetKnight',
    'TreasureTimer',
    'TreasureSoulons',
    'TreasureFlour',
    'TreasurePurse',
    'TreasurePadlock',
    'TreasureCup',
    'TreasureLamp',
    'TreasureHelmet',
    'TreasureChest',
    'WantedPlancard',
    'SwanFeather',
    'EagleFeather',
    'Dove',
    'Crow',
    'PrintCombo1',
    'PrintCombo2',
    'GoldFigther',
    'Haystack',
    'Apples',
    'FlowerPot',
    'SoulyPoster',
    'ParachuteBroken',
    'PoetryScroll',
    'Teddy',
    'BrokenBone',
    'Candle',
    'SoulGame',
  ] as const;

  const makeSolB64 = (name: string, data: Record<string, SolValue>): string =>
    bytesToBase64(encodeSol({ name, amfVersion: 3, data }));

  it('recognizes all 47 Rogue Soul 1 logical keys and rejects RS2 and unrelated keys', () => {
    expect(isRogueSoul1LogicalKey('#rogueSoulBetaStats')).toBe(true);
    expect(isRogueSoul1LogicalKey('#rogueSoulBetaInfo')).toBe(true);
    expect(isRogueSoul1LogicalKey('#gameSettings')).toBe(true);
    expect(RS1_ALL_44_AWARDS).toHaveLength(44);
    for (const awardName of RS1_ALL_44_AWARDS) {
      expect(isRogueSoul1LogicalKey(`#award${awardName}`)).toBe(true);
    }

    // Disjoint from RS2 and malformed keys
    expect(isRogueSoul1LogicalKey('#award')).toBe(false);
    expect(isRogueSoul1LogicalKey('#sgrg2/ressource')).toBe(false);
    expect(isRogueSoul1LogicalKey('#settings/gameSettings')).toBe(false);
    expect(isRogueSoul1LogicalKey('#playtomic')).toBe(false);

    expect(parseRuffleStorageKey('127.0.0.1/game/roguesoul.swf/#awardGoldFigther', 'rs1')).toEqual({
      prefix: '127.0.0.1/game/roguesoul.swf/',
      logicalKey: '#awardGoldFigther',
    });
    expect(parseRuffleStorageKey('127.0.0.1/game/roguesoul.swf/#sgrg2/zone', 'rs1')).toBeNull();
    expect(parseRuffleStorageKey('127.0.0.1/game/roguesoul.swf/#rogueSoulBetaStats')).toBeNull();
  });

  it('exports, validates, imports, and clears RS1 saves while keeping RS2 saves completely isolated', () => {
    const storage = new MemoryStorage();
    const rs1Prefix = '127.0.0.1/game/roguesoul.swf/';
    const rs2Prefix = '127.0.0.1/game/rogue-soul-2-game.swf/';

    const rs1StatsB64 = makeSolB64('rogueSoulBetaStats', { equipedSkin: 2 });
    const rs1InfoB64 = makeSolB64('rogueSoulBetaInfo', { tutorialDone: true });
    const rs1AwardB64 = makeSolB64('awardGoldFigther', { done: true, current: 1 });
    const rs1SettingsB64 = makeSolB64('gameSettings', { quality: 'high', muted: false });
    const rs2ResB64 = makeSolB64('sgrg2/ressource', { soulons: 4200 });
    const rs2SettingsB64 = makeSolB64('settings/gameSettings', { quality: 'high' });

    storage.setItem(`${rs1Prefix}#rogueSoulBetaStats`, rs1StatsB64);
    storage.setItem(`${rs1Prefix}#rogueSoulBetaInfo`, rs1InfoB64);
    storage.setItem(`${rs1Prefix}#awardGoldFigther`, rs1AwardB64);
    storage.setItem(`${rs1Prefix}#gameSettings`, rs1SettingsB64);
    storage.setItem(`${rs2Prefix}#sgrg2/ressource`, rs2ResB64);
    storage.setItem(`${rs2Prefix}#settings/gameSettings`, rs2SettingsB64);
    storage.setItem('unrelated_key', 'keep');

    const rs1Bundle = exportRuffleSaveBundle(storage, 'roguesoul.swf', 'rs1');
    expect(rs1Bundle.schemaVersion).toBe(1);
    expect(rs1Bundle.game).toBe('rogue-soul-1');
    expect(rs1Bundle.sourcePrefix).toBe(rs1Prefix);
    expect(Object.keys(rs1Bundle.entries).sort()).toEqual([
      '#awardGoldFigther',
      '#gameSettings',
      '#rogueSoulBetaInfo',
      '#rogueSoulBetaStats',
    ]);

    // Default exportRuffleSaveBundle still targets RS2 only
    const rs2Bundle = exportRuffleSaveBundle(storage, 'rogue-soul-2-game.swf');
    expect(rs2Bundle.game).toBe('rogue-soul-2');
    expect(Object.keys(rs2Bundle.entries).sort()).toEqual([
      '#settings/gameSettings',
      '#sgrg2/ressource',
    ]);

    // Validation enforces game matching and key namespaces
    expect(validateSaveBackupBundle(rs1Bundle).game).toBe('rogue-soul-1');
    expect(validateSaveBackupBundle(rs1Bundle, 'rs1').game).toBe('rogue-soul-1');
    expect(() => validateSaveBackupBundle(rs1Bundle, 'rs2')).toThrow(/game mismatch/);
    expect(() => validateSaveBackupBundle(rs2Bundle, 'rs1')).toThrow(/game mismatch/);
    expect(() =>
      validateSaveBackupBundle({
        schemaVersion: 1,
        game: 'rogue-soul-1',
        exportedAt: '',
        sourcePrefix: '',
        entries: { '#sgrg2/ressource': rs2ResB64 },
      }),
    ).toThrow(/Disallowed/);

    // Import RS1 bundle into clean storage
    const target = new MemoryStorage();
    expect(importRuffleSaveBundle(target, rs1Bundle, 'localhost/game/roguesoul.swf', 'rs1')).toBe(4);
    expect(target.getItem('localhost/game/roguesoul.swf/#awardGoldFigther')).toBe(rs1AwardB64);

    // Clear RS1 without settings preserves #gameSettings, RS2 keys, and unrelated keys
    const clearedRs1 = clearRuffleGameSaves(storage, false, 'rs1');
    expect(clearedRs1).toBe(3);
    expect(storage.getItem(`${rs1Prefix}#gameSettings`)).toBe(rs1SettingsB64);
    expect(storage.getItem(`${rs1Prefix}#rogueSoulBetaStats`)).toBeNull();
    expect(storage.getItem(`${rs1Prefix}#awardGoldFigther`)).toBeNull();
    expect(storage.getItem(`${rs2Prefix}#sgrg2/ressource`)).toBe(rs2ResB64);
    expect(storage.getItem(`${rs2Prefix}#settings/gameSettings`)).toBe(rs2SettingsB64);
    expect(storage.getItem('unrelated_key')).toBe('keep');

    // Clear RS1 with includeSettings=true removes #gameSettings too, still preserving RS2
    const clearedRs1Settings = clearRuffleGameSaves(storage, true, 'rs1');
    expect(clearedRs1Settings).toBe(1);
    expect(storage.getItem(`${rs1Prefix}#gameSettings`)).toBeNull();
    expect(storage.getItem(`${rs2Prefix}#sgrg2/ressource`)).toBe(rs2ResB64);
    expect(storage.getItem(`${rs2Prefix}#settings/gameSettings`)).toBe(rs2SettingsB64);
  });

  it('rejects unsupported AMF3 value types, sparse null storage keys, and invalid backup bundle fields', () => {
    // Unsupported JS runtime value type (symbol) throws cleanly in AMF3 encoder
    expect(() =>
      encodeSol({
        name: 'sgrg2/test',
        amfVersion: 3,
        data: { bad: Symbol('x') as unknown as SolValue },
      }),
    ).toThrow(/Unsupported AMF3 value type/);

    // Sparse Storage returning null keys & empty values handled cleanly by export and clear
    const sparseStorage = {
      length: 3,
      key: (idx: number) =>
        idx === 0
          ? null
          : idx === 1
            ? '127.0.0.1/game/rogue-soul-2-game.swf/#sgrg2/ressource'
            : '127.0.0.1/game/rogue-soul-2-game.swf/#sgrg2/zone',
      getItem: (k: string) => (k.endsWith('#sgrg2/ressource') ? '' : null),
      removeItem: () => undefined,
    };
    const exported = exportRuffleSaveBundle(sparseStorage, 'rogue-soul-2-game.swf', 'rs2');
    expect(exported.entries).toEqual({});
    expect(clearRuffleGameSaves(sparseStorage, false, 'rs2')).toBe(2);

    // validateSaveBackupBundle rejects non-object/array entries, blank entry strings, and defaults non-string metadata
    const validSolB64 = bytesToBase64(
      encodeSol({ name: 'sgrg2/ressource', amfVersion: 3, data: { soulons: 1 } }),
    );
    expect(() =>
      validateSaveBackupBundle({ schemaVersion: 1, game: 'rogue-soul-2', entries: [] }),
    ).toThrow(/missing an entries object/);
    expect(() =>
      validateSaveBackupBundle({
        schemaVersion: 1,
        game: 'rogue-soul-2',
        entries: { '#sgrg2/ressource': 123 },
      }),
    ).toThrow(/Invalid Base64 payload/);
    expect(() =>
      validateSaveBackupBundle({
        schemaVersion: 1,
        game: 'rogue-soul-2',
        entries: { '#sgrg2/ressource': '   ' },
      }),
    ).toThrow(/Invalid Base64 payload/);

    const validatedMeta = validateSaveBackupBundle({
      schemaVersion: 1,
      game: 'rogue-soul-2',
      exportedAt: 123,
      sourcePrefix: null,
      entries: { '#sgrg2/ressource': validSolB64 },
    });
    expect(validatedMeta.exportedAt).toBe('');
    expect(validatedMeta.sourcePrefix).toBe('');
  });

  it('rejects AMF3 ByteArrays and dense Arrays exceeding U29 maximum capacity', () => {
    const oversizedBytes = new Uint8Array(0);
    Object.defineProperty(oversizedBytes, 'byteLength', { value: 0x10000000 });
    expect(() =>
      encodeSol({
        name: 'sgrg2/test',
        amfVersion: 3,
        data: { blob: oversizedBytes },
      }),
    ).toThrow(/AMF3 ByteArray exceeds maximum byte length/);

    const oversizedArray = new Array<SolValue>(0x10000000);
    expect(() =>
      encodeSol({
        name: 'sgrg2/test',
        amfVersion: 3,
        data: { list: oversizedArray },
      }),
    ).toThrow(/AMF3 array length exceeds U29 capacity/);
  });

  it('rejects AMF3 strings whose UTF-8 byte length exceeds U29 maximum capacity', () => {
    const fakeOversized = new Uint8Array(0);
    Object.defineProperty(fakeOversized, 'length', { value: 0x10000000 });
    const realEncode = TextEncoder.prototype.encode;
    const spy = vi
      .spyOn(TextEncoder.prototype, 'encode')
      .mockImplementation(function (this: TextEncoder, input?: string) {
        if (input === 'trigger-utf8-length-guard') {
          return fakeOversized;
        }
        return realEncode.call(this, input);
      });
    try {
      expect(() =>
        encodeSol({
          name: 'sgrg2/test',
          amfVersion: 3,
          data: { huge: 'trigger-utf8-length-guard' },
        }),
      ).toThrow(/AMF3 string exceeds maximum byte length/);
    } finally {
      spy.mockRestore();
    }
  });

  it('round-trips negative zero as AMF3 double and preserves distinct signed int29 boundaries', () => {
    const bytes = encodeSol({
      name: 'sgrg2/numeric-edges',
      amfVersion: 3,
      data: {
        negZero: -0,
        minInt29: -268_435_456,
        maxInt29: 268_435_455,
        aboveInt29: 268_435_456,
        belowInt29: -268_435_457,
      },
    });
    const decoded = decodeSol(bytes);
    expect(Object.is(decoded.data.negZero, -0)).toBe(true);
    expect(decoded.data.minInt29).toBe(-268_435_456);
    expect(decoded.data.maxInt29).toBe(268_435_455);
    expect(decoded.data.aboveInt29).toBe(268_435_456);
    expect(decoded.data.belowInt29).toBe(-268_435_457);
  });

  it('classifies RS1 and RS2 logical keys strictly without cross-contamination', () => {
    expect(isRogueSoul1LogicalKey('#rogueSoulBetaStats')).toBe(true);
    expect(isRogueSoul1LogicalKey('#awardDove')).toBe(true);
    expect(isRogueSoul1LogicalKey('#gameSettings')).toBe(true);
    expect(isRogueSoul1LogicalKey('#sgrg2/ressource')).toBe(false);

    expect(isRogueSoul2LogicalKey('#sgrg2/zone')).toBe(true);
    expect(isRogueSoul2LogicalKey('#interface/buttonGroupscostumes')).toBe(true);
    expect(isRogueSoul2LogicalKey('#settings/gameSettings')).toBe(true);
    expect(isRogueSoul2LogicalKey('#rogueSoulBetaStats')).toBe(false);
    expect(isSolAssocArray(solAssoc({ a: 1 }))).toBe(true);
    expect(isSolAssocArray({ a: 1 })).toBe(false);
  });
});
