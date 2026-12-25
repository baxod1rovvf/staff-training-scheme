// The analysis after a Reading or Listening test, in three steps:
// 1. your mistakes, with the sentence that holds each answer highlighted in the passage (transcript)
// 2. keywords & synonyms: the same screen with every question (the ones you got right too) and one notepad you can move
//    and resize (js/notepad.js). You find the key words and their synonyms yourself — the answer key's are never shown —
//    and write them one pair on a line: keyword = synonym
// 3. a short synonym quiz made from the pairs in your notepad (they are saved to your synonyms, Progress → Words)
(function () {
  const App = window.App, esc = App.esc;
  const STEPS = ['Mistakes', 'Keywords & synonyms', 'Synonym quiz'];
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
  App.needsAnalysis = test => !(App.state.analysis || {})[keyOf(test)] && App.questionsOf(test).some(q => !q.evidence);

  // the pairs in your notes: a line is "keyword = synonym"; "3." or "Q3" in front is the question's number, and
  // "easy = simple, effortless" is two pairs. ≈, →, a dash or a colon between them is fine as well. Other lines are just notes.
  App.notePairs = text => {
    const out = [], seen = new Set();
    String(text || '').split(/\r?\n/).forEach(line => {
      const t = line.replace(/^\s*[•*–-]\s+/, '').replace(/^\s*(?:q(?:uestion)?s?\s*\d{1,2}\s*[.):–-]?|\d{1,2}\s*[.):](?!\d)|\d{1,2}(?=\s+[a-z]))\s*/i, '');
      const m = [/=+>?|≈|→|->|\t+|\s{3,}/, /\s[-–—]+\s|—/, /:\s/].map(re => re.exec(t)).find(Boolean);
      if (!m) return;
      const clean = x => x.replace(/^[\s"“”.,;:]+|[\s"“”.,;:]+$/g, ''), q = clean(t.slice(0, m.index));
      t.slice(m.index + m[0].length).split(/[,;\/=≈]/).map(clean).forEach(x => {
        const id = App.norm(q) + '≈' + App.norm(x);
        if (q && x && !seen.has(id)) { seen.add(id); out.push({ q, p: x }); }
      });
    });
    return out;
  };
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
    a.review = a.review || { step: 0, v: 2 };
    const r = a.review;
    // (an analysis begun when the keyword table and the synonym table were two steps: 4 steps → 3)
    if (r.v !== 2) { const m = x => (x || 0) >= 2 ? x - 1 : x || 0; r.step = m(r.step); r.maxStep = m(r.maxStep); r.v = 2; }
    r.reasons = r.reasons || {};
    let test = App.withAnalysis(rawTest), qs = App.questionsOf(test);
    const wrongNs = qs.filter(q => a.results[q.n] && !a.results[q.n].ok).map(q => q.n);
    const isL = test.skill === 'listening';
    let aiState = '';
    if (App.needsAnalysis(rawTest) && App.ai.url()) {
      aiState = 'busy';
      const here = location.hash;
      App.analyseTest(rawTest).then(() => { aiState = ''; }, e => { aiState = 'error: ' + e.message; })
        .then(() => { if (location.hash === here) { test = App.withAnalysis(rawTest); qs = App.questionsOf(test); refresh(); } });
    }

    let refresh = () => {};   // draws the questions and the passage again when the AI's answer sentences arrive
    const go = step => {
      const pass = App.$('#rpass', el), top = pass ? pass.scrollTop : 0;
      r.step = step; App.save(true); render();
      const now = App.$('#rpass', el), body = App.$('#stepBody', el);
      if (now) now.scrollTop = top;
      if (body.getBoundingClientRect().top < 72) body.scrollIntoView({ block: 'start' });   // from the foot of the page: back to its first question
    };
    const render = () => {
      const step = r.step || 0;
      el.innerHTML = '<div class="page wide review">' +
        '<header class="page-head score-head"><div><h1>' + esc(test.title) + '</h1><p class="facts"><span>' + App.skillName[test.skill] + ' analysis</span> <span>' + App.fmtTime(a.elapsed || 0) + (a.overTime ? ', over time' : '') + '</span>' + (isL && a.plays > 1 ? ' <span>heard ' + a.plays + ' times</span>' : '') + '</p><p class="undo-line">' + App.undoButton(a) + '</p></div>' +
        '<div class="scorebox"><p class="fb-figure"><span class="big">' + a.score + '<small>/' + a.total + '</small></span> <span>band ' + App.bandText(a.band) + '</span></p></div>' +
        App.tiles(qs.length, k => { const x = a.results[qs[k].n]; return !x ? '' : x.ok ? 'ok' : 'no'; }, qs.map(q => q.n)) + '</header>' +
        App.stepper(STEPS, r.done ? STEPS.length : step) + '<div id="stepBody"></div></div>';
      App.$$('.stepper li', el).forEach((li, i) => { if (r.done || i <= (r.maxStep || 0)) { li.classList.add('clickable'); li.onclick = () => go(i); } });
      App.water(App.$('.score-head .pool', el));
      r.maxStep = Math.max(r.maxStep || 0, step);
      const body = App.$('#stepBody', el);
      refresh = () => {};
      if (step >= 2) quiz(body); else answers(body, step === 1);
    };

    // ---------- 1. mistakes, and 2. the same screen with your notepad ----------
    function answers(body, noting) {
      let showAll = noting || !wrongNs.length;
      const pad = noting ? openPad() : null;
      const marks = {};
      qs.forEach(q => { marks[q.n] = a.results[q.n] && a.results[q.n].ok ? 'right' : 'wrong'; });
      const draw = () => {
        const list = qs.filter(q => a.results[q.n] && (showAll || !a.results[q.n].ok));
        body.innerHTML =
          (wrongNs.length ? '<p class="lead">You missed <b>' + wrongNs.length + '</b> question' + (wrongNs.length === 1 ? '' : 's') + '. Tap a question to see the sentence where its answer is.</p>' : '<p class="lead">All correct, excellent! Look at where each answer was anyway: it trains your eye for paraphrases.</p>') +
          (aiState === 'busy' && qs.some(q => !q.evidence) ? '<p class="loading small whole-note"><span class="spinner"></span> The AI is finding the sentence for each answer… (usually under a minute)</p>' : '') +
          '<div class="split review-split' + (noting ? ' noting' : '') + '"><article class="passage" id="rpass">' + (isL ? '<div class="card player" id="rplayer"></div><h2>Transcript</h2>' : '<h2>' + esc(test.title) + '</h2>') + App.renderPassage(test, marks, { notes: true }) + '</article>' +
          '<aside class="questions"><div class="row between"><h2>' + (showAll ? 'All questions' : 'Your mistakes') + '</h2>' + (wrongNs.length ? '<button class="link" id="toggle">' + (showAll ? 'Mistakes only' : 'Show all ' + qs.length) + '</button>' : '') + '</div>' +
          '<ol class="results">' + list.map(q => {
            const res = a.results[q.n], ch = App.choicesOf(q.group, q);
            const label = v => { const o = ch.find(x => x.k === v); return o && o.t && o.t !== v && !/^(tfng|ynng)$/.test(q.group.type) ? v + ': ' + o.t : v; };
            const right = res.answer || String(q.answer).split('|')[0];
            return '<li class="res ' + (res.ok ? 'ok' : 'bad') + '" data-n="' + q.n + '"><button class="res-head" data-show="' + q.n + '"><span class="qn">' + q.n + '</span><span class="res-q">' + App.qLabel(q) + '</span><span class="res-mark">' + (res.ok ? App.tick : App.cross) + '</span></button>' +
              '<div class="res-body"><p class="small muted">' + esc(res.type) + '</p>' +
              '<p>Your answer: ' + (res.given ? (res.ok ? '<b>' + esc(label(res.given)) + '</b>' : '<s>' + esc(label(res.given)) + '</s>') : '<i class="muted">empty</i>') + (res.ok ? '' : '<br>Correct: <b>' + esc(label(right)) + '</b>') + '</p>' +
              (q.evidence ? (q.aiEvidence ? '<p class="small muted">Sentence found by the AI.</p>' : '') : '<p class="small muted">' + (aiState === 'busy' ? 'Looking for the sentence…' : 'No sentence marked for this question.') + '</p>') +
              (q.note && App.norm(q.note) !== App.norm(right) ? '<p class="tnote-box"><b>Teacher’s note:</b> ' + esc(q.note) + '</p>' : '') +
              (isL && q.time != null ? '<button class="btn ghost small play" data-listen="' + q.n + '">Listen to this bit</button>' : '') +
              (!res.ok ? '<div class="reasons"><span class="small">Why did you miss it?</span>' + REASONS[test.skill].map(x => '<button class="chipbtn' + (r.reasons[q.n] === x ? ' on' : '') + '" data-reason="' + esc(x) + '" data-q="' + q.n + '">' + App.curly(x) + '</button>').join('') + '</div>' : '') +
              (!res.ok && q.group.type === 'gap' ? '<label class="drill">Type the correct answer once: <input data-drill="' + q.n + '" autocomplete="off" spellcheck="false"></label>' : '') +
              '</div></li>';
          }).join('') + '</ol><button class="btn wide" id="next">' + (noting ? 'Next: synonym quiz' : 'Next: keywords &amp; synonyms') + '</button></aside></div>';
        const pass = App.$('#rpass', body);
        // the words you highlighted in the passage (or, in Listening, the transcript); click more
        // (the answer sentences keep opening their question)
        App.hl.attach(pass, { units: '.phead, .ptext', ignore: 'mark.ev', get: c => c ? (a.hl = a.hl || {}) : a.hl, save: () => App.save() });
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
        App.$('#next', body).onclick = () => { if (pad) pad.next(); else go(1); };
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
      refresh = () => {
        const pass = App.$('#rpass', body), top = pass.scrollTop, y = window.scrollY, open = App.$$('.res.open', body).map(x => x.dataset.n);
        draw();
        App.$$('.res', body).forEach(x => x.classList.toggle('open', open.includes(x.dataset.n)));
        App.$('#rpass', body).scrollTop = top; window.scrollTo(0, y);
      };
    }

    // ---------- 2. your notepad ----------
    // the notes: r.notes. (Pairs written when this step was a table under each question — r.keywords — start them.)
    const splitList = t => String(t || '').split(/[,;\n]/).map(x => x.trim());
    const notes = () => r.notes != null ? r.notes : Object.keys(r.keywords || {}).sort((x, y) => x - y).map(n => {
      const k = r.keywords[n] || {}, qa = splitList(k.q), pa = splitList(k.p);
      const ps = Array.isArray(k.pairs) ? k.pairs : qa.length > pa.length ? qa.map((q, i) => ({ q, p: pa[i] })) : pa.map((p, i) => ({ q: qa[i], p }));
      return ps.filter(x => x.q || x.p).map(x => n + '. ' + (x.q || '') + ' = ' + (x.p || '')).join('\n');
    }).filter(Boolean).join('\n');
    // for the quiz: your short pairs (an analysis from before the notepad keeps the pairs it had)
    const quizPairs = () => { const own = App.notePairs(notes()).filter(App.shortPair); return own.length ? own : r.quizPairs || []; };
    function openPad() {
      let asked = false;
      const pad = App.notepad({
        text: notes(),
        placeholder: 'keyword = synonym\n\nOne pair on a line, for example:\n1. easy to study = accessible',
        onInput: t => { r.notes = t; r.notesAt = Date.now(); asked = false; App.save(true); count(); },
        onChange: () => App.save()
      });
      const count = () => {
        const all = App.notePairs(notes()), n = all.filter(App.shortPair).length, out = all.length - n;
        pad.foot(!notes().trim() ? '' : (n ? n + ' pair' + (n === 1 ? '' : 's') + ' for the quiz' : 'No pairs yet: write keyword = synonym') +
          (out ? ', ' + out + ' left out (up to 3 words on each side, not the same word)' : ''));
      };
      // on to the quiz; with no pairs it asks once, then lets you finish without one
      pad.next = () => {
        if (quizPairs().length) { go(2); return; }
        if (!asked) {
          asked = true;
          App.toast('Write your pairs in the notepad: keyword = synonym. Press Next again to finish without the quiz');
          pad.focus();
          return;
        }
        r.done = true; App.save(); App.go('#/today');
      };
      count();
      el.appendChild(pad.el);
      return pad;
    }

    // ---------- 3. quiz ----------
    function quiz(body) {
      const uzOf = t => (App.uz.get(t) || {}).uz || '';
      const pairs = quizPairs().filter(App.shortPair).map(p => Object.assign({ id: App.words.idOf(p.q, p.p), uq: uzOf(p.q), up: uzOf(p.p) }, p));
      if (!pairs.length) { body.innerHTML = '<p>No synonyms to practise.</p>'; return; }
      App.words.add(pairs, test.id);
      App.runQuiz(body, {
        title: 'Synonym quiz', pairs, max: 8, inside: true,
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
