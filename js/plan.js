// The daily plan (Day A = Listening + Writing, Day B = Speaking + Reading), the streak and the word bank.
(function () {
  const App = window.App;
  const DAY_SKILLS = { A: ['listening', 'writing'], B: ['speaking', 'reading'] };
  App.DAY_SKILLS = DAY_SKILLS;

  const isComplete = day => day && !day.rest && day.tasks.every(t => day.done[t.skill]);
  const counts = day => day && (day.rest || isComplete(day));

  // The next test for a skill: the first one you have never finished; when all are done, the one done longest ago.
  function nextTest(skill, avoid) {
    const tests = App.allTests(skill).filter(t => !(avoid || []).includes(t.id));
    if (!tests.length) return null;
    let pool = tests;
    if (skill === 'writing') {   // take turns: Task 1, then Task 2
      const last = App.attemptsBySkill('writing').slice(-1)[0];
      const lastTask = last && (App.getTest(last.testId) || {}).task;
      const other = tests.filter(t => t.task !== lastTask && !App.attemptsOf(t.id, true).length);
      if (lastTask && other.length) pool = other;
    }
    const fresh = pool.find(t => !App.attemptsOf(t.id, true).length) || tests.find(t => !App.attemptsOf(t.id, true).length);
    if (fresh) return { testId: fresh.id, redo: false };
    const oldest = tests.slice().sort((a, b) => lastDone(a.id) - lastDone(b.id))[0];
    return { testId: oldest.id, redo: true };
  }
  function lastDone(testId) { const a = App.attemptsOf(testId, true); return a.length ? a[a.length - 1].finishedAt : 0; }

  // Today's two tasks. A day you didn't finish is NOT carried over: tomorrow is still just two tasks,
  // and the day type only switches after a finished day.
  App.plan = {
    isComplete, counts,
    today() {
      const key = App.today(), s = App.state;
      let day = s.days[key];
      if (!day) {
        const past = Object.keys(s.days).filter(k => k < key).sort();
        const lastFinished = past.reverse().map(k => s.days[k]).find(isComplete);
        const type = lastFinished ? (lastFinished.type === 'A' ? 'B' : 'A') : 'A';
        day = { type, tasks: DAY_SKILLS[type].map(skill => Object.assign({ skill }, nextTest(skill) || { testId: null })), done: {}, rest: false };
        s.days[key] = day;
        App.save(true);
      }
      // a task's test may have been removed (Constructor) → pick again
      day.tasks.forEach(t => { if (!day.done[t.skill] && (!t.testId || !App.getTest(t.testId))) Object.assign(t, nextTest(t.skill) || { testId: null }); });
      return day;
    },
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
    tomorrowType() { const d = App.plan.today(); return isComplete(d) ? (d.type === 'A' ? 'B' : 'A') : d.type; }
  };

  // ---------- word bank (synonyms you learn), reviewed after 1, 2, 4, 7, 15, 30 days ----------
  const GAPS = [1, 2, 4, 7, 15, 30];
  const wordId = (q, p) => (App.norm(q) + '~' + App.norm(p)).slice(0, 120);
  App.words = {
    idOf: wordId,
    add(pairs, testId) {
      let added = 0;
      pairs.forEach(x => {
        const id = wordId(x.q, x.p);
        if (!x.q || !x.p || App.state.words[id]) return;
        App.state.words[id] = { id, q: x.q, p: x.p, testId: testId || '', added: Date.now(), box: 0, due: App.addDays(App.today(), 1), seen: 0, right: 0 };
        added++;
      });
      if (added) App.save();
      return added;
    },
    mark(id, right) {
      const w = App.state.words[id];
      if (!w) return;
      w.seen++;
      if (right) { w.right++; w.box = Math.min(GAPS.length - 1, w.box + 1); w.due = App.addDays(App.today(), GAPS[w.box]); }
      else { w.box = 0; w.due = App.addDays(App.today(), 1); }
    },
    due() { const t = App.today(); return Object.values(App.state.words).filter(w => w.due <= t).sort((a, b) => a.due.localeCompare(b.due)); },
    all() { return Object.values(App.state.words).sort((a, b) => b.added - a.added); },
    learned() { return Object.values(App.state.words).filter(w => w.box >= 3).length; }
  };

  // Words that look like answers but aren't, for quizzes with few words.
  const SPARE = ['significant', 'decline', 'approximately', 'enhance', 'obtain', 'reluctant', 'abundant', 'consequence', 'feasible',
    'vital', 'diminish', 'emerge', 'substantial', 'typical', 'previous', 'rapid', 'adequate', 'contemporary', 'evident', 'restrict'];

  // Builds quiz questions from synonym pairs: half "which passage word means X?", half the other way round.
  App.makeQuiz = (pairs, max) => {
    pairs = App.shuffle(pairs).slice(0, max || 8);
    const allP = Array.from(new Set(pairs.map(x => x.p).concat(App.words.all().map(w => w.p))));
    const allQ = Array.from(new Set(pairs.map(x => x.q).concat(App.words.all().map(w => w.q))));
    return pairs.map((x, i) => {
      const forward = i % 2 === 0;
      const right = forward ? x.p : x.q;
      const pool = (forward ? allP : allQ).filter(w => App.norm(w) !== App.norm(right) && App.norm(w) !== App.norm(forward ? x.q : x.p));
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
