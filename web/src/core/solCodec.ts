/**
 * Adobe Flash Local SharedObject (.sol) AMF0/AMF3 binary decoder,
 * AMF3 encoder, and Ruffle localStorage backup codec for Rogue Soul 1 & 2.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

export type GameId = 'rs1' | 'rs2';

export interface SolAssocArray {
  readonly __solType: 'assoc-array';
  readonly entries: Record<string, SolValue>;
}

export type SolValue =
  | undefined
  | null
  | boolean
  | number
  | string
  | Date
  | Uint8Array
  | SolAssocArray
  | SolValue[]
  | { [key: string]: SolValue };

export interface SolDocument {
  name: string;
  amfVersion: 0 | 3;
  data: Record<string, SolValue>;
}

export interface SaveBackupBundle {
  schemaVersion: 1;
  game: 'rogue-soul-1' | 'rogue-soul-2';
  exportedAt: string;
  sourcePrefix: string;
  entries: Record<string, string>;
}

export interface ParsedRuffleKey {
  prefix: string;
  logicalKey: string;
}

interface Amf3Traits {
  className: string;
  dynamic: boolean;
  externalizable: boolean;
  sealedNames: string[];
}

const SOL_MAGIC_0 = 0x00;
const SOL_MAGIC_1 = 0xbf;
const TCSO_SIGNATURE = [0x54, 0x43, 0x53, 0x4f] as const; // "TCSO"
const SOL_PADDING = [0x00, 0x04, 0x00, 0x00, 0x00, 0x00] as const;
const AMF3_INT29_MIN = -268_435_456;
const AMF3_INT29_MAX = 268_435_455;
const UTF8_DECODER = new TextDecoder('utf-8');
const UTF8_ENCODER = new TextEncoder();
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Type guard checking whether a SolValue is a tagged AMF3 associative Array wrapper.
 */
export function isSolAssocArray(value: SolValue): value is SolAssocArray {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    value instanceof Date ||
    value instanceof Uint8Array
  ) {
    return false;
  }
  const candidate = value as { __solType?: unknown; entries?: unknown };
  return (
    candidate.__solType === 'assoc-array' &&
    typeof candidate.entries === 'object' &&
    candidate.entries !== null &&
    !Array.isArray(candidate.entries)
  );
}

/**
 * Wraps a string-keyed map so encodeSol serializes it as an AS3 associative Array
 * (AMF3 marker 0x09, dense length 0, associative portion populated) rather than an Object (0x0A).
 */
export function solAssoc(entries: Record<string, SolValue>): SolAssocArray {
  return {
    __solType: 'assoc-array',
    entries,
  };
}

/**
 * Builds a sparse/1-based SolValue array of the requested length, filling unset slots
 * with undefined (encoded as AMF3 marker 0x00).
 */
export function solSparseArray(
  entries: Record<number, SolValue>,
  length?: number,
): SolValue[] {
  let maxIndex = -1;
  for (const rawKey of Object.keys(entries)) {
    const idx = Number(rawKey);
    if (Number.isInteger(idx) && idx >= 0 && idx > maxIndex) {
      maxIndex = idx;
    }
  }
  const targetLength =
    length !== undefined
      ? Math.max(0, Math.floor(length), maxIndex + 1)
      : maxIndex + 1;

  const arr: SolValue[] = new Array<SolValue>(targetLength).fill(undefined);
  for (const [rawKey, value] of Object.entries(entries)) {
    const idx = Number(rawKey);
    if (Number.isInteger(idx) && idx >= 0 && idx < targetLength) {
      arr[idx] = value;
    }
  }
  return arr;
}

/**
 * Decodes a Base64 string into a Uint8Array with strict alphabet validation.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  if (cleaned.length === 0) {
    return new Uint8Array(0);
  }
  if (cleaned.length % 4 !== 0 || !BASE64_PATTERN.test(cleaned)) {
    throw new Error('Invalid Base64 string');
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a Uint8Array into a Base64 string in chunks to avoid call-stack limits.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    return '';
  }
  const chunkSize = 8192;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    let chunk = '';
    for (let i = offset; i < end; i += 1) {
      chunk += String.fromCharCode(bytes[i]);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(''));
}

class BinaryReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private offset = 0;
  private readonly endOffset: number;

  private readonly amf3StringRefs: string[] = [];
  private readonly amf3ObjectRefs: SolValue[] = [];
  private readonly amf3TraitsRefs: Amf3Traits[] = [];
  private readonly amf0ObjectRefs: SolValue[] = [];

  constructor(bytes: Uint8Array, endOffset?: number) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.endOffset = endOffset !== undefined ? Math.min(endOffset, bytes.byteLength) : bytes.byteLength;
  }

  get remaining(): number {
    return this.endOffset - this.offset;
  }

  private ensureAvailable(count: number): void {
    if (count < 0 || this.offset + count > this.endOffset) {
      throw new Error(
        `Unexpected EOF in .sol stream at offset ${this.offset} (needed ${count} bytes, remaining ${this.remaining})`,
      );
    }
  }

  peekUint8(): number {
    this.ensureAvailable(1);
    return this.bytes[this.offset];
  }

  readUint8(): number {
    this.ensureAvailable(1);
    const val = this.bytes[this.offset];
    this.offset += 1;
    return val;
  }

  readUint16BE(): number {
    this.ensureAvailable(2);
    const val = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return val;
  }

  readInt32BE(): number {
    this.ensureAvailable(4);
    const val = this.view.getInt32(this.offset, false);
    this.offset += 4;
    return val;
  }

  readUint32BE(): number {
    this.ensureAvailable(4);
    const val = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return val;
  }

  readFloat64BE(): number {
    this.ensureAvailable(8);
    const val = this.view.getFloat64(this.offset, false);
    this.offset += 8;
    return val;
  }

  readBytes(length: number): Uint8Array {
    this.ensureAvailable(length);
    const slice = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  readUtf8(byteLength: number): string {
    this.ensureAvailable(byteLength);
    const slice = this.bytes.subarray(this.offset, this.offset + byteLength);
    this.offset += byteLength;
    return UTF8_DECODER.decode(slice);
  }

  skip(count: number): void {
    this.ensureAvailable(count);
    this.offset += count;
  }

  /**
   * Decodes an AMF3 variable-length unsigned 29-bit integer (U29).
   */
  readU29(): number {
    const b1 = this.readUint8();
    if (b1 < 0x80) {
      return b1;
    }
    const b2 = this.readUint8();
    let value = (b1 & 0x7f) << 7;
    if (b2 < 0x80) {
      return value | b2;
    }
    const b3 = this.readUint8();
    value = (value | (b2 & 0x7f)) << 7;
    if (b3 < 0x80) {
      return value | b3;
    }
    const b4 = this.readUint8();
    return (((value | (b3 & 0x7f)) << 8) | b4) >>> 0;
  }

  readAmf3String(): string {
    const header = this.readU29();
    if ((header & 1) === 0) {
      const refIdx = header >>> 1;
      if (refIdx >= this.amf3StringRefs.length) {
        throw new Error(`Invalid AMF3 string reference index ${refIdx}`);
      }
      return this.amf3StringRefs[refIdx];
    }
    const byteLength = header >>> 1;
    if (byteLength === 0) {
      // Per AMF3 specification, empty string is never added to the string ref table.
      return '';
    }
    const str = this.readUtf8(byteLength);
    this.amf3StringRefs.push(str);
    return str;
  }

  readAmf3Value(): SolValue {
    const marker = this.readUint8();
    switch (marker) {
      case 0x00:
        return undefined;
      case 0x01:
        return null;
      case 0x02:
        return false;
      case 0x03:
        return true;
      case 0x04: {
        const raw = this.readU29();
        // Sign-extend 29-bit two's complement integer.
        return (raw << 3) >> 3;
      }
      case 0x05:
        return this.readFloat64BE();
      case 0x06:
        return this.readAmf3String();
      case 0x07:
      case 0x0b: {
        // XMLDoc (0x07) or XML (0x0B)
        const header = this.readU29();
        if ((header & 1) === 0) {
          return this.getAmf3ObjectRef(header >>> 1);
        }
        const xml = this.readUtf8(header >>> 1);
        this.amf3ObjectRefs.push(xml);
        return xml;
      }
      case 0x08: {
        // Date
        const header = this.readU29();
        if ((header & 1) === 0) {
          return this.getAmf3ObjectRef(header >>> 1);
        }
        const date = new Date(this.readFloat64BE());
        this.amf3ObjectRefs.push(date);
        return date;
      }
      case 0x09:
        return this.readAmf3Array();
      case 0x0a:
        return this.readAmf3Object();
      case 0x0c: {
        // ByteArray
        const header = this.readU29();
        if ((header & 1) === 0) {
          return this.getAmf3ObjectRef(header >>> 1);
        }
        const bytes = this.readBytes(header >>> 1);
        this.amf3ObjectRefs.push(bytes);
        return bytes;
      }
      case 0x0d:
      case 0x0e:
      case 0x0f:
      case 0x10:
        return this.readAmf3Vector(marker);
      case 0x11:
        return this.readAmf3Dictionary();
      default:
        throw new Error(`Unsupported AMF3 type marker 0x${marker.toString(16).padStart(2, '0')}`);
    }
  }

  private getAmf3ObjectRef(refIdx: number): SolValue {
    if (refIdx >= this.amf3ObjectRefs.length) {
      throw new Error(`Invalid AMF3 object reference index ${refIdx}`);
    }
    return this.amf3ObjectRefs[refIdx];
  }

  private readAmf3Array(): SolValue {
    const header = this.readU29();
    if ((header & 1) === 0) {
      return this.getAmf3ObjectRef(header >>> 1);
    }
    const denseCount = header >>> 1;
    // Per AMF3 spec, empty string terminator is always 0x01 (inline length 0).
    const hasAssociativeEntries = this.peekUint8() !== 0x01;

    if (!hasAssociativeEntries) {
      // Pure dense array (including empty array []).
      const arr: SolValue[] = [];
      this.amf3ObjectRefs.push(arr);
      // Consume empty string terminator.
      this.readAmf3String();
      for (let i = 0; i < denseCount; i += 1) {
        arr.push(this.readAmf3Value());
      }
      return arr;
    }

    // Associative-only or mixed array: preserve all named keys cleanly as a plain object.
    const obj: { [key: string]: SolValue } = {};
    this.amf3ObjectRefs.push(obj);
    let key = this.readAmf3String();
    while (key !== '') {
      obj[key] = this.readAmf3Value();
      key = this.readAmf3String();
    }
    for (let i = 0; i < denseCount; i += 1) {
      obj[String(i)] = this.readAmf3Value();
    }
    return obj;
  }

  private readAmf3Object(): SolValue {
    const header = this.readU29();
    if ((header & 1) === 0) {
      return this.getAmf3ObjectRef(header >>> 1);
    }

    let traits: Amf3Traits;
    if ((header & 2) === 0) {
      const traitsIdx = header >>> 2;
      if (traitsIdx >= this.amf3TraitsRefs.length) {
        throw new Error(`Invalid AMF3 traits reference index ${traitsIdx}`);
      }
      traits = this.amf3TraitsRefs[traitsIdx];
    } else {
      const externalizable = (header & 4) !== 0;
      const dynamic = (header & 8) !== 0;
      const sealedCount = header >>> 4;
      const className = this.readAmf3String();
      const sealedNames: string[] = [];
      for (let i = 0; i < sealedCount; i += 1) {
        sealedNames.push(this.readAmf3String());
      }
      traits = { className, dynamic, externalizable, sealedNames };
      this.amf3TraitsRefs.push(traits);
    }

    if (traits.externalizable) {
      throw new Error(`Unsupported AMF3 externalizable object class "${traits.className}"`);
    }

    const obj: { [key: string]: SolValue } = {};
    this.amf3ObjectRefs.push(obj);

    for (const propName of traits.sealedNames) {
      obj[propName] = this.readAmf3Value();
    }

    if (traits.dynamic) {
      let key = this.readAmf3String();
      while (key !== '') {
        obj[key] = this.readAmf3Value();
        key = this.readAmf3String();
      }
    }

    return obj;
  }

  private readAmf3Vector(marker: 0x0d | 0x0e | 0x0f | 0x10): SolValue {
    const header = this.readU29();
    if ((header & 1) === 0) {
      return this.getAmf3ObjectRef(header >>> 1);
    }
    const count = header >>> 1;
    // Skip fixed-length flag byte.
    this.readUint8();
    if (marker === 0x10) {
      // Object vector carries element type name string.
      this.readAmf3String();
    }
    const vec: SolValue[] = [];
    this.amf3ObjectRefs.push(vec);
    for (let i = 0; i < count; i += 1) {
      if (marker === 0x0d) {
        vec.push(this.readInt32BE());
      } else if (marker === 0x0e) {
        vec.push(this.readUint32BE());
      } else if (marker === 0x0f) {
        vec.push(this.readFloat64BE());
      } else {
        vec.push(this.readAmf3Value());
      }
    }
    return vec;
  }

  private readAmf3Dictionary(): SolValue {
    const header = this.readU29();
    if ((header & 1) === 0) {
      return this.getAmf3ObjectRef(header >>> 1);
    }
    const count = header >>> 1;
    // Skip weak-keys flag byte.
    this.readUint8();
    const dict: { [key: string]: SolValue } = {};
    this.amf3ObjectRefs.push(dict);
    for (let i = 0; i < count; i += 1) {
      const key = this.readAmf3Value();
      const val = this.readAmf3Value();
      dict[String(key)] = val;
    }
    return dict;
  }

  readAmf0String(): string {
    const byteLength = this.readUint16BE();
    return this.readUtf8(byteLength);
  }

  readAmf0Value(): SolValue {
    const marker = this.readUint8();
    switch (marker) {
      case 0x00:
        return this.readFloat64BE();
      case 0x01:
        return this.readUint8() !== 0;
      case 0x02:
        return this.readAmf0String();
      case 0x03:
        return this.readAmf0Object();
      case 0x05:
        return null;
      case 0x06:
      case 0x0d:
        return undefined;
      case 0x07: {
        const refIdx = this.readUint16BE();
        if (refIdx >= this.amf0ObjectRefs.length) {
          throw new Error(`Invalid AMF0 object reference index ${refIdx}`);
        }
        return this.amf0ObjectRefs[refIdx];
      }
      case 0x08: {
        // ECMA Array: 4-byte associative count hint followed by object-style pairs
        this.skip(4);
        return this.readAmf0Object();
      }
      case 0x0a: {
        // Strict Array
        const count = this.readUint32BE();
        const arr: SolValue[] = [];
        this.amf0ObjectRefs.push(arr);
        for (let i = 0; i < count; i += 1) {
          arr.push(this.readAmf0Value());
        }
        return arr;
      }
      case 0x0b: {
        // Date: 8-byte ms + 2-byte timezone offset
        const ms = this.readFloat64BE();
        this.skip(2);
        return new Date(ms);
      }
      case 0x0c:
      case 0x0f: {
        // Long String / XML Document
        const len = this.readUint32BE();
        return this.readUtf8(len);
      }
      case 0x10: {
        // Typed Object
        this.readAmf0String();
        return this.readAmf0Object();
      }
      case 0x11:
        // AVM+ Object (switch to AMF3)
        return this.readAmf3Value();
      default:
        throw new Error(`Unsupported AMF0 type marker 0x${marker.toString(16).padStart(2, '0')}`);
    }
  }

  private readAmf0Object(): { [key: string]: SolValue } {
    const obj: { [key: string]: SolValue } = {};
    this.amf0ObjectRefs.push(obj);
    while (true) {
      const key = this.readAmf0String();
      if (key.length === 0 && this.peekUint8() === 0x09) {
        this.readUint8();
        break;
      }
      obj[key] = this.readAmf0Value();
    }
    return obj;
  }
}

/**
 * Decodes an Adobe Flash SharedObject (.sol) binary payload (AMF0 or AMF3).
 */
export function decodeSol(bytes: Uint8Array): SolDocument {
  if (bytes.byteLength < 16) {
    throw new Error(`Invalid .sol file: too short (${bytes.byteLength} bytes)`);
  }
  if (bytes[0] !== SOL_MAGIC_0 || bytes[1] !== SOL_MAGIC_1) {
    throw new Error(
      `Invalid .sol magic bytes: expected 0x00 0xBF, got 0x${bytes[0].toString(16)} 0x${bytes[1].toString(16)}`,
    );
  }

  const headerView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const bodyLength = headerView.getUint32(2, false);
  const declaredEnd = 6 + bodyLength;
  if (declaredEnd > bytes.byteLength || declaredEnd < 16) {
    throw new Error(
      `Invalid .sol body length ${bodyLength} for buffer of ${bytes.byteLength} bytes`,
    );
  }

  for (let i = 0; i < TCSO_SIGNATURE.length; i += 1) {
    if (bytes[6 + i] !== TCSO_SIGNATURE[i]) {
      throw new Error('Invalid .sol signature: expected "TCSO"');
    }
  }

  const reader = new BinaryReader(bytes, declaredEnd);
  // Skip magic (2) + bodyLength (4) + "TCSO" (4) + 6 padding bytes (00 04 00 00 00 00)
  reader.skip(16);

  const nameLength = reader.readUint16BE();
  const name = reader.readUtf8(nameLength);
  const versionRaw = reader.readUint32BE();

  if (versionRaw !== 0 && versionRaw !== 3) {
    throw new Error(`Unsupported .sol AMF version: ${versionRaw}`);
  }
  const amfVersion: 0 | 3 = versionRaw;

  const data: Record<string, SolValue> = {};
  while (reader.remaining > 0) {
    const key = amfVersion === 3 ? reader.readAmf3String() : reader.readAmf0String();
    const value = amfVersion === 3 ? reader.readAmf3Value() : reader.readAmf0Value();
    const trailer = reader.readUint8();
    if (trailer !== 0x00) {
      throw new Error(
        `Invalid .sol property trailer for "${key}": expected 0x00, got 0x${trailer.toString(16)}`,
      );
    }
    data[key] = value;
  }

  return { name, amfVersion, data };
}

class BinaryWriter {
  private readonly bytes: number[] = [];
  private readonly scratch = new ArrayBuffer(8);
  private readonly scratchView = new DataView(this.scratch);
  private readonly scratchBytes = new Uint8Array(this.scratch);

  private readonly amf3StringTable = new Map<string, number>();
  private amf3StringCount = 0;
  private readonly activeObjects = new Set<object>();

  writeUint8(value: number): void {
    this.bytes.push(value & 0xff);
  }

  writeUint16BE(value: number): void {
    this.bytes.push((value >>> 8) & 0xff, value & 0xff);
  }

  writeUint32BE(value: number): void {
    this.scratchView.setUint32(0, value >>> 0, false);
    for (let i = 0; i < 4; i += 1) {
      this.bytes.push(this.scratchBytes[i]);
    }
  }

  writeFloat64BE(value: number): void {
    this.scratchView.setFloat64(0, value, false);
    for (let i = 0; i < 8; i += 1) {
      this.bytes.push(this.scratchBytes[i]);
    }
  }

  writeBytes(data: Uint8Array | readonly number[]): void {
    for (let i = 0; i < data.length; i += 1) {
      this.bytes.push(data[i] & 0xff);
    }
  }

  /**
   * Encodes an AMF3 variable-length unsigned 29-bit integer (U29) in 1..4 bytes.
   */
  writeU29(value: number): void {
    const u = value & 0x1fffffff;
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

  /**
   * Writes an AMF3 UTF-8-vr string using the shared string reference table.
   * Per AMF3 specification, the empty string is always written inline as 0x01
   * and is never added to the string reference table.
   */
  writeAmf3String(str: string): void {
    if (str.length === 0) {
      this.writeUint8(0x01);
      return;
    }
    const existingRef = this.amf3StringTable.get(str);
    if (existingRef !== undefined) {
      this.writeU29(existingRef << 1);
      return;
    }
    const encoded = UTF8_ENCODER.encode(str);
    if (encoded.length > 0x0fffffff) {
      throw new Error(`AMF3 string exceeds maximum byte length (${encoded.length} bytes)`);
    }
    this.amf3StringTable.set(str, this.amf3StringCount);
    this.amf3StringCount += 1;
    this.writeU29((encoded.length << 1) | 1);
    this.writeBytes(encoded);
  }

  writeAmf3Value(value: SolValue): void {
    if (value === undefined) {
      this.writeUint8(0x00);
      return;
    }
    if (value === null) {
      this.writeUint8(0x01);
      return;
    }
    if (typeof value === 'boolean') {
      this.writeUint8(value ? 0x03 : 0x02);
      return;
    }
    if (typeof value === 'number') {
      if (
        Number.isInteger(value) &&
        value >= AMF3_INT29_MIN &&
        value <= AMF3_INT29_MAX &&
        !Object.is(value, -0)
      ) {
        this.writeUint8(0x04);
        this.writeU29(value & 0x1fffffff);
      } else {
        this.writeUint8(0x05);
        this.writeFloat64BE(value);
      }
      return;
    }
    if (typeof value === 'string') {
      this.writeUint8(0x06);
      this.writeAmf3String(value);
      return;
    }
    if (value instanceof Date) {
      this.writeUint8(0x08);
      this.writeU29(1);
      this.writeFloat64BE(value.getTime());
      return;
    }
    if (value instanceof Uint8Array) {
      if (value.byteLength > 0x0fffffff) {
        throw new Error(`AMF3 ByteArray exceeds maximum byte length (${value.byteLength} bytes)`);
      }
      this.writeUint8(0x0c);
      this.writeU29((value.byteLength << 1) | 1);
      this.writeBytes(value);
      return;
    }
    if (isSolAssocArray(value)) {
      this.writeAmf3AssocArray(value.entries);
      return;
    }
    if (Array.isArray(value)) {
      this.writeAmf3DenseArray(value);
      return;
    }
    if (typeof value === 'object') {
      this.writeAmf3DynamicObject(value);
      return;
    }
    throw new Error(`Unsupported AMF3 value type: ${typeof value}`);
  }

  private writeAmf3AssocArray(entries: Record<string, SolValue>): void {
    if (this.activeObjects.has(entries)) {
      throw new Error('Circular reference detected while encoding AMF3 associative array');
    }
    this.activeObjects.add(entries);
    try {
      this.writeUint8(0x09);
      // Inline array with dense length 0: (0 << 1) | 1 = 0x01
      this.writeU29(1);
      for (const [key, val] of Object.entries(entries)) {
        if (key.length === 0) {
          throw new Error('AMF3 associative array cannot contain an empty string key');
        }
        this.writeAmf3String(key);
        this.writeAmf3Value(val);
      }
      // Empty string terminates the associative portion
      this.writeUint8(0x01);
    } finally {
      this.activeObjects.delete(entries);
    }
  }

  private writeAmf3DenseArray(arr: readonly SolValue[]): void {
    if (this.activeObjects.has(arr)) {
      throw new Error('Circular reference detected while encoding AMF3 array');
    }
    if (arr.length > 0x0fffffff) {
      throw new Error(`AMF3 array length exceeds U29 capacity (${arr.length})`);
    }
    this.activeObjects.add(arr);
    try {
      this.writeUint8(0x09);
      this.writeU29((arr.length << 1) | 1);
      // Empty associative portion
      this.writeUint8(0x01);
      for (let i = 0; i < arr.length; i += 1) {
        this.writeAmf3Value(arr[i]);
      }
    } finally {
      this.activeObjects.delete(arr);
    }
  }

  private writeAmf3DynamicObject(obj: Record<string, SolValue>): void {
    if (this.activeObjects.has(obj)) {
      throw new Error('Circular reference detected while encoding AMF3 object');
    }
    this.activeObjects.add(obj);
    try {
      this.writeUint8(0x0a);
      // 0x0B = inline object (1) | inline traits (2) | not externalizable (0) | dynamic (8) | 0 sealed props
      this.writeU29(0x0b);
      // Empty class name (anonymous dynamic Object)
      this.writeUint8(0x01);
      for (const [key, val] of Object.entries(obj)) {
        if (key.length === 0) {
          throw new Error('AMF3 dynamic object cannot contain an empty string key');
        }
        this.writeAmf3String(key);
        this.writeAmf3Value(val);
      }
      // Empty string terminates dynamic properties
      this.writeUint8(0x01);
    } finally {
      this.activeObjects.delete(obj);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

/**
 * Encodes a SolDocument into an Adobe Flash SharedObject (.sol) AMF3 binary payload.
 * Mirrors the exact TCSO envelope and AMF3 string reference sharing used by Flash Player and Ruffle.
 */
export function encodeSol(doc: SolDocument): Uint8Array {
  if (doc.amfVersion !== 3) {
    throw new Error(`Unsupported .sol encoding AMF version: ${doc.amfVersion} (only AMF3 is supported)`);
  }

  const nameBytes = UTF8_ENCODER.encode(doc.name);
  if (nameBytes.length > 0xffff) {
    throw new Error(`SharedObject name exceeds 65535 UTF-8 bytes (${nameBytes.length} bytes)`);
  }

  const body = new BinaryWriter();
  body.writeBytes(TCSO_SIGNATURE);
  body.writeBytes(SOL_PADDING);
  body.writeUint16BE(nameBytes.length);
  body.writeBytes(nameBytes);
  body.writeUint32BE(3);

  for (const [key, value] of Object.entries(doc.data)) {
    body.writeAmf3String(key);
    body.writeAmf3Value(value);
    // Mandatory 0x00 trailing padding byte after every top-level .sol property
    body.writeUint8(0x00);
  }

  const bodyBytes = body.toUint8Array();
  const output = new Uint8Array(6 + bodyBytes.length);
  output[0] = SOL_MAGIC_0;
  output[1] = SOL_MAGIC_1;
  new DataView(output.buffer).setUint32(2, bodyBytes.length, false);
  output.set(bodyBytes, 6);
  return output;
}

/**
 * Checks whether a canonical logical SharedObject suffix belongs to Rogue Soul 1.
 * Covers all 47 RS1 game SharedObjects: #rogueSoulBetaStats, #rogueSoulBetaInfo,
 * #gameSettings, and all 44 #award* progress SharedObjects (including #awardGoldFigther).
 */
export function isRogueSoul1LogicalKey(logicalKey: string): boolean {
  return (
    logicalKey === '#rogueSoulBetaStats' ||
    logicalKey === '#rogueSoulBetaInfo' ||
    logicalKey === '#gameSettings' ||
    (logicalKey.startsWith('#award') && logicalKey.length > '#award'.length)
  );
}

/**
 * Checks whether a canonical logical SharedObject suffix belongs to Rogue Soul 2.
 */
export function isRogueSoul2LogicalKey(logicalKey: string): boolean {
  return (
    logicalKey.startsWith('#sgrg2/') ||
    logicalKey === '#settings/gameSettings' ||
    logicalKey.startsWith('#interface/buttonGroups')
  );
}

function isLogicalKeyForGame(logicalKey: string, gameId: GameId): boolean {
  return gameId === 'rs1'
    ? isRogueSoul1LogicalKey(logicalKey)
    : isRogueSoul2LogicalKey(logicalKey);
}

function gameIdToBundleGame(gameId: GameId): 'rogue-soul-1' | 'rogue-soul-2' {
  return gameId === 'rs1' ? 'rogue-soul-1' : 'rogue-soul-2';
}

/**
 * Parses a Ruffle localStorage key into its SWF storage prefix and logical suffix.
 * Example: "127.0.0.1/game/rogue-soul-2-game.swf/#sgrg2/ressource"
 *   -> { prefix: "127.0.0.1/game/rogue-soul-2-game.swf/", logicalKey: "#sgrg2/ressource" }
 */
export function parseRuffleStorageKey(
  fullKey: string,
  gameId: GameId = 'rs2',
): ParsedRuffleKey | null {
  const hashIndex = fullKey.indexOf('#');
  if (hashIndex < 0) {
    return null;
  }
  const logicalKey = fullKey.slice(hashIndex);
  if (!isLogicalKeyForGame(logicalKey, gameId)) {
    return null;
  }
  return {
    prefix: fullKey.slice(0, hashIndex),
    logicalKey,
  };
}

/**
 * Normalizes a Ruffle storage prefix to end with '/' when non-empty.
 */
export function normalizeStoragePrefix(prefix: string): string {
  const trimmed = prefix.trim();
  if (trimmed.length === 0) {
    return '';
  }
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * Exports all Rogue Soul 1 or Rogue Soul 2 Ruffle SharedObject entries from Storage
 * into a versioned JSON bundle. Defaults to Rogue Soul 2 ('rs2') for backward compatibility.
 */
export function exportRuffleSaveBundle(
  storage: Pick<Storage, 'length' | 'key' | 'getItem'>,
  swfPathMatch?: string,
  gameId: GameId = 'rs2',
): SaveBackupBundle {
  const allMatched: Array<{ prefix: string; logicalKey: string; value: string }> = [];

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
    allMatched.push({
      prefix: parsed.prefix,
      logicalKey: parsed.logicalKey,
      value: rawValue,
    });
  }

  let selected = allMatched;
  if (swfPathMatch && swfPathMatch.trim().length > 0) {
    const matchNeedle = swfPathMatch.trim().toLowerCase();
    const filtered = allMatched.filter((entry) =>
      entry.prefix.toLowerCase().includes(matchNeedle),
    );
    if (filtered.length > 0) {
      selected = filtered;
    }
  }

  const entries: Record<string, string> = {};
  let sourcePrefix = '';
  for (const item of selected) {
    if (sourcePrefix === '') {
      sourcePrefix = item.prefix;
    }
    entries[item.logicalKey] = item.value;
  }

  return {
    schemaVersion: 1,
    game: gameIdToBundleGame(gameId),
    exportedAt: new Date().toISOString(),
    sourcePrefix,
    entries,
  };
}

/**
 * Strictly validates a backup bundle, ensuring every entry has valid logical key, Base64,
 * and decodable .sol binary structure before any storage mutation.
 */
export function validateSaveBackupBundle(
  bundle: unknown,
  expectedGameId?: GameId,
): SaveBackupBundle {
  if (typeof bundle !== 'object' || bundle === null || Array.isArray(bundle)) {
    throw new Error('Save backup bundle must be a JSON object');
  }
  const candidate = bundle as Record<string, unknown>;
  if (candidate.schemaVersion !== 1) {
    throw new Error(`Unsupported save backup schemaVersion: ${String(candidate.schemaVersion)}`);
  }

  let resolvedGameId: GameId;
  if (expectedGameId !== undefined) {
    const expectedGame = gameIdToBundleGame(expectedGameId);
    if (candidate.game !== expectedGame) {
      throw new Error(
        `Save backup game mismatch: expected "${expectedGame}", got "${String(candidate.game)}"`,
      );
    }
    resolvedGameId = expectedGameId;
  } else if (candidate.game === 'rogue-soul-1') {
    resolvedGameId = 'rs1';
  } else if (candidate.game === 'rogue-soul-2') {
    resolvedGameId = 'rs2';
  } else {
    throw new Error(
      `Save backup game mismatch: expected "rogue-soul-1" or "rogue-soul-2", got "${String(candidate.game)}"`,
    );
  }

  if (
    typeof candidate.entries !== 'object' ||
    candidate.entries === null ||
    Array.isArray(candidate.entries)
  ) {
    throw new Error('Save backup bundle is missing an entries object');
  }

  const rawEntries = candidate.entries as Record<string, unknown>;
  const keys = Object.keys(rawEntries);
  if (keys.length === 0) {
    throw new Error('Save backup bundle contains no SharedObject entries');
  }

  const validatedEntries: Record<string, string> = {};
  for (const logicalKey of keys) {
    if (!isLogicalKeyForGame(logicalKey, resolvedGameId)) {
      throw new Error(`Disallowed SharedObject key in backup bundle: "${logicalKey}"`);
    }
    const rawValue = rawEntries[logicalKey];
    if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
      throw new Error(`Invalid Base64 payload for key "${logicalKey}"`);
    }
    const bytes = base64ToBytes(rawValue);
    // Validate full .sol magic, header, and AMF payload before allowing import.
    decodeSol(bytes);
    validatedEntries[logicalKey] = rawValue;
  }

  return {
    schemaVersion: 1,
    game: gameIdToBundleGame(resolvedGameId),
    exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : '',
    sourcePrefix: typeof candidate.sourcePrefix === 'string' ? candidate.sourcePrefix : '',
    entries: validatedEntries,
  };
}

/**
 * Validates and imports a SaveBackupBundle into Ruffle localStorage under targetPrefix.
 * Throws without mutating storage if validation fails.
 */
export function importRuffleSaveBundle(
  storage: Pick<Storage, 'setItem' | 'removeItem' | 'length' | 'key'>,
  bundle: SaveBackupBundle,
  targetPrefix: string,
  expectedGameId?: GameId,
): number {
  const validated = validateSaveBackupBundle(bundle, expectedGameId);
  const normalizedPrefix = normalizeStoragePrefix(targetPrefix);
  const entries = Object.entries(validated.entries);

  for (const [logicalKey, rawBase64] of entries) {
    storage.setItem(`${normalizedPrefix}${logicalKey}`, rawBase64);
  }
  return entries.length;
}

/**
 * Removes Rogue Soul 1 or Rogue Soul 2 Ruffle SharedObject entries from Storage.
 * By default clears game saves while preserving settings (#gameSettings for RS1,
 * #settings/gameSettings for RS2). Set includeSettings=true to also remove settings.
 */
export function clearRuffleGameSaves(
  storage: Pick<Storage, 'length' | 'key' | 'removeItem'>,
  includeSettings = false,
  gameId: GameId = 'rs2',
): number {
  const keysToRemove: string[] = [];
  const settingsKey = gameId === 'rs1' ? '#gameSettings' : '#settings/gameSettings';

  for (let i = 0; i < storage.length; i += 1) {
    const fullKey = storage.key(i);
    if (fullKey === null) {
      continue;
    }
    const parsed = parseRuffleStorageKey(fullKey, gameId);
    if (parsed === null) {
      continue;
    }
    if (parsed.logicalKey === settingsKey && !includeSettings) {
      continue;
    }
    keysToRemove.push(fullKey);
  }

  for (const fullKey of keysToRemove) {
    storage.removeItem(fullKey);
  }
  return keysToRemove.length;
}
