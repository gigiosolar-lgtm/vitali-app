let famState = null;
let famSelectedTpl = 'otro';

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(url, opts);
  return resp.json();
}

async function loadFamily() {
  famState = await api('/api/state?role=family');
  renderFamily();
}

function selectFamTemplate(key) {
  famSelectedTpl = key;
  renderFamily();
}

async function resolveAlert(id, note, markTaskDone) {
  await api(`/api/silent-alerts/${encodeURIComponent(id)}/resolve`, 'POST', {
    resolved_by: 'Hijo / Responsable',
    resolution_note: note,
    markTaskDone
  });
  await loadFamily();
}

async function triggerAlarmFromFamily(taskId) {
  await api(`/api/tasks/${encodeURIComponent(taskId)}/alarm`, 'POST');
  await loadFamily();
}

async function triggerSilentFromFamily(taskId) {
  await api(`/api/tasks/${encodeURIComponent(taskId)}/silent-escalate`, 'POST');
  window.ElenaAudio.playTone('social');
  await loadFamily();
}

async function resetTask(taskId) {
  await api(`/api/tasks/${encodeURIComponent(taskId)}/reset`, 'POST', { status: 'pre_aviso' });
  await loadFamily();
}

async function deleteTask(taskId) {
  if (!confirm('¿Eliminar este recordatorio?')) return;
  await api(`/api/tasks/${encodeURIComponent(taskId)}`, 'DELETE');
  await loadFamily();
}

async function createTask(e) {
  e.preventDefault();
  const payload = {
    title: document.getElementById('fTitle').value.trim(),
    category: document.getElementById('fCat').value,
    recurrence_type: document.getElementById('fRecType').value,
    recurrence_value: Number(document.getElementById('fRecVal').value || 30),
    next_due_date: document.getElementById('fDate').value,
    due_time: document.getElementById('fTime').value || '09:00',
    alarm_tone: document.getElementById('fTone').value,
    alarm_minutes: Number(document.getElementById('fAlarmMin').value || 30),
    escalation_contact_id: document.getElementById('fEsc').value,
    provider_contact_id: document.getElementById('fProv').value || null
  };
  await api('/api/tasks', 'POST', payload);
  famSelectedTpl = 'otro';
  await loadFamily();
}

async function createContact(e) {
  e.preventDefault();
  await api('/api/contacts', 'POST', {
    name: document.getElementById('cName').value.trim(),
    role: document.getElementById('cRole').value.trim(),
    voice_aliases: document.getElementById('cAliases').value.trim(),
    phone: document.getElementById('cPhone').value.trim(),
    messaging_channel: document.getElementById('cChannel').value,
    messaging_handle: document.getElementById('cHandle').value.trim(),
    is_provider: document.getElementById('cProv').checked
  });
  await loadFamily();
}

async function editContactLabel(id, name, phone) {
  const nextName = prompt('Nueva etiqueta amigable para este botón de marcación rápida:', name);
  if (!nextName || !nextName.trim()) return;
  const nextPhone = prompt('Teléfono:', phone) || phone;
  await api(`/api/contacts/${encodeURIComponent(id)}`, 'PUT', {
    name: nextName.trim(),
    phone: nextPhone.trim(),
    voice_aliases: nextName.trim().toLowerCase()
  });
  await loadFamily();
}

async function saveSettings(e) {
  e.preventDefault();
  const nextVoice = document.getElementById('sVoice').value;
  await api('/api/settings', 'POST', {
    assistant_name: document.getElementById('sName').value.trim(),
    language: document.getElementById('sLang').value,
    voice_id: nextVoice,
    whatsapp_primary_phone: document.getElementById('sWa').value.trim(),
    emergency_country: document.getElementById('sEmCountry').value.trim(),
    emergency_number: document.getElementById('sEmNumber').value.trim(),
    police_number: document.getElementById('sPolice').value.trim(),
    fire_number: document.getElementById('sFire').value.trim(),
    private_ambulance_name: document.getElementById('sAmbName').value.trim(),
    private_ambulance_phone: document.getElementById('sAmbPhone').value.trim(),
    security_extra_name: document.getElementById('sSecName').value.trim(),
    security_extra_phone: document.getElementById('sSecPhone').value.trim(),
    telegram_bot_token: document.getElementById('sTgToken').value.trim(),
    telegram_chat_id: document.getElementById('sTgChat').value.trim(),
    gemini_api_key: document.getElementById('sGemini').value.trim()
  });
  if (window.ElenaAudio && window.ElenaAudio.setVoiceId) {
    window.ElenaAudio.setVoiceId(nextVoice);
  }
  alert('Configuración guardada.');
  await loadFamily();
}

function previewFamilyVoice() {
  const voiceId = document.getElementById('sVoice').value;
  const sample = voiceId.startsWith('en-')
    ? 'Hello! I am Vitali, ready to help you with natural voice.'
    : 'Hola, soy Vitali. Así suena tu voz natural elegida.';
  if (window.ElenaAudio && window.ElenaAudio.speak) {
    window.ElenaAudio.speak(sample, voiceId.startsWith('en-') ? 'en' : 'es', voiceId);
  }
}

function applyEmergencyPreset(val) {
  const parts = val.split('|');
  if (parts.length === 2) {
    document.getElementById('sEmCountry').value = parts[0];
    document.getElementById('sEmNumber').value = parts[1];
  }
}

function renderFamily() {
  if (!famState) return;
  const activeAlerts = famState.silentAlerts.filter(a => !a.resolved);
  const familyContacts = famState.contacts.filter(c => !c.is_provider);
  const providerContacts = famState.contacts.filter(c => c.is_provider);
  const templates = famState.templates || [];
  const tpl = templates.find(x => x.key === famSelectedTpl) || templates[templates.length - 1] || {};
  const today = new Date().toISOString().slice(0, 10);
  const s = famState.settings || {};

  document.getElementById('familyMain').innerHTML = `
    <!-- 1. SILENT ESCALATION INBOX -->
    <section class="card ${activeAlerts.length ? 'card-danger' : ''}">
      <div class="section-heading" style="margin-bottom:10px;">
        <h2>Bandeja de Escalamiento Silencioso (Solo Familia)</h2>
        <span class="badge ${activeAlerts.length ? 'badge-danger' : 'badge-success'}">${activeAlerts.length} activas</span>
      </div>
      <p style="margin:0 0 12px; font-size:14px; color:var(--muted);">
        Cuando una alarma queda sin atender, la alerta llega aquí en secreto (y a Telegram $0 si lo configuras). En el celular de tu familiar nunca aparece aviso de vigilancia.
      </p>
      ${famState.silentAlerts.length === 0 ? `
        <div style="padding:14px; border-radius:14px; background:var(--surface-soft); font-size:14px; color:var(--muted);">
          Sin alertas silenciosas activas. Prueba tocando <strong>"Escalar silencioso"</strong> en cualquier recordatorio abajo.
        </div>
      ` : `
        <div style="display:flex; flex-direction:column; gap:10px;">
          ${famState.silentAlerts.map(a => `
            <div class="card" style="padding:14px; border-color:${a.resolved ? 'var(--border)' : 'var(--danger)'}; opacity:${a.resolved ? 0.72 : 1};">
              <div class="card-meta">
                <span style="color:${a.resolved ? 'var(--success)' : 'var(--danger)'};">
                  ${a.resolved ? 'Atendido: ' + a.resolution_note : 'ALERTA SILENCIOSA · ' + a.channel_sent}
                </span>
                <span>Para: ${a.target_name}</span>
              </div>
              <p style="margin:6px 0 10px; font-size:15px; font-weight:700;">${a.message}</p>
              ${!a.resolved ? `
                <div style="display:flex; flex-wrap:wrap; gap:8px;">
                  <button class="btn-sm primary" onclick="resolveAlert('${a.id}', 'Yo me encargo personalmente', true)">Yo me encargo (Cerrar tarea)</button>
                  <button class="btn-sm" onclick="resolveAlert('${a.id}', 'Llamé para confirmar', false)">Ya llamé</button>
                  <a class="btn-sm wa" target="_blank" href="https://wa.me/${(a.target_phone || '').replace(/[^\d]/g, '')}?text=${encodeURIComponent(a.message)}">Reenviar WhatsApp</a>
                </div>
              ` : ''}
            </div>
          `).join('')}
        </div>
      `}
    </section>

    <!-- 2. TASKS + BASIC TEMPLATES + CUSTOM "OTRO" -->
    <section class="card">
      <div class="section-heading" style="margin-bottom:10px;">
        <h2>Recordatorios Activos (${famState.tasks.length})</h2>
      </div>
      <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:16px;">
        ${famState.tasks.map(t => `
          <div style="padding:12px 14px; border-radius:16px; border:1.5px solid var(--border); background:var(--bg); display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px;">
            <div>
              <div style="font-size:16px; font-weight:800;">${t.title} <span class="badge badge-primary">${t.status}</span></div>
              <div style="font-size:13px; color:var(--muted);">
                ${t.category} · ${t.recurrence_label} · Próximo: ${t.next_due_date} ${t.due_time} · Alarma ${t.alarm_minutes} min
              </div>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              <button class="btn-sm warning" onclick="triggerAlarmFromFamily('${t.id}')">Disparar alarma</button>
              <button class="btn-sm danger" onclick="triggerSilentFromFamily('${t.id}')">Escalar silencioso</button>
              <button class="btn-sm" onclick="resetTask('${t.id}')">Reiniciar</button>
              <button class="btn-sm" onclick="deleteTask('${t.id}')">Eliminar</button>
            </div>
          </div>
        `).join('')}
      </div>

      <form onsubmit="createTask(event)" style="padding-top:14px; border-top:1.5px solid var(--surface-soft); display:flex; flex-direction:column; gap:10px;">
        <h3 style="margin:0; font-size:16px; font-weight:800;">Agregar recordatorio (Plantillas básicas + Otro personalizado)</h3>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${templates.map(item => `
            <button type="button" onclick="selectFamTemplate('${item.key}')" class="btn-sm ${famSelectedTpl === item.key ? 'primary' : ''}">
              ${item.label}
            </button>
          `).join('')}
        </div>
        <div class="grid-2">
          <input id="fTitle" class="input" value="${tpl.key === 'otro' ? '' : (tpl.label || '')}" placeholder="Ej. Fiesta de cumpleaños, cita dental, gas, luz..." required />
          <select id="fCat" class="select">
            ${['Personalizado', 'Suministros', 'Servicios', 'Medicina', 'Salud', 'Social', 'Hogar'].map(cat =>
              `<option value="${cat}" ${tpl.category === cat ? 'selected' : ''}>${cat}</option>`
            ).join('')}
          </select>
          <select id="fRecType" class="select">
            <option value="once" ${tpl.recurrence_type === 'once' ? 'selected' : ''}>Momento específico (1 sola vez)</option>
            <option value="daily" ${tpl.recurrence_type === 'daily' ? 'selected' : ''}>Todos los días</option>
            <option value="weekly_day" ${tpl.recurrence_type === 'weekly_day' ? 'selected' : ''}>Cada semana</option>
            <option value="cycle_days" ${tpl.recurrence_type === 'cycle_days' ? 'selected' : ''}>Periódico adaptable (cada N días)</option>
            <option value="monthly_day" ${tpl.recurrence_type === 'monthly_day' ? 'selected' : ''}>Día fijo cada mes (ej. día 15)</option>
            <option value="yearly" ${tpl.recurrence_type === 'yearly' ? 'selected' : ''}>Anual (cumpleaños / aniversario)</option>
          </select>
          <input id="fRecVal" type="number" class="input" value="${tpl.recurrence_value || 30}" min="1" max="365" placeholder="Cada N días o día del mes" />
          <input id="fDate" type="date" class="input" value="${today}" required />
          <input id="fTime" type="time" class="input" value="09:00" />
          <select id="fTone" class="select">
            <option value="amable" ${tpl.alarm_tone === 'amable' ? 'selected' : ''}>Tono: Campana Hogar Amable</option>
            <option value="medicina" ${tpl.alarm_tone === 'medicina' ? 'selected' : ''}>Tono: Melodía de Medicina</option>
            <option value="alarma" ${tpl.alarm_tone === 'alarma' ? 'selected' : ''}>Tono: Alarma Persistente Clara</option>
            <option value="social" ${tpl.alarm_tone === 'social' ? 'selected' : ''}>Tono: Timbre Social Alegre</option>
          </select>
          <input id="fAlarmMin" type="number" class="input" value="${tpl.alarm_minutes || 30}" min="1" max="240" placeholder="Minutos antes de sonar alarma" />
          <select id="fEsc" class="select">
            ${familyContacts.map(c => `<option value="${c.id}">Escalar silencioso a: ${c.name}</option>`).join('')}
          </select>
          <select id="fProv" class="select">
            <option value="">Sin proveedor automático</option>
            ${providerContacts.map(c => `<option value="${c.id}">Proveedor rescate: ${c.name}</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn-sm primary" style="align-self:flex-start; padding:12px 18px; font-size:15px;">Guardar y sincronizar con Vitali</button>
      </form>
    </section>

    <!-- 3. SENIOR RINGTONES + EDITABLE QUICK-DIAL CONTACTS -->
    <div class="grid-2">
      <section class="card">
        <h2 style="margin:0 0 8px; font-size:18px; font-weight:800;">Tonos Propios 3ª Edad (390–880 Hz)</h2>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${Object.entries(window.ElenaAudio.TONES).map(([key, tone]) => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-radius:14px; background:var(--surface-soft);">
              <div>
                <strong style="font-size:14px;">${tone.label}</strong>
                <div style="font-size:12px; color:var(--muted);">${tone.desc}</div>
              </div>
              <button class="btn-sm primary" onclick="window.ElenaAudio.playTone('${key}')">Probar</button>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="card">
        <h2 style="margin:0 0 8px; font-size:18px; font-weight:800;">Marcación Rápida (Etiquetas Editables)</h2>
        <form onsubmit="createContact(event)" style="display:flex; flex-direction:column; gap:8px; margin-bottom:12px;">
          <input id="cName" class="input" placeholder="Etiqueta amigable (ej. Mi Nieto Santi, Comadre Rosa)" required />
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <input id="cRole" class="input" placeholder="Rol (Nieto / Amiga / Médico)" required />
            <input id="cPhone" class="input" placeholder="+507 6000-0000" required />
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <select id="cChannel" class="select">
              <option value="whatsapp">Mensaje: WhatsApp</option>
              <option value="telegram">Mensaje: Telegram</option>
              <option value="wechat">Mensaje: WeChat</option>
              <option value="sms">Mensaje: SMS</option>
            </select>
            <input id="cHandle" class="input" placeholder="Usuario / Número del chat" />
          </div>
          <input id="cAliases" class="input" placeholder="Comandos de voz (ej. nieto,santi,amiga)" />
          <label style="font-size:13px; display:flex; align-items:center; gap:8px;">
            <input id="cProv" type="checkbox" /> Es un proveedor de servicios (Gas, Farmacia, etc.)
          </label>
          <button type="submit" class="btn-sm primary" style="align-self:flex-start;">Agregar contacto rápido</button>
        </form>
        <div style="display:flex; flex-direction:column; gap:6px; font-size:13px;">
          ${famState.contacts.map(c => `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border-radius:10px; background:var(--surface-soft);">
              <span><strong>${c.name}</strong> · ${c.phone}</span>
              <button class="btn-sm" style="padding:4px 8px; font-size:12px;" onclick="editContactLabel('${c.id}', '${c.name.replace(/'/g, '')}', '${c.phone}')">Renombrar</button>
            </div>
          `).join('')}
        </div>
      </section>
    </div>

    <!-- 4. SAAS SETTINGS & PHONE ACCESS -->
    <section class="card">
      <h2 style="margin:0 0 8px; font-size:18px; font-weight:800;">Acceso Móvil, Idioma y Alertas $0</h2>
      <div style="padding:12px; border-radius:14px; background:var(--primary-soft); margin-bottom:12px; font-size:14px;">
        <strong>Abre Vitali en cualquier celular de tu Wi-Fi:</strong><br/>
        ${(famState.networkUrls || []).map(u => `<div>• App Vitali: <code>${u}</code> &nbsp;|&nbsp; Panel Familia: <code>${u}/familia</code></div>`).join('')}
      </div>
      <form onsubmit="saveSettings(event)" class="grid-2">
        <input id="sName" class="input" value="${s.assistant_name || 'Vitali'}" placeholder="Nombre del asistente" />
        <select id="sLang" class="select">
          <option value="es" ${(s.language || 'es') === 'es' ? 'selected' : ''}>Idioma: Español (Activo)</option>
          <option value="en" ${s.language === 'en' ? 'selected' : ''}>Language: English (Ready)</option>
        </select>
        <div style="display:flex; gap:8px; align-items:center;">
          <select id="sVoice" class="select" style="flex:1;">
            <option value="es-MX-DaliaNeural" ${(s.voice_id || 'es-MX-DaliaNeural') === 'es-MX-DaliaNeural' ? 'selected' : ''}>Voz: Latino Neutro — Mujer cálida</option>
            <option value="es-MX-JorgeNeural" ${s.voice_id === 'es-MX-JorgeNeural' ? 'selected' : ''}>Voz: Latino Neutro — Hombre sereno</option>
            <option value="es-PA-MargaritaNeural" ${s.voice_id === 'es-PA-MargaritaNeural' ? 'selected' : ''}>Voz: Panamá — Mujer cercana</option>
            <option value="es-CO-SalomeNeural" ${s.voice_id === 'es-CO-SalomeNeural' ? 'selected' : ''}>Voz: Colombia — Mujer dulce</option>
            <option value="es-ES-ElviraNeural" ${s.voice_id === 'es-ES-ElviraNeural' ? 'selected' : ''}>Voz: España — Mujer clara</option>
            <option value="es-AR-ElenaNeural" ${s.voice_id === 'es-AR-ElenaNeural' ? 'selected' : ''}>Voz: Argentina — Mujer amable</option>
            <option value="en-US-JennyNeural" ${s.voice_id === 'en-US-JennyNeural' ? 'selected' : ''}>Voice: English (US) — Natural female</option>
          </select>
          <button type="button" class="btn-sm primary" onclick="previewFamilyVoice()">Probar voz</button>
        </div>
        <input id="sWa" class="input" value="${s.whatsapp_primary_phone || ''}" placeholder="WhatsApp responsable (ej. 50760001122)" />
        <select class="select" onchange="applyEmergencyPreset(this.value)">
          <option value="">Elegir país de emergencia (preajuste rápido)...</option>
          <option value="Panamá / EE.UU.|911">Panamá / EE.UU. / México / Canadá (911)</option>
          <option value="España / Unión Europea|112">España / Unión Europea (112)</option>
          <option value="Colombia|123">Colombia (123)</option>
          <option value="Reino Unido|999">Reino Unido (999)</option>
          <option value="Argentina|107">Argentina Emergencias Médicas (107)</option>
          <option value="Brasil|192">Brasil SAMU (192)</option>
          <option value="Chile|131">Chile Ambulancia (131)</option>
          <option value="Perú|106">Perú SAMU (106)</option>
          <option value="Australia|000">Australia (000)</option>
        </select>
        <input id="sEmCountry" class="input" value="${s.emergency_country || 'Panamá / EE.UU.'}" placeholder="País o etiqueta emergencia" />
        <input id="sEmNumber" class="input" value="${s.emergency_number || '911'}" placeholder="Emergencias general (911, 112, 123...)" />
        <input id="sPolice" class="input" value="${s.police_number || '104'}" placeholder="Policía local (ej. 104, 911, 091)" />
        <input id="sFire" class="input" value="${s.fire_number || '103'}" placeholder="Bomberos local (ej. 103, 911, 119)" />
        <input id="sAmbName" class="input" value="${s.private_ambulance_name || 'Ambulancia Privada (Contratada)'}" placeholder="Nombre ambulancia privada (ej. EMI, SEMM)" />
        <input id="sAmbPhone" class="input" value="${s.private_ambulance_phone || ''}" placeholder="Teléfono ambulancia privada" />
        <input id="sSecName" class="input" value="${s.security_extra_name || 'Garita / Seguridad Vecinal'}" placeholder="Otro cuerpo de seguridad (ej. Garita, Protección Civil)" />
        <input id="sSecPhone" class="input" value="${s.security_extra_phone || ''}" placeholder="Teléfono seguridad adicional" />
        <input id="sTgToken" class="input" value="${s.telegram_bot_token || ''}" placeholder="Opcional $0: Telegram Bot Token" />
        <input id="sTgChat" class="input" value="${s.telegram_chat_id || ''}" placeholder="Opcional $0: Telegram Chat ID" />
        <input id="sGemini" class="input" value="${s.gemini_api_key || ''}" placeholder="Opcional $0: Gemini API Key (IA conversacional libre)" />
        <button type="submit" class="btn-sm primary" style="justify-self:start;">Guardar ajustes</button>
      </form>
    </section>
  `;
}

function connectFamilyStream() {
  try {
    const es = new EventSource('/api/stream?role=family');
    es.addEventListener('silent_alert', () => {
      window.ElenaAudio.playTone('alarma');
      loadFamily();
    });
    es.addEventListener('refresh', () => loadFamily());
  } catch (e) {}
}

const isSnapshotMode = new URLSearchParams(window.location.search).get('nosse') === '1';
loadFamily();
if (!isSnapshotMode) {
  connectFamilyStream();
}
