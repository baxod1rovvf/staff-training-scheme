# Edunest — walk-in tour

A one-page website: the visitor arrives at the street in front of Edunest, picks a door,
scrolls to walk inside, and taps the red dots on room doors to see each room's size,
teachers and amenities. Texts are in Uzbek, Russian and English (switch at the top right).

- Plain HTML/CSS/JavaScript, no database, no build step.
- Published by GitHub Pages from the `main` branch (Settings → Pages → Deploy from a branch → `main`, `/ (root)`).

## Files

| File | What it holds |
|---|---|
| `js/data.js` | **Everything you will want to change:** rooms, teachers, amenities, dots, texts in 3 languages. |
| `photos/` | The tour photos (3:4, portrait). |
| `js/tour.js` | How the walk, dots and room cards work. |
| `css/style.css` | Look and feel. |

## The walk (right door)

`street → doors → door-r → hall-1 → hall-2 → landing → stairs → hub (main area)`,
then from the main area: **Centre** (London, New York) or **Small passage** (Chicago, one more room).

## Common changes (all in `js/data.js`)

- **Room details:** edit `rooms`. Leave a field out and it is not shown; a room with no details shows "details coming soon".
- **A new amenity:** add it to `amenities` with its three names and an icon (`fan`, `flame`, `tv`, `blinds`, `trash`).
- **A dot in the wrong place:** change its `x` / `y` (0 = left/top edge of the photo, 1 = right/bottom).
- **The left door:** add its photos to `photos/`, add them to `scenes`, set `doors.left` to the list of scenes, and add `moves` for each step.
