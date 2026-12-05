const MUTE_KEY = 'lunchrush-muted-v1';
const MUSIC_VOLUME = 0.44;
const phrases = {
  rice: [[0, 440, 0.085, 'triangle', 0.12], [0.016, 659, 0.055, 'sine', 0.055]],
  soup: [[0, 370, 0.100, 'sine', 0.14], [0.028, 510, 0.072, 'triangle', 0.075]],
  side: [[0, 638, 0.065, 'triangle', 0.10], [0.028, 844, 0.080, 'square', 0.032]],
  land: [[0, 280, 0.048, 'sine', 0.046]],
  tray: [[0, 523, 0.12, 'triangle', 0.15], [0.075, 659, 0.13, 'triangle', 0.14], [0.15, 784, 0.18, 'triangle', 0.15]],
  combo: [[0, 659, 0.11, 'triangle', 0.16], [0.07, 784, 0.12, 'triangle', 0.16], [0.14, 988, 0.15, 'triangle', 0.16], [0.22, 1047, 0.25, 'triangle', 0.18]],
  overflow: [[0, 311, 0.15, 'triangle', 0.17], [0.095, 220, 0.22, 'triangle', 0.14]],
  visitor: [[0, 262, 0.14, 'triangle', 0.19], [0.083, 349, 0.12, 'triangle', 0.09], [0.17, 523, 0.23, 'triangle', 0.17]],
  finish: [[0, 784, 0.13, 'triangle', 0.16], [0.08, 659, 0.14, 'triangle', 0.14], [0.16, 587, 0.14, 'triangle', 0.13], [0.245, 523, 0.34, 'triangle', 0.19]],
  victory: [[0, 523, 0.13, 'triangle', 0.17], [0.08, 659, 0.14, 'triangle', 0.15], [0.16, 784, 0.16, 'triangle', 0.15], [0.255, 1047, 0.42, 'triangle', 0.19], [0.255, 784, 0.35, 'sine', 0.11], [0.255, 659, 0.34, 'sine', 0.09]],
};

export class LunchAudio {
  constructor(musicUrl) {
    this.musicUrl = musicUrl;
    this.context = null;
    this.musicGain = null;
    this.bufferPromise = null;
    this.source = null;
    this.startedAt = 0;
    this.offset = 0;
    this.request = 0;
    this.notes = new Map();
    this.muted = false;
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      // Use the in-page setting if browser storage is unavailable.
    }
  }

  async start(reset = false) {
    if (reset) this.stop();
    if (this.muted || this.source) return;
    const request = ++this.request;

    try {
      if (!this.context) {
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Context) return;
        const context = new Context();
        const musicGain = context.createGain();
        musicGain.gain.value = MUSIC_VOLUME;
        musicGain.connect(context.destination);
        this.context = context;
        this.musicGain = musicGain;
      }

      const { context } = this;
      if (context.state !== 'running') await context.resume();
      if (request !== this.request) return;
      this.bufferPromise ??= this.loadMusic(context).catch(error => {
        this.bufferPromise = null;
        throw error;
      });
      const buffer = await this.bufferPromise;
      if (request !== this.request || context.state !== 'running') return;

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopEnd = buffer.duration;
      source.connect(this.musicGain);
      this.startedAt = context.currentTime;
      source.start(this.startedAt, this.offset % buffer.duration);
      this.source = source;
    } catch {
      // Context and decoding failures must not interrupt the game.
    }
  }

  async loadMusic(context) {
    const response = await fetch(this.musicUrl);
    if (!response.ok) throw new Error(`Unable to load music (${response.status})`);
    return context.decodeAudioData(await response.arrayBuffer());
  }

  stop(remember = false) {
    this.request++;
    if (this.source) {
      if (remember) {
        const played = this.context.currentTime - this.startedAt;
        this.offset = (this.offset + played) % this.source.buffer.duration;
      }
      this.source.stop();
      this.source.disconnect();
      this.source = null;
    }
    if (!remember) this.offset = 0;
    for (const [note, gain] of this.notes) {
      note.onended = null;
      note.stop();
      note.disconnect();
      gain.disconnect();
    }
    this.notes.clear();
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) this.stop(true);
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // The buttons stay synchronized in this page without storage.
    }
  }

  effect(name) {
    const { context } = this;
    if (this.muted || context?.state !== 'running') return;
    const phrase = phrases[name];
    if (!phrase) return;

    const initial = context.currentTime + 0.005;
    try {
      for (const [delay, frequency, length, type, volume] of phrase) {
        const start = initial + delay;
        const end = start + length;
        const note = context.createOscillator();
        const gain = context.createGain();
        note.type = type;
        note.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        note.connect(gain);
        gain.connect(context.destination);
        note.onended = () => {
          note.disconnect();
          gain.disconnect();
          this.notes.delete(note);
        };
        note.start(start);
        this.notes.set(note, gain);
        note.stop(end);
      }
    } catch {
      // An unavailable effects device must not interrupt the game.
    }
  }
}
