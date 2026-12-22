// Speaking: questions (Part 1/3) or a cue card with 1 minute to prepare (Part 2). Each answer is recorded (kept on this
// device) and written down by the browser's speech recognition, then: playback, words per minute, filler words, and the AI
// examiner's feedback on the four official criteria. The recording is sent with the answer, so the AI hears the
// pronunciation and what was really said: the browser's text is often wrong, and is replaced by it.
(function () {
  const App = window.App, esc = App.esc;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const FILLERS = /\b(um+|uh+|er+|erm+|hmm+|like|you know|i mean|sort of|kind of)\b/gi;
  App.speechStats = (text, seconds) => {
    const words = App.wordCount(text), fillers = (String(text).match(FILLERS) || []).length;
    return { words, fillers, wpm: seconds > 3 ? Math.round(words / seconds * 60) : 0 };
  };

  // One recording: microphone → audio blob (+ transcript when the browser can do it).
  function recorder(stream) {
    let mr = null, chunks = [], rec = null, finals = '', interim = '', on = false, onText = () => {};
    return {
      set onText(fn) { onText = fn; },
      start() {
        chunks = []; finals = ''; interim = ''; on = true;
        mr = new MediaRecorder(stream);
        mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
        mr.start(1000);
        if (SR) {
          const begin = () => {
            rec = new SR(); rec.lang = 'en-GB'; rec.continuous = true; rec.interimResults = true;
            rec.onresult = e => {
              interim = '';
              for (let i = e.resultIndex; i < e.results.length; i++) {
                if (e.results[i].isFinal) finals += e.results[i][0].transcript.trim() + ' ';
                else interim += e.results[i][0].transcript;
              }
              onText(finals + interim);
            };
            rec.onend = () => { if (on) { try { begin(); } catch (e) {} } };   // Chrome stops after a silence: go on
            rec.onerror = () => {};
            try { rec.start(); } catch (e) {}
          };
          begin();
        }
      },
      stop() {
        on = false;
        return new Promise(res => {
          if (rec) { try { rec.stop(); } catch (e) {} }
          const done = () => res({ blob: new Blob(chunks, { type: (mr && mr.mimeType) || 'audio/webm' }), transcript: (finals + interim).trim() });
          if (mr && mr.state !== 'inactive') { mr.onstop = () => setTimeout(done, 300); mr.stop(); } else done();
        });
      }
    };
  }

  // ---------- the recording, for the AI ----------
  const RATE = 16000, MAX_SECONDS = 400;      // 16 kHz mono is what the AI listens to; Google takes 20 MB at a time
  // the clips, one after another with a second of silence between them, as a WAV in base64 ('' = there is no sound to send)
  async function soundOf(ids) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext, tracks = [];
    if (!Ctx || !ids.length) return '';
    for (const id of ids) {
      const blob = id && await App.clips.get(id);
      if (!blob) return '';
      const a = await new Ctx(1, 1, RATE).decodeAudioData(await blob.arrayBuffer()), mono = new Float32Array(a.length);
      for (let c = 0; c < a.numberOfChannels; c++) { const d = a.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / a.numberOfChannels; }
      if (tracks.length) tracks.push(new Float32Array(RATE));
      tracks.push(mono);
    }
    const n = Math.min(tracks.reduce((s, t) => s + t.length, 0), RATE * MAX_SECONDS), v = new DataView(new ArrayBuffer(44 + n * 2));
    let at = 44, loud = 0;
    for (const t of tracks) for (let i = 0; i < t.length && at < v.byteLength; i++, at += 2) {
      const x = Math.max(-1, Math.min(1, t[i])); if (Math.abs(x) > loud) loud = Math.abs(x);
      v.setInt16(at, x * 32767, true);
    }
    if (loud < 0.005) return '';              // a silent recording (the microphone was off)
    const put = (o, s) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    put(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, n * 2, true);
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(new Blob([v.buffer], { type: 'audio/wav' })); });
    return url.slice(url.indexOf(',') + 1);
  }
  // Asks for the marks of these answers, with their recording if the worker can listen. When the recording can't be sent
  // (a slow line, for example) the text is marked alone. → the result; result.deaf says why Pronunciation is missing.
  async function askExaminer(body, answers) {
    const hears = await App.ai.hears(), sound = hears ? await soundOf(answers.map(x => x.clip)).catch(() => '') : '';
    const ask = s => App.ai.call(body, s ? 180 : 120, s).then(r => r.result);
    const r = sound ? await ask(sound).catch(e => { if (e.answered) throw e; return ask(''); }) : await ask('');
    if (!r || !r.criteria) throw new Error('The AI checker sent no marks — try again');
    if (!r.criteria.pronunciation) r.deaf = hears === false ? 'old' : 'text';
    return r;
  }
  const toSend = x => ({ part: x.part, question: x.question, transcript: x.transcript, seconds: x.seconds, corrected: x.byHand || undefined });
  // what the AI heard takes the place of the browser's text — not of one you corrected, nor when it looks cut off or made up
  function hear(x, text) {
    const n = App.wordCount(text || ''), was = App.wordCount(x.transcript);
    if (x.byHand || n < 2 || n < was * 0.5 || n > x.seconds * 4.5 + 30) return;
    x.transcript = text; x.heard = true;
  }

  App.speakingTest = function (el, test) {
    const old = Object.values(App.state.attempts).find(x => x.testId === test.id && !x.finishedAt);
    if (old) delete App.state.attempts[old.id];          // a half-done speaking try starts again
    const a = App.openAttempt(test, { answers: [] });
    const part = test.part, questions = test.questions || [], maxS = test.seconds || (part === 2 ? 120 : 45);
    const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    let stream = null;
    App.focusMode();
    App.guard('Leave the speaking test? This try will be lost.');
    App.onLeave(() => { if (stream) stream.getTracks().forEach(t => t.stop()); });

    const frame = inner => {
      el.innerHTML = '<div class="exam speaking"><header class="exam-bar"><a class="btn ghost small" href="#/today">Exit</a><div class="exam-title"><span class="eyebrow">Speaking · ' + App.testSubtitle(test) + '</span><b>' + esc(test.title) + '</b></div><span class="timer" id="timer"></span></header>' +
        '<div class="page narrow">' + inner + '</div></div>';
    };
    const cue = () => test.cueCard ? '<div class="cuecard"><p class="cue-topic">' + esc(test.cueCard.topic) + '</p><p>You should say:</p><ul>' + test.cueCard.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul></div>' : '';

    // intro
    frame('<h1>Speaking Part ' + part + '</h1>' +
      (part === 2 ? '<p class="lead">You\'ll get a topic card. You have <b>1 minute</b> to make notes, then talk for <b>up to 2 minutes</b>. Try to keep going until the time is nearly up.</p>' +
          '<p class="small muted"><b>Research mode</b> (for practice) gives you <b>10 minutes</b> to get ready any way you like: look up words, plan each point, write phrases.</p>'
        : '<p class="lead">' + questions.length + ' questions. Answer each in ' + (part === 1 ? '2–4 sentences, with a reason or an example' : 'some depth: give reasons, examples and compare') + '. Up to ' + maxS + ' seconds each.</p>') +
      (canRecord ? '<p class="muted small">Your voice is recorded: you can listen back, and with the AI check on it is sent to Google\'s AI so it can hear your Pronunciation. ' + (SR ? 'The browser also writes down what you say.' : 'This browser can\'t write down speech (Chrome can) — you can type a short transcript afterwards for the AI check.') + '</p>'
        : '<p class="muted small">This browser can\'t record. You can still practise: speak aloud, then type what you said.</p>') +
      '<div class="row wrap"><button class="btn big" id="go">' + (canRecord ? 'Allow the microphone and start' : 'Start') + '</button>' +
      (part === 2 ? '<button class="btn big ghost" id="goResearch">Research mode · 10 minutes</button>' : '') + '</div>');
    let prepSeconds = test.prepSeconds || 60;
    const begin = async research => {
      if (canRecord) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
        catch (e) { App.toast('The microphone was blocked — allow it in the browser and try again'); return; }
      }
      if (research) { prepSeconds = 600; a.research = true; a.prep = 600; }
      if (part === 2) prep(); else ask(0);
    };
    App.$('#go', el).onclick = () => begin(false);
    if (App.$('#goResearch', el)) App.$('#goResearch', el).onclick = () => begin(true);

    function prep() {
      const research = prepSeconds > 60;
      frame('<p class="eyebrow">' + (research ? 'Research mode · 10 minutes to get ready' : 'Prepare · 1 minute') + '</p>' + cue() +
        (research ? '<p class="research-hint small">Use the time any way you like: look up words, plan what to say for each point, write useful phrases. Press the button when you are ready — you don\'t have to wait for the 10 minutes.</p>' : '') +
        '<label class="field">Notes (only you see them)<textarea id="notes" rows="' + (research ? 10 : 4) + '" placeholder="' + (research ? 'your plan, words and phrases…' : 'key words…') + '"></textarea></label><button class="btn" id="ready">Start speaking now</button>');
      const stop = App.countdown(prepSeconds, left => { App.$('#timer', el).textContent = App.fmtTime(left); }, () => speak(0));
      App.$('#ready', el).onclick = () => { stop(); a.notes = App.$('#notes', el).value; speak(0); };
    }
    function ask(i) { if (i >= questions.length) return finish(); speak(i); }

    function speak(i) {
      const notes = a.notes || (App.$('#notes', el) ? App.$('#notes', el).value : '');
      if (notes) a.notes = notes;
      const q = part === 2 && i === 0 ? test.cueCard.topic : questions[i];
      const limit = part === 2 && i > 0 ? 40 : maxS, total = part === 2 ? Math.max(1, questions.length) : questions.length;
      frame('<p class="eyebrow">' + (part === 2 ? (i === 0 ? 'Your talk' : 'Follow-up question') : 'Question ' + (i + 1) + ' of ' + total) + '</p>' +
        (part === 2 && i === 0 ? cue() + (a.notes ? '<p class="notes-mini">' + esc(a.notes) + '</p>' : '') : '<h1 class="question">' + esc(q) + '</h1>') +
        '<div class="rec"><span class="dot"></span><span id="recState">' + (stream ? 'Recording' : 'Speak now') + '</span></div>' +
        '<p class="live muted small" id="live"></p>' +
        (stream ? '' : '<label class="field">What you said (roughly)<textarea id="typed" rows="4"></textarea></label>') +
        '<button class="btn" id="next">' + (i + 1 < total ? 'Next question →' : 'I\'ve finished') + '</button>');
      const r = stream ? recorder(stream) : null, started = Date.now();
      if (r) { r.onText = t => { const live = App.$('#live', el); if (live) live.textContent = App.wordCount(t) + ' words heard'; }; r.start(); }
      let moved = false;
      const next = async () => {
        if (moved) return; moved = true;
        stopTimer();
        const seconds = Math.round((Date.now() - started) / 1000);
        const ans = { question: q, seconds, transcript: '' };
        if (r) {
          App.$('#recState', el).textContent = 'Saving…';
          const out = await r.stop();
          ans.transcript = out.transcript;
          if (out.blob.size) { ans.clip = a.id + ':' + i; try { await App.clips.put(ans.clip, out.blob); } catch (e) { ans.clip = ''; } }
        } else ans.transcript = (App.$('#typed', el) || {}).value || '';
        a.answers[i] = ans;
        App.save(true);
        if (part === 2) { if (i + 1 < total) speak(i + 1); else finish(); } else ask(i + 1);
      };
      const stopTimer = App.countdown(limit, left => {
        const t = App.$('#timer', el); if (t) { t.textContent = App.fmtTime(left); t.classList.toggle('low', left < 10); }
      }, next);
      App.$('#next', el).onclick = next;
    }

    function finish() {
      if (stream) stream.getTracks().forEach(t => t.stop());
      a.finishedAt = Date.now();
      App.plan.taskDone('speaking', a.id);
      App.save();
      App.guardMsg = null;
      App.go('#/attempt/' + a.id);
    }
  };

  App.speakingResult = function (el, test, a) {
    const render = () => {
      const totalWords = a.answers.reduce((n, x) => n + App.wordCount(x.transcript), 0);
      let aiBox;
      if (flying.has('p:' + a.id)) aiBox = '<div class="card loading"><span class="spinner"></span> The AI examiner is listening to your answers…</div>';
      else if (a.ai) aiBox = App.remark.line(a) + App.feedbackHTML(a.ai);
      else aiBox = '<div class="card"><h3>AI feedback</h3><p class="muted">' + (a.aiError ? esc(a.aiError) : !App.ai.url() ? 'The AI checker is not set up yet — see Settings.' : totalWords < 15 ? 'Not enough words were written down. Fix or type the transcripts below, then check.' : 'Not checked yet.') + '</p>' +
        (App.ai.url() ? '<button class="btn" id="check">Check with AI</button>' : '') + '<p class="small muted">The AI listens to your recording and marks the four official criteria: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation.</p></div>';
      el.innerHTML = '<div class="page wide sresult"><header class="page-head"><div><p class="eyebrow">Speaking Part ' + test.part + ' · analysis' + (a.research ? ' · research mode (10 minutes to prepare)' : '') + '</p><h1>' + esc(test.title) + '</h1><p class="muted">' + new Date(a.finishedAt).toLocaleDateString('en-GB') + '</p><p class="undo-line">' + App.undoButton(a) + '</p></div></header>' +
        '<div class="cols"><div>' + aiBox + '</div><div>' +
        a.answers.map((x, i) => {
          const st = App.speechStats(x.transcript, x.seconds);
          return '<section class="card answer-card"><p class="eyebrow">' + (test.part === 2 && i === 0 ? 'Your talk' : 'Question ' + (i + 1)) + '</p><h3>' + esc(x.question) + '</h3>' +
            (x.clip ? '<audio controls data-clip="' + esc(x.clip) + '"></audio>' : '') +
            '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
            '<label class="field small">' + label(x) + '<textarea rows="3" data-t="' + i + '">' + esc(x.transcript) + '</textarea></label></section>';
        }).join('') +
        (test.sample ? '<details class="card"><summary><h3>Sample answer</h3></summary><div class="essay">' + esc(test.sample).replace(/\n/g, '<br>') + '</div></details>' : '') +
        (test.phrases && test.phrases.length ? '<section class="card"><h3>Useful phrases</h3><ul class="phrases">' + test.phrases.map(p => '<li><span>' + esc(p) + '</span>' + App.saveBtn(p) + '</li>').join('') + '</ul></section>' : '') +
        '</div></div><div class="row center"><a class="btn" href="#/today">Back to Today</a><a class="btn ghost" href="#/test/' + test.id + '">Record again</a></div></div>';
      App.$$('audio[data-clip]', el).forEach(au => App.clips.get(au.dataset.clip).then(b => { if (b) { au.src = URL.createObjectURL(b); App.onLeave(() => URL.revokeObjectURL(au.src)); } else au.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: 'The recording is on the device you used.' })); }).catch(() => {}));
      App.$$('[data-t]', el).forEach(t => t.onchange = () => { const x = a.answers[t.dataset.t]; x.transcript = t.value; x.byHand = true; x.heard = false; App.save(); });
      const b = App.$('#check', el);
      if (b) b.onclick = check;
      App.remark.wire(el);
    };
    const check = () => { markPart(a, test); render(); };
    const words = a.answers.reduce((n, x) => n + App.wordCount(x.transcript), 0);
    if (!a.ai && !a.aiError && App.ai.url() && words >= 15) check(); else render();
    redrawOn(el, a, render);
  };

  // =====================================================================================================
  // The full Speaking test, like the exam: Part 1 (about 11 questions on 3 random topics), Part 2 (a cue card:
  // press Prep → notepad + 1 minute, or Research mode → 10 minutes; then 10 red seconds to start, or recording starts
  // by itself; up to 2 minutes), Part 3 (discussion on the same subject). Every answer is checked by the AI in the
  // background and its feedback is shown after the answer; at the end the whole test gets one mark, as an examiner
  // gives it. The words you collected from today's article are on the screen in Parts 2 and 3.
  // =====================================================================================================
  const LIMIT = { 1: 40, 2: 120, 3: 60 };
  const MIN_WORDS = 2;      // even a short answer gets feedback (the whole test is marked at the end)
  const used = kind => {
    const n = {};
    Object.values(App.state.attempts).filter(a => a.exam && a.plan).forEach(a => {
      (kind === 'card' ? [a.plan.card && a.plan.card.id] : a.plan.topics || []).forEach(id => { if (id) n[id] = (n[id] || 0) + 1; });
    });
    return n;
  };
  // least-used first, random among equals
  const leastUsed = (list, counts, k) => App.shuffle(list).sort((x, y) => (counts[x.id] || 0) - (counts[y.id] || 0)).slice(0, k);
  // n of a topic's questions, picked at random but asked in their own order (the first ones open the topic)
  const pick = (qs, n) => App.shuffle(qs.map((q, i) => i)).slice(0, n).sort((x, y) => x - y).map(i => qs[i]);
  // the article whose words you collected are on the screen in Parts 2 and 3: the one you read today,
  // unless you already did a speaking test with it on an earlier day
  function wordsFrom() {
    if (!App.topic || !App.myWords) return '';
    const c = App.topic.speakingCard();
    if (c) return c.kit;
    const s = App.topic.state(), today = App.today();
    if (!s.l || s.s === 'used') return '';
    const before = Object.values(App.state.attempts).some(a => a.exam && a.finishedAt && a.plan && a.plan.art === s.l.id && App.dateKey(new Date(a.finishedAt)) !== today);
    return before ? '' : s.l.id;
  }
  function makePlan() {
    const bank = App.speakingBank || { part1: [], cards: [] }, counts = used('topic');
    // Part 1: three topics from the whole bank, the ones you have had least often first (random among equals)
    const topics = leastUsed(bank.part1.filter(t => !t.intro), counts, 3), p1 = [];
    // 4 + 4 + 3 questions: the topic with the fewest questions gives 3 (wherever it comes in the test)
    const bySize = topics.slice().sort((x, y) => y.questions.length - x.questions.length);
    topics.forEach(t => pick(t.questions, bySize.indexOf(t) < 2 ? 4 : 3).forEach(q => p1.push({ topic: t.topic, q })));
    // Parts 2 & 3 on the subject of the article you read today, when there is one
    const kitCard = App.topic ? App.topic.speakingCard() : null;
    const card = kitCard || leastUsed(bank.cards, used('card'), 1)[0] || null;
    return { topics: topics.map(t => t.id), p1, card, p3: card ? card.part3.slice(0, 5) : [], kit: kitCard ? kitCard.kit : '', art: wordsFrom() };
  }
  App.speakingExamPlan = makePlan;

  // the examiner's voice (the browser's own text-to-speech)
  const canSpeak = 'speechSynthesis' in window;
  function say(text) {
    return new Promise(res => {
      if (!canSpeak || App.state.settings.examinerVoice === false) return res();
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text), vs = synth.getVoices().filter(v => /^en(-|_)GB/i.test(v.lang));
      if (vs.length) u.voice = vs[0];
      u.lang = 'en-GB'; u.rate = 0.95;
      let done = false;
      const end = () => { if (!done) { done = true; res(); } };
      u.onend = end; u.onerror = end;
      setTimeout(end, 1500 + App.wordCount(text) * 450);    // some browsers never fire onend
      synth.speak(u);
    });
  }

  // the checks running in this page: a "checking" mark with none running here was cut off (the page was closed or
  // reloaded while it ran), so the summary starts it again
  const flying = new Map();     // key → the promise of that check
  // the try as it is in the state now (a copy from your other window may have replaced the object meanwhile)
  const liveOf = a => (App.state.attempts && App.state.attempts[a.id]) || a;
  // one answer → the AI check (in the background); the result is kept on the answer
  function checkAnswer(a, ans) {
    const words = App.wordCount(ans.transcript);
    if (words < MIN_WORDS) { ans.fb = null; ans.fbError = words ? 'short' : 'empty'; App.save(); return Promise.resolve(); }
    if (!App.ai.url()) { ans.fbError = 'off'; App.save(); return Promise.resolve(); }
    const i = a.answers.indexOf(ans), key = 'a:' + a.id + ':' + i;
    ans.fbError = ''; ans.checking = true;
    const run = askExaminer({ job: 'speaking', part: ans.part, prep: ans.part === 2 && ans.prep > 60 ? ans.prep : undefined, questions: [ans.question], answers: [toSend(ans)] }, [ans])
      // (an older worker refuses answers under 15 words)
      .then(fb => ({ fb }), e => ({ err: /not enough speech/i.test(e.message) ? 'short' : e.message }))
      .then(o => {
        flying.delete(key);
        const A = liveOf(a), x = (A.answers && A.answers[i]) || ans;
        if (o.fb) { hear(x, (o.fb.heard || [])[0]); delete o.fb.heard; x.fb = o.fb; x.fbError = ''; delete x.again; } else x.fbError = o.err;
        x.checking = false; summarise(A); App.save(); App.emit('speaking-fb');
      });
    flying.set(key, run);
    return run;
  }
  // the whole test → one mark, as the examiner gives it: on the average performance across the parts
  function checkWhole(a) {
    const xs = a.answers.filter(x => App.wordCount(x.transcript));
    if (!App.ai.url()) return Promise.resolve();
    if (xs.reduce((n, x) => n + App.wordCount(x.transcript), 0) < 15) { a.whole = null; a.wholeError = 'short'; App.save(); return Promise.resolve(); }
    const key = 'w:' + a.id;
    a.wholeChecking = true; a.wholeError = ''; a.wholeStale = false; a.wholeN = xs.length;
    // first the answers still being listened to: the whole test is marked from what was heard in them
    const run = Promise.all(a.answers.map((x, i) => flying.get('a:' + a.id + ':' + i))).then(() => {
      const A = liveOf(a), ys = A.answers.filter(x => App.wordCount(x.transcript));
      return App.ai.call({ job: 'speaking', whole: true, part: 1, prep: A.research ? A.prep : undefined, questions: ys.map(x => x.question),
        answers: ys.map(x => Object.assign(toSend(x), { heard: x.heard || undefined, pronunciation: (x.fb && x.fb.criteria && x.fb.criteria.pronunciation) || undefined })) }, 150);
    })
      .then(r => ({ r: r.result }), e => ({ err: e.message || 'The AI check failed' }))
      .then(o => {
        flying.delete(key);
        const A = liveOf(a);
        // an older worker marks the first answers only, without saying "whole": the average of the answers is kept then
        if (o.err) A.wholeError = o.err;
        else if (o.r && o.r.whole === true && o.r.criteria) { A.whole = o.r; A.wholeAt = Date.now(); A.wholeError = ''; }
        else { A.whole = null; A.wholeError = 'old'; }
        A.wholeChecking = false; summarise(A); App.save(); App.emit('speaking-fb');
      });
    flying.set(key, run);
    App.save(true);
    App.emit('speaking-fb');
    return run;
  }
  // listeners for feedback arriving (the screen that shows it redraws)
  const fbListeners = new Set();
  App.emit = name => { if (name === 'speaking-fb') fbListeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); };
  const onFeedback = fn => { fbListeners.add(fn); App.onLeave(() => fbListeners.delete(fn)); };
  // draws the page of a try again when something arrives — not while you are correcting a transcript: when you leave the box
  const redrawOn = (el, a, render) => onFeedback(() => {
    if (location.hash.indexOf('#/attempt/' + a.id) !== 0) return;
    const typing = document.activeElement;
    if (typing && typing.matches && typing.matches('[data-t]') && el.contains(typing)) typing.addEventListener('blur', () => setTimeout(() => { if (el.contains(typing)) render(); }, 0), { once: true });
    else render();
  });

  // the band: the mark for the whole test when there is one; until then (or with an older worker) the average of
  // the answers checked so far (each criterion, then IELTS rounding)
  const round = x => { const w = Math.floor(x), r = x - w; return r >= 0.75 ? w + 1 : r >= 0.25 ? w + 0.5 : w; };
  function summarise(a) {
    const W = a.whole, last = a.answers.filter(x => x.fb && x.fb.deaf).pop(), deaf = last ? last.fb.deaf : '';
    if (W && W.criteria && W.band > 0) {
      a.ai = { band: W.band, criteria: W.criteria, strengths: W.strengths || [], mistakes: W.mistakes || [], better: W.better || [], tips: W.tips || [],
        checked: a.wholeN || a.answers.length, whole: true, deaf };
      return;
    }
    const fbs = a.answers.filter(x => x.fb && x.fb.criteria && x.fb.band > 0);
    if (!fbs.length) { a.ai = null; return; }
    const weight = x => x.part === 2 ? 3 : 1;      // the long turn counts more
    const crit = {};
    ['fluency', 'lexical', 'grammar', 'pronunciation'].forEach(k => {
      const rows = fbs.filter(x => x.fb.criteria[k]);
      if (!rows.length) return;
      const sum = rows.reduce((n, x) => n + x.fb.criteria[k].band * weight(x), 0), w = rows.reduce((n, x) => n + weight(x), 0);
      const best = rows.slice().sort((x, y) => weight(y) - weight(x))[0];
      crit[k] = { band: w ? round(sum / w) : 0, comment: best ? best.fb.criteria[k].comment : '' };
    });
    const take = (key, n) => { const out = []; fbs.forEach(x => (x.fb[key] || []).forEach(v => { if (out.length < n && !out.some(o => JSON.stringify(o) === JSON.stringify(v))) out.push(v); })); return out; };
    a.ai = {
      band: round(Object.values(crit).reduce((n, c) => n + c.band, 0) / Object.keys(crit).length), criteria: crit, deaf,
      strengths: take('strengths', 4), mistakes: take('mistakes', 8), better: take('better', 8),
      tips: (a.answers.find(x => x.part === 2 && x.fb) || fbs[fbs.length - 1]).fb.tips || [], checked: fbs.length
    };
  }

  // a practice test of one part: all its answers are marked in one go
  function markPart(a, test) {
    const key = 'p:' + a.id;
    if (flying.has(key)) return flying.get(key);
    const at = a.answers.map((x, i) => i).filter(i => App.wordCount(a.answers[i].transcript)), xs = at.map(i => a.answers[i]);
    const run = askExaminer({ job: 'speaking', part: test.part, prep: a.research ? 600 : undefined, questions: test.questions, answers: xs.map(x => Object.assign(toSend(x), { part: test.part })) }, xs)
      .then(r => ({ r }), e => ({ err: e.message || 'The AI check failed' }))
      .then(o => {
        flying.delete(key);
        const A = liveOf(a);
        if (o.r) { at.forEach((i, n) => { if (A.answers[i]) hear(A.answers[i], (o.r.heard || [])[n]); }); delete o.r.heard; A.ai = o.r; A.aiError = ''; } else A.aiError = o.err;
        App.save(); App.emit('speaking-fb');
      });
    flying.set(key, run);
    return run;
  }

  // =====================================================================================================
  // Marking old tests again. Until 22 December 2026 the AI read only the browser's text, which is often misheard, and was
  // too strict; those bands still count in your estimate. "Mark again" listens to the recordings (they are on the device
  // you used). The old marks stay until the new ones are there. A test that was stopped halfway (Google busy, the page
  // closed) goes on with the answers that are left.
  // =====================================================================================================
  const FAIR_SINCE = Date.UTC(2026, 11, 22, 18, 45);
  let queue = null, last = null;      // the marking that runs now · how the last one ended
  const said = x => App.wordCount(x.transcript) >= MIN_WORDS;
  // (a newer test without Pronunciation: its recording could not be sent then)
  const isOld = a => a.skill === 'speaking' && !!a.finishedAt && !!a.ai && a.ai.band > 0 && !a.remarkedAt && (a.finishedAt < FAIR_SINCE || !(a.ai.criteria || {}).pronunciation);
  const strict = a => a.finishedAt < FAIR_SINCE;      // from the old checker, not just marked without the recording
  const answersLeft = a => a.remarking ? a.answers.filter(x => x.again).length : 0;
  const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  // → '' when the test has its new marks, else what went wrong
  async function markAgain(id) {
    const get = () => App.state.attempts[id];
    let a = get();
    if (!a.remarking) {
      a.remarking = true;
      if (a.oldBand == null) a.oldBand = a.ai.band;
      a.answers.forEach(x => { if (x.edited) x.byHand = true; if (said(x)) x.again = true; else delete x.again; });
    }
    if (!a.exam) {
      queue.total = 0;
      const run = markPart(a, App.getTest(a.testId) || { part: 1 });
      App.emit('speaking-fb');
      await run;
      a = get();
      if (!a) return '';
      if (a.aiError) { const e = a.aiError; a.aiError = ''; return e; }
    } else {
      const todo = a.answers.map((x, i) => i).filter(i => a.answers[i].again);
      queue.total = todo.length; queue.done = 0;
      let misses = 0, why = '';
      // one at a time: the free limit is per minute
      for (const i of todo) {
        a = get();
        if (!a || !a.answers[i]) return '';
        const run = checkAnswer(a, a.answers[i]);
        App.emit('speaking-fb');
        await run;
        a = get();
        const x = a && a.answers[i];
        if (!x) return '';
        if (x.fbError === 'short' || x.fbError === 'empty') delete x.again;
        if (x.again) { why = x.fbError; if (++misses === 2) break; } else misses = 0;
        queue.done++;
      }
      if (answersLeft(a)) { App.save(); return why || 'The AI check failed'; }
      a.whole = null; summarise(a);         // from here on the band is made of the new marks
      queue.whole = true;
      await checkWhole(a);
      a = get();
      if (!a) return '';
    }
    a.answers.forEach(x => delete x.again);
    delete a.remarking;
    a.remarkedAt = Date.now();
    App.save();
    return '';
  }

  App.remark = {
    strict: a => isOld(a) && strict(a),
    now: id => queue && (!id || queue.ids.includes(id)) ? queue : null,
    // the tests in your estimate (the last 3 with a band) that still have the old marks
    inEstimate: () => App.attemptsBySkill('speaking').filter(a => a.ai && a.ai.band > 0).slice(-3).filter(isOld),
    async start(ids) {
      if (queue) return;
      last = null; queue = { ids, at: 0, done: 0, total: 0, whole: false };
      const before = App.estimate('speaking'), end = o => { last = Object.assign({ ids, before, after: App.estimate('speaking'), n: 0, why: '' }, o); queue = null; App.emit('speaking-fb'); };
      App.emit('speaking-fb');
      try {
        const hears = await App.ai.hears(true);
        if (!hears) return end({ why: hears === null ? 'The AI checker could not be reached. Check the internet and try again.' : 'Your AI checker is an older version and can\'t listen to recordings. Redeploy it (paste the new worker file in Cloudflare and press Deploy), then try again.' });
        const here = [], away = [];
        for (const id of ids) {
          let n = 0;
          for (const x of (App.state.attempts[id] || {}).answers || []) if (x.clip && await App.clips.get(x.clip).catch(() => null)) n++;
          (n ? here : away).push(id);
        }
        let go = ids;
        if (away.length && !confirm((away.length === ids.length ? 'The recordings are' : 'The recordings of ' + count(away.length, 'test') + ' are') + ' not on this device, so the AI can\'t listen to them. It is better to open the site on the device where you did the speaking test and press the button there.\n\nMark from the written text only? (Pronunciation will not be marked.)')) go = here;
        if (!go.length) return end({ why: 'The recordings are on another device. Open the site on the device where you did the speaking test and press the button there.' });
        queue.ids = go;
        let n = 0;
        for (const id of go) {
          queue.at = go.indexOf(id); queue.whole = false;
          if (!App.state.attempts[id]) continue;
          const why = await markAgain(id);
          if (why) return end({ n, why: why });
          n++;
        }
        end({ n });
      } catch (e) { console.error(e); end({ why: e.message || 'Something went wrong' }); }
    },
    status() {
      const q = queue;
      return '<span class="spinner"></span> <span>The AI examiner is listening to your recordings again' + (q.ids.length > 1 ? ' · test ' + (q.at + 1) + ' of ' + q.ids.length : '') +
        (q.whole ? ' · now the whole test together' : q.total ? ' · answer ' + Math.min(q.done + 1, q.total) + ' of ' + q.total : '') + '… You can use the site meanwhile, but keep it open.</span>';
    },
    // on the page of a test
    line(a) {
      if (App.remark.now(a.id)) return '<p class="small whole-note">' + (queue.ids[queue.at] === a.id ? App.remark.status() : '<span class="spinner"></span> Waiting to be marked again…') + '</p>';
      const why = last && last.why && last.ids.includes(a.id) ? '<p class="small whole-note warnc">' + esc(last.why) + '</p>' : '', left = answersLeft(a);
      if (isOld(a) && App.ai.url()) return why + '<p class="small whole-note">' + (left ? count(left, 'answer') + ' still ' + (left === 1 ? 'has' : 'have') + ' the old marks.' : strict(a) ? 'These marks are from the old checker: it read only the browser\'s text, which is often wrong, and was too strict.' : 'The AI didn\'t listen to your recordings of this test: it marked only the browser\'s text, which is often wrong.') +
        ' <button class="btn small" data-remark="' + esc(a.id) + '"' + (queue ? ' disabled' : '') + '>' + (left ? 'Finish marking' : 'Mark it again from my recordings') + '</button></p>';
      return a.remarkedAt && a.oldBand ? '<p class="small whole-note muted">Marked again on ' + new Date(a.remarkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '. Before it was ' + App.bandText(a.oldBand) + '.</p>' : '';
    },
    wire(el) { App.$$('[data-remark]', el).forEach(b => b.onclick = () => App.remark.start(b.dataset.remark.split(','))); },
    // on the Progress page; done() draws the page again when the bands have changed
    box(el, done) {
      let ran = !!queue;
      const draw = () => {
        if (!el.isConnected) return;
        if (ran && !queue) { ran = false; return done(); }
        ran = !!queue;
        const old = App.remark.inEstimate(), left = old.reduce((n, a) => n + answersLeft(a), 0);
        const how = last && (last.why ? '<p class="warnc">' + esc(last.why) + '</p>' : last.n ? '<p><b>Done.</b> ' + count(last.n, 'speaking test') + ' marked again. Your Speaking estimate: ' + App.bandText(last.before) + ' → <b>' + App.bandText(last.after) + '</b></p>' : '');
        const offer = old.length && App.ai.url() ? '<p>' + (left ? count(left, 'answer') + ' still ' + (left === 1 ? 'has' : 'have') + ' the old marks.' : '<b>' + (old.length === 1 ? 'A speaking test' : old.length + ' speaking tests') + '</b> in this estimate ' + (old.length === 1 ? 'was' : 'were') + (old.some(strict) ? ' marked by the old checker. It read only the browser\'s text, which is often wrong, and was too strict.' : ' marked without listening to the recordings: only from the browser\'s text, which is often wrong.')) + '</p>' +
          '<button class="btn small" data-remark="' + esc(old.map(a => a.id).join(',')) + '">' + (left ? 'Finish marking' : 'Mark ' + (old.length === 1 ? 'it' : 'them') + ' again from my recordings') + '</button>' : '';
        el.innerHTML = queue ? '<div class="card calm remark"><p class="small whole-note">' + App.remark.status() + '</p></div>' : how || offer ? '<div class="card calm remark">' + (how || '') + offer + '</div>' : '';
        App.remark.wire(el);
      };
      draw();
      onFeedback(draw);
    }
  };

  // a short version of the AI feedback for one answer
  const label = x => x.heard ? 'What the AI heard in your recording (fix it if it is wrong)' : x.byHand ? 'Transcript (corrected by you)' : 'Transcript (fix anything the browser misheard)';
  function answerFeedback(x) {
    if (x.checking) return '<div class="fbmini loading"><span class="spinner"></span> The AI examiner is listening to this answer… you can go on, it will be here when you finish.</div>';
    if (x.fbError === 'short' || x.fbError === 'empty') {
      const w = App.wordCount(x.transcript);
      return '<div class="fbmini warn"><b>' + (w ? 'Too short to mark (' + w + ' words).' : 'No speech was written down.') + '</b> ' +
        (x.part === 1 ? 'A Part 1 answer should be 2–4 sentences: answer, a reason, an example.' : x.part === 2 ? 'Aim to keep talking for close to 2 minutes, covering every point on the card.' : 'A Part 3 answer should give an opinion, explain why, and add an example or a comparison.') +
        (w ? '' : ' If you did speak, fix the transcript in the summary — this browser may not write speech down (Chrome does).') + '</div>';
    }
    if (x.fbError === 'off') return '<div class="fbmini muted">The AI checker is not set up — see Settings.</div>';
    const failed = x.fbError ? '<div class="fbmini warn">The AI check failed: ' + esc(x.fbError) + (x.fb && x.again ? ' — the old marks stay until it works.' : '') + '</div>' : '';
    if (!x.fb || (failed && !x.again)) return failed;
    const r = x.fb;
    return failed + '<div class="fbmini"><div class="fbmini-head"><span class="bandpill">' + App.bandText(r.band) + '</span><span class="small muted">this answer</span></div>' + App.spokenCrits(r) +
      (r.mistakes && r.mistakes.length ? '<ul class="fixes">' + r.mistakes.slice(0, 4).map(m => '<li><del>' + esc(m.wrong) + '</del><ins>' + esc(m.right) + '</ins><small>' + esc(m.why) + '</small></li>').join('') + '</ul>' : '') +
      (r.better && r.better.length ? '<ul class="better">' + r.better.slice(0, 4).map(b => '<li><span><s>' + esc(b.word) + '</s> → <b>' + esc(b.instead) + '</b></span>' + App.saveBtn(b.instead) + '</li>').join('') + '</ul>' : '') +
      (r.tips && r.tips.length ? '<p class="small"><b>Tip:</b> ' + esc(r.tips[0]) + '</p>' : '') +
      (r.improved ? '<details><summary class="small">The same answer, a band higher</summary><p class="essay small">' + esc(r.improved) + '</p></details>' : '') + '</div>';
  }

  App.speakingExam = function (el, test) {
    Object.values(App.state.attempts).filter(x => x.testId === test.id && !x.finishedAt).forEach(x => delete App.state.attempts[x.id]);   // a half-done try starts again
    const plan = makePlan();
    if (!plan.p1.length || !plan.card) { el.innerHTML = '<div class="page narrow"><h1>No speaking topics</h1><p class="muted">The speaking topic file did not load.</p><a class="btn" href="#/today">Back</a></div>'; return; }
    const a = App.openAttempt(test, { exam: true, plan, answers: [], notes: '' });
    const artList = () => plan.art && App.myWords ? App.myWords.list(plan.art) : [];
    const spoken = () => a.answers.filter(x => x.part > 1).map(x => x.transcript).join(' ');
    const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    let stream = null, alive = true, started = false;
    App.focusMode();
    // before you press Start there is nothing to lose (and the page may be drawn again with your article's subject)
    App.guard(() => started ? 'Leave the speaking test? This try will be lost.' : '');
    App.onLeave(() => { alive = false; if (stream) stream.getTracks().forEach(t => t.stop()); if (canSpeak) window.speechSynthesis.cancel(); });

    const frame = (part, inner) => {
      el.innerHTML = '<div class="exam speaking"><header class="exam-bar"><a class="btn ghost small" href="#/today">Exit</a><div class="exam-title"><span class="eyebrow">Speaking · ' + (part ? 'Part ' + part : 'Full test') + '</span><b>' + esc(test.title) + '</b></div><span class="timer" id="timer"></span></header>' +
        '<div class="page narrow">' + inner + '</div></div>';
    };
    const setTimer = (left, red) => { const t = App.$('#timer', el); if (t) { t.textContent = App.fmtTime(left); t.classList.toggle('low', !!red); } };
    // Parts 2 and 3 on your article's subject; the words you collected from it on the screen, ticked as you say them
    let kit = plan.kit && App.topic ? App.topic.kit(plan.kit) : null, artsReady = false;
    // the questions may arrive after the test opened (they take about half a minute after "I've read it", or the article
    // was read in another window): Parts 2 and 3 switch to the article's subject as long as Part 2 hasn't started
    const takeKit = () => {
      if (!plan.art) { plan.art = wordsFrom(); a.plan = plan; }
      if (kit || !App.topic) return false;
      const c = App.topic.speakingCard();
      if (!c) return false;
      plan.card = c; plan.p3 = c.part3.slice(0, 5); plan.kit = c.kit; plan.art = c.kit;
      a.plan = plan; kit = App.topic.kit(c.kit);
      App.save(true);
      return true;
    };
    const wordsLine = () => {
      if (!plan.art) return '';
      const n = artList().length;
      return n ? ' Your <b>' + n + '</b> word' + (n === 1 ? '' : 's') + ' from it will be on the screen in Parts 2 and 3 — try to use them.'
        : ' You haven\'t added any of its words to your word bank: <a href="#/articles/' + esc(plan.art) + '">open the article</a>, select the words you want to use and press <b>+ Add to my word bank</b>.';
    };
    const st = () => App.topic ? App.topic.state() : { s: 'off' };
    const kitNote = () => {
      if (kit) return '<p class="kit-note">Parts 2 and 3 are on the subject of the article you read: <b>' + esc(kit.topic || '') + '</b>.' + wordsLine() + '</p>';
      const s = st(), title = s.l ? '“' + esc(s.l.title || 'your article') + '”' : '';
      if (s.s === 'none') {
        const id = App.articles && App.articles.list().length ? App.articles.todayId() : null;
        return '<p class="kit-note muted">Parts 2 and 3 are on a general subject: ' + (id ? 'you haven\'t marked today\'s article as read yet' : 'you haven\'t read an article today') + '. ' +
          (id ? '<a href="#/articles/' + esc(id) + '">Read today\'s article</a>' : 'Read an article') + ', add the words you want to use to your word bank and press <b>I\'ve read it</b> at the end — then they are on its subject, with your words on the screen.</p>';
      }
      if (s.s === 'missing' && artsReady && !App.articles.byId(s.l.id)) return '<p class="kit-note muted">The questions on ' + title + ' have not been made yet, and the article is not on this device. Open it on the device that has your article pack (or add the pack in Settings).' + wordsLine() + '</p>';
      if (s.s === 'busy' || s.s === 'missing') return '<p class="kit-note"><span class="spinner"></span> Making questions on the subject of ' + title + '… Parts 2 and 3 will be on it as soon as they are ready (about half a minute).' + wordsLine() + '</p>';
      if (s.s === 'error') return '<p class="kit-note warnc">Could not make questions on the subject of ' + title + ': ' + esc(s.error) + ' <button class="link small" id="kitRetry">Try again</button>' + wordsLine() + '</p>';
      if (s.s === 'noai') return '<p class="kit-note muted">Set up the AI checker in Settings to get Parts 2 and 3 on the subject of ' + title + '.' + wordsLine() + '</p>';
      if (s.s === 'used') return '<p class="kit-note muted">You already did a speaking test on ' + title + ' on an earlier day, so today\'s Parts 2 and 3 are on a new subject. Read a new article and add its words to your word bank to practise them.</p>';
      return '';
    };
    const chips = () => App.topic ? App.topic.chips(artList(), spoken()) : '';
    const cue = (notes) => '<div class="cuecard"><p class="cue-topic">' + esc(plan.card.cue) + '</p><p>You should say:</p><ul>' + plan.card.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' +
      (notes != null ? '<div class="notes-mini">' + (notes ? esc(notes) : '<i class="muted">no notes</i>') + '</div>' : '') + '</div>';

    // ---- intro ----
    const intro = () => {
      frame(0, '<h1>Full speaking test</h1><p class="lead">About 14 minutes, like the exam:</p><ol class="steps-list">' +
        '<li><b>Part 1</b> — ' + plan.p1.length + ' short questions about ' + Array.from(new Set(plan.p1.map(x => x.topic))).map(esc).join(', ') + '. Answer each in 2–4 sentences.</li>' +
        '<li><b>Part 2</b> — a topic card. Press <b>Prep</b>: you get a notepad and <b>1 minute</b> (or choose <b>Research mode</b>: 10 minutes to get ready any way you like). Then you have <b>10 seconds</b> to start, or the recording starts by itself. Talk for up to <b>2 minutes</b>.</li>' +
        '<li><b>Part 3</b> — ' + plan.p3.length + ' discussion questions on the same subject. Give longer answers with reasons and examples.</li></ol>' +
        '<div id="kitNote" aria-live="polite">' + kitNote() + '</div>' +
        '<p class="muted small">After every answer the AI examiner gives you feedback, and at the end it marks the whole test together, as the examiner does, on the four official criteria: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, and Pronunciation. To hear you, each recording is sent to Google\'s AI through your own checker, which doesn\'t keep it; the copy you can play again stays on this device.' +
        (SR ? '' : ' <b>This browser can\'t write down speech</b> — use Chrome, or type a rough transcript after each answer.') + '</p>' +
        (canSpeak ? '<label class="check"><input type="checkbox" id="voice"' + (App.state.settings.examinerVoice === false ? '' : ' checked') + '> The examiner reads each question aloud</label>' : '') +
        '<button class="btn big" id="go">' + (canRecord ? 'Allow the microphone and start' : 'Start') + '</button>');
      const vb = App.$('#voice', el), rt = App.$('#kitRetry', el);
      if (vb) vb.onchange = () => { App.state.settings.examinerVoice = vb.checked; App.save(true); };
      if (rt) rt.onclick = () => App.topic.make(st().l.id);
      App.$('#go', el).onclick = async () => {
        if (canRecord) {
          try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
          catch (e) { App.toast('The microphone was blocked — allow it in the browser and try again'); return; }
        }
        started = true;
        part1(0);
      };
    };
    intro();
    // while you are on this screen: follow the words being made (and start making them if nobody has yet)
    const onIntro = () => alive && !started && App.$('#kitNote', el);
    if (App.topic) {
      App.onLeave(App.topic.onChange(() => { if (onIntro()) { takeKit(); intro(); } }));
      const s = st();
      if (s.s === 'missing' && App.articles) App.articles.ready().then(() => { artsReady = true; if (onIntro()) { App.topic.ensure(s.l.id); intro(); } });
    }

    // ---- one question (Parts 1 and 3) ----
    function question(part, i, list, label, next) {
      const item = list[i];
      frame(part, '<p class="eyebrow">' + label + '</p>' + (part === 3 && i === 0 ? '<p class="muted">We\'ve been talking about ' + esc(plan.card.title.toLowerCase()) + '. Now some more general questions about ' + esc(plan.card.part3title.toLowerCase()) + '.</p>' : '') +
        '<h1 class="question">' + esc(item.q || item) + '</h1>' + (part === 3 ? chips() : '') +
        '<div class="rec wait"><span class="dot"></span><span id="recState">The examiner is asking…</span></div><p class="live muted small" id="live"></p>' +
        (stream && SR ? '' : '<label class="field">What you said (roughly)<textarea id="typed" rows="3"></textarea></label>') +
        '<button class="btn" id="next" disabled>Finish this answer →</button>');
      say(item.q || item).then(() => { if (alive) record(part, item.q || item, item.topic, LIMIT[part], next); });
    }
    function part1(i) {
      if (i >= plan.p1.length) return part2();
      question(1, i, plan.p1, 'Part 1 · question ' + (i + 1) + ' of ' + plan.p1.length + ' · ' + plan.p1[i].topic, () => feedback(1, () => part1(i + 1), i + 1 < plan.p1.length ? 'Next question →' : 'Go to Part 2 →'));
    }
    function part3(i) {
      if (i >= plan.p3.length) return finish();
      question(3, i, plan.p3, 'Part 3 · question ' + (i + 1) + ' of ' + plan.p3.length, () => feedback(3, () => part3(i + 1), i + 1 < plan.p3.length ? 'Next question →' : 'Finish the test →'));
    }

    // ---- recording one answer; `limit` seconds at most ----
    function record(part, q, topic, limit, next, prefix) {
      const r = stream ? recorder(stream) : null, started = Date.now();
      const st = App.$('#recState', el), btn = App.$('#next', el);
      if (st) st.textContent = stream ? 'Recording — speak now' : 'Speak now';
      el.querySelector('.rec') && el.querySelector('.rec').classList.remove('wait');
      if (btn) btn.disabled = false;
      const before = a.answers.filter(x => x.part > 1).map(x => x.transcript).join(' ');
      if (r) { r.onText = t => { const live = App.$('#live', el); if (live) live.textContent = App.wordCount(t) + ' words heard'; if (part > 1 && App.topic) App.topic.mark(el, artList(), before + ' ' + t); }; r.start(); }
      let moved = false;
      const stop = async () => {
        if (moved) return; moved = true;
        stopTimer();
        const seconds = Math.round((Date.now() - started) / 1000);
        const ans = { part, topic: topic || '', question: q, seconds, transcript: '' };
        if (part === 2) ans.prep = a.prep || 60;
        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
        if (r) {
          const out = await r.stop();
          ans.transcript = out.transcript;
          const i = a.answers.length;
          if (out.blob.size) { ans.clip = a.id + ':' + i; try { await App.clips.put(ans.clip, out.blob); } catch (e) { ans.clip = ''; } }
        }
        const typed = App.$('#typed', el);
        if (typed && typed.value.trim() && !ans.transcript) ans.transcript = typed.value.trim();
        a.answers.push(ans);
        App.save(true);
        checkAnswer(a, ans);
        if (alive) next();
      };
      const stopTimer = App.countdown(limit, left => setTimer(left, left < 10), stop);
      if (btn) btn.onclick = stop;
      const typing = App.$('#typed', el);
      if (typing && part > 1 && App.topic) typing.oninput = () => App.topic.mark(el, artList(), before + ' ' + typing.value);
    }

    // ---- feedback after an answer ----
    function feedback(part, go, goLabel) {
      const idx = a.answers.length - 1, x = a.answers[idx];
      const said = () => {       // drawn again when the AI has listened: its text takes the place of the browser's
        const st = App.speechStats(x.transcript, x.seconds);
        return '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
          (x.transcript ? '<p class="transcript">“' + esc(x.transcript) + '”</p><p class="small muted">' + (x.heard ? 'What the AI heard in your recording.' : x.checking ? 'What the browser wrote down (it often mishears words).' : '') + '</p>' : '');
      };
      const draw = () => {
        const box = alive && App.$('#fbBox[data-i="' + idx + '"]', el);
        if (box) { box.innerHTML = answerFeedback(x); App.$('#fbSaid', el).innerHTML = said(); }
      };
      frame(part, '<p class="eyebrow">Part ' + part + ' · feedback</p><h2 class="question small">' + esc(x.question) + '</h2>' +
        '<div id="fbSaid"></div><div id="fbBox" data-i="' + idx + '"></div><div class="row"><button class="btn" id="go">' + esc(goLabel) + '</button></div>');
      setTimer(0);
      draw();
      onFeedback(draw);
      App.$('#go', el).onclick = go;
    }

    // ---- Part 2 ----
    function part2() {
      takeKit();      // the questions on your article's subject came while you were doing Part 1
      frame(2, '<p class="eyebrow">Part 2 · the long turn</p><h1>Now I\'m going to give you a topic</h1><p class="lead">You\'ll have <b>one minute</b> to think about what to say, and you can make notes. Then talk for <b>one to two minutes</b>. I\'ll tell you when the time is up.</p>' +
        '<div class="row wrap"><button class="btn big" id="prep">Prep · 1 minute</button><button class="btn big ghost" id="research">Research mode · 10 minutes</button></div>' +
        '<p class="small muted"><b>Research mode</b> is for practice: 10 minutes to get ready any way you like — look up words, plan each point, write phrases in the notepad. The exam gives you 1 minute.</p>');
      say('Now I\'m going to give you a topic, and I\'d like you to talk about it for one to two minutes. You have one minute to think about what you are going to say. You can make some notes if you wish.');
      App.$('#prep', el).onclick = () => prep(60);
      App.$('#research', el).onclick = () => prep(600);
    }
    function prep(seconds) {
      if (canSpeak) window.speechSynthesis.cancel();
      const research = seconds > 60;
      a.research = research; a.prep = seconds;
      App.save(true);
      frame(2, '<p class="eyebrow">Part 2 · ' + (research ? 'research mode · 10 minutes' : 'prepare') + '</p>' + cue() + chips() +
        (research ? '<p class="research-hint small">Use the time any way you like: look up words (select one on the card for its Uzbek meaning), plan what to say for each point, write useful phrases. Press the button when you are ready — you don\'t have to wait for the 10 minutes.</p>' : '') +
        '<label class="field notepad">Notepad<textarea id="notes" rows="' + (research ? 12 : 6) + '" placeholder="' + (research ? 'your plan, words and phrases…' : 'key words, not sentences…') + '"></textarea></label><button class="btn ghost" id="ready">I\'m ready — start now</button>');
      const notes = App.$('#notes', el);
      notes.focus();
      notes.oninput = () => { a.notes = notes.value; };
      let over = false;
      const stop = App.countdown(seconds, left => setTimer(left, left < (research ? 60 : 10)), () => { if (!over) { over = true; a.notes = notes.value; redTen(); } });
      App.$('#ready', el).onclick = () => { if (over) return; over = true; stop(); a.notes = notes.value; talk(); };
    }
    // after the minute: 10 red seconds to begin, then the recording starts anyway
    function redTen() {
      App.save(true);
      frame(2, '<div class="redten" role="alert"><p>Time to speak</p><b id="ten">10</b><small>The recording starts by itself when this reaches 0</small></div>' + cue(a.notes) + '<button class="btn big" id="start">Start speaking</button>');
      say('All right? Remember you have one to two minutes for this. Please start speaking now.');
      let gone = false;
      const go = () => { if (gone) return; gone = true; stop(); talk(); };
      const stop = App.countdown(10, left => { const t = App.$('#ten', el); if (t) t.textContent = Math.ceil(left); setTimer(left, true); }, go);
      App.$('#start', el).onclick = go;
    }
    function talk() {
      if (canSpeak) window.speechSynthesis.cancel();
      frame(2, '<p class="eyebrow">Part 2 · your talk (up to 2 minutes)</p>' + cue(a.notes) + chips() +
        '<div class="rec"><span class="dot"></span><span id="recState">Recording</span></div><p class="live muted small" id="live"></p>' +
        (stream && SR ? '' : '<label class="field">What you said (roughly)<textarea id="typed" rows="4"></textarea></label>') +
        '<button class="btn" id="next">I\'ve finished →</button>');
      record(2, plan.card.cue, plan.card.title, LIMIT[2], () => feedback(2, () => part3(0), 'Go to Part 3 →'));
    }

    function finish() {
      if (stream) stream.getTracks().forEach(t => t.stop());
      a.finishedAt = Date.now();
      // the words you had on the screen, kept with the try (you may add or remove words later)
      a.artWords = plan.art && App.topic && App.topic.snapshot ? App.topic.snapshot(plan.art) : [];
      summarise(a);
      App.plan.taskDone('speaking', a.id);
      App.save();
      App.guardMsg = null;
      checkWhole(a);
      App.go('#/attempt/' + a.id);
    }
  };

  // ---------- the summary of a full speaking test ----------
  App.speakingExamResult = function (el, test, a) {
    const PART_NAME = { 1: 'Part 1 · interview', 2: 'Part 2 · long turn', 3: 'Part 3 · discussion' };
    const render = () => {
      summarise(a);
      const pending = a.answers.filter(x => x.checking).length;
      const ai = a.ai;
      const canAsk = !!App.ai.url() && !a.wholeChecking;
      const wholeLine = a.wholeChecking ? '<p class="small whole-note"><span class="spinner"></span> The AI examiner is marking the whole test ' + (ai && ai.whole ? 'again' : 'together') + '…' + (ai && !ai.whole ? ' Until then this is the average of your answers.' : '') + '</p>'
        : a.wholeError === 'old' ? '<p class="small whole-note warnc">Your AI checker is an older version, so this band is the average of your answers. Redeploy the worker (paste the new worker file in Cloudflare and press Deploy) to get one mark for the whole test' + (canAsk ? ', then <button class="link small" id="markWhole">mark the whole test</button>.' : '.') + '</p>'
        : a.wholeError === 'short' ? '<p class="small whole-note muted">Too few words were written down to mark the whole test. Fix the transcripts below, then mark it.' + (canAsk ? ' <button class="link small" id="markWhole">Mark the whole test</button>' : '') + '</p>'
        : a.wholeError ? '<p class="small whole-note warnc">The mark for the whole test failed: ' + esc(a.wholeError) + (canAsk ? ' <button class="link small" id="markWhole">Try again</button>' : '') + '</p>'
        : ai && ai.whole && a.wholeStale ? '<p class="small whole-note">You changed a transcript after the test was marked.' + (canAsk ? ' <button class="link small" id="markWhole">Mark the whole test again</button>' : '') + '</p>'
        : !(ai && ai.whole) && canAsk && a.answers.length ? '<p class="small whole-note">' + (ai ? 'This band is the average of your answers. ' : '') + '<button class="btn small" id="markWhole">Mark the whole test together</button></p>' : '';
      const head = ai ? '<div class="fb"><div class="fb-band"><span class="big">' + App.bandText(ai.band) + '</span><span>estimated speaking band<br><small>' + (ai.whole ? 'the whole test marked together, as the examiner does (' + ai.checked + ' answers)' : 'the average of ' + ai.checked + ' checked answer' + (ai.checked === 1 ? '' : 's')) + '</small></span></div>' + (App.remark.now(a.id) || (App.remark.strict(a) && !a.wholeChecking && !a.wholeError) ? '' : wholeLine) + App.remark.line(a) +
        App.spokenCrits(ai) +
        (ai.mistakes.length ? '<h3>Mistakes to fix</h3><ul class="fixes">' + ai.mistakes.map(m => '<li><del>' + esc(m.wrong) + '</del><ins>' + esc(m.right) + '</ins><small>' + esc(m.why) + '</small></li>').join('') + '</ul>' : '') +
        (ai.better.length ? '<h3>Better words</h3><ul class="better">' + ai.better.map(b => '<li><span><s>' + esc(b.word) + '</s> → <b>' + esc(b.instead) + '</b> <small>' + esc(b.why) + '</small></span>' + App.saveBtn(b.instead) + '</li>').join('') + '</ul>' : '') +
        (ai.tips.length ? '<h3>Next time</h3><ol class="tips">' + ai.tips.map(t => '<li>' + esc(t) + '</li>').join('') + '</ol>' : '') + '</div>'
        : '<div class="card"><h3>AI feedback</h3><p class="muted">' + (pending || a.wholeChecking ? '<span class="spinner"></span> Checking your answers…' : 'No answer could be checked yet. Fix the transcripts below (the browser may have misheard), then check again.') + '</p>' + (a.wholeChecking ? '' : wholeLine) + '</div>';
      const card = x => {
        const i = a.answers.indexOf(x), st = App.speechStats(x.transcript, x.seconds);
        return '<section class="card answer-card"><p class="eyebrow">' + (x.part === 2 ? 'Your talk' : 'Question') + (x.topic && x.part === 1 ? ' · ' + esc(x.topic) : '') + (x.fb ? ' · <span class="bandpill">' + App.bandText(x.fb.band) + '</span>' : '') + '</p><h3>' + esc(x.question) + '</h3>' +
          (x.clip ? '<audio controls data-clip="' + esc(x.clip) + '"></audio>' : '') +
          '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
          '<details' + (x.fb || x.checking ? '' : ' open') + '><summary class="small">Transcript and feedback</summary>' +
          '<label class="field small">' + label(x) + '<textarea rows="3" data-t="' + i + '">' + esc(x.transcript) + '</textarea></label>' +
          answerFeedback(x) + (!x.checking && (x.fbError || x.edited) && App.ai.url() ? '<button class="btn small ghost" data-recheck="' + i + '">Check this answer again</button>' : '') + '</details></section>';
      };
      el.innerHTML = '<div class="page wide sresult"><header class="page-head"><div><p class="eyebrow">Speaking · full test · analysis</p><h1>' + esc(a.plan.card ? a.plan.card.title : test.title) + '</h1><p class="muted">' + new Date(a.finishedAt).toLocaleDateString('en-GB') + ' · ' + a.answers.length + ' answers' + (pending ? ' · ' + pending + ' still being checked' : '') + '</p><p class="undo-line">' + App.undoButton(a) + '</p></div></header>' +
        '<div class="cols"><div>' + head + (App.topic ? App.topic.usedHTML(artWords(), a.answers.filter(x => x.part > 1).map(x => x.transcript).join(' '), a.plan.art || a.plan.kit) : '') + '</div><div>' +
        [1, 2, 3].map(p => {
          const xs = a.answers.filter(x => x.part === p);
          if (!xs.length) return '';
          return '<h2 class="parthead">' + PART_NAME[p] + (p === 2 && a.research ? ' <small class="muted">· research mode (10 minutes to prepare)</small>' : '') + '</h2>' + (p === 2 && a.plan.card ? '<div class="cuecard small"><p class="cue-topic">' + esc(a.plan.card.cue) + '</p><ul>' + a.plan.card.points.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' + (a.notes ? '<div class="notes-mini">' + esc(a.notes) + '</div>' : '') + '</div>' : '') + xs.map(card).join('');
        }).join('') +
        '</div></div><div class="row center"><a class="btn" href="#/today">Back to Today</a><a class="btn ghost" href="#/test/' + test.id + '">A new speaking test</a></div></div>';
      App.$$('audio[data-clip]', el).forEach(au => App.clips.get(au.dataset.clip).then(b => { if (b) { au.src = URL.createObjectURL(b); App.onLeave(() => URL.revokeObjectURL(au.src)); } else au.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: 'The recording is on the device you used.' })); }).catch(() => {}));
      App.$$('[data-t]', el).forEach(t => t.onchange = () => { const x = a.answers[t.dataset.t]; x.transcript = t.value; x.edited = x.byHand = true; x.heard = false; if (a.whole) a.wholeStale = true; App.save(); render(); });
      App.$$('[data-recheck]', el).forEach(b => b.onclick = () => { const x = a.answers[b.dataset.recheck]; x.edited = false; checkAnswer(a, x); render(); });
      const mw = App.$('#markWhole', el);
      if (mw) mw.onclick = () => { checkWhole(a); render(); };
      App.remark.wire(el);
    };
    // your words from the article: the copy kept with the try (an older try: the words the AI picked then)
    const artWords = () => {
      if (a.artWords) return a.artWords;
      const k = a.plan.kit && App.topic ? App.topic.kit(a.plan.kit) : null;
      return k && Array.isArray(k.words) ? k.words : [];
    };
    // checks that never finished (the page was closed or reloaded while they ran) → again; not the ones still running
    a.answers.forEach((x, i) => { if (x.checking && !flying.has('a:' + a.id + ':' + i)) { x.checking = false; checkAnswer(a, x); } });
    if (a.wholeChecking && !flying.has('w:' + a.id)) { a.wholeChecking = false; checkWhole(a); }
    render();
    redrawOn(el, a, render);
  };
})();
