// Motor Acústico Propio de Vitali: Voz Neuronal Humana Multi-Acento ($0) + Tonos 3ª Edad (390–880 Hz)
window.ElenaAudio = (function () {
  let speechEnabled = true;
  let alarmLoopTimer = null;
  let activeCtx = null;
  let currentAudio = null;
  let activeBlobUrl = null;
  let selectedVoiceId = localStorage.getItem('vitali_voice_id') || 'es-MX-DaliaNeural';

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

  function setVoiceId(id) {
    if (!id) return;
    selectedVoiceId = id;
    localStorage.setItem('vitali_voice_id', id);
  }

  function getVoiceId() {
    return selectedVoiceId;
  }

  function stopSpeaking() {
    try {
      if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        currentAudio = null;
      }
      if (activeBlobUrl) {
        URL.revokeObjectURL(activeBlobUrl);
        activeBlobUrl = null;
      }
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch (e) {}
  }

  function fallbackDeviceSpeak(text) {
    if (!('speechSynthesis' in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const targetLang = (window.ElenaI18n && window.ElenaI18n.getSpeechLang()) || 'es-ES';
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = targetLang;
      utter.rate = 0.96;
      utter.pitch = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const short = targetLang.slice(0, 2).toLowerCase();
      // Prefer premium/natural system voices if falling back
      const best = voices.find(v => v.lang && v.lang.toLowerCase().startsWith(short) && /natural|neural|google|paulina|monica|dalia|sabina/i.test(v.name))
        || voices.find(v => v.lang && v.lang.toLowerCase().startsWith(short));
      if (best) utter.voice = best;
      window.speechSynthesis.speak(utter);
    } catch (e) {}
  }

  async function speak(text, overrideVoiceId = null) {
    if (!speechEnabled || !text) return;
    stopSpeaking();
    const voiceToUse = overrideVoiceId || selectedVoiceId || 'es-MX-DaliaNeural';
    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice_id: voiceToUse })
      });
      if (!resp.ok) {
        fallbackDeviceSpeak(text);
        return;
      }
      const blob = await resp.blob();
      activeBlobUrl = URL.createObjectURL(blob);
      const audio = new Audio(activeBlobUrl);
      currentAudio = audio;
      audio.onended = () => {
        if (activeBlobUrl) {
          URL.revokeObjectURL(activeBlobUrl);
          activeBlobUrl = null;
        }
        currentAudio = null;
      };
      await audio.play();
    } catch (e) {
      fallbackDeviceSpeak(text);
    }
  }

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

  function listenOnce(onResult, onStateChange) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      if (onStateChange) onStateChange('unsupported');
      return false;
    }
    stopSpeaking();
    const rec = new Rec();
    rec.lang = selectedVoiceId.startsWith('en-') ? 'en-US' : 'es-ES';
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
    if (!speechEnabled) stopSpeaking();
  }

  return {
    TONES,
    playTone,
    startProgressiveAlarm,
    stopAlarm,
    speak,
    stopSpeaking,
    setVoiceId,
    getVoiceId,
    listenOnce,
    setSpeechEnabled,
    isSpeechEnabled: () => speechEnabled
  };
})();
