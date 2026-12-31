// Copying: one IELTS speaking mock test a day, from the YouTube channel IELTS Advantage (js/mocks.js). You only watch it, so
// there are no notes and no words here. Like the other tasks on the right side of Today's box it never counts for the day.
// Kept in state.extra: days[date].copy (the video of the day) and mocks[video] = { at, gone? } (when you watched it).
(function () {
  const App = window.App, esc = App.esc;
  const seen = () => { const x = App.state.extra || (App.state.extra = {}); return x.mocks || (x.mocks = {}); };
  const byId = id => App.mocks.find(x => x.id === id);
  const watchedAt = id => { const s = seen()[id]; return s && !s.gone ? s.at : 0; };
  const dayOf = t => App.dateKey(new Date(t));
  const choose = not => App.extra.choose(App.mocks, 'copy', App.today(), Object.keys(seen()).filter(watchedAt).map(id => [id, dayOf(watchedAt(id))]), not);
  const keep = id => { const all = App.extra.days(), d = App.today(); (all[d] || (all[d] = {})).copy = id; App.save(true); return id; };

  App.copying = {
    todayId() { const x = App.extra.days()[App.today()]; return x && byId(x.copy) ? x.copy : keep(choose()); },
    another: () => keep(choose(App.copying.todayId())),
    // the test you watched today, or null
    doneToday: () => Object.keys(seen()).find(id => byId(id) && watchedAt(id) && dayOf(watchedAt(id)) === App.today()) || null,
    watched(id, on) { seen()[id] = on ? { at: Date.now() } : { at: Date.now(), gone: true }; App.save(); },
    task() { const done = App.copying.doneToday(); return { name: 'Copying', what: 'watch an IELTS speaking test', done: !!done, href: '#/copying/' + (done || App.copying.todayId()) }; }
  };

  App.views.copying = (el, params) => {
    const id = params[0] || App.copying.todayId(), x = byId(id);
    if (!x) return App.notice(el, 'Video not found', 'It is not in the list of speaking tests.', '<a class="btn" href="#/copying">Today’s speaking test</a>');
    el.innerHTML = '<div class="page wide copying"><p><a class="link" href="#/today">Back to Today</a></p>' +
      '<header class="page-head"><h1>Copying</h1><p>' + esc(x.title) + '</p></header>' +
      '<div class="pod-player" id="podPlayer"></div>' +
      '<div class="row wrap pod-under"><div class="row wrap" id="copyActs"></div><a class="link small" href="https://www.youtube.com/watch?v=' + id + '" target="_blank" rel="noopener">Doesn’t play? Open it on YouTube</a></div>' +
      '<p class="small muted">The video plays from YouTube. It is from the channel IELTS Advantage.</p></div>';
    App.podcasts.play(App.$('#podPlayer', el), id, x.title);
    // (only the buttons are drawn again, so the video goes on)
    const box = App.$('#copyActs', el);
    const draw = () => {
      const at = watchedAt(id), today = App.copying.todayId() === id && !App.copying.doneToday();
      box.innerHTML = at ? '<p class="done-line">' + App.tick + ' You watched this on ' + esc(App.niceDate(dayOf(at), { day: 'numeric', month: 'short' })) + '</p><button class="link small muted" id="copyUndo">Mark as not watched</button>'
        : '<button class="btn" id="copyDone">I’ve watched it</button>' + (today ? '<button class="link" id="copyOther">Another one</button>' : '');
      const on = (k, fn) => { const b = App.$('#' + k, box); if (b) b.onclick = fn; };
      on('copyDone', () => { App.copying.watched(id, true); draw(); App.toast('Well done! Copying is ticked'); });
      on('copyUndo', () => { App.copying.watched(id, false); draw(); });
      on('copyOther', () => App.go('#/copying/' + App.copying.another()));
    };
    draw();
  };
})();
