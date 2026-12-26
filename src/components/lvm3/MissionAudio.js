/**
 * Optional synthesized Web Audio mission-control sound feedback & voice announcements.
 * Respects browser autoplay restrictions, mute, volume, and voice toggle.
 */

export function createMissionAudio() {
  let muted = true;
  let voiceEnabled = false;
  let volume = 0.5;
  let ctx = null;

  const ensureCtx = () => {
    if (muted || typeof window === 'undefined') return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  };

  const playBeep = (freq = 640, duration = 0.14, gainScale = 0.16) => {
    const ac = ensureCtx();
    if (!ac) return;
    try {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      gain.gain.setValueAtTime(0.001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(volume * gainScale, ac.currentTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + duration + 0.02);
    } catch {
      // ignore blocked audio
    }
  };

  const playRumble = () => {
    const ac = ensureCtx();
    if (!ac) return;
    try {
      const len = Math.floor(ac.sampleRate * 0.9);
      const buffer = ac.createBuffer(1, len, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 140;
      const gain = ac.createGain();
      gain.gain.value = volume * 0.24;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      src.start();
    } catch {
      // ignore
    }
  };

  const speak = (text) => {
    if (muted || !voiceEnabled || typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.volume = volume;
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  return {
    setMuted(m) {
      muted = Boolean(m);
      if (muted && typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, Number(v) || 0));
    },
    setVoiceEnabled(v) {
      voiceEnabled = Boolean(v);
    },
    onEvent(evt) {
      if (!evt || muted) return;
      if (evt.id === 'liftoff') {
        playRumble();
        speak('Liftoff. Normal thrust on both S200 boosters.');
      } else if (evt.kind === 'separation') {
        playBeep(760, 0.16, 0.18);
        speak(evt.banner.toLowerCase());
      } else if (evt.id === 'mission-complete') {
        playBeep(523.25, 0.14, 0.15);
        setTimeout(() => playBeep(659.25, 0.18, 0.16), 140);
        setTimeout(() => playBeep(783.99, 0.28, 0.18), 300);
        speak('Mission completed. Satellite deployed.');
      } else {
        playBeep(580, 0.11, 0.12);
      }
    },
    dispose() {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      ctx?.close?.().catch(() => {});
      ctx = null;
    },
  };
}
