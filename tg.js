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
  try { sessionStorage.removeItem("totum.kb"); } catch (e) {}
  // Шторка всегда на весь экран. Менять её высоту нельзя: на закрытии клавиатуры
  // под ней на секунды просвечивала вкладка «Активы».
  function gap() {
    var inner = window.innerHeight;
    var vvGap = 0;
    if (vv && vv.height) vvGap = Math.max(0, Math.round(inner - vv.height - (vv.offsetTop || 0)));
    var cur = cssPx("--tg-viewport-height");
    var stable = cssPx("--tg-viewport-stable-height");
    if (!(cur && stable && stable > cur + 80)) {
      var tg = window.Telegram && window.Telegram.WebApp;
      cur = tg ? Number(tg.viewportHeight) || 0 : 0;
      stable = tg ? Number(tg.viewportStableHeight) || 0 : 0;
    }
    var tgGap = cur > 120 && stable > cur + 80 ? Math.round(stable - cur) : 0;
    if (vvGap > 80) return vvGap;
    if (tgGap > 80 && Math.abs((vv && vv.height ? vv.height : inner) - inner) < 30) return tgGap;
    return 0;
  }
  function line() {
    var g = gap();
    var vvGap = vv && vv.height ? Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)) : 0;
    if (g > 80 && vvGap > 80) return Math.round(vv.offsetTop + vv.height) - 16;
    if (g > 80) return window.innerHeight - g - 16;
    return window.innerHeight - 16;
  }
  function paint() {
    var g = gap();
    var open = document.querySelector("dialog[open]");
    var on = !!(open && mob() && g > 80);
    document.documentElement.style.setProperty("--kb", on ? g + "px" : "0px");
    return on ? g : 0;
  }
  var dragging = false;
  var userMoved = false;
  var held = null;
  var settleTimer = 0;
  var raf = 0;
  function glide(scroller, to) {
    if (!scroller) return;
    to = Math.max(0, Math.round(to));
    var from = scroller.scrollTop;
    var dist = to - from;
    cancelAnimationFrame(raf);
    if (Math.abs(dist) < 2) { scroller.scrollTop = to; return; }
    var t0 = performance.now();
    function step(now) {
      if (dragging || userMoved) return;
      var p = Math.min(1, (now - t0) / 240);
      var e = 1 - Math.pow(1 - p, 3);
      scroller.scrollTop = from + dist * e;
      if (p < 1) raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);
  }
  function reveal(el) {
    if (!mob() || dragging || userMoved || !field(el)) return;
    var scroller = el.closest(".dlg-body");
    var dlg = el.closest("dialog");
    if (!scroller || !dlg) return;
    var edge = line();
    var rect = el.getBoundingClientRect();
    var bottom = rect.bottom;
    var boxEl = el.closest("#fundFromBox");
    if (boxEl) {
      var note = document.getElementById("fundRefundNote");
      var go = document.getElementById("fundExGo");
      var extra = bottom;
      if (note && dlg.contains(note) && note.offsetParent) extra = Math.max(extra, note.getBoundingClientRect().bottom);
      if (go && dlg.contains(go) && go.offsetParent) extra = Math.max(extra, go.getBoundingClientRect().bottom);
      var room = edge - (scroller.getBoundingClientRect().top + 8);
      if (extra - rect.top <= room) bottom = extra;
    }
    if (bottom > edge) glide(scroller, scroller.scrollTop + bottom - edge + 12);
    else if (rect.bottom < scroller.getBoundingClientRect().top + 8) glide(scroller, scroller.scrollTop - (scroller.getBoundingClientRect().top + 8 - rect.bottom));
  }
  function settle() {
    settleTimer = 0;
    var g = paint();
    var el = dlgField();
    var scroller = el && el.closest(".dlg-body");
    var clipped = !!(el && el.getBoundingClientRect().bottom > line() + 4);
    if (el && scroller && !dragging && !userMoved && clipped) {
      if (!held) held = { scroll: scroller.scrollTop, inner: window.innerHeight, gap: g };
      requestAnimationFrame(function () { reveal(dlgField()); });
      return;
    }
    if (!held || dragging || userMoved) return;
    var grew = window.innerHeight > held.inner + 80;
    var gapClosed = held.gap > 80 && g < 80;
    if (!grew && !gapClosed) return;
    var back = scroller || document.querySelector("dialog[open] .dlg-body");
    var home = held.scroll;
    held = null;
    glide(back, home);
  }
  function schedule() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 160);
  }
  document.addEventListener("touchstart", function (e) {
    var el = e.target.closest && e.target.closest("input, textarea");
    if (el && field(el) && el.closest("dialog")) {
      dragging = false;
      if (document.activeElement !== el) {
        try { el.focus({ preventScroll: true }); } catch (err) {}
      }
      return;
    }
    if (e.target.closest && e.target.closest(".dlg-body")) {
      dragging = true;
      userMoved = true;
      cancelAnimationFrame(raf);
      clearTimeout(settleTimer);
    }
  }, true);
  document.addEventListener("touchend", function () { dragging = false; }, true);
  document.addEventListener("touchcancel", function () { dragging = false; }, true);
  document.addEventListener("touchmove", function (e) {
    if (!dlgField()) return;
    var el = e.target.closest && e.target.closest("input, textarea");
    if (el && field(el)) return;
    if (e.target.closest && e.target.closest(".dlg-body")) {
      dragging = true;
      userMoved = true;
      cancelAnimationFrame(raf);
      clearTimeout(settleTimer);
    }
  }, { capture: true, passive: true });
  document.addEventListener("focusin", function (e) {
    if (!field(e.target) || !e.target.closest || !e.target.closest("dialog")) return;
    userMoved = false;
    schedule();
  });
  document.addEventListener("focusout", function () {
    setTimeout(function () {
      if (dlgField()) return;
      schedule();
    }, 60);
  });
  document.addEventListener("close", function (e) {
    if (!e.target || e.target.tagName !== "DIALOG") return;
    clearTimeout(settleTimer);
    cancelAnimationFrame(raf);
    dragging = false;
    userMoved = false;
    held = null;
    paint();
  }, true);
  if (vv) vv.addEventListener("resize", schedule);
  window.addEventListener("resize", schedule);
  var tg = window.Telegram && window.Telegram.WebApp;
  if (tg && tg.onEvent) {
    try { tg.onEvent("viewportChanged", schedule); } catch (e) {}
  }
})();
