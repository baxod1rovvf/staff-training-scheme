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
  App.skillName = { reading: 'Reading', listening: 'Listening', writing: 'Writing', speaking: 'Speaking' };
  App.download = (name, text, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  let toastTimer;
  App.toast = msg => {
    const t = App.$('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  };

  // ---------- answers ----------
  App.norm = s => String(s == null ? '' : s).toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9'£$%.\- ]+/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^[.\-]+|[.\-]+$/g, '');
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
  App.addTest = t => { if (!App.builtIn[t.id]) App.builtInOrder.push(t.id); App.builtIn[t.id] = t; };
  App.getTest = id => App.builtIn[id] || (App.state.customTests || {})[id] || null;
  App.allTests = skill => {
    const own = Object.values(App.state.customTests || {}).sort((a, b) => (a.created || 0) - (b.created || 0));
    return App.builtInOrder.map(id => App.builtIn[id]).concat(own).filter(t => !skill || t.skill === skill);
  };
  App.testSubtitle = t => {
    if (t.skill === 'reading') return 'Passage · ' + (t.minutes || 20) + ' min';
    if (t.skill === 'listening') return 'Part ' + (t.part || 1) + ' · about ' + (t.minutes || 8) + ' min';
    if (t.skill === 'writing') return 'Task ' + t.task + ' · ' + (t.minutes || (t.task === 1 ? 20 : 40)) + ' min';
    if (t.skill === 'speaking') return 'Part ' + t.part + ' · about ' + ({ 1: 5, 2: 4, 3: 5 }[t.part] || 5) + ' min';
    return '';
  };

  // ---------- saved progress ----------
  const KEY = 'ielts-daily.v1';
  const fresh = () => ({
    version: 1, updatedAt: 0,
    settings: { examDate: '', targetBand: 7, aiUrl: '', syncCode: '', onboarded: false },
    days: {},          // 'YYYY-MM-DD' → { type: 'A'|'B', tasks: [{ skill, testId }], done: { skill: attemptId }, rest: false }
    attempts: {},      // id → one try at a test (any skill)
    words: {},         // id → a synonym pair in your word bank (spaced review)
    phrases: [],       // saved useful phrases
    customTests: {},   // tests made in the Constructor
    drafts: {}         // unfinished writing, by test id
  });
  App.load = () => {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
    const base = fresh();
    if (!s || typeof s !== 'object') return base;
    Object.keys(base).forEach(k => { if (s[k] == null) s[k] = base[k]; });
    s.settings = Object.assign(base.settings, s.settings);
    return s;
  };
  App.state = App.load();
  // quiet = a small automatic change (e.g. today's plan was made): saved here, but doesn't count as "newer" for sync.
  App.save = (quiet) => {
    if (!quiet) App.state.updatedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(App.state)); }
    catch (e) { App.toast('Could not save — the browser storage is full'); }
    if (!quiet && App.sync) App.sync.schedule();
  };
  App.replaceState = s => { App.state = s; localStorage.setItem(KEY, JSON.stringify(s)); };
  App.resetState = () => { const keep = App.state.settings; App.state = fresh(); App.state.settings = Object.assign(App.state.settings, { aiUrl: keep.aiUrl }); App.save(); };
  App.attemptsOf = (testId, finishedOnly) => Object.values(App.state.attempts)
    .filter(a => a.testId === testId && (!finishedOnly || a.finishedAt)).sort((a, b) => a.startedAt - b.startedAt);
  App.attemptsBySkill = skill => Object.values(App.state.attempts)
    .filter(a => a.skill === skill && a.finishedAt).sort((a, b) => a.finishedAt - b.finishedAt);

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
    App.$$('.nav a').forEach(a => a.classList.toggle('on', a.dataset.view === (App.views[name] ? name : 'today')));
    el.innerHTML = '';
    try { view(el, parts.slice(1)); } catch (e) {
      console.error(e);
      el.innerHTML = '<div class="page"><h1>Something went wrong</h1><p class="muted">' + App.esc(e.message) + '</p><a class="btn" href="#/today">Back to Today</a></div>';
    }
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
      if (App.sync) App.sync.pull().then(changed => { if (changed && !App.guardText()) App.render(); }).catch(() => {});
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
