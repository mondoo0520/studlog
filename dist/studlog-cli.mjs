#!/usr/bin/env node

// bin/studlog.js
import { readFileSync } from "node:fs";

// node_modules/fzstd/esm/index.mjs
var ab = ArrayBuffer;
var u8 = Uint8Array;
var u16 = Uint16Array;
var i16 = Int16Array;
var i32 = Int32Array;
var slc = function(v, s, e) {
  if (u8.prototype.slice)
    return u8.prototype.slice.call(v, s, e);
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  var n = new u8(e - s);
  n.set(v.subarray(s, e));
  return n;
};
var fill = function(v, n, s, e) {
  if (u8.prototype.fill)
    return u8.prototype.fill.call(v, n, s, e);
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  for (; s < e; ++s)
    v[s] = n;
  return v;
};
var cpw = function(v, t, s, e) {
  if (u8.prototype.copyWithin)
    return u8.prototype.copyWithin.call(v, t, s, e);
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  while (s < e) {
    v[t++] = v[s++];
  }
};
var ec = [
  "invalid zstd data",
  "window size too large (>2046MB)",
  "invalid block type",
  "FSE accuracy too high",
  "match distance too far back",
  "unexpected EOF"
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var rb = function(d, b, n) {
  var i = 0, o = 0;
  for (; i < n; ++i)
    o |= d[b++] << (i << 3);
  return o;
};
var b4 = function(d, b) {
  return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
};
var rzfh = function(dat, w) {
  var n3 = dat[0] | dat[1] << 8 | dat[2] << 16;
  if (n3 == 3126568 && dat[3] == 253) {
    var flg = dat[4];
    var ss = flg >> 5 & 1, cc = flg >> 2 & 1, df = flg & 3, fcf = flg >> 6;
    if (flg & 8)
      err(0);
    var bt = 6 - ss;
    var db = df == 3 ? 4 : df;
    var di = rb(dat, bt, db);
    bt += db;
    var fsb = fcf ? 1 << fcf : ss;
    var fss = rb(dat, bt, fsb) + (fcf == 1 && 256);
    var ws = fss;
    if (!ss) {
      var wb = 1 << 10 + (dat[5] >> 3);
      ws = wb + (wb >> 3) * (dat[5] & 7);
    }
    if (ws > 2145386496)
      err(1);
    var buf = new u8((w == 1 ? fss || ws : w ? 0 : ws) + 12);
    buf[0] = 1, buf[4] = 4, buf[8] = 8;
    return {
      b: bt + fsb,
      y: 0,
      l: 0,
      d: di,
      w: w && w != 1 ? w : buf.subarray(12),
      e: ws,
      o: new i32(buf.buffer, 0, 3),
      u: fss,
      c: cc,
      m: Math.min(131072, ws)
    };
  } else if ((n3 >> 4 | dat[3] << 20) == 25481893) {
    return b4(dat, 4) + 8;
  }
  err(0);
};
var msb = function(val) {
  var bits2 = 0;
  for (; 1 << bits2 <= val; ++bits2)
    ;
  return bits2 - 1;
};
var rfse = function(dat, bt, mal) {
  var tpos = (bt << 3) + 4;
  var al = (dat[bt] & 15) + 5;
  if (al > mal)
    err(3);
  var sz = 1 << al;
  var probs = sz, sym = -1, re = -1, i = -1, ht = sz;
  var buf = new ab(512 + (sz << 2));
  var freq = new i16(buf, 0, 256);
  var dstate = new u16(buf, 0, 256);
  var nstate = new u16(buf, 512, sz);
  var bb1 = 512 + (sz << 1);
  var syms = new u8(buf, bb1, sz);
  var nbits = new u8(buf, bb1 + sz);
  while (sym < 255 && probs > 0) {
    var bits2 = msb(probs + 1);
    var cbt = tpos >> 3;
    var msk = (1 << bits2 + 1) - 1;
    var val = (dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (tpos & 7) & msk;
    var msk1fb = (1 << bits2) - 1;
    var msv = msk - probs - 1;
    var sval = val & msk1fb;
    if (sval < msv)
      tpos += bits2, val = sval;
    else {
      tpos += bits2 + 1;
      if (val > msk1fb)
        val -= msv;
    }
    freq[++sym] = --val;
    if (val == -1) {
      probs += val;
      syms[--ht] = sym;
    } else
      probs -= val;
    if (!val) {
      do {
        var rbt = tpos >> 3;
        re = (dat[rbt] | dat[rbt + 1] << 8) >> (tpos & 7) & 3;
        tpos += 2;
        sym += re;
      } while (re == 3);
    }
  }
  if (sym > 255 || probs)
    err(0);
  var sympos = 0;
  var sstep = (sz >> 1) + (sz >> 3) + 3;
  var smask = sz - 1;
  for (var s = 0; s <= sym; ++s) {
    var sf = freq[s];
    if (sf < 1) {
      dstate[s] = -sf;
      continue;
    }
    for (i = 0; i < sf; ++i) {
      syms[sympos] = s;
      do {
        sympos = sympos + sstep & smask;
      } while (sympos >= ht);
    }
  }
  if (sympos)
    err(0);
  for (i = 0; i < sz; ++i) {
    var ns = dstate[syms[i]]++;
    var nb = nbits[i] = al - msb(ns);
    nstate[i] = (ns << nb) - sz;
  }
  return [tpos + 7 >> 3, {
    b: al,
    s: syms,
    n: nbits,
    t: nstate
  }];
};
var rhu = function(dat, bt) {
  var i = 0, wc = -1;
  var buf = new u8(292), hb = dat[bt];
  var hw = buf.subarray(0, 256);
  var rc = buf.subarray(256, 268);
  var ri = new u16(buf.buffer, 268);
  if (hb < 128) {
    var _a = rfse(dat, bt + 1, 6), ebt = _a[0], fdt = _a[1];
    bt += hb;
    var epos = ebt << 3;
    var lb = dat[bt];
    if (!lb)
      err(0);
    var st1 = 0, st2 = 0, btr1 = fdt.b, btr2 = btr1;
    var fpos = (++bt << 3) - 8 + msb(lb);
    for (; ; ) {
      fpos -= btr1;
      if (fpos < epos)
        break;
      var cbt = fpos >> 3;
      st1 += (dat[cbt] | dat[cbt + 1] << 8) >> (fpos & 7) & (1 << btr1) - 1;
      hw[++wc] = fdt.s[st1];
      fpos -= btr2;
      if (fpos < epos)
        break;
      cbt = fpos >> 3;
      st2 += (dat[cbt] | dat[cbt + 1] << 8) >> (fpos & 7) & (1 << btr2) - 1;
      hw[++wc] = fdt.s[st2];
      btr1 = fdt.n[st1];
      st1 = fdt.t[st1];
      btr2 = fdt.n[st2];
      st2 = fdt.t[st2];
    }
    if (++wc > 255)
      err(0);
  } else {
    wc = hb - 127;
    for (; i < wc; i += 2) {
      var byte2 = dat[++bt];
      hw[i] = byte2 >> 4;
      hw[i + 1] = byte2 & 15;
    }
    ++bt;
  }
  var wes = 0;
  for (i = 0; i < wc; ++i) {
    var wt = hw[i];
    if (wt > 11)
      err(0);
    wes += wt && 1 << wt - 1;
  }
  var mb = msb(wes) + 1;
  var ts = 1 << mb;
  var rem = ts - wes;
  if (rem & rem - 1)
    err(0);
  hw[wc++] = msb(rem) + 1;
  for (i = 0; i < wc; ++i) {
    var wt = hw[i];
    ++rc[hw[i] = wt && mb + 1 - wt];
  }
  var hbuf = new u8(ts << 1);
  var syms = hbuf.subarray(0, ts), nb = hbuf.subarray(ts);
  ri[mb] = 0;
  for (i = mb; i > 0; --i) {
    var pv = ri[i];
    fill(nb, i, pv, ri[i - 1] = pv + rc[i] * (1 << mb - i));
  }
  if (ri[0] != ts)
    err(0);
  for (i = 0; i < wc; ++i) {
    var bits2 = hw[i];
    if (bits2) {
      var code = ri[bits2];
      fill(syms, i, code, ri[bits2] = code + (1 << mb - bits2));
    }
  }
  return [bt, {
    n: nb,
    b: mb,
    s: syms
  }];
};
var dllt = rfse(/* @__PURE__ */ new u8([
  81,
  16,
  99,
  140,
  49,
  198,
  24,
  99,
  12,
  33,
  196,
  24,
  99,
  102,
  102,
  134,
  70,
  146,
  4
]), 0, 6)[1];
var dmlt = rfse(/* @__PURE__ */ new u8([
  33,
  20,
  196,
  24,
  99,
  140,
  33,
  132,
  16,
  66,
  8,
  33,
  132,
  16,
  66,
  8,
  33,
  68,
  68,
  68,
  68,
  68,
  68,
  68,
  68,
  36,
  9
]), 0, 6)[1];
var doct = rfse(/* @__PURE__ */ new u8([
  32,
  132,
  16,
  66,
  102,
  70,
  68,
  68,
  68,
  68,
  36,
  73,
  2
]), 0, 5)[1];
var b2bl = function(b, s) {
  var len = b.length, bl = new i32(len);
  for (var i = 0; i < len; ++i) {
    bl[i] = s;
    s += 1 << b[i];
  }
  return bl;
};
var llb = /* @__PURE__ */ new u8((/* @__PURE__ */ new i32([
  0,
  0,
  0,
  0,
  16843009,
  50528770,
  134678020,
  202050057,
  269422093
])).buffer, 0, 36);
var llbl = /* @__PURE__ */ b2bl(llb, 0);
var mlb = /* @__PURE__ */ new u8((/* @__PURE__ */ new i32([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  16843009,
  50528770,
  117769220,
  185207048,
  252579084,
  16
])).buffer, 0, 53);
var mlbl = /* @__PURE__ */ b2bl(mlb, 3);
var dhu = function(dat, out, hu) {
  var len = dat.length, ss = out.length, lb = dat[len - 1], msk = (1 << hu.b) - 1, eb = -hu.b;
  if (!lb)
    err(0);
  var st = 0, btr = hu.b, pos = (len << 3) - 8 + msb(lb) - btr, i = -1;
  for (; pos > eb && i < ss; ) {
    var cbt = pos >> 3;
    var val = (dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (pos & 7);
    st = (st << btr | val) & msk;
    out[++i] = hu.s[st];
    pos -= btr = hu.n[st];
  }
  if (pos != eb || i + 1 != ss)
    err(0);
};
var dhu4 = function(dat, out, hu) {
  var bt = 6;
  var ss = out.length, sz1 = ss + 3 >> 2, sz2 = sz1 << 1, sz3 = sz1 + sz2;
  dhu(dat.subarray(bt, bt += dat[0] | dat[1] << 8), out.subarray(0, sz1), hu);
  dhu(dat.subarray(bt, bt += dat[2] | dat[3] << 8), out.subarray(sz1, sz2), hu);
  dhu(dat.subarray(bt, bt += dat[4] | dat[5] << 8), out.subarray(sz2, sz3), hu);
  dhu(dat.subarray(bt), out.subarray(sz3), hu);
};
var rzb = function(dat, st, out) {
  var _a;
  var bt = st.b;
  var b0 = dat[bt], btype = b0 >> 1 & 3;
  st.l = b0 & 1;
  var sz = b0 >> 3 | dat[bt + 1] << 5 | dat[bt + 2] << 13;
  var ebt = (bt += 3) + sz;
  if (btype == 1) {
    if (bt >= dat.length)
      return;
    st.b = bt + 1;
    if (out) {
      fill(out, dat[bt], st.y, st.y += sz);
      return out;
    }
    return fill(new u8(sz), dat[bt]);
  }
  if (ebt > dat.length)
    return;
  if (btype == 0) {
    st.b = ebt;
    if (out) {
      out.set(dat.subarray(bt, ebt), st.y);
      st.y += sz;
      return out;
    }
    return slc(dat, bt, ebt);
  }
  if (btype == 2) {
    var b3 = dat[bt], lbt = b3 & 3, sf = b3 >> 2 & 3;
    var lss = b3 >> 4, lcs = 0, s4 = 0;
    if (lbt < 2) {
      if (sf & 1)
        lss |= dat[++bt] << 4 | (sf & 2 && dat[++bt] << 12);
      else
        lss = b3 >> 3;
    } else {
      s4 = sf;
      if (sf < 2)
        lss |= (dat[++bt] & 63) << 4, lcs = dat[bt] >> 6 | dat[++bt] << 2;
      else if (sf == 2)
        lss |= dat[++bt] << 4 | (dat[++bt] & 3) << 12, lcs = dat[bt] >> 2 | dat[++bt] << 6;
      else
        lss |= dat[++bt] << 4 | (dat[++bt] & 63) << 12, lcs = dat[bt] >> 6 | dat[++bt] << 2 | dat[++bt] << 10;
    }
    ++bt;
    var buf = out ? out.subarray(st.y, st.y + st.m) : new u8(st.m);
    var spl = buf.length - lss;
    if (lbt == 0)
      buf.set(dat.subarray(bt, bt += lss), spl);
    else if (lbt == 1)
      fill(buf, dat[bt++], spl);
    else {
      var hu = st.h;
      if (lbt == 2) {
        var hud = rhu(dat, bt);
        lcs += bt - (bt = hud[0]);
        st.h = hu = hud[1];
      } else if (!hu)
        err(0);
      (s4 ? dhu4 : dhu)(dat.subarray(bt, bt += lcs), buf.subarray(spl), hu);
    }
    var ns = dat[bt++];
    if (ns) {
      if (ns == 255)
        ns = (dat[bt++] | dat[bt++] << 8) + 32512;
      else if (ns > 127)
        ns = ns - 128 << 8 | dat[bt++];
      var scm = dat[bt++];
      if (scm & 3)
        err(0);
      var dts = [dmlt, doct, dllt];
      for (var i = 2; i > -1; --i) {
        var md = scm >> (i << 1) + 2 & 3;
        if (md == 1) {
          var rbuf = new u8([0, 0, dat[bt++]]);
          dts[i] = {
            s: rbuf.subarray(2, 3),
            n: rbuf.subarray(0, 1),
            t: new u16(rbuf.buffer, 0, 1),
            b: 0
          };
        } else if (md == 2) {
          _a = rfse(dat, bt, 9 - (i & 1)), bt = _a[0], dts[i] = _a[1];
        } else if (md == 3) {
          if (!st.t)
            err(0);
          dts[i] = st.t[i];
        }
      }
      var _b = st.t = dts, mlt = _b[0], oct = _b[1], llt = _b[2];
      var lb = dat[ebt - 1];
      if (!lb)
        err(0);
      var spos = (ebt << 3) - 8 + msb(lb) - llt.b, cbt = spos >> 3, oubt = 0;
      var lst = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << llt.b) - 1;
      cbt = (spos -= oct.b) >> 3;
      var ost = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << oct.b) - 1;
      cbt = (spos -= mlt.b) >> 3;
      var mst = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << mlt.b) - 1;
      for (++ns; --ns; ) {
        var llc = llt.s[lst];
        var lbtr = llt.n[lst];
        var mlc = mlt.s[mst];
        var mbtr = mlt.n[mst];
        var ofc = oct.s[ost];
        var obtr = oct.n[ost];
        cbt = (spos -= ofc) >> 3;
        var ofp = 1 << ofc;
        var off = ofp + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16 | dat[cbt + 3] << 24) >>> (spos & 7) & ofp - 1);
        cbt = (spos -= mlb[mlc]) >> 3;
        var ml = mlbl[mlc] + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (spos & 7) & (1 << mlb[mlc]) - 1);
        cbt = (spos -= llb[llc]) >> 3;
        var ll = llbl[llc] + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (spos & 7) & (1 << llb[llc]) - 1);
        cbt = (spos -= lbtr) >> 3;
        lst = llt.t[lst] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << lbtr) - 1);
        cbt = (spos -= mbtr) >> 3;
        mst = mlt.t[mst] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << mbtr) - 1);
        cbt = (spos -= obtr) >> 3;
        ost = oct.t[ost] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << obtr) - 1);
        if (off > 3) {
          st.o[2] = st.o[1];
          st.o[1] = st.o[0];
          st.o[0] = off -= 3;
        } else {
          var idx = off - (ll != 0);
          if (idx) {
            off = idx == 3 ? st.o[0] - 1 : st.o[idx];
            if (idx > 1)
              st.o[2] = st.o[1];
            st.o[1] = st.o[0];
            st.o[0] = off;
          } else
            off = st.o[0];
        }
        for (var i = 0; i < ll; ++i) {
          buf[oubt + i] = buf[spl + i];
        }
        oubt += ll, spl += ll;
        var stin = oubt - off;
        if (stin < 0) {
          var len = -stin;
          var bs = st.e + stin;
          if (len > ml)
            len = ml;
          for (var i = 0; i < len; ++i) {
            buf[oubt + i] = st.w[bs + i];
          }
          oubt += len, ml -= len, stin = 0;
        }
        for (var i = 0; i < ml; ++i) {
          buf[oubt + i] = buf[stin + i];
        }
        oubt += ml;
      }
      if (oubt != spl) {
        while (spl < buf.length) {
          buf[oubt++] = buf[spl++];
        }
      } else
        oubt = buf.length;
      if (out)
        st.y += oubt;
      else
        buf = slc(buf, 0, oubt);
    } else if (out) {
      st.y += lss;
      if (spl) {
        for (var i = 0; i < lss; ++i) {
          buf[i] = buf[spl + i];
        }
      }
    } else if (spl)
      buf = slc(buf, spl);
    st.b = ebt;
    return buf;
  }
  err(2);
};
var cct = function(bufs, ol) {
  if (bufs.length == 1)
    return bufs[0];
  var buf = new u8(ol);
  for (var i = 0, b = 0; i < bufs.length; ++i) {
    var chk = bufs[i];
    buf.set(chk, b);
    b += chk.length;
  }
  return buf;
};
function decompress(dat, buf) {
  var bufs = [], nb = +!buf;
  var bt = 0, ol = 0;
  for (; dat.length; ) {
    var st = rzfh(dat, nb || buf);
    if (typeof st == "object") {
      if (nb) {
        buf = null;
        if (st.w.length == st.u) {
          bufs.push(buf = st.w);
          ol += st.u;
        }
      } else {
        bufs.push(buf);
        st.e = 0;
      }
      for (; !st.l; ) {
        var blk = rzb(dat, st, buf);
        if (!blk)
          err(5);
        if (buf)
          st.e = st.y;
        else {
          bufs.push(blk);
          ol += blk.length;
          cpw(st.w, 0, blk.length);
          st.w.set(blk, st.w.length - blk.length);
        }
      }
      bt = st.b + st.c * 4;
    } else
      bt = st;
    dat = dat.subarray(bt);
  }
  return cct(bufs, ol);
}

// src/lz4.js
function lz4Decode(src, size2) {
  const out = new Uint8Array(size2);
  let i = 0;
  let o = 0;
  const bad = () => new Error("damaged LZ4 block");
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
    if (i + lit > src.length || o + lit > size2) throw bad();
    out.set(src.subarray(i, i + lit), o);
    i += lit;
    o += lit;
    if (i >= src.length) break;
    if (i + 2 > src.length) throw bad();
    const dist = src[i] | src[i + 1] << 8;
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
    if (o + len > size2) throw bad();
    if (dist >= len) {
      out.copyWithin(o, o - dist, o - dist + len);
      o += len;
    } else {
      for (let k = 0; k < len; k++, o++) out[o] = out[o - dist];
    }
  }
  if (o !== size2) throw bad();
  return out;
}

// src/reader.js
var utf8 = new TextDecoder("utf-8");
var decodeText = (bytes) => utf8.decode(bytes);
var Reader = class {
  constructor(bytes) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.p = 0;
  }
  get left() {
    return this.b.length - this.p;
  }
  take(n) {
    if (n < 0 || n > this.left) throw new Error("unexpected end of data");
    const at = this.p;
    this.p += n;
    return at;
  }
  bytes(n) {
    const at = this.take(n);
    return this.b.subarray(at, at + n);
  }
  u8() {
    return this.b[this.take(1)];
  }
  u16() {
    return this.v.getUint16(this.take(2), true);
  }
  i16() {
    return this.v.getInt16(this.take(2), true);
  }
  u32() {
    return this.v.getUint32(this.take(4), true);
  }
  i32() {
    return this.v.getInt32(this.take(4), true);
  }
  f32() {
    return this.v.getFloat32(this.take(4), true);
  }
  f64() {
    return this.v.getFloat64(this.take(8), true);
  }
  i64() {
    return this.v.getBigInt64(this.take(8), true);
  }
  blob() {
    return this.bytes(this.u32());
  }
  text() {
    return decodeText(this.blob());
  }
};

// src/rotation.js
var AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];
function basicRotation(id) {
  const n = id - 1;
  const x = AXES[Math.floor(n / 6)];
  const y = AXES[n % 6];
  if (n < 0 || !x || !y || x[0] * y[0] + x[1] * y[1] + x[2] * y[2] !== 0) return null;
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]].map((v) => v + 0);
}

// src/binary.js
var MAGIC = [60, 114, 111, 98, 108, 111, 120, 33, 137, 255, 13, 10, 26, 10];
var MAX_CHUNK = 1 << 30;
var PlaceError = class extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : void 0);
    this.code = code;
  }
};
function checkHeader(bytes) {
  if (MAGIC.every((v, i) => bytes[i] === v)) return;
  const head = decodeText(bytes.subarray(0, 256)).trimStart();
  if (head.startsWith("<roblox")) {
    throw new PlaceError("xml", "This is the XML format (.rbxlx or .rbxmx). Save it from Studio as .rbxl or .rbxm and try again.");
  }
  throw new PlaceError("not-a-place", "This is not a Roblox place or model file.");
}
function readChunk(r) {
  const name = decodeText(r.bytes(4)).replace(/\0+$/, "");
  const packed = r.u32();
  const size2 = r.u32();
  r.u32();
  if (size2 > MAX_CHUNK) throw new PlaceError("damaged", `The ${name} chunk claims an impossible size.`);
  if (packed === 0) return { name, data: r.bytes(size2) };
  const src = r.bytes(packed);
  const zstd = src[0] === 40 && src[1] === 181 && src[2] === 47 && src[3] === 253;
  const data = zstd ? decompress(src, new Uint8Array(size2)) : lz4Decode(src, size2);
  if (data.length !== size2) throw new PlaceError("damaged", `The ${name} chunk did not unpack to its stated size.`);
  return { name, data };
}
function u32s(r, n) {
  const b = r.bytes(n * 4);
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = (b[i] << 24 | b[i + n] << 16 | b[i + 2 * n] << 8 | b[i + 3 * n]) >>> 0;
  return out;
}
function i32s(r, n) {
  const u = u32s(r, n);
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) out[i] = u[i] >>> 1 ^ -(u[i] & 1);
  return out;
}
var F32 = new Float32Array(1);
var U32 = new Uint32Array(F32.buffer);
function f32s(r, n) {
  const u = u32s(r, n);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    U32[0] = u[i] >>> 1 | (u[i] & 1) << 31;
    out[i] = F32[0];
  }
  return out;
}
function refs(r, n) {
  const d = i32s(r, n);
  for (let i = 1; i < n; i++) d[i] += d[i - 1];
  return d;
}
function i64s(r, n) {
  const b = r.bytes(n * 8);
  const out = new BigInt64Array(n);
  for (let i = 0; i < n; i++) {
    let hi = 0;
    let lo = 0;
    for (let k = 0; k < 4; k++) hi = hi * 256 + b[i + k * n];
    for (let k = 4; k < 8; k++) lo = lo * 256 + b[i + k * n];
    const u = BigInt(hi) << 32n | BigInt(lo);
    out[i] = BigInt.asIntN(64, u >> 1n ^ -(u & 1n));
  }
  return out;
}
function zip(Type, n, parts) {
  const s = parts.length;
  const out = new Type(n * s);
  for (let k = 0; k < s; k++) for (let i = 0; i < n; i++) out[i * s + k] = parts[k][i];
  return out;
}
var list = (n, f) => Array.from({ length: n }, f);
var flat = (Type, n, stride, f) => {
  const out = new Type(n * stride);
  for (let i = 0; i < out.length; i++) out[i] = f();
  return out;
};
function cframes(r, n) {
  const out = new Float32Array(n * 12);
  for (let i = 0; i < n; i++) {
    const id = r.u8();
    const at = i * 12 + 3;
    if (id === 0) for (let k = 0; k < 9; k++) out[at + k] = r.f32();
    else {
      const m = basicRotation(id);
      if (!m) throw new Error(`unknown rotation id ${id}`);
      out.set(m, at);
    }
  }
  for (let k = 0; k < 3; k++) {
    const part = f32s(r, n);
    for (let i = 0; i < n; i++) out[i * 12 + k] = part[i];
  }
  return out;
}
var hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
var TYPES = {
  1: (r, n) => ({ kind: "string", data: list(n, () => r.blob()) }),
  2: (r, n) => ({ kind: "bool", stride: 1, data: r.bytes(n).slice() }),
  3: (r, n) => ({ kind: "int", stride: 1, data: i32s(r, n) }),
  4: (r, n) => ({ kind: "float", stride: 1, data: f32s(r, n) }),
  5: (r, n) => ({ kind: "float", stride: 1, data: flat(Float64Array, n, 1, () => r.f64()) }),
  6: (r, n) => ({ kind: "udim", stride: 2, data: zip(Float64Array, n, [f32s(r, n), i32s(r, n)]) }),
  7: (r, n) => {
    const [xs, ys, xo, yo] = [f32s(r, n), f32s(r, n), i32s(r, n), i32s(r, n)];
    return { kind: "udim2", stride: 4, data: zip(Float64Array, n, [xs, xo, ys, yo]) };
  },
  8: (r, n) => ({ kind: "ray", stride: 6, data: flat(Float32Array, n, 6, () => r.f32()) }),
  9: (r, n) => ({ kind: "faces", stride: 1, data: r.bytes(n).slice() }),
  10: (r, n) => ({ kind: "axes", stride: 1, data: r.bytes(n).slice() }),
  11: (r, n) => ({ kind: "brickcolor", stride: 1, data: u32s(r, n) }),
  12: (r, n) => ({ kind: "color3", stride: 3, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n), f32s(r, n)]) }),
  13: (r, n) => ({ kind: "vector", stride: 2, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n)]) }),
  14: (r, n) => ({ kind: "vector", stride: 3, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n), f32s(r, n)]) }),
  16: (r, n) => ({ kind: "cframe", stride: 12, data: cframes(r, n) }),
  18: (r, n) => ({ kind: "enum", stride: 1, data: u32s(r, n) }),
  19: (r, n) => ({ kind: "ref", stride: 1, data: refs(r, n) }),
  20: (r, n) => ({ kind: "vector", stride: 3, data: flat(Int16Array, n, 3, () => r.i16()) }),
  21: (r, n) => ({ kind: "numberseq", data: list(n, () => flat(Float32Array, r.u32(), 3, () => r.f32())) }),
  22: (r, n) => ({ kind: "colorseq", data: list(n, () => flat(Float32Array, r.u32(), 5, () => r.f32())) }),
  23: (r, n) => ({ kind: "range", stride: 2, data: flat(Float32Array, n, 2, () => r.f32()) }),
  24: (r, n) => ({ kind: "rect", stride: 4, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n), f32s(r, n), f32s(r, n)]) }),
  25: (r, n) => {
    const out = new Float32Array(n * 7);
    for (let i = 0; i < n; i++) {
      const flags = r.u8();
      if (!(flags & 1)) continue;
      out[i * 7] = 1;
      for (let k = 1; k < 6; k++) out[i * 7 + k] = r.f32();
      out[i * 7 + 6] = flags & 2 ? r.f32() : 1;
    }
    return { kind: "physical", stride: 7, data: out };
  },
  26: (r, n) => ({ kind: "rgb", stride: 3, data: zip(Uint8Array, n, [r.bytes(n), r.bytes(n), r.bytes(n)]) }),
  27: (r, n) => ({ kind: "int64", stride: 1, data: i64s(r, n) }),
  28: (r, n, ctx) => {
    const ix = u32s(r, n);
    return { kind: "blob", data: list(n, (_, i) => {
      if (ix[i] >= ctx.shared.length) throw new Error("shared string index out of range");
      return ctx.shared[ix[i]];
    }) };
  },
  29: (r, n) => ({ kind: "blob", data: list(n, () => r.blob()) }),
  30: (r, n) => {
    if (r.u8() !== 16) throw new Error("unexpected optional CFrame layout");
    const cf = cframes(r, n);
    if (r.u8() !== 2) throw new Error("unexpected optional CFrame layout");
    const has = r.bytes(n);
    const out = new Float32Array(n * 13);
    for (let i = 0; i < n; i++) {
      out[i * 13 + 12] = has[i] ? 1 : 0;
      if (has[i]) out.set(cf.subarray(i * 12, i * 12 + 12), i * 13);
    }
    return { kind: "optcframe", stride: 13, data: out };
  },
  31: (r, n) => {
    const b = r.bytes(n * 16);
    const one = new Uint8Array(16);
    return { kind: "text", data: list(n, (_, i) => {
      for (let k = 0; k < 16; k++) one[k] = b[i + k * n];
      return hex(one);
    }) };
  },
  32: (r, n) => ({ kind: "text", data: list(n, () => {
    const family = r.text();
    const weight = r.u16();
    const style = r.u8();
    r.blob();
    return `${family} ${weight}${style ? " Italic" : ""}`;
  }) }),
  33: (r, n) => ({ kind: "int64", stride: 1, data: i64s(r, n) }),
  34: (r, n) => {
    const kinds = i32s(r, n);
    const uris = list(r.u32(), () => r.text());
    refs(r, r.u32());
    refs(r, r.u32());
    let next = 0;
    return { kind: "text", data: list(n, (_, i) => kinds[i] === 1 ? uris[next++] : kinds[i] === 2 ? "(object)" : "") };
  },
  35: (r, n) => ({ kind: "contentmap", data: list(n, () => {
    const flags = r.u8();
    const entries = /* @__PURE__ */ new Map();
    const bundle = flags & 1 ? r.text() : "";
    if (flags & 2) {
      const count = Number(r.i64());
      for (let i = 0; i < count; i++) {
        const key = hex(r.blob());
        const data = r.blob();
        if (!entries.has(key)) entries.set(key, data);
      }
    }
    return { bundle, entries };
  }) })
};
function readProp(r, ctx) {
  const cls = ctx.classes.get(r.u32());
  if (!cls) throw new PlaceError("damaged", "A property refers to a class that is not in the file.");
  const name = r.text();
  const type = r.u8();
  const start = r.p;
  let col;
  let why = "";
  const decode = TYPES[type];
  if (decode) {
    try {
      col = decode(r, cls.count, ctx);
      if (r.left !== 0) {
        col = null;
        why = `${r.left} bytes left over`;
      }
    } catch (e) {
      col = null;
      why = e.message;
    }
  } else {
    why = "unknown type";
  }
  if (!col) col = { kind: "unread", data: r.b.subarray(start), why };
  col.name = name;
  col.type = type;
  cls.props.set(name, col);
}
function parsePlace(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  checkHeader(bytes);
  const r = new Reader(bytes);
  try {
    return read(r);
  } catch (e) {
    if (e instanceof PlaceError) throw e;
    throw new PlaceError("damaged", `The file looks damaged or cut short (${e.message}).`, e);
  }
}
function read(r) {
  r.p = MAGIC.length;
  const version2 = r.u16();
  if (version2 !== 0) throw new PlaceError("version", `File format version ${version2} is newer than this tool understands.`);
  r.bytes(16);
  const ctx = { shared: [], classes: /* @__PURE__ */ new Map() };
  const meta = {};
  const ids = /* @__PURE__ */ new Map();
  const cls = [];
  const row = [];
  let parent = null;
  const unknownChunks = [];
  for (; ; ) {
    const { name, data } = readChunk(r);
    const c = new Reader(data);
    if (name === "END") break;
    if (name === "META") {
      for (let n2 = c.u32(); n2 > 0; n2--) meta[c.text()] = c.text();
    } else if (name === "SSTR") {
      c.u32();
      for (let n2 = c.u32(); n2 > 0; n2--) {
        c.bytes(16);
        ctx.shared.push(c.blob());
      }
    } else if (name === "INST") {
      const id = c.u32();
      const rec = { name: c.text(), service: c.u8() === 1, count: c.u32(), props: /* @__PURE__ */ new Map(), members: null };
      const rs = refs(c, rec.count);
      rec.members = new Int32Array(rec.count);
      for (let i = 0; i < rec.count; i++) {
        if (ids.has(rs[i])) throw new PlaceError("damaged", "Two objects share one id.");
        ids.set(rs[i], cls.length);
        rec.members[i] = cls.length;
        cls.push(rec);
        row.push(i);
      }
      ctx.classes.set(id, rec);
    } else if (name === "PROP") {
      readProp(c, ctx);
    } else if (name === "PRNT") {
      c.u8();
      const n2 = c.u32();
      const child = refs(c, n2);
      const par = refs(c, n2);
      parent = new Int32Array(cls.length).fill(-1);
      for (let i = 0; i < n2; i++) {
        const k = ids.get(child[i]);
        if (k === void 0) throw new PlaceError("damaged", "The object tree names an object that is not in the file.");
        parent[k] = par[i] === -1 ? -1 : ids.get(par[i]) ?? -1;
      }
      ctx.order = Array.from(child, (x) => ids.get(x));
    } else {
      unknownChunks.push(name);
    }
  }
  if (!parent) throw new PlaceError("damaged", "The file has no object tree.");
  for (const rec of ctx.classes.values()) {
    for (const col of rec.props.values()) {
      if (col.kind === "ref") for (let i = 0; i < col.data.length; i++) col.data[i] = ids.get(col.data[i]) ?? -1;
    }
  }
  const n = cls.length;
  const children = Array.from({ length: n }, () => null);
  const roots = [];
  for (const k of ctx.order) {
    const p = parent[k];
    if (p === -1) roots.push(k);
    else (children[p] ??= []).push(k);
  }
  const names = new Array(n);
  for (const rec of ctx.classes.values()) {
    const col = rec.props.get("Name");
    for (let i = 0; i < rec.count; i++) names[rec.members[i]] = col?.kind === "string" ? decodeText(col.data[i]) : rec.name;
  }
  checkTree(parent);
  return { count: n, cls, row, parent, children, roots, names, meta, unknownChunks, classes: [...ctx.classes.values()] };
}
function checkTree(parent) {
  const state = new Uint8Array(parent.length);
  for (let i = 0; i < parent.length; i++) {
    const trail = [];
    let k = i;
    while (k !== -1 && state[k] === 0) {
      state[k] = 1;
      trail.push(k);
      k = parent[k];
    }
    if (k !== -1 && state[k] === 1) throw new PlaceError("damaged", "The object tree loops back on itself.");
    for (const t of trail) state[t] = 2;
  }
}
var isScript = (className) => className === "Script" || className === "LocalScript" || className === "ModuleScript";
function column(place, i, name) {
  return place.cls[i].props.get(name);
}
function sourceOf(place, i) {
  const col = column(place, i, "Source");
  if (!col) return "";
  if (col.kind !== "string" && col.kind !== "blob") return "";
  return decodeText(col.data[place.row[i]]).replace(/\r\n/g, "\n");
}
function pathOf(place, i) {
  const parts = [];
  for (let k = i; k !== -1; k = place.parent[k]) parts.push(place.names[k]);
  return parts.reverse();
}

// src/attributes.js
var floats = (r, n) => Array.from({ length: n }, () => r.f32());
var TYPES2 = {
  2: (r) => ["string", r.blob()],
  3: (r) => ["bool", [r.u8() ? 1 : 0]],
  4: (r) => ["int", [r.i32()]],
  5: (r) => ["float", [r.f32()]],
  6: (r) => ["float", [r.f64()]],
  9: (r) => ["udim", [r.f32(), r.i32()]],
  10: (r) => ["udim2", [r.f32(), r.i32(), r.f32(), r.i32()]],
  14: (r) => ["brickcolor", [r.u32()]],
  15: (r) => ["color3", floats(r, 3)],
  16: (r) => ["vector", floats(r, 2)],
  17: (r) => ["vector", floats(r, 3)],
  20: (r) => {
    const pos = floats(r, 3);
    const id = r.u8();
    const rot = id === 0 ? floats(r, 9) : basicRotation(id);
    if (!rot) throw new Error("unknown rotation");
    return ["cframe", [...pos, ...rot]];
  },
  21: (r) => ["text", `Enum.${r.text()}.${r.u32()}`],
  23: (r) => {
    const out = [];
    for (let n = r.u32(); n > 0; n--) {
      const [e, t, v] = floats(r, 3);
      out.push(t, v, e);
    }
    return ["numberseq", out];
  },
  25: (r) => {
    const out = [];
    for (let n = r.u32(); n > 0; n--) {
      const [e, t, x, y, z] = floats(r, 5);
      out.push(t, x, y, z, e);
    }
    return ["colorseq", out];
  },
  27: (r) => ["range", floats(r, 2)],
  28: (r) => ["rect", floats(r, 4)],
  33: (r) => {
    const weight = r.u16();
    const style = r.u8();
    const family = r.text();
    r.blob();
    return ["text", `${family} ${weight}${style ? " Italic" : ""}`];
  }
};
function decodeAttributes(bytes) {
  const out = /* @__PURE__ */ new Map();
  if (!bytes || bytes.length === 0) return out;
  try {
    const r = new Reader(bytes);
    for (let n = r.u32(); n > 0; n--) {
      const name = r.text();
      const read2 = TYPES2[r.u8()];
      if (!read2) return null;
      const [kind, value] = read2(r);
      out.set(name, { kind, value });
    }
    return r.left === 0 ? out : null;
  } catch {
    return null;
  }
}

// src/linediff.js
var MAX_EDITS = 1500;
function diffLines(aText, bText) {
  const a = aText === "" ? [] : aText.split("\n");
  const b = bText === "" ? [] : bText.split("\n");
  const out = [];
  const gap = (a0, a1, b0, b1, depth) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) {
      out.push([" ", a[a0]]);
      a0++;
      b0++;
    }
    let tail = 0;
    while (a0 < a1 - tail && b0 < b1 - tail && a[a1 - 1 - tail] === b[b1 - 1 - tail]) tail++;
    const ea = a1 - tail;
    const eb = b1 - tail;
    if (a0 < ea && b0 < eb) {
      const anchors = depth < 40 ? findAnchors(a, a0, ea, b, b0, eb) : [];
      if (anchors.length) {
        let pa = a0;
        let pb = b0;
        for (const [x, y] of anchors) {
          gap(pa, x, pb, y, depth + 1);
          out.push([" ", a[x]]);
          pa = x + 1;
          pb = y + 1;
        }
        gap(pa, ea, pb, eb, depth + 1);
      } else {
        myers(a, a0, ea, b, b0, eb, out);
      }
    } else {
      for (let i = a0; i < ea; i++) out.push(["-", a[i]]);
      for (let i = b0; i < eb; i++) out.push(["+", b[i]]);
    }
    for (let i = ea; i < a1; i++) out.push([" ", a[i]]);
  };
  gap(0, a.length, 0, b.length, 0);
  return out;
}
function findAnchors(a, a0, a1, b, b0, b1) {
  const seen = /* @__PURE__ */ new Map();
  for (let i = a0; i < a1; i++) {
    const e = seen.get(a[i]);
    if (e) e.na++;
    else seen.set(a[i], { na: 1, nb: 0, i, j: -1 });
  }
  for (let j = b0; j < b1; j++) {
    const e = seen.get(b[j]);
    if (e) {
      e.nb++;
      e.j = j;
    }
  }
  const pairs = [];
  for (const e of seen.values()) if (e.na === 1 && e.nb === 1) pairs.push([e.i, e.j]);
  const tails = [];
  const prev = new Array(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (pairs[tails[mid]][1] < j) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1];
    tails[lo] = k;
  });
  const run = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k !== -1; k = prev[k]) run.push(pairs[k]);
  return run.reverse();
}
function myers(a, a0, a1, b, b0, b1, out) {
  const n = a1 - a0;
  const m = b1 - b0;
  const max = Math.min(n + m, MAX_EDITS);
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace = [];
  let done = false;
  for (let d = 0; d <= max && !done; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x2 = k === -d || k !== d && v[off + k - 1] < v[off + k + 1] ? v[off + k + 1] : v[off + k - 1] + 1;
      while (x2 < n && x2 - k < m && a[a0 + x2] === b[b0 + x2 - k]) x2++;
      v[off + k] = x2;
      if (x2 >= n && x2 - k >= m) {
        done = true;
        break;
      }
    }
  }
  if (!done) {
    for (let i = a0; i < a1; i++) out.push(["-", a[i]]);
    for (let i = b0; i < b1; i++) out.push(["+", b[i]]);
    return;
  }
  const back = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const t = trace[d];
    const at = (k2) => t[k2 + d + 1];
    const k = x - y;
    const pk = k === -d || k !== d && at(k - 1) < at(k + 1) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : at(pk);
    const py = d === 0 ? 0 : px - pk;
    while (x > px && y > py) back.push([" ", a[a0 + --x], y--]);
    if (d > 0) {
      if (x === px) back.push(["+", b[b0 + --y]]);
      else back.push(["-", a[a0 + --x]]);
    }
  }
  for (let i = back.length - 1; i >= 0; i--) out.push([back[i][0], back[i][1]]);
}
function hunks(lines, context = 3) {
  const out = [];
  let cur = null;
  let oldNo = 1;
  let newNo = 1;
  let quiet = 0;
  const before = [];
  for (const [tag, text] of lines) {
    const row = { tag, text, oldNo: tag === "+" ? null : oldNo, newNo: tag === "-" ? null : newNo };
    if (tag !== "+") oldNo++;
    if (tag !== "-") newNo++;
    if (tag === " ") {
      if (cur) {
        cur.push(row);
        if (++quiet > context * 2) {
          before.push(...cur.splice(cur.length - context - 1).slice(1));
          cur = null;
        }
      } else {
        before.push(row);
        if (before.length > context) before.shift();
      }
      continue;
    }
    if (!cur) {
      cur = before.splice(0);
      out.push(cur);
    }
    cur.push(row);
    quiet = 0;
  }
  if (cur && quiet > context) cur.length -= quiet - context;
  return out;
}

// src/reflection.js
var enumOfProp = { "AccessType": "AccessModifierType", "AccessoryMode": "AvatarSettingsAccessoryMode", "AccessoryType": "AccessoryType", "AcquisitionMethod": "TerrainAcquisitionMethod", "ActionOnAutoResumeSync": "ActionOnAutoResumeSync", "ActionOnStopSync": "ActionOnStopSync", "ActuatorType": "ActuatorType", "AdFormat": "AdFormat", "AdShape": "AdShape", "AdornCullingMode": "AdornCullingMode", "AgeChecked": "AgeCheckStatus", "AlignType": "AlignType", "AlphaMode": "AlphaMode", "AmbientReverb": "ReverbType", "AngularActuatorType": "ActuatorType", "AnimationClipsMode": "AvatarSettingsAnimationClipsMode", "AnimationPacksMode": "AvatarSettingsAnimationPacksMode", "AnnotationsLoadingStatus": "AnnotationRequestStatus", "AppearanceMode": "AvatarSettingsAppearanceMode", "ApplyStrokeMode": "ApplyStrokeMode", "AspectType": "AspectType", "AssetRepresentation": "AssetRepresentation", "AudioApiByDefault": "RolloutState", "AudioMode": "TrackerLodFlagMode", "AudioSubType": "AudioSubType", "AudioSubtype": "AudioSubType", "AuthorityMode": "AuthorityMode", "Auto Indent Rule": "AutoIndentRule", "AutoSkin": "WrapLayerAutoSkin", "AutocompleteAcceptanceBehavior": "CompletionAcceptanceBehavior", "AutomaticCanvasSize": "AutomaticSize", "AutomaticScaling": "VRScaling", "AutomaticSize": "AutomaticSize", "AvatarJointUpgrade": "RolloutState", "AvatarJointUpgrade_SerializedRollout": "RolloutState", "AvatarType": "GameAvatarType", "AvatarUnificationMode": "AvatarUnificationMode", "Axis": "Axis", "AxisMode": "FollowTwistBoneAxisMode", "BackSurface": "SurfaceType", "BackSurfaceInput": "InputType", "Backward": "KeyCode", "BaseMaterial": "Material", "Basic Objects Display Mode": "ListDisplayMode", "BehaviorType": "DialogBehaviorType", "BinType": "BinType", "BodyPart": "BodyPart", "BorderMode": "BorderMode", "BorderStrokePosition": "BorderStrokePosition", "BottomSurface": "SurfaceType", "BottomSurfaceInput": "InputType", "BoundingBehavior": "UIDragDetectorBoundingBehavior", "BufferFormat": "StudioCaptureScreenshotFormat", "BufferStatus": "StudioCaptureBufferStatus", "BuildMode": "AvatarSettingsBuildMode", "Camera Speed Adjust Binding": "CameraSpeedAdjustBinding", "CameraMode": { "*": "CameraMode", "Studio": "StudioCameraMode", "UserGameSettings": "CustomCameraMode" }, "CameraNavigationModel": "CameraNavigationModel", "CameraRotateCursorLock": "CameraRotateCursorLock", "CameraType": "CameraType", "CaptureQuality": "VideoDeviceCaptureQuality", "CaptureType": "CaptureType", "CharacterControllerMode": "AvatarSettingsCharacterControllerMode", "CharacterSoundsUseNewApi": "RolloutState", "ChatMode": "ChatMode", "ChatPrivacyMode": "ChatPrivacyMode", "ChatVersion": "ChatVersion", "ClientAnimatorThrottling": "ClientAnimatorThrottlingMode", "ClipsDescendantsSupportsRotation": "RolloutState", "ClothingMode": "AvatarSettingsClothingMode", "CollisionFidelity": "CollisionFidelity", "CollisionMode": "AvatarSettingsCollisionMode", "CollisionType": "HumanoidCollisionType", "ComparisonMethod": "RenderingTestComparisonMethod", "CompileTarget": "CompileTarget", "ComputerCameraMovementMode": "ComputerCameraMovementMode", "ComputerMovementMode": "ComputerMovementMode", "ConnectionState": { "*": "WebSocketState", "WebStreamClient": "WebStreamClientState" }, "ControlMode": "ControlMode", "ControllerModels": "VRControllerModelMode", "CreatorType": "CreatorType", "CurrentDataModelType": "StudioDataModelType", "CurrentScreenOrientation": "ScreenOrientation", "CurveType": "CompositeValueCurveType", "CustomAccessoryMode": "AvatarSettingsCustomAccessoryMode", "CustomBodyType": "AvatarSettingsCustomBodyType", "CustomClothingMode": "AvatarSettingsCustomClothingMode", "DebugMode": { "*": "WrapLayerDebugMode", "WrapTarget": "WrapTargetDebugMode" }, "DefaultDistanceAttenuation": "VoiceChatDistanceAttenuationType", "DefaultListenerLocation": "ListenerLocation", "DefaultScriptSyncFileType": "DefaultScriptSyncFileType", "DepthMode": "HighlightDepthMode", "DevCameraOcclusionMode": "DevCameraOcclusionMode", "DevComputerCameraMode": "DevComputerCameraMovementMode", "DevComputerCameraMovementMode": "DevComputerCameraMovementMode", "DevComputerMovementMode": "DevComputerMovementMode", "DevTouchCameraMode": "DevTouchCameraMovementMode", "DevTouchCameraMovementMode": "DevTouchCameraMovementMode", "DevTouchMovementMode": "DevTouchMovementMode", "DeviceTrustLevel": "PlayerDeviceTrustLevel", "DiffractionEnabled": "SimulationMode", "DisplayDistanceType": "HumanoidDisplayDistanceType", "DisplayScalingMode": "DisplayScalingMode", "DistanceAttenuationMode": "DistanceAttenuationMode", "DominantAxis": "DominantAxis", "Down": "KeyCode", "DragRelativity": "UIDragDetectorDragRelativity", "DragSpace": "UIDragDetectorDragSpace", "DragStyle": { "*": "DragDetectorDragStyle", "UIDragDetector": "UIDragDetectorDragStyle" }, "DraggerCoordinateSpace": "DraggerCoordinateSpace", "DraggerMovementMode": "DraggerMovementMode", "DraggingScrollBar": "DraggingScrollBar", "EasingDirection": { "*": "PoseEasingDirection", "UIPageLayout": "EasingDirection" }, "EasingStyle": { "*": "PoseEasingStyle", "UIPageLayout": "EasingStyle" }, "EditQualityLevel": "QualityLevel", "EditableStatus": "EditableStatus", "EffectType": "AvatarEffectType", "ElasticBehavior": "ElasticBehavior", "EmissionDirection": "NormalId", "EmissionMode": "ParticleEmitter2DEmissionMode", "EnableDynamicHeads": "LoadDynamicHeads", "EnableSLIMAvatars": "RolloutState", "EnableVoiceVolumeControls": "RolloutState", "EndReason": "FriendsCallingEndReason", "Error": { "*": "ConfigSnapshotErrorState", "FriendsCallingParticipant": "FriendsCallingParticipantErrors" }, "Exclusivity": "ProximityPromptExclusivity", "ExpandedTerrain": "RolloutState", "ExplosionType": "ExplosionType", "ExtendLightRangeTo120": "RolloutState", "ExternalEditorMode": "ExternalEditorMode", "FACSDataLod": "FACSDataLod", "Face": { "*": "NormalId", "TerrainDetail": "TerrainFace" }, "FaceId": "NormalId", "FaceTrackingStatusEnum": "TrackerFaceTrackingStatus", "FieldOfViewMode": "FieldOfViewMode", "FillDirection": "FillDirection", "FilterType": "AudioFilterType", "FlexMode": "UIFlexMode", "FlipbookLayout": "ParticleFlipbookLayout", "FlipbookMode": "ParticleFlipbookMode", "FloorMaterial": "Material", "FluidFidelity": "FluidFidelity", "FluidFidelityInternal": "FluidFidelity", "FluidForces": "FluidForces", "Font": "Font", "FontSize": "FontSize", "ForceLimitMode": "ForceLimitMode", "ForceRelativeTo": "ActuatorRelativeTo", "FormFactor": "FormFactor", "Forward": "KeyCode", "FrameRateManager": "FramerateManagerMode", "FrameType": "DebuggerFrameType", "FriendCommunicationRestrictionStatus": "ChatRestrictionStatus", "FrontSurface": "SurfaceType", "FrontSurfaceInput": "InputType", "FrustumStreaming": "FrustumStreamingMode", "GameAvatarType": "GameAvatarType", "GameSettingsAvatar": "GameAvatarType", "GameSettingsR15Collision": "R15CollisionType", "GamepadKeyCode": "KeyCode", "GamepadModeSwitchKeyCode": "KeyCode", "GearGenreSetting": "GearGenreSetting", "GenerationScope": "NavigationGenerationScope", "Genre": "Genre", "GraphicsMode": "GraphicsMode", "GraphicsOptimizationMode": "GraphicsOptimizationMode", "GuiInputUserCFrame": "UserCFrame", "GuiState": "GuiState", "HealthDisplayType": "HumanoidHealthDisplayType", "HitAndTouchDetectionMode": "AvatarSettingsHitAndTouchDetectionMode", "HorizontalAlignment": "HorizontalAlignment", "HorizontalFlex": "UIFlexAlignment", "HorizontalScrollBarInset": "ScrollBarInset", "HostDataModelType": "StudioDataModelType", "Hover Animate Speed": "HoverAnimateSpeed", "IKControlConstraintSupport": "IKControlConstraintSupport", "ImprovedPhysicsReplication": "RolloutState", "InOut": "InOut", "InputSink": "InputSink", "InputSinkEnabled": "RolloutState", "InteractionMode": "UIInteractionMode", "InternalVideoUsage": "InternalVideoUsage", "InterpolationThrottling": "InterpolationThrottlingMode", "IsLuobuServer": "TriStateBoolean", "ItemLineAlignment": "ItemLineAlignment", "KeyCode": "KeyCode", "KeyboardKeyCode": "KeyCode", "KeyboardModeSwitchKeyCode": "KeyCode", "LaserPointer": "VRLaserPointerMode", "LastUsedModificationMethod": "TerrainAcquisitionMethod", "LayeredClothingCacheOptimizations": "RolloutState", "Layout": "AudioChannelLayout", "LeaveReason": "FriendsCallingParticipantLeaveReason", "Left": "KeyCode", "LeftRight": "LeftRight", "LeftSurface": "SurfaceType", "LeftSurfaceInput": "InputType", "LegacyCollisionMode": "AvatarSettingsLegacyCollisionMode", "LevelOfDetail": "ModelLevelOfDetail", "LightAttenuationMode": "LightAttenuationMode", "LightingStyle": "LightingStyle", "LimitMethod": "AvatarSettingsAccessoryLimitMethod", "LineJoinMode": "LineJoinMode", "ListenerType": "ListenerType", "LoadCharacterLayeredClothing": "LoadCharacterLayeredClothing", "LoadCharacterLayeredClothing ": "LoadCharacterLayeredClothing", "LuaCharacterController": "CharacterControlMode", "LuauTypeCheckMode": "LuauTypeCheckMode", "LuobuWhitelisted": "TriStateBoolean", "MajorAxis": "TableMajorAxis", "MakeupType": "MakeupType", "MapTVRemoteToGamepadKeycodes": "RolloutState", "MatchMode": "TextChatCommandMatchMode", "MatchmakingType": "MatchmakingType", "Material": "Material", "MaterialPattern": "MaterialPattern", "MaximumResolution": "VideoSampleSize", "MembershipType": "MembershipType", "MembershipTypeReplicate": "MembershipType", "MeshPartDetailLevel": "MeshPartDetailLevel", "MeshPartHeadsAndAccessories": "MeshPartHeadsAndAccessories", "MeshStreamingAndImprovedLods": "RolloutState", "MeshType": "MeshType", "Mode": { "*": "OrientationAlignmentMode", "AlignPosition": "PositionAlignmentMode", "AnnotationsService": "AnnotationEditingMode", "NavigationModifier": "NavigationModifierMode", "UIShadow": "ApplyShadowMode" }, "ModelStreamingBehavior": "ModelStreamingBehavior", "ModelStreamingMode": "ModelStreamingMode", "MouseBehavior": "MouseBehavior", "MoveState": "MoveState", "NameOcclusion": "NameOcclusion", "NetworkHumanoidState": "HumanoidStateType", "NetworkOwnershipRule": "NetworkOwnership", "NetworkStatus": "NetworkStatus", "NextGenerationPhysicsSolver": "RolloutState", "NextGenerationReplication": "RolloutState", "NextGenerationReplicationAlias": "RolloutState", "NextGenerationReplicationStorage": "RolloutState", "NodeType": { "*": "AnimationNodeType", "AnimationValueNodeDefinition": "AnimationValueNodeType" }, "NoiseType": "NoiseType", "OcclusionEnabled": "SimulationMode", "Orientation": "ParticleOrientation", "OrthographicMode": "OrthographicMode", "Output Layout Mode": "OutputLayoutMode", "OverlayFont": "Font", "OverrideMouseIconBehavior": "OverrideMouseIconBehavior", "ParticlesUseDynamicWind": "RolloutState", "PathfindingUseImprovedSearch": "PathfindingUseImprovedSearch", "PeoplePageLayout": "PeoplePageLayout", "PermissionLevel": "PackagePermission", "PermissionLevelShown": "PermissionLevelShown", "PermissionPolicy": "DragDetectorPermissionPolicy", "Phase": "FriendsCallingPhase", "PhysicalConstraintType": "PhysicalConstraintType", "PhysicsEnvironmentalThrottle": "EnviromentalPhysicsThrottle", "PhysicsSteppingMethod": "PhysicsSteppingMethod", "PioneerSource": "PioneerSource", "PlatformIntegratedChat": "RolloutState", "PlaybackState": "PlaybackState", "PlayerCharacterDestroyBehavior": "PlayerCharacterDestroyBehavior", "PlayerScriptsUseInputActionSystem": "RolloutState", "PlayerScriptsUseInputActionSystemAlias": "RolloutState", "PlayerScriptsUseInputActionSystemStorage": "RolloutState", "PositionType": { "*": "EmitterPositionType", "AudioListener": "ListenerPositionType", "AudioWindSynthesizer": "AudioPositionType" }, "PredictionMode": "PredictionMode", "PredictiveStreamingMode": "PredictiveStreamingMode", "PreferredInput": "PreferredInput", "PreferredTextSize": "PreferredTextSize", "Presence": "PlayerPresence", "PresentationMode": "VRPresentationMode", "PreviousOperation": "NegateOperationHiddenHistory", "PrimaryModifier": "KeyCode", "Priority": "AnimationPriority", "Profile": "WindSoundProfile", "ProjectionType": "ProjectionType", "PropertyStatusStudio": "PropertyStatus", "Purpose": "DialogPurpose", "QualityLevel": "QualityLevel", "R15CollisionType": "R15CollisionType", "Reason": "DebuggerPauseReason", "RejectCharacterDeletions": "RejectCharacterDeletions", "RelativeTo": "ActuatorRelativeTo", "RenderFidelity": "RenderFidelity", "RenderFidelityReplicate": "RenderFidelity", "RenderMode": "SelectionRenderMode", "RenderingCacheOptimizations": "RenderingCacheOptimizationMode", "ReplicationFrequency": "ReplicationMode", "ReplicationThroughput": "ReplicationMode", "ResampleMode": "ResamplerMode", "ReservedId": "ReservedHighlightId", "ResolvedLoadingStatus": "AnnotationRequestStatus", "ResponseStyle": { "*": "DragDetectorResponseStyle", "UIDragDetector": "UIDragDetectorResponseStyle" }, "RestPose": "RestPose", "Retargeting": "AnimatorRetargetingMode", "ReturnKeyType": "ReturnKeyType", "ReverbEnabled": "SimulationMode", "RigScale": "RigScale", "RigType": { "*": "HumanoidRigType", "RootImportData": "RigType" }, "Right": "KeyCode", "RightSurface": "SurfaceType", "RightSurfaceInput": "InputType", "RollOffMode": "RollOffMode", "RotationOrder": "RotationOrder", "RotationType": "RotationType", "RtlTextSupport": "RtlTextSupport", "RunContext": "RunContext", "RunState": "RunState", "RuntimeUndoBehavior": "RuntimeUndoBehavior", "SafeAreaCompatibility": "SafeAreaCompatibility", "SampleFormat": "AudioSampleFormat", "SandboxedInstanceMode": "SandboxedInstanceMode", "SavedQualityLevel": "SavedQualitySetting", "ScaleMode": "AvatarSettingsScaleMode", "ScaleType": "ScaleType", "ScaleUnit": "MeshScaleUnit", "ScreenInsets": "ScreenInsets", "ScreenOrientation": "ScreenOrientation", "Script Editor Color Preset": "StudioScriptEditorColorPresets", "ScrollingDirection": "ScrollingDirection", "SecondaryModifier": "KeyCode", "SelectionBehaviorDown": "SelectionBehavior", "SelectionBehaviorLeft": "SelectionBehavior", "SelectionBehaviorRight": "SelectionBehavior", "SelectionBehaviorUp": "SelectionBehavior", "SelectionMode": { "*": "ExperienceStateCaptureSelectionMode", "FeatureSearchParams": "FeatureSelectionMode" }, "SensedMaterial": "Material", "SensorMode": "SensorMode", "ServerLiveEditingMode": "ServerLiveEditingMode", "ServiceVisibility": "ServiceVisibility", "Shading": "AdornShading", "Shape": { "*": "PartType", "ParticleEmitter": "ParticleEmitterShape", "SurfaceGui": "SurfaceGuiShape" }, "ShapeInOut": "ParticleEmitterShapeInOut", "ShapeStyle": "ParticleEmitterShapeStyle", "Side": "DigitsRigDescriptionSide", "SignalBehavior": "SignalBehavior", "SignalBehavior2": "SignalBehavior", "SignalBehaviorAlias": "SignalBehavior", "SignalBehaviorStorage": "SignalBehavior", "SimulationFidelity": "AudioSimulationFidelity", "Sink": "InputSink", "SizeConstraint": "SizeConstraint", "SizingMode": "SurfaceGuiSizingMode", "SolverConvergenceMetricType": "SolverConvergenceMetricType", "SolverConvergenceVisualizationMode": "SolverConvergenceVisualizationMode", "SortOrder": "SortOrder", "SortType": "AudioSortType", "StartCorner": "StartCorner", "Status": { "*": "AdUnitStatus", "Collaborator": "CollaboratorStatus", "DebuggerLuaResponse": "DebuggerStatus", "FriendsCallingParticipant": "FriendsCallingParticipantStatus", "NavigationPathFollower": "NavigationPathFollowerStatus", "Path": "PathStatus", "TestResult": "TestCaseStatus", "TestRunResult": "TestRunStatus", "TextChatMessage": "TextChatMessageStatus" }, "StreamOutBehavior": "StreamOutBehavior", "StreamingIntegrityMode": "StreamingIntegrityMode", "StreamingPauseMode": "StreamingPauseMode", "Strength": "UIBlurStrength", "StrokeSizingMode": "StrokeSizingMode", "StudioAction": "StudioAction", "StudioPreferredTextSize": "PreferredTextSize", "Style": { "*": "FrameStyle", "GuiButton": "ButtonStyle", "Handles": "HandlesStyle", "ProximityPrompt": "ProximityPromptStyle", "TrussPart": "Style" }, "TargetSurface": "NormalId", "Technology": "Technology", "TextChannelDisplayMode": "TextChannelDisplayMode", "TextDirection": "TextDirection", "TextInputType": "TextInputType", "TextTruncate": "TextTruncate", "TextXAlignment": "TextXAlignment", "TextYAlignment": "TextYAlignment", "TextureMode": "TextureMode", "ThirdPartyTextChatRestrictionStatus": "ChatRestrictionStatus", "ThreadPoolConfig": "ThreadPoolConfig", "TickCountPreciseOverride": "TickCountSampleMethod", "TileMode": "GradientTileMode", "Tone": "DialogTone", "TonemapperPreset": "TonemapperPreset", "TopBottom": "TopBottom", "TopSurface": "SurfaceType", "TopSurfaceInput": "InputType", "TouchAndQueryDetectionMode": "AvatarSettingsTouchAndQueryDetectionMode", "TouchCameraMovementMode": "TouchCameraMovementMode", "TouchEventsUseCollisionGroups": "RolloutState", "TouchMovementMode": "TouchMovementMode", "TrackerMode": "TrackerMode", "TrackerType": "TrackerType", "TranscoderStatus": "SlimTranscoderStatus", "Type": { "*": "HapticEffectType", "IKControl": "IKControlType", "InputAction": "InputActionType", "InputBinding": "InputBindingType", "PluginConnection": "PluginConnectionTargetType", "UIGradient": "GradientType" }, "UI Theme": "UITheme", "UICaptureMode": "UICaptureMode", "UIDragSpeedAxisMapping": "UIDragSpeedAxisMapping", "Up": "KeyCode", "UpdateType": "SensorUpdateType", "UsageContextPermission": "UsageContext", "UseAudioApi": "AudioApiRollout", "UseFixedSimulation": "RolloutState", "UseFixedSimulationAlias": "RolloutState", "UseFixedSimulationStorage": "RolloutState", "UseImprovedCharacterEvents": "RolloutState", "UseNewLuauTypeSolver": "RolloutState", "UserIdModeReplicate": "UserIdMode", "UserInputState": "UserInputState", "UserInputType": "UserInputType", "VRComfortSetting": "VRComfortSetting", "VRSafetyBubbleMode": "VRSafetyBubbleMode", "VRSessionState": "VRSessionState", "VRSwitchKeyCode": "KeyCode", "ValidateEnabledProximityPrompt": "RolloutState", "VelocityConstraintMode": "VelocityConstraintMode", "VerticalAlignment": "VerticalAlignment", "VerticalFlex": "UIFlexAlignment", "VerticalScrollBarInset": "ScrollBarInset", "VerticalScrollBarPosition": "VerticalScrollBarPosition", "VideoExtrapolationMode": "TrackerExtrapolationFlagMode", "VideoLodMode": "TrackerLodValueMode", "VideoMode": "TrackerLodFlagMode", "ViewMode": "ViewMode", "ViewportDisplaySize": "DisplaySize", "VirtualCursorMode": "VirtualCursorMode", "VoiceChatRestrictionStatus": "ChatRestrictionStatus", "VoiceChatState": "VoiceChatState", "VolumetricAudio": "VolumetricAudio", "WindowSize": "AudioWindowSize", "WorldForward": "NormalId", "WorldUp": "NormalId", "ZIndexBehavior": "ZIndexBehavior", "formFactor": "FormFactor", "formFactorRaw": "FormFactor", "shape": "PartType", "style": "Style" };
var enumItems = { "AccessModifierType": { "0": "Allow", "1": "Deny" }, "AccessoryType": { "0": "Unknown", "1": "Hat", "2": "Hair", "3": "Face", "4": "Neck", "5": "Shoulder", "6": "Front", "7": "Back", "8": "Waist", "9": "TShirt", "10": "Shirt", "11": "Pants", "12": "Jacket", "13": "Sweater", "14": "Shorts", "15": "LeftShoe", "16": "RightShoe", "17": "DressSkirt", "18": "Eyebrow", "19": "Eyelash" }, "ActionOnAutoResumeSync": { "0": "DontResume", "1": "KeepStudio", "2": "KeepLocal" }, "ActionOnStopSync": { "0": "AlwaysAsk", "1": "KeepLocalFiles", "2": "DeleteLocalFiles" }, "ActuatorRelativeTo": { "0": "Attachment0", "1": "Attachment1", "2": "World" }, "ActuatorType": { "0": "None", "1": "Motor", "2": "Servo" }, "AdFormat": { "0": "RewardedVideo" }, "AdShape": { "1": "HorizontalRectangle" }, "AdUnitStatus": { "0": "Inactive", "1": "Active" }, "AdornCullingMode": { "0": "Automatic", "1": "Never" }, "AdornShading": { "0": "Default", "1": "Shaded", "2": "XRay", "3": "XRayShaded", "4": "AlwaysOnTop" }, "AgeCheckStatus": { "0": "Unchecked", "1": "Checked" }, "AlignType": { "0": "Parallel", "1": "Perpendicular", "2": "PrimaryAxisParallel", "3": "PrimaryAxisPerpendicular", "4": "PrimaryAxisLookAt", "5": "AllAxes" }, "AlphaMode": { "0": "Overlay", "1": "Transparency", "2": "TintMask", "3": "Opaque" }, "AnimationNodeType": { "0": "InvalidNode", "1": "AddNode", "2": "OverNode", "3": "Blend1DNode", "4": "Blend2DNode", "5": "ClipNode", "6": "GraphOutput", "7": "MaskNode", "8": "PrioritySelectNode", "9": "RandomSequenceNode", "10": "SelectNode", "11": "SequenceNode", "12": "SpeedNode", "13": "SubtractNode", "14": "OneShotNode", "15": "CompositeNode", "16": "StateMachineNode" }, "AnimationPriority": { "0": "Idle", "1": "Movement", "2": "Action", "3": "Action2", "4": "Action3", "5": "Action4", "1000": "Core" }, "AnimationValueNodeType": { "0": "Invalid", "1": "Expression", "2": "FeatureMatching" }, "AnimatorRetargetingMode": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "AnnotationEditingMode": { "0": "None", "1": "PlacingNew", "2": "WritingNew" }, "AnnotationRequestStatus": { "0": "Success", "1": "Loading", "2": "ErrorInternalFailure", "3": "ErrorNotFound", "4": "ErrorModerated" }, "ApplyShadowMode": { "0": "Shape", "1": "Text" }, "ApplyStrokeMode": { "0": "Contextual", "1": "Border" }, "AspectType": { "0": "FitWithinMaxSize", "1": "ScaleWithParentSize" }, "AssetRepresentation": { "0": "FullLength", "1": "ShortPreview" }, "AudioApiRollout": { "0": "Disabled", "1": "Automatic", "2": "Enabled" }, "AudioChannelLayout": { "0": "Mono", "1": "Stereo", "2": "Quad", "3": "Surround_5", "4": "Surround_5_1", "5": "Surround_7_1", "6": "Surround_7_1_4" }, "AudioFilterType": { "0": "Peak", "1": "LowShelf", "2": "HighShelf", "3": "Lowpass12dB", "4": "Lowpass24dB", "5": "Lowpass48dB", "6": "Highpass12dB", "7": "Highpass24dB", "8": "Highpass48dB", "9": "Bandpass", "10": "Notch", "11": "Lowpass6dB" }, "AudioPositionType": { "0": "Parent", "1": "Instance" }, "AudioSampleFormat": { "0": "Int16", "1": "Float32" }, "AudioSimulationFidelity": { "0": "None", "1": "Automatic" }, "AudioSortType": { "1": "Relevance", "2": "MostUsed", "3": "Trending", "4": "RecentlyCreated", "5": "ShortestToLongest", "6": "LongestToShortest" }, "AudioSubType": { "1": "Music", "2": "SoundEffect" }, "AudioWindowSize": { "0": "Small", "1": "Medium", "2": "Large" }, "AuthorityMode": { "0": "Server", "1": "Automatic" }, "AutoIndentRule": { "0": "Off", "1": "Absolute", "2": "Relative" }, "AutomaticSize": { "0": "None", "1": "X", "2": "Y", "3": "XY" }, "AvatarEffectType": { "0": "None", "1": "Spawn" }, "AvatarSettingsAccessoryLimitMethod": { "0": "Scale", "1": "Remove", "2": "PreviewScale", "3": "PreviewRemove" }, "AvatarSettingsAccessoryMode": { "0": "PlayerChoice", "1": "CustomLimit" }, "AvatarSettingsAnimationClipsMode": { "0": "PlayerChoice", "1": "CustomClips" }, "AvatarSettingsAnimationPacksMode": { "0": "PlayerChoice", "1": "StandardR15", "2": "StandardR6" }, "AvatarSettingsAppearanceMode": { "0": "PlayerChoice", "1": "CustomParts", "2": "CustomBody" }, "AvatarSettingsBuildMode": { "0": "PlayerChoice", "1": "CustomBuild" }, "AvatarSettingsCharacterControllerMode": { "0": "LegacyHumanoid", "1": "LuaCharacterController" }, "AvatarSettingsClothingMode": { "0": "PlayerChoice", "1": "CustomLimit" }, "AvatarSettingsCollisionMode": { "0": "Default", "1": "SingleCollider", "2": "Legacy" }, "AvatarSettingsCustomAccessoryMode": { "0": "PlayerChoice", "1": "CustomAccessories" }, "AvatarSettingsCustomBodyType": { "0": "AvatarReference", "1": "BundleId" }, "AvatarSettingsCustomClothingMode": { "0": "PlayerChoice", "1": "CustomClothing" }, "AvatarSettingsHitAndTouchDetectionMode": { "0": "UseParts", "1": "UseCollider", "2": "UseHitbox" }, "AvatarSettingsLegacyCollisionMode": { "0": "R6Colliders", "1": "InnerBoxColliders" }, "AvatarSettingsScaleMode": { "0": "PlayerChoice", "1": "CustomScale" }, "AvatarSettingsTouchAndQueryDetectionMode": { "0": "UseParts", "1": "UseCollider", "2": "UseHitbox" }, "AvatarUnificationMode": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "Axis": { "0": "X", "1": "Y", "2": "Z" }, "BinType": { "0": "Script", "1": "GameTool", "2": "Grab", "3": "Clone", "4": "Hammer" }, "BodyPart": { "0": "Head", "1": "Torso", "2": "LeftArm", "3": "RightArm", "4": "LeftLeg", "5": "RightLeg" }, "BorderMode": { "0": "Outline", "1": "Middle", "2": "Inset" }, "BorderStrokePosition": { "0": "Outer", "1": "Center", "2": "Inner" }, "ButtonStyle": { "0": "Custom", "1": "RobloxButtonDefault", "2": "RobloxButton", "3": "RobloxRoundButton", "4": "RobloxRoundDefaultButton", "5": "RobloxRoundDropdownButton" }, "CameraMode": { "0": "Classic", "1": "LockFirstPerson" }, "CameraNavigationModel": { "0": "Roblox", "1": "IndustryCompatible" }, "CameraRotateCursorLock": { "0": "Never", "1": "FpsOnly", "2": "BothModes" }, "CameraSpeedAdjustBinding": { "0": "None", "1": "RmbScroll", "2": "AltScroll" }, "CameraType": { "0": "Fixed", "1": "Attach", "2": "Watch", "3": "Track", "4": "Follow", "5": "Custom", "6": "Scriptable", "7": "Orbital" }, "CaptureType": { "1": "Screenshot", "2": "Video" }, "CharacterControlMode": { "0": "Default", "1": "Legacy", "2": "NoCharacterController", "3": "LuaCharacterController" }, "ChatMode": { "0": "Menu", "1": "TextAndMenu" }, "ChatPrivacyMode": { "0": "AllUsers", "1": "NoOne", "2": "Friends" }, "ChatRestrictionStatus": { "0": "Unknown", "1": "NotRestricted", "2": "Restricted" }, "ChatVersion": { "0": "LegacyChatService", "1": "TextChatService" }, "ClientAnimatorThrottlingMode": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "CollaboratorStatus": { "0": "None", "1": "Editing3D", "2": "Scripting", "3": "PrivateScripting" }, "CollisionFidelity": { "0": "Default", "1": "Hull", "2": "Box", "3": "PreciseConvexDecomposition", "4": "Tunable" }, "CompileTarget": { "0": "Client", "1": "CoreScript", "2": "Studio", "3": "CoreScriptRaw" }, "CompletionAcceptanceBehavior": { "0": "Insert", "1": "Replace", "2": "ReplaceOnEnterInsertOnTab", "3": "InsertOnEnterReplaceOnTab" }, "CompositeValueCurveType": { "0": "ColorRGB", "1": "ColorHSV", "2": "NumberRange", "3": "Rect", "4": "UDim", "5": "UDim2", "6": "Vector2", "7": "Vector3" }, "ComputerCameraMovementMode": { "0": "Default", "1": "Classic", "2": "Follow", "3": "Orbital", "4": "CameraToggle" }, "ComputerMovementMode": { "0": "Default", "1": "KeyboardMouse", "2": "ClickToMove" }, "ConfigSnapshotErrorState": { "0": "None", "1": "LoadFailed" }, "ControlMode": { "0": "Classic", "1": "MouseLockSwitch" }, "CreatorType": { "0": "User", "1": "Group" }, "CustomCameraMode": { "0": "Default", "1": "Classic", "2": "Follow" }, "DebuggerFrameType": { "0": "C", "1": "Lua" }, "DebuggerPauseReason": { "0": "Unknown", "1": "Requested", "2": "Breakpoint", "3": "Exception", "4": "SingleStep", "5": "Entrypoint" }, "DebuggerStatus": { "0": "Success", "1": "Timeout", "2": "ConnectionLost", "3": "InvalidResponse", "4": "InternalError", "5": "InvalidState", "6": "RpcError", "7": "InvalidArgument", "8": "ConnectionClosed" }, "DefaultScriptSyncFileType": { "0": "Lua", "1": "Luau" }, "DevCameraOcclusionMode": { "0": "Zoom", "1": "Invisicam" }, "DevComputerCameraMovementMode": { "0": "UserChoice", "1": "Classic", "2": "Follow", "3": "Orbital", "4": "CameraToggle" }, "DevComputerMovementMode": { "0": "UserChoice", "1": "KeyboardMouse", "2": "ClickToMove", "3": "Scriptable" }, "DevTouchCameraMovementMode": { "0": "UserChoice", "1": "Classic", "2": "Follow", "3": "Orbital" }, "DevTouchMovementMode": { "0": "UserChoice", "1": "Thumbstick", "2": "DPad", "3": "Thumbpad", "4": "ClickToMove", "5": "Scriptable", "6": "DynamicThumbstick" }, "DialogBehaviorType": { "0": "SinglePlayer", "1": "MultiplePlayers" }, "DialogPurpose": { "0": "Quest", "1": "Help", "2": "Shop" }, "DialogTone": { "0": "Neutral", "1": "Friendly", "2": "Enemy" }, "DigitsRigDescriptionSide": { "0": "None", "1": "Left", "2": "Right" }, "DisplayScalingMode": { "0": "Default", "1": "Legacy", "2": "Responsive" }, "DisplaySize": { "0": "Small", "1": "Medium", "2": "Large" }, "DistanceAttenuationMode": { "0": "Custom", "1": "InverseTapered", "2": "Linear", "3": "LinearSquared", "4": "Inverse" }, "DominantAxis": { "0": "Width", "1": "Height" }, "DragDetectorDragStyle": { "0": "TranslateLine", "1": "TranslatePlane", "2": "TranslatePlaneOrLine", "3": "TranslateLineOrPlane", "4": "TranslateViewPlane", "5": "RotateAxis", "6": "RotateTrackball", "7": "Scriptable", "8": "BestForDevice" }, "DragDetectorPermissionPolicy": { "0": "Nobody", "1": "Everybody", "2": "Scriptable" }, "DragDetectorResponseStyle": { "0": "Geometric", "1": "Physical", "2": "Custom" }, "DraggerCoordinateSpace": { "0": "Object", "1": "World" }, "DraggerMovementMode": { "0": "Geometric", "1": "Physical" }, "DraggingScrollBar": { "0": "None", "1": "Horizontal", "2": "Vertical" }, "EasingDirection": { "0": "In", "1": "Out", "2": "InOut" }, "EasingStyle": { "0": "Linear", "1": "Sine", "2": "Back", "3": "Quad", "4": "Quart", "5": "Quint", "6": "Bounce", "7": "Elastic", "8": "Exponential", "9": "Circular", "10": "Cubic", "11": "Bezier", "12": "Spring" }, "EditableStatus": { "0": "Unknown", "1": "Allowed", "2": "Disallowed" }, "ElasticBehavior": { "0": "WhenScrollable", "1": "Always", "2": "Never" }, "EmitterPositionType": { "0": "Parent", "1": "Instance" }, "EnviromentalPhysicsThrottle": { "0": "DefaultAuto", "1": "Disabled", "2": "Always", "3": "Skip2", "4": "Skip4", "5": "Skip8", "6": "Skip16" }, "ExperienceStateCaptureSelectionMode": { "0": "Default", "1": "SafetyHighlightMode" }, "ExplosionType": { "0": "NoCraters", "1": "Craters" }, "ExternalEditorMode": { "0": "SystemDefault", "1": "UserSelectedEditor" }, "FACSDataLod": { "0": "LOD0", "1": "LOD1", "2": "LODCount" }, "FeatureSelectionMode": { "0": "Nearest", "1": "WeightedRandom" }, "FieldOfViewMode": { "0": "Vertical", "1": "Diagonal", "2": "MaxAxis" }, "FillDirection": { "0": "Horizontal", "1": "Vertical" }, "FluidFidelity": { "0": "Automatic", "1": "UseCollisionGeometry", "2": "UsePreciseGeometry" }, "FluidForces": { "0": "Default", "1": "Experimental" }, "FollowTwistBoneAxisMode": { "0": "Local", "1": "Follower", "2": "StartToEndBone" }, "Font": { "0": "Legacy", "1": "Arial", "2": "ArialBold", "3": "SourceSans", "4": "SourceSansBold", "5": "SourceSansLight", "6": "SourceSansItalic", "7": "Bodoni", "8": "Garamond", "9": "Cartoon", "10": "Code", "11": "Highway", "12": "SciFi", "13": "Arcade", "14": "Fantasy", "15": "Antique", "16": "SourceSansSemibold", "17": "Gotham", "18": "GothamMedium", "19": "GothamBold", "20": "GothamBlack", "21": "AmaticSC", "22": "Bangers", "23": "Creepster", "24": "DenkOne", "25": "Fondamento", "26": "FredokaOne", "27": "GrenzeGotisch", "28": "IndieFlower", "29": "JosefinSans", "30": "Jura", "31": "Kalam", "32": "LuckiestGuy", "33": "Merriweather", "34": "Michroma", "35": "Nunito", "36": "Oswald", "37": "PatrickHand", "38": "PermanentMarker", "39": "Roboto", "40": "RobotoCondensed", "41": "RobotoMono", "42": "Sarpanch", "43": "SpecialElite", "44": "TitilliumWeb", "45": "Ubuntu", "46": "BuilderSans", "47": "BuilderSansMedium", "48": "BuilderSansBold", "49": "BuilderSansExtraBold", "50": "Arimo", "51": "ArimoBold", "100": "Unknown" }, "FontSize": { "0": "Size8", "1": "Size9", "2": "Size10", "3": "Size11", "4": "Size12", "5": "Size14", "6": "Size18", "7": "Size24", "8": "Size36", "9": "Size48", "10": "Size28", "11": "Size32", "12": "Size42", "13": "Size60", "14": "Size96" }, "ForceLimitMode": { "0": "Magnitude", "1": "PerAxis" }, "FormFactor": { "0": "Symmetric", "1": "Brick", "2": "Plate", "3": "Custom" }, "FrameStyle": { "0": "Custom", "1": "ChatBlue", "2": "RobloxSquare", "3": "RobloxRound", "4": "ChatGreen", "5": "ChatRed", "6": "DropShadow" }, "FramerateManagerMode": { "0": "Automatic", "1": "On", "2": "Off" }, "FriendsCallingEndReason": { "0": "None", "1": "LocalHangup", "2": "RemoteHangup", "3": "Missed", "4": "Declined", "5": "Failed", "6": "Canceled", "7": "NoReason" }, "FriendsCallingParticipantErrors": { "0": "None", "1": "Unknown", "2": "ConnectionFailed", "3": "PublishFailed", "4": "PermissionDenied" }, "FriendsCallingParticipantLeaveReason": { "0": "None", "1": "Hangup", "2": "Declined", "3": "Missed", "4": "Removed", "5": "Failed", "6": "TimedOut" }, "FriendsCallingParticipantStatus": { "0": "Invited", "1": "Ringing", "2": "Joined", "3": "Declined", "4": "Left", "5": "Removed", "6": "Ineligible", "7": "TimedOut", "8": "Muted" }, "FriendsCallingPhase": { "0": "Idle", "1": "Ringing", "2": "Active", "3": "Ended" }, "FrustumStreamingMode": { "0": "Default", "1": "Enabled", "2": "Disabled", "3": "Automatic" }, "GameAvatarType": { "0": "R6", "1": "R15", "2": "PlayerChoice" }, "GearGenreSetting": { "0": "AllGenres", "1": "MatchingGenreOnly" }, "Genre": { "0": "All", "1": "TownAndCity", "2": "Fantasy", "3": "SciFi", "4": "Ninja", "5": "Scary", "6": "Pirate", "7": "Adventure", "8": "Sports", "9": "Funny", "10": "WildWest", "11": "War", "12": "SkatePark", "13": "Tutorial" }, "GradientTileMode": { "0": "Clamp", "1": "Repeat", "2": "Mirror" }, "GradientType": { "0": "Linear", "1": "Radial", "2": "Conical", "3": "Elliptical" }, "GraphicsMode": { "1": "Automatic", "2": "Direct3D11", "4": "OpenGL", "5": "Metal", "6": "Vulkan", "9": "NoGraphics" }, "GraphicsOptimizationMode": { "0": "Performance", "1": "Balanced", "2": "Quality" }, "GuiState": { "0": "Idle", "1": "Hover", "2": "Press", "3": "NonInteractable" }, "HandlesStyle": { "0": "Resize", "1": "Movement" }, "HapticEffectType": { "0": "Custom", "1": "UIHover", "2": "UIClick", "3": "UINotification", "4": "GameplayExplosion", "5": "GameplayCollision" }, "HighlightDepthMode": { "0": "AlwaysOnTop", "1": "Occluded" }, "HorizontalAlignment": { "0": "Center", "1": "Left", "2": "Right" }, "HoverAnimateSpeed": { "0": "VerySlow", "1": "Slow", "2": "Medium", "3": "Fast", "4": "VeryFast" }, "HumanoidCollisionType": { "0": "OuterBox", "1": "InnerBox" }, "HumanoidDisplayDistanceType": { "0": "Viewer", "1": "Subject", "2": "None" }, "HumanoidHealthDisplayType": { "0": "DisplayWhenDamaged", "1": "AlwaysOn", "2": "AlwaysOff" }, "HumanoidRigType": { "0": "R6", "1": "R15" }, "HumanoidStateType": { "0": "FallingDown", "1": "Ragdoll", "2": "GettingUp", "3": "Jumping", "4": "Swimming", "5": "Freefall", "6": "Flying", "7": "Landed", "8": "Running", "10": "RunningNoPhysics", "11": "StrafingNoPhysics", "12": "Climbing", "13": "Seated", "14": "PlatformStanding", "15": "Dead", "16": "Physics", "18": "None" }, "IKControlConstraintSupport": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "IKControlType": { "0": "Transform", "1": "Position", "2": "Rotation", "3": "LookAt" }, "InOut": { "0": "Edge", "1": "Inset", "2": "Center" }, "InputActionType": { "0": "Bool", "1": "Direction1D", "2": "Direction2D", "3": "Direction3D", "4": "ViewportPosition", "5": "CFrame" }, "InputBindingType": { "0": "Automatic", "1": "Scriptable" }, "InputSink": { "0": "None", "1": "Activate", "100": "All" }, "InputType": { "0": "NoInput", "12": "Constant", "13": "Sin" }, "InternalVideoUsage": { "0": "Default", "1": "WatchPage", "2": "HomeCarousel", "3": "FeatureTileAd", "4": "InterstitialAd" }, "InterpolationThrottlingMode": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "ItemLineAlignment": { "0": "Automatic", "1": "Start", "2": "Center", "3": "End", "4": "Stretch" }, "KeyCode": { "0": "None", "8": "Backspace", "9": "Tab", "12": "Clear", "13": "Return", "19": "Pause", "27": "Escape", "32": "Space", "34": "QuotedDouble", "35": "Hash", "36": "Dollar", "37": "Percent", "38": "Ampersand", "39": "Quote", "40": "LeftParenthesis", "41": "RightParenthesis", "42": "Asterisk", "43": "Plus", "44": "Comma", "45": "Minus", "46": "Period", "47": "Slash", "48": "Zero", "49": "One", "50": "Two", "51": "Three", "52": "Four", "53": "Five", "54": "Six", "55": "Seven", "56": "Eight", "57": "Nine", "58": "Colon", "59": "Semicolon", "60": "LessThan", "61": "Equals", "62": "GreaterThan", "63": "Question", "64": "At", "91": "LeftBracket", "92": "BackSlash", "93": "RightBracket", "94": "Caret", "95": "Underscore", "96": "Backquote", "97": "A", "98": "B", "99": "C", "100": "D", "101": "E", "102": "F", "103": "G", "104": "H", "105": "I", "106": "J", "107": "K", "108": "L", "109": "M", "110": "N", "111": "O", "112": "P", "113": "Q", "114": "R", "115": "S", "116": "T", "117": "U", "118": "V", "119": "W", "120": "X", "121": "Y", "122": "Z", "123": "LeftCurly", "124": "Pipe", "125": "RightCurly", "126": "Tilde", "127": "Delete", "160": "World0", "161": "World1", "162": "World2", "163": "World3", "164": "World4", "165": "World5", "166": "World6", "167": "World7", "168": "World8", "169": "World9", "170": "World10", "171": "World11", "172": "World12", "173": "World13", "174": "World14", "175": "World15", "176": "World16", "177": "World17", "178": "World18", "179": "World19", "180": "World20", "181": "World21", "182": "World22", "183": "World23", "184": "World24", "185": "World25", "186": "World26", "187": "World27", "188": "World28", "189": "World29", "190": "World30", "191": "World31", "192": "World32", "193": "World33", "194": "World34", "195": "World35", "196": "World36", "197": "World37", "198": "World38", "199": "World39", "200": "World40", "201": "World41", "202": "World42", "203": "World43", "204": "World44", "205": "World45", "206": "World46", "207": "World47", "208": "World48", "209": "World49", "210": "World50", "211": "World51", "212": "World52", "213": "World53", "214": "World54", "215": "World55", "216": "World56", "217": "World57", "218": "World58", "219": "World59", "220": "World60", "221": "World61", "222": "World62", "223": "World63", "224": "World64", "225": "World65", "226": "World66", "227": "World67", "228": "World68", "229": "World69", "230": "World70", "231": "World71", "232": "World72", "233": "World73", "234": "World74", "235": "World75", "236": "World76", "237": "World77", "238": "World78", "239": "World79", "240": "World80", "241": "World81", "242": "World82", "243": "World83", "244": "World84", "245": "World85", "246": "World86", "247": "World87", "248": "World88", "249": "World89", "250": "World90", "251": "World91", "252": "World92", "253": "World93", "254": "World94", "255": "World95", "256": "KeypadZero", "257": "KeypadOne", "258": "KeypadTwo", "259": "KeypadThree", "260": "KeypadFour", "261": "KeypadFive", "262": "KeypadSix", "263": "KeypadSeven", "264": "KeypadEight", "265": "KeypadNine", "266": "KeypadPeriod", "267": "KeypadDivide", "268": "KeypadMultiply", "269": "KeypadMinus", "270": "KeypadPlus", "271": "KeypadEnter", "272": "KeypadEquals", "273": "Up", "274": "Down", "275": "Right", "276": "Left", "277": "Insert", "278": "Home", "279": "End", "280": "PageUp", "281": "PageDown", "282": "F1", "283": "F2", "284": "F3", "285": "F4", "286": "F5", "287": "F6", "288": "F7", "289": "F8", "290": "F9", "291": "F10", "292": "F11", "293": "F12", "294": "F13", "295": "F14", "296": "F15", "300": "NumLock", "301": "CapsLock", "302": "ScrollLock", "303": "RightShift", "304": "LeftShift", "305": "RightControl", "306": "LeftControl", "307": "RightAlt", "308": "LeftAlt", "309": "RightMeta", "310": "LeftMeta", "311": "LeftSuper", "312": "RightSuper", "313": "Mode", "314": "Compose", "315": "Help", "316": "Print", "317": "SysReq", "318": "Break", "319": "Menu", "320": "Power", "321": "Euro", "322": "Undo", "1000": "ButtonX", "1001": "ButtonY", "1002": "ButtonA", "1003": "ButtonB", "1004": "ButtonR1", "1005": "ButtonL1", "1006": "ButtonR2", "1007": "ButtonL2", "1008": "ButtonR3", "1009": "ButtonL3", "1010": "ButtonStart", "1011": "ButtonSelect", "1012": "DPadLeft", "1013": "DPadRight", "1014": "DPadUp", "1015": "DPadDown", "1016": "Thumbstick1", "1017": "Thumbstick2", "1018": "Thumbstick1Up", "1019": "Thumbstick1Down", "1020": "Thumbstick1Left", "1021": "Thumbstick1Right", "1022": "Thumbstick2Up", "1023": "Thumbstick2Down", "1024": "Thumbstick2Left", "1025": "Thumbstick2Right", "1026": "MouseLeftButton", "1027": "MouseRightButton", "1028": "MouseMiddleButton", "1029": "MouseBackButton", "1030": "MouseNoButton", "1031": "MouseX", "1032": "MouseY", "1033": "MousePosition", "1034": "TouchPosition", "1035": "MouseWheel", "1040": "TrackpadPan", "1045": "TrackpadPinch", "1048": "MouseDelta", "1049": "TouchDelta", "1050": "TouchPinch", "1051": "ButtonCenter", "1052": "ButtonBack", "1053": "ButtonUp", "1054": "ButtonDown", "1055": "ButtonLeft", "1056": "ButtonRight", "1061": "RotationRate", "1062": "PitchRate", "1063": "YawRate", "1064": "RollRate", "1070": "LinearAcceleration", "1075": "Gravity", "1080": "PitchTilt", "1081": "RollTilt", "1082": "SpatialOrientation" }, "LeftRight": { "0": "Left", "1": "Center", "2": "Right" }, "LightAttenuationMode": { "0": "Legacy", "1": "Realistic" }, "LightingStyle": { "0": "Realistic", "1": "Soft" }, "LineJoinMode": { "0": "Round", "1": "Bevel", "2": "Miter" }, "ListDisplayMode": { "0": "Horizontal", "1": "Vertical" }, "ListenerLocation": { "0": "Default", "1": "None", "2": "Character", "3": "Camera" }, "ListenerPositionType": { "0": "Parent", "1": "Instance" }, "ListenerType": { "0": "Camera", "1": "CFrame", "2": "ObjectPosition", "3": "ObjectCFrame" }, "LoadCharacterLayeredClothing": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "LoadDynamicHeads": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "LuauTypeCheckMode": { "0": "Default", "1": "NoCheck", "2": "Nonstrict", "3": "Strict" }, "MakeupType": { "0": "Face", "1": "Lip", "2": "Eye" }, "MatchmakingType": { "1": "Default", "2": "XboxOnly", "3": "PlayStationOnly" }, "Material": { "256": "Plastic", "272": "SmoothPlastic", "288": "Neon", "512": "Wood", "528": "WoodPlanks", "784": "Marble", "788": "Basalt", "800": "Slate", "804": "CrackedLava", "816": "Concrete", "820": "Limestone", "832": "Granite", "836": "Pavement", "848": "Brick", "864": "Pebble", "880": "Cobblestone", "896": "Rock", "912": "Sandstone", "1040": "CorrodedMetal", "1056": "DiamondPlate", "1072": "Foil", "1088": "Metal", "1280": "Grass", "1284": "LeafyGrass", "1296": "Sand", "1312": "Fabric", "1328": "Snow", "1344": "Mud", "1360": "Ground", "1376": "Asphalt", "1392": "Salt", "1536": "Ice", "1552": "Glacier", "1568": "Glass", "1584": "ForceField", "1792": "Air", "2048": "Water", "2304": "Cardboard", "2305": "Carpet", "2306": "CeramicTiles", "2307": "ClayRoofTiles", "2308": "RoofShingles", "2309": "Leather", "2310": "Plaster", "2311": "Rubber" }, "MaterialPattern": { "0": "Regular", "1": "Organic" }, "MembershipType": { "0": "None", "1": "BuildersClub", "2": "TurboBuildersClub", "3": "OutrageousBuildersClub", "4": "Premium" }, "MeshPartDetailLevel": { "0": "DistanceBased", "1": "Level00", "2": "Level01", "3": "Level02", "4": "Level03", "5": "Level04", "6": "Level05", "7": "Level06", "8": "Level07", "9": "Level08", "10": "Level09" }, "MeshPartHeadsAndAccessories": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "MeshScaleUnit": { "0": "Stud", "1": "Meter", "2": "CM", "3": "MM", "4": "Foot", "5": "Inch" }, "MeshType": { "0": "Head", "1": "Torso", "2": "Wedge", "3": "Sphere", "4": "Cylinder", "5": "FileMesh", "6": "Brick", "7": "Prism", "8": "Pyramid", "9": "ParallelRamp", "10": "RightAngleRamp", "11": "CornerWedge" }, "ModelLevelOfDetail": { "0": "Automatic", "1": "StreamingMesh", "2": "Disabled", "4": "SLIM" }, "ModelStreamingBehavior": { "0": "Default", "1": "Legacy", "2": "Improved" }, "ModelStreamingMode": { "0": "Default", "1": "Atomic", "2": "Persistent", "3": "PersistentPerPlayer", "4": "Nonatomic" }, "MouseBehavior": { "0": "Default", "1": "LockCenter", "2": "LockCurrentPosition" }, "MoveState": { "0": "Stopped", "1": "Coasting", "2": "Pushing", "3": "Stopping", "4": "AirFree" }, "NameOcclusion": { "0": "NoOcclusion", "1": "EnemyOcclusion", "2": "OccludeAll" }, "NavigationGenerationScope": { "0": "All", "1": "Include", "2": "Agent" }, "NavigationModifierMode": { "0": "Obstacle", "1": "Ignored", "2": "Excluded" }, "NavigationPathFollowerStatus": { "0": "Ready", "1": "Waiting", "2": "TraversingPath", "3": "TraversingLink", "4": "Arrived", "5": "Failed" }, "NegateOperationHiddenHistory": { "0": "None", "1": "NegatedUnion", "2": "NegatedIntersection" }, "NetworkOwnership": { "0": "Automatic", "1": "Manual", "2": "OnContact" }, "NetworkStatus": { "0": "Unknown", "1": "Connected", "2": "Disconnected" }, "NoiseType": { "0": "SimplexGabor" }, "NormalId": { "0": "Right", "1": "Top", "2": "Back", "3": "Left", "4": "Bottom", "5": "Front" }, "OrientationAlignmentMode": { "0": "OneAttachment", "1": "TwoAttachment" }, "OrthographicMode": { "0": "Vertical", "1": "Horizontal", "2": "Diagonal", "3": "MaxAxis" }, "OutputLayoutMode": { "0": "Horizontal", "1": "Vertical" }, "OverrideMouseIconBehavior": { "0": "None", "1": "ForceShow", "2": "ForceHide" }, "PackagePermission": { "0": "None", "1": "NoAccess", "2": "Revoked", "3": "UseView", "4": "Edit", "5": "Own" }, "PartType": { "0": "Ball", "1": "Block", "2": "Cylinder", "3": "Wedge", "4": "CornerWedge", "5": "Capsule" }, "ParticleEmitter2DEmissionMode": { "0": "Point", "1": "BoundingBox" }, "ParticleEmitterShape": { "0": "Box", "1": "Sphere", "2": "Cylinder", "3": "Disc" }, "ParticleEmitterShapeInOut": { "0": "Outward", "1": "Inward", "2": "InAndOut" }, "ParticleEmitterShapeStyle": { "0": "Volume", "1": "Surface" }, "ParticleFlipbookLayout": { "0": "None", "1": "Grid2x2", "2": "Grid4x4", "3": "Grid8x8", "4": "Custom" }, "ParticleFlipbookMode": { "0": "Loop", "1": "OneShot", "2": "PingPong", "3": "Random" }, "ParticleOrientation": { "0": "FacingCamera", "1": "FacingCameraWorldUp", "2": "VelocityParallel", "3": "VelocityPerpendicular" }, "PathStatus": { "0": "Success", "1": "ClosestNoPath", "2": "ClosestOutOfRange", "3": "FailStartNotEmpty", "4": "FailFinishNotEmpty", "5": "NoPath" }, "PathfindingUseImprovedSearch": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "PeoplePageLayout": { "0": "Card", "1": "List" }, "PermissionLevelShown": { "0": "Game", "1": "RobloxGame", "2": "RobloxScript", "3": "Studio", "4": "Roblox" }, "PhysicalConstraintType": { "0": "AnimationConstraint", "1": "Motor6D" }, "PhysicsSteppingMethod": { "0": "Default", "1": "Fixed", "2": "Adaptive" }, "PioneerSource": { "0": "Roblox", "1": "DaveyBazooka", "2": "Oof", "3": "RobloxPioneerTest" }, "PlaybackState": { "0": "Begin", "1": "Delayed", "2": "Playing", "3": "Paused", "4": "Completed", "5": "Cancelled" }, "PlayerCharacterDestroyBehavior": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "PlayerDeviceTrustLevel": { "0": "Pending", "1": "Unknown", "2": "None", "3": "Standard", "4": "Full" }, "PlayerPresence": { "0": "Loading", "1": "Connected" }, "PluginConnectionTargetType": { "0": "Edit", "1": "Test" }, "PoseEasingDirection": { "0": "In", "1": "Out", "2": "InOut" }, "PoseEasingStyle": { "0": "Linear", "1": "Constant", "2": "Elastic", "3": "Cubic", "4": "Bounce", "5": "CubicV2" }, "PositionAlignmentMode": { "0": "OneAttachment", "1": "TwoAttachment" }, "PredictionMode": { "0": "Automatic", "1": "On", "2": "Off" }, "PredictiveStreamingMode": { "0": "Default", "1": "Enabled", "2": "Disabled" }, "PreferredInput": { "0": "KeyboardAndMouse", "1": "Gamepad", "2": "Touch", "3": "MicroGamepad" }, "PreferredTextSize": { "1": "Medium", "2": "Large", "3": "Larger", "4": "Largest" }, "ProjectionType": { "0": "Perspective", "1": "Orthographic" }, "PropertyStatus": { "0": "Ok", "1": "Warning", "2": "Error" }, "ProximityPromptExclusivity": { "0": "OnePerButton", "1": "OneGlobally", "2": "AlwaysShow" }, "ProximityPromptStyle": { "0": "Default", "1": "Custom" }, "QualityLevel": { "0": "Automatic", "1": "Level01", "2": "Level02", "3": "Level03", "4": "Level04", "5": "Level05", "6": "Level06", "7": "Level07", "8": "Level08", "9": "Level09", "10": "Level10", "11": "Level11", "12": "Level12", "13": "Level13", "14": "Level14", "15": "Level15", "16": "Level16", "17": "Level17", "18": "Level18", "19": "Level19", "20": "Level20", "21": "Level21" }, "R15CollisionType": { "0": "OuterBox", "1": "InnerBox" }, "RejectCharacterDeletions": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "RenderFidelity": { "0": "Automatic", "1": "Precise", "2": "Performance" }, "RenderingCacheOptimizationMode": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "RenderingTestComparisonMethod": { "0": "psnr", "1": "diff" }, "ReplicationMode": { "0": "Automatic", "1": "Low", "2": "Medium", "3": "High" }, "ResamplerMode": { "0": "Default", "1": "Pixelated" }, "ReservedHighlightId": { "0": "Standard", "131072": "Active", "262144": "Hover", "524288": "Selection", "1048576": "NegatedPart" }, "RestPose": { "0": "Default", "1": "RotationsReset", "2": "Custom" }, "ReturnKeyType": { "0": "Default", "1": "Done", "2": "Go", "3": "Next", "4": "Search", "5": "Send" }, "ReverbType": { "0": "NoReverb", "1": "GenericReverb", "2": "PaddedCell", "3": "Room", "4": "Bathroom", "5": "LivingRoom", "6": "StoneRoom", "7": "Auditorium", "8": "ConcertHall", "9": "Cave", "10": "Arena", "11": "Hangar", "12": "CarpettedHallway", "13": "Hallway", "14": "StoneCorridor", "15": "Alley", "16": "Forest", "17": "City", "18": "Mountains", "19": "Quarry", "20": "Plain", "21": "ParkingLot", "22": "SewerPipe", "23": "UnderWater" }, "RigScale": { "0": "Default", "1": "Rthro", "2": "RthroNarrow" }, "RigType": { "0": "R15", "1": "CustomHumanoid", "2": "Custom", "3": "None" }, "RollOffMode": { "0": "Inverse", "1": "Linear", "2": "LinearSquare", "3": "InverseTapered" }, "RolloutState": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "RotationOrder": { "0": "XYZ", "1": "XZY", "2": "YZX", "3": "YXZ", "4": "ZXY", "5": "ZYX" }, "RotationType": { "0": "MovementRelative", "1": "CameraRelative" }, "RtlTextSupport": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "RunContext": { "0": "Legacy", "1": "Server", "2": "Client", "3": "Plugin" }, "RunState": { "0": "Stopped", "1": "Running", "2": "Paused" }, "RuntimeUndoBehavior": { "0": "Aggregate", "1": "Snapshot", "2": "Hybrid" }, "SafeAreaCompatibility": { "0": "None", "1": "FullscreenExtension" }, "SandboxedInstanceMode": { "0": "Default", "1": "Experimental" }, "SavedQualitySetting": { "0": "Automatic", "1": "QualityLevel1", "2": "QualityLevel2", "3": "QualityLevel3", "4": "QualityLevel4", "5": "QualityLevel5", "6": "QualityLevel6", "7": "QualityLevel7", "8": "QualityLevel8", "9": "QualityLevel9", "10": "QualityLevel10" }, "ScaleType": { "0": "Stretch", "1": "Slice", "2": "Tile", "3": "Fit", "4": "Crop" }, "ScreenInsets": { "0": "None", "1": "DeviceSafeInsets", "2": "CoreUISafeInsets", "3": "TopbarSafeInsets" }, "ScreenOrientation": { "0": "LandscapeLeft", "1": "LandscapeRight", "2": "LandscapeSensor", "3": "Portrait", "4": "Sensor" }, "ScrollBarInset": { "0": "None", "1": "ScrollBar", "2": "Always" }, "ScrollingDirection": { "1": "X", "2": "Y", "4": "XY" }, "SelectionBehavior": { "0": "Escape", "1": "Stop" }, "SelectionRenderMode": { "0": "Outlines", "1": "BoundingBoxes", "2": "Both" }, "SensorMode": { "0": "Floor", "1": "Ladder", "2": "ClassicFloor", "3": "ClassicLadder" }, "SensorUpdateType": { "0": "OnRead", "1": "Manual" }, "ServerLiveEditingMode": { "0": "Uninitialized", "1": "Enabled", "2": "Disabled" }, "ServiceVisibility": { "0": "Always", "1": "Off", "2": "WithChildren" }, "SignalBehavior": { "0": "Default", "1": "Immediate", "2": "Deferred", "3": "AncestryDeferred" }, "SimulationMode": { "0": "Default", "1": "Enabled", "2": "Disabled" }, "SizeConstraint": { "0": "RelativeXY", "1": "RelativeXX", "2": "RelativeYY" }, "SlimTranscoderStatus": { "0": "Unknown", "1": "Transcoding", "2": "Succeeded", "3": "Failed" }, "SolverConvergenceMetricType": { "0": "IterationBased", "1": "AlgorithmAgnostic" }, "SolverConvergenceVisualizationMode": { "0": "Disabled", "1": "PerIsland", "2": "PerEdge" }, "SortOrder": { "0": "Name", "1": "Custom", "2": "LayoutOrder" }, "StartCorner": { "0": "TopLeft", "1": "TopRight", "2": "BottomLeft", "3": "BottomRight" }, "StreamOutBehavior": { "0": "Default", "1": "LowMemory", "2": "Opportunistic" }, "StreamingIntegrityMode": { "0": "Default", "1": "Disabled", "2": "MinimumRadiusPause", "3": "PauseOutsideLoadedArea" }, "StreamingPauseMode": { "0": "Default", "1": "Disabled", "2": "ClientPhysicsPause" }, "StrokeSizingMode": { "0": "FixedSize", "1": "ScaledSize" }, "StudioAction": { "0": "Undo", "1": "Redo", "2": "SelectAll", "3": "DeleteSelected", "4": "DuplicateSelection", "5": "ClearSelection", "6": "ZoomExtents", "61": "Copy", "62": "Cut", "63": "Paste" }, "StudioCameraMode": { "0": "Adaptive", "1": "FirstPerson", "2": "Orbit" }, "StudioCaptureBufferStatus": { "0": "NotStarted", "1": "Pending", "2": "Ready", "3": "Error" }, "StudioCaptureScreenshotFormat": { "0": "RGBA8", "1": "PNG" }, "StudioDataModelType": { "0": "Edit", "1": "PlayClient", "2": "PlayServer", "3": "Standalone", "4": "None" }, "StudioScriptEditorColorPresets": { "0": "RobloxDefault", "1": "Extra1", "2": "Extra2", "3": "Custom" }, "Style": { "0": "AlternatingSupports", "1": "BridgeStyleSupports", "2": "NoSupports" }, "SurfaceGuiShape": { "0": "Flat", "1": "CurvedHorizontally" }, "SurfaceGuiSizingMode": { "0": "FixedSize", "1": "PixelsPerStud" }, "SurfaceType": { "0": "Smooth", "1": "Glue", "2": "Weld", "3": "Studs", "4": "Inlet", "5": "Universal", "6": "Hinge", "7": "Motor", "8": "SteppingMotor", "10": "SmoothNoOutlines" }, "TableMajorAxis": { "0": "RowMajor", "1": "ColumnMajor" }, "Technology": { "0": "Legacy", "1": "Voxel", "2": "Compatibility", "3": "ShadowMap", "4": "Future", "5": "Unified" }, "TerrainAcquisitionMethod": { "0": "None", "1": "Legacy", "2": "Template", "3": "Generate", "4": "Import", "5": "Convert", "6": "EditAddTool", "7": "EditSeaLevelTool", "8": "EditReplaceTool", "9": "RegionFillTool", "10": "RegionPasteTool", "11": "Other" }, "TerrainFace": { "0": "Top", "1": "Side", "2": "Bottom" }, "TestCaseStatus": { "0": "Pass", "1": "Fail", "2": "TimedOut", "3": "Skipped", "4": "Cancelled", "5": "Unsupported" }, "TestRunStatus": { "0": "Pass", "1": "Fail", "2": "NoTests", "3": "Skipped" }, "TextChannelDisplayMode": { "0": "AllTextChannels", "1": "DefaultTextChannels" }, "TextChatCommandMatchMode": { "0": "StartsWith", "1": "Exact", "2": "WholeWord" }, "TextChatMessageStatus": { "1": "Unknown", "2": "Success", "3": "Sending", "4": "TextFilterFailed", "5": "Floodchecked", "6": "InvalidPrivacySettings", "7": "InvalidTextChannelPermissions", "8": "MessageTooLong", "9": "ModerationTimeout" }, "TextDirection": { "0": "Auto", "1": "LeftToRight", "2": "RightToLeft" }, "TextInputType": { "0": "Default", "1": "NoSuggestions", "2": "Number", "3": "Email", "4": "Phone", "5": "Password", "6": "PasswordShown", "7": "Username", "8": "OneTimePassword", "9": "NewPassword", "10": "NewPasswordShown", "11": "AlphanumericCode" }, "TextTruncate": { "0": "None", "1": "AtEnd", "2": "SplitWord" }, "TextXAlignment": { "0": "Left", "1": "Right", "2": "Center" }, "TextYAlignment": { "0": "Top", "1": "Center", "2": "Bottom" }, "TextureMode": { "0": "Stretch", "1": "Wrap", "2": "Static" }, "ThreadPoolConfig": { "0": "Auto", "1": "Threads1", "2": "Threads2", "3": "Threads3", "4": "Threads4", "8": "Threads8", "16": "Threads16", "101": "PerCore1", "102": "PerCore2", "103": "PerCore3", "104": "PerCore4" }, "TickCountSampleMethod": { "0": "Fast", "1": "Benchmark", "2": "Precise" }, "TonemapperPreset": { "0": "Default", "1": "Retro" }, "TopBottom": { "0": "Top", "1": "Center", "2": "Bottom" }, "TouchCameraMovementMode": { "0": "Default", "1": "Classic", "2": "Follow", "3": "Orbital" }, "TouchMovementMode": { "0": "Default", "1": "Thumbstick", "2": "DPad", "3": "Thumbpad", "4": "ClickToMove", "5": "DynamicThumbstick" }, "TrackerExtrapolationFlagMode": { "0": "ForceDisabled", "1": "ExtrapolateFacsAndPose", "2": "ExtrapolateFacsOnly", "3": "Auto" }, "TrackerFaceTrackingStatus": { "0": "FaceTrackingSuccess", "1": "FaceTrackingNoFaceFound", "2": "FaceTrackingUnknown", "3": "FaceTrackingLost", "4": "FaceTrackingHasTrackingError", "5": "FaceTrackingIsOccluded", "6": "FaceTrackingUninitialized" }, "TrackerLodFlagMode": { "0": "ForceFalse", "1": "ForceTrue", "2": "Auto" }, "TrackerLodValueMode": { "0": "Force0", "1": "Force1", "2": "Auto" }, "TrackerMode": { "0": "None", "1": "Audio", "2": "Video", "3": "AudioVideo" }, "TrackerType": { "0": "None", "1": "Face", "2": "UpperBody" }, "TriStateBoolean": { "0": "Unknown", "1": "True", "2": "False" }, "UIBlurStrength": { "0": "Light", "1": "Medium", "2": "Heavy" }, "UICaptureMode": { "0": "All", "1": "None" }, "UIDragDetectorBoundingBehavior": { "0": "Automatic", "1": "EntireObject", "2": "HitPoint" }, "UIDragDetectorDragRelativity": { "0": "Absolute", "1": "Relative" }, "UIDragDetectorDragSpace": { "0": "Parent", "1": "LayerCollector", "2": "Reference" }, "UIDragDetectorDragStyle": { "0": "TranslatePlane", "1": "TranslateLine", "2": "Rotate", "3": "Scriptable" }, "UIDragDetectorResponseStyle": { "0": "Offset", "1": "Scale", "2": "CustomOffset", "3": "CustomScale" }, "UIDragSpeedAxisMapping": { "0": "XY", "1": "XX", "2": "YY" }, "UIFlexAlignment": { "0": "None", "1": "Fill", "2": "SpaceAround", "3": "SpaceBetween", "4": "SpaceEvenly" }, "UIFlexMode": { "0": "None", "1": "Grow", "2": "Shrink", "3": "Fill", "4": "Custom" }, "UIInteractionMode": { "0": "AllowUserChoice", "1": "FocusSelection", "2": "VirtualCursor" }, "UITheme": { "0": "Light", "1": "Dark" }, "UsageContext": { "0": "Default", "1": "Preview" }, "UserCFrame": { "0": "Head", "1": "LeftHand", "2": "RightHand", "3": "Floor" }, "UserIdMode": { "0": "Invalid", "1": "Global", "2": "Domain" }, "UserInputState": { "0": "Begin", "1": "Change", "2": "End", "3": "Cancel", "4": "None" }, "UserInputType": { "0": "MouseButton1", "1": "MouseButton2", "2": "MouseButton3", "3": "MouseWheel", "4": "MouseMovement", "7": "Touch", "8": "Keyboard", "9": "Focus", "10": "Accelerometer", "11": "Gyro", "12": "Gamepad1", "13": "Gamepad2", "14": "Gamepad3", "15": "Gamepad4", "16": "Gamepad5", "17": "Gamepad6", "18": "Gamepad7", "19": "Gamepad8", "20": "TextInput", "21": "InputMethod", "22": "None" }, "VRComfortSetting": { "0": "Comfort", "1": "Normal", "2": "Expert", "3": "Custom" }, "VRControllerModelMode": { "0": "Disabled", "1": "Transparent" }, "VRLaserPointerMode": { "0": "Disabled", "1": "Pointer", "2": "DualPointer" }, "VRPresentationMode": { "0": "Stereo", "1": "Flat" }, "VRSafetyBubbleMode": { "0": "NoOne", "1": "OnlyFriends", "2": "Anyone" }, "VRScaling": { "0": "World", "1": "Off" }, "VRSessionState": { "0": "Undefined", "1": "Idle", "2": "Visible", "3": "Focused", "4": "Stopping" }, "VelocityConstraintMode": { "0": "Line", "1": "Plane", "2": "Vector" }, "VerticalAlignment": { "0": "Center", "1": "Top", "2": "Bottom" }, "VerticalScrollBarPosition": { "0": "Right", "1": "Left" }, "VideoDeviceCaptureQuality": { "0": "Default", "1": "Low", "2": "Medium", "3": "High" }, "VideoSampleSize": { "0": "Small", "1": "Medium", "2": "Large", "3": "Full" }, "ViewMode": { "0": "None", "1": "GeometryComplexity", "2": "Transparent", "3": "Decal" }, "VirtualCursorMode": { "0": "Default", "1": "Disabled", "2": "Enabled" }, "VoiceChatDistanceAttenuationType": { "0": "Inverse", "1": "Legacy" }, "VoiceChatState": { "0": "Idle", "1": "Joining", "2": "JoiningRetry", "3": "Joined", "4": "Leaving", "5": "Ended", "6": "Failed" }, "VolumetricAudio": { "0": "Disabled", "1": "Automatic", "2": "Enabled" }, "WebSocketState": { "0": "Connecting", "1": "Open", "2": "Closing", "3": "Closed" }, "WebStreamClientState": { "0": "Connecting", "1": "Open", "2": "Error", "3": "Closed" }, "WindSoundProfile": { "0": "Turbulence", "1": "Whistle", "2": "Foliage" }, "WrapLayerAutoSkin": { "0": "Disabled", "1": "EnabledPreserve", "2": "EnabledOverride" }, "WrapLayerDebugMode": { "0": "None", "1": "BoundCage", "2": "LayerCage", "3": "BoundCageAndLinks", "4": "Reference", "5": "Rbf", "6": "OuterCage", "7": "ReferenceMeshAfterMorph", "8": "HSROuterDetail", "9": "HSROuter", "10": "HSRInner", "11": "HSRInnerReverse", "12": "LayerCageFittedToBase", "13": "LayerCageFittedToPrev", "14": "PreWrapDeformerOuterCage", "15": "SkinningTransfer" }, "WrapTargetDebugMode": { "0": "None", "1": "TargetCageOriginal", "2": "TargetCageCompressed", "3": "TargetCageInterface", "4": "TargetLayerCageOriginal", "5": "TargetLayerCageCompressed", "6": "TargetLayerInterface", "7": "Rbf", "8": "OuterCageDetail", "9": "PreWrapDeformerCage" }, "ZIndexBehavior": { "0": "Global", "1": "Sibling" } };
var displayName = { "BackAccessoryOverrideStorage": "BackAccessoryOverride", "FaceAccessoryOverrideStorage": "FaceAccessoryOverride", "FrontAccessoryOverrideStorage": "FrontAccessoryOverride", "HairAccessoryOverrideStorage": "HairAccessoryOverride", "HeadAccessoryOverrideStorage": "HeadAccessoryOverride", "NeckAccessoryOverrideStorage": "NeckAccessoryOverride", "ShoulderAccessoryOverrideStorage": "ShoulderAccessoryOverride", "WaistAccessoryOverrideStorage": "WaistAccessoryOverride", "ClimbAnimationOverrideStorage": "ClimbAnimationOverride", "FallAnimationOverrideStorage": "FallAnimationOverride", "IdleAltAnimationOverrideStorage": "IdleAltAnimationOverride", "IdleAnimationOverrideStorage": "IdleAnimationOverride", "JumpAnimationOverrideStorage": "JumpAnimationOverride", "MoodAnimationOverrideStorage": "MoodAnimationOverride", "RunAnimationOverrideStorage": "RunAnimationOverride", "SwimAnimationOverrideStorage": "SwimAnimationOverride", "SwimIdleAnimationOverrideStorage": "SwimIdleAnimationOverride", "WalkAnimationOverrideStorage": "WalkAnimationOverride", "HeadOverrideStorage": "HeadOverride", "LeftArmOverrideStorage": "LeftArmOverride", "LeftLegOverrideStorage": "LeftLegOverride", "RightArmOverrideStorage": "RightArmOverride", "RightLegOverrideStorage": "RightLegOverride", "TorsoOverrideStorage": "TorsoOverride", "ClassicPantsOverrideStorage": "ClassicPantsOverride", "ClassicShirtOverrideStorage": "ClassicShirtOverride", "ClassicTShirtOverrideStorage": "ClassicTShirtOverride", "DressSkirtAccessoryOverrideStorage": "DressSkirtAccessoryOverride", "JacketAccessoryOverrideStorage": "JacketAccessoryOverride", "LeftShoeAccessoryOverrideStorage": "LeftShoeAccessoryOverride", "PantsAccessoryOverrideStorage": "PantsAccessoryOverride", "RightShoeAccessoryOverrideStorage": "RightShoeAccessoryOverride", "ShirtAccessoryOverrideStorage": "ShirtAccessoryOverride", "ShortsAccessoryOverrideStorage": "ShortsAccessoryOverride", "SweaterAccessoryOverrideStorage": "SweaterAccessoryOverride", "TShirtAccessoryOverrideStorage": "TShirtAccessoryOverride", "Color3uint8": "Color", "MaterialVariantSerialized": "MaterialVariant", "size": "Size", "heat_xml": "Heat", "size_xml": "Size", "formFactorRaw": "FormFactor", "archivable": "Archivable", "AttributesSerialize": "Attributes", "DefinesCapabilities": "Sandboxed", "Use2022MaterialsXml": "Use2022Materials", "ScaleFactor": "Scale", "PackageContentSerialize": "PackageContent", "shape": "Shape", "MaxPlayersInternal": "MaxPlayers", "PreferredPlayersInternal": "PreferredPlayers", "opacity_xml": "Opacity", "riseVelocity_xml": "RiseVelocity", "xmlRead_MaxDistance_3": "RollOffMaxDistance", "EmitterSize": "RollOffMinDistance", "AvatarJointUpgrade_SerializedRollout": "AvatarJointUpgrade", "PropertiesSerialize": "Properties", "Part0Internal": "Part0", "Part1Internal": "Part1", "SignalBehavior2": "SignalBehavior" };

// src/values.js
var FLOATY = /* @__PURE__ */ new Set(["float", "udim", "udim2", "ray", "color3", "vector", "cframe", "optcframe", "range", "rect", "physical", "numberseq", "colorseq"]);
var closeEnough = (a, b) => a === b || Math.abs(a - b) <= Math.max(1e-5, 1e-6 * Math.max(Math.abs(a), Math.abs(b)));
function sameBytes(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function valueAt(col, row) {
  if (col.stride) return col.data.subarray(row * col.stride, (row + 1) * col.stride);
  return col.data[row];
}
function compareValues(kind, a, b) {
  if (kind === "string" || kind === "blob") return sameBytes(a, b) ? 0 : 2;
  if (kind === "text") return a === b ? 0 : 2;
  if (kind === "contentmap") {
    if (a.bundle !== b.bundle || a.entries.size !== b.entries.size) return 2;
    for (const [k, v] of a.entries) {
      const w = b.entries.get(k);
      if (!w || !sameBytes(v, w)) return 2;
    }
    return 0;
  }
  if (a.length !== b.length) return 2;
  let worst = 0;
  for (let i = 0; i < a.length; i++) {
    if (Object.is(a[i], b[i]) || a[i] === b[i]) continue;
    if (!FLOATY.has(kind) || !closeEnough(a[i], b[i])) return 2;
    worst = 1;
  }
  return worst;
}
function compareCells(ca, ra, cb, rb2) {
  if (ca.kind !== cb.kind || ca.stride !== cb.stride) return 2;
  if (!ca.stride) return compareValues(ca.kind, ca.data[ra], cb.data[rb2]);
  const s = ca.stride;
  const x = ca.data;
  const y = cb.data;
  let same = true;
  for (let k = 0, i = ra * s, j = rb2 * s; k < s; k++, i++, j++) {
    if (x[i] !== y[j]) {
      same = false;
      break;
    }
  }
  return same ? 0 : compareValues(ca.kind, valueAt(ca, ra), valueAt(cb, rb2));
}
var propLabel = (name) => displayName[name] ?? name;
function enumName(className, prop, value) {
  const e = enumOfProp[prop];
  const en2 = typeof e === "string" ? e : e?.[className] ?? e?.["*"];
  return en2 ? enumItems[en2]?.[value] : void 0;
}
function num(v) {
  if (typeof v === "bigint") return v.toString();
  if (!Number.isFinite(v)) return Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf";
  if (Number.isInteger(v)) return String(v);
  const s = Math.abs(v) < 1e-3 ? v.toPrecision(3) : v.toFixed(3);
  return String(Number(s));
}
var nums = (a) => Array.from(a, num).join(", ");
var byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
var size = (n) => n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
var FACES = ["Front", "Bottom", "Left", "Back", "Top", "Right"];
var bits = (v, names) => names.filter((_, i) => v & 1 << i).join(", ") || "none";
function orientation(m) {
  const [r00, r01, r02, r10, r11, r12, , , r22] = m;
  const x = Math.asin(Math.min(1, Math.max(-1, -r12)));
  let y;
  let z;
  if (Math.abs(r12) < 0.99999) {
    y = Math.atan2(r02, r22);
    z = Math.atan2(r10, r11);
  } else {
    y = Math.atan2(-m[6], r00);
    z = 0;
  }
  void r01;
  return [x, y, z].map((v) => Math.round(v * 180 / Math.PI * 1e3) / 1e3 + 0);
}
var LIMIT = 400;
var clip = (s) => s.length > LIMIT ? `${s.slice(0, LIMIT)}… (${s.length} characters)` : s;
function showBytes(b) {
  if (b.length === 0) return '""';
  const s = decodeText(b);
  if (/[\u0000-\u0008\u000e-\u001f\ufffd]/.test(s)) return `binary data, ${size(b.length)}`;
  return JSON.stringify(clip(s));
}
function show(kind, v, className, prop) {
  switch (kind) {
    case "string":
      return showBytes(v);
    case "blob":
      return `binary data, ${size(v.length)}`;
    case "text":
      return v === "" ? '""' : clip(v);
    case "bool":
      return v[0] ? "true" : "false";
    case "enum":
      return enumName(className, prop, v[0]) ?? String(v[0]);
    case "brickcolor":
      return `BrickColor ${v[0]}`;
    case "rgb":
      return `RGB ${nums(v)}`;
    case "color3":
      return Array.from(v).every((c) => c >= 0 && c <= 1) ? `RGB ${Array.from(v, byte).join(", ")}` : `Color3 ${nums(v)}`;
    case "udim2":
      return `{${num(v[0])}, ${num(v[1])}}, {${num(v[2])}, ${num(v[3])}}`;
    case "cframe":
    case "optcframe": {
      if (kind === "optcframe" && !v[12]) return "none";
      const o = orientation(v.slice(3, 12));
      return `position ${nums(v.slice(0, 3))}${o.some(Boolean) ? `, rotation ${nums(o)}` : ""}`;
    }
    case "faces":
      return bits(v[0], FACES);
    case "axes":
      return bits(v[0], ["X", "Y", "Z"]);
    case "range":
      return `${num(v[0])} to ${num(v[1])}`;
    case "physical":
      return v[0] ? `density ${num(v[1])}, friction ${num(v[2])}, elasticity ${num(v[3])}, weights ${num(v[4])} / ${num(v[5])}, absorption ${num(v[6])}` : "default";
    case "numberseq": {
      const out = [];
      for (let i = 0; i < v.length; i += 3) out.push(`${num(v[i])}: ${num(v[i + 1])}${v[i + 2] ? ` ±${num(v[i + 2])}` : ""}`);
      return out.join(", ");
    }
    case "colorseq": {
      const out = [];
      for (let i = 0; i < v.length; i += 5) out.push(`${num(v[i])}: RGB ${byte(v[i + 1])}, ${byte(v[i + 2])}, ${byte(v[i + 3])}`);
      return out.join(" | ");
    }
    case "contentmap": {
      if (v.bundle) return `stored as asset ${v.bundle}`;
      let total = 0;
      for (const d of v.entries.values()) total += d.length;
      return `${v.entries.size} pieces, ${size(total)}`;
    }
    default:
      return nums(v);
  }
}
function swatch(kind, v) {
  if (kind === "rgb") return `rgb(${Array.from(v).join(",")})`;
  if (kind === "color3") return `rgb(${Array.from(v, byte).join(",")})`;
  return null;
}

// src/rules.js
var IGNORED = /* @__PURE__ */ new Set(["UniqueId", "HistoryId", "ScriptGuid", "DistributedGameTime", "SerializedOverrides", "PhysicsGrid"]);
var EDITOR_CAMERA = /* @__PURE__ */ new Set(["CFrame", "Focus", "FieldOfView"]);
var NEVER_SKIP = /* @__PURE__ */ new Set(["Source", "LinkedSource", "Tags", "AttributesSerialize", "Disabled", "RunContext", "HttpEnabled", "LoadStringEnabled", "AllowThirdPartySales"]);

// src/match.js
var NO_ID = "0".repeat(32);
var MAX_PAIR_SCORES = 2e5;
function matchPlaces(A, B) {
  const a2b = new Int32Array(A.count).fill(-1);
  const b2a = new Int32Array(B.count).fill(-1);
  const pair = (a, b) => {
    a2b[a] = b;
    b2a[b] = a;
  };
  const byId = pairByUniqueId(A, B, pair);
  const ha = new Hasher(A);
  const hb = new Hasher(B);
  const down = (queue) => {
    while (queue.length) {
      const [pa, pb] = queue.pop();
      const ka = (pa === -1 ? A.roots : A.children[pa]) ?? [];
      const kb = (pb === -1 ? B.roots : B.children[pb]) ?? [];
      pairSiblings(A, B, ka.filter((k) => a2b[k] === -1), kb.filter((k) => b2a[k] === -1), ha, hb, pair);
      for (const k of ka) if (a2b[k] !== -1) queue.push([k, a2b[k]]);
    }
  };
  down([[-1, -1]]);
  for (let a = 0; a < A.count; a++) if (a2b[a] !== -1 && A.parent[a] !== -1 && a2b[A.parent[a]] === -1) down([[a, a2b[a]]]);
  pairMoved(A, B, a2b, b2a, ha, hb, pair, down);
  return { a2b, b2a, byId };
}
function pairByUniqueId(A, B, pair) {
  const collect = (P) => {
    const m = /* @__PURE__ */ new Map();
    for (const c of P.classes) {
      const col = c.props.get("UniqueId");
      if (col?.kind !== "text") continue;
      for (let i = 0; i < c.count; i++) {
        const id = col.data[i];
        if (id === NO_ID) continue;
        m.set(id, m.has(id) ? -1 : c.members[i]);
      }
    }
    return m;
  };
  const ma = collect(A);
  const mb = collect(B);
  let n = 0;
  for (const [id, a] of ma) {
    const b = mb.get(id);
    if (a === -1 || b === void 0 || b === -1 || A.cls[a].name !== B.cls[b].name) continue;
    pair(a, b);
    n++;
  }
  return n;
}
var group = (P, list2, key) => {
  const m = /* @__PURE__ */ new Map();
  for (const k of list2) {
    const id = key(P, k);
    const g = m.get(id);
    if (g) g.push(k);
    else m.set(id, [k]);
  }
  return m;
};
function pairSiblings(A, B, as, bs, ha, hb, pair) {
  if (!as.length || !bs.length) return;
  const restA = [];
  const gb = group(B, bs, (P, k) => P.cls[k].service ? P.cls[k].name : `${P.cls[k].name}\0${P.names[k]}`);
  const usedB = /* @__PURE__ */ new Set();
  const take = (a, b) => {
    pair(a, b);
    usedB.add(b);
  };
  for (const [key, la] of group(A, as, (P, k) => P.cls[k].service ? P.cls[k].name : `${P.cls[k].name}\0${P.names[k]}`)) {
    const lb = gb.get(key);
    if (!lb) {
      restA.push(...la);
      continue;
    }
    if (la.length === 1 && lb.length === 1) {
      take(la[0], lb[0]);
      continue;
    }
    const [ra, rb2] = pairIdentical(la, lb, (k) => ha.tree(k), (k) => hb.tree(k), take);
    pairClosest(A, B, ra, rb2, take);
    restA.push(...ra.filter((k) => !ra.taken?.has(k)));
  }
  const restB = bs.filter((k) => !usedB.has(k));
  if (restA.length && restB.length) {
    pairUnique(restA, restB, (k) => ha.tree(k, true), (k) => hb.tree(k, true), (a, b) => {
      if (worthTracking(A, a, ha)) take(a, b);
    });
  }
}
function pairIdentical(la, lb, fa, fb, take) {
  const m = /* @__PURE__ */ new Map();
  for (const b of lb) {
    const h = fb(b);
    if (m.has(h)) m.get(h).push(b);
    else m.set(h, [b]);
  }
  for (const l of m.values()) l.reverse();
  const ra = [];
  const gone = /* @__PURE__ */ new Set();
  for (const a of la) {
    const b = m.get(fa(a))?.pop();
    if (b === void 0) ra.push(a);
    else {
      take(a, b);
      gone.add(b);
    }
  }
  return [ra, lb.filter((b) => !gone.has(b))];
}
function pairUnique(la, lb, fa, fb, take) {
  const count = (l, f) => {
    const m = /* @__PURE__ */ new Map();
    for (const k of l) {
      const h = f(k);
      m.set(h, m.has(h) ? -1 : k);
    }
    return m;
  };
  const mb = count(lb, fb);
  for (const [h, a] of count(la, fa)) {
    const b = mb.get(h);
    if (a !== -1 && b !== void 0 && b !== -1) take(a, b);
  }
}
function pairClosest(A, B, la, lb, take) {
  if (!la.length || !lb.length) return;
  la.taken = /* @__PURE__ */ new Set();
  const go = (a, b) => {
    take(a, b);
    la.taken.add(a);
  };
  if (la.length * lb.length > MAX_PAIR_SCORES) {
    for (let i = 0; i < Math.min(la.length, lb.length); i++) go(la[i], lb[i]);
    return;
  }
  const scores = [];
  const cols = [...A.cls[la[0]].props.values()].filter((c) => !IGNORED.has(c.name) && c.kind !== "unread" && c.kind !== "ref").map((c) => [c, B.cls[lb[0]].props.get(c.name)]).filter(([, d]) => d && d.kind !== "unread");
  la.forEach((a, i) => lb.forEach((b, j) => {
    let s = 0;
    for (const [c, d] of cols) if (compareCells(c, A.row[a], d, B.row[b]) < 2) s++;
    scores.push([s - Math.abs(i - j) / (la.length + lb.length), a, b]);
  }));
  scores.sort((x, y) => y[0] - x[0]);
  const doneB = /* @__PURE__ */ new Set();
  for (const [, a, b] of scores) {
    if (la.taken.has(a) || doneB.has(b)) continue;
    go(a, b);
    doneB.add(b);
  }
}
function worthTracking(P, k, h) {
  if (h.size(k) > 1) return true;
  if (isScript(P.cls[k].name)) return sourceOf(P, k).trim().length >= 40;
  return P.cls[k].props.has("CFrame") || P.cls[k].props.has("Size");
}
function pairMoved(A, B, a2b, b2a, ha, hb, pair, down) {
  const alone = (P, map) => {
    const out = [];
    for (let k = 0; k < P.count; k++) if (map[k] === -1) out.push(k);
    return out;
  };
  let la = alone(A, a2b);
  let lb = alone(B, b2a);
  if (!la.length || !lb.length) return;
  const bySize = (h) => (x, y) => h.size(y) - h.size(x);
  la.sort(bySize(ha));
  lb.sort(bySize(hb));
  const claim = (keepName) => {
    const found = [];
    pairUnique(la, lb, (k) => ha.tree(k, keepName), (k) => hb.tree(k, keepName), (a, b) => found.push([a, b]));
    for (const [a, b] of found) {
      if (a2b[a] !== -1 || b2a[b] !== -1 || !worthTracking(A, a, ha)) continue;
      pair(a, b);
      down([[a, b]]);
    }
    la = la.filter((k) => a2b[k] === -1);
    lb = lb.filter((k) => b2a[k] === -1);
  };
  claim(false);
  claim(true);
}
var Hasher = class {
  constructor(P) {
    this.P = P;
    this.own = /* @__PURE__ */ new Map();
    this.memo = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
    this.sizes = null;
    this.cols = /* @__PURE__ */ new Map();
  }
  columns(cls) {
    let c = this.cols.get(cls);
    if (!c) {
      c = [...cls.props.values()].filter((p) => !IGNORED.has(p.name) && p.name !== "Name" && p.kind !== "ref" && p.kind !== "unread").sort((x, y) => x.name < y.name ? -1 : 1);
      this.cols.set(cls, c);
    }
    return c;
  }
  self(k) {
    let h = this.own.get(k);
    if (h !== void 0) return h;
    const { P } = this;
    const m = new Mix();
    m.text(P.cls[k].name);
    for (const c of this.columns(P.cls[k])) {
      m.text(c.name);
      m.value(c, P.row[k]);
    }
    h = m.done();
    this.own.set(k, h);
    return h;
  }
  tree(k, dropName = false) {
    const memo = this.memo[dropName ? 1 : 0];
    if (memo.has(k)) return memo.get(k);
    const { P } = this;
    const order = [];
    const stack = [k];
    while (stack.length) {
      const x = stack.pop();
      order.push(x);
      for (const c of P.children[x] ?? []) if (!this.memo[0].has(c)) stack.push(c);
    }
    for (let i = order.length - 1; i >= 0; i--) {
      const x = order[i];
      const m = new Mix();
      m.text(this.self(x));
      if (!(x === k && dropName)) m.text(P.names[x]);
      for (const h of (P.children[x] ?? []).map((c) => this.memo[0].get(c)).sort()) m.text(h);
      (x === k ? memo : this.memo[0]).set(x, m.done());
    }
    return memo.get(k);
  }
  size(k) {
    if (!this.sizes) {
      const { P } = this;
      this.sizes = new Int32Array(P.count).fill(1);
      const order = [];
      const stack = [...P.roots];
      while (stack.length) {
        const x = stack.pop();
        order.push(x);
        for (const c of P.children[x] ?? []) stack.push(c);
      }
      for (let i = order.length - 1; i >= 0; i--) if (P.parent[order[i]] !== -1) this.sizes[P.parent[order[i]]] += this.sizes[order[i]];
    }
    return this.sizes[k];
  }
};
var F = new Float64Array(1);
var W = new Uint32Array(F.buffer);
var Mix = class {
  constructor() {
    this.a = 3735928559;
    this.b = 1103547991;
  }
  word(v) {
    this.a = Math.imul(this.a ^ v, 2654435761);
    this.a = this.a << 13 | this.a >>> 19;
    this.b = Math.imul(this.b ^ v, 1597334677);
    this.b = this.b << 17 | this.b >>> 15;
  }
  text(s) {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
  }
  bytes(b) {
    this.word(b.length);
    for (let i = 0; i < b.length; i++) this.word(b[i]);
  }
  float(v) {
    F[0] = v === 0 ? 0 : v;
    this.word(W[0]);
    this.word(W[1]);
  }
  value(col, row) {
    if (col.stride) {
      for (let i = row * col.stride, e = i + col.stride; i < e; i++) this.float(Number(col.data[i]));
    } else {
      const v = col.data[row];
      if (typeof v === "string") this.text(v);
      else if (v instanceof Uint8Array) this.bytes(v);
      else if (v.entries instanceof Map) {
        this.text(v.bundle);
        for (const [k, d] of v.entries) {
          this.text(k);
          this.bytes(d);
        }
      } else for (const x of v) this.float(x);
    }
  }
  done() {
    const a = Math.imul(this.a ^ this.a >>> 16, 2246822507) ^ Math.imul(this.b ^ this.b >>> 13, 3266489909);
    const b = Math.imul(this.b ^ this.b >>> 16, 2246822507) ^ Math.imul(this.a ^ this.a >>> 13, 3266489909);
    return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
  }
};

// src/flags.js
function stripComments(src) {
  let out = "";
  let i = 0;
  const keepLines = (s) => s.replace(/[^\n]/g, " ");
  while (i < src.length) {
    const c = src[i];
    if (c === "-" && src[i + 1] === "-") {
      const long = /^--\[(=*)\[/.exec(src.slice(i, i + 64));
      let end;
      if (long) {
        const close = src.indexOf(`]${long[1]}]`, i);
        end = close === -1 ? src.length : close + long[1].length + 2;
      } else {
        end = src.indexOf("\n", i);
        if (end === -1) end = src.length;
      }
      out += keepLines(src.slice(i, end));
      i = end;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && (src[j] !== "\n" || src[j - 1] === "\\" || c === "`")) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "[" && /^\[=*\[/.test(src.slice(i, i + 64))) {
      const eq = /^\[(=*)\[/.exec(src.slice(i, i + 64))[1];
      const close = src.indexOf(`]${eq}]`, i);
      const end = close === -1 ? src.length : close + eq.length + 2;
      out += src.slice(i, end);
      i = end;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
var HIGH = "high";
var LOOK = "look";
var LINE_RULES = [
  ["require-id", HIGH, /\brequire\s*\(?\s*\d{4,}/],
  ["require-hidden", HIGH, /\brequire\s*\([^)]*(?:tonumber|string\.|\.\.|:reverse|\\\d)/],
  ["require-hidden", HIGH, /=\s*require\s*(?:$|[;,)}])/],
  ["env", HIGH, /\b(?:getfenv|setfenv|loadstring)\b/],
  ["insert", LOOK, /\b(?:LoadAsset|LoadAssetVersion|GetObjects|LoadLocalAsset)\b/],
  ["http-out", LOOK, /\b(?:PostAsync|RequestAsync)\b/],
  ["purchase", LOOK, /\bPrompt(?:Product|GamePass|Bundle|Bulk|Premium|Subscription)?Purchase\b/],
  ["teleport", LOOK, /\b(?:TeleportAsync|TeleportToPlaceInstance|TeleportToPrivateServer|TeleportPartyAsync)\b|TeleportService\s*:\s*Teleport\b/]
];
function scanSource(src, isNew = () => true) {
  const found = [];
  const add = (id, severity, line, text) => found.push({ id, severity, line, text: text.trim().replace(/[ \t]{20,}/g, " … ").slice(0, 200) });
  const raw = src.split("\n");
  const code = stripComments(src).split("\n");
  const idVars = /* @__PURE__ */ new Map();
  code.forEach((text, i) => {
    for (const m of text.matchAll(/([A-Za-z_]\w*)\s*(?::\s*\w+\s*)?=\s*(\d{6,})\b/g)) idVars.set(m[1], i + 1);
  });
  code.forEach((text, i) => {
    const line = i + 1;
    if (!isNew(line)) return;
    let hit = false;
    for (const [id, severity, re] of LINE_RULES) {
      if (id === "require-hidden" && hit) continue;
      if (re.test(text)) {
        add(id, severity, line, raw[i]);
        if (id === "require-id") hit = true;
      }
    }
    const v = /\brequire\s*\(\s*([A-Za-z_]\w*)\s*\)/.exec(text);
    if (v && idVars.has(v[1])) add("require-id", HIGH, line, raw[i]);
    if (/\S[ \t]{60,}\S/.test(text) || /^[ \t]{200,}\S/.test(text)) add("off-screen", HIGH, line, raw[i]);
    const escapes = text.match(/\\(?:\d{1,3}|x[0-9a-fA-F]{2})/g)?.length ?? 0;
    if (escapes >= 20 || text.length > 2e3 && (text.match(/\s/g)?.length ?? 0) < text.length / 20) add("unreadable", HIGH, line, raw[i]);
  });
  const seen = /* @__PURE__ */ new Set();
  return found.filter((f) => !seen.has(`${f.id}${f.line}`) && seen.add(`${f.id}${f.line}`));
}
var SETTING_FLAGS = {
  "HttpService.HttpEnabled": ["setting-http", LOOK],
  "ServerScriptService.LoadStringEnabled": ["setting-loadstring", HIGH],
  "Workspace.AllowThirdPartySales": ["setting-sales", HIGH]
};

// src/diff.js
var isEmpty = (v) => v.length === 0 || (v.every?.((x) => x === 0) ?? false);
var tagList = (b) => new Set(decodeText(b).split("\0").filter(Boolean));
function comparePlaces(oldBytes, newBytes) {
  return diffPlaces(parsePlace(oldBytes), parsePlace(newBytes));
}
function diffPlaces(A, B) {
  const { a2b, b2a, byId } = matchPlaces(A, B);
  const items = [];
  const flags = [];
  const ignored = { studioProps: 0, camera: 0, rounding: 0, services: [] };
  const oneSided = /* @__PURE__ */ new Map();
  const unread = /* @__PURE__ */ new Map();
  const newSources = /* @__PURE__ */ new Map();
  const hasWorkspace = (P) => P.roots.some((i) => P.cls[i].name === "Workspace");
  const isPlace = hasWorkspace(A) && hasWorkspace(B);
  const describe = (P, i) => ({ path: pathOf(P, i), className: P.cls[i].name });
  const flagScript = (item, src, isNew) => {
    for (const f of scanSource(src, isNew)) flags.push({ ...f, path: item.path, className: item.className });
  };
  for (let a = 0; a < A.count; a++) {
    const b = a2b[a];
    if (b === -1) continue;
    if (A.names[a] === "InsertionHash" && pathOf(A, a)[0] === "InsertService") continue;
    const pa = A.parent[a];
    const pb = B.parent[b];
    const moved = pa === -1 || pb === -1 ? pa !== pb : a2b[pa] !== pb;
    const renamed = pa !== -1 && A.names[a] !== B.names[b];
    const change = compareObject(A, a, B, b, { a2b, ignored, oneSided, unread });
    if (!moved && !renamed && !change) continue;
    const item = { kind: "changed", ...describe(B, b), props: change?.props ?? [] };
    if (moved || renamed) item.oldPath = pathOf(A, a);
    if (moved) item.moved = true;
    if (renamed) item.renamed = true;
    if (change?.source) {
      item.source = change.source.view;
      flagScript(item, change.source.text, (n) => change.source.added.has(n));
    }
    items.push(item);
    for (const p of item.props) {
      const s = SETTING_FLAGS[`${item.className}.${p.name}`];
      if (s && p.after === "true") flags.push({ id: s[0], severity: s[1], path: item.path, className: item.className, line: null, text: `${p.name}: ${p.before} → ${p.after}` });
      if (isScript(item.className) && p.name === "Disabled" && p.after === "false") flagScript(item, sourceOf(B, b));
    }
  }
  const oneSide = (P, map, kind) => {
    for (let i = 0; i < P.count; i++) {
      if (map[i] !== -1) continue;
      const p = P.parent[i];
      const top2 = p === -1 || map[p] !== -1;
      const script = isScript(P.cls[i].name);
      if (!top2 && !script) continue;
      const inside = top2 ? countInside(P, i, map) : null;
      if (p === -1 && !script && isPlace && inside.total === 0) {
        ignored.services.push({ name: P.cls[i].name === "Instance" ? P.names[i] : P.cls[i].name, kind });
        continue;
      }
      const item = { kind, ...describe(P, i), props: [] };
      if (!top2) item.inside = true;
      if (inside?.total) item.contains = inside;
      if (script) {
        const text = sourceOf(P, i);
        const shown = text.replace(/\n$/, "");
        const lines = diffLines(kind === "added" ? "" : shown, kind === "added" ? shown : "");
        item.source = { added: kind === "added" ? lines.length : 0, removed: kind === "removed" ? lines.length : 0, hunks: hunks(lines) };
        if (kind === "added") {
          flagScript(item, text);
          if (text.trim()) newSources.set(text, [...newSources.get(text) ?? [], item]);
        }
      }
      items.push(item);
    }
  };
  oneSide(A, a2b, "removed");
  oneSide(B, b2a, "added");
  for (const [text, list2] of newSources) {
    if (list2.length < 3 || text.trim().length < 40) continue;
    flags.push({ id: "copies", severity: "look", path: list2[0].path, className: list2[0].className, line: null, copies: list2.length, text: text.trim().split("\n")[0].slice(0, 200) });
  }
  const byPath = (x, y) => comparePath(x.path, y.path);
  items.sort(byPath);
  flags.sort((x, y) => x.severity === y.severity ? byPath(x, y) || (x.line ?? 0) - (y.line ?? 0) : x.severity === "high" ? -1 : 1);
  const count = (f) => items.filter(f).length;
  const alone = (map, kind) => map.reduce((n, v) => n + (v === -1 ? 1 : 0), 0) - ignored.services.filter((x) => x.kind === kind).length;
  return {
    summary: {
      objectsBefore: A.count,
      objectsAfter: B.count,
      added: alone(b2a, "added"),
      removed: alone(a2b, "removed"),
      edited: count((x) => x.kind === "changed" && (x.props.length > 0 || x.source)),
      moved: count((x) => x.moved || x.renamed),
      scripts: count((x) => x.source),
      linesAdded: items.reduce((n, x) => n + (x.source?.added ?? 0), 0),
      linesRemoved: items.reduce((n, x) => n + (x.source?.removed ?? 0), 0),
      matchedById: byId
    },
    items,
    flags,
    ignored,
    oneSided: [...oneSided.values()].map((e) => ({ ...e, values: [...e.values].slice(0, 5), distinct: e.values.size })),
    unread: [...unread.values()],
    unknownChunks: [.../* @__PURE__ */ new Set([...A.unknownChunks, ...B.unknownChunks])]
  };
}
function comparePath(x, y) {
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return x.length - y.length;
}
function countInside(P, i, map) {
  const classes = /* @__PURE__ */ new Map();
  let total = 0;
  const stack = [...P.children[i] ?? []];
  while (stack.length) {
    const k = stack.pop();
    if (map[k] !== -1) continue;
    total++;
    classes.set(P.cls[k].name, (classes.get(P.cls[k].name) ?? 0) + 1);
    stack.push(...P.children[k] ?? []);
  }
  return { total, classes: Object.fromEntries([...classes].sort((a, b) => b[1] - a[1])) };
}
function compareObject(A, a, B, b, ctx) {
  const ca = A.cls[a];
  const cb = B.cls[b];
  const ra = A.row[a];
  const rb2 = B.row[b];
  const props = [];
  let source = null;
  const isEditorCamera = ca.name === "Camera" && column(B, b, "CFrame") && B.parent[b] !== -1 && B.cls[B.parent[b]].name === "Workspace";
  for (const x of ca.props.values()) {
    if (x.name === "Name") continue;
    const y = cb.props.get(x.name);
    if (!y) {
      missing(x, valueAtSafe(x, ra), "before");
      continue;
    }
    if (x.kind === "unread" || y.kind === "unread") {
      noteUnread(x, y);
      continue;
    }
    if (x.kind === "ref" && y.kind === "ref") {
      compareRef(x, y);
      continue;
    }
    if (x.name === "Source") {
      compareSource();
      continue;
    }
    if (IGNORED.has(x.name)) {
      if (x.name !== "UniqueId" && compareCells(x, ra, y, rb2) === 2) ctx.ignored.studioProps++;
      continue;
    }
    if (x.kind !== y.kind && !x.stride && !y.stride && x.data[ra] instanceof Uint8Array && y.data[rb2] instanceof Uint8Array) {
      if (sameBytes(x.data[ra], y.data[rb2])) continue;
    }
    const d = compareCells(x, ra, y, rb2);
    if (d === 0) continue;
    if (d === 1) {
      ctx.ignored.rounding++;
      continue;
    }
    if (isEditorCamera && EDITOR_CAMERA.has(x.name)) {
      ctx.ignored.camera++;
      continue;
    }
    const va = valueAt(x, ra);
    const vb = valueAt(y, rb2);
    if (x.name === "AttributesSerialize") compareAttributes(va, vb);
    else if (x.name === "Tags") compareTags(va, vb);
    else push(x.name, show(x.kind, va, ca.name, x.name), show(y.kind, vb, cb.name, x.name), swatch(x.kind, va), swatch(y.kind, vb));
  }
  for (const y of cb.props.values()) if (!ca.props.has(y.name) && y.name !== "Name") missing(y, valueAtSafe(y, rb2), "after");
  if (!props.length && !source) return null;
  props.sort((x, y) => x.name < y.name ? -1 : 1);
  return { props, source };
  function push(name, before, after, swatchBefore, swatchAfter) {
    const p = { name: propLabel(name), before, after };
    if (before === after) p.sameText = true;
    if (swatchBefore) p.swatch = [swatchBefore, swatchAfter];
    props.push(p);
  }
  function valueAtSafe(col, row) {
    return col.kind === "unread" ? null : valueAt(col, row);
  }
  function missing(col, v, side) {
    if (IGNORED.has(col.name)) return;
    if (NEVER_SKIP.has(col.name) && v !== null) {
      if (isEmpty(v)) return;
      const none = new Uint8Array(0);
      if (col.name === "Source") compareSource();
      else if (col.name === "AttributesSerialize") compareAttributes(side === "before" ? v : none, side === "after" ? v : none);
      else if (col.name === "Tags") compareTags(side === "before" ? v : none, side === "after" ? v : none);
      else {
        const text = show(col.kind, v, ca.name, col.name);
        push(col.name, side === "before" ? text : "not set", side === "after" ? text : "not set");
      }
      return;
    }
    const key = `${ca.name}.${col.name}`;
    let e = ctx.oneSided.get(key);
    if (!e) ctx.oneSided.set(key, e = { className: ca.name, name: propLabel(col.name), side, count: 0, values: /* @__PURE__ */ new Set() });
    e.count++;
    e.values.add(v === null ? "?" : col.kind === "ref" ? "(object)" : show(col.kind, v, ca.name, col.name));
  }
  function noteUnread(x, y) {
    const key = `${ca.name}.${x.name}`;
    if (ctx.unread.has(key)) return;
    const same = x.kind === "unread" && y.kind === "unread" && x.type === y.type && sameBytes(x.data, y.data);
    ctx.unread.set(key, { className: ca.name, name: propLabel(x.name), same });
  }
  function compareRef(x, y) {
    const ia = x.data[ra];
    const ib = y.data[rb2];
    if (ia === -1 && ib === -1) return;
    if (ia !== -1 && ib !== -1 && ctx.a2b[ia] === ib) return;
    if (isEditorCamera) return;
    push(x.name, ia === -1 ? "none" : pathOf(A, ia).join("."), ib === -1 ? "none" : pathOf(B, ib).join("."));
  }
  function compareSource() {
    const sa = sourceOf(A, a);
    const sb = sourceOf(B, b);
    if (sa === sb) return;
    const lines = diffLines(sa, sb);
    const hs = hunks(lines);
    const added = /* @__PURE__ */ new Set();
    let removed = 0;
    let no = 1;
    for (const [tag] of lines) {
      if (tag === "-") removed++;
      else {
        if (tag === "+") added.add(no);
        no++;
      }
    }
    source = { text: sb, added, view: { added: added.size, removed, hunks: hs } };
  }
  function compareAttributes(va, vb) {
    const ma = decodeAttributes(va);
    const mb = decodeAttributes(vb);
    if (!ma || !mb) {
      push("Attributes", show("string", va), show("string", vb));
      return;
    }
    for (const name of /* @__PURE__ */ new Set([...ma.keys(), ...mb.keys()])) {
      const p = ma.get(name);
      const q = mb.get(name);
      if (p && q && p.kind === q.kind) {
        const d = compareValues(p.kind, p.value, q.value);
        if (d === 1) ctx.ignored.rounding++;
        if (d < 2) continue;
      }
      const text = (e) => e ? show(e.kind, e.value) : "not set";
      const item = { name: `Attribute ${name}`, before: text(p), after: text(q) };
      if (item.before === item.after) item.sameText = true;
      props.push(item);
    }
  }
  function compareTags(va, vb) {
    const ta = tagList(va);
    const tb = tagList(vb);
    const gone = [...ta].filter((t) => !tb.has(t));
    const fresh = [...tb].filter((t) => !ta.has(t));
    if (gone.length || fresh.length) props.push({ name: "Tags", before: [...ta].join(", ") || "none", after: [...tb].join(", ") || "none" });
  }
}

// src/i18n.js
var en = {
  title: "What changed in your place?",
  intro: "Put in two saves of the same Roblox place. studlog lists every script, object and property that is different.",
  privacy: "Both files stay on this computer. This page has no way to send them anywhere.",
  before: "Older save",
  after: "Newer save",
  drop: "Drop a .rbxl or .rbxm here, or click to choose",
  swap: "Swap the two",
  example: "Try the made-up example",
  working: "Comparing…",
  objects: (n) => `${n} objects`,
  none: "No differences found.",
  noneNote: "Things left out on purpose are listed below.",
  headline: (s) => {
    const p = [];
    if (s.added) p.push(`${s.added} added`);
    if (s.removed) p.push(`${s.removed} removed`);
    if (s.edited) p.push(`${s.edited} edited`);
    if (s.moved) p.push(`${s.moved} moved or renamed`);
    return p.join(", ");
  },
  scripts: (n) => `${n} script${n > 1 ? "s" : ""}`,
  classes: (n) => `${n} classes`,
  lines: (a, r) => `+${a} −${r} lines`,
  readFirst: "Read these first",
  readFirstNote: "New code or settings that hidden scripts often use. Many are harmless, and an empty list does not prove a place is clean.",
  showMore: (n) => `Show ${n} more`,
  filterAll: "Everything",
  filterScripts: "Scripts",
  filterAdded: "Added",
  filterRemoved: "Removed",
  filterMoved: "Moved or renamed",
  filterProps: "Properties",
  search: "Search by name, class or property",
  noHits: "Nothing matches.",
  copy: "Copy as text",
  copied: "Copied",
  copyFail: "Your browser did not allow copying.",
  kind: { added: "Added", removed: "Removed", changed: "Edited" },
  movedFrom: (p) => `Was ${p}`,
  moved: "Moved",
  renamed: "Renamed",
  contains: (n, list2) => `with ${n} more inside: ${list2}`,
  inside: "inside an added or removed object",
  property: "Property",
  was: "Before",
  now: "After",
  sameText: "The difference is too small or too long to show here.",
  line: (n) => `line ${n}`,
  blanks: (n) => `${n} blanks`,
  emptyScript: "This script is empty.",
  longCode: (n) => `${n} more changed lines are not shown here.`,
  leftOut: "What was left out",
  outCamera: () => "The editor camera moved. It follows whoever saved the file.",
  outRounding: (n) => `${n} values differ only by rounding (less than 0.00001, or one millionth of the value).`,
  outStudio: (n) => `${n} bookkeeping values that Studio rewrites by itself.`,
  outServices: (l) => `Built-in services that appeared or disappeared with a Studio update: ${l}.`,
  outOneSided: (n) => `${n} properties exist in only one of the files, usually because they were saved by different Studio versions. If the new values matter to you, check them here:`,
  onlyNew: "only in the newer save",
  onlyOld: "only in the older save",
  outUnread: "Properties this version cannot read:",
  unreadSame: "identical in both files",
  unreadDiff: "cannot tell whether they changed",
  outChunks: (l) => `Parts of the file this version does not know: ${l}. Changes there are not shown.`,
  outNothing: "Nothing was left out.",
  howTitle: "Getting two files out of Studio",
  how: [
    "Open your place in Studio. In the File menu, use Save to File or Download a Copy to get a .rbxl file. That is the newer save.",
    "Open Window, then Version History. Next to an older version, open the ⋮ menu and choose Open Local Copy.",
    "Save that copy as a file the same way. That is the older save."
  ],
  errors: {
    xml: "This is an XML file (.rbxlx or .rbxmx). Open it in Studio and save it as .rbxl or .rbxm.",
    "not-a-place": "This is not a Roblox place or model file.",
    damaged: "This file is damaged or was cut short, so it cannot be compared.",
    version: "This file uses a newer format than this version of studlog understands.",
    unknown: "Something went wrong while comparing. Your files are unchanged."
  },
  flags: {
    "require-id": "Loads a module by its asset number. Whoever owns that asset can run any code in your game.",
    "require-hidden": "Builds the name or number of the module it loads, which hides what it loads.",
    env: "Uses getfenv, setfenv or loadstring, which can run code from text.",
    insert: "Loads an asset into the game while it runs.",
    "http-out": "Sends data to a web address.",
    purchase: "Shows players a purchase prompt.",
    teleport: "Sends players to another place.",
    "off-screen": "Code is pushed far to the right, where the script editor does not show it.",
    unreadable: "This line is written so that people cannot read it.",
    copies: (n) => `The same new script was added in ${n} places.`,
    "setting-http": "Scripts may now contact web addresses.",
    "setting-loadstring": "Scripts may now run code from text.",
    "setting-sales": "Items sold by other people can now be offered in your game."
  }
};
var ko = {
  title: "내 게임, 뭐가 바뀌었을까?",
  intro: "같은 로블록스 플레이스를 저장한 파일 두 개를 넣으면 달라진 스크립트, 개체, 속성을 전부 보여줍니다.",
  privacy: "파일은 이 컴퓨터 밖으로 나가지 않습니다. 이 페이지에는 파일을 보내는 기능이 없습니다.",
  before: "예전 저장본",
  after: "새 저장본",
  drop: ".rbxl이나 .rbxm 파일을 끌어다 놓거나 눌러서 고르기",
  swap: "둘을 바꾸기",
  example: "지어낸 예시로 보기",
  working: "비교하는 중…",
  objects: (n) => `개체 ${n}개`,
  none: "달라진 것이 없습니다.",
  noneNote: "일부러 뺀 것은 아래에 적었습니다.",
  headline: (s) => {
    const p = [];
    if (s.added) p.push(`추가 ${s.added}개`);
    if (s.removed) p.push(`삭제 ${s.removed}개`);
    if (s.edited) p.push(`수정 ${s.edited}개`);
    if (s.moved) p.push(`이동·이름 변경 ${s.moved}개`);
    return p.join(", ");
  },
  scripts: (n) => `스크립트 ${n}개`,
  classes: (n) => `클래스 ${n}종`,
  lines: (a, r) => `+${a} −${r}줄`,
  readFirst: "이것부터 보세요",
  readFirstNote: "숨은 스크립트가 자주 쓰는 코드나 설정이 새로 생긴 곳입니다. 문제없는 경우도 많고, 목록이 비었다고 안전하다는 뜻은 아닙니다.",
  showMore: (n) => `${n}개 더 보기`,
  filterAll: "전체",
  filterScripts: "스크립트",
  filterAdded: "추가",
  filterRemoved: "삭제",
  filterMoved: "이동·이름 변경",
  filterProps: "속성",
  search: "이름, 클래스, 속성으로 찾기",
  noHits: "맞는 것이 없습니다.",
  copy: "글로 복사",
  copied: "복사했습니다",
  copyFail: "브라우저가 복사를 막았습니다.",
  kind: { added: "추가", removed: "삭제", changed: "수정" },
  movedFrom: (p) => `원래 위치 ${p}`,
  moved: "이동",
  renamed: "이름 변경",
  contains: (n, list2) => `안에 ${n}개 더 있음: ${list2}`,
  inside: "추가되거나 삭제된 개체 안에 있음",
  property: "속성",
  was: "전",
  now: "후",
  sameText: "차이가 너무 작거나 길어서 여기에 보이지 않습니다.",
  line: (n) => `${n}번째 줄`,
  blanks: (n) => `공백 ${n}칸`,
  emptyScript: "빈 스크립트입니다.",
  longCode: (n) => `바뀐 줄 ${n}개는 여기에 다 보이지 않습니다.`,
  leftOut: "일부러 뺀 것",
  outCamera: () => "편집용 카메라가 움직였습니다. 저장한 사람의 시점을 따라가는 값입니다.",
  outRounding: (n) => `값 ${n}개는 반올림 차이뿐입니다(0.00001 미만이거나 값의 백만분의 1 미만).`,
  outStudio: (n) => `Studio가 스스로 고쳐 쓰는 관리용 값 ${n}개.`,
  outServices: (l) => `Studio 업데이트로 생기거나 없어진 기본 서비스: ${l}.`,
  outOneSided: (n) => `속성 ${n}개는 한쪽 파일에만 있습니다. 보통 서로 다른 버전의 Studio로 저장해서 생깁니다. 값이 궁금하면 여기서 확인하세요:`,
  onlyNew: "새 저장본에만 있음",
  onlyOld: "예전 저장본에만 있음",
  outUnread: "이 버전이 읽지 못하는 속성:",
  unreadSame: "두 파일이 똑같음",
  unreadDiff: "바뀌었는지 알 수 없음",
  outChunks: (l) => `이 버전이 모르는 파일 구역: ${l}. 여기서 바뀐 것은 보이지 않습니다.`,
  outNothing: "뺀 것이 없습니다.",
  howTitle: "Studio에서 파일 두 개 꺼내기",
  how: [
    "Studio에서 플레이스를 열고 File 메뉴의 Save to File이나 Download a Copy로 .rbxl 파일을 만듭니다. 이것이 새 저장본입니다.",
    "Window에서 Version History를 엽니다. 예전 버전 옆 ⋮ 메뉴에서 Open Local Copy를 누릅니다.",
    "열린 사본도 같은 방법으로 파일로 저장합니다. 이것이 예전 저장본입니다."
  ],
  errors: {
    xml: "XML 파일(.rbxlx, .rbxmx)입니다. Studio에서 열어 .rbxl이나 .rbxm으로 저장해 주세요.",
    "not-a-place": "로블록스 플레이스나 모델 파일이 아닙니다.",
    damaged: "파일이 손상됐거나 중간에 잘려서 비교할 수 없습니다.",
    version: "이 버전의 studlog가 아는 것보다 새로운 파일 형식입니다.",
    unknown: "비교하다가 문제가 생겼습니다. 파일은 그대로입니다."
  },
  flags: {
    "require-id": "에셋 번호로 모듈을 불러옵니다. 그 에셋의 주인이 게임 안에서 아무 코드나 실행할 수 있습니다.",
    "require-hidden": "불러올 모듈의 이름이나 번호를 조립해서 무엇을 불러오는지 숨깁니다.",
    env: "getfenv, setfenv, loadstring을 씁니다. 글자로 된 코드를 실행할 수 있는 기능입니다.",
    insert: "게임이 도는 동안 에셋을 불러와 넣습니다.",
    "http-out": "웹 주소로 데이터를 보냅니다.",
    purchase: "플레이어에게 구매 창을 띄웁니다.",
    teleport: "플레이어를 다른 플레이스로 보냅니다.",
    "off-screen": "코드를 오른쪽으로 멀리 밀어 두어 편집기 화면에서 안 보입니다.",
    unreadable: "사람이 읽을 수 없게 쓴 줄입니다.",
    copies: (n) => `똑같은 새 스크립트가 ${n}곳에 추가됐습니다.`,
    "setting-http": "이제 스크립트가 웹 주소에 접속할 수 있습니다.",
    "setting-loadstring": "이제 스크립트가 글자로 된 코드를 실행할 수 있습니다.",
    "setting-sales": "이제 다른 사람이 파는 아이템을 게임 안에서 팔 수 있습니다."
  }
};
var languages = { en, ko };
var flagText = (t, f) => typeof t.flags[f.id] === "function" ? t.flags[f.id](f.copies) : t.flags[f.id];

// src/report.js
var MAX_ROWS = 40;
var esc = (s) => String(s).replace(/\r?\n/g, " ");
var span = (s) => {
  const ticks = "`".repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((m) => m.length)) + 1);
  return ticks.length > 1 ? `${ticks} ${s} ${ticks}` : `${ticks}${s}${ticks}`;
};
var pathText = (path) => path.map(esc).join(".");
var classList = (classes) => Object.entries(classes).slice(0, 5).map(([k, n]) => `${n} ${k}`).join(", ") + (Object.keys(classes).length > 5 ? ", …" : "");
function groupOneSided(entries, t) {
  const groups = /* @__PURE__ */ new Map();
  for (const e of entries) {
    const values = `${e.values.map(esc).join(" / ")}${e.distinct > e.values.length ? " / …" : ""}`;
    const key = JSON.stringify([e.name, e.side, values]);
    if (!groups.has(key)) groups.set(key, { ...e, values, classes: [] });
    groups.get(key).classes.push(e.className);
  }
  return [...groups.values()].sort((a, b) => b.distinct - a.distinct).map((g) => `${g.name} (${g.classes.length > 3 ? t.classes(g.classes.length) : g.classes.join(", ")}): ${g.side === "after" ? t.onlyNew : t.onlyOld}, ${g.values}`);
}
function leftOut(d, t) {
  const out = [];
  if (d.ignored.camera) out.push({ text: t.outCamera() });
  if (d.ignored.rounding) out.push({ text: t.outRounding(d.ignored.rounding) });
  if (d.ignored.studioProps) out.push({ text: t.outStudio(d.ignored.studioProps) });
  if (d.ignored.services.length) out.push({ text: t.outServices([...new Set(d.ignored.services.map((s) => s.name))].sort().join(", ")) });
  if (d.oneSided.length) {
    out.push({
      text: t.outOneSided(new Set(d.oneSided.map((e) => e.name)).size),
      list: groupOneSided(d.oneSided, t)
    });
  }
  if (d.unread.length) out.push({ text: t.outUnread, list: d.unread.map((e) => `${e.className}.${e.name}: ${e.same ? t.unreadSame : t.unreadDiff}`) });
  if (d.unknownChunks.length) out.push({ text: t.outChunks(d.unknownChunks.join(", ")) });
  return out;
}
function toMarkdown(d, t, { code = true } = {}) {
  const out = [];
  if (!d.items.length) out.push(t.none);
  else out.push(`**${t.headline(d.summary)}**${d.summary.scripts ? ` (${t.scripts(d.summary.scripts)}, ${t.lines(d.summary.linesAdded, d.summary.linesRemoved)})` : ""}`);
  if (d.flags.length) {
    out.push("", `## ${t.readFirst}`, "", t.readFirstNote, "");
    for (const f of d.flags) {
      out.push(`- ${f.severity === "high" ? "(!) " : ""}${span(pathText(f.path))}${f.line ? `, ${t.line(f.line)}` : ""}: ${flagText(t, f)}`, `  ${span(f.text)}`);
    }
  }
  let group2 = null;
  for (const it of d.items) {
    if (it.path[0] !== group2) {
      group2 = it.path[0];
      out.push("", `## ${esc(group2)}`, "");
    }
    const extra = [];
    if (it.source) extra.push(t.lines(it.source.added, it.source.removed));
    if (it.moved) extra.push(t.moved);
    if (it.renamed) extra.push(t.renamed);
    if (it.oldPath) extra.push(t.movedFrom(pathText(it.oldPath)));
    if (it.contains) extra.push(t.contains(it.contains.total, classList(it.contains.classes)));
    const mark = it.kind === "added" ? "+" : it.kind === "removed" ? "−" : "~";
    out.push(`- ${mark} ${span(pathText(it.path))} (${it.className})${extra.length ? `: ${extra.join(", ")}` : ""}`);
    for (const p of it.props) out.push(`  - ${esc(p.name)}: ${esc(p.before)} → ${esc(p.after)}${p.sameText ? ` (${t.sameText})` : ""}`);
    if (code && it.source?.hunks.length && it.kind === "changed") {
      const rows = it.source.hunks.flatMap((h, i) => [...i ? ["  ..."] : [], ...h.map((r) => `${r.tag} ${r.text.replace(/[ \t]{40,}/g, (b) => ` <${t.blanks(b.length)}> `)}`)]);
      const fence = rows.some((r) => r.includes("```")) ? "~~~~" : "```";
      out.push("", `${fence}diff`, ...rows.slice(0, MAX_ROWS), ...rows.length > MAX_ROWS ? ["  ..."] : [], fence, "");
    }
  }
  const rest = leftOut(d, t);
  if (rest.length) {
    out.push("", `## ${t.leftOut}`, "");
    for (const r of rest) {
      out.push(`- ${r.text}`);
      for (const l of (r.list ?? []).slice(0, 10)) out.push(`  - ${l}`);
      if (r.list?.length > 10) out.push("  - …");
    }
  }
  return `${out.join("\n")}
`;
}

// src/version.js
var version = "0.2.0";

// src/stats.js
var word = (s) => /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(s) ? s : "(other)";
var NO_ID2 = /^0*$/;
var ERROR_CODES = /* @__PURE__ */ new Set(["xml", "not-a-place", "damaged", "version"]);
function tally(entries) {
  const m = /* @__PURE__ */ new Map();
  for (const [key, n = 1] of entries) m.set(key, (m.get(key) ?? 0) + n);
  return Object.fromEntries([...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
}
var top = (counts, n) => {
  const all = Object.entries(counts);
  const out = Object.fromEntries(all.slice(0, n));
  if (all.length > n) out["(more)"] = all.length - n;
  return out;
};
function describePlace(P, bytes, ms) {
  let withId = 0;
  const unread = [];
  const missingName = P.classes.filter((c) => !c.props.has("Name")).length;
  for (const c of P.classes) {
    const id = c.props.get("UniqueId");
    if (id?.kind === "text") {
      for (const v of id.data) if (!NO_ID2.test(v)) withId++;
    }
    for (const p of c.props.values()) if (p.kind === "unread") unread.push([`${word(c.name)}.${word(p.name)} type ${p.type}`, 1]);
  }
  return {
    bytes: bytes.length,
    readMs: Math.round(ms),
    objects: P.count,
    classes: P.classes.length,
    scripts: P.cls.filter((c) => /^(?:Local|Module)?Script$/.test(c.name)).length,
    objectsWithUniqueId: withId,
    classesWithoutName: missingName,
    unreadProperties: tally(unread),
    unknownChunks: P.unknownChunks.length
  };
}
var propWord = (name) => name.startsWith("Attribute ") || name === "Attributes" ? "(attribute)" : word(name);
function describeDiff(d, ms) {
  const s = d.summary;
  const of = (kind) => tally(d.items.filter((i) => i.kind === kind).map((i) => [word(i.className)]));
  return {
    compareMs: Math.round(ms),
    added: s.added,
    removed: s.removed,
    edited: s.edited,
    movedOrRenamed: s.moved,
    moved: d.items.filter((i) => i.moved).length,
    renamed: d.items.filter((i) => i.renamed).length,
    scriptsListed: s.scripts,
    linesAdded: s.linesAdded,
    linesRemoved: s.linesRemoved,
    matchedByUniqueId: s.matchedById,
    rows: d.items.length,
    addedClasses: top(of("added"), 40),
    removedClasses: top(of("removed"), 40),
    changedClasses: top(of("changed"), 40),
    changedProperties: top(tally(d.items.flatMap((i) => i.props.map((p) => [`${word(i.className)}.${propWord(p.name)}`]))), 60),
    valuesThatLookEqual: d.items.reduce((n, i) => n + i.props.filter((p) => p.sameText).length, 0),
    readFirst: tally(d.flags.map((f) => [`${f.severity} ${f.id}`])),
    leftOut: {
      editorCamera: d.ignored.camera,
      rounding: d.ignored.rounding,
      studioBookkeeping: d.ignored.studioProps,
      services: d.ignored.services.length,
      propertiesInOneFileOnly: d.oneSided.length,
      withDifferentValues: top(tally(d.oneSided.filter((e) => e.distinct > 1).map((e) => [`${word(e.className)}.${propWord(e.name)} ${e.side}`, e.count])), 40),
      unread: d.unread.length
    }
  };
}
function describeError(e) {
  const known = ERROR_CODES.has(e?.code);
  if (known && e.code !== "damaged") return { code: e.code };
  const places = String((e?.cause ?? e)?.stack ?? "").split("\n").slice(1, 7).map((l) => {
    const fn = /at (?:async )?([\w$.<>]+) \(/.exec(l)?.[1] ?? "?";
    const pos = /:(\d+:\d+)\)?$/.exec(l)?.[1] ?? "?";
    return `${fn} ${pos}`;
  });
  return { code: known ? e.code : "crash", type: word(String((e?.cause ?? e)?.name)), at: places };
}
function makeStats(files2) {
  const out = { studlog: version, node: globalThis.process?.version ?? null, mode: files2.length === 1 ? "one file against itself" : "two files", files: [], comparison: null, error: null };
  let step = "read";
  try {
    const places = files2.map((bytes, i) => {
      step = `read file ${i + 1}`;
      const t2 = performance.now();
      const P = parsePlace(bytes);
      out.files.push(describePlace(P, bytes, performance.now() - t2));
      return P;
    });
    step = "compare";
    const t = performance.now();
    const d = diffPlaces(places[0], places[1] ?? parsePlace(files2[0]));
    out.comparison = describeDiff(d, performance.now() - t);
  } catch (e) {
    out.error = { step, ...describeError(e) };
  }
  out.memoryMB = globalThis.process ? Math.round(process.memoryUsage().rss / 1e6) : null;
  return out;
}

// bin/studlog.js
var HELP = `studlog: see what changed between two saved Roblox places

  studlog <older.rbxl> <newer.rbxl> [options]
  studlog --stats <file.rbxl> [newer.rbxl]

  --stats       print only counts, timings, Roblox class and property names and
                error codes. Leaves out script text, object names, values and
                file names, so the output can be shared from a private game.
                With one file, checks that the file reads and equals itself.
  --json        print the full comparison as JSON
  --no-code     leave script lines out of the text report
  --lang ko     Korean report (default: en)
  --version     print the version
  --strict      exit with code 1 when something in "Read these first" is marked (!)

Exit codes: 0 done, 1 strict mode found something, 2 a file could not be read.`;
var args = process.argv.slice(2);
var files = [];
var opt = { lang: "en", code: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--stats") opt.stats = true;
  else if (a === "--version") opt.version = true;
  else if (a === "--json") opt.json = true;
  else if (a === "--no-code") opt.code = false;
  else if (a === "--strict") opt.strict = true;
  else if (a === "--lang") opt.lang = args[++i];
  else if (a === "-h" || a === "--help") opt.help = true;
  else if (a.startsWith("--")) fail(`unknown option ${a}`);
  else files.push(a);
}
if (opt.help) {
  console.log(HELP);
  process.exit(0);
}
if (opt.version) {
  console.log(version);
  process.exit(0);
}
if (opt.stats) runStats();
else runCompare();
function runStats() {
  let result;
  if (files.length < 1 || files.length > 2) result = { error: { step: "arguments", code: "needs-one-or-two-files" } };
  else {
    const bytes = [];
    for (const [i, f] of files.entries()) {
      try {
        bytes.push(readFileSync(f));
      } catch (e) {
        result = { error: { step: `open file ${i + 1}`, code: /^E[A-Z]+$/.test(e.code) ? e.code : describeError(e).code } };
        break;
      }
    }
    result ??= makeStats(bytes);
  }
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.error ? 2 : 0;
}
function fail(message) {
  console.error(`studlog: ${message}`);
  process.exit(2);
}
function load(file) {
  try {
    return readFileSync(file);
  } catch (e) {
    return fail(`cannot open ${file} (${e.code})`);
  }
}
function runCompare() {
  if (files.length !== 2) fail("give two files, the older one first (see --help)");
  if (!languages[opt.lang]) fail("--lang takes en or ko");
  const [older, newer] = files.map(load);
  let result;
  try {
    result = comparePlaces(older, newer);
  } catch (e) {
    if (!e.code) throw e;
    fail(languages[opt.lang].errors[e.code] ?? e.message);
  }
  process.stdout.write(opt.json ? `${JSON.stringify(result, null, 2)}
` : toMarkdown(result, languages[opt.lang], opt));
  if (opt.strict && result.flags.some((f) => f.severity === "high")) process.exitCode = 1;
}
