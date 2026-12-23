// Writing: the task with a timer and a word counter → the AI check (band per criterion, mistakes, better words, tips,
// your essay one band higher) → the model answer. Without the AI, a self-check list against the band descriptors.
(function () {
  const App = window.App, esc = App.esc;
  const CHECK = {
    1: ['I wrote an overview (the main trends) — usually starting “Overall, …”', 'I compared the key features, not every number', 'My numbers are accurate, with units', 'No opinions or reasons that are not in the chart', 'Paragraphs: intro · overview · 2 detail paragraphs', 'I used a range of comparison language', '150+ words, in about 20 minutes'],
    2: ['I answered every part of the question', 'My position is clear in the intro and the conclusion', 'Each body paragraph has one main idea, explained and supported with an example', 'I used linking words naturally (not at the start of every sentence)', 'I avoided repeating the same words', 'I used some complex sentences correctly', '250+ words, in about 40 minutes']
  };

  App.writingTest = function (el, test) {
    const a = App.openAttempt(test, { text: '' });
    const limit = (test.minutes || (test.task === 1 ? 20 : 40)) * 60, min = test.task === 1 ? 150 : 250;
    // Task 1 (a chart): the Task 1 structures, ticked as you use them. Task 2 on your article's subject: the words you
    // collected from the article (your word bank), ticked as you use them.
    const t1 = test.task === 1 && App.task1, fromArt = !t1 && !!test.kit && !!App.topic && !!App.myWords;
    const artList = () => fromArt ? App.myWords.list(test.kit) : [];
    const noWords = fromArt && !artList().length ? '<p class="kit-note muted small">You haven\'t added any words from the article to your word bank. <a href="#/articles/' + esc(test.kit) + '">Open the article</a>, select the words you want to use and press <b>+ Add to my word bank</b> — they will be here.</p>' : '';
    App.focusMode();
    App.guard('Leave the writing? Your text is saved and you can continue later.');
    el.innerHTML = '<div class="exam writing">' +
      '<header class="exam-bar"><a class="btn ghost small" href="#/today">Exit</a><div class="exam-title"><span class="eyebrow">Writing · ' + App.testSubtitle(test) + '</span><b>' + esc(test.title) + '</b></div>' +
      '<span class="timer" id="timer"></span><button class="btn" id="finish">Finish &amp; check</button></header>' +
      '<div class="tabs mobile-only"><button class="on" data-pane="passage">Task</button><button data-pane="qs">My answer</button></div>' +
      '<div class="split"><article class="passage task-prompt"><p class="eyebrow">Writing Task ' + test.task + '</p>' + esc(test.prompt).replace(/\n/g, '<br>') +
      (test.chart ? App.chartSVG(test.chart) : '') + (test.image ? '<img class="task-img" src="' + esc(test.image) + '" alt="The task picture">' : '') + (fromArt ? App.topic.chips(artList(), a.text) || noWords : '') + (t1 ? App.task1.boxHTML(a.text) : '') + '</article>' +
      '<aside class="questions editor"><textarea id="essay" spellcheck="false" autocapitalize="sentences" placeholder="Start writing here…">' + esc(a.text) + '</textarea>' +
      '<div class="row between small"><span id="wc"></span><span class="muted">Spell-check is off, like in the exam.</span></div></aside></div></div>';
    App.$$('.tabs button', el).forEach(b => b.onclick = () => { App.$$('.tabs button', el).forEach(x => x.classList.toggle('on', x === b)); el.querySelector('.split').dataset.pane = b.dataset.pane; });
    // today's planned writing opened before your article's task was ready: say why, and where it is once it's ready
    const day = App.plan.today(), planned = !test.kit && App.topic && !day.rest && !day.done.writing && day.tasks.some(t => t.skill === 'writing' && t.testId === test.id);
    if (planned) {
      const note = document.createElement('div');
      note.id = 'kitNote'; note.setAttribute('aria-live', 'polite');
      App.$('.task-prompt', el).prepend(note);
      const draw = () => {
        const s = App.topic.state(), title = s.l ? '“' + esc(s.l.title || 'your article') + '”' : '', kt = App.topic.writingTest(test.task);
        note.innerHTML = kt ? '<p class="kit-note">Today\'s writing is on the subject of ' + title + ' now. <a href="#/test/' + esc(kt.id) + '">Open it →</a></p>'
          : s.s === 'busy' || (s.s === 'missing' && !(ready && !App.articles.byId(s.l.id))) ? '<p class="kit-note"><span class="spinner"></span> Making today\'s writing task from ' + title + '… (about half a minute)</p>'
          : s.s === 'error' ? '<p class="kit-note warnc">Could not make a writing task from ' + title + ': ' + esc(s.error) + ' <button class="link small" id="kitRetry">Try again</button></p>'
          : s.s === 'none' ? '<p class="kit-note muted small">Read today\'s article and press <b>I\'ve read it</b> — then today\'s writing is on its subject.</p>' : '';
        const rt = App.$('#kitRetry', note);
        if (rt) rt.onclick = () => App.topic.make(s.l.id);
      };
      let ready = false;
      draw();
      App.onLeave(App.topic.onChange(() => { if (document.body.contains(note)) draw(); }));
      if (App.articles) App.articles.ready().then(() => { ready = true; const s = App.topic.state(); if (s.s === 'missing') App.topic.ensure(s.l.id); if (document.body.contains(note)) draw(); });
    }
    const ta = App.$('#essay', el), wc = App.$('#wc', el);
    const count = () => { const n = App.wordCount(ta.value); wc.innerHTML = '<b>' + n + '</b> words' + (n < min ? ' · ' + (min - n) + ' to go' : ' ✓'); wc.classList.toggle('good', n >= min); return n; };
    count();
    ta.oninput = () => { a.text = ta.value; count(); if (fromArt) App.topic.mark(el, artList(), ta.value); if (t1) App.task1.mark(el, ta.value); App.save(true); };
    const tEl = App.$('#timer', el);
    const tick = () => { const left = limit - a.elapsed; tEl.textContent = left >= 0 ? App.fmtTime(left) : '+' + App.fmtTime(-left) + ' over'; tEl.classList.toggle('low', left < 180); };
    tick();
    const iv = setInterval(() => { a.elapsed++; tick(); if (a.elapsed % 10 === 0) App.save(true); }, 1000);
    App.onLeave(() => { clearInterval(iv); App.save(true); });
    App.$('#finish', el).onclick = () => {
      const n = count();
      if (n < 20) { App.toast('Write a bit more first'); return; }
      if (n < min && !confirm('You have ' + n + ' words — the minimum is ' + min + '. In the exam this loses marks. Finish anyway?')) return;
      Object.assign(a, { text: ta.value, words: n, finishedAt: Date.now(), overTime: a.elapsed > limit });
      if (fromArt) a.artWords = App.topic.snapshot(test.kit);     // the words you had on the screen, kept with the try
      App.plan.taskDone('writing', a.id);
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
      .then(r => { if (!r.result || !r.result.criteria) throw new Error('The AI checker sent no marks — try again'); return { r: r.result }; })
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
    noun: 'essay', unit: 'essay', from: '', always: true,
    doing: 'reading your essay again',
    outdated: 'Your AI checker is an older version, with the old way of marking.',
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
      if (ai) aiBox = App.remark.line(a) + App.feedbackHTML(ai);
      else if (running.has(a.id)) aiBox = '<div class="card loading"><span class="spinner"></span> The AI examiner is reading your answer… (usually under a minute)</div>';
      else aiBox = '<div class="card"><h3>AI check</h3><p class="muted">' + (a.aiError ? esc(a.aiError) : aiOn ? 'Not checked yet.' : 'The AI checker is not set up yet — see Settings.') + '</p>' + (aiOn ? '<button class="btn" id="check">Check with AI</button>' : '<a class="btn ghost" href="#/settings">Settings</a>') + '</div>';
      el.innerHTML = '<div class="page wide wresult">' +
        '<header class="page-head"><div><p class="eyebrow">Writing Task ' + test.task + ' · analysis</p><h1>' + esc(test.title) + '</h1>' +
        '<p class="muted">' + a.words + ' words' + (a.words < min ? ' (minimum ' + min + ')' : '') + ' · ' + App.fmtTime(a.elapsed || 0) + (a.overTime ? ' · over time' : '') + ' · ' + new Date(a.finishedAt).toLocaleDateString('en-GB') + '</p><p class="undo-line">' + App.undoButton(a) + '</p></div></header>' +
        '<div class="cols"><div>' + aiBox +
        '<details class="card"' + (ai ? '' : ' open') + '><summary><h3>Self-check</h3></summary><ul class="checklist">' + CHECK[test.task].map((t, i) => '<li><label><input type="checkbox" data-c="' + i + '"' + (a.selfCheck[i] ? ' checked' : '') + '> ' + esc(t) + '</label></li>').join('') + '</ul></details></div>' +
        '<div>' + (test.task === 1 && App.task1 ? App.task1.usedHTML(a.text) : test.kit && App.topic ? App.topic.usedHTML(artWords(), a.text, test.kit) : '') + '<details class="card" open><summary><h3>Your answer</h3></summary><div class="essay">' + esc(a.text).replace(/\n/g, '<br>') + '</div></details>' +
        '<details class="card"><summary><h3>The task</h3></summary><p>' + esc(test.prompt).replace(/\n/g, '<br>') + '</p>' + (test.chart ? App.chartSVG(test.chart) : '') + (test.image ? '<img class="task-img" src="' + esc(test.image) + '" alt="The task picture">' : '') + '</details>' +
        (test.model ? '<details class="card"><summary><h3>Model answer</h3></summary><div class="essay">' + esc(test.model).replace(/\n/g, '<br>') + '</div></details>' : '') +
        (test.phrases && test.phrases.length ? '<section class="card"><h3>Useful phrases</h3><ul class="phrases">' + test.phrases.map(p => '<li><span>' + esc(p) + '</span>' + App.saveBtn(p) + '</li>').join('') + '</ul></section>' : '') +
        '</div></div><div class="row center"><a class="btn" href="#/today">Back to Today</a><button class="btn ghost" id="again">Write this task again</button></div></div>';
      App.$$('[data-c]', el).forEach(c => c.onchange = () => { a.selfCheck[c.dataset.c] = c.checked; App.save(); });
      const b = App.$('#check', el);
      if (b) b.onclick = check;
      App.remark.wire(el);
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
