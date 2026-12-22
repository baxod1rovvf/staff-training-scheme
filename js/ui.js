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
  App.findEvidence = (test, ev) => (test.paragraphs || []).some(p => p.text && locate(p.text, ev) >= 0);
  // ⟦…⟧ in a transcript = the teacher's note about a trap; shown in the analysis, hidden elsewhere
  const notes = (html, show) => html.replace(/⟦([^⟧]*)⟧/g, show ? '<em class="tnote">$1</em>' : '').replace(/[⟦⟧]/g, '');
  App.plainText = t => String(t || '').replace(/\s*⟦[^⟧]*⟧\s*/g, ' ').replace(/\s+/g, ' ').trim();
  App.renderPassage = (test, marks, opts) => {
    marks = marks || {}; opts = opts || {};
    const qs = App.questionsOf(test).filter(q => marks[q.n] && q.evidence);
    return (test.paragraphs || []).map((p, pi) => {
      if (p.heading) return '<h3 class="phead">' + esc(p.heading) + '</h3>';
      const text = p.text || '', ranges = [];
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
      return '<p class="para' + (p.speaker ? ' line' : '') + '" data-i="' + pi + '">' + head + '<span class="ptext">' + notes(html, opts.notes) + '</span></p>';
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
  App.choicesOf = (g, q) => CHOICES[g.type] ? CHOICES[g.type].map(k => ({ k, t: k })) : g.type === 'mcq' ? (q.options || []) :
    (g.type === 'match' || g.type === 'multi' || g.type === 'gap') ? (g.options || []) : [];

  // The layout of a notes / table / flow-chart group comes from the test file: only plain, safe tags are kept.
  const OK_TAGS = new Set(['DIV', 'P', 'SPAN', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'STRONG', 'B', 'EM', 'I', 'U', 'BR', 'H4', 'H5', 'H6', 'IMG', 'SUP', 'SUB', 'SMALL']);
  const OK_CLASS = /^(lt-[a-z]+|gapslot|sbs|summary-box|notes-block|notes-box|flow-chart)$/;
  App.safeSrc = src => /^(https:\/\/|tests\/img\/)[^"'<>\s]+$/.test(String(src || '')) ? src : '';
  App.cleanHTML = html => {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    const walk = node => Array.from(node.children).forEach(ch => {
      if (!OK_TAGS.has(ch.tagName)) { ch.replaceWith(document.createTextNode(ch.textContent)); return; }
      Array.from(ch.attributes).forEach(a => {
        const n = a.name, v = a.value;
        const keep = n === 'class' || n === 'alt' || (n === 'data-n' && /^\d+$/.test(v)) || ((n === 'colspan' || n === 'rowspan') && /^\d+$/.test(v)) || (n === 'src' && ch.tagName === 'IMG' && App.safeSrc(v));
        if (!keep) ch.removeAttribute(n);
      });
      if (ch.hasAttribute('class')) ch.setAttribute('class', ch.getAttribute('class').split(/\s+/).filter(c => OK_CLASS.test(c)).join(' '));
      if (ch.tagName === 'IMG') ch.setAttribute('loading', 'lazy');
      walk(ch);
    });
    walk(tpl.content);
    return tpl;
  };
  const letterKeys = g => g.options && g.options.length && g.options.every(o => /^([A-Z]|[ivx]{1,5})$/.test(o.k));
  // one gap: a text box, or a drop-down of letters when the group has a box of options
  const gapField = (g, q, v) => letterKeys(g)
    ? '<select class="gapsel" data-n="' + q.n + '" aria-label="Answer ' + q.n + '"><option value="">' + q.n + '</option>' +
      g.options.map(o => '<option value="' + esc(o.k) + '"' + (v === o.k ? ' selected' : '') + '>' + esc(o.k) + (o.t ? ' — ' + esc(o.t.slice(0, 40)) : '') + '</option>').join('') + '</select>'
    : '<input class="gap" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-n="' + q.n + '" value="' + esc(v) + '" placeholder="' + q.n + '" aria-label="Answer ' + q.n + '">';
  const optList = g => g.options && g.options.some(o => o.t && o.t !== 'Paragraph ' + o.k)
    ? '<ul class="optlist">' + g.options.map(o => '<li><b>' + esc(o.k) + '</b> ' + esc(o.t) + '</li>').join('') + '</ul>' : '';

  function questionItem(g, q, v) {
    let field;
    if (g.type === 'gap') {
      const parts = String(q.text).split('___');
      field = '<div class="qtext">' + (parts.length > 1 ? esc(parts[0]) + gapField(g, q, v) + esc(parts.slice(1).join('___')) : esc(q.text) + ' ' + gapField(g, q, v)) + '</div>';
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
  }

  App.renderGroups = (test, answers) => {
    answers = answers || {};
    return (test.groups || []).map(g => {
      const ns = g.questions.map(q => q.n), val = q => answers[q.n] == null ? '' : answers[q.n];
      const range = ns.length > 1 ? 'Questions ' + ns[0] + '–' + ns[ns.length - 1] : 'Question ' + ns[0];
      const img = App.safeSrc(g.image) ? '<img class="gimg" src="' + esc(g.image) + '" alt="The picture for ' + range.toLowerCase() + '" loading="lazy">' : '';
      let body = '';
      if (g.type === 'multi') {
        // "Choose TWO letters": one set of boxes for all its questions
        const chosen = new Set(ns.map(n => answers[n]).filter(Boolean));
        body = '<p class="qtext multi-stem"><b>' + ns.join(' & ') + '</b> ' + esc(g.questions[0].text) + '</p><div class="choices stack" data-multi="' + ns.join(',') + '" data-pick="' + (g.pick || ns.length) + '">' +
          g.options.map(o => '<label class="choice"><input type="checkbox" value="' + esc(o.k) + '"' + (chosen.has(o.k) ? ' checked' : '') + '><span><b>' + esc(o.k) + '</b> ' + esc(o.t) + '</span></label>').join('') + '</div>';
      } else if (g.type === 'gap' && g.html) {
        // notes, tables, flow-charts: the gaps sit inside the original layout
        const tpl = App.cleanHTML(g.html), used = new Set();
        tpl.content.querySelectorAll('.gapslot').forEach(sl => {
          const q = g.questions.find(x => String(x.n) === sl.getAttribute('data-n'));
          if (!q || used.has(q.n)) { sl.remove(); return; }
          used.add(q.n);
          const tmp = document.createElement('span');
          tmp.innerHTML = '<span class="slot" data-q="' + q.n + '">' + gapField(g, q, val(q)) + '</span>';
          sl.replaceWith(tmp.firstChild);
        });
        const div = document.createElement('div');
        div.appendChild(tpl.content);
        const rest = g.questions.filter(q => !used.has(q.n));
        body = (letterKeys(g) && !/lt-table|<table/.test(g.html) ? optList(g) : '') + '<div class="layout">' + div.innerHTML + '</div>' + (rest.length ? '<ol class="qs">' + rest.map(q => questionItem(g, q, val(q))).join('') + '</ol>' : '');
      } else {
        body = (g.type === 'match' || g.type === 'gap' ? optList(g) : '') + '<ol class="qs">' + g.questions.map(q => questionItem(g, q, val(q))).join('') + '</ol>';
      }
      return '<section class="group" data-type="' + esc(g.type) + '"><h3>' + range + (g.title ? ' · ' + esc(g.title) : '') + '</h3>' +
        '<p class="kind">' + esc(App.typeLabel(g)) + '</p><p class="instr">' + esc(g.instructions || '') + '</p>' + img + body + '</section>';
    }).join('');
  };
  App.readAnswers = root => {
    const out = {};
    App.$$('[data-n]', root).forEach(el => {
      const n = Number(el.dataset.n);
      if (el.type === 'radio') { if (el.checked) out[n] = el.value; }
      else if (el.tagName === 'INPUT' || el.tagName === 'SELECT') out[n] = el.value.trim();
    });
    // "Choose TWO": the ticked letters, one per question, in order
    App.$$('[data-multi]', root).forEach(box => {
      const ns = box.dataset.multi.split(',').map(Number);
      const ticked = App.$$('input:checked', box).map(x => x.value);
      ns.forEach((n, i) => { out[n] = ticked[i] || ''; });
    });
    return out;
  };
  // never more ticks than the question asks for
  document.addEventListener('change', e => {
    const box = e.target.closest && e.target.closest('[data-multi]');
    if (!box || !e.target.checked) return;
    const pick = Number(box.dataset.pick) || 2;
    if (App.$$('input:checked', box).length > pick) { e.target.checked = false; App.toast('Choose only ' + ({ 2: 'TWO', 3: 'THREE' }[pick] || pick) + ' letters'); }
  }, true);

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
  const CRIT = { task: 'Task achievement / response', coherence: 'Coherence & cohesion', lexical: 'Lexical resource', grammar: 'Grammatical range & accuracy' };
  // Speaking: always the four official criteria, in the official order, each with its band and the reason. Pronunciation can
  // only be marked from the recording; without it the card says why there is no band.
  const SPOKEN = { fluency: 'Fluency and Coherence', lexical: 'Lexical Resource', grammar: 'Grammatical Range and Accuracy', pronunciation: 'Pronunciation' };
  const DEAF = {
    old: 'Not marked: your AI checker is an older version and can\'t listen to recordings. Redeploy it (paste the new worker file in Cloudflare and press Deploy).',
    text: 'Not marked: the AI had only the text here, not your recording.'
  };
  App.spokenCrits = r => '<div class="crits">' + Object.keys(SPOKEN).map((k, i) => {
    const c = (r.criteria || {})[k];
    if (!c && k !== 'pronunciation') return '';
    return '<div class="crit' + (c ? '' : ' off') + '"><div class="crit-head"><span>' + (i + 1) + '. ' + SPOKEN[k] + '</span><b>' + App.bandText(c ? c.band : 0) + '</b></div><p>' + esc(c ? c.comment : DEAF[r.deaf] || DEAF.text) + '</p></div>';
  }).join('') + '</div>';
  App.feedbackHTML = r => {
    const crits = r.criteria && r.criteria.fluency ? App.spokenCrits(r) : '<div class="crits">' + Object.keys(r.criteria || {}).map(k => '<div class="crit"><div class="crit-head"><span>' + esc(CRIT[k] || k) + '</span><b>' + App.bandText(r.criteria[k].band) + '</b></div><p>' + esc(r.criteria[k].comment) + '</p></div>').join('') + '</div>';
    const li = a => a.map(t => '<li>' + esc(t) + '</li>').join('');
    return '<div class="fb">' +
      '<div class="fb-band"><span class="big">' + App.bandText(r.band) + '</span><span>estimated band' + (r.words ? '<br><small>' + r.words + ' words' + (r.minWords && r.words < r.minWords ? ' — under ' + r.minWords + '!' : '') + '</small>' : '') + '</span></div>' +
      crits +
      (r.strengths && r.strengths.length ? '<h3>What you did well</h3><ul class="good">' + li(r.strengths) + '</ul>' : '') +
      (r.mistakes && r.mistakes.length ? '<h3>Mistakes to fix</h3><ul class="fixes">' + r.mistakes.map(m => '<li><del>' + esc(m.wrong) + '</del><ins>' + esc(m.right) + '</ins><small>' + esc(m.why) + '</small></li>').join('') + '</ul>' : '') +
      (r.better && r.better.length ? '<h3>Better words</h3><ul class="better">' + r.better.map(b => '<li><span><s>' + esc(b.word) + '</s> → <b>' + esc(b.instead) + '</b> <small>' + esc(b.why) + '</small></span>' + App.saveBtn(b.instead) + '</li>').join('') + '</ul>' : '') +
      (r.tips && r.tips.length ? '<h3>Next time</h3><ol class="tips">' + li(r.tips) + '</ol>' : '') +
      (r.improved ? '<details class="improved"><summary>Your answer, one band higher</summary><div class="essay">' + esc(r.improved).replace(/\n/g, '<br>') + '</div></details>' : '') +
      '</div>';
  };

  // "+ Save" under the AI's better words and a test's useful phrases: into your word bank (Progress → Words)
  App.saveBtn = text => '<button type="button" class="link save-word" data-word="' + esc(text) + '" title="Save to my word bank"' +
    (App.myWords && App.myWords.inBank(text) ? ' disabled>Saved ✓' : '>+ Save') + '</button>';
  document.addEventListener('click', e => {
    const b = e.target.closest('.save-word');
    if (!b || b.disabled || !App.myWords) return;
    App.myWords.save(b.dataset.word, '');
    b.textContent = 'Saved ✓'; b.disabled = true;
    App.toast('Saved to your word bank');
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
  // "Submitted by mistake? Mark as not done" — the same on every analysis page and on Today
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-undo]');
    if (!b) return;
    const a = App.state.attempts[b.dataset.undo];
    if (!a || !a.finishedAt) return;
    if (!confirm(App.undoText(a))) return;
    const next = App.undoAttempt(a);
    App.toast(a.skill === 'speaking' ? 'Marked as not done' : 'Marked as not done — carry on where you stopped');
    App.go(next);
  });

  App.countdown = (seconds, onTick, onEnd) => {
    const end = Date.now() + seconds * 1000;
    const id = setInterval(() => { const left = (end - Date.now()) / 1000; onTick(Math.max(0, left)); if (left <= 0) { clearInterval(id); onEnd && onEnd(); } }, 250);
    onTick(seconds);
    App.onLeave(() => clearInterval(id));
    return () => clearInterval(id);
  };
})();
