// Writing: the task with a timer and a word counter → the AI check (band per criterion, mistakes, better words, tips,
// your essay one band higher) → the model answer. Without the AI, a self-check list against the band descriptors.
(function () {
  const App = window.App, esc = App.esc;
  const CHECK = {
    1: ['I wrote an overview (the main trends), usually starting “Overall, …”', 'I compared the key features, not every number', 'My numbers are accurate, with units', 'No opinions or reasons that are not in the chart', 'Paragraphs: intro, overview, 2 detail paragraphs', 'I used a range of comparison language', '150+ words, in about 20 minutes'],
    2: ['I answered every part of the question', 'My position is clear in the intro and the conclusion', 'Each body paragraph has one main idea, explained and supported with an example', 'I used linking words naturally (not at the start of every sentence)', 'I avoided repeating the same words', 'I used some complex sentences correctly', '250+ words, in about 40 minutes']
  };

  const weakHTML = t => t.split(/\n\s*\n/).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join('');

  App.writingTest = function (el, test) {
    const a = App.openAttempt(test, { text: '' });
    const limit = (test.minutes || (test.task === 1 ? 20 : 40)) * 60, min = test.task === 1 ? 150 : 250;
    // Task 1 (a chart): the Task 1 structures, ticked as you use them. Task 2 on your article's subject: the words you
    // collected from the article (your word bank), ticked as you use them.
    // An extra task (js/views/extra.js): a weak text to write again, and your word bank, ticked as you use it.
    const weak = test.extra === 'rw' ? test.weak || '' : '', bank = weak ? App.bankPick(weak) : [], kind = test.task === 1 ? 'report' : 'essay';
    const t1 = test.task === 1 && App.task1 && !weak, fromArt = !t1 && !!test.kit && !!App.topic && !!App.myWords;
    const artList = () => fromArt ? App.myWords.list(test.kit) : [];
    const noWords = fromArt && !artList().length ? '<p class="kit-note muted small">You haven’t added any words from the article to your word bank. <a href="#/articles/' + esc(test.kit) + '">Open the article</a>, select the words you want to use and press <b>+ Add to my word bank</b>. They will be here.</p>' : '';
    App.focusMode();
    App.guard('Leave the writing? Your text is saved and you can continue later.');
    el.innerHTML = '<div class="exam writing">' +
      App.examBar(test, App.testFacts(test), '<button class="btn" id="finish">Finish &amp; check</button>', true) +
      '<div class="tabs mobile-only"><button class="on" data-pane="passage">' + (weak ? 'The weak ' + kind : 'Task') + '</button><button data-pane="qs">My answer</button></div>' +
      '<div class="split"><article class="passage task-prompt"><h2>Writing Task ' + test.task + '</h2><p class="prompt">' + esc(test.prompt).replace(/\n/g, '<br>') + '</p>' +
      (test.chart ? App.chartSVG(test.chart) : '') + (test.image ? '<img class="task-img" src="' + esc(test.image) + '" alt="The task picture">' : '') + (fromArt ? App.topic.chips(artList(), a.text) || noWords : '') + (t1 ? App.task1.boxHTML(a.text) : '') +
      (weak ? '<section class="weak"><div class="row between"><h3>The weak ' + kind + ', band ' + App.bandText(App.essays.byId(test.id.slice(3)).band) + '</h3>' + (App.extra.canSwap('rw', test.id.slice(3)) ? '<button class="link small" id="weakOther">Another one</button>' : '') + '</div>' + weakHTML(weak) + '</section>' : '') + '</article>' +
      // the pool under the page fills up to the number of words the task asks for
      '<aside class="questions editor' + (weak ? ' with-bank' : '') + '">' + (weak ? App.extra.bankHTML(bank, a.text) : '') + '<label class="field">' + (weak ? 'Write it again, better' : 'Your answer') + '<textarea id="essay" spellcheck="false" autocapitalize="sentences">' + esc(a.text) + '</textarea></label>' +
      '<span class="pool words" aria-hidden="true"><i></i></span><div class="row between small"><span id="wc"></span><span class="muted">Spell-check is off, like in the exam.</span></div></aside></div></div>';
    App.$$('.tabs button', el).forEach(b => b.onclick = () => { App.$$('.tabs button', el).forEach(x => x.classList.toggle('on', x === b)); el.querySelector('.split').dataset.pane = b.dataset.pane; });
    const swap = App.$('#weakOther', el);
    if (swap) swap.onclick = () => {
      if (App.wordCount(a.text || '') && !confirm('Take another text? What you wrote for this one is saved.')) return;
      App.guardMsg = null;
      App.go('#/test/rw-' + App.extra.another('rw'));
    };
    // today's planned writing opened before your article's task was ready: say why, and where it is once it's ready
    const day = App.plan.today(), planned = !test.kit && App.topic && !day.rest && !day.done.writing && day.tasks.some(t => t.skill === 'writing' && t.testId === test.id);
    if (planned) {
      const note = document.createElement('div');
      note.id = 'kitNote'; note.setAttribute('aria-live', 'polite');
      App.$('.task-prompt', el).prepend(note);
      const draw = () => {
        const s = App.topic.state(), title = s.l ? '“' + esc(s.l.title || 'your article') + '”' : '', kt = App.topic.writingTest(test.task);
        note.innerHTML = kt ? '<p class="kit-note">Today’s writing is on the subject of ' + title + ' now. <a href="#/test/' + esc(kt.id) + '">Open it</a></p>'
          : s.s === 'busy' || (s.s === 'missing' && !(ready && !App.articles.byId(s.l.id))) ? '<p class="kit-note"><span class="spinner"></span> Making today’s writing task from ' + title + '… (about half a minute)</p>'
          : s.s === 'error' ? '<p class="kit-note warnc">Could not make a writing task from ' + title + ': ' + esc(s.error) + ' <button class="link small" id="kitRetry">Try again</button></p>'
          : s.s === 'none' ? '<p class="kit-note muted small">Read today’s article and press <b>I’ve read it</b>. Then today’s writing is on its subject.</p>' : '';
        const rt = App.$('#kitRetry', note);
        if (rt) rt.onclick = () => App.topic.make(s.l.id);
      };
      let ready = false;
      draw();
      App.onLeave(App.topic.onChange(() => { if (document.body.contains(note)) draw(); }));
      if (App.articles) App.articles.ready().then(() => { ready = true; const s = App.topic.state(); if (s.s === 'missing') App.topic.ensure(s.l.id); if (document.body.contains(note)) draw(); });
    }
    const ta = App.$('#essay', el), wc = App.$('#wc', el), dry = App.$('.editor .pool i', el);
    const count = () => {
      const n = App.wordCount(ta.value);
      wc.innerHTML = '<b>' + n + '</b> words' + (n < min ? ', ' + (min - n) + ' to go' : ' ' + App.tick); wc.classList.toggle('good', n >= min);
      dry.style.setProperty('--to', Math.min(100, n / min * 100) + '%');
      return n;
    };
    count();
    ta.oninput = () => { a.text = ta.value; count(); if (fromArt) App.topic.mark(el, artList(), ta.value); if (weak) App.extra.bankMark(el, bank, ta.value); if (t1) App.task1.mark(el, ta.value); App.save(true); };
    const tEl = App.$('#timer', el);
    const tick = () => { const left = limit - a.elapsed; tEl.textContent = left >= 0 ? App.fmtTime(left) : '+' + App.fmtTime(-left) + ' over'; tEl.classList.toggle('low', left < 180); };
    tick();
    const iv = setInterval(() => { a.elapsed++; tick(); if (a.elapsed % 10 === 0) App.save(true); }, 1000);
    App.onLeave(() => { clearInterval(iv); App.save(true); });
    App.$('#finish', el).onclick = () => {
      const n = count();
      if (n < 20) { App.toast('Write a bit more first'); return; }
      if (n < min && !confirm('You have ' + n + ' words and the minimum is ' + min + '. In the exam this loses marks. Finish anyway?')) return;
      Object.assign(a, { text: ta.value, words: n, finishedAt: Date.now(), overTime: a.elapsed > limit });
      if (fromArt) a.artWords = App.topic.snapshot(test.kit);     // the words you had on the screen, kept with the try
      if (weak) { a.bank = App.topic.used(bank, ta.value).map(x => ({ w: x.w, uz: x.uz })); a.bankGoal = Math.min(App.extra.GOAL, bank.length); }
      if (!test.extra) App.plan.taskDone('writing', a.id);       // (an extra task doesn't count for the day)
      App.save();
      App.guardMsg = null;
      App.go('#/attempt/' + a.id);
    };
  };

  // ---------- the AI check ----------
  // One check of an essay at a time, also when you leave its page and come back. The new marks take the place of the old ones
  // only when they are there. → '' or what went wrong
  const running = new Map();
  function askAI(a, test) {
    if (running.has(a.id)) return running.get(a.id);
    const run = App.ai.call({ job: 'writing', task: test.task, prompt: test.prompt, chart: test.chartData || App.chartText(test.chart), text: a.text })
      .then(r => { if (!r.result || !r.result.criteria) throw new Error('The AI checker sent no marks. Try again'); return { r: r.result }; })
      .catch(e => ({ err: e.message || 'The AI check failed' }))
      .then(o => {
        running.delete(a.id);
        const A = App.state.attempts[a.id];
        if (!A || !A.finishedAt) return '';                   // removed, or opened again, meanwhile
        if (o.r) { A.ai = o.r; A.aiError = ''; } else if (!A.ai) A.aiError = o.err;
        App.save();
        return o.err || '';
      });
    running.set(a.id, run);
    return run;
  }
  // marking an essay again (js/remark.js). The fairer marking (grammar mistakes count in Grammar, not in every criterion) was
  // ready on 21 December 2026 and surely in the worker on the 22nd.
  const FAIR = { ready: Date.UTC(2026, 11, 21, 13, 34), since: Date.UTC(2026, 11, 22, 16, 10) };
  const RULE = 'It let grammar mistakes pull down all four marks, even when the ideas were good.';
  App.remark.kinds.writing = {
    noun: 'essay', unit: 'essay', from: '', always: true, sorts: true,
    // (a Task 1 report that was not checked step by step yet)
    steps: a => { const t = App.getTest(a.testId); return !!t && t.task === 1; },
    doing: 'reading your essay again',
    old: a => a.finishedAt < FAIR.since,
    why: list => (list.some(a => a.finishedAt < FAIR.ready) ? 'marked by the old checker. ' : 'perhaps marked by the old checker. ') + RULE,
    line: a => (a.finishedAt < FAIR.ready ? 'These marks are from the old checker. ' : 'These marks may be from the old checker. ') + RULE,
    async run(a) {
      const was = a.ai.band, why = await askAI(a, await App.loadTest(a.testId)), A = App.state.attempts[a.id];
      if (!why && A && A.ai) { A.oldBand = was; A.remarkedAt = Date.now(); App.save(); }
      return why;
    }
  };

  App.writingResult = function (el, test, a) {
    const min = test.task === 1 ? 150 : 250;
    // your words from the article: the copy kept with the try (an older try: the words the AI picked then)
    const artWords = () => {
      if (a.artWords) return a.artWords;
      const k = test.kit && App.topic ? App.topic.kit(test.kit) : null;
      return k && Array.isArray(k.words) ? k.words : [];
    };
    a.selfCheck = a.selfCheck || {};
    const render = () => {
      const ai = a.ai, aiOn = !!App.ai.url();
      let aiBox;
      if (ai) aiBox = App.feedbackHTML(ai, App.remark.line(a));
      else if (running.has(a.id)) aiBox = '<div class="card loading"><span class="spinner"></span> The AI examiner is reading your answer… (usually under a minute)</div>';
      else aiBox = '<div class="card"><h2>AI check</h2><p class="muted">' + (a.aiError ? esc(a.aiError) : aiOn ? 'Not checked yet.' : 'The AI checker is not set up yet. Set it up in Settings.') + '</p>' + (aiOn ? '<button class="btn" id="check">Check with AI</button>' : '<a class="btn ghost" href="#/settings">Settings</a>') + '</div>';
      // (checked step by step: your answer comes last on its side and stays in sight, because the steps quote it)
      const steps = !!(ai && ai.checks && App.task1), answer = '<details class="card' + (steps ? ' stays' : '') + '" open><summary><h2>Your answer</h2></summary><div class="essay">' + esc(a.text).replace(/\n/g, '<br>') + '</div></details>';
      el.innerHTML = '<div class="page wide wresult">' +
        '<header class="page-head"><h1>' + esc(test.title) + '</h1><p class="facts"><span>Writing Task ' + test.task + ' analysis' + (a.extra ? ', a weak ' + (test.task === 1 ? 'report' : 'essay') + ' written again' : '') + '</span> <span>' +
        a.words + ' words' + (a.words < min ? ' (minimum ' + min + ')' : '') + '</span> <span>' + App.fmtTime(a.elapsed || 0) + (a.overTime ? ', over time' : '') + '</span> <span>' + new Date(a.finishedAt).toLocaleDateString('en-GB') + '</span></p><p class="undo-line">' + App.undoButton(a) + '</p></header>' +
        '<div class="cols' + (steps ? ' beside' : '') + '"><div>' + aiBox +
        '<details class="card"' + (ai ? '' : ' open') + '><summary><h2>Self-check</h2></summary><ul class="checklist">' + CHECK[test.task].map((t, i) => '<li><label><input type="checkbox" data-c="' + i + '"' + (a.selfCheck[i] ? ' checked' : '') + '> ' + esc(t) + '</label></li>').join('') + '</ul></details></div>' +
        '<div>' + (a.extra ? App.extra.bankUsedHTML(a) : test.task === 1 && App.task1 ? App.task1.usedHTML(a.text) : test.kit && App.topic ? App.topic.usedHTML(artWords(), a.text, test.kit) : '') + (steps ? '' : answer) +
        '<details class="card"><summary><h2>The task</h2></summary><p>' + esc(test.prompt).replace(/\n/g, '<br>') + '</p>' + (test.chart ? App.chartSVG(test.chart) : '') + (test.image ? '<img class="task-img" src="' + esc(test.image) + '" alt="The task picture">' : '') + '</details>' +
        (test.weak ? '<details class="card"><summary><h2>The weak ' + (test.task === 1 ? 'report' : 'essay') + '</h2></summary><div class="essay">' + weakHTML(test.weak) + '</div></details>' : '') +
        (test.model ? '<details class="card"><summary><h2>Model answer</h2></summary><div class="essay">' + esc(test.model).replace(/\n/g, '<br>') + '</div></details>' : '') +
        (test.phrases && test.phrases.length ? '<section class="card"><h2>Useful phrases</h2><ul class="phrases">' + test.phrases.map(p => '<li><span>' + esc(p) + '</span>' + App.saveBtn(p) + '</li>').join('') + '</ul></section>' : '') +
        (steps ? answer : '') + '</div></div>' + (steps ? App.task1.restHTML(ai, a.text) : '') + '<div class="row center"><a class="btn" href="#/today">Back to Today</a><button class="btn ghost" id="again">Write this task again</button></div></div>';
      App.$$('[data-c]', el).forEach(c => c.onchange = () => { a.selfCheck[c.dataset.c] = c.checked; App.save(); });
      const b = App.$('#check', el);
      if (b) b.onclick = check;
      App.remark.wire(el);
      App.water(App.$('.fb-band .pool', el));
      App.$('#again', el).onclick = () => { if (confirm('Start a new try at this task? This analysis stays in your progress.')) App.go('#/test/' + test.id); };
    };
    const here = () => location.hash === '#/attempt/' + a.id && el.contains(App.$('.wresult', el));
    const check = () => { const run = askAI(a, test); render(); run.then(() => { if (here()) render(); }); };
    if (!a.ai && !a.aiError && App.ai.url()) check(); else render();
    // drawn again only when something about this essay changed (another one may be marked meanwhile)
    let shown = App.remark.line(a);
    App.remark.onChange(() => { const now = App.remark.line(a); if (now !== shown && here()) { shown = now; render(); } });
  };
})();
