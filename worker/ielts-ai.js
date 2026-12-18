// IELTS Daily AI helper — a Cloudflare Worker (free plan) that asks Google Gemini (free plan). Built like Loom's loom-ai.
// Jobs (POST, JSON body with "job"):
//   - "writing":  { task: 1|2, prompt, chart, text, minWords } → { result: IELTS band per criterion, mistakes, better words,
//                 tips, improved version }. The worker counts the words and works out the overall band itself.
//   - "speaking": { part: 1|2|3, questions: [..], answers: [{ question, transcript, seconds }] } → { result } (fluency,
//                 vocabulary, grammar; pronunciation can't be judged from a transcript, so it is left out).
//   - "analyse":  { paragraphs: [text], questions: [{ n, text, answer }] } → { result: { evidence: { n: sentence },
//                 synonyms: [{ n, q, p, uq, up }] } } — the answer sentences and the synonym table (the Constructor's
//                 "Fill with AI" button, and tests that came without them). Sentences not found word for word in the
//                 passage are dropped, so the site never highlights something that isn't there. Synonyms are 1–3 words
//                 a side, copied from the question and the passage; uq / up are their Uzbek translations.
//   - "translate": { items: [{ text, context }] } → { result: { items: [{ text, uz, pos, en }] } } — a word or short phrase
//                 in Uzbek (Latin script) as it is used in its sentence, for the "select a word" popup and the word lists.
//   - "topic":    { title, text } → { result: { topic, words: [{ w, pos, uz, def, ex }], card: { title, cue, points,
//                 part3title, part3 }, task1: { prompt, chart }, task2: { prompt } } } — after you read an article: 10
//                 words from it worth using (Uzbek, a simple meaning, an easy example) and Speaking Part 2 & 3 and Writing
//                 Task 1 & 2 questions on its subject, so the words help with the questions. Words not in the article are
//                 dropped; the chart is checked (3–8 labels, 1–4 series, numbers only).
//   - "usage":    { word, meaning, sentence } → { result: { ok, comment, better } } — is the word used well in your own
//                 sentence? (the word cards after an article)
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
// Free plan: Google may use what is sent to improve its products — don't put private details in essays.

const ALLOWED_ORIGINS = ['https://baxod1rovvf.github.io'];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;   // for trying the site on your own computer
const VERSION = '2026-12-18a';
const DEFAULT_MODEL = 'gemini-flash-latest';
const HEDGE_SECONDS = 12, TOTAL_SECONDS = 100;                    // the site waits 120 s (Cloudflare doesn't count waiting time)
const PER_MINUTE = { writing: 8, speaking: 8, analyse: 8, translate: 30, topic: 4, usage: 20, save: 40, load: 40, diag: 3 };   // per visitor (IP) per minute
const MAX_SYNC_BYTES = 4 * 1024 * 1024;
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
const band = v => { v = Number(v); return isFinite(v) ? Math.max(0, Math.min(9, Math.round(v * 2) / 2)) : 0; };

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
// that is missing (404), busy (500/503/504) or out of today's free limit (429) hands over to the next one straight away.
// Only a refused key stops everything.
const NEXT_MODEL = [404, 429, 500, 502, 503, 504];
async function askGemini(env, system, prompt, config) {
  const models = await modelList(env);
  const fails = [], ctrls = [];
  return new Promise(resolve => {
    let next = 0, running = 0, done = false, hedge = null;
    const finish = r => {
      if (done) return;
      done = true; clearTimeout(hedge); clearTimeout(all); ctrls.forEach(c => c.abort());
      resolve(r);
    };
    const launch = () => {
      if (done) return;
      clearTimeout(hedge);
      if (next >= models.length) { if (!running) finish(failure(fails)); return; }
      const model = models[next++], ctrl = new AbortController();
      ctrls.push(ctrl); running++;
      tryModel(env, model, system, prompt, config, ctrl.signal).then(r => {
        running--;
        if (done) return;
        if (r.ok) return finish(r);
        fails.push(r.last);
        if (r.fatal) return finish(failure(fails));
        launch();
      });
      hedge = setTimeout(launch, HEDGE_SECONDS * 1000);
    };
    const all = setTimeout(() => { fails.push({ status: 504, why: 'no model answered within ' + TOTAL_SECONDS + ' s' }); finish(failure(fails)); }, TOTAL_SECONDS * 1000);
    launch();
  });
}
// One model. → { ok: true, model, text, ms } or { ok: false, last: { status, why }, fatal }
async function tryModel(env, model, system, prompt, config, signal) {
  const t0 = Date.now();
  // a little thinking: enough for marking, much faster. A model that doesn't take the setting is asked again without it.
  for (const think of [thinking(model), null]) {
    let res;
    try {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST', signal,
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: think ? Object.assign({ thinkingConfig: think }, config) : config })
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
    return { ok: false, last: { status: res.status, model, why }, fatal: !NEXT_MODEL.includes(res.status) };
  }
  return { ok: false, last: { status: 400, model, why: 'refused' }, fatal: false };
}
function failure(fails) {
  const keyBad = fails.find(f => f.status === 401 || f.status === 403 || (f.status === 400 && /api[ _]?key/i.test(f.why || '')));
  if (keyBad) return { ok: false, status: 502, error: 'Google refused the key (' + keyBad.status + ': ' + String(keyBad.why).slice(0, 160) + ')' };
  if (fails.length && fails.every(f => f.status === 429)) return { ok: false, status: 502, error: "today's free limit is used up — try again tomorrow" };
  const last = fails[fails.length - 1] || { status: 504, why: '' };
  const plain = last.status === 504 ? 'Google took too long' : 'Google is busy — try again in a minute';
  return { ok: false, status: 502, error: plain + ' (' + fails.map(f => (f.model || '') + ' ' + f.status).join(', ') + ')' };
}
// Gemini 2.x takes a thinking budget (tokens); Gemini 3 and the "-latest" names take a level.
function thinking(model) { return /^gemini-2\./.test(model) ? { thinkingBudget: 1024 } : { thinkingLevel: 'low' }; }
async function askJson(env, system, prompt, temperature) {
  const r = await askGemini(env, system, prompt, { maxOutputTokens: 8000, temperature: temperature == null ? 0.2 : temperature, responseMimeType: 'application/json' });
  if (!r.ok) return r;
  try { return { ok: true, model: r.model, json: JSON.parse(r.text.replace(/^```(?:json)?\s*|\s*```$/g, '')) }; }
  catch (e) { return { ok: false, status: 502, error: 'The AI did not answer in the right shape' }; }
}
const fixList = (a, n, len) => list(a, n).map(t => clip(t, len)).filter(Boolean);
const fixMistakes = a => list(a, 10).map(m => ({ wrong: clip(m && m.wrong, 500), right: clip(m && m.right, 500), why: clip(m && m.why, 300) }))
  .filter(m => m.wrong && m.right && m.wrong.trim() !== m.right.trim());
const fixBetter = a => list(a, 10).map(b => ({ word: clip(b && b.word, 80), instead: clip(b && b.instead, 80), why: clip(b && b.why, 200) }))
  .filter(b => b.word && b.instead);
const fixCriterion = c => ({ band: band(c && c.band), comment: clip(c && c.comment, 600) });

// ---------- Writing ----------
async function checkWriting(q, env) {
  const text = clip(q.text, 8000).trim();
  if (words(text) < 20) return { error: 'Write at least 20 words first', status: 400 };
  const task = Number(q.task) === 1 ? 1 : 2, minWords = task === 1 ? 150 : 250, count = words(text);
  const system =
    'You are an experienced, fair IELTS Academic Writing examiner helping one student prepare for the real exam. ' +
    'Mark with the official public band descriptors (bands 0–9, halves allowed): ' +
    (task === 1 ? 'Task Achievement' : 'Task Response') + ', Coherence and Cohesion, Lexical Resource, Grammatical Range and Accuracy. ' +
    'Be realistic — the same band a real examiner would give — but kind and specific; the student must leave knowing exactly ' +
    'what to do next. Rules: an answer under ' + minWords + ' words loses marks in ' + (task === 1 ? 'Task Achievement' : 'Task Response') +
    '; memorised or off-topic text loses marks; never invent mistakes or correct natural English. ' +
    (task === 1 ? 'For Task 1 check: an overview of the main trends, key features compared, accurate data, no opinions. '
      : 'For Task 2 check: a clear position throughout, every part of the question answered, ideas extended and supported. ') +
    'List the most important language mistakes (at most 8): the student\'s sentence exactly as written, the corrected sentence, ' +
    'and a short reason. Suggest up to 8 better words or phrases where the vocabulary is basic, repeated or unnatural. ' +
    'Give 2–3 specific strengths and exactly 3 tips for the next essay, each tip one concrete action. ' +
    'Write "improved": the student\'s own essay rewritten about one band higher — keep their ideas, position and paragraph order. ' +
    'Reply with JSON only, exactly: {"criteria":{"task":{"band":0,"comment":""},"coherence":{"band":0,"comment":""},' +
    '"lexical":{"band":0,"comment":""},"grammar":{"band":0,"comment":""}},"strengths":["",""],' +
    '"mistakes":[{"wrong":"","right":"","why":""}],"better":[{"word":"","instead":"","why":""}],"tips":["","",""],"improved":""}';
  const prompt = 'IELTS Academic Writing Task ' + task + '\nQuestion:\n' + clip(q.prompt, 2000) +
    (q.chart ? '\n\nThe chart/diagram data (what the student sees):\n' + clip(q.chart, 3000) : '') +
    '\n\nThe student\'s answer (' + count + ' words):\n"""\n' + text + '\n"""';
  const r = await askJson(env, system, prompt);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json, c = o.criteria || {};
  const criteria = { task: fixCriterion(c.task), coherence: fixCriterion(c.coherence), lexical: fixCriterion(c.lexical), grammar: fixCriterion(c.grammar) };
  return { result: {
    model: r.model, criteria, band: overall([criteria.task.band, criteria.coherence.band, criteria.lexical.band, criteria.grammar.band]),
    words: count, minWords, strengths: fixList(o.strengths, 3, 300), mistakes: fixMistakes(o.mistakes), better: fixBetter(o.better),
    tips: fixList(o.tips, 3, 300), improved: clip(o.improved, 6000).trim()
  } };
}

// ---------- Speaking ----------
async function checkSpeaking(q, env) {
  const answers = list(q.answers, 8).map(a => ({ question: clip(a && a.question, 400), transcript: clip(a && a.transcript, 4000).trim(),
    seconds: Math.max(0, Math.min(600, Number(a && a.seconds) || 0)) })).filter(a => a.transcript);
  if (!answers.length || words(answers.map(a => a.transcript).join(' ')) < 15) return { error: 'There is not enough speech to check (at least 15 words)', status: 400 };
  const part = [1, 2, 3].includes(Number(q.part)) ? Number(q.part) : 1;
  const system =
    'You are an experienced, fair IELTS Speaking examiner. You get an automatic transcript (speech recognition) of a student\'s ' +
    'answers in Speaking Part ' + part + ', with how long each answer took. Mark with the official public band descriptors ' +
    '(0–9, halves allowed): Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy. You cannot hear the student, ' +
    'so do NOT mark pronunciation, and do not count missing punctuation or recognition slips (odd single words that look ' +
    'misheard) as mistakes. Use the timing: very short answers, long pauses (few words per minute) or not answering the question ' +
    'lower Fluency and Coherence; ' + (part === 2 ? 'a Part 2 talk should last close to 2 minutes and cover the cue card points. '
      : part === 1 ? 'Part 1 answers should be 2–4 sentences with a reason or example. ' : 'Part 3 answers should be extended, with reasons, examples and comparisons. ') +
    'Be realistic but kind. List the most important grammar or word-choice mistakes (at most 6) as the student said them, ' +
    'corrected, with a short reason. Suggest up to 6 better words or idiomatic phrases. Give 2–3 strengths and exactly 3 tips. ' +
    'Write "improved": a band-7.5 version of the student\'s own answers, keeping their ideas, natural spoken style, about the same length. ' +
    'Reply with JSON only, exactly: {"criteria":{"fluency":{"band":0,"comment":""},"lexical":{"band":0,"comment":""},' +
    '"grammar":{"band":0,"comment":""}},"strengths":["",""],"mistakes":[{"wrong":"","right":"","why":""}],' +
    '"better":[{"word":"","instead":"","why":""}],"tips":["","",""],"improved":""}';
  const prompt = 'IELTS Speaking Part ' + part + '\n\n' + answers.map((a, i) =>
    'Question ' + (i + 1) + ': ' + a.question + '\nAnswer (' + a.seconds + ' seconds, ' + words(a.transcript) + ' words):\n"""\n' + a.transcript + '\n"""').join('\n\n');
  const r = await askJson(env, system, prompt);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json, c = o.criteria || {};
  const criteria = { fluency: fixCriterion(c.fluency), lexical: fixCriterion(c.lexical), grammar: fixCriterion(c.grammar) };
  return { result: {
    model: r.model, criteria, band: overall([criteria.fluency.band, criteria.lexical.band, criteria.grammar.band]),
    strengths: fixList(o.strengths, 3, 300), mistakes: fixMistakes(o.mistakes), better: fixBetter(o.better),
    tips: fixList(o.tips, 3, 300), improved: clip(o.improved, 6000).trim()
  } };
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

// ---------- After an article: words to use and questions on its subject ----------
// a word counts as "in the article" when each of its words (or its stem: "deprived" for "deprive") is there
const stem = w => w.length > 5 ? w.slice(0, w.length - 2) : w;
const inText = (w, low) => w.toLowerCase().split(/\s+/).map(x => x.replace(/[^a-z'-]/g, '')).filter(x => x.length > 2).every(x => low.includes(stem(x)));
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
    'You are an IELTS teacher. A student (about band 6, aiming for 7+) has just read a magazine article. Using it, prepare ' +
    'practice that connects the article to the exam, so the words they learn help them answer the questions. ' +
    '1) "topic": the article\'s subject in 2–4 words (e.g. "Sleep and health"). ' +
    '2) "words": exactly 10 words or short phrases (1–3 words) taken from the article that are most useful for speaking ' +
    'and writing about this subject at band 6.5–8 — e.g. "sleep deprivation", "boost", "cognitive", "a vicious circle". ' +
    'Copy each as it is written in the article (you may give a verb in its base form). No names, no numbers, no very ' +
    'rare or technical terms, nothing a band-6 student surely knows already; prefer words they can use again in many ' +
    'IELTS topics. For each: "pos" (noun, verb, adjective, adverb, phrase…); "uz": the usual Uzbek word for it as a good ' +
    'English–Uzbek dictionary gives it (Latin script, 1–4 words), with the meaning it has in the article — check it ' +
    'carefully, a wrong translation is worse than none; ' +
    '"def": a very simple English explanation, at most 12 easy words; "ex": one short, clear example sentence (at most ' +
    '14 words) about everyday life that a band-5 student understands at once, using the word exactly as given — not ' +
    'copied from the article. ' +
    '3) "card": a Speaking Part 2 cue card on a personal experience with the article\'s own subject, so that the 10 ' +
    'words fit the answer (for an article about Mars: "Describe a science or space topic you find interesting" — never ' +
    'a general card such as a place you would like to visit), in real IELTS style: ' +
    '"title" (a short name, e.g. "A time you did not get enough sleep"), "cue" (starts with "Describe"), "points" (exactly ' +
    '4: three short "what/when/where/who…" prompts and a last one starting "and explain"), "part3title" (the wider ' +
    'subject in 1–3 words) and "part3": exactly 5 Part 3 discussion questions on that wider subject, like the real exam ' +
    '(opinions, comparisons, society, the future). ' +
    '4) "task1": an IELTS Academic Writing Task 1 chart on a subject linked to the article, with realistic invented data: ' +
    '"prompt" (one or two sentences like "The bar chart below shows … in three countries in 2020.", without the ' +
    '"Summarise…" instruction; it must say exactly what the chart shows — the same number of groups, the same years, ' +
    'the same unit), "chart": {"type":"bar" or "line","title":"","unit":"%" or a short unit,"categories":[3–7 ' +
    'short labels, at most 12 characters each, e.g. years or age groups],"series":[1–3 {"name": at most 12 characters, ' +
    '"values":[one number per category]}]}. ' +
    '5) "task2": {"prompt": an IELTS Academic Writing Task 2 essay question on the article\'s subject in real IELTS style ' +
    '(a statement, then e.g. "To what extent do you agree or disagree?" or "Discuss both views and give your own ' +
    'opinion."), without the "Give reasons…" and word-count lines}. ' +
    'Choose the 10 words so that they are really useful for the cue card, the Part 3 questions and the two writing tasks. ' +
    'Reply with JSON only: {"topic":"","words":[{"w":"","pos":"","uz":"","def":"","ex":""}],"card":{"title":"","cue":"",' +
    '"points":["","","",""],"part3title":"","part3":["","","","",""]},"task1":{"prompt":"","chart":{"type":"bar",' +
    '"title":"","unit":"","categories":[],"series":[{"name":"","values":[]}]}},"task2":{"prompt":""}}';
  const prompt = 'ARTICLE' + (title ? ': ' + title : '') + '\n<<<\n' + text + '\n>>>';
  const r = await askJson(env, system, prompt, 0.3);
  if (!r.ok) return { error: r.error, status: r.status };
  const o = r.json || {}, low = text.toLowerCase(), seen = new Set(), out = [];
  for (const x of list(o.words, 14)) {
    const w = squash(clip(x && x.w, 50)).replace(/^["“]+|["”.,;:]+$/g, '');
    if (!w || words(w) > 4 || seen.has(w.toLowerCase()) || !inText(w, low)) continue;
    const item = { w, pos: squash(clip(x.pos, 20)).toLowerCase(), uz: squash(clip(x.uz, 60)), def: squash(clip(x.def, 140)), ex: squash(clip(x.ex, 180)) };
    if (!item.uz || !item.def || !item.ex) continue;
    seen.add(w.toLowerCase());
    out.push(item);
    if (out.length === 10) break;
  }
  const c = o.card || {};
  const card = { title: squash(clip(c.title, 80)), cue: squash(clip(c.cue, 200)), points: fixList(c.points, 5, 120).map(squash),
    part3title: squash(clip(c.part3title, 40)), part3: fixList(c.part3, 6, 220).map(squash) };
  const cardOk = card.title && /^describe\b/i.test(card.cue) && card.points.length >= 3 && card.part3.length >= 3;
  if (out.length < 5 || !cardOk) return { error: 'The AI did not answer in the right shape — try again', status: 502 };
  card.part3title = card.part3title || card.title;
  const t1 = o.task1 || {}, chart = fixChart(t1.chart), p1 = chart ? fixCount(squash(clip(t1.prompt, 400)), chart) : '';
  const p2 = String(clip((o.task2 || {}).prompt, 800)).trim();
  return { result: { model: r.model, topic: squash(clip(o.topic, 40)) || card.part3title, words: out, card,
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
    const r = await tryModel(env, model, 'Reply with JSON only.', 'Return {"ok":true}', { maxOutputTokens: 200, responseMimeType: 'application/json' }, ctrl.signal);
    clearTimeout(timer);
    return r.ok ? { model, ok: true, ms: r.ms } : { model, ok: false, status: r.last.status, why: String(r.last.why || '').slice(0, 140) };
  }));
  return reply({ version: VERSION, models: rows }, 200, origin);
}

const JOBS = ['writing', 'speaking', 'analyse', 'translate', 'topic', 'usage', 'save', 'load', 'diag'];
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'GET' && new URL(request.url).pathname === '/status') {
      const body = JSON.stringify({ ok: true, version: VERSION, ai: !!env.GEMINI_API_KEY, sync: !!env.IELTS_KV,
        models: env.GEMINI_API_KEY ? await modelList(env) : [] });
      return new Response(body, { headers: Object.assign({ 'Content-Type': 'application/json' }, allowed(origin) ? cors(origin) : {}) });
    }
    if (!allowed(origin)) return new Response('Not allowed', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== 'POST') return reply({ error: 'POST only' }, 405, origin);
    let q;
    try { q = await request.json(); } catch (e) { return reply({ error: 'Bad JSON' }, 400, origin); }
    const job = JOBS.includes(q && q.job) ? q.job : '';
    if (!job) return reply({ error: 'Unknown job' }, 400, origin);
    if (tooMany(request.headers.get('CF-Connecting-IP') || 'x', job)) return reply({ error: 'Too many requests — wait a minute' }, 429, origin);
    if (job === 'save') return save(q, env, origin);
    if (job === 'load') return load(q, env, origin);
    if (!env.GEMINI_API_KEY) return reply({ error: 'The AI key is not saved in the worker yet (GEMINI_API_KEY)' }, 503, origin);
    if (job === 'diag') return diag(env, origin);
    const r = job === 'writing' ? await checkWriting(q, env) : job === 'speaking' ? await checkSpeaking(q, env)
      : job === 'translate' ? await translate(q, env) : job === 'topic' ? await topic(q, env) : job === 'usage' ? await usage(q, env)
      : await analyse(q, env);
    return r.error ? reply({ error: r.error }, r.status || 500, origin) : reply({ result: r.result }, 200, origin);
  }
};

// for the tests (node): the pure helpers
export { overall, checkWriting, checkSpeaking, analyse, translate, topic, usage, fixChart, fixCount, pickModels };
