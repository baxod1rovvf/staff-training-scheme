// Two of the tasks on the right side of Today's box. They never count for the day or the streak.
//  - Improve: a weak essay one day, a weak report the next, written again with words from your word bank. It is
//    an ordinary Writing test (js/views/writing.js) with the id rw-<text>.
//  - Explore: #/essay/<id> shows a band 9 essay, you tap its advanced words yourself, and they go to your word bank.
//    Then you speak about its question with these words on the screen: a Speaking test (js/views/speaking.js), b9-<essay>.
// The texts are in the essay file (js/essays.js). state.extra.days[date] = { rw, nine }: the texts of that day.
(function () {
  const App = window.App, esc = App.esc, GOAL = 8, DOUBLE = 450;
  const TEST = { rw: 'rw-', nine: 'b9-' }, wordsId = id => 'b9:' + id;
  const days = () => { const x = App.state.extra || (App.state.extra = {}); return x.days || (x.days = {}); };
  const tries = kind => Object.values(App.state.attempts).filter(a => a.extra === kind && a.testId);
  const dayOf = t => App.dateKey(new Date(t));

  // ---------- the texts of the day ----------
  // An essay one day, a report the next (by the last day that had one)
  function taskFor(day) {
    const all = days(), now = all[day] && App.essays.byId(all[day].rw);
    if (now) return now.task;
    const before = Object.keys(all).filter(k => k < day && all[k].rw).sort().pop(), x = before && App.essays.byId(all[before].rw);
    return x && x.task === 2 ? 1 : 2;
  }
  // One you haven't had yet; when all had their turn, the one from longest ago. The day chooses, so two devices that
  // haven't synced yet choose the same. used: [[id, day]…], the ones you had; not: the one you don't want ("Another one":
  // any other, at random)
  function choose(list, kind, day, used, not) {
    if (list.length > 1) list = list.filter(x => x.id !== not);
    if (!list.length) return null;
    const last = {}, all = days(), put = (id, k) => { if (!last[id] || k > last[id]) last[id] = k; };
    Object.keys(all).forEach(k => { if (k !== day && all[k][kind]) put(all[k][kind], k); });
    used.forEach(x => put(x[0], x[1]));
    const fresh = list.filter(x => !last[x.id]);
    if (!fresh.length) return list.slice().sort((a, b) => last[a.id].localeCompare(last[b.id]))[0].id;
    let n = 7;
    for (const c of day + kind) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    return fresh[not ? Math.floor(Math.random() * fresh.length) : n % fresh.length].id;
  }
  function pick(kind, day, not) {
    let list = kind === 'nine' ? App.essays.nine() : App.essays.weak(taskFor(day));
    if (!list.length && kind === 'rw') list = App.essays.weak();
    return choose(list, kind, day, tries(kind).map(a => [a.testId.slice(TEST[kind].length), dayOf(a.finishedAt || a.startedAt)]), not);
  }

  App.extra = {
    GOAL, days, choose,
    today() {
      const d = App.today(), all = days(), x = all[d] || {}, out = {};
      let made = false;
      Object.keys(TEST).forEach(kind => {
        const ok = x[kind] && (kind === 'nine' ? App.essays.nine() : App.essays.weak()).some(y => y.id === x[kind]);
        out[kind] = ok ? x[kind] : pick(kind, d);
        if (!ok && out[kind]) { x[kind] = out[kind]; made = true; }
      });
      if (made) { all[d] = x; App.save(true); }
      return out;
    },
    another(kind) {
      const d = App.today(), now = App.extra.today()[kind], id = pick(kind, d, now);
      if (id) { days()[d][kind] = id; App.save(); }
      return id;
    },
    // today's finished try, or null
    doneToday: kind => tries(kind).filter(a => a.finishedAt && dayOf(a.finishedAt) === App.today()).sort((a, b) => b.finishedAt - a.finishedAt)[0] || null
  };

  // ---------- your word bank while you rewrite ----------
  // Every word once, without the ones the weak text already uses: [{ w, uz, key }]. First the ones you used least often in
  // your rewrites, and among these the newest
  App.bankPick = text => {
    const used = {}, there = new Set(App.topic.used(App.myWords.review(), text).map(x => x.key));
    tries('rw').forEach(a => (a.bank || []).forEach(x => { const k = App.norm(x.w); used[k] = (used[k] || 0) + 1; }));
    return App.myWords.review().filter(x => !there.has(x.key)).map(x => ({ w: x.w, uz: x.uz || '', key: x.key, added: x.added || x.at || 0 }))
      .sort((a, b) => (used[App.norm(a.w)] || 0) - (used[App.norm(b.w)] || 0) || b.added - a.added);
  };
  const goalText = (n, goal) => n >= goal ? App.tick + ' ' + n + ' used, goal reached' : n + ' of ' + goal + ' used';
  App.extra.bankHTML = (list, text) => {
    if (!list.length) return '<p class="kit-note small">Your word bank is empty. Add words while you read an <a href="#/articles">article</a> or a band 9 essay, and they will be here. You can still write the text again in your own words.</p>';
    const used = new Set(App.topic.used(list, text).map(x => x.w));
    return '<div class="kit-words bank"><p class="row between"><b>Your word bank</b> <span class="bank-n small" aria-live="polite">' + goalText(used.size, Math.min(GOAL, list.length)) + '</span></p><ul tabindex="0" aria-label="Your word bank">' + list.map(x =>
      '<li data-w="' + esc(x.w) + '"' + (used.has(x.w) ? ' class="used"' : '') + '><b>' + esc(x.w) + '</b>' + (x.uz ? ' <span lang="uz">' + esc(x.uz) + '</span>' : '') + '</li>').join('') + '</ul></div>';
  };
  // ticks the words that are in the text now; one that was just used comes into sight
  App.extra.bankMark = (root, list, text) => {
    const box = App.$('.bank', root), used = new Set(App.topic.used(list, text).map(x => x.w));
    if (!box) return;
    const ul = App.$('ul', box);
    let now = null;
    for (const li of ul.children) {
      const on = used.has(li.dataset.w);
      if (on !== li.classList.contains('used')) { li.classList.toggle('used', on); if (on) now = li; }
    }
    if (now && (now.offsetTop < ul.scrollTop || now.offsetTop + now.offsetHeight > ul.scrollTop + ul.clientHeight)) ul.scrollTop = now.offsetTop - ul.clientHeight / 3;
    const say = goalText(used.size, Math.min(GOAL, list.length)), n = App.$('.bank-n', box);
    if (n.innerHTML !== say) n.innerHTML = say;
  };
  App.extra.bankUsedHTML = a => {
    const list = a.bank || [], goal = a.bankGoal == null ? GOAL : a.bankGoal;
    if (!list.length && !goal) return '';
    return '<section class="card kit-used bank-used"><h2>Words from your word bank</h2><p>You used <b>' + list.length + '</b>. The goal was ' + goal + '.' + (list.length >= goal ? ' Well done!' : ' Try to use more of them next time.') + '</p>' +
      (list.length ? '<ul class="kit-words-list">' + list.map(x => '<li class="used">' + App.tick + ' ' + esc(x.w) + ' <span lang="uz" class="muted">' + esc(x.uz) + '</span></li>').join('') + '</ul>' : '') + '</section>';
  };

  // ---------- Today: Improve and Explore ----------
  // { name, what (for screen readers), href, done, need: what is missing }
  App.extra.task = kind => {
    const nine = kind === 'nine', name = nine ? 'Explore' : 'Improve', done = App.extra.doneToday(kind);
    if (done) return { name, what: 'see the analysis', done: true, href: '#/attempt/' + done.id };
    if (!App.essays.loaded) return { name, busy: true };
    const id = App.essays.has() ? App.extra.today()[kind] : null, x = id && App.essays.byId(id);
    if (!x) return { name, href: '#/settings', need: App.sync.on() && App.essays.state.error ? 'The essays could not come from your other device. See Settings' : 'Add the essay file in Settings' };
    return nine ? { name, what: 'learn from a band 9 essay', href: '#/essay/' + id } : { name, what: 'rewrite a weak ' + (x.task === 1 ? 'report' : 'essay'), href: '#/test/' + TEST.rw + id };
  };
  // "Another one" is on the text's own page: only for today's text, and not after you did the task
  App.extra.canSwap = (kind, id) => App.extra.today()[kind] === id && !App.extra.doneToday(kind) && (kind === 'nine' ? App.essays.nine() : App.essays.weak()).length > 1;

  // ---------- #/essay/<id>: the band 9 essay ----------
  App.views.essay = function (el, params) {
    const id = params[0], hash = location.hash;
    if (!App.essays.loaded) {
      el.innerHTML = '<div class="page narrow"><div class="loading card"><span class="spinner"></span></div></div>';
      App.essays.ready().then(() => { if (location.hash === hash) App.render(); });
      return;
    }
    const x = App.essays.nine().find(y => y.id === id), wid = wordsId(id);
    if (!x) return App.notice(el, 'This essay is not on this device', 'It is in the essay file. Add the file in Settings, or turn on the sync there and open the site on the device that has it.', '<a class="btn" href="#/settings">Open Settings</a>');
    const other = App.extra.canSwap('nine', id) ? '<button class="link" id="nineOther">Another one</button>' : '';
    const from = App.safeSrc(x.url) ? '<a class="link small" href="' + esc(x.url) + '" target="_blank" rel="noopener">IELTS-Blog</a>' : 'IELTS-Blog';
    el.innerHTML = '<div class="page wide nine"><p class="row between"><a class="link" href="#/today">Back to Today</a>' + other + '</p>' +
      '<header class="page-head"><h1>' + esc(x.title) + '</h1><p class="facts"><span>Band 9 essay by ' + esc(x.by) + '</span></p></header>' +
      '<div class="pod-cols"><div class="nine-main"><div class="cuecard"><p class="cue-topic">' + esc(x.question).replace(/\n+/g, '<br>') + '</p></div>' +
      '<article class="essay nine-text">' + x.text.split(/\n\s*\n/).map(p => '<p>' + esc(p.trim()) + '</p>').join('') + '</article>' +
      '<p class="small muted">Written by ' + esc(x.by) + ', a former IELTS examiner. From ' + from + (x.date ? ', ' + esc(App.niceDate(x.date, { day: 'numeric', month: 'long', year: 'numeric' })) : '') + '. For your own study.</p></div>' +
      '<aside class="nine-side"><section class="card"><h2>Words I picked</h2><div id="nineWords"></div></section></aside></div></div>';

    const swap = App.$('#nineOther', el);
    if (swap) swap.onclick = () => App.go('#/essay/' + App.extra.another('nine'));

    const text = App.$('.nine-text', el), units = () => App.$$('p', text), st = {};
    const plain = t => t.toLowerCase().replace(/[‘’]/g, "'"), tokens = t => (String(t).match(App.hl.WORD) || []).map(plain);
    const list = () => App.myWords.list(wid);
    // where each of your words stands: { paragraph: { place of the word: the word in your bank } }
    function places() {
      const mine = list().map(w => ({ w: w.w, t: tokens(w.w) })).filter(w => w.t.length), out = {};
      units().forEach((u, n) => {
        const ws = App.hl.words(u).map(w => plain(w.text));
        mine.forEach(m => { for (let i = 0; i + m.t.length <= ws.length; i++) if (m.t.every((t, k) => ws[i + k] === t)) m.t.forEach((t, k) => { const o = out[n] || (out[n] = {}); (o[i + k] || (o[i + k] = [])).push(m.w); }); });
      });
      return out;
    }
    const marks = () => { const p = places(), out = {}; Object.keys(p).forEach(n => { out[n] = Object.keys(p[n]).map(Number).sort((a, b) => a - b); }); return out; };
    let hl = null;
    const paint = () => {
      const now = marks();
      units().forEach((u, n) => {
        const old = (st[n] || []).slice().sort((a, b) => a - b).join(), want = (now[n] || []).join();
        if (now[n]) st[n] = now[n]; else delete st[n];
        if (hl && old !== want) hl.paint(u);
      });
    };
    const draw = () => {
      const mine = list(), n = mine.length, box = App.$('#nineWords', el);
      if (!box) return;
      box.innerHTML = (n ? '<ul class="mywords">' + mine.map((w, i) => '<li><b>' + esc(w.w) + '</b>' + (w.uz ? '<span lang="uz">' + esc(w.uz) + '</span>' : '') + '<button class="link small" data-unmine="' + i + '" aria-label="Remove “' + esc(w.w) + '” from your word bank">×</button></li>').join('') + '</ul>' : '') +
        '<p class="small muted">' + (n ? (n === 1 ? 'It is' : 'They are') + ' in your word bank now. Tap a yellow word to take it out again.' : 'Which words make this a band 9 essay? Tap them in the text. For a phrase, select it and press <b>+ Add to my word bank</b>. Double-tap a word to see it in Uzbek.') + '</p>' +
        (n ? '<a class="btn" href="#/test/b9-' + esc(id) + '">Speak with ' + (n === 1 ? 'this word' : 'these ' + n + ' words') + '</a><p class="small muted">You get the question of the essay, 1 minute to prepare and up to 2 minutes to speak.</p>' : '');
      App.$$('[data-unmine]', box).forEach(b => b.onclick = () => { App.myWords.remove(wid, mine[Number(b.dataset.unmine)].w); changed(); });
    };
    const changed = () => { paint(); draw(); };
    // the Uzbek of new words: asked for together, a moment after the last one
    let asking = 0;
    const meanings = () => { clearTimeout(asking); asking = 0; const need = list().filter(w => !w.uz); if (need.length) App.myWords.addMeanings(need).then(ok => { if (ok) draw(); }); };
    const soon = () => { clearTimeout(asking); asking = setTimeout(meanings, 2000); };
    const add = (w, v, ctx) => { App.myWords.add(wid, w, v || App.uz.get(w), ctx); changed(); soon(); };
    // the sentence a word stands in
    const sentence = (whole, a, b) => {
      const start = Math.max(whole.lastIndexOf('. ', a), whole.lastIndexOf('? ', a), whole.lastIndexOf('! ', a)), end = whole.slice(b).search(/[.?!](\s|$)/);
      return whole.slice(start < 0 ? 0 : start + 2, end < 0 ? whole.length : b + end + 1).trim();
    };
    // A tapped word is yellow at once, and goes to the word bank a moment later: the second tap of a double-tap (which
    // is for the Uzbek box) takes it back before anything has happened
    const waiting = new Map();
    const commit = (n, i, on) => {
      const u = units()[n], w = u && App.hl.words(u)[i];
      if (!w) return;
      if (on) add(w.text, null, sentence(u.textContent, w.at, w.at + w.text.length));
      else { const p = places(); ((p[n] || {})[i] || []).forEach(k => App.myWords.remove(wid, k)); changed(); }
    };
    const tapped = (n, i, on) => {
      const k = n + ':' + i, old = waiting.get(k);
      if (old) { clearTimeout(old.timer); waiting.delete(k); return; }
      const go = () => { waiting.delete(k); commit(n, i, on); };
      waiting.set(k, { go, timer: setTimeout(go, DOUBLE + 30) });
    };
    Object.assign(st, marks());
    hl = App.hl.attach(text, { units: 'p', get: () => st, save: tapped });
    draw();
    if (list().some(w => !w.uz)) soon();

    const collector = { has: t => App.myWords.has(wid, t), add, remove: t => { App.myWords.remove(wid, t); changed(); } };
    App.uz.collector = collector;
    const flush = () => { Array.from(waiting.values()).forEach(w => { clearTimeout(w.timer); w.go(); }); };
    window.addEventListener('pagehide', flush);
    App.onLeave(() => {
      flush();
      if (asking) meanings();
      window.removeEventListener('pagehide', flush);
      if (App.uz.collector === collector) App.uz.collector = null;
    });
  };
})();
