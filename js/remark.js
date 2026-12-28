// Marking old work again. The AI's first marks were too strict, and those bands still count in your estimates:
//  - Speaking (until 22 December 2026): it read only the browser's text, which is often misheard;
//  - Writing (until 21 December 2026): grammar mistakes pulled down all four criteria;
//  - both (until 26 December 2026): the less common words and the kinds of grammar in an answer were not counted, and a small
//    slip cost as much as a big mistake;
//  - Writing (until 26 December 2026): a spelling mistake could count in Grammar, and nothing said where a mistake counts.
// The Progress page offers the old ones that count in an estimate (the last 3); each test and essay has a button of its own.
// One marking runs at a time, and it goes on while you look at other pages. The old marks stay until the new ones are there.
//
// How a skill is marked is in its own file, which registers it here (App.remark.kinds.<skill>):
//   old(a)        its marks are from the old checker (or were made without the recording)
//   run(a, q, tell) → marks one again: '' or what went wrong. It may set q.step ("answer 2 of 11") and call tell()
//   left(a)       how many answers of a half-done marking are left (0 = not started)
//   ready(ids)    → the ids that can be marked on this device; notReady: what to say when there are none
//   always        its button is there for new marks too
//   sorts         its mistakes are sorted into the four criteria
//   steps(a)      it is a Task 1 report, which the AI checks step by step (a worker from 28 December 2026 or later)
//   and the words: noun, unit, doing, from, why(list), line(a)
(function () {
  const App = window.App, esc = App.esc;
  const kinds = {}, last = {}, listeners = new Set();
  let queue = null;                   // the marking that runs now; last[skill]: how the last one ended
  const tell = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const a1 = word => (/^[aeiou]/i.test(word) ? 'An ' : 'A ') + word;
  const marked = a => !!a.finishedAt && !!a.ai && a.ai.band > 0;
  const kindOf = a => a && App.getTest(a.testId) ? kinds[a.skill] : null;
  // the first two reasons are gone once it was marked again; the others are seen in the marks: they don't say what was
  // counted, how big the mistakes are, or in which criterion they count
  const unfair = (k, a) => !a.remarkedAt && k.old(a);
  const counted = a => Array.isArray(((a.ai.criteria || {}).lexical || {}).used), weighed = a => (a.ai.mistakes || []).every(m => m.size), sorted = a => (a.ai.mistakes || []).every(m => m.criterion);
  const isOld = a => { const k = kindOf(a); return !!k && marked(a) && (unfair(k, a) || !counted(a) || !weighed(a) || (!!k.sorts && !sorted(a))); };
  const missing = list => !list.every(counted) ? 'before the AI counted your less common words and your grammar.' : !list.every(weighed) ? 'before the AI looked at how big each mistake is.' : 'before each mistake was counted in the right criterion (spelling belongs to Lexical Resource).';
  const outdated = (k, steps) => 'Your AI checker is an older version: it doesn’t ' + (steps ? 'check Task 1 step by step' : k.sorts ? 'sort your mistakes into the four criteria' : 'look at how big a mistake is') + '. Redeploy it (paste the new worker file in Cloudflare and press Deploy), then try again.';
  const left = a => { const k = kindOf(a); return k && k.left ? k.left(a) : 0; };
  const still = n => count(n, 'answer') + ' still ' + (n === 1 ? 'has' : 'have') + ' the old marks.';
  const button = (ids, text, quiet) => '<button class="btn small' + (quiet ? ' ghost' : '') + '" data-remark="' + esc(ids.join(',')) + '"' + (queue ? ' disabled' : '') + '>' + text + '</button>';

  async function start(ids) {
    const first = App.state.attempts[ids[0]], k = kindOf(first);
    if (queue || !k) return;
    const skill = first.skill, before = App.estimate(skill), q = queue = { skill, ids, at: 0, step: '' };
    const end = o => { last[skill] = Object.assign({ ids, before, after: App.estimate(skill), n: 0, why: '' }, o); queue = null; tell(); };
    delete last[skill];
    tell();
    let n = 0;
    try {
      // (when only the steps are missing, it needs a worker that has them)
      const steps = !!k.steps && ids.some(id => { const a = App.state.attempts[id]; return a && k.steps(a) && !isOld(a); });
      const good = await (steps ? App.ai.stepwise : k.sorts ? App.ai.exact : App.ai.fair)(true);      // (a worker that weighs or sorts mistakes also hears recordings and counts good words)
      if (!good) return end({ why: good === null ? 'The AI checker could not be reached. Check the internet and try again.' : outdated(k, steps) });
      const go = k.ready ? await k.ready(ids) : ids;
      if (!go.length) return end({ why: k.notReady });
      q.ids = go;
      for (let i = 0; i < go.length; i++) {
        const a = App.state.attempts[go[i]];
        if (!a) continue;                         // removed meanwhile
        q.at = i; q.step = '';
        const why = await k.run(a, q, tell);
        if (why) return end({ n, why });
        n++;
      }
      end({ n });
    } catch (e) { console.error(e); end({ n, why: e.message || 'Something went wrong' }); }
  }

  const status = () => {
    const q = queue, k = kinds[q.skill];
    return '<span class="spinner"></span> <span>The AI examiner is ' + k.doing + (q.ids.length > 1 ? ', ' + k.unit + ' ' + (q.at + 1) + ' of ' + q.ids.length : '') + (q.step ? ', ' + q.step : '') +
      '… You can use the site meanwhile, but keep it open.</span>';
  };
  // one skill on the Progress page: what runs, how the last marking ended, what can be marked again
  function row(skill) {
    if (queue && queue.skill === skill) return '<p class="small whole-note">' + status() + '</p>';
    const k = kinds[skill], l = last[skill], old = App.remark.inEstimate(skill), n = old.reduce((s, a) => s + left(a), 0), one = old.length === 1;
    return (l && l.n ? '<p>' + (l.why ? '' : '<b>Done.</b> ') + count(l.n, k.noun) + ' marked again. Your ' + App.skillName[skill] + ' estimate: ' + App.bandText(l.before) + ' → <b>' + App.bandText(l.after) + '</b></p>' : '') +
      (l && l.why ? '<p class="warnc">' + (l.n ? 'Then it stopped: ' : '') + esc(l.why) + '</p>' : '') +
      (old.length && App.ai.url() ? '<p>' + (n ? still(n) : '<b>' + (one ? a1(k.noun) : count(old.length, k.noun)) + '</b> in this estimate ' + (one ? 'was' : 'were') + ' ' + (old.every(a => unfair(k, a)) ? k.why(old) : 'marked ' + missing(old))) + '</p>' +
        button(old.map(a => a.id), n ? 'Finish marking' : 'Mark ' + (one ? 'it' : 'them') + ' again' + k.from) : '');
  }

  App.remark = {
    kinds, start,
    now: id => queue && (!id || queue.ids.includes(id)) ? queue : null,
    isOld,
    onChange(fn) { listeners.add(fn); App.onLeave(() => listeners.delete(fn)); },
    // the ones in your estimate (the last 3 with a band) that still have old marks
    inEstimate: skill => App.attemptsBySkill(skill).filter(a => a.ai && a.ai.band > 0).slice(-3).filter(isOld),
    // on the page of a test or an essay
    line(a) {
      const k = kindOf(a), l = last[a.skill];
      if (!k || !marked(a)) return '';
      if (App.remark.now(a.id)) return '<p class="small whole-note">' + (queue.ids[queue.at] === a.id ? status() : '<span class="spinner"></span> Waiting to be marked again…') + '</p>';
      const why = l && l.why && l.ids.includes(a.id) ? '<p class="small whole-note warnc">' + esc(l.why) + '</p>' : '', n = left(a);
      if (isOld(a) && App.ai.url()) return why + '<p class="small whole-note"><span>' + (n ? still(n) : unfair(k, a) ? k.line(a) : 'These marks were made ' + missing([a])) + '</span> ' + button([a.id], n ? 'Finish marking' : 'Mark it again' + k.from) + '</p>';
      const was = a.remarkedAt && a.oldBand ? 'Marked again on ' + new Date(a.remarkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '. Before it was ' + App.bandText(a.oldBand) + '.' : '';
      const again = k.always && App.ai.url() ? button([a.id], 'Mark it again', true) : '', plain = again && k.steps && k.steps(a) && !a.ai.checks ? '<span>This report was marked before the AI checked Task 1 step by step.</span> ' : '';
      return why + (was || again ? '<p class="small whole-note muted">' + (was ? '<span>' + was + '</span> ' : '') + plain + again + '</p>' : '');
    },
    wire(el) { App.$$('[data-remark]', el).forEach(b => b.onclick = () => start(b.dataset.remark.split(','))); },
    // on the Progress page; done() draws the page again when the bands have changed
    box(el, skills, done) {
      let ran = !!queue;
      const draw = () => {
        if (!el.isConnected) return;
        if (ran && !queue) { ran = false; return done(); }
        ran = !!queue;
        const rows = skills.map(row).filter(Boolean);
        el.innerHTML = rows.length ? '<div class="card calm remark">' + rows.map(r => '<div class="remark-row">' + r + '</div>').join('') + '</div>' : '';
        App.remark.wire(el);
      };
      draw();
      App.remark.onChange(draw);
    }
  };
})();
