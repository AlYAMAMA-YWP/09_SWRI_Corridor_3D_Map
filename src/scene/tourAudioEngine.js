/**
 * Executive Documentary Audio Engine
 * Provides:
 * 1) createAmbientBed(): subtle low-pass filtered architectural chord pad via Web Audio API.
 * 2) playBroadcastVoice(): crisp broadcast clarity EQ + compressor over HTMLAudioElement with safe fallback.
 */

let sharedCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

const CHORD_FREQS = [
  [146.83, 220.00, 293.66, 369.99], // D major 9 warm pad
  [110.00, 164.81, 220.00, 277.18], // A major
  [123.47, 185.00, 246.94, 293.66], // Bm7
  [98.00,  146.83, 196.00, 246.94], // G major 7
];

export function createAmbientBed() {
  let active = false;
  let muted = false;
  let masterGain = null;
  let lowpass = null;
  let oscs = [];
  let chordTimer = null;
  let chordIdx = 0;

  const stop = () => {
    active = false;
    if (chordTimer) {
      clearInterval(chordTimer);
      chordTimer = null;
    }
    const ctx = sharedCtx;
    if (masterGain && ctx) {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0, now, 0.25);
      } catch {}
    }
    const oldOscs = oscs;
    oscs = [];
    setTimeout(() => {
      oldOscs.forEach((o) => {
        try { o.stop(); o.disconnect(); } catch {}
      });
    }, 600);
    masterGain = null;
    lowpass = null;
  };

  const applyChord = (freqs, ctx) => {
    const now = ctx.currentTime;
    oscs.forEach((osc, i) => {
      const f = freqs[i % freqs.length];
      try {
        osc.frequency.cancelScheduledValues(now);
        osc.frequency.linearRampToValueAtTime(f, now + 2.2);
      } catch {}
    });
  };

  const start = () => {
    if (active) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    try {
      active = true;
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(680, ctx.currentTime);
      lowpass.Q.setValueAtTime(0.7, ctx.currentTime);

      lowpass.connect(masterGain);
      masterGain.connect(ctx.destination);

      chordIdx = 0;
      const initFreqs = CHORD_FREQS[0];
      oscs = initFreqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, ctx.currentTime);
        const voiceGain = ctx.createGain();
        voiceGain.gain.setValueAtTime(idx === 0 ? 0.42 : 0.22, ctx.currentTime);
        osc.connect(voiceGain);
        voiceGain.connect(lowpass);
        osc.start();
        return osc;
      });

      const targetVol = muted ? 0.0001 : 0.028;
      masterGain.gain.linearRampToValueAtTime(targetVol, ctx.currentTime + 1.6);

      chordTimer = setInterval(() => {
        if (!active || !sharedCtx) return;
        chordIdx = (chordIdx + 1) % CHORD_FREQS.length;
        applyChord(CHORD_FREQS[chordIdx], sharedCtx);
      }, 5200);
    } catch {
      stop();
    }
  };

  const setMuted = (nextMuted) => {
    muted = Boolean(nextMuted);
    const ctx = sharedCtx;
    if (masterGain && ctx && active) {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.linearRampToValueAtTime(muted ? 0.0001 : 0.028, now + 0.35);
      } catch {}
    }
  };

  return { start, stop, setMuted };
}

export function playBroadcastVoice(url, { onStart, onEnd, onError } = {}) {
  let stopped = false;
  let sourceNode = null;
  const audio = new Audio(url);
  audio.crossOrigin = 'anonymous';

  const cleanupNodes = () => {
    if (sourceNode) {
      try { sourceNode.disconnect(); } catch {}
      sourceNode = null;
    }
  };

  const stop = () => {
    stopped = true;
    audio.onended = null;
    audio.onerror = null;
    try { audio.pause(); } catch {}
    cleanupNodes();
  };

  audio.onended = () => {
    cleanupNodes();
    if (!stopped && onEnd) onEnd();
  };
  audio.onerror = () => {
    cleanupNodes();
    if (!stopped && onError) onError();
  };

  // Optional subtle broadcast clarity EQ + compressor; never blocks direct HTMLAudio playback
  try {
    const ctx = getAudioContext();
    if (ctx) {
      sourceNode = ctx.createMediaElementSource(audio);
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 160;
      lowShelf.gain.value = 2.0;

      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.value = 3000;
      highShelf.gain.value = 2.5;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 2.6;
      comp.attack.value = 0.008;
      comp.release.value = 0.18;

      sourceNode.connect(lowShelf);
      lowShelf.connect(highShelf);
      highShelf.connect(comp);
      comp.connect(ctx.destination);
    }
  } catch {
    cleanupNodes();
  }

  const p = audio.play();
  if (p && typeof p.then === 'function') {
    p.then(() => {
      if (!stopped && onStart) onStart();
    }).catch(() => {
      cleanupNodes();
      if (!stopped && onError) onError();
    });
  }

  return { stop };
}
