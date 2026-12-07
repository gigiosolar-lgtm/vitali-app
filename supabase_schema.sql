-- Esquema PostgreSQL equivalente para Supabase Free Tier ($0/mes)
-- Compatible con el modelo relacional local de Elena Asistente Familiar

create table if not exists app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz default now()
);

create table if not exists contacts (
  id text primary key,
  name text not null,
  role text not null,
  voice_aliases text not null,
  phone text not null,
  is_provider integer default 0,
  priority_order integer default 1,
  telegram_chat_id text default ''
);

create table if not exists tasks (
  id text primary key,
  title text not null,
  category text not null,
  recurrence_type text not null, -- 'cycle_days' | 'monthly_day' | 'daily' | 'once'
  recurrence_value integer default 30,
  pre_notice_days integer default 3,
  next_due_date text not null,
  due_time text default '09:00',
  status text default 'pre_aviso', -- 'pre_aviso' | 'confirmado' | 'refuerzo' | 'dia_clave' | 'alarma_activa' | 'escalado_silencioso' | 'esperando_rescate' | 'completado'
  pre_question text not null,
  due_question text not null,
  alarm_tone text default 'amable',
  alarm_minutes integer default 30,
  escalation_contact_id text references contacts(id),
  provider_contact_id text references contacts(id),
  last_channel text default 'App',
  last_completed_at timestamptz,
  updated_at timestamptz default now()
);

create table if not exists silent_alerts (
  id text primary key,
  task_id text references tasks(id),
  task_title text not null,
  target_name text not null,
  target_phone text not null,
  channel_sent text not null,
  message text not null,
  resolved integer default 0,
  resolved_by text default '',
  resolution_note text default '',
  created_at timestamptz default now(),
  resolved_at timestamptz
);

create table if not exists supermarket_items (
  id text primary key,
  name text not null,
  frequency_label text not null,
  needed integer default 1,
  updated_at timestamptz default now()
);

create table if not exists group_events (
  id text primary key,
  token text unique not null,
  title text not null,
  group_name text not null,
  event_date text not null,
  event_time text not null,
  created_by text default 'Mamá',
  created_at timestamptz default now()
);

create table if not exists group_rsvps (
  id text primary key,
  event_id text references group_events(id) on delete cascade,
  guest_name text not null,
  status text default 'pendiente', -- 'si_voy' | 'no_puedo' | 'pendiente'
  note text default '',
  channel text default 'WhatsApp',
  responded_at timestamptz
);

create table if not exists activity_log (
  id serial primary key,
  tag text not null,
  message text not null,
  visible_to_mom integer default 1,
  created_at timestamptz default now()
);
