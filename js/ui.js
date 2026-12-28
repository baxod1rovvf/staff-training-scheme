// Shared pieces: the pool that fills as you work, the passage with highlighted answers, question inputs, charts, AI feedback
// and voice-recording storage.
(function () {
  const App = window.App, esc = App.esc;

  // ---------- the pool (css .pool): water where the work is done, dry tiles where it is not ----------
  // n tiles. state(k) says how tile k looks: 'on' answered, 'ok' right, 'no' wrong, 'cur' the one you are on. labels: their
  // numbers (none = plain tiles). Rows are always full: 10 tiles on a phone and 20 on a computer when there are more than 14.
  App.tiles = (n, state, labels) => {
    const full = n > 20 ? Math.ceil(n / 20) * 20 : n > 14 ? Math.ceil(n / 10) * 10 : n;
    return '<span class="pool tiles' + (labels ? ' numbered' : '') + '" aria-hidden="true" style="--cols:' + Math.min(full, 20) + ';--cols-s:' + (n > 14 ? 10 : n) + '">' +
      Array.from({ length: full }, (_, k) => '<i class="' + (k < n ? state(k) || '' : 'gone') + '">' + (labels && k < n ? labels[k] : '') + '</i>').join('') + '</span>';
  };
  // the band scale: water up to the band, and (with scale) the numbers 1 to 9 and a line at your target
  App.level = (band, scale) => App.lanes([band], scale);
  // several bands = several lanes of one pool, with a rope between them
  App.lanes = (bands, scale) => {
    const at = v => (Math.max(0, Math.min(9, v || 0)) / 9 * 100).toFixed(1) + '%', target = scale && App.state.settings.targetBand;
    return '<span class="level' + (scale ? ' has-scale' : '') + '" aria-hidden="true"' + (target ? ' style="--target:' + at(target) + '"' : '') + '>' + (target ? '<span class="level-target">target ' + App.bandText(target) + '</span>' : '') + '<span class="pool">' + bands.map(b => '<i style="--to:' + at(b) + '"></i>').join('') + '</span>' +
      (scale ? '<span class="level-scale">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(v => '<i>' + v + '</i>').join('') + '</span>' : '') + '</span>';
  };
  // the bar on top of an exam: Exit, the title with its facts, the timer, a button. h1: the title is the page's heading
  App.examBar = (test, facts, end, h1) => '<header class="exam-bar"><a class="btn ghost small" href="#/today">Exit</a><div class="exam-title"><' + (h1 ? 'h1' : 'b') + '>' + esc(test.title) + '</' + (h1 ? 'h1' : 'b') + '><span class="small">' + facts + '</span></div><span class="timer" id="timer"></span>' + (end || '') + '</header>';
  // the band you got, as the big number of a result
  App.bandHead = (band, text, small) => '<div class="fb-band"><p class="fb-figure"><span class="big">' + App.bandText(band) + '</span> <span>' + text + (small ? '<small>' + small + '</small>' : '') + '</span></p>' + App.level(band, true) + '</div>';

  // one question of a table, on its own: its row and column ("row · column: cell") read "row, column: cell"
  App.qLabel = q => esc(String(q.text).replace(/: · /g, ': ').replace(/ · ([A-Z])(?=[a-z])/g, (all, c) => ', ' + c.toLowerCase()).replace(/ · /g, ', ').replace(/_{3,}/g, '_____'));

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
      g.options.map(o => '<option value="' + esc(o.k) + '"' + (v === o.k ? ' selected' : '') + '>' + esc(o.k) + (o.t ? ': ' + esc(o.t.slice(0, 40)) : '') + '</option>').join('') + '</select>'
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
        g.options.map(o => '<option value="' + esc(o.k) + '"' + (v === o.k ? ' selected' : '') + '>' + esc(o.k) + (o.t && o.t !== 'Paragraph ' + o.k ? ': ' + esc(o.t.slice(0, 60)) : '') + '</option>').join('') + '</select>';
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
    const h = test.skill === 'listening' ? 'h2' : 'h3';   // (in Reading they come after the passage's own heading)
    return (test.groups || []).map(g => {
      const ns = g.questions.map(q => q.n), val = q => answers[q.n] == null ? '' : answers[q.n];
      const range = ns.length > 1 ? 'Questions ' + ns[0] + (ns.length > 2 ? ' to ' : ' and ') + ns[ns.length - 1] : 'Question ' + ns[0];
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
      return '<section class="group" data-type="' + esc(g.type) + '"><' + h + ' class="group-head">' + range + (g.title ? ': ' + esc(g.title) : '') + '</' + h + '>' +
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
  // (drawn smaller for a phone, so the words stay readable; the colours are css .s1 to .s4: one blue in four strengths)
  const phone = () => window.innerWidth <= 640;
  // a label cut into lines that fit: about 7 px a letter
  const inLines = (t, px) => { const out = []; String(t).split(' ').forEach(w => { const last = out[out.length - 1]; if (last && (last + ' ' + w).length * 7 <= px) out[out.length - 1] = last + ' ' + w; else out.push(w); }); return out; };
  App.chartSVG = c => {
    if (!c || !c.categories) return '';
    const W = phone() ? 400 : 640, L = 40, R = 8, T = 38, iw = W - L - R, n = c.categories.length, slot = iw / n;
    const cats = c.categories.map(x => inLines(x, slot - 6)), low = Math.max(...cats.map(x => x.length)) * 16;
    const names = []; let lx = 0, row = 0;
    c.series.forEach(s => { const w = 32 + s.name.length * 7.6; if (lx && lx + w > iw) { lx = 0; row++; } names.push([L + lx, row * 22]); lx += w; });
    const ih = 230, B = 12 + low + 26 + (row + 1) * 22, H = T + ih + B;
    const all = c.series.flatMap(s => s.values), max = Math.max(10, Math.ceil(Math.max(...all) / 10) * 10);
    const y = v => T + ih - v / max * ih;
    let g = '';
    for (let v = 0; v <= max; v += max / 5) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="ax">' + Math.round(v) + '</text>';
    if (c.type === 'line') {
      c.series.forEach((s, si) => {
        const pts = s.values.map((v, i) => [L + slot * (i + 0.5), y(v)]);
        g += '<polyline class="s' + (si % 4 + 1) + '" points="' + pts.map(p => p.join(',')).join(' ') + '"/>';
        g += pts.map(p => '<circle class="s' + (si % 4 + 1) + '" cx="' + p[0] + '" cy="' + p[1] + '" r="4"/>').join('');
      });
    } else {
      const bw = Math.min(28, (slot - 16) / c.series.length);
      c.series.forEach((s, si) => s.values.forEach((v, i) => {
        const x = L + slot * i + (slot - bw * c.series.length) / 2 + si * bw;
        g += '<rect x="' + x + '" y="' + y(v) + '" width="' + (bw - 2) + '" height="' + (T + ih - y(v)) + '" class="s' + (si % 4 + 1) + '" rx="2"><title>' + esc(s.name + ': ' + v + (c.unit || '')) + '</title></rect>';
        g += '<text x="' + (x + bw / 2 - 1) + '" y="' + (y(v) - 4) + '" text-anchor="middle" class="val">' + v + '</text>';
      }));
    }
    cats.forEach((ls, i) => { const x = L + slot * (i + 0.5); g += '<text y="' + (T + ih + 4) + '" text-anchor="middle" class="ax">' + ls.map(t => '<tspan x="' + x + '" dy="16">' + esc(t) + '</tspan>').join('') + '</text>'; });
    const top = T + ih + 12 + low + 26;
    const legend = c.series.map((s, si) => '<rect x="' + names[si][0] + '" y="' + (top + names[si][1] - 11) + '" width="14" height="14" rx="3" class="s' + (si % 4 + 1) + '"/><text x="' + (names[si][0] + 21) + '" y="' + (top + names[si][1]) + '" class="ax">' + esc(s.name) + '</text>').join('');
    const title = inLines(c.title || '', iw * 0.88);
    return '<figure class="chart ' + (c.type === 'line' ? 'is-line' : 'is-bar') + '"><svg viewBox="0 ' + -18 * (title.length - 1) + ' ' + W + ' ' + (H + 18 * (title.length - 1)) + '" role="img" aria-label="' + esc(c.title || 'Chart') + '"><text y="' + (-18 * title.length + 18) + '" class="ctitle">' + title.map(t => '<tspan x="0" dy="18">' + esc(t) + '</tspan>').join('') + '</text>' + g + legend + '</svg></figure>';
  };
  // the chart's numbers as text, for the AI and for screen readers
  App.chartText = c => !c || !c.categories ? '' : (c.title ? c.title + '\n' : '') + c.series.map(s => s.name + ': ' + c.categories.map((cat, i) => cat + ' ' + s.values[i] + (c.unit || '')).join(', ')).join('\n');

  // band trend: points [{ label, band }]
  App.trendSVG = (points, target) => {
    if (!points.length) return '<p class="muted small">No results yet.</p>';
    const W = phone() ? 340 : 540, H = 190, L = 22, R = 10, T = 12, B = 12, iw = W - L - R, ih = H - T - B, lo = 3, hi = 9;
    const y = v => T + ih - (v - lo) / (hi - lo) * ih, x = i => points.length === 1 ? L + iw / 2 : L + i / (points.length - 1) * iw;
    let g = '';
    for (let v = lo; v <= hi; v++) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/><text x="' + (L - 10) + '" y="' + (y(v) + 4.5) + '" text-anchor="end" class="ax">' + v + '</text>';
    if (target) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(target) + '" y2="' + y(target) + '" class="target"/><text x="' + (L + 2) + '" y="' + (y(target) - 6) + '" class="ax">target ' + target + '</text>';
    g += '<polyline points="' + points.map((p, i) => x(i) + ',' + y(Math.max(lo, p.band))).join(' ') + '"/>';
    g += points.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(Math.max(lo, p.band)) + '" r="4"><title>' + esc(p.label + ': band ' + p.band) + '</title></circle>').join('');
    return '<svg class="trend" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Band over time">' + g + '</svg>';
  };

  // ---------- AI feedback (writing and speaking) ----------
  const CRIT = { task: 'Task Response', coherence: 'Coherence and Cohesion', lexical: 'Lexical Resource', grammar: 'Grammatical Range and Accuracy' };
  // Speaking: always the four official criteria, in the official order, each with its band and the reason. Pronunciation can
  // only be marked from the recording; without it the card says why there is no band.
  const SPOKEN = { fluency: 'Fluency and Coherence', lexical: 'Lexical Resource', grammar: 'Grammatical Range and Accuracy', pronunciation: 'Pronunciation' };
  const DEAF = {
    old: 'Not marked: your AI checker is an older version and can’t listen to recordings. Redeploy it (paste the new worker file in Cloudflare and press Deploy).',
    text: 'Not marked: the AI had only the text here, not your recording.'
  };
  // What the AI counted for two of the marks (a worker from 26 December 2026 or later): your less common words, and your kinds
  // of grammar beside your own words. (bare: in one line, under a single answer)
  const start = text => { const w = text.split(' '); return w.length > 12 ? w.slice(0, 12).join(' ') + '…' : text; };
  const COUNTED = {
    lexical: (used, c, bare) => !used.length ? (bare ? '' : '<p>No less common words were counted.</p>')
      : bare ? '<p><b>Good words:</b> ' + esc(used.map(w => w.text).join(', ')) + '</p>'
      : '<div class="counted"><p><b>Good words counted: ' + used.length + '</b></p><ul class="counted-words">' + used.map(w => '<li>' + esc(w.text) + '</li>').join('') + '</ul></div>',
    grammar: (used, c, bare) => {
      // [10, 13, 1, 0]: 10 of 13 sentences are right, 1 has a major mistake and 0 a moderate one (older marks: only small and
      // big ones, and before that only the first two numbers)
      const [right, all, big, mid] = c.clean || [], have = (n, what) => n > 0 ? n + (n === 1 ? ' has ' : ' have ') + what : '', now = mid != null;
      const rest = [have(all - right - big - (mid || 0), now ? 'only a minor one' : 'only a small slip'), have(mid, 'a moderate one'), have(big, now ? 'a major one' : 'a big mistake')].filter(Boolean);
      const clean = all ? right + ' of ' + all + ' sentences have no grammar mistake' + (rest.length > 1 ? ', ' + rest.slice(0, -1).join(', ') : '') + (rest.length ? ' and ' + rest[rest.length - 1] : '') + '.' : '';
      return bare ? (used.length ? '<p><b>Good grammar:</b> ' + esc(used.map(g => g.name).join(', ')) + '</p>' : '')
        : '<div class="counted"><p><b>Kinds of grammar counted: ' + used.length + '</b></p>' + (used.length ? '<ul class="counted-grammar">' + used.map(g => '<li><b>' + esc(g.name) + '</b> <span>“' + esc(start(g.text)) + '”</span></li>').join('') + '</ul>' : '') + (clean ? '<p>' + clean + '</p>' : '') + '</div>';
    }
  };
  const counted = (k, c, bare) => c && COUNTED[k] && Array.isArray(c.used) ? COUNTED[k](c.used, c, bare) : '';
  // Which mistakes lowered this criterion: every one counts in one criterion only (a worker from 26 December 2026d or later;
  // older marks don't say it)
  const sorted = r => (r.mistakes || []).every(m => m.criterion) && (!!r.problems || (r.mistakes || []).length > 0);
  const countedHere = (r, k) => {
    if (!sorted(r) || k === 'pronunciation' || (r.checked && !r.whole)) return '';      // (an average of some answers has only its worst mistakes)
    const all = (r.problems || []).concat(r.mistakes || []).filter(m => m.criterion === k), kinds = {};
    if (!all.length) return '<p>No mistakes were counted here.</p>';
    all.forEach(m => { kinds[m.type] = (kinds[m.type] || 0) + (m.times || 1); });
    const n = Object.values(kinds).reduce((s, x) => s + x, 0), worst = all.slice().sort((x, y) => y.level - x.level)[0], quote = worst.wrong || worst.where;
    return '<p><b>Mistakes counted here: ' + n + '.</b> ' + Object.keys(kinds).sort((x, y) => kinds[y] - kinds[x]).map(t => esc(t) + (kinds[t] > 1 ? ' (' + kinds[t] + ')' : '')).join(', ') + '.' + (all.length > 1 && worst.level > 1 ? ' The most serious: ' + (quote ? '“' + esc(start(quote)) + '”' : esc(worst.type.toLowerCase())) + '.' : '') + '</p>';
  };
  App.spokenCrits = (r, bare) => '<div class="crits">' + Object.keys(SPOKEN).map((k, i) => {
    const c = (r.criteria || {})[k];
    if (!c && k !== 'pronunciation') return '';
    return '<div class="crit' + (c ? '' : ' off') + '"><div class="crit-head"><span>' + (i + 1) + '. ' + SPOKEN[k] + '</span><b>' + App.bandText(c ? c.band : 0) + '</b></div>' + (c ? App.level(c.band) : '') + '<p>' + esc(c ? c.comment : DEAF[r.deaf] || DEAF.text) + '</p>' + counted(k, c, bare) + (bare || !c ? '' : countedHere(r, k)) + '</div>';
  }).join('') + '</div>';
  // (note: a line about the marks themselves, such as "mark it again": it stands right under the band)
  App.feedbackHTML = (r, note) => {
    // why this band: one comment, or what is good, what is weak and what the next band needs
    const why = c => { const parts = [['Good', c.good], ['Weak', c.weak], ['For the next band', c.next]].filter(p => p[1]); return parts.length ? parts.map(p => '<p><b>' + p[0] + ':</b> ' + esc(p[1]) + '</p>').join('') : '<p>' + esc(c.comment) + '</p>'; };
    // (a Task 1 report that was checked step by step: the steps say what is good and what is weak; js/task1.js)
    const steps = r.checks && App.task1, reason = k => steps ? App.task1.stepsHTML(r, k) + (r.criteria[k].next ? '<p><b>For the next band:</b> ' + esc(r.criteria[k].next) + '</p>' : '') : why(r.criteria[k]);
    const crits = r.criteria && r.criteria.fluency ? App.spokenCrits(r) : '<div class="crits">' + Object.keys(r.criteria || {}).map((k, i) => '<div class="crit"><div class="crit-head"><span>' + (steps ? (i + 1) + '. ' : '') + esc(critName(k, r)) + '</span><b>' + App.bandText(r.criteria[k].band) + '</b></div>' + App.level(r.criteria[k].band) + reason(k) + counted(k, r.criteria[k]) + (!steps ? countedHere(r, k) : (r.mistakes || []).some(m => m.criterion === k) ? countedHere({ mistakes: r.mistakes }, k) : '') + '</div>').join('') + '</div>';
    const li = a => a.map(t => '<li>' + esc(t) + '</li>').join('');
    return '<section class="fb">' +
      App.bandHead(r.band, 'estimated band', r.words ? r.words + ' words' + (r.minWords && r.words < r.minWords ? ', under ' + r.minWords + '!' : '') : '') + (note || '') + (r.summary ? '<p>' + esc(r.summary) + '</p>' : '') +
      crits +
      (r.strengths && r.strengths.length ? '<h2>What you did well</h2><ul class="good">' + li(r.strengths) + '</ul>' : '') +
      (steps ? App.betterHTML(r) + '</section>' : App.fixesHTML(r.mistakes, false, r) + App.betterHTML(r) +
      (r.tips && r.tips.length ? '<h2>Next time</h2><ol class="tips">' + li(r.tips) + '</ol>' : '') +
      (r.improved ? '<details class="improved"><summary>Your answer, one band higher</summary><div class="essay">' + esc(r.improved).replace(/\n/g, '<br>') + '</div></details>' : '') +
      '</section>');
  };
  // the mistakes (what you wrote, what is right, why) and the better words, in every kind of feedback
  // (bare: a short list under one answer; r: the whole result, whose problems with the task and the organisation belong here
  // too). They stand in groups, the most serious first, and each one says what it is and in which criterion it counts. Older
  // marks know only big mistakes and small slips, and the oldest ones not even those
  const critName = (k, r) => k === 'task' && r && r.minWords === 150 ? 'Task Achievement' : CRIT[k] || SPOKEN[k] || k;
  const LEVELS = [['critical', 'The meaning is lost, or the task is not done.'], ['major', 'The meaning is hard to follow, or a part of the task is missing.'], ['moderate', 'We understand you, but it is less clear, exact or natural.'],
    ['minor', 'Everybody understands you here.'], ['tiny', 'Too small to change a mark.']];
  App.fixesHTML = (list, bare, r) => {
    const all = ((r && r.problems) || []).concat(list || []);
    if (!all.length) return '';
    const swap = m => '<span class="swap"><del>' + esc(m.wrong) + '</del> <ins>' + esc(m.right) + '</ins></span>';
    if (all.every(m => m.criterion)) {
      if (bare) return '<ul class="fixes">' + all.map(m => '<li>' + swap(m) + '<small><b>' + esc(m.type) + (m.level > 2 ? ', a major mistake' : '') + '.</b> ' + esc(m.why) + '</small></li>').join('') + '</ul>';
      const row = m => '<li><small><b>' + esc(m.type) + '</b> in ' + esc(critName(m.criterion, r)) + (m.times > 1 ? ', ' + m.times + ' times' : '') + '</small>' +
        (m.fix != null ? (m.where ? '<span>“' + esc(m.where) + '”</span>' : '') + '<span>' + esc(m.why) + '</span>' + (m.fix ? '<ins>' + esc(m.fix) + '</ins>' : '')
          : swap(m) + '<small>' + esc(m.why) + '</small>') + '</li>';
      return '<h2>Mistakes to fix</h2>' + LEVELS.map(([name, what], i) => { const ms = all.filter(m => m.level === 4 - i); return ms.length ? '<div class="fix-group"><h3>' + ms.length + ' ' + name + ' mistake' + (ms.length === 1 ? '' : 's') + '</h3><p>' + what + '</p><ul class="fixes">' + ms.map(row).join('') + '</ul></div>' : ''; }).join('');
    }
    const ul = ms => '<ul class="fixes">' + ms.map(m => '<li>' + swap(m) + '<small>' + (bare && m.size === 'big' ? '<b>Big mistake.</b> ' : '') + esc(m.why) + '</small></li>').join('') + '</ul>';
    const group = (size, name, one, many) => { const ms = list.filter(m => m.size === size), n = ms.length; return n ? '<div class="fix-group"><h3>' + n + ' ' + name + (n === 1 ? '</h3><p>' + one : 's</h3><p>' + many) + '</p>' + ul(ms) + '</div>' : ''; };
    return bare ? ul(list) : '<h2>Mistakes to fix</h2>' + (list.every(m => m.size)
      ? group('big', 'big mistake', 'It makes the meaning hard to follow, so it costs the most.', 'They make the meaning hard to follow, so they cost the most.') +
        group('small', 'small slip', 'Everybody understands you here, so it costs little.', 'Everybody understands you here, so they cost little.') : ul(list));
  };
  // (r: the whole result. A better word is for a simple one: what would replace a word counted as good is left out)
  const flat = t => ' ' + App.norm(t).replace(/-/g, ' ') + ' ';
  App.betterHTML = (r, bare) => {
    const good = (((r.criteria || {}).lexical || {}).used || []).map(w => flat(w.text));
    const list = (r.better || []).filter(b => { const word = flat(b.word), to = flat(b.instead); return !good.some(g => g.includes(word) || (word.includes(g) && !to.includes(g))); }).slice(0, bare ? 4 : undefined);
    return list.length ? (bare ? '' : '<h2>Better words</h2>') + '<ul class="better">' + list.map(b => '<li><span><s>' + esc(b.word) + '</s> <b>' + esc(b.instead) + '</b>' + (bare ? '' : ' <small>' + esc(b.why) + '</small>') + '</span>' + App.saveBtn(b.instead) + '</li>').join('') + '</ul>' : '';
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
  App.stepper = (steps, cur) => '<ol class="stepper">' + steps.map((s, i) => '<li class="' + (i < cur ? 'done' : i === cur ? 'cur' : '') + '"><span>' + (i < cur ? App.tick : i + 1) + '</span>' + esc(s) + '</li>').join('') + '</ol>';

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
    App.toast(a.skill === 'speaking' ? 'Marked as not done' : 'Marked as not done. Carry on where you stopped');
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
