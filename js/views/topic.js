// After an article: your own words and its "topic kit".
// - While you read, you pick the words you want to use yourself: select or double-tap a word and press "+ Add to my word
//   bank" (App.myWords, kept per article in reading.mine). Speaking (Parts 2 and 3) and Writing Task 2 show the words you
//   took from the article you read today, ticked as you use them. On the word cards page you can write
//   your own sentence with each word and the AI says whether you used it well.
// - After "I've read it" the AI writes Speaking Part 2 & 3 and Writing Task 1 & 2 questions on the article's subject.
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
  // (a short word like "go" or "AI" has to be there as a whole word)
  const hasWord = (low, w) => {
    const all = App.norm(w).split(' ').filter(Boolean), long = all.filter(t => t.length > 2);
    return long.length ? long.every(t => low.includes(' ' + stemOf(t))) : !!all.length && low.includes(' ' + all.join(' ') + ' ');
  };
  const usedIn = (list, text) => { const low = ' ' + App.norm(text) + ' '; return (list || []).filter(x => hasWord(low, x.w)); };

  const finished = pred => Object.values(App.state.attempts).some(a => a.finishedAt && pred(a));

  // ---------- your words from each article: reading.mine[articleId][word] = { w, uz, pos, en, ctx, at, gone } ----------
  // (a removed word stays as { gone: true } with the time, so a copy from your other device can't bring it back)
  // The daily word warm-up keeps its review on the word too — box, due, seen, right, rev (when you last reviewed it) — so it
  // syncs with it (newer `at` wins).
  const store = () => { const r = App.state.reading || (App.state.reading = {}); return r.mine || (r.mine = {}); };
  const keyOf = t => App.norm(t).slice(0, 80);
  const REVIEW = ['box', 'due', 'seen', 'right', 'rev'];
  // a word taken from a heading in capitals or from the start of a sentence is kept in small letters ("BENEFITS",
  // "Getting" → "benefits", "getting"); a name stays as it is when the translation says so ("proper noun")
  const tidy = (t, v) => {
    const w = String(t).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (v && /proper/i.test(v.pos || '')) return w;
    if (w.length > 4 && !/\d/.test(w) && w === w.toUpperCase() && w !== w.toLowerCase()) return w.toLowerCase();
    return /^[A-Z][a-z'’-]*( [a-z'’-]+)*$/.test(w) ? w.charAt(0).toLowerCase() + w.slice(1) : w;
  };
  const OWN = '_saved';
  App.myWords = {
    // the words you save outside an article (the translation box anywhere else, "+ Save" under the AI's better words
    // and a test's useful phrases) are kept together under this id: "Saved from your practice"
    OWN,
    list(id) {
      const m = id && store()[id];
      return m ? Object.values(m).filter(x => x && x.w && !x.gone).sort((a, b) => (a.added || a.at) - (b.added || b.at)) : [];
    },
    has(id, text) { const x = id && store()[id] && store()[id][keyOf(text)]; return !!(x && !x.gone); },
    add(id, text, v, ctx) {
      const k = keyOf(text);
      if (!id || !k) return null;
      const m = store()[id] || (store()[id] = {}), now = Date.now(), old = m[k];
      m[k] = { w: tidy(text, v || old), uz: (v && v.uz) || (old && old.uz) || '', pos: (v && v.pos) || (old && old.pos) || '', en: (v && v.en) || (old && old.en) || '',
        ctx: String(ctx || (old && old.ctx) || '').slice(0, 300), added: old && !old.gone ? old.added || old.at : now, at: now, mine: old && !old.gone ? old.mine || null : null };
      // a word you add again keeps its place in the warm-up
      if (old && !old.gone) REVIEW.forEach(f => { if (old[f] != null) m[k][f] = old[f]; });
      App.save();
      return m[k];
    },
    remove(id, text) {
      const m = store()[id], k = keyOf(text);
      if (!m || !m[k]) return;
      m[k] = { w: m[k].w, gone: true, at: Date.now() };
      App.save();
    },
    // is the word anywhere in your word bank?
    inBank(text) { const k = keyOf(text); return !!k && Object.values(store()).some(m => m && m[k] && m[k].w && !m[k].gone); },
    // save a word from outside an article; its Uzbek and meaning are looked up if not known yet
    save(text, ctx, v) {
      const x = App.myWords.add(OWN, text, v || App.uz.get(text), ctx);
      if (x && !x.uz) App.myWords.addMeanings([x]);
      return x;
    },
    // take a word out of your word bank, from every article it is in
    forget(text) { Object.keys(store()).forEach(id => { if (App.myWords.has(id, text)) App.myWords.remove(id, text); }); },
    // fills in the Uzbek and the English meaning of words that have none yet (needs the AI checker); resolves when done
    addMeanings(list) {
      const need = (list || []).filter(x => x && x.w && !x.uz && !x.gone);
      if (!need.length || !App.ai.url()) return Promise.resolve(false);
      return App.uz.fetch(need.map(x => ({ text: x.w, context: x.ctx || '' }))).then(() => {
        let changed = false;
        need.forEach(x => {
          const v = App.uz.get(x.w), k = x.key || keyOf(x.w);
          if (v) Object.values(store()).forEach(m => {
            const y = m && m[k];
            if (y && y.w && !y.gone && !y.uz) { y.uz = v.uz; y.pos = y.pos || v.pos || ''; y.en = y.en || v.en || ''; y.at = Date.now(); changed = true; }
          });
        });
        if (changed) App.save();
        return changed;
      }, () => false);
    },
    // ---- the word warm-up: a new word comes the day after you add it, then after 1, 2, 4, 7, 15 and 30 days ----
    // every word once (one you took from two articles is one word): { key, id, w, uz, pos, en, ctx, box, due, … }
    review() {
      const by = {};
      Object.keys(store()).forEach(id => Object.keys(store()[id] || {}).forEach(k => {
        const x = store()[id][k];
        if (!x || !x.w || x.gone) return;
        const have = by[k], first = App.addDays(App.dateKey(new Date(x.added || x.at || Date.now())), 1);
        const it = Object.assign({ key: k, id }, x, { box: x.box || 0, due: x.due || first });
        if (have) ['uz', 'pos', 'en', 'ctx'].forEach(f => { if (!it[f] && have[f]) it[f] = have[f]; else if (!have[f] && it[f]) have[f] = it[f]; });
        if (!have || (x.at || 0) > (have.at || 0)) by[k] = it;
      }));
      return Object.values(by);
    },
    due() { const t = App.today(); return App.myWords.review().filter(x => x.due <= t).sort((a, b) => a.due.localeCompare(b.due) || (a.added || 0) - (b.added || 0)); },
    // every word, for "Review all words": the ones you reviewed longest ago first, and before them the ones you never did
    longestAgo() {
      const last = x => x.rev || (x.seen ? x.at || 1 : 0);
      return App.myWords.review().sort((a, b) => last(a) - last(b) || (a.added || 0) - (b.added || 0));
    },
    // Right on its day: the word moves on. Right before its day ("Review all words"): it keeps its day, because only
    // remembering it after the gap shows that you know it. Wrong: it comes back tomorrow.
    mark(key, right) {
      const it = App.myWords.review().find(x => x.key === key), gaps = App.REVIEW_GAPS, t = App.today(), now = Date.now();
      if (!it) return;
      const on = right && it.due <= t, box = !right ? 0 : on ? Math.min(gaps.length - 1, it.box + 1) : it.box;
      const v = { box, due: right && !on ? it.due : App.addDays(t, gaps[box]), seen: (it.seen || 0) + 1, right: (it.right || 0) + (right ? 1 : 0), rev: now, at: now };
      Object.values(store()).forEach(m => { const x = m && m[key]; if (x && x.w && !x.gone) Object.assign(x, v); });
    },
    // every article (and talk: "yt:" + the video's id, and band 9 essay: "b9:" + its id) you took words from, newest first:
    // [{ id, title, href, talk, nine, words }]
    all() {
      return Object.keys(store()).map(id => {
        const ws = App.myWords.list(id), art = App.articles && App.articles.byId(id), k = kits()[id], talk = id.startsWith('yt:'), nine = id.startsWith('b9:');
        if (nine) return { id, nine, href: '#/essay/' + id.slice(3), title: (App.getTest('b9-' + id.slice(3)) || {}).title || 'A band 9 essay', words: ws, at: Math.max(0, ...ws.map(x => x.added || x.at)) };
        return { id, own: id === OWN, talk, href: talk ? '#/podcasts/' + id.slice(3) : '#/articles/' + id, title: id === OWN ? 'Saved from your practice' : talk ? App.podcasts.title(id.slice(3)) : (art && art.title) || (k && k.title) || 'An article', words: ws, at: ws.reduce((n, x) => Math.max(n, x.added || x.at || 0), 0) };
      }).filter(x => x.words.length).sort((a, b) => b.at - a.at);
    }
  };

  App.topic = {
    kit: id => kits()[id] || null,
    isBusy: id => !!busy[id],
    error: id => errors[id] || '',
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    used: usedIn,
    // the article whose subject today's speaking and writing use: the one you read today (the last one, if you read
    // more). Yesterday's never comes back: until today's is read, the task says to read it first (readFirst).
    linked() {
      const read = readAt(), t = App.today();
      const ids = Object.keys(read).filter(id => App.dateKey(new Date(read[id])) === t);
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
          if (!App.ai.url()) throw new Error('The AI checker is not set up. Set it up in Settings');
          const art = App.articles.byId(id), text = await App.articles.text(id);
          const ask = () => App.ai.call({ job: 'topic', title: art ? art.title : '', text }, 150);
          // the AI now and then answers in a broken shape: one quiet second try before showing an error
          const r = await ask().catch(e => { if (/right shape/i.test(e.message)) return ask(); throw e; });
          const k = Object.assign({ at: Date.now(), title: art ? art.title : '' }, r.result);
          delete k.model; delete k.words;   // (an older worker still sends 10 words: you pick your own now)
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

  // ---------- your words while you answer (speaking and writing) ----------
  // `list` is App.myWords.list(articleId): the words you took from that article
  // from: 'article', or 'essay' for the words of a band 9 essay
  App.topic.chips = (list, text, from) => {
    if (!list || !list.length) return '';
    const used = new Set(usedIn(list, text || '').map(x => x.w));
    return '<div class="kit-words"><p class="small muted">Your words from the ' + (from || 'article') + '. Try to use them.</p><ul>' + list.map(x =>
      '<li data-w="' + esc(x.w) + '"' + (used.has(x.w) ? ' class="used"' : '') + '><b>' + esc(x.w) + '</b> <span lang="uz">' + esc(x.uz) + '</span></li>').join('') + '</ul></div>';
  };
  // ticks the words you have used so far
  App.topic.mark = (root, list, text) => {
    const used = new Set(usedIn(list, text || '').map(x => x.w));
    App.$$('.kit-words li[data-w]', root).forEach(li => li.classList.toggle('used', used.has(li.dataset.w)));
  };
  // after the answer: which of your words you used (`list` is the copy kept with the try)
  App.topic.usedHTML = (list, text, artId, from) => {
    if (!list || !list.length) return '';
    const used = new Set(usedIn(list, text || '').map(x => x.w));
    return '<section class="card kit-used"><h2>Your words from the ' + (from || 'article') + '</h2><p>You used <b>' + used.size + '</b> of ' + list.length + '.' + (used.size >= Math.min(4, list.length) ? ' Well done!' : ' Try to use more of them next time.') + '</p>' +
      '<ul class="kit-words-list">' + list.map(x => '<li' + (used.has(x.w) ? ' class="used"' : '') + '>' + (used.has(x.w) ? App.tick + ' ' : '') + esc(x.w) + ' <span lang="uz" class="muted">' + esc(x.uz) + '</span></li>').join('') + '</ul>' +
      (from === 'essay' ? '<a class="link small" href="#/essay/' + esc(artId) + '">Read the essay again</a>' : artId ? '<a class="link small" href="#/articles/' + esc(artId) + '/words">Practise the words</a>' : '') + '</section>';
  };
  // the words to keep with a try: just the word and its Uzbek
  App.topic.snapshot = id => App.myWords.list(id).map(x => ({ w: x.w, uz: x.uz }));

  // ---------- the reader's end: questions on the article's subject ----------
  App.topic.readerHTML = id => '<section class="card kit-box" id="kitBox">' + readerInner(id) + '</section>';
  const H_KIT = '<h2>Speaking and writing on this subject</h2>';
  function readerInner(id) {
    const k = kits()[id], n = App.myWords.list(id).length;
    const yours = n ? '<p>Your <b>' + n + '</b> word' + (n === 1 ? '' : 's') + ' from this article will be on the screen in speaking (Parts 2 and 3) and Writing Task 2. <a class="link" href="#/articles/' + esc(id) + '/words">Practise them</a></p>'
      : '<p class="muted small">Add words you want to use: select or double-tap a word above and press <b>+ Add to my word bank</b>. They will be on the screen when you speak and write on this subject.</p>';
    if (k) {
      const extra = [k.task1 && App.topicTest('kit-' + id + '-w1'), k.task2 && App.topicTest('kit-' + id + '-w2')].filter(Boolean);
      return H_KIT + '<p>Speaking Part 2: <b>' + esc((k.card && k.card.title) || '') + '</b>, with Part 3 on ' + esc(((k.card && k.card.part3title) || k.topic || 'the same subject').toLowerCase()) + '.' +
        (extra.length ? ' Writing: ' + extra.map(w => '<a href="#/test/' + esc(w.id) + '">Task ' + w.task + ', ' + esc(w.title) + '</a>').join(' and ') + '.' : '') + '</p>' + yours;
    }
    if (busy[id]) return H_KIT + '<p class="loading"><span class="spinner"></span> Making speaking and writing questions on the article’s subject… (about half a minute)</p>' + yours;
    if (errors[id]) return H_KIT + '<p class="warnc">' + esc(errors[id]) + '</p><button class="btn ghost small" id="kitRetry">Try again</button>' + yours;
    if (!App.ai.url()) return H_KIT + '<p class="muted small">Set up the AI checker in Settings to get speaking and writing questions on your articles\' subjects.</p>' + yours;
    return H_KIT + '<p>Get Speaking Part 2 &amp; 3 and Writing Task 1 &amp; 2 questions on this subject.</p><button class="btn" id="kitMake">Make the questions</button>' + yours;
  }
  App.topic.wireReader = (el, id) => {
    const box = App.$('#kitBox', el);
    if (!box) return () => {};
    const draw = () => {
      if (!document.body.contains(box)) return;
      box.innerHTML = readerInner(id);
      const b = App.$('#kitRetry', box) || App.$('#kitMake', box);
      if (b) b.onclick = () => App.topic.make(id);
    };
    draw();
    App.onLeave(App.topic.onChange(x => { if (x === id) draw(); }));
    return draw;
  };

  // ---------- Today ----------
  const todayTasks = () => { const d = App.plan.today(); return d.rest ? [] : d.tasks.filter(t => (t.skill === 'speaking' || t.skill === 'writing') && !d.done[t.skill]); };
  const taskName = t => t.skill === 'speaking' ? 'speaking (Part 2 & 3)' : 'writing (Task ' + t.task + ')';
  // a line on the article card: what the article is for today
  App.topic.cardLine = (id, read) => {
    const t = todayTasks()[0], n = App.myWords.list(id).length;
    if (!read) {
      if (!t) return '';
      const l = App.topic.linked();   // (another article, read today)
      return '<p class="small kit-hint">' + (l ? 'Today’s ' + taskName(t) + ' is on “' + esc(l.title) + '”, which you read today. Read this one too and it will be on this subject instead.'
        : 'Read it first: today’s ' + taskName(t) + ' will be on its subject. Add the words you want to use to your word bank as you read.') + '</p>';
    }
    return '<p class="done-line">' + App.tick + ' Read' + (n ? ', ' + n + ' word' + (n === 1 ? '' : 's') + ' in your word bank' : '') + '</p>';
  };
  // a line on a speaking or writing task card, when it is on the article's subject
  App.topic.taskLine = (l, t) => {
    const n = App.myWords.list(l.id).length, t1 = t.skill === 'writing' && t.task === 1;
    const words = t1 ? '. Use the 12 Task 1 structures' : n ? ', with <a href="#/articles/' + esc(l.id) + '/words">your ' + n + ' word' + (n === 1 ? '' : 's') + '</a> on the screen' : '. No words added from it';
    if (l.kit) return '<p class="small kit-line">On <b>' + esc(l.kit.topic || 'your article’s subject') + '</b>, from “' + esc(l.title) + '”' + words + '</p>';
    if (busy[l.id]) return '<p class="small kit-line muted"><span class="spinner"></span> Making questions on the subject of “' + esc(l.title) + '”…</p>';
    if (errors[l.id]) return '<p class="small kit-line warnc">Could not make questions from your article: ' + esc(errors[l.id]) + ' <button class="link small" data-kit-retry="' + esc(l.id) + '">Try again</button></p>';
    // (no questions on its subject, e.g. without the AI: your words still come to speaking)
    if (n && t.skill === 'speaking') return '<p class="small kit-line"><a href="#/articles/' + esc(l.id) + '/words">Your ' + n + ' word' + (n === 1 ? '' : 's') + '</a> from “' + esc(l.title) + '” on the screen in Parts 2 and 3</p>';
    return '';
  };
  // the same card before you have read today's article: it says so, instead of showing another subject
  App.topic.readFirst = skill => {
    if (App.topic.linked() || !App.ai.url() || !App.articles || !App.articles.list().length) return '';
    const art = App.articles.byId(App.articles.todayId());
    if (!art || readAt()[art.id]) return '';
    return '<p class="small kit-line">Read today’s article first: <a href="#/articles/' + esc(art.id) + '">“' + esc(art.title) + '”</a>, then ' +
      (skill === 'speaking' ? 'Parts 2 and 3 are' : 'this task is') + ' on its subject</p>';
  };
  App.topic.wireToday = el => {
    // (the list of articles may load after the page is drawn)
    const first = App.$$('[data-read-first]', el);
    if (first.length && App.articles) App.articles.ready().then(() => first.forEach(x => { const h = App.topic.readFirst(x.dataset.readFirst); if (h) x.innerHTML = h; }));
    App.$$('[data-kit-retry]', el).forEach(b => b.onclick = () => App.topic.make(b.dataset.kitRetry));
    App.onLeave(App.topic.onChange(() => { if (App.currentHash === '#/today' || App.currentHash === '' || App.currentHash === '#/') App.render(); }));
    const l = App.topic.linked();
    if (l && !l.kit && todayTasks().length && App.articles) App.articles.ready().then(() => App.topic.ensure(l.id));
  };

  // ---------- #/articles/<id>/words: the cards of the words you took from an article ----------
  App.topic.page = (el, id) => {
    const art = App.articles && App.articles.byId(id), k = kits()[id], title = (art && art.title) || (k && k.title) || 'the article';
    const draw = () => {
      const list = App.myWords.list(id), good = list.filter(x => x.mine && x.mine.ok).length;
      if (!list.length) {
        el.innerHTML = '<div class="page narrow"><p><a class="link" href="#/articles/' + esc(id) + '">Back to the article</a></p><header class="page-head"><h1>No words yet</h1></header>' +
          '<p>While you read “' + esc(title) + '”, select or double-tap a word you want to use and press <b>+ Add to my word bank</b>. Your words come here, and they are on the screen in speaking and writing on its subject.</p></div>';
        return;
      }
      el.innerHTML = '<div class="page narrow words-page"><p><a class="link" href="#/articles/' + esc(id) + '">Back to the article</a></p>' +
        '<header class="page-head"><h1>' + list.length + ' word' + (list.length === 1 ? '' : 's') + ' from “' + esc(title) + '”</h1>' +
        '<p class="facts">' + (k && k.topic ? '<span>' + esc(k.topic) + '</span> ' : '') + '<span class="kit-progress"><b>' + good + '</b> of ' + list.length + ' used well</span></p>' +
        '<p>Listen, read the sentence it came from, then write your own sentence with each word. The AI says whether you used it well.</p></header>' +
        '<ol class="vcards card">' + list.map((x, i) => '<li class="vcard' + (x.mine ? x.mine.ok ? ' is-ok is-done' : ' is-no' : '') + '"><span class="tno" aria-hidden="true">' + (x.mine && x.mine.ok ? App.tick : i + 1) + '</span><div class="vbody">' +
          '<div class="vhead"><b class="vword">' + esc(x.w) + '</b>' + (x.uz ? ' <span class="vuz" lang="uz">' + esc(x.uz) + '</span>' : '') + ' ' + sayBtn(x.w) + (x.pos ? ' <span class="vpos">' + esc(x.pos) + '</span>' : '') +
          ' <button class="link small muted vdel" data-del="' + i + '" aria-label="Remove “' + esc(x.w) + '”">Remove</button></div>' +
          (x.en ? '<p class="vdef">' + esc(x.en) + '</p>' : '') + (x.ctx ? '<p class="vex">“' + esc(x.ctx) + '”</p>' : '') +
          '<div class="vtry"><label class="small" for="vs' + i + '">Your sentence with “' + esc(x.w) + '”</label>' +
          '<div class="vrow"><textarea id="vs' + i + '" rows="2" data-i="' + i + '" >' + esc(x.mine ? x.mine.text : '') + '</textarea>' +
          '<button class="btn ghost" data-check="' + i + '">Check</button></div><div class="vfb" id="vfb' + i + '" aria-live="polite">' + verdict(x.mine) + '</div></div></div></li>').join('') + '</ol>' +
        nextStep(id, k) + '</div>';
      App.$$('[data-check]', el).forEach(b => b.onclick = () => check(list[Number(b.dataset.check)], Number(b.dataset.check)));
      App.$$('[data-del]', el).forEach(b => b.onclick = () => { App.myWords.remove(id, list[Number(b.dataset.del)].w); draw(); });
    };
    const check = async (x, i) => {
      const ta = App.$('#vs' + i, el), fb = App.$('#vfb' + i, el), btn = App.$('[data-check="' + i + '"]', el), text = ta.value.trim();
      if (App.wordCount(text) < 3) { fb.innerHTML = '<p class="vno">Write a whole sentence first.</p>'; return; }
      if (!hasWord(' ' + App.norm(text) + ' ', x.w)) { fb.innerHTML = '<p class="vno">Use “' + esc(x.w) + '” in your sentence (other forms like -s, -ed or -ing are fine).</p>'; return; }
      if (!App.ai.url()) { fb.innerHTML = '<p class="muted small">The AI checker is not set up. Set it up in Settings.</p>'; return; }
      btn.disabled = true; fb.innerHTML = '<p class="muted small"><span class="spinner"></span> Checking…</p>';
      try {
        const r = await App.ai.call({ job: 'usage', word: x.w, meaning: x.en || x.uz || '', sentence: text }, 60);
        const live = (App.state.reading.mine[id] || {})[App.norm(x.w).slice(0, 80)];
        if (live && !live.gone) { live.mine = { text, ok: !!r.result.ok, comment: r.result.comment, better: r.result.better, at: Date.now() }; live.at = Date.now(); App.save(); }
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
    return m.ok ? '<p class="vok">' + App.tick + ' ' + esc(m.comment) + '</p>' + (m.better && !same ? '<p class="vbetter small">Even more natural: <i>' + esc(m.better) + '</i></p>' : '')
      : '<p class="vno">' + App.cross + ' ' + esc(m.comment) + '</p>' + (m.better ? '<p class="vbetter">Better: <i>' + esc(m.better) + '</i></p>' : '');
  }
  // what to do with the words: today's speaking or writing on this subject
  function nextStep(id, k) {
    const l = App.topic.linked(), mine = l && l.id === id, t = mine ? todayTasks()[0] : null;
    let go = '';
    if (t && t.skill === 'speaking') go = '<p>Today’s speaking shows these words in Parts 2 and 3' + (k && App.topic.speakingCard() ? '. Part 2: <b>' + esc(k.card.title) + '</b>' : '') + '.</p><a class="btn" href="#/test/speaking-exam">Start today’s speaking</a>';
    else if (t && t.skill === 'writing' && App.topic.writingTest(t.task)) { const wt = App.topic.writingTest(t.task); go = '<p>Today’s writing is on this subject. Task ' + wt.task + ': <b>' + esc(wt.title) + '</b>.</p><a class="btn" href="#/test/' + esc(wt.id) + '">Start today’s writing</a>'; }
    const extra = k ? [k.task1 && App.topicTest('kit-' + id + '-w1'), k.task2 && App.topicTest('kit-' + id + '-w2')].filter(Boolean) : [];
    return go || extra.length ? '<section class="card kit-next"><h2>Use them</h2>' + go +
      (extra.length ? '<p class="small muted">Writing practice on this subject: ' + extra.map(w => '<a href="#/test/' + esc(w.id) + '">Task ' + w.task + ', ' + esc(w.title) + '</a>').join(' and ') + '</p>' : '') + '</section>' : '';
  }
})();
