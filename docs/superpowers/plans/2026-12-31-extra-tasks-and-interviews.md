# Extra tasks and interviews: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Two extra daily tasks (rewrite a weak text with word bank words; learn words from a band 9 essay and speak with them) and interviews among the podcasts.

**Architecture:** The texts come from a private zip kept by a new module, `js/essays.js`, which also turns each text into an ordinary writing or speaking test, so the existing test, marking and result pages do the rest. `js/views/extra.js` has the cards on Today and the essay page. The podcasts get a second list and a kind.

**Tech Stack:** plain HTML, CSS and JavaScript, no build step; Playwright scripts outside the repository for the checks.

**Spec:** `docs/superpowers/specs/2026-12-31-extra-tasks-and-interviews-design.md`

## Global Constraints

- No essay, report or chart from the private file in this repository, its commits or its pictures.
- No new worker version: only the jobs `writing`, `speaking`, `translate`, `saveFile`, `loadFile`.
- `design.md` rules: tokens only, one deep-blue button per screen, yellow only for words the user marked, 44px targets, curly apostrophes, no emoji, middle dots or dashes in the site's own words, breakpoints 60rem and 40rem.
- The extra tasks never touch `state.days`, the streak or the estimates.
- All `?v=` values in `index.html` change together.

## Review Focus

- The file is not on this device yet (new phone, offline): old results still open, a text that needs the file says how to get it.
- An older window or device without this version syncs: it must not lose `state.extra`.
- A word tapped twice, or double-tapped for its Uzbek: the bank ends as it was before.
- A wrong file is chosen in Settings (the article pack here, the essay file there): each goes to its own place.
- The word bank is empty, or has hundreds of words: the rewrite page stays usable.

---

### Task 1: The private file (outside the repository)

**Produces:** `ielts-essays.zip` with `essays.json` and `charts/<id>.webp` (stored, not compressed).
`essays.json` = `{ made, nine: [{ id, title, topic, question, text, by, date, url }], weak: [{ id, task, title, topic, band, question, text, chart?, data? }] }`; paragraphs in `text` are separated by an empty line.

- [x] 50 band 9 essays from the site's own posts; check: every `date` is before 2022-12-01, 220 to 420 words, no leftover HTML, no comment of the site in `text`
- [x] weak essays (band 4 to 5.5, before 2022-12-01, one per question, 200 to 330 words) read one by one: understandable, nothing personal or offensive
- [x] weak reports: chart readable at 600px, `data` written from the picture, the report is about that chart

### Task 2: `js/essays.js`

**Files:** create `js/essays.js`; modify `js/views/articles.js` (export `App.zip = { entries(file), blob(file, entry, type) }`), `js/core.js` (`fresh().extra`, `mergeStates`, `getTest`, `needTest`), `js/views/settings.js`, `index.html`. Check: `extra/file-check.js`.

**Produces:**
- `App.essays.ready() → Promise`, `.loaded`, `.has() → bool`, `.nine()`, `.weak(task)` → lists, `.byId(id)`, `.isMine(zipEntries) → bool`, `.import(file) → Promise<{ nine, weak }>`, `.remove() → Promise`, `.meet() → Promise<bool>`, `.settingsHTML()`, `.wireSettings(el)`
- `App.essayTest(testId)`: `rw-<id>` → `{ id, skill: 'writing', extra: 'rw', task, title, prompt, weak, image?, chartData?, minutes }`; `b9-<id>` → `{ id, skill: 'speaking', part: 2, extra: 'nine', title, cueCard: { topic, points: [] }, questions: [], seconds: 120, words: 'b9:<id>' }`; without the file the copy inside the attempt (`a.test`, put there by `App.openAttempt`), with `gone: true`
- `state.extra = { days: { [date]: { rw, nine } } }` (changed while building: the copy of a text lives in the attempt that needs it, so nothing is kept twice)

- [x] Failing check: import, reload, offline, second device through a stand-in worker (index first, file once), remove everywhere, wrong file in either picker, merge of two copies of `state.extra`
- [x] Implement; sync files `essays` (`{ at, v }`) and `essays-<v>` (the zip as it is)
- [x] Check passes; commit

### Task 3: Rewrite a weak text

**Files:** modify `js/views/writing.js`, `js/views/progress.js`, `js/remark.js`, `css/style.css`. Check: `extra/rewrite-check.js`.

**Consumes:** `App.essayTest`. **Produces:** `App.bankPick(text) → [{ w, uz, key }]` (the bank without the words of `text`), attempt fields `extra: 'rw'`, `bank: [{ w, uz }]` (the words used), `App.counted(skill)` = finished attempts without `extra`.

- [x] Failing check: weak text and editor side by side at 1917 and in two tabs at 390; a word is ticked while typing; a word of the weak text is not offered; "3 of 8"; finishing leaves `state.days` as it was, ticks the card, is marked, lists the used words and is not in the estimate; empty bank; 400 words in the bank
- [x] Implement; check passes; commit

### Task 4: Band 9 essay, words, talk

**Files:** create `js/views/extra.js` (`App.views.essay`, `App.extra.todayHTML()`, `.wireToday(el)`, `.today() → { rw, nine }`, `.another(kind)`, `.doneToday(kind) → attempt|null`); modify `js/views/today.js`, `js/views/speaking.js`, `js/views/topic.js` (`chips`/`usedHTML` take the heading; `myWords.all()` knows `b9:`), `css/style.css`. Check: `extra/nine-check.js`.

- [x] Failing check: essay one day, report the next; no repeat before every text had its turn; tap adds with its sentence, second tap removes, double tap opens the Uzbek box and changes nothing, a selected phrase is added and marked; the words are in the bank under the essay's title; the talk shows and ticks them; marked as Part 2; `state.days` untouched
- [x] Implement; check passes; commit

### Task 5: Interviews

**Files:** create `js/interviews.js` (`App.interviews = [{ id, title, by, topic }]`; no minutes, because YouTube's oEmbed doesn't give them); modify `js/views/podcasts.js`, `index.html`. Check: `podcast-check.js` extended.

- [x] About 40 interviews; each id answers YouTube's own oEmbed with the expected title
- [x] Failing check: the kind changes from day to day; *Another one* gives the other kind; the filter; own videos in both turns; texts say "interview"
- [x] Implement; check passes; commit

### Task 6: All of it

- [x] All checks of the site, overlap scan of the new pages at 6 widths, one real marking of a rewrite only if the stand-in leaves a doubt
- [x] README, design.md, version; push to the working branch; give the user the file; ask before merging
