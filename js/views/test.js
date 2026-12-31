// #/test/<id>: opens a test. Reading and Listening are handled here; Writing and Speaking in their own files.
// #/attempt/<id>: shows a finished try (the analysis).
(function () {
  const App = window.App, esc = App.esc;

  // The texts of the extra tasks are in a file on this device (js/essays.js): a page opened by its address waits for it
  const waits = (el, id) => {
    if (!App.essays || App.essays.loaded || !/^(rw|b9)-/.test(id || '')) return false;
    const hash = location.hash;
    el.innerHTML = '<div class="page narrow"><p class="muted"><span class="spinner"></span> Loading the test…</p></div>';
    App.essays.ready().then(() => { if (location.hash === hash) App.render(); });
    return true;
  };
  App.views.test = function (el, params) {
    if (waits(el, params[0])) return;
    const t = App.getTest(params[0]);
    if (/^(rw|b9)-/.test(params[0] || '') && (!t || t.gone)) return App.notice(el, 'This text is not on this device', 'It is in the essay file. Add the file in Settings, or turn on the sync there and open the site on the device that has it.', '<a class="btn" href="#/settings">Open Settings</a>');
    if (!App.getTest(params[0])) return App.notice(el, 'Test not found', '', '<a class="btn" href="#/library">Open the library</a>');
    const test = App.needTest(el, params[0]);
    if (!test) return;
    if (test.skill === 'writing') return App.writingTest(el, test);
    if (test.skill === 'speaking') return test.exam ? App.speakingExam(el, test) : App.speakingTest(el, test);
    return examRL(el, test, test.parts ? App.parseParts(params[1]) : null);
  };
  App.views.attempt = function (el, params) {
    const a = App.state.attempts[params[0]];
    if (a && waits(el, a.testId)) return;
    if (!a || !App.getTest(a.testId)) return App.notice(el, 'Not found', '', '<a class="btn" href="#/today">Back to Today</a>');
    const test = App.needTest(el, a.testId);
    if (!test) return;
    if (!a.finishedAt) return App.go('#/test/' + test.id + (a.parts ? '/' + App.partsKey(a.parts) : ''));
    if (a.skill === 'writing') return App.writingResult(el, test, a);
    if (a.skill === 'speaking') return a.exam ? App.speakingExamResult(el, test, a) : App.speakingResult(el, test, a);
    return App.reviewRL(el, App.partView(test, a.parts), a, params[1]);
  };

  // The unfinished try at this test (and these listening parts), or a new one.
  App.openAttempt = (test, extra, parts) => {
    const key = App.partsKey(parts);
    let a = Object.values(App.state.attempts).find(x => x.testId === test.id && !x.finishedAt && App.partsKey(x.parts) === key);
    if (!a) {
      a = Object.assign({ id: App.uid(), testId: test.id, skill: test.skill, startedAt: Date.now(), elapsed: 0 }, parts && parts.length ? { parts } : {},
        // (an extra task: the try keeps its task, because the essay file isn't on every device)
        test.extra ? { extra: test.extra, test: App.essayTest.copy(test) } : {}, extra || {});
      App.state.attempts[a.id] = a;
      App.save(true);
    }
    return a;
  };

  // ---------- Reading / Listening exam ----------
  function examRL(el, full, parts) {
    if (parts && !parts.length) parts = null;
    const test = App.partView(full, parts);
    const a = App.openAttempt(full, { answers: {}, plays: 0 }, parts);
    const isL = test.skill === 'listening', limit = (test.minutes || (isL ? 8 : 20)) * 60, ns = App.questionsOf(test).map(q => q.n), total = ns.length;
    App.focusMode();
    App.guard('Leave the test? Your answers so far are kept and you can continue later.');

    el.innerHTML = '<div class="exam ' + test.skill + '">' +
      App.examBar(test, App.testFacts(full, parts), '<button class="btn ghost" id="submit">Submit</button>', true) +
      (isL ? '<section class="player card" id="player"></section><div class="questions solo" id="qs">' + App.renderGroups(test, a.answers) + '</div>'
        : '<div class="tabs mobile-only" role="tablist"><button class="on" data-pane="passage">Passage</button><button data-pane="qs">Questions</button></div>' +
          '<div class="split"><article class="passage" id="passage"><h2>' + esc(test.title) + '</h2>' + (test.subtitle ? '<p class="psub">' + esc(test.subtitle) + '</p>' : '') +
          (App.safeSrc(test.image) ? '<img class="gimg" src="' + esc(test.image) + '" alt="" loading="lazy">' : '') + App.renderPassage(test, {}) + '</article>' +
          '<aside class="questions" id="qs">' + App.renderGroups(test, a.answers) + '</aside></div>') +
      // the pool: a tile for every question, water in the ones you have answered
      '<div class="exam-foot"><span class="pool laps" aria-hidden="true">' + '<i></i>'.repeat(total) + '</span><span class="small" id="answered"></span><button class="btn" id="submit2">Submit answers</button></div></div>';

    // click a word in the passage to highlight it (kept with this try, so the analysis shows them too)
    if (!isL) App.hl.attach(App.$('#passage', el), { units: '.phead, .ptext', get: c => c ? (a.hl = a.hl || {}) : a.hl, save: () => App.save(true) });
    // and in the questions (Reading and Listening): the instructions, each question, a box of options, a notes/table layout
    // (an answer choice is not highlighted — clicking it picks the answer — and the answer boxes are left out)
    App.hl.attach(App.$('#qs', el), { units: '.instr, .qtext, .optlist, .layout', skip: 'sup, .tnote, select', get: c => c ? (a.hlq = a.hlq || {}) : a.hlq, save: () => App.save(true) });

    // tabs on phones
    App.$$('.tabs button', el).forEach(b => b.onclick = () => {
      App.$$('.tabs button', el).forEach(x => x.classList.toggle('on', x === b));
      el.querySelector('.split').dataset.pane = b.dataset.pane;
    });

    const qsEl = App.$('#qs', el), laps = App.$$('.laps i', el);
    const count = () => {
      const given = App.readAnswers(qsEl), n = Object.values(given).filter(v => v !== '').length;
      laps.forEach((t, i) => t.classList.toggle('on', !!given[ns[i]]));
      App.$('#answered', el).textContent = n + ' of ' + total + ' answered';
      return n;
    };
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
      const m = App.markAll(test, a.answers);
      Object.assign(a, m, { band: App.bandFromScore(test.skill, m.score, m.total), finishedAt: Date.now(), overTime: a.elapsed > limit, review: { step: 0 } });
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
  const note = '<p class="muted small">In the real exam you hear the recording <b>once</b>. Try to answer while you listen.</p>';
  App.player = (box, test, onPlay, opts) => {
    App.onLeave(App.stopPlayer);
    if (Array.isArray(test.audio)) return partsPlayer(box, test, onPlay, opts || {});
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
    box.innerHTML = '<div class="row"><button class="btn play" id="play">Play</button><button class="btn ghost" id="stop" disabled>Stop</button><span class="muted small" id="pstate">Computer voice, ' + test.paragraphs.length + ' lines</span></div>' + note;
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
      if (i >= test.paragraphs.length) { playing = false; i = 0; App.$('#play', box).textContent = 'Play again'; App.$('#stop', box).disabled = true; App.$('#pstate', box).textContent = 'Finished'; return; }
      const p = test.paragraphs[i], u = new SpeechSynthesisUtterance(p.text.replace(/([A-Z])-(?=[A-Z])/g, '$1, '));
      const v = voiceFor(p.speaker);
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'en-GB'; u.rate = 0.95;
      // two speakers on the same voice? make them sound different
      const speakers = Array.from(new Set(test.paragraphs.map(x => x.speaker)));
      if (speakers.length > 1 && speakers.some(sp => sp !== p.speaker && voiceFor(sp) === v)) u.pitch = (test.voices || {})[p.speaker] === 'male' || speakers.indexOf(p.speaker) % 2 ? 0.8 : 1.15;
      u.onend = () => { i++; setTimeout(say, 350); };
      u.onerror = () => { if (playing) { i++; setTimeout(say, 100); } };
      App.$('#pstate', box).textContent = 'Playing line ' + (i + 1) + ' of ' + test.paragraphs.length;
      synth.speak(u);
    };
    stopFn = () => { playing = false; synth.cancel(); };
    App.$('#play', box).onclick = () => {
      if (playing) return;
      onPlay();
      playing = true; synth.cancel();
      App.$('#play', box).textContent = 'Playing…'; App.$('#stop', box).disabled = false;
      let began = false;
      const begin = () => { if (began) return; began = true; synth.onvoiceschanged = null; say(); };
      if (synth.getVoices().length) begin(); else { synth.onvoiceschanged = begin; setTimeout(begin, 800); }
    };
    App.$('#stop', box).onclick = () => { stopFn(); i = 0; App.$('#play', box).textContent = 'Play'; App.$('#stop', box).disabled = true; App.$('#pstate', box).textContent = 'Stopped'; };
  };

  // A real recording of a whole test, played part by part: only the chosen parts, one after the other.
  // Part start times come from the test file; ±10 s fixes a start that is slightly off.
  function partsPlayer(box, test, onPlay, opts) {
    const sources = test.audio.filter(Boolean);
    const all = (test.parts || []).slice().sort((x, y) => x.n - y.n);
    const chosen = (test.chosenParts || all.map(p => p.n));
    const segs = all.map((p, i) => ({ n: p.n, from: p.start || 0, to: all[i + 1] ? all[i + 1].start : null })).filter(s => chosen.includes(s.n));
    let src = 0, seg = 0, counted = false, wantPlay = false;
    box.innerHTML = '<audio preload="metadata"></audio>' +
      '<div class="pp"><button class="btn play" id="pp-play">Play</button>' +
      '<div class="pp-main"><div class="pp-top"><b id="pp-part"></b><span class="muted small" id="pp-time">0:00</span></div><div class="pool pp-bar" id="pp-bar"><i></i></div></div>' +
      '<button class="btn ghost small" id="pp-back" title="Back 10 seconds">−10 s</button><button class="btn ghost small" id="pp-fwd" title="Forward 10 seconds">+10 s</button></div>' +
      (segs.length > 1 ? '<div class="row small pp-segs">Jump to: ' + segs.map((s, i) => '<button class="link" data-seg="' + i + '">Part ' + s.n + '</button>').join(' ') + '</div>' : '') +
      (opts.review ? '' : note) + '<p class="small muted" id="pp-msg"></p>';
    const au = App.$('audio', box), play = App.$('#pp-play', box), msg = App.$('#pp-msg', box);
    const end = s => s.to != null ? s.to : (isFinite(au.duration) ? au.duration : s.from + 600);
    const label = () => {
      const s = segs[seg], t = Math.max(0, au.currentTime - s.from), len = Math.max(1, end(s) - s.from);
      App.$('#pp-part', box).textContent = 'Part ' + s.n + (segs.length > 1 ? ' (' + (seg + 1) + ' of ' + segs.length + ')' : '');
      App.$('#pp-time', box).textContent = App.fmtTime(t) + ' / ' + App.fmtTime(len);
      App.$('#pp-bar i', box).style.setProperty('--to', Math.min(100, t / len * 100) + '%');
    };
    const load = () => { au.src = sources[src]; };
    au.addEventListener('error', () => {
      if (src + 1 < sources.length) { const t = au.currentTime; src++; load(); au.addEventListener('loadedmetadata', () => { au.currentTime = t; if (wantPlay) au.play().catch(() => {}); }, { once: true }); msg.textContent = 'Trying another copy of the recording…'; }
      else msg.textContent = 'The recording could not be loaded. Check the internet and try again.';
    });
    au.addEventListener('timeupdate', () => {
      const s = segs[seg];
      if (au.currentTime >= end(s) - 0.2 && s.to != null) {
        if (seg + 1 < segs.length) { seg++; au.currentTime = segs[seg].from; }
        else { au.pause(); au.currentTime = s.from; msg.textContent = 'Finished. ' + (opts.review ? '' : 'Check your answers, then submit.'); counted = false; }
      }
      label();
    });
    const button = on => { play.textContent = on ? 'Pause' : 'Play'; play.classList.toggle('on', on); };
    au.addEventListener('ended', () => { button(false); counted = false; });
    au.addEventListener('play', () => { button(true); msg.textContent = ''; if (!counted) { counted = true; onPlay(); } });
    au.addEventListener('pause', () => button(false));
    au.addEventListener('loadedmetadata', label);
    const jump = (i, t) => { seg = i; wantPlay = true; au.currentTime = t != null ? t : segs[i].from; au.play().catch(() => { msg.textContent = 'Tap Play to start.'; }); label(); };
    play.onclick = () => {
      if (!au.paused) { au.pause(); wantPlay = false; return; }
      wantPlay = true;
      const s = segs[seg];
      if (au.currentTime < s.from - 1 || au.currentTime > end(s)) au.currentTime = s.from;
      au.play().catch(() => { msg.textContent = 'The browser blocked the sound. Tap Play again.'; });
    };
    App.$('#pp-back', box).onclick = () => { au.currentTime = Math.max(segs[seg].from - 30, au.currentTime - 10); label(); };
    App.$('#pp-fwd', box).onclick = () => { au.currentTime = au.currentTime + 10; label(); };
    App.$$('[data-seg]', box).forEach(b => b.onclick = () => jump(Number(b.dataset.seg)));
    load();
    au.addEventListener('loadedmetadata', () => { if (!au.currentTime) au.currentTime = segs[0].from; }, { once: true });
    stopFn = () => { wantPlay = false; au.pause(); };
    label();
    // the analysis uses this to play the bit of the recording around an answer
    return {
      seek(t) {
        const i = Math.max(0, segs.findIndex(s => t >= s.from && t < end(s)));
        jump(i, Math.max(segs[i].from, t));
      }
    };
  }
})();
