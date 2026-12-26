// Core: helpers, saved progress (state), the test library and the page switcher (router).
(function () {
  const App = window.App = { views: Object.create(null), builtIn: Object.create(null), builtInOrder: [] };

  // ---------- small helpers ----------
  App.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  App.$ = (sel, root) => (root || document).querySelector(sel);
  App.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  App.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  App.wordCount = t => (String(t || '').trim().match(/\S+/g) || []).length;
  App.pad = n => String(n).padStart(2, '0');
  App.fmtTime = sec => { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + App.pad(sec % 60); };
  App.dateKey = d => d.getFullYear() + '-' + App.pad(d.getMonth() + 1) + '-' + App.pad(d.getDate());
  App.today = () => App.dateKey(new Date());
  App.parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  App.addDays = (k, n) => { const d = App.parseKey(k); d.setDate(d.getDate() + n); return App.dateKey(d); };
  App.daysBetween = (a, b) => Math.round((App.parseKey(b) - App.parseKey(a)) / 86400000);
  App.niceDate = (k, opts) => App.parseKey(k).toLocaleDateString('en-GB', opts || { weekday: 'long', day: 'numeric', month: 'long' });
  App.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // the version is set in index.html: every script and style there ends in ?v=<version>, so a page always gets
  // its own files (never an older copy kept by the browser). Change it there when files change.
  // Shown in Settings, so you can see a phone has the newest page.
  App.VERSION = (/[?&]v=([\w.-]+)/.exec((document.currentScript || {}).src || '') || [])[1] || 'dev';
  // a drawn tick and cross (css .tick); the sign stays in the text
  // the same with a curly apostrophe, for words that are kept with a straight one (your reasons for a mistake)
  App.curly = s => App.esc(String(s == null ? '' : s).replace(/(\w)'(\w)/g, '$1’$2'));
  App.tick = '<span class="tick">✓</span>'; App.cross = '<span class="tick no">✗</span>';
  App.skillName = { reading: 'Reading', listening: 'Listening', writing: 'Writing', speaking: 'Speaking' };
  App.download = (name, text, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  // a page that has only something to say: what is wrong or empty, and one way on
  App.notice = (el, title, text, action) => { el.innerHTML = '<div class="page narrow"><header class="page-head"><h1>' + title + '</h1></header>' + (text ? '<section class="card"><p>' + text + '</p>' + action + '</section>' : '<p>' + action + '</p>') + '</div>'; };

  let toastTimer;
  App.toast = msg => {
    const t = App.$('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  };

  // ---------- answers ----------
  App.norm = s => String(s == null ? '' : s).toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9'£$%.\- ]+/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^[.\-]+|[.\-]+$/g, '');
  // Synonym pairs worth learning are short: a word or a phrase of up to 3 words on each side, not whole sentences.
  App.wordCount = s => (String(s || '').trim().match(/\S+/g) || []).length;
  // …and really different words: not "raising = raise" or "metal can opener = can opener"
  const stems = s => String(s).toLowerCase().split(/[^a-z']+/).filter(Boolean).map(w => w.length > 4 ? w.slice(0, 4) : w);
  App.samePair = (q, p) => { const a = stems(q), b = stems(p); return a.every(w => b.includes(w)) || b.every(w => a.includes(w)); };
  App.shortPair = x => !!(x && x.q && x.p && App.wordCount(x.q) <= 3 && App.wordCount(x.p) <= 3 && !App.samePair(x.q, x.p));
  // "(the) river" accepts "river" and "the river"; "|" separates other accepted answers.
  App.variants = (answer, accept) => {
    const out = [];
    [answer].concat(accept || []).forEach(a => String(a).split('|').forEach(v => {
      out.push(v.replace(/[()]/g, ''));
      out.push(v.replace(/\([^)]*\)/g, ''));
    }));
    return Array.from(new Set(out.map(App.norm).filter(Boolean)));
  };
  App.isCorrect = (q, given) => given != null && App.norm(given) !== '' && App.variants(q.answer, q.accept).includes(App.norm(given));
  // Marks a whole Reading/Listening try. In a "Choose TWO letters" group each right letter counts once, in whichever box.
  App.markAll = (test, answers) => {
    const results = {};
    let score = 0, total = 0;
    (test.groups || []).forEach(g => {
      const type = App.typeLabel(g);
      if (g.type === 'multi') {
        const right = String(g.questions[0].answer).split('|');
        const given = Array.from(new Set(g.questions.map(q => answers[q.n]).filter(Boolean)));
        const hits = given.filter(x => right.includes(x)), order = hits.concat(given.filter(x => !right.includes(x)));
        const missing = right.filter(x => !hits.includes(x));
        g.questions.forEach((q, i) => {
          const v = order[i] || '', ok = right.includes(v);
          total++; if (ok) score++;
          results[q.n] = { given: v, ok, type, text: q.text, answer: ok ? v : (missing.shift() || right[0]) };
        });
        return;
      }
      g.questions.forEach(q => {
        const ok = App.isCorrect(q, answers[q.n]);
        total++; if (ok) score++;
        results[q.n] = { given: answers[q.n] || '', ok, type, text: q.text, answer: String(q.answer).split('|')[0] };
      });
    });
    return { results, score, total };
  };

  // Raw score → band. One passage/part is scaled to 40 questions; these are the usual Academic tables.
  const LISTENING = [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [1, 1]];
  const READING = [[39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [1, 1]];
  App.bandFromScore = (skill, score, total) => {
    if (!total) return 0;
    const of40 = Math.round(score / total * 40);
    const row = (skill === 'listening' ? LISTENING : READING).find(r => of40 >= r[0]);
    return row ? row[1] : 0;
  };
  App.bandText = b => (b ? (Number.isInteger(b) ? b + '.0' : String(b)) : '–');

  // ---------- question groups ----------
  App.groupTypes = {
    tfng: 'True / False / Not Given', ynng: 'Yes / No / Not Given', mcq: 'Multiple choice',
    gap: 'Completion (gap fill)', match: 'Matching'
  };
  App.typeLabel = g => g.kind || App.groupTypes[g.type] || g.type;
  App.questionsOf = test => (test.groups || []).flatMap(g => g.questions.map(q => Object.assign({ group: g }, q)));

  // ---------- the test library (built-in files + your own from the Constructor) ----------
  // Big tests are listed in tests/catalog.js (title, skill, parts…) and their full file is loaded only when you open one.
  App.catalog = Object.create(null);
  App.addCatalog = list => list.forEach(m => { App.catalog[m.id] = m; });
  App.addTest = t => {
    const m = App.catalog[t.id];      // a test loaded on demand keeps what the catalog says about it (its library section, question count…)
    if (m) Object.keys(m).forEach(k => { if (t[k] == null) t[k] = m[k]; });
    if (!App.builtIn[t.id]) App.builtInOrder.push(t.id);
    App.builtIn[t.id] = t;
  };
  App.getTest = id => App.builtIn[id] || (App.state.customTests || {})[id] || App.catalog[id] || (App.topicTest ? App.topicTest(id) : null) || null;
  App.isStub = t => !!(t && t.file && !App.builtIn[t.id]);
  const loading = {};
  App.loadTest = id => {
    const t = App.getTest(id);
    if (!t) return Promise.reject(new Error('Test not found'));
    if (!App.isStub(t)) return Promise.resolve(t);
    return loading[id] || (loading[id] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = t.file;
      s.onload = () => App.builtIn[id] ? res(App.builtIn[id]) : rej(new Error('The test file is broken'));
      s.onerror = () => { delete loading[id]; s.remove(); rej(new Error('Could not load the test. Check the internet')); };
      document.head.appendChild(s);
    }));
  };
  // A view that needs the whole test: shows "Loading…" and draws itself again once the file is in.
  App.needTest = (el, id) => {
    const t = App.getTest(id);
    if (!App.isStub(t)) return t;
    const hash = location.hash;
    el.innerHTML = '<div class="page narrow"><p class="muted"><span class="spinner"></span> Loading the test…</p></div>';
    App.loadTest(id).then(() => { if (location.hash === hash) App.render(); })
      .catch(e => { if (location.hash === hash) App.notice(el, 'Could not open the test', App.esc(e.message), '<button class="btn" onclick="location.reload()">Try again</button>'); });
    return null;
  };
  const ord = t => (t.order != null ? t.order : 9000);     // tests without an order (the old samples) come after the ones from your files
  App.allTests = skill => {
    const own = Object.values(App.state.customTests || {}).sort((a, b) => (a.created || 0) - (b.created || 0));
    const listed = Object.values(App.catalog).map(m => App.builtIn[m.id] || m);
    const files = App.builtInOrder.filter(id => !App.catalog[id]).map(id => App.builtIn[id]);
    const ordered = listed.concat(files).map((t, i) => [t, i]).sort((a, b) => (ord(a[0]) - ord(b[0])) || a[1] - b[1]).map(x => x[0]);
    return ordered.concat(own).filter(t => !skill || t.skill === skill);
  };

  // ---------- listening tests in parts ----------
  // "2-4" ↔ [2, 4]. A listening test with `parts` can be done in pieces: Parts 2 & 4 one day, Parts 1 & 3 another.
  App.partsKey = parts => (parts || []).join('-');
  App.parseParts = s => String(s || '').split('-').map(Number).filter(n => n >= 1 && n <= 4);
  App.partsName = parts => !parts || !parts.length ? 'Full test' : (parts.length > 1 ? 'Parts ' : 'Part ') + parts.join(' & ');
  // The test as one exam made of the chosen parts (or all of them).
  App.partView = (test, parts) => {
    if (!test.parts) return test;
    const chosen = test.parts.filter(p => !parts || !parts.length || parts.includes(p.n));
    return Object.assign({}, test, {
      chosenParts: chosen.map(p => p.n),
      // (the test list knows only the titles of the parts until the test's file is loaded)
      groups: chosen.flatMap(p => p.groups || []),
      paragraphs: chosen.flatMap(p => [{ heading: 'Part ' + p.n + (p.title ? ': ' + p.title : '') }].concat(p.paragraphs || [])),
      minutes: Math.max(8, chosen.length * 8)
    });
  };
  // a test's facts on one line: "Reading passage, 20 min", "Listening Parts 2 & 4, about 16 min"
  App.testFacts = (t, parts) => App.skillName[t.skill] + ' ' + App.testSubtitle(t, parts).replace(/^Full/, 'full');
  App.testSubtitle = (t, parts) => {
    if (t.skill === 'reading') return 'passage, ' + (t.minutes || 20) + ' min';
    if (t.skill === 'listening' && t.parts) return App.partsName(parts) + ', about ' + (parts && parts.length ? parts.length * 8 : 32) + ' min';
    if (t.skill === 'listening') return 'Part ' + (t.part || 1) + ', about ' + (t.minutes || 8) + ' min';
    if (t.skill === 'writing') return 'Task ' + t.task + ', ' + (t.minutes || (t.task === 1 ? 20 : 40)) + ' min';
    if (t.skill === 'speaking' && t.exam) return 'Parts 1, 2 & 3, about 14 min';
    if (t.skill === 'speaking') return 'Part ' + t.part + ', about ' + ({ 1: 5, 2: 4, 3: 5 }[t.part] || 5) + ' min';
    return '';
  };

  // ---------- saved progress ----------
  const KEY = 'ielts-daily.v1';
  const fresh = () => ({
    version: 1, updatedAt: 0,
    settings: { examDate: '', targetBand: 7, aiUrl: '', syncCode: '', onboarded: false },
    days: {},          // 'YYYY-MM-DD' → { type: 1–4, tasks: [{ skill, testId, parts? }], done: { skill: attemptId }, rest: false }
    analysis: {},      // testId → { evidence, synonyms } found by the AI for tests that came without them
    attempts: {},      // id → one try at a test (any skill)
    words: {},         // id → a synonym pair from a test's analysis (spaced review; your word bank is reading.mine)
    customTests: {},   // tests made in the Constructor
    drafts: {},        // unfinished writing, by test id
    asked: {}          // Speaking: a Part 1 question or a cue card → when you were last asked it (js/views/speaking.js)
  });
  const normal = s => {
    const base = fresh();
    if (!s || typeof s !== 'object') return base;
    Object.keys(base).forEach(k => { if (s[k] == null) s[k] = base[k]; });
    // the old phrase bank: its phrases are now in your word bank, with the other words you saved outside an article
    // (a phrase you have removed from the word bank since stays removed)
    if (Array.isArray(s.phrases) && s.phrases.length) {
      const r = s.reading && typeof s.reading === 'object' ? s.reading : (s.reading = {});
      const m = r.mine && typeof r.mine === 'object' ? r.mine : (r.mine = {}), own = m._saved || (m._saved = {});
      s.phrases.forEach(p => {
        const w = String((p && p.text) || '').replace(/\s+/g, ' ').trim().slice(0, 80), k = App.norm(w).slice(0, 80), t = (p && p.added) || 1;
        if (k && !own[k]) own[k] = { w, uz: (p && p.uz) || '', pos: '', en: '', ctx: '', added: t, at: t, mine: null };
      });
    }
    delete s.phrases;
    s.settings = Object.assign(base.settings, s.settings);
    return s;
  };
  App.load = () => {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
    return normal(s);
  };
  App.state = App.load();
  let seen = localStorage.getItem(KEY);   // the copy of your progress this window last wrote or took in
  // quiet = a small automatic change (e.g. today's plan was made): saved here, but doesn't count as "newer" for sync.
  App.save = (quiet) => {
    if (!quiet) App.state.updatedAt = Date.now();
    try { seen = JSON.stringify(App.state); localStorage.setItem(KEY, seen); }
    catch (e) { App.toast('Could not save: the browser storage is full'); }
    if (!quiet && App.sync) App.sync.schedule();
  };
  // Takes in a whole other copy of your progress (another window, the other device, a backup) *in place*: the objects the
  // page you are on is using stay the same objects, so nothing it does afterwards is lost. A test you are in the middle of
  // here keeps its answers and draft as this window has them.
  const plain = v => v && typeof v === 'object' && !Array.isArray(v);
  const intoPlace = (to, from) => {
    Object.keys(to).forEach(k => { if (!(k in from)) delete to[k]; });
    Object.keys(from).forEach(k => { if (plain(to[k]) && plain(from[k]) && to[k] !== from[k]) intoPlace(to[k], from[k]); else to[k] = from[k]; });
  };
  App.adoptState = s => {
    s = normal(s);
    if (App.guardText()) {
      const mine = App.state;
      Object.values(mine.attempts || {}).forEach(a => { if (!a.finishedAt) s.attempts[a.id] = a; });
      s.drafts = Object.assign({}, s.drafts, mine.drafts);
      s.asked = both(mine.asked || {}, s.asked, Math.max);
    }
    intoPlace(App.state, s);
  };
  App.replaceState = s => { App.adoptState(s); seen = JSON.stringify(App.state); localStorage.setItem(KEY, seen); };

  // Two copies of your progress that BOTH changed since the devices last synced → one copy with everything from both:
  // every test, day, synonym, article read and its words. (A thing removed on one device while the other changed
  // can come back — better than losing work.) Settings are this device's.
  const both = (a, b, pick) => { const out = Object.assign({}, b, a); Object.keys(a).forEach(k => { if (k in b) out[k] = pick(a[k], b[k]); }); return out; };
  const newer = (a, b) => ((b && b.at) || 0) > ((a && a.at) || 0) ? b : a;
  const tried = x => (x.finishedAt ? 100 : 0) + (x.review ? (x.review.done ? 10 : 0) + (x.review.maxStep || 0) : 0) + (x.ai ? 5 : 0) +
    (Array.isArray(x.answers) ? x.answers.filter(y => y && y.fb).length : 0);
  App.mergeStates = (mine, theirs) => {
    mine = normal(JSON.parse(JSON.stringify(mine))); theirs = normal(JSON.parse(JSON.stringify(theirs)));
    const out = Object.assign({}, theirs, mine);
    // (the notepad of an analysis: the notes written last, whichever device got further with the rest)
    const wrote = x => (x.review && x.review.notesAt) || 0;
    out.attempts = both(mine.attempts, theirs.attempts, (a, b) => {
      // (a speaking test or an essay marked again: the marks made last)
      const again = (b.remarkedAt || 0) - (a.remarkedAt || 0);
      const k = (again || tried(b) - tried(a)) > 0 ? b : a, o = k === a ? b : a;
      return wrote(o) > wrote(k) ? Object.assign({}, k, { review: Object.assign({}, k.review, { notes: o.review.notes, notesAt: o.review.notesAt }) }) : k;
    });
    out.days = both(mine.days, theirs.days, (a, b) => Object.assign({}, a, { done: Object.assign({}, b.done, a.done), finishedAt: a.finishedAt || b.finishedAt }));
    out.words = both(mine.words, theirs.words, (a, b) => (b.seen || 0) > (a.seen || 0) ? b : a);
    out.analysis = both(mine.analysis, theirs.analysis, (a, b) => (b.at || 0) > (a.at || 0) ? b : a);
    out.customTests = both(mine.customTests, theirs.customTests, a => a);
    out.drafts = both(mine.drafts, theirs.drafts, a => a);
    out.asked = both(mine.asked, theirs.asked, Math.max);
    if (mine.reading || theirs.reading) {
      const ra = mine.reading || {}, rb = theirs.reading || {};
      out.reading = Object.assign({}, rb, ra, {
        read: both(ra.read || {}, rb.read || {}, Math.max),
        // the newer word list for an article, keeping the sentences you checked on either device
        kits: both(ra.kits || {}, rb.kits || {}, (x, y) => {
          const k = (y.at || 0) > (x.at || 0) ? y : x, o = k === x ? y : x;
          return !Array.isArray(k.words) ? k : Object.assign({}, k, { words: k.words.map(w => w.mine ? w : Object.assign({}, w, { mine: ((o.words || []).find(v => v.w === w.w) || {}).mine || null })) });
        }),
        days: Object.assign({}, rb.days, ra.days),
        podcasts: Object.assign({}, rb.podcasts, ra.podcasts),
        // the TED talks: everything watched on either device; of the notes and your own videos the newer change wins
        talks: (t => ({ days: Object.assign({}, t[1].days, t[0].days), seen: both(t[0].seen || {}, t[1].seen || {}, Math.max),
          notes: both(t[0].notes || {}, t[1].notes || {}, newer), own: both(t[0].own || {}, t[1].own || {}, newer) }))([ra.talks || {}, rb.talks || {}]),
        words: both(ra.words || {}, rb.words || {}, (x, y) => { const s = new Set(x.map(w => App.norm(w.text))); return x.concat(y.filter(w => !s.has(App.norm(w.text)))); }),
        // the words you collected from each article: word by word, the newer change wins (a removed word too)
        mine: both(ra.mine || {}, rb.mine || {}, (x, y) => both(x || {}, y || {}, (p, q) => ((q && q.at) || 0) > ((p && p.at) || 0) ? q : p))
      });
    }
    out.settings = mine.settings;
    out.updatedAt = Math.max(mine.updatedAt || 0, theirs.updatedAt || 0);
    return out;
  };

  // Two windows of the site at once (the installed app and a browser tab) each hold a copy of your progress. When the
  // other one saves, this one takes its copy at once, so it never shows an old day (yesterday's article on today's
  // writing) or writes its old copy over the new one. The page is drawn again when you come back to this window.
  let behind = false;
  // the article you are reading keeps its place, and a video must not start again from the beginning
  const playing = () => !!App.$('.pod-player iframe');
  App.stays = () => /^#\/articles\/./.test(App.currentHash) || playing();
  const catchUp = () => {
    if (!behind || App.currentHash == null || App.guardText() || App.stays()) return;   // not started yet; a test, or a page that stays as it is
    behind = false;
    App.render();
  };
  const takeOther = text => {
    let s; try { s = JSON.parse(text); } catch (e) { return; }
    if (!s || typeof s !== 'object') return;
    App.adoptState(s);
    seen = text; behind = true;
    if (document.visibilityState === 'hidden' || !document.hasFocus()) catchUp();
  };
  window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) takeOther(e.newValue); });
  // a window put to sleep by the browser may have missed a save: compare when it wakes up
  const check = () => { const t = localStorage.getItem(KEY); if (t && t !== seen) takeOther(t); catchUp(); };
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', e => { if (e.persisted) check(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  App.resetState = () => { const keep = App.state.settings; App.state = fresh(); App.state.settings = Object.assign(App.state.settings, { aiUrl: keep.aiUrl }); App.save(); };
  App.attemptsOf = (testId, finishedOnly) => Object.values(App.state.attempts)
    .filter(a => a.testId === testId && (!finishedOnly || a.finishedAt)).sort((a, b) => a.startedAt - b.startedAt);
  App.attemptsBySkill = skill => Object.values(App.state.attempts)
    .filter(a => a.skill === skill && a.finishedAt).sort((a, b) => a.finishedAt - b.finishedAt);

  // "Submitted by mistake": the day's task is unticked, and
  //  - Reading, Listening, Writing open again where you stopped (answers or text and time kept, the result removed);
  //  - a speaking try is removed with its recordings (a recording can't be continued).
  // Returns the page to go to next.
  App.undoAttempt = a => {
    Object.values(App.state.days).forEach(d => Object.keys(d.done || {}).forEach(k => {
      if (d.done[k] === a.id) { delete d.done[k]; delete d.finishedAt; }
    }));
    if (a.skill === 'speaking') {
      (a.answers || []).forEach(x => { if (x.clip) App.clips.del(x.clip).catch(() => {}); });
      delete App.state.attempts[a.id];
      App.save();
      return '#/today';
    }
    const key = App.partsKey(a.parts);
    Object.values(App.state.attempts).forEach(x => {      // only one open try per test
      if (x.id !== a.id && x.testId === a.testId && !x.finishedAt && App.partsKey(x.parts) === key) delete App.state.attempts[x.id];
    });
    ['finishedAt', 'score', 'total', 'results', 'band', 'overTime', 'review', 'ai', 'aiError', 'words', 'selfCheck', 'remarkedAt', 'oldBand'].forEach(k => delete a[k]);
    App.save();
    return '#/test/' + encodeURIComponent(a.testId) + (key ? '/' + key : '');
  };
  App.undoText = a => a.skill === 'speaking'
    ? 'Mark this speaking test as not done?\n\nThis try is removed, with its recordings and feedback, and the day’s task is unticked.'
    : 'Mark this ' + (App.skillName[a.skill] || 'test').toLowerCase() + ' test as not done?\n\nIt opens again with your ' + (a.skill === 'writing' ? 'text' : 'answers') +
      ' and time kept, so you can finish it. This result is removed and the day’s task is unticked.';
  App.undoButton = (a, short) => '<button class="link small muted undo" data-undo="' + a.id + '">' + (short ? 'Mark as not done' : 'Submitted by mistake? Mark as not done') + '</button>';

  // ---------- page switcher ----------
  let leaveFns = [];
  App.onLeave = fn => leaveFns.push(fn);
  App.go = hash => { if (location.hash === hash) App.render(); else location.hash = hash; };
  App.render = () => {
    const ask = location.hash !== App.currentHash && App.guardText();
    if (ask && !confirm(ask)) { history.replaceState(null, '', App.currentHash); return; }
    App.guardMsg = null;
    App.currentHash = location.hash;
    leaveFns.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    leaveFns = [];
    const parts = (location.hash.replace(/^#\/?/, '') || 'today').split('/').map(decodeURIComponent);
    const name = parts[0], view = App.views[name] || App.views.today;
    const el = App.$('#view');
    document.body.dataset.view = name;
    document.body.classList.remove('focus');
    App.$$('.nav a').forEach(a => {
      const on = a.dataset.view === (name === 'podcasts' ? 'articles' : App.views[name] ? name : 'today');
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    el.innerHTML = '';
    try { view(el, parts.slice(1)); } catch (e) {
      console.error(e);
      App.notice(el, 'Something went wrong', App.esc(e.message), '<a class="btn ghost" href="#/today">Back to Today</a>');
    }
    const tab = App.$('.subtabs .on', el);      // on a phone the row of tabs is longer than the screen: show the open one
    if (tab) tab.parentElement.scrollLeft = tab.offsetLeft - tab.parentElement.offsetLeft - 48;
    window.scrollTo(0, 0);
  };
  // A test page hides the menu so nothing distracts you.
  App.focusMode = () => document.body.classList.add('focus');

  // Leaving a test half-done? Ask first.
  // msg: the question to ask, or a function that returns it (or nothing, when there is nothing to lose).
  App.guard = msg => {
    App.guardMsg = msg;
    const onBefore = e => { if (App.guardText()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onBefore);
    App.onLeave(() => window.removeEventListener('beforeunload', onBefore));
  };
  App.guardText = () => typeof App.guardMsg === 'function' ? App.guardMsg() : App.guardMsg;

  // Loads the test files listed in tests/manifest.js, then starts.
  App.start = () => {
    const files = window.IELTS_TEST_FILES || [];
    let left = files.length;
    const done = () => {
      if (App.words && App.words.prune) App.words.prune();
      if (App.sync) App.sync.pull().then(changed => { if (changed) App.words.prune(); if (changed && !App.guardText() && !playing()) App.render(); }).catch(() => {});
      window.addEventListener('hashchange', App.render);
      App.render();
    };
    if (!left) return done();
    files.forEach(f => {
      const s = document.createElement('script');
      s.src = f; s.async = false;
      s.onload = s.onerror = () => { if (--left === 0) done(); };
      document.head.appendChild(s);
    });
  };
})();
