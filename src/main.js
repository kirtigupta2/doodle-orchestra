import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/sorts-mill-goudy/latin-400.css';
import './style.css';
import { INSTRUMENTS, MOODS, KEYS, byId, allNotes, allowedNotes, yToPitch, pitchToY, snap, midiToName, STEPS_PER_BAR } from './music.js';
import { Audio } from './audio.js';
import { suggestionsFor, applyRule, describeLine, RULES } from './assistant.js';
import { notesToMidi } from './midi.js';
import { demoStrokes } from './demo.js';
import { INSTRUMENT_ICONS } from './icons.js';
import { interpretMood, explainMood } from './moods.js';

// AR mode (?ar=1): transparent page + see-through sheet, panels floated around the sheet by ar/app-ar.css
const AR = new URLSearchParams(location.search).has('ar');
if (AR) { document.documentElement.classList.add('ar'); import('./ar/app-ar.css'); }
const $ = s => document.querySelector(s);
const canvas = $('#board');
const ctx = canvas.getContext('2d');
const audio = new Audio();

// ---------- state ----------
const state = {
  strokes: [],
  settings: { bars: 8, bpm: 96, mood: 'bright', root: 0, freePitch: false },
  title: '',
};
const ui = {
  tool: 'draw', inst: 'flute', brush: 7, showGrid: false,
  selected: null, drawing: null, drag: null, ghost: null, applied: null,
  muted: {}, solo: {}, notes: [], hover: null,
};
const undoStack = [], redoStack = [];
let uid = 1;
const newId = () => 's' + Date.now().toString(36) + (uid++);

// ---------- persistence ----------
const SAVE_KEY = 'doodle-orchestra-v1';
function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!Array.isArray(d.strokes)) return false;
    Object.assign(state.settings, d.settings || {});
    state.strokes = d.strokes; state.title = d.title && d.title !== 'Untitled doodle' ? d.title : '';
    return state.strokes.length > 0;
  } catch (e) { return false; }
}

function snapshot() { return JSON.stringify({ strokes: state.strokes, settings: state.settings, title: state.title }); }
function restore(snap) {
  const d = JSON.parse(snap);
  const prevBars = state.settings.bars, prevBpm = state.settings.bpm;
  state.strokes = d.strokes; state.settings = { ...state.settings, ...d.settings };
  if (d.title !== undefined) state.title = d.title;
  if (state.settings.bars !== prevBars && audio.ready) audio.setLoop(state.settings.bars);
  if (state.settings.bpm !== prevBpm && audio.ready) audio.setTempo(state.settings.bpm);
  syncControls();
}
function commit(before) {
  undoStack.push(before); if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0; changed();
}
function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); restore(undoStack.pop()); ui.selected = null; ui.ghost = null; ui.applied = null; changed(); }
function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); restore(redoStack.pop()); ui.selected = null; changed(); }

let schedTimer = 0;
function changed() {
  ui.notes = allNotes(state.strokes, state.settings);
  clearTimeout(schedTimer);
  schedTimer = setTimeout(() => { if (audio.ready) audio.schedule(ui.notes); }, 40);
  renderLayers(); renderMaestro(); updateHints(); save();
  $('#undoBtn').disabled = !undoStack.length; $('#redoBtn').disabled = !redoStack.length;
}

// ---------- geometry ----------
let W = 0, H = 0, dpr = 1;
const board = { x: 0, y: 0, w: 0, h: 0 };
function resize() {
  dpr = window.devicePixelRatio || 1;
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = document.getElementById('stage').getBoundingClientRect();
  board.x = Math.round(r.left); board.y = Math.round(r.top);
  board.w = Math.max(120, Math.round(r.width)); board.h = Math.max(120, Math.round(r.height));
  board.compact = board.x < 60;
}
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(document.getElementById('stage'));
const toNorm = (px, py) => ({ x: (px - board.x) / board.w, y: (py - board.y) / board.h });
const toPx = p => ({ x: board.x + p.x * board.w, y: board.y + p.y * board.h });
const inBoard = (px, py) => px >= board.x && px <= board.x + board.w && py >= board.y && py <= board.y + board.h;

// ---------- drawing ----------
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawBackground() {
  if (AR) { ctx.clearRect(0, 0, W, H); return; }
  ctx.fillStyle = '#F1EFF0'; ctx.fillRect(0, 0, W, H);
}

function drawBoard(progress) {
  const { x, y, w, h } = board;
  const total = state.settings.bars * STEPS_PER_BAR;
  const R = 12;
  const sheetA = AR ? (window.__sheetAlpha ?? 0.12) : 1;   // AR: let the camera show through the sheet
  ctx.save(); ctx.globalAlpha = sheetA; roundRect(x, y, w, h, R); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.restore();
  ctx.save(); roundRect(x, y, w, h, R); ctx.clip();
  // graph paper (tile from the design), anchored to the sheet's top-left corner
  if (AR) {
    // AR: a faint dotted sheet over the camera instead of the graph-paper tile
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath();
    for (let dy = 12; dy < h; dy += 24) for (let dx = 12; dx < w; dx += 24) { ctx.moveTo(x + dx + 1.8, y + dy); ctx.arc(x + dx, y + dy, 1.8, 0, 7); }
    ctx.fill();
  } else {
    // Graph paper drawn as lines (not a bitmap tile) so the grid always ends exactly on the sheet's
    // edges: whole cells only, never a cut-off one, and crisp at any screen scale.
    // Columns follow the bars (whole cells per bar, so bar lines land exactly on grid lines);
    // rows come in groups of 5 so both edges end on a heavy line.
    const CELL = 20, bars = state.settings.bars;
    const kx = Math.max(1, Math.round(w / bars / CELL)), nx = bars * kx, MAJOR_X = kx;
    const ny = 5 * Math.max(1, Math.round(h / (CELL * 5))), MAJOR_Y = 5;
    const cx = w / nx, cy = h / ny;
    const lw = Math.max(1, Math.round(1.5 * dpr)) / dpr;
    const snap = v => Math.round(v * dpr) / dpr;
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgb(199,199,199)';
    for (const major of [false, true]) {
      ctx.globalAlpha = major ? 1 : 0.5; ctx.beginPath();
      for (let i = 1; i < nx; i++) if ((i % MAJOR_X === 0) === major) { const lx = snap(x + i * cx); ctx.moveTo(lx, y); ctx.lineTo(lx, y + h); }
      for (let j = 1; j < ny; j++) if ((j % MAJOR_Y === 0) === major) { const ly = snap(y + j * cy); ctx.moveTo(x, ly); ctx.lineTo(x + w, ly); }
      ctx.stroke();
    }
    // the sheet's own edge: one clean rounded border instead of grid lines running into the corners
    ctx.globalAlpha = 1; ctx.lineWidth = lw; roundRect(x + lw / 2, y + lw / 2, w - lw, h - lw, R - lw / 2); ctx.stroke();
    ctx.lineWidth = 1;
  }
  // bar lines on top of the paper so time stays readable
  const bars = state.settings.bars;
  ctx.strokeStyle = 'rgba(30,30,28,.16)'; ctx.lineWidth = 1;
  for (let b = 1; b < bars; b++) {
    const lx = Math.round(x + (b / bars) * w) + 0.5;
    ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx, y + h); ctx.stroke();
  }

  // note grid for the active instrument
  const inst = byId[ui.inst];
  if (ui.showGrid) {
    for (const m of allowedNotes(inst, state.settings)) {
      const ly = Math.round(y + pitchToY(m, inst) * h) + 0.5;
      const home = ((m - state.settings.root) % 12 + 12) % 12 === 0;
      ctx.strokeStyle = home ? rgba(inst.color, 0.28) : rgba(inst.color, 0.1);
      ctx.setLineDash(home ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(x, ly); ctx.lineTo(x + w, ly); ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // note capsules (where your notes actually landed)
  const playStep = progress * total;
  for (const n of ui.notes) {
    const ni = byId[n.inst];
    const nx = x + (n.step / total) * w + 1, nw = Math.max(3, (n.len / total) * w - 2);
    const ny = y + pitchToY(n.pitch, ni) * h;
    const live = audio.playing && playStep >= n.step && playStep < n.step + n.len;
    const dim = isSilent(n.inst);
    roundRect(nx, ny - 3.5, nw, 7, 3.5);
    ctx.fillStyle = rgba(ni.color, dim ? 0.05 : live ? 0.9 : 0.16);
    ctx.fill();
  }

  // ghost of the line before Maestro changed it
  if (ui.ghost) for (const s of ui.ghost) drawStroke(s, { ghost: true });
  for (const s of state.strokes) drawStroke(s, { selected: s.id === ui.selected, dim: isSilent(s.inst) });
  if (ui.drawing) drawStroke(ui.drawing, {});

  // playhead
  if (audio.playing || progress > 0) {
    const px = Math.round(x + progress * w) + 0.5;
    ctx.strokeStyle = '#E5484D'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + h); ctx.stroke();
    ctx.lineWidth = 1;
  }
  ctx.restore();

  // bar numbers and pitch hints sit inside the sheet
  const tag = (text, tx, ty, color = '#8C8B85', font = '500 11px Inter, sans-serif', align = 'left') => {
    ctx.font = font; ctx.textAlign = align; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width, bx = align === 'left' ? tx - 3 : tx - tw - 3;
    ctx.fillStyle = 'rgba(255,255,255,.88)'; roundRect(bx, ty - 8, tw + 6, 16, 4); ctx.fill();
    ctx.fillStyle = color; ctx.fillText(text, tx, ty);
  };
  const every = w / bars < 28 ? 4 : w / bars < 48 ? 2 : 1;
  for (let b = 0; b < bars; b += every) tag(String(b + 1), x + (b / bars) * w + (b ? 6 : 12), y + 14);
  if (audio.playing || progress > 0) {
    const px = x + progress * w;
    ctx.fillStyle = '#E5484D'; ctx.beginPath(); ctx.moveTo(px - 5, y); ctx.lineTo(px + 5, y); ctx.lineTo(px, y + 8); ctx.fill();
  }
  if (ui.showGrid) {
    for (const m of allowedNotes(inst, state.settings)) {
      const ly = y + pitchToY(m, inst) * h;
      const home = ((m - state.settings.root) % 12 + 12) % 12 === 0;
      if (ly < y + 26) continue;
      tag(midiToName(m), x + 10, ly, home ? inst.color : '#8C8B85', (home ? '600 ' : '400 ') + '10px Inter, sans-serif');
    }
  } else {
    tag(board.compact ? '↑' : '↑ higher', x + 12, y + 36);
    tag(board.compact ? '↓' : '↓ lower', x + 12, y + h - 16);
  }
  ctx.textAlign = 'left';

  // hover pitch readout while drawing
  if (ui.hover && ui.tool === 'draw' && inBoard(ui.hover.x, ui.hover.y)) {
    const n = toNorm(ui.hover.x, ui.hover.y);
    const p = snap(yToPitch(n.y, inst), allowedNotes(inst, state.settings));
    const label = `${inst.name} · ${midiToName(p)}`;
    ctx.font = '500 11px Inter, sans-serif';
    const tw = ctx.measureText(label).width;
    const lx = Math.min(ui.hover.x + 14, x + w - tw - 16), ly = ui.hover.y - 22;
    roundRect(lx, ly - 9, tw + 12, 18, 5); ctx.fillStyle = 'rgba(30,30,28,.85)'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, lx + 6, ly);
  }
}

function drawStroke(s, { ghost, selected, dim }) {
  const inst = byId[s.inst]; const P = s.points;
  if (P.length < 2) return;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (selected) {
    ctx.strokeStyle = rgba(inst.color, 0.18);
    ctx.beginPath(); P.forEach((p, i) => { const q = toPx(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    ctx.lineWidth = 18; ctx.stroke();
  }
  if (ghost) {
    ctx.setLineDash([4, 5]); ctx.strokeStyle = 'rgba(95,94,90,.45)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); P.forEach((p, i) => { const q = toPx(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    ctx.stroke(); ctx.setLineDash([]); return;
  }
  ctx.strokeStyle = rgba(inst.color, dim ? 0.22 : 0.95);
  for (let i = 1; i < P.length; i++) {
    const a = toPx(P[i - 1]), b = toPx(P[i]);
    ctx.lineWidth = (P[i - 1].w + P[i].w) / 2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  if (s.follow && !dim) { // a fine light thread marks lines that follow the hand
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.2; ctx.setLineDash([2, 5]);
    ctx.beginPath(); P.forEach((p, i) => { const q = toPx(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke(); ctx.setLineDash([]);
  }
}

const isSilent = id => ui.muted[id] || (Object.values(ui.solo).some(Boolean) && !ui.solo[id]);

function frame() {
  const progress = audio.ready ? audio.progress(state.settings.bars) : 0;
  drawBackground();
  if (!(AR && window.__hideSheet)) drawBoard(audio.playing || progress > 0 ? progress : 0);   // AR: no sheet until the frame is locked
  requestAnimationFrame(frame);
}

// ---------- pointer ----------
function distToStroke(s, px, py) {
  let best = Infinity;
  for (let i = 1; i < s.points.length; i++) {
    const a = toPx(s.points[i - 1]), b = toPx(s.points[i]);
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / L));
    best = Math.min(best, Math.hypot(a.x + t * dx - px, a.y + t * dy - py));
  }
  return best;
}
function strokeAt(px, py, tol = 10) {
  for (let i = state.strokes.length - 1; i >= 0; i--) if (distToStroke(state.strokes[i], px, py) < tol + 4) return state.strokes[i];
  return null;
}

let last = null, lastPreview = { p: null, t: 0 }, eraseBefore = null;
canvas.addEventListener('pointerdown', async e => {
  hideOnboard();
  closeMenus();
  audio.unlock();
  const px = e.clientX, py = e.clientY;
  canvas.setPointerCapture(e.pointerId);
  if (ui.tool === 'draw') {
    if (!inBoard(px, py)) return;
    const n = toNorm(px, py);
    ui.drawing = { id: newId(), inst: ui.inst, points: [{ ...n, w: widthFor(e, 0) }] };
    last = { x: px, y: py, t: performance.now() };
    previewAt(n.y, e);
  } else if (ui.tool === 'erase') {
    eraseBefore = snapshot(); eraseAt(px, py);
  } else if (ui.tool === 'select') {
    const s = strokeAt(px, py);
    ui.selected = s ? s.id : null; ui.ghost = null; ui.applied = null;
    if (s) { ui.inst = s.inst; renderPens(); if (window.innerWidth < 820) setPanel(true); ui.drag = { id: s.id, x: px, y: py, before: snapshot(), moved: false }; }
    renderLayers(); renderMaestro();
  }
});
canvas.addEventListener('pointermove', e => {
  const px = e.clientX, py = e.clientY;
  ui.hover = { x: px, y: py };
  if (ui.drawing) {
    const now = performance.now();
    const speed = last ? Math.hypot(px - last.x, py - last.y) / Math.max(1, now - last.t) : 0;
    if (last && Math.hypot(px - last.x, py - last.y) < 2.5) return;
    const n = toNorm(Math.max(board.x, Math.min(board.x + board.w, px)), Math.max(board.y, Math.min(board.y + board.h, py)));
    ui.drawing.points.push({ ...n, w: widthFor(e, speed) });
    last = { x: px, y: py, t: now };
    previewAt(n.y, e);
  } else if (ui.tool === 'erase' && e.buttons) {
    eraseAt(px, py);
  } else if (ui.drag) {
    const s = state.strokes.find(s => s.id === ui.drag.id);
    const dx = (px - ui.drag.x) / board.w, dy = (py - ui.drag.y) / board.h;
    if (Math.abs(dx) + Math.abs(dy) > 0) {
      s.points.forEach(p => { p.x += dx; p.y = Math.max(0, Math.min(1, p.y + dy)); });
      ui.drag.x = px; ui.drag.y = py; ui.drag.moved = true;
      ui.notes = allNotes(state.strokes, state.settings);
    }
  }
  canvas.className = ui.tool === 'draw' ? 'cursor-draw' : ui.tool === 'erase' ? 'cursor-erase' : (strokeAt(px, py) ? 'cursor-move' : '');
});
canvas.addEventListener('pointerleave', () => { ui.hover = null; });
const endPointer = () => {
  if (ui.drawing) {
    const s = ui.drawing; ui.drawing = null;
    if (s.points.length > 2) {
      const before = snapshot(); state.strokes.push(s);
      ui.selected = s.id; ui.ghost = null; ui.applied = null; commit(before);
    }
  }
  if (eraseBefore) { if (eraseBefore !== snapshot()) commit(eraseBefore); eraseBefore = null; }
  if (ui.drag) { if (ui.drag.moved) commit(ui.drag.before); ui.drag = null; }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function widthFor(e, speed) {
  if (e.pointerType === 'pen' && e.pressure > 0) return ui.brush * (0.35 + e.pressure * 1.3);
  // mouse / trackpad: slower, deliberate strokes come out a little bolder, like ink
  const k = Math.max(0.65, Math.min(1.3, 1.3 - speed * 0.35));
  return ui.brush * k;
}
function previewAt(ny, e) {
  const inst = byId[ui.inst];
  const p = snap(yToPitch(ny, inst), allowedNotes(inst, state.settings));
  const now = performance.now();
  if (p !== lastPreview.p && now - lastPreview.t > 70) {
    audio.preview(ui.inst, p, Math.min(0.9, ui.brush / 12)); lastPreview = { p, t: now };
  }
}
function eraseAt(px, py) {
  const n0 = state.strokes.length;
  state.strokes = state.strokes.filter(s => distToStroke(s, px, py) > 12);
  if (state.strokes.length !== n0) { ui.selected = null; ui.notes = allNotes(state.strokes, state.settings); }
}

// ---------- panels ----------
function renderPens() {
  $('#pens').innerHTML = INSTRUMENTS.map((inst, i) => `
    <button class="pen ${inst.id === ui.inst ? 'active' : ''}" data-inst="${inst.id}" title="${inst.name} (${i + 1})" aria-label="${inst.name} marker" aria-pressed="${inst.id === ui.inst}">
      <span class="body" style="background:${inst.color}"></span><span class="tag">${inst.name}</span>
    </button>`).join('');
  document.querySelectorAll('.tool[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === ui.tool));
  document.querySelectorAll('.size').forEach(b => b.classList.toggle('active', +b.dataset.size === ui.brush));
}
$('#pens').addEventListener('click', e => {
  const b = e.target.closest('.pen'); if (!b) return;
  pickInst(b.dataset.inst);
});
function pickInst(id) {
  ui.inst = id; if (ui.tool !== 'draw') ui.tool = 'draw';
  renderPens(); renderLayers();
  audio.unlock().then(() => { const inst = byId[id]; const a = allowedNotes(inst, state.settings); audio.preview(id, a[Math.floor(a.length / 2)], 0.5); });
}

function renderLayers() {
  const counts = {}; state.strokes.forEach(s => counts[s.inst] = (counts[s.inst] || 0) + 1);
  $('#layers').innerHTML = INSTRUMENTS.map(inst => `
    <li class="layer ${inst.id === ui.inst ? 'active' : ''} ${isSilent(inst.id) ? 'muted' : ''}" data-inst="${inst.id}">
      <span class="inst-ic" style="color:${inst.color}">${INSTRUMENT_ICONS[inst.id]}</span>
      <span class="nm">${inst.name}</span>
      <span class="ct">${counts[inst.id] ? counts[inst.id] + (counts[inst.id] > 1 ? ' lines' : ' line') : '—'}</span>
      <button class="lb ${ui.muted[inst.id] ? 'on' : ''}" data-act="mute" title="Mute ${inst.name}" aria-pressed="${!!ui.muted[inst.id]}">M</button>
      <button class="lb ${ui.solo[inst.id] ? 'on' : ''}" data-act="solo" title="Solo ${inst.name}" aria-pressed="${!!ui.solo[inst.id]}">S</button>
    </li>`).join('');
}
$('#layers').addEventListener('click', e => {
  const li = e.target.closest('.layer'); if (!li) return;
  const id = li.dataset.inst; const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'mute') { ui.muted[id] = !ui.muted[id]; audio.ready && audio.setMute(id, ui.muted[id]); }
  else if (act === 'solo') { ui.solo[id] = !ui.solo[id]; audio.ready && audio.setSolo(id, ui.solo[id]); }
  else pickInst(id);
  renderLayers();
});

function renderMaestro() {
  const el = $('#maestro');
  const s = state.strokes.find(s => s.id === ui.selected);
  if (ui.applied) {
    el.innerHTML = `<div class="applied"><b>${ui.applied.title}</b><br>${ui.applied.note}<br><span style="opacity:.75">Dashed line = before.</span>
      <div class="row"><button class="btn primary" id="keepBtn">Keep it</button><button class="btn" id="revertBtn">Undo</button></div></div>`;
    $('#keepBtn').onclick = () => { ui.applied = null; ui.ghost = null; renderMaestro(); };
    $('#revertBtn').onclick = () => { undo(); toast('Back to your original line'); };
    return;
  }
  if (!s) {
    el.innerHTML = `<div class="empty">${state.strokes.length ? 'Pick the arrow tool (V), tap or click a line, and I’ll listen to it and suggest small musical fixes.' : 'Draw a line and I’ll listen to it.'}</div>`;
    return;
  }
  const inst = byId[s.inst];
  const sug = suggestionsFor(s, state.settings);
  el.innerHTML = `<div class="about"><b style="color:${inst.color}">${inst.name} line</b><br>${describeLine(s, state.settings)}</div>` +
    `<label class="follow ${s.follow ? 'on' : ''}"><span class="follow-text"><b>Follow my line</b><span>${s.follow ? 'Plays every note the line passes through, so curves sound fluid.' : 'Off: calm parts of this line only change notes on the beat.'}</span></span>
      <span class="toggle"><input type="checkbox" id="followToggle" ${s.follow ? 'checked' : ''} /><span class="sw"></span></span></label>` +
    (sug.length ? sug.map(g => `<div class="sugg"><h3>${g.title}</h3><p>${g.why}</p><button class="btn" data-rule="${g.id}">Try it</button></div>`).join('')
      : `<p class="ok">Nothing to fix — this line already sits well. You can still try:</p>`) +
    `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${Object.entries(RULES).filter(([id]) => !sug.find(g => g.id === id))
      .map(([id, r]) => `<button class="btn ghost" style="border-color:var(--line);font-size:11.5px;padding:3px 8px" data-rule="${id}">${r.title}</button>`).join('')}</div>`;
  el.querySelectorAll('[data-rule]').forEach(b => b.onclick = () => runRule(b.dataset.rule));
  $('#followToggle').onchange = () => toggleFollow();
}
function toggleFollow() {
  const s = state.strokes.find(s => s.id === ui.selected); if (!s) return;
  const before = snapshot();
  s.follow = !s.follow; if (!s.follow) delete s.follow;
  commit(before);
  toast(s.follow ? 'Follow my line: on for this line.' : 'Follow my line: off. Back to beat-by-beat.');
}
function runRule(id) {
  const s = state.strokes.find(s => s.id === ui.selected); if (!s) return;
  const before = snapshot();
  const res = applyRule(id, s, state.settings);
  const idx = state.strokes.indexOf(s);
  state.strokes.splice(idx, 1, ...res.strokes);
  ui.ghost = [JSON.parse(JSON.stringify(s))];
  ui.applied = { title: RULES[id].title, note: res.note };
  ui.selected = res.strokes[0].id;
  commit(before);
}

// ---------- top controls ----------
const moodSel = $('#mood'), rootSel = $('#root');
const renderMoodOptions = () => {
  const c = state.settings.custom;
  moodSel.innerHTML = MOODS.map(m => `<option value="${m.id}">${m.name} · ${m.hint}</option>`).join('') +
    `<option value="custom">${c ? 'Custom · ' + c.name.replace(/[<>&"]/g, '') : 'Custom… describe it'}</option>`;
};
renderMoodOptions();
rootSel.innerHTML = KEYS.map((k, i) => `<option value="${i}">${k}</option>`).join('');
// plain-language notes under Home note and Length, kept in step with the settings
function updateHints() {
  const { bars, bpm, root } = state.settings;
  const secs = Math.round(bars * 4 * 60 / bpm);
  const feel = bpm < 75 ? 'slow, like a lullaby' : bpm < 95 ? 'relaxed, like a stroll' : bpm < 115 ? 'steady, like walking with purpose' : bpm < 135 ? 'upbeat, like dancing' : 'fast, like running';
  $('#bpmHint').innerHTML = `How fast the beat goes, counted in beats per minute (BPM). <b>${bpm} feels ${feel}.</b> Your lines keep their shape, they just play faster or slower.`;
  $('#barsHint').innerHTML = `How long your loop runs before it starts again. One bar is four beats, so <b>${bars} bars ≈ ${secs} seconds</b> at this speed.`;
  $('#rootHint').innerHTML = `The note your tune feels settled on, now <b>${KEYS[root]}</b>. Melodies sound finished when they end here. Changing it moves the whole song higher or lower.`;
}
function syncControls() {
  updateHints();
  $('#bpm').value = state.settings.bpm; $('#bpmVal').textContent = state.settings.bpm;
  renderMoodOptions();
  moodSel.value = state.settings.mood; rootSel.value = state.settings.root;
  const custom = state.settings.mood === 'custom';
  $('#customMood').hidden = !custom;
  if (custom && state.settings.custom) { $('#moodText').value = state.settings.custom.text; $('#moodOut').textContent = explainMood(state.settings.custom); }
  $('#moodText').disabled = state.settings.freePitch;
  $('#bars').value = state.settings.bars; $('#free').checked = state.settings.freePitch;
  moodSel.disabled = state.settings.freePitch;
  $('#title').value = state.title;
}
$('#bpm').addEventListener('input', e => { state.settings.bpm = +e.target.value; updateHints(); $('#bpmVal').textContent = e.target.value; audio.setTempo(state.settings.bpm); save(); });
moodSel.addEventListener('change', e => {
  if (e.target.value === 'custom') {
    $('#customMood').hidden = false;
    if (state.settings.custom) { const before = snapshot(); state.settings.mood = 'custom'; commit(before); toast(`Mood: ${state.settings.custom.name}. Every line re-tunes to it.`); }
    $('#moodText').focus();
    return;
  }
  const before = snapshot(); state.settings.mood = e.target.value; $('#customMood').hidden = true; commit(before);
  toast(`Mood: ${MOODS.find(m => m.id === e.target.value).name}. Every line re-tunes to it.`);
});
$('#customMood').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#moodText').value.trim();
  if (!text) { $('#moodOut').textContent = 'Type a few words first, like “spooky chase” or “sunrise prayer”.'; $('#moodText').focus(); return; }
  const before = snapshot();
  const mood = interpretMood(text);
  state.settings.custom = mood; state.settings.mood = 'custom';
  if (mood.bpm) { state.settings.bpm = mood.bpm; if (audio.ready) audio.setTempo(mood.bpm); }
  syncControls(); commit(before);
  toast(mood.found ? `Custom mood: ${mood.scaleName}. Every line re-tunes to it.` : 'No match, so I used a gentle default.');
});
$('#moodText').addEventListener('input', () => { if (!$('#moodText').value) $('#moodOut').textContent = state.settings.custom ? explainMood(state.settings.custom) : ''; });
rootSel.addEventListener('change', e => { const before = snapshot(); state.settings.root = +e.target.value; commit(before); });
$('#bars').addEventListener('change', e => {
  const before = snapshot(); const old = state.settings.bars, nb = +e.target.value;
  // keep lines at the same musical time: rescale x
  state.strokes.forEach(s => s.points.forEach(p => { p.x = p.x * old / nb; }));
  state.strokes = state.strokes.filter(s => s.points.some(p => p.x <= 1));
  state.settings.bars = nb; audio.setLoop(nb); commit(before);
});
$('#free').addEventListener('change', e => {
  const before = snapshot(); state.settings.freePitch = e.target.checked; moodSel.disabled = e.target.checked; $('#moodText').disabled = e.target.checked; commit(before);
  toast(e.target.checked ? 'Free pitch on: all 12 notes, no safety net.' : 'Free pitch off: lines snap to the mood again.');
});
$('#grid').addEventListener('change', e => { ui.showGrid = e.target.checked; });
$('#title').addEventListener('input', e => { state.title = e.target.value; save(); });
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });

async function togglePlay() {
  await audio.unlock();
  if (!audio.ready) { toast('Sounds are still loading…'); return; }
  if (audio.playing) audio.pause(); else audio.play();
  document.body.classList.toggle('playing', audio.playing || !document.body.classList.contains('playing'));
  setTimeout(() => document.body.classList.toggle('playing', audio.playing), 120);
}
$('#playBtn').addEventListener('click', togglePlay);

document.querySelectorAll('.tool[data-tool]').forEach(b => b.addEventListener('click', () => { ui.tool = b.dataset.tool; renderPens(); }));
document.querySelectorAll('.size').forEach(b => b.addEventListener('click', () => { ui.brush = +b.dataset.size; ui.tool = 'draw'; renderPens(); }));
$('#undoBtn').addEventListener('click', undo);
$('#redoBtn').addEventListener('click', redo);
$('#clearBtn').addEventListener('click', () => {
  if (!state.strokes.length) return;
  const before = snapshot(); state.strokes = []; ui.selected = null; ui.ghost = null; ui.applied = null; commit(before);
  toast('Cleared. Undo (⌘Z) brings it back.');
});

function newDoodle() {
  const before = snapshot();
  audio.stop(); document.body.classList.remove('playing');
  state.strokes = [];
  state.settings = { bars: 8, bpm: 96, mood: 'bright', root: 0, freePitch: false };
  state.title = '';
  if (audio.ready) { audio.setTempo(96); audio.setLoop(8); }
  ui.selected = null; ui.ghost = null; ui.applied = null; ui.tool = 'draw';
  syncControls(); renderPens(); commit(before); hideOnboard(); closeMenus();
  const t = $('#title'); t.focus();
  toast('New file. Name it, then start drawing. Undo brings the old one back.');
}

function loadDemo() {
  const before = snapshot();
  state.strokes = demoStrokes(); state.settings = { ...state.settings, bars: 8, mood: 'bright', root: 0, bpm: 92, freePitch: false };
  state.title = 'Demo · Morning walk';
  audio.setTempo(92); audio.setLoop(8);
  ui.selected = null; ui.ghost = null; ui.applied = null;
  syncControls(); commit(before); hideOnboard();
  toast(matchMedia('(pointer: coarse)').matches ? 'Demo loaded. Tap play.' : 'Demo loaded. Press Space to play.');
}

// compact layout toggles
const fieldsEl = $('#fields'), panelEl = $('#panel');
$('#settingsBtn').addEventListener('click', e => {
  e.stopPropagation();
  const o = !fieldsEl.classList.contains('open'); closeMenus(); setPanelQuiet(false);
  fieldsEl.classList.toggle('open', o); e.currentTarget.setAttribute('aria-expanded', o);
});
$('#settingsClose').addEventListener('click', () => closeMenus());
fieldsEl.addEventListener('click', e => e.stopPropagation());
const setPanelQuiet = open => { panelEl.classList.toggle('open', open); $('#panelBtn').setAttribute('aria-expanded', open); };
const setPanel = open => { if (open) closeMenus(); panelEl.classList.toggle('open', open); $('#panelBtn').setAttribute('aria-expanded', open); };
$('#panelBtn').addEventListener('click', e => { e.stopPropagation(); setPanel(!panelEl.classList.contains('open')); });
$('#panelClose').addEventListener('click', () => setPanel(false));
$('#menuDemo').addEventListener('click', async () => {
  closeMenus(); await audio.unlock(); loadDemo();
  if (audio.ready && !audio.playing) togglePlay();
});
$('#menuNew').addEventListener('click', newDoodle);

// file menu: New file · Play demo · Download ▸ (MIDI, audio, doodle file, open)
const menu = $('#fileMenu'), menuBtn = $('#menuBtn'), sub = $('#downloadBtn').parentElement;
menuBtn.addEventListener('click', e => {
  e.stopPropagation();
  const o = !menu.classList.contains('open'); closeMenus();
  menu.classList.toggle('open', o); menuBtn.setAttribute('aria-expanded', o);
  if (o) { placeMenu(); menu.querySelector('button').focus(); }
});
menu.addEventListener('click', e => e.stopPropagation());
// open the menu right below the arrow, the way Figma's file menu hangs from its chevron
function placeMenu() {
  const card = menu.offsetParent || menu.parentElement;
  const a = menuBtn.getBoundingClientRect(), c = card.getBoundingClientRect();
  const mw = menu.offsetWidth, vw = window.innerWidth;
  let left = a.left - c.left;
  if (c.left + left + mw > vw - 8) left = Math.max(8 - c.left, a.right - c.left - mw);
  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(a.bottom - c.top + 6) + 'px';
  // flip the Download flyout to the left if it would run off the screen
  sub.classList.toggle('flip', c.left + left + mw + 6 + mw > vw - 8);
}
window.addEventListener('resize', () => { if (menu.classList.contains('open')) placeMenu(); });
$('#downloadBtn').addEventListener('click', () => {
  const o = sub.classList.toggle('open'); $('#downloadBtn').setAttribute('aria-expanded', o);
  if (o) $('#exportMidi').focus();
});
menu.addEventListener('keydown', e => {
  const items = [...menu.querySelectorAll('button')].filter(b => b.offsetParent);
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  else if (e.key === 'ArrowRight' && document.activeElement.id === 'downloadBtn') { sub.classList.add('open'); $('#exportMidi').focus(); }
  else if (e.key === 'ArrowLeft' && sub.contains(document.activeElement) && document.activeElement.id !== 'downloadBtn') { sub.classList.remove('open'); $('#downloadBtn').focus(); }
  else if (e.key === 'Escape') { closeMenus(); menuBtn.focus(); }
});
function closeMenus() {
  menu.classList.remove('open'); sub.classList.remove('open');
  menuBtn.setAttribute('aria-expanded', false); $('#downloadBtn').setAttribute('aria-expanded', false);
  fieldsEl.classList.remove('open'); $('#settingsBtn').setAttribute('aria-expanded', false);
}
// every menu action closes the menu
for (const id of ['exportMidi', 'exportAudio', 'exportJson', 'importJson']) $('#' + id).addEventListener('click', () => closeMenus());
document.addEventListener('click', closeMenus);
const slug = () => (state.title || 'doodle').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doodle';
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$('#exportMidi').addEventListener('click', () => {
  if (!ui.notes.length) return toast('Draw something first.');
  download(new Blob([notesToMidi(ui.notes, state.settings.bpm)], { type: 'audio/midi' }), slug() + '.mid');
  toast('MIDI saved: each instrument is its own track.');
});
$('#exportAudio').addEventListener('click', async () => {
  if (!ui.notes.length) return toast('Draw something first.');
  await audio.unlock();
  toast('Recording one loop… keep this tab open.');
  document.body.classList.add('playing');
  const blob = await audio.recordLoop(state.settings.bars);
  document.body.classList.remove('playing');
  download(blob, slug() + (blob.type.includes('ogg') ? '.ogg' : '.webm'));
  toast('Recording saved.');
});
$('#exportJson').addEventListener('click', () => {
  download(new Blob([JSON.stringify({ app: 'doodle-orchestra', version: 1, ...state })], { type: 'application/json' }), slug() + '.doodle.json');
});
$('#importJson').addEventListener('click', () => $('#fileIn').click());
$('#fileIn').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.strokes)) throw new Error('bad file');
    const before = snapshot();
    state.strokes = d.strokes; Object.assign(state.settings, d.settings || {}); state.title = d.title || f.name;
    audio.setTempo(state.settings.bpm); audio.setLoop(state.settings.bars);
    syncControls(); commit(before); hideOnboard(); toast('Doodle opened.');
  } catch (err) { toast('That file isn’t a doodle file.'); }
  e.target.value = '';
});

// keyboard
window.addEventListener('keydown', e => {
  if (e.target.matches('input[type=text], input:not([type]), select, textarea') && e.key !== 'Escape') return;
  const mod = e.metaKey || e.ctrlKey;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (mod) return;
  else if (e.key === 'v' || e.key === 'V') { ui.tool = 'select'; renderPens(); }
  else if (e.key === 'd' || e.key === 'D') { ui.tool = 'draw'; renderPens(); }
  else if (e.key === 'e' || e.key === 'E') { ui.tool = 'erase'; renderPens(); }
  else if (e.key >= '1' && e.key <= '5') pickInst(INSTRUMENTS[+e.key - 1].id);
  else if ((e.key === 'f' || e.key === 'F') && ui.selected) toggleFollow();
  else if (e.key === 'Home' || e.key === '0') { audio.stop(); document.body.classList.remove('playing'); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && ui.selected) {
    const before = snapshot(); state.strokes = state.strokes.filter(s => s.id !== ui.selected); ui.selected = null; commit(before);
  } else if (e.key === 'Escape') { ui.selected = null; ui.ghost = null; ui.applied = null; hideOnboard(); renderMaestro(); }
});

// toast + onboarding
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); }
function hideOnboard() { $('#onboard').classList.remove('show'); }
$('#obStart').addEventListener('click', () => { hideOnboard(); audio.unlock(); });
$('#obDemo').addEventListener('click', async () => { await audio.unlock(); loadDemo(); if (audio.ready && !audio.playing) togglePlay(); });

// ---------- boot ----------
resize();
const hadWork = load();
syncControls(); renderPens(); changed();
if (!hadWork && !AR) $('#onboard').classList.add('show');   // no intro card in AR mode
requestAnimationFrame(frame);
audio.init(p => { $('#status').textContent = p < 1 ? `Loading sounds ${Math.round(p * 5)}/5` : ''; }).then(() => {
  audio.setTempo(state.settings.bpm); audio.setLoop(state.settings.bars); audio.schedule(ui.notes);
  $('#status').textContent = 'Ready';
  setTimeout(() => { if ($('#status').textContent === 'Ready') $('#status').textContent = ''; }, 2000);
});
// expose for testing
window.__doodle = { state, ui, audio };
if (AR) window.__audio = audio;   // lets the AR page turn the sound on from a real click or key press
