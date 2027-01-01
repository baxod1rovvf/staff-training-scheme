# IELTS Daily

A calm, daily IELTS plan. Two tasks a day, never more, in a 4-day cycle:

- **Day 1** — one Reading passage + a full Speaking test
- **Day 2** — Listening Parts 2 & 4 + Writing Task 1
- **Day 3** — one Reading passage + a full Speaking test
- **Day 4** — Listening Parts 1 & 3 (of the same test as day 2) + Writing Task 2

A day you don't finish is not carried over: tomorrow is still just two tasks, and the cycle only moves on after a
finished day. One rest day a week keeps the streak.

The full Speaking test runs like the exam: 10 Part 1 questions, two on each of 5 topics, picked at random from the whole
bank (first the questions you have never been asked, then the ones from longest ago; a test you leave halfway counts too),
a Part 2 card (press **Prep**: notepad + 1 minute — or **Research mode**, for practice: 10 minutes to get ready any way you
like — then a red 10-second countdown after which the recording starts by itself, up to 2 minutes), and Part 3
questions on the same subject. The AI gives feedback after every answer (short ones too), and at the end it marks the
whole test together, as the examiner does, with the official band descriptors.

Submitted something by mistake? Every analysis page has **Mark as not done** (press a done task on Today to open it): Reading,
Listening and Writing open again with your answers and time kept; a speaking try is removed. The day's task is unticked.

**Install it as an app** (the blue "I" on water): Settings → *App on your phone or computer* has the Install button
(Chrome, Edge, Android) or the steps (iPhone: Share → Add to Home Screen; Safari on a Mac: File → Add to Dock).
`sw.js` lets it open offline; it always fetches the newest version first when online. A window left open (the app above
all) checks for a newer version when you come back to it, and every half hour: then a bar says *IELTS Daily has been
updated* with a *Reload* button (not during a test or speaking; *Later* hides it for an hour).
Every script and style in `index.html` ends in `?v=<version>` (Settings shows it): when you change a file,
change that version in `index.html` (all lines at once), so a page never runs with files of another version.

**Highlighting**: in a reading passage, in the questions of a Reading or Listening test (instructions, statements,
question lines, the box of options, notes and tables — not the answer choices, which a click still picks), in a listening
transcript in the analysis, or in an article (magazine pages and Easy read), click or tap a word to mark it
yellow; click it again to clear it. A double-click or double-tap still opens the Uzbek box and leaves no mark. The marks
are kept: a test's with that try (the analysis shows them; a new try starts clean), an article's with the article.

**Uzbek translations**: select (or double-tap on a phone) any English word or short phrase on any page and a small box
shows it in Uzbek, with its part of speech and a simple English meaning; **+ Add to my word bank** saves it (in an article,
with that article's words; anywhere else, with *Saved from your practice*). **+ Save** next to the AI's better words and a
test's useful phrases saves them there too, and their Uzbek is looked up. Your word bank and the quiz answers show the Uzbek under each word. Translations come from the
worker's `translate` job and are kept on the device (Settings → *Uzbek translations* turns both off or on).

Plain HTML/CSS/JavaScript, no build step. Published by GitHub Pages from the `main` branch
(Settings → Pages → Deploy from a branch → `main`, `/ (root)`).

## What it does

| Part | What you get |
|---|---|
| **Today** | every task in one box, each with its name and a play button (the same button starts it and goes on with it; a done task is full of water, has a tick and opens its analysis). Left, 30%: the day's two tasks in one soft, blurred border, the only ones that count for the streak. Right, 70%: **Article** and **Podcast** as two large tiles, **Improve**, **Explore** and **Copying** as three small ones under them, all optional. Under the box: an analysis you didn't finish, a 2-minute **word warm-up** from your word bank (the words you collect from articles, and the ones you save anywhere else), streak, exam countdown, this week at a glance |
| **Word warm-up** | up to 10 of your words that are due, one question at a time, in turn: the word's sentence from the article with a gap (*which word fits?*), *what does it mean?* (the Uzbek, or the English when the Uzbek lines are off or there is none) and *which word means …?*; after each answer the word with its Uzbek, English meaning and sentence. A word comes the day after you add it, then after 1, 2, 4, 7, 15 and 30 days (a wrong answer brings it back tomorrow). ***Review all words*** in your word bank (Progress → Words) asks every word, due or not, whenever you have time: in rounds of up to 20, the ones you reviewed longest ago first, so you can stop at any point and the next time starts with the others. A right answer before a word's day leaves its day as it is; a wrong one brings it back tomorrow |
| **Reading / Listening** | exam-style screen with a timer (Listening: the recording, or the computer reads the transcript) → **analysis in 3 steps**: your mistakes with the answer sentence highlighted in the passage/transcript (tag *why* you missed each one; retype missed gap answers) → **keywords & synonyms**: the same screen with every question, the ones you got right too, and **one notepad** you can move (drag its top bar) and resize (pull any edge or corner; the place and size are kept on each device). You find the key words and their synonyms yourself — the answer key's are not shown — and write one pair on a line: `keyword = synonym` (a question number in front is fine, and `easy = simple, effortless` is two pairs) → **synonym quiz** made from your pairs (up to 3 words on each side). Your pairs are saved to **your synonyms** (Progress → Words) and come back in the *synonym review* there after 1, 2, 4, 7, 15 and 30 days |
| **Writing** | timer, word counter, chart drawn for Task 1, with the **12 Task 1 structures** beside it (tap one for examples; each is ticked when you use it, and the result says which you used) → **AI check** (band for each of the 4 criteria, with the good words and the kinds of grammar it counted in your essay, mistakes with corrections, better words, 3 tips, your essay one band higher) + self-check list + model answer + useful phrases |
| **Speaking** | Part 1/3 questions or a Part 2 cue card with 1 minute to prepare (or Research mode: 10 minutes) → each answer recorded and written down by the browser → playback, words per minute, filler words → **AI feedback** on the four official criteria, each with its band and the reason: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation; under two of them, the good words and the kinds of grammar it counted in your answers. The AI listens to the recording: what it heard takes the place of the browser's text, so misheard words don't cost you marks (you can still correct the text by hand) + sample answer. While you speak, the sign moves with your voice and says whether it can hear you; if it can't, choose another microphone there and the answer starts again. The time always runs, whatever happens to the microphone, and an answer without a microphone can be typed |
| **Article** | one magazine article a day, picked at random from those you have not read; shown as its own pages (the original look) with an invisible text layer, so you can select or double-tap any word for its Uzbek meaning; an *Easy read* view with plain paragraphs for phones; the words you looked up are listed at the end; *I've read it* marks it |
| **Improve** and **Explore** | they have their own ticks and never count for the day, the streak or your estimated band; *Another one* on the text's page gives a different text. **Improve**: rewrite a weak text, a weak essay one day, a weak report with its chart the next, on one side; on the other an empty editor with your word bank above it, where each word is ticked when you use it (goal: 8 words; words the weak text already has are left out, and the ones you used least in earlier rewrites come first). Then the normal AI check, and which of your words you used. **Explore**: learn from a band 9 essay. You read it and tap its advanced words yourself; they go to your word bank with their Uzbek and sentence. Then you speak about the same question for up to 2 minutes with these words on the screen, and it is marked like Speaking Part 2. The texts are in the **essay file** (see below) |
| **Podcast** | one video a day: a **TED talk** one day, an **interview** (scientists, writers, actors, business people) the next, picked at random from those you have not watched. *Another one* on the video's page gives one of the other kind; your own videos come in both turns; the list can show only one kind. They play inside the site in YouTube's own player. Next to the video: a box for the words you hear (they go to your word bank with their Uzbek and come to the warm-up) and one for your notes. *I've watched it* ticks today's podcast; *I listened to something else today* on the list ticks any other one. The list (Articles → Podcasts) has all the videos, and any other YouTube video can be added by its link. Videos need the internet; the talks are in `js/ted-talks.js`, the interviews in `js/interviews.js` |
| **Copying** | one IELTS speaking mock test a day, by real students (band 7.5 to 9), from the YouTube channel [IELTS Advantage](https://www.youtube.com/@Ieltsadvantage). You only watch it: no notes, no words. *I've watched it* ticks it, *Another one* changes it; each video has its turn before one comes back. The list is in `js/mocks.js` |
| **Your words and questions from the article** | you collect the words you want to use yourself: select or double-tap a word in the article and press **+ Add to my word bank** in its box (*Remove* takes it out again); *Words you looked up* at the end has a + on each word, and *Add them all*. Your words are listed at the end of the article (× removes one) and in Progress → Words → *My word bank*, and they come to the daily word warm-up. Their cards show the word, its Uzbek, a button to hear it, a simple meaning and the sentence it came from, and a box for your own sentence — the AI says whether you used the word well and gives a better sentence. After *I've read it*, Speaking Parts 2 & 3 and Writing Task 1 (a chart) and Task 2 are on the article's subject — the one you marked read today (the last one, if you read more). Speaking (Parts 2 and 3) and Task 2 show **only the words you collected from that article** on the screen (ticked as you use them) and a *words you used* count in the result; Task 1 shows the Task 1 structures instead |
| **Progress** | estimated band per skill and overall, band trends, accuracy by question type (your weakest type), why you lose marks, this week vs last week, **mistake notebook**, your word bank (with its warm-up), synonyms from your tests (with their review), writing history, speaking archive |
| **Constructor** | build your own tests for all four skills; mark the answer sentences by selecting them in the preview, or press **Fill with AI** to find them and the synonyms; export/import as a file |
| **Settings** | exam date and target band, the AI checker's address, **sync between phone and laptop**, Uzbek translations on/off, installing the app, backup/restore |

## The AI checker (Cloudflare, like Loom)

`worker/ielts-ai.js` is a Cloudflare Worker that asks Google Gemini. It marks Writing (Task 1 and Task 2) and Speaking
with the official IELTS band descriptors, helps the Constructor, translates words into Uzbek, makes the questions on an
article's subject, and stores your progress for sync. Each criterion is marked on its own features only (grammar mistakes
lower Grammar, not Task Response or Coherence), and marks come from a full Flash model: a Flash-Lite one is asked only as
a last resort. **Set-up steps are at the top of that file** (about 5 minutes: create
the worker, paste the file, add the `GEMINI_API_KEY` secret — Loom's key works — and a KV namespace bound as `IELTS_KV`
for sync). The site expects it at the address in `js/config.js`; change it there or on the Settings page.
Check it at `https://<worker address>/status`.

When `worker/ielts-ai.js` changes, paste the new file into the worker in Cloudflare and press **Deploy** (`/status`
shows the version; *Test* in Settings says whether it hears your recordings, counts your good words and grammar, sorts
and weighs your mistakes, and checks Task 1 step by step). An
older worker still works, but it can't
listen, so Pronunciation isn't marked, and a very old one gives a full speaking test the average of its answers instead of
one mark for the whole test (the page says so).

**Good words and grammar.** Asked only for a band, the AI often stopped at 6, whatever words and structures an answer had. So
in both skills it first lists the less common words you used well (with their level, B2 to C2) and the kinds of grammar
(used to, going to, the perfects, conditionals, passive, relative clauses and so on), then answers a few plain questions
from the band descriptors with true or false. The worker looks for every item in your own words (what is made up, copied
from the question, too easy or inside a mistake doesn't count; used to, going to, the perfects and some others it also
finds by itself), counts them, and never lets the band be lower than what they earn:

| | 6 | 7 | 8 |
|---|---|---|---|
| **Lexical Resource** | enough words for the topic, and the meaning is clear | + enough less common words (about 4 of level C1 in a 2-minute talk or an essay; two of B2 count as one), and only a few word mistakes | + twice as many, and nearly every word is exact |
| **Grammatical Range and Accuracy** | simple and complex sentences, and mistakes rarely confuse | + enough kinds of grammar (5 or 6 in a 2-minute talk or an essay, half of them not basic), and the mistakes cost less than a quarter of the sentences | + four more kinds, and they cost no more than a sixth |

When the AI itself gives more, that stays (but see the major mistakes below). The result shows what was counted, and *Better
words* are only for your simple words, never for one that was counted as good.

**Every mistake in one criterion, with a severity.** The AI names the kind of each mistake, and the worker checks the kind by
comparing the wrong words with the right ones, because the AI often mixes them up. The kind decides the criterion, and a
mistake never lowers a second one:

| Criterion | Kinds of mistake |
|---|---|
| **Task Response / Achievement** (essays) | too short, a part not answered, no clear position or overview, an idea not developed, weak support and so on |
| **Coherence and Cohesion** (in a talk: Fluency) | linking word, reference, paragraphs, order of ideas |
| **Lexical Resource** | spelling, word choice, word form, collocation, informal word |
| **Grammatical Range and Accuracy** | tense, verb form, agreement, article, singular or plural, preposition, pronoun, comparison, sentence structure, word order, punctuation |

Severity: *tiny* (changes nothing), *minor* (understood at once), *moderate* (less clear, exact or natural), *major* (hard to
follow, or it says something else), *critical* (the meaning is lost, or the task is not done). Each kind has a lowest and a
highest severity, so an article is never major. No mistake has a fixed price: the worker compares what the mistakes cost with
the length of the answer. A minor one costs 0.4 of a sentence, a moderate one half, a major one a whole sentence, so four or
five minor ones never give a lower band than two or three major ones. Two or more major ones also set a top: 7 when they are
in more than a tenth of the sentences, 6 when they are in a fifth (they never push a band below 6; but when a quarter of the
sentences are hard to follow or unclear, the AI's own 5 is not lifted).

What is not a mistake: British or American spelling, a natural repetition, a simple but right word, a matter of style (that
goes to *Better words*), and anything the AI quotes that isn't in your essay. The same misspelling is listed once, with how
often it comes. An essay's result says for each criterion what is good, what is weak, what the next band needs and which
mistakes count there; then it lists the mistakes, the most serious first.

**Task 1, step by step.** A Task 1 report is checked after your own checking prompt, in its order; only the bands are kept,
because Task 1 counts in your Writing estimate. Each criterion shows its steps, each with a verdict (*Good*, *To fix*, *Missing*,
*Not checked*), your own words, the reason and the fix:

| Criterion | Steps |
|---|---|
| **Task Achievement** | introduction, overview, key features, numbers, years and units, comparisons, length, only what the chart shows |
| **Coherence and Cohesion** | paragraphs, linking words, reference words, easy to follow |
| **Lexical Resource** | noun for the unit, "the figure for", power nouns, words for change, natural words; then the words you repeat, with 2 or 3 others for each |
| **Grammatical Range and Accuracy** | tense, mix of sentences; then 3 structures to try |

Below them are the mistake table (my original, correction, type, short reason), the top 3 priorities with a practice tip, and
the improved version, which changes only what is needed (the site compares it with your answer and puts every change in bold).
What can be counted, the worker counts itself: the words, how many are copied from the question, a number in the overview, "the
figure for", sentences that begin with "Moreover" and its friends, repeated words. A wrong number is a mistake of its own
(*Data*, in Task Achievement), but only when the correction is really in the chart data; without data the AI says that it can't
see the chart and leaves your numbers alone. Steps that don't fit the task (trends in a map) are left out. Reports marked
before 28 December 2026 keep their old page and have *Mark it again*.

**Old marks.** The AI's first marks were too strict: until 21 December 2026 grammar mistakes in an essay pulled down all four
criteria, until 22 December it read only the browser's text of a speaking test, and until 26 December good words and grammar
were not counted, a small slip cost as much as a big mistake, and a spelling mistake in an essay could count in Grammar. *Progress* offers *Mark again* for the old
ones that count in an estimate (the last 3 of each skill), and each has the button on its own page; any other essay can be
marked again from its page too. An essay is read again with its question. In a speaking test every answer is listened to, one
at a time, then the whole test is marked; this has to be done on the device with the recordings (a
test the AI has already heard can be marked anywhere, from what it heard; its Pronunciation marks stay). The old marks stay until the
new ones are there, and a marking that stopped halfway goes on with what is left. The code is in `js/remark.js`.

**Recordings.** For the marks, each speaking answer is sent through your worker to Google Gemini as a small sound file (16 kHz
mono, about 2.5 MB a minute). The worker passes it on and keeps nothing; on Gemini's free plan Google may use what it gets
to improve its products. If a recording can't be sent, the answer is marked from its text, without Pronunciation. The copy
you can play again stays on the device. In a full test the answers are listened to one by one, and the mark for the whole
test uses what was heard in them.

Without the worker the site still works: Writing shows the self-check list, Speaking shows the stats and the sample.

## Articles

`articles/index.json` lists them (`id`, `title`, `topic`, `pages`, `words`, `ratio`); each article has a folder with
`1.webp`, `2.webp`… (the pages), `cover.webp` and `text.json` (for every page, the lines of text with their position on
the page and the position of each word: `[x, y, w, h, text, block, [[x, w]…]]`, all as fractions of the page).
The articles are not in this repository: add the article pack (a .zip with an `ielts-articles/` folder in that shape) in
Settings → *Articles*, on one device. It is kept in the browser's storage (IndexedDB). If an `articles/` folder is ever
published with the site, devices without a pack use it.

**On all your devices** (`js/shelf.js`). With the sync on, the device that has the pack sends it once to the worker's KV storage,
under your private sync code: a list (`index`), one file per article (its text and pages) and one with all covers. That starts by
itself a few seconds after the site is opened; Settings → *Articles* shows how far it is, and an upload that breaks off goes on
where it stopped. The other devices take the list, and an article the first time you open it; from then on it opens there without
internet too (*Save them all on this device* fetches the rest at once). The newest pack counts: a new one replaces the articles
everywhere, and *Remove them from all my devices* removes them everywhere. Two devices that each had a pack before this get the
articles of both. The pack of 102 articles is about 73 MB and 112 saves; Cloudflare's free plan has 1 GB and 1,000 saves a day.
The worker needs version 2026-12-31a or later (`files` in `/status`).

**Your words and questions from an article.** The words you collect are kept per article in your progress
(`reading.mine[<article>]`, synced): `w`, `uz`, `pos`, `en`, `ctx` (the sentence it came from) and `mine` (your own
sentence and the AI's verdict); a removed word stays as `{ gone: true }` with its time, so a copy from another device
can't bring it back. After *I've read it*, the site sends the article's text to the worker's `topic` job and keeps the
answer in `reading.kits` (synced): the topic, a Part 2 cue card with 5 Part 3 questions, a Task 1 chart and a Task 2
question. Speaking and writing use the article you read **today** (the last one, if you read more): today's speaking
gets its Part 2 card (every try that day; on a later day the topic bank again), and the writing task becomes
`#/test/kit-<article>-w1` or `-w2`. Until you read today's article their
first screens say to read it first; start without it and the task comes from the usual banks (yesterday's article never comes back). The speaking
test's first screen and today's writing task say which it is: on the article's subject, questions still being made (a
spinner — the test takes them as soon as they come, even after you've started, until Part 2), could not be made (with
*Try again*), or a general subject because no article was marked read. Your words come with the article's subject:
once you have done a speaking test with it on an earlier day, the next one is on a new subject, without them. The word
cards are at `#/articles/<id>/words`; each sentence is checked by the `usage` job. The sound uses the browser's own voice.

## The essay file

Improve and Explore need texts that belong to other people, so they are not in this repository: they are one private .zip,
added once in Settings → *Essays* (either file button there takes both kinds of file). It is kept in the browser's storage
(IndexedDB), and with the sync on it goes to your other devices by itself, like the articles. *Remove them from all my devices* takes it away everywhere.

`essays.json` in it: `{ kind: 'ielts-essays', nine: [{ id, title, question, text, by, date, url }], weak: [{ id, task, title, band,
question, text, chart?, data? }] }`. `nine` are the band 9 essays (real ones, each with its author, date and page), `weak` the
essays (`task` 2) and reports (`task` 1) to rewrite; `chart` is the name of a picture in the .zip, `data` the same chart in
words, for the AI check. The texts of each day are in your progress (`extra.days`), and a test you did keeps a copy of its
question, so its page still opens on a device without the file.

## Tests

`tests/catalog.js` lists the Reading passages and Listening tests (converted from HTML files) in the order the daily
plan takes them; each test's body (`tests/reading/*.js`, `tests/listening/*.js`) loads only when it is opened.
Listening tests have `parts: [{ n, title, start }]` (start = seconds into the recording) so they can be done in halves.
`tests/speaking-bank.js` holds the Part 1 topics and Part 2/3 cards for the full speaking test (add new questions at the
end of a topic's list: what you have been asked is remembered by its place in it), `tests/writing-bank.js` the Writing
tasks. `tests/manifest.js` loads these plus a few original samples (listed last).

Reading/Listening format (see `tests/reading-sample-bees.js`):

- `paragraphs`: `{ label: 'A', text }` for Reading, `{ speaker, text }` lines for Listening (+ `audio` file or link)
- `groups`: `type` = `tfng`, `ynng`, `mcq`, `gap` (write `___` for the gap), `match` (shared `options`);
  each question has `n`, `text`, `answer` (`|` between other accepted answers, `(…)` = optional words) and
  **`evidence`** — the exact words in the passage that give the answer (highlighted after the test)
- `synonyms`: `{ n, q: 'word in the question', p: 'word in the passage', uq, up }` — each side 1–3 words, copied
  exactly; `uq` / `up` are the Uzbek. They stay with the test but are not shown: in the analysis you find the synonyms
  yourself

Writing: `task`, `prompt`, `chart` (bar/line data) or `image`, `model`, `phrases`.
Speaking: `part`, `questions` (Part 2: `cueCard: { topic, points }`), `sample`, `phrases`.

## Files

| File | What it holds |
|---|---|
| `js/core.js` | helpers, saved progress, page switcher, band tables |
| `js/plan.js` | the daily plan, streak, your synonyms from the tests (spaced review), quiz builder |
| `js/pack.js` | packs and unpacks progress, and finds what is new in it |
| `js/ai.js` | calls to the worker; sync |
| `js/shelf.js` | where the articles are kept: on this device and in the sync |
| `js/essays.js` | the essay file (for Improve and Explore): on this device and in the sync |
| `js/uzbek.js` | Uzbek translations: the select-a-word box and the Uzbek lines under words |
| `js/ui.js` | passage highlighting, question inputs, charts, AI feedback, voice storage |
| `js/notepad.js` | the notepad you can move and resize (keywords & synonyms step) |
| `js/views/*.js` | one file per page |
| `css/style.css` | look and feel |
| `worker/ielts-ai.js` | the Cloudflare Worker |

Progress is saved in the browser (localStorage; voice recordings and articles in IndexedDB). With sync on, everything except the
recordings is also kept under your private sync code in the worker's KV storage. When both devices changed something
since they last met, the two copies are merged (tests, days, words, articles read and the words you collected from both), so a
device that was offline for a while never wipes what the other did; *Download from cloud* in Settings still takes the
cloud copy as it is. Two windows open at once (the installed
app and a browser tab) stay in step: when one saves, the other takes the new copy and redraws when you come back to it. When
both save at the same moment, the two copies are merged.

Neither place has much room: a browser keeps about 5 million letters for a site, and the free worker has 10 ms for a request,
which is used up at about 1 million. So when the main item (`ielts-daily.v1`) passes 400,000 letters, its older things are
packed into a *box* of their own (`ielts-daily.box.<name>`), which never changes again; the main item names its boxes and has
only what is new since. Half a year of heavy practice (10 million letters) takes about 2 million like this. The sync sends each
box once, under a record of its own, and after that only the small main record, packed too. A backup file from Settings always
has everything, unpacked. A page from before this change can't read the packed record: it says that syncing failed and changes
nothing until it is reloaded.
