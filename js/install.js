// IELTS Daily as an app: its own icon (the blue "I") on the home screen, dock or desktop, its own window.
// Chrome, Edge and Android offer an Install button; on iPhone, Safari on a Mac and Firefox we show the steps.
// What happened on this device is kept outside your progress, so sync doesn't carry it to your other devices.
(function () {
  const App = window.App;
  const KEY = 'ielts-daily.install';      // { state: 'installed', hint: 'off' }
  const ua = navigator.userAgent;
  let deferred = null;

  const local = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const setLocal = patch => { try { localStorage.setItem(KEY, JSON.stringify(Object.assign(local(), patch))); } catch (e) {} };
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const platform = () =>
    /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios'
      : /Android/.test(ua) ? 'android'
        : /Firefox\//.test(ua) ? 'firefox'
          : /Edg\//.test(ua) ? 'edge'
            : /Safari\//.test(ua) && !/Chrome|Chromium|CriOS/.test(ua) ? 'safari' : 'chrome';

  const STEPS = {
    ios: 'In <b>Safari</b>, tap the <b>Share</b> button (the square with an arrow ↑), scroll down, tap <b>Add to Home Screen</b>, then <b>Add</b>.',
    android: 'Open the browser menu <b>⋮</b> and tap <b>Install app</b> or <b>Add to Home screen</b>.',
    chrome: 'Click the <b>install icon</b> at the right end of the address bar, or open the menu <b>⋮</b> and choose <b>Install IELTS Daily…</b> (in newer Chrome it is under <b>Cast, save and share</b>).',
    edge: 'Open the menu <b>…</b>, then <b>Apps</b> and <b>Install this site as an app</b>.',
    safari: 'In the menu bar choose <b>File</b>, then <b>Add to Dock</b> (macOS Sonoma or newer).',
    firefox: 'Firefox can’t install websites as apps. Open this page in <b>Chrome</b> or <b>Edge</b> to install it with the “I” icon.'
  };

  App.install = {
    standalone,
    platform,
    canPrompt: () => !!deferred,
    // installed from this browser before, or opened as the app right now
    installed: () => standalone() || local().state === 'installed',
    async prompt() {
      if (!deferred) return false;
      const ev = deferred;
      deferred = null;
      ev.prompt();
      const choice = await ev.userChoice.catch(() => null);
      if (choice && choice.outcome === 'accepted') setLocal({ state: 'installed' });
      refresh();
      return !!(choice && choice.outcome === 'accepted');
    },
    hideHint() { setLocal({ hint: 'off' }); refresh(); },
    // the small card on Today (phones mostly): only when there is something to do, and until you say "Not now"
    showHint: () => !App.install.installed() && local().hint !== 'off' && (!!deferred || platform() === 'ios' || platform() === 'android'),
    // the Settings section
    html() {
      let body;
      if (standalone()) body = '<p class="good-line">' + App.tick + ' You’re using the app.</p>';
      else if (deferred) body = '<button class="btn" data-install>Install IELTS Daily</button>';
      else if (local().state === 'installed') body = '<p class="good-line">' + App.tick + ' Installed on this device. Open it from the blue “I” icon.</p><p class="small muted">Removed it? ' + STEPS[platform()] + '</p>';
      else body = '<p>' + STEPS[platform()] + '</p>';
      return '<section class="card install-card"><h2>App on your phone or computer</h2><div class="install-head"><img src="icons/icon-192.png" alt="" width="48" height="48">' +
        '<p class="small muted">Install IELTS Daily and it opens from its own icon (the blue “I”) in its own window, without the browser bar. Pages you have opened before also open without internet (the AI checks and the recordings still need it).</p></div>' + body + '</section>';
    },
    hintHTML() {
      if (!App.install.showHint()) return '';
      return '<section class="card install-hint"><img src="icons/icon-192.png" alt="" width="40" height="40"><div><b>Put IELTS Daily on your home screen</b>' +
        (deferred ? '<p class="small muted">It opens from the blue “I” icon, like an app.</p>' : '<p class="small">' + STEPS[platform()] + '</p>') + '</div>' +
        '<div class="row">' + (deferred ? '<button class="btn small" data-install>Install</button>' : '') + '<button class="link small muted" data-install-hide>Not now</button></div></section>';
    }
  };

  // the button in the top bar (computers): only while the browser offers to install
  function refresh() {
    const b = document.getElementById('installBtn');
    if (b) b.hidden = !deferred || standalone();
    const h = location.hash || '#/today';
    if ((h.startsWith('#/today') || h.startsWith('#/settings')) && !App.guardText() && App.currentHash) App.render();
  }

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; refresh(); });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    setLocal({ state: 'installed' });
    App.toast('Installed. Open IELTS Daily from the blue “I” icon');
    refresh();
  });
  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    if (e.target.closest('[data-install]')) App.install.prompt();
    else if (e.target.closest('[data-install-hide]')) App.install.hideHint();
  });

  // ---------- a newer version of the site ----------
  // A window left open — the app above all — keeps running the page it opened with, even after the site has changed
  // (an old page with a new worker can show things like "0 words"). So when the window comes back into view, and every
  // half hour while it is open, it reads index.html again and compares the version (at most every 10 minutes; always
  // the same address, so the service worker keeps one copy). If a newer one is out, a bar offers to reload. It waits
  // while a test or a speaking task is open (anything that asks before you leave), and "Later" hides it for an hour.
  const CHECK_URL = 'index.html?version-check', EVERY = 10 * 60 * 1000;
  let newer = '', asked = 0, later = 0;
  const bar = () => document.getElementById('updateBar');
  function showBar() {
    if (!newer || bar() || Date.now() < later || App.guardText()) return;
    const b = document.createElement('div');
    b.id = 'updateBar'; b.className = 'update-bar'; b.setAttribute('role', 'status');
    b.innerHTML = '<span><b>IELTS Daily has been updated.</b> Reload to use the new version.</span>' +
      '<button class="btn small" data-update>Reload</button><button class="link small" data-update-later>Later</button>';
    document.body.appendChild(b);
  }
  async function checkVersion() {
    if (!App.VERSION || App.VERSION === 'dev' || navigator.onLine === false || document.visibilityState === 'hidden') return;
    if (newer) return showBar();
    if (Date.now() - asked < EVERY) return;
    asked = Date.now();
    try {
      const res = await fetch(CHECK_URL, { cache: 'no-cache' });
      const m = res.ok && /js\/core\.js\?v=([\w.-]+)/.exec(await res.text());
      if (m && m[1] !== App.VERSION) { newer = m[1]; showBar(); }
    } catch (e) { /* offline or the site is down: try again later */ }
  }
  App.checkVersion = () => { asked = 0; return checkVersion(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
  window.addEventListener('focus', checkVersion);
  window.addEventListener('hashchange', () => { if (newer) setTimeout(showBar, 300); });   // after a test, when its guard is gone
  setInterval(checkVersion, 30 * 60 * 1000);
  setTimeout(checkVersion, 60 * 1000);
  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    if (e.target.closest('[data-update]')) { App.save(true); location.reload(); }
    else if (e.target.closest('[data-update-later]')) { later = Date.now() + 60 * 60 * 1000; const b = bar(); if (b) b.remove(); }
  });

  // the service worker makes the site installable and lets it open offline (https only; localhost for testing)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // (on install, sw.js saves this page and its files itself, so they open offline from the first visit)
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
