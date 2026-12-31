// Settings: exam date and target, the AI checker, sync between devices, backup and reset.
(function () {
  const App = window.App, esc = App.esc;
  App.views.settings = function (el) {
    const s = App.state.settings;
    const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : new Date(t).toLocaleString('en-GB'); };
    el.innerHTML = '<div class="page settings"><header class="page-head"><h1>Settings</h1></header>' +
      '<section class="card"><h2>Your exam</h2><div class="row wrap"><label class="field">Exam date<input type="date" id="exam" value="' + esc(s.examDate) + '"></label>' +
      '<label class="field">Target band<select id="target">' + [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9].map(b => '<option' + (b === s.targetBand ? ' selected' : '') + '>' + b + '</option>').join('') + '</select></label></div></section>' +

      '<section class="card"><h2>AI checker</h2><p class="small muted">Your Cloudflare worker (worker/ielts-ai.js: the set-up steps are at the top of that file). It checks Writing and Speaking with Google Gemini, like Loom.</p>' +
      '<label class="field">Worker address<input id="aiUrl" placeholder="' + esc((window.IELTS_CONFIG || {}).AI_URL || 'https://ielts-ai.<name>.workers.dev') + '" value="' + esc(s.aiUrl) + '"></label>' +
      '<div class="row"><button class="btn ghost small" id="test">Test the connection</button><span class="small" id="aiState"></span></div></section>' +

      '<section class="card"><h2>Sync between devices</h2><p class="small muted">Use the same sync code on your phone and laptop and your progress and your articles follow you (voice recordings stay on each device). Keep the code private: it is the key to your progress.</p>' +
      (s.syncCode ? '<label class="field">Your sync code<input id="code" value="' + esc(s.syncCode) + '" readonly></label><div class="row wrap"><button class="btn ghost small" id="copy">Copy</button><button class="btn ghost small" id="syncNow">Sync now</button><button class="btn ghost small" id="useRemote">Replace this device with the synced copy</button><button class="link small" id="syncOff">Turn off</button></div><p class="small muted">Last synced: ' + ago(s.lastSync) + (App.sync.error ? ', <span class="warnc">' + esc(App.sync.error) + '</span>' : '') + '</p>'
        : '<div class="row wrap"><button class="btn ghost small" id="newCode">Turn on (new code)</button><span class="muted small">or</span></div><div class="row"><label class="field grow">Paste the code from your other device<input id="enterCode" autocomplete="off" spellcheck="false"></label><button class="btn ghost" id="useCode">Use this code</button></div>') +
      '</section>' +

      App.uz.html() +
      (App.articles ? App.articles.settingsHTML() : '') +
      (App.essays ? App.essays.settingsHTML() : '') +
      (App.install ? App.install.html() : '') +
      '<section class="card"><h2>Backup</h2><p class="small muted">Everything is saved in this browser. Download a backup file now and then.</p><div class="row wrap"><button class="btn ghost small" id="export">Download backup</button><label class="btn ghost small">Restore from a file<input type="file" id="restore" accept=".json" hidden></label><button class="link small danger" id="reset">Delete all my progress…</button></div></section>' +
      '<p class="small muted about">IELTS Daily, version ' + App.VERSION + '. A 4-day cycle: Reading + Speaking, Listening 2 &amp; 4 + Writing Task 1, Reading + Speaking, Listening 1 &amp; 3 + Writing Task 2.</p></div>';

    const $ = id => App.$('#' + id, el);
    $('exam').onchange = () => { s.examDate = $('exam').value; App.save(); };
    $('target').onchange = () => { s.targetBand = Number($('target').value); App.save(); };
    $('aiUrl').onchange = () => { s.aiUrl = $('aiUrl').value.trim().replace(/\/+$/, ''); App.save(); };
    $('test').onclick = async () => {
      s.aiUrl = $('aiUrl').value.trim().replace(/\/+$/, ''); App.save();
      $('aiState').textContent = 'Checking…';
      const r = await App.ai.status();
      $('aiState').innerHTML = r.ok ? (r.ai ? '<span class="good">' + App.tick + ' Connected, the AI is ready</span>' : '<span class="warnc">Connected, but the GEMINI_API_KEY secret is missing</span>') + (r.sync ? ', sync ready' : ', sync not set up (no IELTS_KV)') +
        (App.ai.keeps(r) ? ', hears your recordings, counts your good words and grammar, sorts and weighs your mistakes, checks Task 1 step by step, passes your articles on'
          : App.ai.steps(r) ? ', hears your recordings, counts your good words and grammar, sorts and weighs your mistakes, checks Task 1 step by step, <span class="warnc">but an older version: it can’t pass your articles on to your other devices. Redeploy it</span>'
          : App.ai.sorts(r) ? ', hears your recordings, counts your good words and grammar, sorts and weighs your mistakes, <span class="warnc">but an older version: it doesn’t check Task 1 step by step. Redeploy it</span>'
          : App.ai.weighs(r) ? ', hears your recordings, counts your good words and grammar, weighs your mistakes, <span class="warnc">but an older version: it doesn’t sort them into the four criteria. Redeploy it</span>'
          : App.ai.tallies(r) ? ', hears your recordings, counts your good words and grammar, <span class="warnc">but an older version: it doesn’t look at how big a mistake is. Redeploy it</span>'
          : App.ai.listens(r) ? ', hears your recordings, <span class="warnc">but an older version: it doesn’t count your good words and grammar. Redeploy it</span>'
          : ', <span class="warnc">an older version: it can’t hear your recordings, so Pronunciation isn’t marked. Redeploy it</span>') : '<span class="warnc">' + App.cross + ' ' + esc(r.error || 'Not reachable') + '</span>';
    };

    const after = p => p.then(() => App.render()).catch(e => { App.toast(e.message); App.render(); });
    const articles = () => { if (App.articles && App.sync.on()) App.shelf.meet(); };       // (they go to your other devices, or come from them)
    if ($('newCode')) $('newCode').onclick = () => { s.syncCode = App.sync.newCode(); App.save(); after(App.sync.push().then(articles)); };
    if ($('useCode')) $('useCode').onclick = () => {
      const c = $('enterCode').value.trim();
      if (!/^[A-Za-z0-9]{20,64}$/.test(c)) { App.toast('That does not look like a sync code'); return; }
      s.syncCode = c; App.save(true);
      after(App.sync.pull(true).then(changed => App.toast(changed ? 'Progress loaded from your other device' : 'Nothing saved under that code yet. This device’s progress will be used')).then(articles));
    };
    if ($('copy')) $('copy').onclick = () => { navigator.clipboard.writeText(s.syncCode).then(() => App.toast('Copied')); };
    if ($('syncNow')) $('syncNow').onclick = () => after(App.sync.pull().then(ch => ch ? App.toast('Updated from the other device') : App.sync.push().then(() => App.toast('Synced'))).then(articles));
    if ($('useRemote')) $('useRemote').onclick = () => { if (confirm('Replace everything on this device with the synced copy?')) after(App.sync.pull(true).then(() => App.toast('Done'))); };
    if ($('syncOff')) $('syncOff').onclick = () => { if (confirm('Stop syncing on this device? Your progress stays here.')) { s.syncCode = ''; App.save(true); App.render(); } };

    App.uz.wire(el);
    if (App.articles) App.articles.wireSettings(el);
    if (App.essays) App.essays.wireSettings(el);
    $('export').onclick = () => App.download('ielts-daily-backup-' + App.today() + '.json', JSON.stringify(App.state, null, 1));
    $('restore').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(r.result);
          if (!data || !data.attempts || !data.settings) throw new Error();
          if (!confirm('Replace your progress on this device with the backup?')) return;
          Object.assign(data.settings, { syncCode: s.syncCode, aiUrl: s.aiUrl, device: s.device });
          App.replaceState(data); App.save(); App.toast('Backup restored'); App.render();
        } catch (err) { App.toast('That is not a backup file'); }
      };
      r.readAsText(f);
    };
    $('reset').onclick = () => {
      if (prompt('This deletes all your results, words and your own tests on this device. Type DELETE to confirm.') === 'DELETE') { App.resetState(); App.toast('Deleted'); App.go('#/today'); }
    };
  };
})();
