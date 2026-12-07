let appState = null;
let currentTab = 'hoy';
let calView = 'hoy';
let notifyMode = localStorage.getItem('vitali_notify_mode') || 'sonoro';
let activeAlarmTask = null;
let alarmEscalationTimeout = null;
let showNewTaskForm = false;
let selectedTemplateKey = 'otro';

function tr(key) {
  return (window.ElenaI18n && window.ElenaI18n.t(key)) || key;
}

function formatTodayLocalized() {
  const loc = (window.ElenaI18n && window.ElenaI18n.getLocale()) || 'es-ES';
  return new Date().toLocaleDateString(loc, {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });
}

function setVitaliSpeech(text, speakNow = true) {
  const el = document.getElementById('elenaSpeech');
  if (el) el.textContent = text;
  if (speakNow) window.ElenaAudio.speak(text);
}

function applyStaticTranslations() {
  const setTxt = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.textContent = tr(key);
  };
  setTxt('familyLinkBtn', 'familyBtn');
  setTxt('btnTalkLabel', 'talkBtn');
  setTxt('btnListenDayLabel', 'listenDayBtn');
  setTxt('lbl-hoy', 'navHoy');
  setTxt('lbl-llamar', 'navLlamar');
  setTxt('lbl-super', 'navSuper');
  setTxt('lbl-grupos', 'navGrupos');
  setTxt('alarmBadge', 'alarmBadge');
  setTxt('alarmBtnYes', 'yesDone');
  setTxt('alarmBtnNo', 'noDone');
  setTxt('alarmSilenceBtn', 'silenceTone');
  const langBtn = document.getElementById('langToggleBtn');
  if (langBtn && window.ElenaI18n) {
    langBtn.textContent = window.ElenaI18n.getLang().toUpperCase();
  }
  document.getElementById('todayDateLabel').textContent = formatTodayLocalized();
}

function toggleLanguage() {
  if (!window.ElenaI18n) return;
  const next = window.ElenaI18n.getLang() === 'es' ? 'en' : 'es';
  window.ElenaI18n.setLang(next);
  applyStaticTranslations();
  const s = appState.settings || {};
  const userName = s.user_name ? ', ' + s.user_name : '';
  if (s.voice_id && window.ElenaAudio) window.ElenaAudio.setVoiceId(s.voice_id);
  if (s.notify_mode) {
    notifyMode = s.notify_mode;
    const mb = document.getElementById('notifyModeBtn');
    if (mb) mb.textContent = notifyMode === 'sonoro' ? '🔊' : '💬';
  }
  const skipOb = new URLSearchParams(window.location.search).get('skipob') === '1';
  if (s.onboarding_completed === '0' && !skipOb) {
    renderOnboarding();
  } else {
    const ov = document.getElementById('onboardingOverlay');
    if (ov) ov.classList.remove('open');
    const speechEl = document.getElementById('elenaSpeech');
    if (speechEl && speechEl.textContent.includes('¡Buenos días!') && userName) {
      speechEl.textContent = '¡Hola' + userName + '! Todo listo y organizado en tu espacio personal de Vitali.';
    }
  }
  setVitaliSpeech(tr('greeting'), true);
  render();
}

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(url, opts);
  return resp.json();
}

async function loadState() {
  appState = await api('/api/state?role=mom');
  const name = (appState.settings && appState.settings.assistant_name) || 'Vitali';
  document.getElementById('assistantName').textContent = name;
  applyStaticTranslations();

  const s = appState.settings || {};
  const userName = s.user_name ? ', ' + s.user_name : '';
  if (s.notify_mode) {
    notifyMode = s.notify_mode;
    const mb = document.getElementById('notifyModeBtn');
    if (mb) mb.textContent = notifyMode === 'sonoro' ? '🔊' : '💬';
  }
  const skipOb = new URLSearchParams(window.location.search).get('skipob') === '1';
  if (s.onboarding_completed === '0' && !skipOb) {
    renderOnboarding();
  } else {
    const ov = document.getElementById('onboardingOverlay');
    if (ov) ov.classList.remove('open');
    const speechEl = document.getElementById('elenaSpeech');
    if (speechEl && speechEl.textContent.includes('¡Buenos días!') && userName) {
      speechEl.textContent = '¡Hola' + userName + '! Todo listo y organizado en tu espacio personal de Vitali.';
    }
  }

  const alarmTask = appState.tasks.find(t => t.status === 'alarma_activa');
  if (alarmTask && (!activeAlarmTask || activeAlarmTask.id !== alarmTask.id)) {
    openAlarmOverlay(alarmTask);
  } else if (!alarmTask && activeAlarmTask) {
    closeAlarmOverlay();
  }

  render();
}

function switchTab(tab) {
  currentTab = tab;
  showNewTaskForm = false;
  ['hoy', 'llamar', 'super', 'grupos'].forEach(t => {
    const el = document.getElementById('nav-' + t);
    if (el) el.classList.toggle('active', t === tab);
  });
  render();
}

function readFullDay() {
  if (!appState) return;
  const pending = appState.tasks.filter(t => t.status !== 'completado');
  const events = appState.events || [];
  let text = '';
  if (pending.length === 0) {
    text = '¡Qué bien! Hoy ya completaste todos tus pendientes.';
  } else {
    const names = pending.slice(0, 4).map(t => t.title).join(', ');
    text = `Oye, recuerda hoy que tienes pendiente: ${names}.`;
  }
  if (events.length > 0) {
    const ev = events[0];
    const yesCount = ev.rsvps.filter(r => r.status === 'si_voy').length;
    text += ` Además tienes "${ev.title}", donde ya confirmaron ${yesCount} personas.`;
  }
  window.ElenaAudio.playTone('amable');
  setVitaliSpeech(text, true);
}

function handleTalkButton() {
  const btn = document.getElementById('btnTalk');
  const lbl = document.getElementById('btnTalkLabel');
  const ok = window.ElenaAudio.listenOnce(
    (transcript) => processVoiceCommand(transcript),
    (st) => {
      if (st === 'listening') {
        btn.classList.add('listening');
        lbl.textContent = tr('listeningBtn');
      } else {
        btn.classList.remove('listening');
        lbl.textContent = tr('talkBtn');
      }
      if (st === 'unsupported') {
        const manual = prompt('Escribe tu comando de voz para Vitali (ej: "Llamar a hijo", "Llamar a médico", "¿Qué tengo hoy?"):');
        if (manual) processVoiceCommand(manual);
      }
    }
  );
  if (!ok) {
    btn.classList.remove('listening');
    lbl.textContent = tr('talkBtn');
  }
}


async function submitTypedCommand(e) {
  e.preventDefault();
  const inp = document.getElementById('directCmdInput');
  if (!inp) return;
  const val = inp.value.trim();
  if (!val) return;
  inp.value = '';
  await processVoiceCommand(val);
}

async function processVoiceCommand(raw) {
  const text = String(raw || '').trim();
  if (!text) return;
  setVitaliSpeech('Entendido, procesando: "' + text + '"...', false);
  try {
    const res = await api('/api/voice-command', 'POST', { text });
    if (res && res.spokenReply) {
      setVitaliSpeech(res.spokenReply, notifyMode === 'sonoro');
    }
    if (res && res.uiTab) {
      currentTab = res.uiTab;
      ['hoy', 'llamar', 'super', 'grupos'].forEach(t => {
        const el = document.getElementById('nav-' + t);
        if (el) el.classList.toggle('active', t === currentTab);
      });
    }
    await loadState();
    if (res && res.action === 'call_contact' && res.contact && res.contact.phone) {
      setTimeout(() => {
        const clean = res.contact.phone.replace(/[^\d+]/g, '');
        window.location.href = 'tel:' + clean;
      }, 900);
    } else if (res && res.action === 'message_contact' && res.contact) {
      setTimeout(() => {
        openQuickMessage(res.contact.name, res.contact.messaging_channel || 'whatsapp', res.contact.messaging_handle || '', res.contact.phone || '');
      }, 900);
    }
  } catch (err) {
    setVitaliSpeech('Hubo un problema de conexión al procesar tu orden. Intenta de nuevo.', notifyMode === 'sonoro');
  }
}

// Optimistic zero-latency task response
async function respondTask(taskId, answer) {
  window.ElenaAudio.playTone(answer === 'yes' ? 'amable' : 'social');
  closeAlarmOverlay();
  const res = await api(`/api/tasks/${encodeURIComponent(taskId)}/respond`, 'POST', {
    answer,
    channel: 'App'
  });
  if (res.ok) {
    setVitaliSpeech(res.spokenReply, true);
    await loadState();
  }
}

async function triggerTestAlarm(taskId) {
  await api(`/api/tasks/${encodeURIComponent(taskId)}/alarm`, 'POST');
  await loadState();
}

function openAlarmOverlay(task) {
  activeAlarmTask = task;
  document.getElementById('alarmTitle').textContent = task.title;
  document.getElementById('alarmQuestion').textContent = task.due_question;
  document.getElementById('alarmOverlay').classList.add('open');

  window.ElenaAudio.startProgressiveAlarm(task.alarm_tone || 'alarma');
  window.ElenaAudio.speak(`Recordatorio importante: ${task.due_question}`);

  clearInterval(alarmEscalationTimeout);
  let secondsLeft = 30;
  document.getElementById('alarmCountdown').textContent = tr('alarmActiveText');

  alarmEscalationTimeout = setInterval(async () => {
    secondsLeft -= 1;
    if (secondsLeft <= 0) {
      clearInterval(alarmEscalationTimeout);
      const taskId = activeAlarmTask ? activeAlarmTask.id : null;
      closeAlarmOverlay();
      if (taskId) {
        await api(`/api/tasks/${encodeURIComponent(taskId)}/silent-escalate`, 'POST');
        setVitaliSpeech('Todo tranquilo por aquí. Cuando gustes puedes revisar tus pendientes del día.', false);
        await loadState();
      }
    }
  }, 1000);
}

function closeAlarmOverlay() {
  window.ElenaAudio.stopAlarm();
  clearInterval(alarmEscalationTimeout);
  activeAlarmTask = null;
  document.getElementById('alarmOverlay').classList.remove('open');
}

function silenceAlarmOnly() {
  window.ElenaAudio.stopAlarm();
  document.getElementById('alarmCountdown').textContent = 'Tono silenciado (esperando tu respuesta)';
}

async function respondFromAlarm(answer) {
  if (!activeAlarmTask) return;
  await respondTask(activeAlarmTask.id, answer);
}

async function initiateDirectCall(name, phone) {
  window.ElenaAudio.playTone('amable');
  setVitaliSpeech(`Llamando ahora mismo a ${name}.`, true);
  api('/api/calls/log', 'POST', { name, phone }).catch(() => {});
  if (phone) {
    const clean = phone.replace(/[^\d+]/g, '');
    window.location.href = `tel:${clean}`;
  }
}


function toggleNotifyMode() {
  notifyMode = notifyMode === 'sonoro' ? 'burbuja' : 'sonoro';
  localStorage.setItem('vitali_notify_mode', notifyMode);
  window.ElenaAudio.setSpeechEnabled(notifyMode === 'sonoro');
  const btn = document.getElementById('notifyModeBtn');
  if (btn) btn.textContent = notifyMode === 'sonoro' ? '🔊' : '💬';
  setVitaliSpeech(
    notifyMode === 'burbuja'
      ? 'Modo Burbuja silenciosa activo: verás avisos visuales progresivos sin sonido.'
      : 'Modo Sonoro activo: Vitali te hablará y usará tonos calibrados.',
    notifyMode === 'sonoro'
  );
}

async function rescheduleTaskPrompt(taskId, title, currentDate) {
  const newDate = prompt('Nueva fecha para "' + title + '" (formato AAAA-MM-DD):', currentDate || new Date().toISOString().slice(0, 10));
  if (!newDate) return;
  const newTime = prompt('Nuevo horario (ej. 10:00):', '10:00') || '10:00';
  const res = await api('/api/tasks/' + encodeURIComponent(taskId) + '/reschedule', 'POST', {
    next_due_date: newDate.trim(),
    due_time: newTime.trim()
  });
  if (res.ok) {
    if (notifyMode === 'sonoro') window.ElenaAudio.playTone('amable');
    setVitaliSpeech('Listo, reagendé "' + title + '" para el ' + newDate + ' a las ' + newTime + '.', notifyMode === 'sonoro');
    await loadState();
  }
}

async function cancelTaskPrompt(taskId, title) {
  if (!confirm('¿Confirmas cancelar "' + title + '"? Desaparecerá de tu calendario activo.')) return;
  const res = await api('/api/tasks/' + encodeURIComponent(taskId) + '/cancel', 'POST');
  if (res.ok) {
    setVitaliSpeech('Perfecto, "' + title + '" quedó cancelado y fuera de tu calendario.', notifyMode === 'sonoro');
    await loadState();
  }
}

async function importSchoolBatchDemo() {
  const year = new Date().getFullYear() + 1;
  const res = await api('/api/tasks/bulk', 'POST', {
    items: [
      { title: 'Inicio de clases / Reunión padres', category: 'Escuela', next_due_date: year + '-03-02', due_time: '08:00' },
      { title: 'Entrega de notas Trimestre 1', category: 'Escuela', next_due_date: year + '-05-28', due_time: '09:00' },
      { title: 'Vacaciones · Comprar boletos de viaje', category: 'Viajes', next_due_date: year + '-07-06', due_time: '10:00' }
    ]
  });
  if (res.ok) {
    showNewTaskForm = false;
    if (notifyMode === 'sonoro') window.ElenaAudio.playTone('social');
    setVitaliSpeech('Listo, importé ' + res.count + ' eventos del calendario anual con recordatorios progresivos.', notifyMode === 'sonoro');
    await loadState();
  }
}

function renderCalendarViewBar() {
  return `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:2px;">
      <div style="display:inline-flex; background:var(--surface); border:1.5px solid var(--border); border-radius:14px; padding:3px; gap:4px;">
        <button onclick="calView='hoy'; render()" class="btn-sm ${calView === 'hoy' ? 'primary' : ''}" style="border:none; padding:6px 12px;">Hoy</button>
        <button onclick="calView='semana'; render()" class="btn-sm ${calView === 'semana' ? 'primary' : ''}" style="border:none; padding:6px 12px;">Semana</button>
        <button onclick="calView='mes'; render()" class="btn-sm ${calView === 'mes' ? 'primary' : ''}" style="border:none; padding:6px 12px;">Mes</button>
      </div>
      <button class="btn-sm primary" onclick="openNewReminderPanel('otro')">${tr('newReminderBtn')}</button>
    </div>
  `;
}


let onboardingStep = 1;
let onboardingDraft = {
  user_name: '',
  language: 'es',
  usage_profile: 'familia',
  notify_mode: 'sonoro',
  voice_id: 'es-MX-DaliaNeural',
  emergency_country: 'Panamá / EE.UU.',
  emergency_number: '911',
  police_number: '104',
  fire_number: '103',
  contact_name: '',
  contact_phone: '',
  contact_channel: 'whatsapp'
};
let showAddContactForm = false;
let showAmbulanceForm = false;


const VOICE_OPTIONS = [
  { id: 'es-MX-DaliaNeural', label: 'Latino Neutro — Mujer cálida (Recomendada)' },
  { id: 'es-MX-JorgeNeural', label: 'Latino Neutro — Hombre amable' },
  { id: 'es-PA-MargaritaNeural', label: 'Panamá — Mujer natural' },
  { id: 'es-CO-SalomeNeural', label: 'Colombia — Mujer suave' },
  { id: 'es-ES-ElviraNeural', label: 'España — Mujer natural' },
  { id: 'es-AR-ElenaNeural', label: 'Argentina — Mujer cálida' },
  { id: 'en-US-JennyNeural', label: 'English US — Warm female' }
];

const TUTORIAL_SCENES = [
  {
    title: '1. Háblale a Vitali como a una amiga',
    body: 'Toca "Hablar" o escribe abajo cualquier orden natural: "Recuérdame comprar gas el viernes a las 9", "Ponme la pastilla todos los días a las 8" o "Cancela la cita". Vitali lo ejecuta sola.',
    narration: 'Toca el botón Hablar y pídele lo que necesites, como comprar gas el viernes o tomar tu pastilla cada mañana. Vitali lo agenda y lo ejecuta por ti.'
  },
  {
    title: '2. Confirmación Activa (Nunca olvidas nada)',
    body: 'Vitali avisa antes y el día clave. Si respondes No, te ofrece Reagendar fecha, Cancelar el evento o pedir ayuda. Si no contestas, suena una alarma suave y avisa en secreto a tu familia.',
    narration: 'Vitali siempre confirma contigo. Si respondes que no, puedes reagendar o cancelar al instante, y si no atiendes una alarma importante, avisa en silencio a tu familia.'
  },
  {
    title: '3. Emergencias por País y Contactos 1-Toque',
    body: 'En Llamar tienes 911 o 112 según tu país, Policía, Bomberos, Ambulancia Privada y tus contactos rápidos para llamar o abrir WhatsApp, Telegram o WeChat con un toque.',
    narration: 'En la pestaña Llamar tienes los números de emergencia de tu país, ambulancia privada y tus contactos favoritos para llamar o escribir por WhatsApp, Telegram o WeChat.'
  },
  {
    title: '4. Dicta tu lista de Compras sin escribir',
    body: 'En Compras solo di "Agrega leche, pan y café a compras" o toca Dictar por voz. En el supermercado vas tocando lo que ya metiste al carrito o la envías por WhatsApp.',
    narration: 'En Compras puedes dictar todos tus productos con la voz sin escribir nada, ir marcándolos en el supermercado o enviar la lista por WhatsApp.'
  },
  {
    title: '5. Grupos limpios sin el ruido de chats',
    body: 'Organiza familia, amigas, vecinos, escuela o clientes. Envía invitaciones por WhatsApp sin que descarguen nada y toca cada nombre para escuchar sus respuestas en voz alta.',
    narration: 'En Grupos organizas reuniones con familia, amigas o vecinos. Tus invitados responden desde WhatsApp sin bajar nada y Vitali te lee cada respuesta en voz alta.'
  }
];
let tutorialIdx = 0;
let tutorialTimer = null;

function openVoiceSettings() {
  const ov = document.getElementById('voiceOverlay');
  const box = document.getElementById('voiceBox');
  if (!ov || !box) return;
  const curVoice = (appState && appState.settings && appState.settings.voice_id) || window.ElenaAudio.getVoiceId();
  ov.classList.add('open');
  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <div class="badge badge-primary">VOZ HUMANA Y MODO</div>
      <button class="btn-sm" onclick="closeVoiceSettings()">Cerrar</button>
    </div>
    <h2 class="card-title" style="margin-top:0; font-size:20px;">Elige la voz de Vitali</h2>
    <p style="margin:0 0 10px; font-size:13px; color:var(--muted);">Cada persona puede escoger el acento que le resulte más cómodo y cercano:</p>
    <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:12px;">
      ${VOICE_OPTIONS.map(v => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:10px 12px; border-radius:14px; border:2px solid ${curVoice === v.id ? 'var(--primary)' : 'var(--border)'}; background:${curVoice === v.id ? 'var(--primary-soft)' : 'var(--surface)'};">
          <button type="button" onclick="chooseVoice('${v.id}')" style="background:none; border:none; text-align:left; font:inherit; font-size:14px; font-weight:700; cursor:pointer; flex:1;">${v.label}</button>
          <button type="button" class="btn-sm primary" onclick="previewVoice('${v.id}')">Probar</button>
        </div>
      `).join('')}
    </div>
    <div style="padding-top:10px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; gap:8px;">
      <span style="font-size:14px; font-weight:700;">Modo: ${notifyMode === 'sonoro' ? '🔊 Sonoro (Voz)' : '💬 Burbuja silenciosa'}</span>
      <button class="btn-sm" onclick="toggleNotifyMode(); openVoiceSettings();">Cambiar modo</button>
    </div>
  `;
}

function closeVoiceSettings() {
  const ov = document.getElementById('voiceOverlay');
  if (ov) ov.classList.remove('open');
}

async function chooseVoice(voiceId) {
  window.ElenaAudio.setVoiceId(voiceId);
  await api('/api/settings', 'POST', { voice_id: voiceId });
  await loadState();
  openVoiceSettings();
  window.ElenaAudio.speak('Hola, así suena mi nueva voz en Vitali. ¿En qué te ayudo hoy?', voiceId);
}

function previewVoice(voiceId) {
  window.ElenaAudio.speak('Hola, soy Vitali. Estoy lista para ayudarte con tus pendientes, compras y familia.', voiceId);
}

function renderQuickGuide() {
  const box = document.getElementById('guideBox');
  if (!box) return;
  const sc = TUTORIAL_SCENES[tutorialIdx];
  const pct = Math.round(((tutorialIdx + 1) / TUTORIAL_SCENES.length) * 100);
  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
      <div class="badge badge-primary">VIDEO TUTORIAL · ESCENA ${tutorialIdx + 1} / ${TUTORIAL_SCENES.length}</div>
      <button class="btn-sm" onclick="closeQuickGuide()">Cerrar</button>
    </div>
    <h2 class="card-title" style="margin:0 0 8px; font-size:20px;">${sc.title}</h2>
    <div style="padding:14px; border-radius:16px; background:var(--surface-soft); font-size:15px; line-height:1.45; margin-bottom:12px;">
      ${sc.body}
    </div>
    <div style="width:100%; height:6px; border-radius:99px; background:var(--surface-soft); overflow:hidden; margin-bottom:12px;">
      <div style="height:100%; width:${pct}%; background:var(--primary); transition:width 0.3s;"></div>
    </div>
    <div class="btn-grid-2" style="margin-bottom:10px;">
      <button class="btn-giant btn-primary" style="min-height:48px; font-size:15px;" onclick="toggleTutorialPlay()">
        ${tutorialTimer ? '⏸ Pausar tutorial' : '▶ Reproducir con voz'}
      </button>
      <button class="btn-giant btn-no" style="min-height:48px; font-size:15px;" onclick="nextTutorialScene()">Siguiente escena →</button>
    </div>
    <div style="display:flex; gap:6px; justify-content:center; flex-wrap:wrap;">
      ${TUTORIAL_SCENES.map((_, i) => `
        <button class="btn-sm ${i === tutorialIdx ? 'primary' : ''}" onclick="jumpTutorialScene(${i})">${i + 1}</button>
      `).join('')}
    </div>
  `;
}

function toggleTutorialPlay() {
  if (tutorialTimer) {
    clearInterval(tutorialTimer);
    tutorialTimer = null;
    window.ElenaAudio.stopSpeaking();
    renderQuickGuide();
    return;
  }
  window.ElenaAudio.speak(TUTORIAL_SCENES[tutorialIdx].narration);
  tutorialTimer = setInterval(() => {
    tutorialIdx = (tutorialIdx + 1) % TUTORIAL_SCENES.length;
    renderQuickGuide();
    window.ElenaAudio.speak(TUTORIAL_SCENES[tutorialIdx].narration);
  }, 8500);
  renderQuickGuide();
}

function nextTutorialScene() {
  tutorialIdx = (tutorialIdx + 1) % TUTORIAL_SCENES.length;
  renderQuickGuide();
  window.ElenaAudio.speak(TUTORIAL_SCENES[tutorialIdx].narration);
}

function jumpTutorialScene(i) {
  tutorialIdx = i;
  renderQuickGuide();
  window.ElenaAudio.speak(TUTORIAL_SCENES[tutorialIdx].narration);
}

function openQuickGuide() {
  const el = document.getElementById('guideOverlay');
  if (el) el.classList.add('open');
  renderQuickGuide();
}

function closeQuickGuide() {
  if (tutorialTimer) { clearInterval(tutorialTimer); tutorialTimer = null; }
  window.ElenaAudio.stopSpeaking();
  const el = document.getElementById('guideOverlay');
  if (el) el.classList.remove('open');
}

function setOnboardingCountry(val) {
  const map = {
    pa: ['Panamá / EE.UU.', '911', '104', '103'],
    es: ['España / Unión Europea', '112', '091', '080'],
    co: ['Colombia', '123', '112', '119'],
    mx: ['México', '911', '911', '911'],
    ar: ['Argentina', '911', '101', '100'],
    uk: ['Reino Unido', '999', '999', '999']
  };
  const pick = map[val];
  if (!pick) return;
  onboardingDraft.emergency_country = pick[0];
  onboardingDraft.emergency_number = pick[1];
  onboardingDraft.police_number = pick[2];
  onboardingDraft.fire_number = pick[3];
  renderOnboarding();
}

function selectUsageProfile(profile, mode) {
  onboardingDraft.usage_profile = profile;
  onboardingDraft.notify_mode = mode;
  renderOnboarding();
}

function nextOnboardingStep(step) {
  if (onboardingStep === 1) {
    const nEl = document.getElementById('obName');
    const lEl = document.getElementById('obLang');
    if (nEl) onboardingDraft.user_name = nEl.value.trim();
    if (lEl) onboardingDraft.language = lEl.value;
    const vEl = document.getElementById('obVoice');
    if (vEl) onboardingDraft.voice_id = vEl.value;
  }
  onboardingStep = step;
  renderOnboarding();
}

async function finishOnboarding(skipContact = false) {
  if (!skipContact) {
    const cn = document.getElementById('obContactName');
    const cp = document.getElementById('obContactPhone');
    const cc = document.getElementById('obContactChannel');
    if (cn) onboardingDraft.contact_name = cn.value.trim();
    if (cp) onboardingDraft.contact_phone = cp.value.trim();
    if (cc) onboardingDraft.contact_channel = cc.value;
  }
  const payload = {
    user_name: onboardingDraft.user_name,
    language: onboardingDraft.language,
    usage_profile: onboardingDraft.usage_profile,
    notify_mode: onboardingDraft.notify_mode,
    voice_id: onboardingDraft.voice_id,
    emergency_country: onboardingDraft.emergency_country,
    emergency_number: onboardingDraft.emergency_number,
    police_number: onboardingDraft.police_number,
    fire_number: onboardingDraft.fire_number,
    first_contact: (!skipContact && onboardingDraft.contact_name && onboardingDraft.contact_phone)
      ? { name: onboardingDraft.contact_name, phone: onboardingDraft.contact_phone, channel: onboardingDraft.contact_channel }
      : null
  };
  await api('/api/onboarding', 'POST', payload);
  if (window.ElenaI18n) window.ElenaI18n.setLang(onboardingDraft.language || 'es');
  notifyMode = onboardingDraft.notify_mode || 'sonoro';
  localStorage.setItem('vitali_notify_mode', notifyMode);
  const ov = document.getElementById('onboardingOverlay');
  if (ov) ov.classList.remove('open');
  await loadState();
  const hiName = onboardingDraft.user_name ? ', ' + onboardingDraft.user_name : '';
  setVitaliSpeech('¡Bienvenido a Vitali' + hiName + '! Tu espacio está completamente limpio y listo para ti.', notifyMode === 'sonoro');
}

function renderOnboarding() {
  const ov = document.getElementById('onboardingOverlay');
  const card = document.getElementById('onboardingCard');
  if (!ov || !card) return;
  ov.classList.add('open');

  if (onboardingStep === 1) {
    card.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
        <img src="/icon-192.png" alt="Vitali" style="width:52px; height:52px; border-radius:14px;" />
        <div>
          <div class="badge badge-primary">Paso 1 de 3 · Bienvenida</div>
          <h2 class="card-title" style="margin:4px 0 0; font-size:21px;">¡Hola! Bienvenido a Vitali</h2>
        </div>
      </div>
      <p style="margin:0 0 12px; font-size:14px; color:var(--muted);">
        Tu espacio arranca <strong>100% limpio y personal</strong>. Personalicemos tu experiencia en 30 segundos:
      </p>
      <div style="display:flex; flex-direction:column; gap:10px;">
        <div>
          <label style="font-size:13px; font-weight:700; display:block; margin-bottom:4px;">¿Cómo te gustaría que te llame Vitali?</label>
          <input id="obName" class="input" value="${onboardingDraft.user_name}" placeholder="Ej. Ana, Roberto, Mamá..." />
        </div>
        <div class="btn-grid-2">
          <div>
            <label style="font-size:13px; font-weight:700; display:block; margin-bottom:4px;">Idioma</label>
            <select id="obLang" class="select">
              <option value="es" ${onboardingDraft.language === 'es' ? 'selected' : ''}>Español</option>
              <option value="en" ${onboardingDraft.language === 'en' ? 'selected' : ''}>English</option>
            </select>
          </div>
          <div>
            <label style="font-size:13px; font-weight:700; display:block; margin-bottom:4px;">Tu país (Emergencias)</label>
            <select class="select" onchange="setOnboardingCountry(this.value)">
              <option value="pa" ${onboardingDraft.emergency_number === '911' && onboardingDraft.police_number === '104' ? 'selected' : ''}>Panamá (911 / 104 / 103)</option>
              <option value="mx" ${onboardingDraft.emergency_country === 'México' ? 'selected' : ''}>México / EE.UU. (911)</option>
              <option value="es" ${onboardingDraft.emergency_number === '112' ? 'selected' : ''}>España / UE (112)</option>
              <option value="co" ${onboardingDraft.emergency_number === '123' ? 'selected' : ''}>Colombia (123)</option>
              <option value="ar" ${onboardingDraft.emergency_country === 'Argentina' ? 'selected' : ''}>Argentina (911 / 101)</option>
              <option value="uk" ${onboardingDraft.emergency_number === '999' ? 'selected' : ''}>Reino Unido (999)</option>
            </select>
          </div>
        </div>
        <div>
          <label style="font-size:13px; font-weight:700; display:block; margin-bottom:4px;">Voz de Vitali (Elige tu acento preferido)</label>
          <div style="display:flex; gap:6px;">
            <select id="obVoice" class="select" onchange="onboardingDraft.voice_id=this.value; window.ElenaAudio.setVoiceId(this.value);">
              ${VOICE_OPTIONS.map(v => `<option value="${v.id}" ${onboardingDraft.voice_id === v.id ? 'selected' : ''}>${v.label}</option>`).join('')}
            </select>
            <button type="button" class="btn-sm primary" onclick="previewVoice(document.getElementById('obVoice').value)">🔊</button>
          </div>
        </div>
        <button class="btn-giant btn-primary" style="margin-top:6px; min-height:52px;" onclick="nextOnboardingStep(2)">Continuar →</button>
      </div>
    `;
  } else if (onboardingStep === 2) {
    const profiles = [
      { id: 'familia', mode: 'sonoro', title: 'Familia y Tercera Edad', desc: 'Voz hablada cálida, botones grandes y tonos calibrados.' },
      { id: 'personal', mode: 'burbuja', title: 'Organización Personal / Hogar / Auto', desc: 'Burbujas visuales sin sonido, compras, taller y viajes.' },
      { id: 'profesional', mode: 'burbuja', title: 'Médico / Profesional / Consultorio', desc: 'Agenda de clientes/pacientes y avisos organizados.' },
      { id: 'comunidad', mode: 'burbuja', title: 'Grupos, Escuela, Vecinos o Deporte', desc: 'Reuniones con confirmación rápida por WhatsApp.' }
    ];
    card.innerHTML = `
      <div class="badge badge-primary">Paso 2 de 3 · Tu estilo</div>
      <h2 class="card-title" style="margin:6px 0 6px; font-size:20px;">¿Cómo vas a usar Vitali?</h2>
      <p style="margin:0 0 12px; font-size:13px; color:var(--muted);">Puedes cambiar esto o combinar usos en cualquier momento.</p>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${profiles.map(pr => `
          <button type="button" onclick="selectUsageProfile('${pr.id}', '${pr.mode}')" style="text-align:left; padding:12px 14px; border-radius:16px; border:2px solid ${onboardingDraft.usage_profile === pr.id ? 'var(--primary)' : 'var(--border)'}; background:${onboardingDraft.usage_profile === pr.id ? 'var(--primary-soft)' : 'var(--surface)'}; cursor:pointer;">
            <div style="font-size:15px; font-weight:800; color:var(--text);">${pr.title}</div>
            <div style="font-size:13px; color:var(--muted);">${pr.desc}</div>
          </button>
        `).join('')}
      </div>
      <div class="btn-grid-2" style="margin-top:12px;">
        <button class="btn-giant btn-no" style="min-height:48px; font-size:15px;" onclick="nextOnboardingStep(1)">← Atrás</button>
        <button class="btn-giant btn-primary" style="min-height:48px; font-size:15px;" onclick="nextOnboardingStep(3)">Continuar →</button>
      </div>
    `;
  } else {
    card.innerHTML = `
      <div class="badge badge-primary">Paso 3 de 3 · Opcional</div>
      <h2 class="card-title" style="margin:6px 0 6px; font-size:20px;">Tu primer contacto de confianza</h2>
      <p style="margin:0 0 12px; font-size:13px; color:var(--muted);">
        Agrega a la persona más importante para llamadas o mensajes en 1 toque (o omítelo y hazlo luego).
      </p>
      <div style="display:flex; flex-direction:column; gap:10px;">
        <input id="obContactName" class="input" value="${onboardingDraft.contact_name}" placeholder="Etiqueta amigable (ej. Mi Hijo, Mi Esposa, Mi Médico)" />
        <input id="obContactPhone" class="input" value="${onboardingDraft.contact_phone}" placeholder="Número de teléfono (con código de país)" />
        <select id="obContactChannel" class="select">
          <option value="whatsapp">Chat favorito: WhatsApp</option>
          <option value="telegram">Chat favorito: Telegram</option>
          <option value="wechat">Chat favorito: WeChat</option>
          <option value="sms">Chat favorito: SMS</option>
        </select>
        <button class="btn-giant btn-yes" style="min-height:52px;" onclick="finishOnboarding(false)">Empezar a usar Vitali</button>
        <button class="link-btn" style="color:var(--muted); text-align:center;" onclick="finishOnboarding(true)">Omitir por ahora y entrar limpio →</button>
      </div>
    `;
  }
}

async function addContactInline(e) {
  e.preventDefault();
  const name = document.getElementById('inCName').value.trim();
  const phone = document.getElementById('inCPhone').value.trim();
  const channel = document.getElementById('inCChan').value;
  if (!name || !phone) return;
  await api('/api/contacts', 'POST', {
    name,
    role: name,
    voice_aliases: name.toLowerCase(),
    phone,
    messaging_channel: channel,
    messaging_handle: phone.replace(/[^\d]/g, ''),
    is_provider: false
  });
  showAddContactForm = false;
  setVitaliSpeech('Listo, agregué "' + name + '" a tus contactos rápidos.', notifyMode === 'sonoro');
  await loadState();
}

async function saveAmbulanceInline(e) {
  e.preventDefault();
  const name = document.getElementById('inAmbName').value.trim();
  const phone = document.getElementById('inAmbPhone').value.trim();
  if (!name || !phone) return;
  await api('/api/settings', 'POST', {
    private_ambulance_name: name,
    private_ambulance_phone: phone
  });
  showAmbulanceForm = false;
  setVitaliSpeech('Ambulancia privada guardada en tu botón de emergencia.', notifyMode === 'sonoro');
  await loadState();
}

function openNewReminderPanel(tplKey = 'otro') {
  selectedTemplateKey = tplKey;
  showNewTaskForm = true;
  render();
}

function pickTemplate(tplKey) {
  selectedTemplateKey = tplKey;
  render();
}

async function submitQuickReminder(e) {
  e.preventDefault();
  const title = document.getElementById('qTitle').value.trim();
  const category = document.getElementById('qCat').value;
  const recurrenceType = document.getElementById('qRecType').value;
  const recurrenceValue = Number(document.getElementById('qRecVal').value || 30);
  const nextDueDate = document.getElementById('qDate').value;
  const dueTime = document.getElementById('qTime').value || '09:00';
  if (!title) return;

  const tpl = (appState.templates || []).find(x => x.key === selectedTemplateKey);
  const res = await api('/api/tasks', 'POST', {
    title,
    category,
    recurrence_type: recurrenceType,
    recurrence_value: recurrenceValue,
    next_due_date: nextDueDate,
    due_time: dueTime,
    alarm_tone: (tpl && tpl.alarm_tone) || 'amable',
    alarm_minutes: (tpl && tpl.alarm_minutes) || 30,
    pre_question: (tpl && tpl.pre_question) || `Óyeme, pronto toca: ${title}. ¿Lo recuerdas?`,
    due_question: (tpl && tpl.due_question) || `Hoy toca: ${title}. ¿Ya pudiste hacerlo?`
  });
  if (res.ok) {
    showNewTaskForm = false;
    window.ElenaAudio.playTone('amable');
    setVitaliSpeech(`¡Listo! Ya guardé tu recordatorio "${title}". Yo te avisaré a tiempo.`, true);
    await loadState();
  }
}

function openQuickMessage(name, channel, handle, phone) {
  const ch = (channel || 'whatsapp').toLowerCase();
  const cleanPhone = String(handle || phone || '').replace(/[^\d]/g, '');
  const text = encodeURIComponent('Hola, te escribo desde Vitali. ¿Podemos hablar?');
  let url = '';
  let chLabel = 'WhatsApp';

  if (ch === 'telegram') {
    chLabel = 'Telegram';
    const user = String(handle || '').replace(/^@/, '');
    url = user ? `https://t.me/${encodeURIComponent(user)}` : `https://t.me/+${cleanPhone}`;
  } else if (ch === 'wechat') {
    chLabel = 'WeChat';
    url = `weixin://dl/chat?${encodeURIComponent(handle || cleanPhone)}`;
  } else if (ch === 'sms') {
    chLabel = 'SMS';
    url = `sms:${phone}?body=${text}`;
  } else {
    chLabel = 'WhatsApp';
    url = `https://wa.me/${cleanPhone}?text=${text}`;
  }

  window.ElenaAudio.playTone('social');
  setVitaliSpeech(`Abriendo ${chLabel} para escribirle un mensaje rápido a ${name}.`, true);
  window.open(url, '_blank');
}

async function renameQuickContact(contactId, currentName, currentPhone) {
  const newName = prompt('Escribe el nombre cariñoso o etiqueta para este botón rápido (ej. "Mi Nieto Santi", "Comadre Rosa", "Mi Médico"):', currentName);
  if (!newName || !newName.trim()) return;
  const newPhone = prompt('Teléfono (deja igual si no cambia):', currentPhone) || currentPhone;
  await api(`/api/contacts/${encodeURIComponent(contactId)}`, 'PUT', {
    name: newName.trim(),
    phone: newPhone.trim(),
    voice_aliases: newName.trim().toLowerCase()
  });
  setVitaliSpeech(`Listo, ahora este botón rápido se llama "${newName.trim()}".`, true);
  await loadState();
}

async function toggleSuperItem(id) {
  const item = (appState.supermarket || []).find(i => i.id === id);
  if (item) {
    item.needed = item.needed ? 0 : 1; // Optimistic instant UI
    render();
  }
  await api(`/api/supermarket/${encodeURIComponent(id)}/toggle`, 'POST');
  await loadState();
}


function dictateComprasByVoice() {
  const addFromText = async (raw) => {
    const items = String(raw || '').split(/,| y /i).map(s => s.trim()).filter(Boolean);
    for (const it of items) {
      await api('/api/supermarket', 'POST', { name: it.charAt(0).toUpperCase() + it.slice(1), frequency_label: 'Dictado por voz' });
    }
    if (items.length) {
      window.ElenaAudio.playTone('amable');
      setVitaliSpeech('Agregué a tu lista de compras: ' + items.join(', ') + '.', true);
      await loadState();
    }
  };
  const ok = window.ElenaAudio.listenOnce((t) => addFromText(t), (st) => {
    if (st === 'unsupported') {
      const m = prompt('Dicta o escribe tus productos (ej. Leche, huevos y pan):');
      if (m) addFromText(m);
    }
  });
  if (!ok) {
    const m = prompt('Dicta o escribe tus productos (ej. Leche, huevos y pan):');
    if (m) addFromText(m);
  }
}

function playSingleGuestReply(guestName, status, note, channel) {
  window.ElenaAudio.playTone('social');
  if (status === 'pendiente') {
    setVitaliSpeech(guestName + ' todavía no ha respondido por ' + channel + '.', true);
  } else {
    const label = status === 'si_voy' ? 'Sí voy' : 'No puedo';
    setVitaliSpeech(guestName + ' escribió por ' + channel + ': ' + label + (note ? '. ' + note : '') + '.', true);
  }
}

function replyGroupByVoice(eventTitle) {
  const sendReply = (msg) => {
    window.ElenaAudio.playTone('social');
    setVitaliSpeech('Enviando tu respuesta al grupo ' + eventTitle + ': ' + msg, true);
    window.open('https://wa.me/?text=' + encodeURIComponent(eventTitle + ' — Respuesta: ' + msg), '_blank');
  };
  const ok = window.ElenaAudio.listenOnce((t) => sendReply(t), (st) => {
    if (st === 'unsupported') {
      const m = prompt('Dicta o escribe tu respuesta para ' + eventTitle + ':');
      if (m) sendReply(m);
    }
  });
  if (!ok) {
    const m = prompt('Dicta o escribe tu respuesta para ' + eventTitle + ':');
    if (m) sendReply(m);
  }
}

async function addSuperItem(e) {
  e.preventDefault();
  const input = document.getElementById('newSuperName');
  const val = input.value.trim();
  if (!val) return;
  await api('/api/supermarket', 'POST', { name: val, frequency_label: 'Recurrente' });
  input.value = '';
  setVitaliSpeech(`Agregué "${val}" a tu lista de compras.`, true);
  await loadState();
}

function sendSuperViaWhatsApp() {
  const faltan = (appState.supermarket || []).filter(i => i.needed);
  if (faltan.length === 0) {
    setVitaliSpeech('No tienes productos pendientes en tu lista de compras.', true);
    return;
  }
  const phone = (appState.settings && appState.settings.whatsapp_primary_phone) || '';
  const lines = faltan.map(i => `• ${i.name}`).join('\n');
  const msg = encodeURIComponent(`Hola, esta es la lista de compras (enviada con Vitali):\n${lines}`);
  setVitaliSpeech('Abriendo WhatsApp con tu lista de compras lista para enviar.', true);
  window.open(`https://wa.me/${phone}?text=${msg}`, '_blank');
}

function readEventSummary(eventId) {
  const ev = (appState.events || []).find(e => e.id === eventId);
  if (!ev) return;
  const yes = ev.rsvps.filter(r => r.status === 'si_voy').map(r => r.guest_name);
  const no = ev.rsvps.filter(r => r.status === 'no_puedo').map(r => r.guest_name);
  const pending = ev.rsvps.filter(r => r.status === 'pendiente').map(r => r.guest_name);

  let text = `Para "${ev.title}" el ${ev.event_date}: `;
  text += yes.length ? `ya confirmaron que sí vienen ${yes.join(', ')}. ` : 'todavía nadie ha confirmado. ';
  if (no.length) text += `No podrán venir: ${no.join(', ')}. `;
  if (pending.length) text += `Faltan por contestar: ${pending.join(' y ')}.`;

  window.ElenaAudio.playTone('social');
  setVitaliSpeech(text, true);
}

function shareEventOnWhatsApp(token, title, date) {
  const rsvpUrl = `${window.location.origin}/rsvp.html?token=${encodeURIComponent(token)}`;
  const msg = encodeURIComponent(
    `¡Hola! Te invito a "${title}" (${date}). Confirma en 1 segundo tocando este enlace (sin instalar nada):\n${rsvpUrl}`
  );
  setVitaliSpeech(`Abriendo WhatsApp para enviar la invitación de "${title}". Cuando contesten, yo te lo leo en voz alta.`, true);
  window.open(`https://wa.me/?text=${msg}`, '_blank');
}

async function createQuickEvent(e) {
  e.preventDefault();
  const title = document.getElementById('evTitle').value.trim();
  const group = document.getElementById('evGroup').value;
  const date = document.getElementById('evDate').value;
  const guestsRaw = document.getElementById('evGuests').value;
  if (!title) return;
  const guests = guestsRaw.split(',').map(s => s.trim()).filter(Boolean);
  const res = await api('/api/events', 'POST', {
    title,
    group_name: group,
    event_date: date,
    event_time: '16:00',
    guests
  });
  if (res.ok) {
    setVitaliSpeech(`Listo, creé "${title}". Ahora toca "Invitar WhatsApp" para que contesten.`, true);
    await loadState();
  }
}

function renderNewReminderForm() {
  const today = new Date().toISOString().slice(0, 10);
  const templates = appState.templates || [];
  const activeTpl = templates.find(x => x.key === selectedTemplateKey) || templates[templates.length - 1] || {};
  const defaultTitle = activeTpl.key === 'otro' ? '' : (activeTpl.label || '');

  return `
    <article class="card card-highlight">
      <div class="section-heading" style="margin-bottom:10px;">
        <h2 style="font-size:18px;">Crear recordatorio</h2>
        <button class="btn-sm" onclick="showNewTaskForm=false; render()">Cerrar</button>
      </div>
      <p style="margin:0 0 8px; font-size:13px; color:var(--muted);">
        Elige una opción básica o toca <strong>"Otro (Recordatorio libre)"</strong> para citas, fiestas, reuniones o cualquier pendiente:
      </p>
      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px;">
        ${templates.map(tpl => `
          <button type="button" onclick="pickTemplate('${tpl.key}')" class="btn-sm ${selectedTemplateKey === tpl.key ? 'primary' : ''}">
            ${tpl.label}
          </button>
        `).join('')}
      </div>
      <form onsubmit="submitQuickReminder(event)" style="display:flex; flex-direction:column; gap:10px;">
        <input id="qTitle" class="input" value="${defaultTitle}" placeholder="¿Qué quieres recordar? (Ej. Fiesta de María, análisis, gas...)" required />
        <div class="btn-grid-2">
          <select id="qCat" class="select">
            ${['Personalizado', 'Suministros', 'Servicios', 'Medicina', 'Salud', 'Social', 'Hogar'].map(cat =>
              `<option value="${cat}" ${activeTpl.category === cat ? 'selected' : ''}>${cat}</option>`
            ).join('')}
          </select>
          <select id="qRecType" class="select">
            <option value="once" ${activeTpl.recurrence_type === 'once' ? 'selected' : ''}>Momento específico (1 vez)</option>
            <option value="daily" ${activeTpl.recurrence_type === 'daily' ? 'selected' : ''}>Todos los días</option>
            <option value="weekly_day" ${activeTpl.recurrence_type === 'weekly_day' ? 'selected' : ''}>Cada semana</option>
            <option value="cycle_days" ${activeTpl.recurrence_type === 'cycle_days' ? 'selected' : ''}>Periódico (cada N días)</option>
            <option value="monthly_day" ${activeTpl.recurrence_type === 'monthly_day' ? 'selected' : ''}>Cada mes (día fijo)</option>
            <option value="yearly" ${activeTpl.recurrence_type === 'yearly' ? 'selected' : ''}>Cada año (cumpleaños/anual)</option>
          </select>
        </div>
        <div class="btn-grid-2">
          <input id="qDate" type="date" class="input" value="${today}" required />
          <input id="qTime" type="time" class="input" value="09:00" />
        </div>
        <input id="qRecVal" type="number" class="input" value="${activeTpl.recurrence_value || 30}" min="1" max="365" placeholder="Número de días (si es periódico o día del mes)" />
        <button type="submit" class="btn-giant btn-yes">Guardar recordatorio</button>
        <button type="button" onclick="importSchoolBatchDemo()" class="btn-sm" style="justify-content:center; padding:10px;">📄 Cargar calendario escolar / viaje anual (lote)</button>
      </form>
    </article>
  `;
}

function render() {
  if (!appState) return;
  const main = document.getElementById('appMain');

  if (currentTab === 'hoy') {
    const pendingTasks = appState.tasks.filter(t => t.status !== 'completado' && t.status !== 'cancelado');
    const doneTasks = appState.tasks.filter(t => t.status === 'completado');
    const quickContacts = appState.contacts.filter(c => !c.is_provider).slice(0, 4);

    main.innerHTML = `
      ${quickContacts.length > 0 ? `
        <section style="display:flex; flex-direction:column; gap:8px;">
          <div class="section-heading">
            <h2 style="font-size:15px; color:var(--muted);">Llamada rápida (1 toque)</h2>
            <button class="link-btn" style="color:var(--primary); text-decoration:none;" onclick="switchTab('llamar')">Ver todos</button>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            ${quickContacts.map(c => `
              <a href="tel:${c.phone.replace(/[^\d+]/g, '')}" onclick="initiateDirectCall('${c.name}', '${c.phone}')" class="btn-sm primary" style="justify-content:center; padding:12px 10px; font-size:14px; border-radius:16px; text-align:center;">
                📞 ${c.name.split('(')[0].trim()}
              </a>
            `).join('')}
          </div>
        </section>
      ` : ''}

      ${renderCalendarViewBar()}
      ${calView === 'semana' ? `
        <article class="card">
          <h3 class="card-title" style="margin-top:0;">Vista de la Semana</h3>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${pendingTasks.map(it => `
              <div style="padding:10px 12px; border-radius:14px; background:var(--surface-soft); display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <div>
                  <div style="font-size:15px; font-weight:800;">${it.title}</div>
                  <div style="font-size:13px; color:var(--muted);">${it.next_due_date} · ${it.due_time} · ${it.recurrence_label}</div>
                </div>
                <button class="btn-sm" onclick="rescheduleTaskPrompt('${it.id}', '${it.title.replace(/'/g, '')}', '${it.next_due_date}')">📅</button>
              </div>
            `).join('')}
          </div>
        </article>
      ` : calView === 'mes' ? `
        <article class="card">
          <h3 class="card-title" style="margin-top:0;">Vista Mensual</h3>
          <div style="display:grid; grid-template-columns:repeat(7,1fr); gap:6px; text-align:center; font-size:13px; margin-bottom:10px;">
            ${['D','L','M','M','J','V','S'].map(d => `<div style="font-weight:800; color:var(--muted);">${d}</div>`).join('')}
            ${Array.from({ length: 30 }, (_, idx) => idx + 1).map(day => {
              const dd = String(day).padStart(2, '0');
              const hasTask = pendingTasks.some(it => (it.next_due_date || '').endsWith('-' + dd));
              return `<div style="padding:7px 0; border-radius:10px; font-weight:800; ${hasTask ? 'background:var(--primary); color:#fff;' : 'background:var(--surface-soft); color:var(--text);'}">${day}</div>`;
            }).join('')}
          </div>
          <p style="margin:0; font-size:13px; color:var(--muted);">Los días en verde tienen eventos, compras, citas o mantenimientos programados.</p>
        </article>
      ` : ''}
      <div class="section-heading" style="margin-top:4px;">
        <h2>${tr('pendingTitle')}</h2>
        <span class="badge badge-primary">${pendingTasks.length} ${tr('activeBadge')}</span>
      </div>

      ${showNewTaskForm ? renderNewReminderForm() : ''}

      ${pendingTasks.length === 0 && !showNewTaskForm ? `
        <article class="card card-highlight" style="text-align:center; padding:22px 16px;">
          <h3 class="card-title" style="margin-top:0;">Tu agenda está limpia y lista</h3>
          <p style="font-size:15px; color:var(--muted); margin:6px 0 16px;">
            Crea tu primer recordatorio en segundos — puede ser de salud, hogar, compras, auto, citas, viajes o cualquier pendiente.
          </p>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button class="btn-giant btn-primary" onclick="openNewReminderPanel('otro')">+ Crear mi primer recordatorio</button>
            <button class="btn-sm" style="justify-content:center; padding:11px;" onclick="openQuickGuide()">? Ver guía rápida de 30 segundos</button>
          </div>
        </article>
      ` : ''}

      ${pendingTasks.map(t => {
        const isPre = t.status === 'pre_aviso' || t.status === 'refuerzo';
        const isDue = t.status === 'dia_clave' || t.status === 'alarma_activa';
        const isRescue = t.status === 'esperando_rescate';
        const badgeText = isPre ? tr('stepPre') : isDue ? tr('stepDue') : tr('stepRescue');
        const badgeClass = isRescue ? 'badge-warning' : isDue ? 'badge-primary' : 'badge-success';

        let actionHtml = '';
        if (isPre || isDue) {
          actionHtml = `
            <p class="card-question">${isPre ? t.pre_question : t.due_question}</p>
            <div class="btn-grid-2">
              <button class="btn-giant btn-yes" onclick="respondTask('${t.id}', 'yes')">
                ${isPre ? tr('yesRemember') : tr('yesDone')}
              </button>
              <button class="btn-giant btn-no" onclick="respondTask('${t.id}', 'no')">
                ${isPre ? tr('noRemember') : tr('noDone')}
              </button>
            </div>
            <div class="card-footer-row">
              <span>${t.recurrence_label || t.next_due_date} · ${t.due_time}</span>
              <button class="link-btn" onclick="triggerTestAlarm('${t.id}')">${tr('testAlarm')}</button>
            </div>
          `;
        } else if (isRescue) {
          const escName = t.escalation_name || 'Mi hijo';
          const escPhone = t.escalation_phone || '';
          const provName = t.provider_name || 'Proveedor';
          const provPhone = t.provider_phone || '';
          actionHtml = `
            <p class="card-question">¿Qué deseas hacer con <strong>${t.title}</strong>?</p>
            <div class="btn-grid-2" style="margin-bottom:8px;">
              <button class="btn-giant btn-primary" style="min-height:50px; font-size:15px;" onclick="rescheduleTaskPrompt('${t.id}', '${t.title.replace(/'/g, '')}', '${t.next_due_date}')">📅 Reagendar</button>
              <button class="btn-giant btn-no" style="min-height:50px; font-size:15px;" onclick="cancelTaskPrompt('${t.id}', '${t.title.replace(/'/g, '')}')">✕ Cancelar</button>
            </div>
            <div class="btn-grid-2">
              <button class="btn-sm primary" style="justify-content:center;" onclick="initiateDirectCall('${escName}', '${escPhone}')">📞 Llamar a ${escName.split('(')[0].trim()}</button>
              ${provPhone
                ? `<button class="btn-sm wa" style="justify-content:center;" onclick="initiateDirectCall('${provName}', '${provPhone}')">📞 Proveedor</button>`
                : `<button class="btn-sm" style="justify-content:center;" onclick="respondTask('${t.id}', 'yes')">✓ Ya quedó listo</button>`}
            </div>
          `;
        }

        return `
          <article class="card ${isDue ? 'card-highlight' : ''} ${isRescue ? 'card-warning' : ''}">
            <div class="card-meta">
              <span>${t.category}</span>
              <span class="badge ${badgeClass}">${badgeText}</span>
            </div>
            <h3 class="card-title">${t.title}</h3>
            ${actionHtml}
          </article>
        `;
      }).join('')}

      ${doneTasks.length > 0 ? `
        <div class="section-heading" style="margin-top:6px;">
          <h2>${tr('doneTitle')}</h2>
          <span class="badge badge-success">${doneTasks.length}</span>
        </div>
        ${doneTasks.map(t => `
          <article class="card" style="opacity:0.86;">
            <div class="card-meta">
              <span>${t.category} · Próxima vez: ${t.next_due_date}</span>
              <span class="badge badge-success">Listo ✓</span>
            </div>
            <h3 class="card-title" style="font-size:18px;">${t.title}</h3>
          </article>
        `).join('')}
      ` : ''}
    `;
  }

  if (currentTab === 'llamar') {
    const family = appState.contacts.filter(c => !c.is_provider);
    const providers = appState.contacts.filter(c => c.is_provider);
    const s = appState.settings || {};
    const emerNum = s.emergency_number || '911';
    const policeNum = s.police_number || '104';
    const fireNum = s.fire_number || '103';
    const emerCountry = s.emergency_country || 'Panamá / EE.UU.';
    const ambName = s.private_ambulance_name || 'Ambulancia Privada';
    const ambPhone = s.private_ambulance_phone || '';
    const secName = s.security_extra_name || 'Seguridad Local';
    const secPhone = s.security_extra_phone || '';

    const chBadge = (ch) => {
      const m = { whatsapp: 'WhatsApp', telegram: 'Telegram', wechat: 'WeChat', sms: 'SMS' };
      return m[(ch || 'whatsapp').toLowerCase()] || 'Mensaje';
    };

    main.innerHTML = `
      <!-- Global Security & Emergency Services Block -->
      <section class="card card-danger" style="padding:14px; display:flex; flex-direction:column; gap:10px;">
        <div class="card-meta">
          <span style="color:var(--danger);">EMERGENCIA Y SEGURIDAD</span>
          <span class="badge badge-danger">${emerCountry}</span>
        </div>
        <div class="btn-grid-2">
          <a class="btn-giant btn-danger" style="min-height:50px; font-size:15px;" href="tel:${emerNum}" onclick="initiateDirectCall('Emergencias ${emerNum}', '${emerNum}')">
            🚨 Emergencias ${emerNum}
          </a>
          <a class="btn-giant btn-primary" style="min-height:50px; font-size:15px; background:#1E3A8A;" href="tel:${policeNum}" onclick="initiateDirectCall('Policía ${policeNum}', '${policeNum}')">
            👮 Policía ${policeNum}
          </a>
          <a class="btn-giant btn-primary" style="min-height:50px; font-size:15px; background:#C2410C;" href="tel:${fireNum}" onclick="initiateDirectCall('Bomberos ${fireNum}', '${fireNum}')">
            🚒 Bomberos ${fireNum}
          </a>
          ${ambPhone ? `
            <a class="btn-giant btn-primary" style="min-height:50px; font-size:14px; background:#991B1B;" href="tel:${ambPhone.replace(/[^\d+]/g, '')}" onclick="initiateDirectCall('${ambName}', '${ambPhone}')">
              🚑 ${ambName.split('(')[0].trim()}
            </a>
          ` : ''}
        </div>
        ${secPhone ? `
          <a class="btn-sm" style="justify-content:center; border-color:#FCA5A5; color:var(--danger);" href="tel:${secPhone.replace(/[^\d+]/g, '')}" onclick="initiateDirectCall('${secName}', '${secPhone}')">
            🛡️ ${secName} (${secPhone})
          </a>
        ` : ''}
      </section>

      <div class="section-heading">
        <h2>${tr('callTitle')}</h2>
        <button class="btn-sm primary" onclick="showAddContactForm=!showAddContactForm; render()">+ Agregar</button>
      </div>
      ${!ambPhone ? `
        <button class="btn-sm" style="justify-content:center; padding:10px;" onclick="showAmbulanceForm=!showAmbulanceForm; render()">🚑 + Agregar ambulancia privada contratada (opcional)</button>
      ` : ''}
      ${showAmbulanceForm ? `
        <form class="card" onsubmit="saveAmbulanceInline(event)" style="display:flex; flex-direction:column; gap:8px;">
          <strong style="font-size:15px;">Configurar ambulancia privada</strong>
          <input id="inAmbName" class="input" placeholder="Nombre del servicio (ej. EMI, SEMM, Ambulancia Privada)" required />
          <input id="inAmbPhone" class="input" placeholder="Teléfono directo de emergencia" required />
          <button type="submit" class="btn-sm primary" style="align-self:flex-start;">Guardar ambulancia</button>
        </form>
      ` : ''}
      ${showAddContactForm ? `
        <form class="card card-highlight" onsubmit="addContactInline(event)" style="display:flex; flex-direction:column; gap:8px;">
          <strong style="font-size:16px;">Nuevo contacto rápido</strong>
          <input id="inCName" class="input" placeholder="Etiqueta amigable (ej. Mi Hijo, Mi Médico, Mejor Amiga)" required />
          <input id="inCPhone" class="input" placeholder="Teléfono (ej. +507 6000-0000)" required />
          <select id="inCChan" class="select">
            <option value="whatsapp">Mensaje rápido: WhatsApp</option>
            <option value="telegram">Mensaje rápido: Telegram</option>
            <option value="wechat">Mensaje rápido: WeChat</option>
            <option value="sms">Mensaje rápido: SMS</option>
          </select>
          <button type="submit" class="btn-giant btn-yes" style="min-height:48px;">Guardar contacto</button>
        </form>
      ` : ''}
      ${family.length === 0 && !showAddContactForm ? `
        <article class="card" style="text-align:center; padding:18px;">
          <p style="margin:0 0 12px; font-size:15px; color:var(--muted);">Aún no tienes contactos rápidos guardados. Agrega a tu familia, médico o amigos para llamarlos o escribirles en 1 toque.</p>
          <button class="btn-giant btn-primary" style="min-height:50px;" onclick="showAddContactForm=true; render()">+ Agregar mi primer contacto</button>
        </article>
      ` : ''}
      ${family.map(c => `
        <div class="card" style="padding:14px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <div>
              <div class="call-card-name">${c.name}</div>
              <div class="call-card-sub">${c.phone} · ${chBadge(c.messaging_channel)}</div>
            </div>
            <button class="btn-sm" style="padding:6px 10px; font-size:12px;" onclick="renameQuickContact('${c.id}', '${c.name.replace(/'/g, '')}', '${c.phone}')">✏️ Editar</button>
          </div>
          <div class="btn-grid-2">
            <a class="btn-giant btn-yes" style="min-height:48px; font-size:15px;" href="tel:${c.phone.replace(/[^\d+]/g, '')}" onclick="initiateDirectCall('${c.name}', '${c.phone}')">
              📞 ${tr('callAction')}
            </a>
            <button class="btn-giant btn-wa" style="min-height:48px; font-size:15px;" onclick="openQuickMessage('${c.name.replace(/'/g, '')}', '${c.messaging_channel || 'whatsapp'}', '${c.messaging_handle || ''}', '${c.phone}')">
              💬 ${chBadge(c.messaging_channel)}
            </button>
          </div>
        </div>
      `).join('')}

      ${providers.length > 0 ? `
        <div class="section-heading" style="margin-top:8px;">
          <h2>${tr('providersTitle')}</h2>
        </div>
      ` : ''}
      ${providers.map(c => `
        <a class="call-card" href="tel:${c.phone.replace(/[^\d+]/g, '')}" onclick="initiateDirectCall('${c.name}', '${c.phone}')">
          <div>
            <div class="call-card-name">${c.name}</div>
            <div class="call-card-sub">${c.role} · ${c.phone}</div>
          </div>
          <span class="call-pill" style="background:var(--primary);">${tr('orderAction')}</span>
        </a>
      `).join('')}
    `;
  }

  if (currentTab === 'super') {
    const missing = appState.supermarket.filter(i => i.needed).length;
    main.innerHTML = `
      <div class="section-heading">
        <h2>${tr('superTitle')}</h2>
        <span class="badge badge-warning">${missing} por comprar</span>
      </div>
      <button class="btn-giant btn-wa" onclick="sendSuperViaWhatsApp()">
        ${tr('sendSuperWa')}
      </button>

      ${appState.supermarket.length === 0 ? `
        <article class="card" style="text-align:center; padding:18px;">
          <p style="margin:0; font-size:15px; color:var(--muted);">Tu lista de compras está limpia. Toca <strong>"Dictar productos por voz"</strong> o escribe tu primer producto abajo.</p>
        </article>
      ` : ''}
      ${appState.supermarket.map(item => `
        <button class="super-row ${item.needed ? 'needed' : ''}" onclick="toggleSuperItem('${item.id}')">
          <div>
            <div style="font-size:17px; font-weight:800;">${item.name}</div>
            <div style="font-size:13px; color:var(--muted);">${item.frequency_label}</div>
          </div>
          <span class="badge ${item.needed ? 'badge-warning' : 'badge-success'}" style="font-size:13px; padding:6px 12px;">
            ${item.needed ? 'Falta comprar' : 'Tengo en casa'}
          </span>
        </button>
      `).join('')}

      <form class="card" onsubmit="addSuperItem(event)" style="display:flex; gap:8px;">
        <input id="newSuperName" class="input" placeholder="Agregar otro producto recurrente..." required />
        <button type="submit" class="btn-sm primary" style="white-space:nowrap;">Agregar</button>
      </form>
    `;
  }

  if (currentTab === 'grupos') {
    const today = new Date().toISOString().slice(0, 10);
    main.innerHTML = `
      <div class="section-heading">
        <h2>${tr('groupsTitle')}</h2>
        <span class="badge badge-primary">${appState.events.length} eventos</span>
      </div>

      ${appState.events.length === 0 ? `
        <article class="card" style="text-align:center; padding:16px;">
          <p style="margin:0; font-size:15px; color:var(--muted);">Aún no has creado grupos ni reuniones. Organiza familia, amigas, vecinos, escuela o clientes abajo y compártelo por WhatsApp.</p>
        </article>
      ` : ''}
      ${appState.events.map(ev => `
        <article class="card">
          <div class="card-meta">
            <span>Grupo ${ev.group_name}</span>
            <span>${ev.event_date} · ${ev.event_time}</span>
          </div>
          <h3 class="card-title">${ev.title}</h3>

          <div style="display:flex; flex-direction:column; gap:8px; margin:12px 0;">
            ${ev.rsvps.map(r => {
              const cls = r.status === 'si_voy' ? 'badge-success' : r.status === 'no_puedo' ? 'badge-danger' : 'badge-warning';
              const txt = r.status === 'si_voy' ? 'Sí voy' : r.status === 'no_puedo' ? 'No puedo' : 'Pendiente';
              return `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:10px 12px; background:var(--surface-soft); border-radius:14px;">
                  <div>
                    <button type="button" onclick="playSingleGuestReply('${r.guest_name.replace(/'/g, '')}', '${r.status}', '${(r.note || '').replace(/'/g, '')}', '${r.channel}')" style="background:none;border:none;padding:0;font:inherit;font-weight:800;cursor:pointer;text-align:left;">🔊 ${r.guest_name}</button>
                    ${r.note ? `<div style="font-size:13px; color:var(--muted);">"${r.note}"</div>` : ''}
                  </div>
                  <span class="badge ${cls}">${txt} · ${r.channel}</span>
                </div>
              `;
            }).join('')}
          </div>

          <div class="btn-grid-2">
            <button class="btn-giant btn-primary" style="min-height:48px; font-size:15px;" onclick="readEventSummary('${ev.id}')">
              ${tr('listenReplies')}
            </button>
            <button class="btn-giant btn-wa" style="min-height:48px; font-size:15px;" onclick="shareEventOnWhatsApp('${ev.token}', '${ev.title.replace(/'/g, '')}', '${ev.event_date}')">
              Invitar por WhatsApp
            </button>
          </div>
          <div class="card-footer-row">
            <span>Enlace directo para responder sin app:</span>
            <a href="/rsvp.html?token=${encodeURIComponent(ev.token)}" class="link-btn" style="color:var(--primary);">Abrir enlace</a>
          </div>
        </article>
      `).join('')}

      <form class="card" onsubmit="createQuickEvent(event)" style="display:flex; flex-direction:column; gap:10px;">
        <h3 class="card-title" style="font-size:18px; margin:0;">Nueva reunión, fiesta o cumpleaños</h3>
        <input id="evTitle" class="input" placeholder="Ej. Café con mis amigas, Fiesta familiar o Cumpleaños" required />
        <div class="btn-grid-2">
          <select id="evGroup" class="select">
            <option value="Amigas">Amigas</option>
            <option value="Familia">Familia</option>
            <option value="Vecinos">Vecinos / Comunidad</option>
            <option value="Escuela">Escuela / Colegio</option>
            <option value="Club / Iglesia">Club / Iglesia</option>
            <option value="Otro grupo">Otro grupo personalizado</option>
          </select>
          <input id="evDate" type="date" class="input" value="${today}" required />
        </div>
        <input id="evGuests" class="input" placeholder="Invitadas separadas por coma (ej. María, Rosa, Carmen)" />
        <button type="submit" class="btn-giant btn-primary" style="min-height:50px;">Crear invitación</button>
      </form>
    `;
  }
}

function connectLiveStream() {
  try {
    const es = new EventSource('/api/stream?role=mom');
    es.addEventListener('rsvp_reply', (e) => {
      const data = JSON.parse(e.data);
      window.ElenaAudio.playTone('social');
      setVitaliSpeech(data.spokenAnnouncement, true);
      loadState();
    });
    es.addEventListener('alarm', () => loadState());
    es.addEventListener('refresh', () => loadState());
  } catch (e) {}
}

const urlParams = new URLSearchParams(window.location.search);
const isSnapshotMode = urlParams.get('nosse') === '1';
if (urlParams.get('new') === '1') {
  showNewTaskForm = true;
}
if (urlParams.get('tab')) {
  currentTab = urlParams.get('tab');
  ['hoy', 'llamar', 'super', 'grupos'].forEach(t => {
    const el = document.getElementById('nav-' + t);
    if (el) el.classList.toggle('active', t === currentTab);
  });
}

if ('serviceWorker' in navigator && !isSnapshotMode) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

loadState();
if (!isSnapshotMode) {
  connectLiveStream();
}
