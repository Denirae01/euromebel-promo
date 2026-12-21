/**
 * EuroMebel · Промо «Испытай удачу» — бэкенд промокодов
 * Google Таблица + Apps Script (бесплатно, без своего сервера).
 *
 * Что делает:
 *  - принимает номер телефона с лендинга (POST от GitHub Pages);
 *  - отправляет всем один общий промокод (PROMO_CODE в свойствах скрипта);
 *  - сразу отправляет промокод в WhatsApp шаблоном WABA через Wazzup (API v3);
 *  - если отправка не удалась — заявка остаётся в очереди, её можно дослать позже;
 *
 * Настройки — в «Настройки проекта → Свойства скрипта» (см. README).
 */

// ---------- названия листов и колонок ----------
var SH_LEADS = 'Заявки';

var LEADS_HEAD = ['Дата', 'Телефон', 'Код', 'Кампания', 'Отправка', 'Отправлено', 'Ошибка', 'Страница', 'UTM'];

var SEND_PENDING = 'ожидает', SEND_OK = 'отправлено', SEND_ERR = 'ошибка';

// ============================================================
//  Настройки
// ============================================================
function cfg_() {
  var p = PropertiesService.getScriptProperties().getProperties();
  return {
    spreadsheetId: p.SPREADSHEET_ID || '',
    // WhatsApp через Wazzup (основной способ)
    wazzupKey: p.WAZZUP_API_KEY || '',        // API-ключ Wazzup — ТОЛЬКО здесь, не в config.js
    wazzupChannel: p.WAZZUP_CHANNEL_ID || '', // id канала WhatsApp (uuid)
    wazzupTemplate: p.WAZZUP_TEMPLATE_ID || '', // id одобренного WABA-шаблона
    headerImage: p.WAZZUP_HEADER_IMAGE || '', // картинка в шапке шаблона (если она там есть)
    templateValues: p.WAZZUP_TEMPLATE_VALUES || '', // свой порядок переменных, JSON, см. README
    wazzupMode: String(p.WAZZUP_MODE || 'template').trim().toLowerCase(), // 'template' (WABA-шаблон) или 'text' (обычный текст)
    wazzupText: p.WAZZUP_TEXT || '',          // текст для режима 'text'; подстановки {code}, {discount}, {scope}, {validUntil}, {catalogUrl}
    // запасной вариант: свой сервис
    webhookUrl: p.WEBHOOK_URL || '',
    webhookSecret: p.WEBHOOK_SECRET || '',    // передаётся в заголовке X-Promo-Secret
    sendOnClaim: p.SEND_ON_CLAIM !== 'false', // отправлять сразу при заявке
    promoCode: String(p.PROMO_CODE || '').trim(), // один промокод для всех
    discount: p.DISCOUNT || '−20%',
    scope: p.SCOPE || 'на всю мягкую мебель',
    validUntil: p.VALID_UNTIL || '',
    catalogUrl: p.CATALOG_URL || 'https://euromebel.kz/'
  };
}

function ss_() {
  var id = cfg_().spreadsheetId;
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name, head) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (head) {
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
      sh.setFrozenRows(1);
      var tc = head.indexOf('Телефон');
      if (tc >= 0) sh.getRange(1, tc + 1, sh.getMaxRows(), 1).setNumberFormat('@'); // +7… храним как текст
    }
  }
  return sh;
}

// ============================================================
//  Меню в таблице
// ============================================================
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Промо')
    .addItem('1. Подготовить таблицу', 'setup')
    .addItem('2. Задать промокод…', 'setPromoCodePrompt')
    .addSeparator()
    .addItem('Отправить всем, кому ещё не отправлено', 'sendPending')
    .addItem('Включить автоотправку (каждые 10 мин)', 'installAutoSend')
    .addItem('Тест WhatsApp на мой номер…', 'testWhatsAppPrompt')
    .addItem('Выключить автоотправку', 'removeAutoSend')
    .addSeparator()
    .addItem('Статистика', 'showStats')
    .addToUi();
}

function setup() {
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  sheet_(SH_LEADS, LEADS_HEAD);
  SpreadsheetApp.getUi().alert('Готово. Лист «Заявки» создан. Теперь: Промо → 2. Задать промокод…');
}

/** Один промокод на всех. Хранится в свойстве PROMO_CODE. */
function setPromoCodePrompt() {
  var ui = SpreadsheetApp.getUi();
  var cur = cfg_().promoCode;
  var r = ui.prompt('Промокод акции', 'Этот код получат все участники. Он должен быть заведён в 1С.' +
    (cur ? '\nСейчас: ' + cur : ''), ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var code = r.getResponseText().trim().toUpperCase();
  if (!/^[A-Z0-9А-ЯЁ_-]{3,30}$/.test(code)) { ui.alert('Код: 3–30 символов, буквы, цифры, «-» или «_».'); return; }
  PropertiesService.getScriptProperties().setProperty('PROMO_CODE', code);
  ui.alert('Промокод сохранён: ' + code);
}

// ============================================================
//  API для лендинга и салонов
// ============================================================
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  try {
    if (body.action === 'claim') return json_(claim_(body));
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function doGet() {
  return json_({ ok: true, service: 'euromebel-promo' });
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Казахстанский мобильный в формате +77XXXXXXXXX
var PHONE_RE = /^\+77\d{9}$/;

function normPhone_(raw) {
  var d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) d = d.slice(1);
  return d.length === 10 ? '+7' + d : '';
}

function claim_(b) {
  var phone = normPhone_(b.phone);
  if (b.company) return { ok: true };                       // бот заполнил ловушку
  if (!PHONE_RE.test(phone)) return { ok: false, error: 'invalid_phone' };

  var cache = CacheService.getScriptCache();
  var rk = 'rl:' + phone;
  var hits = Number(cache.get(rk) || 0);
  if (hits >= 5) return { ok: false, error: 'rate_limited' };
  cache.put(rk, String(hits + 1), 60);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var leadRow;
  try {
    var leads = sheet_(SH_LEADS, LEADS_HEAD);
    // один номер — одно сообщение (повторно не шлём)
    var found = leads.getRange('B:B').createTextFinder(phone).matchEntireCell(true).findNext();
    if (found) return { ok: true, repeat: true };

    var code = cfg_().promoCode;
    if (!code) return { ok: false, error: 'no_codes' };              // промокод не задан
    var now = new Date();

    leads.appendRow([now, "'" + phone, code, String(b.campaign || ''), SEND_PENDING, '', '',
      String(b.page || '').slice(0, 300), JSON.stringify(b.utm || {}).slice(0, 500)]);
    leadRow = leads.getLastRow();
  } finally {
    lock.releaseLock();
  }

  // Отправка сразу (если настроена). Ошибка отправки не мешает посетителю —
  // заявка останется в очереди со статусом «ошибка»/«ожидает».
  if (cfg_().sendOnClaim && deliveryConfigured_()) {
    try { sendRow_(leadRow); } catch (err) { console.error(err); }
  }
  return { ok: true };
}

// ============================================================
//  Отправка SMS / WhatsApp
// ============================================================
function deliveryConfigured_() {
  var c = cfg_();
  return !!(wazzupReady_(c) || c.webhookUrl);
}

function wazzupReady_(c) {
  return !!(c.wazzupKey && c.wazzupChannel && (c.wazzupMode === 'text' || c.wazzupTemplate));
}

/** Отправить всем, у кого «ожидает» или «ошибка». Можно запускать из меню или по таймеру. */
function sendPending() {
  if (!deliveryConfigured_()) {
    var msg = 'Отправка не настроена: задайте WAZZUP_API_KEY, WAZZUP_CHANNEL_ID и WAZZUP_TEMPLATE_ID в свойствах скрипта.';
    try { SpreadsheetApp.getUi().alert(msg); } catch (e) { console.warn(msg); }
    return;
  }
  var sh = sheet_(SH_LEADS, LEADS_HEAD);
  var last = sh.getLastRow();
  if (last < 2) return;
  var statuses = sh.getRange(2, 5, last - 1, 1).getValues();
  var started = Date.now(), sent = 0, failed = 0;
  for (var i = 0; i < statuses.length; i++) {
    if (Date.now() - started > 5 * 60 * 1000) break;        // лимит Apps Script — 6 мин на запуск
    var s = statuses[i][0];
    if (s !== SEND_PENDING && s !== SEND_ERR) continue;
    if (sendRow_(i + 2)) sent++; else failed++;
  }
  var res = 'Отправлено: ' + sent + ', ошибок: ' + failed;
  try { SpreadsheetApp.getUi().alert(res); } catch (e) { console.log(res); }
}

function sendRow_(row) {
  var c = cfg_();
  var sh = sheet_(SH_LEADS, LEADS_HEAD);
  var v = sh.getRange(row, 1, 1, LEADS_HEAD.length).getValues()[0];
  var phone = normPhone_(v[1]), code = v[2], campaign = v[3];
  try {
    deliver_(phone, code, campaign, c, 'promo-' + row + '-' + code);
    sh.getRange(row, 5, 1, 3).setValues([[SEND_OK, new Date(), '']]);
    return true;
  } catch (err) {
    sh.getRange(row, 5, 1, 3).setValues([[SEND_ERR, '', String(err).slice(0, 300)]]);
    return false;
  }
}

/** Отправляет промокод. Бросает ошибку, если сервис ответил не 2xx. */
function deliver_(phone, code, campaign, c, dedupId) {
  if (wazzupReady_(c)) return sendWazzup_(phone, code, c, dedupId);
  if (c.webhookUrl) {
    var payload = {
      phone: phone, code: code, campaign: campaign,
      discount: c.discount, scope: c.scope, validUntil: c.validUntil, catalogUrl: c.catalogUrl,
      text: smsText_(code, c)
    };
    var resp = UrlFetchApp.fetch(c.webhookUrl, {
      method: 'post', contentType: 'application/json',
      headers: { 'X-Promo-Secret': c.webhookSecret },
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
    var st = resp.getResponseCode();
    if (st < 200 || st >= 300) throw new Error('HTTP ' + st + ': ' + resp.getContentText().slice(0, 200));
    return;
  }
  throw new Error('Отправка не настроена');
}

// ---------- WhatsApp через Wazzup API v3 ----------
// POST https://api.wazzup24.com/v3/message, Authorization: Bearer <API-ключ>
// chatId — номер без «+» (77071234567). templateValues — значения переменных шаблона по порядку.
function templateValues_(code, c) {
  var map = { code: code, discount: c.discount, scope: c.scope, validUntil: c.validUntil, catalogUrl: c.catalogUrl };
  var fill = function (s) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return k in map ? map[k] : m; }); };
  if (c.templateValues) return JSON.parse(c.templateValues).map(fill);   // свой порядок
  return (c.headerImage ? [c.headerImage] : []).concat([code]);          // по умолчанию: [картинка], код
}

/** Текст для режима WAZZUP_MODE=text. */
function plainText_(code, c) {
  var map = { code: code, discount: c.discount, scope: c.scope, validUntil: c.validUntil, catalogUrl: c.catalogUrl };
  var tpl = c.wazzupText ||
    'EuroMebel: ваш промокод {code}\nСкидка {discount} {scope}.\nНазовите промокод в салоне или менеджеру.\nКаталог: {catalogUrl}';
  return String(tpl).replace(/\{(\w+)\}/g, function (m, k) { return k in map ? map[k] : m; });
}

function sendWazzup_(phone, code, c, dedupId) {
  var body = {
    channelId: c.wazzupChannel,
    chatType: 'whatsapp',
    chatId: phone.replace(/\D/g, ''),
    crmMessageId: String(dedupId || '').slice(0, 100)   // защита от дубля при повторной отправке
  };
  if (c.wazzupMode === 'text') {
    body.text = plainText_(code, c);                     // обычный текст (WABA: дойдёт только в окне 24 ч после сообщения клиента)
  } else {
    body.templateId = c.wazzupTemplate;
    body.templateValues = templateValues_(code, c);
  }
  var resp = UrlFetchApp.fetch('https://api.wazzup24.com/v3/message', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + c.wazzupKey },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  var st = resp.getResponseCode(), txt = resp.getContentText();
  if (st < 200 || st >= 300) {
    var why = txt;
    try { var j = JSON.parse(txt); why = [j.error, j.description, j.data && JSON.stringify(j.data)].filter(String).join(' · '); } catch (e) {}
    throw new Error('Wazzup ' + st + ': ' + String(why).slice(0, 250));
  }
  return txt;
}

/** Меню → «Тест WhatsApp на мой номер…»: шлёт сообщение с текущим промокодом (или TEST-000000, если код не задан), в таблицу ничего не пишет. */
function testWhatsAppPrompt() {
  var ui = SpreadsheetApp.getUi(), c = cfg_();
  if (!wazzupReady_(c)) { ui.alert('Сначала задайте WAZZUP_API_KEY, WAZZUP_CHANNEL_ID и WAZZUP_TEMPLATE_ID (или WAZZUP_MODE=text) в свойствах скрипта.'); return; }
  var r = ui.prompt('Тест WhatsApp', 'Номер, куда прислать тест (например +7 701 788 88 99):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var phone = normPhone_(r.getResponseText());
  if (!PHONE_RE.test(phone)) { ui.alert('Нужен мобильный номер Казахстана: +7 7XX XXX XX XX'); return; }
  try {
    var res = sendWazzup_(phone, c.promoCode || 'TEST-000000', c, 'test-' + Date.now());
    ui.alert('Wazzup принял сообщение на ' + phone + '.\nОтвет: ' + res.slice(0, 200));
  } catch (err) {
    ui.alert('Не отправилось.\n' + err.message);
  }
}

function installAutoSend() {
  removeAutoSend();
  ScriptApp.newTrigger('sendPending').timeBased().everyMinutes(10).create();
  SpreadsheetApp.getUi().alert('Автоотправка включена: каждые 10 минут.');
}

function removeAutoSend() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendPending') ScriptApp.deleteTrigger(t);
  });
}

// ---------- текст для запасного вебхука (WEBHOOK_URL) ----------
function smsText_(code, c) {
  var valid = c.validUntil ? ' до ' + c.validUntil : '';
  // без срока — 67 знаков, это 1 SMS (лимит кириллицы 70); со сроком — 2 SMS
  return 'EuroMebel: промокод ' + code + ', скидка ' + c.discount + ' ' + c.scope + valid;
}

// ---------- статистика ----------
function showStats() {
  var leads = sheet_(SH_LEADS, LEADS_HEAD);
  var cnt = function (sh, col, val) {
    return sh.getLastRow() < 2 ? 0 : sh.getRange(2, col, sh.getLastRow() - 1, 1).getValues().filter(function (r) { return r[0] === val; }).length;
  };
  SpreadsheetApp.getUi().alert(
    'Промокод: ' + (cfg_().promoCode || 'не задан') +
    '\nЗаявки: всего ' + Math.max(leads.getLastRow() - 1, 0) + ', ждут отправки ' + cnt(leads, 5, SEND_PENDING) +
    ', отправлено ' + cnt(leads, 5, SEND_OK) + ', ошибок ' + cnt(leads, 5, SEND_ERR));
}
