// Uzbek translations of English words, everywhere on the site:
// - a small Uzbek line under each word of the synonym table, the word bank and the quiz answers;
// - select (or double-tap) any word or short phrase on any page to see it in Uzbek, with a short English meaning.
// Translations come from the AI checker (the worker's "translate" job) and are kept on this device, so a word is
// looked up only once.
(function () {
  const App = window.App, esc = App.esc;
  const KEY = 'ielts-daily.uz', MAX = 3000;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { cache = {}; }
  const keyOf = t => String(t || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
  const store = () => {
    const ks = Object.keys(cache);
    if (ks.length > MAX) ks.sort((a, b) => (cache[a].t || 0) - (cache[b].t || 0)).slice(0, ks.length - MAX).forEach(k => delete cache[k]);
    try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) { /* storage full: they stay for this visit */ }
  };
  const friendly = msg => /unknown job/i.test(msg) ? 'Translations need the new worker: paste worker/ielts-ai.js into Cloudflare again'
    : /too many/i.test(msg) ? 'Too many lookups at once — wait a minute' : msg;
  const pending = {};   // word → the request that is fetching it

  const settings = () => App.state.settings;
  App.uz = {
    tapOn() { return settings().uzTap !== false; },
    linesOn() { return settings().uzLines !== false; },
    count() { return Object.keys(cache).length; },
    clear() { cache = {}; store(); },
    get(text) { const c = cache[keyOf(text)]; return c && c.uz ? c : null; },
    put(text, v) {
      const k = keyOf(text);
      if (k && v && v.uz) cache[k] = { uz: String(v.uz), pos: String(v.pos || ''), en: String(v.en || ''), t: Date.now() };
    },
    // items: [{ text, context }] → resolves once every word is in the cache (or could not be translated)
    fetch(items) {
      if (!App.ai.url()) return Promise.reject(new Error('Add the AI checker in Settings to see Uzbek translations'));
      const want = [], seen = new Set(), waits = [];
      items.forEach(x => {
        const k = keyOf(x.text);
        if (!k || seen.has(k) || App.uz.get(x.text)) return;
        seen.add(k);
        if (pending[k]) waits.push(pending[k]);
        else want.push({ k, text: String(x.text).replace(/\s+/g, ' ').trim().slice(0, 80), context: String(x.context || '').slice(0, 400) });
      });
      for (let i = 0; i < want.length; i += 40) {
        const batch = want.slice(i, i + 40);
        const p = App.ai.call({ job: 'translate', items: batch.map(x => ({ text: x.text, context: x.context })) }, 60)
          .then(r => { ((r.result && r.result.items) || []).forEach(it => App.uz.put(it.text, it)); store(); },
            e => { throw new Error(friendly(e.message)); })
          .finally(() => batch.forEach(x => { if (pending[x.k] === p) delete pending[x.k]; }));
        batch.forEach(x => { pending[x.k] = p; });
        waits.push(p);
      }
      return Promise.all(waits);
    },
    // A small Uzbek line under a word: the known translation, or an empty one that App.uz.fill() fills in.
    line(text, known, context) {
      if (!App.uz.linesOn() || !text) return '';
      const v = known || (App.uz.get(text) || {}).uz || '';
      return '<span class="uz' + (v ? '' : ' wait') + '" lang="uz" data-uz="' + esc(text) + '"' +
        (!v && context ? ' data-ctx="' + esc(String(context).slice(0, 400)) + '"' : '') + '>' + esc(v) + '</span>';
    },
    // Fills the empty Uzbek lines inside root. Lines it cannot fill disappear; the first problem shows in root's .uz-note.
    fill(root) {
      const spans = App.$$('.uz.wait', root);
      if (!spans.length) return Promise.resolve();
      const done = () => spans.forEach(s => {
        const v = App.uz.get(s.dataset.uz);
        s.classList.remove('wait');
        if (v) s.textContent = v.uz; else s.classList.add('none');
      });
      if (!App.ai.url()) { done(); return Promise.resolve(); }
      return App.uz.fetch(spans.map(s => ({ text: s.dataset.uz, context: s.dataset.ctx || '' }))).then(done, e => {
        done();
        const note = App.$('.uz-note', root);
        if (note) { note.hidden = false; note.textContent = e.message; }
      });
    }
  };

  // ---------- select or double-tap any word: a popup with its Uzbek translation ----------
  // pages can listen to the words you look up (the article reader lists them)
  const listeners = new Set();
  App.uz.listen = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  let pop = null, shownFor = '', timer = null, down = false, lastTap = null;
  const elOf = n => n && (n.nodeType === 1 ? n : n.parentElement);
  const blocked = n => {
    const el = elOf(n);
    return !el || !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .uz-pop, [data-no-uz], #preview');
  };
  const contextOf = (range, text) => {
    const host = elOf(range.commonAncestorContainer);
    const block = host && host.closest('p, li, td, th, h1, h2, h3, h4, blockquote, figcaption, article, section, div');
    const whole = block ? block.textContent.replace(/\s+/g, ' ') : '';
    const at = whole.toLowerCase().indexOf(text.toLowerCase());
    if (at < 0) return whole.slice(0, 300);
    const before = whole.slice(0, at), after = whole.slice(at + text.length);
    const a = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '));
    const m = after.search(/[.?!](\s|$)/);
    return (before.slice(a + 1) + text + (m < 0 ? after : after.slice(0, m + 1))).trim().slice(0, 300);
  };
  function current() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = String(sel).replace(/\s+/g, ' ').trim().replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');
    if (!text || text.length > 60 || !/[A-Za-z]/.test(text) || text.split(' ').length > 5) return null;
    if (blocked(sel.anchorNode) || blocked(sel.focusNode)) return null;
    const range = sel.getRangeAt(0);
    return { text, rect: range.getBoundingClientRect(), context: contextOf(range, text) };
  }
  function hide() { if (pop) { pop.remove(); pop = null; shownFor = ''; } }
  function place(rect) {
    if (!pop) return;
    const w = pop.offsetWidth, h = pop.offsetHeight, gap = 12;
    let top = rect.bottom + gap;
    if (top + h > window.innerHeight - 8 && rect.top - gap - h > 8) top = rect.top - gap - h;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), window.innerWidth - w - 8);
    pop.style.top = Math.max(8, top) + 'px';
    pop.style.left = Math.max(8, left) + 'px';
  }
  const savedAlready = text => (App.state.phrases || []).some(p => App.norm(p.text) === App.norm(text));
  // A page can collect the words itself (the article reader: "+ Add to my word bank", kept with the article):
  // App.uz.collector = { has(text), add(text, v, context), remove(text) }. Elsewhere the button saves to the phrase bank.
  App.uz.collector = null;
  function saveButton(s, v) {
    const c = App.uz.collector;
    if (c) return c.has(s.text) ? '<p class="uz-in small">✓ In your word bank <button class="link small uz-undo">Remove</button></p>'
      : '<button class="btn small uz-add">+ Add to my word bank</button>';
    return '<button class="link small uz-save"' + (savedAlready(s.text) ? ' disabled>Saved in your phrase bank ✓' : '>+ Save to my phrase bank') + '</button>';
  }
  function draw(s, msg) {
    if (!pop) return;
    const v = App.uz.get(s.text);
    if (v && !s.told) { s.told = true; listeners.forEach(fn => { try { fn(s.text, v, s.context); } catch (e) { console.error(e); } }); }
    pop.innerHTML = '<div class="uz-head"><b>' + esc(s.text) + '</b>' + (v && v.pos ? ' <i>' + esc(v.pos) + '</i>' : '') +
      '<button class="uz-x" aria-label="Close">×</button></div>' +
      (v ? '<p class="uz-word" lang="uz">' + esc(v.uz) + '</p>' + (v.en ? '<p class="uz-en">' + esc(v.en) + '</p>' : '') + saveButton(s, v)
        : msg === 'busy' ? '<p class="uz-busy"><span class="spinner"></span> Translating…</p>' + (App.uz.collector ? saveButton(s, null) : '')
        : '<p class="uz-err">' + esc(msg) + '</p>' + (App.uz.collector ? saveButton(s, null) : ''));
    App.$('.uz-x', pop).onclick = () => { hide(); const sel = window.getSelection(); if (sel) sel.removeAllRanges(); };
    const save = App.$('.uz-save', pop), add = App.$('.uz-add', pop), undo = App.$('.uz-undo', pop);
    if (save) save.onclick = () => {
      if (!savedAlready(s.text)) { App.state.phrases.push({ text: s.text, uz: v.uz, added: Date.now() }); App.save(); }
      save.disabled = true; save.textContent = 'Saved in your phrase bank ✓';
    };
    // (a word can be added before its translation arrives: the Uzbek is filled in when it comes)
    if (add) add.onclick = () => { if (App.uz.collector) { App.uz.collector.add(s.text, App.uz.get(s.text), s.context); draw(s, App.uz.get(s.text) ? '' : msg); } };
    if (undo) undo.onclick = () => { if (App.uz.collector) { App.uz.collector.remove(s.text); draw(s, App.uz.get(s.text) ? '' : msg); } };
    place(s.rect);
  }
  function show(s) {
    hide();
    shownFor = s.text;
    pop = document.createElement('div');
    pop.className = 'uz-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Uzbek translation of ' + s.text);
    // keep the selection while the popup's buttons are pressed
    pop.addEventListener('mousedown', e => e.preventDefault());
    document.body.appendChild(pop);
    if (App.uz.get(s.text)) { draw(s); return; }
    draw(s, 'busy');
    App.uz.fetch([{ text: s.text, context: s.context }]).then(
      () => { if (shownFor === s.text) draw(s, App.uz.get(s.text) ? '' : 'No translation found for this'); },
      e => { if (shownFor === s.text) draw(s, e.message); });
    tip(true);
  }
  function check() {
    if (down || !App.uz.tapOn()) return;
    const s = current();
    if (!s) return;
    if (pop && shownFor === s.text) { place(s.rect); return; }
    show(s);
  }
  // the word under a point, for a double-tap on a phone
  function wordAt(x, y) {
    let node = null, offset = 0;
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; offset = p.offset; } }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; offset = r.startOffset; } }
    if (!node || node.nodeType !== 3) return null;
    const t = node.textContent, isW = c => /[A-Za-z0-9'’-]/.test(c || '');
    let a = offset, b = offset;
    while (a > 0 && isW(t[a - 1])) a--;
    while (b < t.length && isW(t[b])) b++;
    if (b <= a) return null;
    const range = document.createRange();
    range.setStart(node, a); range.setEnd(node, b);
    return range;
  }
  document.addEventListener('selectionchange', () => { clearTimeout(timer); timer = setTimeout(check, 450); });
  document.addEventListener('pointerdown', e => {
    down = true;
    if (pop && !pop.contains(e.target)) hide();
  }, true);
  const up = e => {
    down = false;
    if (e.type === 'pointerup' && e.pointerType === 'touch' && App.uz.tapOn()) {
      const now = Date.now(), el = elOf(e.target);
      if (lastTap && now - lastTap.t < 350 && Math.abs(e.clientX - lastTap.x) < 30 && Math.abs(e.clientY - lastTap.y) < 30 &&
          el && !blocked(el) && !el.closest('button, a, label, summary, .answer')) {
        const range = wordAt(e.clientX, e.clientY);
        if (range) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); }
        lastTap = null;
      } else lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
    clearTimeout(timer); timer = setTimeout(check, 60);
  };
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', up, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('hashchange', hide);
  window.addEventListener('resize', hide);
  document.addEventListener('scroll', () => { if (pop) { const s = current(); if (s && s.text === shownFor) place(s.rect); else hide(); } }, true);

  // ---------- a one-time tip ----------
  function tip(used) {
    const s = settings();
    if (s.uzTip) return;
    s.uzTip = true; App.save(true);
    if (!used) App.toast('Tip: select or double-tap any English word to see it in Uzbek');
  }
  App.uz.tip = () => { if (App.uz.tapOn() && App.ai.url()) tip(false); };
  setTimeout(() => App.uz.tip(), 6000);

  // ---------- the Settings card ----------
  App.uz.html = () => '<section class="card"><h2>Uzbek translations</h2>' +
    '<label class="check"><input type="checkbox" id="uzTap"' + (App.uz.tapOn() ? ' checked' : '') + '> Select or double-tap any English word to see it in Uzbek</label>' +
    '<label class="check"><input type="checkbox" id="uzLines"' + (App.uz.linesOn() ? ' checked' : '') + '> Show Uzbek under the synonyms, in the word bank and in quiz answers</label>' +
    '<p class="small muted">Translations come from your AI checker and are kept on this device (' + App.uz.count() + ' saved). ' +
    (App.uz.count() ? '<button class="link small" id="uzClear">Forget them</button>' : '') + '</p></section>';
  App.uz.wire = el => {
    const s = settings(), $ = id => App.$('#' + id, el);
    if ($('uzTap')) $('uzTap').onchange = () => { s.uzTap = $('uzTap').checked; App.save(); if (!s.uzTap) hide(); };
    if ($('uzLines')) $('uzLines').onchange = () => { s.uzLines = $('uzLines').checked; App.save(); };
    if ($('uzClear')) $('uzClear').onclick = () => { App.uz.clear(); App.render(); App.toast('Saved translations forgotten'); };
  };
})();
