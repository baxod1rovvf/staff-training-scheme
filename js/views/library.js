// The library: every test by skill, with your last result. Extra practice is optional — the daily plan is enough.
(function () {
  const App = window.App, esc = App.esc;
  App.views.library = function (el, params) {
    const skills = ['reading', 'listening', 'writing', 'speaking'];
    const cur = skills.includes(params[0]) ? params[0] : 'reading';
    const tests = App.allTests(cur);
    // sections: the source a test came from (your own tests last)
    const groups = [];
    tests.forEach(t => {
      const mine = !App.builtIn[t.id] && !App.catalog[t.id];
      const name = mine ? 'My tests' : t.group || (cur === 'writing' ? 'Task ' + t.task : t.source) || 'Other';
      let g = groups.find(x => x.name === name);
      if (!g) groups.push(g = { name, tests: [] });
      g.tests.push(t);
    });
    const doneTimes = t => App.attemptsOf(t.id, true);
    // a listening test counts as done once all four parts were done (in halves or in one go)
    const isDone = t => {
      const done = doneTimes(t);
      if (!(t.skill === 'listening' && t.parts)) return done.length > 0;
      const got = new Set();
      done.forEach(a => (a.parts && a.parts.length ? a.parts : [1, 2, 3, 4]).forEach(n => got.add(n)));
      return [1, 2, 3, 4].every(n => got.has(n));
    };
    // the first test you have not done: its button is the one to press next
    const firstOpen = Math.max(0, groups.findIndex(g => g.tests.some(t => !isDone(t)))), next = groups.length ? groups[firstOpen].tests.find(t => !isDone(t)) : null;
    const row = t => {
      const done = doneTimes(t), last = done[done.length - 1], mine = !App.builtIn[t.id] && !App.catalog[t.id];
      const meta = [App.testFacts(t)];
      if (t.n) meta.push(t.n + ' questions');
      if (mine) meta.push('<span class="tag">mine</span>');
      let actions, lead = t === next;
      if (t.skill === 'listening' && t.parts) {
        const half = k => done.filter(a => App.partsKey(a.parts) === k).slice(-1)[0];
        actions = [['1-3', 'Parts 1 & 3'], ['2-4', 'Parts 2 & 4'], ['', 'Full test']].map(([k, label]) => {
          const h = half(k);
          return h ? '<a class="btn ghost small" href="#/attempt/' + h.id + '" title="See the analysis">' + App.tick + ' ' + label + '</a>'
            : '<a class="btn small' + (lead && !(lead = false) ? '' : ' ghost') + '" href="#/test/' + encodeURIComponent(t.id) + (k ? '/' + k : '') + '">' + label + '</a>';
        }).join('');
      } else {
        actions = (mine ? '<a class="link small" href="#/constructor/' + encodeURIComponent(t.id) + '">Edit</a>' : '') +
          (last ? '<a class="btn ghost small" href="#/attempt/' + last.id + '">Analysis</a>' : '') +
          '<a class="btn small' + (lead ? '' : ' ghost') + '" href="#/test/' + encodeURIComponent(t.id) + '">' + (last ? 'Again' : 'Start') + '</a>';
      }
      return '<li class="trow' + (isDone(t) ? ' was-done' : '') + '"><div><h3>' + esc(t.title) + '</h3><p class="facts small">' + meta.map(x => '<span>' + x + '</span>').join(' ') + '</p>' +
        (last ? '<p class="small muted">Last: ' + esc(App.resultLine(last)) + ', ' + new Date(last.finishedAt).toLocaleDateString('en-GB') + (done.length > 1 ? ', ' + done.length + ' tries' : '') + '</p>' : '') + '</div>' +
        '<div class="row wrap">' + actions + '</div></li>';
    };
    el.innerHTML = '<div class="page wide library"><header class="page-head"><div><h1>Tests</h1><p>The daily plan picks from here in order. Doing extra is fine, but two tasks a day is the plan.</p></div>' +
      '<div class="row"><a class="btn ghost" href="#/constructor/new">+ New test</a><label class="btn ghost">Import file<input type="file" id="imp" accept=".json,application/json" hidden></label></div></header>' +
      '<nav class="subtabs">' + skills.map(sk => '<a href="#/library/' + sk + '" class="' + (sk === cur ? 'on' : '') + '">' + App.skillName[sk] + ' <small>' + App.allTests(sk).length + '</small></a>').join('') + '</nav>' +
      (groups.length ? groups.map((g, i) => {
        const nDone = g.tests.filter(isDone).length;
        return '<details class="libsec"' + (i === firstOpen ? ' open' : '') + '><summary><h2>' + esc(g.name) + ' <small class="muted">' + nDone + ' / ' + g.tests.length + ' done</small></h2></summary>' +
          '<ul class="tests">' + g.tests.map(row).join('') + '</ul></details>';
      }).join('') : '<p class="muted">None yet.</p>') + '</div>';
    App.$('#imp', el).onchange = e => App.importTestFile(e.target.files[0], () => App.render());
  };

  // A test file exported from the Constructor (one test, or a list of tests).
  App.importTestFile = (file, done) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        let data = JSON.parse(r.result);
        if (!Array.isArray(data)) data = [data];
        let n = 0;
        data.forEach(t => {
          if (!t || !t.id || !['reading', 'listening', 'writing', 'speaking'].includes(t.skill)) return;
          if (App.builtIn[t.id] || App.catalog[t.id]) t.id = t.id + '-' + App.uid().slice(-4);
          t.created = t.created || Date.now();
          App.state.customTests[t.id] = t; n++;
        });
        App.save();
        App.toast(n ? n + ' test' + (n === 1 ? '' : 's') + ' added' : 'No tests found in that file');
        done && done();
      } catch (e) { App.toast('That file is not a test file'); }
    };
    r.readAsText(file);
  };
})();
