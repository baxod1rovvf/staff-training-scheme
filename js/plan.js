// The daily plan — a 4-day cycle:
//   Day 1: one Reading passage + a full Speaking test      Day 2: Listening Parts 2 & 4 + Writing Task 1
//   Day 3: one Reading passage + a full Speaking test      Day 4: Listening Parts 1 & 3 (same test) + Writing Task 2
// Also the streak and your synonyms from the tests.
(function () {
  const App = window.App;
  const DAYS = {
    1: [{ skill: 'reading' }, { skill: 'speaking' }],
    2: [{ skill: 'listening', parts: [2, 4] }, { skill: 'writing', task: 1 }],
    3: [{ skill: 'reading' }, { skill: 'speaking' }],
    4: [{ skill: 'listening', parts: [1, 3] }, { skill: 'writing', task: 2 }]
  };
  App.DAYS = DAYS;
  const OLD = { A: 3, B: 2 };      // the old 2-day plan: after "Listening + Writing" comes Reading + Speaking, and the other way round
  const nextType = type => OLD[type] || (Number(type) % 4) + 1;
  App.dayLabel = type => (DAYS[type] || DAYS[1]).map(t => App.skillName[t.skill] + (t.parts ? ' ' + t.parts.join(' & ') : t.task ? ' Task ' + t.task : '')).join(' + ');

  const isComplete = day => day && !day.rest && day.tasks.every(t => day.done[t.skill]);
  const counts = day => day && (day.rest || isComplete(day));
  const lastDone = (testId, ok) => { const a = App.attemptsOf(testId, true).filter(ok || (() => true)); return a.length ? a[a.length - 1].finishedAt : 0; };

  // The next test for a skill: the first one you have never finished; when all are done, the one done longest ago.
  // Tests listed first in the library come first (the samples come last).
  function nextTest(skill, want) {
    want = want || {};
    if (skill === 'speaking') return { testId: 'speaking-exam', redo: false };
    if (skill === 'listening') return nextListening(want.parts || [1, 2, 3, 4]);
    let tests = App.allTests(skill).filter(t => !(want.avoid || []).includes(t.id));
    if (skill === 'writing' && want.task && tests.some(t => t.task === want.task)) tests = tests.filter(t => t.task === want.task);
    if (!tests.length) return null;
    const fresh = tests.find(t => !App.attemptsOf(t.id, true).length);
    if (fresh) return { testId: fresh.id, redo: false };
    const oldest = tests.slice().sort((a, b) => lastDone(a.id) - lastDone(b.id))[0];
    return { testId: oldest.id, redo: true };
  }
  // Listening comes in halves of one test: Parts 2 & 4 first, Parts 1 & 3 of the same test on the next listening day.
  function nextListening(parts) {
    const key = App.partsKey(parts), tests = App.allTests('listening').filter(t => t.parts);
    if (!tests.length) return null;
    const did = (t, k) => App.attemptsOf(t.id, true).some(a => !a.parts || App.partsKey(a.parts) === k ||
      (a.parts.length && App.parseParts(k).every(n => a.parts.includes(n))));
    const other = key === '1-3' ? '2-4' : key === '2-4' ? '1-3' : '';
    const half = other && tests.find(t => did(t, other) && !did(t, key));
    if (half) return { testId: half.id, parts, redo: false };
    const fresh = tests.find(t => !did(t, key) && !(other && did(t, other)));
    if (fresh) return { testId: fresh.id, parts, redo: false };
    const any = tests.find(t => !did(t, key));
    if (any) return { testId: any.id, parts, redo: false };
    const oldest = tests.slice().sort((a, b) => lastDone(a.id) - lastDone(b.id))[0];
    return { testId: oldest.id, parts, redo: true };
  }
  const makeTasks = type => DAYS[type].map(w => Object.assign({ skill: w.skill }, w.parts ? { parts: w.parts } : {}, w.task ? { task: w.task } : {},
    nextTest(w.skill, w) || { testId: null }));

  // Today's two tasks. A day you didn't finish is NOT carried over: tomorrow is still just two tasks,
  // and the day type only moves on after a finished day.
  App.plan = {
    isComplete, counts,
    today() {
      const key = App.today(), s = App.state;
      let day = s.days[key];
      // a day made by the old 2-day plan with nothing done yet → make it again with the new plan
      if (day && !DAYS[day.type] && !Object.keys(day.done).length && !day.rest) day = null;
      if (!day) {
        const past = Object.keys(s.days).filter(k => k < key).sort();
        const lastFinished = past.reverse().map(k => s.days[k]).find(isComplete);
        const type = lastFinished ? nextType(lastFinished.type) : 1;
        day = { type, tasks: makeTasks(type), done: {}, rest: false };
        s.days[key] = day;
        App.save(true);
      }
      // a task's test may have been removed (Constructor) → pick again
      day.tasks.forEach(t => {
        if (!day.done[t.skill] && (!t.testId || !App.getTest(t.testId))) Object.assign(t, nextTest(t.skill, t) || { testId: null });
      });
      return day;
    },
    // The link that opens a task.
    taskHref(t) { return '#/test/' + encodeURIComponent(t.testId) + (t.parts ? '/' + App.partsKey(t.parts) : ''); },
    // Called when you finish any test: it ticks today's task for that skill.
    taskDone(skill, attemptId) {
      const day = App.plan.today();
      if (day.tasks.some(t => t.skill === skill) && !day.done[skill]) {
        day.done[skill] = attemptId;
        if (isComplete(day)) day.finishedAt = Date.now();
        App.save();
        return true;
      }
      return false;
    },
    // A rest day keeps the streak; one per 7 days.
    canRest() {
      const key = App.today();
      for (let i = 1; i <= 6; i++) { const d = App.state.days[App.addDays(key, -i)]; if (d && d.rest) return false; }
      return true;
    },
    rest(on) {
      const day = App.plan.today();
      day.rest = !!on;
      App.save();
    },
    streak() {
      let key = App.today(), n = 0;
      if (!counts(App.state.days[key])) key = App.addDays(key, -1);   // today not done yet doesn't break it
      while (counts(App.state.days[key])) { n++; key = App.addDays(key, -1); }
      return n;
    },
    nextTest,
    tomorrowType() { const d = App.plan.today(); return isComplete(d) ? nextType(d.type) : d.type; }
  };

  // ---------- your synonyms (the pairs from each test's analysis), reviewed after 1, 2, 4, 7, 15, 30 days ----------
  const GAPS = [1, 2, 4, 7, 15, 30];
  App.REVIEW_GAPS = GAPS;   // the words you collect from articles come back on the same days (js/views/topic.js)
  const wordId = (q, p) => (App.norm(q) + '~' + App.norm(p)).slice(0, 120);
  App.words = {
    idOf: wordId,
    add(pairs, testId) {
      let added = 0;
      let changed = false;
      pairs.forEach(x => {
        const id = wordId(x.q, x.p), had = App.state.words[id];
        if (!x.q || !x.p) return;
        // a word you already have keeps its progress; it only gets the Uzbek it was missing
        if (had) { if ((!had.uq && x.uq) || (!had.up && x.up)) { had.uq = had.uq || x.uq || ''; had.up = had.up || x.up || ''; changed = true; } return; }
        App.state.words[id] = { id, q: x.q, p: x.p, uq: x.uq || '', up: x.up || '', testId: testId || '', added: Date.now(), box: 0, due: App.addDays(App.today(), 1), seen: 0, right: 0 };
        added++;
      });
      if (added || changed) App.save();
      return added;
    },
    // pairs taken out of the tables as wrong (js/removed-pairs.js) leave your synonyms too
    prune() {
      const gone = new Set((App.removedPairs || []).map(([t, q, p]) => t + '|' + wordId(q, p)));
      let n = 0;
      Object.values(App.state.words).forEach(w => {
        const id = wordId(w.q, w.p);
        if (gone.has((w.testId || '') + '|' + id) || (!w.testId && (App.removedPairs || []).some(([, q, p]) => wordId(q, p) === id))) { delete App.state.words[w.id]; n++; }
      });
      if (n) App.save();
      return n;
    },
    mark(id, right) {
      const w = App.state.words[id];
      if (!w) return;
      w.seen++;
      if (right) { w.right++; w.box = Math.min(GAPS.length - 1, w.box + 1); w.due = App.addDays(App.today(), GAPS[w.box]); }
      else { w.box = 0; w.due = App.addDays(App.today(), 1); }
    },
    // long pairs (whole clauses) from older tables stay saved but are left out: only short ones are learned
    due() { const t = App.today(); return Object.values(App.state.words).filter(w => w.due <= t && App.shortPair(w)).sort((a, b) => a.due.localeCompare(b.due)); },
    all() { return Object.values(App.state.words).filter(App.shortPair).sort((a, b) => b.added - a.added); },
    learned() { return Object.values(App.state.words).filter(w => w.box >= 3 && App.shortPair(w)).length; }
  };

  // Words that look like answers but aren't, for quizzes with few words.
  const SPARE = App.spareWords = ['significant', 'decline', 'approximately', 'enhance', 'obtain', 'reluctant', 'abundant', 'consequence', 'feasible',
    'vital', 'diminish', 'emerge', 'substantial', 'typical', 'previous', 'rapid', 'adequate', 'contemporary', 'evident', 'restrict'];

  // Builds quiz questions from synonym pairs: half "which passage word means X?", half the other way round.
  App.makeQuiz = (pairs, max) => {
    pairs = App.shuffle(pairs).slice(0, max || 8);
    const allP = Array.from(new Set(pairs.map(x => x.p).concat(App.words.all().map(w => w.p))));
    const allQ = Array.from(new Set(pairs.map(x => x.q).concat(App.words.all().map(w => w.q))));
    return pairs.map((x, i) => {
      const forward = i % 2 === 0;
      const right = forward ? x.p : x.q;
      // (another synonym you have for the same word would be a right answer too, so it is never among the wrong ones)
      const asked = App.norm(forward ? x.q : x.p), also = new Set(pairs.concat(App.words.all()).filter(w => App.norm(forward ? w.q : w.p) === asked).map(w => App.norm(forward ? w.p : w.q)));
      const pool = (forward ? allP : allQ).filter(w => !also.has(App.norm(w)) && App.norm(w) !== App.norm(right) && App.norm(w) !== asked);
      let wrong = App.shuffle(pool).slice(0, 3);
      if (wrong.length < 3) wrong = wrong.concat(App.shuffle(SPARE.filter(w => !wrong.includes(w) && w !== right)).slice(0, 3 - wrong.length));
      return {
        pair: x, right,
        ask: forward ? 'Which word or phrase means the same as <b>“' + App.esc(x.q) + '”</b>?' : '<b>“' + App.esc(x.p) + '”</b> is a paraphrase of…',
        options: App.shuffle([right].concat(wrong))
      };
    });
  };
})();
