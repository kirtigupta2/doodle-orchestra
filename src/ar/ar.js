import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import './ar.css';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { FrameLocker, LOCK_SECONDS, isL, cornerOf, handSize } from './gesture.js';
import { OneEuro } from './filter.js';

const $ = s => document.querySelector(s);
const video = $('#cam'), cv = $('#fx'), ctx = cv.getContext('2d');
const stage = $('#stage'), statusEl = $('#status'), resetBtn = $('#reset'), dbg = $('#debug');
const PINK = '#ff3ea5', GREEN = '#b6ff3b';

let W = 640, H = 480;
const locker = new FrameLocker({ w: W, h: H });
let strokes = [];            // points stored relative to the locked rect (0..1) so they stay put
let pen = null;              // {pts, fx, fy}
let pinching = false, cursor = null;
let handsPx = [];

function fit() {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const s = Math.min(innerWidth / vw, innerHeight / vh);
  W = Math.round(vw * s); H = Math.round(vh * s);
  stage.style.width = W + 'px'; stage.style.height = H + 'px';
  const dpr = devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  locker.setView({ w: W, h: H });
}
addEventListener('resize', fit);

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
  setStatus('Loading hand tracking…');
  const fileset = { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary };
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  let landmarker;
  try { landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
  catch { landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
  window.__landmarker = landmarker;
  loop(landmarker);
}

let lastVideoTime = -1, frames = 0, fpsT = performance.now(), fps = 0;
function loop(lm) {
  const now = performance.now();
  if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const res = lm.detectForVideo(video, now);
    // mirror x so it matches the mirrored video; scale to canvas px
    handsPx = (res.landmarks || []).map(h => h.map(p => ({ x: (1 - p.x) * W, y: p.y * H })));
    step(now / 1000);
    frames++;
  }
  if (now - fpsT > 1000) { fps = frames; frames = 0; fpsT = now; }
  draw(now / 1000);
  dbg.textContent = `fps ${fps} · hands ${handsPx.length} · L ${handsPx.filter(isL).length} · ${locker.state}`;
  requestAnimationFrame(() => loop(lm));
}

function step(t) {
  if (locker.state !== 'locked') {
    locker.update(t, handsPx);
    if (locker.state === 'locked') { statusEl.textContent = ''; resetBtn.hidden = false; flashT = t; }
    return;
  }
  // locked: index fingertip is the pen, thumb+index pinch = pen down
  const r = locker.locked;
  cursor = null;
  let hand = null;
  for (const h of handsPx) {
    const tip = h[8];
    if (tip.x >= r.x && tip.x <= r.x + r.w && tip.y >= r.y && tip.y <= r.y + r.h) { hand = h; break; }
  }
  if (!hand) { endStroke(); return; }
  if (!pen) pen = { fx: new OneEuro({ minCutoff: 1.2, beta: 0.02 }), fy: new OneEuro({ minCutoff: 1.2, beta: 0.02 }) };
  const size = handSize(hand);
  const pd = Math.hypot(hand[4].x - hand[8].x, hand[4].y - hand[8].y) / size;
  pinching = pinching ? pd < 0.5 : pd < 0.32;
  const x = pen.fx.filter(hand[8].x, t), y = pen.fy.filter(hand[8].y, t);
  cursor = { x, y };
  if (pinching) {
    const p = { x: (x - r.x) / r.w, y: (y - r.y) / r.h };
    if (!pen.cur) { pen.cur = []; strokes.push(pen.cur); }
    pen.cur.push(p);
  } else endStroke(true);
}
function endStroke(keepFilter) { if (pen) { pen.cur = null; if (!keepFilter) { pen.fx.reset(); pen.fy.reset(); } } }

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
}

function drawLocked(t) {
  const r = locker.locked;
  // dim everything outside the canvas a little
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(r.x, r.y, r.w, r.h); ctx.fill('evenodd');
  // see-through dotted sheet (~25% opacity)
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  const gap = 24;
  for (let y = r.y + gap / 2; y < r.y + r.h; y += gap) for (let x = r.x + gap / 2; x < r.x + r.w; x += gap) ctx.fillRect(x - 1, y - 1, 2, 2);
  // strokes (stored relative to the rect, so they never move)
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.length < 2) continue;
    const pts = s.map(p => ({ x: r.x + p.x * r.w, y: r.y + p.y * r.h }));
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) { const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 }; ctx.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y); }
    ctx.lineTo(pts.at(-1).x, pts.at(-1).y);
    ctx.shadowColor = GREEN; ctx.shadowBlur = 14; ctx.strokeStyle = GREEN; ctx.lineWidth = 6; ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#f4ffd6'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
  // border, flashing briefly when it locks
  const f = Math.max(0, 1 - (t - flashT) / 0.6);
  ctx.strokeStyle = PINK; ctx.lineWidth = 3 + 6 * f; ctx.shadowColor = PINK; ctx.shadowBlur = 16 * f;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  if (cursor) {
    ctx.fillStyle = pinching ? PINK : '#fff'; ctx.beginPath(); ctx.arc(cursor.x, cursor.y, pinching ? 8 : 6, 0, 7); ctx.fill();
  }
}

function resetCanvas() { locker.reset(); strokes = []; pen = null; resetBtn.hidden = true; setStatus('Make an L with each hand, like a camera frame'); }
resetBtn.addEventListener('click', resetCanvas);
addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') resetCanvas(); });

start();
