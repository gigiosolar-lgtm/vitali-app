const crypto = require('node:crypto');
const { addDaysISO } = require('./db');

const NEURAL_VOICES = [
  { id: 'es-MX-DaliaNeural', label: 'Latino Neutro (Mujer cálida)', lang: 'es', region: 'Latinoamérica' },
  { id: 'es-MX-JorgeNeural', label: 'Latino Neutro (Hombre amable)', lang: 'es', region: 'Latinoamérica' },
  { id: 'es-PA-MargaritaNeural', label: 'Panamá (Mujer natural)', lang: 'es', region: 'Panamá' },
  { id: 'es-CO-SalomeNeural', label: 'Colombia (Mujer suave)', lang: 'es', region: 'Colombia' },
  { id: 'es-ES-ElviraNeural', label: 'España (Mujer natural)', lang: 'es', region: 'España' },
  { id: 'es-AR-ElenaNeural', label: 'Argentina (Mujer cálida)', lang: 'es', region: 'Argentina' },
  { id: 'en-US-JennyNeural', label: 'English US (Warm female)', lang: 'en', region: 'USA' }
];

const MONTHS_ES = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
  julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12
};

const WEEKDAYS_ES = {
  domingo: 0, lunes: 1, martes: 2, miercoles: 3, miércoles: 3, jueves: 4, viernes: 5, sabado: 6, sábado: 6
};

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function parseSpanishTime(raw) {
  const lower = String(raw || '').toLowerCase();
  const m = lower.match(/(?:a\s+las?\s+|las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|de la ma[nñ]ana|de la tarde|de la noche)?/);
  if (!m) return null;
  // Avoid matching day numbers like "el 15" unless preceded by "a las" or followed by am/pm/tarde/mañana/colon
  const hasExplicitTimeCue = /a\s+las?\s+\d|:\d{2}|am|pm|a\.m\.|p\.m\.|ma[nñ]ana|tarde|noche/.test(m[0]);
  if (!hasExplicitTimeCue) return null;

  let hour = Number(m[1]);
  const min = Number(m[2] || 0);
  const period = (m[3] || '').trim();
  if (hour > 23 || min > 59) return null;
  if (/pm|p\.m\.|tarde|noche/.test(period) && hour < 12) hour += 12;
  if (/am|a\.m\.|ma[nñ]ana/.test(period) && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function parseSpanishDate(raw) {
  const now = new Date();
  const todayISO = now.toISOString().slice(0, 10);
  const lower = String(raw || '').toLowerCase();

  if (/\bpasado\s+ma[nñ]ana\b/.test(lower)) return addDaysISO(todayISO, 2);
  if (/\bma[nñ]ana\b/.test(lower) && !/de\s+la\s+ma[nñ]ana/.test(lower)) return addDaysISO(todayISO, 1);
  if (/\bhoy\b/.test(lower)) return todayISO;

  // "6 de julio" / "30 de octubre"
  const monthMatch = lower.match(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
  if (monthMatch) {
    const day = Number(monthMatch[1]);
    const month = MONTHS_ES[monthMatch[2]];
    let year = now.getFullYear();
    const candidate = new Date(year, month - 1, day, 12, 0, 0);
    if (candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) year += 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // "el día 15"
  const dayOnly = lower.match(/\bel\s+d[ií]a\s+(\d{1,2})\b/);
  if (dayOnly) {
    const day = Math.min(28, Math.max(1, Number(dayOnly[1])));
    let year = now.getFullYear();
    let month = now.getMonth() + 1;
    if (day < now.getDate()) {
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // Weekday ("el viernes", "próximo lunes")
  for (const [dayName, targetDow] of Object.entries(WEEKDAYS_ES)) {
    const rx = new RegExp(`\\b${dayName}\\b`, 'i');
    if (rx.test(lower)) {
      const diff = (targetDow - now.getDay() + 7) % 7 || 7;
      return addDaysISO(todayISO, diff);
    }
  }

  return todayISO;
}

function parseRecurrence(raw) {
  const lower = normalizeText(raw);
  if (/todos los dias|diario|cada dia|diariamente/.test(lower)) {
    return { recurrence_type: 'daily', recurrence_value: 1, label: 'todos los días' };
  }
  const everyDays = lower.match(/cada\s+(\d+)\s+dias/);
  if (everyDays) {
    const n = Number(everyDays[1]);
    return { recurrence_type: 'cycle_days', recurrence_value: n, label: `cada ${n} días` };
  }
  const everyMonths = lower.match(/cada\s+(\d+)\s+meses/);
  if (everyMonths) {
    const n = Number(everyMonths[1]);
    return { recurrence_type: 'cycle_days', recurrence_value: n * 30, label: `cada ${n} meses` };
  }
  if (/cada semana|semanal|todos los (lunes|martes|miercoles|jueves|viernes|sabados|domingos)/.test(lower)) {
    return { recurrence_type: 'weekly_day', recurrence_value: 1, label: 'cada semana' };
  }
  if (/quincenal|cada 15 dias/.test(lower)) {
    return { recurrence_type: 'cycle_days', recurrence_value: 15, label: 'cada 15 días' };
  }
  if (/cada mes|mensual|todos los meses/.test(lower)) {
    const dayM = lower.match(/dia\s+(\d{1,2})/);
    return { recurrence_type: 'monthly_day', recurrence_value: dayM ? Number(dayM[1]) : 15, label: 'cada mes' };
  }
  if (/cada ano|anual|todos los anos|cumpleanos|navidad/.test(lower)) {
    return { recurrence_type: 'yearly', recurrence_value: 1, label: 'cada año' };
  }
  return { recurrence_type: 'once', recurrence_value: 0, label: 'una vez' };
}

function inferCategory(raw) {
  const lower = normalizeText(raw);
  if (/pastilla|medicina|medicamento|insulina|jarabe|vitamina|presion/.test(lower)) return { category: 'Medicina', tone: 'medicina', alarm: 15 };
  if (/medico|doctor|hospital|clinica|dentista|maternidad|prenatal|analisis|laboratorio/.test(lower)) return { category: 'Salud', tone: 'medicina', alarm: 45 };
  if (/gas|garrafon|agua potable|tanque/.test(lower)) return { category: 'Suministros', tone: 'amable', alarm: 30 };
  if (/luz|electricidad|pagar|agua|internet|alquiler|tarjeta|banco|factura|recibo/.test(lower)) return { category: 'Servicios', tone: 'amable', alarm: 60 };
  if (/carro|auto|taller|llanta|aceite|aire acondicionado|mantenimiento/.test(lower)) return { category: 'Auto / Hogar', tone: 'amable', alarm: 60 };
  if (/viaje|boleto|vuelo|hotel|pasaporte|vacaciones|massachusetts/.test(lower)) return { category: 'Viajes', tone: 'social', alarm: 60 };
  if (/entreno|entrenamiento|partido|juego|carrera|gimnasio|deporte/.test(lower)) return { category: 'Deporte', tone: 'amable', alarm: 30 };
  if (/escuela|colegio|clase|examen|notas|tarea escolar/.test(lower)) return { category: 'Escuela', tone: 'amable', alarm: 45 };
  if (/compra|super|mercado/.test(lower)) return { category: 'Compras', tone: 'amable', alarm: 30 };
  if (/reunion|amiga|cumpleanos|fiesta|almuerzo|cena|cafe|familia/.test(lower)) return { category: 'Social', tone: 'social', alarm: 30 };
  return { category: 'Personalizado', tone: 'amable', alarm: 30 };
}

function cleanReminderTitle(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/^(vitali[\s,]*)/i, '');
  t = t.replace(/^(por favor[\s,]*)/i, '');
  t = t.replace(/^(recu[eé]rdame|recuerda|ponme un recordatorio para|ponme un recordatorio de|ponme|ag[eé]ndame|agenda|an[oó]tame|anota|programa|crear? un recordatorio de|crear? recordatorio para|crear? recordatorio)\s+/i, '');
  t = t.replace(/^(que tengo que|que debo|de|para)\s+/i, '');
  // Strip trailing date/time/recurrence phrases cleanly so the title stays crisp
  t = t.replace(/\s+(todos los d[ií]as|cada\s+\d+\s+(?:d[ií]as|meses)|cada\s+(?:semana|mes|a[nñ]o)|mensualmente|semanalmente|diariamente).*$/i, '');
  t = t.replace(/\s+(a\s+las?\s+\d{1,2}(?::\d{2})?(?:\s*(?:am|pm|a\.m\.|p\.m\.|de la ma[nñ]ana|de la tarde|de la noche))?).*$/i, '');
  t = t.replace(/\s+(hoy|ma[nñ]ana|pasado ma[nñ]ana|el\s+pr[oó]ximo\s+\w+|el\s+(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)|el\s+d[ií]a\s+\d{1,2}|el\s+\d{1,2}\s+de\s+\w+).*$/i, '');
  t = t.replace(/[.,;?!]+$/, '').trim();
  if (!t) t = String(raw || 'Recordatorio').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function findBestMatchingTask(tasks, text) {
  const norm = normalizeText(text);
  const words = norm.split(/\s+/).filter(w => w.length >= 3 && !['para', 'esto', 'este', 'esta', 'como', 'todo', 'tengo', 'hice', 'compre', 'tome', 'pague', 'cancela', 'cambia', 'mueve', 'reagenda', 'elimina', 'recordatorio', 'cita'].includes(w));
  let best = null;
  let bestScore = 0;
  for (const task of tasks) {
    if (task.status === 'cancelado') continue;
    const tNorm = normalizeText(task.title + ' ' + task.category);
    let score = 0;
    for (const w of words) {
      if (tNorm.includes(w)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = task;
    }
  }
  return bestScore > 0 ? best : null;
}

function findMatchingContact(contacts, settings, text) {
  const norm = normalizeText(text);
  if (/\b911\b|\b112\b|\b123\b|\b999\b|emergencia/.test(norm)) {
    return { name: `Emergencias ${settings.emergency_number || '911'}`, phone: settings.emergency_number || '911', messaging_channel: 'tel' };
  }
  if (/policia/.test(norm)) {
    return { name: `Policía ${settings.police_number || '104'}`, phone: settings.police_number || '104', messaging_channel: 'tel' };
  }
  if (/bombero/.test(norm)) {
    return { name: `Bomberos ${settings.fire_number || '103'}`, phone: settings.fire_number || '103', messaging_channel: 'tel' };
  }
  if (/ambulancia/.test(norm) && settings.private_ambulance_phone) {
    return { name: settings.private_ambulance_name || 'Ambulancia Privada', phone: settings.private_ambulance_phone, messaging_channel: 'tel' };
  }
  for (const c of contacts) {
    const aliases = normalizeText(`${c.name},${c.role},${c.voice_aliases}`).split(',').map(s => s.trim()).filter(Boolean);
    if (aliases.some(a => a.length >= 3 && norm.includes(a))) {
      return c;
    }
  }
  return null;
}

async function tryGeminiIntent(text, snapshot, apiKey) {
  if (!apiKey) return null;
  try {
    const pendingTitles = snapshot.tasks.filter(t => t.status !== 'cancelado').map(t => `${t.id}:${t.title}`).slice(0, 15).join(', ');
    const contactList = snapshot.contacts.map(c => `${c.name}(${c.phone})`).slice(0, 10).join(', ');
    const today = new Date().toISOString().slice(0, 10);

    const prompt = `Eres Vitali, un asistente personal cálido y humano en español. Hoy es ${today}.
Tareas actuales: [${pendingTitles || 'ninguna'}].
Contactos actuales: [${contactList || 'ninguno'}].
El usuario dice: "${text}"

Responde SOLO con un objeto JSON válido con esta estructura:
{
  "intent": "create_task" | "add_shopping" | "complete_task" | "reschedule_task" | "cancel_task" | "create_event" | "call_contact" | "message_contact" | "query_agenda" | "query_shopping" | "chat",
  "title": "string opcional",
  "date": "YYYY-MM-DD opcional",
  "time": "HH:MM opcional",
  "recurrence_type": "once|daily|weekly_day|cycle_days|monthly_day|yearly",
  "recurrence_value": 0,
  "items": ["array de productos si es add_shopping"],
  "target_query": "nombre de tarea o contacto si aplica",
  "group_name": "Amigas|Familia|Vecinos|Escuela|Otro",
  "reply": "respuesta corta, cálida, muy humana y natural en español (máximo 2 frases)"
}`;

    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.3 }
      })
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function executeVoiceCommand(store, rawText, broadcast) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { ok: false, action: 'empty', spokenReply: 'No alcancé a escucharte bien. ¿Me repites qué necesitas?' };
  }

  const snap = store.getSnapshot(false);
  const norm = normalizeText(text);
  const userName = snap.settings.user_name ? `, ${snap.settings.user_name}` : '';
  const apiKey = process.env.GEMINI_API_KEY || snap.settings.gemini_api_key || '';

  // Optional Gemini Brain for rich conversational NLU
  const ai = apiKey ? await tryGeminiIntent(text, snap, apiKey) : null;

  // Determine intent (AI first if available, otherwise rock-solid Spanish NLP engine)
  let intent = ai?.intent || '';
  if (!intent) {
    if (/^(hola|buenos dias|buenas tardes|buenas noches|como estas|que tal|gracias|muchas gracias)/.test(norm) && norm.split(' ').length <= 6) {
      intent = 'chat';
    } else if (/(llama|llamar|marca|marcar|emergencia|911|112|policia|bombero|ambulancia)/.test(norm) && !/recuerd|agenda|cita/.test(norm)) {
      intent = 'call_contact';
    } else if (/(whatsapp|telegram|wechat|mensaje|escribe|escribir|manda.*mensaje)/.test(norm) && !/invit|reunion|fiesta/.test(norm)) {
      intent = 'message_contact';
    } else if (/(agrega|anade|pon|anota|apunta|falta|necesito comprar).*(compra|super|mercado)/.test(norm) || /^(agrega|anade|comprar)\s+/.test(norm)) {
      intent = 'add_shopping';
    } else if (/^ya\s+(compre|tome|pague|hice|fui|termine|complete|listo)/.test(norm) || /(marca.*como listo|ya quedo|ya lo hice)/.test(norm)) {
      intent = 'complete_task';
    } else if (/(cambia|reagenda|reprograma|mueve|pospon)/.test(norm)) {
      intent = 'reschedule_task';
    } else if (/(cancela|borra|elimina|quita|no voy a ir)/.test(norm)) {
      intent = 'cancel_task';
    } else if (/(crea|organiza|haz|programa).*(reunion|fiesta|cumpleanos|cafe|almuerzo|grupo|invitacion)/.test(norm)) {
      intent = 'create_event';
    } else if (/(que falta|lista de compras|que hay en compras|que tengo que comprar)/.test(norm)) {
      intent = 'query_shopping';
    } else if (/(que tengo|cual es mi agenda|que hay hoy|que hay esta semana|mis pendientes|lee mi dia)/.test(norm)) {
      intent = 'query_agenda';
    } else if (/(recuerd|ponme|agenda|anota|programa|avisa|tengo que|debo|cita|pastilla|medicina|pagar|taller|viaje|boleto|entreno)/.test(norm)) {
      intent = 'create_task';
    } else {
      intent = 'chat';
    }
  }

  // ---- EXECUTE REAL DATABASE ACTIONS ----
  if (intent === 'create_task') {
    const title = (ai?.title && ai.title.trim()) || cleanReminderTitle(text);
    const dueDate = ai?.date || parseSpanishDate(text);
    const dueTime = ai?.time || parseSpanishTime(text) || '09:00';
    const rec = ai?.recurrence_type
      ? { recurrence_type: ai.recurrence_type, recurrence_value: Number(ai.recurrence_value || 0), label: ai.recurrence_type }
      : parseRecurrence(text);
    const meta = inferCategory(title + ' ' + text);
    const id = 't_' + crypto.randomBytes(4).toString('hex');

    store.db.prepare(`
      INSERT INTO tasks (
        id, title, category, recurrence_type, recurrence_value, pre_notice_days,
        next_due_date, due_time, status, pre_question, due_question,
        alarm_tone, alarm_minutes, escalation_contact_id, provider_contact_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pre_aviso', ?, ?, ?, ?, NULL, NULL)
    `).run(
      id, title, meta.category, rec.recurrence_type, rec.recurrence_value,
      rec.recurrence_type === 'daily' ? 0 : 2,
      dueDate, dueTime,
      `Pronto toca: ${title}. ¿Lo recuerdas?`,
      `Hoy toca: ${title}. ¿Ya pudiste hacerlo?`,
      meta.tone, meta.alarm
    );

    store.log('VOZ_ORDEN', `Recordatorio creado por voz: "${title}" (${dueDate} ${dueTime}).`, true);
    broadcast('refresh', { reason: 'voice_task_created', taskId: id });
    const reply = ai?.reply || `¡Listo${userName}! Ya agendé "${title}" para el ${dueDate} a las ${dueTime}. Yo te avisaré a tiempo.`;
    return { ok: true, action: 'create_task', taskId: id, uiTab: 'hoy', spokenReply: reply };
  }

  if (intent === 'add_shopping') {
    let items = Array.isArray(ai?.items) && ai.items.length ? ai.items : [];
    if (items.length === 0) {
      let cleaned = text
        .replace(/^(vitali[\s,]*)/i, '')
        .replace(/^(agrega|a[nñ]ade|pon|anota|apunta|necesito comprar|comprar)\s+/i, '')
        .replace(/\s+(a|en)\s+(mi\s+|la\s+|las\s+|mis\s+)?(lista\s+de\s+)?(compras|s[uú]per|supermercado|mercado).*$/i, '')
        .trim();
      items = cleaned.split(/,| y /i).map(s => s.trim()).filter(Boolean);
    }
    if (items.length === 0) {
      return { ok: true, action: 'clarify', uiTab: 'super', spokenReply: '¿Qué productos quieres que agregue a tu lista de compras?' };
    }
    const stmt = store.db.prepare('INSERT INTO supermarket_items (id, name, frequency_label, needed) VALUES (?, ?, ?, 1)');
    const added = [];
    for (const rawItem of items) {
      const clean = rawItem.charAt(0).toUpperCase() + rawItem.slice(1);
      stmt.run('s_' + crypto.randomBytes(4).toString('hex'), clean, 'Dictado por voz');
      added.push(clean);
    }
    store.log('VOZ_COMPRAS', `Agregados por voz a Compras: ${added.join(', ')}.`, true);
    broadcast('refresh', { reason: 'voice_shopping_added' });
    const reply = ai?.reply || `Perfecto${userName}, ya agregué ${added.join(', ')} a tu lista de compras.`;
    return { ok: true, action: 'add_shopping', items: added, uiTab: 'super', spokenReply: reply };
  }

  if (intent === 'complete_task') {
    const match = findBestMatchingTask(snap.tasks, ai?.target_query || text);
    if (!match) {
      return { ok: true, action: 'not_found', uiTab: 'hoy', spokenReply: 'No encontré ese pendiente activo en tu agenda. Dime el nombre exacto o créalo primero.' };
    }
    const nextDue = store.computeNextDueDate(match);
    store.db.prepare("UPDATE tasks SET status = 'completado', next_due_date = ?, last_channel = 'Voz', last_completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(nextDue, match.id);
    store.log('VOZ_COMPLETADO', `"${match.title}" completado por voz.`, true);
    broadcast('refresh', { reason: 'voice_task_completed', taskId: match.id });
    const reply = ai?.reply || `¡Muy bien${userName}! Ya marqué "${match.title}" como completado.`;
    return { ok: true, action: 'complete_task', taskId: match.id, uiTab: 'hoy', spokenReply: reply };
  }

  if (intent === 'reschedule_task') {
    const match = findBestMatchingTask(snap.tasks, ai?.target_query || text);
    if (!match) {
      return { ok: true, action: 'not_found', uiTab: 'hoy', spokenReply: '¿Cuál recordatorio quieres cambiar de fecha? Dime el nombre del evento.' };
    }
    const nextDate = ai?.date || parseSpanishDate(text);
    const nextTime = ai?.time || parseSpanishTime(text) || match.due_time || '09:00';
    store.db.prepare("UPDATE tasks SET next_due_date = ?, due_time = ?, status = 'pre_aviso', updated_at = datetime('now') WHERE id = ?").run(nextDate, nextTime, match.id);
    store.log('VOZ_REAGENDADO', `"${match.title}" reagendado por voz para ${nextDate} ${nextTime}.`, true);
    broadcast('refresh', { reason: 'voice_task_rescheduled', taskId: match.id });
    const reply = ai?.reply || `Listo${userName}, cambié "${match.title}" para el ${nextDate} a las ${nextTime}.`;
    return { ok: true, action: 'reschedule_task', taskId: match.id, uiTab: 'hoy', spokenReply: reply };
  }

  if (intent === 'cancel_task') {
    const match = findBestMatchingTask(snap.tasks, ai?.target_query || text);
    if (!match) {
      return { ok: true, action: 'not_found', uiTab: 'hoy', spokenReply: 'No encontré ese evento para cancelar. Revisa tu pestaña Hoy para ver los activos.' };
    }
    store.db.prepare("UPDATE tasks SET status = 'cancelado', updated_at = datetime('now') WHERE id = ?").run(match.id);
    store.log('VOZ_CANCELADO', `"${match.title}" cancelado por voz.`, true);
    broadcast('refresh', { reason: 'voice_task_cancelled', taskId: match.id });
    const reply = ai?.reply || `Entendido${userName}, ya cancelé "${match.title}" y lo saqué de tu calendario.`;
    return { ok: true, action: 'cancel_task', taskId: match.id, uiTab: 'hoy', spokenReply: reply };
  }

  if (intent === 'create_event') {
    const title = (ai?.title && ai.title.trim()) || cleanReminderTitle(text);
    const evDate = ai?.date || parseSpanishDate(text);
    const evTime = ai?.time || parseSpanishTime(text) || '16:00';
    const groupName = ai?.group_name || (/familia|abuela|mama|papa/.test(norm) ? 'Familia' : /vecin/.test(norm) ? 'Vecinos' : /escuela|colegio/.test(norm) ? 'Escuela' : 'Amigas');
    const id = 'ev_' + crypto.randomBytes(4).toString('hex');
    const token = 'inv-' + crypto.randomBytes(4).toString('hex');
    store.db.prepare('INSERT INTO group_events (id, token, title, group_name, event_date, event_time, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id, token, title, groupName, evDate, evTime, snap.settings.user_name || 'Usuario'
    );
    store.log('VOZ_GRUPO', `Reunión creada por voz: "${title}" (${evDate} ${evTime}).`, true);
    broadcast('refresh', { reason: 'voice_event_created', eventId: id });
    const reply = ai?.reply || `¡Hecho${userName}! Creé "${title}" para el ${evDate} a las ${evTime} en tu grupo de ${groupName}. Ya puedes tocar Invitar por WhatsApp.`;
    return { ok: true, action: 'create_event', eventId: id, uiTab: 'grupos', spokenReply: reply };
  }

  if (intent === 'call_contact' || intent === 'message_contact') {
    const contact = findMatchingContact(snap.contacts, snap.settings, ai?.target_query || text);
    if (!contact) {
      return {
        ok: true,
        action: 'open_contacts',
        uiTab: 'llamar',
        spokenReply: 'Todavía no tienes ese contacto guardado. Te abro la pestaña Llamar para que lo agregues en un segundo.'
      };
    }
    if (intent === 'call_contact') {
      store.log('VOZ_LLAMADA', `Llamada iniciada por voz a ${contact.name}.`, true);
      return {
        ok: true,
        action: 'call_contact',
        contact,
        uiTab: 'llamar',
        spokenReply: `Llamando ahora mismo a ${contact.name}.`
      };
    }
    store.log('VOZ_MENSAJE', `Chat abierto por voz con ${contact.name}.`, true);
    return {
      ok: true,
      action: 'message_contact',
      contact,
      uiTab: 'llamar',
      spokenReply: `Abriendo el chat con ${contact.name} ahora mismo.`
    };
  }

  if (intent === 'query_shopping') {
    const missing = snap.supermarket.filter(i => i.needed).map(i => i.name);
    const reply = missing.length
      ? `En tu lista de compras tienes pendiente: ${missing.join(', ')}.`
      : 'Tu lista de compras está vacía por ahora. Dime qué quieres agregar y yo lo anoto.';
    return { ok: true, action: 'query_shopping', uiTab: 'super', spokenReply: reply };
  }

  if (intent === 'query_agenda') {
    const active = snap.tasks.filter(t => t.status !== 'completado' && t.status !== 'cancelado');
    const reply = active.length
      ? `Tienes ${active.length} pendientes activos: ${active.slice(0, 4).map(t => `${t.title} (${t.next_due_date} a las ${t.due_time})`).join(', ')}.`
      : `Tu agenda está completamente despejada${userName}. Si quieres programar algo, solo dímelo.`;
    return { ok: true, action: 'query_agenda', uiTab: 'hoy', spokenReply: reply };
  }

  // Warm conversational response
  if (ai?.reply) {
    return { ok: true, action: 'chat', spokenReply: ai.reply };
  }
  if (/gracias/.test(norm)) {
    return { ok: true, action: 'chat', spokenReply: `¡Con mucho gusto${userName}! Aquí estoy para cuando me necesites.` };
  }
  if (/hola|buenos dias|buenas tardes|buenas noches|como estas/.test(norm)) {
    return {
      ok: true,
      action: 'chat',
      spokenReply: `¡Hola${userName}! Qué gusto escucharte. Puedes decirme por ejemplo: "Recuérdame comprar gas el viernes a las 9", "Agrega leche y café a compras" o "¿Qué tengo hoy?"`
    };
  }
  return {
    ok: true,
    action: 'chat',
    spokenReply: `Te escuché decir "${text}". Para ejecutar una acción dime por ejemplo: "Recuérdame pagar la luz el día 15", "Agrega pan a compras", "Crea una reunión con amigas el sábado" o "Llama a mi médico".`
  };
}

module.exports = { NEURAL_VOICES, executeVoiceCommand };
