(function () {
  var openBtn = document.getElementById("setSupport");
  var dlg = document.getElementById("supportDlg");
  var back = document.getElementById("supBack");
  var send = document.getElementById("supSend");
  var text = document.getElementById("supText");
  var contact = document.getElementById("supContact");
  var note = document.getElementById("supNote");
  var hp = document.getElementById("supCompany");
  if (!openBtn || !dlg || !send || !text) return;

  function say(s) {
    if (!note) return;
    note.textContent = window.totumT ? window.totumT(s) : s;
  }
  function tgUser() {
    try {
      var u = window.Telegram && Telegram.WebApp && Telegram.WebApp.initDataUnsafe && Telegram.WebApp.initDataUnsafe.user;
      if (!u) return "";
      return u.username ? "@" + u.username : (u.id ? String(u.id) : "");
    } catch (e) { return ""; }
  }
  function wallet() {
    try {
      var j = JSON.parse(localStorage.getItem("totum.founder") || "null");
      return j && /^0x[0-9a-f]{40}$/i.test(j.u || "") ? j.u : "";
    } catch (e) { return ""; }
  }
  var CHAINS = {
    1: "Ethereum",
    10: "Optimism",
    56: "BNB Chain",
    100: "Gnosis",
    137: "Polygon",
    8453: "Base",
    42161: "Arbitrum",
    43114: "Avalanche",
    534352: "Scroll",
    80094: "Berachain"
  };
  function chainName(id) {
    var n = Number(id);
    if (!n) return "";
    return CHAINS[n] ? CHAINS[n] + " (" + n + ")" : "chain " + n;
  }
  async function chain() {
    try {
      var w = window.totumWallet;
      if (!w || !w.req) return "";
      var id = await w.req("eth_chainId");
      return chainName(id);
    } catch (e) { return ""; }
  }
  function show() {
    say("");
    if (contact && !contact.value) {
      var tg = tgUser();
      if (tg.charAt(0) === "@") contact.value = tg;
    }
    try { dlg.showModal(); } catch (e) { try { dlg.show(); } catch (e2) { dlg.setAttribute("open", ""); } }
  }
  openBtn.addEventListener("click", function (e) {
    e.preventDefault();
    show();
  });
  if (back) back.addEventListener("click", function () {
    try { dlg.close(); } catch (e) { dlg.removeAttribute("open"); }
  });
  var draft = "";
  text.addEventListener("input", function () { draft = text.value || ""; });
  function typed() {
    try { text.blur(); } catch (e) {}
    var a = String(text.value || "");
    var b = String(draft || "");
    return (a.length >= b.length ? a : b).replace(/\u00a0/g, " ").trim();
  }
  send.addEventListener("click", async function () {
    var body = typed();
    if (!body) { say("Напишите, что случилось."); return; }
    send.disabled = true;
    say("");
    try {
      var r = await fetch("/api/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: body,
          contact: contact ? contact.value : "",
          wallet: wallet(),
          chain: await chain(),
          tg: tgUser(),
          company: hp ? hp.value : "",
        }),
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok || !j.ok) { say(j.error || "Пока не получилось доставить письмо на почту."); return; }
      text.value = "";
      draft = "";
      say("Письмо отправлено.");
    } catch (e) {
      say("Пока не получилось доставить письмо на почту.");
    } finally {
      send.disabled = false;
    }
  });
})();
