const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

// Catálogo de plantillas básicas listas en 1 toque + "Otro (Personalizado)"
const TASK_TEMPLATES = [
  {
    key: 'gas',
    label: 'Gas del hogar',
    category: 'Suministros',
    recurrence_type: 'cycle_days',
    recurrence_value: 30,
    pre_notice_days: 3,
    alarm_tone: 'amable',
    alarm_minutes: 30,
    pre_question: 'Óyeme, pronto toca comprar el gas. ¿Lo recuerdas?',
    due_question: 'Hoy toca comprar el gas. ¿Ya lo compraste?'
  },
  {
    key: 'luz',
    label: 'Pagar luz / electricidad',
    category: 'Servicios',
    recurrence_type: 'monthly_day',
    recurrence_value: 15,
    pre_notice_days: 3,
    alarm_tone: 'amable',
    alarm_minutes: 60,
    pre_question: 'Pronto vence el recibo de la luz. ¿Lo recuerdas?',
    due_question: 'Hoy toca pagar la luz. ¿Ya hiciste el pago?'
  },
  {
    key: 'agua',
    label: 'Pagar agua',
    category: 'Servicios',
    recurrence_type: 'monthly_day',
    recurrence_value: 20,
    pre_notice_days: 3,
    alarm_tone: 'amable',
    alarm_minutes: 60,
    pre_question: 'Recuerda que pronto toca pagar el agua. ¿Lo tienes presente?',
    due_question: 'Hoy toca pagar el agua. ¿Ya pudiste pagarlo?'
  },
  {
    key: 'medicina',
    label: 'Medicina diaria',
    category: 'Medicina',
    recurrence_type: 'daily',
    recurrence_value: 1,
    pre_notice_days: 0,
    alarm_tone: 'medicina',
    alarm_minutes: 15,
    pre_question: 'Recuerda preparar tu medicina.',
    due_question: '¿Ya te tomaste tu medicina de hoy?'
  },
  {
    key: 'cita',
    label: 'Cita médica / Hospital',
    category: 'Salud',
    recurrence_type: 'once',
    recurrence_value: 0,
    pre_notice_days: 2,
    alarm_tone: 'medicina',
    alarm_minutes: 45,
    pre_question: 'Pronto tienes tu cita médica. ¿Lo recuerdas?',
    due_question: 'Hoy tienes tu cita médica. ¿Ya estás lista o necesitas ayuda?'
  },
  {
    key: 'pago_mensual',
    label: 'Internet / Alquiler / Tarjeta',
    category: 'Servicios',
    recurrence_type: 'monthly_day',
    recurrence_value: 5,
    pre_notice_days: 3,
    alarm_tone: 'amable',
    alarm_minutes: 60,
    pre_question: 'Pronto corresponde realizar este pago mensual. ¿Lo recuerdas?',
    due_question: 'Hoy toca realizar este pago. ¿Ya quedó listo?'
  },
  {
    key: 'mascota',
    label: 'Mascota / Plantas / Casa',
    category: 'Hogar',
    recurrence_type: 'weekly_day',
    recurrence_value: 6,
    pre_notice_days: 1,
    alarm_tone: 'amable',
    alarm_minutes: 45,
    pre_question: 'Pronto toca este cuidado del hogar. ¿Lo recuerdas?',
    due_question: 'Hoy corresponde esta tarea del hogar. ¿Ya pudiste hacerla?'
  },
  {
    key: 'cumpleanos',
    label: 'Cumpleaños / Fecha especial',
    category: 'Social',
    recurrence_type: 'yearly',
    recurrence_value: 1,
    pre_notice_days: 3,
    alarm_tone: 'social',
    alarm_minutes: 60,
    pre_question: '¡Se acerca una fecha muy especial! ¿La recuerdas?',
    due_question: '¡Hoy es la fecha especial! ¿Ya felicitaste o preparaste todo?'
  },
  {
    key: 'auto_taller',
    label: 'Taller auto / Rotación de llantas',
    category: 'Auto / Hogar',
    recurrence_type: 'cycle_days',
    recurrence_value: 90,
    pre_notice_days: 5,
    alarm_tone: 'amable',
    alarm_minutes: 60,
    pre_question: 'Pronto toca llevar el carro al taller o rotar llantas (cada 3 meses / kilometraje). ¿Lo recuerdas?',
    due_question: 'Hoy toca mantenimiento del auto. ¿Ya lo llevaste al taller?'
  },
  {
    key: 'aire_acondicionado',
    label: 'Revisión de aire acondicionado',
    category: 'Auto / Hogar',
    recurrence_type: 'cycle_days',
    recurrence_value: 180,
    pre_notice_days: 7,
    alarm_tone: 'amable',
    alarm_minutes: 60,
    pre_question: 'Toca mantenimiento semestral del aire acondicionado. ¿Lo recuerdas?',
    due_question: '¿Ya coordinaste la revisión del aire acondicionado?'
  },
  {
    key: 'maternidad',
    label: 'Cita de maternidad (frecuencia adaptable)',
    category: 'Salud',
    recurrence_type: 'cycle_days',
    recurrence_value: 30,
    pre_notice_days: 2,
    alarm_tone: 'medicina',
    alarm_minutes: 45,
    pre_question: 'Pronto tienes tu control de maternidad. ¿Lo recuerdas?',
    due_question: 'Hoy es tu cita prenatal. ¿Ya estás lista?'
  },
  {
    key: 'viajes_boletos',
    label: 'Vacaciones / Compra de boletos',
    category: 'Viajes',
    recurrence_type: 'once',
    recurrence_value: 0,
    pre_notice_days: 7,
    alarm_tone: 'social',
    alarm_minutes: 60,
    pre_question: 'Se acerca la fecha clave para comprar boletos o preparar el viaje. ¿Lo recuerdas?',
    due_question: 'Hoy toca confirmar boletos o reservas de vacaciones. ¿Ya quedaron listos?'
  },
  {
    key: 'deporte_entreno',
    label: 'Deporte: Entreno / Médico deportivo / Juego',
    category: 'Deporte',
    recurrence_type: 'weekly_day',
    recurrence_value: 1,
    pre_notice_days: 1,
    alarm_tone: 'amable',
    alarm_minutes: 30,
    pre_question: 'Pronto tienes entrenamiento, juego o cita con médico deportivo. ¿Lo recuerdas?',
    due_question: 'Hoy toca tu sesión deportiva o partido. ¿Todo listo?'
  },
  {
    key: 'otro',
    label: 'Otro (Recordatorio libre)',
    category: 'Personalizado',
    recurrence_type: 'once',
    recurrence_value: 0,
    pre_notice_days: 1,
    alarm_tone: 'amable',
    alarm_minutes: 30,
    pre_question: '',
    due_question: ''
  }
];

function addDaysISO(baseDateStr, days) {
  const base = baseDateStr ? new Date(baseDateStr + 'T12:00:00') : new Date();
  base.setDate(base.getDate() + Number(days || 0));
  return base.toISOString().slice(0, 10);
}

function nextMonthlyDateISO(dayOfMonth) {
  const now = new Date();
  let targetYear = now.getFullYear();
  let month = now.getMonth() + 1;
  if (month > 11) {
    month = 0;
    targetYear += 1;
  }
  const lastDay = new Date(targetYear, month + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, Number(dayOfMonth || 15)), lastDay);
  return `${targetYear}-${String(month + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function nextYearlyDateISO(baseDateStr) {
  const base = baseDateStr ? new Date(baseDateStr + 'T12:00:00') : new Date();
  base.setFullYear(base.getFullYear() + 1);
  return base.toISOString().slice(0, 10);
}

function computeNextDueDate(task) {
  const today = new Date().toISOString().slice(0, 10);
  switch (task.recurrence_type) {
    case 'cycle_days':
      return addDaysISO(today, task.recurrence_value || 30);
    case 'monthly_day':
      return nextMonthlyDateISO(task.recurrence_value || 15);
    case 'weekly_day':
      return addDaysISO(today, 7);
    case 'daily':
      return addDaysISO(today, 1);
    case 'yearly':
      return nextYearlyDateISO(task.next_due_date || today);
    case 'once':
    default:
      return task.next_due_date || today;
  }
}

function formatRecurrenceLabel(task) {
  switch (task.recurrence_type) {
    case 'cycle_days':
      return `Cada ${task.recurrence_value || 30} días`;
    case 'monthly_day':
      return `Cada mes (día ${task.recurrence_value || 15})`;
    case 'weekly_day':
      return 'Cada semana';
    case 'daily':
      return 'Todos los días';
    case 'yearly':
      return 'Cada año';
    case 'once':
    default:
      return 'Momento específico (una vez)';
  }
}

function createDatabase(dbPath) {
  const resolvedPath = dbPath || path.join(__dirname, 'vitali.db');
  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      family_id TEXT PRIMARY KEY,
      plan_code TEXT DEFAULT 'familiar_gratis',
      status TEXT DEFAULT 'active',
      language TEXT DEFAULT 'es',
      max_members INTEGER DEFAULT 5,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      family_id TEXT DEFAULT 'default',
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      voice_aliases TEXT NOT NULL,
      phone TEXT NOT NULL,
      messaging_channel TEXT DEFAULT 'whatsapp',
      messaging_handle TEXT DEFAULT '',
      is_provider INTEGER DEFAULT 0,
      priority_order INTEGER DEFAULT 1,
      telegram_chat_id TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      family_id TEXT DEFAULT 'default',
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      recurrence_type TEXT NOT NULL,
      recurrence_value INTEGER DEFAULT 30,
      pre_notice_days INTEGER DEFAULT 3,
      next_due_date TEXT NOT NULL,
      due_time TEXT DEFAULT '09:00',
      status TEXT DEFAULT 'pre_aviso',
      pre_question TEXT NOT NULL,
      due_question TEXT NOT NULL,
      alarm_tone TEXT DEFAULT 'amable',
      alarm_minutes INTEGER DEFAULT 30,
      escalation_contact_id TEXT,
      provider_contact_id TEXT,
      last_channel TEXT DEFAULT 'App',
      last_completed_at TEXT DEFAULT '',
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS silent_alerts (
      id TEXT PRIMARY KEY,
      family_id TEXT DEFAULT 'default',
      task_id TEXT,
      task_title TEXT NOT NULL,
      target_name TEXT NOT NULL,
      target_phone TEXT NOT NULL,
      channel_sent TEXT NOT NULL,
      message TEXT NOT NULL,
      resolved INTEGER DEFAULT 0,
      resolved_by TEXT DEFAULT '',
      resolution_note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      resolved_at TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS supermarket_items (
      id TEXT PRIMARY KEY,
      family_id TEXT DEFAULT 'default',
      name TEXT NOT NULL,
      frequency_label TEXT NOT NULL,
      needed INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS group_events (
      id TEXT PRIMARY KEY,
      family_id TEXT DEFAULT 'default',
      token TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      group_name TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL,
      created_by TEXT DEFAULT 'Mamá',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS group_rsvps (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      guest_name TEXT NOT NULL,
      status TEXT DEFAULT 'pendiente',
      note TEXT DEFAULT '',
      channel TEXT DEFAULT 'WhatsApp',
      responded_at TEXT DEFAULT '',
      FOREIGN KEY (event_id) REFERENCES group_events(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id TEXT DEFAULT 'default',
      tag TEXT NOT NULL,
      message TEXT NOT NULL,
      visible_to_mom INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Safe migration for existing local DBs created before multi-family SaaS columns
  const ensureColumn = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes(col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  };
  ['contacts', 'tasks', 'silent_alerts', 'supermarket_items', 'group_events', 'activity_log'].forEach(tbl => {
    ensureColumn(tbl, 'family_id', "TEXT DEFAULT 'default'");
  });
  ensureColumn('contacts', 'messaging_channel', "TEXT DEFAULT 'whatsapp'");
  ensureColumn('contacts', 'messaging_handle', "TEXT DEFAULT ''");

  const subCount = db.prepare('SELECT COUNT(*) AS c FROM subscriptions').get().c;
  if (subCount === 0) {
    db.prepare("INSERT INTO subscriptions (family_id, plan_code, status, language, max_members) VALUES ('default', 'familiar_pro_trial', 'active', 'es', 6)").run();
  }

  const countContacts = db.prepare('SELECT COUNT(*) AS c FROM contacts').get().c;
  if (countContacts === 0) {
    seedInitialData(db);
  }

  return {
    db,
    TASK_TEMPLATES,
    computeNextDueDate,
    formatRecurrenceLabel,
    getSnapshot(includeSilent = true) {
      const settingsRows = db.prepare('SELECT key, value FROM app_settings').all();
      const settings = {};
      for (const r of settingsRows) settings[r.key] = r.value;

      const subscription = db.prepare("SELECT * FROM subscriptions WHERE family_id = 'default'").get();
      const contacts = db.prepare('SELECT * FROM contacts ORDER BY is_provider ASC, priority_order ASC').all();
      const tasks = db.prepare(`
        SELECT t.*,
               ec.name AS escalation_name,
               ec.phone AS escalation_phone,
               pc.name AS provider_name,
               pc.phone AS provider_phone
        FROM tasks t
        LEFT JOIN contacts ec ON ec.id = t.escalation_contact_id
        LEFT JOIN contacts pc ON pc.id = t.provider_contact_id
        ORDER BY CASE t.status
          WHEN 'alarma_activa' THEN 1
          WHEN 'esperando_rescate' THEN 2
          WHEN 'dia_clave' THEN 3
          WHEN 'pre_aviso' THEN 4
          WHEN 'refuerzo' THEN 5
          WHEN 'confirmado' THEN 6
          ELSE 7
        END, t.next_due_date ASC
      `).all().map(t => ({ ...t, recurrence_label: formatRecurrenceLabel(t) }));

      const supermarket = db.prepare('SELECT * FROM supermarket_items ORDER BY needed DESC, name ASC').all();
      const events = db.prepare('SELECT * FROM group_events ORDER BY event_date ASC, event_time ASC').all();
      const rsvpStmt = db.prepare('SELECT * FROM group_rsvps WHERE event_id = ? ORDER BY responded_at DESC, guest_name ASC');
      for (const ev of events) {
        ev.rsvps = rsvpStmt.all(ev.id);
      }

      const silentAlerts = includeSilent
        ? db.prepare('SELECT * FROM silent_alerts ORDER BY resolved ASC, created_at DESC LIMIT 40').all()
        : [];

      const logs = includeSilent
        ? db.prepare('SELECT * FROM activity_log ORDER BY id DESC LIMIT 40').all()
        : db.prepare('SELECT * FROM activity_log WHERE visible_to_mom = 1 ORDER BY id DESC LIMIT 20').all();

      return { settings, subscription, templates: TASK_TEMPLATES, contacts, tasks, supermarket, events, silentAlerts, logs };
    },

    log(tag, message, visibleToMom = true) {
      db.prepare('INSERT INTO activity_log (tag, message, visible_to_mom) VALUES (?, ?, ?)').run(
        tag,
        message,
        visibleToMom ? 1 : 0
      );
    }
  };
}

function seedInitialData(db) {
  const today = new Date().toISOString().slice(0, 10);
  const in2Days = addDaysISO(today, 2);
  const in4Days = addDaysISO(today, 4);
  const in7Days = addDaysISO(today, 7);

  const setSetting = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  setSetting.run('assistant_name', 'Vitali');
  setSetting.run('mom_name', 'Mamá');
  setSetting.run('language', 'es');
  setSetting.run('family_pin', '1234');
  setSetting.run('default_alarm_tone', 'alarma');
  setSetting.run('telegram_bot_token', '');
  setSetting.run('telegram_chat_id', '');
  setSetting.run('whatsapp_primary_phone', '50760001122');
  setSetting.run('emergency_country', 'Panamá / EE.UU.');
  setSetting.run('emergency_number', '911');
  setSetting.run('police_number', '104');
  setSetting.run('fire_number', '103');
  setSetting.run('private_ambulance_name', 'Ambulancia Privada (Contratada)');
  setSetting.run('private_ambulance_phone', '+5078009110');
  setSetting.run('security_extra_name', 'Garita / Seguridad Vecinal');
  setSetting.run('security_extra_phone', '+50760000104');

  const insertContact = db.prepare(`
    INSERT INTO contacts (id, name, role, voice_aliases, phone, messaging_channel, messaging_handle, is_provider, priority_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertContact.run('c_hijo', 'Mi Hijo (Carlos)', 'Hijo', 'hijo,carlos,mi hijo', '+50760001122', 'whatsapp', '50760001122', 0, 1);
  insertContact.run('c_hija', 'Mi Hija (Laura)', 'Hija', 'hija,laura,mi hija', '+50760003344', 'telegram', 'laura_familia', 0, 2);
  insertContact.run('c_doctor', 'Mi Médico (Dr. Ramírez)', 'Médico', 'doctor,medico,médico,ramirez,ramírez', '+5072005500', 'whatsapp', '5072005500', 0, 3);
  insertContact.run('c_amiga', 'Mejor Amiga (Rosa)', 'Amiga', 'amiga,mejor amiga,rosa', '+50760007788', 'whatsapp', '50760007788', 0, 4);
  insertContact.run('c_nieto', 'Mi Nieto (Santi)', 'Nieto', 'nieto,santi,mi nieto', '+50760009900', 'wechat', 'santi_wechat', 0, 5);
  insertContact.run('c_gas', 'Compañía de Gas Express', 'Proveedor Gas', 'gas,compañia de gas,tanque de gas', '+5078004277', 'whatsapp', '5078004277', 1, 1);
  insertContact.run('c_farmacia', 'Farmacia Cercana 24h', 'Farmacia', 'farmacia,medicinas', '+5072008899', 'whatsapp', '5072008899', 1, 2);

  const insertTask = db.prepare(`
    INSERT INTO tasks (
      id, title, category, recurrence_type, recurrence_value, pre_notice_days,
      next_due_date, due_time, status, pre_question, due_question,
      alarm_tone, alarm_minutes, escalation_contact_id, provider_contact_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertTask.run(
    't_gas', 'Comprar tanque de gas', 'Suministros', 'cycle_days', 30, 3,
    in2Days, '09:00', 'pre_aviso',
    'Óyeme, hay que comprar el gas pronto. ¿Lo recuerdas?',
    'Hoy toca comprar el gas. ¿Ya compraste el gas?',
    'amable', 30, 'c_hijo', 'c_gas'
  );
  insertTask.run(
    't_meds', 'Pastilla de la presión (Losartán)', 'Medicina', 'daily', 1, 0,
    today, '08:30', 'dia_clave',
    'Recuerda tu medicina de la mañana.',
    '¿Ya te tomaste tu pastilla de la presión de hoy?',
    'medicina', 15, 'c_hijo', 'c_farmacia'
  );
  insertTask.run(
    't_luz', 'Pagar recibo de luz', 'Servicios', 'monthly_day', 15, 3,
    in4Days, '10:00', 'pre_aviso',
    'El día 15 vence el pago de la luz. ¿Lo recuerdas?',
    'Hoy toca pagar la luz. ¿Ya hiciste el pago?',
    'amable', 60, 'c_hija', null
  );
  insertTask.run(
    't_agua', 'Pagar recibo de agua', 'Servicios', 'monthly_day', 20, 3,
    in7Days, '10:00', 'pre_aviso',
    'El día 20 toca pagar el agua. ¿Lo tienes presente?',
    'Hoy toca pagar el agua. ¿Ya pudiste pagarlo?',
    'amable', 60, 'c_hijo', null
  );
  insertTask.run(
    't_hospital', 'Cita de hospital (Cardiología)', 'Salud', 'once', 0, 2,
    in4Days, '10:30', 'pre_aviso',
    'Esta semana tienes cita en el hospital con cardiología. ¿Lo recuerdas?',
    'Hoy es tu cita en el hospital. ¿Ya estás lista o necesitas que te lleven?',
    'medicina', 45, 'c_hijo', 'c_doctor'
  );

  const insertSuper = db.prepare('INSERT INTO supermarket_items (id, name, frequency_label, needed) VALUES (?, ?, ?, ?)');
  insertSuper.run('s1', 'Leche deslactosada (2 cajas)', 'Cada semana', 1);
  insertSuper.run('s2', 'Café molido tradicional', 'Cada 15 días', 1);
  insertSuper.run('s3', 'Arroz blanco (2 kg)', 'Cada 15 días', 0);
  insertSuper.run('s4', 'Frutas frescas (banano y papaya)', 'Cada semana', 1);
  insertSuper.run('s5', 'Pan integral y queso fresco', 'Cada semana', 0);
  insertSuper.run('s6', 'Detergente y papel higiénico', 'Cada mes', 1);

  const ev1Token = 'amigas-' + crypto.randomBytes(3).toString('hex');
  const ev2Token = 'abuela-' + crypto.randomBytes(3).toString('hex');
  const insertEv = db.prepare(`
    INSERT INTO group_events (id, token, title, group_name, event_date, event_time, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertEv.run('ev_amigas', ev1Token, 'Reunión con mis amigas (Café del sábado)', 'Amigas', in4Days, '16:00', 'Mamá');
  insertEv.run('ev_abuela', ev2Token, 'Celebración Cumpleaños de la Abuela', 'Familia', in7Days, '13:00', 'Mamá');

  const insertRsvp = db.prepare(`
    INSERT INTO group_rsvps (id, event_id, guest_name, status, note, channel, responded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertRsvp.run('r1', 'ev_amigas', 'María', 'si_voy', 'Yo llevo galletas', 'WhatsApp', today + ' 08:30');
  insertRsvp.run('r2', 'ev_amigas', 'Carmen', 'si_voy', '¡Ahí nos vemos!', 'App', today + ' 08:45');
  insertRsvp.run('r3', 'ev_amigas', 'Rosa', 'pendiente', '', 'WhatsApp', '');
  insertRsvp.run('r4', 'ev_amigas', 'Ana Lucía', 'pendiente', '', 'WhatsApp', '');

  insertRsvp.run('r5', 'ev_abuela', 'Carlos (Hijo)', 'si_voy', 'Yo llevo el pastel', 'App', today + ' 08:20');
  insertRsvp.run('r6', 'ev_abuela', 'Laura (Hija)', 'si_voy', 'Llego desde temprano', 'WhatsApp', today + ' 08:40');
  insertRsvp.run('r7', 'ev_abuela', 'Tío Roberto', 'pendiente', '', 'WhatsApp', '');

  db.prepare('INSERT INTO activity_log (tag, message, visible_to_mom) VALUES (?, ?, ?)').run(
    'SISTEMA',
    'Vitali lista: plantillas básicas, recordatorios libres, llamadas rápidas por voz, tonos 3ª edad y base multi-idioma activos.',
    1
  );
}

module.exports = { createDatabase, computeNextDueDate, addDaysISO, TASK_TEMPLATES, formatRecurrenceLabel };
