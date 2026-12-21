(function () {
  "use strict";
  var C = window.PROMO_CONFIG || {};
  var STORE_KEY = "em_promo_phone_" + (C.campaign || "default");

  // ---------- подставляем настройки из config.js ----------
  function setAll(sel, fn) { document.querySelectorAll(sel).forEach(fn); }
  if (C.prize) setAll("[data-prize]", function (el) { el.textContent = C.prize; });
  if (C.prizeScope) setAll("[data-scope]", function (el) { el.textContent = C.prizeScope; });
  if (C.catalogUrl) setAll("[data-catalog]", function (el) { el.href = C.catalogUrl; });
  if (C.privacyUrl) setAll("[data-privacy]", function (el) { el.href = C.privacyUrl; });
  if (C.channel) setAll("[data-channel]", function (el) { el.textContent = C.channel; });
  if (C.channelTo) setAll("[data-channel-to]", function (el) { el.textContent = C.channelTo; });
  if (C.phone) setAll("[data-phone]", function (el) {
    el.textContent = C.phone;
    el.href = "tel:" + C.phone.replace(/[^\d+]/g, "");
  });

  // ---------- карты ----------
  var tpl = document.getElementById("cardFaces");
  var cardsBox = document.querySelector(".cards");
  var cards = Array.prototype.slice.call(document.querySelectorAll(".card"));
  var opened = 0;
  var openedEl = document.getElementById("opened");
  var statusEl = document.getElementById("status");
  var form = document.getElementById("claim");
  var done = document.getElementById("done");

  cards.forEach(function (card, i) {
    card.appendChild(tpl.content.cloneNode(true));
    card.querySelector("[data-prize]").textContent = C.prize || "−20%";
    card.addEventListener("click", function () {
      if (card.classList.contains("is-flipped")) return;
      card.classList.add("is-flipped");
      card.disabled = true;
      card.setAttribute("aria-label", "Карта " + (i + 1) + ": " + (C.prize || ""));
      opened++;
      openedEl.textContent = opened;
      if (opened === cards.length) win();
    });
  });

  function win() {
    cardsBox.classList.add("win");
    setTimeout(function () {
      statusEl.hidden = true;
      form.hidden = false;
      var ph = document.getElementById("phone");
      ph.focus({ preventScroll: true });
      ph.setSelectionRange(ph.value.length, ph.value.length);
      form.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 900);
  }

  function flipAll() {
    cards.forEach(function (c) { c.classList.add("is-flipped"); c.disabled = true; });
    opened = cards.length;
    statusEl.hidden = true;
  }

  function showDone(phone) {
    flipAll();
    form.hidden = true;
    done.hidden = false;
    document.getElementById("donePhone").textContent = formatPhone(phone.replace(/^\+7/, ""));
    if (C.validUntil) {
      document.getElementById("validLine").textContent =
        " Промокод действует до " + C.validUntil + " на euromebel.kz и в салонах EuroMebel.";
    }
  }

  // ---------- маска телефона +7 (XXX) XXX-XX-XX ----------
  // Код страны +7 зашит и не стирается; человек вводит только 10 цифр.
  function phoneDigits(raw) {
    var d = String(raw).replace(/\D/g, "");
    // «+7…», «8…» или «7…» с полным номером — отрезаем код страны
    if (d.length > 10 && (d[0] === "7" || d[0] === "8")) d = d.slice(1);
    return d.slice(0, 10);
  }
  function formatPhone(d) {
    var out = "+7 ";
    if (!d.length) return out;
    out += "(" + d.slice(0, 3);
    if (d.length >= 3) out += ")";
    if (d.length > 3) out += " " + d.slice(3, 6);
    if (d.length > 6) out += "-" + d.slice(6, 8);
    if (d.length > 8) out += "-" + d.slice(8, 10);
    return out;
  }
  var phoneInput = document.getElementById("phone");
  // Цифры номера после «+7». typed=true — человек печатает: лишнее просто отрезаем.
  // typed=false — вставка/автозаполнение: «8 707…», «+7 707…» приводим к 10 цифрам.
  function localDigits(value, typed) {
    var v = String(value), rest = /^\s*\+7/.test(v) ? v.replace(/^\s*\+7/, "") : v;
    var d = rest.replace(/\D/g, "");
    return typed ? d.slice(0, 10) : phoneDigits(d);
  }
  phoneInput.addEventListener("input", function (e) {
    var el = phoneInput, caret = el.selectionStart || 0;
    var typed = !e.inputType || e.inputType.indexOf("insertFromPaste") !== 0 && e.inputType !== "insertReplacementText";
    if (typed && e.inputType === "insertText" && (e.data || "").length > 1) typed = false; // автозаполнение на Android
    var digits = localDigits(el.value, typed);
    // сколько цифр номера стоит до курсора
    var before = Math.min(localDigits(el.value.slice(0, caret), true).length, digits.length);
    el.value = formatPhone(digits);
    var pos = el.value.length;
    if (before < digits.length) {
      pos = 3;
      for (var i = 3, seen = 0; i < el.value.length && seen < before; i++) {
        if (/\d/.test(el.value[i])) { seen++; pos = i + 1; }
      }
    }
    el.setSelectionRange(pos, pos);
  });
  phoneInput.addEventListener("keydown", function (e) {
    // не даём стереть «+7 »
    var start = phoneInput.selectionStart, end = phoneInput.selectionEnd;
    if ((e.key === "Backspace" && start <= 3 && end <= 3) || (e.key === "Delete" && start < 3 && end <= 3)) e.preventDefault();
  });
  ["focus", "click"].forEach(function (ev) {
    phoneInput.addEventListener(ev, function () {
      if (!phoneInput.value || phoneInput.value.indexOf("+7") !== 0) phoneInput.value = "+7 ";
      if ((phoneInput.selectionStart || 0) < 3) phoneInput.setSelectionRange(phoneInput.value.length, phoneInput.value.length);
    });
  });

  // Уже участвовал с этого устройства — сразу показываем финал
  try {
    var saved = localStorage.getItem(STORE_KEY);
    if (saved) showDone(saved);
  } catch (e) {}

  // ---------- отправка телефона ----------
  var errEl = document.getElementById("error");
  var btn = document.getElementById("submitBtn");
  // Казахстанский мобильный: +7 7XX XXX XX XX
  var PHONE_RE = /^\+77\d{9}$/;

  function showError(msg) { errEl.textContent = msg; errEl.hidden = false; }

  function utm() {
    var p = new URLSearchParams(location.search), out = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"].forEach(function (k) {
      if (p.get(k)) out[k] = p.get(k);
    });
    return out;
  }

  // Токен времени: сервер выдаёт его при загрузке страницы и проверяет при заявке (защита от ботов).
  var token = null;
  function getToken() {
    if (!C.apiUrl) return Promise.resolve(null);
    return fetch(C.apiUrl + (C.apiUrl.indexOf("?") < 0 ? "?" : "&") + "action=token")
      .then(function (r) { return r.json(); })
      .then(function (t) { if (t && t.ok) token = { t: t.t, s: t.s }; return token; })
      .catch(function () { return null; });
  }
  getToken();

  function postClaim(payload, retried) {
    return (token ? Promise.resolve(token) : getToken())
      .then(function (tok) {
        payload.token = tok;
        return fetch(C.apiUrl, {
          method: "POST",
          // text/plain — без CORS-preflight, так Apps Script принимает запрос
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload)
        });
      })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && !res.ok && !retried) {
          // слишком быстро — ждём и пробуем ещё раз; токен устарел — берём новый
          if (res.error === "too_fast") return new Promise(function (ok) { setTimeout(ok, ((res.wait || 2) + 0.5) * 1000); })
            .then(function () { return postClaim(payload, true); });
          if (res.error === "bad_token") { token = null; return getToken().then(function () { return postClaim(payload, true); }); }
        }
        return res;
      });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    errEl.hidden = true;
    var digits = localDigits(phoneInput.value, true);
    var phone = "+7" + digits;
    if (digits.length < 10) { showError("Введите номер полностью: 10 цифр после +7"); phoneInput.focus(); return; }
    if (!PHONE_RE.test(phone)) { showError("Нужен мобильный номер: после +7 он начинается с 7, например +7 (707) 123-45-67"); phoneInput.focus(); return; }
    if (form.company.value) { showDone(phone); return; } // бот

    if (!C.apiUrl) {
      console.warn("[promo] apiUrl не задан в config.js — демо-режим, телефон не сохранён");
      showDone(phone);
      return;
    }

    btn.disabled = true;
    btn.textContent = "Отправляем…";
    postClaim({
      action: "claim",
      phone: phone,
      campaign: C.campaign,
      page: location.href.split("?")[0],
      utm: utm(),
      company: form.company.value
    })
      .then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || "server");
        try { localStorage.setItem(STORE_KEY, phone); } catch (e) {}
        showDone(phone);
      })
      .catch(function (err) {
        var map = {
          invalid_phone: "Проверьте номер: нужен мобильный +7 (7XX) XXX-XX-XX",
          no_codes: "Акция ещё не запущена. Попробуйте чуть позже.",
          rate_limited: "Слишком много попыток, попробуйте через минуту",
          too_fast: "Подождите пару секунд и нажмите ещё раз",
          bad_token: "Обновите страницу и попробуйте ещё раз"
        };
        showError(map[err.message] || "Не получилось отправить. Попробуйте ещё раз.");
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Получить промокод";
      });
  });
})();
