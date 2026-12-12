// "Maestro" — a rule-based helper. No AI model: each suggestion is a small,
// explainable musical rule applied to the drawn line itself, so the user can
// always see (ghost line) and undo what changed.
import { byId, strokeToNotes, allowedNotes, yToPitch, pitchToY, snap, STEPS_PER_BAR } from './music.js';

const clone = s => ({ ...s, points: s.points.map(p => ({ ...p })) });

function jitterCount(points) {
  let n = 0;
  for (let i = 2; i < points.length; i++) {
    const d1 = points[i - 1].y - points[i - 2].y, d2 = points[i].y - points[i - 1].y;
    if (Math.sign(d1) !== Math.sign(d2) && Math.abs(d1) < 0.02 && Math.abs(d2) < 0.02 && Math.abs(d1) > 0.002) n++;
  }
  return n;
}

function bigJumps(notes) {
  const onsets = [...notes].sort((a, b) => a.step - b.step);
  let n = 0;
  for (let i = 1; i < onsets.length; i++) if (Math.abs(onsets[i].pitch - onsets[i - 1].pitch) > 7) n++;
  return n;
}

export const RULES = {
  steady: {
    title: 'Steady the shaky bits',
    check: (s) => { const j = jitterCount(s.points); return j >= 6 ? `I see ${j} tiny wobbles that look like hand shake, not intent.` : null; },
    apply: (s) => {
      const out = clone(s); const P = s.points; let changed = 0;
      for (let i = 0; i < P.length; i++) {
        let sum = 0, c = 0;
        for (let k = -3; k <= 3; k++) { const q = P[i + k]; if (q) { sum += q.y; c++; } }
        const avg = sum / c;
        if (Math.abs(avg - P[i].y) < 0.022) { out.points[i].y = avg; changed++; }
      }
      return { strokes: [out], note: `Smoothed small wobbles but kept your big zigzags.` };
    },
  },
  leaps: {
    title: 'Soften the big jumps',
    check: (s, set) => { const j = bigJumps(strokeToNotes(s, set)); return j >= 2 ? `The line leaps more than five notes at once ${j} times, which can sound like a different instrument barging in.` : null; },
    apply: (s) => {
      const out = clone(s);
      const ys = s.points.map(p => p.y).sort((a, b) => a - b);
      const mid = ys[Math.floor(ys.length / 2)];
      out.points.forEach(p => { p.y = mid + (p.y - mid) * 0.62; });
      return { strokes: [out], note: 'Pulled the highs and lows closer together so the melody steps instead of jumps.' };
    },
  },
  home: {
    title: 'End on the home note',
    check: (s, set) => {
      const notes = strokeToNotes(s, set); if (!notes.length) return null;
      const last = notes.reduce((a, b) => (b.step >= a.step ? b : a));
      return ((last.pitch - set.root) % 12 + 12) % 12 !== 0 ? 'Your line ends on a note that feels unfinished. Ending on the home note makes it sound resolved.' : null;
    },
    apply: (s, set) => {
      const out = clone(s); const inst = byId[s.inst];
      const homes = allowedNotes(inst, { ...set, freePitch: true }).filter(m => ((m - set.root) % 12 + 12) % 12 === 0);
      if (!homes.length) return { strokes: [out], note: 'No home note in this range.' };
      const P = out.points; const lastY = P[P.length - 1].y;
      const target = pitchToY(snap(yToPitch(lastY, inst), homes), inst);
      const from = Math.floor(P.length * 0.85);
      for (let i = from; i < P.length; i++) {
        const t = (i - from) / Math.max(1, P.length - 1 - from);
        P[i].y = P[i].y + (target - P[i].y) * t;
      }
      return { strokes: [out], note: 'Bent the last part of the line so it lands on the home note.' };
    },
  },
  repeat: {
    title: 'Repeat the idea',
    check: (s, set) => {
      const xs = s.points.map(p => p.x); const span = Math.max(...xs) - Math.min(...xs);
      return span < 0.5 && Math.min(...xs) < 0.5 && span > 0.05 ? 'This idea only fills part of the loop. Music often repeats a phrase so the ear can follow it.' : null;
    },
    apply: (s, set) => {
      const xs = s.points.map(p => p.x); const minX = Math.min(...xs), maxX = Math.max(...xs);
      const barW = 1 / set.bars;
      const len = Math.ceil((maxX - minX) / barW - 0.05) * barW || barW;
      const copies = [];
      for (let off = len; minX + off < 0.999; off += len) {
        const c = clone(s); c.id = s.id + '_r' + Math.round(off * 1000);
        c.points = c.points.map(p => ({ ...p, x: p.x + off })).filter(p => p.x <= 1);
        if (c.points.length > 1) copies.push(c);
      }
      return { strokes: [clone(s), ...copies], note: `Repeated your phrase ${copies.length} more time${copies.length === 1 ? '' : 's'} to fill the loop.` };
    },
  },
};

export function suggestionsFor(stroke, settings) {
  if (!stroke) return [];
  return Object.entries(RULES)
    .map(([id, r]) => ({ id, title: r.title, why: r.check(stroke, settings) }))
    .filter(s => s.why);
}

export function applyRule(id, stroke, settings) {
  return RULES[id].apply(stroke, settings);
}

export function describeLine(stroke, settings) {
  const notes = strokeToNotes(stroke, settings);
  if (!notes.length) return 'This line is outside the loop, so it makes no sound.';
  const steps = settings.bars * STEPS_PER_BAR;
  const pitches = notes.map(n => n.pitch);
  const range = Math.max(...pitches) - Math.min(...pitches);
  const density = notes.length / ((Math.max(...notes.map(n => n.step + n.len)) - Math.min(...notes.map(n => n.step))) || 1);
  const feel = density > 0.7 ? 'busy and quick' : density > 0.35 ? 'flowing' : 'calm and held';
  const shape = range > 14 ? 'wide, dramatic' : range > 6 ? 'gently moving' : 'narrow, steady';
  const share = Math.round(100 * (Math.max(...notes.map(n => n.step + n.len)) - Math.min(...notes.map(n => n.step))) / steps);
  return `${notes.length} notes · ${feel} · ${shape} melody · fills ${share}% of the loop`;
}
