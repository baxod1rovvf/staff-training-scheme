// The shelf: where the articles of your pack are kept. In this browser's storage (IndexedDB), and with the sync on in the
// worker's storage too, so a pack added on one device is there on all of them. The pages are in js/views/articles.js.
//
// In the sync, under your sync code:
//   index               { at, list, sent }: the list of articles and the files that are there. The newest list counts.
//   <article>-<v>       an article: its text and its pages, in one file (see join). v: which version of it this is
//   covers-<v>          all the covers in one file, for the page with all articles
// The device that has the pack sends each file once. The others take the list, and an article the first time it is opened;
// from then on it is on that device as well and opens without internet.
(function () {
  const App = window.App, Pack = window.Pack, S = () => App.state.settings;
  const DB = 'ielts-daily-articles', STORE = 'files', MB = 1048576;

  // ---------- this browser's storage ----------
  let dbP = null;
  const db = () => dbP || (dbP = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbP = null; rej(r.error); };
  }));
  const tx = (mode, fn) => db().then(d => new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage is full'));
  }));
  const held = {};                 // files that the storage had no room for: they are here until the page is closed
  const get = async key => held[key] || tx('readonly', st => st.get(key));
  const put = files => tx('readwrite', st => { files.forEach(([k, v]) => st.put(v, k)); });
  const drop = keys => tx('readwrite', st => { keys.forEach(k => { delete held[k]; st.delete(k); }); });
  const allKeys = () => tx('readonly', st => st.getAllKeys()).then(ks => ks.concat(Object.keys(held)));
  const wipe = () => { Object.keys(held).forEach(k => delete held[k]); return tx('readwrite', st => { st.clear(); }); };
  const isOf = (id, key) => String(key).startsWith(id + '/');

  // ---------- the list on this device: { at, list }, or null ----------
  // at: when the pack was added (0: before the sync knew about articles)
  const nameOf = a => a.id + '-' + a.v, names = list => list.map(nameOf), coversOf = list => 'covers-' + Pack.nameOf(names(list).join());
  async function here() {
    let list = null;
    try { list = JSON.parse(await get('index.json')); } catch (e) { list = null; }
    if (!Array.isArray(list)) return null;
    if (list.some(a => !a.v)) {
      // an article's version comes from the sizes of its pages: the same pack added on two devices is the same there
      for (const a of list) {
        const sizes = [];
        for (let i = 1; i <= a.pages; i++) sizes.push(((await get(a.id + '/' + i + '.webp')) || {}).size || 0);
        a.v = Pack.nameOf(a.id + ' ' + sizes.join()); a.size = sizes.reduce((x, y) => x + y, 0);
      }
      await put([['index.json', JSON.stringify(list)]]);
    }
    return { list, at: ((await get('shelf')) || {}).at || 0 };
  }
  // what is known about the sync: { at, code, sent, gone }. gone: files of an older pack that are still to be deleted there
  const known = async code => { const s = (await get('shelf')) || {}; return { sent: new Set(s.code === code ? s.sent : []), gone: (s.code === code && s.gone) || [], noted: s.noted || 0 }; };
  const note = async (at, code, sent, gone) => put([['shelf', { at, code, sent: Array.from(sent), gone: gone || (await known(code)).gone, noted: Date.now() }]]);

  // ---------- several files in one: a line with their names, sizes and kinds, then the files. Texts are packed ----------
  async function join(paths) {
    const head = [], parts = [];
    for (const p of paths) {
      const f = await get(p), text = typeof f === 'string', b = !f ? null : !text ? f : new Blob([Pack.can ? await Pack.zip(f) : f]);
      if (!b) return null;                                                 // (not all of them are on this device)
      head.push([p, b.size, text ? (Pack.can ? 'gz' : 'text') : b.type || 'image/webp']); parts.push(b);
    }
    return new Blob([JSON.stringify(head), '\n'].concat(parts));
  }
  async function apart(file) {
    const all = new Uint8Array(await file.arrayBuffer()), end = all.indexOf(10), text = b => new TextDecoder().decode(b);
    let at = end + 1;
    return JSON.parse(text(all.subarray(0, end))).map(([path, size, kind]) => {
      const b = all.slice(at, at += size);
      if (b.length !== size) throw new Error('It did not arrive in one piece. Try again');
      return [path, kind === 'gz' ? Pack.unzip(b) : kind === 'text' ? text(b) : new Blob([b], { type: kind })];
    });
  }
  const filesOf = a => ['text.json', 'cover.webp'].concat(Array.from({ length: a.pages }, (_, i) => (i + 1) + '.webp')).map(f => a.id + '/' + f);

  // ---------- the sync ----------
  // for the page (App.shelf.state). done: the sync code that has all the articles of this device, as far as is known
  const state = { left: 0, error: '', old: false, empty: false, done: '' };
  const tell = more => { Object.assign(state, more); window.dispatchEvent(new Event('shelf')); };
  const pause = ms => new Promise(r => setTimeout(r, ms));
  // busy, or too many at once: it is asked again a little later
  async function insist(ask) {
    for (const s of [2, 8, 25, 30, 0]) {
      try { return await ask(); } catch (e) { if (!s || !(e.status === 429 || e.status === 503)) throw e; }
      await pause(s * 1000);
    }
  }
  const several = (jobs, n) => Promise.all(Array.from({ length: n }, async () => { while (jobs.length) await jobs.shift()(); }));
  async function index(code) {
    const f = await App.ai.loadFile(code, 'index');
    try { const o = f && JSON.parse(await f.text()); return o && Array.isArray(o.list) && o.at ? { at: o.at, list: o.list, sent: o.sent || [] } : null; } catch (e) { return null; }
  }
  const saveIndex = (code, my, sent) => insist(() => App.ai.saveFile(code, 'index', new Blob([JSON.stringify({ at: my.at, list: my.list, sent: Array.from(sent) })])));

  // Compares the list here with the one in the sync; afterwards this device has the newest. → what is still to be sent
  let looked = 0;
  async function look(code) {
    const theirs = await index(code); looked = Date.now();
    const old = await here(), { sent, gone, noted } = await known(code);
    let my = old;
    if (theirs && old && !old.at) {
      // a pack from before the articles were synced: what the other one doesn't have is added to it, so nothing is lost
      const more = old.list.filter(a => !theirs.list.some(b => b.id === a.id));
      my = { list: theirs.list.concat(more), at: more.length ? Date.now() : theirs.at };
    } else if (theirs && (!old || theirs.at > old.at || String(names(theirs.list)) === String(names(old.list)))) my = { list: theirs.list, at: theirs.at };
    else if (old) my = { list: old.list, at: old.at || Date.now() };
    if (!my) return null;
    // Another device has begun anew, or the storage is empty. (Cloudflare may still say "empty" a minute after the first save.)
    if (theirs ? !old || theirs.at > old.at : Date.now() - noted > 600000) sent.clear();
    if (theirs) theirs.sent.forEach(n => sent.add(n));
    const now = new Set(names(my.list).concat(coversOf(my.list))), away = new Set(gone.concat(Array.from(sent)).filter(n => !now.has(n)));
    away.forEach(n => sent.delete(n));
    const changed = !old || String(names(my.list)) !== String(names(old.list));
    if (changed && old) {
      const other = old.list.filter(a => !names(my.list).includes(nameOf(a))), keys = await allKeys();
      await drop(keys.filter(k => other.some(a => isOf(a.id, k))));
    }
    if (changed) await put([['index.json', JSON.stringify(my.list)]]);
    await note(my.at, code, sent, Array.from(away));
    return { my, sent, gone: Array.from(away), changed, news: !theirs || theirs.at < my.at };
  }
  // Sends what the sync doesn't have yet: first the list, so the other devices can show it, then today's article, then the rest
  async function send(code, { my, sent, gone, news }) {
    const keys = new Set(await allKeys()), covers = coversOf(my.list), same = () => App.sync.on() && S().syncCode === code;
    const first = ((App.state.reading || {}).days || {})[App.today()];
    const todo = my.list.filter(a => !sent.has(nameOf(a)) && keys.has(a.id + '/text.json')).sort((a, b) => (b.id === first) - (a.id === first));
    const coverFiles = my.list.map(a => a.id + '/cover.webp'), withCovers = my.list.length && !sent.has(covers) && coverFiles.every(k => keys.has(k));
    tell({ left: todo.length });
    if (news) await saveIndex(code, my, sent);
    let since = 0;
    const one = (name, paths) => async () => {
      if (!same() || state.stop) return;
      const f = await join(paths);
      if (f) { await insist(() => App.ai.saveFile(code, name, f)); sent.add(name); since++; await note(my.at, code, sent); }
      if (name !== covers) tell({ left: state.left - 1 });
      if (since >= 20) { since = 0; await saveIndex(code, my, sent); }
    };
    await several((withCovers ? [one(covers, coverFiles)] : []).concat(todo.map(a => one(nameOf(a), filesOf(a)))), 2);
    if (!same() || state.stop) return;
    if (since) { await pause(1100); await saveIndex(code, my, sent); }     // (a file can be saved once a second)
    if (gone.length) { await several(gone.map(n => () => insist(() => App.ai.saveFile(code, n, null))), 3); await note(my.at, code, sent, []); }
  }
  // one after the other in this window, and only one window sends
  let line = Promise.resolve();
  const inLine = job => { const p = line.then(job); line = p.catch(() => {}); return p; };
  const instead = job => { state.stop = true; state.done = ''; return inLine(job); };       // (what is being sent stops first)
  const alone = job => navigator.locks ? navigator.locks.request('ielts-articles', { ifAvailable: true }, l => l ? job() : null) : job();
  const failed = e => tell({ error: e.old ? '' : e.message, old: !!e.old, left: 0, done: '' });

  let last = 0;
  // the whole exchange. → true when the list here has changed
  const meet = () => inLine(() => alone(async () => {
    if (!App.sync.on()) return false;
    const code = S().syncCode;
    last = Date.now(); state.stop = false;
    try {
      const x = await look(code);
      tell({ error: '', old: false, empty: !x || !x.my.list.length });
      if (!x) return false;
      if (x.changed) await App.shelf.onNews();
      await send(code, x);
      tell({ left: 0, done: state.stop ? '' : code });
      return x.changed;
    } catch (e) { failed(e); return false; }
  }));

  const coming = {};
  const once = (key, job) => coming[key] || (coming[key] = job().finally(() => { delete coming[key]; }));
  // Fetches a file of the sync and puts what is in it on this device
  async function fetchTo(name) {
    if (!App.sync.on()) throw new Error('It is not on this device. Turn on the sync in Settings to get it from your other device');
    const code = S().syncCode;
    let f;
    try { f = await insist(() => App.ai.loadFile(code, name)); } catch (e) { throw new Error(e.status === 0 ? 'It is not on this device yet, so opening it needs the internet' : e.message); }
    if (!f) throw new Error('It is still on its way from your other device. Open the site there and keep it open for a few minutes');
    const files = await apart(f);
    await put(files).catch(() => files.forEach(([k, v]) => { held[k] = v; }));
    const { sent } = await known(code); sent.add(name);
    await note(((await get('shelf')) || {}).at || 0, code, sent);
  }

  App.shelf = {
    state,
    onNews: async () => {},                    // (js/views/articles.js: the list has changed)
    get, put,
    async list() { const t = await get('index.json'); return t ? JSON.parse(t) : null; },
    // how many articles are on this device, and how many megabytes the others are
    async count(list) {
      const keys = new Set(await allKeys()), away = list.filter(a => !keys.has(a.id + '/text.json'));
      return { here: list.length - away.length, away, mb: Math.max(1, Math.round(away.reduce((n, a) => n + (a.size || 0), 0) / MB)) };
    },
    // puts an article on this device, unless it is there already
    bring: a => once(a.id, async () => { if (!(await get(a.id + '/text.json'))) await fetchTo(nameOf(a)); }),
    bringCovers: list => once('covers', () => fetchTo(coversOf(list))),
    // a device without articles asks the sync for the list, but doesn't wait for it forever
    ask: () => App.sync.on() && Date.now() - looked > 5000 ? Promise.race([inLine(async () => {
      try { const x = await look(S().syncCode); tell({ error: '', old: false, empty: !x || !x.my.list.length }); } catch (e) { failed(e); }
    }), pause(12000)]) : Promise.resolve(),
    meet,
    // a new pack replaces the articles here: fill() puts its files in and gives its list, which goes in last, so a pack that
    // stops half-way is not taken for a whole one
    replace: fill => instead(async () => {
      const was = await get('shelf');
      await wipe();
      const list = await fill();
      await put([['index.json', JSON.stringify(list)], ['shelf', Object.assign({ sent: [] }, was, { at: Date.now() })]]);
      await here();
    }),
    // takes the articles off this device (alone), or off all synced devices
    remove: alone => instead(async () => {
      if (alone) return wipe();
      const code = S().syncCode, theirs = await index(code), at = Date.now();
      await saveIndex(code, { at, list: [] }, []);
      await wipe(); await put([['index.json', '[]']]); await note(at, code, [], []);
      if (theirs) await several(theirs.sent.map(n => () => insist(() => App.ai.saveFile(code, n, null)).catch(() => {})), 3);
    }),
    several, insist
  };

  // a few seconds after the page has opened, then when you come back to it (every two minutes while something is missing)
  const look2 = () => {
    if (document.visibilityState !== 'visible' || !App.sync.on() || !App.articles || App.articles.source() === 'site') return;
    if (Date.now() - last > (state.error || state.empty ? 110000 : 1800000)) meet();
  };
  setTimeout(look2, 5000);
  setInterval(look2, 120000);
  document.addEventListener('visibilitychange', look2);
  window.addEventListener('focus', look2);
})();
