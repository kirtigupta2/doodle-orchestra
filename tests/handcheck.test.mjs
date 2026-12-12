import assert from 'node:assert/strict';
import { checkHand, handProfile, dedupe, FlickerGate } from '../src/ar/handcheck.js';

// A believable hand: palm length 1, wrist at the origin, fingers straight up (-y), bones as on a real hand.
function world({ scale = 1, fingers = [[.40, .27, .22], [.44, .30, .25], [.41, .28, .23], [.32, .20, .20]], curl = 0 } = {}) {
  const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  const mcp = [[-.38, -.97], [0, -1], [.35, -.95], [.42, -.82]];
  fingers.forEach((bs, f) => {
    let [x, y] = mcp[f], dir = -Math.PI / 2; const base = 5 + f * 4;
    w[base] = { x, y, z: 0 };
    bs.forEach((b, j) => { dir += curl; x += Math.cos(dir) * b; y += Math.sin(dir) * b; w[base + 1 + j] = { x, y, z: 0 }; });
  });
  let x = -.3, y = -.2; w[1] = { x, y, z: 0 };
  [.42, .33, .30].forEach((b, j) => { x += -.8 * b; y += -.6 * b; w[2 + j] = { x, y, z: 0 }; });
  w[9] = { x: 0, y: -1, z: 0 };
  return w.map(p => ({ x: p.x * scale * 0.09, y: p.y * scale * 0.09, z: p.z }));   // metres-ish
}
// normalised picture landmarks of the same hand, centred at (cx, cy), palm = `size` of the picture height
function lm(w, cx = .5, cy = .6, size = .18, aspect = 16 / 9) {
  return w.map(p => ({ x: cx + (p.x / 0.09) * size / aspect, y: cy + (p.y / 0.09) * size }));
}
const good = () => ({ lm: lm(world()), world: world(), score: .95 });

assert.equal(checkHand(good()), null, 'a real hand passes');
assert.equal(checkHand({ ...good(), world: world({ curl: 0.7 }) }), null, 'a curled hand passes (bone lengths do not change)');
assert.match(checkHand({ ...good(), score: .5 }), /low confidence/, 'low confidence rejected');
assert.match(checkHand({ ...good(), lm: lm(world(), .5, .6, .18).map((p, i) => i === 8 ? { x: .5, y: -.02 } : p) }), /edge/, 'fingertip off the picture is rejected');
assert.match(checkHand({ ...good(), lm: lm(world(), .02, .6, .18) }), /edge/, 'hand cut by the left edge is rejected');
assert.match(checkHand({ ...good(), lm: lm(world(), .5, .5, .02) }), /size/, 'tiny "hand" rejected');
assert.match(checkHand({ ...good(), lm: lm(world(), .5, .55, .9) }), /size|edge/, 'huge "hand" (a face or a body) rejected');
// palm only: tracker invents collapsed, stubby fingers
const stub = world({ fingers: [[.08, .05, .04], [.09, .05, .04], [.08, .05, .04], [.07, .04, .04]] });
assert.match(checkHand({ lm: lm(stub), world: stub, score: .95 }), /not hand-shaped/, 'palm with no real fingers rejected');
// absurdly long fingers
const long = world({ fingers: [[.9, .6, .5], [1, .7, .5], [.9, .6, .5], [.7, .5, .4]] });
assert.match(checkHand({ lm: lm(long), world: long, score: .95 }), /not hand-shaped/);
// the user's own mapped hand
const mine = handProfile(world());
assert.equal(checkHand(good(), 16 / 9, mine), null, 'own hand matches its profile');
const smallFingers = world({ fingers: [[.28, .19, .15], [.31, .21, .17], [.29, .2, .165], [.224, .14, .14]] });
assert.match(checkHand({ lm: lm(smallFingers), world: smallFingers, score: .95 }, 16 / 9, mine), /not your hand/, 'plausible but different proportions rejected once mapped');
// pose noise of +-3% on the world landmarks still passes
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - .5;
for (let k = 0; k < 200; k++) { const nw = world().map(p => ({ x: p.x * (1 + .06 * rnd()), y: p.y * (1 + .06 * rnd()), z: p.z + .002 * rnd() })); assert.equal(checkHand({ lm: lm(nw), world: nw, score: .9 }, 16 / 9, mine), null, 'noisy but real hand must pass (' + k + ')'); }
// duplicates on one hand collapse to the stronger one
const a = { lm: lm(world(), .5, .6), world: world(), score: .9 }, b = { lm: lm(world(), .505, .602), world: world(), score: .8 }, c = { lm: lm(world(), .2, .6), world: world(), score: .85 };
assert.equal(dedupe([a, b, c]).length, 2); assert.equal(dedupe([a, b, c])[0].score, .9);
// flicker: a steady hand is fine, one whose fingers jump around every frame is not
const g = new FlickerGate(); let okAll = true; for (let i = 0; i < 40; i++) okAll &&= g.push(lm(world(), .5 + .002 * Math.sin(i), .6)); assert.ok(okAll, 'steady hand passes');
const g2 = new FlickerGate(); let bad = false; for (let i = 0; i < 40; i++) { const w = lm(world({ curl: (i % 2 ? .8 : -.2) }), .5, .6); if (!g2.push(w)) bad = true; } assert.ok(bad, 'wildly flickering fingers are rejected');
console.log('hand check tests passed');
