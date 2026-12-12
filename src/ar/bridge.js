// Bridge: the real Doodle Orchestra web app runs inside a full-screen <iframe> (?ar=1). Its sheet is
// lined up with the locked rectangle and its panels float around it (see app-ar.css). The index fingertip becomes the mouse:
//   • pointing over the drawing sheet  -> draws (pointerdown / move / up on the canvas)
//   • pointing at any button/menu/etc.  -> hold ~0.7 s to click it (a ring fills)
//   • pointing at the speed slider      -> hold briefly to grab it, then slide
//   • dropdowns (mood, home note, length) open a big option list you pick from the same way
// Everything the web app can do stays available because it is the web app itself.
import { OneEuro } from './filter.js';

export const DWELL_SECONDS = 0.7;
const GRAB_SECONDS = 0.35;
const MIN_W = 1100, MIN_H = 600;   // smallest logical screen that keeps the full 3-panel layout
const EDGE = 44, SCROLL_PX = 7;
const MAX_JUMP_PX_S = 3500;       // a fingertip faster than this (stage px/s) is a tracking glitch, not a hand
const MAX_JUMP_FRAC = 0.12;       // ...or one frame further than this fraction of the screen width
const STICKY = 10;                // logical px of slack around the current target before it is dropped
const HOLD_SPEED = 260;           // fingertip must be this still (stage px/s) for a hold-to-click to count
const GRAB_RELEASE = 70;          // a grabbed slider lets go when the fingertip drifts this far off it
export const TAP_WINDOW = 0.6;   // seconds allowed between the two pinches of a double pinch
const DOCK_REACH = 120;           // fingertip this far above the tool dock (outside the sheet) still aims at it    // pointing near the top/bottom of a long panel scrolls it

export class AppBridge {
  constructor(iframe) {
    this.f = iframe;
    this.rect = null; this.s = 1;
    // Two smoothers, both fed every frame: a steady one for hovering/clicking, a livelier one for drawing.
    this.hx = new OneEuro({ minCutoff: 0.5, beta: 0.004 });
    this.hy = new OneEuro({ minCutoff: 0.5, beta: 0.004 });
    this.fx = new OneEuro({ minCutoff: 1.2, beta: 0.02 });
    this.fy = new OneEuro({ minCutoff: 1.2, beta: 0.02 });
    this.mode = null;          // null | 'draw'
    this.target = null; this.t0 = 0; this.fired = null; this.grab = null;
    this.cursor = null; this.hover = null; this.progress = 0; this.penDown = false;
    this.strokes = 0; this.clicks = 0; this.hoverLabel = '';
    this.pend = null; this.anchor = null; this.anchorUntil = 0; this._hist = []; this._wasClosing = false; this._cur = null; this.flashT = -10;
    this._pickerEl = null;
    this._ready = new Promise(res => {
      const init = () => { this._patch(); res(); };
      if (iframe.contentDocument?.readyState === 'complete' && iframe.contentWindow.location.href !== 'about:blank') init();
      else iframe.addEventListener('load', init, { once: true });
    });
  }
  get win() { return this.f.contentWindow; }
  get doc() { return this.f.contentDocument; }

  // Synthetic pointer events have no real pointer to capture; make that call harmless.
  _patch() {
    // let the camera show through the page background between the panels
    const st = this.doc.createElement('style');
    st.textContent = 'html,body{background:transparent!important}';
    this.doc.head.appendChild(st);
    const P = this.win.Element.prototype;
    for (const k of ['setPointerCapture', 'releasePointerCapture']) {
      const orig = P[k];
      P[k] = function (...a) { try { return orig.apply(this, a); } catch { /* synthetic pointer */ } };
    }
  }

  _size(stage) {
    this.stage = stage;
    // normally 1:1 so buttons keep their real size; shrink only on very small stages
    this.s = Math.min(1, stage.w / MIN_W, stage.h / MIN_H);
    const st = this.f.style;
    st.left = '0px'; st.top = '0px';
    st.width = stage.w / this.s + 'px'; st.height = stage.h / this.s + 'px';
    st.transformOrigin = '0 0'; st.transform = `scale(${this.s})`;
  }
  _vars(rect) {
    const root = this.doc.documentElement.style, s = this.s;
    root.setProperty('--ar-x', rect.x / s + 'px'); root.setProperty('--ar-y', rect.y / s + 'px');
    root.setProperty('--ar-w', rect.w / s + 'px'); root.setProperty('--ar-h', rect.h / s + 'px');
  }

  // No scrolling with a finger, so shrink each panel's content until all of it is visible.
  _fitPanels() {
    // keep the tool dock between the two side panels on narrow windows
    const L = this.doc.getElementById('panel'), R = this.doc.getElementById('fields'), dock = this.doc.querySelector('.dock');
    if (L && R && dock && dock.offsetWidth) {
      const room = R.getBoundingClientRect().left - L.getBoundingClientRect().right - 24;
      this.doc.documentElement.style.setProperty('--ar-dock-scale', Math.min(1, Math.max(0.5, room / dock.offsetWidth)).toFixed(3));
    }
    for (const id of ['panel', 'fields']) {
      const el = this.doc.getElementById(id);
      if (!el || !el.clientHeight) continue;
      let z = 1; el.style.setProperty('--pz', 1);
      for (let i = 0; i < 4 && el.scrollHeight > el.clientHeight + 1 && z > 0.5; i++) {
        z = Math.max(0.5, z * (el.clientHeight / el.scrollHeight) * 0.97);
        el.style.setProperty('--pz', z.toFixed(3));
      }
    }
  }

  /** before the frame is locked: show only the panels (name card, Layers, Settings). */
  async preview(stage) {
    await this._ready;
    this.release(); this.rect = null;
    this._size(stage);
    this._vars({ x: stage.w * 0.26, y: stage.h * 0.2, w: stage.w * 0.48, h: stage.h * 0.6 });
    this.doc.documentElement.classList.add('ar-pre'); this.win.__hideSheet = true;
    this.f.style.visibility = 'visible';
    if (!this._fitTimer) this._fitTimer = setInterval(() => this._fitPanels(), 400);
    this._fitPanels();
  }

  /** line the app's sheet up with the locked rect. rect + stage are in stage px. */
  layout(rect, stage) {
    this.rect = rect;
    this._size(stage); this._vars(rect);
    this.doc.documentElement.classList.remove('ar-pre'); this.win.__hideSheet = false;
    this.f.style.visibility = 'visible';
  }
  setSheetAlpha(a) { this.win.__sheetAlpha = a; }
  hide() { this.f.style.visibility = 'hidden'; this.release(); this.rect = null; }

  release() {
    if (this.mode === 'draw') this._ptr('pointerup', this._last, 0);
    this.mode = null; this.target = this.fired = this.grab = null; this.progress = 0; this._lt = this._lx = null;
    this.cursor = this.hover = null; this.penDown = false;
    this.fx.reset(); this.fy.reset(); this.hx.reset(); this.hy.reset();
    this._tel = null; this._spd = 0; this._rt = null; this.needRelease = false;
    this.pend = null; this.anchor = null; this._hist = []; this._wasClosing = false; this._cur = null;
  }

  _ptr(type, p, buttons, el) {
    if (!p) return;
    const t = el || this._boardEl || this.doc.getElementById('board');
    t.dispatchEvent(new this.win.PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, pointerId: 7, pointerType: 'mouse',
      isPrimary: true, button: 0, buttons,
    }));
  }

  _interactive(el) {
    // A real control wins over its children. Without this, the inherited `cursor: pointer` made a
    // button's inner parts (marker body, label) count as separate targets, so the outline flipped
    // between sizes and the target key changed mid double-pinch.
    const ctl = el && el.closest && el.closest('button, select, input, label, summary, a, [role="button"], [role="menuitem"], [role="tab"]');
    if (ctl && ctl !== this.doc.body && !ctl.disabled) return ctl;
    for (let n = el, i = 0; n && n.nodeType === 1 && i < 7; n = n.parentElement, i++) {
      if (n === this.doc.body || n === this.doc.documentElement) return null;
      if (n.id === 'board') return null;
      if (/^(BUTTON|SELECT|INPUT|LABEL|SUMMARY|A)$/.test(n.tagName)) return n.disabled ? null : n;
      const role = n.getAttribute?.('role');
      if (role === 'button' || role === 'menuitem' || role === 'tab') return n;
      if (this.win.getComputedStyle(n).cursor === 'pointer') return n;
    }
    return null;
  }

  // A stable identity for a clickable thing. The app rebuilds some panels with innerHTML after a
  // click, which makes brand-new elements; matching by id/label/position stops a finger resting on a
  // just-clicked button from clicking it again and again.
  _key(el) {
    const d = el.dataset || {}, row = el.closest?.('[data-inst]');
    const base = [el.id, d.inst, d.act, d.tool, d.size, el.tagName, (el.textContent || '').trim().slice(0, 24)];
    // A row's id (e.g. which instrument layer) tells identical buttons apart. Screen position is only a
    // fallback, because panels shift a little after a click and that must not look like a new button.
    if (row || el.id || d.inst || d.act || d.tool || d.size) base.push(row ? row.dataset.inst : '');
    else { const b = el.getBoundingClientRect(); base.push(Math.round(b.left / 24), Math.round(b.top / 24)); }
    return base.join('|');
  }

  /** t seconds; tip = {x,y} fingertip in stage px or null; drawPose = deliberate pen-down pose.
   *  The fingertip is a stylus whenever it is in view: it hovers and clicks (by holding still)
   *  in any pose, on every panel, also while music plays. It only draws with drawPose. */
  update(t, tip, drawPose) {
    const r = this.rect, st = this.stage;   // r is null until the frame is locked (panels still work)
    if (!st || !this.doc || !this.doc.getElementById('board')) return;
    this._boardEl = this.doc.getElementById('board');
    const inside = tip && tip.x >= 0 && tip.x <= st.w && tip.y >= 0 && tip.y <= st.h;
    if (!inside) { if (this.mode || this.cursor) this.release(); return; }

    const dx = this.fx.filter(tip.x, t), dy = this.fy.filter(tip.y, t);      // drawing smoother
    const sx = this.hx.filter(tip.x, t), sy = this.hy.filter(tip.y, t);      // steady stylus smoother
    const drawing = drawPose || this.mode === 'draw';
    // A tap moves the fingertip (it is one of the two tapping fingers), so on a tap the aim is frozen at
    // where the fingertip was ~0.2 s earlier (see tap()) until the double tap is over.
    this._hist.push({ t, x: sx, y: sy });
    while (this._hist.length && t - this._hist[0].t > 1.0) this._hist.shift();
    if (this.anchor && (t > this.anchorUntil || this.mode === 'draw')) this.anchor = null;
    let x = drawing ? dx : sx, y = drawing ? dy : sy;
    if (this.anchor) { x = this.anchor.x; y = this.anchor.y; }
    const dt = this._lt == null ? 1 / 30 : Math.max(1e-3, t - this._lt);
    const inst = this._lx == null ? 0 : Math.hypot(sx - this._lx, sy - this._ly) / dt;
    this._spd = this._spd * 0.7 + inst * 0.3;                                // calm the speed reading
    const speed = this._spd;
    this._lt = t; this._lx = sx; this._ly = sy;
    this.cursor = { x, y }; this.penDown = drawPose;
    const p = { x: x / this.s, y: y / this.s };
    const onSheet = !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    let el = this.doc.elementFromPoint(p.x, p.y);
    const onBoard = !!el && el.id === 'board' && onSheet;

    // Pen-down housekeeping. Leaving the sheet, or a tracking glitch (a sudden huge jump), lifts the pen
    // and it stays up until the draw pose is released, so no stray streaks are drawn.
    const jumped = this._rt != null && this.mode === 'draw' &&
      (Math.hypot(tip.x - this._rx, tip.y - this._ry) / Math.max(1e-3, t - this._rt) > MAX_JUMP_PX_S ||
       Math.hypot(tip.x - this._rx, tip.y - this._ry) > MAX_JUMP_FRAC * st.w);
    this._rt = t; this._rx = tip.x; this._ry = tip.y;
    if (!drawPose) this.needRelease = false;
    if (this.mode === 'draw') {
      if (drawPose && onSheet && !jumped) { this._last = p; this._ptr('pointermove', p, 1); this.hover = null; this.progress = 0; return; }
      this._ptr('pointerup', this._last || p, 0); this.mode = null;
      if (drawPose) { this.needRelease = true; this.fx.reset(); this.fy.reset(); }
      return;
    }
    if (drawPose && onBoard && !this.grab && !this.needRelease) { // deliberate pose over the sheet: pen down
      this._last = p; this.mode = 'draw'; this.target = this.fired = null; this.progress = 0; this.hover = null;
      this.strokes++;
      this._ptr('pointerdown', p, 1); return;
    }

    // ---- stylus mode: hover + hold-still to click (any pose) ----
    if (this.grab) {                                              // a grabbed slider follows the fingertip
      const gb = this.grab.getBoundingClientRect();
      if (Math.abs(p.y - (gb.top + gb.height / 2)) * this.s > GRAB_RELEASE) this.grab = null;
      else { this._scrub(this.grab, p.x); this.hover = this._box(this.grab); this.progress = 0; return; }
    }
    if (!onSheet) el = this._dockMagnet(el, p);
    if (onBoard) {                                                // hovering the sheet: pitch readout follows
      this.target = this.fired = null; this.progress = 0; this.hover = null;
      this._ptr('pointermove', p, 0); return;
    }
    const target = this._aim(el, p, onSheet);
    this._cur = target;
    this.hover = target ? this._box(target) : null; this.hoverLabel = target ? this._label(target) : '';
    this.progress = this.pend ? 0.5 : 0;                         // half ring after the first tap
    this._p = p;
  }

  /** Which toolbar button is at p (stage-scaled doc px)? Sticky: tremble near an edge does not switch
   *  target, and a target change drops a half-finished double tap. Gestures drive only the bottom
   *  toolbar; the name card, Layers and Settings are mouse-only in AR. */
  _aim(el, p, onSheet) {
    if (!onSheet) el = this._dockMagnet(el, p);
    let target = this._interactive(el);
    if (target && !target.closest('.dock')) target = null;
    const st0 = this._tel;
    if (st0 && st0.isConnected && st0 !== target) {
      const b = st0.getBoundingClientRect(), m = STICKY;
      if (p.x >= b.left - m && p.x <= b.right + m && p.y >= b.top - m && p.y <= b.bottom + m) target = st0;
    }
    this._tel = target;
    const key = target ? this._key(target) : null;
    if (key !== this.target) { this.target = key; this.pend = null; }
    return target;
  }

  /** A pinch (thumb tip touches index tip) just happened. Two within TAP_WINDOW on the same toolbar button click it. */
  tap(t, since = t) {                                            // since = when the pinch started closing
    if (this.mode === 'draw') return;
    if (!this.anchor) {                                          // freeze the aim where the finger was just before the pinch began
      const old = this._hist.find(h => h.t >= since - 0.15) || this._hist[0];
      if (old) this.anchor = { x: old.x, y: old.y };
    }
    this.anchorUntil = t + TAP_WINDOW + 0.15;
    if (this.anchor) {                                           // re-aim at the frozen spot
      const p = { x: this.anchor.x / this.s, y: this.anchor.y / this.s };
      const r = this.rect, onSheet = !!r && this.anchor.x >= r.x && this.anchor.x <= r.x + r.w && this.anchor.y >= r.y && this.anchor.y <= r.y + r.h;
      this._cur = this._aim(this.doc.elementFromPoint(p.x, p.y), p, onSheet); this._p = p;
      this.cursor = { x: this.anchor.x, y: this.anchor.y };
      this.hover = this._cur ? this._box(this._cur) : null; this.hoverLabel = this._cur ? this._label(this._cur) : '';
    }
    if (!this._cur || !this._cur.isConnected || !this.target) return;
    if (this.pend && this.pend.key === this.target && t - this.pend.t <= TAP_WINDOW) {
      this._activate(this._cur, this._p || { x: 0, y: 0 });
      this.pend = null; this.progress = 0; this.flashT = t;
      this.anchorUntil = t + 0.3;
    } else {
      this.pend = { key: this.target, t }; this.progress = 0.5;
    }
  }

  // The tool dock sits low, where fingertips are hard to reach. A pointing fingertip in the strip
  // above it (not over the sheet or a panel) aims at the dock button straight below it.
  // The cursor itself is never moved: it stays exactly on the fingertip.
  _dockMagnet(el, p) {
    const dock = this.doc.querySelector('.dock');
    if (!dock) return el;
    const d = dock.getBoundingClientRect();
    if (p.x < d.left - 16 || p.x > d.right + 16 || p.y < d.top - DOCK_REACH || p.y > d.bottom + 40) return el;
    if (el && el.closest('.panel, .settings, .head, .onboard')) return el;     // never steal from a panel
    const hit = this.doc.elementFromPoint(Math.max(d.left + 2, Math.min(d.right - 2, p.x)), d.top + d.height / 2);
    return hit && hit.closest('.dock') ? hit : el;
  }

  // Long panels (Layers/Maestro, Settings) scroll when you point at their top or bottom edge.
  _edgeScroll(el, p) {
    for (let n = el; n && n !== this.doc.body; n = n.parentElement) {
      const oy = this.win.getComputedStyle(n).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 2) {
        const b = n.getBoundingClientRect();
        if (p.y > b.bottom - EDGE && n.scrollTop < n.scrollHeight - n.clientHeight) { n.scrollTop += SCROLL_PX; return true; }
        if (p.y < b.top + EDGE && n.scrollTop > 0) { n.scrollTop -= SCROLL_PX; return true; }
        return false;
      }
    }
    return false;
  }

  _box(el) {
    const b = el.getBoundingClientRect(), s = this.s;
    return { x: b.left * s, y: b.top * s, w: b.width * s, h: b.height * s };
  }

  _label(el) {
    const t = el && (el.getAttribute('aria-label') || el.title || el.textContent || '');
    return t.replace(/\s+/g, ' ').replace(/\s*\(.*\)\s*$/, '').replace(/ marker$/i, '').trim().slice(0, 28);
  }

  _activate(el, p) {
    this.clicks++;
    if (el.tagName === 'SELECT') return this._openPicker(el);
    if (el.type === 'range') { this.grab = el; return this._scrub(el, p.x); }
    if (el.type === 'text') return el.focus();
    el.click();
  }

  _scrub(el, ix) {
    const b = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (ix - b.left) / b.width));
    const min = +el.min || 0, max = +el.max || 100, step = +el.step || 1;
    const v = Math.round((min + frac * (max - min)) / step) * step;
    if (String(v) !== el.value) { el.value = v; el.dispatchEvent(new this.win.Event('input', { bubbles: true })); }
  }

  // Native <select> popups can't be opened from script, so show our own big option list.
  _openPicker(sel) {
    const d = this.doc;
    this._closePicker();
    const wrap = d.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center';
    const box = d.createElement('div');
    box.style.cssText = 'background:#fff;border-radius:12px;padding:14px;display:grid;grid-template-columns:repeat(2,minmax(220px,1fr));gap:8px;max-width:90%;box-shadow:0 12px 40px rgba(0,0,0,.3)';
    const mk = (label, on, fn, extra = '') => {
      const b = d.createElement('button');
      b.textContent = label;
      b.style.cssText = `font:500 15px Inter,system-ui,sans-serif;padding:12px 14px;border-radius:12px;border:1px solid #ddd;text-align:left;cursor:pointer;background:${on ? '#111' : '#fff'};color:${on ? '#fff' : '#111'};${extra}`;
      b.addEventListener('click', fn); box.appendChild(b);
    };
    for (const o of sel.options) mk(o.textContent, o.value === sel.value, () => {
      sel.value = o.value; sel.dispatchEvent(new this.win.Event('change', { bubbles: true })); this._closePicker();
    });
    mk('Cancel', false, () => this._closePicker(), 'grid-column:1/-1;text-align:center;color:#666');
    wrap.appendChild(box); d.body.appendChild(wrap); this._pickerEl = wrap;
  }
  _closePicker() { this._pickerEl?.remove(); this._pickerEl = null; }
}
