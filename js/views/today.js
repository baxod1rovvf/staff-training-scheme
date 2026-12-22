// Today: the two tasks of the day, the warm-up, the streak and the exam countdown. Also the word warm-up page (#/words:
// the words you collect from articles) and the synonym review (#/synonyms: the pairs from the tests' analysis).
(function () {
  const App = window.App, esc = App.esc;
  const ICON = {
    listening: '<svg viewBox="0 0 24 24"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>',
    writing: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    speaking: '<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>',
    reading: '<svg viewBox="0 0 24 24"><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>'
  };
  App.skillIcon = s => '<span class="sk sk-' + s + '" aria-hidden="true">' + ICON[s] + '</span>';

  function resultLine(a) {
    if (!a) return '';
    if (a.skill === 'reading' || a.skill === 'listening') return a.score + ' / ' + a.total + ' · band ' + App.bandText(a.band);
    if (a.ai) return 'AI band ' + App.bandText(a.ai.band);
    return 'Done';
  }
  App.resultLine = resultLine;

  App.views.today = function (el) {
    const s = App.state, day = App.plan.today(), done = App.plan.isComplete(day);
    const streak = App.plan.streak(), due = App.myWords.due();
    const daysLeft = s.settings.examDate ? App.daysBetween(App.today(), s.settings.examDate) : null;
    const pending = Object.values(s.attempts).filter(a => a.finishedAt && (a.skill === 'reading' || a.skill === 'listening') && !(a.review && a.review.done))
      .sort((a, b) => b.finishedAt - a.finishedAt)[0];

    const chips = [];
    if (daysLeft != null && daysLeft >= 0) chips.push('<span class="chip">' + (daysLeft === 0 ? 'Exam day — good luck!' : daysLeft + ' day' + (daysLeft === 1 ? '' : 's') + ' to the exam') + '</span>');
    chips.push('<span class="chip' + (streak ? ' chip-warm' : '') + '">' + (streak ? '🔥 ' + streak + '-day streak' : 'Start your streak today') + '</span>');

    const onboarding = !s.settings.onboarded ? '<section class="card onboard"><h2>Welcome! Two quick questions</h2><p class="muted">They help the countdown and the progress page. You can change them later in Settings.</p>' +
      '<div class="row wrap"><label class="field">Exam date<input type="date" id="obDate" value="' + esc(s.settings.examDate) + '"></label>' +
      '<label class="field">Target band<select id="obBand">' + [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9].map(b => '<option' + (b === s.settings.targetBand ? ' selected' : '') + '>' + b + '</option>').join('') + '</select></label></div>' +
      '<div class="row"><button class="btn" id="obSave">Save</button><button class="btn ghost" id="obSkip">Skip</button></div></section>' : '';

    // speaking and writing on the subject of the article you read today; before you read it, they say to read it first
    const link = App.topic && !day.rest ? App.topic.linked() : null;
    const cards = day.tasks.map(t => {
      const att = day.done[t.skill] && s.attempts[day.done[t.skill]], onTopic = link && !att && (t.skill === 'speaking' || t.skill === 'writing');
      const kitCard = onTopic && t.skill === 'speaking' ? App.topic.speakingCard() : null, kitTest = onTopic && t.skill === 'writing' ? App.topic.writingTest(t.task) : null;
      const test = kitTest || (t.testId && App.getTest(t.testId));
      if (!test) return '<article class="task empty">' + App.skillIcon(t.skill) + '<div class="task-body"><h3>' + App.skillName[t.skill] + '</h3><p class="muted">No ' + t.skill + ' tests in the library yet. Add one in the <a href="#/constructor">Constructor</a>.</p></div></article>';
      const open = att ? '#/attempt/' + att.id : kitTest ? '#/test/' + encodeURIComponent(kitTest.id) : App.plan.taskHref(t);
      const draft = !att && t.skill !== 'speaking' && (s.drafts[test.id] || Object.values(s.attempts).some(a => a.testId === test.id && !a.finishedAt && App.partsKey(a.parts) === App.partsKey(t.parts)));
      const source = test.source && t.skill !== 'speaking' ? '<p class="small muted">' + esc(test.source) + '</p>' : '';
      const early = App.topic && !link && !att && !draft && (t.skill === 'speaking' || t.skill === 'writing');
      return '<article class="task' + (att ? ' is-done' : '') + '">' + App.skillIcon(t.skill) +
        '<div class="task-body"><p class="eyebrow">' + App.skillName[t.skill] + ' · ' + App.testSubtitle(test, t.parts) + (t.redo ? ' · redo' : '') + '</p><h3>' + esc(kitCard ? kitCard.title : test.title) + '</h3>' +
        (onTopic && (kitCard || kitTest || !link.kit) ? App.topic.taskLine(link, t) : early ? '<div data-read-first="' + t.skill + '">' + (App.topic.readFirst(t.skill) || source) + '</div>' : source) +
        (att ? '<p class="done-line">✓ ' + esc(resultLine(att)) + '</p><p class="undo-line">' + App.undoButton(att, true) + '</p>' : '') + '</div>' +
        '<a class="btn' + (att ? ' ghost' : '') + '" href="' + open + '">' + (att ? 'See analysis' : draft ? 'Continue' : 'Start') + '</a></article>';
    }).join('');

    const week = Array.from({ length: 7 }, (_, i) => App.addDays(App.today(), i - 6)).map(k => {
      const d = s.days[k], st = d && d.rest ? 'rest' : App.plan.isComplete(d) ? 'done' : k === App.today() ? 'today' : d && Object.keys(d.done).length ? 'half' : 'none';
      return '<li class="wd wd-' + st + '" title="' + App.niceDate(k, { weekday: 'long', day: 'numeric', month: 'short' }) + '"><span>' + App.niceDate(k, { weekday: 'narrow' }) + '</span><i></i></li>';
    }).join('');

    const nextType = App.plan.tomorrowType();
    let status = '';
    if (day.rest) status = '<section class="card calm"><h2>Rest day 🌿</h2><p>Enjoy it — your streak is safe. Tomorrow: ' + esc(App.dayLabel(day.type)) + '.</p><button class="btn ghost" id="unrest">I want to study after all</button></section>';
    else if (done) status = '<section class="card calm"><h2>Today is done ✓</h2><p>That\'s enough for today — stopping here is part of the plan. Tomorrow: <b>' + esc(App.dayLabel(nextType)) + '</b>.</p></section>';

    el.innerHTML = '<div class="page today">' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(App.niceDate(App.today())) + (day.rest ? '' : ' · day ' + day.type + ' of 4') + '</p><h1>' + (day.rest ? 'Rest day' : esc(App.dayLabel(day.type))) + '</h1>' +
      (!done && !day.rest ? '<p class="muted">Two tasks. That\'s the whole day.</p>' : '') + '</div><div class="chips">' + chips.join('') + '</div></header>' +
      onboarding + status +
      (day.rest ? '' : '<div class="tasks">' + cards + '</div>') +
      (pending ? '<a class="card notice" href="#/attempt/' + pending.id + '"><b>Finish the analysis</b> of “' + esc((App.getTest(pending.testId) || {}).title || '') + '” — keywords &amp; synonyms and the quiz are waiting. →</a>' : '') +
      (due.length ? '<section class="card warm"><div><h2>Word warm-up</h2><p class="muted">' + Math.min(10, due.length) + ' word' + (due.length === 1 ? '' : 's') + ' from your word bank to review · about 2 minutes</p></div><a class="btn" href="#/words">Review</a></section>' : '') +
      (App.articles ? App.articles.todayHTML() : '') +
      (App.install ? App.install.hintHTML() : '') +
      '<section class="card"><div class="row between"><h2>This week</h2><a class="link" href="#/progress">All progress →</a></div><ul class="week">' + week + '</ul></section>' +
      (!day.rest && !done && !Object.keys(day.done).length ? (App.plan.canRest() ? '<p class="center"><button class="link" id="rest">Not today? Take a rest day</button> <span class="muted small">(one a week, keeps your streak)</span></p>' : '') : '') +
      '</div>';

    if (App.articles) App.articles.wireToday(el);
    if (App.topic) App.topic.wireToday(el);
    const on = (id, fn) => { const b = App.$('#' + id, el); if (b) b.onclick = fn; };
    on('obSave', () => { s.settings.examDate = App.$('#obDate', el).value; s.settings.targetBand = Number(App.$('#obBand', el).value); s.settings.onboarded = true; App.save(); App.render(); });
    on('obSkip', () => { s.settings.onboarded = true; App.save(); App.render(); });
    on('rest', () => { App.plan.rest(true); App.render(); });
    on('unrest', () => { App.plan.rest(false); App.render(); });
  };

  // ---------- word warm-up: up to 10 words from your word bank (the words you collect from articles) ----------
  App.views.words = function (el, fill) {
    const due = App.myWords.due().slice(0, 10), bank = App.myWords.review().length, syn = App.words.due().length;
    // a word saved before its Uzbek came (or from the old phrase bank) gets it first, so it can be asked
    const bare = fill === false ? [] : due.filter(x => !x.uz && !x.en);
    if (bare.length && App.ai.url()) {
      const at = App.currentHash;
      el.innerHTML = '<div class="page narrow"><p class="muted"><span class="spinner"></span> Getting the meanings of your new words…</p></div>';
      App.myWords.addMeanings(bare).then(() => { if (App.currentHash === at) App.views.words(el, false); });
      return;
    }
    const synLink = syn ? '<p class="small"><a class="link" href="#/synonyms">Review ' + Math.min(10, syn) + ' synonym' + (syn === 1 ? '' : 's') + ' from your tests →</a></p>' : '';
    const qs = App.wordQuiz(due);
    if (!qs.length) {
      el.innerHTML = '<div class="page narrow"><h1>No words to review</h1><p class="muted">' + (bank
        ? 'All ' + bank + ' word' + (bank === 1 ? ' in your word bank is' : 's in your word bank are') + ' learned for now. A word comes back the day after you add it, then after 1, 2, 4, 7, 15 and 30 days.'
        : 'Your word bank is empty. Select or double-tap a word you want to learn on any page and press <b>+ Add to my word bank</b>, or press <b>+ Save</b> next to the AI\'s better words. It comes here the next day.') +
        '</p>' + synLink + '<a class="btn" href="#/today">Back to Today</a></div>';
      return;
    }
    App.runQuiz(el, {
      title: 'Word warm-up', questions: qs,
      onAnswer: (x, right) => App.myWords.mark(x.key, right),
      onEnd: () => { App.save(); return '<a class="btn" href="#/today">Back to Today</a>' + synLink; }
    });
  };
  // the synonyms from each test's analysis, reviewed on their own (Progress → Words)
  App.views.synonyms = function (el) {
    const due = App.words.due().slice(0, 10);
    if (!due.length) {
      el.innerHTML = '<div class="page narrow"><h1>No synonyms to review</h1><p class="muted">The synonyms from each Reading and Listening analysis come back after 1, 2, 4, 7, 15 and 30 days.</p><a class="btn" href="#/progress/words">See all your words</a></div>';
      return;
    }
    App.runQuiz(el, {
      title: 'Synonym review', pairs: due.map(w => ({ q: w.q, p: w.p, uq: w.uq, up: w.up, id: w.id })),
      onAnswer: (pair, right) => App.words.mark(pair.id, right),
      onEnd: () => { App.save(); return '<a class="btn" href="#/progress/words">See all your words</a>'; }
    });
  };

  // The warm-up's questions, in turn: the word's sentence from the article with a gap (which word fits?), what the word
  // means, and which word has this meaning. A meaning is the Uzbek (or the English when the Uzbek lines are off or there
  // is none). Wrong answers are your other words, topped up with common IELTS words.
  const LETTER = 'A-Za-z\u00C0-\u024F';
  const reEsc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = (w, g) => new RegExp('(^|[^' + LETTER + '])' + reEsc(w) + '(?![' + LETTER + '])', g ? 'gi' : 'i');
  // the sentence around the word: all of it when short, else about 90 letters each side
  function around(ctx, at, len) {
    if (ctx.length <= 200) return ctx;
    let a = Math.max(0, at - 90), b = Math.min(ctx.length, at + len + 90);
    if (a > 0) a = ctx.indexOf(' ', a) + 1 || a;
    if (b < ctx.length) { const sp = ctx.lastIndexOf(' ', b); if (sp > at + len) b = sp; }
    return (a > 0 ? '…' : '') + ctx.slice(a, b).trim() + (b < ctx.length ? '…' : '');
  }
  App.wordQuiz = (words, max) => {
    const pool = App.myWords.review();
    const meaning = x => String((App.uz.linesOn() && x.uz) || x.en || x.uz || '').trim();
    // up to n wrong answers: different from the right one and from each other
    const wrongs = (right, list, n) => {
      const seen = new Set([App.norm(right)]), out = [];
      App.shuffle(list).forEach(v => { const k = App.norm(v); if (v && k && !seen.has(k) && out.length < n) { seen.add(k); out.push(v); } });
      return out;
    };
    return App.shuffle(words).slice(0, max || 10).map((x, i) => {
      const mean = meaning(x), uzMean = mean && mean === x.uz, others = pool.filter(y => y.key !== x.key);
      const m = x.ctx && wordRe(x.w).exec(x.ctx);
      const kinds = [], badMeanings = wrongs(mean, others.map(meaning), 3);
      if (m) kinds.push('gap');
      if (mean && badMeanings.length >= 2) kinds.push('meaning');
      if (mean) kinds.push('word');
      if (!kinds.length) return null;
      const want = ['gap', 'meaning', 'word'][i % 3], kind = kinds.includes(want) ? want : kinds[0];
      const badWords = () => { const w = wrongs(x.w, others.map(y => y.w), 3); return w.concat(wrongs(x.w, App.spareWords.filter(v => !w.includes(v)), 3 - w.length)); };
      const snip = m ? around(x.ctx, m.index + m[1].length, x.w.length) : x.ctx ? around(x.ctx, 0, 0) : '';
      // (the question is a heading, so the sentence is a block span in it, not a paragraph)
      const said = html => html ? '<span class="quiz-ctx">“' + html + '”</span>' : '';
      // the word in its sentence, as the article wrote it: in bold, or hidden behind a gap
      const mark = (t, gap) => esc(t.replace(wordRe(x.w, true), (all, pre) => pre + '\u0001' + all.slice(pre.length) + '\u0002'))
        .replace(/\u0001([^\u0002]*)\u0002/g, (all, w) => gap ? '<span class="gap" aria-label="gap">______</span>' : '<b>' + w + '</b>');
      const ask = kind === 'gap' ? 'Which word from your word bank fits the gap?' + said(mark(snip, true))
        : kind === 'meaning' ? 'What does <b>“' + esc(x.w) + '”</b> mean?' + said(m ? mark(snip) : '')
        : 'Which word means <b' + (uzMean ? ' lang="uz"' : '') + '>“' + esc(mean) + '”</b>?';
      const right = kind === 'meaning' ? mean : x.w;
      // (one line each: the word with its part of speech and Uzbek; the English meaning; the sentence)
      const explain = '<span class="ex-word"><span><b>' + esc(x.w) + '</b>' + (x.pos ? ' <small class="muted">' + esc(x.pos) + '</small>' : '') +
        (x.uz ? ' — <span lang="uz">' + esc(x.uz) + '</span>' : '') + '</span>' + (x.en ? '<small class="muted ex-en">' + esc(x.en) + '</small>' : '') +
        (snip ? '<small class="ex-ctx">“' + (m ? mark(snip) : esc(snip)) + '”</small>' : '') + '</span>';
      return { pair: x, right, ask, explain, options: App.shuffle([right].concat(kind === 'meaning' ? badMeanings : badWords())) };
    }).filter(Boolean);
  };

  // A multiple-choice quiz, one question at a time, used by the warm-up and the review flow.
  App.runQuiz = (el, o) => {
    // o.questions: questions made already (the word warm-up); o.pairs: synonym pairs, made into questions here
    const qs = o.questions || App.makeQuiz(o.pairs, o.max || o.pairs.length);
    let i = 0, score = 0;
    // fetch the Uzbek for the answers now, so it is there when each answer is shown
    if (!o.questions && App.uz.linesOn() && App.ai.url()) {
      const need = [];
      qs.forEach(x => { if (!x.pair.uq) need.push({ text: x.pair.q }); if (!x.pair.up) need.push({ text: x.pair.p }); });
      if (need.length) App.uz.fetch(need).catch(() => {});
    }
    const show = () => {
      if (i >= qs.length) {
        const extra = o.onEnd(score, qs.length) || '';
        el.innerHTML = '<div class="page narrow quiz"><h1>' + esc(o.title) + '</h1><div class="score-big">' + score + ' / ' + qs.length + '</div><p class="muted">' +
          (score === qs.length ? 'Perfect — these words will come back later to make them stick.' : 'The ones you missed will come back tomorrow.') + '</p>' + extra + '</div>';
        if (o.afterEnd) o.afterEnd(el);
        return;
      }
      const q = qs[i];
      el.innerHTML = '<div class="page narrow quiz">' + (o.head || '') + '<p class="eyebrow">' + esc(o.title) + ' · ' + (i + 1) + ' of ' + qs.length + '</p><div class="bar"><i style="width:' + (i / qs.length * 100) + '%"></i></div>' +
        '<h2 class="ask">' + q.ask + '</h2><div class="answers">' + q.options.map(opt => '<button class="answer" data-v="' + esc(opt) + '">' + esc(opt) + '</button>').join('') + '</div><p class="explain" hidden></p></div>';
      App.$$('.answer', el).forEach(b => b.onclick = () => {
        const right = App.norm(b.dataset.v) === App.norm(q.right);
        if (right) score++;
        o.onAnswer && o.onAnswer(q.pair, right);
        App.$$('.answer', el).forEach(x => { x.disabled = true; if (App.norm(x.dataset.v) === App.norm(q.right)) x.classList.add('right'); });
        if (!right) b.classList.add('wrong');
        const ex = App.$('.explain', el);
        ex.hidden = false;
        ex.innerHTML = (right ? '✓ ' : '✗ ') + (q.explain || '<span class="ex-pair"><span><b>' + esc(q.pair.q) + '</b>' + App.uz.line(q.pair.q, q.pair.uq) + '</span> ≈ ' +
          '<span><b>' + esc(q.pair.p) + '</b>' + App.uz.line(q.pair.p, q.pair.up) + '</span></span>');
        App.uz.fill(ex);
        // (a word with its meaning and sentence takes a little longer to read)
        setTimeout(() => { i++; show(); }, q.explain ? (right ? 2000 : 3600) : right ? (App.uz.linesOn() ? 1300 : 900) : 2200);
      });
    };
    show();
  };
})();
