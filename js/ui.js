// Shared pieces: the passage with highlighted answers, question inputs, charts, AI feedback and voice-recording storage.
(function () {
  const App = window.App, esc = App.esc;

  // ---------- passage / transcript with the answer sentences highlighted ----------
  // marks: { n: 'wrong' | 'right' | 'plain' } — which question numbers to highlight and how.
  function locate(text, ev) {
    if (!ev) return -1;
    let i = text.indexOf(ev);
    if (i < 0) i = text.toLowerCase().indexOf(ev.toLowerCase());
    return i;
  }
  App.findEvidence = (test, ev) => (test.paragraphs || []).some(p => locate(p.text, ev) >= 0);
  App.renderPassage = (test, marks) => {
    marks = marks || {};
    const qs = App.questionsOf(test).filter(q => marks[q.n] && q.evidence);
    return (test.paragraphs || []).map((p, pi) => {
      const text = p.text, ranges = [];
      qs.forEach(q => { const s = locate(text, q.evidence); if (s >= 0) ranges.push({ s, e: s + q.evidence.length, n: q.n }); });
      let html = '';
      if (!ranges.length) html = esc(text);
      else {
        const cuts = Array.from(new Set([0, text.length].concat(...ranges.map(r => [r.s, r.e])))).sort((a, b) => a - b);
        for (let i = 0; i < cuts.length - 1; i++) {
          const a = cuts[i], b = cuts[i + 1], seg = text.slice(a, b);
          const cover = ranges.filter(r => r.s <= a && r.e >= b);
          const starts = ranges.filter(r => r.s === a);
          const badges = starts.map(r => '<sup class="qbadge qb-' + marks[r.n] + '" data-q="' + r.n + '">' + r.n + '</sup>').join('');
          if (!cover.length) { html += badges + esc(seg); continue; }
          const st = cover.some(r => marks[r.n] === 'wrong') ? 'wrong' : cover.some(r => marks[r.n] === 'right') ? 'right' : 'plain';
          html += badges + '<mark class="ev ev-' + st + '" data-q="' + cover.map(r => r.n).join(' ') + '">' + esc(seg) + '</mark>';
        }
      }
      const head = p.label ? '<span class="plabel">' + esc(p.label) + '</span>' : p.speaker ? '<span class="speaker">' + esc(p.speaker) + '</span>' : '';
      return '<p class="para' + (p.speaker ? ' line' : '') + '" data-i="' + pi + '">' + head + '<span class="ptext">' + html + '</span></p>';
    }).join('');
  };
  // Click a question → scroll the passage to its sentence and make it pulse.
  App.flashEvidence = (root, n) => {
    const m = App.$$('mark.ev', root).find(x => x.dataset.q.split(' ').includes(String(n)));
    if (!m) return false;
    m.scrollIntoView({ behavior: 'smooth', block: 'center' });
    m.classList.remove('pulse'); void m.offsetWidth; m.classList.add('pulse');
    return true;
  };

  // ---------- question inputs ----------
  const CHOICES = { tfng: ['TRUE', 'FALSE', 'NOT GIVEN'], ynng: ['YES', 'NO', 'NOT GIVEN'] };
  App.choicesOf = (g, q) => CHOICES[g.type] ? CHOICES[g.type].map(k => ({ k, t: k })) : g.type === 'mcq' ? (q.options || []) : g.type === 'match' ? (g.options || []) : [];
  App.renderGroups = (test, answers, opts) => {
    answers = answers || {}; opts = opts || {};
    return (test.groups || []).map(g => {
      const ns = g.questions.map(q => q.n);
      const range = ns.length > 1 ? 'Questions ' + ns[0] + '–' + ns[ns.length - 1] : 'Question ' + ns[0];
      const shared = g.type === 'match' && g.options && g.options.some(o => o.t && o.t !== 'Paragraph ' + o.k)
        ? '<ul class="optlist">' + g.options.map(o => '<li><b>' + esc(o.k) + '</b> ' + esc(o.t) + '</li>').join('') + '</ul>' : '';
      const items = g.questions.map(q => {
        const v = answers[q.n] == null ? '' : answers[q.n];
        let field;
        if (g.type === 'gap') {
          const input = '<input class="gap" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-n="' + q.n + '" value="' + esc(v) + '" aria-label="Answer ' + q.n + '">';
          const parts = String(q.text).split('___');
          field = '<div class="qtext">' + (parts.length > 1 ? esc(parts[0]) + input + esc(parts.slice(1).join('___')) : esc(q.text) + ' ' + input) + '</div>';
        } else if (g.type === 'match') {
          field = '<div class="qtext">' + esc(q.text) + '</div><select data-n="' + q.n + '" aria-label="Answer ' + q.n + '"><option value="">Choose…</option>' +
            g.options.map(o => '<option value="' + esc(o.k) + '"' + (v === o.k ? ' selected' : '') + '>' + esc(o.k) + (o.t && o.t !== 'Paragraph ' + o.k ? ' — ' + esc(o.t.slice(0, 60)) : '') + '</option>').join('') + '</select>';
        } else {
          const ch = App.choicesOf(g, q);
          field = '<div class="qtext">' + esc(q.text) + '</div><div class="choices' + (g.type === 'mcq' ? ' stack' : '') + '" role="radiogroup">' + ch.map(o =>
            '<label class="choice"><input type="radio" name="q' + q.n + '" data-n="' + q.n + '" value="' + esc(o.k) + '"' + (v === o.k ? ' checked' : '') + '><span>' +
            (g.type === 'mcq' ? '<b>' + esc(o.k) + '</b> ' + esc(o.t) : esc(o.t)) + '</span></label>').join('') + '</div>';
        }
        return '<li class="q" data-n="' + q.n + '"><span class="qn">' + q.n + '</span><div class="qbody">' + field + '</div></li>';
      }).join('');
      return '<section class="group"><h3>' + range + (g.title ? ' · ' + esc(g.title) : '') + '</h3><p class="instr">' + esc(g.instructions || '') + '</p>' + shared + '<ol class="qs">' + items + '</ol></section>';
    }).join('');
  };
  App.readAnswers = root => {
    const out = {};
    App.$$('[data-n]', root).forEach(el => {
      const n = Number(el.dataset.n);
      if (el.type === 'radio') { if (el.checked) out[n] = el.value; }
      else if (el.tagName === 'INPUT' || el.tagName === 'SELECT') out[n] = el.value.trim();
    });
    return out;
  };

  // ---------- charts (simple SVG) ----------
  const COLORS = ['#1f5c4f', '#c4892b', '#5d74a6', '#b4462b'];
  App.chartSVG = c => {
    if (!c || !c.categories) return '';
    const W = 640, H = 340, L = 44, R = 12, T = 34, B = 64, iw = W - L - R, ih = H - T - B;
    const all = c.series.flatMap(s => s.values), max = Math.max(10, Math.ceil(Math.max(...all) / 10) * 10);
    const y = v => T + ih - v / max * ih;
    let g = '';
    for (let v = 0; v <= max; v += max / 5) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="ax">' + Math.round(v) + '</text>';
    const n = c.categories.length, slot = iw / n;
    if (c.type === 'line') {
      c.series.forEach((s, si) => {
        const pts = s.values.map((v, i) => [L + slot * (i + 0.5), y(v)]);
        g += '<polyline fill="none" stroke="' + COLORS[si % 4] + '" stroke-width="2.5" points="' + pts.map(p => p.join(',')).join(' ') + '"/>';
        g += pts.map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5" fill="' + COLORS[si % 4] + '"/>').join('');
      });
    } else {
      const bw = Math.min(28, (slot - 16) / c.series.length);
      c.series.forEach((s, si) => s.values.forEach((v, i) => {
        const x = L + slot * i + (slot - bw * c.series.length) / 2 + si * bw;
        g += '<rect x="' + x + '" y="' + y(v) + '" width="' + (bw - 2) + '" height="' + (T + ih - y(v)) + '" fill="' + COLORS[si % 4] + '" rx="2"><title>' + esc(s.name + ': ' + v + (c.unit || '')) + '</title></rect>';
        g += '<text x="' + (x + bw / 2 - 1) + '" y="' + (y(v) - 4) + '" text-anchor="middle" class="val">' + v + '</text>';
      }));
    }
    c.categories.forEach((cat, i) => { g += '<text x="' + (L + slot * (i + 0.5)) + '" y="' + (T + ih + 18) + '" text-anchor="middle" class="ax">' + esc(cat) + '</text>'; });
    const legend = c.series.map((s, si) => '<rect x="' + (L + si * 90) + '" y="' + (H - 22) + '" width="12" height="12" rx="2" fill="' + COLORS[si % 4] + '"/><text x="' + (L + si * 90 + 18) + '" y="' + (H - 12) + '" class="ax">' + esc(s.name) + '</text>').join('');
    return '<figure class="chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(c.title || 'Chart') + '"><text x="' + L + '" y="18" class="ctitle">' + esc(c.title || '') + '</text>' + g + legend + '</svg></figure>';
  };
  // the chart's numbers as text, for the AI and for screen readers
  App.chartText = c => !c || !c.categories ? '' : (c.title ? c.title + '\n' : '') + c.series.map(s => s.name + ': ' + c.categories.map((cat, i) => cat + ' ' + s.values[i] + (c.unit || '')).join(', ')).join('\n');

  // band trend: points [{ label, band }]
  App.trendSVG = (points, target) => {
    if (!points.length) return '<p class="muted small">No results yet.</p>';
    const W = 560, H = 180, L = 30, R = 10, T = 12, B = 26, iw = W - L - R, ih = H - T - B, lo = 3, hi = 9;
    const y = v => T + ih - (v - lo) / (hi - lo) * ih, x = i => points.length === 1 ? L + iw / 2 : L + i / (points.length - 1) * iw;
    let g = '';
    for (let v = lo; v <= hi; v++) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="ax">' + v + '</text>';
    if (target) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(target) + '" y2="' + y(target) + '" class="target"/><text x="' + (W - R) + '" y="' + (y(target) - 4) + '" text-anchor="end" class="ax">target ' + target + '</text>';
    g += '<polyline fill="none" stroke="#1f5c4f" stroke-width="2.5" points="' + points.map((p, i) => x(i) + ',' + y(Math.max(lo, p.band))).join(' ') + '"/>';
    g += points.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(Math.max(lo, p.band)) + '" r="4" fill="#1f5c4f"><title>' + esc(p.label + ': band ' + p.band) + '</title></circle>').join('');
    return '<svg class="trend" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Band over time">' + g + '</svg>';
  };

  // ---------- AI feedback (writing and speaking) ----------
  const CRIT = { task: 'Task achievement / response', coherence: 'Coherence & cohesion', lexical: 'Lexical resource', grammar: 'Grammatical range & accuracy', fluency: 'Fluency & coherence' };
  App.feedbackHTML = r => {
    const crit = Object.keys(r.criteria || {}).map(k => '<div class="crit"><div class="crit-head"><span>' + esc(CRIT[k] || k) + '</span><b>' + App.bandText(r.criteria[k].band) + '</b></div><p>' + esc(r.criteria[k].comment) + '</p></div>').join('');
    const li = a => a.map(t => '<li>' + esc(t) + '</li>').join('');
    return '<div class="fb">' +
      '<div class="fb-band"><span class="big">' + App.bandText(r.band) + '</span><span>estimated band' + (r.words ? '<br><small>' + r.words + ' words' + (r.minWords && r.words < r.minWords ? ' — under ' + r.minWords + '!' : '') + '</small>' : '') + '</span></div>' +
      '<div class="crits">' + crit + '</div>' +
      (r.strengths && r.strengths.length ? '<h3>What you did well</h3><ul class="good">' + li(r.strengths) + '</ul>' : '') +
      (r.mistakes && r.mistakes.length ? '<h3>Mistakes to fix</h3><ul class="fixes">' + r.mistakes.map(m => '<li><del>' + esc(m.wrong) + '</del><ins>' + esc(m.right) + '</ins><small>' + esc(m.why) + '</small></li>').join('') + '</ul>' : '') +
      (r.better && r.better.length ? '<h3>Better words</h3><ul class="better">' + r.better.map(b => '<li><span><s>' + esc(b.word) + '</s> → <b>' + esc(b.instead) + '</b> <small>' + esc(b.why) + '</small></span><button class="link save-phrase" data-phrase="' + esc(b.instead) + '">+ Save</button></li>').join('') + '</ul>' : '') +
      (r.tips && r.tips.length ? '<h3>Next time</h3><ol class="tips">' + li(r.tips) + '</ol>' : '') +
      (r.improved ? '<details class="improved"><summary>Your answer, one band higher</summary><div class="essay">' + esc(r.improved).replace(/\n/g, '<br>') + '</div></details>' : '') +
      '</div>';
  };
  // "+ Save" buttons anywhere → phrase bank
  document.addEventListener('click', e => {
    const b = e.target.closest('.save-phrase');
    if (!b) return;
    const text = b.dataset.phrase;
    if (!App.state.phrases.some(p => p.text === text)) { App.state.phrases.push({ text, added: Date.now() }); App.save(); }
    b.textContent = 'Saved ✓'; b.disabled = true;
  });

  // ---------- step bar (review flow) ----------
  App.stepper = (steps, cur) => '<ol class="stepper">' + steps.map((s, i) => '<li class="' + (i < cur ? 'done' : i === cur ? 'cur' : '') + '"><span>' + (i < cur ? '✓' : i + 1) + '</span>' + esc(s) + '</li>').join('') + '</ol>';

  // ---------- voice recordings (kept on this device, in IndexedDB) ----------
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('ielts-daily-audio', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => db().then(d => new Promise((res, rej) => {
    const t = d.transaction('clips', mode), st = t.objectStore('clips'), r = fn(st);
    t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
  }));
  App.clips = {
    put: (k, blob) => tx('readwrite', st => st.put(blob, k)),
    get: k => tx('readonly', st => st.get(k)),
    del: k => tx('readwrite', st => st.delete(k))
  };

  // ---------- small timer helper ----------
  App.countdown = (seconds, onTick, onEnd) => {
    const end = Date.now() + seconds * 1000;
    const id = setInterval(() => { const left = (end - Date.now()) / 1000; onTick(Math.max(0, left)); if (left <= 0) { clearInterval(id); onEnd && onEnd(); } }, 250);
    onTick(seconds);
    App.onLeave(() => clearInterval(id));
    return () => clearInterval(id);
  };
})();
