// A hand-made-looking example doodle, generated from simple shape functions.
const line = (id, inst, x0, x1, fy, fw, n = 320) => ({
  id, inst,
  points: Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const x = x0 + (x1 - x0) * t;
    return { x, y: fy(t, x), w: fw(t, x) };
  }),
});
const wobble = (t, k = 1) => Math.sin(t * 23.1 * k) * 0.0015 + Math.sin(t * 7.3) * 0.002; // a little hand texture
const tri = v => (2 / Math.PI) * Math.asin(Math.sin(v)); // zigzag wave

export function demoStrokes() {
  return [
    // strings: soft, long, slowly rising pad
    line('demo-strings', 'strings', 0.0, 0.995, t => 0.62 - 0.18 * Math.sin(t * Math.PI) + wobble(t), () => 3.2),
    // bass: low and steady, steps down every two bars
    line('demo-bass', 'bass', 0.0, 0.245, t => 0.72 + wobble(t, 2), () => 9),
    line('demo-bass2', 'bass', 0.255, 0.495, t => 0.78 + wobble(t, 2), () => 9),
    line('demo-bass3', 'bass', 0.505, 0.745, t => 0.66 + wobble(t, 2), () => 9),
    line('demo-bass4', 'bass', 0.755, 0.995, t => 0.72 + wobble(t, 2), () => 10),
    // piano: calm, gently waving middle line
    line('demo-piano', 'piano', 0.0, 0.995, t => 0.55 + 0.09 * Math.sin(t * Math.PI * 4) + wobble(t), () => 5.5),
    // flute: a melody that climbs, sings, gets playful, then comes home
    line('demo-flute', 'flute', 0.12, 0.98, (t, x) => {
      let y = 0.62 - 0.38 * Math.sin(Math.min(1, t * 1.6) * Math.PI / 2);
      if (t > 0.55 && t < 0.75) y += 0.06 * tri((t - 0.55) * Math.PI * 22);
      if (t >= 0.75) y = 0.24 + (t - 0.75) * 1.2;
      return y + wobble(t);
    }, t => 5 + 5 * Math.sin(t * Math.PI), 420),
    // guitar: busy zigzag strum in the second half
    line('demo-guitar', 'guitar', 0.5, 0.74, t => 0.45 + 0.05 * tri(t * Math.PI * 16) + wobble(t), () => 6.5, 300),
  ];
}
