// The library: every test by skill, with your last result. Extra practice is optional — the daily plan is enough.
(function () {
  const App = window.App, esc = App.esc;
  App.views.library = function (el) {
    const skills = ['reading', 'listening', 'writing', 'speaking'];
    el.innerHTML = '<div class="page wide library"><header class="page-head"><div><h1>Tests</h1><p class="muted">The daily plan picks from here in order. Doing extra is fine, but two tasks a day is the plan.</p></div>' +
      '<div class="row"><a class="btn ghost" href="#/constructor/new">+ New test</a><label class="btn ghost">Import file<input type="file" id="imp" accept=".json,application/json" hidden></label></div></header>' +
      skills.map(sk => {
        const tests = App.allTests(sk);
        return '<section class="libsec"><h2>' + App.skillIcon(sk) + App.skillName[sk] + ' <small class="muted">' + tests.length + '</small></h2>' +
          (tests.length ? '<ul class="tests">' + tests.map(t => {
            const done = App.attemptsOf(t.id, true), last = done[done.length - 1], mine = !App.builtIn[t.id];
            return '<li class="card trow"><div><p class="eyebrow">' + App.testSubtitle(t) + (mine ? ' · <span class="tag">mine</span>' : '') + (t.source ? ' · ' + esc(t.source) : '') + '</p><b>' + esc(t.title) + '</b>' +
              (last ? '<p class="small muted">Last: ' + esc(App.resultLine(last)) + ' · ' + new Date(last.finishedAt).toLocaleDateString('en-GB') + (done.length > 1 ? ' · ' + done.length + ' tries' : '') + '</p>' : '') + '</div>' +
              '<div class="row">' + (mine ? '<a class="link small" href="#/constructor/' + encodeURIComponent(t.id) + '">Edit</a>' : '') + (last ? '<a class="btn ghost small" href="#/attempt/' + last.id + '">Analysis</a>' : '') + '<a class="btn small" href="#/test/' + encodeURIComponent(t.id) + '">' + (last ? 'Again' : 'Start') + '</a></div></li>';
          }).join('') + '</ul>' : '<p class="muted small">None yet.</p>') + '</section>';
      }).join('') + '</div>';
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
          if (App.builtIn[t.id]) t.id = t.id + '-' + App.uid().slice(-4);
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
