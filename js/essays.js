// The essay file: band 9 essays to learn from, and weak essays and reports to rewrite, with the charts of the reports.
// Other people wrote them, so they don't come with the site: the file (.zip) is added once in Settings, is kept in this
// browser's storage (IndexedDB), and with the sync on it goes to the other devices. The tasks are in js/views/extra.js.
//
// The file:      essays.json { kind: 'ielts-essays', nine: [{ id, title, question, text, by, date, url }],
//                weak: [{ id, task, title, band, question, text, chart?, data? }] } and the charts
// In the sync, under your sync code:
//   essays        { at, v }: when it was added (the newest counts) and which one it is ('' = removed)
//   essays-<v>    the file as it is
(function () {
  const App = window.App, Pack = window.Pack, esc = App.esc, S = () => App.state.settings;
  const DB = 'ielts-daily-essays', STORE = 'files', KIND = 'ielts-essays';
  const T1 = '\n\nWrite at least 150 words.';
  const T2 = '\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words.';

  // ---------- this browser's storage: 'file' (the zip) and 'about' { at, v, code, noted } ----------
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
    t.onerror = t.onabort = () => rej(t.error || new Error('Storage is full'));
  }));
  const get = key => tx('readonly', st => st.get(key));
  const put = files => tx('readwrite', st => { Object.keys(files).forEach(k => { if (files[k] == null) st.delete(k); else st.put(files[k], k); }); });

  // ---------- what is in the file ----------
  let data = null, pics = {}, v = '', readyP = null, loaded = false;
  const NOT = 'This is not the essay file (no essays.json inside)';
  const text = x => typeof x === 'string' && x.trim();
  const good = (x, more) => x && /^[\w-]{1,40}$/.test(x.id) && [x.title, x.question, x.text].concat(more || []).every(text);
  async function open(file) {
    const entries = await App.zip.entries(file), e = entries.find(x => /(^|\/)essays\.json$/.test(x.name));
    if (!e) throw new Error(NOT);
    let o = null;
    const raw = await (await App.zip.blob(file, e, 'application/json')).text();
    try { o = JSON.parse(raw); } catch (err) { o = null; }
    if (!o || o.kind !== KIND || !Array.isArray(o.nine) || !Array.isArray(o.weak)) throw new Error(NOT);
    const out = { nine: o.nine.filter(x => good(x, [x.by])), weak: o.weak.filter(x => good(x) && (x.task === 1 || x.task === 2)) }, charts = {};
    const root = e.name.slice(0, e.name.length - 'essays.json'.length);
    for (const x of out.weak) {
      const c = x.chart && entries.find(y => y.name === root + x.chart);
      if (c) charts[x.id] = await App.zip.blob(file, c, 'image/webp');
    }
    out.weak = out.weak.filter(x => x.task === 2 || charts[x.id]);           // (a report without its chart can't be rewritten)
    if (!out.nine.length && !out.weak.length) throw new Error(NOT);
    return { data: out, charts, v: Pack.nameOf(raw + file.size) };
  }
  const use = x => {
    Object.values(pics).forEach(u => URL.revokeObjectURL(u));
    pics = {}; data = x && x.data; v = x ? x.v : '';
    if (x) Object.keys(x.charts).forEach(id => { pics[id] = URL.createObjectURL(x.charts[id]); });
  };
  // the file that is on this device. → true when it is another one than before
  async function load() {
    const was = v, f = await get('file').catch(() => null);
    use(f ? await open(f).catch(() => null) : null);
    return v !== was;
  }

  // ---------- the sync ----------
  const state = { busy: false, error: '', old: false, done: '' };
  const tell = more => { Object.assign(state, more); window.dispatchEvent(new Event('essays')); };
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const ask = job => App.shelf.insist(job);
  const loadNote = async code => {
    const f = await ask(() => App.ai.loadFile(code, 'essays'));
    try { const o = f && JSON.parse(await f.text()); return o && o.at ? { at: o.at, v: String(o.v || '') } : null; } catch (e) { return null; }
  };
  const saveNote = (code, o) => ask(() => App.ai.saveFile(code, 'essays', new Blob([JSON.stringify({ at: o.at, v: o.v })])));
  let line = Promise.resolve(), last = 0;
  const inLine = job => { const p = line.then(job); line = p.catch(() => {}); return p; };
  const alone = job => navigator.locks ? navigator.locks.request('ielts-essays', { ifAvailable: true }, l => l ? job() : false) : job();

  // Compares this device with the sync: the newest file goes to where it is missing. → true when the one here has changed
  async function exchange() {
    const code = S().syncCode, my = await get('about').catch(() => null), theirs = await loadNote(code);
    const about = o => put({ about: Object.assign({}, o, { code, noted: Date.now() }) });
    if (theirs && (!my || theirs.at > my.at)) {
      if (theirs.v && !(my && my.v === theirs.v)) {
        const f = await ask(() => App.ai.loadFile(code, 'essays-' + theirs.v));
        if (!f) throw new Error('The essays are still on their way from your other device');
        await put({ file: f });
      } else if (!theirs.v) await put({ file: null });
      await about(theirs);
      return load();
    }
    // (Cloudflare may still say "nothing" for a minute after the first save)
    const sent = my && my.code === code && (theirs ? theirs.at === my.at : Date.now() - my.noted < 600000);
    if (!my || sent) return false;
    if (my.v && !(theirs && theirs.v === my.v)) await ask(async () => App.ai.saveFile(code, 'essays-' + my.v, await get('file')));
    await saveNote(code, my);
    await about(my);
    if (theirs && theirs.v && theirs.v !== my.v) await ask(() => App.ai.saveFile(code, 'essays-' + theirs.v, null)).catch(() => {});
    return false;
  }
  const meet = () => inLine(() => alone(async () => {
    if (!App.sync.on() || !App.ai.url()) return false;
    const code = S().syncCode;
    last = Date.now();
    tell({ busy: true });
    try { const news = await exchange(); tell({ busy: false, error: '', old: false, done: code }); return news; }
    catch (e) { tell({ busy: false, error: e.old ? '' : e.message, old: !!e.old, done: '' }); return false; }
  }));

  // ---------- for the site ----------
  const find = (list, id) => (data ? data[list] : []).find(x => x.id === id) || null;
  App.essays = {
    state,
    get loaded() { return loaded; },
    // the file on this device; without one, the sync is asked first (but not waited for forever)
    ready() {
      return readyP || (readyP = (async () => {
        await load().catch(() => {});
        if (!data && App.sync.on() && !(await get('about').catch(() => null))) await Promise.race([meet(), pause(12000)]);
        loaded = true;
      })());
    },
    has: () => !!data,
    nine: () => data ? data.nine : [],
    weak: task => data ? data.weak.filter(x => !task || x.task === task) : [],
    byId: id => find('nine', id) || find('weak', id),
    isMine: entries => entries.some(e => /(^|\/)essays\.json$/.test(e.name)),
    // A new file takes the place of the old one
    import: file => inLine(async () => {
      const x = await open(file);
      await put({ file: new Blob([await file.arrayBuffer()], { type: 'application/zip' }), about: { at: Date.now(), v: x.v } });
      use(x); loaded = true;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      tell({ done: '' });
      return { nine: x.data.nine.length, weak: x.data.weak.length };
    }).then(n => { meet(); return n; }),
    // off this device, and with the sync on off the other ones too
    remove: async () => {
      await inLine(async () => { await put({ file: null, about: App.sync.on() ? { at: Date.now(), v: '' } : null }); use(null); tell({ done: '' }); });
      await meet();
    },
    meet
  };

  // The texts as tests, so the pages for writing and speaking can open them: #/test/rw-<id> (rewrite a weak text) and
  // #/test/b9-<id> (a talk on the question of a band 9 essay). On a device without the file, a try still knows its task.
  App.essayTest = id => {
    const m = /^(rw|b9)-([\w-]{1,40})$/.exec(String(id || ''));
    if (!m) return null;
    const x = find(m[1] === 'rw' ? 'weak' : 'nine', m[2]);
    if (!x) {
      const a = Object.values(App.state.attempts).find(y => y.testId === id && y.test);
      return a ? Object.assign({ id, gone: true }, a.test) : null;
    }
    if (m[1] === 'b9') return { id, skill: 'speaking', part: 2, extra: 'nine', title: x.title, cueCard: { topic: x.question.replace(/\s+/g, ' '), points: [] }, questions: [], seconds: 120, words: 'b9:' + x.id };
    const t1 = x.task === 1;
    return Object.assign({ id, skill: 'writing', extra: 'rw', task: x.task, title: x.title, prompt: x.question.trim() + (t1 ? T1 : T2), weak: x.text, minutes: t1 ? 20 : 40 }, t1 ? { image: pics[x.id], chartData: x.data || '' } : {});
  };
  // what a try keeps of it: the task, for its page and for marking it again (not the text, and not the picture)
  App.essayTest.copy = t => {
    const out = {};
    ['skill', 'part', 'extra', 'task', 'title', 'prompt', 'chartData', 'cueCard', 'questions', 'seconds', 'minutes', 'words'].forEach(k => { if (t[k] !== undefined) out[k] = t[k]; });
    return out;
  };

  // ---------- Settings: the essay file ----------
  const count = () => { const n = data.nine.length, w = data.weak.length; return n + ' band 9 essay' + (n === 1 ? '' : 's') + ' and ' + w + ' weak text' + (w === 1 ? '' : 's') + ' to rewrite'; };
  function inner() {
    const pick = '<label class="btn small ghost">Choose the essay file (.zip)<input type="file" id="essFile" accept=".zip,application/zip" hidden></label><p class="small muted" id="essState" role="status"></p>';
    const on = App.sync.on(), bad = state.old ? 'The AI checker is an older version: it can’t pass the essays on. Redeploy it.' : state.error ? state.error + '. It is tried again in two minutes.' : '';
    if (!loaded) return '<div class="loading"><span class="spinner"></span></div>';
    if (!data) return '<p class="small muted">For the two extra tasks on Today: weak texts to rewrite with words from your word bank, and band 9 essays to take new words from. ' +
      (on ? 'Add the file once, and it comes to your other devices too.' : 'You add the file once.') + '</p>' + (bad && on ? '<p class="small warnc">' + esc(bad) + '</p>' : '') + pick;
    return '<p class="small">' + count() + (!on ? '. They are saved on this device. Turn on the sync above and they come to your other devices too.' : bad ? '. <span class="warnc">' + esc(bad) + '</span>'
      : state.done === S().syncCode ? ', on this device and in your sync.' : '. <span class="spinner"></span> Passing them on to your other devices…') + '</p>' +
      '<div class="row wrap"><button class="link small danger" id="essRemove">Remove them from ' + (on ? 'all my devices' : 'this device') + '</button></div><p class="small muted">To replace them, choose a new file:</p>' + pick;
  }
  App.essays.settingsHTML = () => '<section class="card" id="essCard"><h2>Essays</h2><div id="essBox">' + inner() + '</div></section>';
  App.essays.wireSettings = el => {
    let adding = false;
    const draw = () => {
      const box = App.$('#essBox', el);
      if (!box || adding) return;
      box.innerHTML = inner();
      const inp = App.$('#essFile', box), rm = App.$('#essRemove', box);
      if (inp) inp.onchange = async () => { if (inp.files[0]) { adding = true; await App.addZip(inp.files[0], App.$('#essState', box)); adding = false; } };
      if (rm) rm.onclick = async () => {
        if (!confirm((App.sync.on() ? 'Remove the essays from all your synced devices?' : 'Remove the essays from this device?') + ' What you wrote and said stays in your progress.')) return;
        rm.disabled = true;
        await App.essays.remove().catch(e => App.toast('Could not remove them: ' + e.message));
        draw();
      };
    };
    window.addEventListener('essays', draw);
    App.onLeave(() => window.removeEventListener('essays', draw));
    App.essays.ready().then(draw);
    if (App.sync.on() && state.done !== S().syncCode) App.essays.ready().then(meet);
    draw();
  };
  // A .zip chosen in Settings: the essay file and the article pack each go to their own place, whichever button was used
  App.addZip = async (f, say) => {
    say.textContent = 'Opening ' + f.name + '…';
    try {
      const entries = await App.zip.entries(f);
      if (App.essays.isMine(entries)) { const n = await App.essays.import(f); App.toast(n.nine + n.weak + ' essays and reports added'); }
      else {
        if (!App.articles.isPack(entries)) throw new Error('This is not the essay file or the article pack');
        const n = await App.articles.importPack(f, (d, t) => { say.textContent = 'Saving on this device… ' + Math.round(d / t * 100) + '%'; });
        App.toast(n + ' articles added');
      }
      App.render();
    } catch (e) { say.innerHTML = '<span class="warnc">' + esc(e.message) + '</span>'; }
  };

  // ---------- a few seconds after the page has opened, and when you come back to it ----------
  const news = () => { if (/^#\/(today)?$/.test(App.currentHash || '') && !App.guardText() && !App.stays()) App.render(); };
  const look = async () => {
    if (document.visibilityState !== 'visible') return;
    await App.essays.ready();
    // (another window may have added or removed the file)
    const about = await get('about').catch(() => null);
    if (((about && about.v) || '') !== v && !state.busy && (await load())) { tell(); news(); }
    if (App.sync.on() && Date.now() - last > (state.error || !data ? 110000 : 1800000) && (await meet())) news();
  };
  setTimeout(look, 7000);
  setInterval(look, 120000);
  document.addEventListener('visibilitychange', look);
  window.addEventListener('focus', look);
})();
