// Speaking: questions (Part 1/3) or a cue card with 1 minute to prepare (Part 2). Each answer is recorded (kept on this
// device) and written down by the browser's speech recognition, then: playback, words per minute, filler words,
// and the AI examiner's feedback on fluency, vocabulary and grammar.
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
      (part === 2 ? '<p class="lead">You\'ll get a topic card. You have <b>1 minute</b> to make notes, then talk for <b>up to 2 minutes</b>. Try to keep going until the time is nearly up.</p>'
        : '<p class="lead">' + questions.length + ' questions. Answer each in ' + (part === 1 ? '2–4 sentences, with a reason or an example' : 'some depth: give reasons, examples and compare') + '. Up to ' + maxS + ' seconds each.</p>') +
      (canRecord ? '<p class="muted small">Your voice is recorded so you can listen back; it stays on this device. ' + (SR ? 'The browser also writes down what you say, for the AI check.' : 'This browser can\'t write down speech (Chrome can) — you can type a short transcript afterwards for the AI check.') + '</p>'
        : '<p class="muted small">This browser can\'t record. You can still practise: speak aloud, then type what you said.</p>') +
      '<button class="btn big" id="go">' + (canRecord ? 'Allow the microphone and start' : 'Start') + '</button>');
    App.$('#go', el).onclick = async () => {
      if (canRecord) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
        catch (e) { App.toast('The microphone was blocked — allow it in the browser and try again'); return; }
      }
      if (part === 2) prep(); else ask(0);
    };

    function prep() {
      frame('<p class="eyebrow">Prepare · 1 minute</p>' + cue() + '<label class="field">Notes (only you see them)<textarea id="notes" rows="4" placeholder="key words…"></textarea></label><button class="btn" id="ready">Start speaking now</button>');
      const stop = App.countdown(test.prepSeconds || 60, left => { App.$('#timer', el).textContent = App.fmtTime(left); }, () => speak(0));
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
    const render = state => {
      const totalWords = a.answers.reduce((n, x) => n + App.wordCount(x.transcript), 0);
      let aiBox;
      if (a.ai) aiBox = App.feedbackHTML(a.ai);
      else if (state === 'busy') aiBox = '<div class="card loading"><span class="spinner"></span> The AI examiner is reading your answers…</div>';
      else aiBox = '<div class="card"><h3>AI feedback</h3><p class="muted">' + (a.aiError ? esc(a.aiError) : !App.ai.url() ? 'The AI checker is not set up yet — see Settings.' : totalWords < 15 ? 'Not enough words were written down. Fix or type the transcripts below, then check.' : 'Not checked yet.') + '</p>' +
        (App.ai.url() ? '<button class="btn" id="check">Check with AI</button>' : '') + '<p class="small muted">The AI reads the transcript, so it judges fluency, vocabulary and grammar — not pronunciation. Listen to yourself for that.</p></div>';
      el.innerHTML = '<div class="page wide sresult"><header class="page-head"><div><p class="eyebrow">Speaking Part ' + test.part + ' · analysis</p><h1>' + esc(test.title) + '</h1><p class="muted">' + new Date(a.finishedAt).toLocaleDateString('en-GB') + '</p></div></header>' +
        '<div class="cols"><div>' + aiBox + '</div><div>' +
        a.answers.map((x, i) => {
          const st = App.speechStats(x.transcript, x.seconds);
          return '<section class="card answer-card"><p class="eyebrow">' + (test.part === 2 && i === 0 ? 'Your talk' : 'Question ' + (i + 1)) + '</p><h3>' + esc(x.question) + '</h3>' +
            (x.clip ? '<audio controls data-clip="' + esc(x.clip) + '"></audio>' : '') +
            '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
            '<label class="field small">Transcript (fix anything the browser misheard)<textarea rows="3" data-t="' + i + '">' + esc(x.transcript) + '</textarea></label></section>';
        }).join('') +
        (test.sample ? '<details class="card"><summary><h3>Sample answer</h3></summary><div class="essay">' + esc(test.sample).replace(/\n/g, '<br>') + '</div></details>' : '') +
        (test.phrases && test.phrases.length ? '<section class="card"><h3>Useful phrases</h3><ul class="phrases">' + test.phrases.map(p => '<li><span>' + esc(p) + '</span><button class="link save-phrase" data-phrase="' + esc(p) + '">' + (App.state.phrases.some(y => y.text === p) ? 'Saved ✓' : '+ Save') + '</button></li>').join('') + '</ul></section>' : '') +
        '</div></div><div class="row center"><a class="btn" href="#/today">Back to Today</a><a class="btn ghost" href="#/test/' + test.id + '">Record again</a></div></div>';
      App.$$('audio[data-clip]', el).forEach(au => App.clips.get(au.dataset.clip).then(b => { if (b) { au.src = URL.createObjectURL(b); App.onLeave(() => URL.revokeObjectURL(au.src)); } else au.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: 'The recording is on the device you used.' })); }).catch(() => {}));
      App.$$('[data-t]', el).forEach(t => t.onchange = () => { a.answers[t.dataset.t].transcript = t.value; App.save(); });
      const b = App.$('#check', el);
      if (b) b.onclick = check;
    };
    const check = async () => {
      render('busy');
      try {
        const r = await App.ai.call({ job: 'speaking', part: test.part, questions: test.questions, answers: a.answers.map(x => ({ question: x.question, transcript: x.transcript, seconds: x.seconds })) });
        a.ai = r.result; a.aiError = '';
      } catch (e) { a.aiError = e.message; }
      App.save();
      if (location.hash === '#/attempt/' + a.id) render();
    };
    const words = a.answers.reduce((n, x) => n + App.wordCount(x.transcript), 0);
    if (!a.ai && !a.aiError && App.ai.url() && words >= 15) check(); else render();
  };
})();
