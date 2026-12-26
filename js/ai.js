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
    // from big mistakes, so that its marks are fair? (since 2026-12-26c)
    tallies: status => !!status && Number(status.counts) >= 1,
    weighs: status => !!status && Number(status.counts) >= 2,
    fair: able(status => App.ai.weighs(status)),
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
    async status() {
      const url = App.ai.url();
      if (!url) return { ok: false, error: 'No address' };
      try {
        const res = await fetch(url + '/status');
        return await res.json();
      } catch (e) { return { ok: false, error: 'Could not reach it' }; }
    }
  };

  // ---------- sync: your whole progress (not voice recordings) saved under your private sync code ----------
  let timer = null, busy = false;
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
    // Saves this device's copy. If the other device saved since this one last synced (syncBase), its new things are
    // taken in first — so a device that was left open on an old copy never wipes out what the other one did.
    async push() {
      if (!App.sync.on() || busy) return;
      busy = true;
      try {
        const code = App.state.settings.syncCode;
        const r = await App.ai.call({ job: 'load', code }, 30);
        if (r.data && r.updatedAt > (App.state.settings.syncBase || 0)) take(r, true);
        const at = Math.max(Date.now(), (r.updatedAt || 0) + 1);
        App.state.updatedAt = at;
        await App.ai.call({ job: 'save', code, updatedAt: at, data: JSON.stringify(App.state) }, 30);
        Object.assign(App.state.settings, { lastSync: Date.now(), syncBase: at });
        App.save(true);
        App.sync.error = '';
      } catch (e) { App.sync.error = e.message; throw e; }
      finally { busy = false; }
    },
    // Takes the saved copy when the other device saved since this one last synced: as it is when this device has
    // nothing new, merged with this device's copy when both have. force = take it as it is. → true when something changed
    async pull(force) {
      if (!App.sync.on()) return false;
      try {
        const r = await App.ai.call({ job: 'load', code: App.state.settings.syncCode }, 30);
        App.sync.error = '';
        const base = App.state.settings.syncBase || 0, mineNew = (App.state.updatedAt || 0) > base;
        if (r.data && (force || r.updatedAt > base)) {
          take(r, !force && mineNew);
          if (!force && mineNew) App.sync.schedule();
          return true;
        }
        if (!r.data || mineNew) App.sync.schedule();
        return false;
      } catch (e) { App.sync.error = e.message; throw e; }
    }
  };
  // the synced copy r → this device (merged with this device's copy, or as it is); this device keeps its AI address,
  // its sync code and any test it has not finished yet
  function take(r, merge) {
    const theirs = JSON.parse(r.data), mine = App.state, keep = { aiUrl: mine.settings.aiUrl, syncCode: mine.settings.syncCode, lastSync: Date.now(), syncBase: r.updatedAt };
    let next;
    if (merge) next = App.mergeStates(mine, theirs);
    else {
      next = theirs;
      next.attempts = next.attempts || {};
      Object.values(mine.attempts || {}).forEach(a => { if (!a.finishedAt && !next.attempts[a.id]) next.attempts[a.id] = a; });
    }
    next.settings = Object.assign({}, merge ? mine.settings : theirs.settings, keep);
    App.replaceState(next);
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
