const utf8 = new TextDecoder('utf-8');

export const decodeText = (bytes) => utf8.decode(bytes);

/** Cursor over bytes. Every read checks bounds so a damaged file gives an error, not garbage. */
export class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.p = 0;
  }
  get left() {
    return this.b.length - this.p;
  }
  take(n) {
    if (n < 0 || n > this.left) throw new Error('unexpected end of data');
    const at = this.p;
    this.p += n;
    return at;
  }
  bytes(n) {
    const at = this.take(n);
    return this.b.subarray(at, at + n);
  }
  u8() { return this.b[this.take(1)]; }
  u16() { return this.v.getUint16(this.take(2), true); }
  i16() { return this.v.getInt16(this.take(2), true); }
  u32() { return this.v.getUint32(this.take(4), true); }
  i32() { return this.v.getInt32(this.take(4), true); }
  f32() { return this.v.getFloat32(this.take(4), true); }
  f64() { return this.v.getFloat64(this.take(8), true); }
  i64() { return this.v.getBigInt64(this.take(8), true); }
  blob() { return this.bytes(this.u32()); }
  text() { return decodeText(this.blob()); }
}
