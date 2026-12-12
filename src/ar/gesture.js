// Frame gesture: both hands make an "L" (thumb + index out, other fingers curled).
// The two L-corners are opposite corners of a rectangle. Hold it steady for
// LOCK_SECONDS and the rectangle locks for good (it stops following the hands).
//
// All coordinates are canvas pixels, already mirrored. Pure functions, no DOM.
import { OneEuro } from './filter.js';

export const LOCK_SECONDS = 3;
const LOST_GRACE = 0.45;      // seconds of tracking dropout we forgive
const MIN_SIDE = 0.14;        // rectangle sides must be at least this fraction of the shorter view side

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angleBetween = (ax, ay, bx, by) => {
  const d = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
  return Math.abs(d) * 180 / Math.PI;
};

export function handSize(lm) { return dist(lm[0], lm[9]) || 1; }

/** true when the hand is making an "L" (thumb and index out, others curled). */
export function isL(lm) {
  const w = lm[0], size = handSize(lm);
  const ext = (tip, pip) => dist(w, lm[tip]) > dist(w, lm[pip]) * 1.12;
  const curled = (tip, pip) => dist(w, lm[tip]) < dist(w, lm[pip]) * 1.08;
  const indexOut = ext(8, 6);
  const thumbOut = dist(lm[4], lm[2]) > 0.45 * size;
  const curledCount = [[12, 10], [16, 14], [20, 18]].filter(([t, p]) => curled(t, p)).length;
  if (!indexOut || !thumbOut || curledCount < 2) return false;
  const ang = angleBetween(lm[8].x - lm[5].x, lm[8].y - lm[5].y, lm[4].x - lm[2].x, lm[4].y - lm[2].y);
  return ang > 50 && ang < 130;
}

/** pointing pose: index out, middle/ring/pinky curled (thumb is free). This is the pen.
 *  `wasPointing` adds hysteresis so the pen doesn't flicker on and off at the threshold. */
export function isPointing(lm, wasPointing = false) {
  const w = lm[0];
  const d = (i) => dist(w, lm[i]);
  const indexOut = d(8) > d(6) * (wasPointing ? 1.05 : 1.15);
  const curled = [[12, 10], [16, 14], [20, 18]].filter(([t, p]) => d(t) < d(p) * (wasPointing ? 1.15 : 1.05)).length;
  return indexOut && curled >= (wasPointing ? 2 : 3);
}

/** the inside corner of the L (the web between thumb and index). */
export function cornerOf(lm) {
  return { x: (lm[2].x + lm[5].x) / 2, y: (lm[2].y + lm[5].y) / 2 };
}

export class FrameLocker {
  constructor(view) {
    this.view = view; // {w,h}
    this.reset();
  }
  setView(view) { this.view = view; }

  reset() {
    this.state = 'searching';   // searching | holding | locked
    this.progress = 0;          // 0..1 while holding
    this.rect = null;           // current smoothed rect {x,y,w,h}
    this.locked = null;         // final rect once locked
    this.corners = [];
    this._f = [0, 1, 2, 3].map(() => new OneEuro({ minCutoff: 0.6, beta: 0.004 }));
    this._anchor = null; this._t0 = 0; this._sum = null; this._n = 0;
    this._lastSeen = -Infinity; this._lastT = null;
  }

  /** hands: array of landmark arrays in canvas px. t: seconds. Returns this. */
  update(t, hands) {
    if (this.state === 'locked') return this;
    const ls = hands.filter(isL);
    this.corners = ls.map(cornerOf);

    if (ls.length < 2) {
      if (t - this._lastSeen > LOST_GRACE) this._resetHold();
      else if (this.state === 'holding') this._t0 += (this._lastT !== null ? t - this._lastT : 0); // pause timer during short dropouts
      this._lastT = t;
      return this;
    }
    this._lastSeen = t; this._lastT = t;

    const [a, b] = this.corners;
    const raw = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
    const f = raw.map((v, i) => this._f[i].filter(v, t));
    const rect = { x: f[0], y: f[1], w: f[2] - f[0], h: f[3] - f[1] };
    this.rect = rect;

    const minSide = MIN_SIDE * Math.min(this.view.w, this.view.h);
    if (rect.w < minSide || rect.h < minSide) { this._resetHold(true); return this; }

    // Held steady? Compare against where the hold started.
    const tol = Math.max(18, 0.1 * Math.min(rect.w, rect.h));
    const cur = [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h];
    if (!this._anchor || cur.some((v, i) => Math.abs(v - this._anchor[i]) > tol)) {
      this._anchor = cur; this._t0 = t; this._sum = [0, 0, 0, 0]; this._n = 0;
    }
    this._sum = this._sum.map((s, i) => s + cur[i]); this._n++;
    this.state = 'holding';
    this.progress = Math.min(1, (t - this._t0) / LOCK_SECONDS);

    if (this.progress >= 1) {
      const m = this._sum.map(s => s / this._n); // average of the whole hold = rock steady
      this.locked = { x: m[0], y: m[1], w: m[2] - m[0], h: m[3] - m[1] };
      this.rect = this.locked;
      this.state = 'locked';
      this.progress = 1;
    }
    return this;
  }

  _resetHold(keepFilters) {
    this.state = 'searching'; this.progress = 0;
    this._anchor = null; this._sum = null; this._n = 0;
    if (!keepFilters) { this._f.forEach(f => f.reset()); this.rect = null; }
  }
}
