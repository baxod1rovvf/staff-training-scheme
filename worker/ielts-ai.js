// IELTS Daily AI helper — a Cloudflare Worker (free plan) that asks Google Gemini (free plan). Built like Loom's loom-ai.
// Jobs (POST, JSON body with "job"):
//   - "writing":  { task: 1|2, prompt, chart, text, minWords } → { result: IELTS band per criterion, mistakes, better words,
//                 tips, improved version }. Marked with the official Writing band descriptors (May 2023, written out
//                 below); the worker counts the words and works out the overall band itself.
//                 In both skills the AI also lists the less common words and the kinds of grammar it finds in the answer.
//                 They come back in criteria.lexical.used [{ text, level }] and criteria.grammar.used [{ name, text }], and
//                 criteria.grammar.clean [10, 13, 1] = no grammar mistake in 10 of 13 sentences and a big one in 1. A band is
//                 never lower than what they earn by the descriptors (see "What the answer shows").
//                 Every mistake has a size: "small" (understood at once: an article, an ending, a spelling slip) or "big"
//                 (the meaning is lost or the sentence falls apart). A big one costs much more, so 4 or 5 small slips never
//                 give a lower band than 2 or 3 big mistakes.
//   - "speaking": { part: 1|2|3, questions: [..], answers: [{ question, transcript, seconds, part }] } → { result }
//                 The four official criteria with the official Speaking band descriptors: Fluency and Coherence, Lexical
//                 Resource, Grammatical Range and Accuracy, Pronunciation. One answer → feedback on that answer;
//                 { whole: true } with the answers of a full test (Parts 1–3) → one mark for the whole test, as an examiner
//                 gives it. With the recording (see below) the AI listens to the student: it marks Pronunciation, and
//                 result.heard says what was really said, answer by answer. Without one it only reads the browser's
//                 transcript, and Pronunciation is left out. For a whole test the site sends what was heard before:
//                 each answer's { heard: true, pronunciation: { band, comment } }, and what was counted in it, as
//                 used: { words, grammar, clean }.
//                 The recording: Content-Type text/plain, the JSON on the first line, then a 16 kHz mono WAV as base64.
//                 The worker passes it on without unpacking it (the free plan has 10 ms of processor time) and never
//                 keeps it.
//   - "analyse":  { paragraphs: [text], questions: [{ n, text, answer }] } → { result: { evidence: { n: sentence },
//                 synonyms: [{ n, q, p, uq, up }] } } — the answer sentences and the synonym table (the Constructor's
//                 "Fill with AI" button, and tests that came without them). Sentences not found word for word in the
//                 passage are dropped, so the site never highlights something that isn't there. Synonyms are 1–3 words
//                 a side, copied from the question and the passage; uq / up are their Uzbek translations.
//   - "translate": { items: [{ text, context }] } → { result: { items: [{ text, uz, pos, en }] } } — a word or short phrase
//                 in Uzbek (Latin script) as it is used in its sentence, for the "select a word" popup and the word lists.
//   - "topic":    { title, text } → { result: { topic, words: [], card: { title, cue, points, part3title, part3 },
//                 task1: { prompt, chart }, task2: { prompt } } } — after you read an article: Speaking Part 2 & 3 and
//                 Writing Task 1 & 2 questions on its subject (you pick the words to use yourself while you read). The
//                 chart is checked (3–8 labels, 1–4 series, numbers only).
//   - "usage":    { word, meaning, sentence } → { result: { ok, comment, better } } — is the word used well in your own
//                 sentence? (the cards of the words you took from an article)
//   - "save" / "load": { code, data, updatedAt } — keeps your progress in sync between devices (needs a KV storage bound as
//                 IELTS_KV). The code is a long random "sync code" made by the site; whoever has it can read that progress.
// GET /status says whether the key and the storage are set up (never shows the key).
//
// Set up (once, about 5 minutes):
//   1. Google AI Studio (aistudio.google.com) → Get API key → Create API key (you can reuse Loom's key).
//   2. Cloudflare dashboard → Workers & Pages → Create → "Hello World" worker named ielts-ai → Edit code → paste this file
//      → Deploy.
//   3. The worker → Settings → Variables and Secrets → Add → Secret, name GEMINI_API_KEY, value = the key.
//   4. For sync between devices: Workers & Pages → KV → Create a namespace "ielts" → back in the worker → Settings →
//      Bindings → Add → KV namespace, variable name IELTS_KV, namespace "ielts".
//   5. Open https://ielts-ai.<your-name>.workers.dev/status — it should say "ai": true (and "sync": true).
//      If your address is different, put it into js/config.js (AI_URL) or the site's Settings page.
// Free plan: Google may use what is sent (essays, recordings) to improve its products — keep private details out of them.

const ALLOWED_ORIGINS = ['https://baxod1rovvf.github.io'];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;   // for trying the site on your own computer
const VERSION = '2026-12-26c';
const HEARS = 2;                 // it listens to recordings (1 = the first try, whose "heard" could be a copy of the browser's text)
const COUNTS = 2;                // it counts the good words and the grammar in an answer (2 = and weighs the mistakes, small or big)
const DEFAULT_MODEL = 'gemini-flash-latest';
const HEDGE_SECONDS = 12, TOTAL_SECONDS = 100;                    // the site waits 120 s (Cloudflare doesn't count waiting time)
const LISTEN_HEDGE_SECONDS = 12; // feedback on a spoken answer: you wait for it during the test
const TALK_HEDGE_SECONDS = 16;   // the same for more than a minute of speech: hearing and marking it takes a small model longer
const MARK_HEDGE_SECONDS = 30;   // marking takes a full model longer: give it more time before a second model is asked too
const PER_MINUTE = { writing: 8, speaking: 30, analyse: 8, translate: 30, topic: 4, usage: 20, save: 40, load: 40, diag: 3 };   // per visitor (IP) per minute
const MAX_SYNC_BYTES = 4 * 1024 * 1024;
const MAX_SOUND_BYTES = 18 * 1024 * 1024;   // base64; Google takes 20 MB in one request
const seen = new Map();

function allowed(origin) { return ALLOWED_ORIGINS.includes(origin) || LOCAL_ORIGIN.test(origin); }
function cors(origin) {
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
}
function reply(body, status, origin) {
  return new Response(JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors(origin)) });
}
function tooMany(ip, job) {
  const key = job + '|' + ip, now = Date.now();
  const times = (seen.get(key) || []).filter(t => now - t < 60000);
  if (times.length >= PER_MINUTE[job]) return true;
  times.push(now); seen.set(key, times);
  return false;
}
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
const words = t => (String(t).trim().match(/\S+/g) || []).length;
const list = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
// a band from the AI: 6, "6", "6.5" or "Band 6" → 6 / 6.5; anything else → 0 (= not marked)
const band = v => { const m = String(v == null ? '' : v).match(/\d+(?:\.\d+)?/), n = m ? Number(m[0]) : NaN; return isFinite(n) ? Math.max(0, Math.min(9, Math.round(n * 2) / 2)) : 0; };

// IELTS rounds the average of the criteria: .25 goes up to .5 and .75 up to the next whole band.
function overall(bands) {
  const ok = bands.filter(b => typeof b === 'number' && b > 0);
  if (!ok.length) return 0;
  const avg = ok.reduce((a, b) => a + b, 0) / ok.length;
  const whole = Math.floor(avg), rest = avg - whole;
  return rest >= 0.75 ? whole + 1 : rest >= 0.25 ? whole + 0.5 : whole;
}

// Which models to try, best first. Google retires model names, so the worker asks Google which models this key can use
// (kept for 6 hours) and takes the newest Flash ones: full Flash first, then Flash-Lite. A GEMINI_MODEL variable, if set,
// is always tried first.
let cached = null;
async function modelList(env) {
  if (!cached || Date.now() - cached.at > 6 * 3600 * 1000) {
    let found = [];
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': env.GEMINI_API_KEY } });
      if (res.ok) found = pickModels(((await res.json()).models || []));
    } catch (e) { found = []; }
    cached = { at: Date.now(), found };
    if (!found.length) cached.at = Date.now() - 6 * 3600 * 1000 + 5 * 60 * 1000;   // couldn't ask: ask again in 5 minutes
  }
  return [env.GEMINI_MODEL].concat(cached.found, [DEFAULT_MODEL, 'gemini-flash-lite-latest']).filter((m, i, a) => m && a.indexOf(m) === i);
}
// Marking wants a full Flash model: a Flash-Lite one marks less carefully (it lets the mistakes pull every criterion down).
// So for marks the full models come first, one after another, and a Lite one joins only as the third, as a last resort
// (with a GEMINI_MODEL variable, that model stays first).
function forMarking(models, env) {
  const rest = models.filter(m => m !== env.GEMINI_MODEL), lite = m => /-lite/.test(m);
  const full = rest.filter(m => !lite(m)), lites = rest.filter(lite);
  return [env.GEMINI_MODEL].concat(full.slice(0, 2), lites.slice(0, 1), full.slice(2), lites.slice(1)).filter(Boolean);
}
// Recordings go to the small (Lite) models first: they hear well and answer in seconds, while a large model that has used up
// its small free limit makes you wait when it gets a sound file. A test has about 16 answers, so this also keeps the large
// models' limit for the marks of whole tests and essays. The older Lite is first: in tests it wrote down the student's
// grammar mistakes most faithfully (the newer one sometimes corrected them).
function forListening(models, env) {
  const v = m => { const x = m.match(/^gemini-(\d+(?:\.\d+)?)-/); return x ? parseFloat(x[1]) : 99; };   // ("-latest" names last)
  const rest = models.filter(m => m !== env.GEMINI_MODEL), lite = m => /-lite/.test(m);
  return [env.GEMINI_MODEL].concat(rest.filter(lite).sort((a, b) => v(a) - v(b)), rest.filter(m => !lite(m))).filter(Boolean);
}
// From Google's list: text models named like gemini-3.8-flash / gemini-3.8-flash-lite (previews last). The order mixes
// them so a busy newest model doesn't hold everything up: newest Flash, newest Flash-Lite (fast, rarely busy), the next
// Flash, the oldest Flash (a different, settled model), then the rest. At most 7.
function pickModels(list) {
  const rows = [];
  for (const m of list) {
    const name = String(m && m.name || '').replace(/^models\//, '');
    if (!(m.supportedGenerationMethods || []).includes('generateContent')) continue;
    const x = name.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?(-preview[\w-]*)?$/);
    if (!x) continue;
    rows.push({ name, v: parseFloat(x[1]), lite: !!x[2], preview: !!x[3] });
  }
  rows.sort((a, b) => (a.preview - b.preview) || (b.v - a.v));
  const full = rows.filter(r => !r.lite && !r.preview), lite = rows.filter(r => r.lite && !r.preview);
  const order = [full[0], lite[0], full[1], full[full.length - 1]].concat(rows);
  return order.filter((r, i) => r && order.indexOf(r) === i).slice(0, 7).map(r => r.name);
}

// Asks Gemini. The first model in the list is asked at once; if it hasn't answered after HEDGE_SECONDS, the next one is
// asked too (and so on), and the first good answer wins — so one slow or stuck model can't use up all the time. A model
// that is missing (404), busy (any 5xx: with sound files also 520) or out of today's free limit (429) hands over to the next
// one straight away. Only a refused key or request stops everything.
const nextModel = status => status === 404 || status === 429 || status >= 500;
// A model that just failed rests: for a few minutes it is asked last, so the next request doesn't wait for it again
// (404: retired · 429: out of its free limit · 5xx: busy · no answer for half a minute). Kept while the worker stays awake.
const resting = new Map();
const REST_MINUTES = { 404: 360, 429: 10 };
const rest = (model, status) => resting.set(model, Date.now() + (REST_MINUTES[status] || 2) * 60000);
// avoid: models that gave a useless answer to this very request
function inOrder(models, avoid) {
  const now = Date.now(), late = m => ((avoid || []).includes(m) ? 2 : 0) + ((resting.get(m) || 0) > now ? 1 : 0);
  return models.slice().sort((a, b) => late(a) - late(b));
}
async function askGemini(env, system, prompt, config, opts) {
  const hedgeSeconds = opts.hedge, bodyFor = requestBody(system, prompt, config, opts.sound), list = await modelList(env);
  const models = inOrder(opts.sound ? forListening(list, env) : opts.marking ? forMarking(list, env) : list, opts.avoid);
  const fails = [], ctrls = [], since = new Map();
  return new Promise(resolve => {
    let next = 0, running = 0, done = false, hedge = null;
    const finish = r => {
      if (done) return;
      done = true; clearTimeout(hedge); clearTimeout(all); ctrls.forEach(c => c.abort());
      since.forEach((t, m) => { if (Date.now() - t > 30000) rest(m, 504); });
      resolve(r);
    };
    const launch = () => {
      if (done) return;
      clearTimeout(hedge);
      if (next >= models.length) { if (!running) finish(failure(fails)); return; }
      const model = models[next++], ctrl = new AbortController();
      ctrls.push(ctrl); running++; since.set(model, Date.now());
      tryModel(env, model, bodyFor, ctrl.signal).then(r => {
        if (done) return;
        running--; since.delete(model);
        if (r.ok) { resting.delete(model); return finish(r); }
        fails.push(r.last);
        if (nextModel(r.last.status)) rest(model, r.last.status);
        if (r.fatal) return finish(failure(fails));
        launch();
      });
      hedge = setTimeout(launch, (hedgeSeconds || HEDGE_SECONDS) * 1000);
    };
    const all = setTimeout(() => { fails.push({ status: 504, why: 'no model answered within ' + TOTAL_SECONDS + ' s' }); finish(failure(fails)); }, TOTAL_SECONDS * 1000);
    launch();
  });
}
// What is sent to Google, for one thinking setting (made once and used again for the next model). A recording is put between
// the two halves of the JSON as it came: turning megabytes into JSON for every model would cost too much processor time.
function requestBody(system, prompt, config, sound) {
  const made = new Map(), HOLE = '"data":"@@SOUND@@"';
  const parts = (sound ? [{ inlineData: { mimeType: 'audio/wav', data: '@@SOUND@@' } }] : []).concat({ text: prompt });
  return think => {
    const key = JSON.stringify(think);
    if (made.has(key)) return made.get(key);
    const json = JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }],
      generationConfig: think ? Object.assign({ thinkingConfig: think }, config) : config });
    let body = json;
    if (sound) {
      const at = json.indexOf(HOLE) + 8, enc = new TextEncoder(), a = enc.encode(json.slice(0, at)), b = enc.encode(json.slice(at + 9));
      body = new Uint8Array(a.length + sound.length + b.length);
      body.set(a, 0); body.set(sound, a.length); body.set(b, a.length + sound.length);
    }
    made.set(key, body);
    return body;
  };
}
// One model. → { ok: true, model, text, ms } or { ok: false, last: { status, why }, fatal }
async function tryModel(env, model, bodyFor, signal) {
  const t0 = Date.now();
  // a little thinking: enough for marking, much faster. A model that doesn't take the setting is asked again without it.
  for (const think of [thinking(model), null]) {
    let res;
    try {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST', signal,
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'content-type': 'application/json' },
        body: bodyFor(think)
      });
    } catch (e) { return { ok: false, last: { status: 504, model, why: model + ' took too long' } }; }
    if (res.ok) {
      let data;
      try { data = await res.json(); } catch (e) { return { ok: false, last: { status: 502, model, why: model + ' sent a broken answer' } }; }
      const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
      const text = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim();
      if (!text) return { ok: false, last: { status: 502, model, why: model + ' sent an empty answer' } };
      return { ok: true, model, text, ms: Date.now() - t0 };
    }
    let why = '';
    try { why = ((await res.json()).error || {}).message || ''; } catch (e) { why = ''; }
    if (think && res.status === 400 && /think/i.test(why)) continue;   // the setting was refused → same model, without it
    return { ok: false, last: { status: res.status, model, why }, fatal: !nextModel(res.status) };
  }
  return { ok: false, last: { status: 400, model, why: 'refused' }, fatal: false };
}
function failure(fails) {
  const keyBad = fails.find(f => f.status === 401 || f.status === 403 || (f.status === 400 && /api[ _]?key/i.test(f.why || '')));
  if (keyBad) return { ok: false, status: 502, error: 'Google refused the key (' + keyBad.status + ': ' + String(keyBad.why).slice(0, 160) + ')' };
  if (fails.length && fails.every(f => f.status === 429)) return { ok: false, status: 502, error: "today's free limit is used up — try again tomorrow" };
  const last = fails[fails.length - 1] || { status: 504, why: '' };
  const plain = last.status === 504 ? 'Google took too long' : 'Google is busy — try again in a minute';
  return { ok: false, status: 502, refused: fails.some(f => f.status === 400), error: plain + ' (' + fails.map(f => (f.model || '') + ' ' + f.status).join(', ') + ')' };
}
// Gemini 2.x takes a thinking budget (tokens); Gemini 3 and the "-latest" names take a level.
function thinking(model) { return /^gemini-2\./.test(model) ? { thinkingBudget: 1024 } : { thinkingLevel: 'low' }; }
// The answer as JSON: as it is, without a ``` fence, or the part from the first { to the last } (some models add a line).
function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return JSON.parse(t); } catch (e) { /* try the braces */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { /* not JSON */ } }
  return null;
}
async function askJson(env, system, prompt, temperature, opts) {
  opts = opts || {};
  const r = await askGemini(env, system, prompt, { maxOutputTokens: opts.tokens || 8000, temperature: temperature == null ? 0.2 : temperature, responseMimeType: 'application/json' }, opts);
  if (!r.ok) return r;
  const json = parseJson(r.text);
  return json && typeof json === 'object' ? { ok: true, model: r.model, json } : { ok: false, shape: true, model: r.model, status: 502, error: 'The AI did not answer in the right shape' };
}
// For marking: the answer must give a band for every criterion (and, with a recording, prove that it listened). A broken or
// half answer is asked for once more, quietly, from another model (Google failing is not asked again: every model was tried
// already).
async function askMarks(env, system, prompt, keys, opts) {
  opts = opts || {};
  const good = o => o && o.criteria && keys.every(k => band(o.criteria[k] && o.criteria[k].band) > 0) && (!opts.proof || opts.proof(o));
  const t0 = Date.now(), avoid = [];
  let r;
  for (let i = 0; i < 2 && Date.now() - t0 < 60000; i++) {
    r = await askJson(env, system, prompt, 0.2, { tokens: 12000, hedge: opts.hedge || MARK_HEDGE_SECONDS, marking: true, sound: opts.sound, avoid });
    if (r.ok && good(r.json)) return r;
    if (!r.ok && !r.shape) return r;
    avoid.push(r.model);
  }
  return { ok: false, status: 502, useless: true, error: 'The AI did not give a band for every part of the mark — try again' };
}
const fixList = (a, n, len) => list(a, n).map(t => clip(t, len)).filter(Boolean);
// The mistakes, the big ones first
const fixMistakes = (a, n) => list(a, n).filter(m => m && m.wrong && m.right && squash(m.wrong) !== squash(m.right))
  .map(m => ({ wrong: clip(m.wrong, 500), right: clip(m.right, 500), why: clip(m.why, 300), size: sizeOf(m), kind: !m.kind || /gramm|punct/i.test(m.kind) ? 'grammar' : 'lexical' }))
  .sort((x, y) => (y.size === 'big') - (x.size === 'big'));
// The words that a correction changes: "They was asking" → "They were asking": was → were, 5 letters from the start
function difference(m) {
  const a = plain(m.wrong).trim().split(' '), b = plain(m.right).trim().split(' ');
  let from = 0;
  while (a.length && a[0] === b[0]) { from += a.shift().length + 1; b.shift(); }
  while (a.length && a[a.length - 1] === b[b.length - 1]) { a.pop(); b.pop(); }
  return { a, b, from };
}
// The AI says how big a mistake is. But a little word, another form of the same word or a letter is always small: a careless
// model calls those big too. (without a size from the AI: big when it changes three words or more)
const LITTLE = /^(an?|the|in|on|at|to|of|for|from|with|by|about|into|as|that|and|is|are|was|were|am|be|been|being|has|have|had|do|does|did|will|would|can|could|this|these|those|it|its|much|many|some|any|(is|are|was|were|has|have|had|do|does|did)n't|i'm|it's)$/;
const stem = w => root(w).replace(/y$/, 'i');
const near = (x, y) => {      // one letter too many, missing, wrong or swapped
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  const a = x.slice(i), b = y.slice(i);
  return i > 0 && x.length > 3 && (a.slice(1) === b || a === b.slice(1) || a.slice(1) === b.slice(1) || (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2)));
};
// forms of one word that the endings don't show
const FORMS = ('go went gone|buy bought|bring brought|think thought|teach taught|catch caught|fight fought|tell told|sell sold|say said|pay paid|get got gotten|forget forgot forgotten|give gave given|take took taken|' +
  'make made|come came|become became|know knew known|grow grew grown|throw threw thrown|fly flew flown|draw drew drawn|see saw seen|eat ate eaten|write wrote written|ride rode ridden|drive drove driven|' +
  'speak spoke spoken|break broke broken|choose chose chosen|wake woke woken|wear wore worn|steal stole stolen|find found|meet met|feel felt|keep kept|sleep slept|leave left|lose lost|spend spent|send sent|build built|' +
  'lend lent|hear heard|hold held|stand stood|understand understood|win won|run ran|begin began begun|drink drank drunk|swim swam swum|sing sang sung|sit sat|fall fell fallen|do does did done|mean meant|learn learnt|' +
  'child children childs|man men mans|woman women womans|person people persons|life lives|wife wives|foot feet|tooth teeth|good better best|bad worse worst').split('|').map(g => g.split(' '));
const alike = (x, y) => stem(x) === stem(y) || near(x, y) || FORMS.some(g => [x, y].every(w => g.includes(w) || g.includes(stem(w))));
const denies = words => words.some(w => /n't$|^(not|no|never)$/.test(w));      // (a "not" too many turns the meaning round)
function sizeOf(m) {
  const { a, b } = difference(m), x = a.filter(w => !LITTLE.test(w)), y = b.filter(w => !LITTLE.test(w)), said = String(m.size || '');
  if (a.length < 5 && b.length < 5 && x.length < 3 && x.length === y.length && denies(a) === denies(b) && x.every((w, i) => alike(w, y[i]))) return 'small';
  return /big|major|serious/i.test(said) ? 'big' : /small|minor|slip/i.test(said) || (a.length < 3 && b.length < 3) ? 'small' : 'big';
}
const ASK_SIZE = 'and its size: "small" or "big", as explained above';
// Better words are for the simple ones: left to itself the AI likes to change the student's best words. (good: the words counted)
const askBetter = (n, what, did) => 'suggest up to ' + n + ' better ' + what + ' where the vocabulary is basic, repeated or unnatural, never for one of ' +
  'the good words ("word" is what the student ' + did + ', "instead" is the better one); ';
const fixBetter = (a, text, good) => {
  let rows = list(a, 10).map(b => ({ word: clip(b && b.word, 80), instead: clip(b && b.instead, 80), why: clip(b && b.why, 200) }))
    .filter(b => plain(b.word).trim() && plain(b.instead).trim() && plain(b.word) !== plain(b.instead));
  // (a small model sometimes swaps the two sides of the whole list: the student's word is the one that is in the answer)
  const said = plain(text), swapped = b => !place(said, b.word) && !!place(said, b.instead);
  if (rows.filter(swapped).length > rows.filter(b => place(said, b.word)).length) rows = rows.map(b => swapped(b) ? { word: b.instead, instead: b.word, why: b.why } : b);
  return rows.filter(b => { const word = plain(b.word), to = plain(b.instead); return !good.some(w => { const g = plain(w.text); return g.includes(word) || (word.includes(g) && !to.includes(g)); }); });
};
const fixCriterion = c => ({ band: band(c && c.band), comment: clip(c && c.comment, 600) });

// ---------- The official band descriptors (IELTS Writing, May 2023; IELTS Speaking), written out for the AI ----------
// "(limits)" marks the features printed in bold in the descriptors: they keep the band down.
const W_TA1 = 'TASK ACHIEVEMENT (Academic Task 1)\n' +
  '9: all the requirements of the task are fully and appropriately satisfied; extremely rare lapses in content.\n' +
  '8: covers all the requirements appropriately, relevantly and sufficiently; key features are skilfully selected and clearly presented, highlighted and illustrated; occasional omissions or lapses in content.\n' +
  '7: covers the requirements; content relevant and accurate, a few omissions or lapses; format appropriate; key features covered and clearly highlighted but could be more fully or appropriately illustrated or extended; presents a clear overview, the data are appropriately categorised, main trends or differences are identified.\n' +
  '6: focuses on the requirements; appropriate format; key features covered and adequately highlighted; a relevant overview is attempted; information appropriately selected and supported using figures/data; some irrelevant, inappropriate or inaccurate information in areas of detail; some details may be missing (or excessive).\n' +
  '5: generally addresses the requirements; the format may be inappropriate in places; key features not adequately covered; the recounting of detail is mainly mechanical; (limits) there may be no data to support the description; a tendency to focus on details without referring to the bigger picture; irrelevant, inappropriate or inaccurate material in key areas; limited detail.\n' +
  '4: an attempt to address the task; few key features selected; (limits) the format may be inappropriate; key features presented may be irrelevant, repetitive, inaccurate or inappropriate.\n' +
  '3: does not address the requirements (possibly a misunderstanding of the data); key features largely irrelevant; limited information, used repetitively.\n' +
  '2: the content barely relates to the task.\n';
const W_TR2 = 'TASK RESPONSE (Task 2)\n' +
  '9: the prompt is appropriately addressed and explored in depth; a clear and fully developed position directly answers the question(s); ideas relevant, fully extended and well supported; lapses extremely rare.\n' +
  '8: the prompt is appropriately and sufficiently addressed; a clear and well-developed position; ideas relevant, well extended and supported; occasional omissions or lapses.\n' +
  '7: the main parts of the prompt are appropriately addressed; a clear and developed position; main ideas extended and supported but there may be a tendency to over-generalise or a lack of focus and precision in supporting ideas.\n' +
  '6: the main parts of the prompt are addressed (some more fully than others); appropriate format; a position directly relevant to the prompt, although the conclusions may be unclear, unjustified or repetitive; main ideas relevant but some insufficiently developed or unclear; some supporting arguments and evidence less relevant or inadequate.\n' +
  '5: (limits) the main parts of the prompt are incompletely addressed; the format may be inappropriate in places; a position is expressed but its development is not always clear; some main ideas, but limited and not sufficiently developed, and/or irrelevant detail; some repetition.\n' +
  '4: the prompt is tackled in a minimal way, or the answer is tangential (misunderstanding); (limits) the format may be inappropriate; a position is discernible only with careful reading; main ideas difficult to identify, lacking relevance, clarity and/or support; large parts may be repetitive.\n' +
  '3: no part of the prompt adequately addressed, or the prompt misunderstood; no relevant position; few ideas, irrelevant or undeveloped.\n' +
  '2: the content barely relates to the prompt; no position.\n';
const W_CC = task => 'COHERENCE AND COHESION\n' +
  '9: the message can be followed effortlessly; cohesion very rarely attracts attention; minimal lapses; paragraphing skilfully managed.\n' +
  '8: the message can be followed with ease; information and ideas logically sequenced, cohesion well managed; occasional lapses; paragraphing sufficient and appropriate.\n' +
  '7: logically organised with a clear progression throughout (a few minor lapses); a range of cohesive devices, including reference and substitution, used flexibly but with some inaccuracies or some over/under-use' + (task === 2 ? '; paragraphing generally used effectively, sequencing within paragraphs generally logical' : '') + '.\n' +
  '6: generally arranged coherently with a clear overall progression; cohesive devices used to some good effect but cohesion within and/or between sentences may be faulty or mechanical (misuse, overuse or omission); reference and substitution may lack flexibility or clarity, causing some repetition or error' + (task === 2 ? '; paragraphing may not always be logical and/or the central topic may not always be clear' : '') + '.\n' +
  '5: organisation evident but not wholly logical, may lack overall progression, though there is a sense of underlying coherence; the relationship of ideas can be followed but sentences are not fluently linked; limited/overuse of cohesive devices with some inaccuracy; repetitive because of inadequate or inaccurate reference and substitution' + (task === 2 ? '; (limits) paragraphing may be inadequate or missing' : '') + '.\n' +
  '4: ideas evident but not arranged coherently, no clear progression; relationships between ideas unclear or inadequately marked; some basic cohesive devices, inaccurate or repetitive; inaccurate use or lack of substitution or referencing' + (task === 2 ? '; may be no paragraphing and/or no clear main topic within paragraphs' : '') + '.\n' +
  '3: no apparent logical organisation; minimal use of sequencers or cohesive devices; difficulty identifying referencing.\n';
const W_LR = 'LEXICAL RESOURCE\n' +
  '9: full flexibility and precise use widely evident; a wide range of vocabulary used accurately and appropriately with very natural and sophisticated control; minor spelling/word-formation errors extremely rare.\n' +
  '8: a wide resource used fluently and flexibly to convey precise meanings; skilful use of uncommon and/or idiomatic items when appropriate, despite occasional inaccuracies in word choice and collocation; occasional spelling/word-formation errors with minimal impact.\n' +
  '7: the resource is sufficient to allow some flexibility and precision; some ability to use less common and/or idiomatic items; an awareness of style and collocation, though inappropriacies occur; only a few spelling/word-formation errors, not detracting from overall clarity.\n' +
  '6: the resource is generally adequate and appropriate for the task; the meaning is generally clear in spite of a rather restricted range or a lack of precision in word choice; a risk-taker shows a wider range but more inaccuracy or inappropriacy; some spelling/word-formation errors that do not impede communication.\n' +
  '5: the resource is limited but minimally adequate; simple vocabulary may be accurate but the range does not permit much variation; frequent lapses in the appropriacy of word choice and a lack of flexibility (frequent simplifications and/or repetitions); noticeable spelling/word-formation errors that may cause some difficulty for the reader.\n' +
  '4: (limits) the resource is limited and inadequate for or unrelated to the task; vocabulary basic and may be repetitive; inappropriate memorised phrases, formulaic language or language copied from the task; errors in word choice, word formation or spelling may impede meaning.\n' +
  '3: the resource is inadequate (possibly because the answer is far too short); over-dependence on input material or memorised language; errors predominate and may severely impede meaning.\n';
const W_GRA = 'GRAMMATICAL RANGE AND ACCURACY\n' +
  '9: a wide range of structures used with full flexibility and control; punctuation and grammar appropriate throughout; minor errors extremely rare.\n' +
  '8: a wide range of structures used flexibly and accurately; the majority of sentences are error-free, punctuation well managed; occasional non-systematic errors with minimal impact.\n' +
  '7: a variety of complex structures used with some flexibility and accuracy; grammar and punctuation generally well controlled, error-free sentences are frequent; a few errors may persist but do not impede communication.\n' +
  '6: a mix of simple and complex sentence forms but flexibility is limited; complex structures are less accurate than simple ones; errors in grammar and punctuation occur but rarely impede communication.\n' +
  '5: the range of structures is limited and rather repetitive; complex sentences are attempted but tend to be faulty, the greatest accuracy is on simple sentences; grammatical errors may be frequent and cause some difficulty for the reader; punctuation may be faulty.\n' +
  '4: a very limited range of structures; (limits) subordinate clauses are rare and simple sentences predominate; some accurate structures but frequent errors that may impede meaning; punctuation often faulty or inadequate.\n' +
  '3: sentence forms attempted but errors in grammar and punctuation predominate (except memorised phrases); (limits) the length may be too short to show control of sentence forms.\n';
const S_BANDS = 'FLUENCY AND COHERENCE\n' +
  '9: fluent with only very occasional repetition or self-correction; any hesitation is to prepare the content, not to find words or grammar; speech situationally appropriate, cohesive features fully acceptable; topic development fully coherent and appropriately extended.\n' +
  '8: fluent with only very occasional repetition or self-correction; hesitation occasionally used to find words or grammar, but most is content-related; topic development coherent, appropriate and relevant.\n' +
  '7: able to keep going and readily produce long turns without noticeable effort; some hesitation, repetition and/or self-correction, often mid-sentence, showing problems accessing appropriate language, but not affecting coherence; flexible use of spoken discourse markers, connectives and cohesive features.\n' +
  '6: able to keep going and willing to produce long turns; coherence may be lost at times because of hesitation, repetition and/or self-correction; uses a range of discourse markers, connectives and cohesive features, though not always appropriately.\n' +
  '5: usually able to keep going, but relies on repetition and self-correction and/or slow speech to do so; hesitations often come from mid-sentence searches for fairly basic words and grammar; overuse of certain discourse markers and connectives; more complex speech usually causes disfluency, simpler language may be fluent.\n' +
  '4: unable to keep going without noticeable pauses; speech may be slow with frequent repetition; often self-corrects; can link simple sentences but often with repetitive connectives; some breakdowns in coherence.\n' +
  '3: frequent, sometimes long pauses while searching for words; limited ability to link simple sentences and go beyond simple responses to questions; frequently unable to convey a basic message.\n' +
  '2: lengthy pauses before nearly every word; isolated words.\n' +
  'LEXICAL RESOURCE\n' +
  '9: total flexibility and precise use in all contexts; sustained use of accurate and idiomatic language.\n' +
  '8: a wide resource, readily and flexibly used to discuss all topics and convey precise meaning; skilful use of less common and idiomatic items despite occasional inaccuracies in word choice and collocation; effective paraphrase as required.\n' +
  '7: the resource is flexibly used to discuss a variety of topics; some ability to use less common and idiomatic items, an awareness of style and collocation, though inappropriacies occur; effective paraphrase as required.\n' +
  '6: the resource is sufficient to discuss topics at length; vocabulary use may be inappropriate but the meaning is clear; generally able to paraphrase successfully.\n' +
  '5: the resource is sufficient to discuss familiar and unfamiliar topics but with limited flexibility; attempts paraphrase but not always with success.\n' +
  '4: sufficient for familiar topics, but only basic meaning on unfamiliar topics; frequent inappropriacies and errors in word choice; rarely attempts paraphrase.\n' +
  '3: limited to simple vocabulary used mainly for personal information; inadequate for unfamiliar topics.\n' +
  'GRAMMATICAL RANGE AND ACCURACY\n' +
  '9: structures precise and accurate at all times, apart from slips characteristic of native speakers.\n' +
  '8: a wide range of structures, flexibly used; the majority of sentences are error-free; occasional inappropriacies and non-systematic errors; a few basic errors may persist.\n' +
  '7: a range of structures flexibly used; error-free sentences are frequent; simple and complex sentences used effectively despite some errors; a few basic errors persist.\n' +
  '6: a mix of short and complex sentence forms and a variety of structures with limited flexibility; errors frequently occur in complex structures but rarely impede communication.\n' +
  '5: basic sentence forms fairly well controlled for accuracy; complex structures attempted but limited in range, nearly always contain errors and may need reformulation.\n' +
  '4: basic sentence forms and some error-free short utterances; subordinate clauses rare; turns are short, structures repetitive, errors frequent.\n' +
  '3: basic sentence forms attempted but grammatical errors are numerous, except in apparently memorised utterances.\n';
const S_PRON = 'PRONUNCIATION\n' +
  '9: a full range of phonological features to convey precise and/or subtle meaning; flexible use of features of connected speech sustained throughout; effortlessly understood throughout. Accent has no effect on intelligibility.\n' +
  '8: a wide range of phonological features to convey precise and/or subtle meaning; can sustain appropriate rhythm; flexible use of stress and intonation across long utterances, despite occasional lapses; easily understood throughout; accent has minimal effect on intelligibility.\n' +
  '7: all the positive features of band 6, and some, but not all, of the positive features of band 8.\n' +
  '6: a range of phonological features, but control is variable; chunking generally appropriate, but rhythm may be affected by a lack of stress-timing and/or a rapid speech rate; some effective use of intonation and stress, but not sustained; individual words or phonemes may be mispronounced but this causes only occasional lack of clarity; can generally be understood throughout without much effort.\n' +
  '5: all the positive features of band 4, and some, but not all, of the positive features of band 6.\n' +
  '4: some acceptable phonological features, but the range is limited; some acceptable chunking, but frequent lapses in overall rhythm; attempts intonation and stress, but control is limited; individual words or phonemes frequently mispronounced, causing lack of clarity; understanding requires some effort and there may be patches that cannot be understood.\n' +
  '3: some features of band 2, and some, but not all, of the positive features of band 4.\n' +
  '2: few acceptable phonological features (possibly because the sample is insufficient); problems with delivery impair attempts at connected speech; words and phonemes mainly mispronounced, little meaning conveyed; often unintelligible.\n';
// how to use them (both skills)
const HOW_TO_MARK = 'How to mark: for each criterion, go through its descriptors from band 9 down and give the HIGHEST band whose ' +
  'positive features the answer FULLY fits (an answer must fully fit the positive features of a band to get it; a feature ' +
  'marked "(limits)" keeps the band down). Give a WHOLE band for each criterion (as examiners do). Judge each criterion ONLY on ' +
  'its own features in the descriptors: a mistake counts in the one criterion it belongs to and never lowers the others, so ' +
  'strong ideas and organisation still get their own, higher bands. Weigh the mistakes, do not just count them. A mistake is ' +
  '"small" when everybody understands the sentence at once: an article, a plural or third-person -s, a preposition, an ending, ' +
  'a comma, a spelling slip, a word that is only a little unnatural. It is "big" when the reader or listener has to stop, or ' +
  'understands something else: words missing or in the wrong order so that the sentence falls apart, or a tense, a form or a ' +
  'word that changes or hides the meaning. Small slips cost little and big mistakes cost much: an answer with four or five ' +
  'small slips never gets a lower band than a similar one with two or three big mistakes. The ' +
  'bands are often different — never give the same band to all of them by habit, and never let one weak criterion pull the ' +
  'others down. Be realistic: the band a trained IELTS examiner would give, neither kinder nor harsher. Write each ' +
  'criterion\'s "comment" first, then its "band": in the comment (2–3 short sentences, simple English) say which features of ' +
  'that band the answer shows, quote a short example from the answer, and say exactly what is missing for the next band up. ';

// ---------- What the answer shows (both skills) ----------
// Asked only for bands, the AI described a 6 and gave a 6, whatever good words and grammar the answer had. So it first lists
// them, word for word, and answers plain facts with true or false. The code looks for each one in the answer, counts them and
// works out the band they earn; the mark is never lower. The descriptors give a band to whoever fully fits its features:
//   6: the FACTS of the criterion are true (a 5 is for real limits, not for a few slips)
//   7: "some ability to use less common and idiomatic items"; "a range of structures" and "error-free sentences are frequent"
//   8: "a wide resource", its words precise; "a wide range of structures" and "the majority of sentences are error-free"
const FACTS = { fluency: ['keepsGoing'], lexical: ['enoughWords', 'meaningClear'], grammar: ['simpleAndComplex', 'mistakesRarelyConfuse'], pronunciation: ['easyToUnderstand'] };
const FACTS_78 = { lexical: ['preciseWords'], grammar: ['errorFreeOften', 'errorFreeMost'] };
const FACT = {
  keepsGoing: 'the student keeps talking for as long as this part asks and does not depend on repetition, self-correction or slow speech to do it (some repetition, hesitation or "um" is fine)',
  enoughWords: 'they have enough words to deal with the topic at length',
  meaningClear: 'the meaning is clear, even where a word is not the best one',
  preciseWords: 'the words are exact and natural nearly everywhere; a wrong or unnatural choice is rare',
  simpleAndComplex: 'they use both simple sentences and complex ones (because, when, if, who, that…)',
  mistakesRarelyConfuse: 'grammar mistakes, even frequent ones, rarely make the meaning hard to follow',
  errorFreeOften: 'about half of the sentences, or more, have no grammar mistake',
  errorFreeMost: 'most of the sentences, clearly more than half, have no grammar mistake',
  easyToUnderstand: 'the pronunciation can generally be understood without much effort'
};
// the words alone, with a space around each: "People-pleaser," → " people pleaser "
const plain = t => ' ' + String(t == null ? '' : t).toLowerCase().replace(/[’‘`´]/g, "'").replace(/[^a-z0-9']+/g, ' ').replace(/(^| )'+|'+(?= |$)/g, '$1').trim() + ' ';
// past participles: those that can't be another form, and those that can ("I'd come"); never "we have limited time"
const any = s => '(?:' + s.split(' ').join('|') + ')';
const DONE = '(?!(?:[a-z]*[^r]eed|breed|hundred|limited|mixed|advanced|skilled|qualified|experienced|educated|talented|detailed|related|crowded) )(?:[a-z]{2,}ed|' +
  any('beaten been begun bitten blown born broken brought built burnt bought caught chosen dealt done drawn driven eaten fallen fed felt forgotten found frozen given gone grown had heard held hidden ' +
  'kept known laid learnt led left lit lost made meant met paid proven ridden risen said seen sent shown shot slept sold sought spent spoken stood stolen struck sung swum taken taught thought thrown ' +
  'told torn understood woken won worn written') + ')';
const DONE2 = '(?:' + DONE + '|' + any('become come cost cut hit hurt let put read run set shut spread') + ')';
const DOING = '(?!' + any('interesting amazing boring exciting challenging tiring surprising annoying confusing relaxing frustrating disappointing nothing something anything everything during') + ' )[a-z]{2,}ing';
// The kinds of grammar that show range, and what a quote must have in it to be one (so a wrong name doesn't count)
const with2 = s => new RegExp("(?: (?:" + s.split(' ').join('|') + "))(?: [a-z']+){0,2} " + DONE2 + ' ');      // (up to two words between)
const HAVE = /\b(have|has|haven't|hasn't)\b|'(ve|s)\b/, WOULD = /\b(would|could|might|wouldn't|couldn't)\b|'d\b/, IF_WOULD = /\b(if|would|could|might|wouldn't|couldn't)\b|'d\b/, ING = /\w{2}ing\b/;
const KINDS = {
  'used to': [/\bused? to\b/], 'going to': [/\b(going to|gonna)\b/], 'present perfect': [with2("have has haven't hasn't [a-z]+'ve [a-z]+'s"), new RegExp('^(?!.* been ' + DOING + ' )')], 'present perfect continuous': [HAVE, /\bbeen\b/, ING],
  'past perfect': [with2("had hadn't [a-z]+'d")], 'past continuous': [/\b(was|were|wasn't|weren't)\b/, ING], 'future perfect or continuous': [/\b(will|won't|have|be)\b|'ll\b/],
  'passive': [with2("am is are was were be been being get gets got isn't aren't wasn't weren't [a-z]+'(?:m|s|re)")], 'relative clause': [], 'first conditional': [/\b(if|unless)\b/], 'second conditional': [WOULD, new RegExp("^(?!.* have(?: [a-z']+)? " + DONE2 + ' )')],
  'third conditional': [IF_WOULD, with2("had hadn't have [a-z]+'d [a-z]+'ve")], 'mixed conditional': [IF_WOULD],
  'wish or if only': [/\b(wish|wished|if only)\b/], 'reported speech': [], 'modal of guess or regret': [/\b(might|must|may|could|should|can't|couldn't|shouldn't)\b/],
  'contrast clause': [/\b(although|though|while|whereas|even if|despite|in spite)\b/], 'time or reason clause': [], 'noun clause': [], 'participle clause': [],
  '-ing form as the subject': [ING], 'comparison': [], 'inversion': [], 'cleft sentence': [], 'so or such … that': [/\b(so|such)\b/]
};
// (examples for the ones that a small model mixes up)
const LIKE = { 'modal of guess or regret': 'must be tired, should have gone', 'time or reason clause': 'because…, when…, until…', 'noun clause': 'I think that…, what he said', 'participle clause': 'Living alone, he…',
  '-ing form as the subject': 'Swimming helps', 'inversion': 'Not only does he…', 'cleft sentence': 'What I like is…' };
const KIND_NAMES = Object.keys(KINDS).sort((a, b) => b.length - a.length).map(k => [k, plain(k)]);      // (longest first)
// The kinds that the code can find by itself, so that they count even when the AI leaves them out or calls them something
// else. Each looks at one sentence in plain text; what only looks like one is left out ("I'm used to it", "going to school",
// "I have got a car", "I'd come").
const FIND = (() => {
  const adv = '(?: ' + any('not never ever always already just also really recently lately only still even finally actually probably definitely often') + ')*';
  const verb = any('be have do go get make take give see say tell talk speak think know feel like love hate want need try use find live stay move study learn read write play watch listen visit travel meet ' +
    'help spend save pay buy sell eat drink cook walk run swim drive ride teach start stop finish pass fail win lose join enter apply become change grow build open close show share explain describe ' +
    'discuss ask answer call invite believe wait leave come bring keep put turn continue improve develop prepare practise practice participate focus organise organize celebrate graduate happen increase ' +
    'decrease rise fall cost lead cause create replace affect disappear solve face end look wear agree avoid enjoy struggle argue fight cry laugh dream collect draw paint sing dance exercise train');
  const past = 'had(?!' + adv + ' ' + DONE2 + ' )|' + any("were was could didn't weren't wasn't went got knew saw came became took gave made won lost found met spent spoke lived") + '|[a-z]{2,}ed';
  const have = "(?<! " + any("would could should might must may will to do does did not don't doesn't didn't wouldn't couldn't shouldn't won't can't cannot i'll you'll he'll she'll we'll they'll it'll i'd") +
    adv + ')', has = "(?:have|has|haven't|hasn't|i've|you've|we've|they've)", would = "(?:would|could|might|wouldn't|couldn't|[a-z]+'d)", some = n => "(?:[a-z0-9']+ ){1," + n + '}?';
  // (the parts of a conditional; not "she asked if…", "I'll see if…")
  const ask = any('ask asks asked asking wonder wonders wondered wondering know knows knew see check sure'), gap = "(?:[a-z0-9']+ ){0,24}?", haveDone = '(?:not |never |probably )?have' + adv + ' ' + DONE2 + ' ';
  const iff = '(?<! ' + ask + ' )(?<! ' + ask + ' (?:me|you|him|her|us|them) )if ', hadDone = '(?:' + some(4) + "(?:had|hadn't)|[a-z]+'d)" + adv + ' ' + DONE2 + ' ', wouldDo = would + ' (?!' + haveDone + ')[a-z]+ ', who = "(?:(?!(?:had|hadn't|[a-z]+'d) )[a-z0-9']+ ){1,3}?";
  const kinds = {
    'used to': '(?<! ' + any("am is are was were be been being get gets got getting isn't aren't wasn't weren't i'm you're we're they're he's she's it's") + "(?: not| still| also| quite| so| never| already| often| [a-z]+ly)?) (?:used|didn't use|did not use) to (?:" + verb + '|work|sleep) ',
    'going to': " (?:am|is|are|was|were|isn't|aren't|wasn't|weren't|[a-z]+'(?:m|re|s))" + adv + ' (?:going to|gonna) ' + verb + ' ',
    'present perfect continuous': have + ' (?:' + has + "|[a-z]+'s)" + adv + ' been' + adv + ' ' + DOING + ' ',
    'present perfect': have + ' (?:' + has + adv + ' (?!been' + adv + ' [a-z]{2,}ing )' + DONE2 + "|[a-z]+'s" + adv + ' been(?!' + adv + ' [a-z]{2,}ing)) ',
    'past perfect': "(?<! (?:if|wish|wished|only|unless)(?: [a-z']+){1,3}) (?:(?:had|hadn't)" + adv + ' ' + DONE2 + "|(?:i|you|he|she|we|they|it)'d" + adv + ' ' + DONE + ') ',
    'third conditional': ' ' + iff + hadDone + gap + would + ' ' + haveDone + '| ' + would + ' ' + haveDone + gap + iff + hadDone,
    'mixed conditional': ' ' + iff + hadDone + gap + wouldDo,
    'second conditional': ' ' + iff + who + '(?:' + past + ') ' + gap + wouldDo + "| (?:would|could|wouldn't|couldn't|i'd|we'd) (?!" + haveDone + ')' + some(12) + iff + who + '(?:' + past + ') ',
    'first conditional': ' (?:' + iff + '|unless )' + some(14) + "(?:will|won't|[a-z]+'ll) | (?:will|won't|[a-z]+'ll) " + some(12) + '(?:' + iff + '|unless )',
    'passive': " (?:am|is|are|was|were|be|being|been|isn't|aren't|wasn't|weren't)" + adv + ' (?!' + any('bored born confused crowded depressed disappointed done dressed excited experienced finished frustrated gone had interested married motivated pleased relaxed ' +
      'retired satisfied scared shocked stressed supposed surprised tired used worried') + ' )' + DONE + ' ',
    'relative clause': " [a-z0-9']+(?<! " + any('know knows knew wonder wondered ask asks asked asking see remember understand and but or so tell told me you him her us them about on in at for with decide decided choose is are was were to of idea no matter that') + ') (?:who|which|whose) ' + some(2),
    'contrast clause': ' (?:although|even though|whereas|even if) ' + some(3),
    'wish or if only': " (?:(?:wish|wishes|wished)(?: that)? (?:i|you|he|she|we|they|it|my|there|people)|if only) ",
    'modal of guess or regret': " (?:should|must|might|may|shouldn't)(?: not| never)? have" + adv + ' ' + DONE2 + ' '
  };
  // (with a word before it and two after, so that the quote can be understood)
  return Object.keys(kinds).map(k => [k, new RegExp((/^ \[/.test(kinds[k]) ? '' : "(?: [a-z0-9']+)?") + '(?:' + kinds[k] + ")(?:[a-z0-9']+ ){0,2}")]);
})();
const sentencesOf = text => String(text).split(/[.!?…]+["'”’)]*\s+|\n+/);
// a piece of plain text as the student wrote it: "i've never been" → "I’ve never been"
const asWritten = (text, piece) => {
  const m = new RegExp(piece.trim().split(' ').map(w => w.replace(/'/g, "[’‘`´']")).join("[^A-Za-z0-9’‘`´']+") + '(?:-[A-Za-z0-9]+)*', 'i').exec(text);
  return squash(m ? m[0] : piece);
};
// How much is enough in an answer of n words, for a 7 and for an 8. Words in points: B2 gives 1, C1 and C2 give 2 (and some
// have to be C1 or C2). Grammar: how many different kinds (and some have to be more than the basic ones).
const BASIC = ['going to', 'past continuous', 'first conditional', 'time or reason clause', 'noun clause', 'comparison', '-ing form as the subject'];
const need = n => {
  const w = Math.max(3, Math.min(14, 2 + Math.floor(n / 40))), g = Math.max(3, Math.min(8, 2 + Math.floor(n / 60)));
  return { words: [w, Math.max(8, w * 2)], top: [Math.ceil(w / 6), Math.ceil(w / 2)], kinds: [g, g + 4], strong: [Math.ceil(g / 2), g] };
};
// What the AI is asked for: the instructions, and the first part of its JSON. keys: the criteria with facts; n: about how
// many words the answer has.
function askEvidence(keys, n) {
  const q = need(n), facts = k => FACTS[k].concat(FACTS_78[k] || []), has = k => keys.includes(k);
  return {
    text: '\n\nBEFORE the bands, collect what the student does WELL: go through the answer sentence by sentence and do not stop before the last one. ' +
      '"goodWords": every less common word or phrase used with the right meaning: exact words, topic words, natural ' +
      'collocations, phrasal verbs, idioms (for example "reluctant", "a tight budget", "come up with", "a blessing in ' +
      'disguise"). Copy each one exactly as it is in the answer (1 to 5 words) and give its CEFR level: "B2", "C1" or "C2". ' +
      'Leave out everyday words (A1 to B1: "important", "interesting", "nowadays", "a lot of"), words copied from the ' +
      'question and words used wrongly. "structures": go through this list and give every kind of grammar the student used ' +
      'correctly, once each, with the 2 to 8 words of the answer that show it, copied exactly: ' + Object.keys(KINDS).map(k => k + (LIKE[k] ? ' (' + LIKE[k] + ')' : '')).join(', ') +
      '. A slip elsewhere in the sentence does not matter. Never list anything that is not in the answer. "facts": answer ' +
      'each with true or false. ' + keys.map(k => facts(k).map(f => f + ': ' + FACT[f] + '. ').join('')).join('') +
      '\n\nWhat they mean for the bands: mistakes are normal in every band below 9, so never pick a low band because you found a ' +
      'few; look at the whole answer against the descriptors. ' +
      (has('fluency') ? 'Fluency and Coherence is at least 6 if keepsGoing is true. ' : '') +
      'Lexical Resource is at least 6 if enoughWords and meaningClear are true. For an answer of about ' + n + ' words it is ' +
      'at least 7 if it also has about ' + Math.ceil(q.words[0] / 2) + ' good words of level C1 or C2 (two of B2 count as one), ' +
      'and 8 or more if it has about ' + Math.ceil(q.words[1] / 2) + ' and preciseWords is true. Grammatical Range and Accuracy is ' +
      'at least 6 if simpleAndComplex and mistakesRarelyConfuse are true; at least 7 if it also has ' + q.kinds[0] + ' or more of ' +
      'the kinds of grammar, not only basic ones such as "going to", because-clauses and comparisons, and errorFreeOften is true; ' +
      '8 or more if it has ' + q.kinds[1] + ' or more and errorFreeMost is true. ' +
      (has('pronunciation') ? 'Pronunciation is at least 6 if easyToUnderstand is true. ' : '') +
      'So good words and a range of grammar raise these two bands: never stop at 6 by habit, and name the best ones in the ' +
      'comments. Give 5 or less only for real limits — in Grammar: the complex structures are few in kind and nearly always ' +
      'wrong — and name them in the comment; a few slips are not such a limit. Do not be kinder than an examiner either: a ' +
      'weak answer has short lists and false facts, and gets its low band.\n\n',
    json: '"goodWords":[{"text":"","level":""}],"structures":[{"name":"","text":""}],"facts":{' +
      keys.map(k => facts(k).map(f => '"' + f + '":"true or false"').join(',')).join(',') + '},'
  };
}
const isTrue = v => /^(true|yes)$/i.test(String(v));
// where a quote is in such a text, from a given place on (one that was shortened with … by its pieces) → [from, to] or null
function place(said, quote, start) {
  let from = -1, at = start || 0;
  for (const bit of String(quote == null ? '' : quote).split(/…|\.{3}/).map(plain).filter(b => b.trim())) {
    const i = said.indexOf(bit, at);
    if (i < 0) return null;
    if (from < 0) from = i;
    at = i + bit.length - 1;
  }
  return from < 0 ? null : [from, at];
}
// the words that a correction changes, as a place in the text, or null
function changed(said, m) {
  const p = place(said, m.wrong), d = difference(m), from = p ? p[0] + 1 + d.from : 0;
  return p && d.a.length ? [from, from + d.a.join(' ').length] : null;
}
// What the AI listed, looked for again in the student's own words. rows: the answers [{ text, question, used }]; used: what
// was counted in that answer before (a whole test). most: how many mistakes the AI was asked for at most.
function evidence(o, rows, most, whole) {
  const slips = fixMistakes(o.mistakes, most), full = slips.length >= most, earlier = rows.map(r => r.used || {});
  const texts = rows.map(r => { const said = plain(r.text); return { said, asked: plain(r.question), broken: slips.map(m => changed(said, m)).filter(Boolean) }; });
  // it is there, and not only where a mistake was made
  const there = (t, quote) => {
    for (let p = place(t.said, quote); p; p = place(t.said, quote, p[0] + 1)) if (!t.broken.some(b => b[0] < p[1] && b[1] > p[0])) return true;
    return false;
  };
  const good = [], grammar = [];
  for (const x of list(o.goodWords, 60).concat(...earlier.map(u => list(u.words, 30)))) {
    const text = squash(clip(x && x.text, 80)), p = plain(text), level = String((x && x.level) || 'B2').toUpperCase().match(/B2|C1|C2/), one = words(text) === 1 ? root(text) : '';
    if (!level || !p.trim() || words(p) > 7) continue;
    if (good.some(g => g.p.includes(p) || p.includes(g.p) || (one.length > 1 && one === g.one))) continue;      // (each once)
    if (texts.some(t => there(t, text) && !t.asked.includes(p))) good.push({ text, level: level[0], p, one });
  }
  for (const x of list(o.structures, 60).concat(...earlier.map(u => list(u.grammar, 30)))) {
    const text = squash(clip(x && x.text, 160)), called = plain(x && x.name), name = (KIND_NAMES.find(k => called.includes(k[1])) || [])[0];
    if (!name || grammar.some(g => g.name === name) || !KINDS[name].every(re => re.test(plain(text))) || !texts.some(t => there(t, text))) continue;
    grammar.push({ name, text });
  }
  // (an answer of a whole test was searched when it was marked)
  rows.forEach((r, i) => { if (!r.used) for (const s of sentencesOf(r.text)) for (const [name, re] of FIND) {
    if (grammar.some(g => g.name === name)) continue;
    const m = re.exec(plain(s));
    if (m && there(texts[i], m[0])) grammar.push({ name, text: asWritten(s, m[0]) });
  } });
  const of = kind => slips.filter(m => m.kind === kind), sizes = xs => [xs.length, xs.filter(m => m.size === 'big').length];
  return { words: good.map(({ text, level }) => ({ text, level })), grammar, clean: whole ? cleanTest(earlier) : cleanSentences(rows, of('grammar'), !full),
    slips: { grammar: sizes(of('grammar')), lexical: sizes(of('lexical')) }, full, mistakes: slips.map(({ kind, ...m }) => m) };
}
// How many sentences have no grammar mistake, and how many have a big one → [10, 13, 1] (10 and 1 of 13), or null when it
// can't be told: the browser's own text has no full stops, and an AI that lists as many mistakes as it may leaves some out.
function cleanSentences(rows, slips, all) {
  const text = rows.map(r => r.text).join('\n'), sentences = sentencesOf(text).map(plain).filter(s => words(s) > 1);
  if (!sentences.length || words(text) / sentences.length > 40) return null;
  const bad = new Set(), big = new Set();
  slips.forEach((m, i) => { const at = sentences.findIndex(s => place(s, m.wrong)), key = at < 0 ? 'x' + i : at; bad.add(key); if (m.size === 'big') big.add(key); });
  const n = sentences.length, clean = [Math.max(0, n - bad.size), n, Math.min(n, big.size)];
  return all || clean[0] < clean[1] / 2 ? clean : null;
}
// The same for a whole test: added up from what was counted in its answers, when most of them have it
function cleanTest(earlier) {
  const known = earlier.map(u => list(u.clean, 3).map(Number)).filter(c => c.length > 1 && c[0] >= 0 && c[1] >= c[0]);
  const sum = known.reduce((s, c) => s.map((x, i) => x + (c[i] || 0)), [0, 0, 0]);
  return known.length >= earlier.length * 0.6 && sum[1] ? sum : null;
}
// How much the mistakes of one criterion cost, in an answer of n words: a big one costs its whole sentence and a small slip
// half of it. → t: sentences, big: with a big mistake, bad: with any, known: false when the AI's list is not complete
function weigh(key, s, n) {
  const c = s.clean, [all, big] = s.slips[key] || [0, 0], t = c ? c[1] : Math.max(1, Math.round(n / 15));
  return c && key === 'grammar' ? { t, all, big: c[2], bad: t - c[0], known: true } : { t, all, big, bad: all, known: !s.full };
}
// The band that the facts and the lists earn for one criterion, in an answer of n words (0: nothing to say about it).
// mild: as if its big mistakes were small slips
function earned(key, facts, s, n, mild) {
  const w = weigh(key, s, n), big = mild ? 0 : w.big, cost = big + (w.bad - big) / 2;
  // (with only small slips the meaning is clear, whatever the AI says: that is what small means)
  const yes = f => isTrue((facts || {})[f]) || (/^(mistakesRarelyConfuse|meaningClear)$/.test(f) && w.all > 0 && !big);
  const q = need(n), top = s.words.filter(w => w.level !== 'B2').length, points = s.words.length + top, kinds = s.grammar.length;
  if (n < 20 || !(FACTS[key] || []).length || !FACTS[key].every(yes)) return 0;      // (a few words show nothing)
  if (key === 'lexical') return points >= q.words[1] && top >= q.top[1] && yes('preciseWords') ? 8 : points >= q.words[0] && top >= q.top[0] ? 7 : 6;
  if (key !== 'grammar') return 6;
  // an 8 when the mistakes cost no more than a fifth of the sentences, a 7 when no more than a quarter (with only small slips:
  // 60% and 50% of the sentences are right)
  const strong = s.grammar.filter(g => !BASIC.includes(g.name)).length, range = i => kinds >= q.kinds[i] && strong >= q.strong[i];
  return range(1) && yes('errorFreeMost') && (!w.known || cost <= w.t / 5) ? 8 : range(0) && (w.known ? cost <= w.t / 4 : yes('errorFreeOften')) ? 7 : 6;
}
// The most that one criterion can get when there are two big mistakes or more. In over a tenth of the sentences they are not
// the "occasional errors" of an 8, and in over a fifth not a 7 either; and they never get more than small slips would earn.
function limit(key, facts, s, n) {
  const w = weigh(key, s, n);
  if (w.big < 2) return 9;
  const mild = earned(key, facts, s, n, true);
  return w.big > w.t / 5 ? 6 : w.big > w.t / 10 ? Math.min(7, Math.max(6, mild)) : mild > 7 ? 9 : 7;
}
// The AI's mark of one criterion with what was counted, lifted to what it earns, or lowered when big mistakes don't allow it:
// then its comment no longer names the other bands
const EARNED = { lexical: 'You use less common words and phrases well.', grammar: 'You use a range of grammar, and many sentences have no mistake.' };
function markOf(key, c, facts, s, n) {
  const m = fixCriterion(c), most = limit(key, facts, s, n), to = Math.min(earned(key, facts, s, n), most);
  const without = bands => m.comment.replace(new RegExp('[^.!?]*\\bband\\s*[' + bands + ']\\b[^.!?]*[.!?]+', 'gi'), '').replace(/\s+/g, ' ').trim();
  if (m.band < to) { m.band = to; m.comment = without('1-' + to) || EARNED[key] || ''; }
  else if (m.band > most) { m.band = most; m.comment = (without(most + 1 + '-9') + ' It is not higher because of the big mistakes: they make the meaning hard to follow.').trim(); }
  if (key === 'lexical') m.used = s.words.slice(0, 40);
  if (key === 'grammar') { m.used = s.grammar; if (s.clean) m.clean = s.clean; }
  return m;
}

// ---------- Writing ----------
async function checkWriting(q, env) {
  const text = clip(q.text, 8000).trim();
  if (words(text) < 20) return { error: 'Write at least 20 words first', status: 400 };
  const task = Number(q.task) === 1 ? 1 : 2, minWords = task === 1 ? 150 : 250, count = words(text);
  const first = task === 1 ? 'Task Achievement' : 'Task Response', ask = askEvidence(['lexical', 'grammar'], count), most = 10;
  const system =
    'You are a trained, fair IELTS Academic Writing examiner helping one student prepare for the real exam. Mark the answer with ' +
    'the official IELTS Writing Task ' + task + ' band descriptors below: ' + first + ', Coherence and Cohesion, Lexical ' +
    'Resource, Grammatical Range and Accuracy.\n\n' + (task === 1 ? W_TA1 : W_TR2) + W_CC(task) + W_LR + W_GRA + '\n' + HOW_TO_MARK +
    'Rules from the descriptors: an answer under ' + minWords + ' words is not long enough to cover the task: it loses marks in ' + first +
    ' (and a very short one shows too little for high Lexical or Grammar bands); words copied from the question do not count ' +
    'and copied phrases are "language from the input material"; memorised or off-topic text cannot get a good band. ' +
    'Keep the four criteria apart. Read the answer first for its content and organisation only, as if its English had no ' +
    'mistakes, and decide ' + first + ' and Coherence and Cohesion; then look at the language. ' + first + ': only how fully ' +
    'and well the task is answered — ' + (task === 1 ? 'the overview, the key features selected and compared, accurate data, the format'
      : 'every part of the question, a clear position, how well the main ideas are extended and supported') + '; grammar, ' +
    'spelling and word choice do not lower it unless they make the ideas impossible to understand. Coherence and Cohesion: the ' +
    'logical order, progression, paragraphing, linking words and reference; mistakes inside a sentence do not lower it (a ' +
    'wrongly used linking word does). Lexical Resource: the range, precision and naturalness of the vocabulary, less common ' +
    'words, collocation, spelling and word formation; grammar mistakes do not count here (a wrong article, a missing plural -s ' +
    'or a wrong verb form is grammar, never word formation). Grammatical Range and Accuracy: the ' +
    'range of structures and their accuracy — this is where grammar mistakes (verb forms, tenses, agreement, articles, ' +
    'plurals, sentence structure, punctuation) count: see how many sentences are error-free (8: "the majority of sentences are ' +
    'error-free", 7: "error-free sentences are frequent"; a sentence with only a small slip is half right) and whether the ' +
    'mistakes make the meaning hard to follow (6: "rarely ' +
    'impede communication", 5: "cause some difficulty for the reader"). ' +
    (task === 1 ? 'Task 1: without a clear overview of the main trends or differences ' + first + ' is 6 at most, and with no overview ' +
      'at all usually 5; numbers must match the chart; no opinions or reasons that are not in the data. '
      : 'Task 2: every part of the question must be answered; the position must be clear from the introduction to the conclusion; ' +
      'main ideas must be extended and supported. ') +
    'Never invent mistakes and never "correct" natural English. ' + ask.text +
    'Then help the student: list every language mistake, the big ones first (at most ' + most + ') — the student\'s words ' +
    'exactly as written, the correction, a short reason, its kind: "grammar" (also punctuation) or "words" (word choice, ' +
    'word formation, spelling), ' + ASK_SIZE + '; ' + askBetter(8, 'words or phrases', 'wrote') +
    'give 2–3 specific strengths and exactly 3 tips for the next essay, each one concrete action; and write ' +
    '"improved": the student\'s own essay rewritten about one band higher — keep their ideas, position and paragraph order. ' +
    'Reply with JSON only, exactly: {' + ask.json + '"criteria":{"task":{"comment":"","band":0},"coherence":{"comment":"","band":0},' +
    '"lexical":{"comment":"","band":0},"grammar":{"comment":"","band":0}},"strengths":["",""],' +
    '"mistakes":[{"wrong":"","right":"","why":"","kind":"","size":""}],"better":[{"word":"","instead":"","why":""}],"tips":["","",""],"improved":""}';
  const prompt = 'IELTS Academic Writing Task ' + task + '\nQuestion:\n' + clip(q.prompt, 2000) +
    (q.chart ? '\n\nThe chart/diagram data (what the student sees):\n' + clip(q.chart, 3000) : '') +
    '\n\nThe student\'s answer (' + count + ' words; the minimum is ' + minWords + '):\n"""\n' + text + '\n"""';
  const r = await askMarks(env, system, prompt, ['task', 'coherence', 'lexical', 'grammar']);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json, c = o.criteria || {}, shows = evidence(o, [{ text, question: clip(q.prompt, 2000) + ' ' + clip(q.chart, 3000) }], most);
  const criteria = { task: fixCriterion(c.task), coherence: fixCriterion(c.coherence), lexical: markOf('lexical', c.lexical, o.facts, shows, count),
    grammar: markOf('grammar', c.grammar, o.facts, shows, count) };
  return { result: {
    model: r.model, criteria, band: overall([criteria.task.band, criteria.coherence.band, criteria.lexical.band, criteria.grammar.band]),
    words: count, minWords, strengths: fixList(o.strengths, 3, 300), mistakes: shows.mistakes, better: fixBetter(o.better, text, shows.words),
    tips: fixList(o.tips, 3, 300), improved: clip(o.improved, 6000).trim()
  } };
}

// ---------- Speaking ----------
// One answer → feedback on it (shown after each answer of the full test). { whole: true } → the whole test marked at once,
// the way an examiner rates it: on the average performance across all the parts.
const PART_AIM = {
  1: 'Part 1 answers should be 2–4 sentences (about 20–60 words): an answer, a reason, an example.',
  2: 'The Part 2 talk should last close to 2 minutes (about 180–280 words) and cover the points on the card.',
  3: 'Part 3 answers should be extended (about 50–120 words): an opinion, reasons, examples, comparisons.'
};

// sound: the recording of these answers (base64 bytes of a WAV), or null
async function checkSpeaking(q, env, sound) {
  const whole = q.whole === true;
  const part0 = [1, 2, 3].includes(Number(q.part)) ? Number(q.part) : 1;
  const answers = list(q.answers, 24).map(a => ({ question: clip(a && a.question, 400), transcript: clip(a && a.transcript, 4000).trim(),
    seconds: Math.max(0, Math.min(900, Number(a && a.seconds) || 0)), part: [1, 2, 3].includes(Number(a && a.part)) ? Number(a.part) : part0,
    heard: !!(a && a.heard), corrected: !!(a && a.corrected), pron: whole && a && a.pronunciation && band(a.pronunciation.band) ? fixCriterion(a.pronunciation) : null,
    used: whole && a && a.used && typeof a.used === 'object' ? a.used : null }))
    .filter(a => a.transcript);
  const total = words(answers.map(a => a.transcript).join(' '));
  if (!answers.length || total < (whole ? 15 : 2)) return { error: whole ? 'There is not enough speech to mark the test (at least 15 words)' : 'No speech was written down for this answer', status: 400 };
  const parts = Array.from(new Set(answers.map(a => a.part))).sort();
  const research = Number(q.prep) > 60, one = !whole && answers.length === 1;   // (a practice test of one part sends several answers)
  const listens = !!sound && !whole, notes = whole && answers.some(a => a.pron), pron = listens || notes;
  const seconds = answers.reduce((n, a) => n + a.seconds, 0);
  const keys = ['fluency', 'lexical', 'grammar'].concat(pron ? 'pronunciation' : []), most = 8;
  // (how many words were said: the browser may have written down only a few of them)
  const ask = askEvidence(keys, listens ? Math.max(total, Math.round(seconds * 1.5)) : total);
  const system =
    'You are a trained, fair IELTS Speaking examiner. You get ' + (listens ? 'the RECORDING' : 'an automatic transcript') + ' of a ' +
    'student\'s ' + (whole ? 'whole Speaking test (Parts ' + parts.join(', ') + ')' : one ? 'answer in Speaking Part ' + answers[0].part : answers.length + ' answers in Speaking Part ' + answers[0].part) +
    ', with how long each answer took' + (listens ? '' : ' and its speed in words per minute') + '. Mark with the official IELTS Speaking band ' +
    'descriptors below (Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy' + (pron ? ', Pronunciation' : '') + ').\n\n' +
    S_BANDS + (pron ? S_PRON : '') + '\n' + HOW_TO_MARK +
    (whole ? 'Rate the AVERAGE performance across all the parts of the test, as the descriptors say, not the best or the worst answer. ' +
        (answers.some(a => a.used) ? 'The good words and kinds of grammar that were already found in an answer are given with it: count them too. ' : '')
      : one ? 'This is one answer: mark what it shows, it does not need to show all that a whole test would. '
      : 'Rate the AVERAGE performance across these answers, not the best or the worst one. ') +
    (listens
      ? 'Listen to the whole recording first' + (one ? '' : ' (the answers come one after another, in the order of the questions)') + ' and type in "heard" what the student really ' +
        'said, one text for each answer, word for word with punctuation: keep every grammar mistake, wrong word, repeated word, "um" and ' +
        '"er" exactly as you hear it, never correct or complete it, and never add words that were not said. Then mark what you heard. ' +
        'Pronunciation: judge the sounds, word stress, rhythm, chunking, intonation and how easily the student is understood; an ' +
        'accent alone never lowers it. In its comment name 1–3 words or sounds that were unclear and say how to pronounce them. '
      : 'You cannot hear the student. ' + (notes
        ? 'An examiner who listened wrote how the pronunciation was in the answers (given with them): mark Pronunciation only from those notes, as their average, the long turn counting most; in its comment say what to work on. '
        : 'So do NOT mark pronunciation. ') +
        'The transcripts were written by the browser\'s speech recognition' + (answers.some(a => a.heard) ? ' (except those marked as checked with the recording)' : '') +
        ', not by the student. It mishears words (names, short words and word endings above all), drops "um" and "er" and writes ' +
        'no punctuation. First work out what the student must have said: where a word does not fit but a similar-sounding one does, ' +
        'the computer misheard it (for example "our dogs our jokes", "he pooped" for "he put", "on friendly" for "unfriendly"). Such a ' +
        'word never counts in any criterion and is never listed or quoted as a mistake. If you cannot tell who made the slip, it is not a mistake. ') +
    'Use the timing for fluency only roughly' + (listens ? '' : ' (the computer drops words)') + ': fluent speech is usually about 110–170 words per ' +
    'minute, but the number never decides the band alone. Long silences, or very short answers that do not go beyond a simple ' +
    'response, lower Fluency and Coherence (a one-sentence answer cannot show long turns: 4 at most for Fluency and Coherence, ' +
    'and a few simple words cannot show a wide range of vocabulary or grammar). ' +
    'Keep the criteria apart: Fluency and Coherence is about keeping going, hesitation, linking and how well the answers are ' +
    'developed — grammar mistakes do not lower it; word choice counts in Lexical Resource; grammar mistakes count only in ' +
    'Grammatical Range and Accuracy (a wrong article, a missing plural -s or a wrong verb form is grammar, never word formation)' +
    (pron ? '; how words sound counts only in Pronunciation' : '') + '. ' + ask.text +
    parts.map(p => PART_AIM[p]).join(' ') + ' ' +
    (research ? 'For Part 2 the student used a 10-minute "research mode" to prepare instead of the exam\'s 1 minute: mark the talk as it is, and say in the tips how it would sound with 1 minute. ' : '') +
    'Then help the student: list ' + (whole ? 'the most important grammar and word-choice mistakes' : 'every grammar and word-choice mistake, the big ones first') +
    ' (at most ' + most + '), only what the student really said, word for word, corrected, with a short reason, its kind: "grammar" or ' +
    '"words", ' + ASK_SIZE + '; ' + askBetter(whole ? 8 : 5, 'words or idiomatic phrases', 'said') +
    'give 2–3 strengths and exactly 3 tips' + (whole ? ' for the next test' : '') + ', each a concrete action. ' +
    (whole ? 'Leave "improved" empty. '
      : 'Write "improved": a band-7.5 version of the student\'s own ' + (one ? 'answer' : 'answers, one after another, each starting with its question number') +
        ', keeping their ideas and natural spoken style; make a very short answer as long as a good answer to that part should be. ') +
    'Reply with JSON only, exactly: {' + (listens ? '"heard":["' + (one ? '' : '","') + '"],' : '') +
    ask.json + '"criteria":{' + keys.map(k => '"' + k + '":{"comment":"","band":0}').join(',') + '},"strengths":["",""],' +
    '"mistakes":[{"wrong":"","right":"","why":"","kind":"","size":""}],"better":[{"word":"","instead":"","why":""}],"tips":["","",""],"improved":""}';
  const found = (xs, k) => list(xs, 30).map(x => squash(clip(x && x[k], 80))).filter(Boolean).join(', ') || 'none';
  const wpm = a => a.seconds > 3 ? Math.round(words(a.transcript) / a.seconds * 60) : 0;
  // With the recording, the browser's text is not even shown: in tests the smaller models copied it into "heard", mistakes
  // and all, instead of listening. Only a text the student corrected by hand is given.
  const prompt = 'IELTS Speaking ' + (whole ? 'test' : 'Part ' + answers[0].part) + '\n\n' + answers.map((a, i) =>
    (whole ? 'Part ' + a.part + ', question ' + (i + 1) : one ? 'Question' : 'Question ' + (i + 1)) + ': ' + a.question + '\n' +
    (listens
      ? 'Answer: in the recording, about ' + a.seconds + ' seconds.' + (a.corrected ? ' The student checked its text by hand and says it is:\n"""\n' + a.transcript + '\n"""' : '')
      : 'Answer (' + a.seconds + ' seconds, ' + words(a.transcript) + ' words' + (wpm(a) ? ', ' + wpm(a) + ' words per minute' : '') +
        (a.heard ? '; checked with the recording' : a.corrected ? '; the student corrected this transcript by hand' : '') + '):\n"""\n' + a.transcript + '\n"""' +
        (a.used ? '\nAlready found in it: good words: ' + found(a.used.words, 'text') + '; grammar: ' + found(a.used.grammar, 'name') + '.' : '') +
        (a.pron ? '\nPronunciation, from the examiner who listened: band ' + a.pron.band + ' — ' + a.pron.comment : ''))).join('\n\n') +
    (listens ? '\n\nThe words of ' + (one ? 'this answer' : 'these answers') + ' are ONLY in the sound file at the top of this message. Play it from start to end and type every word you hear into "heard". Do not mark before you have typed them.' : '');
  // Did it really listen? About as many words as the browser counted, and not more than anyone can say in that time.
  const heardOf = o => { const h = (Array.isArray(o.heard) ? o.heard : [o.heard]).map(t => clip(t, 4000).trim()); return one ? [clip(h.join(' ').trim(), 4000)] : h; };
  const proof = o => { const n = words(heardOf(o).join(' ')); return n >= Math.max(2, total * 0.5) && (!seconds || n <= seconds * 4.5 + 30); };
  const hedge = seconds > 60 ? TALK_HEDGE_SECONDS : LISTEN_HEDGE_SECONDS;
  const r = await askMarks(env, system, prompt, keys, listens ? { sound, proof, hedge } : one ? { hedge } : {});
  // Google didn't take the recording, or no model listened to it → the marks from the text are better than none
  if (!r.ok && listens && (r.refused || r.useless)) return checkSpeaking(q, env, null);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json, criteria = {}, heard = listens ? heardOf(o) : null, questions = answers.map(a => a.question).join(' ');
  const said = heard ? heard.map((text, i) => ({ text, question: heard.length === answers.length ? answers[i].question : questions }))
    : answers.map(a => ({ text: a.transcript, question: a.question, used: a.used }));
  const shows = evidence(o, said, most, whole);
  keys.forEach(k => { criteria[k] = markOf(k, o.criteria[k], o.facts, shows, heard ? words(heard.join(' ')) : total); });
  const result = {
    model: r.model, whole, criteria, band: overall(keys.map(k => criteria[k].band)),
    strengths: fixList(o.strengths, 3, 300), mistakes: shows.mistakes, better: fixBetter(o.better, said.map(x => x.text).join(' '), shows.words),
    tips: fixList(o.tips, 3, 300), improved: whole ? '' : clip(o.improved, 6000).trim()
  };
  if (heard && heard.length === answers.length) result.heard = heard;
  return { result };
}

// ---------- Constructor: find where each answer is and the synonyms ----------
const squash = s => String(s).replace(/\s+/g, ' ').trim();
const root = w => w.toLowerCase().replace(/[^a-z]/g, '').replace(/(ing|ed|es|s|er|ly|ness|ment)$/, '').replace(/e$/, '');
const sameRoot = (a, b) => words(a) === 1 && words(b) === 1 && root(a).length >= 2 && root(a) === root(b);
async function analyse(q, env) {
  const paragraphs = list(q.paragraphs, 40).map(p => squash(clip(p, 6000))).filter(Boolean);
  const questions = list(q.questions, 60).map(x => ({ n: Number(x && x.n) || 0, text: clip(x && x.text, 600), answer: clip(x && x.answer, 200) }))
    .filter(x => x.n && x.answer);
  if (!paragraphs.length || !questions.length) return { error: 'Add the passage and the questions with their answers first', status: 400 };
  const system =
    'You help build IELTS Reading and Listening practice. For every question you get its correct answer. ' +
    'For each question find the place in the passage/transcript that gives the answer and copy it EXACTLY, character for ' +
    'character (one sentence, or the shortest part of one that proves the answer; for NOT GIVEN answers copy the sentence ' +
    'about the same topic that a student would check). Then list the paraphrases for the synonym table: pairs of words ' +
    'from the question ("q") and words in the passage that mean the same ("p"). Rules for every pair: q and p are each ' +
    '1 to 3 words — a single word or a short phrase, never a clause or a sentence; copy q exactly as it is written in the ' +
    'question or its answer and p exactly as it is written in the passage; q and p must really mean the same thing (a ' +
    'synonym or a paraphrase, e.g. "rapid" = "fast", "make money" = "earn"); leave out names, numbers and words that are ' +
    'the same in both, also in another form ("saving" and "saved"). Never pair opposites or words that only belong to ' +
    'the same topic. Careful with TRUE/FALSE/NOT GIVEN and YES/NO/NOT GIVEN: when the answer is FALSE or NO the passage ' +
    'says the OPPOSITE of the question, so the words that contradict each other are NOT a pair ("easily" vs "difficult", ' +
    '"all" vs "several", "Portuguese" vs "British", "declined" vs "doubled"); only pair the other words that really ' +
    'mean the same. When the answer is NOT GIVEN, pair only words that really mean the same, usually none. ' +
    '1–4 pairs per question where they exist, none when there are none. For each pair also give "uq" and ' +
    '"up": the Uzbek translation (Latin script, 1–4 words) of q and of p as they are used here. ' +
    'Reply with JSON only: {"items":[{"n":1,"evidence":"","synonyms":[{"q":"","p":"","uq":"","up":""}]}]}';
  const prompt = 'PASSAGE:\n' + paragraphs.join('\n\n') + '\n\nQUESTIONS (number, question, correct answer):\n' +
    questions.map(x => x.n + '. ' + x.text + ' — answer: ' + x.answer).join('\n');
  const r = await askJson(env, system, prompt);
  if (!r.ok) return { error: r.error, status: r.status };
  const whole = paragraphs.join('\n'), low = whole.toLowerCase(), evidence = {}, synonyms = [];
  for (const it of list(r.json.items, 60)) {
    const n = Number(it && it.n), qq = questions.find(x => x.n === n);
    if (!qq) continue;
    const e = squash(clip(it.evidence, 1000));
    if (e && whole.includes(e)) evidence[n] = e;
    const asked = (qq.text + ' ' + qq.answer).toLowerCase();
    for (const s of list(it.synonyms, 4)) {
      const qw = squash(clip(s && s.q, 60)), pw = squash(clip(s && s.p, 60));
      // short pairs only, really in the question and in the passage, and not the same word
      if (!qw || !pw || words(qw) > 3 || words(pw) > 3 || qw.toLowerCase() === pw.toLowerCase()) continue;
      // no blanks or cut-off bits, and not one word with itself in another form (saving / saved, ill / illness)
      if (/_{2,}|\.\.\.|…/.test(qw + pw) || sameRoot(qw, pw)) continue;
      if (!asked.includes(qw.toLowerCase()) || !low.includes(pw.toLowerCase())) continue;
      if (synonyms.some(x => x.n === n && x.q.toLowerCase() === qw.toLowerCase() && x.p.toLowerCase() === pw.toLowerCase())) continue;
      synonyms.push({ n, q: qw, p: pw, uq: squash(clip(s.uq, 60)), up: squash(clip(s.up, 60)) });
    }
  }
  return { result: { evidence, synonyms } };
}

// ---------- Uzbek translations of words (the "select a word" popup, the synonym table, the word bank) ----------
async function translate(q, env) {
  const items = list(q.items, 40).map(x => ({ text: squash(clip(x && x.text, 80)), context: squash(clip(x && x.context, 400)) }))
    .filter(x => x.text && words(x.text) <= 6);
  if (!items.length) return { error: 'Nothing to translate', status: 400 };
  const system =
    'You are an English–Uzbek dictionary for a student preparing for IELTS. For each English word or short phrase give ' +
    '"uz": its Uzbek translation in Latin script, 1–4 words, with the meaning it has in the given sentence (translate a ' +
    'phrase as a whole); "pos": its part of speech in English (noun, verb, adjective, adverb, phrase, …); "en": a very ' +
    'simple English explanation of that meaning, at most 10 words. Keep the items in the same order. ' +
    'Reply with JSON only: {"items":[{"text":"","uz":"","pos":"","en":""}]}';
  const prompt = items.map((x, i) => (i + 1) + '. "' + x.text + '"' + (x.context ? ' — in: "' + x.context + '"' : '')).join('\n');
  const r = await askJson(env, system, prompt);
  if (!r.ok) return { error: r.error, status: r.status };
  const got = list(r.json.items, 40);
  return { result: { items: items.map((x, i) => {
    const g = got.find(o => o && squash(o.text).toLowerCase() === x.text.toLowerCase()) || got[i] || {};
    return { text: x.text, uz: squash(clip(g.uz, 80)), pos: squash(clip(g.pos, 30)), en: squash(clip(g.en, 120)) };
  }).filter(x => x.uz) } };
}

// ---------- After an article: questions on its subject ----------
function fixChart(c) {
  if (!c || typeof c !== 'object') return null;
  const categories = list(c.categories, 8).map(x => squash(clip(x, 16))).filter(Boolean);
  if (categories.length < 3) return null;
  const series = list(c.series, 4).map(x => ({ name: squash(clip(x && x.name, 18)), values: list(x && x.values, 8).map(Number) }))
    .filter(x => x.name && x.values.length === categories.length && x.values.every(v => isFinite(v) && v >= 0));
  if (!series.length) return null;
  series.forEach(x => { x.values = x.values.map(v => Math.round(v * 10) / 10); });
  return { type: c.type === 'line' ? 'line' : 'bar', title: squash(clip(c.title, 90)), unit: squash(clip(c.unit, 12)), categories, series };
}
// "four age groups" when the chart has five: a count that matches neither the labels nor the series is taken out
const NUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const fixCount = (p, chart) => p.replace(/\b(two|three|four|five|six|seven|eight|[2-8])\s+(different\s+)?(?=[a-z])/gi, (m, n) => {
  const v = NUM[n.toLowerCase()] || Number(n);
  return v === chart.categories.length || v === chart.series.length ? m : '';
});
async function topic(q, env) {
  const title = squash(clip(q.title, 200)), text = clip(q.text, 24000).trim();
  if (words(text) < 150) return { error: 'The article text is too short', status: 400 };
  const system =
    'You are an IELTS teacher. A student (about band 6, aiming for 7+) has just read a magazine article and picked useful ' +
    'words from it. Using the article, write exam practice on its subject, so the student can use those words to answer. ' +
    '1) "topic": the article\'s subject in 2–4 words (e.g. "Sleep and health"). ' +
    '2) "card": a Speaking Part 2 cue card on a personal experience with the article\'s own subject (for an article about ' +
    'Mars: "Describe a science or space topic you find interesting" — never a general card such as a place you would like ' +
    'to visit), in real IELTS style: "title" (a short name, e.g. "A time you did not get enough sleep"), "cue" (starts with ' +
    '"Describe"), "points" (exactly 4: three short "what/when/where/who…" prompts and a last one starting "and explain"), ' +
    '"part3title" (the wider subject in 1–3 words) and "part3": exactly 5 Part 3 discussion questions on that wider subject, ' +
    'like the real exam (opinions, comparisons, society, the future). ' +
    '3) "task1": an IELTS Academic Writing Task 1 chart on a subject linked to the article, with realistic invented data: ' +
    '"prompt" (one or two sentences like "The bar chart below shows … in three countries in 2020.", without the ' +
    '"Summarise…" instruction; it must say exactly what the chart shows — the same number of groups, the same years, ' +
    'the same unit), "chart": {"type":"bar" or "line","title":"","unit":"%" or a short unit,"categories":[3–7 ' +
    'short labels, at most 12 characters each, e.g. years or age groups],"series":[1–3 {"name": at most 12 characters, ' +
    '"values":[one number per category]}]}. ' +
    '4) "task2": {"prompt": an IELTS Academic Writing Task 2 essay question on the article\'s subject in real IELTS style ' +
    '(a statement, then e.g. "To what extent do you agree or disagree?" or "Discuss both views and give your own ' +
    'opinion."), without the "Give reasons…" and word-count lines}. ' +
    'Reply with JSON only: {"topic":"","card":{"title":"","cue":"","points":["","","",""],"part3title":"","part3":["","","","",""]},' +
    '"task1":{"prompt":"","chart":{"type":"bar","title":"","unit":"","categories":[],"series":[{"name":"","values":[]}]}},"task2":{"prompt":""}}';
  const prompt = 'ARTICLE' + (title ? ': ' + title : '') + '\n<<<\n' + text + '\n>>>';
  const r = await askJson(env, system, prompt, 0.3);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json || {}, c = o.card || {};
  const card = { title: squash(clip(c.title, 80)), cue: squash(clip(c.cue, 200)), points: fixList(c.points, 5, 120).map(squash),
    part3title: squash(clip(c.part3title, 40)), part3: fixList(c.part3, 6, 220).map(squash) };
  const cardOk = card.title && /^describe\b/i.test(card.cue) && card.points.length >= 3 && card.part3.length >= 3;
  if (!cardOk) return { error: 'The AI did not answer in the right shape — try again', status: 502 };
  card.part3title = card.part3title || card.title;
  const t1 = o.task1 || {}, chart = fixChart(t1.chart), p1 = chart ? fixCount(squash(clip(t1.prompt, 400)), chart) : '';
  const p2 = String(clip((o.task2 || {}).prompt, 800)).trim();
  return { result: { model: r.model, topic: squash(clip(o.topic, 40)) || card.part3title, words: [], card,
    task1: chart && p1 ? { prompt: p1, chart } : null, task2: words(p2) >= 8 ? { prompt: p2 } : null } };
}

// ---------- Is a word used well in the student's own sentence? ----------
async function usage(q, env) {
  const word = squash(clip(q.word, 60)), meaning = squash(clip(q.meaning, 200)), sentence = squash(clip(q.sentence, 400));
  if (!word || words(sentence) < 3) return { error: 'Write a sentence with the word first', status: 400 };
  const system =
    'You help a student preparing for IELTS learn new words. They wrote their own sentence with a word. Decide whether the ' +
    'word is used correctly: the right meaning, the right form, natural grammar and collocations around it. Small mistakes ' +
    'elsewhere in the sentence do not make it wrong, but mention the most important one. Be kind and short. ' +
    '"ok": true when the word is used correctly and naturally, false otherwise. "comment": one or two short sentences in ' +
    'simple English — if ok, say briefly what is good; if not, say exactly what is wrong with how the word is used. ' +
    '"better": the student\'s sentence corrected and made natural, keeping their idea and the word (the same sentence if ' +
    'nothing needs fixing). Reply with JSON only: {"ok":true,"comment":"","better":""}';
  const prompt = 'Word: "' + word + '"' + (meaning ? ' — meaning: ' + meaning : '') + '\nThe student\'s sentence: "' + sentence + '"';
  const r = await askJson(env, system, prompt);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json || {}, comment = squash(clip(o.comment, 400));
  if (!comment) return { error: 'The AI did not answer in the right shape — try again', status: 502 };
  return { result: { ok: o.ok === true || o.ok === 'true', comment, better: squash(clip(o.better, 500)) } };
}

// ---------- Sync between devices ----------
const CODE_RE = /^[A-Za-z0-9]{20,64}$/;
async function save(q, env, origin) {
  if (!env.IELTS_KV) return reply({ error: 'Sync is not set up in the worker (no IELTS_KV storage)' }, 503, origin);
  if (!CODE_RE.test(String(q.code || ''))) return reply({ error: 'Bad sync code' }, 400, origin);
  const data = String(q.data || '');
  if (!data || data.length > MAX_SYNC_BYTES) return reply({ error: 'The progress is too big to sync' }, 413, origin);
  const updatedAt = Number(q.updatedAt) || Date.now();
  await env.IELTS_KV.put('s:' + q.code, JSON.stringify({ data, updatedAt }));
  return reply({ ok: true, updatedAt }, 200, origin);
}
async function load(q, env, origin) {
  if (!env.IELTS_KV) return reply({ error: 'Sync is not set up in the worker (no IELTS_KV storage)' }, 503, origin);
  if (!CODE_RE.test(String(q.code || ''))) return reply({ error: 'Bad sync code' }, 400, origin);
  const raw = await env.IELTS_KV.get('s:' + q.code);
  if (!raw) return reply({ data: null, updatedAt: 0 }, 200, origin);
  return reply(JSON.parse(raw), 200, origin);
}

// ---------- diag: asks every model a tiny question at once and says how each one did (for fixing problems) ----------
async function diag(env, origin) {
  const models = await modelList(env);
  const rows = await Promise.all(models.map(async model => {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 45000);
    const r = await tryModel(env, model, requestBody('Reply with JSON only.', 'Return {"ok":true}', { maxOutputTokens: 200, responseMimeType: 'application/json' }), ctrl.signal);
    clearTimeout(timer);
    return r.ok ? { model, ok: true, ms: r.ms } : { model, ok: false, status: r.last.status, why: String(r.last.why || '').slice(0, 140) };
  }));
  return reply({ version: VERSION, models: rows }, 200, origin);
}

// The request: JSON, or (speaking) the JSON on the first line and the recording after it, as base64. The recording stays
// bytes. A quote or a backslash can't be in base64; without them it can't end the string it is put into (see requestBody).
async function readRequest(request) {
  if (!/^text\/plain/i.test(request.headers.get('Content-Type') || '')) return { q: await request.json(), sound: null };
  if (Number(request.headers.get('Content-Length')) > MAX_SOUND_BYTES + 200000) return { error: 'The recording is too long', status: 413 };
  const all = new Uint8Array(await request.arrayBuffer()), end = all.indexOf(10);
  const q = JSON.parse(new TextDecoder().decode(end < 0 ? all : all.subarray(0, end)));
  const sound = end < 0 ? null : all.subarray(end + 1);
  if (sound && sound.length > MAX_SOUND_BYTES) return { error: 'The recording is too long', status: 413 };
  if (sound && (sound.indexOf(34) >= 0 || sound.indexOf(92) >= 0)) return { error: 'The recording is broken', status: 400 };
  return { q, sound: sound && sound.length ? sound : null };
}

// The first use of all the patterns in "What the answer shows" is slow: about 15 ms of processor time, and a request may take
// only 10 on the free plan. So they are used here once, while the worker starts (the start has its own limit, 1 second).
(() => {
  for (const re of FIND.map(k => k[1]).concat(...Object.values(KINDS))) for (const s of [' a ', ' b ']) re.test(s);
  const text = 'Last year she used to go there with her friend, and I said that it was a really good idea. We was happy because we could not do it any other way.';
  const s = evidence({ goodWords: [{ text: 'good idea', level: 'B2' }], structures: [{ name: 'used to', text: 'she used to go' }], mistakes: [{ wrong: 'We was', right: 'We were', kind: 'grammar' }, { wrong: 'could not do it any other way', right: 'had no choice left', kind: 'words', size: 'big' }] }, [{ text, question: 'Why?' }], 8);
  s.slips = { lexical: [2, 2], grammar: [2, 2] };
  for (const k of ['lexical', 'grammar']) for (const band of [5, 9]) markOf(k, { band, comment: 'It fits band ' + band + '.' }, { enoughWords: true, meaningClear: true, simpleAndComplex: true, mistakesRarelyConfuse: true }, s, 30);
})();

const JOBS = ['writing', 'speaking', 'analyse', 'translate', 'topic', 'usage', 'save', 'load', 'diag'];
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'GET' && new URL(request.url).pathname === '/status') {
      const body = JSON.stringify({ ok: true, version: VERSION, hears: HEARS, counts: COUNTS, ai: !!env.GEMINI_API_KEY, sync: !!env.IELTS_KV,
        models: env.GEMINI_API_KEY ? await modelList(env) : [] });
      return new Response(body, { headers: Object.assign({ 'Content-Type': 'application/json' }, allowed(origin) ? cors(origin) : {}) });
    }
    if (!allowed(origin)) return new Response('Not allowed', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== 'POST') return reply({ error: 'POST only' }, 405, origin);
    let got;
    try { got = await readRequest(request); } catch (e) { return reply({ error: 'Bad JSON' }, 400, origin); }
    if (got.error) return reply({ error: got.error }, got.status, origin);
    const q = got.q;
    const job = JOBS.includes(q && q.job) ? q.job : '';
    if (!job) return reply({ error: 'Unknown job' }, 400, origin);
    if (tooMany(request.headers.get('CF-Connecting-IP') || 'x', job)) return reply({ error: 'Too many requests — wait a minute' }, 429, origin);
    if (job === 'save') return save(q, env, origin);
    if (job === 'load') return load(q, env, origin);
    if (!env.GEMINI_API_KEY) return reply({ error: 'The AI key is not saved in the worker yet (GEMINI_API_KEY)' }, 503, origin);
    if (job === 'diag') return diag(env, origin);
    const r = job === 'writing' ? await checkWriting(q, env) : job === 'speaking' ? await checkSpeaking(q, env, got.sound)
      : job === 'translate' ? await translate(q, env) : job === 'topic' ? await topic(q, env) : job === 'usage' ? await usage(q, env)
      : await analyse(q, env);
    return r.error ? reply({ error: r.error }, r.status || 500, origin) : reply({ result: r.result }, 200, origin);
  }
};

// for the tests (node): the pure helpers
export { overall, checkWriting, checkSpeaking, analyse, translate, topic, usage, fixChart, fixCount, pickModels, resting };
