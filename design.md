# Design: IELTS Daily

The locked system. Every page shares it. Change it on purpose; this file is the rule.

## System
- Genre: atmospheric. Shape: app screens (a bar with six destinations; on a phone it floats at the bottom).
- Theme: Refract, from [Hallmark](https://github.com/nutlope/hallmark): white plaster in the sun, and pool water.
- Axes: light paper / grotesque sans / cool blue. Posture: restrained.
- **Water is what you have done.** A finished day, an answered question, the band you have reached. The dry floor is what is left.
- **The sun (yellow) is what you marked yourself.** Your words, your notes, your highlights.
- **One deep-blue button on a screen** is the next thing to do. Everything else is white.
- One moving picture of water a page at most (`App.water(host)`); everywhere else the still tile, `css/water.webp`. Text never lies on moving water, except the numbers of the question tiles.

## Tokens
`css/tokens.css` is the source of truth. The roles:
```css
:root {
  --color-paper: oklch(98.2% 0.006 95);  --color-light: oklch(99.7% 0.004 95);  --color-paper-2: oklch(96.4% 0.006 95);
  --color-ink: oklch(23% 0.035 245);  --color-ink-2: oklch(36% 0.035 245);  --color-muted: oklch(49% 0.028 240);  --color-rule: oklch(89.5% 0.008 230);
  --color-accent: oklch(50% 0.12 234);  --color-accent-ink: oklch(99% 0.003 95);  --color-focus: oklch(56% 0.14 234);
  --color-shade: oklch(86% 0.05 212);  --water: url("water.webp");  --color-sun: oklch(91% 0.15 98);
  --font-display: "Funnel Display", ui-sans-serif, system-ui, sans-serif;  --font-body: "Funnel Sans", ui-sans-serif, system-ui, sans-serif;
  --radius-card: 22px;  --radius-inner: 12px;  --radius-tile: 7px;  --radius-pill: 999px;
}
```
Right is green and wrong is red, always with a tick, a cross or a word beside the colour. Shadows fall down and to the right, from one sun, and only the main sheet of a page has the long one.

## Type
Funnel Display 400 for headings (300 for one very big number a page), Funnel Sans 400 and 500 for the rest. Sentence case. No small label above a heading: facts go in a line under it (`.facts`). No dashes, dots or arrows to join words: a comma, a colon or a new line.

## Controls
- Primary: deep blue, a pill, 48px high (38px when `small`).
- Secondary: white with a hairline, the same shape and height.
- A field: 12px corners, a label above it that stays; the placeholder shows only a format.
- Questions in a layout (31 December 2026): a table is as wide as its box, never wider; one with three columns or more has narrower answer boxes that grow with a long word, and scrolls sideways only on a small screen. A box of options next to its questions: two equal columns, the answer boxes under each other at the end of the lines; under each other when there is no room for both.

## Words
The redesign (December 2026) kept every sentence of the site. Only signs that joined words were written out. Exam texts, articles and the AI's comments were left alone.
- Arrows left the links and buttons: "Next question →" is "Next question", "← Articles" is "All articles", "Practise them →" is "Practise them". The same for Podcasts, "The article" ("Back to the article"), "Next: synonym quiz", "Go to Part 2", "Finish the test", "Finish this answer", "I've finished", "Open the analysis" and "Practise".
- Ticks and player signs are drawn, not typed: "I've read it", "I've watched it", "Play", "Play again", "Pause", "Listen to this bit".
- A dot between two facts became a comma, a colon or a gap: "9 min, 3 pages", "Task 1, title", "Computer voice, 24 lines", "Prep, 1 minute", "Research mode, 10 minutes", "Reading: Matching headings", "Part 1, question 1 of 10", "Speaking full test analysis", "EDUNEST Reading, Day 1".
- A dash became a comma, a colon or a full stop: "Read it first: today's…", "under 250!", "I'm ready, start now", "Recording, speak now", "Try to use at least 3", "Paste the code from your other device", "Practise this type next", "it's the clearest way", "Could not save: the browser storage is full". "Questions 1–6" is "Questions 1 to 6"; "Choose…" stands where a field had "—".
- Shorter: "Helpers optional" is "Helpers" with "Optional." beside it; "Synonym review · 1 of 1" is a heading and a count; "old → new" in Better words is the old word struck through and the new one; the tag "Today" says "Today's article" or "Today's podcast".
- Plain signs for signs: "✕" is "×", "≈" in the quiz is "=", "✨" and "⚙" are gone ("the gear").
- Straight apostrophes in the site's own lines are curly.
- New on 26 December 2026, for the microphone: "Opening the microphone…", "Recording. I can hear you", "I can't hear you", "The microphone stopped", "Answer now" (ends the examiner's voice), "Start this answer again", "Answer again", "I couldn't hear you", and one line for each thing that can stop a microphone (blocked, not found, used by another program). Each says what to do next.
- New on 26 December 2026, for the marks: "Good words counted: 14", "Kinds of grammar counted: 10", "11 of 13 sentences have no grammar mistake.", and under one answer "Good words:" and "Good grammar:". The words are water, because you have used them; each kind of grammar stands beside your own words. Older marks say "These marks were made before the AI counted your less common words and your grammar."
- New on 26 December 2026, for the mistakes: "1 big mistake", "3 small slips", each with a line that says what it costs ("It makes the meaning hard to follow, so it costs the most.", "Everybody understands you here, so they cost little."); under one answer a big one is named in its reason ("Big mistake."). The grammar line goes on: "10 of 13 sentences have no grammar mistake, 2 have only a small slip and 1 has a big mistake." Older marks say "These marks were made before the AI looked at how big each mistake is."
- New on 26 December 2026, for the kinds of mistakes: under each criterion of an essay "Good:", "Weak:", "For the next band:" and "Mistakes counted here: 10. Spelling (5), Word form (2)…"; the list "Mistakes to fix" has a group for each severity (critical, major, moderate, minor, tiny), each with one line that says what it means, and above each mistake its kind and its criterion: "Spelling in Lexical Resource, 3 times". The struck-through words and the right ones share a line. The criteria have their official names: "Task Response" (Task 1: "Task Achievement"), "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy". Essays without the kinds say "These marks were made before each mistake was counted in the right criterion (spelling belongs to Lexical Resource)." Older marks keep "big mistake" and "small slip".
- New on 28 December 2026, for Task 1 (after the user's own checking prompt): each criterion lists its steps ("Introduction", "Overview", "Key features", "Numbers, years and units", "Comparisons", "Length", "Only what the chart shows", "Paragraphs", "Linking words", "Reference words", "Easy to follow", "Noun for the unit", "“The figure for”", "Power nouns", "Words for change", "Natural words", "Tense", "Mix of sentences") with "Good", "To fix", "Missing" or "Not checked". A good step is a water tile with a tick, the others a red one with a cross. Then "You repeat these too often", "Structures to try next", "Mistake table" ("#", "My original", "Correction", "Type", "Short reason": the prompt's own words), "My top 3 priorities" with "Practice:", and "Improved version" with "Every change is in bold." On a laptop your answer stays beside the steps while you scroll, because they quote it.
- New on 31 December 2026, for the articles in the sync (Settings, Today, the reader): "6 articles, on all your synced devices.", "Sending them to your other devices: 3 of 6 are there. Keep the site open.", "Checking whether your other devices have them…", "Each one is saved on this device when you open it.", "Save them all on this device (66 MB)", "Remove them from all my devices", "Your articles aren’t here yet", "They come from the device that has your article pack. Open the site there and keep it open for a few minutes.", "It is still on its way from your other device." The page never says that they are on all devices before that is true, and a problem says what to do or when it is tried again. Once there are articles, *Choose the article pack* is a quiet button.
- New on 31 December 2026, for the word bank: "Review all words" (white, beside the blue "Review 10 due"), "All your words" with "16 of 45", "15 of 45 words done. The ones you missed will come back tomorrow. If you stop, the next time starts with the others.", "Next 15 words", "Stop for now", "That was all 45 words. You knew 43 of them.", "Back to my word bank".
- New on 26 December 2026, for the sync: "Not all of the other device's progress is there yet. It is tried again in two minutes", "Some older results can't be read here, so this device doesn't save its copy. Replace it with the synced copy", and without the sync "Some older results can't be read here. Restore your last backup in Settings". Each says what happens next or what to do.
- New on 31 December 2026, for the extra tasks: "Extra practice" with "Optional. It doesn't count for your streak." beside it, "Rewrite a weak essay" (or "report"), "Learn from a band 9 essay", "Read it", "Another one", "The weak essay, band 5.0", "Write it again, better", "Your word bank" with "3 of 8 used" and then "8 used, goal reached", "Words from your word bank", "Words I picked", "Speak with these 5 words", "Speak about the essay's question", "Your words from the essay". The bank uses the word chips of the article (yellow until you use the word, then water); in the essay the words you tap are yellow like every mark of yours.
- New on 31 December 2026, for the interviews: "One a day, right here: a TED talk, and the next day an interview.", the filter "All", "TED talks", "Interviews", and "Interview, 60 Minutes, Film" under a card.
- New on 31 December 2026, for the one box on Today: the names "Improve", "Explore", "Article", "Podcast" and "Copying", each beside a play button, and under a name only when something is missing: "Add the essay file in Settings", "Add your articles in Settings", "Your articles aren't here yet. See Settings". On Copying's page: the video's own title, "I've watched it", "Another one", "You watched this on 31 Dec", "Mark as not watched", "Doesn't play? Open it on YouTube", "The video plays from YouTube. It is from the channel IELTS Advantage." Gone from Today: "Two tasks. That's the whole day.", the titles, times and sources of the tests, "Start", "Continue", "See analysis", "Extra practice" and "Helpers". The two tasks of the day are one shape with one soft, blurred edge of water (since 1 January 2027; the other five are tiles: Article and Podcast large, Improve, Explore and Copying small under them); a done task is full of water, like the lane. When something failed to load: "Could not load. See Settings".
- Left out: the four skill icons beside the skills' names, the week strip on Today (the lane shows the same days), and one placeholder that repeated its label.

## Motion
Calm. The water moves at the speed of a pool and stops when it is off the screen. Parts of a bar slide when a number changes. With "reduce motion" on, everything stands still.

## Exports
`css/tokens.css` in this project.
