import * as Tone from 'tone';
import { INSTRUMENTS, STEPS_PER_BAR, midiToName } from './music.js';

const fileName = n => n.replace('#', 's') + '.mp3';

export class Audio {
  constructor() {
    this.samplers = {};
    this.channels = {};
    this.part = null;
    this.ready = false;
    this.started = false;
    this.recorder = null;
  }

  async init(onProgress) {
    const reverb = new Tone.Reverb({ decay: 2.4, wet: 0.18 }).toDestination();
    this.reverb = reverb;
    this.master = new Tone.Volume(-4).connect(reverb);
    let loaded = 0;
    await Promise.all(INSTRUMENTS.map(inst => new Promise(resolve => {
      const ch = new Tone.Channel({ volume: inst.gain }).connect(this.master);
      const urls = Object.fromEntries(inst.notes.map(n => [n, fileName(n)]));
      const s = new Tone.Sampler({
        urls, baseUrl: `${import.meta.env.BASE_URL}samples/${inst.folder}/`, release: inst.release,
        onload: () => { loaded++; onProgress && onProgress(loaded / INSTRUMENTS.length); resolve(); },
        onerror: () => { loaded++; resolve(); },
      }).connect(ch);
      this.samplers[inst.id] = s;
      this.channels[inst.id] = ch;
    })));
    this.ready = true;
  }

  async unlock() {
    if (this.started) return;
    await Tone.start();
    this.started = true;
  }

  setTempo(bpm) { Tone.getTransport().bpm.value = bpm; }

  setLoop(bars) {
    const t = Tone.getTransport();
    t.loop = true; t.loopStart = 0; t.loopEnd = `${bars}m`;
  }

  schedule(notes) {
    if (this.part) { this.part.dispose(); this.part = null; }
    const tick16 = Tone.getTransport().PPQ / 4;
    const events = notes.map(n => ({
      time: `${n.step * tick16}i`, dur: `${Math.max(1, n.len) * tick16}i`,
      pitch: n.pitch, vel: n.vel, inst: n.inst,
    }));
    this.part = new Tone.Part((time, e) => {
      const s = this.samplers[e.inst];
      if (s && s.loaded) s.triggerAttackRelease(midiToName(e.pitch), e.dur, time, e.vel);
    }, events).start(0);
  }

  preview(instId, pitch, vel = 0.6) {
    const s = this.samplers[instId];
    if (this.started && s && s.loaded) s.triggerAttackRelease(midiToName(pitch), '8n', undefined, vel);
  }

  play() { Tone.getTransport().start('+0.05'); }
  pause() { Tone.getTransport().pause(); }
  stop() { Tone.getTransport().stop(); }
  get playing() { return Tone.getTransport().state === 'started'; }

  // 0..1 position of the playhead in the loop
  progress(bars) {
    const t = Tone.getTransport();
    const loopTicks = bars * STEPS_PER_BAR * (t.PPQ / 4);
    return (t.ticks % loopTicks) / loopTicks;
  }

  setMute(id, m) { this.channels[id].mute = m; }
  setSolo(id, s) { this.channels[id].solo = s; }

  // Record exactly one loop and hand back an audio blob.
  async recordLoop(bars) {
    const rec = new Tone.Recorder();
    this.reverb.connect(rec);
    const t = Tone.getTransport();
    t.stop();
    rec.start();
    t.start('+0.05');
    const secs = Tone.Time(`${bars}m`).toSeconds() + 2.2;
    await new Promise(r => setTimeout(r, secs * 1000));
    t.stop();
    const blob = await rec.stop();
    this.reverb.disconnect(rec); rec.dispose();
    return blob;
  }
}
