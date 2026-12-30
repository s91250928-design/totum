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
    var raw = document.documentElement.style.getPropertyValue(name);
    var n = parseFloat(raw);
    return n > 80 ? n : 0;
  }
  // Telegram уменьшает viewport-height, пока клавиатура открыта, и оставляет
  // viewport-stable-height прежним. Вне Telegram обе величины равны — клавиатуры нет.
  function tgVisible() {
    var cur = cssPx("--tg-viewport-height");
    var stable = cssPx("--tg-viewport-stable-height");
    if (!(cur && stable && stable > cur + 80)) {
      var tg = window.Telegram && window.Telegram.WebApp;
      cur = tg ? Number(tg.viewportHeight) || 0 : 0;
      stable = tg ? Number(tg.viewportStableHeight) || 0 : 0;
    }
    if (cur > 80 && stable > cur + 80) return Math.round(cur);
    return 0;
  }
  function metrics() {
    var inner = window.innerHeight;
    var h = vv ? Math.round(vv.height) : inner;
    var top = vv ? Math.round(vv.offsetTop || 0) : 0;
    var tgH = tgVisible();
    if (tgH && tgH + 40 < h) {
      h = tgH;
      top = 0;
    }
    return { h: h, top: top, gap: Math.max(0, Math.round(inner - top - h)) };
  }
  function paint() {
    var m = metrics();
    var el = document.activeElement;
    var on = field(el) && !el.readOnly;
    var keyboard = m.gap > 80;
    var root = document.documentElement;
    root.style.setProperty("--vv-h", m.h + "px");
    root.style.setProperty("--vv-top", m.top + "px");
    root.style.setProperty("--kb", "0px");
    document.body.classList.toggle("kb", mob() && (on || keyboard));
    document.body.classList.toggle("kb-open", mob() && keyboard);
  }
  function zeroWin() {
    if (window.scrollY) window.scrollTo(0, 0);
    var se = document.scrollingElement;
    if (se && se.scrollTop) se.scrollTop = 0;
    if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0;
    if (document.body.scrollTop) document.body.scrollTop = 0;
  }
  var dragging = false;
  var userMoved = false;
  var kicks = [];
  function clearKicks() {
    kicks.forEach(function (t) { clearTimeout(t); });
    kicks = [];
  }
  // Поднимаем только то, что ушло под клавиатуру. Обратно вниз не сбрасываем —
  // из-за этого адрес возврата прыгал и панель переставала листаться.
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
      var mNow = metrics();
      var room = Math.min(frameNow.bottom, mNow.top + mNow.h) - 14 - (frameNow.top + 8);
      if (extra - fieldRect.top <= room) bottom = extra;
    }
    var frame = scroller.getBoundingClientRect();
    var m = metrics();
    var visibleBottom = Math.min(frame.bottom, m.top + m.h) - 14;
    if (bottom > visibleBottom) scroller.scrollTop += bottom - visibleBottom + 8;
    else if (fieldRect.bottom < frame.top + 8) scroller.scrollTop -= frame.top + 8 - fieldRect.bottom;
  }
  function arm(el) {
    if (!mob() || !field(el) || !el.closest || !el.closest("dialog")) return;
    dragging = false;
    userMoved = false;
    paint();
    zeroWin();
    clearKicks();
    [0, 50, 160, 320, 640].forEach(function (ms) {
      kicks.push(setTimeout(function () {
        if (document.activeElement !== el || dragging || userMoved) return;
        zeroWin();
        paint();
        reveal(el);
      }, ms));
    });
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
      clearKicks();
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
      clearKicks();
    }
  }, { capture: true, passive: true });
  document.addEventListener("focusin", function (e) { arm(e.target); });
  document.addEventListener("focusout", function () {
    setTimeout(function () {
      if (dlgField()) return;
      clearKicks();
      dragging = false;
      userMoved = false;
      paint();
    }, 80);
  });
  document.addEventListener("close", function (e) {
    if (!e.target || e.target.tagName !== "DIALOG") return;
    clearKicks();
    dragging = false;
    userMoved = false;
    paint();
  }, true);
  function onGeom() {
    paint();
    if (!dragging && !userMoved) {
      zeroWin();
      reveal(document.activeElement);
    }
  }
  if (vv) {
    vv.addEventListener("resize", onGeom);
    vv.addEventListener("scroll", function () { if (dlgField() && !dragging) zeroWin(); });
  }
  window.addEventListener("resize", onGeom);
  window.addEventListener("scroll", function () { if (dlgField() && !dragging) zeroWin(); }, { passive: true });
  var tg = window.Telegram && window.Telegram.WebApp;
  if (tg && tg.onEvent) {
    try { tg.onEvent("viewportChanged", onGeom); } catch (e) {}
  }
})();
