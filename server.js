const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { createDatabase } = require('./db');
const { NEURAL_VOICES, executeVoiceCommand } = require('./voice_brain');

let MsEdgeTTS = null;
let OUTPUT_FORMAT = null;
try {
  ({ MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts'));
} catch {
  MsEdgeTTS = null;
}

const TTS_CACHE = new Map();
const TTS_CACHE_MAX = 60;

async function synthesizeNeuralMp3(text, voiceId) {
  if (!MsEdgeTTS) throw new Error('Neural TTS unavailable');
  const cleanText = String(text || '').trim().slice(0, 420);
  const validVoice = NEURAL_VOICES.some(v => v.id === voiceId) ? voiceId : 'es-MX-DaliaNeural';
  const cacheKey = `${validVoice}::${cleanText}`;
  if (TTS_CACHE.has(cacheKey)) return TTS_CACHE.get(cacheKey);

  const tts = new MsEdgeTTS();
  await tts.setMetadata(validVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(cleanText);
  const chunks = [];
  for await (const chunk of audioStream) chunks.push(chunk);
  const buf = Buffer.concat(chunks);
  if (buf.length < 500) throw new Error('Empty neural audio');

  if (TTS_CACHE.size >= TTS_CACHE_MAX) {
    const firstKey = TTS_CACHE.keys().next().value;
    TTS_CACHE.delete(firstKey);
  }
  TTS_CACHE.set(cacheKey, buf);
  return buf;
}

const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function getLocalNetworkUrls(port) {
  const urls = [`http://localhost:${port}`];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

async function sendOptionalTelegramAlert(store, text) {
  const tokenRow = store.db.prepare("SELECT value FROM app_settings WHERE key = 'telegram_bot_token'").get();
  const chatRow = store.db.prepare("SELECT value FROM app_settings WHERE key = 'telegram_chat_id'").get();
  const token = tokenRow ? tokenRow.value.trim() : '';
  const chatId = chatRow ? chatRow.value.trim() : '';
  if (!token || !chatId) return { sent: false, reason: 'not_configured' };

  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text })
    });
    return { sent: resp.ok, status: resp.status };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}

function createServer(options = {}) {
  const store = createDatabase(options.dbPath);
  const sseClients = new Set();

  function broadcast(eventName, payload, scope = 'all') {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      if (scope === 'family' && client.role !== 'family') continue;
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    // ---- SSE REAL-TIME STREAM ----
    if (req.method === 'GET' && pathname === '/api/stream') {
      const role = parsedUrl.searchParams.get('role') || 'mom';
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ role, time: new Date().toISOString() })}\n\n`);
      const client = { res, role };
      sseClients.add(client);
      req.on('close', () => sseClients.delete(client));
      return;
    }

    // ---- API ROUTES ----
    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, uptime: process.uptime(), languages: ['es', 'en'], neuralTts: Boolean(MsEdgeTTS) });
      }

      if (req.method === 'GET' && pathname === '/api/voices') {
        return sendJson(res, 200, { voices: NEURAL_VOICES });
      }

      // Real human neural voice TTS ($0/month, multiple accents)
      if (req.method === 'POST' && pathname === '/api/tts') {
        const body = await parseBody(req);
        const text = String(body.text || '').trim();
        if (!text) return sendJson(res, 400, { error: 'Falta texto para hablar' });
        const savedVoice = store.db.prepare("SELECT value FROM app_settings WHERE key = 'voice_id'").get();
        const voiceId = body.voice_id || (savedVoice ? savedVoice.value : 'es-MX-DaliaNeural');
        try {
          const mp3 = await synthesizeNeuralMp3(text, voiceId);
          res.writeHead(200, {
            'Content-Type': 'audio/mpeg',
            'Content-Length': mp3.length,
            'Cache-Control': 'public, max-age=3600'
          });
          return res.end(mp3);
        } catch (err) {
          return sendJson(res, 503, { error: 'Fallback to device voice', detail: err.message });
        }
      }

      // Real Alexa-style voice command executor (creates/updates/cancels tasks, shopping, events, calls)
      if (req.method === 'POST' && pathname === '/api/voice-command') {
        const body = await parseBody(req);
        const result = await executeVoiceCommand(store, body.text, broadcast);
        return sendJson(res, 200, result);
      }

      if (req.method === 'GET' && pathname === '/api/templates') {
        return sendJson(res, 200, { templates: store.TASK_TEMPLATES });
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        const role = parsedUrl.searchParams.get('role') || 'family';
        const includeSilent = role === 'family';
        const snap = store.getSnapshot(includeSilent);
        const port = server.address() ? server.address().port : 3030;
        return sendJson(res, 200, {
          ...snap,
          networkUrls: getLocalNetworkUrls(port)
        });
      }

      // Respond to a task (2-step flow: pre_aviso -> confirmado/refuerzo -> dia_clave -> completado/esperando_rescate)
      const respondMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/respond$/);
      if (req.method === 'POST' && respondMatch) {
        const taskId = decodeURIComponent(respondMatch[1]);
        const body = await parseBody(req);
        const answer = body.answer; // 'yes' | 'no'
        const channel = body.channel || 'App';
        const task = store.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
        if (!task) return sendJson(res, 404, { error: 'Tarea no encontrada' });

        let newStatus = task.status;
        let spokenReply = '';
        let nextDue = task.next_due_date;
        let lastCompleted = task.last_completed_at || '';

        if (task.status === 'pre_aviso' || task.status === 'refuerzo') {
          if (answer === 'yes') {
            newStatus = 'dia_clave';
            spokenReply = `Ah, okay, gracias por contestarme. Perfecto, ya quedó anotado que recuerdas: ${task.title}. El día que toque te vuelvo a preguntar.`;
            store.log(channel.toUpperCase(), `Mamá confirmó pre-aviso de "${task.title}" (${channel}).`, true);
          } else {
            newStatus = 'refuerzo';
            spokenReply = `No te preocupes, por eso te aviso con tiempo. Te recordaré "${task.title}" nuevamente antes del día.`;
            store.log('REFUERZO', `Mamá pidió refuerzo para "${task.title}" (${channel}).`, true);
          }
        } else if (task.status === 'dia_clave' || task.status === 'alarma_activa') {
          if (answer === 'yes') {
            newStatus = 'completado';
            nextDue = store.computeNextDueDate(task);
            lastCompleted = new Date().toISOString();
            spokenReply = `¡Muy bien! Gracias por avisarme. Ya cerré "${task.title}" y programé automáticamente la próxima fecha.`;
            store.log('CUMPLIDO', `"${task.title}" completado vía ${channel}. Próxima fecha: ${nextDue}.`, true);
          } else {
            newStatus = 'esperando_rescate';
            spokenReply = `Entendido, todavía no se ha podido hacer "${task.title}". ¿Quieres que llame a tu hijo o directamente al proveedor?`;
            store.log('RESCATE', `Mamá indicó que aún no completa "${task.title}". Opciones de llamada listas.`, true);
          }
        } else if (task.status === 'esperando_rescate') {
          newStatus = 'completado';
          nextDue = store.computeNextDueDate(task);
          lastCompleted = new Date().toISOString();
          spokenReply = `¡Listo! Quedó resuelto "${task.title}".`;
          store.log('RESUELTO', `"${task.title}" resuelto y reprogramado para ${nextDue}.`, true);
        }

        store.db.prepare(`
          UPDATE tasks
          SET status = ?, next_due_date = ?, last_channel = ?, last_completed_at = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(newStatus, nextDue, channel, lastCompleted, taskId);

        broadcast('refresh', { reason: 'task_response', taskId, status: newStatus });
        return sendJson(res, 200, { ok: true, status: newStatus, next_due_date: nextDue, spokenReply });
      }

      // Trigger alarm when message was not answered
      const alarmMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/alarm$/);
      if (req.method === 'POST' && alarmMatch) {
        const taskId = decodeURIComponent(alarmMatch[1]);
        const task = store.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
        if (!task) return sendJson(res, 404, { error: 'Tarea no encontrada' });

        store.db.prepare("UPDATE tasks SET status = 'alarma_activa', updated_at = datetime('now') WHERE id = ?").run(taskId);
        store.log('ALARMA', `Mensaje de "${task.title}" sin respuesta. Alarma sonora activada en celular de mamá.`, true);
        broadcast('alarm', { taskId, title: task.title, tone: task.alarm_tone, question: task.due_question });
        broadcast('refresh', { reason: 'alarm_triggered', taskId });
        return sendJson(res, 200, { ok: true, taskId });
      }

      // SILENT ESCALATION: triggered when alarm goes unanswered (Mom NEVER sees surveillance alert)
      const escMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/silent-escalate$/);
      if (req.method === 'POST' && escMatch) {
        const taskId = decodeURIComponent(escMatch[1]);
        const task = store.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
        if (!task) return sendJson(res, 404, { error: 'Tarea no encontrada' });

        const target = task.escalation_contact_id
          ? store.db.prepare('SELECT * FROM contacts WHERE id = ?').get(task.escalation_contact_id)
          : store.db.prepare('SELECT * FROM contacts WHERE is_provider = 0 ORDER BY priority_order ASC LIMIT 1').get();

        const targetName = target ? target.name : 'Responsable Principal';
        const targetPhone = target ? target.phone : '';
        const nowStr = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
        const alertMsg = `Aviso silencioso: Mamá no ha contestado la alarma de "${task.title}" (${nowStr}). Ella no recibió ninguna notificación de vigilancia.`;

        const alertId = 'sa_' + crypto.randomBytes(4).toString('hex');
        const tgResult = await sendOptionalTelegramAlert(store, `🔔 ${alertMsg}`);
        const channelSent = tgResult.sent ? 'App Familiar + Telegram ($0)' : 'App Familiar Push ($0)';

        store.db.prepare(`
          INSERT INTO silent_alerts (id, task_id, task_title, target_name, target_phone, channel_sent, message)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(alertId, task.id, task.title, targetName, targetPhone, channelSent, alertMsg);

        // Return mom's task calmly to dia_clave so her phone shows NO scary/controlling alert
        store.db.prepare("UPDATE tasks SET status = 'dia_clave', updated_at = datetime('now') WHERE id = ?").run(taskId);

        // Log invisible to Mom (visible_to_mom = 0)
        store.log('ESCALADO_SILENCIOSO', `Alerta enviada en secreto a ${targetName} (${channelSent}): "${task.title}" sin respuesta.`, false);

        broadcast('silent_alert', { alertId, taskId, taskTitle: task.title, targetName, message: alertMsg }, 'family');
        broadcast('refresh', { reason: 'silent_escalation', taskId });

        return sendJson(res, 200, { ok: true, alertId, channelSent, targetName, telegram: tgResult });
      }

      // Resolve silent alert from Family Panel
      const resolveAlertMatch = pathname.match(/^\/api\/silent-alerts\/([^/]+)\/resolve$/);
      if (req.method === 'POST' && resolveAlertMatch) {
        const alertId = decodeURIComponent(resolveAlertMatch[1]);
        const body = await parseBody(req);
        const alert = store.db.prepare('SELECT * FROM silent_alerts WHERE id = ?').get(alertId);
        if (!alert) return sendJson(res, 404, { error: 'Alerta no encontrada' });

        const note = body.resolution_note || 'Responsable tomó el caso';
        const by = body.resolved_by || 'Familia';

        store.db.prepare(`
          UPDATE silent_alerts
          SET resolved = 1, resolved_by = ?, resolution_note = ?, resolved_at = datetime('now')
          WHERE id = ?
        `).run(by, note, alertId);

        if (body.markTaskDone && alert.task_id) {
          const task = store.db.prepare('SELECT * FROM tasks WHERE id = ?').get(alert.task_id);
          if (task) {
            const nextDue = store.computeNextDueDate(task);
            store.db.prepare(`
              UPDATE tasks SET status = 'completado', next_due_date = ?, last_channel = 'Familia', last_completed_at = datetime('now')
              WHERE id = ?
            `).run(nextDue, task.id);
          }
        }

        store.log('FAMILIA', `${by} atendió alerta de "${alert.task_title}": ${note}.`, false);
        broadcast('refresh', { reason: 'alert_resolved', alertId });
        return sendJson(res, 200, { ok: true });
      }

      // Active Confirmation: Reschedule task to a new date/time/frequency
      const reschMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/reschedule$/);
      if (req.method === 'POST' && reschMatch) {
        const taskId = decodeURIComponent(reschMatch[1]);
        const body = await parseBody(req);
        const task = store.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
        if (!task) return sendJson(res, 404, { error: 'Tarea no encontrada' });

        const nextDate = (body.next_due_date || task.next_due_date).trim();
        const nextTime = (body.due_time || task.due_time || '09:00').trim();
        const nextRecType = body.recurrence_type || task.recurrence_type;
        const nextRecVal = body.recurrence_value !== undefined ? Number(body.recurrence_value) : task.recurrence_value;
        const newPreQ = 'Recordar "' + task.title + '" reagendado para el ' + nextDate + ' a las ' + nextTime + '. ¿Lo recuerdas?';

        store.db.prepare(`
          UPDATE tasks
          SET next_due_date = ?, due_time = ?, recurrence_type = ?, recurrence_value = ?,
              status = 'pre_aviso', pre_question = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(nextDate, nextTime, nextRecType, nextRecVal, newPreQ, taskId);

        store.log('REAGENDADO', '"' + task.title + '" reagendado para ' + nextDate + ' ' + nextTime + '.', true);
        broadcast('refresh', { reason: 'task_rescheduled', taskId });
        return sendJson(res, 200, { ok: true, next_due_date: nextDate, due_time: nextTime });
      }

      // Active Confirmation: Cancel task/event cleanly so it leaves active calendar
      const cancelMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/cancel$/);
      if (req.method === 'POST' && cancelMatch) {
        const taskId = decodeURIComponent(cancelMatch[1]);
        const task = store.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
        if (!task) return sendJson(res, 404, { error: 'Tarea no encontrada' });

        store.db.prepare("UPDATE tasks SET status = 'cancelado', updated_at = datetime('now') WHERE id = ?").run(taskId);
        store.log('CANCELADO', '"' + task.title + '" marcado como cancelado.', true);
        broadcast('refresh', { reason: 'task_cancelled', taskId });
        return sendJson(res, 200, { ok: true });
      }

      // Reset a task to pre_aviso for testing / next cycle
      const resetMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/reset$/);
      if (req.method === 'POST' && resetMatch) {
        const taskId = decodeURIComponent(resetMatch[1]);
        const body = await parseBody(req);
        const nextStatus = body.status || 'pre_aviso';
        store.db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, taskId);
        broadcast('refresh', { reason: 'task_reset', taskId });
        return sendJson(res, 200, { ok: true });
      }

      // Bulk import (e.g. Annual School Calendar, Vacation Plan, Sports Season)
      if (req.method === 'POST' && pathname === '/api/tasks/bulk') {
        const body = await parseBody(req);
        const items = Array.isArray(body.items) ? body.items : [];
        if (items.length === 0) return sendJson(res, 400, { error: 'Envía una lista de eventos en items[]' });
        const today = new Date().toISOString().slice(0, 10);
        const stmt = store.db.prepare(`
          INSERT INTO tasks (
            id, title, category, recurrence_type, recurrence_value, pre_notice_days,
            next_due_date, due_time, status, pre_question, due_question,
            alarm_tone, alarm_minutes, escalation_contact_id, provider_contact_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const createdIds = [];
        for (const it of items) {
          if (!it || !it.title) continue;
          const id = 't_' + crypto.randomBytes(4).toString('hex');
          stmt.run(
            id,
            String(it.title).trim(),
            it.category || 'Escuela',
            it.recurrence_type || 'once',
            Number(it.recurrence_value || 0),
            Number(it.pre_notice_days || 2),
            it.next_due_date || today,
            it.due_time || '09:00',
            'pre_aviso',
            it.pre_question || ('Pronto toca: ' + String(it.title).trim() + '. ¿Lo recuerdas?'),
            it.due_question || ('Hoy toca: ' + String(it.title).trim() + '. ¿Todo listo?'),
            it.alarm_tone || 'amable',
            Number(it.alarm_minutes || 30),
            it.escalation_contact_id || 'c_hijo',
            null
          );
          createdIds.push(id);
        }
        store.log('CARGA_MASIVA', 'Se importaron ' + createdIds.length + ' eventos al calendario.', true);
        broadcast('refresh', { reason: 'bulk_created', count: createdIds.length });
        return sendJson(res, 201, { ok: true, count: createdIds.length, ids: createdIds });
      }

      // Create new recurring task from Family Panel
      if (req.method === 'POST' && pathname === '/api/tasks') {
        const body = await parseBody(req);
        if (!body.title) return sendJson(res, 400, { error: 'Falta el título de la tarea' });
        const id = 't_' + crypto.randomBytes(4).toString('hex');
        const today = new Date().toISOString().slice(0, 10);
        const recType = body.recurrence_type || 'monthly_day';
        const recVal = Number(body.recurrence_value || 15);
        const dueDate = body.next_due_date || today;
        const preQ = body.pre_question || `Óyeme, recuerda que pronto toca: ${body.title}. ¿Lo recuerdas?`;
        const dueQ = body.due_question || `Hoy toca: ${body.title}. ¿Ya pudiste hacerlo?`;

        store.db.prepare(`
          INSERT INTO tasks (
            id, title, category, recurrence_type, recurrence_value, pre_notice_days,
            next_due_date, due_time, status, pre_question, due_question,
            alarm_tone, alarm_minutes, escalation_contact_id, provider_contact_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          body.title.trim(),
          body.category || 'Servicios',
          recType,
          recVal,
          Number(body.pre_notice_days || 3),
          dueDate,
          body.due_time || '09:00',
          body.status || 'pre_aviso',
          preQ,
          dueQ,
          body.alarm_tone || 'amable',
          Number(body.alarm_minutes || 30),
          body.escalation_contact_id || 'c_hijo',
          body.provider_contact_id || null
        );

        store.log('NUEVA_TAREA', `Tarea recurrente agregada: "${body.title.trim()}".`, true);
        broadcast('refresh', { reason: 'task_created', taskId: id });
        return sendJson(res, 201, { ok: true, id });
      }

      // Delete task
      const deleteTaskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if (req.method === 'DELETE' && deleteTaskMatch) {
        const taskId = decodeURIComponent(deleteTaskMatch[1]);
        store.db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
        broadcast('refresh', { reason: 'task_deleted', taskId });
        return sendJson(res, 200, { ok: true });
      }

      // Contacts (Voice emergency calling & providers)
      if (req.method === 'POST' && pathname === '/api/contacts') {
        const body = await parseBody(req);
        if (!body.name || !body.phone) return sendJson(res, 400, { error: 'Nombre y teléfono obligatorios' });
        const id = 'c_' + crypto.randomBytes(4).toString('hex');
        const aliases = (body.voice_aliases || body.name).toLowerCase();
        const channel = (body.messaging_channel || 'whatsapp').toLowerCase();
        const handle = (body.messaging_handle || body.phone.replace(/[^\d]/g, '')).trim();
        store.db.prepare(`
          INSERT INTO contacts (id, name, role, voice_aliases, phone, messaging_channel, messaging_handle, is_provider, priority_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, body.name.trim(), body.role || 'Familia', aliases, body.phone.trim(), channel, handle, body.is_provider ? 1 : 0, Number(body.priority_order || 5));

        store.log('CONTACTO', `Contacto de voz guardado: ${body.name.trim()}.`, true);
        broadcast('refresh', { reason: 'contact_created' });
        return sendJson(res, 201, { ok: true, id });
      }

      // Edit customizable label / phone / voice aliases for quick-dial contact
      const contactEditMatch = pathname.match(/^\/api\/contacts\/([^/]+)$/);
      if (req.method === 'PUT' && contactEditMatch) {
        const contactId = decodeURIComponent(contactEditMatch[1]);
        const body = await parseBody(req);
        const existing = store.db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId);
        if (!existing) return sendJson(res, 404, { error: 'Contacto no encontrado' });

        const nextName = (body.name || existing.name).trim();
        const nextRole = (body.role || existing.role).trim();
        const nextPhone = (body.phone || existing.phone).trim();
        const nextAliases = (body.voice_aliases || existing.voice_aliases || nextName).toLowerCase().trim();
        const nextChannel = (body.messaging_channel || existing.messaging_channel || 'whatsapp').toLowerCase().trim();
        const nextHandle = (body.messaging_handle !== undefined ? body.messaging_handle : existing.messaging_handle || '').trim();

        store.db.prepare(`
          UPDATE contacts SET name = ?, role = ?, phone = ?, voice_aliases = ?, messaging_channel = ?, messaging_handle = ?
          WHERE id = ?
        `).run(nextName, nextRole, nextPhone, nextAliases, nextChannel, nextHandle, contactId);

        store.log('CONTACTO', `Etiqueta rápida actualizada: ${nextName}.`, true);
        broadcast('refresh', { reason: 'contact_updated', contactId });
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'DELETE' && contactEditMatch) {
        const contactId = decodeURIComponent(contactEditMatch[1]);
        store.db.prepare('DELETE FROM contacts WHERE id = ?').run(contactId);
        broadcast('refresh', { reason: 'contact_deleted', contactId });
        return sendJson(res, 200, { ok: true });
      }

      // Log voice call
      if (req.method === 'POST' && pathname === '/api/calls/log') {
        const body = await parseBody(req);
        store.log('LLAMADA_VOZ', `Llamada iniciada por voz/toque a ${body.name || 'Contacto'} (${body.phone || ''}).`, true);
        broadcast('refresh', { reason: 'call_logged' });
        return sendJson(res, 200, { ok: true });
      }

      // Supermarket recurring inventory
      if (req.method === 'POST' && pathname === '/api/supermarket') {
        const body = await parseBody(req);
        if (!body.name) return sendJson(res, 400, { error: 'Nombre del producto requerido' });
        const id = 's_' + crypto.randomBytes(4).toString('hex');
        store.db.prepare('INSERT INTO supermarket_items (id, name, frequency_label, needed) VALUES (?, ?, ?, 1)').run(
          id,
          body.name.trim(),
          body.frequency_label || 'Cada semana'
        );
        store.log('SUPER', `Producto recurrente añadido: ${body.name.trim()}.`, true);
        broadcast('refresh', { reason: 'super_added' });
        return sendJson(res, 201, { ok: true, id });
      }

      const superToggleMatch = pathname.match(/^\/api\/supermarket\/([^/]+)\/toggle$/);
      if (req.method === 'POST' && superToggleMatch) {
        const itemId = decodeURIComponent(superToggleMatch[1]);
        const item = store.db.prepare('SELECT * FROM supermarket_items WHERE id = ?').get(itemId);
        if (!item) return sendJson(res, 404, { error: 'Producto no encontrado' });
        const nextVal = item.needed ? 0 : 1;
        store.db.prepare("UPDATE supermarket_items SET needed = ?, updated_at = datetime('now') WHERE id = ?").run(nextVal, itemId);
        broadcast('refresh', { reason: 'super_toggled' });
        return sendJson(res, 200, { ok: true, needed: nextVal });
      }

      // Group Events & Dual WhatsApp/App RSVP Magic Links
      if (req.method === 'POST' && pathname === '/api/events') {
        const body = await parseBody(req);
        if (!body.title) return sendJson(res, 400, { error: 'Título del evento requerido' });
        const id = 'ev_' + crypto.randomBytes(4).toString('hex');
        const token = 'inv-' + crypto.randomBytes(4).toString('hex');
        const today = new Date().toISOString().slice(0, 10);
        store.db.prepare(`
          INSERT INTO group_events (id, token, title, group_name, event_date, event_time, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          token,
          body.title.trim(),
          body.group_name || 'Amigas',
          body.event_date || today,
          body.event_time || '16:00',
          body.created_by || 'Mamá'
        );

        const guests = Array.isArray(body.guests) ? body.guests : [];
        const insGuest = store.db.prepare('INSERT INTO group_rsvps (id, event_id, guest_name, status, channel) VALUES (?, ?, ?, ?, ?)');
        for (const g of guests) {
          const clean = String(g || '').trim();
          if (!clean) continue;
          insGuest.run('r_' + crypto.randomBytes(4).toString('hex'), id, clean, 'pendiente', 'WhatsApp');
        }

        store.log('GRUPO', `Invitación creada: "${body.title.trim()}" (${body.group_name || 'Grupo'}).`, true);
        broadcast('refresh', { reason: 'event_created', eventId: id });
        return sendJson(res, 201, { ok: true, id, token });
      }

      // Public RSVP fetch by magic token (used from WhatsApp link without login!)
      const rsvpGetMatch = pathname.match(/^\/api\/rsvp\/([^/]+)$/);
      if (req.method === 'GET' && rsvpGetMatch) {
        const token = decodeURIComponent(rsvpGetMatch[1]);
        const ev = store.db.prepare('SELECT * FROM group_events WHERE token = ?').get(token);
        if (!ev) return sendJson(res, 404, { error: 'Invitación no encontrada' });
        ev.rsvps = store.db.prepare('SELECT * FROM group_rsvps WHERE event_id = ? ORDER BY guest_name ASC').all(ev.id);
        return sendJson(res, 200, ev);
      }

      // Public RSVP submit (from WhatsApp magic link OR from App)
      if (req.method === 'POST' && rsvpGetMatch) {
        const token = decodeURIComponent(rsvpGetMatch[1]);
        const body = await parseBody(req);
        const ev = store.db.prepare('SELECT * FROM group_events WHERE token = ?').get(token);
        if (!ev) return sendJson(res, 404, { error: 'Invitación no encontrada' });

        const guestName = String(body.guest_name || '').trim();
        if (!guestName) return sendJson(res, 400, { error: 'Escribe tu nombre para responder' });

        const status = body.status === 'no_puedo' ? 'no_puedo' : 'si_voy';
        const note = String(body.note || '').trim();
        const channel = body.channel || 'WhatsApp';
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

        const existing = store.db.prepare('SELECT id FROM group_rsvps WHERE event_id = ? AND lower(guest_name) = lower(?)').get(ev.id, guestName);
        if (existing) {
          store.db.prepare('UPDATE group_rsvps SET status = ?, note = ?, channel = ?, responded_at = ? WHERE id = ?').run(
            status, note, channel, now, existing.id
          );
        } else {
          store.db.prepare(`
            INSERT INTO group_rsvps (id, event_id, guest_name, status, note, channel, responded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run('r_' + crypto.randomBytes(4).toString('hex'), ev.id, guestName, status, note, channel, now);
        }

        const label = status === 'si_voy' ? 'sí va' : 'no podrá asistir';
        const spokenAnnouncement = `${guestName} contestó por ${channel} que ${label} a "${ev.title}"${note ? ', y dejó esta nota: ' + note : ''}.`;
        store.log('GRUPO_RSVP', spokenAnnouncement, true);
        broadcast('rsvp_reply', { eventId: ev.id, guestName, status, note, channel, spokenAnnouncement });
        broadcast('refresh', { reason: 'rsvp_updated', eventId: ev.id });

        return sendJson(res, 200, { ok: true, spokenAnnouncement });
      }

      // Complete clean first-time onboarding (sets name, country emergency numbers, usage profile, optional first contact)
      if (req.method === 'POST' && pathname === '/api/onboarding') {
        const body = await parseBody(req);
        const stmt = store.db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))");
        if (typeof body.user_name === 'string') stmt.run('user_name', body.user_name.trim());
        if (typeof body.language === 'string') stmt.run('language', body.language.trim());
        if (typeof body.usage_profile === 'string') stmt.run('usage_profile', body.usage_profile.trim());
        if (typeof body.notify_mode === 'string') stmt.run('notify_mode', body.notify_mode.trim());
        if (typeof body.voice_id === 'string') stmt.run('voice_id', body.voice_id.trim());
        if (typeof body.emergency_country === 'string') stmt.run('emergency_country', body.emergency_country.trim());
        if (typeof body.emergency_number === 'string') stmt.run('emergency_number', body.emergency_number.trim());
        if (typeof body.police_number === 'string') stmt.run('police_number', body.police_number.trim());
        if (typeof body.fire_number === 'string') stmt.run('fire_number', body.fire_number.trim());
        stmt.run('onboarding_completed', '1');

        if (body.first_contact && body.first_contact.name && body.first_contact.phone) {
          const cid = 'c_' + crypto.randomBytes(4).toString('hex');
          const cname = String(body.first_contact.name).trim();
          const cphone = String(body.first_contact.phone).trim();
          const cchan = String(body.first_contact.channel || 'whatsapp').toLowerCase();
          store.db.prepare(`
            INSERT INTO contacts (id, name, role, voice_aliases, phone, messaging_channel, messaging_handle, is_provider, priority_order)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)
          `).run(cid, cname, cname, cname.toLowerCase(), cphone, cchan, cphone.replace(/[^\d]/g, ''));
          stmt.run('whatsapp_primary_phone', cphone.replace(/[^\d]/g, ''));
        }

        store.log('BIENVENIDA', 'Perfil inicial de Vitali configurado.', true);
        broadcast('refresh', { reason: 'onboarding_completed' });
        return sendJson(res, 200, { ok: true });
      }

      // Reset to completely clean state (for testing onboarding or starting fresh)
      if (req.method === 'POST' && pathname === '/api/reset-clean') {
        store.db.exec(`
          DELETE FROM group_rsvps;
          DELETE FROM group_events;
          DELETE FROM silent_alerts;
          DELETE FROM tasks;
          DELETE FROM supermarket_items;
          DELETE FROM contacts;
          DELETE FROM activity_log;
        `);
        store.db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('onboarding_completed', '0')").run();
        store.db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('user_name', '')").run();
        broadcast('refresh', { reason: 'reset_clean' });
        return sendJson(res, 200, { ok: true });
      }

      // Settings update (assistant name, Telegram $0 bot, WhatsApp family phone)
      if (req.method === 'POST' && pathname === '/api/settings') {
        const body = await parseBody(req);
        const stmt = store.db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))");
        const allowed = [
          'assistant_name', 'user_name', 'usage_profile', 'notify_mode', 'voice_id', 'gemini_api_key',
          'onboarding_completed', 'language', 'default_alarm_tone', 'telegram_bot_token',
          'telegram_chat_id', 'whatsapp_primary_phone', 'emergency_country', 'emergency_number',
          'police_number', 'fire_number', 'private_ambulance_name', 'private_ambulance_phone',
          'security_extra_name', 'security_extra_phone'
        ];
        for (const k of allowed) {
          if (typeof body[k] === 'string') stmt.run(k, body[k].trim());
        }
        if (typeof body.language === 'string') {
          store.db.prepare("UPDATE subscriptions SET language = ? WHERE family_id = 'default'").run(body.language.trim());
        }
        store.log('AJUSTES', 'Configuración familiar actualizada.', false);
        broadcast('refresh', { reason: 'settings_updated' });
        return sendJson(res, 200, { ok: true });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'Ruta API no encontrada' });
      }
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }

    // ---- STATIC PWA FILES ----
    let filePath = pathname === '/' ? '/index.html' : pathname;
    if (pathname === '/familia') filePath = '/familia.html';
    if (pathname === '/rsvp') filePath = '/rsvp.html';
    if (pathname === '/info' || pathname === '/vitali') filePath = '/landing.html';

    const resolved = path.normalize(path.join(PUBLIC_DIR, filePath));
    if (!resolved.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    fs.readFile(resolved, (err, content) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Archivo no encontrado');
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
      });
      res.end(content);
    });
  });

  server._store = store;
  return server;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3030);
  const server = createServer();
  server.listen(PORT, '0.0.0.0', () => {
    const urls = getLocalNetworkUrls(PORT);
    console.log('\n======================================================');
    console.log('  VITALI — PLATAFORMA FAMILIAR Y COMUNITARIA ($0/MES)');
    console.log('======================================================');
    console.log('  App Vitali (Celular):');
    urls.forEach(u => console.log(`    -> ${u}`));
    console.log('\n  Panel Familiar / Escalamiento Silencioso:');
    urls.forEach(u => console.log(`    -> ${u}/familia`));
    console.log('\n  Página Comercial y Marketing:');
    urls.forEach(u => console.log(`    -> ${u}/info`));
    console.log('======================================================\n');
  });
}

module.exports = { createServer };
