// The Constructor: build your own tests (all four skills). For Reading/Listening you paste the passage or transcript,
// add question groups with answers, then mark where each answer is — select it in the preview, or press "Fill with AI"
// to let the AI find the sentences and the synonyms. Tests are saved on this device (and synced), and can be exported
// as a file — send that file to Claude to add it to the site for good.
(function () {
  const App = window.App, esc = App.esc;
  const TYPES = Object.keys(App.groupTypes);
  const blank = skill => {
    const base = { id: skill + '-' + App.uid(), skill, title: '', source: 'My test', created: Date.now() };
    if (skill === 'reading') return Object.assign(base, { minutes: 20, startN: 1, paragraphs: [], groups: [newGroup('tfng')], synonyms: [] });
    if (skill === 'listening') return Object.assign(base, { part: 1, minutes: 8, audio: '', startN: 1, paragraphs: [], groups: [newGroup('gap')], synonyms: [] });
    if (skill === 'writing') return Object.assign(base, { task: 2, minutes: 40, prompt: '', model: '', phrases: [] });
    return Object.assign(base, { part: 1, questions: [], seconds: 45, sample: '', phrases: [] });
  };
  function newGroup(type) {
    const g = { type, instructions: defaultInstr(type), questions: [{ text: '', answer: '', evidence: '' }] };
    if (type === 'match') g.options = ['A', 'B', 'C', 'D', 'E', 'F'].map(k => ({ k, t: 'Paragraph ' + k }));
    if (type === 'gap') g.wordLimit = 2;
    return g;
  }
  function defaultInstr(type) {
    return {
      tfng: 'Do the following statements agree with the information given in the passage? Choose TRUE, FALSE or NOT GIVEN.',
      ynng: 'Do the following statements agree with the views of the writer? Choose YES, NO or NOT GIVEN.',
      mcq: 'Choose the correct letter, A, B, C or D.',
      gap: 'Complete the notes below. Choose NO MORE THAN TWO WORDS from the passage for each answer.',
      match: 'Which paragraph contains the following information? You may use any letter more than once.'
    }[type];
  }
  // question numbers run on from the first number through all groups
  const renumber = d => { let n = Number(d.startN) || 1; (d.groups || []).forEach(g => g.questions.forEach(q => { q.n = n++; })); };
  const linesToOpts = t => String(t).split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
    const m = l.match(/^([A-Za-z]{1,4}|[ivx]{1,5})[.)]?\s+(.+)$/);
    return m ? { k: m[1], t: m[2] } : { k: String.fromCharCode(65 + i), t: l };
  });
  const optsToLines = o => (o || []).map(x => x.k + ' ' + x.t).join('\n');

  App.views.constructor = function (el, params) {
    if (!params[0]) return home(el);
    let d;
    if (params[0] === 'new') d = blank(params[1] || 'reading');
    else {
      const t = App.state.customTests[params[0]];
      if (!t) return App.notice(el, 'Not found', 'Only your own tests can be edited here.', '<a class="btn" href="#/constructor">Back</a>');
      d = JSON.parse(JSON.stringify(t));
    }
    editor(el, d, params[0] === 'new');
  };

  function home(el) {
    const mine = Object.values(App.state.customTests).sort((a, b) => b.created - a.created);
    el.innerHTML = '<div class="page wide"><header class="page-head"><h1>Constructor</h1><p>Build a test from any source. Reading and Listening tests get the full analysis: highlighted answers, your keywords &amp; synonyms notepad and the quiz.</p></header>' +
      '<section class="newgrid">' + ['reading', 'listening', 'writing', 'speaking'].map(sk => '<a class="newcard" href="#/constructor/new/' + sk + '">' + App.skillIcon(sk) + '<b>New ' + App.skillName[sk] + ' test</b></a>').join('') + '</section>' +
      '<section><div class="row between"><h2>My tests <small class="muted">' + mine.length + '</small></h2><div class="row">' + (mine.length ? '<button class="btn ghost small" id="expAll">Export all</button>' : '') + '<label class="btn ghost small">Import file<input type="file" id="imp" accept=".json" hidden></label></div></div>' +
      (mine.length ? '<ul class="tests">' + mine.map(t => '<li class="trow"><div><h3>' + esc(t.title || '(no title)') + '</h3><p class="facts small">' + App.testFacts(t) + '</p></div><div class="row"><a class="link small" href="#/test/' + encodeURIComponent(t.id) + '">Try</a><a class="btn ghost small" href="#/constructor/' + encodeURIComponent(t.id) + '">Edit</a></div></li>').join('') + '</ul>'
        : '<p class="muted small">No tests yet.</p>') + '</section></div>';
    const ex = App.$('#expAll', el);
    if (ex) ex.onclick = () => App.download('ielts-my-tests-' + App.today() + '.json', JSON.stringify(mine, null, 1));
    App.$('#imp', el).onchange = e => App.importTestFile(e.target.files[0], () => App.render());
  }

  function editor(el, d, isNew) {
    let pickN = null, dirty = false;
    App.guard(() => dirty ? 'Leave the Constructor? Unsaved changes will be lost.' : null);
    const markDirty = () => { dirty = true; };
    const rl = d.skill === 'reading' || d.skill === 'listening';

    const field = (label, path, val, opts) => {
      opts = opts || {};
      const attrs = 'data-bind="' + path + '"' + (opts.num ? ' data-num' : '') + (opts.re ? ' data-re' : '');
      if (opts.area) return '<label class="field' + (opts.cls ? ' ' + opts.cls : '') + '">' + label + '<textarea ' + attrs + ' rows="' + (opts.rows || 3) + '" placeholder="' + esc(opts.ph || '') + '">' + esc(val) + '</textarea></label>';
      if (opts.sel) return '<label class="field">' + label + '<select ' + attrs + '>' + opts.sel.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></label>';
      return '<label class="field' + (opts.cls ? ' ' + opts.cls : '') + '">' + label + '<input ' + attrs + (opts.type ? ' type="' + opts.type + '"' : '') + ' value="' + esc(val) + '" placeholder="' + esc(opts.ph || '') + '"></label>';
    };

    function issues() {
      const out = [];
      if (!d.title.trim()) out.push('Add a title');
      if (rl) {
        if (!d.paragraphs.length) out.push('Add the ' + (d.skill === 'reading' ? 'passage' : 'transcript'));
        d.groups.forEach(g => g.questions.forEach(q => {
          if (!q.text.trim()) out.push('Q' + q.n + ': no question text');
          if (!String(q.answer).trim()) out.push('Q' + q.n + ': no answer');
          if (!q.evidence) out.push('Q' + q.n + ': no answer sentence marked');
          else if (!App.findEvidence(d, q.evidence)) out.push('Q' + q.n + ': the marked sentence is not in the passage');
        }));
      }
      if (d.skill === 'writing' && !d.prompt.trim()) out.push('Add the task');
      if (d.skill === 'speaking' && !(d.part === 2 ? d.cueCard && d.cueCard.topic : d.questions.length)) out.push(d.part === 2 ? 'Add the cue card topic' : 'Add the questions');
      return out;
    }

    function rlForm() {
      const passageText = d.skill === 'reading' ? d.paragraphs.map(p => p.text).join('\n\n') : d.paragraphs.map(p => (p.speaker ? p.speaker + ': ' : '') + p.text).join('\n');
      const labelled = d.skill === 'reading' && d.paragraphs.some(p => p.label);
      return '<section class="card"><h2>' + (d.skill === 'reading' ? 'Passage' : 'Recording') + '</h2>' +
        (d.skill === 'listening' ? '<div class="row wrap">' + field('Part', 'part', d.part, { sel: [1, 2, 3, 4], num: true }) + field('Audio file or link (empty = computer voice)', 'audio', d.audio, { ph: 'tests/audio/part1.mp3 or https://…', cls: 'grow' }) + '</div>' : '') +
        '<label class="field">' + (d.skill === 'reading' ? 'Paste the passage. Leave an empty line between paragraphs' : 'Transcript, one line per turn, like “Receptionist: Good morning…”') +
        '<textarea id="passage" rows="10">' + esc(passageText) + '</textarea></label>' +
        (d.skill === 'reading' ? '<label class="check"><input type="checkbox" id="labels"' + (labelled ? ' checked' : '') + '> Label the paragraphs A, B, C…</label>' : '') + '</section>' +
        '<section class="card"><div class="row between"><h2>Questions</h2>' + field('Starts at Q', 'startN', d.startN, { num: true, re: true, type: 'number', cls: 'tiny' }) + '</div>' +
        d.groups.map((g, gi) => groupForm(g, gi)).join('') +
        '<div class="row wrap"><span class="small muted">Add a group:</span>' + TYPES.map(t => '<button class="chipbtn" data-addgroup="' + t + '">' + esc(App.groupTypes[t]) + '</button>').join('') + '</div></section>' +
        '<section class="card"><div class="row between"><h2>Synonym table</h2><button class="btn ghost small" id="ai">Fill answer sentences &amp; synonyms with AI</button></div>' +
        '<p class="small muted">Pairs of a word in a question and the word in the passage that means the same. They are kept with the test; in the analysis you find the synonyms yourself, in the notepad.</p>' +
        '<table class="syn edit"><thead><tr><th>Q</th><th>In the question</th><th>In the passage</th><th><span class="visually-hidden">Remove</span></th></tr></thead><tbody>' +
        d.synonyms.map((s, si) => '<tr><td><input class="tiny" data-bind="synonyms.' + si + '.n" data-num value="' + esc(s.n) + '" aria-label="Question number"></td><td><input data-bind="synonyms.' + si + '.q" value="' + esc(s.q) + '" aria-label="Question word"></td><td><input data-bind="synonyms.' + si + '.p" value="' + esc(s.p) + '" aria-label="Passage word"></td><td><button class="link small danger" data-delsyn="' + si + '" aria-label="Remove this pair">×</button></td></tr>').join('') +
        '</tbody></table><button class="btn ghost small" id="addsyn">+ Add a pair</button></section>';
    }
    function groupForm(g, gi) {
      const answerField = (q, qi) => {
        const path = 'groups.' + gi + '.questions.' + qi + '.answer';
        if (g.type === 'tfng') return field('Answer', path, q.answer, { sel: [['', 'Choose…'], 'TRUE', 'FALSE', 'NOT GIVEN'] });
        if (g.type === 'ynng') return field('Answer', path, q.answer, { sel: [['', 'Choose…'], 'YES', 'NO', 'NOT GIVEN'] });
        if (g.type === 'match') return field('Answer', path, q.answer, { sel: [['', 'Choose…']].concat((g.options || []).map(o => [o.k, o.k])) });
        if (g.type === 'mcq') return field('Answer', path, q.answer, { sel: [['', 'Choose…']].concat((q.options || []).map(o => [o.k, o.k])) });
        return field('Answer (| between other accepted answers)', path, q.answer, { ph: 'e.g. (hollow) stems|stems' });
      };
      return '<div class="gform"><div class="row between"><div class="row wrap">' + field('Type', 'groups.' + gi + '.type', g.type, { sel: TYPES.map(t => [t, App.groupTypes[t]]), re: true }) +
        field('Name shown (optional)', 'groups.' + gi + '.kind', g.kind || '', { ph: 'e.g. Matching headings' }) + '</div><button class="link small danger" data-delgroup="' + gi + '">Remove group</button></div>' +
        field('Instructions', 'groups.' + gi + '.instructions', g.instructions, { area: true, rows: 2 }) +
        (g.type === 'gap' ? '<p class="small muted">Write ___ (three underscores) where the gap goes, e.g. “Cost: £ ___ per week”.</p>' : '') +
        (g.type === 'match' ? '<label class="field">Options, one per line, like “A Paragraph A” or “i The history of…”<textarea data-gopts="' + gi + '" rows="4">' + esc(optsToLines(g.options)) + '</textarea></label>' : '') +
        '<ol class="qform">' + g.questions.map((q, qi) => '<li><span class="qn">' + q.n + '</span><div class="grow">' +
          field('Question', 'groups.' + gi + '.questions.' + qi + '.text', q.text, { cls: 'grow' }) +
          (g.type === 'mcq' ? '<label class="field">Options, one per line, like “A …”<textarea data-qopts="' + gi + '.' + qi + '" rows="3">' + esc(optsToLines(q.options)) + '</textarea></label>' : '') +
          '<div class="row wrap">' + answerField(q, qi) +
          '<div class="field grow"><span>Where is the answer? <button class="link small" data-pick="' + q.n + '">' + (pickN === q.n ? 'Now select it in the preview' : 'Select it in the preview') + '</button></span>' +
          '<textarea rows="2" data-bind="groups.' + gi + '.questions.' + qi + '.evidence" class="' + (q.evidence && !App.findEvidence(d, q.evidence) ? 'bad' : '') + '" placeholder="the exact words from the passage">' + esc(q.evidence || '') + '</textarea></div>' +
          '<button class="link small danger" data-delq="' + gi + '.' + qi + '" aria-label="Remove question ' + q.n + '">×</button></div></div></li>').join('') + '</ol>' +
        '<button class="btn ghost small" data-addq="' + gi + '">+ Question</button></div>';
    }
    function writingForm() {
      const c = d.chart || null;
      return '<section class="card"><h2>Task</h2><div class="row wrap">' + field('Task', 'task', d.task, { sel: [[1, 'Task 1 (chart/diagram)'], [2, 'Task 2 (essay)']], num: true, re: true }) + field('Minutes', 'minutes', d.minutes, { num: true, type: 'number', cls: 'tiny' }) + '</div>' +
        field('The question (as in the exam)', 'prompt', d.prompt, { area: true, rows: 6 }) +
        (Number(d.task) === 1 ? '<h3>Chart</h3><div class="row wrap">' + field('Type', 'chart.type', c ? c.type : '', { sel: [['', 'No chart (use a picture)'], ['bar', 'Bar chart'], ['line', 'Line graph']], re: true }) +
          (c ? field('Chart title', 'chart.title', c.title || '', { cls: 'grow' }) + field('Unit', 'chart.unit', c.unit || '', { cls: 'tiny', ph: '%' }) : field('Picture file or link', 'image', d.image || '', { cls: 'grow', ph: 'tests/img/task1.png' })) + '</div>' +
          (c ? '<label class="field">Categories (comma between)<input id="chartCats" value="' + esc((c.categories || []).join(', ')) + '"></label><label class="field">Series, one per line, like “2005: 62, 24, 0, 0”<textarea id="chartSeries" rows="3">' + esc((c.series || []).map(s => s.name + ': ' + s.values.join(', ')).join('\n')) + '</textarea></label>' : '') : '') +
        field('Model answer', 'model', d.model, { area: true, rows: 8 }) +
        '<label class="field">Useful phrases, one per line<textarea data-lines="phrases" rows="4">' + esc((d.phrases || []).join('\n')) + '</textarea></label></section>';
    }
    function speakingForm() {
      const p2 = Number(d.part) === 2;
      return '<section class="card"><h2>Speaking</h2><div class="row wrap">' + field('Part', 'part', d.part, { sel: [1, 2, 3], num: true, re: true }) + field('Seconds per answer', 'seconds', d.seconds, { num: true, type: 'number', cls: 'tiny' }) + '</div>' +
        (p2 ? field('Cue card topic', 'cueCard.topic', (d.cueCard || {}).topic || '', { ph: 'Describe a…' }) + '<label class="field">“You should say” points, one per line<textarea data-lines="cueCard.points" rows="4">' + esc(((d.cueCard || {}).points || []).join('\n')) + '</textarea></label>' +
          '<label class="field">Follow-up questions (optional), one per line<textarea data-lines="followUps" rows="2">' + esc((d.questions || []).slice(1).join('\n')) + '</textarea></label>'
          : '<label class="field">Questions, one per line<textarea data-lines="questions" rows="6">' + esc((d.questions || []).join('\n')) + '</textarea></label>') +
        field('Sample answer', 'sample', d.sample, { area: true, rows: 6 }) +
        '<label class="field">Useful phrases, one per line<textarea data-lines="phrases" rows="4">' + esc((d.phrases || []).join('\n')) + '</textarea></label></section>';
    }

    function render() {
      if (rl) renumber(d);
      const scrollY = window.scrollY, list = issues();
      el.innerHTML = '<div class="page wide constructor"><header class="page-head"><div><h1>' + esc(d.title || 'New test') + '</h1><p class="facts">Constructor: ' + App.skillName[d.skill] + '</p></div>' +
        '<div class="row wrap"><a class="btn ghost small" href="#/constructor">Back</a>' + (!isNew ? '<button class="link small danger" id="del">Delete</button>' : '') + '<button class="btn ghost small" id="export">Export file</button><button class="btn ghost small" id="try">Save &amp; try</button><button class="btn small" id="save">Save</button></div></header>' +
        '<div class="split cons-split"><div class="cons-form">' +
        '<section class="card"><div class="row wrap">' + field('Title', 'title', d.title, { cls: 'grow' }) + field('Source', 'source', d.source || '', { ph: 'e.g. Cambridge 18, Test 2' }) + (rl ? field('Minutes', 'minutes', d.minutes, { num: true, type: 'number', cls: 'tiny' }) : '') + '</div></section>' +
        (rl ? rlForm() : d.skill === 'writing' ? writingForm() : speakingForm()) + '</div>' +
        '<aside class="cons-side"><section class="card checks"><h2>' + (list.length ? list.length + ' thing' + (list.length === 1 ? '' : 's') + ' to finish' : App.tick + ' Ready') + '</h2>' + (list.length ? '<ul class="small">' + list.slice(0, 12).map(x => '<li>' + esc(x) + '</li>').join('') + (list.length > 12 ? '<li>…</li>' : '') + '</ul>' : '') + '</section>' +
        (rl ? '<section class="card preview"><h2>Preview' + (pickN ? ': select the answer to Q' + pickN : '') + '</h2><div id="preview" class="passage' + (pickN ? ' picking' : '') + '">' + (d.paragraphs.length ? App.renderPassage(d, Object.fromEntries(App.questionsOf(d).map(q => [q.n, 'plain']))) : '<p class="muted small">The passage shows here.</p>') + '</div></section>'
          : d.skill === 'writing' && d.chart ? '<section class="card"><h2>Chart preview</h2>' + App.chartSVG(d.chart) + '</section>' : '') +
        '</aside></div></div>';
      window.scrollTo(0, scrollY);
      bind();
    }

    const setPath = (path, v) => {
      const keys = path.split('.'); let o = d;
      keys.slice(0, -1).forEach((k, i) => { if (o[k] == null) o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {}; o = o[k]; });
      o[keys[keys.length - 1]] = v;
    };
    function bind() {
      App.$$('[data-bind]', el).forEach(inp => {
        const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
        inp.addEventListener(ev, () => {
          let v = inp.value;
          if (inp.hasAttribute('data-num')) v = Number(v) || 0;
          const path = inp.dataset.bind;
          if (path === 'chart.type') { d.chart = v ? Object.assign({ categories: ['A', 'B', 'C'], series: [{ name: '2020', values: [10, 20, 30] }], title: '', unit: '' }, d.chart || {}, { type: v }) : undefined; render(); return; }
          if (/^groups\.\d+\.type$/.test(path)) { const gi = Number(path.split('.')[1]), g = d.groups[gi]; const ng = newGroup(v); ng.questions = g.questions.map(q => ({ text: q.text, answer: '', evidence: q.evidence })); d.groups[gi] = ng; markDirty(); render(); return; }
          setPath(path, v); markDirty();
          if (inp.hasAttribute('data-re') || path === 'task' || path === 'part') render();
        });
        if (/evidence$/.test(inp.dataset.bind)) inp.addEventListener('change', render);
      });
      const pass = App.$('#passage', el);
      if (pass) pass.onchange = () => {
        const raw = pass.value;
        if (d.skill === 'reading') {
          const lab = App.$('#labels', el).checked;
          d.paragraphs = raw.split(/\n\s*\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).map((text, i) => {
            const m = lab && text.match(/^([A-Z])[.)]?\s+(.*)$/);   // "A The text…" keeps its own letter
            return lab ? { label: m ? m[1] : String.fromCharCode(65 + i), text: m ? m[2] : text } : { text };
          });
        } else {
          d.paragraphs = raw.split('\n').map(x => x.trim()).filter(Boolean).map(line => {
            const m = line.match(/^([^:]{1,30}):\s+(.*)$/);
            return m ? { speaker: m[1].trim(), text: m[2] } : { text: line };
          });
        }
        markDirty(); render();
      };
      const lab = App.$('#labels', el);
      if (lab) lab.onchange = () => pass.onchange();
      App.$$('[data-gopts]', el).forEach(t => t.onchange = () => { d.groups[t.dataset.gopts].options = linesToOpts(t.value); markDirty(); render(); });
      App.$$('[data-qopts]', el).forEach(t => t.onchange = () => { const [gi, qi] = t.dataset.qopts.split('.'); d.groups[gi].questions[qi].options = linesToOpts(t.value); markDirty(); render(); });
      App.$$('[data-lines]', el).forEach(t => t.oninput = () => {
        const lines = t.value.split('\n').map(x => x.trim()).filter(Boolean), k = t.dataset.lines;
        if (k === 'followUps') d.questions = [(d.cueCard || {}).topic || ''].concat(lines);
        else setPath(k, lines);
        markDirty();
      });
      const cats = App.$('#chartCats', el), ser = App.$('#chartSeries', el);
      if (cats) cats.onchange = () => { d.chart.categories = cats.value.split(',').map(x => x.trim()).filter(Boolean); markDirty(); render(); };
      if (ser) ser.onchange = () => {
        d.chart.series = ser.value.split('\n').map(l => l.match(/^([^:]+):\s*(.*)$/)).filter(Boolean).map(m => ({ name: m[1].trim(), values: m[2].split(',').map(x => Number(x.trim()) || 0) }));
        markDirty(); render();
      };
      App.$$('[data-addgroup]', el).forEach(b => b.onclick = () => { d.groups.push(newGroup(b.dataset.addgroup)); markDirty(); render(); });
      App.$$('[data-delgroup]', el).forEach(b => b.onclick = () => { if (confirm('Remove this group and its questions?')) { d.groups.splice(Number(b.dataset.delgroup), 1); markDirty(); render(); } });
      App.$$('[data-addq]', el).forEach(b => b.onclick = () => { d.groups[b.dataset.addq].questions.push({ text: '', answer: '', evidence: '' }); markDirty(); render(); });
      App.$$('[data-delq]', el).forEach(b => b.onclick = () => { const [gi, qi] = b.dataset.delq.split('.').map(Number); d.groups[gi].questions.splice(qi, 1); if (!d.groups[gi].questions.length) d.groups.splice(gi, 1); markDirty(); render(); });
      App.$$('[data-delsyn]', el).forEach(b => b.onclick = () => { d.synonyms.splice(Number(b.dataset.delsyn), 1); markDirty(); render(); });
      const addsyn = App.$('#addsyn', el);
      if (addsyn) addsyn.onclick = () => { d.synonyms.push({ n: Number(d.startN) || 1, q: '', p: '' }); markDirty(); render(); };
      App.$$('[data-pick]', el).forEach(b => b.onclick = () => {
        pickN = pickN === Number(b.dataset.pick) ? null : Number(b.dataset.pick);
        render();
        if (pickN) { const pv = App.$('#preview', el); pv.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      });
      const pv = App.$('#preview', el);
      if (pv) pv.onmouseup = pv.ontouchend = () => {
        if (!pickN) return;
        const sel = String(window.getSelection() || '').replace(/\s+/g, ' ').trim();
        if (!sel) return;
        const q = App.questionsOf(d).find(x => x.n === pickN);
        if (q) { const g = d.groups.find(gg => gg.questions.some(qq => qq.n === pickN)); g.questions.find(qq => qq.n === pickN).evidence = sel; }
        pickN = null; markDirty(); render(); App.toast('Answer sentence saved');
      };
      const ai = App.$('#ai', el);
      if (ai) ai.onclick = async () => {
        const qs = App.questionsOf(d).filter(q => q.text && String(q.answer).trim());
        if (!d.paragraphs.length || !qs.length) { App.toast('Add the passage and questions with answers first'); return; }
        ai.disabled = true; ai.textContent = 'The AI is reading… (usually under a minute)';
        try {
          const r = await App.ai.call({ job: 'analyse', paragraphs: d.paragraphs.map(p => p.text), questions: qs.map(q => ({ n: q.n, text: q.text, answer: String(q.answer).split('|')[0] })) });
          let ev = 0;
          d.groups.forEach(g => g.questions.forEach(q => { const e = r.result.evidence[q.n]; if (e && !q.evidence) { q.evidence = e; ev++; } }));
          const have = new Set(d.synonyms.map(s => App.norm(s.q) + '~' + App.norm(s.p)));
          const add = r.result.synonyms.filter(App.shortPair).filter(s => !have.has(App.norm(s.q) + '~' + App.norm(s.p))).map(s => ({ n: s.n, q: s.q, p: s.p }));
          d.synonyms = d.synonyms.concat(add).sort((x, y) => x.n - y.n);
          markDirty(); render();
          App.toast(ev + ' answer sentence' + (ev === 1 ? '' : 's') + ' and ' + add.length + ' synonym pair' + (add.length === 1 ? '' : 's') + ' added. Check them');
        } catch (e) { App.toast(e.message); ai.disabled = false; ai.textContent = 'Fill answer sentences & synonyms with AI'; }
      };

      const clean = () => {
        const t = JSON.parse(JSON.stringify(d));
        if (t.skill === 'speaking' && Number(t.part) === 2) { t.cueCard = t.cueCard || { topic: '', points: [] }; t.questions = [t.cueCard.topic].concat((t.questions || []).slice(1)); t.prepSeconds = 60; t.seconds = t.seconds || 120; }
        if (t.skill === 'writing') t.task = Number(t.task);
        if (t.synonyms) t.synonyms = t.synonyms.filter(s => s.q && s.p);
        return t;
      };
      const save = () => {
        const t = clean();
        if (!t.title.trim()) { App.toast('Add a title first'); return null; }
        App.state.customTests[t.id] = t; App.save(); dirty = false;
        if (isNew) { isNew = false; history.replaceState(null, '', '#/constructor/' + encodeURIComponent(t.id)); App.currentHash = location.hash; }
        return t;
      };
      App.$('#save', el).onclick = () => { if (save()) { App.toast('Saved'); render(); } };
      App.$('#try', el).onclick = () => { const t = save(); if (t) { App.go('#/test/' + encodeURIComponent(t.id)); } };
      App.$('#export', el).onclick = () => { const t = clean(); App.download((t.title || 'test').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json', JSON.stringify(t, null, 1)); };
      const del = App.$('#del', el);
      if (del) del.onclick = () => { if (confirm('Delete this test? Your results for it stay in Progress.')) { delete App.state.customTests[d.id]; App.save(); dirty = false; App.go('#/constructor'); } };
    }
    render();
  }
})();
