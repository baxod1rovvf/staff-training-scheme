// The analysis after a Reading or Listening test, in four steps:
// 1. your mistakes, with the sentence that holds each answer highlighted in the passage
// 2. keywords: in Reading, the test screen again with a note to fill in under each wrong question; in Listening, a table
// 3. the synonym table  4. a short synonym quiz (the words go to your word bank)
(function () {
  const App = window.App, esc = App.esc;
  const STEPS = ['Mistakes', 'Keyword table', 'Synonym table', 'Synonym quiz'];
  const REASONS = {
    reading: ['Missed the paraphrase', 'Not Given trap', 'Didn\'t know a word', 'Misread the question', 'Spelling / word limit', 'Ran out of time', 'Guessed'],
    listening: ['Didn\'t hear it', 'Missed the paraphrase', 'Fell for a distractor', 'Spelling / word limit', 'Lost my place', 'Didn\'t know a word', 'Guessed']
  };
  App.REASONS = REASONS;

  // ---------- answer sentences and synonyms found by the AI (for tests that came without them) ----------
  const keyOf = test => test.id + (test.chosenParts ? ':' + test.chosenParts.join('-') : '');
  const optText = (opts, k) => { const o = (opts || []).find(x => x.k === k); return o && o.t ? k + ' (' + o.t + ')' : k; };
  App.answerText = q => {
    const g = q.group, first = String(q.answer).split('|')[0];
    if (g.type === 'mcq') return optText(q.options, first);
    if (g.type === 'multi') return String(q.answer).split('|').map(k => optText(g.options, k)).join(' / ') + ' (any of these)';
    if (g.type === 'match' || (g.type === 'gap' && g.options)) return optText(g.options, first);
    return String(q.answer).split('|').join(' / ');
  };
  App.withAnalysis = test => {
    // only short pairs (up to 3 words a side) are shown and learned
    const an = App.state.analysis && App.state.analysis[keyOf(test)], own = (test.synonyms || []).filter(App.shortPair);
    if (!an) return Object.assign({}, test, { synonyms: own });
    const ev = an.evidence || {};
    const groups = (test.groups || []).map(g => Object.assign({}, g, { questions: g.questions.map(q => q.evidence || !ev[q.n] ? q : Object.assign({}, q, { evidence: ev[q.n], aiEvidence: true })) }));
    // a test's own table was checked by hand, so the AI's pairs are used only for tests that came without one
    const extra = own.length ? [] : (an.synonyms || []).filter(App.shortPair);
    return Object.assign({}, test, { groups, synonyms: own.concat(extra) });
  };
  App.needsAnalysis = test => !(App.state.analysis || {})[keyOf(test)] && (App.questionsOf(test).some(q => !q.evidence) || !(test.synonyms || []).some(App.shortPair));
  const inflight = {};
  App.analyseTest = test => {
    const key = keyOf(test);
    return inflight[key] || (inflight[key] = App.ai.call({
      job: 'analyse',
      paragraphs: (test.paragraphs || []).filter(p => p.text).map(p => App.plainText(p.text)).slice(0, 40),
      questions: App.questionsOf(test).slice(0, 60).map(q => ({ n: q.n, text: App.plainText(q.text), answer: App.answerText(q) }))
    }, 120).then(r => {
      App.state.analysis = App.state.analysis || {};
      App.state.analysis[key] = { evidence: r.result.evidence || {}, synonyms: r.result.synonyms || [], at: Date.now() };
      App.save();
    }).finally(() => { delete inflight[key]; }));
  };

  App.reviewRL = function (el, rawTest, a) {
    a.review = a.review || { step: 0 };
    const r = a.review;
    r.keywords = r.keywords || {}; r.reasons = r.reasons || {};
    let test = App.withAnalysis(rawTest), qs = App.questionsOf(test);
    const wrongNs = qs.filter(q => a.results[q.n] && !a.results[q.n].ok).map(q => q.n);
    const isL = test.skill === 'listening';
    let aiState = '';
    if (App.needsAnalysis(rawTest) && App.ai.url()) {
      aiState = 'busy';
      const here = location.hash;
      App.analyseTest(rawTest).then(() => { aiState = ''; }, e => { aiState = 'error: ' + e.message; })
        .then(() => { if (location.hash === here) { test = App.withAnalysis(rawTest); qs = App.questionsOf(test); const back = keepPlace(); render(); back(); } });
    }

    let entering = false;
    const go = step => { r.step = step; App.save(true); entering = true; render(); entering = false; };
    // when the AI's answer sentences arrive, the step is drawn again: keep your place and the box you were typing in
    const keepPlace = () => {
      const act = document.activeElement, sel = act && act.dataset && act.dataset.k ? 'textarea[data-k="' + act.dataset.k + '"][data-n="' + act.dataset.n + '"]' : '';
      const caret = sel ? [act.selectionStart, act.selectionEnd] : null, y = window.scrollY;
      const panes = ['#kpass', '#kqs'].map(s => { const p = App.$(s, el); return p ? p.scrollTop : 0; });
      return () => {
        ['#kpass', '#kqs'].forEach((s, i) => { const p = App.$(s, el); if (p) p.scrollTop = panes[i]; });
        window.scrollTo(0, y);
        const t = sel && App.$(sel, el);
        if (t) { t.focus({ preventScroll: true }); try { t.setSelectionRange(caret[0], caret[1]); } catch (e) { /* not a text box */ } }
      };
    };
    const render = () => {
      const step = r.step || 0;
      el.innerHTML = '<div class="page wide review">' +
        '<header class="page-head"><div><p class="eyebrow">' + App.skillName[test.skill] + ' · analysis</p><h1>' + esc(test.title) + '</h1><p class="undo-line">' + App.undoButton(a) + '</p></div>' +
        '<div class="scorebox"><span class="big">' + a.score + '<small>/' + a.total + '</small></span><span>band ' + App.bandText(a.band) + '<br><small>' + App.fmtTime(a.elapsed || 0) + (a.overTime ? ' · over time' : '') + (isL && a.plays > 1 ? ' · heard ' + a.plays + '×' : '') + '</small></span></div></header>' +
        App.stepper(STEPS, r.done ? 4 : step) + '<div id="stepBody"></div></div>';
      App.$$('.stepper li', el).forEach((li, i) => { if (r.done || i <= (r.maxStep || 0)) { li.classList.add('clickable'); li.onclick = () => go(i); } });
      r.maxStep = Math.max(r.maxStep || 0, step);
      const body = App.$('#stepBody', el);
      [mistakes, keywordTable, synonymTable, quiz][step](body);
    };

    // ---------- 1. mistakes ----------
    function mistakes(body) {
      let showAll = !wrongNs.length;
      const marks = {};
      qs.forEach(q => { marks[q.n] = a.results[q.n] && a.results[q.n].ok ? 'right' : 'wrong'; });
      const draw = () => {
        const list = qs.filter(q => a.results[q.n] && (showAll || !a.results[q.n].ok));
        body.innerHTML =
          (wrongNs.length ? '<p class="lead">You missed <b>' + wrongNs.length + '</b> question' + (wrongNs.length === 1 ? '' : 's') + '. Tap a question to see the sentence where its answer is.</p>' : '<p class="lead">All correct — excellent! Look at where each answer was anyway; it trains your eye for paraphrases.</p>') +
          (aiState === 'busy' && qs.some(q => !q.evidence) ? '<p class="card loading small"><span class="spinner"></span> The AI is finding the sentence for each answer… (usually under a minute)</p>' : '') +
          '<div class="split review-split"><article class="passage" id="rpass">' + (isL ? '<div class="card player" id="rplayer"></div><h2>Transcript</h2>' : '<h2>' + esc(test.title) + '</h2>') + App.renderPassage(test, marks, { notes: true }) + '</article>' +
          '<aside class="questions"><div class="row between"><h2>' + (showAll ? 'All questions' : 'Your mistakes') + '</h2>' + (wrongNs.length ? '<button class="link" id="toggle">' + (showAll ? 'Mistakes only' : 'Show all ' + qs.length) + '</button>' : '') + '</div>' +
          '<ol class="results">' + list.map(q => {
            const res = a.results[q.n], ch = App.choicesOf(q.group, q);
            const label = v => { const o = ch.find(x => x.k === v); return o && o.t && o.t !== v && !/^(tfng|ynng)$/.test(q.group.type) ? v + ' — ' + o.t : v; };
            const right = res.answer || String(q.answer).split('|')[0];
            return '<li class="res ' + (res.ok ? 'ok' : 'bad') + '" data-n="' + q.n + '"><button class="res-head" data-show="' + q.n + '"><span class="qn">' + q.n + '</span><span class="res-q">' + esc(q.text.replace('___', '_____')) + '</span><span class="res-mark">' + (res.ok ? '✓' : '✗') + '</span></button>' +
              '<div class="res-body"><p class="small muted">' + esc(res.type) + '</p>' +
              '<p>Your answer: ' + (res.given ? (res.ok ? '<b>' + esc(label(res.given)) + '</b>' : '<s>' + esc(label(res.given)) + '</s>') : '<i class="muted">empty</i>') + (res.ok ? '' : ' · Correct: <b>' + esc(label(right)) + '</b>') + '</p>' +
              (q.evidence ? (q.aiEvidence ? '<p class="small muted">Sentence found by the AI.</p>' : '') : '<p class="small muted">' + (aiState === 'busy' ? 'Looking for the sentence…' : 'No sentence marked for this question.') + '</p>') +
              (q.note && App.norm(q.note) !== App.norm(right) ? '<p class="tnote-box"><b>Teacher\'s note:</b> ' + esc(q.note) + '</p>' : '') +
              (isL && q.time != null ? '<button class="btn ghost small" data-listen="' + q.n + '">▶ Listen to this bit</button>' : '') +
              (!res.ok ? '<div class="reasons"><span class="small">Why did you miss it?</span>' + REASONS[test.skill].map(x => '<button class="chipbtn' + (r.reasons[q.n] === x ? ' on' : '') + '" data-reason="' + esc(x) + '" data-q="' + q.n + '">' + esc(x) + '</button>').join('') + '</div>' : '') +
              (!res.ok && q.group.type === 'gap' ? '<label class="drill">Type the correct answer once: <input data-drill="' + q.n + '" autocomplete="off" spellcheck="false"></label>' : '') +
              '</div></li>';
          }).join('') + '</ol><button class="btn wide" id="next">Next: keyword table →</button></aside></div>';
        const pass = App.$('#rpass', body);
        // the words you highlighted in the test; click more (the answer sentences keep opening their question)
        if (!isL) App.hl.attach(pass, { units: '.phead, .ptext', ignore: 'mark.ev', get: c => c ? (a.hl = a.hl || {}) : a.hl, save: () => App.save() });
        App.$$('[data-show]', body).forEach(b => b.onclick = () => {
          const li = b.closest('.res');
          li.classList.add('open');
          if (!App.flashEvidence(pass, b.dataset.show)) App.toast('No highlighted sentence for this question');
        });
        App.$$('mark.ev', body).forEach(m => m.onclick = () => {
          const n = m.dataset.q.split(' ')[0], li = App.$('.res[data-n="' + n + '"]', body);
          if (li) { li.classList.add('open'); li.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        });
        App.$$('[data-reason]', body).forEach(b => b.onclick = () => {
          const n = b.dataset.q;
          r.reasons[n] = r.reasons[n] === b.dataset.reason ? '' : b.dataset.reason;
          App.$$('[data-q="' + n + '"][data-reason]', body).forEach(x => x.classList.toggle('on', x.dataset.reason === r.reasons[n]));
          App.save();
        });
        App.$$('[data-drill]', body).forEach(inp => inp.oninput = () => {
          const q = qs.find(x => x.n === Number(inp.dataset.drill));
          inp.classList.toggle('good', App.isCorrect(q, inp.value));
        });
        const t = App.$('#toggle', body);
        if (t) t.onclick = () => { showAll = !showAll; draw(); };
        App.$('#next', body).onclick = () => go(1);
        const pl = isL ? App.player(App.$('#rplayer', body), test, () => {}, { review: true }) : null;
        App.$$('[data-listen]', body).forEach(b => b.onclick = () => {
          const q = qs.find(x => x.n === Number(b.dataset.listen));
          if (pl && pl.seek) { pl.seek(Math.max(0, q.time - 8)); App.$('#rplayer', body).scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        });
        // open the first mistake
        const first = App.$('.res.bad', body);
        if (first) first.classList.add('open');
      };
      draw();
    }

    // ---------- 2. keyword table ----------
    // (listening: a table of the questions you missed, topped up to 4 with ones that have synonyms when only 1–2 were wrong)
    function rowsForTable() {
      const withSyn = new Set((test.synonyms || []).map(s => s.n));
      let ns = wrongNs.slice();
      if (ns.length < 3) qs.forEach(q => { if (ns.length < 4 && !ns.includes(q.n) && withSyn.has(q.n)) ns.push(q.n); });
      return ns.sort((x, y) => x - y).map(n => qs.find(q => q.n === n));
    }
    // what a question was asked with: its own A/B/C, or the box of choices its group shares (shown once, above the group)
    const sharedBox = g => g.type !== 'mcq' && (g.options || []).some(o => o.t && o.t !== o.k);
    function askedWith(q) {
      const res = a.results[q.n] || {}, right = String(q.answer).split('|'), given = res.given || '';
      if (q.group.type === 'mcq' && (q.options || []).length) {
        return '<ul class="kw-opts">' + q.options.map(o => {
          const ok = right.includes(o.k), mine = !ok && given === o.k;
          return '<li class="' + (ok ? 'right' : mine ? 'picked' : '') + '"><b>' + esc(o.k) + '</b><span>' + esc(o.t) + (ok ? ' ✓' : mine ? ' <small>(your answer)</small>' : '') + '</span></li>';
        }).join('') + '</ul>';
      }
      const ch = App.choicesOf(q.group, q), label = v => { const o = ch.find(x => x.k === v); return o && o.t && o.t !== v && !/^(tfng|ynng)$/.test(q.group.type) ? v + ' — ' + o.t : v; };
      return '<p class="kw-ans small">Answer: <b>' + esc(App.answerText(q)) + '</b>' + (given && !res.ok ? ' · you put <s>' + esc(label(given)) + '</s>' : '') + '</p>';
    }
    function groupRow(g) {
      return '<tr class="kw-group"><td></td><td colspan="3"><div class="kw-box">' + (g.instructions ? '<p class="small muted">' + esc(g.instructions) + '</p>' : '') +
        '<ul class="kw-opts box">' + g.options.map(o => '<li><b>' + esc(o.k) + '</b><span>' + esc(o.t) + '</span></li>').join('') + '</ul></div></td></tr>';
    }
    function keywordTable(body) {
      return isL ? keywordTableL(body) : keywordScreen(body);
    }

    // Reading: the same screen as the test — the passage on the left, the questions as you answered them on the
    // right — with a note under each question you got wrong. Every note has to be filled in before you go on.
    function noteUnits() {
      // a "Choose TWO" group gets one note for all its wrong answers
      const out = [];
      wrongNs.forEach(n => {
        const q = qs.find(x => x.n === n);
        if (!q) return;
        const same = q.group.type === 'multi' && out.find(u => u.q.group === q.group);
        if (same) same.ns.push(n); else out.push({ key: n, ns: [n], q });
      });
      return out;
    }
    const filled = u => { const k = r.keywords[u.key] || {}; return !!(String(k.q || '').trim() && String(k.p || '').trim()); };
    function noteHTML(u) {
      const q = u.q, k = r.keywords[u.key] || {}, ch = App.choicesOf(q.group, q);
      const label = v => { const o = ch.find(x => x.k === v); return o && o.t && o.t !== v && !/^(tfng|ynng)$/.test(q.group.type) ? v + ' — ' + o.t : v; };
      const given = u.ns.map(n => (a.results[n] || {}).given).filter(Boolean);
      const right = q.group.type === 'multi' ? App.answerText(q) : label((a.results[q.n] || {}).answer || String(q.answer).split('|')[0]);
      const who = u.ns.length > 1 ? 'Questions ' + u.ns.join(' & ') : 'Question ' + u.key;
      return '<div class="kq-note' + (filled(u) ? ' done' : '') + '" data-unit="' + u.key + '">' +
        '<div class="kq-head"><b>Note · ' + who + '</b><span class="kq-tick" aria-hidden="true">✓</span>' +
        '<span class="kq-ans">' + (given.length ? 'You put <s>' + esc(given.map(label).join(', ')) + '</s>' : 'You left it empty') + ' · Correct: <b>' + esc(right) + '</b></span>' +
        (q.evidence ? '<button type="button" class="link small" data-peek="' + q.n + '">Show the sentence</button>' : '') + '</div>' +
        '<div class="kq-fields"><label>Key words in the question<textarea rows="2" data-k="q" data-n="' + u.key + '" placeholder="e.g. businesses, employ">' + esc(k.q || '') + '</textarea></label>' +
        '<label>Words in the passage<textarea rows="2" data-k="p" data-n="' + u.key + '" placeholder="e.g. companies, paying">' + esc(k.p || '') + '</textarea></label></div></div>';
    }
    function keywordScreen(body) {
      const units = noteUnits(), marks = {};
      // the sentences stay hidden (the passage looks as it did in the test) until you ask to see one
      units.forEach(u => u.ns.forEach(n => { marks[n] = 'plain'; }));
      const bar = left => '<span class="kwx-count" aria-live="polite">' + (units.length ? (left ? '<b>' + left + '</b> of ' + units.length + ' notes left' : 'All ' + units.length + ' notes done ✓') : 'No mistakes — nothing to note') + '</span>';
      body.innerHTML = '<div class="kwx" id="kwx">' +
        '<div class="kwx-bar"><p class="kwx-lead">' + (units.length
          ? 'Under each question you got wrong, write its <b>key words</b> and the words in the passage that say the same thing.'
          : 'You got every question right. Look over the passage and the questions, then go on.') + '</p>' +
          '<div class="kwx-act">' + bar(units.filter(u => !filled(u)).length) + '<button class="btn ghost small" data-back>← Mistakes</button><button class="btn small" data-next>Next: synonym table →</button></div></div>' +
        '<div class="tabs mobile-only" role="tablist"><button data-pane="passage">Passage</button><button class="on" data-pane="qs">Questions</button></div>' +
        '<div class="split" data-pane="qs"><article class="passage" id="kpass"><h2>' + esc(test.title) + '</h2>' + (test.subtitle ? '<p class="psub">' + esc(test.subtitle) + '</p>' : '') +
          (App.safeSrc(test.image) ? '<img class="gimg" src="' + esc(test.image) + '" alt="" loading="lazy">' : '') + App.renderPassage(test, marks) + '</article>' +
        '<aside class="questions" id="kqs">' + App.renderGroups(test, a.answers) +
          '<div class="kwx-foot">' + bar(units.filter(u => !filled(u)).length) + '<button class="btn ghost" data-back>← Mistakes</button><button class="btn" data-next>Next: synonym table →</button></div></aside></div></div>';
      const frame = App.$('#kwx', body), pass = App.$('#kpass', body), qsEl = App.$('#kqs', body), split = App.$('.split', body);
      // your answers as you gave them, but they can't be changed here
      App.$$('input, select', qsEl).forEach(x => { x.disabled = true; });
      wrongNs.forEach(n => {
        const li = App.$('li.q[data-n="' + n + '"]', qsEl), slot = App.$('.slot[data-q="' + n + '"]', qsEl);
        const multi = li || slot ? null : App.$$('[data-multi]', qsEl).find(m => m.dataset.multi.split(',').includes(String(n)));
        if (li) li.classList.add('kq-wrong');
        if (slot) slot.classList.add('kq-wrong');
        if (multi && multi.previousElementSibling) multi.previousElementSibling.classList.add('kq-wrong');
      });
      // each note goes under its question; a gap inside a table or notes, or a "Choose TWO" group, gets it below that box
      units.forEach(u => {
        const n = u.key, li = App.$('li.q[data-n="' + n + '"]', qsEl);
        let box = null;
        if (!li) {
          box = App.$$('[data-multi]', qsEl).find(m => m.dataset.multi.split(',').includes(String(n)));
          const slot = box ? null : App.$('.slot[data-q="' + n + '"]', qsEl);
          if (slot) box = slot.closest('.layout');
        }
        const tpl = document.createElement('template');
        tpl.innerHTML = noteHTML(u);
        if (li) { App.$('.qbody', li).appendChild(tpl.content); return; }
        if (!box) { qsEl.insertBefore(tpl.content, App.$('.kwx-foot', qsEl)); return; }
        let list = box.nextElementSibling;
        if (!list || !list.classList.contains('kq-notes')) { list = document.createElement('div'); list.className = 'kq-notes'; box.after(list); }
        list.appendChild(tpl.content);
      });
      // your highlights from the test, in the passage and in the questions (click words to add more)
      App.hl.attach(pass, { units: '.phead, .ptext', get: c => c ? (a.hl = a.hl || {}) : a.hl, save: () => App.save(true) });
      App.hl.attach(qsEl, { units: '.instr, .qtext, .optlist, .layout', skip: 'sup, .tnote, select', get: c => c ? (a.hlq = a.hlq || {}) : a.hlq, save: () => App.save(true) });
      const showPane = p => {
        split.dataset.pane = p;
        App.$$('.tabs button', body).forEach(x => x.classList.toggle('on', x.dataset.pane === p));
      };
      App.$$('.tabs button', body).forEach(b => b.onclick = () => showPane(b.dataset.pane));
      const count = () => {
        const left = units.filter(u => !filled(u)).length;
        App.$$('.kwx-count', body).forEach(c => { c.outerHTML = bar(left); });
        return left;
      };
      App.$$('textarea', qsEl).forEach(t => t.oninput = () => {
        const n = t.dataset.n;
        r.keywords[n] = Object.assign(r.keywords[n] || {}, { [t.dataset.k]: t.value });
        App.save(true);
        const u = units.find(x => String(x.key) === n), note = t.closest('.kq-note');
        if (note.classList.contains('done') !== filled(u)) { note.classList.toggle('done', filled(u)); note.classList.remove('missing'); count(); }
      });
      App.$$('[data-peek]', qsEl).forEach(b => b.onclick = () => {
        const n = b.dataset.peek, on = !b.classList.contains('on');
        b.classList.toggle('on', on);
        b.textContent = on ? 'Hide the sentence' : 'Show the sentence';
        App.$$('mark.ev', pass).filter(m => m.dataset.q.split(' ').includes(n)).forEach(m => m.classList.toggle('peek', on));
        App.$$('sup.qbadge[data-q="' + n + '"]', pass).forEach(s => s.classList.toggle('peek', on));
        if (on) { showPane('passage'); App.flashEvidence(pass, n); }
      });
      App.$$('[data-back]', body).forEach(b => b.onclick = () => go(0));
      App.$$('[data-next]', body).forEach(b => b.onclick = () => {
        const todo = units.filter(u => !filled(u));
        if (todo.length) {
          const u = todo[0], note = App.$('.kq-note[data-unit="' + u.key + '"]', qsEl);
          const t = App.$$('textarea', note).find(x => !x.value.trim());
          App.toast('Fill in the note for ' + (u.ns.length > 1 ? 'questions ' + u.ns.join(' & ') : 'question ' + u.key) + ' first' + (todo.length > 1 ? ' (' + todo.length + ' left)' : ''));
          showPane('qs');
          note.classList.add('missing');
          note.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (t) t.focus({ preventScroll: true });
          return;
        }
        App.save();
        go(2);
      });
      // coming here from another step: bring the whole screen into view, as in the test
      if (entering) requestAnimationFrame(() => frame.scrollIntoView({ block: 'start' }));
    }

    function keywordTableL(body) {
      const rows = rowsForTable(), shown = new Set();
      body.innerHTML = '<div class="narrowish"><p class="lead">For each question, write its <b>key words</b>, then find the words in the ' + (isL ? 'transcript' : 'passage') + ' that say the same thing in a different way. IELTS almost never repeats the question\'s words — spotting these paraphrases is the skill.</p>' +
        '<div class="table-wrap"><table class="kw"><thead><tr><th>#</th><th>Question</th><th>Key words in the question</th><th>Words in the ' + (isL ? 'transcript' : 'passage') + '</th></tr></thead><tbody>' +
        rows.map(q => {
          const k = r.keywords[q.n] || {}, g = q.group, box = sharedBox(g) && !shown.has(g) ? groupRow(g) : '';
          shown.add(g);
          return box + '<tr><td>' + q.n + '</td><td class="kw-q">' + esc(q.text) + askedWith(q) + (q.evidence ? '<button class="link small peek" data-n="' + q.n + '">peek at the sentence</button><div class="peeked" hidden>“' + esc(q.evidence) + '”</div>' : '') + '</td>' +
          '<td data-label="Key words in the question"><textarea rows="2" data-k="q" data-n="' + q.n + '" placeholder="e.g. businesses, employ">' + esc(k.q || '') + '</textarea></td><td data-label="Words in the ' + (isL ? 'transcript' : 'passage') + '"><textarea rows="2" data-k="p" data-n="' + q.n + '" placeholder="e.g. companies, paying">' + esc(k.p || '') + '</textarea></td></tr>'; }).join('') +
        '</tbody></table></div><div class="row between"><button class="btn ghost" id="back">← Mistakes</button><button class="btn" id="next">Next: synonym table →</button></div></div>';
      App.$$('textarea', body).forEach(t => t.oninput = () => { const n = t.dataset.n; r.keywords[n] = Object.assign(r.keywords[n] || {}, { [t.dataset.k]: t.value }); App.save(true); });
      App.$$('.peek', body).forEach(b => b.onclick = () => { b.nextElementSibling.hidden = !b.nextElementSibling.hidden; });
      App.$('#back', body).onclick = () => go(0);
      App.$('#next', body).onclick = () => { App.save(); go(2); };
    }

    // ---------- 3. synonym table ----------
    function myPairs() {
      // your own pairs from the keyword table: "a, b" in the question column ↔ "c, d" in the passage column, matched in order
      const out = [];
      Object.keys(r.keywords).forEach(n => {
        const k = r.keywords[n], qa = String(k.q || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean), pa = String(k.p || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
        qa.forEach((qw, i) => { if (pa[i]) out.push({ n: Number(n), q: qw, p: pa[i], mine: true }); });
      });
      return out;
    }
    function synonymTable(body) {
      const pairs = (test.synonyms || []).filter(App.shortPair).sort((x, y) => x.n - y.n);
      const mine = myPairs().filter(App.shortPair).filter(m => !pairs.some(p => App.norm(p.q) === App.norm(m.q) && App.norm(p.p) === App.norm(m.p)));
      const missed = new Set(wrongNs);
      const qOf = n => qs.find(q => q.n === n) || {};
      body.innerHTML = '<div class="narrowish"><p class="lead">These are the paraphrases in this test. Read them slowly — they go into your word bank and come back in warm-ups after 1, 2, 4, 7, 15 and 30 days.</p>' +
        (pairs.length ? '<div class="table-wrap"><table class="syn"><thead><tr><th>#</th><th>In the question</th><th></th><th>In the ' + (isL ? 'recording' : 'passage') + '</th></tr></thead><tbody>' +
          pairs.map(p => '<tr class="' + (missed.has(p.n) ? 'was-wrong' : '') + '"><td>' + p.n + '</td><td>' + esc(p.q) + App.uz.line(p.q, p.uq, App.plainText(qOf(p.n).text || '')) + '</td><td class="eq">≈</td>' +
            '<td><b>' + esc(p.p) + '</b>' + App.uz.line(p.p, p.up, qOf(p.n).evidence || '') + '</td></tr>').join('') + '</tbody></table></div>' +
          (App.uz.linesOn() ? '<p class="small muted uz-legend">The grey lines are the Uzbek meanings. Select or double-tap any other word to translate it.</p><p class="small warnc uz-note" hidden></p>' : '')
          : aiState === 'busy' ? '<p class="card loading"><span class="spinner"></span> The AI is making the synonym table for this test…</p>'
          : '<p class="muted">This test has no prepared synonym table' + (aiState ? ' (' + esc(aiState.replace(/^error: /, '')) + ')' : App.ai.url() ? '' : ' — the AI checker in Settings can make one') + '. Your own pairs from the keyword table are below.</p>') +
        (mine.length ? '<h3>Your own pairs from the keyword table</h3><ul class="mine">' + mine.map((m, i) => '<li><label><input type="checkbox" data-mine="' + i + '" checked> ' + esc(m.q) + ' ≈ <b>' + esc(m.p) + '</b></label></li>').join('') + '</ul>' : '') +
        (missed.size ? '<p class="small muted">Rows in colour belong to questions you missed.</p>' : '') +
        '<div class="row between"><button class="btn ghost" id="back">← Keyword table</button><button class="btn" id="next">' + (pairs.length || mine.length ? 'Learned them — take the quiz →' : 'Finish') + '</button></div></div>';
      App.uz.fill(body);
      App.$('#back', body).onclick = () => go(1);
      App.$('#next', body).onclick = () => {
        const chosen = mine.filter((m, i) => { const c = App.$('[data-mine="' + i + '"]', body); return c && c.checked; });
        const uzOf = (t, known) => known || (App.uz.get(t) || {}).uz || '';
        r.quizPairs = pairs.concat(chosen).map(p => ({ n: p.n, q: p.q, p: p.p, uq: uzOf(p.q, p.uq), up: uzOf(p.p, p.up) }));
        App.words.add(r.quizPairs, test.id);
        if (!r.quizPairs.length) { r.done = true; App.save(); App.go('#/today'); return; }
        App.save();
        go(3);
      };
    }

    // ---------- 4. quiz ----------
    function quiz(body) {
      const pairs = (r.quizPairs || test.synonyms || []).filter(App.shortPair).map(p => Object.assign({ id: App.words.idOf(p.q, p.p) }, p));
      if (!pairs.length) { body.innerHTML = '<p>No synonyms to practise.</p>'; return; }
      App.runQuiz(body, {
        title: 'Synonym quiz', pairs, max: 8,
        onAnswer: (pair, right) => App.words.mark(pair.id, right),
        onEnd: (score, total) => {
          r.quiz = { score, total, at: Date.now() };
          r.done = true;
          App.save();
          return '<div class="row center"><a class="btn" href="#/today">Back to Today</a><button class="btn ghost" id="again">Look at the mistakes again</button></div>';
        },
        afterEnd: box => { const b = App.$('#again', box); if (b) b.onclick = () => go(0); App.$$('.stepper li', el).forEach(li => li.classList.add('done')); }
      });
    }

    render();
  };
})();
