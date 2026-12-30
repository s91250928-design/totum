/* Мини-приложение Telegram. На обычном сайте ничего не меняет. */
(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  if (!tg) return;
  var native = !!(window.TelegramWebviewProxy || window.TelegramWebviewProxyProto || window.TelegramWebview);
  var inside = native || !!tg.initData || (tg.platform && tg.platform !== "unknown");
  if (!inside) return;

  var root = document.documentElement;
  root.classList.add("tg-app");
  var path = location.pathname;
  if (path === "/" || path === "/index.html") {
    try { history.replaceState(null, "", "/trade" + location.search + location.hash); } catch (e) {}
  }

  try { tg.ready(); } catch (e) {}
  try { tg.expand(); } catch (e) {}
  try { tg.disableVerticalSwipes && tg.disableVerticalSwipes(); } catch (e) {}

  function paint() {
    var dark = root.getAttribute("data-theme") === "dark";
    var bg = dark ? "#07080b" : "#eef2f7";
    var bar = dark ? "#0e1116" : "#ffffff";
    try { tg.setHeaderColor(bg); } catch (e) {}
    try { tg.setBackgroundColor(bg); } catch (e) {}
    try { tg.setBottomBarColor && tg.setBottomBarColor(bar); } catch (e) {}
  }
  function insets() {
    var s = tg.safeAreaInset || {};
    var c = tg.contentSafeAreaInset || {};
    var full = false;
    try { full = !!tg.isFullscreen; } catch (e) {}
    var bottom = (Number(s.bottom) || 0) + (Number(c.bottom) || 0);
    var plat = String(tg.platform || "");
    var desk = plat === "tdesktop" || plat === "macos" || plat === "unigram" || plat === "web" || plat === "weba" || plat === "webk";
    var top = 0;
    // На ПК шапка Telegram (крестик, название) уже вне страницы. Отступ давал чёрную полосу.
    if (full && !desk) {
      top = (Number(s.top) || 0) + (Number(c.top) || 0);
      if (top < 96) top = 96;
    }
    root.style.setProperty("--tg-top", top + "px");
    root.style.setProperty("--tg-bottom", bottom + "px");
  }
  ["safeAreaChanged", "contentSafeAreaChanged", "viewportChanged", "fullscreenChanged"].forEach(function (ev) {
    try { tg.onEvent(ev, function () {
      try { if (tg.isFullscreen && tg.exitFullscreen) tg.exitFullscreen(); } catch (e) {}
      insets();
    }); } catch (e) {}
  });
  try {
    if (tg.exitFullscreen) {
      var left = tg.exitFullscreen();
      if (left && left.catch) left.catch(function () {});
    }
  } catch (e) {}
  paint();
  insets();
  [80, 300].forEach(function (ms) { setTimeout(insets, ms); });
  try {
    new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  } catch (e) {}

  if (tg.BackButton) {
    function syncBack() {
      var open = document.querySelector("dialog[open]");
      try { open ? tg.BackButton.show() : tg.BackButton.hide(); } catch (e) {}
    }
    try {
      tg.BackButton.onClick(function () {
        var open = document.querySelector("dialog[open]");
        if (open) open.close();
      });
    } catch (e) {}
    try {
      new MutationObserver(syncBack).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    } catch (e) {}
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#mnav button");
    if (b && tg.HapticFeedback) {
      try { tg.HapticFeedback.selectionChanged(); } catch (err) {}
    }
  }, true);

  window.totumTg = { on: true };
})();

(function () {
  var vv = window.visualViewport;
  function mob() { return window.matchMedia("(max-width:900px)").matches; }
  function field(el) {
    return !!(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && !/^(checkbox|radio|range|button|file|submit)$/.test(el.type || "text"));
  }
  function dlgField() {
    var el = document.activeElement;
    return field(el) && el.closest && el.closest("dialog") ? el : null;
  }
  function cssPx(name) {
    var n = parseFloat(document.documentElement.style.getPropertyValue(name));
    return n > 80 ? n : 0;
  }
  // Реальная высота над клавиатурой. 0 — клавиатура ещё не сообщила размер.
  function liveGap() {
    var inner = window.innerHeight;
    var h = vv ? Math.round(vv.height) : inner;
    var top = vv ? Math.round(vv.offsetTop || 0) : 0;
    var cur = cssPx("--tg-viewport-height");
    var stable = cssPx("--tg-viewport-stable-height");
    if (!(cur && stable && stable > cur + 80)) {
      var tg = window.Telegram && window.Telegram.WebApp;
      cur = tg ? Number(tg.viewportHeight) || 0 : 0;
      stable = tg ? Number(tg.viewportStableHeight) || 0 : 0;
    }
    if (cur > 80 && stable > cur + 80) return Math.max(0, Math.round(inner - cur));
    return Math.max(0, Math.round(inner - top - h));
  }
  var knownGap = 0;
  try {
    var saved = Number(sessionStorage.getItem("totum.kb"));
    if (saved > 200 && saved < 520) knownGap = Math.round(saved);
  } catch (e) {}
  function guessGap() {
    if (knownGap > 200) return knownGap;
    var h = window.innerHeight;
    return Math.round(Math.max(320, Math.min(430, h * 0.5)));
  }
  function applyGap(gap) {
    var open = mob() && gap > 80;
    var h = open ? Math.max(180, window.innerHeight - Math.round(gap)) : window.innerHeight;
    var root = document.documentElement;
    root.style.setProperty("--vv-h", Math.round(h) + "px");
    root.style.setProperty("--vv-top", "0px");
    document.body.classList.toggle("kb", mob() && (open || !!dlgField()));
    document.body.classList.toggle("kb-open", open);
  }
  var dragging = false;
  var userMoved = false;
  var openedAt = 0;
  var pend = 0;
  var pendTimer = 0;
  // Один сдвиг, чтобы поле и кнопка были над клавиатурой. Обратно вниз не тянем.
  function reveal(el) {
    if (!mob() || dragging || userMoved || !field(el)) return;
    var scroller = el.closest(".dlg-body");
    var dlg = el.closest("dialog");
    if (!scroller || !dlg) return;
    var box = el.closest("#fundFromBox") || el;
    var fieldRect = el.getBoundingClientRect();
    var bottom = fieldRect.bottom;
    if (box.id === "fundFromBox") {
      var note = document.getElementById("fundRefundNote");
      var go = document.getElementById("fundExGo");
      var extra = bottom;
      if (note && dlg.contains(note) && note.offsetParent) extra = Math.max(extra, note.getBoundingClientRect().bottom);
      if (go && dlg.contains(go) && go.offsetParent) extra = Math.max(extra, go.getBoundingClientRect().bottom);
      var frameNow = scroller.getBoundingClientRect();
      var room = frameNow.bottom - 14 - (frameNow.top + 8);
      if (extra - fieldRect.top <= room) bottom = extra;
    }
    var frame = scroller.getBoundingClientRect();
    var visibleBottom = frame.bottom - 14;
    if (bottom > visibleBottom) scroller.scrollTop += bottom - visibleBottom + 8;
    else if (fieldRect.bottom < frame.top + 8) scroller.scrollTop -= frame.top + 8 - fieldRect.bottom;
  }
  function arm(el) {
    if (!mob() || !field(el) || !el.closest || !el.closest("dialog")) return;
    dragging = false;
    userMoved = false;
    openedAt = Date.now();
    clearTimeout(pendTimer);
    applyGap(guessGap());
    reveal(el);
  }
  function finishGeom() {
    pendTimer = 0;
    if (dragging || userMoved || !dlgField()) return;
    var real = pend;
    if (real < 80) return;
    knownGap = real;
    try { sessionStorage.setItem("totum.kb", String(real)); } catch (e) {}
    var want = Math.round(window.innerHeight - real);
    var cur = parseFloat(document.documentElement.style.getPropertyValue("--vv-h")) || 0;
    if (Math.abs(cur - want) <= 48) return;
    applyGap(real);
    reveal(document.activeElement);
  }
  function onGeom() {
    var real = liveGap();
    if (real > 80) {
      pend = real;
      clearTimeout(pendTimer);
      pendTimer = setTimeout(finishGeom, 90);
      return;
    }
    // Пока клавиатура выезжает, промежуточные нули не разжимают шторку и не двигают скролл.
    if (dlgField() && Date.now() - openedAt < 900) return;
    if (!dlgField()) {
      clearTimeout(pendTimer);
      applyGap(0);
    }
  }
  document.addEventListener("touchstart", function (e) {
    var el = e.target.closest && e.target.closest("input, textarea");
    if (el && field(el) && el.closest("dialog")) {
      dragging = false;
      userMoved = false;
      if (document.activeElement !== el) {
        try { el.focus({ preventScroll: true }); } catch (err) {}
      }
      return;
    }
    if (e.target.closest && e.target.closest(".dlg-body")) {
      dragging = true;
      userMoved = true;
      clearTimeout(pendTimer);
    }
  }, true);
  document.addEventListener("touchend", function () { dragging = false; }, true);
  document.addEventListener("touchcancel", function () { dragging = false; }, true);
  document.addEventListener("touchmove", function (e) {
    if (!dlgField()) return;
    var el = e.target.closest && e.target.closest("input, textarea");
    if (el && field(el)) return;
    if (e.target.closest && e.target.closest(".dlg-body, dialog")) {
      dragging = true;
      userMoved = true;
      clearTimeout(pendTimer);
    }
  }, { capture: true, passive: true });
  document.addEventListener("focusin", function (e) { arm(e.target); });
  document.addEventListener("focusout", function () {
    setTimeout(function () {
      if (dlgField()) return;
      clearTimeout(pendTimer);
      dragging = false;
      userMoved = false;
      openedAt = 0;
      applyGap(0);
    }, 80);
  });
  document.addEventListener("close", function (e) {
    if (!e.target || e.target.tagName !== "DIALOG") return;
    clearTimeout(pendTimer);
    dragging = false;
    userMoved = false;
    openedAt = 0;
    applyGap(0);
  }, true);
  if (vv) vv.addEventListener("resize", onGeom);
  window.addEventListener("resize", onGeom);
  var tg = window.Telegram && window.Telegram.WebApp;
  if (tg && tg.onEvent) {
    try { tg.onEvent("viewportChanged", onGeom); } catch (e) {}
  }
})();
