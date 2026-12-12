// Custom mood: turns a short description ("rainy night in Pune", "spooky chase")
// into a scale and, when the words suggest it, a speed. Rule-based, like Maestro:
// every scale lists the words that point to it, and the best-scoring scale wins.
// The result says which words it matched, so the choice is never a black box.

export const SCALES = [
  { id: 'majpent',  name: 'Major pentatonic', steps: [0, 2, 4, 7, 9], also: 'Raag Bhupali',
    words: ['calm', 'peace', 'gentle', 'simple', 'folk', 'child', 'kid', 'lullaby', 'pastoral', 'field', 'village', 'easy', 'light', 'soft', 'innocent', 'cute'] },
  { id: 'major',    name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11], also: 'Bilawal thaat',
    words: ['happy', 'joy', 'sunny', 'bright', 'cheer', 'celebrat', 'birthday', 'summer', 'hope', 'win', 'victory', 'smile', 'fun', 'playful', 'wedding'] },
  { id: 'minpent',  name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10],
    words: ['moody', 'cool', 'groove', 'rock', 'street', 'urban', 'attitude', 'swagger', 'rebel'] },
  { id: 'minor',    name: 'Natural minor', steps: [0, 2, 3, 5, 7, 8, 10], also: 'Asavari thaat',
    words: ['sad', 'melanchol', 'rain', 'lonely', 'alone', 'miss', 'heartbreak', 'grief', 'cry', 'tear', 'grey', 'gray', 'autumn', 'nostalg', 'memory', 'tender', 'longing', 'goodbye'] },
  { id: 'dorian',   name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10], also: 'Kafi thaat',
    words: ['jazz', 'jazzy', 'chill', 'lofi', 'lo-fi', 'cafe', 'coffee', 'smooth', 'study', 'mellow', 'laid', 'lazy'] },
  { id: 'mixo',     name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10], also: 'Khamaj thaat',
    words: ['dance', 'party', 'festival', 'road', 'trip', 'drive', 'adventure', 'bollywood', 'bhangra', 'celebration', 'carnival', 'garba'] },
  { id: 'lydian',   name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11], also: 'Raag Yaman',
    words: ['dream', 'dreamy', 'magic', 'wonder', 'fairy', 'sky', 'cloud', 'fly', 'float', 'romantic', 'love', 'evening', 'twilight', 'film', 'movie'] },
  { id: 'phrygian', name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10], also: 'Bhairavi thaat',
    words: ['spanish', 'flamenco', 'desert', 'fire', 'tension', 'warrior', 'battle', 'storm', 'intense', 'fierce'] },
  { id: 'harmmin',  name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11],
    words: ['mystery', 'mysterious', 'spooky', 'scary', 'horror', 'haunt', 'ghost', 'dark', 'villain', 'suspense', 'chase', 'thriller', 'arabic', 'egypt', 'ancient', 'epic', 'drama'] },
  { id: 'blues',    name: 'Blues', steps: [0, 3, 5, 6, 7, 10],
    words: ['blues', 'bluesy', 'soul', 'gritty', 'smoky', 'bar', 'whisky', 'whiskey', 'tired', 'weary'] },
  { id: 'whole',    name: 'Whole tone', steps: [0, 2, 4, 6, 8, 10],
    words: ['space', 'cosmic', 'galaxy', 'underwater', 'ocean', 'weird', 'strange', 'surreal', 'hypnot', 'trance', 'dizzy', 'sleep'] },
  { id: 'hirajoshi', name: 'Hirajoshi', steps: [0, 2, 3, 7, 8],
    words: ['japan', 'japanese', 'zen', 'temple', 'garden', 'bamboo', 'meditat', 'koto', 'cherry', 'sakura', 'tea'] },
  { id: 'bhairav',  name: 'Raag Bhairav', steps: [0, 1, 4, 5, 7, 8, 11],
    words: ['morning', 'sunrise', 'dawn', 'prayer', 'devotion', 'temple', 'aarti', 'bhajan', 'sacred', 'holy', 'raag', 'raga', 'indian', 'classical'] },
  { id: 'malkauns', name: 'Raag Malkauns', steps: [0, 3, 5, 8, 10],
    words: ['night', 'midnight', 'deep', 'serious', 'moon', 'stars', 'quiet', 'solemn', 'still'] },
];

// words that change speed (beats per minute)
const SPEEDS = [
  { bpm: 66,  words: ['slow', 'sleep', 'lullaby', 'lazy', 'gentle', 'meditat', 'calm', 'still', 'drift'] },
  { bpm: 84,  words: ['walk', 'stroll', 'rain', 'evening', 'mellow', 'study', 'chill'] },
  { bpm: 120, words: ['dance', 'party', 'happy', 'run', 'drive', 'festival', 'bhangra', 'garba'] },
  { bpm: 140, words: ['fast', 'chase', 'race', 'energy', 'energetic', 'battle', 'storm', 'rush', 'hurry', 'excit'] },
];

const words = text => (text.toLowerCase().match(/[a-z\-]+/g) || []);
const hits = (tokens, list) => list.filter(w => tokens.some(t => t === w || (w.length >= 4 && t.startsWith(w))));

export function interpretMood(text) {
  const tokens = words(text);
  let best = null;
  SCALES.forEach((s, order) => {
    const matched = hits(tokens, s.words);
    // earlier words in the description count a little more ("night, a bit sad" leans night)
    const score = matched.reduce((sum, w) => sum + 1 + 0.25 / (1 + tokens.findIndex(t => t.startsWith(w))), 0);
    if (score > 0 && (!best || score > best.score)) best = { scale: s, matched, score, order };
  });
  let bpm = null, speedWords = [];
  for (const sp of SPEEDS) { const m = hits(tokens, sp.words); if (m.length > speedWords.length) { bpm = sp.bpm; speedWords = m; } }
  const scale = best ? best.scale : SCALES[0];
  const label = text.trim().replace(/\s+/g, ' ').slice(0, 28) || 'Custom';
  return {
    text: text.trim(),
    name: label,
    scaleId: scale.id,
    scaleName: scale.name + (scale.also ? ` (${scale.also})` : ''),
    steps: scale.steps,
    bpm,
    matched: best ? best.matched : [],
    speedWords,
    found: !!best,
  };
}

export function explainMood(m) {
  if (!m.found) return `I didn’t recognise those words, so I used a gentle default: ${m.scaleName}. Try words like sad, night, spooky, jazzy, sunrise, party or zen.`;
  const why = `“${m.matched.slice(0, 3).join('”, “')}”`;
  const speed = m.bpm ? ` Speed set to ${m.bpm} BPM because of “${m.speedWords[0]}”.` : '';
  return `${m.scaleName}, picked from ${why}.${speed}`;
}
