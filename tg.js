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
  function inset() {
    if (!vv) return 0;
    return Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
  }
  function paint() {
    var el = document.activeElement;
    var on = field(el) && !el.readOnly;
    var gap = inset();
    var keyboard = gap > 80;
    var show = mob() && (on || keyboard);
    document.body.classList.toggle("kb", show);
    document.documentElement.style.setProperty("--kb", show && keyboard ? gap + "px" : "0px");
  }
  function zeroWin() {
    if (window.scrollY) window.scrollTo(0, 0);
    var se = document.scrollingElement;
    if (se && se.scrollTop) se.scrollTop = 0;
    if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0;
    if (document.body.scrollTop) document.body.scrollTop = 0;
  }
  var touching = false;
  var userMoved = false;
  var holdTimer = 0;
  function place(el) {
    if (!mob() || touching || userMoved || !field(el)) return;
    var scroller = el.closest(".dlg-body");
    if (!scroller || !el.closest("dialog")) return;
    var rect = el.getBoundingClientRect();
    var box = scroller.getBoundingClientRect();
    var vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    var limit = Math.min(box.bottom, vvBottom) - 12;
    var topLimit = Math.max(box.top, vv ? vv.offsetTop : 0) + 8;
    var want = rect.bottom + 96;
    if (want > limit) scroller.scrollTop += want - limit;
    else if (rect.top < topLimit) scroller.scrollTop -= topLimit - rect.top;
  }
  function arm(el) {
    if (!mob() || !field(el) || !el.closest || !el.closest("dialog")) return;
    userMoved = false;
    paint();
    var n = 0;
    clearInterval(holdTimer);
    holdTimer = setInterval(function () {
      if (!dlgField()) { clearInterval(holdTimer); return; }
      zeroWin();
      place(document.activeElement);
      if (++n > 24) clearInterval(holdTimer);
    }, 50);
  }
  function release() {
    setTimeout(function () {
      if (dlgField()) return;
      clearInterval(holdTimer);
      userMoved = false;
      paint();
    }, 80);
  }
  document.addEventListener("touchstart", function (e) {
    var el = e.target.closest && e.target.closest("input, textarea");
    if (el && field(el) && el.closest("dialog")) {
      touching = false;
      if (document.activeElement !== el) {
        try { el.focus({ preventScroll: true }); } catch (err) {}
      }
      return;
    }
    if (e.target.closest && e.target.closest(".dlg-body, dialog")) {
      touching = true;
      userMoved = true;
      clearInterval(holdTimer);
    }
  }, true);
  document.addEventListener("touchend", function () { touching = false; if (dlgField()) zeroWin(); }, true);
  document.addEventListener("touchcancel", function () { touching = false; if (dlgField()) zeroWin(); }, true);
  document.addEventListener("focusin", function (e) { arm(e.target); });
  document.addEventListener("focusout", release);
  document.addEventListener("close", function (e) {
    if (!e.target || e.target.tagName !== "DIALOG") return;
    e.target.style.transform = "";
    clearInterval(holdTimer);
    userMoved = false;
    paint();
  }, true);
  if (vv) {
    vv.addEventListener("scroll", function () { if (dlgField() && !touching) zeroWin(); });
    vv.addEventListener("resize", function () {
      paint();
      if (!touching && !userMoved) place(document.activeElement);
    });
  }
  window.addEventListener("scroll", function () { if (dlgField()) zeroWin(); }, { passive: true });
})();
