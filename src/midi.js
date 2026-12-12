// Minimal Standard MIDI File (type 1) writer, so a doodle can leave the app
// and open in any music studio (Riffle, GarageBand, Ableton, FL Studio...).
import { INSTRUMENTS } from './music.js';

const PPQ = 480;
const GM = { flute: 73, guitar: 25, piano: 0, strings: 42, bass: 33 };

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
const str = s => [...s].map(c => c.charCodeAt(0));
const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = n => [(n >> 8) & 255, n & 255];

function track(events) {
  const body = [];
  let last = 0;
  events.sort((a, b) => a.t - b.t || a.order - b.order);
  for (const e of events) { body.push(...vlq(e.t - last), ...e.data); last = e.t; }
  body.push(0, 0xff, 0x2f, 0);
  return [...str('MTrk'), ...u32(body.length), ...body];
}

export function notesToMidi(notes, bpm) {
  const tick16 = PPQ / 4;
  const tracks = [];
  const tempo = Math.round(60000000 / bpm);
  tracks.push(track([
    { t: 0, order: 0, data: [0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255] },
    { t: 0, order: 1, data: [0xff, 0x58, 4, 4, 2, 24, 8] },
  ]));
  INSTRUMENTS.forEach((inst, i) => {
    const mine = notes.filter(n => n.inst === inst.id);
    if (!mine.length) return;
    const ch = i;
    const ev = [
      { t: 0, order: 0, data: [0xff, 0x03, ...vlq(inst.name.length), ...str(inst.name)] },
      { t: 0, order: 1, data: [0xc0 | ch, GM[inst.id]] },
    ];
    for (const n of mine) {
      const v = Math.max(1, Math.round(n.vel * 127));
      ev.push({ t: n.step * tick16, order: 3, data: [0x90 | ch, n.pitch, v] });
      ev.push({ t: (n.step + n.len) * tick16 - 1, order: 2, data: [0x80 | ch, n.pitch, 0] });
    }
    tracks.push(track(ev));
  });
  const header = [...str('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(PPQ)];
  return new Uint8Array([...header, ...tracks.flat()]);
}
