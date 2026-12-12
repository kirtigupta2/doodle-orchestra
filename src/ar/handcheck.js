// Is this really a hand the user is showing? The tracker also "sees" hands in shoulders, faces, a
// bare arm or half a palm cut by the frame edge, and happily invents fingers it cannot see. Every
// check here rejects one such case. A rejected hand is treated as if there were no hand at all:
// no dot, no hover, no click, no drawing.
//
// Bone lengths never change as a hand moves, so "finger length / palm length" measured on the 3D
// world landmarks is a pose-independent fingerprint. It is compared with plausible human ranges
// and, once the user has shown both hands, with the user's own mapped hand.

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const bones = (w, ids) => { let s = 0; for (let i = 1; i < ids.length; i++) s += d3(w[ids[i - 1]], w[ids[i]]); return s; };

/** [index, middle, ring, pinky, thumb, knuckle width] relative to palm length (wrist to middle knuckle). */
export function handProfile(w) {
  const palm = Math.max(1e-6, d3(w[0], w[9]));
  return [bones(w, [5, 6, 7, 8]), bones(w, [9, 10, 11, 12]), bones(w, [13, 14, 15, 16]), bones(w, [17, 18, 19, 20]),
          bones(w, [1, 2, 3, 4]), d3(w[5], w[17])].map(v => v / palm);
}
export const RANGES = [[0.60, 1.30], [0.65, 1.45], [0.65, 1.35], [0.45, 1.15], [0.65, 1.55], [0.55, 1.25]];
export const EDGE = 0.015;                 // landmarks closer than this to the picture edge = cut off
export const MIN_SCORE = 0.75;             // handedness confidence
export const PALM_FRAC = [0.04, 0.45];     // palm length / picture height
export const PROFILE_TOL = 0.17;           // mean relative error against the user's own mapped hand
export const FLICKER_MAX = 0.45;           // fingertip jitter per frame, in palm lengths (smoothed)

/** lm = normalised landmarks [{x,y}] of the camera picture, world = 3D world landmarks, score = confidence,
 *  aspect = picture width / height, profile = the user's mapped hand profile or null.
 *  Returns null when the hand is fine, otherwise a short reason. */
export function checkHand({ lm, world, score }, aspect = 16 / 9, profile = null) {
  if (!lm || !world || lm.length < 21 || world.length < 21) return 'incomplete';
  if (score != null && score < MIN_SCORE) return 'low confidence ' + score.toFixed(2);
  for (const p of lm) if (p.x < EDGE || p.x > 1 - EDGE || p.y < EDGE || p.y > 1 - EDGE) return 'cut off by the edge';
  const palmPx = Math.hypot((lm[0].x - lm[9].x) * aspect, lm[0].y - lm[9].y);
  if (palmPx < PALM_FRAC[0] || palmPx > PALM_FRAC[1]) return 'wrong size';
  const pr = handProfile(world);
  for (let i = 0; i < pr.length; i++) if (!(pr[i] >= RANGES[i][0] && pr[i] <= RANGES[i][1])) return 'not hand-shaped';
  if (profile) {
    let err = 0; for (let i = 0; i < pr.length; i++) { const e = Math.abs(pr[i] - profile[i]) / profile[i]; if (e > 0.40) return 'not your hand'; err += e; }
    if (err / pr.length > PROFILE_TOL) return 'not your hand';
  }
  return null;
}

/** Drop a weaker duplicate when two detections sit on the same hand (wrists closer than half a palm). */
export function dedupe(hands, aspect = 16 / 9) {
  const keep = [];
  for (const h of [...hands].sort((a, b) => b.score - a.score)) {
    const pal = Math.hypot((h.lm[0].x - h.lm[9].x) * aspect, h.lm[0].y - h.lm[9].y);
    if (!keep.some(k => Math.hypot((k.lm[0].x - h.lm[0].x) * aspect, k.lm[0].y - h.lm[0].y) < 0.5 * pal)) keep.push(h);
  }
  return keep;
}

/** Smoothed fingertip jitter of one tracked hand (tips relative to the wrist, in palm lengths per frame).
 *  A real hand moves smoothly; a made-up one flickers. */
export class FlickerGate {
  constructor() { this.prev = null; this.ema = 0; }
  reset() { this.prev = null; this.ema = 0; }
  push(lm) {
    const tips = [4, 8, 12, 16, 20], palm = Math.max(1e-6, Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y));
    const rel = tips.map(i => [(lm[i].x - lm[0].x) / palm, (lm[i].y - lm[0].y) / palm]);
    if (this.prev) { let s = 0; rel.forEach((r, k) => { s += Math.hypot(r[0] - this.prev[k][0], r[1] - this.prev[k][1]); }); this.ema = this.ema * 0.7 + 0.3 * (s / tips.length); }
    this.prev = rel; return this.ema <= FLICKER_MAX;
  }
}
