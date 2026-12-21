// ============================================================
//  Настройки акции. Меняйте здесь — код трогать не нужно.
// ============================================================
window.PROMO_CONFIG = {
  // URL веб-приложения Google Apps Script (см. README → шаг 2).
  // Пока пусто — сайт работает в демо-режиме: игра и форма работают,
  // но номер телефона никуда не сохраняется.
  apiUrl: "https://script.google.com/macros/s/AKfycbzNo_SMenO3S1vmbGWEntRD7n6uqvWhLuIR5Higdi3uzVptnBVr0opq3A_DtjneVQ4X/exec",

  // Размер скидки и на что она действует
  prize: "−20%",
  prizeScope: "на всю мягкую мебель",

  // Срок действия промокода (показывается на последнем экране).
  // Оставьте пустым, чтобы не показывать.
  validUntil: "",

  // Куда ведёт кнопка «Перейти в каталог»
  catalogUrl: "https://euromebel.kz/",

  // Контакты в шапке
  phone: "+7 705 924 40 44",
  privacyUrl: "https://euromebel.kz/personal-information",

  // Каким каналом приходит промокод. Пишется на сайте:
  // «пришлём в WhatsApp», «Отправили сообщение в WhatsApp на номер…».
  // Для SMS поставьте channel: "SMS", channelTo: "в SMS".
  channel: "сообщение в WhatsApp",
  channelTo: "в WhatsApp",

  // Код кампании — пишется в таблицу вместе с телефоном
  campaign: "SOFT20"
};
