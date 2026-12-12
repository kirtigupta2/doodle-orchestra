import assert from 'node:assert/strict';
import { PinchDetector } from '../src/ar/pinch.js';
// feed a ratio series at 20 fps, return times of recognised taps
function run(series, fps = 20) { const d = new PinchDetector(), taps = []; series.forEach((r, i) => { if (d.push(i / fps, r)) taps.push(+(i / fps).toFixed(2)); }); return taps; }
const rep = (v, n) => Array(n).fill(v);
// 1) open hand (ratio ~0.9), two clear pinches 0.4 s apart
assert.equal(run([...rep(.95, 10), .6, .3, .2, .3, .7, ...rep(.95, 4), .6, .3, .2, .3, .7, ...rep(.95, 6)]).length, 2);
// 2) loosely curled hand: thumb rests near the index (ratio ~0.35) and NEVER opens past 0.55.
//    Quick dips to ~0.15 must still count as taps (this is what the old fixed threshold missed).
const rest = rep(.35, 14), dip = [.27, .15, .14, .24, .33];
let taps = run([...rest, ...dip, ...rep(.36, 4), ...dip, ...rep(.35, 12)]);
assert.equal(taps.length, 2, 'two dips -> two taps, got ' + taps);
assert.ok(taps[1] - taps[0] < 0.6, 'the two taps fall inside the 0.6 s window');
// 3) resting wobble (0.29-0.44) alone is never a tap
const wob = []; for (let i = 0; i < 200; i++) wob.push(0.36 + 0.07 * Math.sin(i * 0.9) + 0.02 * Math.sin(i * 3.1));
assert.equal(run(wob).length, 0, 'resting wobble gives no taps');
// 4) a single-frame glitch is not a tap
assert.equal(run([...rest, .1, ...rep(.35, 10)]).length, 0);
// 5) a short hold (0.3 s) is one tap; a long hold (1 s) is not a tap at all
assert.equal(run([...rest, ...rep(.15, 6), ...rep(.35, 10)]).length, 1);
assert.equal(run([...rest, ...rep(.15, 20), ...rep(.35, 10)]).length, 0);
// 6) a slow sag of the resting level is not a tap
const sag = []; for (let i = 0; i < 100; i++) sag.push(0.5 - i * 0.002); assert.equal(run(sag).length, 0);
// 7) open hand taps once, then the hand relaxes to the loose resting pose: taps still work afterwards
taps = run([...rep(.95, 12), .6, .3, .2, .3, .6, ...rep(.35, 20), ...dip, ...rep(.35, 4), ...dip, ...rep(.36, 10)]);
assert.equal(taps.length, 3, 'open tap, then two dips after settling lower -> 3 taps, got ' + taps);
// 8) relaxing from open to the loose pose (goes down and stays) is not a tap
assert.equal(run([...rep(.95, 20), .6, .45, .38, ...rep(.35, 30)]).length, 0, 'relaxing is not a tap');
console.log('pinch detector tests passed');
