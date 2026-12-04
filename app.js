/* دفتر مصروفاتي — المصروفات على جهاز المستخدم فقط (localStorage). مفيش سيرفر خاص بالتطبيق. التعرّف على الصوت بيتم بخدمة الموبايل (جوجل/أبل). */
(function () {
  "use strict";
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const PUB = { kty: "EC", crv: "P-256", x: "lCfUPsYLsSNaW4aJqcUZzVZzy-W2EoYOmOJ55_qO5kY", y: "zgCWwhb2wMcniYDPstK8P4ZKAsMMeejOicHKCoUjhuE" };
  const K = "daftar.v1";
  const LK = "daftar.lic"; // بيانات الترخيص منفصلة عن المصروفات: مش بتتمسح مع «مسح البيانات» ومش بتترجع من النسخة الاحتياطية
  const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  const ICONS = Object.fromEntries(Parser.CATS.map(c => [c.name, c.icon]));
  const ar = n => Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 });
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = n => String(n).padStart(2, "0");
  const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const today = () => iso(new Date());
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  /* الآيفون: الأيقونة على الشاشة الرئيسية ليها تخزين منفصل عن سفاري (بيانات ورقم جهاز واشتراك مختلفين) */
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const STANDALONE = navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
  const IOS_BROWSER = IOS && !STANDALONE;
  const canPaste = !!(navigator.clipboard && navigator.clipboard.readText);

  /* ---------- التخزين ---------- */
  let db;
  function load() {
    try { db = JSON.parse(localStorage.getItem(K)) || null; } catch (e) { db = null; }
    db = Object.assign({ entries: [], startDay: 1, people: ["ليا", "للبيت", "للعيال"], budget: 0, bills: [], pro: null, rules: [], lastBackup: null, trialStart: null }, db || {});
    if (!Array.isArray(db.rules)) db.rules = [];
    db.rules = db.rules.filter(r => r && typeof r.k === "string" && typeof r.c === "string");
    // نسخة ١٫٨: الكلمات اللي الصوت كان بيكتبها غلط (لانش، Lunch…) بقت بتتصحح — نشيل أي تصنيف قديم اتحفظ عليها بالغلط
    if (!(db.rv >= 18)) { const fk = new Set(Parser.FIXKEYS || []); db.rules = db.rules.filter(r => !fk.has(Parser.norm(r.k))); db.rv = 18; }
    loadLic();
    if (Array.isArray(db.usedCodes)) { lic.used = [...new Set(lic.used.concat(db.usedCodes))].slice(-200); }
    if (db.trialStart && db.trialStart < lic.trialStart) lic.trialStart = db.trialStart;
    delete db.usedCodes; delete db.trialStart; saveLic();
  }
  let lic;
  function loadLic() {
    try { lic = JSON.parse(localStorage.getItem(LK)) || {}; } catch (e) { lic = {}; }
    if (!lic.dev) {
      const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", r = new Uint8Array(8);
      crypto.getRandomValues(r); lic.dev = [...r].map(x => A[x % A.length]).join("");
    }
    if (!Array.isArray(lic.used)) lic.used = [];
    if (!lic.trialStart) lic.trialStart = Date.now();
  }
  function saveLic() { try { localStorage.setItem(LK, JSON.stringify(lic)); } catch (e) {} }
  function save() {
    try { localStorage.setItem(K, JSON.stringify(db)); }
    catch (e) { toast("المساحة مش كفاية — اعمل نسخة احتياطية"); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------- الشهر ---------- */
  let cur; // تاريخ بداية الفترة المعروضة
  function periodStart(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number), s = db.startDay;
    const st = d >= s ? new Date(y, m - 1, s) : new Date(y, m - 2, s);
    return iso(st);
  }
  function periodEnd(start) {
    const [y, m, d] = start.split("-").map(Number);
    return iso(new Date(y, m, d - 1));
  }
  function shiftPeriod(start, k) { const [y, m, d] = start.split("-").map(Number); return iso(new Date(y, m - 1 + k, d)); }
  function label(start) {
    const [y, m, d] = start.split("-").map(Number);
    if (d === 1) return MONTHS[m - 1] + " " + ar(y).replace(/٬/g, "");
    const e = periodEnd(start).split("-").map(Number);
    return ar(d) + " " + MONTHS[m - 1] + " – " + ar(e[2]) + " " + MONTHS[e[1] - 1];
  }
  const inPeriod = (e, s) => e.date >= s && e.date <= periodEnd(s);
  const monthEntries = s => db.entries.filter(e => inPeriod(e, s || cur));

  /* ---------- البريميوم ---------- */
  const isPro = () => !!(db.pro && db.pro.ok && (db.pro.exp || 0) > Date.now());
  const proDaysLeft = () => db.pro && db.pro.exp ? Math.ceil((db.pro.exp - Date.now()) / 864e5) : 0;
  const fmtDate = t => { const d = new Date(t); return ar(d.getDate()) + " " + MONTHS[d.getMonth()] + " " + String(d.getFullYear()).replace(/\d/g, x => "٠١٢٣٤٥٦٧٨٩"[x]); };
  const TRIAL_DAYS = 3;
  const trialLeft = () => Math.max(0, Math.ceil((lic.trialStart + TRIAL_DAYS * 864e5 - Date.now()) / 864e5));
  const voiceOK = () => isPro() || trialLeft() > 0;
  const b64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
  const cleanCode = c => (c || "").trim().replace(/^.*#act=/, "").replace(/\s+/g, "");
  async function verify(code) {
    code = cleanCode(code);
    const [p, s] = code.split(".");
    if (!p || !s || !crypto.subtle) return null;
    try {
      const key = await crypto.subtle.importKey("jwk", PUB, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64u(s), new TextEncoder().encode(p));
      if (!ok) return null;
      return JSON.parse(new TextDecoder().decode(b64u(p)));
    } catch (e) { return null; }
  }
  async function activate(code, silent) {
    const info = await verify(code);
    if (!info) { if (!silent) toast("الكود مش صحيح — اتأكد إنك نسخته كامل"); return false; }
    const clean = cleanCode(code), sig = clean.split(".")[1];
    if (info.dev && info.dev !== lic.dev) { if (!silent && !STANDALONE) { showCodeBox(clean); return false; } if (!silent) toast("الكود ده متعمل لموبايل تاني — ابعت رقم جهازك اللي في الإعدادات واطلب كود جديد"); return false; }
    if (lic.used.includes(sig)) { if (!silent) toast("الكود ده اتستخدم قبل كده على الموبايل ده"); return false; }
    const days = Math.min(400, Math.max(1, parseInt(info.d) || 365));
    const [y, m, d] = String(info.i || today()).split("-").map(Number);
    const issued = new Date(y, m - 1, d).getTime();
    if (Date.now() - issued > 30 * 864e5) { if (!silent) toast("الكود ده قديم — اطلب كود جديد"); return false; }
    const base = Math.max(db.pro && db.pro.exp ? db.pro.exp : 0, Date.now());
    db.pro = { ok: true, n: info.n || "", at: today(), exp: base + days * 864e5, code: clean };
    lic.used.push(sig); lic.used = lic.used.slice(-200); saveLic();
    save(); render(); toast("اتفعّلت النسخة الكاملة لحد " + fmtDate(db.pro.exp) + " 🎉");
    return true;
  }
  /* التأكد إن النسخة الكاملة المتخزنة جاية من كود حقيقي متوقّع، مش متعدّلة بإيد */
  async function checkPro() {
    if (!db.pro) return;
    let ok = false;
    try {
      const info = db.pro.code ? await verify(db.pro.code) : null;
      if (info && (!info.dev || info.dev === lic.dev)) {
        const [y, m, d] = String(info.i || "").split("-").map(Number);
        const days = Math.min(400, Math.max(1, parseInt(info.d) || 365));
        const maxExp = new Date(y, m - 1, d).getTime() + (30 + days + 400) * 864e5;
        ok = !!y && (db.pro.exp || 0) <= maxExp;
      }
    } catch (e) { ok = false; }
    if (!ok) { db.pro = null; save(); render(); }
  }
  /* الكود وصل لمتصفح غير اللي فيه التطبيق (مثلًا سفاري بدل الأيقونة): نعرضه للنسخ بدل رسالة خطأ */
  function showCodeBox(code) {
    const b = $("#codeBox"); if (!b) return;
    $("#codeBoxTxt").value = code; b.hidden = false;
    go("set"); b.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function needPro() { if (isPro()) return false; toast("دي ميزة في النسخة الكاملة 🔒"); go("set"); $("#proBox").scrollIntoView({ behavior: "smooth" }); return true; }

  /* ---------- واجهة ---------- */
  let tt;
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 2600); }
  function go(v) {
    $$(".view").forEach(x => x.classList.toggle("on", x.id === "v-" + v));
    $$(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
    window.scrollTo(0, 0); render();
  }
  $$(".tabs button").forEach(b => b.onclick = () => go(b.dataset.v));
  $("#mPrev").onclick = () => { cur = shiftPeriod(cur, -1); render(); };
  $("#mNext").onclick = () => { cur = shiftPeriod(cur, 1); render(); };

  function itemHTML(e) {
    const ic = e.type === "in" ? "💰" : (ICONS[e.cat] || "🧾");
    return `<li class="it" data-id="${esc(e.id)}"><span class="ic">${ic}</span><span class="d"><b>${esc(e.desc)}</b><small>${esc(e.cat)}${e.who ? " · " + esc(e.who) : ""}</small></span><span class="a ${e.type}">${e.type === "in" ? "+" : ""}${ar(e.amount)}</span></li>`;
  }
  function fillWho(sel, val) {
    sel.innerHTML = `<option value="">لمين؟</option>` + db.people.map(p => `<option ${p === val ? "selected" : ""}>${esc(p)}</option>`).join("");
  }
  function catOptions(type, val) {
    const list = type === "in" ? Parser.INC_CATS : Parser.CATS.map(c => c.name).concat("متنوع");
    return list.map(c => `<option ${c === val ? "selected" : ""}>${esc(c)}</option>`).join("");
  }

  function render() {
    document.body.classList.toggle("pro", isPro());
    $("#proBadge").hidden = !isPro();
    $("#mLabel").textContent = label(cur);
    const es = monthEntries();
    const tin = es.filter(e => e.type === "in").reduce((a, e) => a + e.amount, 0);
    const tout = es.filter(e => e.type === "out").reduce((a, e) => a + e.amount, 0);
    $("#sIn").textContent = ar(tin); $("#sOut").textContent = ar(tout); $("#sLeft").textContent = ar(tin - tout);
    // الميزانية
    const bb = $("#budgetBar");
    if (isPro() && db.budget > 0) {
      bb.hidden = false; const pct = Math.min(100, tout / db.budget * 100);
      $("#budgetFill").style.width = pct + "%";
      $("#budgetFill").style.background = pct >= 100 ? "var(--out)" : pct >= 80 ? "var(--warn)" : "var(--accent)";
      $("#budgetTxt").textContent = `صرفت ${ar(Math.round(pct))}٪ من ميزانية ${ar(db.budget)}` + (pct >= 80 && pct < 100 ? " — قربت تخلّصها" : pct >= 100 ? " — عديت الميزانية" : "");
    } else bb.hidden = true;
    fillWho($("#who"), $("#who").value);
    const th = $("#trialHint");
    if (th) { th.hidden = isPro(); th.textContent = trialLeft() > 0 ? `🎤 التسجيل بالصوت مجاني لمدة ${ar(trialLeft())} ${trialLeft() === 1 ? "يوم" : "أيام"} كمان — وبعدها في النسخة الكاملة` : "🔒 التسجيل بالصوت في النسخة الكاملة — الكتابة مجانية دايمًا"; }
    // الفواتير الجاية
    const bl = $("#bills"); bl.innerHTML = "";
    if (isPro()) {
      const d = new Date().getDate(), last = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
      db.bills.forEach(b => {
        const bd = Math.min(b.day, last); let diff = bd - d; if (diff < 0) diff += last;
        if (diff <= 3) bl.insertAdjacentHTML("beforeend", `<div class="bill"><span>⏰ ${esc(b.name)} — ${diff === 0 ? "النهارده" : "بعد " + ar(diff) + " يوم"}</span><b>${ar(b.amount)}</b></div>`);
      });
    }
    // آخر الحاجات
    const rec = [...db.entries].sort((a, b) => b.ts - a.ts).slice(0, 8);
    $("#recent").innerHTML = rec.length ? rec.map(itemHTML).join("") : `<li class="empty">لسه مفيش حاجة. دوس 🎤 وقول مثلًا «دفعت ٥٠ مواصلات».</li>`;
    if ($("#v-log").classList.contains("on")) renderLog();
    if ($("#v-rep").classList.contains("on")) renderRep();
    if ($("#v-set").classList.contains("on")) renderSet();
  }

  function renderLog() {
    const q = Parser.norm($("#search").value);
    let es = monthEntries().filter(e => !q || Parser.norm(e.desc + " " + e.cat + " " + (e.who || "")).includes(q));
    es.sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
    const by = {}; es.forEach(e => (by[e.date] = by[e.date] || []).push(e));
    $("#log").innerHTML = Object.keys(by).map(d => {
      const out = by[d].filter(e => e.type === "out").reduce((a, e) => a + e.amount, 0);
      const [y, m, dd] = d.split("-").map(Number);
      const wd = new Date(y, m - 1, dd).toLocaleDateString("ar-EG", { weekday: "long" });
      return `<div class="day"><span>${wd} ${ar(dd)} ${MONTHS[m - 1]}</span><span>مصروف: ${ar(out)}</span></div><ul class="list">${by[d].map(itemHTML).join("")}</ul>`;
    }).join("") || `<p class="empty">مفيش حاجة في الفترة دي.</p>`;
  }

  function bars(map, total) {
    const arr = Object.entries(map).sort((a, b) => b[1] - a[1]);
    if (!arr.length) return `<p class="empty">مفيش مصروفات.</p>`;
    return arr.map(([k, v]) => `<div class="rbar"><div class="t"><span>${ICONS[k] || ""} ${esc(k)}</span><b>${ar(v)} <small>(${ar(Math.round(v / total * 100))}٪)</small></b></div><div class="bar"><i style="width:${v / total * 100}%"></i></div></div>`).join("");
  }
  function renderRep() {
    const out = monthEntries().filter(e => e.type === "out"), total = out.reduce((a, e) => a + e.amount, 0) || 1;
    const byCat = {}, byWho = {};
    out.forEach(e => { byCat[e.cat] = (byCat[e.cat] || 0) + e.amount; const w = e.who || "مش محدد"; byWho[w] = (byWho[w] || 0) + e.amount; });
    $("#repCat").innerHTML = bars(byCat, total);
    $("#repWho").innerHTML = isPro() ? bars(byWho, total) : `<p class="hint">اعرف كل مليم راح فين: ليك ولا للبيت ولا للعيال — في النسخة الكاملة.</p>`;
    let s = shiftPeriod(cur, -5), rows = [], mx = 1;
    for (let i = 0; i < 6; i++) {
      const es = monthEntries(s);
      const o = es.filter(e => e.type === "out").reduce((a, e) => a + e.amount, 0), n = es.filter(e => e.type === "in").reduce((a, e) => a + e.amount, 0);
      rows.push([label(s), n, o]); mx = Math.max(mx, o, n); s = shiftPeriod(s, 1);
    }
    $("#repMonths").innerHTML = rows.map(([l, n, o]) => `<div class="rbar"><div class="t"><span>${l}</span><small><span style="color:var(--in)">دخل ${ar(n)}</span> · <span style="color:var(--out)">صرف ${ar(o)}</span></small></div><div class="bar"><i style="width:${o / mx * 100}%;background:var(--out)"></i></div></div>`).join("");
  }

  function renderSet() {
    $("#startDay").value = db.startDay; $("#people").value = db.people.join("، "); $("#budget").value = db.budget || "";
    $("#billList").innerHTML = db.bills.map((b, i) => `<div class="it"><span class="d"><b>${esc(b.name)}</b><small>يوم ${ar(b.day)} من كل شهر</small></span><span class="a">${ar(b.amount)}</span><button data-del="${i}" aria-label="امسح">✕</button></div>`).join("");
    $$("#billList [data-del]").forEach(x => x.onclick = () => { db.bills.splice(+x.dataset.del, 1); save(); renderSet(); });
    const renew = isPro() && proDaysLeft() <= 7;
    ["#actCode", "#actBtn", "#actPaste", "label[for=actCode]", "#proBox .feat + .hint"].forEach(s => { const el = $(s); if (el && !(s === "#actPaste" && !canPaste)) el.hidden = isPro() && !renew; });
    $("#devId").textContent = IOS_BROWSER ? "—" : lic.dev;
    $("#devRow").hidden = IOS_BROWSER; $("#devIos").hidden = !IOS_BROWSER;
    $("#proState").innerHTML = isPro()
      ? `<p class="hint">✅ النسخة الكاملة مفعّلة${db.pro.n ? " باسم " + esc(db.pro.n) : ""} لحد <b>${fmtDate(db.pro.exp)}</b>.${renew ? " فاضل " + ar(proDaysLeft()) + " يوم — جدّد عشان متقفش المميزات." : ""}</p>`
      : (db.pro && db.pro.exp ? `<p class="hint">⏰ اشتراكك خلص يوم ${fmtDate(db.pro.exp)}. بياناتك كلها موجودة — جدّد عشان ترجع المميزات.</p>` : `<p class="hint">إنت دلوقتي على النسخة المجانية — التسجيل بالكتابة والتقارير الأساسية مجانًا وبدون حد.</p>`);
  }

  /* ---------- الإدخال ---------- */
  $("#date").value = today();
  let pending = [];
  function showPreview() {
    const pv = $("#preview");
    if (!pending.length) { pv.innerHTML = ""; return; }
    pv.innerHTML = `<div class="pv">${pending.map((p, i) => `<div class="p${p.unsure ? " unsure" : ""}${p.noAmount ? " noamt" : ""}" data-i="${i}">
      <input data-f="desc" value="${esc(p.desc)}" aria-label="البند">
      <input data-f="amount" type="number" inputmode="decimal" value="${p.amount}" aria-label="المبلغ">
      <select data-f="cat">${catOptions(p.type, p.cat)}</select>
      <select data-f="type"><option value="out" ${p.type === "out" ? "selected" : ""}>مصروف</option><option value="in" ${p.type === "in" ? "selected" : ""}>دخل</option></select>${p.noAmount ? `<small class="ask">💬 قلت «${esc(p.desc)}» من غير مبلغ — اكتب المبلغ، أو سيبه فاضي ومش هيتسجّل</small>` : p.unsure ? `<small class="ask">❓ مش متأكد ده يتصنف إيه — اختار من القايمة وهفتكرها المرة الجاية</small>` : ""}</div>`).join("")}
      <div class="acts"><button id="pvSave" class="primary" type="button">احفظ ${pending.length > 1 ? "(" + ar(pending.length) + ")" : ""}</button><button id="pvCancel" type="button">إلغاء</button></div></div>`;
    $$("#preview .p").forEach(row => row.querySelectorAll("[data-f]").forEach(inp => inp.onchange = () => {
      const p = pending[+row.dataset.i], f = inp.dataset.f;
      p[f] = f === "amount" ? parseFloat(inp.value) || 0 : inp.value;
      if (f === "type") { p.cat = Parser.guessCat(p.desc, p.type === "in"); showPreview(); }
      if (f === "cat") { learn(p.desc, p.cat); if (p.unsure) { p.unsure = false; showPreview(); } }
    }));
    $("#pvSave").onclick = commit;
    $("#pvCancel").onclick = () => { pending = []; showPreview(); };
  }
  function learn(desc, cat) {
    const k = Parser.norm(desc).split(" ").filter(w => w.length > 2).pop();
    if (!k) return;
    db.rules = db.rules.filter(r => r.k !== k); db.rules.unshift({ k, c: cat }); db.rules = db.rules.slice(0, 300); save();
  }
  function doParse() {
    const t = $("#txt").value.trim(); if (!t) { toast("قول أو اكتب المصروف الأول"); return; }
    pending = Parser.parse(t, { rules: db.rules });
    if (!pending.length) { toast("مش لاقي مبلغ في الكلام — قول الرقم كمان"); return; }
    showPreview();
  }
  function commit() {
    const date = $("#date").value || today(), who = $("#who").value;
    const ok = pending.filter(p => p.amount > 0);
    if (!ok.length) { toast("مفيش مبلغ يتسجّل — اكتب المبلغ"); return; }
    ok.forEach(p => db.entries.push({ id: uid(), ts: Date.now(), date, amount: p.amount, desc: p.desc, cat: p.cat, type: p.type, who }));
    save(); toast("اتسجّل ✔"); pending = []; $("#txt").value = ""; showPreview();
    cur = periodStart(date); render(); backupNudge();
  }
  $("#parseBtn").onclick = doParse;
  $("#txt").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doParse(); } });

  /* ---------- الصوت (من المتصفح نفسه — ببلاش) ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  // جلسة استماع واحدة بتفضل شغالة لحد ما المستخدم يدوس 🎤 تاني (أو «خلصت ✔»)
  // بنستخدم جلسات قصيرة (continuous=false) ونعيد تشغيلها لوحدنا عشان نتفادى تكرار الكلام في كروم أندرويد
  let rec = null, listening = false, wantStop = false, finalTxt = "", base = "", capT = null, restarts = 0, lastSess = "", waitT = null;
  const MAX_MS = 3 * 60 * 1000, FINAL_WAIT_MS = 1200;
  const micUI = on => {
    $("#mic").classList.toggle("rec", on);
    $("#micBar").hidden = !on;
    $("#parseBtn").hidden = on;
  };
  const joinTxt = (...p) => p.map(x => (x || "").trim()).filter(Boolean).join(" ");
  // نضيف كلام الجلسة للي اتقال قبل كده من غير تكرار (لو الموبايل رجّع نفس الكلام تاني)
  function addSess(t) {
    t = (t || "").trim(); if (!t) return;
    if (lastSess && t === lastSess) return;
    if (lastSess && t.startsWith(lastSess + " ")) t = t.slice(lastSess.length).trim();
    finalTxt = joinTxt(finalTxt, t); lastSess = (t === "" ? lastSess : t);
  }
  function finishVoice() {
    if (!listening) return;
    listening = false; wantStop = true; clearTimeout(capT); capT = null; clearTimeout(waitT); waitT = null; rec = null; micUI(false);
    if ($("#txt").value.trim()) doParse();
  }
  function startSession() {
    const r = new SR(); rec = r;
    r.lang = "ar-EG"; r.interimResults = true; r.continuous = false;
    // كل مقطع: أحسن تخمين اتعرض له. النهائي دايمًا بيكسب، والمؤقت مبيتبدلش بتخمين أقصر
    const segs = []; let closed = false;
    // لو مقطع بيكرر اللي قبله كله (بيحصل في الآيفون) ناخد الأطول بس
    const sessText = () => { const ts = segs.map(x => x && x.t).filter(Boolean); return ts.filter((t, i) => !(t.length >= 2 && ts[i + 1] && ts[i + 1].startsWith(t))).join(" "); };
    const close = () => {
      if (closed) return; closed = true;
      addSess(sessText());
      $("#txt").value = joinTxt(base, finalTxt);
    };
    r._close = close;
    r.onresult = ev => {
      for (let i = 0; i < ev.results.length; i++) {
        const t = (ev.results[i][0].transcript || "").trim(), fin = !!ev.results[i].isFinal, prev = segs[i];
        if (fin) { if (t || !prev) segs[i] = { t, fin: true }; }
        else if (!prev || (!prev.fin && t.length >= prev.t.length)) segs[i] = { t, fin: false };
      }
      $("#txt").value = joinTxt(base, finalTxt, sessText());
    };
    r.onerror = ev => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { wantStop = true; toast("لازم تسمح للمايك من إعدادات المتصفح"); }
      else if (ev.error === "no-speech" || ev.error === "aborted") { /* سكتة عادية — هنكمّل */ }
      else if (ev.error === "network") { restarts++; if (restarts > 3) { wantStop = true; toast("الصوت محتاج نت — جرّب تاني أو اكتب"); } }
      else { wantStop = true; toast("حصلت مشكلة في الصوت، جرّب تاني"); }
    };
    r.onend = () => {
      r._ended = true;
      if (rec !== r) return;
      // الجلسة خلصت: ناخد أحسن كلام وصلنا (نهائي، وإلا أطول تخمين) — آيفون أحيانًا بيقفل من غير نتيجة نهائية
      close();
      if (wantStop || !listening) { finishVoice(); return; }
      setTimeout(() => {
        if (!listening || wantStop) { finishVoice(); return; }
        try { startSession(); } catch (e) { finishVoice(); }
      }, 150);
    };
    r.start();
  }
  function stopVoice() {
    if (wantStop && waitT) return;
    wantStop = true;
    const r = rec;
    if (!r || r._ended) { finishVoice(); return; }
    // نستنى النتيجة النهائية لحد ١٫٢ ثانية قبل ما نحلل الكلام
    $("#micBar span").textContent = "⏳ لحظة… بكمّل آخر كلمة";
    waitT = setTimeout(() => { if (rec === r) { r._close && r._close(); rec = null; try { r.abort(); } catch (e) {} finishVoice(); } }, FINAL_WAIT_MS);
    try { r.stop(); } catch (e) { r._close && r._close(); finishVoice(); }
  }
  $("#mic").onclick = () => {
    if (listening) { stopVoice(); return; }
    if (!voiceOK()) { toast("خلصت تجربة الصوت المجانية — اشترك عشان تكمّل بالصوت 🎤"); go("set"); $("#proBox").scrollIntoView({ behavior: "smooth" }); return; }
    if (!SR) { toast("المتصفح ده مش بيدعم الصوت — استخدم مايك الكيبورد 🎤"); $("#txt").focus(); return; }
    base = $("#txt").value.trim(); finalTxt = ""; lastSess = ""; clearTimeout(waitT); waitT = null;
    $("#micBar span").textContent = "🎙️ اتكلم براحتك… ولما تخلص دوس 🎤 تاني أو «خلصت»"; wantStop = false; restarts = 0;
    try { startSession(); listening = true; micUI(true); }
    catch (e) { toast("جرّب تاني"); return; }
    capT = setTimeout(() => { if (listening) { toast("وقفت التسجيل بعد ٣ دقايق — راجع البنود"); stopVoice(); } }, MAX_MS);
  };
  $("#micDone").onclick = () => { if (listening) stopVoice(); };

  /* ---------- تعديل/مسح بند ---------- */
  document.addEventListener("click", ev => {
    const li = ev.target.closest(".it[data-id]"); if (!li) return;
    const e = db.entries.find(x => x.id === li.dataset.id); if (!e) return;
    const f = $("#dlgForm");
    f.innerHTML = `<h3>تعديل</h3><input name="desc" value="${esc(e.desc)}"><input name="amount" type="number" inputmode="decimal" value="${e.amount}">
      <select name="type"><option value="out" ${e.type === "out" ? "selected" : ""}>مصروف</option><option value="in" ${e.type === "in" ? "selected" : ""}>دخل</option></select>
      <select name="cat">${catOptions(e.type, e.cat)}</select><select name="who"></select><input name="date" type="date" value="${e.date}">
      <div class="row"><button value="save" class="primary">احفظ</button><button value="del" class="danger">امسح</button><button value="x">إلغاء</button></div>`;
    fillWho(f.who, e.who);
    f.type.onchange = () => { f.cat.innerHTML = catOptions(f.type.value, ""); f.cat.value = Parser.guessCat(f.desc.value, f.type.value === "in"); };
    const dlg = $("#dlg");
    dlg.onclose = () => {
      if (dlg.returnValue === "save") {
        Object.assign(e, { desc: f.desc.value, amount: parseFloat(f.amount.value) || 0, type: f.type.value, cat: f.cat.value, who: f.who.value, date: f.date.value || e.date });
        learn(e.desc, e.cat);
      } else if (dlg.returnValue === "del") { if (!confirm("تمسح البند ده؟")) return; db.entries = db.entries.filter(x => x !== e); }
      else return;
      save(); render();
    };
    dlg.showModal();
  });

  /* ---------- الإعدادات ---------- */
  $("#startDay").onchange = () => { db.startDay = Math.min(28, Math.max(1, parseInt($("#startDay").value) || 1)); save(); cur = periodStart(today()); render(); };
  $("#people").onchange = () => { db.people = $("#people").value.split(/[،,]/).map(s => s.trim()).filter(Boolean); save(); render(); };
  $("#budget").onchange = () => { if (needPro()) { $("#budget").value = ""; return; } db.budget = parseFloat($("#budget").value) || 0; save(); render(); };
  $("#bAdd").onclick = () => {
    if (needPro()) return;
    const n = $("#bName").value.trim(), a = parseFloat($("#bAmt").value), d = parseInt($("#bDay").value);
    if (!n || !(d >= 1 && d <= 31)) { toast("اكتب الاسم واليوم"); return; }
    db.bills.push({ name: n, amount: a || 0, day: d }); save(); $("#bName").value = $("#bAmt").value = $("#bDay").value = ""; renderSet();
  };
  function download(name, text, type) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  $("#backup").onclick = () => {
    const out = Object.assign({}, db); delete out.pro;
    download("daftar-backup-" + today() + ".json", JSON.stringify(out), "application/json");
    db.lastBackup = today(); save(); toast("اتحفظت النسخة — خليها في مكان أمان (درايف مثلًا)");
  };
  $("#restore").onchange = ev => {
    const file = ev.target.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result); if (!Array.isArray(d.entries)) throw 0;
        if (!confirm("هيتم استبدال البيانات الحالية بالنسخة دي. موافق؟")) return;
        const pro = db.pro;
        ["pro", "usedCodes", "trialStart", "dev", "used"].forEach(k => delete d[k]);
        d.entries = d.entries.filter(e => e && typeof e === "object").map(e => ({
          id: String(e.id || "").replace(/[^\w-]/g, "") || uid(), ts: Number(e.ts) || Date.now(),
          date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : today(), amount: Math.abs(Number(e.amount)) || 0,
          desc: String(e.desc ?? ""), cat: String(e.cat ?? "متنوع"), type: e.type === "in" ? "in" : "out", who: String(e.who ?? "")
        }));
        if (d.people && !Array.isArray(d.people)) delete d.people;
        if (d.rules && !Array.isArray(d.rules)) delete d.rules;
        if (Array.isArray(d.rules)) d.rules = d.rules.filter(r => r && typeof r.k === "string" && typeof r.c === "string").slice(0, 300);
        if (d.bills && !Array.isArray(d.bills)) delete d.bills;
        if (Array.isArray(d.bills)) d.bills = d.bills.map(b => ({ name: String(b.name ?? ""), day: Math.min(31, Math.max(1, parseInt(b.day) || 1)), amount: Number(b.amount) || 0 }));
        if (Array.isArray(d.people)) d.people = d.people.map(String);
        d.startDay = Math.min(28, Math.max(1, parseInt(d.startDay) || 1)); d.budget = Number(d.budget) || 0;
        db = Object.assign(db, d); db.pro = pro;
        save(); cur = periodStart(today()); render(); toast("اترجعت البيانات ✔");
      } catch (e) { toast("الملف ده مش نسخة احتياطية صحيحة"); }
    };
    r.readAsText(file); ev.target.value = "";
  };
  $("#csv").onclick = () => {
    if (needPro()) return;
    const rows = [["التاريخ", "البند", "التصنيف", "لمين", "دخل", "مصروف"]];
    monthEntries().sort((a, b) => a.date.localeCompare(b.date)).forEach(e => rows.push([e.date, e.desc, e.cat, e.who || "", e.type === "in" ? e.amount : "", e.type === "out" ? e.amount : ""]));
    const csv = "﻿" + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    download("masrofaty-" + cur + ".csv", csv, "text/csv;charset=utf-8");
  };
  $("#wipe").onclick = () => { if (confirm("هتمسح كل المصروفات والإعدادات من الجهاز ده. متأكد؟") && confirm("آخر تأكيد — مفيش رجوع.")) { const pro = db.pro; localStorage.removeItem(K); load(); db.pro = pro; save(); cur = periodStart(today()); render(); } };
  $("#actBtn").onclick = () => { if (!$("#actCode").value.trim()) { toast("الصق كود التفعيل الأول"); return; } activate($("#actCode").value).then(ok => { if (ok) $("#actCode").value = ""; }); };
  function copyTxt(t, msg) {
    const done = () => toast(msg);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => fallback());
    else fallback();
    function fallback() { const x = document.createElement("textarea"); x.value = t; document.body.appendChild(x); x.select(); try { document.execCommand("copy"); done(); } catch (e) { toast("علّم على الرقم وانسخه بإيدك"); } x.remove(); }
  }
  $("#devCopy").onclick = () => copyTxt(lic.dev, "اتنسخ رقم جهازك ✔ ابعته في رسالة الاشتراك");
  const pb = $("#actPaste");
  if (canPaste) pb.onclick = () => navigator.clipboard.readText().then(t => { $("#actCode").value = (t || "").trim(); if ($("#actCode").value) activate($("#actCode").value).then(ok => { if (ok) $("#actCode").value = ""; }); else toast("مفيش حاجة منسوخة"); }, () => { toast("الصق الكود في الخانة بإيدك (دوسة طويلة ← لصق)"); $("#actCode").focus(); });
  else pb.hidden = true;
  $("#codeCopy").onclick = () => copyTxt($("#codeBoxTxt").value, "اتنسخ الكود ✔ افتح التطبيق من الأيقونة ← الإعدادات ← الصقه ← فعّل");
  if (IOS_BROWSER && !sessionStorage.getItem("iosBarX")) $("#iosBar").hidden = false;
  $("#iosBarX").onclick = () => { $("#iosBar").hidden = true; sessionStorage.setItem("iosBarX", 1); };
  $("#search").oninput = renderLog;

  function backupNudge() {
    const n = db.entries.length;
    if (n >= 30 && (!db.lastBackup || (Date.now() - new Date(db.lastBackup)) > 30 * 864e5) && !sessionStorage.getItem("nudged")) {
      sessionStorage.setItem("nudged", 1); setTimeout(() => toast("💾 فكّرك تعمل نسخة احتياطية من الإعدادات"), 2800);
    }
  }

  /* ---------- بداية ---------- */
  load(); cur = periodStart(today()); render(); checkPro();
  function checkHash() {
    const m = location.hash.match(/act=([^&]+)/);
    if (m) { activate(decodeURIComponent(m[1])); history.replaceState(null, "", location.pathname); }
  }
  checkHash(); window.addEventListener("hashchange", checkHash);
  if (isPro() && proDaysLeft() <= 7) setTimeout(() => toast("⏰ اشتراكك فاضله " + ar(proDaysLeft()) + " يوم — جدّد من الإعدادات"), 1500);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
