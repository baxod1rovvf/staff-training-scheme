// The daily podcast: a TED talk one day and an interview the next, watched inside the site in YouTube's own player. The
// Podcast card on Today, the list (next to Articles) and a video's page: the video, the words you heard (they go to your
// word bank) and your notes. The videos that come with the site are in js/ted-talks.js and js/interviews.js; you can add
// any other YouTube video by its link.
// Kept in reading.talks: days (the talk of each day), seen (watched, when), notes, own (the videos you added).
(function () {
  const App = window.App, esc = App.esc;
  const TED = 'https://www.ted.com/talks';
  const talks = () => {
    const r = App.state.reading || (App.state.reading = {}), t = r.talks || (r.talks = {});
    ['days', 'seen', 'notes', 'own'].forEach(k => { t[k] = t[k] || {}; });
    return t;
  };
  const ticks = () => { const r = App.state.reading || (App.state.reading = {}); return r.podcasts || (r.podcasts = {}); };
  const wordsId = id => 'yt:' + id;   // your words from a talk are kept in the word bank under this id
  const own = () => { const o = talks().own; return Object.keys(o).filter(id => !o[id].gone).sort((a, b) => o[b].at - o[a].at).map(id => ({ id, title: o[id].title || 'My YouTube video', by: o[id].by || '', own: true })); };
  // the videos of the site, a talk and an interview in turn: { id, title, by, min?, topic, kind: 'ted' or 'interview' }
  let site = null;
  const siteList = () => {
    if (site) return site;
    const ted = (App.tedTalks || []).map(x => Object.assign({ kind: 'ted' }, x)), iv = (App.interviews || []).map(x => Object.assign({ kind: 'interview' }, x));
    site = [];
    for (let i = 0; i < Math.max(ted.length, iv.length); i++) site.push(...[ted[i], iv[i]].filter(Boolean));
    return site;
  };
  const all = () => { const mine = own(), has = new Set(mine.map(x => x.id)); return mine.concat(siteList().filter(x => !has.has(x.id))); };
  const byId = id => all().find(x => x.id === id);
  const pic = x => '<img loading="lazy" src="https://i.ytimg.com/vi/' + x.id + '/mqdefault.jpg" alt="" width="320" height="180">';
  const about = x => [x.kind === 'interview' ? 'Interview, ' + x.by : x.by, x.min ? x.min + ' min' : ''].filter(Boolean).map(esc).join(', ');
  // a picture that can't be loaded (no internet) leaves the plain box, not a broken picture
  const wirePics = el => App.$$('.pod-pic img', el).forEach(i => { i.onerror = () => { i.style.visibility = 'hidden'; }; });

  // the video's id in any kind of YouTube link
  function idIn(link) {
    let u;
    try { u = new URL(/^https?:/i.test(link) ? link : 'https://' + link); } catch (e) { return ''; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, ''), path = u.pathname.split('/').filter(Boolean);
    const id = host === 'youtu.be' ? path[0]
      : host === 'youtube.com' || host === 'youtube-nocookie.com' ? (path[0] === 'watch' ? u.searchParams.get('v') : /^(embed|shorts|live|v)$/.test(path[0] || '') ? path[1] : '') : '';
    return /^[\w-]{11}$/.test(id || '') ? id : '';
  }

  // Talks and interviews take turns: today it is not the kind of the last day that had one of them
  const other = kind => kind === 'ted' ? 'interview' : 'ted';
  function turn(day) {
    const days = talks().days, last = Object.keys(days).filter(k => k < day && (byId(days[k]) || {}).kind).sort().pop();
    return last ? other(byId(days[last]).kind) : 'ted';
  }
  // Gives today a video of this kind (your own videos come in both turns): first one that is new to you, of this kind
  // or of the other one; then one you were given but haven't watched; then any
  function choose(kind) {
    const t = talks(), d = App.today(), list = all(), now = t.days[d], given = new Set(Object.values(t.days));
    if (!list.length) return null;
    const mine = x => !x.kind || x.kind === kind, fresh = x => !t.seen[x.id] && !given.has(x.id), unseen = x => !t.seen[x.id] && x.id !== now, rest = x => x.id !== now;
    const pool = [fresh, unseen, rest].flatMap(f => [list.filter(x => f(x) && mine(x)), list.filter(f)]).concat([list]).find(p => p.length);
    t.days[d] = pool[Math.floor(Math.random() * pool.length)].id;
    App.save(true);
    return t.days[d];
  }

  App.podcasts = {
    all, byId, idIn,
    title: id => (byId(id) || talks().own[id] || {}).title || 'A video',
    seenCount() { const s = talks().seen; return all().filter(x => s[x.id]).length; },
    // today's video: one you have not watched (or been given) yet, chosen at random and kept for the day
    todayId() {
      const t = talks(), d = App.today();
      if (t.days[d] && byId(t.days[d])) return t.days[d];
      return choose(turn(d));
    },
    // another one for today: of the other kind
    another() {
      const d = App.today(), now = byId(talks().days[d]);
      return choose(now && now.kind ? other(now.kind) : turn(d));
    },
    // "I've watched it": the talk is marked and today's podcast is ticked
    watched(id) {
      const x = byId(id), d = App.today();
      talks().seen[id] = Date.now();
      if (!ticks()[d]) ticks()[d] = { at: Date.now(), title: x.title, video: id };
      App.save();
    },
    unwatch(id) {
      const p = ticks(), s = talks().seen, d = App.today();
      delete s[id];
      Object.keys(p).forEach(k => { if (p[k].video === id) delete p[k]; });
      // another talk watched today still counts
      const too = all().find(x => s[x.id] && App.dateKey(new Date(s[x.id])) === d);
      if (!p[d] && too) p[d] = { at: s[too.id], title: too.title, video: too.id };
      App.save();
    },
    // a video of your own: today's podcast from now on; its name comes from YouTube when it can be looked up
    add(id) {
      const t = talks(), known = siteList().find(x => x.id === id), old = t.own[id];
      if (!known && (!old || old.gone)) t.own[id] = { title: (old && old.title) || '', by: (old && old.by) || '', at: Date.now() };
      t.days[App.today()] = id;
      App.save();
    },
    rename(id, title, by) {
      const o = talks().own[id];
      if (!o) return;
      o.title = String(title).replace(/\s+/g, ' ').trim().slice(0, 140);
      if (by) o.by = String(by).slice(0, 80);
      o.at = Date.now();
      // the tick of the day carries the name too
      Object.values(ticks()).forEach(p => { if (p.video === id && o.title) p.title = o.title; });
      App.save();
    },
    remove(id) { const o = talks().own; o[id] = { title: (o[id] || {}).title || '', gone: true, at: Date.now() }; App.save(); }
  };
  const lookUp = id => fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id))
    .then(r => r.ok ? r.json() : null).catch(() => null);

  // ---------- Today: the Podcast card ----------
  App.podcasts.cardHTML = () => {
    const t = ticks()[App.today()], id = t ? t.video : App.podcasts.todayId(), x = id && byId(id);
    const open = (inner, cls) => '<a class="' + cls + '" href="#/podcasts/' + id + '">' + inner + '</a>';
    if (t && !t.video) return '<div class="card helper pod is-done"><h3>Podcast</h3><p class="done-line">' + App.tick + ' Listened today</p><input id="podTitle" class="small-input" placeholder="What was it? (optional)" value="' + esc(t.title || '') + '" aria-label="Podcast title"><button class="link small muted" id="podUndo">Not today after all</button></div>';
    const head = x ? open('<span class="pod-pic copy">' + pic(x) + '</span><span class="pod-text"><b class="pod-title">' + esc(t ? t.title || x.title : x.title) + '</b><span class="small">Podcast of the day' + (x.own ? ', my video' : x.kind === 'ted' ? ', TED talk' : '') + '</span>' + (about(x) ? '<span class="small">' + about(x) + '</span>' : '') + '</span>', 'pod-today') : '<h3>' + esc((t && t.title) || 'One episode in English') + '</h3><p class="small">Podcast of the day</p>';
    if (t) return '<div class="card helper pod is-done">' + head + '<p class="done-line">' + App.tick + ' Watched today</p><button class="link small muted" id="podUndo">Not today after all</button></div>';
    return '<div class="card helper pod">' + head + '<div class="row wrap pod-acts">' + (x ? open('Watch it here', 'btn ghost small') + '<button class="link small" id="podOther">Another one</button>' : '') +
      '<button class="link small muted" id="podDone">I listened to something else</button></div></div>';
  };
  App.podcasts.wireCard = (box, redraw) => {
    const d = App.today(), on = (id, fn) => { const b = App.$('#' + id, box); if (b) b.onclick = fn; };
    wirePics(box);
    on('podOther', () => { App.podcasts.another(); redraw(); });
    on('podDone', () => { ticks()[d] = { at: Date.now(), title: '' }; App.save(); redraw(); });
    on('podUndo', () => { const t = ticks()[d]; if (t && t.video) App.podcasts.unwatch(t.video); else { delete ticks()[d]; App.save(); } redraw(); });
    const ti = App.$('#podTitle', box);
    if (ti) ti.onchange = () => { ticks()[d].title = ti.value.trim(); App.save(); };
  };

  // ---------- the pages ----------
  App.podcasts.tabs = cur => '<nav class="subtabs" aria-label="Articles and podcasts"><a href="#/articles"' + (cur === 'articles' ? ' class="on"' : '') + '>Articles</a><a href="#/podcasts"' + (cur === 'podcasts' ? ' class="on"' : '') + '>Podcasts</a></nav>';
  App.views.podcasts = (el, params) => params[0] ? player(el, params[0]) : list(el);

  let show = '';        // the filter of the list: '' (all), 'ted' or 'interview'
  function list(el) {
    const t = talks(), today = App.podcasts.todayId(), xs = all();
    const rank = x => x.id === today ? 0 : t.seen[x.id] ? 3 : x.own ? 1 : 2;
    const sorted = xs.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(p => p[0]);
    el.innerHTML = '<div class="page wide podcasts">' + App.podcasts.tabs('podcasts') + '<header class="page-head"><h1>Podcasts</h1><p class="facts"><span>' + App.podcasts.seenCount() + ' of ' + xs.length + ' watched</span></p><p>One a day, right here: a TED talk, and the next day an interview. Listen first, then write down the words you want to keep.</p></header>' +
      '<form class="card pod-add" id="podAdd" novalidate><label class="field"><span>Add your own YouTube video</span><input id="podLink" type="url" inputmode="url" autocomplete="off" placeholder="https://www.youtube.com/watch?v=…" aria-describedby="podState"></label><button class="btn ghost">Add video</button><p class="small" id="podState" role="status"></p></form>' +
      '<div class="filters" role="group" aria-label="Show">' + [['', 'All'], ['ted', 'TED talks'], ['interview', 'Interviews']].map(k => '<button class="chipbtn" data-kind="' + k[0] + '">' + k[1] + '</button>').join('') + '</div>' +
      '<ul class="pod-grid">' + sorted.map(x => '<li data-is="' + (x.kind || 'own') + '"><a class="pod-card' + (t.seen[x.id] ? ' was-read' : '') + (x.id === today ? ' is-today' : '') + '" href="#/podcasts/' + x.id + '"><span class="pod-pic copy">' + pic(x) + '</span>' +
        '<span class="art-meta"><b class="art-title">' + esc(x.title) + '</b><span class="small">' + [x.kind === 'interview' ? 'Interview, ' + x.by : x.by, x.topic || (x.own ? 'my video' : ''), x.min ? x.min + ' min' : ''].filter(Boolean).map(esc).join(', ') + '</span>' +
        (x.id === today ? '<span class="tag">Today’s podcast</span>' : '') + (t.seen[x.id] ? '<span class="tag done">' + App.tick + ' Watched</span>' : '') + '</span></a>' +
        (x.own ? '<button class="link small muted" data-podrm="' + x.id + '" aria-label="Remove “' + esc(x.title) + '”">Remove</button>' : '') + '</li>').join('') + '</ul>' + credit() + '</div>';
    wirePics(el);
    const filter = () => {
      App.$$('[data-kind]', el).forEach(b => { const on = b.dataset.kind === show; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      App.$$('.pod-grid > li', el).forEach(li => { li.hidden = !!show && li.dataset.is !== show; });
    };
    App.$$('[data-kind]', el).forEach(b => b.onclick = () => { show = b.dataset.kind; filter(); });
    filter();
    const form = App.$('#podAdd', el), inp = App.$('#podLink', el), say = App.$('#podState', el);
    inp.oninput = () => { say.textContent = ''; inp.classList.remove('bad'); };
    form.onsubmit = e => {
      e.preventDefault();
      const link = inp.value.trim(), id = idIn(link);
      if (id) { App.podcasts.add(id); App.go('#/podcasts/' + id); return; }
      inp.classList.add('bad');
      say.innerHTML = '<span class="warnc">' + (!link ? 'Paste the link of a YouTube video here.'
        : /(^|[/.])ted\.com\//i.test(link) ? 'This is a link to ted.com. Find the same talk on YouTube, press Share, then Copy link, and paste that one.'
        : /youtu\.?be/i.test(link) ? 'This link opens a channel or a list, not one video. Open the video itself, then copy its link.'
        : 'This is not a YouTube link. On YouTube press Share, then Copy link, and paste it here.') + '</span>';
      inp.focus();
    };
    App.$$('[data-podrm]', el).forEach(b => b.onclick = () => {
      if (!confirm('Remove “' + App.podcasts.title(b.dataset.podrm) + '” from your list? Your words and notes from it are kept.')) return;
      App.podcasts.remove(b.dataset.podrm); App.render();
    });
  }
  const credit = x => '<p class="small muted">' + (x ? 'The video plays' : 'Videos play') + ' from YouTube. ' + (!x || x.kind === 'ted' ? 'The talks are by <a class="link small" href="' + TED + '" target="_blank" rel="noopener">TED</a>' + (x ? '.' : ', and each interview is from the channel named under it.') : x.kind ? 'The interview is from the channel ' + esc(x.by) + '.' : '') + '</p>';

  function player(el, id) {
    const x = byId(id);
    if (!x) { el.innerHTML = '<div class="page narrow"><h1>Video not found</h1><p class="muted">It is not in your list. If you added it on another device, sync both devices first (Settings).</p><a class="btn" href="#/podcasts">All podcasts</a></div>'; return; }
    const src = 'https://www.youtube.com/embed/' + id + '?rel=0&playsinline=1&hl=en&cc_lang_pref=en', wid = wordsId(id);
    el.innerHTML = '<div class="page wide podcast"><p><a class="link" href="#/podcasts">All podcasts</a></p>' +
      '<header class="page-head pod-head"><h1 id="podH">' + esc(x.title) + '</h1><p id="podBy">' + [about(x), x.topic ? esc(x.topic) : ''].filter(Boolean).join(', ') + '</p></header>' +
      '<div class="pod-cols"><div class="pod-main"><div class="pod-player" id="podPlayer"></div>' +
      '<div class="row wrap pod-under"><div id="podStatus"></div><a class="link small" href="https://www.youtube.com/watch?v=' + id + '" target="_blank" rel="noopener">Doesn’t play? Open it on YouTube</a></div>' +
      '<p class="small muted">Listen once without subtitles. For the second time, the <b>CC</b> button on the video turns on English subtitles, and its settings (the gear) make it slower.</p></div>' +
      '<aside class="pod-side"><section class="card"><h2>Words I heard</h2><form id="podAddWord" class="row pod-word"><input id="podWord" autocomplete="off" autocapitalize="none" maxlength="80" aria-label="A word or phrase you heard"><button class="btn ghost">Add word</button></form><div id="podWords"></div></section>' +
      '<section class="card"><h2>My notes</h2><textarea id="podNotes" rows="6" aria-label="My notes" placeholder="What is the main idea? What do you agree with?">' + esc((talks().notes[id] || {}).text || '') + '</textarea></section>' +
      (x.own ? '<section class="card"><label class="field"><span>Name of this video</span><input id="podName" maxlength="140" value="' + esc(talks().own[id].title || '') + '"></label></section>' : '') + '</aside></div>' + credit(x) + '</div>';

    // The video is put in once and never drawn again, so adding a word or a note doesn't stop it. (The page itself is
    // not drawn again either while it is open: App.stays in core.js.)
    const box = App.$('#podPlayer', el);
    const play = () => {
      if (App.$('iframe', box)) return;
      if (navigator.onLine === false) { box.innerHTML = '<p>You are not connected to the internet. The video opens here when you are.</p>'; return; }
      box.innerHTML = '<iframe src="' + src + '" title="' + esc(x.title) + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>';
    };
    play();
    window.addEventListener('online', play);

    const status = () => {
      const at = talks().seen[id], s = App.$('#podStatus', el);
      s.innerHTML = at ? '<p class="done-line">' + App.tick + ' You watched this on ' + esc(App.niceDate(App.dateKey(new Date(at)), { day: 'numeric', month: 'short' })) + '</p><button class="link small muted" id="podUnwatch">Mark as not watched</button>' : '<button class="btn" id="podWatched">I’ve watched it</button>';
      const y = App.$('#podWatched', s), n = App.$('#podUnwatch', s);
      if (y) y.onclick = () => { App.podcasts.watched(id); status(); App.toast('Well done! Today’s podcast is ticked'); };
      if (n) n.onclick = () => { App.podcasts.unwatch(id); status(); };
    };
    status();

    const drawWords = () => {
      const b = App.$('#podWords', el), mine = App.myWords.list(wid);
      if (!b) return;
      b.innerHTML = mine.length ? '<ul class="mywords">' + mine.map((w, i) => '<li><b>' + esc(w.w) + '</b>' + (w.uz ? '<span lang="uz">' + esc(w.uz) + '</span>' : '') + '<button class="link small" data-unmine="' + i + '" aria-label="Remove “' + esc(w.w) + '” from your word bank">×</button></li>').join('') + '</ul>'
        : '<p class="small muted">Write a word you hear. It goes to your word bank with its Uzbek meaning, and comes to your word warm-up tomorrow.</p>';
      App.$$('[data-unmine]', b).forEach(k => k.onclick = () => { App.myWords.remove(wid, mine[Number(k.dataset.unmine)].w); drawWords(); });
    };
    const addWord = (text, v, ctx) => {
      const w = App.myWords.add(wid, text, v || App.uz.get(text), ctx);
      drawWords();
      if (w && !w.uz) App.myWords.addMeanings([w]).then(drawWords);
    };
    drawWords();
    App.$('#podAddWord', el).onsubmit = e => {
      e.preventDefault();
      const i = App.$('#podWord', el), text = i.value.replace(/\s+/g, ' ').trim();
      if (text) { addWord(text); i.value = ''; }
      i.focus();
    };
    // a word selected on this page goes with the talk too
    const collector = { has: t => App.myWords.has(wid, t), add: addWord, remove: t => { App.myWords.remove(wid, t); drawWords(); } };
    App.uz.collector = collector;

    // notes are saved a moment after you stop writing, and when you leave
    const notes = App.$('#podNotes', el);
    let timer = null;
    const keep = () => {
      clearTimeout(timer);
      if (notes.value === ((talks().notes[id] || {}).text || '')) return;
      talks().notes[id] = { text: notes.value, at: Date.now() };
      App.save();
    };
    notes.oninput = () => { clearTimeout(timer); timer = setTimeout(keep, 800); };
    notes.onchange = keep;
    window.addEventListener('pagehide', keep);

    const name = App.$('#podName', el);
    const named = () => { const y = byId(id); if (y && document.body.contains(box)) { App.$('#podH', el).textContent = y.title; App.$('#podBy', el).textContent = y.by || ''; } };
    if (name) {
      name.onchange = () => { App.podcasts.rename(id, name.value); named(); };
      if (!talks().own[id].title) lookUp(id).then(r => { if (r && r.title && !(talks().own[id] || {}).title) { App.podcasts.rename(id, r.title, r.author_name); if (document.body.contains(name)) name.value = App.podcasts.title(id); named(); } });
    }
    App.onLeave(() => { keep(); window.removeEventListener('online', play); window.removeEventListener('pagehide', keep); if (App.uz.collector === collector) App.uz.collector = null; });
  }
})();
