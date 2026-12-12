// Music engine: turns drawn strokes into notes.
// Every stroke is a list of points {x, y, w} with x and y normalised to 0..1
// (x = time across the loop, y = 0 top / 1 bottom) and w = brush width in px.

export const STEPS_PER_BAR = 16; // 16th-note grid

export const INSTRUMENTS = [
  { id: 'flute',  name: 'Flute',   color: '#0F8A68', low: 60, high: 93, folder: 'flute',
    notes: ['C4','E4','A4','C5','E5','A5','C6','E6','A6','C7'], release: 0.6, gain: 0 },
  { id: 'guitar', name: 'Guitar',  color: '#D85A30', low: 43, high: 74, folder: 'guitar-acoustic',
    notes: ['E2','G2','A#2','C#3','E3','G3','A#3','C#4','E4','G4','A#4','C#5'], release: 1.2, gain: 0 },
  { id: 'piano',  name: 'Piano',   color: '#534AB7', low: 48, high: 84, folder: 'piano',
    notes: ['A2','C3','D#3','F#3','A3','C4','D#4','F#4','A4','C5','D#5','F#5','A5','C6','D#6','F#6','A6'], release: 1.2, gain: -2 },
  { id: 'strings',name: 'Strings', color: '#C2426F', low: 36, high: 67, folder: 'cello',
    notes: ['C2','D#2','A2','C3','D#3','F#3','A3','C4','D#4','F#4','A4','C5'], release: 0.9, gain: 0 },
  { id: 'bass',   name: 'Bass',    color: '#A0660E', low: 28, high: 52, folder: 'bass-electric',
    notes: ['E1','G1','A#1','C#2','E2','G2','A#2','C#3','E3','G3'], release: 0.5, gain: 2 },
];
export const byId = Object.fromEntries(INSTRUMENTS.map(i => [i.id, i]));

// Moods are named for how they feel; the musical name is shown as a teaching hint.
export const MOODS = [
  { id: 'bright', name: 'Bright', hint: 'major pentatonic', steps: [0, 2, 4, 7, 9] },
  { id: 'sunny',  name: 'Sunny',  hint: 'major scale',      steps: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'moody',  name: 'Moody',  hint: 'minor pentatonic', steps: [0, 3, 5, 7, 10] },
  { id: 'tender', name: 'Tender', hint: 'natural minor',    steps: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'dreamy', name: 'Dreamy', hint: 'lydian mode',      steps: [0, 2, 4, 6, 7, 9, 11] },
];
export const CHROMATIC = [0,1,2,3,4,5,6,7,8,9,10,11];
export const KEYS = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

export function midiToName(m) {
  return KEYS[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

// All allowed MIDI notes for an instrument given mood/key/free-pitch.
export function allowedNotes(inst, settings) {
  const steps = settings.freePitch ? CHROMATIC
    : settings.mood === 'custom' && settings.custom ? settings.custom.steps
    : (MOODS.find(m => m.id === settings.mood) || MOODS[0]).steps;
  const out = [];
  for (let m = inst.low; m <= inst.high; m++) {
    const pc = ((m - settings.root) % 12 + 12) % 12;
    if (steps.includes(pc)) out.push(m);
  }
  return out;
}

// y (0 top .. 1 bottom) -> continuous MIDI pitch for an instrument
export function yToPitch(y, inst) {
  return inst.high - y * (inst.high - inst.low);
}
export function pitchToY(p, inst) {
  return (inst.high - p) / (inst.high - inst.low);
}

export function snap(p, allowed) {
  let best = allowed[0], d = Infinity;
  for (const a of allowed) { const dd = Math.abs(a - p); if (dd < d) { d = dd; best = a; } }
  return best;
}

// Where along a stroke does vertical position x_s get crossed? Returns the y values (and widths).
function crossings(points, xs) {
  const res = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
    if (xs < lo || xs > hi) continue;
    const t = hi === lo ? 0.5 : (xs - a.x) / (b.x - a.x);
    res.push({ y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, order: i });
  }
  return res;
}

// Count meaningful up/down direction changes within an x window -> "energy" of the line there.
function reversalsNear(points, x0, x1) {
  let lastDir = 0, count = 0, acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1) continue;
    acc += b.y - a.y;
    if (Math.abs(acc) < 0.012) continue; // ignore tiny hand tremor
    const dir = Math.sign(acc);
    if (lastDir && dir !== lastDir) count++;
    lastDir = dir; acc = 0;
  }
  return count;
}

// Convert one stroke into note events on the 16th grid.
// Rules (the "stroke vocabulary"):
//   height -> pitch (snapped to the mood's notes, or chromatic in Free pitch)
//   flat / smooth -> long notes, pitch may only change on the beat
//   some bumps -> 8th notes; zigzag -> 16th notes, re-played every step
//   width -> loudness; gaps -> silence; a loop over the same time -> stacked notes
//   per-line "Follow my line" (stroke.follow) -> every note the line passes through, no beat-holding
export function strokeToNotes(stroke, settings) {
  const inst = byId[stroke.inst];
  const allowed = allowedNotes(inst, settings);
  const total = settings.bars * STEPS_PER_BAR;
  const stepW = 1 / total;
  const pts = stroke.points;
  if (pts.length < 2) return [];

  // 1. sample the stroke at every step
  const raw = [];
  for (let s = 0; s < total; s++) {
    const xs = (s + 0.5) * stepW;
    const cr = crossings(pts, xs);
    if (!cr.length) { raw.push(null); continue; }
    const r = reversalsNear(pts, xs - 2.5 * stepW, xs + 2.5 * stepW);
    // Follow my line: every note the line passes through plays, on the 16th grid
    const grid = stroke.follow ? 1 : r === 0 ? 4 : r <= 2 ? 2 : 1;
    // dedupe crossings into at most 3 distinct pitches (a loop = stacked notes)
    const pitches = [];
    let wSum = 0;
    cr.sort((a, b) => a.order - b.order);
    for (const c of cr) {
      const p = snap(yToPitch(c.y, inst), allowed);
      if (!pitches.includes(p) && pitches.length < 3) pitches.push(p);
      wSum += c.w;
    }
    raw.push({ pitches, w: wSum / cr.length, grid });
  }

  // 2. hold pitch until the next allowed change point (beat for calm lines)
  const steps = raw.map(r => r && { ...r });
  for (let s = 0; s < total; s++) {
    const r = steps[s];
    if (!r) continue;
    const start = s - (s % r.grid);
    if (start !== s && steps[start] && raw[start]) r.pitches = raw[start].pitches;
  }

  // 3. merge into note events
  const notes = [];
  const open = new Map(); // pitch -> note
  const maxHold = 8; // re-breathe long notes every half bar so samples don't die out
  for (let s = 0; s <= total; s++) {
    const r = s < total ? steps[s] : null;
    const cur = r ? r.pitches : [];
    for (const [p, n] of open) {
      // follow mode only starts a new note when the pitch changes, so a wave flows instead of stuttering
      const retrig = r && !stroke.follow && (r.grid === 1 || (s % r.grid === 0 && r.grid === 2 && s - n.step >= 2));
      if (!cur.includes(p) || retrig || s - n.step >= maxHold) { open.delete(p); }
    }
    if (!r) continue;
    const vel = Math.max(0.22, Math.min(1, (r.w - 1) / 15));
    for (const p of cur) {
      if (open.has(p)) { open.get(p).len++; continue; }
      const n = { inst: stroke.inst, stroke: stroke.id, pitch: p, step: s, len: 1, vel };
      // a line that starts a hair after the beat still lands on the beat
      if (r.grid > 1 && s % r.grid === 1 && s > 0 && !steps[s - 1]) { n.step = s - 1; n.len = 2; }
      notes.push(n); open.set(p, n);
    }
  }
  return notes;
}

export function allNotes(strokes, settings) {
  return strokes.flatMap(s => strokeToNotes(s, settings));
}
