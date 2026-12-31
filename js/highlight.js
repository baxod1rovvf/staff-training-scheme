// Highlighter for reading passages, test questions (Reading and Listening), listening transcripts and articles:
// click (or tap) a word to mark it, click it again to clear it.
// Marks are kept as { unit: [word, …] }: a unit is a paragraph (or one magazine page) and a word is its place in
// that unit, so the marks come back in the same place next time. A double-click or double-tap (the Uzbek popup)
// leaves no mark behind, and dragging to select text marks nothing.
(function () {
  const App = window.App;
  const WORD = /[A-Za-z0-9\u00C0-\u024F]+(?:['’-][A-Za-z0-9\u00C0-\u024F]+)*/g;
  const IGNORE = 'a, button, input, textarea, select, label, summary, sup';
  const SKIP = 'sup, .tnote';          // question numbers and teacher's notes are not part of the text
  const DOUBLE = 450;                  // ms: a second click on the same word this soon is a double-click
  const roots = new WeakSet();

  // the unit's text nodes (outside skipped bits), where each starts in the unit's text, and its words [start, end)
  function read(unit, skip) {
    const segs = []; let text = '';
    const walk = document.createTreeWalker(unit, NodeFilter.SHOW_TEXT, {
      acceptNode: n => { const s = n.parentElement && n.parentElement.closest(skip); return s && unit.contains(s) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
    });
    for (let n; (n = walk.nextNode());) { segs.push({ n, s: text.length }); text += n.data; }
    return { text, segs, words: Array.from(text.matchAll(WORD), m => [m.index, m.index + m[0].length]) };
  }
  // characters [a, b) of the unit's text as ranges, one per text node they cross
  function pieces(info, a, b) {
    const out = [];
    info.segs.forEach(({ n, s }) => {
      const x = Math.max(a, s), y = Math.min(b, s + n.data.length);
      if (x < y) { const r = document.createRange(); r.setStart(n, x - s); r.setEnd(n, y - s); out.push(r); }
    });
    return out;
  }
  function caret(x, y) {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && { node: p.offsetNode, offset: p.offset }; }
    if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r && { node: r.startContainer, offset: r.startOffset }; }
    return null;
  }
  // the number of the word under the point, or -1 (also when the point is in a margin beside the nearest word)
  function wordAt(unit, skip, x, y) {
    const c = caret(x, y);
    if (!c || !c.node || c.node.nodeType !== 3 || !unit.contains(c.node)) return -1;
    const info = read(unit, skip), seg = info.segs.find(g => g.n === c.node);
    if (!seg) return -1;
    const at = seg.s + c.offset;
    let i = info.words.findIndex(([a, b]) => a <= at && at < b);
    if (i < 0) i = info.words.findIndex(([, b]) => b === at);
    if (i < 0) return -1;
    const on = pieces(info, info.words[i][0], info.words[i][1]).some(r => Array.from(r.getClientRects())
      .some(q => x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 2 && y <= q.bottom + 2));
    return on ? i : -1;
  }
  // draws the unit's marks again from its list of word numbers
  function paint(unit, skip, list) {
    App.$$('mark.hl', unit).forEach(m => m.replaceWith(...m.childNodes));
    unit.normalize();
    (list || []).forEach(i => {
      const info = read(unit, skip), w = info.words[i];
      if (w) pieces(info, w[0], w[1]).forEach(r => { const m = document.createElement('mark'); m.className = 'hl'; r.surroundContents(m); });
    });
  }

  App.hl = {
    // root: the element with the text; opts.units: selector of its paragraphs or pages;
    // opts.get(create) → the { unit: [words] } object (made when create is true); opts.save() stores it;
    // opts.ignore: more things a click on which is left alone (e.g. the answer sentences in the analysis).
    // Returns { paint(unit) } for units filled in later (magazine pages appear as you scroll).
    attach(root, opts) {
      if (!root) return null;
      const skip = opts.skip || SKIP, ignore = IGNORE + (opts.ignore ? ', ' + opts.ignore : '');
      const units = () => App.$$(opts.units, root);
      const listOf = u => { const st = opts.get(false); return st ? st[units().indexOf(u)] : null; };
      const api = { paint: u => paint(u, skip, listOf(u)) };
      units().forEach(api.paint);
      if (roots.has(root)) return api;
      roots.add(root);
      let last = null;
      root.addEventListener('click', e => {
        if (e.button !== 0 || e.detail > 2 || !e.target.closest || e.target.closest(ignore)) return;
        const unit = e.target.closest(opts.units);
        if (!unit || !root.contains(unit)) return;
        const i = wordAt(unit, skip, e.clientX, e.clientY);
        if (i < 0) return;
        const u = units().indexOf(unit), id = u + ':' + i, now = Date.now();
        // the second click of a double-click / double-tap puts the word back as it was
        const again = last && last.id === id && now - last.t < DOUBLE;
        if (!again) { const sel = window.getSelection(); if (sel && !sel.isCollapsed && String(sel).trim()) return; }
        const st = opts.get(true), list = st[u] || (st[u] = []), k = list.indexOf(i);
        if (k >= 0) list.splice(k, 1); else list.push(i);
        if (!list.length) delete st[u];
        last = again ? null : { id, t: now };
        paint(unit, skip, st[u]);
        // redrawing moved the text, so select the word again for the Uzbek popup a double-click is meant for
        if (again) {
          const info = read(unit, skip), w = info.words[i], ps = w ? pieces(info, w[0], w[1]) : [];
          if (ps.length) {
            const r = document.createRange(), s = window.getSelection();
            r.setStart(ps[0].startContainer, ps[0].startOffset); r.setEnd(ps[ps.length - 1].endContainer, ps[ps.length - 1].endOffset);
            s.removeAllRanges(); s.addRange(r);
          }
        }
        opts.save(u, i, k < 0);                 // (which word it was, and whether it is marked now)
      });
      return api;
    },
    WORD,
    // the words of a paragraph, in the order of their numbers: [{ text, at: its place in the paragraph's text }]
    words: (unit, skip) => { const t = read(unit, skip || SKIP); return t.words.map(([a, b]) => ({ text: t.text.slice(a, b), at: a })); }
  };
})();
