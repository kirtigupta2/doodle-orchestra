import { FrameLocker, isL, isPointing } from '../src/ar/gesture.js';
import assert from 'node:assert';
// build an L-hand with web corner at (cx,cy): index goes up, thumb goes sideways
function hand(cx, cy, side = 1, jitter = 0) {
  const j = () => (Math.random() - .5) * 2 * jitter;
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy + 80 }));
  lm[0] = { x: cx, y: cy + 90 };                      // wrist
  lm[9] = { x: cx, y: cy + 10 };                      // middle MCP (size ≈ 80)
  lm[2] = { x: cx - side * 2, y: cy };  lm[5] = { x: cx + side * 2, y: cy };
  lm[6] = { x: cx, y: cy - 30 };  lm[8] = { x: cx, y: cy - 90 };       // index out
  lm[4] = { x: cx + side * 70, y: cy + 5 };                              // thumb out sideways
  for (const [t, p] of [[12,10],[16,14],[20,18]]) { lm[p] = { x: cx, y: cy + 40 }; lm[t] = { x: cx, y: cy + 60 }; } // curled
  return lm.map(p => ({ x: p.x + j(), y: p.y + j() }));
}
const fist = () => { const h = hand(0, 0); h[8] = { x: 0, y: 60 }; h[6] = { x: 0, y: -30 }; return h; };
assert(isL(hand(100, 100)), 'L is an L');
assert(!isL(fist()), 'index curled is not an L');

let lk = new FrameLocker({ w: 1280, h: 720 });
// 1) steady hold with realistic jitter locks at ~3s
let t = 0, lockedAt = null;
for (; t < 5; t += 1 / 30) {
  lk.update(t, [hand(300, 200, 1, 2), hand(800, 500, -1, 2)]);
  if (lk.state === 'locked' && lockedAt === null) lockedAt = t;
}
console.log('locked at', lockedAt?.toFixed(2), JSON.stringify(lk.locked));
assert(lockedAt > 2.9 && lockedAt < 3.3, 'locks after ~3 s');
const r0 = { ...lk.locked };
// 2) once locked, wild hand movement changes nothing
for (let i = 0; i < 90; i++, t += 1 / 30) lk.update(t, [hand(100 + i * 5, 100, 1), hand(900, 600 - i, -1)]);
assert.deepStrictEqual(lk.locked, r0); assert.equal(lk.state, 'locked');
// 3) moving hands restarts the timer; no lock
lk = new FrameLocker({ w: 1280, h: 720 });
for (t = 0; t < 6; t += 1 / 30) lk.update(t, [hand(300 + t * 60, 200, 1), hand(800 + t * 60, 500, -1)]);
assert.notEqual(lk.state, 'locked'); console.log('moving: state', lk.state);
// 4) dropping a hand resets progress
lk = new FrameLocker({ w: 1280, h: 720 });
for (t = 0; t < 2; t += 1 / 30) lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
assert(lk.progress > .5);
for (; t < 3; t += 1 / 30) lk.update(t, [hand(300, 200, 1)]);
assert.equal(lk.progress, 0); assert.equal(lk.state, 'searching');
// 5) a 0.2s dropout does not reset
lk = new FrameLocker({ w: 1280, h: 720 });
for (t = 0; t < 2; t += 1 / 30) lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
const p = lk.progress;
for (let i = 0; i < 6; i++, t += 1 / 30) lk.update(t, []);
lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
assert(lk.progress >= p - 0.02, 'short dropout kept progress ' + lk.progress + ' vs ' + p);
// 5b) a 0.8s dropout is forgiven, a 1.3s one resets (limit is 1 second)
lk = new FrameLocker({ w: 1280, h: 720 });
for (t = 0; t < 2; t += 1 / 30) lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
const p2 = lk.progress;
for (let i = 0; i < 24; i++, t += 1 / 30) lk.update(t, []);
lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
assert(lk.progress >= p2 - 0.02, '0.8s dropout kept progress');
lk = new FrameLocker({ w: 1280, h: 720 });
for (t = 0; t < 2; t += 1 / 30) lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
for (let i = 0; i < 40; i++, t += 1 / 30) lk.update(t, []);
lk.update(t, [hand(300, 200, 1), hand(800, 500, -1)]);
assert(lk.progress < 0.1, '1.3s dropout reset the countdown');
// 6) rectangle too small never locks
lk = new FrameLocker({ w: 1280, h: 720 });
for (t = 0; t < 5; t += 1 / 30) lk.update(t, [hand(300, 200, 1), hand(330, 230, -1)]);
assert.notEqual(lk.state, 'locked');
// pointing = pen: index out, others curled; open hand and fist lift the pen
const point = () => hand(0, 0);                       // index out, others curled
const open = () => { const h = hand(0, 0); for (const [t, p] of [[12,10],[16,14],[20,18]]) { h[p] = { x: 0, y: -20 }; h[t] = { x: 0, y: -80 }; } return h; };
const fistH = () => { const h = fist(); for (const t of [12,16,20]) h[t] = { x: 0, y: 55 }; return h; };
assert(isPointing(point()), 'index-only is pen down');
assert(!isPointing(open()), 'open hand lifts pen');
assert(!isPointing(fistH()), 'fist lifts pen');
console.log('all gesture tests passed');

// ---- 3D pointing (world landmarks): index must be clearly straighter than the other fingers ----
import { isPointing3D, isDrawPose, fingerBend, isStylusHand } from '../src/ar/gesture.js';
// a finger as 4 joints (MCP,PIP,DIP,TIP), unit bones; bend = angle at PIP and DIP in degrees (180 = straight)
function finger(x, bend) {
  const pts = [{ x, y: 0, z: 0 }]; let dir = Math.PI / 2;           // pointing "up"
  const turn = Math.PI - (bend * Math.PI / 180);
  for (let i = 1; i <= 3; i++) { const p = pts[i - 1]; pts.push({ x: p.x + Math.cos(dir), y: p.y + Math.sin(dir), z: 0 }); if (i >= 1) dir -= turn; }
  return pts;
}
function worldHand(idx, others) {
  const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  [[5, idx, 0], [9, others, 1], [13, others, 2], [17, others, 3]].forEach(([b, bend, k]) => finger(k * 0.3, bend).forEach((p, j) => { w[b + j] = p; }));
  return w;
}
assert(Math.abs(fingerBend(worldHand(170, 90), 5) - 170) < 2, 'bend angle is measured');
assert(isPointing3D(worldHand(170, 95)), 'straight index, curled others = pointing');
assert(isPointing3D(worldHand(145, 100)), 'loosely pointing (index 145, others 100) still counts');
assert(!isPointing3D(worldHand(172, 170)), 'open hand is not pointing');
assert(!isPointing3D(worldHand(100, 95)), 'fist is not pointing');
assert(!isPointing3D(worldHand(130, 110)), 'barely extended index does not start a stroke');
assert(isPointing3D(worldHand(130, 110), true), '...but keeps one going (hysteresis)');
console.log('3D pointing tests passed');

// ---- draw pose is deliberate: relaxed / loose hands only hover ----
assert(isDrawPose(worldHand(170, 95)), 'clear point draws');
assert(!isDrawPose(worldHand(145, 110)), 'loose point does NOT start drawing');
assert(!isDrawPose(worldHand(172, 170)), 'open hand never draws');
assert(!isDrawPose(worldHand(130, 120)), 'relaxed hand never draws');
assert(isDrawPose(worldHand(145, 110), true), 'but a started stroke survives a slightly looser pose');
assert(!isStylusHand(worldHand(90, 85)), 'resting fist is not a stylus');
assert(!isStylusHand(worldHand(95, 90)), 'curled hand is not a stylus');
assert(isStylusHand(worldHand(172, 170)), 'open hand is a stylus');
assert(isStylusHand(worldHand(140, 110)), 'loose point is a stylus');
console.log('draw pose tests passed');
