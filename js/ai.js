// Talks to the Cloudflare worker: AI checks of Writing and Speaking, the Constructor's AI help, and sync between devices.
(function () {
  const App = window.App;
  // Something the worker may be able to do. It is asked once per page (one answer for all these questions); after a "no"
  // again a minute later, so a new worker is noticed. → true, false, or null when it couldn't be reached
  // (fresh: ask again now after a "no")
  let last = null;                   // r: the worker's own answer, null when it couldn't be reached
  const able = test => async fresh => {
    if (!App.ai.url()) return null;
    if (!last || (!(last.r && test(last.r)) && (fresh || last.r === null || Date.now() - last.at > 60000))) {
      const h = last = { at: Date.now() };
      h.ask = App.ai.status().then(r => (h.r = r && r.ok ? r : null));
    }
    const r = await last.ask;
    return r && test(r);
  };
  App.ai = {
    url() { return (App.state.settings.aiUrl || (window.IELTS_CONFIG || {}).AI_URL || '').replace(/\/+$/, ''); },
    // (2 = it proves that it listened; the first version that listened could copy the browser's text instead)
    listens: status => !!status && Number(status.hears) >= 2,
    // Can the worker listen to a recording? (one from before 2026-12-22b only reads the transcript)
    hears: able(status => App.ai.listens(status)),
    // Does it count the good words and the kinds of grammar in an answer? (since 2026-12-26a) Does it also tell small slips
    // from big mistakes, so that its marks are fair? (since 2026-12-26c) Does it sort the mistakes of an essay into the four
    // criteria (spelling: Lexical Resource), each with its severity? (since 2026-12-26d)
    tallies: status => !!status && Number(status.counts) >= 1,
    weighs: status => !!status && Number(status.counts) >= 2,
    sorts: status => !!status && Number(status.counts) >= 3,
    steps: status => !!status && Number(status.steps) >= 1,
    // Does it keep the articles for your other devices? (since 2026-12-31a)
    keeps: status => !!status && Number(status.files) >= 1,
    fair: able(status => App.ai.weighs(status)),
    exact: able(status => App.ai.sorts(status)),
    stepwise: able(status => App.ai.steps(status)),
    // sound: a recording to listen to (base64 of a WAV). It goes after the JSON, on its own line, so the worker can pass it
    // on without unpacking it.
    async call(body, seconds, sound) {
      const url = App.ai.url();
      if (!url) throw new Error('The AI checker is not set up. Add its address in Settings');
      const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), (seconds || 120) * 1000);
      let res;
      try {
        res = await fetch(url + '/', { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': sound ? 'text/plain' : 'application/json' }, body: JSON.stringify(body) + (sound ? '\n' + sound : '') });
      } catch (e) {
        throw new Error(e.name === 'AbortError' ? 'The AI took too long. Try again in a minute' : 'Could not reach the AI checker (check the internet, or the address in Settings)');
      } finally { clearTimeout(timer); }
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data) throw Object.assign(new Error((data && data.error) || ('The AI checker answered ' + res.status)), { answered: res.status === 502 || res.status === 429 });
      return data;
    },
    // The files of the sync (js/shelf.js), under your sync code: a file is saved as it is; no file (null) deletes the one there
    saveFile: (code, name, file) => files(code, name, file || null),
    // → the file, or null when there is none
    loadFile: (code, name) => files(code, name),
    async status() {
      const url = App.ai.url();
      if (!url) return { ok: false, error: 'No address' };
      try {
        const res = await fetch(url + '/status');
        return await res.json();
      } catch (e) { return { ok: false, error: 'Could not reach it' }; }
    }
  };

  async function files(code, name, file) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 120000), save = file !== undefined;
    const q = JSON.stringify({ job: save ? 'saveFile' : 'loadFile', code, name });
    try {
      const res = await fetch(App.ai.url() + '/', { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'text/plain' }, body: file ? new Blob([q, '\n', file]) : q });
      if (res.ok) return save ? true : /octet-stream/.test(res.headers.get('Content-Type') || '') ? await res.blob() : null;
      if (res.status === 404 && !save) return null;
      const why = ((await res.json().catch(() => null)) || {}).error || 'The worker answered ' + res.status;
      throw Object.assign(new Error(why), { status: res.status, old: why === 'Unknown job' });
    } catch (e) {
      throw e.status ? e : Object.assign(new Error('There is no connection'), { status: 0 });
    } finally { clearTimeout(timer); }
  }

  // ---------- sync: your whole progress (not voice recordings) saved under your private sync code ----------
  // The main record is what the browser keeps in its main item (js/core.js), packed. Each box is a record of its own, sent
  // once, before the main record that names it. (The free worker has 10 ms for a request. For progress as it is, that ends at
  // about 1 million letters, a few weeks of practice. Like this a request needs about 1 ms, however much there is.)
  // An older page can't read a packed record: it stops with an error, so it never saves its own copy over it.
  const Pack = window.Pack, S = () => App.state.settings;
  const recordOf = (code, name) => code.slice(0, 48) + 'x' + name;          // (the worker takes codes of up to 64 letters)
  const sent = new Set();                                                  // the boxes sent since the page was opened
  // S().knows says which saves are in a copy of your progress, { device: the time of its last one }. So two copies can be
  // compared whatever the clocks say: one has all that the other has, or both have something of their own.
  const has = (a, b) => Object.keys(b).every(d => (a[d] || 0) >= b[d]);
  const knows = () => S().knows || { old: S().syncBase || 0 };             // (syncBase: older pages had one time for all)
  const changed = () => (App.state.updatedAt || 0) > (S().synced || S().syncBase || 0);
  const me = () => S().device || (S().device = 'd' + Math.random().toString(36).slice(2, 8));
  async function read(code) {
    const r = await App.ai.call({ job: 'load', code }, 30);
    if (!r.data) return null;
    const kind = (/^(gz|js):/.exec(r.data) || [])[1], main = JSON.parse(kind === 'gz' ? Pack.unzip(Pack.fromBase64(r.data.slice(3))) : kind ? r.data.slice(3) : r.data), its = (main.settings || {}).knows;
    return { at: r.updatedAt, main, boxes: main.boxes || [], knows: kind && its ? its : Object.assign({}, its, { old: r.updatedAt }) };
  }
  // one after the other: a pull never comes in the middle of a push
  let line = Promise.resolve();
  const inLine = job => {
    const p = line.then(() => App.sync.on() ? job(S().syncCode) : false).then(x => { App.sync.error = ''; return x; }, e => { App.sync.error = e.message; throw e; });
    line = p.catch(() => {});
    return p;
  };
  let timer = null;
  App.sync = {
    on() { return !!(App.state.settings.syncCode && App.ai.url()); },
    newCode() {
      const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, b => abc[b % abc.length]).join('');
    },
    schedule() {
      if (!App.sync.on()) return;
      clearTimeout(timer);
      timer = setTimeout(() => App.sync.push().catch(() => {}), 3000);
    },
    // Saves this device's copy. What the other device saved since the last sync is taken in first, so a device that was
    // left open on an old copy never wipes out what the other one did.
    push: () => inLine(async code => {
      await App.tidy();
      const t = await read(code), there = new Set(t ? t.boxes : []);
      if (t && news(t)) { await take(t, code); await App.tidy(); }
      if (t && !unsaved(t)) { S().lastSync = Date.now(); App.save(true); return; }      // it has everything already
      // (a copy with a hole in it must not replace the synced one)
      if (App.boxes.lost().length) throw new Error('Some older results can’t be read here, so this device doesn’t save its copy. Replace it with the synced copy');
      for (let name; (name = App.boxes.names().find(n => !there.has(n) && !sent.has(recordOf(code, n))));) {
        await App.ai.call({ job: 'save', code: recordOf(code, name), updatedAt: Date.now(), data: 'gz:' + App.boxes.base64(name) }, 60);
        sent.add(recordOf(code, name));
      }
      if (S().syncCode !== code) return;
      const was = App.state.updatedAt || 0, at = App.state.updatedAt = Math.max(Date.now(), (t ? t.at : 0) + 1, was);
      const now = { synced: at, knows: Object.assign({}, knows(), { [me()]: at }), syncBase: undefined }, text = App.boxes.text(Object.assign({}, S(), now));
      await App.ai.call({ job: 'save', code, updatedAt: at, data: Pack.can ? 'gz:' + Pack.toBase64(await Pack.zip(text)) : 'js:' + text }, 60);
      Object.assign(S(), now, { lastSync: Date.now() });
      // (Another window may have saved meanwhile, and its copy came in here with an older time. A change that came with it is
      // not in what was sent, so it still has to go.)
      const more = App.boxes.arrived() > was;
      App.state.updatedAt = Math.max(at, App.state.updatedAt || 0) + (more ? 1 : 0);
      if (more) App.sync.schedule();
      App.save(true);
    }),
    // Takes the saved copy when it has something this device doesn't know: as it is when this device has nothing of its
    // own, merged with this device's copy when it has. force = take it as it is. → true when something was taken
    pull: force => inLine(async code => {
      const t = await read(code), some = !!t && (!!force || news(t));
      if (some) await take(t, code, force);
      if (!t || unsaved(t)) App.sync.schedule();
      return some;
    })
  };
  // is there something in the synced copy t that this device doesn't have? (also: a box that can't be read here)
  const news = t => !has(knows(), t.knows) || App.boxes.lost().some(n => t.boxes.includes(n));
  // and the other way round? (also: a save of this device that another one, made at the same moment, has replaced)
  const unsaved = t => changed() || !has(t.knows, knows());
  // the synced copy t → this device (as it is, or merged with this device's copy); this device keeps its AI address, its
  // sync code and any test it has not finished yet
  async function take(t, code, force) {
    for (const name of App.boxes.lacks(t.boxes)) {
      const r = await App.ai.call({ job: 'load', code: recordOf(code, name) }, 60);
      if (!r.data || !App.boxes.put(name, r.data.slice(3))) throw new Error('Not all of the other device’s progress is there yet. It is tried again in two minutes');
    }
    if (S().syncCode !== code) return;
    const merge = !force && unsaved(t), from = App.boxes.open(t.main), mine = App.state, theirs = from.state;
    let next = theirs, all = t.knows;
    if (merge) {
      next = App.mergeStates(mine, theirs);
      next.updatedAt++;                                                    // (it has to be saved in the sync)
      all = App.newest(knows(), t.knows);
    } else {
      next.attempts = next.attempts || {};
      Object.values(mine.attempts || {}).forEach(a => { if (!a.finishedAt && !next.attempts[a.id]) next.attempts[a.id] = a; });
    }
    next.settings = Object.assign({}, merge ? mine.settings : theirs.settings, { aiUrl: mine.settings.aiUrl, syncCode: code, device: me(), lastSync: Date.now(), synced: t.at, knows: all });
    delete next.settings.syncBase;
    App.replaceState(next, from);
  }
  // coming back to the tab or window, and every 2 minutes while it is open: fetch what the other device saved
  let lastPull = 0;
  const pullNow = () => {
    if (document.visibilityState !== 'visible' || !App.sync.on() || App.guardText() || Date.now() - lastPull < 20000) return;
    lastPull = Date.now();
    App.sync.pull().then(changed => { if (changed && !App.guardText() && !App.stays()) App.render(); }).catch(() => {});
  };
  document.addEventListener('visibilitychange', pullNow);
  window.addEventListener('focus', pullNow);
  setInterval(pullNow, 120000);
})();
