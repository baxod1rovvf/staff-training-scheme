# IELTS Daily

A calm, daily IELTS plan. Two tasks a day, never more:

- **Day A** — one Listening part + one Writing task
- **Day B** — one Speaking part + one Reading passage

A day you don't finish is not carried over: tomorrow is still just two tasks, and the day type only switches after a
finished day. One rest day a week keeps the streak.

Plain HTML/CSS/JavaScript, no build step. Published by GitHub Pages from the `main` branch
(Settings → Pages → Deploy from a branch → `main`, `/ (root)`).

## What it does

| Part | What you get |
|---|---|
| **Today** | the day's two tasks, a 2-minute synonym warm-up, streak, exam countdown, this week at a glance |
| **Reading / Listening** | exam-style screen with a timer (Listening: the recording, or the computer reads the transcript) → **analysis in 4 steps**: your mistakes with the answer sentence highlighted in the passage/transcript (tag *why* you missed each one; retype missed gap answers) → **keyword table** you fill in → **synonym table** → **synonym quiz**. Synonyms go to your word bank and come back after 1, 2, 4, 7, 15 and 30 days |
| **Writing** | timer, word counter, chart drawn for Task 1 → **AI check** (band for each of the 4 criteria, mistakes with corrections, better words, 3 tips, your essay one band higher) + self-check list + model answer + useful phrases |
| **Speaking** | Part 1/3 questions or a Part 2 cue card with 1 minute to prepare → each answer recorded (kept on the device) and written down by the browser → playback, words per minute, filler words → **AI feedback** on fluency, vocabulary and grammar + sample answer |
| **Progress** | estimated band per skill and overall, band trends, accuracy by question type (your weakest type), why you lose marks, this week vs last week, **mistake notebook**, word bank, phrase bank, writing history, speaking archive |
| **Constructor** | build your own tests for all four skills; mark the answer sentences by selecting them in the preview, or press **Fill with AI** to find them and the synonyms; export/import as a file |
| **Settings** | exam date and target band, the AI checker's address, **sync between phone and laptop**, backup/restore |

## The AI checker (Cloudflare, like Loom)

`worker/ielts-ai.js` is a Cloudflare Worker that asks Google Gemini. It checks Writing and Speaking, helps the
Constructor, and stores your progress for sync. **Set-up steps are at the top of that file** (about 5 minutes: create
the worker, paste the file, add the `GEMINI_API_KEY` secret — Loom's key works — and a KV namespace bound as `IELTS_KV`
for sync). The site expects it at the address in `js/config.js`; change it there or on the Settings page.
Check it at `https://<worker address>/status`.

Without the worker the site still works: Writing shows the self-check list, Speaking shows the stats and the sample.

## Tests

The `tests/` folder has one file per test (or a few per file) and `tests/manifest.js` lists them in order — the daily
plan takes them in that order. The tests there now are **original samples** to show the format; real tests replace them.

Reading/Listening format (see `tests/reading-sample-bees.js`):

- `paragraphs`: `{ label: 'A', text }` for Reading, `{ speaker, text }` lines for Listening (+ `audio` file or link)
- `groups`: `type` = `tfng`, `ynng`, `mcq`, `gap` (write `___` for the gap), `match` (shared `options`);
  each question has `n`, `text`, `answer` (`|` between other accepted answers, `(…)` = optional words) and
  **`evidence`** — the exact words in the passage that give the answer (highlighted after the test)
- `synonyms`: `{ n, q: 'word in the question', p: 'word in the passage' }`

Writing: `task`, `prompt`, `chart` (bar/line data) or `image`, `model`, `phrases`.
Speaking: `part`, `questions` (Part 2: `cueCard: { topic, points }`), `sample`, `phrases`.

## Files

| File | What it holds |
|---|---|
| `js/core.js` | helpers, saved progress, page switcher, band tables |
| `js/plan.js` | the daily plan, streak, word bank (spaced review), quiz builder |
| `js/ai.js` | calls to the worker; sync |
| `js/ui.js` | passage highlighting, question inputs, charts, AI feedback, voice storage |
| `js/views/*.js` | one file per page |
| `css/style.css` | look and feel |
| `worker/ielts-ai.js` | the Cloudflare Worker |

Progress is saved in the browser (localStorage; voice recordings in IndexedDB). With sync on, everything except the
recordings is also kept under your private sync code in the worker's KV storage.
