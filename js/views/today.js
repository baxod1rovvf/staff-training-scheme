// Today: every task in one box (the two of the day on the left, five more on the right, each with a play button), the
// warm-up, the streak and the exam countdown. Also the word warm-up page (#/words:
// the words you collect from articles; #/words/all: all of them, whenever you like) and the synonym review (#/synonyms: the pairs from the tests' analysis).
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
    if (a.skill === 'reading' || a.skill === 'listening') return a.score + ' / ' + a.total + ', band ' + App.bandText(a.band);
    if (a.ai) return 'AI band ' + App.bandText(a.ai.band);
    return 'Done';
  }
  App.resultLine = resultLine;

  // The lane: a column for every day, from your first one to the exam. It fills with water as the day's two tasks are
  // done, so the water comes closer to the exam, and the dry part is what is left to swim. Without an exam date it
  // shows the last four weeks and the streak.
  function lane(s, left) {
    const t = App.today(), exam = left != null && left >= 0 ? s.settings.examDate : '', streak = App.plan.streak();
    const first = Object.keys(s.days).filter(k => k <= t && (s.days[k].rest || Object.keys(s.days[k].done).length)).sort()[0] || t;
    // never more than two thirds of the lane behind you: the number needs its room (on the exam day the lane is full)
    const back = Math.min(App.daysBetween(first, t), exam ? left ? left * 2 - 1 : 60 : 27), ahead = exam ? left : Math.max(5, Math.round(back / 2)), n = back + 1 + ahead;
    const count = { done: 0, half: 0, rest: 0, none: 0 };
    const cols = Array.from({ length: n }, (_, i) => {
      const k = App.addDays(t, i - back), d = s.days[k], did = d ? d.tasks.filter(x => d.done[x.skill]).length : 0;
      const st = k > t ? ['dry', exam && i === n - 1 ? 'the exam' : ''] : d && d.rest ? ['rest', 'rest day'] : App.plan.isComplete(d) ? ['done', 'both tasks done'] : did ? ['half', 'one task done'] : ['none', k === t ? 'today' : 'nothing done'];
      if (k <= t && count[st[0]] != null && (k < t || st[0] !== 'none')) count[st[0]]++;
      return '<li class="day-' + st[0] + (k === t ? ' is-today' : '') + '" title="' + App.niceDate(k) + (st[1] ? ': ' + st[1] : '') + '"></li>';
    });
    // the dates under it: today, the exam, and the 1st and 15th of a month where there is room
    // (today's line stands at the edge of the water: before today's column, or after it once something is done)
    const wet = count.half + count.done + count.rest && !/day-none is-today/.test(cols[back]) ? 1 : 0;
    const at = i => (i + 0.5) / n * 100, now = at(back + wet - 0.5), marks = [[back + wet - 0.5, 'Today', 'is-today' + (now < 5 ? ' at-start' : now > 95 ? ' at-end' : '')]];
    if (exam && left) marks.push([n - 1, App.niceDate(exam, { day: 'numeric', month: 'short' }) + '<span class="wide">, exam</span>', 'is-exam']);
    for (let i = 0; i < n; i++) {
      const k = App.addDays(t, i - back), day = App.parseKey(k).getDate();
      if ((day === 1 || day === 15 && n < 80) && marks.every(m => Math.abs(at(m[0]) - at(i)) > (m[2] === 'is-exam' ? 17 : 11)) && at(i) > 3)
        marks.push([i, App.niceDate(k, { day: 'numeric', month: 'short' }), day === 1 && marks.every(m => Math.abs(at(m[0]) - at(i)) > (m[2] === 'is-exam' ? 38 : 20)) ? '' : 'wide']);
    }
    const said = [[count.done, 'done'], [count.half, 'with one task done'], [count.rest, 'rest day' + (count.rest === 1 ? '' : 's')], [count.none, 'missed']].filter(x => x[0]).map(x => x[0] + ' ' + x[1]).join(', ');
    const words = exam ? (left ? '<b>' + left + '</b> <span>day' + (left === 1 ? '' : 's') + ' to the exam</span>' : '') : streak ? '<b>' + streak + '</b> <span>day streak</span>' : '<span class="start-line">Start your streak today</span>';
    return '<section class="lane" style="--n:' + n + ';--back:' + back + ';--digits:' + String(exam ? left : streak).length + '"><div class="lane-pool"><ol class="lane-days" role="img" aria-label="Your days so far: ' + (said || 'none yet') + '">' + cols.join('') + '</ol>' +
      (words ? '<p class="count">' + words + '</p>' : '') + '</div>' +
      '<ol class="lane-marks" aria-hidden="true">' + marks.map(m => '<li' + (m[2] ? ' class="' + m[2] + '"' : '') + ' style="--at:' + at(m[0]).toFixed(2) + '%">' + m[1] + '</li>').join('') + '</ol></section>';
  }

  // One task: a play button with the name beside it. t: { name, what (for screen readers), href, done, need, busy }
  function go(t, cls) {
    const inner = '<span class="go-sign" aria-hidden="true">' + (t.busy ? '<span class="spinner"></span>' : '') + '</span><b>' + esc(t.name) + '</b>' + (t.need ? '<small>' + esc(t.need) + '</small>' : '');
    const c = 'go' + (cls ? ' ' + cls : '') + (t.done ? ' is-done' : '') + (t.need ? ' is-off' : '');
    return t.busy ? '<div class="' + c + '" aria-busy="true">' + inner + '</div>'
      : '<a class="' + c + '" href="' + esc(t.href) + '"' + (t.need ? '' : ' aria-label="' + esc(t.name + (t.done ? ', done' : '') + (t.what ? ': ' + t.what : '')) + '"') + '>' + inner + '</a>';
  }
  // the right side of the box, two large tiles over three small ones: these never count for the day
  const more = () => [App.articles.task(), App.podcasts.task(), App.extra.task('rw'), App.extra.task('nine'), App.copying.task()].map((t, i) => '<li>' + go(t, i < 2 ? 'large' : '') + '</li>').join('');

  App.views.today = function (el) {
    const s = App.state, day = App.plan.today(), done = App.plan.isComplete(day);
    const streak = App.plan.streak(), due = App.myWords.due();
    const daysLeft = s.settings.examDate ? App.daysBetween(App.today(), s.settings.examDate) : null;
    const pending = Object.values(s.attempts).filter(a => a.finishedAt && (a.skill === 'reading' || a.skill === 'listening') && !(a.review && a.review.done))
      .sort((a, b) => b.finishedAt - a.finishedAt)[0];

    // (without an exam date the streak is the big number in the lane)
    const streakText = daysLeft === 0 ? 'Exam day. Good luck!' : streak ? streak + '-day streak' : 'Start your streak today';

    const onboarding = !s.settings.onboarded ? '<section class="card onboard"><h2>Welcome! Two quick questions</h2><p>They help the countdown and the progress page. You can change them later in Settings.</p>' +
      '<div class="row wrap"><label class="field">Exam date<input type="date" id="obDate" value="' + esc(s.settings.examDate) + '"></label>' +
      '<label class="field">Target band<select id="obBand">' + [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9].map(b => '<option' + (b === s.settings.targetBand ? ' selected' : '') + '>' + b + '</option>').join('') + '</select></label></div>' +
      '<div class="row"><button class="btn ghost" id="obSave">Save</button><button class="link" id="obSkip">Skip</button></div></section>' : '';

    // The left side: the two tasks of the day, only their names. The play button starts a task or goes on with it, and
    // opens the analysis when it is done. Speaking and writing are on the subject of the article you read today (their
    // first page says so, or says to read it first).
    const linked = App.topic && !day.rest ? App.topic.linked() : null;
    let next = true;   // the first task still to do is the one that stands out
    const main = day.tasks.map(t => {
      const att = day.done[t.skill] && s.attempts[day.done[t.skill]], name = App.skillName[t.skill];
      const kitTest = linked && !att && t.skill === 'writing' ? App.topic.writingTest(t.task) : null;
      if (!att && !kitTest && !(t.testId && App.getTest(t.testId))) return '<div class="go big empty"><b>' + name + '</b><small>No tests yet. Add one in the <a href="#/constructor">Constructor</a>.</small></div>';
      const first = !att && next;
      if (first) next = false;
      return go({ name, done: !!att, what: att ? 'see the analysis' : '', href: att ? '#/attempt/' + att.id : kitTest ? '#/test/' + encodeURIComponent(kitTest.id) : App.plan.taskHref(t) }, 'big' + (first ? ' is-next' : ''));
    }).join('');

    const left = day.rest ? '<div class="day-rest"><p class="lead">Enjoy it. Your streak is safe. Tomorrow: ' + esc(App.dayLabel(day.type)) + '.</p><button class="btn ghost" id="unrest">I want to study after all</button></div>' : main;
    const box = '<section class="card paper day-box">' +
      (done && !day.rest ? '<header><h2>Today is done</h2><p>That’s enough for today. Stopping here is part of the plan. Tomorrow: <b>' + esc(App.dayLabel(App.plan.tomorrowType())) + '</b>.</p></header>' : '<h2 class="visually-hidden">Today’s tasks</h2>') +
      '<div class="day-split"><div class="day-main' + (day.rest ? '' : ' pair') + '">' + left + '</div><ul class="day-more" id="dayMore">' + more() + '</ul></div></section>';

    const side = (pending ? '<section class="note-row"><h2>Finish the analysis</h2><p>Keywords &amp; synonyms and the quiz are waiting: “' + esc((App.getTest(pending.testId) || {}).title || '') + '”.</p><a class="btn ghost" href="#/attempt/' + pending.id + '">Finish it</a></section>' : '') +
      (due.length ? '<section class="note-row warm"><h2>Word warm-up</h2><p>' + Math.min(10, due.length) + ' word' + (due.length === 1 ? '' : 's') + ' from your word bank to review, about 2 minutes</p><a class="btn ghost" href="#/words">Review</a></section>' : '') +
      (!day.rest && !done && !Object.keys(day.done).length && App.plan.canRest() ? '<p class="rest-line small"><button class="link" id="rest">Not today? Take a rest day</button> (one a week, keeps your streak)</p>' : '');

    el.innerHTML = '<div class="page today">' +
      '<header class="page-head"><h1>' + (day.rest ? 'Rest day' : esc(App.dayLabel(day.type))) + '</h1>' +
      '<p class="facts"><span>' + esc(App.niceDate(App.today())) + (day.rest ? '' : ', day ' + day.type + ' of 4') + '</span>' + (daysLeft != null && daysLeft >= 0 ? ' <span>' + streakText + '</span>' : '') + ' <a class="link" href="#/progress">All progress</a></p></header>' +
      lane(s, daysLeft) +
      onboarding + box + (side ? '<div class="today-side">' + side + '</div>' : '') +
      (App.install ? App.install.hintHTML() : '') +
      '</div>';

    App.water(App.$('.lane-pool', el));
    if (App.topic) App.topic.wireToday();
    // the essays and the articles are read from this device's storage a moment after the page is drawn
    const redraw = () => { const ul = App.$('#dayMore', el); if (ul) ul.innerHTML = more(); };
    if (!App.essays.loaded) App.essays.ready().then(redraw);
    window.addEventListener('essays', redraw);
    App.onLeave(() => window.removeEventListener('essays', redraw));
    App.articles.ready().then(redraw);
    App.articles.bringToday();
    const on = (id, fn) => { const b = App.$('#' + id, el); if (b) b.onclick = fn; };
    on('obSave', () => { s.settings.examDate = App.$('#obDate', el).value; s.settings.targetBand = Number(App.$('#obBand', el).value); s.settings.onboarded = true; App.save(); App.render(); });
    on('obSkip', () => { s.settings.onboarded = true; App.save(); App.render(); });
    on('rest', () => { App.plan.rest(true); App.render(); });
    on('unrest', () => { App.plan.rest(false); App.render(); });
  };

  // ---------- word warm-up: up to 10 words from your word bank (the words you collect from articles) ----------
  const meaningsHTML = '<div class="page narrow"><p class="card loading"><span class="spinner"></span> Getting the meanings of your new words…</p></div>';
  App.views.words = function (el, fill) {
    const due = App.myWords.due().slice(0, 10), bank = App.myWords.review().length, syn = App.words.due().length;
    if (fill && fill[0] === 'all' && bank) { allWords(el); return; }
    // a word saved before its Uzbek came (or from the old phrase bank) gets it first, so it can be asked
    const bare = fill === false ? [] : due.filter(x => !x.uz && !x.en);
    if (bare.length && App.ai.url()) {
      const at = App.currentHash;
      el.innerHTML = meaningsHTML;
      App.myWords.addMeanings(bare).then(() => { if (App.currentHash === at) App.views.words(el, false); });
      return;
    }
    const synLink = syn ? '<p class="small"><a class="link" href="#/synonyms">Review ' + Math.min(10, syn) + ' synonym' + (syn === 1 ? '' : 's') + ' from your tests</a></p>' : '';
    const qs = App.wordQuiz(due);
    if (!qs.length) {
      el.innerHTML = '<div class="page narrow"><header class="page-head"><h1>No words to review</h1></header><section class="card"><p>' + (bank
        ? 'All ' + bank + ' word' + (bank === 1 ? ' in your word bank is' : 's in your word bank are') + ' learned for now. A word comes back the day after you add it, then after 1, 2, 4, 7, 15 and 30 days.'
        : 'Your word bank is empty. Select or double-tap a word you want to learn on any page and press <b>+ Add to my word bank</b>, or press <b>+ Save</b> next to the AI’s better words. It comes here the next day.') +
        '</p>' + synLink + '<div class="row wrap">' + (bank ? '<a class="btn" href="#/words/all">Review all words</a>' : '') + '<a class="btn ghost" href="#/today">Back to Today</a></div></section></div>';
      return;
    }
    App.runQuiz(el, {
      title: 'Word warm-up', questions: qs,
      onAnswer: (x, right) => App.myWords.mark(x.key, right),
      onEnd: () => { App.save(); return '<a class="btn" href="#/today">Back to Today</a>' + synLink; }
    });
  };
  // ---------- all of your word bank, whenever you have time (#/words/all, "Review all words" in Progress → Words) ----------
  // Rounds of up to 20 words, the ones you reviewed longest ago first: you can stop after any question, and the next time
  // starts with the others.
  function allWords(el) {
    const ROUND = 20, list = App.myWords.longestAgo(), plural = (n, one, more) => n + ' ' + (n === 1 ? one : more);
    let at = 0, asked = 0, knew = 0, bare = 0, away = 0, noAI = !App.ai.url(), left = false;
    App.onLeave(() => { left = true; });
    const size = () => { const n = list.length - at; return Math.ceil(n / Math.ceil(n / ROUND)); };     // 45 words: 15, 15, 15
    const total = () => list.length - bare - away;
    const back = '<a class="btn" href="#/progress/words">Back to my word bank</a>';
    const note = missed => (at < list.length ? asked + ' of ' + total() + ' words done.' : asked === 1 ? 'That was your only word.'
      : 'That was all ' + asked + ' words. You knew ' + (knew === asked ? 'them all.' : knew + ' of them.')) +
      (missed || (at >= list.length && knew < asked) ? ' The ones you missed will come back tomorrow.' : '') +
      (at < list.length ? ' If you stop, the next time starts with the others.' : '') +
      (bare ? ' ' + plural(bare, 'word has', 'words have') + ' no meaning yet, so ' + (bare === 1 ? 'it wasn’t' : 'they weren’t') + ' asked.' : '');
    const round = () => {
      const n = size(), keys = list.slice(at, at + n).map(x => x.key);
      const now = () => { const by = new Map(App.myWords.review().map(x => [x.key, x])); return keys.map(k => by.get(k)).filter(Boolean); };
      const need = noAI ? [] : now().filter(x => !x.uz && !x.en);
      if (need.length) {
        el.innerHTML = meaningsHTML;
        App.myWords.addMeanings(need).then(got => { if (left) return; if (!got) noAI = true; ask(n, now()); });
      } else ask(n, now());
    };
    const ask = (n, words) => {
      const qs = App.wordQuiz(words, words.length), before = asked;
      at += n; bare += words.length - qs.length; away += n - words.length;
      if (!qs.length && at < list.length) { round(); return; }
      if (!qs.length) {
        el.innerHTML = '<div class="page narrow"><header class="page-head"><h1>All your words</h1></header><section class="card"><p>' + (asked ? note()
          : 'Your words have no meanings yet, so they can’t be asked. They get them from the AI checker: see Settings.') + '</p>' + back + '</section></div>';
        return;
      }
      App.runQuiz(el, {
        title: 'All your words', questions: qs, before, total: total(), note,
        onAnswer: (x, right) => App.myWords.mark(x.key, right),
        onEnd: score => {
          App.save(); asked += qs.length; knew += score;
          return at < list.length ? '<button class="btn" id="moreWords">' + (size() === 1 ? 'Next word' : 'Next ' + size() + ' words') + '</button><a class="btn ghost" href="#/progress/words">Stop for now</a>' : back;
        },
        afterEnd: box => { const b = App.$('#moreWords', box); if (b) b.onclick = round; }
      });
    };
    round();
  }
  // the synonyms from each test's analysis, reviewed on their own (Progress → Words)
  App.views.synonyms = function (el) {
    const due = App.words.due().slice(0, 10);
    if (!due.length) {
      el.innerHTML = '<div class="page narrow"><header class="page-head"><h1>No synonyms to review</h1></header><section class="card"><p>The synonyms from each Reading and Listening analysis come back after 1, 2, 4, 7, 15 and 30 days.</p><a class="btn ghost" href="#/progress/words">See all your words</a></section></div>';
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
        (x.uz ? ': <span lang="uz">' + esc(x.uz) + '</span>' : '') + '</span>' + (x.en ? '<small class="muted ex-en">' + esc(x.en) + '</small>' : '') +
        (snip ? '<small class="ex-ctx">“' + (m ? mark(snip) : esc(snip)) + '”</small>' : '') + '</span>';
      return { pair: x, right, ask, explain, options: App.shuffle([right].concat(kind === 'meaning' ? badMeanings : badWords())) };
    }).filter(Boolean);
  };

  // A multiple-choice quiz, one question at a time, used by the warm-up and the review flow.
  App.runQuiz = (el, o) => {
    // o.questions: questions made already (the word warm-up); o.pairs: synonym pairs, made into questions here
    // o.before, o.total: it is one round of a longer review, so the count goes on; o.note(missed): the line at the end
    const before = o.before || 0;
    const qs = o.questions || App.makeQuiz(o.pairs, o.max || o.pairs.length);
    const marks = [];      // right or wrong, one for each question answered: the numbered boxes over the question
    let i = 0, score = 0, wait = 0;
    const next = () => { wait = 0; i++; show(); };
    // you leave while an answer is still shown: the quiz must not come back over the page you opened,
    // and when it was the last question, the quiz is done all the same
    App.onLeave(() => { if (!wait) return; clearTimeout(wait); wait = 0; if (i === qs.length - 1) o.onEnd(score, qs.length); });
    // fetch the Uzbek for the answers now, so it is there when each answer is shown
    if (!o.questions && App.uz.linesOn() && App.ai.url()) {
      const need = [];
      qs.forEach(x => { if (!x.pair.uq) need.push({ text: x.pair.q }); if (!x.pair.up) need.push({ text: x.pair.p }); });
      if (need.length) App.uz.fetch(need).catch(() => {});
    }
    // (o.inside: it is a step of another page, which has its own heading)
    const frame = body => '<div class="quiz' + (o.inside ? '' : ' page narrow') + '">' + (o.inside ? '<h2>' + esc(o.title) + '</h2>' : '<header class="page-head"><h1>' + esc(o.title) + '</h1></header>') + '<section class="card paper">' + body + '</section></div>';
    const show = () => {
      if (i >= qs.length) {
        const extra = o.onEnd(score, qs.length) || '';
        el.innerHTML = frame('<p class="score-big">' + score + ' / ' + qs.length + '</p>' + App.tiles(qs.length, k => marks[k] ? 'ok' : 'no', qs.map((x, k) => before + k + 1)) + '<p>' +
          (o.note ? o.note(qs.length - score) : score === qs.length ? 'Perfect. These words will come back later to make them stick.' : 'The ones you missed will come back tomorrow.') + '</p><div class="row wrap">' + extra + '</div>');
        if (o.afterEnd) o.afterEnd(el);
        return;
      }
      const q = qs[i];
      el.innerHTML = frame('<p class="facts small">' + (before + i + 1) + ' of ' + (o.total || qs.length) + '</p>' +
        App.tiles(qs.length, k => k < i ? (marks[k] ? 'ok' : 'no') : k === i ? 'cur' : '', qs.map((x, k) => before + k + 1)) +
        '<h2 class="ask">' + q.ask + '</h2><div class="answers">' + q.options.map(opt => '<button class="answer" data-v="' + esc(opt) + '">' + esc(opt) + '</button>').join('') + '</div><p class="explain" hidden></p>');
      App.$$('.answer', el).forEach(b => b.onclick = () => {
        const right = App.norm(b.dataset.v) === App.norm(q.right);
        if (right) score++;
        marks[i] = right;
        if (o.onAnswer) { o.onAnswer(q.pair, right); App.save(); }     // each answer is kept at once, also when you stop halfway
        App.$$('.answer', el).forEach(x => { x.disabled = true; if (App.norm(x.dataset.v) === App.norm(q.right)) x.classList.add('right'); });
        if (!right) b.classList.add('wrong');
        const ex = App.$('.explain', el);
        ex.hidden = false;
        ex.innerHTML = (right ? App.tick : App.cross) + ' ' + (q.explain || '<span class="ex-pair"><span><b>' + esc(q.pair.q) + '</b>' + App.uz.line(q.pair.q, q.pair.uq) + '</span> = ' +
          '<span><b>' + esc(q.pair.p) + '</b>' + App.uz.line(q.pair.p, q.pair.up) + '</span></span>');
        App.uz.fill(ex);
        // (a word with its meaning and sentence takes a little longer to read)
        wait = setTimeout(next, q.explain ? (right ? 2000 : 3600) : right ? (App.uz.linesOn() ? 1300 : 900) : 2200);
      });
    };
    show();
  };
})();
