# Doodle Orchestra

**Draw how you hear it.** Doodle Orchestra is a web music maker designed laptop-first, with a responsive layout that also works on tablets and phones. You draw lines on a dotted sheet with instrument "markers", and each line plays back in tune and on the beat. No music theory is needed.

Designed by **Ayushi Gupta** (M.Des UX, MIT Institute of Design) as an independent portfolio project.

## How a line becomes music

| You draw | You hear |
|---|---|
| Higher on the sheet | Higher notes (each instrument has its own range) |
| Flat, smooth line | Long, steady notes. Pitch only changes on the beat |
| A few bumps | Eighth notes |
| Zigzag | Quick sixteenth notes, re-played every step |
| Thicker line, or harder pen pressure | Louder |
| A gap | Silence |
| A line that loops back over itself | Notes stacked together (up to three) |
| **Follow my line** switched on (per line) | Every note the line passes through plays on the 16th grid, so curves sound fluid instead of beat-by-beat |

Every note snaps to the nearest note of the chosen **mood**. **Custom** lets you describe a mood in words ("rainy night in Pune", "spooky chase"). A rule-based matcher picks one of 14 scales, including ragas such as Bhairav, Yaman and Malkauns. It also sets a speed when the words suggest one, and shows which words it matched. As with the preset moods, every note snaps to the nearest note of the mood (Bright, Sunny, Moody, Tender, Dreamy). Behind the scenes each mood is a scale, and its name is shown as a teaching hint. Note starts snap to a 16th-note grid. **Free pitch** turns the safety net off and allows all 12 notes.

## Features

- Five sampled instruments: flute, guitar, piano, strings and bass, each with its own colour and layer (mute and solo)
- Live sound while drawing. A pitch readout follows the cursor.
- Note "shadows" show where each note actually landed, so the snapping is visible rather than hidden
- Optional note grid with note names, for learners who want to see the theory
- **Maestro**, a rule-based helper (no AI model) that listens to a selected line and suggests small, explainable fixes: steady the shaky bits, soften big jumps, end on the home note, repeat the idea. The original stays visible as a dashed ghost line, and every fix can be undone.
- Select and move lines, eraser, undo/redo, 4, 8 or 16-bar loops, tempo, home note
- **New** starts an empty doodle with default settings and puts the cursor in the name field. Undo brings the previous one back.
- Export as **MIDI** (one track per instrument, ready for Riffle, GarageBand, Ableton…), as an audio recording, or as a doodle file you can reopen
- Autosaves in the browser
- Layout follows the designer's arranged screen: a Goudy name card with a file menu (New file, Play demo, Download → MIDI / audio / doodle file / open), Layers + Maestro on the left, music settings on the right, and a graph-paper sheet with the tool dock and play button inside it.
- Responsive: full panels on laptops. On smaller screens, settings fold into a popover and Layers/Maestro become a sheet, so the canvas stays as big as possible.

Keyboard: `Space` play/pause · `D` draw · `V` select · `E` erase · `1`–`5` instruments · `⌘Z` / `⇧⌘Z` undo/redo · `Delete` removes the selected line.

## Run it

```bash
npm install
npm run dev      # local development
npm run build    # production build in dist/
```

### Deploy on Vercel

Import the repository in Vercel. It detects Vite automatically (build `npm run build`, output `dist`). No environment variables are needed.

## Honest limits

- Snapping makes everything sound pleasant, but it also flattens intent. A line that wanted a "wrong" note gets corrected. Free pitch is the escape hatch.
- Rhythm comes from the *shape* of the line, not from precise placement, so exact rhythms (like syncopation) are hard to draw.
- No drums yet, no chord tool, and loops are capped at 16 bars.
- Sound comes from short multisamples, so very long held notes are re-played every half bar.

## Credits

- Audio engine: [Tone.js](https://tonejs.github.io/) (MIT)
- Instrument samples: [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) by Nicholaus P. Brosowsky (MIT). Original sources are listed in `public/samples/sample-source-info.txt`.
- Fonts: Inter and Sorts Mill Goudy (a Goudy Old Style revival, standing in for Goudy Old Style) via Fontsource (OFL)
- Inspired by hand-drawn music reels: a notebook "how I listen to a song" sketch, and stereo.drift's camera scribble instrument (itself inspired by Tala Schlossberg's play_music_theory)
- Code built with Claude (Anthropic) as frontend partner. Concept, interaction design and visual direction by Ayushi Gupta.
