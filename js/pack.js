// Packing: makes your progress small enough for the browser's storage and for the sync, and finds what is new in it.
//
// The browser keeps about 5 million letters for a site, and a day of practice is about 50 thousand. The free worker behind the
// sync has 10 ms for a request, which is used up at about 1 million letters. So older things are packed into boxes (js/core.js
// makes them, js/ai.js sends each one once). Packed text is about a seventh of its size in the browser and a third in the sync.
//
// The browser packs by itself (gzip), but it can't unpack at once: that would mean waiting before a page can be drawn. So the
// unpacking is done here (RFC 1951). Nothing in this file knows about the page; it is loaded before core.js.
(function () {
  // ---------- gzip → text ----------
  const LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const BACK = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const BACK_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  // the lengths of the codes → a table: the next bits → which symbol it is, and how many bits it took
  const table = lengths => {
    const count = new Uint16Array(17), next = new Uint16Array(17);
    let top = 1;
    for (const l of lengths) { count[l]++; if (l > top) top = l; }
    count[0] = 0;
    for (let l = 1; l <= top; l++) next[l] = (next[l - 1] + count[l - 1]) << 1;
    const t = new Uint16Array(1 << top);
    for (let s = 0; s < lengths.length; s++) {
      const l = lengths[s];
      if (!l) continue;
      let code = next[l]++, at = 0;
      for (let i = 0; i < l; i++) { at = at << 1 | code & 1; code >>= 1; }
      for (; at < t.length; at += 1 << l) t[at] = s << 4 | l;
    }
    return t;
  };
  const broken = () => { throw new Error('The packed text is broken'); };
  // (a line of bits is read from `src` into `hold`, which has `have` of them; what comes out goes into `out`)
  const fill = (r, k) => { while (r.have < k) { r.hold |= (r.src[r.pos++] || 0) << r.have; r.have += 8; } };
  const bits = (r, k) => { fill(r, k); const v = r.hold & (1 << k) - 1; r.hold >>>= k; r.have -= k; return v; };
  const symbol = (r, x) => { fill(r, 15); const e = x[r.hold & x.length - 1]; if (!e || r.pos > r.src.length + 8) broken(); r.hold >>>= e & 15; r.have -= e & 15; return e >> 4; };
  const room = (r, k) => { if (r.n + k > r.out.length) { const more = new Uint8Array(Math.max(r.out.length * 2, r.n + k)); more.set(r.out); r.out = more; } };
  // the letters and repeats of one block. (All in its own variables: this is what has to be fast.)
  const body = (r, letters, backs) => {
    const src = r.src, end = src.length + 8, a = letters.length - 1, b = backs.length - 1;
    let out = r.out, n = r.n, pos = r.pos, hold = r.hold, have = r.have;
    for (;;) {
      while (have < 24) { hold |= (src[pos++] || 0) << have; have += 8; }
      let e = letters[hold & a];
      if (!e || pos > end) broken();
      hold >>>= e & 15; have -= e & 15;
      const s = (e >> 4) - 257;
      if (n + 258 > out.length) { r.n = n; room(r, 258); out = r.out; }
      if (s < -1) { out[n++] = s + 257; continue; }
      if (s < 0) break;
      if (s > 28) broken();
      const size = LENGTH[s] + (hold & (1 << LENGTH_BITS[s]) - 1);
      hold >>>= LENGTH_BITS[s]; have -= LENGTH_BITS[s];
      while (have < 15) { hold |= (src[pos++] || 0) << have; have += 8; }
      e = backs[hold & b];
      const d = e >> 4;
      if (!e || d > 29) broken();
      hold >>>= e & 15; have -= e & 15;
      while (have < 13) { hold |= (src[pos++] || 0) << have; have += 8; }
      const back = BACK[d] + (hold & (1 << BACK_BITS[d]) - 1);
      hold >>>= BACK_BITS[d]; have -= BACK_BITS[d];
      if (back > n) broken();
      for (const to = n + size; n < to; n++) out[n] = out[n - back];
    }
    r.n = n; r.pos = pos; r.hold = hold; r.have = have;
  };
  let fixed = null;
  const inflate = src => {
    if (src[0] !== 31 || src[1] !== 139 || src[3]) broken();       // (a browser's gzip starts with 10 bytes that say nothing more)
    const r = { src, pos: 10, hold: 0, have: 0, out: new Uint8Array(src.length * 4 + 1024), n: 0 };
    for (let last = 0; !last;) {
      last = bits(r, 1);
      const kind = bits(r, 2);
      if (kind === 3) broken();
      if (!kind) {                                        // as it is
        r.pos -= r.have >> 3; r.hold = r.have = 0;
        const size = bits(r, 16);
        r.pos += 2;
        if (r.pos + size > src.length) broken();
        room(r, size); r.out.set(src.subarray(r.pos, r.pos + size), r.n); r.n += size; r.pos += size;
      } else if (kind === 1) {
        if (!fixed) fixed = [table(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), table(new Array(30).fill(5))];
        body(r, fixed[0], fixed[1]);
      } else {                                            // with its own codes
        const a = bits(r, 5) + 257, b = bits(r, 5) + 1, c = bits(r, 4) + 4, first = new Array(19).fill(0), all = [];
        for (let i = 0; i < c; i++) first[ORDER[i]] = bits(r, 3);
        const f = table(first);
        while (all.length < a + b) {
          const s = symbol(r, f);
          if (s < 16) { all.push(s); continue; }
          if (s === 16 && !all.length) broken();
          const what = s === 16 ? all[all.length - 1] : 0;
          for (let k = s === 16 ? bits(r, 2) + 3 : s === 17 ? bits(r, 3) + 3 : bits(r, 7) + 11; k; k--) all.push(what);
        }
        body(r, table(all.slice(0, a)), table(all.slice(a, a + b)));
      }
    }
    // after it: 4 bytes to check it with, and how long it was
    const at = r.pos - (r.have >> 3) + 4;
    if ((src[at] | src[at + 1] << 8 | src[at + 2] << 16 | src[at + 3] << 24) !== (r.n | 0)) broken();
    return r.out.subarray(0, r.n);
  };

  // ---------- bytes ↔ text ----------
  const CHUNK = 8192, join = codes => { let s = ''; for (let i = 0; i < codes.length; i += CHUNK) s += String.fromCharCode.apply(null, codes.subarray(i, i + CHUNK)); return s; };
  // for the browser's storage, which counts letters: 15 bits in each (Chinese ones; they need no escapes)
  const toLetters = bytes => {
    const out = new Uint16Array(Math.ceil(bytes.length * 8 / 15));
    let hold = 0, have = 0, n = 0;
    for (let i = 0; i < bytes.length; i++) {
      hold = hold << 8 | bytes[i]; have += 8;
      if (have >= 15) { have -= 15; out[n++] = 0x4000 + (hold >> have); hold &= (1 << have) - 1; }
    }
    if (have) out[n++] = 0x4000 + (hold << 15 - have);
    return join(out);
  };
  const fromLetters = text => {                          // (it can end with one empty byte too many: that does no harm)
    const out = new Uint8Array(Math.floor(text.length * 15 / 8));
    let hold = 0, have = 0, n = 0;
    for (let i = 0; i < text.length; i++) {
      hold = hold << 15 | text.charCodeAt(i) - 0x4000; have += 15;
      while (have >= 8) { have -= 8; out[n++] = hold >> have; hold &= (1 << have) - 1; }
    }
    return out;
  };
  // for the sync: plain letters and digits
  const toBase64 = bytes => btoa(join(bytes));
  const fromBase64 = text => { const s = atob(text), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; };

  // ---------- comparing ----------
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;
  const kept = v => v === undefined || v !== v || v === Infinity || v === -Infinity ? null : v;      // (as JSON keeps it)
  const copy = v => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(copy);
    const out = {};
    for (const k of Object.keys(v)) out[k] = copy(v[k]);
    return out;
  };
  const same = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return kept(a) === kept(b);
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
      return true;
    }
    let n = 0;
    for (const k in a) if (a[k] !== undefined) { if (!has(b, k) || !same(a[k], b[k])) return false; n++; }
    for (const k in b) if (b[k] !== undefined) n--;
    return !n;
  };
  // The parts that grow, and how deep one entry of them lies: attempts/<id>, words/<pair>, reading/kits/<article>,
  // reading/mine/<article>/<word>. An entry is kept as a whole.
  const PARTS = ['attempts', 'words', 'analysis', 'customTests', 'reading'];
  const DEEP = { mine: 4, talks: 4 };
  const isEntry = path => path.length >= (path[0] !== 'reading' ? 2 : DEEP[path[1]] || 3);
  // What `now` has and `old` hasn't (undefined: nothing). The paths of what is no longer there go into `gone`.
  const news = (now, old, gone, path) => {
    path = path || [];
    if (!plain(now) || !plain(old) || isEntry(path)) return same(now, old) ? undefined : now;
    let out;
    for (const k of Object.keys(now)) {
      if (now[k] === undefined) continue;
      const v = has(old, k) ? news(now[k], old[k], gone, path.concat(k)) : now[k];
      if (v !== undefined) (out || (out = {}))[k] = v;
    }
    for (const k of Object.keys(old)) if (!has(now, k)) gone.push(path.concat(k));
    return out;
  };
  // The other way: puts the news into `old` (its objects are changed, and those of the news are used)
  const add = (old, more, gone, path) => {
    (gone || []).forEach(p => { let o = old; for (const k of p.slice(0, -1)) o = plain(o) && has(o, k) ? o[k] : null; if (plain(o)) delete o[p[p.length - 1]]; });
    path = path || [];
    for (const k of Object.keys(more || {})) {
      const p = path.concat(k);
      if (plain(more[k]) && has(old, k) && plain(old[k]) && !isEntry(p)) add(old[k], more[k], null, p); else old[k] = more[k];
    }
    return old;
  };
  // The news in pieces of up to `size` letters, each a part of the same shape
  const split = (all, size) => {
    const pieces = [];
    let piece = null, n = 0;
    const walk = (v, path) => {
      if (plain(v) && !isEntry(path) && Object.keys(v).length) { Object.keys(v).forEach(k => walk(v[k], path.concat(k))); return; }
      const long = (JSON.stringify(v) || '').length + path.join().length;
      if (!piece || n + long > size) { pieces.push(piece = {}); n = 0; }
      n += long;
      let o = piece;
      path.slice(0, -1).forEach(k => { o = has(o, k) ? o[k] : (o[k] = {}); });
      o[path[path.length - 1]] = v;
    };
    if (all) walk(all, []);
    return pieces;
  };

  // a short name for a text: the same text always has the same name (53 bits)
  const times = Math.imul, nameOf = text => {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = times(a ^ c, 2654435761); b = times(b ^ c, 1597334677); }
    a = times(a ^ a >>> 16, 2246822507) ^ times(b ^ b >>> 13, 3266489909);
    b = times(b ^ b >>> 16, 2246822507) ^ times(a ^ a >>> 13, 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };

  window.Pack = {
    can: typeof CompressionStream === 'function',        // (an older browser can read boxes, but not make them)
    zip: async text => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()),
    unzip: bytes => new TextDecoder().decode(inflate(bytes)),
    toLetters, fromLetters, toBase64, fromBase64, nameOf, same, copy, news, add, split, PARTS
  };
})();
