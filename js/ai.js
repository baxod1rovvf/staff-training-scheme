// Talks to the Cloudflare worker: AI checks of Writing and Speaking, the Constructor's AI help, and sync between devices.
(function () {
  const App = window.App;
  App.ai = {
    url() { return (App.state.settings.aiUrl || (window.IELTS_CONFIG || {}).AI_URL || '').replace(/\/+$/, ''); },
    async call(body, seconds) {
      const url = App.ai.url();
      if (!url) throw new Error('The AI checker is not set up — add its address in Settings');
      const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), (seconds || 120) * 1000);
      let res;
      try {
        res = await fetch(url + '/', { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      } catch (e) {
        throw new Error(e.name === 'AbortError' ? 'The AI took too long — try again in a minute' : 'Could not reach the AI checker (check the internet, or the address in Settings)');
      } finally { clearTimeout(timer); }
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data) throw new Error((data && data.error) || ('The AI checker answered ' + res.status));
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
    async push() {
      if (!App.sync.on() || busy) return;
      busy = true;
      try {
        const s = App.state;
        await App.ai.call({ job: 'save', code: s.settings.syncCode, updatedAt: s.updatedAt, data: JSON.stringify(s) }, 30);
        s.settings.lastSync = Date.now();
        App.save(true);
        App.sync.error = '';
      } catch (e) { App.sync.error = e.message; throw e; }
      finally { busy = false; }
    },
    // Takes the saved copy when it is newer than this device's. → true when something changed
    async pull(force) {
      if (!App.sync.on()) return false;
      try {
        const r = await App.ai.call({ job: 'load', code: App.state.settings.syncCode }, 30);
        App.sync.error = '';
        if (r.data && (force || r.updatedAt > (App.state.updatedAt || 0))) {
          const theirs = JSON.parse(r.data), mine = App.state.settings;
          theirs.settings = Object.assign({}, theirs.settings, { aiUrl: mine.aiUrl, syncCode: mine.syncCode, lastSync: Date.now() });
          App.replaceState(theirs);
          return true;
        }
        if (!r.data || r.updatedAt < (App.state.updatedAt || 0)) App.sync.schedule();
        return false;
      } catch (e) { App.sync.error = e.message; throw e; }
    }
  };
  // coming back to the tab or window, and every 2 minutes while it is open: fetch what the other device saved
  let lastPull = 0;
  const pullNow = () => {
    if (document.visibilityState !== 'visible' || !App.sync.on() || App.guardText() || Date.now() - lastPull < 20000) return;
    lastPull = Date.now();
    App.sync.pull().then(changed => { if (changed && !App.guardText()) App.render(); }).catch(() => {});
  };
  document.addEventListener('visibilitychange', pullNow);
  window.addEventListener('focus', pullNow);
  setInterval(pullNow, 120000);
})();
