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

  // ---------- the microphone ----------
  const CAN_RECORD = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  // the microphone you chose (your computer may have several), remembered on this device only
  const MIC = 'ielts-daily.mic';
  const micChosen = () => { try { return localStorage.getItem(MIC) || ''; } catch (e) { return ''; } };
  const micTrouble = e => ({
    NotAllowedError: /system/i.test(e.message) ? 'Your computer blocks the microphone. Allow it for the browser in the computer’s privacy settings, then try again.'
      : 'The microphone is blocked. Allow it for this site in the browser, then try again.',
    NotFoundError: 'No microphone was found. Plug one in or turn it on, then try again.',
    NotReadableError: 'Another program is using the microphone. Close that program, then try again.',
    slow: 'The microphone is taking too long to open. If the browser asks for it, press Allow, then try again.'
  }[e.name] || 'The microphone didn’t open. Try again.');

  // One microphone for a whole test. open() comes before every answer: it opens it the first time, and again when it was
  // lost in between (unplugged, taken by another program, the computer slept).
  function microphone() {
    let stream = null, opening = null, closed = false, ctx = null;
    const tracks = () => stream ? stream.getAudioTracks() : [];
    const live = () => tracks().some(t => t.readyState === 'live');
    const drop = () => { tracks().forEach(t => t.stop()); stream = null; };
    return {
      get stream() { return live() ? stream : null; },
      open() {
        if (live()) return Promise.resolve();
        const late = new Promise((res, rej) => { setTimeout(() => rej(Object.assign(new Error('slow'), { name: 'slow' })), 15000); });
        if (!opening) {
          const id = micChosen();
          opening = navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { ideal: id } } : true }).then(s => {
            if (closed) return s.getTracks().forEach(t => t.stop());      // you left while it was opening
            stream = s;
          });
          opening.catch(() => {}).then(() => { opening = null; });
        }
        return Promise.race([opening, late]);
      },
      change(id) { try { localStorage.setItem(MIC, id); } catch (e) {} drop(); },
      // how loud it is: → a function that gives the highest peak just now, 0 to 1, or null when this browser can't tell
      meter() {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx || !live()) return () => null;
        ctx = ctx || new Ctx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const from = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
        an.fftSize = 4096; from.connect(an);
        const wave = new Float32Array(an.fftSize), read = () => {
          if (!ctx || ctx.state !== 'running') return null;
          an.getFloatTimeDomainData(wave);
          return wave.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
        };
        read.end = () => from.disconnect();
        return read;
      },
      close() { closed = true; drop(); if (ctx) { ctx.close().catch(() => {}); ctx = null; } }
    };
  }
  // The microphones of this computer, to choose from → into `box`; nothing when there is only one
  async function micPicker(box, mic, changed) {
    const all = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'audioinput' && d.label);
    const real = all.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications'), usual = all.find(d => d.deviceId === 'default');
    if (real.length < 2 || !box.isConnected) return;
    const now = real.find(d => d.deviceId === micChosen()) || real.find(d => usual && usual.label.endsWith(d.label)) || real[0];
    box.innerHTML = '<label class="field">Microphone<select id="micPick">' + real.map(d => '<option value="' + esc(d.deviceId) + '"' + (d === now ? ' selected' : '') + '>' + esc(d.label) + '</option>').join('') + '</select></label>';
    App.$('#micPick', box).onchange = e => { mic.change(e.target.value); changed(); };
  }

  // ---------- one recording: the sound, and the browser's text of it ----------
  // Only one answer is listened to at a time: Chrome has one speech-to-text for all, and two of them end each other for ever.
  // on.text(what was said so far) · on.noText(): the browser can't write it down · on.lost(): the microphone stopped
  let listening = null;
  function recorder(mic, on) {
    if (listening) listening.drop();
    const stream = mic.stream, chunks = [], own = micChosen() ? stream.getAudioTracks()[0] : null;
    let mr = null, rec = null, finals = '', interim = '', running = true, fails = 0, later = 0, ended = null;
    const lost = () => { if (running) on.lost(); };
    try {
      mr = new MediaRecorder(stream);
      mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onerror = lost;
      mr.start(1000);
      stream.getAudioTracks().forEach(t => t.addEventListener('ended', lost, { once: true }));
    } catch (e) { mr = null; setTimeout(lost, 0); }
    // Chrome's speech-to-text ends after a silence: it goes on at once. When it doesn't work (no internet, for example) it is
    // asked again after longer and longer pauses, and then left alone: the recording is what the AI listens to.
    const listen = () => {
      if (!running) return;
      const r = rec = new SR(), at = Date.now();
      let why = '', got = false;
      r.lang = 'en-GB'; r.continuous = true; r.interimResults = true;
      r.onresult = e => {
        if (r !== rec) return;
        got = true; fails = 0; interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finals += e.results[i][0].transcript.trim() + ' ';
          else interim += e.results[i][0].transcript;
        }
        if (running) on.text((finals + interim).trim());
      };
      r.onerror = e => { why = e.error || 'error'; };
      r.onend = () => {
        if (r !== rec) return;
        rec = null;
        if (interim.trim()) { finals += interim.trim() + ' '; interim = ''; }      // the words it had not finished
        if (ended) ended();
        if (!running) return;
        fails = /^(not-allowed|service-not-allowed|language-not-supported)$/.test(why) ? 9 : got || (why !== 'network' && Date.now() - at > 1500) ? 0 : fails + 1;
        if (fails > 1) on.noText();
        if (fails < 6) later = setTimeout(listen, fails ? 250 * Math.pow(2, fails) : 0);
      };
      // (it listens to the computer's usual microphone, or to the one you chose where the browser can do that)
      const start = () => { if (own) try { return r.start(own); } catch (e) {} r.start(); };
      try { start(); } catch (e) { why = 'network'; r.onend(); }
    };
    if (SR) listen(); else on.noText();
    const quiet = () => { running = false; clearTimeout(later); if (listening === me) listening = null; };
    const me = listening = {
      drop() {
        quiet();
        const r = rec; rec = null;
        if (r) try { r.abort(); } catch (e) {}
        if (mr && mr.state !== 'inactive') try { mr.stop(); } catch (e) {}
      },
      // → { blob, transcript }; it never waits for ever for a browser that doesn't answer
      async stop() {
        quiet();
        const wait = (ms, start) => new Promise(res => { setTimeout(res, ms); start(res); });
        await Promise.all([
          rec && wait(1200, res => { ended = res; try { rec.stop(); } catch (e) { res(); } }),
          mr && mr.state !== 'inactive' && wait(3000, res => { mr.onstop = res; try { mr.stop(); } catch (e) { res(); } })
        ]);
        return { blob: new Blob(chunks, { type: (mr && mr.mimeType) || 'audio/webm' }), transcript: (finals + interim).trim() };
      }
    };
    return me;
  }

  // ---------- the recording, for the AI ----------
  const RATE = 16000, MAX_SECONDS = 400;      // 16 kHz mono is what the AI listens to; Google takes 20 MB at a time
  // recordings the browser had no room for: the AI can listen to them as long as this page is open
  const loose = new Map();
  const clipOf = (a, x) => { const id = a.id + ':' + a.answers.indexOf(x); return x.clip || (loose.has(id) ? id : ''); };
  async function keepClip(a, i, ans, blob) {
    if (!blob || !blob.size) return;
    const id = a.id + ':' + i;
    loose.delete(id);
    try { await App.clips.put(id, blob); ans.clip = id; }
    catch (e) { loose.set(id, blob); App.toast('The browser’s storage is full: you can’t play this answer later'); }
  }
  // the clips, one after another with a second of silence between them, as a WAV in base64 ('' = there is no sound to send,
  // 'silent' = there are recordings, but nothing can be heard in them)
  async function soundOf(ids) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext, tracks = [];
    if (!Ctx || !ids.length) return '';
    for (const id of ids) {
      const blob = id && (loose.get(id) || await App.clips.get(id));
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
    if (loud < 0.005) return 'silent';        // (the microphone was off, or it was the wrong one)
    const put = (o, s) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    put(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, n * 2, true);
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(new Blob([v.buffer], { type: 'audio/wav' })); });
    return url.slice(url.indexOf(',') + 1);
  }
  const MIN_WORDS = 2;      // even a short answer gets feedback (the whole test is marked at the end)
  // An answer the browser wrote (nearly) nothing for: the AI takes its words from the recording. The worker wants two words
  // for every answer, so these two stand in for them. They are never marked and never shown: the AI isn't shown the browser's
  // text when it listens, and marks that come back without the words it heard are thrown away.
  const STAND_IN = '(only recorded)', bare = x => App.wordCount(x.transcript) < MIN_WORDS;
  // why an answer has no words → a code, kept as its fbError
  const NO_WORDS = {
    short: 'Too few words were written down. Fix or type the transcripts below, then check.',
    empty: 'No speech was written down. Fix or type the transcripts below, then check.',
    silent: 'I couldn’t hear you: the recordings are silent. Check the microphone, then record again.',
    unheard: 'I couldn’t hear any words in the recordings. Check the microphone, then record again.'
  };
  // Asks for the marks of these answers of a try, with their recording if the worker can listen. When the recording can't be
  // sent (a slow line, for example) the text is marked alone. → the result; result.deaf says why Pronunciation is missing.
  async function askExaminer(body, a, answers) {
    const hears = await App.ai.hears(), got = hears ? await soundOf(answers.map(x => clipOf(a, x))).catch(() => '') : '', sound = got === 'silent' ? '' : got;
    const ask = (s, xs) => App.ai.call(Object.assign({}, body, { questions: xs.map(x => x.question),
      answers: xs.map(x => Object.assign(toSend(x), { part: body.part }, bare(x) ? { transcript: STAND_IN } : {})) }), s ? 180 : 120, s).then(r => r.result);
    const written = answers.filter(x => !bare(x)), all = written.length === answers.length;
    let r = sound ? await ask(sound, answers).catch(e => { if (e.answered || !all) throw e; return null; }) : null;
    if (r && !r.heard && !all) r = null;
    if (!r && !written.length) {
      if (hears === null && App.ai.url()) throw new Error('Could not reach the AI checker (check the internet, or the address in Settings)');
      throw Object.assign(new Error('no words'), { code: answers.some(x => App.wordCount(x.transcript)) ? 'short' : got === 'silent' ? 'silent' : sound ? 'unheard' : 'empty' });
    }
    if (!r) r = await ask('', written);
    if (!r || !r.criteria) throw new Error('The AI checker sent no marks. Try again');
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

  // a pool that fills while you speak: full when the time is up
  const TALK = '<div class="pool talk" aria-hidden="true"><i></i></div>';
  const fill = (el, left, limit) => { const dry = App.$('.talk > i', el); if (dry) dry.style.setProperty('--to', Math.min(100, (1 - left / limit) * 100).toFixed(1) + '%'); };
  const setTimer = (el, left, red) => { const t = App.$('#timer', el); if (t) { t.textContent = App.fmtTime(left); t.classList.toggle('low', !!red); } };
  // the bar and one narrow page; the question is the page's heading, or the test's title when there is none
  const page = (test, facts, inner) => '<div class="exam speaking">' + App.examBar(test, facts, '', !/<h1/.test(inner)) + '<div class="page narrow">' + inner + '</div></div>';

  // The start button opens the microphone, once, however often it is pressed. → what went wrong ('' = it is open)
  const MIC_NOTE = trouble => '<p class="small' + (trouble ? ' warnc' : '') + '" id="micNote" role="alert">' + esc(trouble || '') + '</p>';
  async function openMic(el, mic, btn) {
    const all = App.$$('.btn.big', el), word = btn.textContent, note = App.$('#micNote', el);
    const tell = (text, wrong) => { note.textContent = text; note.classList.toggle('warnc', wrong); };
    let trouble = '';
    all.forEach(b => { b.disabled = true; });
    btn.textContent = 'Opening the microphone…'; tell('', false);
    const hint = setTimeout(() => tell('If the browser asks for the microphone, press Allow.', false), 2500);
    await mic.open().catch(e => { trouble = micTrouble(e); });
    clearTimeout(hint);
    all.forEach(b => { b.disabled = false; });
    btn.textContent = word; tell(trouble, true);
    return trouble;
  }

  // ---------- one answer ----------
  // what is on the screen for it: the sign, the pool that fills with the time, what was heard; then the button
  const answerBox = (asking, word) => '<div class="rec wait"><span class="dot"></span><span id="recState">' + (asking ? 'The examiner is asking…' : 'Get ready…') + '</span>' +
    (asking ? '<button class="link" id="skip">Answer now</button>' : '') + '</div>' + TALK + '<p class="live muted small" id="live"></p><div class="mic-help" id="micHelp"></div>' +
    '<button class="btn" id="next" disabled>' + word + '</button>';
  // The time and the button come first and need nothing else. Whatever happens to the microphone, the recorder, the browser's
  // speech-to-text or the moving water, the time runs and you can finish the answer.
  // o: limit (seconds), text(what you said so far), done({ seconds, transcript, blob }) → call it when you leave the page
  const HEARD = 0.02;        // as loud as this is a voice (1 = as loud as it gets)
  function takeAnswer(el, mic, o) {
    const at = s => App.$(s, el), sign = at('.rec'), btn = at('#next'), word = btn.textContent;
    let r = null, loud = null, watch = 0, stopTimer = null, started = 0, gone = false, over = false;
    const state = (text, wait) => { at('#recState').textContent = text; sign.classList.toggle('wait', !!wait); };
    const help = html => { at('#micHelp').innerHTML = html; const b = at('#micAgain'); if (b) b.onclick = again; };
    const type = () => {
      if (at('#typed')) return;
      at('#micHelp').insertAdjacentHTML('afterend', '<label class="field">What you said (roughly)<textarea id="typed" rows="3"></textarea></label>');
      at('#typed').oninput = e => { if (o.text) o.text(e.target.value); };
    };
    const deaf = () => { clearInterval(watch); if (loud && loud.end) loud.end(); loud = null; sign.style.removeProperty('--loud'); sign.classList.remove('ear', 'mute'); };
    const halt = () => { deaf(); if (stopTimer) stopTimer(); stopTimer = null; };
    const again = () => { halt(); if (r) r.drop(); r = null; go(); };      // the same question, from its first second

    async function go() {
      let trouble = null;
      btn.disabled = true;
      const skip = at('#skip');
      if (skip) skip.remove();
      if (mic && !mic.stream) {
        state('Opening the microphone…', true); help('');
        await mic.open().catch(e => { trouble = e; });
        if (gone) return;
        if (!mic.stream && !trouble) trouble = {};
      }
      started = Date.now();
      stopTimer = App.countdown(o.limit, left => { setTimer(el, left, left < 10); fill(el, left, o.limit); }, finish);
      btn.disabled = false; btn.onclick = finish;
      const live = mic && !trouble, box = at('#typed');
      state(live ? 'Recording, speak now' : 'Speak now', !live);
      help(trouble ? '<p class="warnc">' + esc(micTrouble(trouble)) + ' Until then you can type your answer.</p><button class="btn small ghost" id="micAgain">Try again</button>' : '');
      if (!live) type(); else if (box && !box.value.trim()) box.parentElement.remove();
      try { App.water(at('.talk')); } catch (e) { console.error(e); }
      if (live) listen();
    }
    function listen() {
      const since = Date.now();
      let words = 0, hits = 0, now = '', stopped = false;
      r = recorder(mic, {
        text(t) { words = App.wordCount(t); at('#live').textContent = words + ' word' + (words === 1 ? '' : 's') + ' heard'; if (o.text) o.text(t); },
        noText() {
          App.ai.hears().then(yes => {
            if (gone || over || stopped) return;
            at('#live').textContent = 'The browser can’t write down your words now. ' + (yes ? 'The AI will listen to your recording.' : 'Type them below.');
            if (!yes) type();
          });
        },
        lost() {
          if (gone || over || stopped) return;
          stopped = true; deaf();
          state('The microphone stopped', true);
          help('<p>What you said until then is kept. Finish this answer, or start it again.</p><button class="btn small ghost" id="micAgain">Start this answer again</button>');
        }
      });
      try { loud = mic.meter(); } catch (e) { console.error(e); return; }
      // the sign moves with your voice, and the words beside it say whether anything arrives
      watch = setInterval(() => {
        const x = loud();
        sign.style.setProperty('--loud', Math.min(1, (x || 0) * 3).toFixed(2));
        sign.classList.toggle('ear', x != null);
        if (x > HEARD) hits++;
        const is = hits > 2 || words ? 'yes' : x != null && Date.now() - since > 5000 ? 'no' : '';
        if (is === now) return;
        now = is;
        sign.classList.toggle('mute', is === 'no');
        if (is === 'yes') { state('Recording. I can hear you'); if (!at('#micHelp').contains(document.activeElement)) help(''); return; }
        state('I can’t hear you');
        help('<p>Speak a little louder. If this doesn’t change, check that your microphone is on and not muted.</p><div id="micBox"></div>');
        micPicker(at('#micBox'), mic, again);
      }, 100);
    }
    async function finish() {
      if (over || gone) return;
      over = true; halt();
      const seconds = Math.round((Date.now() - started) / 1000);
      btn.disabled = true; btn.textContent = 'Saving…';
      const out = r ? await r.stop() : {}, typed = at('#typed');
      btn.textContent = word;
      o.done({ seconds, blob: out.blob, transcript: (typed && typed.value.trim()) || out.transcript || '' });
    }
    go();
    return () => { gone = true; halt(); if (r) r.drop(); };
  }

  App.speakingTest = function (el, test) {
    const old = Object.values(App.state.attempts).find(x => x.testId === test.id && !x.finishedAt);
    if (old) delete App.state.attempts[old.id];          // a half-done speaking try starts again
    const a = App.openAttempt(test, { answers: [] });
    const part = test.part, questions = test.questions || [], maxS = test.seconds || (part === 2 ? 120 : 45);
    const mic = CAN_RECORD() ? microphone() : null;
    let alive = true, busy = false, stopAnswer = () => {};
    App.focusMode();
    App.guard('Leave the speaking test? This try will be lost.');
    App.onLeave(() => { alive = false; stopAnswer(); if (mic) mic.close(); });

    const frame = inner => { el.innerHTML = page(test, App.testFacts(test), inner); };
    const cue = () => test.cueCard ? '<div class="cuecard"><p class="cue-topic">' + esc(test.cueCard.topic) + '</p>' + (test.cueCard.points.length ? '<p>You should say:</p><ul>' + test.cueCard.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') + '</div>' : '';
    // a talk on the question of a band 9 essay (js/views/extra.js): the words you picked in it are on the screen
    const nine = test.extra === 'nine', mine = () => nine ? App.myWords.list(test.words) : [], chips = t => App.topic ? App.topic.chips(mine(), t || '', 'essay') : '';

    // intro
    frame('<h1>' + (nine ? 'Speak about the essay’s question' : 'Speaking Part ' + part) + '</h1>' +
      (nine ? '<p class="lead">You’ll see the question of the essay and the words you picked. You have <b>1 minute</b> to make notes, then talk for <b>up to 2 minutes</b>: say what you think, give reasons and examples, and use your words.</p>' +
          '<p class="small muted"><b>Research mode</b> gives you <b>10 minutes</b> to get ready.</p>'
        : part === 2 ? '<p class="lead">You’ll get a topic card. You have <b>1 minute</b> to make notes, then talk for <b>up to 2 minutes</b>. Try to keep going until the time is nearly up.</p>' +
          '<p class="small muted"><b>Research mode</b> (for practice) gives you <b>10 minutes</b> to get ready any way you like: look up words, plan each point, write phrases.</p>'
        : '<p class="lead">' + questions.length + ' questions. Answer each in ' + (part === 1 ? '2 to 4 sentences, with a reason or an example' : 'some depth: give reasons, examples and compare') + '. Up to ' + maxS + ' seconds each.</p>') +
      (mic ? '<p class="muted small">Your voice is recorded: you can listen back, and with the AI check on it is sent to Google’s AI so it can hear your Pronunciation. ' + (SR ? 'The browser also writes down what you say.' : 'This browser can’t write down speech (Chrome can): the AI takes your words from the recording.') + '</p>'
        : '<p class="muted small">This browser can’t record. You can still practise: speak aloud, then type what you said.</p>') +
      '<div class="row wrap"><button class="btn big" id="go">' + (mic ? 'Allow the microphone and start' : 'Start') + '</button>' +
      (part === 2 ? '<button class="btn big ghost" id="goResearch">Research mode, 10 minutes</button>' : '') + '</div>' + MIC_NOTE());
    let prepSeconds = test.prepSeconds || 60;
    const begin = async (btn, research) => {
      if (busy) return;
      busy = true;      // (and it stays so once the test has started)
      if (mic && await openMic(el, mic, btn)) { busy = false; return; }
      if (!alive) return;
      if (research) { prepSeconds = 600; a.research = true; a.prep = 600; }
      if (part === 2) prep(); else ask(0);
    };
    App.$('#go', el).onclick = e => begin(e.currentTarget, false);
    if (App.$('#goResearch', el)) App.$('#goResearch', el).onclick = e => begin(e.currentTarget, true);

    function prep() {
      const research = prepSeconds > 60;
      frame('<h1>' + (research ? 'Research mode, 10 minutes to get ready' : 'Prepare, 1 minute') + '</h1>' + cue() +
        (research ? '<p class="research-hint small">Use the time any way you like: look up words, plan what to say for each point, write useful phrases. Press the button when you are ready: you don’t have to wait for the 10 minutes.</p>' : '') +
        '<label class="field">Notes (only you see them)<textarea id="notes" rows="' + (research ? 10 : 4) + '" placeholder="' + (research ? 'your plan, words and phrases…' : 'key words…') + '"></textarea></label>' + chips() + '<button class="btn" id="ready">Start speaking now</button>');
      const stop = App.countdown(prepSeconds, left => setTimer(el, left), () => speak(0));
      App.$('#ready', el).onclick = () => { stop(); a.notes = App.$('#notes', el).value; speak(0); };
    }
    function ask(i) { if (i >= questions.length) return finish(); speak(i); }

    function speak(i) {
      const notes = a.notes || (App.$('#notes', el) ? App.$('#notes', el).value : '');
      if (notes) a.notes = notes;
      const q = part === 2 && i === 0 ? test.cueCard.topic : questions[i];
      const limit = part === 2 && i > 0 ? 40 : maxS, total = part === 2 ? Math.max(1, questions.length) : questions.length;
      frame((part === 2 && i === 0 ? '<h1>Your talk</h1>' + cue() + (a.notes ? '<p class="notes-mini">' + esc(a.notes) + '</p>' : '')
        : '<h1 class="question">' + esc(q) + '</h1><p class="facts">' + (part === 2 ? 'Follow-up question' : 'Question ' + (i + 1) + ' of ' + total) + '</p>') +
        chips() + answerBox(false, i + 1 < total ? 'Next question' : 'I’ve finished'));
      stopAnswer = takeAnswer(el, mic, { limit, text: t => { if (nine) App.topic.mark(el, mine(), t); }, async done(out) {
        const ans = { question: q, seconds: out.seconds, transcript: out.transcript };
        await keepClip(a, i, ans, out.blob);
        a.answers[i] = ans;
        App.save(true);
        if (!alive) return;
        if (part === 2) { if (i + 1 < total) speak(i + 1); else finish(); } else ask(i + 1);
      } });
    }

    function finish() {
      if (mic) mic.close();
      a.finishedAt = Date.now();
      if (nine) a.artWords = App.topic.snapshot(test.words);
      if (!test.extra) App.plan.taskDone('speaking', a.id);       // (an extra task doesn't count for the day)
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
      else if (a.ai) aiBox = App.feedbackHTML(a.ai, App.remark.line(a));
      else aiBox = '<div class="card"><h2>AI feedback</h2><p class="muted">' + (a.aiError ? esc(a.aiError) : !App.ai.url() ? 'The AI checker is not set up yet. Set it up in Settings.' : totalWords < 15 && !sounds ? 'Not enough words were written down. Fix or type the transcripts below, then check.' : 'Not checked yet.') + '</p>' +
        (App.ai.url() ? '<button class="btn" id="check">Check with AI</button>' : '') + '<p class="small muted">The AI listens to your recording and marks the four official criteria: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation.</p></div>';
      el.innerHTML = '<div class="page wide sresult"><header class="page-head"><h1>' + esc(test.title) + '</h1><p class="facts"><span>' + (a.extra ? 'Your talk on the question of a band 9 essay' : 'Speaking Part ' + test.part + ' analysis') + '</span>' + (a.research ? ' <span>research mode (10 minutes to prepare)</span>' : '') + ' <span>' + new Date(a.finishedAt).toLocaleDateString('en-GB') + '</span></p><p class="undo-line">' + App.undoButton(a) + '</p></header>' +
        '<div class="cols"><div>' + aiBox + '</div><div>' + (a.extra ? App.topic.usedHTML(a.artWords, a.answers.map(x => x.transcript).join(' '), String(test.words || '').slice(3), 'essay') : '') +
        a.answers.map((x, i) => {
          const st = App.speechStats(x.transcript, x.seconds);
          return '<section class="card answer-card"><h2>' + esc(x.question) + '</h2><p class="facts small">' + (test.part === 2 && i === 0 ? 'Your talk' : 'Question ' + (i + 1)) + '</p>' +
            (x.clip ? '<audio controls data-clip="' + esc(x.clip) + '"></audio>' : '') +
            '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
            '<label class="field small">' + label(x) + '<textarea rows="3" data-t="' + i + '">' + esc(x.transcript) + '</textarea></label></section>';
        }).join('') +
        (test.sample ? '<details class="card"><summary><h2>Sample answer</h2></summary><div class="essay">' + esc(test.sample).replace(/\n/g, '<br>') + '</div></details>' : '') +
        (test.phrases && test.phrases.length ? '<section class="card"><h2>Useful phrases</h2><ul class="phrases">' + test.phrases.map(p => '<li><span>' + esc(p) + '</span>' + App.saveBtn(p) + '</li>').join('') + '</ul></section>' : '') +
        '</div></div><div class="row center"><a class="btn" href="#/today">Back to Today</a><a class="btn ghost" href="#/test/' + test.id + '">Record again</a></div></div>';
      App.$$('audio[data-clip]', el).forEach(au => App.clips.get(au.dataset.clip).then(b => { if (b) { au.src = URL.createObjectURL(b); App.onLeave(() => URL.revokeObjectURL(au.src)); } else au.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: 'The recording is on the device you used.' })); }).catch(() => {}));
      App.$$('[data-t]', el).forEach(t => t.onchange = () => { const x = a.answers[t.dataset.t]; x.transcript = t.value; x.byHand = true; x.heard = false; App.save(); });
      const b = App.$('#check', el);
      if (b) b.onclick = check;
      App.remark.wire(el);
      App.water(App.$('.fb-band .pool', el));
    };
    const check = () => { markPart(a, test); render(); };
    const words = a.answers.reduce((n, x) => n + App.wordCount(x.transcript), 0), sounds = a.answers.some(x => clipOf(a, x));
    if (!a.ai && !a.aiError && App.ai.url() && (words >= 15 || sounds)) check(); else render();
    redrawOn(el, a, render);
  };

  // =====================================================================================================
  // The full Speaking test, like the exam: Part 1 (10 questions, two on each of 5 topics), Part 2 (a cue card:
  // press Prep → notepad + 1 minute, or Research mode → 10 minutes; then 10 red seconds to start, or recording starts
  // by itself; up to 2 minutes), Part 3 (discussion on the same subject). Every answer is checked by the AI in the
  // background and its feedback is shown after the answer; at the end the whole test gets one mark, as an examiner
  // gives it. The words you collected from today's article are on the screen in Parts 2 and 3.
  // =====================================================================================================
  const LIMIT = { 1: 40, 2: 120, 3: 60 };
  // ---------- what you have been asked ----------
  // state.asked: a Part 1 question ('topic id.its place in the list') or a cue card → when. It is written down at the moment
  // you are asked, so a test you leave halfway, or remove later, counts too.
  const asked = (key, at) => { if (key) App.state.asked[key] = Math.max(App.state.asked[key] || 0, at || Date.now()); };
  // tests from before this was kept (until 26 December 2026): from their questions, or their answers when left halfway
  function askedBefore(bank) {
    const place = {};
    bank.part1.forEach(t => t.questions.forEach((q, i) => { place[q] = t.id + '.' + i; }));
    Object.values(App.state.attempts).filter(a => a.exam && a.plan).forEach(a => {
      const at = a.finishedAt || a.startedAt, qs = a.finishedAt ? (a.plan.p1 || []).map(x => x.q) : a.answers.map(x => x.question);
      qs.forEach(q => asked(place[q], at));
      if (a.plan.card && !a.plan.kit && (a.finishedAt || a.answers.some(x => x.part > 1))) asked(a.plan.card.id, at);
    });
  }
  // Part 1: five different topics and two questions on each. First come questions you have never been asked, at random; when
  // there are none left, the ones you were asked longest ago. A topic of the last week waits while others have new questions,
  // and a topic with many new questions has a better chance: so the last new ones are not all on the same few topics.
  const TOPICS = 5, WEEK = 7 * 86400000;
  function pickPart1(bank, at) {
    const now = Date.now(), rows = App.shuffle(bank.part1.filter(t => t.questions.length > 1)).map(t => {
      const when = t.questions.map((q, i) => at[t.id + '.' + i] || 0), pairs = (t.together || []).slice(), tied = pairs.flat();
      when.forEach((x, j) => when.slice(0, j).forEach((y, i) => {
        if (!tied.includes(i) && !tied.includes(j) && !(t.apart || []).some(p => p[0] === i && p[1] === j)) pairs.push([i, j]);
      }));
      const fresh = p => p.filter(i => !when[i]).length, last = p => Math.max(when[p[0]], when[p[1]]);
      const best = App.shuffle(pairs).sort((p, q) => fresh(q) - fresh(p) || last(p) - last(q))[0];
      return { t, best, fresh: fresh(best), last: last(best), recent: Math.max(...when) > now - WEEK, chance: when.filter(x => !x).length + Math.random() * 8 };
    });
    rows.sort((x, y) => y.fresh - x.fresh || (x.fresh === 2 ? x.recent - y.recent || y.chance - x.chance : x.last - y.last));
    return App.shuffle(rows.slice(0, TOPICS)).flatMap(x => x.best.map(i => ({ id: x.t.id + '.' + i, topic: x.t.topic, q: x.t.questions[i] })));
  }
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
    const bank = App.speakingBank || { part1: [], cards: [] }, at = App.state.asked;
    askedBefore(bank);
    // Parts 2 & 3 on the subject of the article you read today, when there is one
    const kitCard = App.topic ? App.topic.speakingCard() : null;
    const card = kitCard || App.shuffle(bank.cards).sort((x, y) => (at[x.id] || 0) - (at[y.id] || 0))[0] || null;
    return { p1: pickPart1(bank, at), card, p3: card ? card.part3.slice(0, 5) : [], kit: kitCard ? kitCard.kit : '', art: wordsFrom() };
  }
  App.speakingExamPlan = makePlan;

  // the examiner's voice (the browser's own text-to-speech)
  const canSpeak = 'speechSynthesis' in window;
  let hush = () => {}, speaking = null;      // ends what the examiner is saying · (Chrome forgets a sentence that nobody holds)
  function say(text) {
    hush();
    return new Promise(res => {
      if (!canSpeak || App.state.settings.examinerVoice === false) return res();
      const synth = window.speechSynthesis, u = speaking = new SpeechSynthesisUtterance(text), vs = synth.getVoices().filter(v => /^en(-|_)GB/i.test(v.lang));
      if (vs.length) u.voice = vs[0];
      u.lang = 'en-GB'; u.rate = 0.95;
      let done = false, begun = false;
      const end = () => { if (!done) { done = true; res(); } }, stop = () => { if (!done) { synth.cancel(); end(); } };
      hush = stop;
      u.onstart = () => { begun = true; }; u.onend = end; u.onerror = end;
      setTimeout(() => { if (!begun) stop(); }, 3000);      // no voice comes out: you don't wait for it
      setTimeout(end, 1500 + App.wordCount(text) * 450);    // some browsers never fire onend
      synth.speak(u);
    });
  }

  // IELTS rounding: the average of the criteria to the nearest half band
  const round = x => { const w = Math.floor(x), r = x - w; return r >= 0.75 ? w + 1 : r >= 0.25 ? w + 0.5 : w; };
  const overall = crit => round(Object.values(crit).reduce((n, c) => n + c.band, 0) / Object.keys(crit).length);
  // A recording doesn't change. So when a later check had only the text (the recording is on your other device, or could not
  // be sent), the Pronunciation mark made from it stays.
  function keepPron(now, was) {
    const p = was && was.criteria && was.criteria.pronunciation;
    if (p && !now.criteria.pronunciation) { now.criteria.pronunciation = p; delete now.deaf; now.band = overall(now.criteria); }
    return now;
  }
  // what was counted in an answer (undefined with an older worker)
  const tally = fb => { const c = (fb && fb.criteria) || {}, l = c.lexical || {}, g = c.grammar || {}; return Array.isArray(l.used) ? { words: l.used, grammar: g.used || [], clean: g.clean } : undefined; };
  // the checks running in this page: a "checking" mark with none running here was cut off (the page was closed or
  // reloaded while it ran), so the summary starts it again
  const flying = new Map();     // key → the promise of that check
  // the try as it is in the state now (a copy from your other window may have replaced the object meanwhile)
  const liveOf = a => (App.state.attempts && App.state.attempts[a.id]) || a;
  // one answer → the AI check (in the background); the result is kept on the answer
  function checkAnswer(a, ans) {
    // (an answer without words is still listened to, unless you emptied its text yourself)
    if (bare(ans) && (ans.byHand || !clipOf(a, ans))) { ans.fb = null; ans.fbError = App.wordCount(ans.transcript) ? 'short' : 'empty'; App.save(); return Promise.resolve(); }
    if (!App.ai.url()) { ans.fbError = 'off'; App.save(); return Promise.resolve(); }
    const i = a.answers.indexOf(ans), key = 'a:' + a.id + ':' + i;
    ans.fbError = ''; ans.checking = true;
    const run = askExaminer({ job: 'speaking', part: ans.part, prep: ans.part === 2 && ans.prep > 60 ? ans.prep : undefined }, a, [ans])
      // (an older worker refuses answers under 15 words)
      .then(fb => ({ fb }), e => ({ err: e.code || (/not enough speech/i.test(e.message) ? 'short' : e.message) }))
      .then(o => {
        flying.delete(key);
        const A = liveOf(a), x = (A.answers && A.answers[i]) || ans;
        if (o.fb) { hear(x, (o.fb.heard || [])[0]); delete o.fb.heard; loose.delete(a.id + ':' + i); x.fb = keepPron(o.fb, x.fb); x.fbError = ''; delete x.again; }
        else { x.fbError = o.err; if (NO_WORDS[o.err]) x.fb = null; }
        x.checking = false; summarise(A); App.save(); App.emit('speaking-fb');
      });
    flying.set(key, run);
    return run;
  }
  // the whole test → one mark, as the examiner gives it: on the average performance across the parts
  function checkWhole(a) {
    if (!App.ai.url()) return Promise.resolve();
    const key = 'w:' + a.id;
    a.wholeChecking = true; a.wholeError = ''; a.wholeStale = false;
    // first the answers still being listened to: the whole test is marked from what was heard in them
    const run = Promise.all(a.answers.map((x, i) => flying.get('a:' + a.id + ':' + i))).then(() => {
      const A = liveOf(a), ys = A.answers.filter(x => App.wordCount(x.transcript));
      A.wholeN = ys.length;
      if (ys.reduce((n, x) => n + App.wordCount(x.transcript), 0) < 15) { A.whole = null; throw new Error('short'); }
      return App.ai.call({ job: 'speaking', whole: true, part: 1, prep: A.research ? A.prep : undefined, questions: ys.map(x => x.question),
        answers: ys.map(x => Object.assign(toSend(x), { heard: x.heard || undefined, pronunciation: (x.fb && x.fb.criteria && x.fb.criteria.pronunciation) || undefined, used: tally(x.fb) })) }, 150);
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
  const redrawOn = (el, a, render) => { const draw = () => {
    if (location.hash.indexOf('#/attempt/' + a.id) !== 0) return;
    const typing = document.activeElement;
    if (typing && typing.matches && typing.matches('[data-t]') && el.contains(typing)) typing.addEventListener('blur', () => setTimeout(() => { if (el.contains(typing)) render(); }, 0), { once: true });
    else render();
  }; onFeedback(draw); App.remark.onChange(draw); };

  // the band: the mark for the whole test when there is one; until then (or with an older worker) the average of
  // the answers checked so far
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
    // (what was counted in the answers, put together: each word and each kind of grammar once)
    const all = fbs.map(x => tally(x.fb)).filter(Boolean), once = (key, name) => { const seen = {}; all.forEach(t => t[key].forEach(v => { if (!seen[v[name].toLowerCase()]) seen[v[name].toLowerCase()] = v; })); return Object.values(seen); };
    if (all.length && crit.lexical && crit.grammar) {
      crit.lexical.used = once('words', 'text'); crit.grammar.used = once('grammar', 'name');
      const clean = all.map(t => t.clean).filter(Array.isArray), known = Math.min(4, ...clean.map(c => c.length));      // (older marks have two or three numbers)
      if (clean.length) crit.grammar.clean = [0, 1, 2, 3].slice(0, known).map(i => clean.reduce((n, c) => n + c[i], 0));
    }
    const heavy = m => m.level != null ? m.level : m.size === 'big' ? 3 : 1;
    const take = (key, n) => { const out = []; fbs.forEach(x => (x.fb[key] || []).forEach(v => { if (out.length < n && !out.some(o => JSON.stringify(o) === JSON.stringify(v))) out.push(v); })); return out; };
    a.ai = {
      band: overall(crit), criteria: crit, deaf,
      strengths: take('strengths', 4), mistakes: take('mistakes', 99).sort((x, y) => heavy(y) - heavy(x)).slice(0, 8), better: take('better', 8),
      tips: (a.answers.find(x => x.part === 2 && x.fb) || fbs[fbs.length - 1]).fb.tips || [], checked: fbs.length
    };
  }

  // a practice test of one part: all its answers are marked in one go
  function markPart(a, test) {
    const key = 'p:' + a.id;
    if (flying.has(key)) return flying.get(key);
    const at = a.answers.map((x, i) => i).filter(i => App.wordCount(a.answers[i].transcript) || clipOf(a, a.answers[i])), xs = at.map(i => a.answers[i]);
    const run = askExaminer({ job: 'speaking', part: test.part, prep: a.research ? 600 : undefined }, a, xs)
      .then(r => ({ r }), e => ({ err: NO_WORDS[e.code] || e.message || 'The AI check failed' }))
      .then(o => {
        flying.delete(key);
        const A = liveOf(a);
        if (o.r) { at.forEach((i, n) => { if (A.answers[i]) hear(A.answers[i], (o.r.heard || [])[n]); }); delete o.r.heard; A.ai = keepPron(o.r, A.ai); A.aiError = ''; } else A.aiError = o.err;
        App.save(); App.emit('speaking-fb');
      });
    flying.set(key, run);
    return run;
  }

  // ---------- marking an old test again (js/remark.js) ----------
  // Until 22 December 2026 the AI read only the browser's text. Now it listens to the recordings, which are on the device you
  // used. A test that was stopped halfway (Google busy, the page closed) goes on with the answers that are left.
  const FAIR_SINCE = Date.UTC(2026, 11, 22, 18, 45);
  const strict = a => a.finishedAt < FAIR_SINCE;      // from the old checker, not just marked without the recording
  const TEXT_ONLY = 'only the browser’s text, which is often wrong';
  const SPEAKING = App.remark.kinds.speaking = {
    noun: 'speaking test', unit: 'test', doing: 'listening to your recordings again', from: ' from my recordings',
    notReady: 'The recordings are on another device. Open the site on the device where you did the speaking test and press the button there.',
    // (a newer test without Pronunciation: its recording could not be sent then)
    old: a => strict(a) || !(a.ai.criteria || {}).pronunciation,
    left: a => a.remarking ? a.answers.filter(x => x.again).length : 0,
    why: list => list.some(strict) ? 'marked by the old checker. It read ' + TEXT_ONLY + ', and was too strict.' : 'marked without listening to the recordings: the AI had ' + TEXT_ONLY + '.',
    line: a => strict(a) ? 'These marks are from the old checker: it read ' + TEXT_ONLY + ', and was too strict.' : 'The AI didn’t listen to your recordings of this test: it marked ' + TEXT_ONLY + '.',
    async ready(ids) {
      const here = [];
      for (const id of ids) {
        const a = App.state.attempts[id] || {};
        // (a test the AI has already heard: what it heard is enough, and its Pronunciation marks stay)
        let n = ((a.ai || {}).criteria || {}).pronunciation ? 1 : 0;
        for (const x of a.answers || []) if (!n && x.clip && await App.clips.get(x.clip).catch(() => null)) n++;
        if (n) here.push(id);
      }
      const away = ids.length - here.length;
      return !away || confirm((here.length ? 'The recordings of ' + away + ' test' + (away === 1 ? '' : 's') + ' are' : 'The recordings are') + ' not on this device, so the AI can’t listen to them. It is better to open the site on the device where you did the speaking test and press the button there.\n\nMark from the written text only? (Pronunciation will not be marked.)') ? ids : here;
    },
    async run(first, q, tell) {
      const id = first.id, get = () => App.state.attempts[id];
      let a = first;
      if (!a.remarking) {
        a.remarking = true;
        a.oldBand = a.ai.band;
        a.answers.forEach(x => { if (x.edited) x.byHand = true; if (!bare(x) || x.clip) x.again = true; else delete x.again; });
      }
      if (!a.exam) {
        const test = await App.loadTest(a.testId), run = markPart(a, test);
        tell();
        await run;
        a = get();
        if (!a) return '';
        if (a.aiError) { const e = a.aiError; a.aiError = ''; return e; }
      } else {
        const todo = a.answers.map((x, i) => i).filter(i => a.answers[i].again);
        let misses = 0, why = '';
        // one at a time: the free limit is per minute
        for (const i of todo) {
          a = get();
          if (!a || !a.answers[i]) return '';
          const run = checkAnswer(a, a.answers[i]);
          q.step = 'answer ' + (todo.indexOf(i) + 1) + ' of ' + todo.length;
          tell();
          await run;
          a = get();
          const x = a && a.answers[i];
          if (!x) return '';
          if (NO_WORDS[x.fbError]) delete x.again;
          if (x.again) { why = x.fbError; if (++misses === 2) break; } else misses = 0;
        }
        if (SPEAKING.left(a)) { App.save(); return why || 'The AI check failed'; }
        a.whole = null; summarise(a);         // from here on the band is made of the new marks
        const run = checkWhole(a);
        q.step = 'now the whole test together';
        tell();
        await run;
        a = get();
        if (!a) return '';
      }
      a.answers.forEach(x => delete x.again);
      delete a.remarking;
      a.remarkedAt = Date.now();
      App.save();
      return '';
    }
  };

  // a short version of the AI feedback for one answer
  const label = x => x.heard ? 'What the AI heard in your recording (fix it if it is wrong)' : x.byHand ? 'Transcript (corrected by you)' : 'Transcript (fix anything the browser misheard)';
  function answerFeedback(x) {
    if (x.checking) return '<div class="fbmini loading"><span class="spinner"></span> The AI examiner is listening to this answer… you can go on, it will be here when you finish.</div>';
    if (x.fbError === 'silent' || x.fbError === 'unheard') return '<div class="fbmini"><p class="warnc"><b>I couldn’t hear you.</b> ' +
      (x.fbError === 'silent' ? 'This recording is silent. Check that the microphone is on and not muted.' : 'I found no words in this recording. If you hear yourself when you play it on the results page, check it again there.') + '</p></div>';
    if (x.fbError === 'short' || x.fbError === 'empty') {
      const w = App.wordCount(x.transcript);
      return '<div class="fbmini warn"><b>' + (w ? 'Too short to mark (' + w + ' word' + (w === 1 ? '' : 's') + ').' : 'No speech was written down.') + '</b> ' +
        (x.part === 1 ? 'A Part 1 answer should be 2 to 4 sentences: answer, a reason, an example.' : x.part === 2 ? 'Aim to keep talking for close to 2 minutes, covering every point on the card.' : 'A Part 3 answer should give an opinion, explain why, and add an example or a comparison.') +
        (w ? '' : ' If you did speak, fix the transcript in the summary: this browser may not write speech down (Chrome does).') + '</div>';
    }
    if (x.fbError === 'off') return '<div class="fbmini muted">The AI checker is not set up. Set it up in Settings.</div>';
    const failed = x.fbError ? '<div class="fbmini warn">The AI check failed: ' + esc(x.fbError) + (x.fb && x.again ? '. The old marks stay until it works.' : '') + '</div>' : '';
    if (!x.fb || (failed && !x.again)) return failed;
    const r = x.fb;
    return failed + '<div class="fbmini"><div class="fbmini-head"><span class="bandpill">' + App.bandText(r.band) + '</span><span class="small muted">this answer</span></div>' + App.spokenCrits(r, true) +
      App.fixesHTML((r.mistakes || []).slice(0, 4), true) + App.betterHTML(r, true) +
      (r.tips && r.tips.length ? '<p class="small"><b>Tip:</b> ' + esc(r.tips[0]) + '</p>' : '') +
      (r.improved ? '<details><summary class="small">The same answer, a band higher</summary><p class="essay small">' + esc(r.improved) + '</p></details>' : '') + '</div>';
  }

  App.speakingExam = function (el, test) {
    const plan = makePlan();
    Object.values(App.state.attempts).filter(x => x.testId === test.id && !x.finishedAt).forEach(x => delete App.state.attempts[x.id]);   // a half-done try starts again
    if (!plan.p1.length || !plan.card) return App.notice(el, 'No speaking topics', 'The speaking topic file did not load.', '<a class="btn" href="#/today">Back</a>');
    const a = App.openAttempt(test, { exam: true, plan, answers: [], notes: '' });
    const artList = () => plan.art && App.myWords ? App.myWords.list(plan.art) : [];
    const spoken = () => a.answers.filter(x => x.part > 1).map(x => x.transcript).join(' ');
    const mic = CAN_RECORD() ? microphone() : null;
    let alive = true, busy = false, started = false, stopAnswer = () => {};
    App.focusMode();
    // before you press Start there is nothing to lose (and the page may be drawn again with your article's subject)
    App.guard(() => started ? 'Leave the speaking test? This try will be lost.' : '');
    App.onLeave(() => { alive = false; stopAnswer(); if (mic) mic.close(); hush(); });

    const frame = (part, inner) => { el.innerHTML = page(test, 'Speaking ' + (part ? 'Part ' + part : 'full test'), inner); };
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
      return n ? ' Your <b>' + n + '</b> word' + (n === 1 ? '' : 's') + ' from it will be on the screen in Parts 2 and 3. Try to use them.'
        : ' You haven’t added any of its words to your word bank: <a href="#/articles/' + esc(plan.art) + '">open the article</a>, select the words you want to use and press <b>+ Add to my word bank</b>.';
    };
    const st = () => App.topic ? App.topic.state() : { s: 'off' };
    const kitNote = () => {
      if (kit) return '<p class="kit-note">Parts 2 and 3 are on the subject of the article you read: <b>' + esc(kit.topic || '') + '</b>.' + wordsLine() + '</p>';
      const s = st(), title = s.l ? '“' + esc(s.l.title || 'your article') + '”' : '';
      if (s.s === 'none') {
        const id = App.articles && App.articles.list().length ? App.articles.todayId() : null;
        return '<p class="kit-note muted">Parts 2 and 3 are on a general subject: ' + (id ? 'you haven’t marked today’s article as read yet' : 'you haven’t read an article today') + '. ' +
          (id ? '<a href="#/articles/' + esc(id) + '">Read today’s article</a>' : 'Read an article') + ', add the words you want to use to your word bank and press <b>I’ve read it</b> at the end. Then they are on its subject, with your words on the screen.</p>';
      }
      if (s.s === 'missing' && artsReady && !App.articles.byId(s.l.id)) return '<p class="kit-note muted">The questions on ' + title + ' have not been made yet, and the article is not on this device. Open it on the device that has your article pack (or add the pack in Settings).' + wordsLine() + '</p>';
      if (s.s === 'busy' || s.s === 'missing') return '<p class="kit-note"><span class="spinner"></span> Making questions on the subject of ' + title + '… Parts 2 and 3 will be on it as soon as they are ready (about half a minute).' + wordsLine() + '</p>';
      if (s.s === 'error') return '<p class="kit-note warnc">Could not make questions on the subject of ' + title + ': ' + esc(s.error) + ' <button class="link small" id="kitRetry">Try again</button>' + wordsLine() + '</p>';
      if (s.s === 'noai') return '<p class="kit-note muted">Set up the AI checker in Settings to get Parts 2 and 3 on the subject of ' + title + '.' + wordsLine() + '</p>';
      if (s.s === 'used') return '<p class="kit-note muted">You already did a speaking test on ' + title + ' on an earlier day, so today’s Parts 2 and 3 are on a new subject. Read a new article and add its words to your word bank to practise them.</p>';
      return '';
    };
    const chips = () => App.topic ? App.topic.chips(artList(), spoken()) : '';
    const cue = (notes) => '<div class="cuecard"><p class="cue-topic">' + esc(plan.card.cue) + '</p><p>You should say:</p><ul>' + plan.card.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' +
      (notes != null ? '<div class="notes-mini">' + (notes ? esc(notes) : '<i class="muted">no notes</i>') + '</div>' : '') + '</div>';

    // ---- intro ----
    const intro = trouble => {
      frame(0, '<h1>Full speaking test</h1><p class="lead">About 14 minutes, like the exam:</p><ol class="steps-list">' +
        '<li><b>Part 1</b>: ' + plan.p1.length + ' short questions about ' + Array.from(new Set(plan.p1.map(x => x.topic))).map(esc).join(', ') + '. Answer each in 2 to 4 sentences.</li>' +
        '<li><b>Part 2</b>: a topic card. Press <b>Prep</b>: you get a notepad and <b>1 minute</b> (or choose <b>Research mode</b>: 10 minutes to get ready any way you like). Then you have <b>10 seconds</b> to start, or the recording starts by itself. Talk for up to <b>2 minutes</b>.</li>' +
        '<li><b>Part 3</b>: ' + plan.p3.length + ' discussion questions on the same subject. Give longer answers with reasons and examples.</li></ol>' +
        '<div id="kitNote" aria-live="polite">' + kitNote() + '</div>' +
        '<p class="muted small">After every answer the AI examiner gives you feedback, and at the end it marks the whole test together, as the examiner does, on the four official criteria: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, and Pronunciation. To hear you, each recording is sent to Google’s AI through your own checker, which doesn’t keep it; the copy you can play again stays on this device.' +
        (SR ? '' : ' This browser can’t write down speech (Chrome can): the AI takes your words from the recording.') + '</p>' +
        (canSpeak ? '<label class="check"><input type="checkbox" id="voice"' + (App.state.settings.examinerVoice === false ? '' : ' checked') + '> The examiner reads each question aloud</label>' : '') +
        '<button class="btn big" id="go">' + (mic ? 'Allow the microphone and start' : 'Start') + '</button>' + MIC_NOTE(trouble));
      const vb = App.$('#voice', el), rt = App.$('#kitRetry', el);
      if (vb) vb.onchange = () => { App.state.settings.examinerVoice = vb.checked; App.save(true); };
      if (rt) rt.onclick = () => App.topic.make(st().l.id);
      App.$('#go', el).onclick = async e => {
        if (busy || started) return;
        busy = true;
        const trouble = mic ? await openMic(el, mic, e.currentTarget) : '';
        busy = false;
        if (!alive) return;
        if (trouble) { takeKit(); intro(trouble); App.$('#go', el).focus(); return; }      // (its words may have come meanwhile)
        started = true;
        part1(0);
      };
    };
    intro();
    // while you are on this screen: follow the words being made (and start making them if nobody has yet)
    const onIntro = () => alive && !started && !busy && App.$('#kitNote', el);
    if (App.topic) {
      App.onLeave(App.topic.onChange(() => { if (onIntro()) { takeKit(); intro(); } }));
      const s = st();
      if (s.s === 'missing' && App.articles) App.articles.ready().then(() => { artsReady = true; if (onIntro()) { App.topic.ensure(s.l.id); intro(); } });
    }

    // ---- one question (Parts 1 and 3) ----
    function question(part, i, list, label, next) {
      const item = list[i], q = item.q || item;
      frame(part, (part === 3 && i === 0 ? '<p class="muted">We’ve been talking about ' + esc(plan.card.title.toLowerCase()) + '. Now some more general questions about ' + esc(plan.card.part3title.toLowerCase()) + '.</p>' : '') +
        '<h1 class="question">' + esc(q) + '</h1><p class="facts">' + label + '</p>' + (part === 3 ? chips() : '') + answerBox(true, 'Finish this answer'));
      if (item.id) { asked(item.id); App.save(true); }
      if (mic) mic.open().catch(() => {});      // lost since the last answer? It opens again while the examiner is asking
      App.$('#skip', el).onclick = () => hush();
      say(q.replace(/ \([^)]*\)/g, '')).then(() => { if (alive) record(part, q, item.topic, next); });
    }
    function part1(i) {
      if (i >= plan.p1.length) return part2();
      question(1, i, plan.p1, '<span>Part 1, question ' + (i + 1) + ' of ' + plan.p1.length + '</span> <span>' + esc(plan.p1[i].topic) + '</span>', () => feedback(1, () => part1(i + 1), i + 1 < plan.p1.length ? 'Next question' : 'Go to Part 2', () => part1(i)));
    }
    function part3(i) {
      if (i >= plan.p3.length) return finish();
      question(3, i, plan.p3, 'Part 3, question ' + (i + 1) + ' of ' + plan.p3.length, () => feedback(3, () => part3(i + 1), i + 1 < plan.p3.length ? 'Next question' : 'Finish the test', () => part3(i)));
    }

    // ---- recording one answer ----
    function record(part, q, topic, next) {
      const before = spoken();
      stopAnswer = takeAnswer(el, mic, {
        limit: LIMIT[part],
        text: t => { if (part > 1 && App.topic) App.topic.mark(el, artList(), before + ' ' + t); },
        async done(out) {
          const ans = { part, topic: topic || '', question: q, seconds: out.seconds, transcript: out.transcript };
          if (part === 2) ans.prep = a.prep || 60;
          await keepClip(a, a.answers.length, ans, out.blob);
          a.answers.push(ans);
          App.save(true);
          checkAnswer(a, ans);
          if (alive) next();
        }
      });
    }

    // ---- feedback after an answer ----
    // again: asks the same question once more (offered only when nothing could be heard: the exam has no second try)
    function feedback(part, go, goLabel, again) {
      const idx = a.answers.length - 1, x = a.answers[idx];
      const said = () => {       // drawn again when the AI has listened: its text takes the place of the browser's
        const st = App.speechStats(x.transcript, x.seconds);
        return '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
          (x.transcript ? '<p class="transcript">“' + esc(x.transcript) + '”</p><p class="small muted">' + (x.heard ? 'What the AI heard in your recording.' : x.checking ? 'What the browser wrote down (it often mishears words).' : '') + '</p>' : '');
      };
      const draw = () => {
        const box = alive && App.$('#fbBox[data-i="' + idx + '"]', el), unheard = x.fbError === 'silent' || x.fbError === 'unheard';
        if (!box) return;
        box.innerHTML = answerFeedback(x);
        App.$('#fbSaid', el).innerHTML = said();
        if (!unheard) return;
        box.firstElementChild.insertAdjacentHTML('beforeend', '<div class="mic-help"><div id="micBox"></div><button class="btn small ghost" id="again">Answer again</button></div>');
        if (mic) micPicker(App.$('#micBox', box), mic, () => {});
        App.$('#again', box).onclick = () => {
          loose.delete(a.id + ':' + idx);
          if (x.clip) App.clips.del(x.clip).catch(() => {});
          a.answers.splice(idx, 1);
          App.save(true);
          again();
        };
      };
      frame(part, '<h1>Part ' + part + ' feedback</h1><h2 class="question small">' + esc(x.question) + '</h2>' +
        '<div id="fbSaid"></div><div id="fbBox" data-i="' + idx + '"></div><div class="row"><button class="btn" id="go">' + esc(goLabel) + '</button></div>');
      draw();
      onFeedback(draw);
      App.$('#go', el).onclick = go;
    }

    // ---- Part 2 ----
    function part2() {
      takeKit();      // the questions on your article's subject came while you were doing Part 1
      frame(2, '<h1>Now I’m going to give you a topic</h1><p class="facts">Part 2, the long turn</p><p class="lead">You’ll have <b>one minute</b> to think about what to say, and you can make notes. Then talk for <b>one to two minutes</b>. I’ll tell you when the time is up.</p>' +
        '<div class="row wrap"><button class="btn big" id="prep">Prep, 1 minute</button><button class="btn big ghost" id="research">Research mode, 10 minutes</button></div>' +
        '<p class="small muted"><b>Research mode</b> is for practice: 10 minutes to get ready any way you like: look up words, plan each point, write phrases in the notepad. The exam gives you 1 minute.</p>');
      say('Now I\'m going to give you a topic, and I\'d like you to talk about it for one to two minutes. You have one minute to think about what you are going to say. You can make some notes if you wish.');
      App.$('#prep', el).onclick = () => prep(60);
      App.$('#research', el).onclick = () => prep(600);
    }
    function prep(seconds) {
      hush();
      const research = seconds > 60;
      a.research = research; a.prep = seconds;
      if (!plan.kit) asked(plan.card.id);
      App.save(true);
      frame(2, '<h1>Part 2: ' + (research ? 'research mode, 10 minutes' : 'prepare') + '</h1>' + cue() + chips() +
        (research ? '<p class="research-hint small">Use the time any way you like: look up words (select one on the card for its Uzbek meaning), plan what to say for each point, write useful phrases. Press the button when you are ready: you don’t have to wait for the 10 minutes.</p>' : '') +
        '<label class="field notepad">Notepad<textarea id="notes" rows="' + (research ? 12 : 6) + '" placeholder="' + (research ? 'your plan, words and phrases…' : 'key words, not sentences…') + '"></textarea></label><button class="btn ghost" id="ready">I’m ready, start now</button>');
      const notes = App.$('#notes', el);
      notes.focus();
      notes.oninput = () => { a.notes = notes.value; };
      let over = false;
      const stop = App.countdown(seconds, left => setTimer(el, left, left < (research ? 60 : 10)), () => { if (!over) { over = true; a.notes = notes.value; redTen(); } });
      App.$('#ready', el).onclick = () => { if (over) return; over = true; stop(); a.notes = notes.value; talk(); };
    }
    // after the minute: 10 red seconds to begin, then the recording starts anyway
    function redTen() {
      App.save(true);
      frame(2, '<div class="redten" role="alert"><p>Time to speak</p><b id="ten">10</b><small>The recording starts by itself when this reaches 0</small></div>' + cue(a.notes) + '<button class="btn big" id="start">Start speaking</button>');
      say('All right? Remember you have one to two minutes for this. Please start speaking now.');
      let gone = false;
      const go = () => { if (gone) return; gone = true; stop(); talk(); };
      const stop = App.countdown(10, left => { const t = App.$('#ten', el); if (t) t.textContent = Math.ceil(left); setTimer(el, left, true); }, go);
      App.$('#start', el).onclick = go;
    }
    function talk() {
      hush();
      frame(2, '<h1>Part 2: your talk (up to 2 minutes)</h1>' + cue(a.notes) + chips() + answerBox(false, 'I’ve finished'));
      record(2, plan.card.cue, plan.card.title, () => feedback(2, () => part3(0), 'Go to Part 3', talk));
    }

    function finish() {
      if (mic) mic.close();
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
    const PART_NAME = { 1: 'Part 1: interview', 2: 'Part 2: long turn', 3: 'Part 3: discussion' };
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
      const head = ai ? '<section class="fb">' + App.bandHead(ai.band, 'estimated speaking band', ai.whole ? 'the whole test marked together, as the examiner does (' + ai.checked + ' answers)' : 'the average of ' + ai.checked + ' checked answer' + (ai.checked === 1 ? '' : 's')) + (App.remark.now(a.id) || (App.remark.isOld(a) && strict(a) && !a.wholeChecking && !a.wholeError) ? '' : wholeLine) + App.remark.line(a) +
        App.spokenCrits(ai) +
        App.fixesHTML(ai.mistakes) + App.betterHTML(ai) +
        (ai.tips.length ? '<h2>Next time</h2><ol class="tips">' + ai.tips.map(t => '<li>' + esc(t) + '</li>').join('') + '</ol>' : '') + '</section>'
        : '<div class="card"><h2>AI feedback</h2><p class="muted">' + (pending || a.wholeChecking ? '<span class="spinner"></span> Checking your answers…' : 'No answer could be checked yet. Fix the transcripts below (the browser may have misheard), then check again.') + '</p>' + (a.wholeChecking ? '' : wholeLine) + '</div>';
      const card = x => {
        const i = a.answers.indexOf(x), st = App.speechStats(x.transcript, x.seconds);
        return '<section class="card answer-card"><div class="row between"><h3>' + esc(x.question) + '</h3>' + (x.fb ? '<span class="bandpill">' + App.bandText(x.fb.band) + '</span>' : '') + '</div><p class="facts small">' + (x.part === 2 ? 'Your talk' : 'Question') + (x.topic && x.part === 1 ? ' on ' + esc(x.topic.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())) : '') + '</p>' +
          (x.clip ? '<audio controls data-clip="' + esc(x.clip) + '"></audio>' : '') +
          '<p class="stats"><span>' + App.fmtTime(x.seconds) + '</span><span>' + st.words + ' words</span><span>' + st.wpm + ' words/min</span><span' + (st.fillers > 3 ? ' class="warnc"' : '') + '>' + st.fillers + ' fillers</span></p>' +
          '<details' + (x.fb || x.checking ? '' : ' open') + '><summary class="small">Transcript and feedback</summary>' +
          '<label class="field small">' + label(x) + '<textarea rows="3" data-t="' + i + '">' + esc(x.transcript) + '</textarea></label>' +
          answerFeedback(x) + (!x.checking && (x.fbError || x.edited) && App.ai.url() ? '<button class="btn small ghost" data-recheck="' + i + '">Check this answer again</button>' : '') + '</details></section>';
      };
      el.innerHTML = '<div class="page wide sresult"><header class="page-head"><h1>' + esc(a.plan.card ? a.plan.card.title : test.title) + '</h1><p class="facts"><span>Speaking full test analysis</span> <span>' + new Date(a.finishedAt).toLocaleDateString('en-GB') + '</span> <span>' + a.answers.length + ' answers' + (pending ? ', ' + pending + ' still being checked' : '') + '</span></p><p class="undo-line">' + App.undoButton(a) + '</p></header>' +
        '<div class="cols"><div>' + head + (App.topic ? App.topic.usedHTML(artWords(), a.answers.filter(x => x.part > 1).map(x => x.transcript).join(' '), a.plan.art || a.plan.kit) : '') + '</div><div>' +
        [1, 2, 3].map(p => {
          const xs = a.answers.filter(x => x.part === p);
          if (!xs.length) return '';
          return '<h2 class="parthead">' + PART_NAME[p] + (p === 2 && a.research ? ' <small class="muted">research mode (10 minutes to prepare)</small>' : '') + '</h2>' + (p === 2 && a.plan.card ? '<div class="cuecard small"><p class="cue-topic">' + esc(a.plan.card.cue) + '</p><ul>' + a.plan.card.points.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' + (a.notes ? '<div class="notes-mini">' + esc(a.notes) + '</div>' : '') + '</div>' : '') + xs.map(card).join('');
        }).join('') +
        '</div></div><div class="row center"><a class="btn" href="#/today">Back to Today</a><a class="btn ghost" href="#/test/' + test.id + '">A new speaking test</a></div></div>';
      App.$$('audio[data-clip]', el).forEach(au => App.clips.get(au.dataset.clip).then(b => { if (b) { au.src = URL.createObjectURL(b); App.onLeave(() => URL.revokeObjectURL(au.src)); } else au.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: 'The recording is on the device you used.' })); }).catch(() => {}));
      App.$$('[data-t]', el).forEach(t => t.onchange = () => { const x = a.answers[t.dataset.t]; x.transcript = t.value; x.edited = x.byHand = true; x.heard = false; if (a.whole) a.wholeStale = true; App.save(); render(); });
      App.$$('[data-recheck]', el).forEach(b => b.onclick = () => { const x = a.answers[b.dataset.recheck]; x.edited = false; checkAnswer(a, x); render(); });
      const mw = App.$('#markWhole', el);
      if (mw) mw.onclick = () => { checkWhole(a); render(); };
      App.remark.wire(el);
      App.water(App.$('.fb-band .pool', el));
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
