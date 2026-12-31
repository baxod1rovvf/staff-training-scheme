// IELTS Daily AI helper — a Cloudflare Worker (free plan) that asks Google Gemini (free plan). Built like Loom's loom-ai.
// Jobs (POST, JSON body with "job"):
//   - "writing":  { task: 1|2, prompt, chart, text, minWords } → { result: IELTS band per criterion, mistakes, better words,
//                 tips, improved version }. Marked with the official Writing band descriptors (May 2023, written out
//                 below); the worker counts the words and works out the overall band itself.
//                 In both skills the AI also lists the less common words and the kinds of grammar it finds in the answer.
//                 They come back in criteria.lexical.used [{ text, level }] and criteria.grammar.used [{ name, text }], and
//                 criteria.grammar.clean [10, 13, 1, 0] = no grammar mistake in 10 of 13 sentences, a major one in 1, a moderate one in 0. A band is
//                 never lower than what they earn by the descriptors (see "What the answer shows").
//                 Every mistake has a type ("Spelling", "Article"…), the one criterion it counts in and a level, 0 negligible to
//                 4 critical (see "The mistakes"). A major one costs much more than a minor one, so 4 or 5 minor mistakes never
//                 give a lower band than 2 or 3 major ones. An essay also gets problems (with the task and the organisation:
//                 { type, criterion, level, where, why, fix }), a summary, and good, weak and next for each criterion.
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
//   - "saveFile" / "loadFile": { code, name } — keeps the articles of your pack under the same sync code, so that all your
//                 devices have them. To save: Content-Type text/plain, the JSON on the first line, then the file as it is
//                 (nothing after the first line: the file is deleted). To load: the answer is the file.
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
const VERSION = '2026-12-31a';
const HEARS = 2;                 // it listens to recordings (1 = the first try, whose "heard" could be a copy of the browser's text)
const STEPS = 1;                 // it checks a Task 1 report step by step (see T1)
const FILES = 1;                 // it keeps files: the articles of your pack
const COUNTS = 3;                // it counts the good words and the grammar in an answer (2 = and weighs the mistakes, 3 = and sorts them into the criteria)
const DEFAULT_MODEL = 'gemini-flash-latest';
const HEDGE_SECONDS = 12, TOTAL_SECONDS = 100;                    // the site waits 120 s (Cloudflare doesn't count waiting time)
const LISTEN_HEDGE_SECONDS = 12; // feedback on a spoken answer: you wait for it during the test
const TALK_HEDGE_SECONDS = 16;   // the same for more than a minute of speech: hearing and marking it takes a small model longer
const MARK_HEDGE_SECONDS = 30;   // marking takes a full model longer: give it more time before a second model is asked too
const PER_MINUTE = { writing: 8, speaking: 30, analyse: 8, translate: 30, topic: 4, usage: 20, save: 40, load: 40, saveFile: 120, loadFile: 120, diag: 3 };   // per visitor (IP) per minute
const MAX_SYNC_BYTES = 4 * 1024 * 1024;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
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
// "Say *how much* you **agree**" → without the stars: the site shows the texts as they are
const noStars = v => typeof v === 'string' ? (v.includes('*') ? v.replace(/\*+([^*\n]+)\*+/g, '$1') : v) : Array.isArray(v) ? v.map(noStars) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noStars(x)])) : v;
async function askMarks(env, system, prompt, keys, opts) {
  opts = opts || {};
  const good = o => o && o.criteria && keys.every(k => band(o.criteria[k] && o.criteria[k].band) > 0) && (!opts.proof || opts.proof(o));
  const t0 = Date.now(), avoid = [];
  let r;
  for (let i = 0; i < 2 && Date.now() - t0 < 60000; i++) {
    r = await askJson(env, system, prompt, 0.2, { tokens: 12000, hedge: opts.hedge || MARK_HEDGE_SECONDS, marking: true, sound: opts.sound, avoid });
    if (r.ok && good(r.json)) { r.json = noStars(r.json); return r; }
    if (!r.ok && !r.shape) return r;
    avoid.push(r.model);
  }
  return { ok: false, status: 502, useless: true, error: 'The AI did not give a band for every part of the mark — try again' };
}
const fixList = (a, n, len) => list(a, n).map(t => clip(t, len)).filter(Boolean);
// ---------- The mistakes (both skills) ----------
// After the student's "IELTS Writing Error Detection and Scoring Framework". Every mistake has one kind, and the kind says in
// which ONE criterion it counts: a misspelled word is Lexical Resource and never lowers Grammar. Its severity, 0 to 4, shows how
// much it hurts: negligible, minor, moderate, major, critical. It is evidence and never a fixed number of bands.
// kind: [criterion, lowest and highest severity of one such mistake, what the AI is told about it]
const TYPES = {
  'Spelling': ['lexical', 0, 4, 'goverment, recieve; 0 or 1 for one typo, 3 or more only when the word can\'t be recognised'],
  'Word choice': ['lexical', 1, 4, 'a word with the wrong or a too general meaning, or two words mixed up: "sustainable nations" for "wealthy nations", affect for effect; 3 or more when it changes the meaning'],
  'Word form': ['lexical', 1, 2, 'success for successful, quick for quickly, economical for economic, inresponsible'],
  'Collocation': ['lexical', 1, 3, 'words that don\'t go together: do a decision, powerful rain, environment pollution'],
  'Informal word': ['lexical', 1, 2, 'kids, stuff, gonna, an idiom in a formal essay'],
  'Tense': ['grammar', 1, 2, 'they go yesterday'],
  'Verb form': ['grammar', 1, 2, 'have went, it was build, can to improve, a wrong conditional or passive'],
  'Agreement': ['grammar', 1, 2, 'people is, he work, everyone have'],
  'Article': ['grammar', 1, 2, 'it is good idea, an university'],
  'Singular or plural': ['grammar', 1, 2, 'many student, informations, childs, much people'],
  'Preposition': ['grammar', 1, 2, 'in Monday, depend of, discuss about'],
  'Sentence structure': ['grammar', 1, 3, '1 or 2: a comma splice, a wrong clause; 2 or 3: a fragment, a run-on sentence; 3: a sentence that falls apart'],
  'Word order': ['grammar', 1, 3, 'important is education'],
  'Pronoun': ['grammar', 1, 2, 'people which work, for they'],
  'Comparison': ['grammar', 1, 2, 'more better, the most easiest'],
  'Punctuation': ['grammar', 0, 2, 'its for it\'s, a missing full stop; 0 or 1 for a comma'],
  'Linking word': ['coherence', 1, 3, '"Moreover" before a contrast, "However" without one, "Despite" for "Although"'],
  'Reference': ['coherence', 1, 3, 'nobody can tell what this, it or they means']
};
// (only in Task 1: what is not as the chart shows it)
const DATA = ['task', 1, 3, 'a number, year, unit or trend that is not what the chart shows: "rose to 60%" for 6%, "tonnes" for "million tonnes", "fell" for a rise'];
// (nobody spells or uses commas when they talk)
const SPOKEN_TYPES = Object.keys(TYPES).filter(t => !/^(Spelling|Punctuation|Informal word|Reference)$/.test(t));
const askMistakes = (which, names, most, did) => 'list ' + which + ' (at most ' + most + ', the worst first). One entry is one mistake: two mistakes ' +
  'in one place are two entries. "wrong": the 2 to 8 words the student ' + did + ', copied exactly (a whole sentence only when it falls apart); ' +
  '"right": the same words with only this mistake corrected; "why": a short reason in simple English; "type": exactly one of these names, the one ' +
  'that is wrong, with the lowest and highest severity it can have: ' + typesText(names) + '; "severity": the number. ';
const typesText = names => names.map(t => [t, TYPES[t] || DATA]).map(([t, [, low, high, what]]) => '"' + t + '" (' + (low === high ? '' : low + '–') + high + ': ' + what + ')').join('; ');
// what a careless AI calls them; "grammar" and "words" are the only two kinds that the first versions had
const CALLED = [[/informal|slang|register|idiom/, 'Informal word'], [/spell|typo/, 'Spelling'], [/colloc/, 'Collocation'], [/word form|formation|part of speech|suffix|prefix/, 'Word form'], [/order|inversion/, 'Word order'],
  [/link|connect|cohes|transition/, 'Linking word'], [/referenc/, 'Reference'], [/tense/, 'Tense'], [/agree/, 'Agreement'], [/article|determiner/, 'Article'], [/plural|singular|countab|quantif/, 'Singular or plural'],
  [/prepos/, 'Preposition'], [/structure|fragment|run on|splice|clause|parallel|syntax/, 'Sentence structure'], [/compar|superl/, 'Comparison'], [/pronoun/, 'Pronoun'], [/punct|comma|apostrophe|capital|full stop/, 'Punctuation'],
  [/verb|passive|modal|condition|participle|gerund|infinitive/, 'Verb form'], [/word|vocab|lexi|synonym|meaning/, 'Word choice']];
const calledType = v => { const t = plain(v).trim(); return Object.keys(TYPES).find(k => k.toLowerCase() === t) || (CALLED.find(c => c[0].test(t)) || [])[1] || ''; };

// The words that a correction changes: "They was asking" → "They were asking": was → were, 5 letters from the start
function difference(m) {
  const cut = t => plain(t).trim().split(' ').filter(Boolean), a = cut(m.wrong), b = cut(m.right);
  let from = 0;
  while (a.length && a[0] === b[0]) { from += a.shift().length + 1; b.shift(); }
  while (a.length && a[a.length - 1] === b[b.length - 1]) { a.pop(); b.pop(); }
  return { a, b, from };
}
const oneOf = s => { const all = new Set(s.split(' ')); return w => all.has(w); };
const isArticle = oneOf('a an the'), isPreposition = oneOf('in on at to of for from with by about into onto over under between among during since until towards toward against through'),
  isQuantity = oneOf('much many few fewer little less some any number amount this that these those'), isPronoun = oneOf('i me my mine myself you your yours he him his himself she her hers herself we us our ours ourselves they them their theirs themselves themself theirselves ourself hisself ' +
    'it its itself who whom whose which'), isMore = oneOf('more most than as'), isBe = oneOf("am is are was were be been being has have had do does did isn't aren't wasn't weren't hasn't haven't hadn't doesn't don't didn't");
const isLittle = w => isArticle(w) || isPreposition(w) || isQuantity(w) || isPronoun(w) || isMore(w) || isBe(w) || /^(will|would|can|could|shall|should|may|might|must|not|and|or|there|i'm|it's|(wo|ca|could|would|should)n't|cannot)$/.test(w);
const LINK = / (moreover|furthermore|however|although|though|despite|nevertheless|nonetheless|therefore|thus|hence|consequently|besides|additionally|whereas|firstly|secondly|thirdly|finally|lastly|similarly|likewise|instead|otherwise|meanwhile|in addition|in contrast|in conclusion|in spite|as a result|for example|for instance|(one|other) hand|to sum up) /, JOIN = / (and|but|or|so|because|while|as|since|due|first|second|also|then) /;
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
  'rise rose risen|arise arose arisen|shake shook shaken|hide hid hidden|show shown|lead led|feed fed|shoot shot|strike struck|stick stuck|tear tore torn|bite bit bitten|blow blew blown|deal dealt|freeze froze frozen|seek sought|sink sank sunk|' +
  'child children childs|man men mans|woman women womans|person people persons|life lives lifes|wife wives wifes|knife knives knifes|leaf leaves leafs|half halves|mouse mice|criterion criteria|phenomenon phenomena|crisis crises|foot feet|tooth teeth|' +
  'good better best|bad worse worst').split('|').reduce((all, g) => { for (const w of g.split(' ')) all.set(w, g); return all; }, new Map());
// what a word can be a regular form of: "studies" → studie + s, study + s
const formsOf = w => {
  const out = [[w, '']], put = (n, end) => { const x = w.slice(0, -n), y = x.slice(0, -1); out.push([x, end]); if (end === 'ing') out.push([x + 'e', end]); if (end !== 's' && x.slice(-1) === y.slice(-1)) out.push([y, end]); };
  if (/(ie|y)s$/.test(w)) out.push([w.replace(/(ie|y)s$/, 'y'), 's']);
  if (/ied$/.test(w)) out.push([w.slice(0, -3) + 'y', 'ed']);
  if (/[^s]s$/.test(w)) put(1, 's');
  if (/es$/.test(w)) put(2, 's');
  if (/ed$/.test(w)) { put(1, 'ed'); put(2, 'ed'); }
  if (/ing$/.test(w)) put(3, 'ing');
  return out.filter(f => f[0].length > 1);
};
// Two words: 'form' (one word with another grammar ending: student and students, went and gone), 'spelling' (the same word,
// written wrongly: goverment, studys, stoped), 'made' (made from the same word: success and successful) or ''
const MADE = /^(al|ful|iful|less|ly|ness|iness|ment|t|tion|sion|ion|ation|ity|ive|able|ible|er|or|ier|est|iest|ance|ence|ant|ent|ic|ical|ically|ally|ise|ize|ist|ism|y|ily|ial|ual|en|ing|ed|e|de|es|s|ate|ous|ious|dom|hood|)$/;
function kinship(x, y) {
  if (x[0] !== y[0] && !FORMS.has(x)) return '';                          // (went → gone, better → good)
  const fx = formsOf(x), fy = formsOf(y);
  let same = '';
  for (const f of fx) for (const g of fy) if (f[0] === g[0]) same = f[1] === g[1] || same === 'spelling' ? 'spelling' : 'form';
  if (same) return same;
  for (const f of fx) for (const g of fy) if (FORMS.has(f[0]) && FORMS.get(f[0]) === FORMS.get(g[0])) return 'form';
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  const a = x.slice(i), b = y.slice(i), twins = /^[ae]n(t|ts|ce|ces|cy|tly)?$|^[ai]b(le|ly|ility)$/;
  if (i > 2 && MADE.test(a) && MADE.test(b) && !(twins.test(a) && twins.test(b))) return near(x, y) && !/^(ly|al|y|)$/.test(a + b) ? 'spelling' : 'made';
  return near(x, y) || (i > 0 && x.length > 5 && Math.abs(x.length - y.length) <= x.length / 4 && letters(x, y) <= x.length / 4) ? 'spelling' : '';
}
// how many letters have to change to make y from x
function letters(x, y) {
  const row = Array.from(y + '.', (_, j) => j);
  for (let i = 1; i <= x.length; i++) for (let j = 1, before = row[0]++; j <= y.length; j++) { const up = row[j]; row[j] = Math.min(up + 1, row[j - 1] + 1, before + (x[i - 1] !== y[j - 1])); before = up; }
  return row[y.length];
}
// Does x differ from y in its beginning (inresponsible) or its ending (safety, safely), and not only in how it is spelled?
const reshaped = (x, y) => { const tidy = w => w.replace(/(.)\1/g, '$1').replace(/e$/, '').slice(-2), head = w => (/^(in|im|il|ir|un|dis|non)/.exec(w) || [''])[0]; return tidy(x) !== tidy(y) || head(x) !== head(y); };
// The changed words side by side, without the little ones that changed into another little one: [[was, has]], or null when they
// don't pair up
function pairsOf({ a, b }) {
  const both = a.length === b.length ? a.map((w, i) => [w, b[i]]).filter(([v, w]) => !(isLittle(v) && isLittle(w))) : null;
  if (both) return both;
  const x = a.filter(w => !isLittle(w)), y = b.filter(w => !isLittle(w));
  return x.length === y.length ? x.map((w, i) => [w, y[i]]) : null;
}
// The kind of a mistake. The AI names it, but often wrongly; where the changed words leave no doubt, they decide.
function typeOf(m, d) {
  const { a, b } = d, said = calledType(m.type || m.kind), crit = said && TYPES[said][0], or = (key, type) => crit === key ? said : type;      // (the AI's name, when its criterion is right)
  const all = a.concat(b), bare = xs => xs.join('').replace(/'/g, '');
  if (!all.length) return /^(Spelling|Word form)$/.test(said) && /\S-\S/.test(m.wrong + m.right) ? 'Spelling' : 'Punctuation';
  const changed = ' ' + all.join(' ') + ' ';
  if ((said === 'Linking word' && (JOIN.test(changed) || LINK.test(changed) || LINK.test(plain(m.wrong)) || LINK.test(plain(m.right)))) || (said === 'Reference' && all.every(isPronoun))) return said;
  if (bare(a) === bare(b)) return a.length === b.length ? 'Punctuation' : 'Spelling';                          // its → it's; every body → everybody
  if (a.length > 1 && a.slice().sort().join(' ') === b.slice().sort().join(' ')) return 'Word order';
  if (a.length === 1 && /^(kids?|stuff|guys?|gonna|wanna|gotta|moms?|dads?|cops?|okay|ok|cool|yeah)$/.test(a[0])) return 'Informal word';
  if (all.every(w => w === 'to')) return or('grammar', 'Preposition');                                       // (should to pay, listen music)
  if (all.length < 7 && all.every(isLittle)) {
    const kinds = [[isArticle, 'Article'], [isPreposition, 'Preposition'], [isMore, 'Comparison'], [isQuantity, 'Singular or plural']], sure = kinds.find(k => all.every(k[0]));
    return sure ? sure[1] : or('grammar', (kinds.slice(2).concat([[isBe, 'Agreement'], [isPronoun, 'Pronoun'], [isPreposition, 'Preposition'], [isArticle, 'Article']]).find(k => all.some(k[0])) || [0, 'Verb form'])[1]);
  }
  const pairs = pairsOf(d) || [];
  if (pairs.length && pairs.length < 3) {
    const kin = pairs.map(([v, w]) => v === w ? 'form' : kinship(v, w)), has = re => pairs.some(p => re.test(p[0]) || re.test(p[1]));
    if (kin.every(k => k === 'form')) return said === 'Word form' && pairs.length === 1 && pairs[0].every(w => /(ed|ing)$/.test(w)) ? said
      : or('grammar', has(/[^s]s$/) ? 'Singular or plural' : 'Verb form');      // (bored → boring is another word)
    // (goverment is a misspelling even when the AI calls it a wrong form; lose and loose, advise and advice, ir- and in- are not)
    if (kin.every(k => k === 'spelling')) return !/\bspell|\bletters?\b/i.test(m.why || '') && (said === 'Word choice' || (said === 'Word form' && pairs.some(p => reshaped(...p)))) ? said : 'Spelling';
    if (kin.every(k => k === 'made')) return crit === 'grammar' && has(/(er|est)$/) ? 'Comparison' : said === 'Spelling' ? 'Word form' : or('lexical', 'Word form');
    if (a.length === 1 && b.length === 1 && !pairs[0].some(isLittle)) return or('lexical', 'Word choice');
  }
  if (a.length === 1 && b.length === 1 && /^(do|does|did|have|has|had)$/.test(a[0]) && !isLittle(b[0])) return or('lexical', 'Collocation');      // (do a decision)
  if (said && said !== 'Spelling' && !(said === 'Punctuation' && all.length > 4)) return said;
  return /gramm/i.test(m.kind) || all.length > 7 ? 'Sentence structure' : 'Word choice';
}
// How serious a mistake is: what the AI says, within what its kind can be. A little word, another form of the same word or a
// letter is understood at once, so it is never more than moderate: a careless model calls those big too. (Without a word from the
// AI: by how much has to change.)
const SMALL = ['form', 'spelling', 'made'];
const denies = words => words.some(w => /n't$|^(not|no|never)$/.test(w));      // (a "not" too many turns the meaning round)
function levelOf(m, d, type) {
  const { a, b } = d, pairs = pairsOf(d), [, low, high] = TYPES[type], said = String(m.severity == null || m.severity === '' ? m.size || '' : m.severity);
  const slip = a.length < 5 && b.length < 5 && !!pairs && pairs.length < 3 && denies(a) === denies(b) && pairs.every(([v, w]) => v === w || SMALL.includes(kinship(v, w)));
  const n = /critical/i.test(said) ? 4 : /major|big|serious/i.test(said) ? 3 : /moderate/i.test(said) ? 2 : /minor|small|slip/i.test(said) ? 1 : /negligible/i.test(said) ? 0
    : /[0-4]/.test(said) ? Number(said.match(/[0-4]/)[0]) : slip || (a.length < 3 && b.length < 3) ? 1 : Math.max(a.length, b.length) < 5 ? 2 : 3;
  const most = slip ? Math.min(high, /^(Article|Preposition|Punctuation|Spelling)$/.test(type) ? 1 : 2) : (a.length > 4 && TYPES[type][0] === 'grammar') || denies(a) !== denies(b) ? Math.max(3, high) : high;
  return Math.max(Math.min(low, most), Math.min(most, n));
}
// The same word in British and American spelling: "colour" and "color", "organise" and "organize" are both right
const spelt = w => w.replace(/^(behavi|col|end?eav|fav|flav|glam|harb|hon|hum|lab|neighb|od|parl|rum|sav|splend|vap|vig)our/, '$1or')
  .replace(/^(?!(?:advert|adv|comprom|compr|desp|dev|disgu|enterpr|exerc|franch|improv|merchand|prem|prom|rev|superv|surpr|telev|prec|ra|r|w)is)([a-z]{3,})is(e[srd]?|ers|ing|ations?|ational)$/, '$1iz$2').replace(/^(anal|paral|catal)ys(e[srd]?|ing)$/, '$1yz$2')
  .replace(/^(cent|theat|met|lit|fib|kilomet)re(s?)$/, '$1er$2').replace(/^(trave|cance|labe|mode|leve|jewe|counse|fue|signa|marve|quarre)ll(ed|ing|ers?)$/, '$1l$2').replace(/^(catal|dial|anal)ogue(s?)$/, '$1og$2')
  .replace(/^(def|off|lic|pret)ence(s?)$/, '$1ense$2').replace(/^programme(s?)$/, 'program$1').replace(/^fulfill?(s?|ment)$/, 'fulfil$1').replace(/^(enrol|instal)l?ment(s?)$/, '$1ment$2').replace(/^(judg|acknowledg)ement/, '$1ment')
  .replace(/^skill?ful/, 'skilful').replace(/^ageing$/, 'aging').replace(/^grey/, 'gray').replace(/^(learn|burn|dream|spoil|spell|smell)t$/, (_, x) => x + 'ed').replace(/^whilst$/, 'while').replace(/^towards$/, 'toward').replace(/^maths$/, 'math');
// The mistakes, the worst ones first. text: what the student wrote: a mistake that isn't there was invented, and one that comes
// again (a word misspelled three times) is one mistake that is repeated, not three. style: gets what is right already and would
// only sound better in other words. data (Task 1): what the chart shows ('' when it isn't known).
function fixMistakes(a, n, text, spoken, style, data) {
  const chart = data ? numbersOf(data) : null;
  const out = [], said = text ? plain(text) : '', parts = text ? sentencesOf(text).map(plain) : [];
  const inText = quote => {
    if (!said || place(said, quote)) return true;
    const w = plain(quote).trim().split(' ');
    return w.length > 5 && parts.some(s => w.filter(x => s.includes(' ' + x + ' ')).length >= w.length * 0.8);      // (a long quote with a word changed)
  };
  // "goverment pay" → "government pays" is two mistakes in one line: the spelling and the verb
  const apart = m => {
    const d = difference(m);
    if (spoken || (d.a.length < 2 && d.b.length < 2)) return [[m, d]];
    const pairs = pairsOf(d) || [], typos = pairs.length > 3 ? [] : pairs.filter(([v, w]) => v !== w && kinship(v, w) === 'spelling');
    if (!typos.length) return [[m, d]];
    const spells = calledType(m.type) === 'Spelling';                                                          // (then the reason is about the letters)
    let left = plain(m.wrong);
    for (const [v, w] of typos) left = left.replace(' ' + v + ' ', ' ' + w + ' ');
    const one = typos.map(([v, w]) => { const x = { wrong: text ? asWritten(m.wrong, v) : v, right: asWritten(m.right, w), type: 'Spelling', why: spells && m.why || 'The right spelling is “' + w + '”.', severity: spells ? m.severity : 1 }; return [x, difference(x)]; });
    return left === plain(m.right) ? one.map(([x, d]) => [Object.assign(x, typos.length === 1 ? { why: m.why, severity: m.severity, size: m.size } : {}), d])
      : one.concat([[spells ? Object.assign({}, m, { type: '', kind: '', why: '', severity: 1 }) : m, difference({ wrong: left, right: m.right })]]);
  };
  for (const [m, d] of list(a, n).filter(m => m && m.wrong && m.right && squash(m.wrong) !== squash(m.right) && inText(m.wrong)).flatMap(apart)) {
    const key = d.a.join(' ') + '>' + d.b.join(' ');
    if (d.a.length && d.a.length === d.b.length && d.a.every((w, i) => spelt(w) === spelt(d.b[i]))) continue;
    // (1,200 and 1200 are the same number: then it is about the writing)
    const digits = d.a.length && d.a.concat(d.b).every(w => /\d/.test(w)), isData = data != null && (digits ? String(numbersOf('').find(m.wrong)) !== String(numbersOf('').find(m.right)) : /\b(data|accuracy|wrong (number|figure|year|unit))\b/.test(plain(m.type)));
    if (data != null && digits && !isData) continue;
    if (isData) {
      if (!chart || !chart.corrects(m.wrong, m.right) || out.some(o => o.type === 'Data' && squash(o.wrong) === squash(m.wrong))) continue;
      const n = /[0-4]/.test(m.severity) ? Number(String(m.severity).match(/[0-4]/)[0]) : 2;
      out.push({ wrong: clip(m.wrong, 500), right: clip(m.right, 500), why: clip(m.why, 300), type: 'Data', criterion: DATA[0], level: Math.max(DATA[1], Math.min(DATA[2], n)), times: 1, key: 'data ' + key });
      continue;
    }
    let type = typeOf(m, d);
    if (data != null && /^(amount number|number amount)$/.test(d.a.concat(d.b).join(' '))) type = 'Word choice';      // (the noun for the unit)
    if (style && type === 'Word choice' && levelOf(m, d, type) < 2 && /\b(sounds?|flows?) |\bmore (formal|academic|natural|precise|elegant|sophisticated|advanced|concise)|\bbetter\b|stylistic|repetit|to avoid repeat/i.test(m.why || '')) { style.push(m); continue; }
    if (spoken && /^(Punctuation|Informal word)$/.test(type)) continue;                          // (nobody can hear those)
    if (spoken && type === 'Spelling') type = 'Word choice';
    const criterion = spoken && TYPES[type][0] === 'coherence' ? 'fluency' : TYPES[type][0], counted = said && type === 'Spelling' && d.a.length === 1;
    const before = out.find(o => (squash(o.wrong) === squash(m.wrong) && squash(o.right) === squash(m.right)) || (criterion === 'lexical' && key !== '>' && o.key === key));
    if (before) { if (!counted) before.times++; continue; }
    const times = counted ? Math.max(1, said.split(' ' + d.a[0] + ' ').length - 1) : 1;
    out.push({ wrong: clip(m.wrong, 500), right: clip(m.right, 500), why: clip(m.why, 300), type, criterion, level: levelOf(m, d, type), times, key });
  }
  return out.map(({ key, times, level, ...m }) => {
    const now = times > 1 && m.criterion === 'lexical' ? Math.max(2, level) : level;                          // (the same misspelling again and again)
    return Object.assign(m, { level: now, size: now > 2 ? 'big' : 'small' }, times > 1 ? { times } : {});      // (size: for a site that knows only big and small)
  }).sort((x, y) => y.level - x.level || (y.times || 1) - (x.times || 1));
}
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
// one criterion: its band and why. For an essay the reason has three parts: what is good, what is weak, what the next band needs
// (they name no band: the code may still change it)
const noBand = t => squash(clip(t, 500).replace(/[^.!?]*\bband\s*(score\s*)?(of\s*)?\d[^.!?]*(\.\d[^.!?]*)*[.!?]*/gi, ' '));
function fixCriterion(c) {
  const m = { band: band(c && c.band), comment: clip(c && c.comment, 600) };
  if (c && (c.good || c.weak || c.next)) { for (const k of ['good', 'weak', 'next']) m[k] = noBand(c[k]); m.comment = m.comment || (m.good + ' ' + m.weak).trim(); }
  return m;
}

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
  'strong ideas and organisation still get their own, higher bands. Weigh the mistakes, do not just count them. Each one has a ' +
  'severity: 0 negligible (no real effect: an occasional typo, an optional comma); 1 minor (you notice it, but everybody ' +
  'understands the sentence at once: an article, a plural or third-person -s, a preposition, an ending, a letter); 2 moderate ' +
  '(the sentence is less clear, exact or natural); 3 major (the reader or listener has to stop, or understands something else: ' +
  'a sentence that falls apart, a word that changes the meaning, a part of the task that is missing); 4 critical (the meaning ' +
  'is lost, or the task is not done). A severity is evidence, never a number of bands to take away: look at how often, how ' +
  'serious and how it hurts the meaning, in the whole answer, never at one sentence alone. An answer with four or five minor ' +
  'mistakes never gets a lower band than a similar one with two or three major ones. The same mistake again (one word ' +
  'misspelled three times) is one mistake that is repeated. British and American spelling are both right. Never invent a mistake and never "correct" natural English: when ' +
  'the student\'s words are right and another phrase only sounds better or more formal, that is no mistake: it belongs in ' +
  '"better". Repeating a key word of the topic is fine. Hard words and long sentences earn nothing when they are wrong, and ' +
  'simple, correct grammar is no mistake. The ' +
  'bands are often different — never give the same band to all of them by habit, and never let one weak criterion pull the ' +
  'others down. Be realistic: the band a trained IELTS examiner would give, neither kinder nor harsher. ';
const HOW_TO_COMMENT = 'Write each ' +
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
function evidence(o, rows, most, whole, written, data) {
  const style = [], slips = fixMistakes(o.mistakes, most, written && rows[0].text, !written, written && style, data), full = list(o.mistakes, most).length >= most, earlier = rows.map(r => r.used || {});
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
  const of = key => slips.filter(m => m.criterion === key), sizes = xs => ({ all: xs.length, big: xs.filter(m => m.level > 2).length, cost: xs.reduce((n, m) => n + COST[m.level], 0) });
  return { words: good.map(({ text, level }) => ({ text, level })), grammar, clean: whole ? cleanTest(earlier) : cleanSentences(rows, of('grammar'), !full),
    slips: { grammar: sizes(of('grammar')), lexical: sizes(of('lexical')) }, full, mistakes: slips, style: style.map(m => ({ word: m.wrong, instead: m.right, why: m.why })) };
}
// How many sentences have no grammar mistake (a negligible one is none), how many a major one and how many a moderate one
// → [10, 13, 1, 0] (10, 1 and 0 of 13), or null when it can't be told: the browser's own text has no full stops, and an AI that lists as many mistakes as it may leaves some out.
function cleanSentences(rows, slips, all) {
  const text = rows.map(r => r.text).join('\n'), sentences = sentencesOf(text).map(plain).filter(s => words(s) > 1);
  if (!sentences.length || words(text) / sentences.length > 40) return null;
  const worst = new Map();
  slips.filter(m => m.level).forEach((m, i) => {
    const at = sentences.flatMap((s, j) => place(s, m.wrong) ? [j] : []).slice(0, m.times || 1);
    for (const key of at.length ? at : ['x' + i]) worst.set(key, Math.max(worst.get(key) || 0, m.level));
  });
  const n = sentences.length, bad = [...worst.values()].sort((x, y) => y - x).slice(0, n), clean = [n - bad.length, n, bad.filter(l => l > 2).length, bad.filter(l => l === 2).length];
  return all || clean[0] < clean[1] / 2 ? clean : null;
}
// The same for a whole test: added up from what was counted in its answers, when most of them have it
function cleanTest(earlier) {
  const known = earlier.map(u => list(u.clean, 4).map(Number)).filter(c => c.length > 1 && c[0] >= 0 && c[1] >= c[0]);
  const sum = known.reduce((s, c) => s.map((x, i) => x + (c[i] || 0)), [0, 0, 0, 0]);
  return known.length >= earlier.length * 0.6 && sum[1] ? sum : null;
}
// How much of a sentence a mistake of each severity costs: with a minor or a moderate one the sentence is still half right. This
// is no number of bands: it only tells how far an answer is from "error-free sentences are frequent" (see earned). Four or five
// smaller ones cost no more than two or three major ones, even when a careless AI calls every minor one moderate.
const COST = [0, 0.4, 0.5, 1, 1];
// The mistakes of one criterion in an answer of n words → t: sentences (for the words of an essay: one for every 20), big: how many (of them) with a major mistake, cost: of
// all, mild: the cost if the major ones were minor, known: false when the AI's list is not complete
function weigh(key, s, n) {
  const c = key === 'grammar' && s.clean, { all, big, cost } = s.slips[key] || { all: 0, big: 0, cost: 0 }, t = c ? c[1] : Math.max(1, n / (key === 'grammar' ? 15 : 20));
  if (!c) return { t, all, big, cost, mild: cost - big * (1 - COST[1]), mid: 0, known: !s.full };
  const mid = c[3] || 0, now = c[2] + mid * COST[2] + (t - c[0] - c[2] - mid) * COST[1];
  return { t, all, big: c[2], cost: now, mild: now - c[2] * (1 - COST[1]), mid, known: true };
}
// The band that the facts and the lists earn for one criterion, in an answer of n words (0: nothing to say about it).
// mild: as if its major mistakes were minor ones
function earned(key, facts, s, n, mild) {
  const w = weigh(key, s, n), big = mild ? 0 : w.big, cost = mild ? w.mild : w.cost;
  // (without a major mistake the meaning is clear, whatever the AI says: that is what major means)
  const yes = f => isTrue((facts || {})[f]) || (/^(mistakesRarelyConfuse|meaningClear)$/.test(f) && w.all > 0 && !big);
  const q = need(n), top = s.words.filter(w => w.level !== 'B2').length, points = s.words.length + top, kinds = s.grammar.length;
  if (n < 20 || !(FACTS[key] || []).length || !FACTS[key].every(yes)) return 0;      // (a few words show nothing)
  // (two major mistakes or more, and with the moderate ones a quarter of the sentences: that is not "rarely", so the AI's own 5
  // stays, whatever it answered)
  if (big > 1 && big + w.mid >= w.t / 4) return 0;
  // (more than five word mistakes that cost over half of the sentences are "noticeable" or "frequent": that is the 5, if the AI says so)
  if (key === 'lexical' && w.all > 5 && cost > w.t / 2) return 0;
  // the 7 allows "only a few" spelling and word mistakes, the 8 "occasional" ones: in 250 words about six minor ones, or three
  if (key === 'lexical') return points >= q.words[1] && top >= q.top[1] && yes('preciseWords') && w.known && cost <= w.t / 10 ? 8 : points >= q.words[0] && top >= q.top[0] && cost <= w.t / 5 ? 7 : 6;
  if (key !== 'grammar') return 6;
  // the 8 needs "the majority of sentences are error-free" (with only minor mistakes: about 60%), the 7 "error-free sentences are
  // frequent" (about half)
  const strong = s.grammar.filter(g => !BASIC.includes(g.name)).length, range = i => kinds >= q.kinds[i] && strong >= q.strong[i];
  return range(1) && yes('errorFreeMost') && (!w.known || cost <= w.t / 6) ? 8 : range(0) && (w.known ? cost <= w.t / 4.4 : yes('errorFreeOften')) ? 7 : 6;
}
// The most that one criterion can get when there are two major mistakes or more. In over a tenth of the sentences they are not
// the "occasional errors" of an 8, and in a fifth not a 7 either; and they never get more than minor ones would earn.
function limit(key, facts, s, n) {
  const w = weigh(key, s, n);
  if (w.big < 2) return 9;
  const mild = earned(key, facts, s, n, true);
  return w.big >= w.t / 5 ? 6 : w.big > w.t / 10 ? Math.min(7, Math.max(6, mild)) : mild > 7 ? 9 : 7;
}
// The AI's mark of one criterion with what was counted, lifted to what it earns, or lowered when major mistakes don't allow it:
// then its comment no longer names the other bands
const lower = (m, why) => { m.comment = (m.comment + ' ' + why).trim(); if (m.weak != null) m.weak = (m.weak + ' ' + why).trim(); };
const EARNED = { lexical: 'You use less common words and phrases well.', grammar: 'You use a range of grammar, and many sentences have no mistake.' };
function markOf(key, c, facts, s, n) {
  const m = fixCriterion(c), most = limit(key, facts, s, n), to = Math.min(earned(key, facts, s, n), most);
  const without = bands => m.comment.replace(new RegExp('[^.!?]*\\bband\\s*[' + bands + ']\\b[^.!?]*[.!?]+', 'gi'), '').replace(/\s+/g, ' ').trim();
  if (m.band < to) { m.band = to; m.comment = without('1-' + to) || EARNED[key] || ''; if (m.good === '') m.good = EARNED[key] || ''; }
  else if (m.band > most) { m.band = most; m.comment = without(most + 1 + '-9'); lower(m, 'It is not higher because of the major mistakes: they make the meaning hard to follow.'); }
  if (key === 'lexical') m.used = s.words.slice(0, 40);
  if (key === 'grammar') { m.used = s.grammar; if (s.clean) m.clean = s.clean; }
  return m;
}

// ---------- Writing ----------
// What can be wrong with the answer to the task and with its organisation in Task 2 (from the same framework; Task 1 has its own
// steps, see T1): the criterion, the lowest and highest severity, what the AI is told about it
const PROBLEMS = {
  'Question not answered': ['task', 3, 4, 'off-topic, the question misunderstood, or memorised text'],
  'Part not answered': ['task', 2, 4, 'only one of the two views, only advantages, no recommendation although the question asks for one'],
  'Position not clear': ['task', 2, 4, 'the question asks for an opinion and nobody can tell what it is'],
  'Position changes': ['task', 2, 3, 'the essay contradicts itself'],
  'Idea off the topic': ['task', 1, 3, 'a main idea, 2 or 3, or an example, 1 or 2, that does not answer the question'],
  'Idea not developed': ['task', 2, 3, 'a main idea without explanation, reason or example'],
  'Argument repeated': ['task', 2, 3, 'the same argument again, with nothing new'],
  'Weak support': ['task', 1, 2, 'a sweeping claim, or an example that convinces nobody'],
  'Weak introduction': ['task', 1, 3, 'far too general, or not about the question'],
  'New idea in the conclusion': ['task', 1, 2, 'an argument that was not there before'],
  'Paragraphs': ['coherence', 1, 3, 'none, a wrong division, or one with several unrelated ideas or no main idea'],
  'No topic sentence': ['coherence', 1, 2, 'where the reader needs one'],
  'Order of ideas': ['coherence', 2, 4, 'an illogical order or a sudden jump; 3 or 4 only when there is no progression'],
  'Linking': ['coherence', 1, 2, 'no linking words where the relation is not clear, too many of them, or the same one again and again'],
  'Abrupt conclusion': ['coherence', 1, 2, 'cut off, or not connected with the rest']
};
const PROBLEM_NAMES = Object.keys(PROBLEMS).map(k => [k, plain(k).trim()]);
const problemsText = () => Object.keys(PROBLEMS).map(p => { const [, low, high, what] = PROBLEMS[p]; return '"' + p + '" (' + low + '–' + high + ': ' + what + ')'; }).join('; ');
const tooShort = (n, share) => ({ type: 'Too short', criterion: 'task', level: share >= 0.85 ? 2 : share >= 0.6 ? 3 : 4, where: '', why: 'Your answer has ' + n + ' words. The minimum is ' + Math.round(n / share) + '.', fix: 'Plan enough ideas, and count your words before you finish.' });
// The problems, the worst ones first. What the code can see for itself, it decides: the length (share: of the words that are
// needed), and whether there are paragraphs.
const LENGTH = /\b\d{2,3}[- ]words?\b|\bword (count|limit|minimum)\b|\bunder[- ]?length\b|\b(essay|answer|response|text|report) (is|was) ([a-z]+ )?([a-z]+ )?(short\b(?! of)|under (the|length|\d))/i;
function fixProblems(a, text, share) {
  const out = [], said = plain(text), paragraphs = text.split(/\n+/).filter(p => words(p) > 5).length;
  const add = (type, level, why, fix, where) => out.push({ type, criterion: PROBLEMS[type][0], level, where: where || '', why, fix });
  if (share < 1) out.push(tooShort(words(text), share));
  if (paragraphs < 2 && words(text) > 120) add('Paragraphs', 3, 'The whole essay is one paragraph.', 'Write an introduction, one paragraph for each main idea and a conclusion, with an empty line between them.');
  const whole = 'Question not answered', part = 'Part not answered';
  for (const p of list(a, 8)) {
    const name = plain(p && p.type).trim();
    let type = name && (PROBLEM_NAMES.find(([, t]) => t === name) || PROBLEM_NAMES.find(([, t]) => name.length > 5 && (name.includes(t) || t.includes(name))) || [])[0], why = clip(p && p.why, 300).trim(), graded = /\d/.test(p && p.severity);
    if (type === whole && !graded) type = part;      // (a careless model says it of any gap; the real thing comes with its severity)
    if (!type || !why || LENGTH.test(why)) continue;      // (the length is counted above)
    const quote = squash(clip(p.where, 200)).replace(/^["“]|["”]$/g, ''), where = quote && place(said, quote) ? quote : '';
    if (out.some(x => x.type === type && (x.where === where || type === 'Paragraphs')) || (type === part && out.some(x => x.type === whole))) continue;
    if (type === whole) for (let i = out.length; i--;) if (out[i].type === part) out.splice(i, 1);      // the same gap counts once
    let [, low, high] = PROBLEMS[type];
    if (type === 'Paragraphs' && paragraphs > 2) high = 2;
    const n = graded ? Number(String(p.severity).match(/\d/)[0]) : low;
    add(type, Math.max(low, Math.min(high, n)), why, clip(p.fix, 300).trim(), where);
  }
  return out.sort((x, y) => y.level - x.level).slice(0, 8);
}
// The AI's mark for the task or for the organisation, in step with the problems it found itself: a critical one (the question is
// not answered, no progression) doesn't fit more than a 5 and a major one no 8; and with no problem that is even moderate, a
// 5 ("incompletely addressed", "not wholly logical") doesn't fit either. (complete: long enough, and the AI looked for problems)
function markPart(key, c, problems, s, n, complete, asked) {
  const m = fixCriterion(c), mine = problems.concat(s.mistakes).filter(p => p.criterion === key), worst = Math.max(0, ...mine.map(p => p.level)), w = weigh('grammar', s, n);
  const most = worst > 3 ? 5 : worst > 2 ? 7 : 9, serious = mine.some(p => p.level > (p.type === 'Too short' ? 3 : 2));
  if (m.band > most) { m.band = most; lower(m, 'It is not higher because of this problem: ' + mine.find(p => p.level === worst).type.toLowerCase().replace(/^data$/, 'wrong data') + '.'); }
  else if (m.band < 6 && complete && worst < 2 && w.big <= w.t / 10) m.band = 6;
  // (a 4 is a "minimal" answer or "no clear progression": then there is a major problem besides the length)
  else if (m.band === 4 && asked && !serious && w.big <= w.t / 5) m.band = 5;
  return m;
}

// ---------- Task 1, step by step ----------
// After the student's own checking prompt (from their teacher). The steps, in its order → [criterion, name, the problem it is
// for the band ('' = it is advice: the mistakes in the list count, not the step), its lowest and highest severity, what the AI
// is told]. (length: the program counts the words itself)
const T1 = {
  introduction: ['task', 'Introduction', 'Weak introduction', 1, 2, 'Is the question paraphrased correctly, or are too many words copied from it?'],
  overview: ['task', 'Overview', 'No clear overview', 2, 3, 'Is there a clear overview with the main trends and the biggest changes or comparisons? Does it wrongly contain specific numbers? If it is missing or weak, say so clearly, and write in "fix" an overview for this chart.'],
  features: ['task', 'Key features', 'Main features missing', 1, 3, 'Are the most important trends, the highest and lowest values and the important comparisons there? Which are missing? Which details are unimportant?'],
  data: ['task', 'Numbers, years and units', '', 0, 0, 'Are the numbers, years and units correct, with the right unit (%, $, tonnes, millions), and described correctly? (Each wrong one is also a "Data" mistake in the list.)'],
  comparisons: ['task', 'Comparisons', 'No comparisons', 1, 3, 'Does the student compare the categories, or only list numbers one by one?'],
  length: ['task', 'Length', '', 0, 0, ''],
  opinions: ['task', 'Only what the chart shows', 'Opinion in Task 1', 1, 2, 'Are there opinions, reasons or predictions that the chart does not show? (These are not allowed. They belong here and not in the list of mistakes.)'],
  paragraphs: ['coherence', 'Paragraphs', 'Paragraphs', 1, 3, 'Is the structure logical (introduction, overview, 2 body paragraphs)? Is the data grouped sensibly?'],
  linking: ['coherence', 'Linking words', 'Linking', 1, 2, 'Are they correct and natural, or overused or mechanical ("Moreover", "Furthermore" or "In addition" at the start of many sentences)?'],
  reference: ['coherence', 'Reference words', 'Reference words', 1, 2, 'Are words like that of, those of, this figure, the former, the latter, the corresponding figure used correctly? Is the same long phrase repeated instead?'],
  flow: ['coherence', 'Easy to follow', 'Order of ideas', 2, 4, 'Where are the ideas hard to follow? Show the place and how to fix it.'],
  nouns: ['lexical', 'Noun for the unit', '', 0, 0, 'Is it the right noun? Money: spending on, expenditure on, the amount spent on. %: the proportion of, the percentage of, the share of. Countable: the number of. Uncountable: the amount of, the quantity of.'],
  figure: ['lexical', '“The figure for”', '', 0, 0, 'Is "the figure for" overused, or used before the full noun phrase has been introduced?'],
  power: ['lexical', 'Power nouns', '', 0, 0, 'Does the student use "power nouns" where possible (consumption, production, ownership, sales, attendance, enrolment, usage, rate)? In "fix": the one that fits a phrase of this report.'],
  trends: ['lexical', 'Words for change', '', 0, 0, 'Are the verbs and nouns of change (rise, fall, fluctuate, plateau, peak, a surge, a decline) used correctly and with variety? Are the adverbs and adjectives (sharply, slightly, steadily, dramatic, marginal) right for the size of the change in the data? ("skip" when the chart shows no change over time.)'],
  natural: ['lexical', 'Natural words', '', 0, 0, 'Which words are unnatural, too informal, or memorised phrases that do not fit?'],
  tense: ['grammar', 'Tense', '', 0, 0, 'Is the tense right for the time shown (past for past years, "is projected to" or "is expected to" for the future), and the same all the time?'],
  range: ['grammar', 'Mix of sentences', '', 0, 0, 'Is there a mix of simple and complex sentences? Name the structures that are used well.']
};
const T1_MISTAKES = 'Look especially for these common Task 1 mistakes: "the number of" needs a plural noun and "the amount of" an uncountable one; ' +
  'prepositions: a rise in, rise or fall to, rise or fall by, from … to, spending on, the figure for, between … and; "increase" (a verb) and "an increase" (a noun); ' +
  '"The number of students were" (was); a missing "the" before number, proportion or amount; relative clauses ("people who used", not "people use"); saw, witnessed and ' +
  'experienced need a time, a place or a group as their subject; run-on sentences and comma splices; participle clauses that hang or are wrong (", reaching 50%"). ';
const askSteps = chart => '"checks": check the report step by step. "verdict": "good", "fix" (something is wrong or weak), "missing" (it is not there at all) or "skip" (it can\'t be ' +
  'checked in this kind of task, for example trends in a map or a process); "where": the 2 to 12 words of the report that show it, copied exactly (a quote every time you point out a problem), or "" when ' +
  'something is missing; "why": what is good or wrong, one or two short sentences in simple English; "fix": the corrected words or what to write instead, "" when it is good; "severity": the number ' +
  'when it is not good. Be honest and specific: do not praise what is not good, and never invent a problem. Name each problem once, in the step where it belongs, and never again in another step; when it happens many times, say how often. ' +
  (chart ? 'Check the facts only against the chart data below and never invent numbers. ' : 'You can\'t see the chart: no data was sent. Do not check or correct any number, give "skip" for data, and never invent numbers. ') +
  'The steps: ' + Object.keys(T1).filter(k => T1[k][5]).map(k => '"' + k + '"' + (T1[k][2] ? ' (severity ' + T1[k][3] + '–' + T1[k][4] + ')' : '') + ': ' + T1[k][5]).join(' ') + ' ' +
  '"repeated": up to 5 words or phrases that come too often, each with 2 or 3 natural alternatives that fit this report. ' +
  '"try": 3 structures that the report does NOT have but should try (for example a "while/whereas" contrast, ", which …", ", reaching …", "There was a …", "X saw a …", a passive, "compared with"), ' +
  'each with an example sentence about this chart' + (chart ? ' (numbers only from the data). ' : ' without numbers. ');
const T1_HELP = '"priorities": the 3 most important things to fix in the next report, in the order of how much they would improve the writing; "what": the thing, "practice": a short practice tip for it. ' +
  'And "improved": the student\'s report as a model answer: keep their ideas, structure and data as close to the original as possible, change only what is needed (every mistake and problem above), ' +
  'keep the empty lines between the paragraphs, and do not make the vocabulary unnaturally difficult. Use simple English in every explanation: English is not the student\'s first language. ';
// structures to try: how the AI calls them, and how they look
const T1_TRY = [[/\bwhile\b|whereas|contrast/i, /\b(while|whereas)\b/i], [/which|relative/i, /\b(which|who|whose)\b/i], [/reaching|participle|\bing\b/i, /(^|[,.] )(?!includ|accord|dur|be?ing\b)[a-z]{3,}ing\b/i],
  [/\bthere (was|were)/i, /\bthere (was|were) (an?|some)\b/i], [/\b(saw|witnessed|experienced)\b/i, /\b(saw|witnessed|experienced) (an?|the|some)\b/i], [/compar(ed|ison)/i, /\bcompared (with|to)\b/i],
  [/passive/i, /\b(is|are|was|were|been|be) (?:[a-z]+ly )?(?:[a-z]{2,}ed|built|made|sold|seen|shown|spent|taken|given|driven|grown|known|sent|held|found|bought|kept|put|cut)\b/i]];
// (an overview has this at its beginning; "it can be seen" can also stand in a body paragraph)
const OVERALL = /^(overall|in general|generally|in summary|to summari[sz]e|to sum up)\b/i;
const OVERVIEW = /\b(overall|in general|generally|in summary|to summari[sz]e|to sum up|it (is|can be) (clear|evident|noticeable|clearly|seen))\b/i;
// The numbers in a text. shows: one of them, or (data that were read from a picture) nearly; fits: also a difference of two
const numbersOf = text => {
  const find = t => (String(t).replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(\.\d+)?/g) || []).map(Number), all = Array.from(new Set(find(text)));
  const slack = /\b(approx|about|around|roughly|read from)/i.test(text), same = (x, y) => x === y || (slack && y < 1800 && Math.abs(x - y) <= Math.max(y >= 10 ? 1 : 0, y * 0.03)), shows = x => all.some(y => same(x, y));
  const fits = x => shows(x) || (x < 1800 && all.some(y => all.some(z => y > z && same(x, y - z))));
  return { find, shows, fits,
    // is "right" really a correction of "wrong"? Its new numbers are in the chart, and 44 for 45 is no mistake when it was read by eye
    corrects(wrong, right) {
      const a = find(wrong), b = find(right), now = b.filter(x => !a.includes(x));
      return now.every(fits) && !(now.length && a.length === b.length && a.every((x, i) => same(x, b[i])));
    } };
};
// What a program can count better than an AI: the longest piece copied from the question, a number in the overview, how often …
function countReport(text, question, chart) {
  const said = plain(text), asked = plain(question), times = p => said.split(' ' + p + ' ').length - 1, sentences = sentencesOf(text).map(squash).filter(Boolean);
  const intro = plain(text.split(/\n+/)[0]).trim().split(' ').slice(0, 60);
  let copied = [];
  for (let i = 0; i + copied.length < intro.length; i++) {
    let n = copied.length + 1;
    while (i + n <= intro.length && asked.includes(' ' + intro.slice(i, i + n).join(' ') + ' ')) copied = intro.slice(i, i + n++);
  }
  const isYear = x => x >= 1500 && x <= 2100, data = numbersOf(chart), years = data.find(chart).filter(isYear), between = x => isYear(x) && x >= Math.min(...years) && x <= Math.max(...years);
  // an exact number in the overview: a percentage or a value, not a year, "10 stages" or "over the 35-year period"
  const overview = sentences.find(s => OVERALL.test(s)) || '', exact = overview.replace(/\d+[- ](years?|months?|weeks?|days?|hours?|decades?|centur(y|ies)|stages?|steps?|phases?|parts?|types?|kinds?|groups?|categor(y|ies)|countr(y|ies)|cities|regions?|areas?|places?|maps?|charts?|graphs?)\b/gi, '');
  const often = {};
  for (const w of said.trim().split(' ')) if (w.length > 4 && !/\d/.test(w)) { const k = root(w); (often[k] = often[k] || { w, n: 0 }).n++; }
  return { words: words(text), paragraphs: text.split(/\n+/).filter(p => words(p) > 5).length, copied: copied.length > 4 ? asWritten(text, copied.join(' ')) : '', copiedN: copied.length,
    overview: overview || sentences.find(s => OVERVIEW.test(s)) || '', numbered: data.find(exact).some(x => !isYear(x) && (x > 9 || /\d ?(%|per ?cent)/.test(exact))) ? overview : '', figure: times('the figure for') + times('the figures for'),
    links: sentences.filter(s => /^(moreover|furthermore|in addition|additionally|besides|also|what is more)\b/i.test(s)).length,
    often: Object.values(often).filter(x => x.n > 3).sort((x, y) => y.n - x.n).slice(0, 6), strange: chart ? Array.from(new Set(data.find(text).filter(x => !data.shows(x) && !between(x)))).slice(0, 12) : [] };
}
const countsText = c => 'Counted in this report by a program (trust it): ' + c.words + ' words; ' + c.paragraphs + ' paragraph(s); ' +
  (c.copied ? 'copied word for word from the question: "' + c.copied + '"; ' : '') + (c.numbered ? 'the overview has specific numbers; ' : '') + (c.overview ? '' : 'no sentence begins an overview ("Overall, …"); ') +
  '"the figure for": ' + c.figure + ' times; sentences that begin with Moreover, In addition and so on: ' + c.links + '; ' +
  (c.often.length ? 'the most repeated words: ' + c.often.map(x => x.w + ' ' + x.n + ' times').join(', ') + '; ' : '') +
  (c.strange.length ? 'numbers of the report that are not in the chart data (check each: wrong, or a difference, a sum or a rounding?): ' + c.strange.join(', ') + '; ' : '');
// The steps as the student sees them, with what was counted, and the problems that they are for the bands
function fixChecks(a, text, seen, share, slips, listed) {
  const said = plain(text), given = {}, checks = [], problems = [];
  for (const [k, v] of Object.entries(a && typeof a === 'object' ? a : {})) given[plain(k).trim()] = typeof v === 'string' ? { verdict: v } : v || {};
  for (const key of Object.keys(T1)) {
    const [criterion, name, problem, low, high] = T1[key], x = given[key] || {}, v = plain(x.verdict), quote = squash(clip(x.where, 240)).replace(/^["“]|["”]$/g, '');
    let where = quote && place(said, quote) ? quote : '', why = noBand(clip(x.why, 400)), fix = noBand(x.fix), type = problem, floor = low;
    let verdict = !given[key] ? '' : / (missing|absent|none) /.test(v) ? 'missing' : / (skip|skipped|unknown|not appl[a-z]+|n a) /.test(v) ? 'skip' : / (good|ok|yes|right|correct|fine) /.test(v) && !/ not /.test(v) ? 'good' : why || fix ? 'fix' : '';
    const add = t => { why = verdict === 'fix' && why ? why.replace(/([^.!?…])$/, '$1.') + ' ' + t : t; };
    if (key === 'length') {
      verdict = share < 1 || seen.words > 250 ? 'fix' : 'good'; why = 'Your report has ' + seen.words + ' words.';
      if (share < 1) { const p = tooShort(seen.words, share); problems.push(p); why += ' The minimum is 150.'; fix = 'Add the key features and comparisons that are missing.'; }
      else if (seen.words > 250) { why += ' That is much longer than necessary: 160 to 200 are enough.'; fix = 'Leave out the details that are not a main trend or comparison.'; }
    }
    if (key === 'introduction' && seen.copiedN > 7) { where = seen.copied; add('You copied ' + seen.copiedN + ' words in a row from the question.'); verdict = 'fix'; fix = fix || 'Say it in your own words: change the verb, the nouns and the order.'; }
    if (key === 'overview') {
      if (verdict === 'missing' && seen.overview) verdict = 'fix';
      if (seen.numbered && verdict !== 'missing') { if (verdict !== 'fix') { type = 'Numbers in the overview'; floor = 1; } where = clip(seen.numbered, 240); add('An overview has no exact numbers: keep them for the body paragraphs.'); verdict = 'fix'; fix = fix || 'Say only what happened: “rose considerably”, “became the most common”.'; }
    }
    if (key === 'data') {
      const facts = slips.filter(m => m.type === 'Data'), wrong = facts.length;
      if (!listed.chart) { verdict = 'skip'; where = fix = ''; why = 'The AI can’t see this chart, so your numbers were not checked.'; }
      else if (wrong) { if (verdict !== 'fix') { verdict = 'fix'; why = wrong === 1 ? 'One number or fact is not as in the chart.' : wrong + ' numbers or facts are not as in the chart.'; } where = facts[0].wrong; fix = facts[0].right; }
      else if (verdict === 'fix' && listed.data) { verdict = 'good'; where = fix = ''; why = 'Your numbers fit the chart.'; }      // (what the AI called wrong is right)
    }
    if (key === 'linking' && seen.links > 2) { add(seen.links + ' sentences begin with words like “Moreover” or “In addition”.'); verdict = 'fix'; fix = fix || 'Leave some of them out, or show the relation: “by contrast”, “similarly”, “while”.'; }
    if (key === 'figure' && seen.figure > 1 && (verdict === 'fix' || seen.figure > 3)) { add('You use it ' + seen.figure + ' times.'); verdict = 'fix'; fix = fix || 'Change it sometimes: “the proportion of”, “the share of”, “that of”.'; }
    // ("the figure for" has its own step: it is not criticised again as a wrong or an unnatural noun, or as a reference)
    if (/^(nouns|power|natural|reference)$/.test(key) && verdict === 'fix' && / the figures? for /.test(plain(where)) && seen.figure > 1) continue;
    if (!verdict || (verdict === 'skip' && key !== 'data')) continue;
    const row = { key, name, criterion, verdict, where, why, fix: verdict === 'good' ? '' : fix };
    if (type && (verdict === 'fix' || verdict === 'missing')) {
      const top = key === 'overview' && seen.overview ? 2 : high, n = floor < low ? floor : /[0-4]/.test(x.severity) ? Number(String(x.severity).match(/[0-4]/)[0]) : verdict === 'missing' ? top : low;
      row.level = Math.max(floor, Math.min(top, n));
      problems.push({ type, criterion, level: row.level, where, why: why || name, fix: row.fix });
    }
    checks.push(row);
  }
  return { checks, problems: problems.sort((x, y) => y.level - x.level) };
}
// words and phrases that come too often, counted, each with two or three others
function fixRepeated(a, text) {
  const said = plain(text), all = said.trim().split(' ').map(root);
  return list(a, 8).map(x => {
    const word = squash(clip(x && x.word, 60)), p = plain(word).trim(), one = p && !p.includes(' '), r = root(p);
    const times = !p ? 0 : one ? all.filter(w => w === r).length : said.split(' ' + p + ' ').length - 1;
    return { word, times, instead: fixList(x && x.instead, 5, 60).map(squash).filter((w, i, xs) => plain(w).trim() && plain(w) !== plain(word) && xs.indexOf(w) === i).slice(0, 3), enough: times > (one ? 2 : 1) };
  }).filter((x, i, xs) => x.enough && x.instead.length > 1 && xs.findIndex(y => plain(y.word) === plain(x.word)) === i).map(({ enough, ...x }) => x).sort((x, y) => y.times - x.times).slice(0, 6);
}
// structures to try: only those that the report doesn't have yet, and no invented numbers in the example
const fixTry = (a, text, chart) => {
  const data = numbersOf(chart || '');
  return list(a, 6).map(x => ({ name: squash(clip(x && x.name, 80)), example: squash(clip(x && x.example, 240)) })).filter(x => {
    const known = T1_TRY.find(r => r[0].test(x.name)) || T1_TRY.find(r => r[1].test(x.example));
    return x.name && x.example && !(known && (known[1].test(text) || !known[1].test(x.example))) && data.find(x.example).every(data.fits);
  }).slice(0, 3);
};
const fixPriorities = a => list(a, 3).map(p => typeof p === 'string' ? { what: p, practice: '' } : p || {}).map(p => ({ what: noBand(clip(p.what, 300)), practice: noBand(clip(p.practice, 300)) })).filter(p => p.what);

async function checkWriting(q, env) {
  const text = clip(q.text, 8000).trim();
  if (words(text) < 20) return { error: 'Write at least 20 words first', status: 400 };
  const task = Number(q.task) === 1 ? 1 : 2, minWords = task === 1 ? 150 : 250, count = words(text);
  const first = task === 1 ? 'Task Achievement' : 'Task Response', ask = askEvidence(['lexical', 'grammar'], count), most = 20, short = count < minWords;
  // (Task 1 only: what the chart shows, '' when the site sent no data, and what a program can count)
  const chart = clip(q.chart, 3000).trim(), data = task === 1 ? chart : undefined, seen = task === 1 ? countReport(text, clip(q.prompt, 2000), chart) : null;
  const system =
    'You are a trained, fair IELTS Academic Writing examiner helping one student prepare for the real exam. Mark the answer with ' +
    'the official IELTS Writing Task ' + task + ' band descriptors below: ' + first + ', Coherence and Cohesion, Lexical ' +
    'Resource, Grammatical Range and Accuracy. Be strict, consistent and fair.\n\n' + (task === 1 ? W_TA1 : W_TR2) + W_CC(task) + W_LR + W_GRA + '\n' + HOW_TO_MARK +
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
    'or a wrong verb form is grammar, never word formation), and a spelling mistake counts only here, never in Grammar. Grammatical Range and Accuracy: the ' +
    'range of structures and their accuracy — this is where grammar mistakes (verb forms, tenses, agreement, articles, ' +
    'plurals, sentence structure, punctuation) count: see how many sentences are error-free (8: "the majority of sentences are ' +
    'error-free", 7: "error-free sentences are frequent"; a sentence with only a minor mistake is half right) and whether the ' +
    'mistakes make the meaning hard to follow (6: "rarely ' +
    'impede communication", 5: "cause some difficulty for the reader"). ' +
    (task === 1 ? 'Task 1: without a clear overview of the main trends or differences ' + first + ' is 6 at most, and with no overview ' +
      'at all usually 5; numbers must match the chart; no opinions or reasons that are not in the data. '
      : 'Task 2: every part of the question must be answered; the position must be clear from the introduction to the conclusion; ' +
      'main ideas must be extended and supported. ') +
    ask.text +
    'Then collect what goes WRONG, still before the bands. "mistakes": ' + (task === 1
      ? askMistakes('ALL language mistakes' + (chart ? ', and everything that is not as the chart shows it' : ''), (chart ? ['Data'] : []).concat(Object.keys(TYPES)), most, 'wrote') + T1_MISTAKES + askSteps(chart)
      : askMistakes('every language mistake', Object.keys(TYPES), most, 'wrote') +
    '"problems": what is wrong with the answer to the task and with the organisation (at most 6, the worst first; none is fine: ' +
    'never invent one): "type" is exactly one of these names, with the lowest and highest severity it can have: ' + problemsText() +
    '; "where": the 2 to 8 words of the answer that show it, copied exactly, or "" when it is about the whole answer; "why": ' +
    'what is wrong, in one short sentence; "fix": what to write or do instead, in one short sentence. ') +
    (short ? 'The answer is too short: this is counted already, so do not list it. ' : task === 1 ? '' : 'The length is fine: a long answer is no problem in itself. ') +
    'Then mark the whole answer against the descriptors. For each criterion write, in simple English, one or two short sentences ' +
    'each: "good": the main strengths, with a short example from the answer; "weak": the main weaknesses of this criterion only, ' +
    'the most serious first (also words or sentence patterns that are basic and come again and again); "next": what keeps it from the next band and what to do about it; then the "band". "summary": the ' +
    'final judgement, 2 or 3 short sentences: why the essay is at this level and what keeps it from the next one. Never write a ' +
    'band number in these texts. Then help the student: ' + (task === 1 ? T1_HELP : askBetter(8, 'words or phrases', 'wrote') +
    'give exactly 3 tips: the three most important improvements for the next essay, the most important first, each one concrete ' +
    'action; and write ' +
    '"improved": the student\'s own essay rewritten about one band higher — keep their ideas, position and paragraph order. ') +
    'Reply with JSON only, exactly: {' + ask.json + '"mistakes":[{"wrong":"","right":"","type":"","why":"","severity":0}],' +
    (task === 1 ? '"checks":{' + Object.keys(T1).filter(k => T1[k][5]).map(k => '"' + k + '":{"verdict":"","where":"","why":"","fix":""' + (T1[k][2] ? ',"severity":0' : '') + '}').join(',') +
      '},"repeated":[{"word":"","instead":["",""]}],"try":[{"name":"","example":""}],' : '"problems":[{"type":"","where":"","why":"","fix":"","severity":0}],') + '"criteria":{' +
    ['task', 'coherence', 'lexical', 'grammar'].map(k => '"' + k + '":{"good":"","weak":"","next":"","band":0}').join(',') + '},"summary":"",' +
    (task === 1 ? '"priorities":[{"what":"","practice":""}]' : '"better":[{"word":"","instead":"","why":""}],"tips":["","",""]') + ',"improved":""}';
  const prompt = 'IELTS Academic Writing Task ' + task + '\nQuestion:\n' + clip(q.prompt, 2000) +
    (chart ? '\n\nThe chart/diagram data (what the student sees):\n' + chart : '') +
    '\n\nThe student\'s answer (' + count + ' words; the minimum is ' + minWords + '):\n"""\n' + text + '\n"""' + (seen ? '\n\n' + countsText(seen) : '');
  const r = await askMarks(env, system, prompt, ['task', 'coherence', 'lexical', 'grammar']);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json, c = o.criteria || {};
  // (a sentence with an opinion that is written anew is no language mistake: it has its own step)
  if (task === 1) { const said = plain(((o.checks || {}).opinions || {}).where); if (words(said) > 3) o.mistakes = list(o.mistakes, most).filter(m => !(m && words(m.wrong) > 6 && (said.includes(plain(m.wrong)) || plain(m.wrong).includes(said)) && difference(m).a.length > 5)); }
  const shows = evidence(o, [{ text, question: clip(q.prompt, 2000) + ' ' + chart }], most, false, true, data);
  const steps = task === 1 ? fixChecks(o.checks, text, seen, count / minWords, shows.mistakes, { chart, data: list(o.mistakes, most).some(m => /\bdata\b/i.test(m && m.type)) }) : null;
  const problems = steps ? steps.problems : fixProblems(o.problems, text, count / minWords), looked = steps ? steps.checks.length > 6 : Array.isArray(o.problems);
  const part = key => markPart(key, c[key], problems, shows, count, !short && looked, looked);
  const criteria = { task: part('task'), coherence: part('coherence'), lexical: markOf('lexical', c.lexical, o.facts, shows, count),
    grammar: markOf('grammar', c.grammar, o.facts, shows, count) };
  const priorities = steps ? fixPriorities(o.priorities) : [];
  return { result: Object.assign({
    model: r.model, criteria, band: overall([criteria.task.band, criteria.coherence.band, criteria.lexical.band, criteria.grammar.band]),
    words: count, minWords, summary: noBand(o.summary), strengths: fixList(o.strengths, 3, 300), problems, mistakes: shows.mistakes,
    better: fixBetter(list(o.better, 8).filter(b => !shows.mistakes.some(m => squash(m.wrong).toLowerCase() === squash(b && b.word).toLowerCase())).concat(shows.style), text, shows.words), tips: steps ? priorities.map(p => p.what + (p.practice ? ' ' + p.practice : '')) : fixList(o.tips, 3, 300), improved: clip(o.improved, 6000).trim()
  }, steps ? { checks: steps.checks, repeated: fixRepeated(o.repeated, text), try: fixTry(o.try, text, chart), priorities } : {}) };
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
    S_BANDS + (pron ? S_PRON : '') + '\n' + HOW_TO_MARK + HOW_TO_COMMENT +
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
    'Then help the student: "mistakes": ' + askMistakes(whole ? 'the most important grammar and word mistakes' : 'every grammar and word mistake', SPOKEN_TYPES, most, 'really said') +
    askBetter(whole ? 8 : 5, 'words or idiomatic phrases', 'said') +
    'give 2–3 strengths and exactly 3 tips' + (whole ? ' for the next test' : '') + ', each a concrete action. ' +
    (whole ? 'Leave "improved" empty. '
      : 'Write "improved": a band-7.5 version of the student\'s own ' + (one ? 'answer' : 'answers, one after another, each starting with its question number') +
        ', keeping their ideas and natural spoken style; make a very short answer as long as a good answer to that part should be. ') +
    'Reply with JSON only, exactly: {' + (listens ? '"heard":["' + (one ? '' : '","') + '"],' : '') +
    ask.json + '"criteria":{' + keys.map(k => '"' + k + '":{"comment":"","band":0}').join(',') + '},"strengths":["",""],' +
    '"mistakes":[{"wrong":"","right":"","type":"","why":"","severity":0}],"better":[{"word":"","instead":"","why":""}],"tips":["","",""],"improved":""}';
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

// Files: they go in and out as they are, so even a large one costs almost no processor time
const FILE_RE = /^[A-Za-z0-9_-]{1,80}$/;
const notAFile = (q, env) => !env.IELTS_KV ? ['Sync is not set up in the worker (no IELTS_KV storage)', 503]
  : !CODE_RE.test(String(q.code || '')) ? ['Bad sync code', 400] : !FILE_RE.test(String(q.name || '')) ? ['Bad file name', 400] : null;
async function saveFile(q, env, bytes, origin) {
  const no = notAFile(q, env), key = 'f:' + q.code + ':' + q.name;
  if (no) return reply({ error: no[0] }, no[1], origin);
  try {
    if (bytes) await env.IELTS_KV.put(key, bytes); else await env.IELTS_KV.delete(key);
  } catch (e) {
    const day = /limit exceeded/i.test(String(e && e.message));          // (1,000 saves a day on the free plan)
    return reply({ error: day ? 'Cloudflare’s free storage limit for today is used up' : 'Cloudflare’s storage is busy' }, day ? 507 : 503, origin);
  }
  return reply({ ok: true }, 200, origin);
}
async function loadFile(q, env, origin) {
  const no = notAFile(q, env);
  if (no) return reply({ error: no[0] }, no[1], origin);
  const file = await env.IELTS_KV.get('f:' + q.code + ':' + q.name, { type: 'stream' });
  return file ? new Response(file, { headers: Object.assign({ 'Content-Type': 'application/octet-stream' }, cors(origin)) }) : reply({ error: 'No such file' }, 404, origin);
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

// The request: JSON, or the JSON on the first line and a file after it. That is an article (saveFile), or (speaking) the
// recording as base64, which stays bytes. A quote or a backslash can't be in base64; without them it can't end the string it is put into (see requestBody).
async function readRequest(request) {
  if (!/^text\/plain/i.test(request.headers.get('Content-Type') || '')) return { q: await request.json(), sound: null };
  if (Number(request.headers.get('Content-Length')) > MAX_SOUND_BYTES + 200000) return { error: 'The recording is too long', status: 413 };
  const all = new Uint8Array(await request.arrayBuffer()), end = all.indexOf(10);
  const q = JSON.parse(new TextDecoder().decode(end < 0 ? all : all.subarray(0, end)));
  const sound = end < 0 ? null : all.subarray(end + 1);
  if (q && q.job === 'saveFile') return sound && sound.length > MAX_FILE_BYTES ? { error: 'The file is too big', status: 413 } : { q, sound: sound && sound.length ? sound : null };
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
  // (an essay: every kind of a changed word once)
  const essay = 'The goverment do a decision, and people is happy. We was childs then! Is it good idea? She learn quick; they went home in Monday.\n\nHowever they colour it. ' + text;
  const e = evidence({ mistakes: 'goverment>government|do a decision>make a decision|people is>people are|childs>children|is it good idea>is it a good idea|learn quick>learn quickly|in Monday>on Monday|However they>However, they|colour>color|went home>gone home>x|happy>pleased'.split('|')
    .map((m, i) => ({ wrong: m.split('>')[0], right: m.split('>')[1], why: 'w', type: ['spelling mistake', 'collocation', 'agreement', 'plural', 'Article'][i % 5], severity: i % 4 })) }, [{ text: essay, question: '' }], 20, false, true);
  for (const why of ['Good. It fits band 6.5. More.', 'x']) markPart('task', { good: why, weak: why, next: why, band: 9 }, fixProblems([{ type: 'Position not clear', where: 'people is', why, fix: why, severity: 4 }, { type: 'the paragraphs', why, severity: 2 }], essay, 0.5), e, 40, true);
  // (and a Task 1 report)
  const chart = 'Line graph, approximate. Homes: 48% in 1971, 1,200 in 1995.', report = 'The graph shows homes in one country with no car between them.\n\nOverall, it is clear that 48% fell. Moreover, the figure for homes saw a fall to 60%, reaching 5%, while homes grew.\n\n' + essay;
  for (const [t, d] of [[report, chart], ['Homes. ' + text, '']]) {
    const seen = countReport(t, 'The graph shows homes in one country with no car.', d), v = { verdict: 'Fix it', where: '"the figure for homes"', why: 'It is', fix: 'x', severity: '2' };
    const m = evidence({ mistakes: [{ wrong: 'to 60%', right: 'to 48%', type: 'Data', why: 'w', severity: 2 }, { wrong: 'homes grew', right: 'homes in 1971 grew', type: 'data', why: 'w' }] }, [{ text: t, question: d }], 20, false, true, d);
    fixChecks(Object.fromEntries(Object.keys(T1).map((k, i) => [k, i % 5 ? v : { verdict: 'good', why: 'x' }])), t, seen, d ? 1 : 0.5, m.mistakes, { chart: d, data: true });
    fixRepeated([{ word: 'homes', instead: ['a', 'b c'] }, { word: 'the figure for', instead: ['c', 'd'] }], t); fixTry([{ name: 'compared with', example: 'x 48%' }, { name: 'nothing', example: 'y 12%' }], t, d);
    fixPriorities([{ what: 'a', practice: 'b' }, 'c']); countsText(seen); askSteps(d); askMistakes('x', ['Data'].concat(Object.keys(TYPES)), 9, 'y');
  }
  s.slips = { lexical: { all: 2, big: 2, cost: 2 }, grammar: { all: 2, big: 2, cost: 2 } };
  for (const k of ['lexical', 'grammar']) for (const band of [5, 9]) markOf(k, { band, comment: 'It fits band ' + band + '.' }, { enoughWords: true, meaningClear: true, simpleAndComplex: true, mistakesRarelyConfuse: true }, s, 30);
})();

const JOBS = ['writing', 'speaking', 'analyse', 'translate', 'topic', 'usage', 'save', 'load', 'saveFile', 'loadFile', 'diag'];
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'GET' && new URL(request.url).pathname === '/status') {
      const body = JSON.stringify({ ok: true, version: VERSION, hears: HEARS, counts: COUNTS, steps: STEPS, files: FILES, ai: !!env.GEMINI_API_KEY, sync: !!env.IELTS_KV,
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
    if (job === 'saveFile') return saveFile(q, env, got.sound, origin);
    if (job === 'loadFile') return loadFile(q, env, origin);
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
