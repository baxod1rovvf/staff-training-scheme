// #/test/<id>: opens a test. Reading and Listening are handled here; Writing and Speaking in their own files.
// #/attempt/<id>: shows a finished try (the analysis).
(function () {
  const App = window.App, esc = App.esc;

  App.views.test = function (el, params) {
    const test = App.getTest(params[0]);
    if (!test) { el.innerHTML = '<div class="page"><h1>Test not found</h1><a class="btn" href="#/library">Open the library</a></div>'; return; }
    if (test.skill === 'writing') return App.writingTest(el, test);
    if (test.skill === 'speaking') return App.speakingTest(el, test);
    return examRL(el, test);
  };
  App.views.attempt = function (el, params) {
    const a = App.state.attempts[params[0]], test = a && App.getTest(a.testId);
    if (!a || !test) { el.innerHTML = '<div class="page"><h1>Not found</h1><a class="btn" href="#/today">Back to Today</a></div>'; return; }
    if (!a.finishedAt) return App.go('#/test/' + test.id);
    if (a.skill === 'writing') return App.writingResult(el, test, a);
    if (a.skill === 'speaking') return App.speakingResult(el, test, a);
    return App.reviewRL(el, test, a, params[1]);
  };

  // The unfinished try at this test, or a new one.
  App.openAttempt = (test, extra) => {
    let a = Object.values(App.state.attempts).find(x => x.testId === test.id && !x.finishedAt);
    if (!a) {
      a = Object.assign({ id: App.uid(), testId: test.id, skill: test.skill, startedAt: Date.now(), elapsed: 0 }, extra || {});
      App.state.attempts[a.id] = a;
      App.save(true);
    }
    return a;
  };

  // ---------- Reading / Listening exam ----------
  function examRL(el, test) {
    const a = App.openAttempt(test, { answers: {}, plays: 0 });
    const isL = test.skill === 'listening', limit = (test.minutes || (isL ? 8 : 20)) * 60;
    App.focusMode();
    App.guard('Leave the test? Your answers so far are kept and you can continue later.');

    el.innerHTML = '<div class="exam ' + test.skill + '">' +
      '<header class="exam-bar"><a class="btn ghost small" href="#/today">Exit</a><div class="exam-title"><span class="eyebrow">' + App.skillName[test.skill] + ' · ' + App.testSubtitle(test) + '</span><b>' + esc(test.title) + '</b></div>' +
      '<span class="timer" id="timer" aria-live="off"></span><button class="btn" id="submit">Submit</button></header>' +
      (isL ? '<section class="player card" id="player"></section><div class="questions solo" id="qs">' + App.renderGroups(test, a.answers) + '</div>'
        : '<div class="tabs mobile-only" role="tablist"><button class="on" data-pane="passage">Passage</button><button data-pane="qs">Questions</button></div>' +
          '<div class="split"><article class="passage" id="passage"><h2>' + esc(test.title) + '</h2>' + App.renderPassage(test, {}) + '</article>' +
          '<aside class="questions" id="qs">' + App.renderGroups(test, a.answers) + '</aside></div>') +
      '<div class="exam-foot"><span class="muted small" id="answered"></span><button class="btn" id="submit2">Submit answers</button></div></div>';

    // tabs on phones
    App.$$('.tabs button', el).forEach(b => b.onclick = () => {
      App.$$('.tabs button', el).forEach(x => x.classList.toggle('on', x === b));
      el.querySelector('.split').dataset.pane = b.dataset.pane;
    });

    const qsEl = App.$('#qs', el), total = App.questionsOf(test).length;
    const count = () => { const n = Object.values(App.readAnswers(qsEl)).filter(v => v !== '').length; App.$('#answered', el).textContent = n + ' of ' + total + ' answered'; return n; };
    count();
    qsEl.addEventListener('input', () => { a.answers = App.readAnswers(qsEl); App.save(true); count(); });
    qsEl.addEventListener('change', () => { a.answers = App.readAnswers(qsEl); App.save(true); count(); });

    // timer: counts down; after zero it shows how far over you are (you can still finish)
    const tEl = App.$('#timer', el);
    const tick = () => {
      const left = limit - a.elapsed;
      tEl.textContent = left >= 0 ? App.fmtTime(left) : '+' + App.fmtTime(-left) + ' over';
      tEl.classList.toggle('low', left < 120);
    };
    tick();
    const iv = setInterval(() => { a.elapsed++; tick(); if (a.elapsed % 10 === 0) App.save(true); }, 1000);
    App.onLeave(() => { clearInterval(iv); App.save(true); });

    if (isL) App.player(App.$('#player', el), test, () => { a.plays = (a.plays || 0) + 1; App.save(true); });

    const submit = () => {
      a.answers = App.readAnswers(qsEl);
      const blank = total - count();
      if (blank && !confirm(blank + ' question' + (blank === 1 ? ' is' : 's are') + ' empty. Submit anyway?')) return;
      if (isL) App.stopPlayer();
      const results = {};
      let score = 0;
      App.questionsOf(test).forEach(q => {
        const ok = App.isCorrect(q, a.answers[q.n]);
        if (ok) score++;
        results[q.n] = { given: a.answers[q.n] || '', ok, type: App.typeLabel(q.group) };
      });
      Object.assign(a, { results, score, total, band: App.bandFromScore(test.skill, score, total), finishedAt: Date.now(), overTime: a.elapsed > limit, review: { step: 0 } });
      App.plan.taskDone(test.skill, a.id);
      App.save();
      App.guardMsg = null;
      App.go('#/attempt/' + a.id);
    };
    App.$('#submit', el).onclick = submit;
    App.$('#submit2', el).onclick = submit;
  }

  // ---------- the listening player: the recording, or the computer reading the transcript ----------
  let stopFn = null;
  App.stopPlayer = () => { if (stopFn) stopFn(); stopFn = null; };
  App.player = (box, test, onPlay) => {
    App.onLeave(App.stopPlayer);
    const note = '<p class="muted small">In the real exam you hear the recording <b>once</b>. Try to answer while you listen.</p>';
    if (test.audio) {
      box.innerHTML = '<audio controls preload="auto" src="' + esc(test.audio) + '"></audio>' + note;
      const au = App.$('audio', box);
      let counted = false;
      au.onplay = () => { if (!counted) { counted = true; onPlay(); } };
      au.onended = () => { counted = false; };
      stopFn = () => au.pause();
      return;
    }
    if (!('speechSynthesis' in window)) { box.innerHTML = '<p>This browser cannot read the transcript aloud. Try Chrome or Safari.</p>'; return; }
    box.innerHTML = '<div class="row"><button class="btn" id="play">▶ Play</button><button class="btn ghost" id="stop" disabled>Stop</button><span class="muted small" id="pstate">Computer voice · ' + test.paragraphs.length + ' lines</span></div>' + note;
    const synth = window.speechSynthesis;
    let i = 0, playing = false;
    const voiceFor = speaker => {
      const vs = synth.getVoices().filter(v => /^en(-|_)/i.test(v.lang));
      const gb = vs.filter(v => /GB|UK/i.test(v.lang + v.name));
      const pool = gb.length >= 2 ? gb : vs;
      const want = (test.voices || {})[speaker];
      const female = /female|woman|libby|sonia|kate|serena|hazel|susan|zira|samantha|karen|moira|tessa|fiona|martha/i;
      const male = /male|man|ryan|daniel|george|arthur|oliver|thomas|alex|fred|david|mark|james/i;
      const pick = want === 'male' ? pool.find(v => male.test(v.name) && !/female/i.test(v.name)) : want === 'female' ? pool.find(v => female.test(v.name)) : null;
      if (pick) return pick;
      const speakers = Array.from(new Set(test.paragraphs.map(p => p.speaker)));
      return pool[speakers.indexOf(speaker) % Math.max(1, pool.length)] || null;
    };
    const say = () => {
      if (!playing) return;
      if (i >= test.paragraphs.length) { playing = false; i = 0; App.$('#play', box).textContent = '▶ Play again'; App.$('#stop', box).disabled = true; App.$('#pstate', box).textContent = 'Finished'; return; }
      const p = test.paragraphs[i], u = new SpeechSynthesisUtterance(p.text.replace(/([A-Z])-(?=[A-Z])/g, '$1, '));
      const v = voiceFor(p.speaker);
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'en-GB'; u.rate = 0.95;
      // two speakers on the same voice? make them sound different
      const speakers = Array.from(new Set(test.paragraphs.map(x => x.speaker)));
      if (speakers.length > 1 && speakers.some(sp => sp !== p.speaker && voiceFor(sp) === v)) u.pitch = (test.voices || {})[p.speaker] === 'male' || speakers.indexOf(p.speaker) % 2 ? 0.8 : 1.15;
      u.onend = () => { i++; setTimeout(say, 350); };
      u.onerror = () => { if (playing) { i++; setTimeout(say, 100); } };
      App.$('#pstate', box).textContent = 'Playing · line ' + (i + 1) + ' of ' + test.paragraphs.length;
      synth.speak(u);
    };
    stopFn = () => { playing = false; synth.cancel(); };
    App.$('#play', box).onclick = () => {
      if (playing) return;
      onPlay();
      playing = true; synth.cancel();
      App.$('#play', box).textContent = '▶ Playing…'; App.$('#stop', box).disabled = false;
      let began = false;
      const begin = () => { if (began) return; began = true; synth.onvoiceschanged = null; say(); };
      if (synth.getVoices().length) begin(); else { synth.onvoiceschanged = begin; setTimeout(begin, 800); }
    };
    App.$('#stop', box).onclick = () => { stopFn(); i = 0; App.$('#play', box).textContent = '▶ Play'; App.$('#stop', box).disabled = true; App.$('#pstate', box).textContent = 'Stopped'; };
  };
})();
