/**
 * 《山河之旅》轻量级 Web Audio 合成音效模块
 * 完整适配 iPhone iOS Safari：首次触控解锁 + 锁屏/来电切后台 'interrupted' 状态自动恢复
 */
(function (global) {
  'use strict';

  let ctx = null;
  let muted = false;
  let unlocked = false;

  function ensureCtx() {
    if (muted) return null;
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch (_) {
        return null;
      }
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function unlockIOSAudio() {
    if (muted) return;
    const ac = ensureCtx();
    if (!ac) return;
    try {
      const p = ac.resume();
      const playSilent = () => {
        try {
          const buf = ac.createBuffer(1, 1, 22050);
          const src = ac.createBufferSource();
          src.buffer = buf;
          src.connect(ac.destination);
          src.start(0);
        } catch (_) {}
        if (ac.state === 'running' && !unlocked) {
          unlocked = true;
          ['touchstart', 'touchend', 'click'].forEach((evName) => {
            window.removeEventListener(evName, unlockIOSAudio);
          });
        }
      };
      if (p && typeof p.then === 'function') {
        p.then(playSilent).catch(() => {});
      } else {
        playSilent();
      }
    } catch (_) {}
  }

  if (typeof window !== 'undefined') {
    ['touchstart', 'touchend', 'click'].forEach((evName) => {
      window.addEventListener(evName, unlockIOSAudio, { passive: true });
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && ctx && !muted) {
          if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
            ctx.resume().catch(() => {});
          }
        }
      });
    }
  }

  function playTone(freq, duration, type, gainVal, delaySec) {
    const ac = ensureCtx();
    if (!ac) return;
    const start = ac.currentTime + (delaySec || 0);
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainVal || 0.12, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  const SoundFX = {
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    diceRoll() {
      const freqs = [320, 440, 380, 520, 470, 620];
      freqs.forEach((f, idx) => {
        playTone(f, 0.055, 'sine', 0.09, idx * 0.055);
      });
    },
    stepClick() {
      playTone(587.33, 0.08, 'triangle', 0.1, 0);
    },
    trainMove(stepsCount) {
      const n = Math.min(6, Math.max(1, stepsCount || 1));
      for (let i = 0; i < n; i++) {
        playTone(392 + i * 36, 0.11, 'triangle', 0.11, i * 0.11);
      }
    },
    checkIn() {
      const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => {
        playTone(f, 0.24, 'triangle', 0.14, i * 0.075);
      });
    },
    piggyback() {
      playTone(587.33, 0.14, 'sine', 0.12, 0);
      playTone(783.99, 0.22, 'sine', 0.13, 0.12);
    },
    victory() {
      const fanfare = [
        [523.25, 0],
        [659.25, 0.12],
        [783.99, 0.24],
        [1046.5, 0.38],
        [783.99, 0.56],
        [1046.5, 0.7]
      ];
      fanfare.forEach(([f, d]) => {
        playTone(f, 0.32, 'triangle', 0.16, d);
      });
    }
  };

  global.SoundFX = SoundFX;
})(typeof window !== 'undefined' ? window : globalThis);
