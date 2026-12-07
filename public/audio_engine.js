// Motor Acústico Propio para Tercera Edad (390 Hz - 880 Hz) + Voz Nativa en Español ($0)
window.ElenaAudio = (function () {
  let speechEnabled = true;
  let alarmLoopTimer = null;
  let activeCtx = null;

  // Perfiles calibrados para presbiacusia (evitan tonos agudos > 2.5 kHz que se pierden con la edad)
  const TONES = {
    amable: {
      label: 'Campana Hogar Amable',
      desc: 'Gas, luz, agua y pre-avisos',
      wave: 'sine',
      notes: [392.0, 493.88, 587.33],
      step: 0.18,
      dur: 0.36,
      vol: 0.18
    },
    medicina: {
      label: 'Melodía de Medicina',
      desc: 'Pastillas y citas de hospital',
      wave: 'sine',
      notes: [523.25, 659.25, 523.25, 783.99],
      step: 0.16,
      dur: 0.32,
      vol: 0.20
    },
    alarma: {
      label: 'Alarma Persistente Clara',
      desc: 'Mensaje sin contestar (firme y cálida)',
      wave: 'triangle',
      notes: [440.0, 554.37, 440.0, 554.37, 659.25],
      step: 0.20,
      dur: 0.30,
      vol: 0.24
    },
    social: {
      label: 'Timbre Social Alegre',
      desc: 'Respuestas de amigas y familia',
      wave: 'sine',
      notes: [440.0, 523.25, 659.25, 880.0],
      step: 0.14,
      dur: 0.28,
      vol: 0.16
    }
  };

  function playTone(profile = 'amable', volumeMultiplier = 1.0) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!activeCtx) activeCtx = new AudioCtx();
      if (activeCtx.state === 'suspended') activeCtx.resume();

      const now = activeCtx.currentTime;
      const p = TONES[profile] || TONES.amable;
      p.notes.forEach((freq, idx) => {
        const osc = activeCtx.createOscillator();
        const gain = activeCtx.createGain();
        osc.type = p.wave;
        osc.frequency.setValueAtTime(freq, now + idx * p.step);
        const targetVol = Math.min(0.4, p.vol * volumeMultiplier);
        gain.gain.setValueAtTime(0.001, now + idx * p.step);
        gain.gain.exponentialRampToValueAtTime(targetVol, now + idx * p.step + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * p.step + p.dur);
        osc.connect(gain);
        gain.connect(activeCtx.destination);
        osc.start(now + idx * p.step);
        osc.stop(now + idx * p.step + p.dur + 0.03);
      });

      if (navigator.vibrate) {
        navigator.vibrate(profile === 'alarma' ? [300, 150, 300, 150, 450] : [180, 100, 180]);
      }
    } catch (e) {}
  }

  function startProgressiveAlarm(toneProfile = 'alarma') {
    stopAlarm();
    let step = 0;
    const playStep = () => {
      step += 1;
      const mult = Math.min(1.6, 0.7 + step * 0.25);
      playTone(toneProfile || 'alarma', mult);
    };
    playStep();
    alarmLoopTimer = setInterval(playStep, 4500);
  }

  function stopAlarm() {
    if (alarmLoopTimer) {
      clearInterval(alarmLoopTimer);
      alarmLoopTimer = null;
    }
  }

  function speak(text) {
    if (!speechEnabled || !('speechSynthesis' in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const targetLang = (window.ElenaI18n && window.ElenaI18n.getSpeechLang()) || 'es-ES';
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = targetLang;
      utter.rate = 0.93;
      utter.pitch = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const short = targetLang.slice(0, 2).toLowerCase();
      const matchVoice = voices.find(v => v.lang && v.lang.toLowerCase().startsWith(short));
      if (matchVoice) utter.voice = matchVoice;
      window.speechSynthesis.speak(utter);
    } catch (e) {}
  }

  function listenOnce(onResult, onStateChange) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      if (onStateChange) onStateChange('unsupported');
      return false;
    }
    const rec = new Rec();
    rec.lang = (window.ElenaI18n && window.ElenaI18n.getSpeechLang()) || 'es-ES';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    if (onStateChange) onStateChange('listening');
    rec.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      if (onStateChange) onStateChange('idle');
      if (onResult) onResult(transcript);
    };
    rec.onerror = () => {
      if (onStateChange) onStateChange('idle');
    };
    rec.onend = () => {
      if (onStateChange) onStateChange('idle');
    };
    rec.start();
    return true;
  }

  function setSpeechEnabled(val) {
    speechEnabled = Boolean(val);
    if (!speechEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  return {
    TONES,
    playTone,
    startProgressiveAlarm,
    stopAlarm,
    speak,
    listenOnce,
    setSpeechEnabled,
    isSpeechEnabled: () => speechEnabled
  };
})();
