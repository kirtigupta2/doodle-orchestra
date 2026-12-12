// Detects a "tap" = the thumb tip briefly touching the index tip, from the ratio
// (thumb-tip to index-tip distance) / (palm length).
//
// Real hands do not rest wide open. A loosely curled hand rests with the thumb already close to the
// index finger (ratio ~0.3-0.4), so a fixed "closer than X" threshold stays true forever and no new
// tap is ever seen. Instead a tap is a quick DIP below the hand's own recent resting level that
// comes back up again:
//   - resting level = median ratio of the last ENV_SECONDS (a short dip barely moves it),
//   - a dip starts when the ratio is under DIP_REL x that level (and under DIP_CAP) for 2 frames,
//   - it is a tap when the ratio comes back up within MAX_DIP seconds. A hand that goes down and
//     stays down is just relaxing, not tapping, and gives nothing.
export const ENV_SECONDS = 1.2, DIP_REL = 0.68, DIP_CAP = 0.45, BACK_REL = 1.15, MAX_DIP = 0.6, MIN_GAP = 0.12;

export class PinchDetector {
  constructor() { this.reset(); }
  reset() { this.h = []; this.state = 'rest'; this.low = 0; this.firstLow = 0; this.dipStart = 0; this.lastTap = -9; this.env = 1; this.dipTh = DIP_CAP; this.inDip = false; this.tapSince = 0; }
  /** t seconds, r ratio. Returns true on the frame a tap is recognised (this.tapSince = when its dip began). */
  push(t, r) {
    this.h.push({ t, r });
    while (this.h.length && t - this.h[0].t > ENV_SECONDS) this.h.shift();
    const sorted = this.h.map(e => e.r).sort((a, b) => a - b);
    if (this.state !== 'dip') this.env = sorted[sorted.length >> 1];      // the level does not follow a dip
    this.dipTh = Math.min(DIP_CAP, DIP_REL * this.env);
    const back = Math.min(0.55, BACK_REL * this.dipTh);
    this.inDip = r < this.dipTh;
    if (this.state === 'rest') {
      if (r < this.dipTh) { if (this.low === 0) this.firstLow = t; this.low++; } else this.low = 0;
      if (this.low >= 2) { this.state = 'dip'; this.dipStart = this.firstLow; this.low = 0; }
      return false;
    }
    if (this.state === 'dip') {
      if (r >= back) {
        this.state = 'rest';
        if (t - this.dipStart <= MAX_DIP && t - this.lastTap > MIN_GAP) { this.lastTap = t; this.tapSince = this.dipStart; return true; }
        return false;
      }
      if (t - this.dipStart > MAX_DIP) this.state = 'settled';
      return false;
    }
    // 'settled': the hand relaxed to a lower resting pose. Once the window has filled with the new level
    // (or the hand comes back up) carry on from there.
    if (r >= back || t - this.dipStart > ENV_SECONDS + MAX_DIP) this.state = 'rest';
    return false;
  }
}
