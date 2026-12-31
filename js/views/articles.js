// Helper reading: one magazine article a day, shown as its own pages (the original look) with an invisible text layer on
// top, so any word can be selected or double-tapped for its Uzbek translation. An "Easy read" view gives the same text
// as plain paragraphs for small screens. The Podcast card next to it on Today is in js/views/podcasts.js.
// The articles come either with the site (articles/index.json) or from an article pack (.zip) added in Settings. Where a pack
// is kept, and how it gets to your other devices, is in js/shelf.js.
(function () {
  const App = window.App, esc = App.esc, shelf = App.shelf, WPM = 200;
  let list = [], source = '', readyP = null, loaded = false;
  const urls = {};          // path → object URL for files kept on this device

  // ---------- reading an article pack (.zip) ----------
  async function zipEntries(file) {
    const tailLen = Math.min(file.size, 65557);
    const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('This is not a zip file');
    const count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), dec = new TextDecoder();
    const out = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('The zip file is damaged');
      const nlen = cd.getUint16(p + 28, true), xlen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true);
      out.push({ method: cd.getUint16(p + 10, true), size: cd.getUint32(p + 20, true), at: cd.getUint32(p + 42, true),
        name: dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen)) });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  async function zipBlob(file, e, type) {
    const h = new DataView(await file.slice(e.at, e.at + 30).arrayBuffer());
    const start = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(start, start + e.size);
    if (e.method === 0) return new Blob([raw], { type });
    if (e.method === 8 && window.DecompressionStream) return new Blob([await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], { type });
    throw new Error('This zip is compressed in a way the browser cannot open');
  }

  // ---------- the list of articles ----------
  const reading = () => {
    const s = App.state;
    s.reading = s.reading || {};
    ['days', 'read', 'words', 'podcasts'].forEach(k => { s.reading[k] = s.reading[k] || {}; });
    return s.reading;
  };
  const byId = id => list.find(a => a.id === id);
  const minutes = a => Math.max(2, Math.round((a.words || 600) / WPM));
  async function load() {
    try { await find(); } finally { loaded = true; }
  }
  async function find() {
    const here = async () => {
      const idx = await shelf.list().catch(() => null);                    // (no storage: try the site)
      if (idx && idx.length) { list = idx; source = 'device'; }
      return !!list.length;
    };
    list = []; source = '';
    if (await here()) return;
    try {
      const res = await fetch('articles/index.json', { cache: 'no-cache' });
      if (res.ok) { list = await res.json(); source = 'site'; return; }
    } catch (e) { /* offline or not published */ }
    await shelf.ask();                                                     // your other device may have them
    await here();
  }
  // A page or a cover, as an address for a picture. Of an article that isn't on this device yet, the whole article comes; for
  // a cover, all the covers
  let noCovers = 0;
  async function file(path, type) {
    if (source === 'site') return 'articles/' + path;
    if (urls[path]) return urls[path];
    const a = byId(path.split('/')[0]), cover = /cover/.test(path);
    let b = await shelf.get(path);
    if (!b && a && !(cover && Date.now() - noCovers < 60000)) {
      try { await (cover ? shelf.bringCovers(list) : shelf.bring(a)); } catch (e) { if (cover) noCovers = Date.now(); return ''; }
      b = await shelf.get(path);
    }
    if (!b) return '';
    return urls[path] || (urls[path] = URL.createObjectURL(b instanceof Blob ? b : new Blob([b], { type })));
  }
  async function json(path) {
    if (source === 'site') { const r = await fetch('articles/' + path); if (!r.ok) throw new Error('Could not load the article'); return r.json(); }
    const a = byId(path.split('/')[0]);
    let b = await shelf.get(path);
    if (!b && a) { await shelf.bring(a); b = await shelf.get(path); }
    if (!b) throw new Error('This article is missing from the pack');
    return JSON.parse(typeof b === 'string' ? b : await b.text());
  }
  // why there are no articles although the sync is on (without it: '')
  const waiting = () => !App.sync.on() ? '' : shelf.state.old ? 'The AI checker is an older version: it can’t pass your articles on. Redeploy it.'
    : shelf.state.error ? 'Your articles could not be fetched: ' + shelf.state.error + '. It is tried again in two minutes.'
    : 'They come from the device that has your article pack. Open the site there and keep it open for a few minutes.';

  App.articles = {
    ready() { return readyP || (readyP = load()); },
    reload() { readyP = null; loaded = false; Object.keys(urls).forEach(k => { URL.revokeObjectURL(urls[k]); delete urls[k]; }); return App.articles.ready(); },
    list: () => list,
    source: () => source,
    byId,
    minutes,
    readCount() { const r = reading(); return list.filter(a => r.read[a.id]).length; },
    // today's article: one you have not read (or been given) yet, chosen at random and kept for the day
    todayId() {
      if (!list.length) return null;
      const r = reading(), t = App.today();
      if (r.days[t] && byId(r.days[t])) return r.days[t];
      const given = new Set(Object.values(r.days));
      let pool = list.filter(a => !r.read[a.id] && !given.has(a.id));
      if (!pool.length) pool = list.filter(a => !r.read[a.id]);
      if (!pool.length) pool = list.slice();
      r.days[t] = pool[Math.floor(Math.random() * pool.length)].id;
      App.save(true);
      return r.days[t];
    },
    async importPack(f, progress) {
      const entries = (await zipEntries(f)).filter(e => !e.name.endsWith('/'));
      const idxE = entries.find(e => /(^|\/)index\.json$/.test(e.name));
      if (!idxE) throw new Error('This zip is not an article pack (no index.json inside)');
      const prefix = idxE.name.slice(0, idxE.name.length - 'index.json'.length);
      const mine = entries.filter(e => e.name.startsWith(prefix) && /\.(json|webp|jpg|png)$/.test(e.name));
      const idx = JSON.parse(await (await zipBlob(f, idxE, 'application/json')).text());   // throws on a broken list
      await shelf.replace(async () => {
        let done = 0;
        for (let i = 0; i < mine.length; i += 25) {
          const batch = [];
          for (const e of mine.slice(i, i + 25)) {
            const path = e.name.slice(prefix.length), isJson = path.endsWith('.json');
            const blob = await zipBlob(f, e, isJson ? 'application/json' : 'image/' + (path.split('.').pop() === 'jpg' ? 'jpeg' : path.split('.').pop()));
            batch.push([path, isJson ? await blob.text() : blob]);
          }
          await shelf.put(batch.filter(x => x[0] !== 'index.json'));
          done += batch.length;
          if (progress) progress(done, mine.length);
        }
        return idx;
      });
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await App.articles.reload();
      shelf.meet();                                                        // (on to your other devices)
      return list.length;
    },
    // off this device, and with the sync on off your other ones as well
    async removePack() {
      try { await shelf.remove(!App.sync.on()); } catch (e) { if (!e.old) throw e; await shelf.remove(true); }
      await App.articles.reload();
    }
  };
  App.articles.ready();
  // the other device has added, replaced or removed the articles
  shelf.onNews = async () => {
    await App.articles.reload();
    if (/^#\/(today|articles)?$/.test(App.currentHash || '') && !App.guardText() && !App.stays()) App.render();
  };

  // a cover, empty (see-through) until its file is read from the pack
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const coverImg = (id, cls) => '<img' + (cls ? ' class="' + cls + '"' : ' loading="lazy"') + ' src="' + BLANK + '" data-cover="' + id + '" alt="">';

  // ---------- Today: the helper cards ----------
  App.articles.todayHTML = () => '<section class="helpers" id="helpers">' + helpersInner() + '</section>';
  function helpersInner() {
    const r = reading();
    let art;
    if (!loaded) art = '<div class="card helper loading"><span class="spinner"></span></div>';
    else if (!list.length) art = '<div class="card helper"><h3>' + (waiting() ? 'Your articles aren’t here yet' : 'Add your article pack') + '</h3><p class="small">' + (esc(waiting()) || 'Read one magazine article a day and tap any word for its Uzbek meaning.') + '</p><a class="btn ghost small" href="#/settings">' + (waiting() ? 'See Settings' : 'Add it in Settings') + '</a></div>';
    else {
      const a = byId(App.articles.todayId()), done = a && r.read[a.id];
      art = a ? '<a class="card helper art-today' + (done ? ' is-done' : '') + '" href="#/articles/' + a.id + '"><span class="copy" style="aspect-ratio:1/' + (a.ratio || 1.4) + '">' + coverImg(a.id, 'art-cover') + '</span>' +
        '<div><h3>' + esc(a.title) + '</h3><p class="facts small"><span>Article of the day, ' + minutes(a) + ' min</span>' + (a.topic ? ' <span>' + esc(a.topic) + '</span>' : '') + '</p>' +
        (App.topic ? App.topic.cardLine(a.id, done) : done ? '<p class="done-line">' + App.tick + ' Read</p>' : '') + (done ? '' : '<p class="small">Select or double-tap any word to see it in Uzbek.</p>') + '</div></a>' : '';
    }
    return '<div class="row between"><h2>Helpers</h2><p class="row helper-links"><span class="small">Optional.</span> <a class="link" href="#/articles">All articles</a> <a class="link" href="#/podcasts">All podcasts</a></p></div><div class="helper-grid">' + art + App.podcasts.cardHTML() + '</div>';
  }
  App.articles.wireToday = el => {
    const box = App.$('#helpers', el);
    if (!box) return;
    const wire = () => {
      App.$$('img[data-cover]', box).forEach(async img => {
        const a = byId(img.dataset.cover);
        if (a && source === 'device') await shelf.bring(a).catch(() => {});  // (today's article comes at once, not only its cover)
        file(img.dataset.cover + '/cover.webp', 'image/webp').then(u => { if (u) img.src = u; });
      });
      App.podcasts.wireCard(box, redraw);
    };
    const redraw = () => { box.innerHTML = helpersInner(); wire(); };
    wire();
    App.articles.ready().then(() => { if (document.body.contains(box)) redraw(); });
  };

  // ---------- the pages ----------
  App.views.articles = function (el, params) {
    if (params[0] && params[1] === 'words' && App.topic) {
      el.innerHTML = '<div class="page narrow"><div class="loading card"><span class="spinner"></span></div></div>';
      return App.articles.ready().then(() => { if (App.currentHash === '#/articles/' + params[0] + '/words') App.topic.page(el, params[0]); });
    }
    if (params[0]) return reader(el, params[0]);
    el.innerHTML = '<div class="page wide"><div class="loading card"><span class="spinner"></span></div></div>';
    App.articles.ready().then(() => { if (App.currentHash.startsWith('#/articles') && !params[0]) library(el); });
  };

  function library(el) {
    const r = reading(), todayId = App.articles.todayId();
    const month = App.today().slice(0, 7), pods = Object.keys(r.podcasts).filter(k => k.startsWith(month)).length;
    if (!list.length) {
      el.innerHTML = '<div class="page narrow">' + App.podcasts.tabs('articles') + '<header class="page-head"><h1>Articles</h1></header><section class="card"><h2>No articles yet</h2>' +
        '<p>' + (esc(waiting()) || 'Add your article pack and one article will be waiting for you every day. Select any word in it to see the Uzbek.') + '</p>' + packControls() + '</section></div>';
      wirePack(el);
      return;
    }
    const sorted = list.slice().sort((a, b) => (a.id === todayId ? -1 : b.id === todayId ? 1 : 0) || ((r.read[a.id] ? 1 : 0) - (r.read[b.id] ? 1 : 0)) || a.n - b.n);
    el.innerHTML = '<div class="page wide articles">' + App.podcasts.tabs('articles') + '<header class="page-head"><h1>Articles</h1><p class="facts"><span>' + App.articles.readCount() + ' of ' + list.length + ' read</span>' +
      (pods ? ' <span>' + pods + ' podcast' + (pods === 1 ? '' : 's') + ' this month</span>' : '') + '</p><p>One a day is plenty. Read for pleasure, look up only the words you need.</p></header>' +
      '<ul class="art-grid">' + sorted.map(a => '<li><a class="art-card' + (r.read[a.id] ? ' was-read' : '') + (a.id === todayId ? ' is-today' : '') + '" href="#/articles/' + a.id + '">' +
        '<span class="art-thumb copy" style="aspect-ratio:1/' + (a.ratio || 1.4) + '">' + coverImg(a.id) + '</span>' +
        '<span class="art-meta"><b class="art-title">' + esc(a.title) + '</b><span class="small">' + (a.topic ? esc(a.topic) + ', ' : '') + minutes(a) + ' min, ' + a.pages + ' page' + (a.pages === 1 ? '' : 's') + '</span>' +
        (a.id === todayId ? '<span class="tag">Today’s article</span>' : '') + (r.read[a.id] ? '<span class="tag done">' + App.tick + ' Read</span>' : '') + '</span></a></li>').join('') + '</ul></div>';
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      file(e.target.dataset.cover + '/cover.webp', 'image/webp').then(u => { if (u) e.target.src = u; });
    }), { rootMargin: '600px' }) : null;
    App.$$('img[data-cover]', el).forEach(img => io ? io.observe(img) : file(img.dataset.cover + '/cover.webp').then(u => { img.src = u; }));
    App.onLeave(() => io && io.disconnect());
  }

  // the text over the page image: each word placed on the word underneath and stretched to its width, so a selection
  // lights up exactly the printed word (sizes in cqw = % of the page width, so zooming needs no new layout).
  // The space after a word has no width: it is there for copying, without spilling over the next word.
  let ctx = null;
  function wordSpan(x, w, y, h, ratio, t) {
    const ref = 1000, fs = h * ratio * ref * 0.9;
    ctx.font = fs + 'px sans-serif';
    const nat = ctx.measureText(t).width, sx = nat > 0 ? (w * ref) / nat : 1;
    return '<span style="left:' + (x * 100).toFixed(3) + '%;top:' + (y * 100).toFixed(3) + '%;font-size:' + (h * ratio * 90).toFixed(3) + 'cqw;line-height:' + (h * ratio * 100).toFixed(3) + 'cqw;transform:scaleX(' + sx.toFixed(4) + ')">' + esc(t) + '<i> </i></span>';
  }
  function lineSpan(l, ratio) {
    const [x, y, w, h, t, , boxes] = l;
    if (!t || h <= 0) return '';
    ctx = ctx || document.createElement('canvas').getContext('2d');
    const words = t.split(' ');
    if (!boxes || boxes.length !== words.length) return wordSpan(x, w, y, h, ratio, t);
    return words.map((wd, i) => wordSpan(boxes[i][0], boxes[i][1], y, h, ratio, wd)).join('');
  }
  // the same text as paragraphs, for the Easy read view
  // lines Easy read leaves out: letter-spaced labels the scanner split up ("P R E V E N T IO N") and photo credits
  function noise(t) {
    const w = t.split(' ');
    if (w.length >= 4 && !/[a-z]/.test(t) && w.filter(x => x.length === 1 && !/[AI&•·–-]/.test(x)).length / w.length >= 0.5) return true;
    return w.length <= 6 && (/^©|^(photo(graph)?s?|photography|illustrations?|images|words)\s*:|^(photo(graph)?s?|photography|illustrations?|words) by |getty|shutterstock|alamy|istock/i.test(t) ||
      /^(WORDS|Words|PHOTOS?|IMAGES) [A-Z][a-z]+ [A-Z]/.test(t));
  }
  function blocks(data) {
    const out = [];
    data.pages.forEach(pg => {
      const hs = pg.lines.map(l => l[3]).filter(h => h > 0).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)] || 0.01;
      let cur = null;
      pg.lines.forEach(l => {
        const t = String(l[4] || '').trim();
        if (!t || /@articles\d+/i.test(t) || /^[\d\s|•·.,–-]+$/.test(t) || noise(t)) return;
        const big = l[3] > med * 1.7;
        if (!cur || cur.block !== l[5] || cur.big !== big) { cur = { block: l[5], big, text: '' }; out.push(cur); }
        cur.text = cur.text ? (/[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(t) ? cur.text.slice(0, -1) + t : cur.text + ' ' + t) : t;
      });
    });
    return out.filter(p => p.text.length > 2 && /[A-Za-z]{2}/.test(p.text));
  }
  const paragraphs = data => blocks(data).map(p => p.big ? '<h2>' + esc(p.text) + '</h2>' : '<p>' + esc(p.text) + '</p>').join('');
  // the article as plain text (for the AI that picks its words and writes questions on its subject)
  App.articles.text = async id => blocks(await json(id + '/text.json')).map(p => p.text).join('\n\n');

  function reader(el, id) {
    el.innerHTML = '<div class="page wide"><div class="loading card"><span class="spinner"></span> Opening the article…</div></div>';
    App.articles.ready().then(async () => {
      const a = byId(id);
      if (!a) { el.innerHTML = '<div class="page narrow"><h1>Article not found</h1><p class="muted">' + (list.length ? 'It is not in your article pack.' : esc(waiting()) || 'Your article pack is not on this device. Turn on the sync in Settings, or add the pack there.') + '</p><a class="btn" href="#/articles">All articles</a></div>'; return; }
      let data;
      try { data = await json(id + '/text.json'); } catch (e) { el.innerHTML = '<div class="page narrow"><h1>Could not open it</h1><p class="muted">' + esc(e.message) + '</p><a class="btn" href="#/articles">All articles</a></div>'; return; }
      if (App.currentHash !== '#/articles/' + id) return;
      const r = reading(), set = App.state.settings;
      let mode = set.articleMode || (window.innerWidth < 700 ? 'text' : 'mag'), zoom = 1;
      el.innerHTML = '<div class="page reader">' +
        '<header class="reader-bar"><a class="link" href="#/articles">All articles</a>' +
        '<div class="seg" role="group" aria-label="View"><button data-mode="mag">Magazine</button><button data-mode="text">Easy read</button></div>' +
        '<div class="zoom" role="group" aria-label="Zoom"><button data-z="-1" aria-label="Smaller">−</button><button data-z="1" aria-label="Bigger">+</button></div></header>' +
        '<p class="reader-info small">' + minutes(a) + ' min read. Select or double-tap any word for its Uzbek meaning.</p>' +
        '<div class="mag-wrap"><div class="mag">' + data.pages.map((pg, i) => '<figure class="apage" data-i="' + i + '" style="aspect-ratio:' + pg.w + '/' + pg.h + '"><img src="' + BLANK + '" alt="Page ' + (i + 1) + '" data-page="' + (i + 1) + '"><div class="tl"></div></figure>').join('') + '</div></div>' +
        '<article class="easy" hidden><img class="easy-cover" src="' + BLANK + '" alt="" data-page="1"' + (data.pages[0] ? ' style="aspect-ratio:' + data.pages[0].w + '/' + data.pages[0].h + '"' : '') + '><h1>' + esc(a.title) + '</h1>' + paragraphs(data) + '</article>' +
        '<section class="card reader-end"><h2>Your words from this article</h2><div id="mine"></div><h3 class="looked-head">Words you looked up</h3><div id="looked"></div>' +
        '<div class="row wrap">' + (r.read[id] ? '<p class="done-line">' + App.tick + ' You read this on ' + esc(App.niceDate(App.dateKey(new Date(r.read[id])), { day: 'numeric', month: 'short' })) + '</p><button class="link small muted" id="unread">Mark as not read</button>'
          : '<button class="btn" id="readDone">I’ve read it</button>') + '<a class="btn ghost" href="#/today">Back to Today</a></div></section>' +
        (r.read[id] && App.topic ? App.topic.readerHTML(id) : '') + '</div>';
      const mag = App.$('.mag', el), easy = App.$('.easy', el), wrap = App.$('.mag-wrap', el);
      // click a word to highlight it: kept for this article, the magazine pages (m) and Easy read (e) each their own
      const marks = view => c => { if (!c) return r.marks && r.marks[id] && r.marks[id][view]; r.marks = r.marks || {}; const x = r.marks[id] = r.marks[id] || {}; return (x[view] = x[view] || {}); };
      const hlMag = App.hl.attach(mag, { units: '.tl', get: marks('m'), save: () => App.save() });
      App.hl.attach(easy, { units: 'h1, h2, p', get: marks('e'), save: () => App.save() });
      const pages = new Set();
      const fill = fig => {
        const i = Number(fig.dataset.i), pg = data.pages[i], img = App.$('img', fig);
        if (img.src === BLANK) file(id + '/' + (i + 1) + '.webp', 'image/webp').then(u => { if (u) img.src = u; });
        if (!pages.has(i)) { pages.add(i); const tl = App.$('.tl', fig); tl.innerHTML = pg.lines.map(l => lineSpan(l, pg.h / pg.w)).join(''); hlMag.paint(tl); }
      };
      const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) fill(e.target); }), { rootMargin: '1200px 0px' }) : null;
      App.$$('.apage', el).forEach(f => io ? io.observe(f) : fill(f));
      App.$$('img.easy-cover', el).forEach(img => file(id + '/1.webp', 'image/webp').then(u => { if (u) img.src = u; }));
      const show = () => {
        wrap.hidden = mode !== 'mag'; easy.hidden = mode !== 'text';
        App.$$('[data-mode]', el).forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
        App.$('.zoom', el).hidden = mode !== 'mag';
        mag.style.setProperty('--zoom', zoom);
      };
      App.$$('[data-mode]', el).forEach(b => b.onclick = () => { mode = b.dataset.mode; set.articleMode = mode; App.save(true); show(); });
      App.$$('[data-z]', el).forEach(b => b.onclick = () => { zoom = Math.min(2.5, Math.max(1, Math.round((zoom + Number(b.dataset.z) * 0.5) * 2) / 2)); show(); });
      show();

      // the words you look up here are kept with the article; the ones you want to use go to your word bank (App.myWords)
      const words = r.words[id] = r.words[id] || [];
      let redrawKit = () => {};
      const drawWords = () => {
        const mine = App.myWords.list(id), box = App.$('#mine', el), lk = App.$('#looked', el);
        if (!box || !lk) return;
        box.innerHTML = mine.length ? '<ul class="mywords">' + mine.map((w, i) => '<li><b>' + esc(w.w) + '</b>' + (w.uz ? '<span lang="uz">' + esc(w.uz) + '</span>' : '') +
            '<button class="link small" data-unmine="' + i + '" aria-label="Remove “' + esc(w.w) + '” from your word bank">×</button></li>').join('') + '</ul>' +
            '<p class="small">These ' + mine.length + ' are on the screen in speaking (Parts 2 and 3) and Writing Task 2 on this subject. <a class="link" href="#/articles/' + esc(id) + '/words">Practise them</a></p>'
          : '<p class="small muted">Select or double-tap a word you want to use, then press <b>+ Add to my word bank</b>. Your words will be on the screen in speaking (Parts 2 and 3) and Writing Task 2 on this subject.</p>';
        const rest = words.filter(w => !App.myWords.has(id, w.text));
        lk.innerHTML = words.length ? (rest.length ? '<ul class="looked">' + rest.map(w => '<li><button class="chipbtn add-word" data-add="' + esc(w.text) + '" title="Add to my word bank">+ <b>' + esc(w.text) + '</b> <span lang="uz">' + esc(w.uz) + '</span></button></li>').join('') + '</ul>' +
            (rest.length > 1 ? '<button class="link small" id="addAll">Add them all to my word bank</button>' : '') : '<p class="small muted">All of them are in your word bank.</p>')
          : '<p class="small muted">None yet. Select a word you don’t know: its Uzbek meaning appears, and it is listed here too.</p>';
        App.$$('[data-unmine]', box).forEach(b => b.onclick = () => { App.myWords.remove(id, mine[Number(b.dataset.unmine)].w); changed(); });
        App.$$('[data-add]', lk).forEach(b => b.onclick = () => { const w = words.find(x => x.text === b.dataset.add); App.myWords.add(id, w.text, App.uz.get(w.text) || { uz: w.uz }, w.ctx); changed(); });
        const all = App.$('#addAll', lk);
        if (all) all.onclick = () => { rest.forEach(w => App.myWords.add(id, w.text, App.uz.get(w.text) || { uz: w.uz }, w.ctx)); changed(); };
      };
      const changed = () => { drawWords(); redrawKit(); };
      drawWords();
      // the box that opens on a selected word adds to this article's words
      const collector = { has: t => App.myWords.has(id, t), add: (t, v, c) => { App.myWords.add(id, t, v, c); changed(); }, remove: t => { App.myWords.remove(id, t); changed(); } };
      App.uz.collector = collector;
      const stop = App.uz.listen((text, v, ctx) => {
        if (App.currentHash !== '#/articles/' + id) return;
        // a word added before its translation came gets the Uzbek now
        const had = App.myWords.list(id).find(x => App.norm(x.w) === App.norm(text));
        if (had && !had.uz) { App.myWords.add(id, had.w, v, had.ctx); changed(); }
        if (words.some(w => App.norm(w.text) === App.norm(text))) return;
        words.push({ text, uz: v.uz, ctx: String(ctx || '').slice(0, 300), at: Date.now() });
        if (words.length > 80) words.shift();
        App.save(); drawWords();
      });
      App.onLeave(() => { stop(); if (io) io.disconnect(); if (App.uz.collector === collector) App.uz.collector = null; });
      const rd = App.$('#readDone', el), un = App.$('#unread', el);
      if (rd) rd.onclick = () => {
        r.read[id] = Date.now(); App.save(); App.toast('Well done!' + (App.myWords.list(id).length ? '' : ' Add the words you want to use to your word bank'));
        if (App.topic && !App.topic.kit(id) && App.ai.url()) App.topic.make(id);
        App.render();
        setTimeout(() => { const k = App.$('#kitBox'); if (k) k.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
      };
      if (App.topic && r.read[id]) redrawKit = App.topic.wireReader(el, id);
      if (un) un.onclick = () => { delete r.read[id]; App.save(); App.render(); };
    });
  }

  // ---------- Settings: the article pack ----------
  function packControls(quiet) {
    return '<label class="btn small' + (quiet ? ' ghost' : '') + '">Choose the article pack (.zip)<input type="file" id="packFile" accept=".zip,application/zip" hidden></label><p class="small muted" id="packState"></p>';
  }
  function wirePack(el) {
    const inp = App.$('#packFile', el), st = App.$('#packState', el);
    if (inp) inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      st.textContent = 'Opening ' + f.name + '…';
      try {
        const n = await App.articles.importPack(f, (d, t) => { st.textContent = 'Saving on this device… ' + Math.round(d / t * 100) + '%'; });
        App.toast(n + ' articles added');
        App.render();
      } catch (e) { st.innerHTML = '<span class="warnc">' + esc(e.message) + '</span>'; }
    };
    const rm = App.$('#packRemove', el);
    if (rm) rm.onclick = async () => {
      if (!confirm((App.sync.on() ? 'Remove the articles from all your synced devices?' : 'Remove the articles from this device?') + ' What you read stays in your progress.')) return;
      rm.disabled = true;
      try { await App.articles.removePack(); App.render(); } catch (e) { App.toast('Could not remove them: ' + e.message); rm.disabled = false; }
    };
    const all = App.$('#packAll', el);
    if (all) all.onclick = async () => {
      const { away } = await shelf.count(list), total = away.length;
      let done = 0, bad = '';
      all.disabled = true; saving = true;
      await shelf.several(away.map(a => async () => {
        if (!bad) try { await shelf.bring(a); } catch (e) { bad = e.message; }
        all.textContent = 'Saving on this device… ' + Math.round(++done / total * 100) + '%';
      }), 3);
      saving = false;
      if (bad) App.toast('Not all of them were saved. ' + bad);
      window.dispatchEvent(new Event('shelf'));
    };
  }
  // where the articles are: here, and with the sync on on your other devices. n: how many are here (shelf.count)
  let saving = false;
  function whereHTML(n) {
    const s = shelf.state, all = list.length, on = App.sync.on();
    if (!on && !n.away.length) return '<p class="small">' + all + ' articles are saved on this device. Turn on the sync above and they come to your other devices too.</p>';
    return '<p class="small">' + (s.old ? all + ' articles. <span class="warnc">The AI checker is an older version: it can’t pass them on to your other devices. Redeploy it</span>'
        : s.left ? '<span class="spinner"></span> Sending them to your other devices: ' + (all - s.left) + ' of ' + all + ' are there. Keep the site open.'
        : s.error ? all + ' articles. <span class="warnc">Could not send or fetch them: ' + esc(s.error) + '. It is tried again in two minutes</span>'
        : !on ? all + ' articles.' : s.done !== App.state.settings.syncCode ? '<span class="spinner"></span> ' + all + ' articles. Checking whether your other devices have them…'
        : all + ' articles, on all your synced devices.') + '</p>' +
      '<p class="small">' + (!n.here ? (on ? 'Each one is saved on this device when you open it.' : 'None of them is on this device. Turn on the sync above to get them.') : n.away.length ? n.here + ' of them ' + (n.here === 1 ? 'is' : 'are') + ' saved on this device and open' + (n.here === 1 ? 's' : '') + ' without internet. ' + (on ? 'The others come when you open them.' : 'Turn on the sync above to get the others.') : 'All of them are saved on this device, so they open without internet.') + '</p>' +
      (n.away.length && on ? '<button class="btn ghost small" id="packAll">Save them all on this device (' + n.mb + ' MB)</button>' : '');
  }
  const settingsHTML = n => '<section class="card" id="artCard"><h2>Articles</h2>' + (
    source === 'device' ? whereHTML(n) + '<div class="row wrap"><button class="link small danger" id="packRemove">Remove them from ' + (App.sync.on() ? 'all my devices' : 'this device') + '</button></div><p class="small muted">To replace them, choose a new pack:</p>' + packControls(true)
      : source === 'site' ? '<p class="small">' + list.length + ' articles come with the site.</p>'
      : '<p class="small muted">' + (esc(waiting()) + (waiting() ? ' Or add the pack (a .zip file) here.' : 'Add the article pack (a .zip file) to get one article a day. With the sync on, it comes to your other devices too.')) + '</p>' + packControls()) + '</section>';
  App.articles.settingsHTML = () => '<section class="card" id="artCard"><h2>Articles</h2><div class="loading"><span class="spinner"></span></div></section>';
  App.articles.wireSettings = el => {
    const draw = async () => {
      await App.articles.ready();
      const n = source === 'device' ? await shelf.count(list) : null, card = App.$('#artCard', el);
      if (!card || saving || !document.body.contains(card)) return;
      const f = App.$('#packFile', card);
      if (f && f.files.length) return;                                     // (a pack is being added)
      card.outerHTML = settingsHTML(n);
      wirePack(el);
    };
    if (App.sync.on() && !shelf.state.done) App.articles.ready().then(() => { if (source !== 'site') shelf.meet(); });
    window.addEventListener('shelf', draw);
    App.onLeave(() => window.removeEventListener('shelf', draw));
    draw();
  };
})();
