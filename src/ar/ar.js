import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import './ar.css';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { FrameLocker, LOCK_SECONDS, isL, isDrawPose, isStylusHand, fingerBend } from './gesture.js';
import { AppBridge } from './bridge.js';
import { PinchDetector } from './pinch.js';
import { handProfile, checkHand, dedupe, FlickerGate } from './handcheck.js';

const $ = s => document.querySelector(s);
const video = $('#cam'), cv = $('#fx'), ctx = cv.getContext('2d');
const appFrame = $('#app'), gate = $('#gate'), goBtn = $('#go');
const bridge = new AppBridge(appFrame);
const stage = $('#stage'), statusEl = $('#status'), resetBtn = $('#reset'), dbg = $('#debug');
const PINK = '#ff3ea5';
// Finger colours (used for nothing else in the UI): the index finger is cyan, the other fingers yellow.
const INDEX_COLOR = '#00e5ff', REST_COLOR = '#ffd400';
const MAP_SECONDS = 1.0;           // show both hands this long so the fingers can be mapped
let mapped = false, mapSince = null, mapLast = -10, mapProg = 0, mapFlash = -10;

let W = 640, H = 480;
const locker = new FrameLocker({ w: W, h: H });
let wasPointing = false;
let handsPx = [], handsWorld = [];

// The camera fills the whole window (object-fit: cover), so there are no black bars.
// vmap says where the camera picture lands on screen, to place hand points correctly.
let vmap = { cw: 640, ch: 480, ox: 0, oy: 0 };
function fit() {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  W = innerWidth; H = innerHeight;
  const s = Math.max(W / vw, H / vh);
  vmap = { cw: vw * s, ch: vh * s, ox: (W - vw * s) / 2, oy: (H - vh * s) / 2 };
  const dpr = devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  locker.setView({ w: W, h: H });
}
addEventListener('resize', () => { fit(); if (locker.state !== 'locked') bridge.preview({ w: W, h: H }); });

function setStatus(s) { if (statusEl.textContent !== s) statusEl.textContent = s; }

async function start() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: 'user' }, audio: false });
    video.srcObject = stream;
    await video.play();
  } catch (e) {
    setStatus('Camera blocked. Allow camera access and reload.');
    return;
  }
  fit();
  bridge.preview({ w: W, h: H });   // panels are visible straight away
  setStatus('Loading hand tracking…');
  const fileset = { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary };
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.5,
  });
  let landmarker;
  try { landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
  catch { landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
  window.__landmarker = landmarker;
  loop(landmarker);
}


// ---- Is it really a hand? (see handcheck.js) ----
// Hands that fail a check are dropped as if they were not there, and a hand must pass for ~0.25 s
// before it counts, so a one-frame phantom never shows a dot or clicks anything.
const ESTABLISH = 0.25;
let validSince = null, validLast = -10, rejectInfo = '', myProfile = null, profSamples = [];
const flick = new FlickerGate();
function filterHands(res, t) {
  const lms = res.landmarks || [], wls = res.worldLandmarks || [], hs = res.handednesses || [];
  const aspect = (video.videoWidth || 16) / (video.videoHeight || 9);
  let cand = lms.map((lm, i) => ({ lm, world: wls[i], score: hs[i] && hs[i][0] ? hs[i][0].score : 1 }));
  const why = [];
  cand = cand.filter(h => { const r = checkHand(h, aspect, myProfile); if (r) why.push(r); return !r; });
  cand = dedupe(cand, aspect);
  if (cand.length) { if (!flick.push(cand[0].lm)) { why.push('unstable'); cand = []; } } else flick.reset();
  if (cand.length) { if (validSince === null || t - validLast > 0.12) validSince = t; validLast = t; }
  else if (t - validLast > 0.12) validSince = null;
  const ready = validSince !== null && t - validSince >= ESTABLISH;
  rejectInfo = lms.length === 0 ? '' : ready ? (why.length ? 'ignored: ' + why.join(', ') : '') : (cand.length ? 'checking…' : 'ignored: ' + why.join(', '));
  if (!ready) cand = [];
  handsWorld = cand.map(h => h.world);
  handsPx = cand.map(h => h.lm.map(p => ({ x: vmap.ox + (1 - p.x) * vmap.cw, y: vmap.oy + p.y * vmap.ch })));
}

// ---- Gesture coach: step-by-step tips that follow what you have done so far, plus a help sheet (H / ?) ----
const ICONS = {
  camera: '<rect x="4" y="14" width="40" height="26" rx="6"/><circle cx="24" cy="27" r="7"/><path d="M17 14l3-6h8l3 6"/>',
  move: '<circle cx="24" cy="24" r="4.2" fill="#1E1E1C"/><path d="M24 16V5M19 10l5-5 5 5M24 32v11M19 38l5 5 5-5M16 24H5M10 19l-5 5 5 5M32 24h11M38 19l5 5-5 5"/>',
  frame: '<path d="M6 8v18h12"/><path d="M42 40V22H30"/><path d="M14 14h20v20H14z" stroke-dasharray="3 4"/>',
  point: '<path d="M22 6a3 3 0 0 1 6 0v18"/><path d="M28 22h4a3 3 0 0 1 3 3v3a3 3 0 0 1 6 0v6a10 10 0 0 1-10 10h-6a10 10 0 0 1-9-6l-4-9a3 3 0 0 1 5-3l3 4"/>',
  pinch: '<path d="M4 11h11M10 6l5 5-5 5"/><path d="M44 11H33M38 6l-5 5 5 5"/><path d="M24 4v3M24 15v3" /><path d="M24 22v4" stroke-dasharray="1 4"/><rect x="3" y="29" width="42" height="14" rx="6"/><circle cx="12" cy="36" r="2.2" fill="#1E1E1C" stroke="none"/><circle cx="36" cy="36" r="2.2" fill="#1E1E1C" stroke="none"/><rect x="18.5" y="32" width="11" height="8" rx="3" fill="#1E1E1C"/>',
  done: '<circle cx="24" cy="24" r="16"/><path d="M16 25l6 6 11-13"/>',
};
const icon = k => `<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">${ICONS[k]}</svg>`;
const TIPS = [
  { icon: 'camera', title: 'Step 1 · Show both hands', body: 'Hold both hands up so the camera can see them. Cyan is your index finger, yellow is the other fingers.' },
  { icon: 'frame', title: 'Step 2 · Make a frame', body: 'Make an L with each hand, like a camera frame, and hold still for 3 seconds. The sheet locks inside it.' },
  { icon: 'point', title: 'Step 3 · Draw', body: 'Point with only your index finger, other fingers curled, and move over the sheet. Open your hand to lift the pen.' },
  { icon: 'pinch', title: 'Step 4 · Pick tools', body: 'Hold your hand over a toolbar icon, then tap thumb and index finger together twice, quickly.' },
  { icon: 'done', title: "You're set", body: 'Press ? or H any time to see the gestures again.' },
];
const HELP = [
  ['frame', 'Lock the sheet', 'An L with each hand, like a camera frame. Hold still for 3 seconds.'],
  ['point', 'Draw', 'Index finger out, other fingers curled, over the sheet. Open your hand or leave the sheet to lift the pen.'],
  ['move', 'Move the dot', 'Any hand shape moves the cyan dot. Hold it over a toolbar icon to aim at it.'],
  ['pinch', 'Select', 'Tap thumb and index finger together twice within 0.6 seconds to click the icon under the dot.'],
];
const coachEl = $('#coach'), coachTitle = $('#coachTitle'), coachBody = $('#coachBody'), coachIcon = $('#coachIcon');
let coachOff = false, coachStep = -1, doneAt = null;
$('#coachX').addEventListener('click', () => { coachOff = true; coachEl.hidden = true; });
$('#helpList').innerHTML = HELP.map(([k, t, b]) => `<li>${icon(k)}<div><b>${t}</b><span>${b}</span></div></li>`).join('');
const helpEl = $('#help');
const toggleHelp = on => { helpEl.hidden = on === undefined ? !helpEl.hidden : !on; };
$('#helpBtn').addEventListener('click', () => toggleHelp());
$('#helpClose').addEventListener('click', () => toggleHelp(false));
helpEl.addEventListener('click', e => { if (e.target === helpEl) toggleHelp(false); });
addEventListener('keydown', e => { if (e.key === 'h' || e.key === 'H' || e.key === '?') toggleHelp(); if (e.key === 'Escape') toggleHelp(false); });
function updateCoach(t) {
  if (coachOff) return;
  const st = !mapped ? 0 : locker.state !== 'locked' ? 1 : !bridge.strokes ? 2 : !bridge.clicks ? 3 : 4;
  if (st === 4) { if (doneAt === null) doneAt = t; if (t - doneAt > 6) { coachEl.hidden = true; coachOff = true; return; } }
  if (st !== coachStep) { coachStep = st; const tp = TIPS[st]; coachTitle.textContent = tp.title; coachBody.textContent = tp.body; coachIcon.innerHTML = ICONS[tp.icon]; }
  coachEl.hidden = false;
}

let styInfo = 'no hand';
let pinchRatio = 1; const pinch = new PinchDetector();
let lastVideoTime = -1, frames = 0, fpsT = performance.now(), fps = 0;
function loop(lm) {
  const now = performance.now();
  if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const res = lm.detectForVideo(video, now);
    // mirror x so it matches the mirrored video; scale to canvas px
    const tt = now / 1000;
    filterHands(res, tt);
    step(tt);
    frames++;
  }
  if (now - fpsT > 1000) { fps = frames; frames = 0; fpsT = now; }
  draw(now / 1000); updateCoach(now / 1000);
  dbg.textContent = `fps ${fps} · hands ${handsPx.length} · L ${handsPx.filter(isL).length} · ${locker.state} · stylus ${styInfo} · pinch ${pinchRatio.toFixed(2)} (rest ${pinch.env.toFixed(2)}, tap < ${pinch.dipTh.toFixed(2)})${pinch.inDip ? ' DIP' : ''} · ${bridge.pend ? 'tap 1/2' : ''} ${rejectInfo}`;
  requestAnimationFrame(() => loop(lm));
}

// The index fingertip is the mouse (see bridge.js). Before the frame is locked, a hand making
// an "L" belongs to the frame gesture, so it never clicks anything.
// The fingertip is a stylus whenever a hand is visible (hover, click by holding still). It only
// DRAWS in a deliberate pose (see isDrawPose), held for ~0.25 s; it stops after ~0.14 s without it.
// A hand that vanishes for under 0.15 s keeps its state instead of breaking a line.
let ptState = false, ptDiffSince = null, lastSeen = -1;
function debounce(raw, t) {
  if (raw === ptState) { ptDiffSince = null; return ptState; }
  if (ptDiffSince === null) ptDiffSince = t;
  if (t - ptDiffSince >= (raw ? 0.2 : 0.2)) { ptState = raw; ptDiffSince = null; }
  return ptState;
}

function pointer(t, preLock) {
  // before the frame is locked, two L-shaped hands = the frame gesture, so nothing is clicked
  if (preLock && handsPx.filter(isL).length >= 2) { ptState = false; ptDiffSince = null; bridge.update(t, null, false); return; }
  // Only hands with an extended index are styluses: a resting fist (e.g. under the chin) is ignored.
  let best = -1;
  handsPx.forEach((h, i) => { if (best < 0 && isStylusHand(handsWorld[i])) best = i; });
  handsPx.forEach((h, i) => { if (isDrawPose(handsWorld[i], ptState)) best = i; });
  styInfo = best >= 0 ? 'on' : handsPx.length ? 'ignored (index bend ' + Math.round(fingerBend(handsWorld[0], 5)) + ')' : 'no hand';
  if (best < 0) {                                   // no hand in view
    if (t - lastSeen < 0.15) return;                // short dropout: keep going
    ptState = false; ptDiffSince = null; wasPointing = false; pinch.reset();
    bridge.update(t, null, false); return;
  }
  lastSeen = t;
  ptState = debounce(isDrawPose(handsWorld[best], ptState), t);
  wasPointing = ptState;
  // Click = double pinch (thumb tip touches index tip, twice within 0.6 s). The distance between the
  // two tips is divided by the palm length so it works at any distance from the camera. A fist is
  // not a pinch: the index finger must not be fully bent (guaranteed by isStylusHand above).
  const h = handsPx[best];
  pinchRatio = Math.hypot(h[4].x - h[8].x, h[4].y - h[8].y) / Math.max(1e-6, Math.hypot(h[0].x - h[9].x, h[0].y - h[9].y));
  const tap = pinch.push(t, pinchRatio);
  bridge.update(t, h[8], ptState);       // cursor = the index fingertip (frozen briefly around a pinch)
  if (tap) bridge.tap(t, pinch.tapSince);
}

// Step 1: "Show both hands". Both hands are drawn with every finger coloured (index vs the rest) so
// you can see they are read correctly. After about a second the fingers are mapped, the skeletons
// disappear, and from then on only the index fingertip is drawn.
function updateMapping(t) {
  if (handsPx.length >= 2) {
    if (mapSince === null) { mapSince = t; profSamples = []; }
    mapLast = t; mapProg = Math.min(1, (t - mapSince) / MAP_SECONDS);
    for (const w of handsWorld) profSamples.push(handProfile(w));
  }
  else if (mapSince !== null && t - mapLast > 0.5) { mapSince = null; mapProg = 0; }
  if (mapProg >= 1) {
    mapped = true; mapFlash = t;
    if (profSamples.length >= 6) {          // the user's own hand: median of what was seen while mapping
      myProfile = profSamples[0].map((_, k) => { const v = profSamples.map(p => p[k]).sort((a, b) => a - b); return v[v.length >> 1]; });
    }
  }
}

function step(t) {
  if (!mapped) { updateMapping(t); return; }
  if (locker.state !== 'locked') {
    locker.update(t, handsPx);
    if (locker.state === 'locked') { statusEl.textContent = ''; resetBtn.hidden = false; flashT = t; bridge.layout(locker.locked, { w: W, h: H }); }
    else pointer(t, true);       // panels and tool dock already work before the frame is drawn
    return;
  }
  pointer(t, false);
}

let flashT = -10;
function draw(t) {
  ctx.clearRect(0, 0, W, H);
  if (!mapped) { drawMapping(); return; }

  if (locker.state === 'locked') return drawLocked(t);

  if (locker.state === 'holding' && locker.rect) {
    const r = locker.rect;
    ctx.save();
    ctx.strokeStyle = PINK; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,62,165,.08)'; ctx.fillRect(r.x, r.y, r.w, r.h);
    // progress ring + seconds left
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, rad = Math.min(46, Math.min(r.w, r.h) / 3);
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 7); ctx.stroke();
    ctx.strokeStyle = PINK; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * locker.progress); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '500 28px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.max(1, Math.ceil(LOCK_SECONDS * (1 - locker.progress)))), cx, cy);
    ctx.restore();
    setStatus('Hold still…');
  } else {
    setStatus(t - mapFlash < 1.2 ? 'Fingers mapped ✓' : 'Make an L with each hand, like a camera frame');
  }
  drawPointer();
}

const FINGERS = { thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
function drawMapping() {
  for (const h of handsPx) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // palm outline, neutral
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.beginPath();
    for (const i of [0, 5, 9, 13, 17, 0]) ctx.lineTo(h[i].x, h[i].y); ctx.stroke();
    for (const [name, ids] of Object.entries(FINGERS)) {
      const col = name === 'index' ? INDEX_COLOR : REST_COLOR;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(h[0].x, h[0].y);
      for (const i of ids) ctx.lineTo(h[i].x, h[i].y); ctx.stroke();
      for (const i of ids) { ctx.beginPath(); ctx.arc(h[i].x, h[i].y, i === ids[3] ? 6 : 4, 0, 7); ctx.fill(); }
    }
    ctx.restore();
  }
  // legend + progress
  ctx.save(); ctx.font = '500 14px Inter, sans-serif'; ctx.textBaseline = 'middle';
  const lx = W / 2 - 150, ly = 76;
  ctx.fillStyle = INDEX_COLOR; ctx.beginPath(); ctx.arc(lx, ly, 6, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText('index finger', lx + 14, ly);
  ctx.fillStyle = REST_COLOR; ctx.beginPath(); ctx.arc(lx + 130, ly, 6, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText('other fingers', lx + 144, ly);
  if (mapProg > 0) { ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(W / 2 - 90, ly + 18, 180, 4); ctx.fillStyle = INDEX_COLOR; ctx.fillRect(W / 2 - 90, ly + 18, 180 * mapProg, 4); }
  ctx.restore();
  setStatus(handsPx.length >= 2 ? 'Keep both hands in view…' : 'Show both hands so I can map your fingers');
}

function drawLocked(t) {
  const r = locker.locked;
  ctx.save();
  const f = Math.max(0, 1 - (t - flashT) / 0.6); // border flashes briefly when it locks
  ctx.strokeStyle = PINK; ctx.lineWidth = 3 + 6 * f; ctx.shadowColor = PINK; ctx.shadowBlur = 16 * f;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  drawPointer();
}

function drawPointer() {
  const hb = bridge.hover;                       // the button you are aiming at
  if (hb) { ctx.strokeStyle = PINK; ctx.lineWidth = 3; ctx.strokeRect(hb.x - 2, hb.y - 2, hb.w + 4, hb.h + 4); }
  const c = bridge.cursor;
  if (hb && c && bridge.hoverLabel) {            // tooltip: how to select what you are aiming at
    const txt = (bridge.pend ? 'One more pinch to select ' : 'Pinch twice to select ') + bridge.hoverLabel;
    ctx.save(); ctx.font = '500 13px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(txt).width + 22, h = 28, x = Math.max(8, Math.min(W - w - 8, hb.x + hb.w / 2 - w / 2)), y = Math.max(8, Math.min(hb.y, c.y) - 46);
    ctx.fillStyle = 'rgba(30,30,28,.94)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(txt, x + 11, y + h / 2 + 0.5); ctx.restore();
  }
  if (c) {
    if (bridge.progress > 0) {                   // half ring = first pinch done, one more to click
      ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.strokeStyle = PINK;
      ctx.beginPath(); ctx.arc(c.x, c.y, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * bridge.progress); ctx.stroke();
    }
    const fl = performance.now() / 1000 - bridge.flashT;
    if (fl >= 0 && fl < 0.35) {                   // click confirmed: a ring that grows and fades
      ctx.save(); ctx.globalAlpha = 1 - fl / 0.35; ctx.lineWidth = 4; ctx.strokeStyle = PINK;
      ctx.beginPath(); ctx.arc(c.x, c.y, 16 + fl * 60, 0, 7); ctx.stroke(); ctx.restore();
    }
    // the only thing drawn on the hand: the index fingertip
    ctx.fillStyle = INDEX_COLOR; ctx.strokeStyle = '#fff'; ctx.lineWidth = bridge.penDown ? 3 : 1.5;
    ctx.beginPath(); ctx.arc(c.x, c.y, bridge.penDown ? 9 : 6, 0, 7); ctx.fill(); ctx.stroke();
  }
}

function resetCanvas() { locker.reset(); bridge.preview({ w: W, h: H }); wasPointing = false; resetBtn.hidden = true; setStatus('Make an L with each hand, like a camera frame'); }
resetBtn.addEventListener('click', resetCanvas);
let opacity = 0.12;
addEventListener('keydown', e => {
  if (e.key === 'r' || e.key === 'R') resetCanvas();
  if (e.key === '[' || e.key === ']') { opacity = Math.min(0.8, Math.max(0.05, opacity + (e.key === ']' ? 0.05 : -0.05))); bridge.setSheetAlpha(opacity); }
});

// Sound: browsers only start audio after a real click or key press. Coming from the web app's
// "Allow camera" click counts; if not, a small hint asks for one click or key press.
const soundHint = $('#soundHint');
function soundOn() { return !!appFrame.contentWindow?.__audio?.started; }
function tryUnlock() { try { appFrame.contentWindow?.__audio?.unlock().then(() => { if (soundOn()) soundHint.hidden = true; }).catch(() => {}); } catch {} }
function armSound() {
  const onGesture = e => { if (e.isTrusted) tryUnlock(); };
  for (const t of ['pointerdown', 'keydown']) { addEventListener(t, onGesture, true); try { appFrame.contentDocument.addEventListener(t, onGesture, true); } catch {} }
  setTimeout(() => { tryUnlock(); setTimeout(() => { if (!soundOn()) soundHint.hidden = false; }, 900); }, 1800);
}
function begin() { gate.style.display = 'none'; start(); armSound(); }
goBtn.addEventListener('click', begin);
window.__ar = { locker, bridge, feed(px, world, t) { handsPx = px; handsWorld = world; step(t); }, get mapped() { return mapped; }, filterHands, stepHands(res, t) { filterHands(res, t); step(t); }, get profile() { return myProfile; }, get info() { return rejectInfo; } };
