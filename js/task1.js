// Writing Task 1 structures (from your "TASK 1 Structures" sheet). A chart task is about numbers and changes, so the
// words of an article don't fit it: Task 1 shows these 12 structures instead, ticks each one as you use it, and says
// afterwards which ones you used. (Task 2 and speaking keep the article's words.)
// The AI checks a report step by step, after your own checking prompt (a worker from 28 December 2026 or later): the steps
// stand under their criterion, then come the mistake table, the top 3 priorities and the improved version.
(function () {
  const App = window.App, esc = App.esc;
  // **bold** = the structure in the example
  const LIST = [
    { name: 'This was followed by + (adjective) + noun', re: /\bfollowed by\b/i,
      ex: ['The number of tourists visiting the island rose to 2 million in 2010. **This was followed by** a significant increase to 2.5 million in 2012.',
        'The sales of electric cars reached 10,000 units in June, **followed by** a slight decline to 8,500 in July.'] },
    { name: 'Having + past participle (sequence)', re: /\bhaving\s+(?:been\s+)?(?!a\b|an\b|the\b|to\b|no\b|its?\b|their\b|more\b|less\b)[a-z]{3,}\b/i,
      ex: ['**Having risen sharply to 80% in 2010,** the figure fell back to 65% in the following year.',
        '**Having reached a peak of 3 million in 2015,** the number declined steadily thereafter.'] },
    { name: 'Despite + adjective + noun OR gerund (contrast)', re: /\b(?:despite|in spite of)\b/i,
      ex: ['**Despite increasing sharply from 20% to 35% in 2010,** the figure dropped significantly to 25% in 2012.',
        '**Despite a noticeable rise from 1.5 million to 2 million in 2005,** the number fell back to 1.7 million in 2007.'] },
    { name: 'Starting at (number), X + change', re: /\bstarting (?:at|from)\b/i,
      ex: ['**Starting at 50 units in 2000,** the production of steel rose to 120 units in 2005.',
        '**Starting at just 10% in 1995,** the proportion of graduates increased to 35% in 2005.'] },
    { name: 'X started at (number), a figure that then + change', re: /\ba figure (?:that|which)\b/i,
      ex: ['The number of cars sold started at 5,000 in 2010, **a figure that then rose steadily** to 8,000 in 2013.',
        'The percentage of renewable energy usage started at 12% in 2000, **a figure that then declined slightly** to 10% in 2002.'] },
    { name: 'X and Y + change, with X (Y) seeing a bigger change', re: /\bwith (?:the (?:former|latter)\b|[a-z][\w' -]{0,40}?\b(?:seeing|showing|experiencing|recording|witnessing|undergoing|registering)\b)/i,
      ex: ['The number of male and female employees increased over the period, **with the former experiencing a more substantial rise.**',
        'The percentages of people using cars and bicycles declined, **with car usage showing a sharper decrease.**'] },
    { name: '…, after which + X + change', re: /\bafter which\b/i,
      ex: ['The number of online users reached 5 million in 2012, **after which it rose further** to 7 million in 2015.',
        'The percentage of students choosing science subjects stood at 40% in 2008, **after which it declined steadily** to 25% in 2012.'] },
    { name: 'Before / after + adjective + noun OR gerund', re: /\b(?:before|after)\s+(?:a\s+|an\s+)?(?:[a-z]+\s+)?(?:increase|decrease|rise|fall|drop|decline|growth|dip|surge|jump|climb|peak|plunge|recovery|reduction|rising|falling|dropping|declining|increasing|decreasing|growing|reaching|climbing|peaking|hitting|recovering|levelling|leveling|plateauing|fluctuating|standing|remaining|plunging|surging|soaring|doubling)\b/i,
      ex: ['**After a sharp increase to 75% in 2005,** the percentage of households with internet access fell to 60% in 2007.',
        'The unemployment rate rose significantly in 2010, **before dropping to 6% in 2012.**',
        '**After rising steadily to 3 million in 2015,** the number of visitors declined slightly in the following year.',
        '**After a gradual increase to 40% in 2008,** the figure climbed further to 55% in 2010.'] },
    { name: 'X + change, reaching + number', re: /,\s*reaching\b/i,
      ex: ['The population of the city grew rapidly between 2000 and 2010, **reaching 3 million.**',
        'The percentage of people using smartphones increased gradually over the period, **reaching 80% by 2020.**'] },
    { name: 'X rose / fell to …, only to + verb (unexpected reversal)', re: /\bonly to\b/i,
      ex: ['The figure rose to 60% in 2008, **only to drop significantly** to 40% in 2010.',
        'The number increased steadily to 10,000, **only to fall abruptly in the final year.**'] },
    { name: 'X fluctuated around …, before + -ing / eventually + verb', re: /\bfluctuat\w*\b[^.!?]*?\b(?:before\s+[a-z]+ing|eventually)\b/i,
      ex: ['The rate **fluctuated around 30%** between 2000 and 2005, **before rising** steadily afterwards.',
        'Prices **fluctuated** throughout the period, **eventually reaching** a peak of $500.'] },
    { name: 'X overtook / was overtaken by Y (exceed / outnumber)', re: /\b(?:overt(?:ook|aken|akes|ake|aking)|outnumber\w*|surpass\w*|exceed\w*)\b/i,
      ex: ['Sales of electric cars **overtook** those of petrol cars in 2015.',
        'The number of visitors to Site A was **overtaken** by Site B in 2010.'] }
  ];
  const bold = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const used = text => { const t = String(text || ''); return LIST.map(s => s.re.test(t)); };
  const count = text => used(text).filter(Boolean).length;
  const line = n => '<b>' + n + '</b> of ' + LIST.length + ' used' + (n >= 3 ? ', a good range' : '. Try to use at least 3');

  const VERDICT = { good: 'Good', fix: 'To fix', missing: 'Missing', skip: 'Not checked' };
  const step = c => '<li class="is-' + (VERDICT[c.verdict] ? c.verdict : 'fix') + '"><i>' + (c.verdict === 'good' ? App.tick : c.verdict === 'skip' ? '' : App.cross) + '</i><div><p class="step-name"><b>' + esc(c.name) + '</b> <span>' + (VERDICT[c.verdict] || VERDICT.fix) + '</span></p>' +
    (c.where ? '<p>“' + esc(c.where) + '”</p>' : '') + (c.why ? '<p>' + esc(c.why) + '</p>' : '') + (c.fix ? '<ins>' + esc(c.fix) + '</ins>' : '') + '</div></li>';
  const pairs = (name, rows) => rows.length ? '<div class="counted"><p><b>' + name + '</b></p><ul class="counted-grammar">' + rows.map(r => '<li><b>' + esc(r[0]) + '</b> <span>' + esc(r[1]) + '</span></li>').join('') + '</ul></div>' : '';
  // the new text with every word that is not in the old one, or stands in another place, in bold
  const changes = (old, now) => {
    const cut = t => String(t || '').trim().split(/\s+/).filter(Boolean), a = cut(old), b = cut(now), same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length; i--;) for (let j = b.length; j--;) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
    const isNew = b.map(() => true);
    for (let i = 0, j = 0; i < a.length && j < b.length;) if (a[i] === b[j]) { isNew[j++] = false; i++; } else if (same[i + 1][j] >= same[i][j + 1]) i++; else j++;
    let k = 0;
    return String(now || '').trim().split(/\n+/).map(p => '<p>' + cut(p).map(w => [w, isNew[k++]]).map(([w, bold], i, all) =>
      (i ? ' ' : '') + (bold && !(i && all[i - 1][1]) ? '<b>' : '') + esc(w) + (bold && !(all[i + 1] || [])[1] ? '</b>' : '')).join('') + '</p>').join('');
  };

  App.task1 = {
    list: LIST,
    changes,
    // one criterion of a report: its steps, the words that are repeated and the structures to try
    stepsHTML: (r, k) => '<ul class="steps">' + r.checks.filter(c => c.criterion === k).map(step).join('') + '</ul>' +
      (k === 'lexical' ? pairs('You repeat these too often', (r.repeated || []).map(x => [x.word + ', ' + x.times + ' times', x.instead.join(', ')])) : '') +
      (k === 'grammar' ? pairs('Structures to try next', (r.try || []).map(x => [x.name.replace(/^,\s*/, '…, '), x.example])) : ''),
    // under the criteria and your answer, over the whole page
    restHTML: (r, text) => {
      const rows = (r.mistakes || []).map((m, i) => '<tr><td>' + (i + 1) + '</td><td><del>' + esc(m.wrong) + '</del></td><td><ins>' + esc(m.right) + '</ins></td><td>' + esc(m.type) + (m.times > 1 ? ', ' + m.times + ' times' : '') + (m.level > 2 ? '<small>a major mistake</small>' : '') + '</td><td>' + esc(m.why) + '</td></tr>').join('');
      const top = (r.priorities || []).map(p => '<li>' + esc(p.what) + (p.practice ? '<p><b>Practice:</b> ' + esc(p.practice) + '</p>' : '') + '</li>').join('');
      return '<section class="card mistakes"><h2>Mistake table</h2>' + (rows ? '<table><thead><tr><th>#</th><th>My original</th><th>Correction</th><th>Type</th><th>Short reason</th></tr></thead><tbody>' + rows + '</tbody></table>' : '<p>No mistakes were found.</p>') + '</section>' +
        '<div class="cols">' + (top ? '<section class="card"><h2>My top ' + (r.priorities.length > 2 ? '3 ' : '') + 'priorities</h2><ol class="tips">' + top + '</ol></section>' : '') +
        (r.improved ? '<section class="card better-report"><h2>Improved version</h2><p class="small">Every change is in <b>bold</b>.</p><div class="essay">' + changes(text, r.improved) + '</div></section>' : '') + '</div>';
    },
    used,
    // the box beside the task while you write: tap a structure to see its examples
    boxHTML: text => {
      const u = used(text);
      return '<section class="t1s"><div class="row between"><h3>Task 1 structures</h3><span class="small" id="t1sCount">' + line(count(text)) + '</span></div>' +
        '<p class="small muted">Use them to describe the changes. Tap one for examples. It is ticked when you use it.</p><ol>' +
        LIST.map((s, i) => '<li data-s="' + i + '"' + (u[i] ? ' class="used"' : '') + '><details><summary>' + esc(s.name) + '</summary><ul>' + s.ex.map(e => '<li>' + bold(e) + '</li>').join('') + '</ul></details></li>').join('') + '</ol></section>';
    },
    mark: (root, text) => {
      const u = used(text);
      App.$$('.t1s li[data-s]', root).forEach(li => li.classList.toggle('used', u[Number(li.dataset.s)]));
      const c = App.$('#t1sCount', root);
      if (c) c.innerHTML = line(u.filter(Boolean).length);
    },
    // after the answer: which ones you used
    usedHTML: text => {
      const u = used(text), n = u.filter(Boolean).length;
      return '<section class="card kit-used t1s-used"><h2>Task 1 structures</h2><p>You used <b>' + n + '</b> of ' + LIST.length + '.' + (n >= 3 ? ' Well done!' : ' Try to use at least 3 next time.') + '</p>' +
        '<ul class="t1s-list">' + LIST.map((s, i) => '<li' + (u[i] ? ' class="used"' : '') + '>' + (u[i] ? App.tick + ' ' : '') + esc(s.name) + '</li>').join('') + '</ul></section>';
    }
  };
})();
