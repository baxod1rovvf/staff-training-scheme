// Progress: estimated bands, trends, accuracy by question type, the mistake notebook, your word bank and synonyms,
// the writing history and the speaking archive.
(function () {
  const App = window.App, esc = App.esc;
  const TABS = [['overview', 'Overview'], ['mistakes', 'Mistake notebook'], ['words', 'Words'], ['writing', 'Writing'], ['speaking', 'Speaking']];
  const bandOf = a => a.skill === 'reading' || a.skill === 'listening' ? a.band : a.ai ? a.ai.band : 0;
  const title = a => (App.getTest(a.testId) || { title: '(deleted test)' }).title;
  const when = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  App.estimate = skill => {
    const bands = App.counted(skill).map(bandOf).filter(b => b > 0).slice(-3);
    if (!bands.length) return 0;
    return Math.round(bands.reduce((x, y) => x + y, 0) / bands.length * 2) / 2;
  };
  function overallBand(bs) {
    if (bs.some(b => !b)) return 0;
    const avg = bs.reduce((x, y) => x + y, 0) / 4, w = Math.floor(avg), r = avg - w;
    return r >= 0.75 ? w + 1 : r >= 0.25 ? w + 0.5 : w;
  }

  App.views.progress = function (el, params) {
    const tab = TABS.some(t => t[0] === params[0]) ? params[0] : 'overview';
    el.innerHTML = '<div class="page wide progress"><header class="page-head"><h1>Progress</h1></header><nav class="subtabs">' +
      TABS.map(t => '<a href="#/progress/' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' + t[1] + '</a>').join('') + '</nav><div id="pbody"></div></div>';
    ({ overview, mistakes, words, writing, speaking })[tab](App.$('#pbody', el));
  };

  function overview(box) {
    const s = App.state, skills = ['listening', 'reading', 'writing', 'speaking'];
    const est = skills.map(App.estimate), all = overallBand(est), target = s.settings.targetBand;
    const daysLeft = s.settings.examDate ? App.daysBetween(App.today(), s.settings.examDate) : null;

    // this week vs last week
    const bank = App.myWords ? App.myWords.review() : [];
    const week = off => {
      const keys = Array.from({ length: 7 }, (_, i) => App.addDays(App.today(), -i - off));
      const from = App.parseKey(keys[6]).getTime(), to = App.parseKey(keys[0]).getTime() + 86400000;
      const atts = Object.values(s.attempts).filter(a => a.finishedAt >= from && a.finishedAt < to);
      return {
        days: keys.filter(k => App.plan.isComplete(s.days[k])).length,
        tasks: atts.length,
        // the words you added to your word bank (from articles) that week
        words: bank.filter(w => (w.added || w.at) >= from && (w.added || w.at) < to).length
      };
    };
    const tw = week(0), lw = week(7);
    const diff = (a, b) => a === b ? '' : ' <small class="' + (a > b ? 'up' : 'down') + '">' + (a > b ? 'up ' : 'down ') + Math.abs(a - b) + '</small>';

    // accuracy by question type
    const types = {};
    Object.values(s.attempts).filter(a => a.results).forEach(a => Object.values(a.results).forEach(r => {
      const k = App.skillName[a.skill] + ': ' + r.type; types[k] = types[k] || { ok: 0, n: 0 }; types[k].n++; if (r.ok) types[k].ok++;
    }));
    const typeRows = Object.keys(types).map(k => ({ k, pct: Math.round(types[k].ok / types[k].n * 100), n: types[k].n })).sort((a, b) => a.pct - b.pct);
    // mistake reasons
    const reasons = {};
    Object.values(s.attempts).forEach(a => a.review && a.review.reasons && Object.values(a.review.reasons).forEach(r => { if (r) reasons[r] = (reasons[r] || 0) + 1; }));
    const reasonRows = Object.keys(reasons).sort((a, b) => reasons[b] - reasons[a]);

    box.innerHTML =
      // four lanes of one pool: water up to each band, a line at the target
      '<section class="bands"><div class="bandcard overall"><b>' + App.bandText(all) + '</b><span>Overall estimate<small>target ' + App.bandText(target) + (daysLeft != null && daysLeft >= 0 ? ', ' + daysLeft + ' days left' : '') + '</small></span></div>' +
      '<div class="lanes">' + skills.map((sk, i) => '<div class="bandcard"><span>' + App.skillName[sk] + '</span><b>' + App.bandText(est[i]) + '</b></div>').join('') + App.lanes(est, true) + '</div></section>' +
      '<div id="remark"></div>' +
      '<p class="small muted">Estimates use your last 3 results in each skill, without the extra tasks. Reading and Listening are scaled from one passage/part to the 40-question band table.</p>' +
      '<section class="week"><h2>This week</h2><div class="weekstats"><div><b>' + tw.days + '</b> / 7' + diff(tw.days, lw.days) + '<span>full days</span></div><div><b>' + tw.tasks + '</b>' + diff(tw.tasks, lw.tasks) + '<span>tasks done</span></div><div><b>' + tw.words + '</b>' + diff(tw.words, lw.words) + '<span>new words</span></div><div><b>' + bank.filter(w => w.box >= 3).length + '</b><span>words learned (right 3 times in a row)</span></div></div></section>' +
      '<section class="trends">' + skills.map(sk => '<div><h2>' + App.skillName[sk] + '</h2>' + App.trendSVG(App.counted(sk).filter(a => bandOf(a) > 0).slice(-12).map(a => ({ label: when(a.finishedAt) + ', ' + title(a), band: bandOf(a) })), target) + '</div>').join('') + '</section>' +
      '<div class="cols halves"><section><h2>Accuracy by question type</h2>' + (typeRows.length ? '<ul class="hbars">' + typeRows.map((r, i) => '<li><span>' + esc(r.k) + ' <small class="muted">(' + r.n + ')</small></span><div class="hbar"><i style="width:' + r.pct + '%" class="' + (i === 0 && typeRows.length > 1 ? 'weak' : '') + '"></i></div><b>' + r.pct + '%</b></li>').join('') + '</ul>' + (typeRows.length > 1 ? '<p class="small">Weakest: <b>' + esc(typeRows[0].k) + '</b>. Practise this type next.</p>' : '') : '<p class="muted small">Finish a Reading or Listening test to see this.</p>') + '</section>' +
      '<section><h2>Why you lose marks</h2>' + (reasonRows.length ? '<ul class="hbars">' + reasonRows.map(r => '<li><span>' + App.curly(r) + '</span><div class="hbar"><i style="width:' + (reasons[r] / reasons[reasonRows[0]] * 100) + '%"></i></div><b>' + reasons[r] + '</b></li>').join('') + '</ul>' : '<p class="muted small">After a test, tag each mistake with a reason (“Missed the paraphrase”, “Not Given trap”…). The most common ones show up here.</p>') + '</section></div>';
    App.remark.box(App.$('#remark', box), ['writing', 'speaking'], () => overview(box));
    App.water(App.$('.lanes .pool', box));
  }

  function mistakes(box) {
    const s = App.state, rows = [];
    const stubs = new Set();
    Object.values(s.attempts).filter(a => a.results).sort((a, b) => b.finishedAt - a.finishedAt).forEach(a => {
      const test = App.getTest(a.testId); if (!test) return;
      if (App.isStub(test)) stubs.add(test.id);
      const full = App.withAnalysis(App.partView(test, a.parts)), byN = {};
      App.questionsOf(full).forEach(q => { byN[q.n] = q; });
      Object.keys(a.results).map(Number).sort((x, y) => x - y).forEach(n => {
        const r = a.results[n], q = byN[n] || { n, text: r.text || '', answer: r.answer || '' };
        if (r && !r.ok) rows.push({ a, test, q: Object.assign({}, q, { answer: r.answer || q.answer }), r, reason: (a.review && a.review.reasons || {})[n] || '' });
      });
    });
    // the sentences live in the test files: load them, then draw again
    if (stubs.size && !box.dataset.loading) {
      box.dataset.loading = '1';
      Promise.all(Array.from(stubs).map(id => App.loadTest(id).catch(() => null))).then(() => { if (box.isConnected) mistakes(box); });
    }
    const f = box.dataset.filter || '';
    const reasons = Array.from(new Set(rows.map(x => x.reason).filter(Boolean)));
    const shown = rows.filter(x => !f || x.a.skill === f || x.reason === f);
    box.innerHTML = rows.length ? '<div class="row wrap filters"><button class="chipbtn' + (!f ? ' on' : '') + '" data-f="">All (' + rows.length + ')</button><button class="chipbtn' + (f === 'reading' ? ' on' : '') + '" data-f="reading">Reading</button><button class="chipbtn' + (f === 'listening' ? ' on' : '') + '" data-f="listening">Listening</button>' +
      reasons.map(r => '<button class="chipbtn' + (f === r ? ' on' : '') + '" data-f="' + esc(r) + '">' + App.curly(r) + '</button>').join('') + '</div>' +
      '<ul class="notebook">' + shown.map(x => '<li><div class="nb-mine"><p class="nb-q">' + App.qLabel(x.q) + '</p>' +
        '<p>You: <s>' + esc(x.r.given || 'empty') + '</s><br>Answer: <b>' + esc(String(x.q.answer).split('|')[0]) + '</b></p>' + (x.reason ? '<p class="tag">' + App.curly(x.reason) + '</p>' : '') + '</div>' +
        '<div>' + (x.q.evidence ? '<blockquote>' + esc(x.q.evidence) + '</blockquote>' : '') +
        '<p class="facts small"><span>' + App.skillName[x.a.skill] + ': ' + esc(x.test.title) + ', Q' + x.q.n + '</span> <span>' + esc(x.r.type) + '</span> <span>' + when(x.a.finishedAt) + '</span> <a class="link small" href="#/attempt/' + x.a.id + '">Open the analysis</a></p></div></li>').join('') + '</ul>'
      : '<p class="muted">No mistakes saved yet. Every wrong Reading and Listening answer lands here with the sentence that holds the answer.</p>';
    App.$$('[data-f]', box).forEach(b => b.onclick = () => { box.dataset.filter = b.dataset.f; mistakes(box); });
  }

  // your word bank: the words you collected from articles, by article, and the ones you saved anywhere else ("Saved from
  // your practice"). They come to the daily warm-up, and the ones from the article you read today are on the screen when
  // you speak and write on its subject.
  function artWords() {
    const arts = App.myWords ? App.myWords.all() : [], due = App.myWords ? App.myWords.due() : [];
    return '<section class="card art-bank"><div class="row between"><h2>My word bank <small class="muted">' + App.myWords.review().length + '</small></h2>' +
      (arts.length ? '<div class="row wrap">' + (due.length ? '<a class="btn small" href="#/words">Review ' + Math.min(10, due.length) + ' due</a>' : '<span class="small muted">Nothing due today</span>') +
        '<a class="btn ghost small" href="#/words/all">Review all words</a></div>' : '') + '</div>' +
      (arts.length ? '<p class="small muted">They come to the daily word warm-up: the day after you add one, then after 1, 2, 4, 7, 15 and 30 days. When you have time, review them all: a word you miss comes back tomorrow.</p>' : '') + (arts.length ? arts.map(x =>
      '<div class="art-bank-item"><div class="row between">' + (x.own ? '<h3>' + esc(x.title) + '</h3>'
        : '<h3><a href="' + esc(x.href) + '">' + esc(x.title) + '</a></h3>' + (x.talk ? '<span class="small muted">podcast</span>' : x.nine ? '<span class="small muted">band 9 essay</span>' : '<a class="link small" href="#/articles/' + esc(x.id) + '/words">Practise</a>')) + '</div>' +
      '<ul class="mywords">' + x.words.map(w => '<li><b>' + esc(w.w) + '</b>' + (w.uz ? '<span lang="uz">' + esc(w.uz) + '</span>' : '') +
        '<button class="link small" data-unmine="' + esc(x.id) + '" data-w="' + esc(w.w) + '" aria-label="Remove “' + esc(w.w) + '”">×</button></li>').join('') + '</ul></div>').join('')
      : '<p class="muted small">Select or double-tap a word you want to learn on any page and press <b>+ Add to my word bank</b>, or press <b>+ Save</b> next to the AI’s better words. The words from the article you read today are on the screen in speaking (Parts 2 and 3) and Writing Task 2.</p>') + '</section>';
  }
  function words(box) {
    const all = App.words.all(), due = App.words.due();
    box.innerHTML = artWords() + '<section class="card"><div class="row between"><h2>Synonyms from your tests <small class="muted">' + all.length + '</small></h2>' + (due.length ? '<a class="btn small" href="#/synonyms">Review ' + Math.min(10, due.length) + ' due</a>' : '<span class="small muted">Nothing due today</span>') + '</div>' +
      (all.length ? '<div class="table-wrap"><table class="syn"><thead><tr><th>Question word</th><th></th><th>Passage word</th><th>Strength</th><th>Next</th></tr></thead><tbody>' +
        all.map(w => '<tr><td>' + esc(w.q) + App.uz.line(w.q, w.uq) + '</td><td class="eq">=</td><td><b>' + esc(w.p) + '</b>' + App.uz.line(w.p, w.up) + '</td><td><span class="dots" title="level ' + w.box + ' of 5">' + [0, 1, 2, 3, 4].map(i => '<i class="' + (i < w.box ? 'on' : '') + '"></i>').join('') + '</span></td><td class="small">' + (w.due <= App.today() ? 'today' : App.niceDate(w.due, { day: 'numeric', month: 'short' })) + '</td></tr>').join('') + '</tbody></table></div>'
        : '<p class="muted small">Synonyms from each test’s analysis come here.</p>') + '</section>';
    // keep the Uzbek on the words themselves too, so it syncs to your other devices
    App.uz.fill(box).then(() => {
      let changed = false;
      all.forEach(w => {
        const a = !w.uq && App.uz.get(w.q), b = !w.up && App.uz.get(w.p);
        if (a) { w.uq = a.uz; changed = true; }
        if (b) { w.up = b.uz; changed = true; }
      });
      if (changed) App.save(true);
    });
    App.$$('[data-unmine]', box).forEach(b => b.onclick = () => { App.myWords.remove(b.dataset.unmine, b.dataset.w); words(box); });
  }

  function writing(box) {
    const list = App.attemptsBySkill('writing').reverse();
    box.innerHTML = '<div id="remark"></div>' + (list.length ? '<ul class="history">' + list.map(a => { const t = App.getTest(a.testId) || {}; return '<li><a class="hrow" href="#/attempt/' + a.id + '"><b>' + esc(t.title || '(deleted)') + '</b><span class="facts small"><span>' + (a.extra ? 'Rewrite, ' : '') + 'Task ' + (t.task || '?') + '</span> <span>' + a.words + ' words</span> <span>' + when(a.finishedAt) + '</span></span><span class="bandpill">' + (a.ai ? App.bandText(a.ai.band) : '–') + '</span></a></li>'; }).join('') + '</ul>'
      : '<p class="muted">Your essays and their AI checks will be listed here.</p>');
    App.remark.box(App.$('#remark', box), ['writing'], () => writing(box));
  }

  function speaking(box) {
    const list = App.attemptsBySkill('speaking').reverse();
    box.innerHTML = '<div id="remark"></div>' + (list.length ? '<p class="small muted">Listen to an old recording next to a new one: it’s the clearest way to hear your progress. Recordings stay on the device you used.</p><ul class="history">' + list.map(a => {
      const t = App.getTest(a.testId) || {}, first = (a.answers || []).find(x => x.clip);
      return '<li class="hrow"><b><a href="#/attempt/' + a.id + '">' + esc(t.title || '(deleted)') + '</a></b><span class="facts small"><span>' + (a.exam ? 'Full test' : a.extra ? 'On a band 9 essay' : 'Part ' + (t.part || '?')) + '</span> <span>' + when(a.finishedAt) + '</span></span>' + (first ? '<audio controls data-clip="' + esc(first.clip) + '"></audio>' : '<span></span>') + '<span class="bandpill">' + (a.ai ? App.bandText(a.ai.band) : '–') + '</span></li>';
    }).join('') + '</ul>' : '<p class="muted">Your speaking recordings will be kept here, so you can compare month 1 with month 3.</p>');
    App.remark.box(App.$('#remark', box), ['speaking'], () => speaking(box));
    App.$$('audio[data-clip]', box).forEach(au => App.clips.get(au.dataset.clip).then(b => { if (b) au.src = URL.createObjectURL(b); else au.remove(); }).catch(() => au.remove()));
  }
})();
