// LZ4 block decoder. Place files store LZ4 blocks without a frame, so the
// output size has to come from the chunk header.
export function lz4Decode(src, size) {
  const out = new Uint8Array(size);
  let i = 0;
  let o = 0;
  const bad = () => new Error('damaged LZ4 block');
  while (i < src.length) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) {
      let b;
      do {
        if (i >= src.length) throw bad();
        b = src[i++];
        lit += b;
      } while (b === 255);
    }
    if (i + lit > src.length || o + lit > size) throw bad();
    out.set(src.subarray(i, i + lit), o);
    i += lit;
    o += lit;
    if (i >= src.length) break; // the last sequence has no match part
    if (i + 2 > src.length) throw bad();
    const dist = src[i] | (src[i + 1] << 8);
    i += 2;
    if (dist === 0 || dist > o) throw bad();
    let len = (token & 15) + 4;
    if ((token & 15) === 15) {
      let b;
      do {
        if (i >= src.length) throw bad();
        b = src[i++];
        len += b;
      } while (b === 255);
    }
    if (o + len > size) throw bad();
    // Matches may overlap their own output, so copy forward byte by byte.
    if (dist >= len) {
      out.copyWithin(o, o - dist, o - dist + len);
      o += len;
    } else {
      for (let k = 0; k < len; k++, o++) out[o] = out[o - dist];
    }
  }
  if (o !== size) throw bad();
  return out;
}
