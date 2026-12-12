import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import './ar.css';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { FrameLocker, LOCK_SECONDS, isL, isDrawPose, isStylusHand, fingerBend } from './gesture.js';
import { AppBridge } from './bridge.js';

const $ = s => document.querySelector(s);
const video = $('#cam'), cv = $('#fx'), ctx = cv.getContext('2d');
const appFrame = $('#app'), gate = $('#gate'), goBtn = $('#go');
const bridge = new AppBridge(appFrame);
const stage = $('#stage'), statusEl = $('#status'), resetBtn = $('#reset'), dbg = $('#debug');
const PINK = '#ff3ea5', GREEN = '#b6ff3b';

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

let styInfo = 'no hand';
let lastVideoTime = -1, frames = 0, fpsT = performance.now(), fps = 0;
function loop(lm) {
  const now = performance.now();
  if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const res = lm.detectForVideo(video, now);
    // mirror x so it matches the mirrored video; scale to canvas px
    handsWorld = res.worldLandmarks || [];
    handsPx = (res.landmarks || []).map(h => h.map(p => ({ x: vmap.ox + (1 - p.x) * vmap.cw, y: vmap.oy + p.y * vmap.ch })));
    step(now / 1000);
    frames++;
  }
  if (now - fpsT > 1000) { fps = frames; frames = 0; fpsT = now; }
  draw(now / 1000);
  dbg.textContent = `fps ${fps} · hands ${handsPx.length} · L ${handsPx.filter(isL).length} · ${locker.state} · stylus ${styInfo} · hold ${Math.round((bridge.progress || 0) * 100)}% · speed ${Math.round(bridge._spd || 0)}`;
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
    ptState = false; ptDiffSince = null; wasPointing = false;
    bridge.update(t, null, false); return;
  }
  lastSeen = t;
  ptState = debounce(isDrawPose(handsWorld[best], ptState), t);
  wasPointing = ptState;
  bridge.update(t, handsPx[best][8], ptState);       // cursor = exactly the fingertip
}

function step(t) {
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
  // small markers on every tracked hand
  for (const h of handsPx) {
    const l = isL(h);
    ctx.fillStyle = l ? GREEN : 'rgba(255,255,255,.45)';
    for (const i of [4, 8]) { ctx.beginPath(); ctx.arc(h[i].x, h[i].y, 4, 0, 7); ctx.fill(); }
  }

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
    setStatus(handsPx.length ? 'Make an L with each hand, like a camera frame' : 'Show both hands');
  }
  drawPointer();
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
  if (c) {
    if (bridge.progress > 0) {                   // dwell ring
      ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.strokeStyle = PINK;
      ctx.beginPath(); ctx.arc(c.x, c.y, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * bridge.progress); ctx.stroke();
    }
    ctx.fillStyle = bridge.penDown ? PINK : '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(c.x, c.y, bridge.penDown ? 8 : 6, 0, 7); ctx.fill(); ctx.stroke();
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
// "Start AR" link usually counts; if not, a small hint asks for one click or key press.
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
if (new URLSearchParams(location.search).has('go')) begin();   // arrived from the web app: no extra screen
window.__ar = { locker, bridge };
