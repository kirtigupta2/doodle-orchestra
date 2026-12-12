# Doodle Orchestra AR: plan

Draw music in the air with your index finger, in front of a laptop webcam. The camera feed is the background, the canvas is a see-through sheet on top, and every feature of the web version works.

## Decisions
- **Device:** laptop webcam (landscape).
- **Canvas lock:** hold the frame gesture still for 3 seconds and it locks by itself. No extra confirm step.
- **Scope:** all web-version features (5 instruments, moods and Custom mood, Maestro, layers with mute/solo, eraser, select/move, undo/redo, loops, tempo, home note, free pitch, follow-my-line, MIDI/audio/doodle export, autosave, demo).

## References (videos from the user)
1. **Frame gesture** (two hands, L-shape each, like a camera viewfinder). Problem in the reference: the rectangle re-fits to the hands every frame, so it rotates, stretches and jumps. We fix it by locking it once.
2. **Drawing and canvas feel.** Glowing hand-drawn lines that stay fixed in place, a vertical playhead that sweeps across and lights up lines. Strokes must follow the finger smoothly.

## User flow
1. **Camera on.** Mirror the feed so left/right feel natural. Ask for camera permission with a short explanation.
2. **Define canvas.** The user makes the two-hand frame. A live preview rectangle follows the hands.
   - Smooth the corners (One-Euro filter) and ignore tiny movements.
   - Keep the rectangle axis-aligned (no rotation) so it cannot spin.
   - A ring fills over 3 seconds while the pose is held steady. If the pose breaks, the ring resets.
3. **Auto-lock after 3 s.** The rectangle freezes in screen space and no longer reacts to the hands. A short "locked" flash confirms it.
   - To redo: a "Reset canvas" button, or repeat the frame gesture while holding the reset hotspot.
4. **Locked canvas.** A semi-transparent dotted sheet (around 25% opacity) over the camera, so the room stays visible through it. Uses the graph-paper look of the web version.
5. **Draw.** Index fingertip is the pen. Point with the index finger only = pen down; open hand or fist = pen up. Strokes are stored in canvas coordinates, drawn as glowing ribbons in the instrument's colour, and stay in place.
6. **Tools.** A tool bar on the canvas edge: 5 instruments, draw/select/erase, undo/redo, play, loop length, tempo, mood. Choose by hovering the fingertip for about 0.6 s (ring fills) or by pinching on the icon. Side panels (Layers, Maestro, music settings) can be opened the same way and also stay usable with mouse/keyboard.
7. **Play.** A pink playhead sweeps left to right. Notes glow as it crosses them, with the same shadow dots showing where each note snapped.

## Technical approach
- **Hand tracking:** MediaPipe Hands (Tasks Vision), 2 hands, runs in the browser, no server.
- **Rendering:** `<video>` camera layer + one `<canvas>` overlay (grid, strokes, playhead, UI rings).
- **Gesture module** (`src/hands.js`): landmarks to smoothed fingertip, pinch state, two-hand frame detection, lock timer.
- **Stroke smoothing** (`src/smooth.js`): One-Euro filter plus Catmull-Rom curve fitting.
- **Reused as is:** `music.js`, `moods.js`, `audio.js`, `assistant.js`, `midi.js`, `demo.js`, samples.
- **Changed:** `main.js` input handling (mouse/pointer events become finger events through one shared input layer), plus the layout (video background, overlay canvas, hover-to-select UI).
- Keep mouse/touch working as a fallback so the app still runs without a camera.

## Milestones
1. Camera + hand tracking running, fingertip cursor visible.
2. Frame gesture, steady preview and 3 s auto-lock. (Riskiest part, built first.)
3. Locked, see-through canvas with smooth finger drawing that stays in place.
4. Hook drawing into the existing music engine, with playhead and play/pause.
5. Hover-select tool bar and panels with all web features.
6. Polish: glow look, lock/reset animations, performance on low-end laptops, usage hint screens.

## Open risks
- Lighting and webcam quality affect tracking. Add a "tracking lost" indicator.
- Hand jitter: tune filter strength by testing.
- Both hands needed for the frame gesture, but only one for drawing. Make sure the frame gesture is never read during drawing after lock.

## Update: frame = the drawing sheet, panels float around it
The frame you lock is just the graph-paper sheet (see-through, camera visible). The real web app runs full-screen underneath (iframe of `/?ar=1`), with its panels floated around the frame at normal size by `src/ar/app-ar.css`: name card + file menu above, Layers/Maestro on the left, Settings on the right, tool dock + play inside the bottom of the sheet. The default app (`/`) is unchanged; AR mode is opt-in through `?ar=1`.

The index fingertip acts as the mouse (`src/ar/bridge.js`):
- point over the sheet = draw; open hand or fist = pen up
- point at any button and hold ~0.7 s (ring fills) = click
- point at the speed slider and hold ~0.35 s = grab it, then slide
- point at the top/bottom edge of a long panel = scroll it
- dropdowns (mood, home note, length) open a big option list you pick the same way
- `[` / `]` change how see-through the sheet is; `R` resets the canvas
- tip: frame the sheet with space around it so the panels fit; a wider frame gives a bigger tool dock
