// Sistema Multi-Idioma (i18n) listo para lanzamiento en Español y expansión global (EN, PT, FR)
window.ElenaI18n = (function () {
  const STORAGE_KEY = 'elena_lang';
  let currentLang = localStorage.getItem(STORAGE_KEY) || 'es';

  const DICT = {
    es: {
      speechLang: 'es-ES',
      locale: 'es-ES',
      familyBtn: 'Familia',
      momAppBtn: 'Ver App de Mamá',
      talkBtn: 'Hablar',
      listeningBtn: 'Escuchando...',
      listenDayBtn: 'Escuchar mi día',
      greeting: '¡Buenos días! Toca "Escuchar mi día", agrega cualquier recordatorio o háblame como a una amiga.',
      navHoy: 'Hoy',
      navLlamar: 'Llamar',
      navSuper: 'Compras',
      navGrupos: 'Grupos',
      pendingTitle: 'Tus pendientes de hoy',
      newReminderBtn: '+ Nuevo',
      activeBadge: 'activos',
      doneTitle: 'Ya completados',
      stepPre: 'Paso 1 · Aviso',
      stepDue: 'Paso 2 · Día clave',
      stepRescue: '¿Necesitas apoyo?',
      yesRemember: 'Sí, lo recuerdo',
      noRemember: 'No lo recuerdo',
      yesDone: 'Sí, ya lo hice',
      noDone: 'No todavía',
      testAlarm: 'Probar alarma',
      alarmBadge: 'AVISO IMPORTANTE · ALARMA ACTIVA',
      alarmActiveText: 'Alarma activa · Toca una respuesta',
      silenceTone: 'Silenciar tono',
      callTitle: 'Llamada rápida por voz o toque',
      providersTitle: 'Proveedores del hogar',
      callAction: 'Llamar',
      orderAction: 'Pedir',
      superTitle: 'Lista de compras',
      sendSuperWa: 'Enviar faltantes por WhatsApp',
      groupsTitle: 'Amigas y Familia',
      listenReplies: 'Escuchar respuestas',
      inviteWa: 'Invitar WhatsApp'
    },
    en: {
      speechLang: 'en-US',
      locale: 'en-US',
      familyBtn: 'Family',
      momAppBtn: 'View Mom App',
      talkBtn: 'Speak',
      listeningBtn: 'Listening...',
      listenDayBtn: 'Hear my day',
      greeting: 'Good morning! Tap "Hear my day", add any reminder, or talk to me like a friend.',
      navHoy: 'Today',
      navLlamar: 'Call',
      navSuper: 'Shopping',
      navGrupos: 'Groups',
      pendingTitle: 'Your reminders today',
      newReminderBtn: '+ New',
      activeBadge: 'active',
      doneTitle: 'Completed',
      stepPre: 'Step 1 · Heads-up',
      stepDue: 'Step 2 · Due today',
      stepRescue: 'Need help?',
      yesRemember: 'Yes, I remember',
      noRemember: 'Remind me again',
      yesDone: 'Yes, done',
      noDone: 'Not yet',
      testAlarm: 'Test alarm',
      alarmBadge: 'IMPORTANT · ALARM ACTIVE',
      alarmActiveText: 'Alarm active · Tap an answer',
      silenceTone: 'Mute sound',
      callTitle: 'Quick voice or 1-tap calls',
      providersTitle: 'Home service providers',
      callAction: 'Call',
      orderAction: 'Order',
      superTitle: 'Recurring shopping list',
      sendSuperWa: 'Send missing items via WhatsApp',
      groupsTitle: 'Friends & Family',
      listenReplies: 'Hear replies',
      inviteWa: 'Invite via WhatsApp'
    }
  };

  function getLang() {
    return DICT[currentLang] ? currentLang : 'es';
  }

  function setLang(lang) {
    if (!DICT[lang]) return;
    currentLang = lang;
    localStorage.setItem(STORAGE_KEY, lang);
  }

  function t(key) {
    const pack = DICT[getLang()] || DICT.es;
    return pack[key] || DICT.es[key] || key;
  }

  function getSpeechLang() {
    return (DICT[getLang()] || DICT.es).speechLang;
  }

  function getLocale() {
    return (DICT[getLang()] || DICT.es).locale;
  }

  return { getLang, setLang, t, getSpeechLang, getLocale, supported: Object.keys(DICT) };
})();
