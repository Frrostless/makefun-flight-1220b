// audio.js — synthesized sound only: engine drone tied to throttle, wind rush tied to
// airspeed, ring chimes, warning beeps and a touchdown thump. WebAudio oscillators and
// filtered noise; no audio files, nothing loaded from anywhere.

export function createFlightAudio() {
  return {
    context: null, engineOscillator: null, engineGain: null,
    windSource: null, windGain: null, windFilter: null, muted: false,
  };
}

export function startAudioOnFirstGesture(audio) {
  if (audio.context) { audio.context.resume(); return; }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  const ctx = new AudioCtor();
  audio.context = ctx;

  // Engine: two detuned sawtooths through a low-pass, pitch follows the throttle.
  const engineGain = ctx.createGain(); engineGain.gain.value = 0.0;
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
  const oscA = ctx.createOscillator(); oscA.type = 'sawtooth'; oscA.frequency.value = 62;
  const oscB = ctx.createOscillator(); oscB.type = 'square'; oscB.frequency.value = 31;
  const gainB = ctx.createGain(); gainB.gain.value = 0.5;
  oscA.connect(engineFilter); oscB.connect(gainB); gainB.connect(engineFilter);
  engineFilter.connect(engineGain); engineGain.connect(ctx.destination);
  oscA.start(); oscB.start();
  audio.engineOscillator = oscA; audio.engineOscillatorB = oscB;
  audio.engineGain = engineGain; audio.engineFilter = engineFilter;

  // Wind: looping white-noise buffer, brightness and volume follow airspeed.
  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const windSource = ctx.createBufferSource();
  windSource.buffer = noiseBuffer; windSource.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass'; windFilter.frequency.value = 700; windFilter.Q.value = 0.6;
  const windGain = ctx.createGain(); windGain.gain.value = 0.0;
  windSource.connect(windFilter); windFilter.connect(windGain); windGain.connect(ctx.destination);
  windSource.start();
  audio.windSource = windSource; audio.windGain = windGain; audio.windFilter = windFilter;
}

export function updateEngineAndWind(audio, throttle, speedKnots, stalled) {
  if (!audio.context) return;
  const t = audio.context.currentTime;
  const master = audio.muted ? 0 : 1;
  const rpm = 52 + throttle * 118 + (stalled ? Math.sin(t * 31) * 7 : 0);
  audio.engineOscillator.frequency.setTargetAtTime(rpm, t, 0.08);
  audio.engineOscillatorB.frequency.setTargetAtTime(rpm / 2, t, 0.08);
  audio.engineFilter.frequency.setTargetAtTime(320 + throttle * 900, t, 0.1);
  audio.engineGain.gain.setTargetAtTime(master * (0.028 + throttle * 0.05), t, 0.12);
  const wind = Math.max(0, (speedKnots - 70) / 260);
  audio.windGain.gain.setTargetAtTime(master * wind * 0.11, t, 0.15);
  audio.windFilter.frequency.setTargetAtTime(480 + wind * 1500, t, 0.15);
}

function tone(audio, frequency, startOffset, duration, type, volume) {
  if (!audio.context || audio.muted) return;
  const ctx = audio.context;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + startOffset;
  osc.type = type; osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0008, start + duration);
  osc.connect(gain); gain.connect(ctx.destination);
  osc.start(start); osc.stop(start + duration + 0.05);
}

export function playRingChime(audio, centreBonus) {
  tone(audio, 880, 0, 0.32, 'sine', 0.16);
  tone(audio, 1318, 0.09, 0.4, 'sine', 0.14);
  if (centreBonus > 260) tone(audio, 1760, 0.18, 0.5, 'sine', 0.12); // dead-centre flourish
}
export function playMissBuzz(audio) {
  tone(audio, 196, 0, 0.28, 'square', 0.05);
  tone(audio, 147, 0.1, 0.34, 'square', 0.05);
}
export function playWarningBeep(audio) {
  tone(audio, 1046, 0, 0.11, 'square', 0.045);
  tone(audio, 1046, 0.16, 0.11, 'square', 0.045);
}
export function playTouchdownThump(audio, firmness) {
  tone(audio, 64, 0, 0.4, 'sine', 0.22 + firmness * 0.2);
  tone(audio, 1180, 0.02, 0.16, 'triangle', 0.05); // tyre chirp
}
export function playScrapeClatter(audio) {
  tone(audio, 240, 0, 0.09, 'sawtooth', 0.07);
  tone(audio, 171, 0.05, 0.12, 'sawtooth', 0.06);
}
export function toggleMute(audio) {
  audio.muted = !audio.muted;
  return audio.muted;
}
