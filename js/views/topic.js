// After an article: its "topic kit". The AI picks 10 words from the article worth using (each with Uzbek, a simple
// meaning, an easy example and the sound of it) and writes Speaking Part 2 & 3 and Writing Task 1 & 2 questions on the
// article's subject. You write your own sentence with each word and the AI says whether you used it well.
// Speaking and writing then use the subject of the article you read last (today or yesterday), and show its words while
// you answer, so the words help you answer the questions.
(function () {
  const App = window.App, esc = App.esc;
  const T1 = '\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.';
  const T2 = '\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words.';
  const OLD_WORKER = 'Your AI checker (the Cloudflare worker) is an older version. Paste the new worker/ielts-ai.js into it and press Deploy, then try again.';
  const busy = {}, errors = {}, listeners = new Set();

  const kits = () => { const r = App.state.reading || (App.state.reading = {}); return r.kits || (r.kits = {}); };
  const readAt = () => (App.state.reading && App.state.reading.read) || {};
  // (a copy: a listener may redraw the page, which swaps the listeners)
  const tell = id => Array.from(listeners).forEach(fn => { if (listeners.has(fn)) { try { fn(id); } catch (e) { console.error(e); } } });
  const friendly = m => /unknown job/i.test(m) ? OLD_WORKER : m;

  // "boost" is used in "it boosted my mood": each word of the phrase (or its stem) starts a word in the text
  const stemOf = w => w.length > 5 ? w.slice(0, w.length - 2) : w;
  const hasWord = (low, w) => App.norm(w).split(' ').filter(t => t.length > 2).every(t => low.includes(' ' + stemOf(t)));
  const usedIn = (kit, text) => { const low = ' ' + App.norm(text) + ' '; return (kit.words || []).filter(x => hasWord(low, x.w)); };

  const finished = pred => Object.values(App.state.attempts).some(a => a.finishedAt && pred(a));

  App.topic = {
    kit: id => kits()[id] || null,
    isBusy: id => !!busy[id],
    error: id => errors[id] || '',
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    used: usedIn,
    // the article whose subject speaking and writing use: the one you read last, today or yesterday
    linked() {
      const read = readAt(), t = App.today(), y = App.addDays(t, -1);
      const ids = Object.keys(read).filter(id => { const k = App.dateKey(new Date(read[id])); return k === t || k === y; });
      if (!ids.length) return null;
      const id = ids.sort((a, b) => read[b] - read[a])[0], kit = kits()[id] || null;
      const art = App.articles && App.articles.byId(id);
      return { id, kit, title: (kit && kit.title) || (art && art.title) || '' };
    },
    // where the linked article's words stand: ready, being made, failed, not made yet, no AI, or no article read
    state() {
      const l = App.topic.linked();
      if (!l) return { s: 'none' };
      if (l.kit) return { s: App.topic.speakingCard() ? 'ready' : 'used', l };
      if (busy[l.id]) return { s: 'busy', l };
      if (errors[l.id]) return { s: 'error', l, error: errors[l.id] };
      return { s: App.ai.url() ? 'missing' : 'noai', l };
    },
    // today's Part 2 card from the article, unless you did a speaking test with it on an earlier day
    // (a second test the same day keeps it)
    speakingCard() {
      const l = App.topic.linked();
      if (!l || !l.kit || !l.kit.card) return null;
      const id = 'kit-' + l.id, today = App.today();
      if (finished(a => a.exam && a.plan && a.plan.card && a.plan.card.id === id && App.dateKey(new Date(a.finishedAt)) !== today)) return null;
      return Object.assign({ id, kit: l.id }, l.kit.card, { part3: (l.kit.card.part3 || []).slice() });
    },
    // today's writing task from the article (Task 1 or 2), unless you have already written it
    writingTest(task) {
      const l = App.topic.linked();
      if (!l || !l.kit) return null;
      const t = App.topicTest('kit-' + l.id + '-w' + task);
      return t && !finished(a => a.testId === t.id) ? t : null;
    },
    // asks the AI for the kit (once at a time per article)
    make(id) {
      if (busy[id]) return busy[id];
      delete errors[id];
      busy[id] = (async () => {
        try {
          if (!App.ai.url()) throw new Error('The AI checker is not set up — see Settings');
          const art = App.articles.byId(id), text = await App.articles.text(id);
          const ask = () => App.ai.call({ job: 'topic', title: art ? art.title : '', text }, 150);
          // the AI now and then answers in a broken shape: one quiet second try before showing an error
          const r = await ask().catch(e => { if (/right shape/i.test(e.message)) return ask(); throw e; });
          const k = Object.assign({ at: Date.now(), title: art ? art.title : '' }, r.result);
          delete k.model;
          k.words = (k.words || []).map(x => Object.assign({}, x, { mine: null }));
          kits()[id] = k;
          App.save();
        } catch (e) { errors[id] = friendly(e.message); }
        finally { delete busy[id]; tell(id); }
      })();
      tell(id);
      return busy[id];
    },
    // starts the kit for the linked article when it is missing (Today, the reader)
    ensure(id) {
      if (!id || kits()[id] || busy[id] || errors[id] || !App.ai.url() || !App.articles || !App.articles.byId(id)) return;
      App.topic.make(id);
    }
  };

  // the writing tasks of a kit, as tests the writing pages can open: #/test/kit-<article>-w1 / -w2
  const cache = {};
  App.topicTest = id => {
    const m = /^kit-(.+)-w([12])$/.exec(String(id || ''));
    if (!m) return null;
    const k = kits()[m[1]], task = Number(m[2]), w = k && (task === 1 ? k.task1 : k.task2);
    if (!w || !w.prompt) return null;
    const key = id + ':' + k.at;
    return cache[key] || (cache[key] = {
      id, skill: 'writing', task, kit: m[1], minutes: task === 1 ? 20 : 40,
      title: task === 1 ? (w.chart && w.chart.title) || 'Chart: ' + (k.topic || '') : k.topic || 'Essay',
      prompt: w.prompt + (task === 1 ? T1 : T2), chart: task === 1 ? w.chart : null,
      source: 'From the article “' + (k.title || '') + '”'
    });
  };

  // ---------- the sound of a word (the browser's own voice) ----------
  const canSay = 'speechSynthesis' in window;
  App.sayWord = text => {
    if (!canSay) return;
    const s = window.speechSynthesis, vs = s.getVoices();
    s.cancel();
    const u = new SpeechSynthesisUtterance(text), v = vs.find(x => /^en(-|_)GB/i.test(x.lang)) || vs.find(x => /^en/i.test(x.lang));
    if (v) u.voice = v;
    u.lang = v ? v.lang : 'en-GB'; u.rate = 0.85;
    s.speak(u);
  };
  const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
  const sayBtn = w => canSay ? '<button class="say" data-say="' + esc(w) + '" aria-label="Hear “' + esc(w) + '”" title="Hear it">' + SPEAKER + '</button>' : '';
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-say]'); if (b) { e.preventDefault(); App.sayWord(b.dataset.say); } });

  // ---------- the words while you answer (speaking and writing) ----------
  App.topic.chips = (kit, text) => {
    const used = new Set(usedIn(kit, text || '').map(x => x.w));
    return '<div class="kit-words"><p class="small muted">Words from your article — try to use them</p><ul>' + (kit.words || []).map(x =>
      '<li data-w="' + esc(x.w) + '"' + (used.has(x.w) ? ' class="used"' : '') + '><b>' + esc(x.w) + '</b> <span lang="uz">' + esc(x.uz) + '</span></li>').join('') + '</ul></div>';
  };
  // ticks the words you have used so far
  App.topic.mark = (root, kit, text) => {
    const used = new Set(usedIn(kit, text || '').map(x => x.w));
    App.$$('.kit-words li[data-w]', root).forEach(li => li.classList.toggle('used', used.has(li.dataset.w)));
  };
  // after the answer: which words you used
  App.topic.usedHTML = (kitId, text) => {
    const kit = kits()[kitId];
    if (!kit || !kit.words) return '';
    const used = new Set(usedIn(kit, text || '').map(x => x.w));
    return '<section class="card kit-used"><h3>Words from the article</h3><p>You used <b>' + used.size + '</b> of ' + kit.words.length + '.' + (used.size >= 4 ? ' Well done!' : ' Try to use more of them next time.') + '</p>' +
      '<ul class="kit-words-list">' + kit.words.map(x => '<li' + (used.has(x.w) ? ' class="used"' : '') + '>' + (used.has(x.w) ? '✓ ' : '') + esc(x.w) + ' <span lang="uz" class="muted">' + esc(x.uz) + '</span></li>').join('') + '</ul>' +
      '<a class="link small" href="#/articles/' + esc(kitId) + '/words">Practise the words →</a></section>';
  };

  // ---------- the reader's end: what comes after reading ----------
  App.topic.readerHTML = id => '<section class="card kit-box" id="kitBox">' + readerInner(id) + '</section>';
  function readerInner(id) {
    const k = kits()[id];
    if (k) return '<h2>Words for speaking and writing</h2><p class="muted">' + k.words.length + ' words from this article to use when you speak and write about <b>' + esc(k.topic || 'this subject') + '</b>.</p>' +
      '<ul class="kit-preview">' + k.words.slice(0, 5).map(x => '<li><b>' + esc(x.w) + '</b> <span lang="uz">' + esc(x.uz) + '</span></li>').join('') + (k.words.length > 5 ? '<li class="muted">+ ' + (k.words.length - 5) + ' more</li>' : '') + '</ul>' +
      '<a class="btn" href="#/articles/' + esc(id) + '/words">Learn the words →</a>';
    if (busy[id]) return '<h2>Words for speaking and writing</h2><p class="loading"><span class="spinner"></span> Picking useful words from the article and writing questions on its subject… (about half a minute)</p>';
    if (errors[id]) return '<h2>Words for speaking and writing</h2><p class="warnc">' + esc(errors[id]) + '</p><button class="btn ghost small" id="kitRetry">Try again</button>';
    if (!App.ai.url()) return '<h2>Words for speaking and writing</h2><p class="muted small">Set up the AI checker in Settings to get words and questions from your articles.</p>';
    return '<h2>Words for speaking and writing</h2><p class="muted">Get 10 words from this article to learn, and speaking and writing questions on its subject.</p><button class="btn" id="kitMake">Get the words</button>';
  }
  App.topic.wireReader = (el, id) => {
    const box = App.$('#kitBox', el);
    if (!box) return;
    const draw = () => {
      box.innerHTML = readerInner(id);
      const b = App.$('#kitRetry', box) || App.$('#kitMake', box);
      if (b) b.onclick = () => App.topic.make(id);
    };
    draw();
    App.onLeave(App.topic.onChange(x => { if (x === id && document.body.contains(box)) draw(); }));
  };

  // ---------- Today ----------
  const todayTasks = () => { const d = App.plan.today(); return d.rest ? [] : d.tasks.filter(t => (t.skill === 'speaking' || t.skill === 'writing') && !d.done[t.skill]); };
  const taskName = t => t.skill === 'speaking' ? 'speaking (Part 2 & 3)' : 'writing (Task ' + t.task + ')';
  // a line on the article card: what the article is for today
  App.topic.cardLine = (id, read) => {
    const t = todayTasks()[0];
    if (!read) return t ? '<p class="small kit-hint">Read it first — today\'s ' + taskName(t) + ' will be on its subject.</p>' : '';
    const k = kits()[id];
    if (k) return '<p class="done-line">✓ Read · ' + k.words.length + ' words to use' + (t && !(t.skill === 'writing' && t.task === 1) ? ' in today\'s ' + t.skill : '') + ' →</p>';
    return '<p class="done-line">✓ Read</p>';
  };
  // a line on a speaking or writing task card, when it is on the article's subject
  App.topic.taskLine = (l, t) => {
    if (l.kit) return '<p class="small kit-line">On <b>' + esc(l.kit.topic || 'your article\'s subject') + '</b>, from “' + esc(l.title) + '” · ' +
      (t.skill === 'writing' && t.task === 1 ? 'use the 12 Task 1 structures' : '<a href="#/articles/' + esc(l.id) + '/words">' + l.kit.words.length + ' words to use</a>') + '</p>';
    if (busy[l.id]) return '<p class="small kit-line muted"><span class="spinner"></span> Writing questions on the subject of “' + esc(l.title) + '”…</p>';
    if (errors[l.id]) return '<p class="small kit-line warnc">Could not make questions from your article: ' + esc(errors[l.id]) + ' <button class="link small" data-kit-retry="' + esc(l.id) + '">Try again</button></p>';
    return '';
  };
  App.topic.wireToday = el => {
    App.$$('[data-kit-retry]', el).forEach(b => b.onclick = () => App.topic.make(b.dataset.kitRetry));
    App.onLeave(App.topic.onChange(() => { if (App.currentHash === '#/today' || App.currentHash === '' || App.currentHash === '#/') App.render(); }));
    const l = App.topic.linked();
    if (l && !l.kit && todayTasks().length && App.articles) App.articles.ready().then(() => App.topic.ensure(l.id));
  };

  // ---------- #/articles/<id>/words: the word cards ----------
  App.topic.page = (el, id) => {
    const k = kits()[id];
    if (!k) {
      el.innerHTML = '<div class="page narrow"><a class="link" href="#/articles/' + esc(id) + '">← The article</a><h1>No words yet</h1><p class="muted">Read the article and press “I\'ve read it” — then the words and questions are made for you.</p></div>';
      return;
    }
    const draw = () => {
      const good = k.words.filter(x => x.mine && x.mine.ok).length;
      el.innerHTML = '<div class="page narrow words-page"><a class="link" href="#/articles/' + esc(id) + '">← The article</a>' +
        '<header class="page-head"><div><p class="eyebrow">Words to use · ' + esc(k.topic || '') + '</p><h1>' + k.words.length + ' words from “' + esc(k.title || 'the article') + '”</h1>' +
        '<p class="muted">Listen, read the example, then write your own sentence with each word. Use them in your speaking and writing on this subject.</p>' +
        '<p class="kit-progress"><b>' + good + '</b> of ' + k.words.length + ' used well</p></div></header>' +
        '<ol class="vcards">' + k.words.map((x, i) => '<li class="vcard' + (x.mine ? x.mine.ok ? ' is-ok' : ' is-no' : '') + '">' +
          '<div class="vhead"><span class="vword">' + esc(x.w) + '</span><span class="vdash">—</span><span class="vuz" lang="uz">' + esc(x.uz) + '</span>' + sayBtn(x.w) + (x.pos ? '<span class="vpos">' + esc(x.pos) + '</span>' : '') + '</div>' +
          '<p class="vdef">' + esc(x.def) + '</p><p class="vex">' + esc(x.ex) + '</p>' +
          '<div class="vtry"><label class="small" for="vs' + i + '">Your sentence with “' + esc(x.w) + '”</label>' +
          '<div class="vrow"><textarea id="vs' + i + '" rows="2" data-i="' + i + '" placeholder="Write a sentence about your own life…">' + esc(x.mine ? x.mine.text : '') + '</textarea>' +
          '<button class="btn small" data-check="' + i + '">Check</button></div><div class="vfb" id="vfb' + i + '" aria-live="polite">' + verdict(x.mine) + '</div></div></li>').join('') + '</ol>' +
        nextStep(id, k) + '</div>';
      App.$$('[data-check]', el).forEach(b => b.onclick = () => check(Number(b.dataset.check)));
      const sa = App.$('#kitSave', el);
      if (sa) sa.onclick = () => {
        let n = 0;
        k.words.forEach(x => { if (!App.state.phrases.some(p => App.norm(p.text) === App.norm(x.w))) { App.state.phrases.push({ text: x.w, uz: x.uz, added: Date.now() }); n++; } });
        App.save(); App.toast(n ? n + ' saved to your phrase bank' : 'They are all in your phrase bank already');
      };
    };
    const check = async i => {
      const x = k.words[i], ta = App.$('#vs' + i, el), fb = App.$('#vfb' + i, el), btn = App.$('[data-check="' + i + '"]', el), text = ta.value.trim();
      if (App.wordCount(text) < 3) { fb.innerHTML = '<p class="vno">Write a whole sentence first.</p>'; return; }
      if (!hasWord(' ' + App.norm(text) + ' ', x.w)) { fb.innerHTML = '<p class="vno">Use “' + esc(x.w) + '” in your sentence (other forms like -s, -ed or -ing are fine).</p>'; return; }
      if (!App.ai.url()) { fb.innerHTML = '<p class="muted small">The AI checker is not set up — see Settings.</p>'; return; }
      btn.disabled = true; fb.innerHTML = '<p class="muted small"><span class="spinner"></span> Checking…</p>';
      try {
        const r = await App.ai.call({ job: 'usage', word: x.w, meaning: x.def, sentence: text }, 60);
        x.mine = { text, ok: !!r.result.ok, comment: r.result.comment, better: r.result.better, at: Date.now() };
        App.save();
        if (App.currentHash === '#/articles/' + id + '/words') draw();
      } catch (e) {
        btn.disabled = false;
        fb.innerHTML = '<p class="vno">' + esc(friendly(e.message)) + '</p>';
      }
    };
    draw();
  };
  function verdict(m) {
    if (!m) return '';
    const same = m.better && App.norm(m.better) === App.norm(m.text);
    return m.ok ? '<p class="vok">✓ ' + esc(m.comment) + '</p>' + (m.better && !same ? '<p class="vbetter small">Even more natural: <i>' + esc(m.better) + '</i></p>' : '')
      : '<p class="vno">✗ ' + esc(m.comment) + '</p>' + (m.better ? '<p class="vbetter">Better: <i>' + esc(m.better) + '</i></p>' : '');
  }
  // what to do with the words: today's speaking or writing on this subject
  function nextStep(id, k) {
    const l = App.topic.linked(), mine = l && l.id === id, t = mine ? todayTasks()[0] : null;
    let go = '';
    if (t && t.skill === 'speaking' && App.topic.speakingCard()) go = '<p>Today\'s speaking is on this subject — Part 2: <b>' + esc(k.card.title) + '</b>.</p><a class="btn" href="#/test/speaking-exam">Start today\'s speaking</a>';
    else if (t && t.skill === 'writing' && App.topic.writingTest(t.task)) { const wt = App.topic.writingTest(t.task); go = '<p>Today\'s writing is on this subject — Task ' + wt.task + ': <b>' + esc(wt.title) + '</b>.</p><a class="btn" href="#/test/' + esc(wt.id) + '">Start today\'s writing</a>'; }
    else if (mine) {
      const next = (App.DAYS[App.plan.tomorrowType()] || []).find(x => x.skill === 'speaking' || x.skill === 'writing');
      go = next ? '<p class="muted">Tomorrow\'s ' + (next.skill === 'speaking' ? 'speaking (Part 2 & 3)' : 'writing (Task ' + next.task + ')') + ' will be on this subject too — unless you read another article first.</p>' : '';
    }
    const extra = [k.task1 && App.topicTest('kit-' + id + '-w1'), k.task2 && App.topicTest('kit-' + id + '-w2')].filter(Boolean);
    return '<section class="card kit-next"><h2>Use them</h2>' + go +
      (extra.length ? '<p class="small muted">Writing practice on this subject: ' + extra.map(w => '<a class="link" href="#/test/' + esc(w.id) + '">Task ' + w.task + ' · ' + esc(w.title) + '</a>').join(' · ') + '</p>' : '') +
      '<button class="link small" id="kitSave">Save all ' + k.words.length + ' words to my phrase bank</button></section>';
  }
})();
