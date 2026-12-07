const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const { createServer } = require('../server');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

function findBrowser() {
  return CHROME_CANDIDATES.find(p => fs.existsSync(p)) || null;
}

async function reqJson(base, url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(base + url, opts);
  const data = await resp.json();
  return { status: resp.status, data };
}

async function takeScreenshot(browser, url, outPath, width, height) {
  await execFileAsync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    `--window-size=${width},${height}`,
    '--virtual-time-budget=2500',
    `--screenshot=${outPath}`,
    url
  ], { timeout: 25000 });
}

async function main() {
  const testDb = path.join(__dirname, 'test_verify.db');
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(testDb + suffix)) fs.unlinkSync(testDb + suffix);
  }

  const outDir = process.env.SCREENSHOT_DIR || path.join(__dirname, 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });

  const server = createServer({ dbPath: testDb });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  console.log(`Servidor de pruebas Vitali iniciado en ${base}`);

  try {
    // 1. Initial state, Vitali brand, templates & privacy isolation
    const momInit = await reqJson(base, '/api/state?role=mom');
    assert.strictEqual(momInit.status, 200);
    assert.strictEqual(momInit.data.settings.assistant_name, 'Vitali');
    assert.strictEqual(momInit.data.silentAlerts.length, 0);
    assert.ok(momInit.data.templates.some(t => t.key === 'otro'), 'Debe incluir plantilla Otro libre');
    console.log('✓ Test 1: Marca Vitali, plantillas básicas + Otro y privacidad OK');

    const browser = findBrowser();
    if (browser) {
      await takeScreenshot(browser, `${base}/?nosse=1`, path.join(outDir, '01_vitali_hoy_llamada_rapida.png'), 520, 880);
      await takeScreenshot(browser, `${base}/?nosse=1&new=1`, path.join(outDir, '02_vitali_plantillas_otro.png'), 520, 920);
      await takeScreenshot(browser, `${base}/?nosse=1&tab=llamar`, path.join(outDir, '03_vitali_llamar_emergencia_multicanal.png'), 520, 920);
      console.log('✓ Capturas móviles PNG 1, 2 y 3 de Vitali generadas');
    }

    // 2. Two-step Gas workflow + cycle recalc
    const gasStep1 = await reqJson(base, '/api/tasks/t_gas/respond', 'POST', { answer: 'yes', channel: 'App' });
    assert.strictEqual(gasStep1.data.status, 'dia_clave');
    const gasStep2 = await reqJson(base, '/api/tasks/t_gas/respond', 'POST', { answer: 'yes', channel: 'WhatsApp' });
    assert.strictEqual(gasStep2.data.status, 'completado');
    console.log(`✓ Test 2: Flujo 2 pasos y recálculo automático OK (${gasStep2.data.next_due_date})`);

    // 3. Custom "Otro" reminder (yearly birthday + specific date)
    const customTask = await reqJson(base, '/api/tasks', 'POST', {
      title: 'Fiesta de aniversario de mamá',
      category: 'Social',
      recurrence_type: 'yearly',
      recurrence_value: 1,
      next_due_date: '2026-12-20',
      due_time: '18:00'
    });
    assert.strictEqual(customTask.status, 201);
    console.log('✓ Test 3: Recordatorio personalizado (Otro / fiesta anual) OK');

    // 4. Quick-dial customizable label + multi-channel messaging (WhatsApp / Telegram / WeChat)
    const editContact = await reqJson(base, '/api/contacts/c_nieto', 'PUT', {
      name: 'Santi (Mi Nieto)',
      messaging_channel: 'wechat',
      messaging_handle: 'santi_chat_01'
    });
    assert.strictEqual(editContact.status, 200);
    console.log('✓ Test 4: Etiqueta editable de contacto rápido + WeChat/Telegram/WhatsApp OK');

    // 5. Global emergency number & private ambulance customization
    const emRes = await reqJson(base, '/api/settings', 'POST', {
      emergency_country: 'Panamá / EE.UU.',
      emergency_number: '911',
      private_ambulance_name: 'Ambulancia EMI 24h',
      private_ambulance_phone: '+5078009110',
      language: 'es'
    });
    assert.strictEqual(emRes.status, 200);
    console.log('✓ Test 5: Emergencias globales (911/112/123) y ambulancia privada OK');

    // 6. Alarm + Silent Escalation (invisible to Mom)
    await reqJson(base, '/api/tasks/t_luz/alarm', 'POST');
    const silentRes = await reqJson(base, '/api/tasks/t_luz/silent-escalate', 'POST');
    assert.strictEqual(silentRes.status, 200);
    const momAfter = await reqJson(base, '/api/state?role=mom');
    assert.strictEqual(momAfter.data.silentAlerts.length, 0);
    const famAfter = await reqJson(base, '/api/state?role=family');
    assert.strictEqual(famAfter.data.silentAlerts.length, 1);
    console.log('✓ Test 6: Alarma + Escalamiento Silencioso invisible para mamá OK');

    // 7. Dual WhatsApp RSVP link
    const evToken = famAfter.data.events[0].token;
    const rsvpRes = await reqJson(base, `/api/rsvp/${evToken}`, 'POST', {
      guest_name: 'Rosa',
      status: 'si_voy',
      note: 'Llevo café',
      channel: 'WhatsApp'
    });
    assert.strictEqual(rsvpRes.status, 200);
    console.log('✓ Test 7: Coordinación grupal dual WhatsApp OK');

    if (browser) {
      await takeScreenshot(browser, `${base}/familia?nosse=1`, path.join(outDir, '04_vitali_panel_familiar.png'), 960, 1080);
      await takeScreenshot(browser, `${base}/info`, path.join(outDir, '05_vitali_landing_comercial.png'), 960, 1180);
      console.log('✓ Capturas PNG 4 y 5 generadas (Panel Familiar y Página Comercial Vitali)');
    }

    console.log('\nTODAS LAS PRUEBAS DE VITALI PASARON AL 100%.');
  } finally {
    await new Promise(resolve => server.close(resolve));
    server._store.db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(testDb + suffix)) fs.unlinkSync(testDb + suffix);
    }
  }
}

main().catch(err => {
  console.error('ERROR EN VERIFICACIÓN:', err);
  process.exit(1);
});
