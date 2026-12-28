// =============================================================
//  محفظتي — منطق التطبيق
// =============================================================
import {
  isConfigured, watchAuth, login, register, resetPassword, logout, arabicAuthError,
  addItem, updateItem, deleteItem, setItem, subscribe,
  depositToGoal, payDebt, deleteTxReversing, restoreTx,
  clearCheque, unclearCheque, deleteChequeDeep, restoreCheque,
  readLegacyDoc, readMeta, writeMeta,
} from "./firebase.js";
import {
  parseAmount, fmtMoneyS, fmtNum, normalizeDigits, todayStr, monthKey, addMonth, monthLabel,
  summaryOf, spentByCategoryOf, recurringDue, recurringUpcoming,
} from "./utils.js";

// ---------- أدوات مساعدة ----------
const $ = (id) => document.getElementById(id);
const LEGACY_KEY = "my-finance-v1";
const THEME_KEY = "mahfazti-theme";
const LOCK_KEY = "mahfazti-lock";
const fmtMoney = (n) => fmtMoneyS(state.currency, n, state.numerals);
const nf = (n) => fmtNum(n, state.numerals);

// بناء عناصر DOM بأمان (نستخدم textContent لمنع XSS)
function el(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") throw new Error("ممنوع استخدام html");
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(n.dataset, v);
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

// (دوال الأرقام والتواريخ والحسابات في js/utils.js)

// ---------- فئات افتراضية ----------
const CATS = {
  income: ["راتب", "عمل حر", "هدية", "استرداد", "أخرى"],
  expense: ["طعام", "مواصلات", "فواتير", "إيجار", "تسوق", "صحة", "تعليم", "ترفيه", "أخرى"],
};
const CUR_LIST = [["₪", "شيكل ₪"], ["JOD", "دينار JOD"], ["$", "دولار $"], ["€", "يورو €"]];

// ---------- أيقونات خطّية (SVG أحادية اللون) ----------
function svgIcon(parts, size = 20) {
  const svg = svgEl("svg", { viewBox: "0 0 24 24", width: size, height: size, fill: "none",
    stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" });
  for (const p of parts) svg.append(typeof p === "string" ? svgEl("path", { d: p }) : svgEl(p.t, p.a));
  return svg;
}
const KIND_ICON = {
  income: { color: "var(--green)", parts: ["M12 4v9", "m8 9 4 4 4-4", "M5 14v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"] },
  expense: { color: "var(--red)", parts: ["M12 13V4", "m8 8 4-4 4 4", "M5 14v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"] },
  saving: { color: "var(--saving)", parts: [{ t: "rect", a: { x: 4, y: 5, width: 16, height: 14, rx: 2 } }, { t: "circle", a: { cx: 12, cy: 12, r: 2.6 } }, "M16.5 12h1.5"] },
  debtpay: { color: "var(--red)", parts: [{ t: "rect", a: { x: 3, y: 6, width: 18, height: 12, rx: 2 } }, "M3 10h18"] },
};
function txIcon(kind) { return svgIcon((KIND_ICON[kind] || KIND_ICON.expense).parts); }
function brandMark(size = 56) {
  return svgIcon([
    "M6 4h11a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H6z",
    "M6 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2",
    "M9 8h7", "M9 12h7",
  ], size);
}
function fingerprintIcon() {
  return svgIcon([
    "M12 4a6 6 0 0 0-6 6v2", "M6 16c0 1.1.2 2.1.6 3",
    "M18 10v3c0 1.9-.4 3.7-1.1 5.3", "M9 10a3 3 0 0 1 6 0v4c0 1.2-.2 2.3-.7 3.3", "M12 11v4",
  ], 24);
}
function backspaceIcon() {
  return svgIcon([
    { t: "path", a: { d: "M20 6H9.6a1 1 0 0 0-.72.3L3.5 11.3a1 1 0 0 0 0 1.4l5.4 5.4a1 1 0 0 0 .72.3H20a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1z" } },
    "m18 9.5-5 5", "m13 9.5 5 5",
  ], 24);
}

// ---------- الحالة ----------
const state = {
  uid: null, user: null, currency: "₪", month: monthKey(),
  tx: [], budgets: [], goals: [], debts: [], recurring: [], cheques: [],
  tab: "home",
  // الإعدادات
  theme: "light", numerals: "en",
  notify: false, notifyBudget: true, notifyBills: true, billsLeadDays: 3,
  // الفلترة والتقارير
  filter: { q: "", type: "all", allMonths: false },
  reportYear: new Date().getFullYear(),
  sync: { tx: {}, budgets: {}, goals: {}, debts: {}, recurring: {}, cheques: {}, meta: {} },
  chequeFilter: "all",
  unsub: [],
  _postedRecurring: false,
  _notifiedBudget: new Set(),
  _notifiedBills: new Set(),
  _notifiedCheques: new Set(),
  unlocked: false,
  _lockHiddenAt: null,
};

// =============================================================
//  التنبيهات والنوافذ
// =============================================================
function toast(msg, kind = "") {
  const t = el("div", { class: `toast ${kind}`, text: msg });
  $("toastRoot").append(t);
  setTimeout(() => t.remove(), kind === "err" ? 5000 : 2800);
}
// توست مع زر «تراجع»
function toastUndo(msg, undoFn, ms = 6000) {
  let done = false;
  const btn = el("button", { class: "btn sm sec", style: "margin-inline-start:12px;padding:5px 12px", text: "تراجع",
    onclick: async () => { if (done) return; done = true; t.remove(); try { await undoFn(); toast("تم التراجع ✓", "ok"); } catch (e) { showSaveError(e); } } });
  const t = el("div", { class: "toast ok" }, [el("span", { text: msg }), btn]);
  $("toastRoot").append(t);
  setTimeout(() => { if (!done) t.remove(); }, ms);
}
function closeModal() { $("modalRoot").innerHTML = ""; }
function openSheet(title, bodyNodes, { modal = false } = {}) {
  closeModal();
  const sheet = el("div", { class: "sheet" }, [
    modal ? null : el("div", { class: "grab" }),
    el("h3", { text: title }),
    ...[].concat(bodyNodes),
  ]);
  const bg = el("div", { class: modal ? "sheet-bg modal" : "sheet-bg" }, [sheet]);
  bg.addEventListener("click", (e) => { if (e.target === bg) closeModal(); });
  $("modalRoot").append(bg);
  return { close: closeModal, sheet };
}
function confirmDialog(message, { okText = "تأكيد", danger = true } = {}) {
  return new Promise((resolve) => {
    const body = [
      el("p", { class: "muted", text: message }),
      el("div", { class: "btns", style: "margin-top:14px" }, [
        el("button", { class: "btn sec", text: "إلغاء", onclick: () => { closeModal(); resolve(false); } }),
        el("button", { class: `btn ${danger ? "danger" : ""}`, text: okText, onclick: () => { closeModal(); resolve(true); } }),
      ]),
    ];
    openSheet("تأكيد", body, { modal: true });
  });
}

// =============================================================
//  المصادقة (دخول بالبريد)
// =============================================================
let authMode = "login";
function setupAuthUI() {
  // لافتة إذا لم تُضبط إعدادات Firebase
  if (!isConfigured) {
    $("authBanner").append(el("div", { class: "banner", text:
      "لم تُضبط إعدادات Firebase بعد. افتح ملف js/firebase-config.js والصق فيه قيم firebaseConfig من لوحة تحكم Firebase، ثم أعد فتح الصفحة." }));
    $("authSubmit").setAttribute("disabled", "true");
    $("authSubmit").style.opacity = ".5";
  }
  document.querySelectorAll("#authTabs button").forEach((b) =>
    b.addEventListener("click", () => {
      authMode = b.dataset.at;
      document.querySelectorAll("#authTabs button").forEach((x) => x.classList.toggle("active", x === b));
      $("authSubmit").textContent = authMode === "login" ? "دخول" : "إنشاء الحساب";
      $("authPass").autocomplete = authMode === "login" ? "current-password" : "new-password";
      $("authMsg").textContent = "";
    })
  );
  $("authSubmit").addEventListener("click", doAuthSubmit);
  $("authReset").addEventListener("click", doReset);
  $("authPass").addEventListener("keydown", (e) => { if (e.key === "Enter") doAuthSubmit(); });
}
async function doAuthSubmit() {
  const email = $("authEmail").value.trim();
  const pass = $("authPass").value;
  const msg = $("authMsg");
  msg.style.color = "var(--muted)";
  if (!email) { msg.textContent = "أدخل البريد الإلكتروني."; return; }
  if (!pass || pass.length < 6) { msg.textContent = "كلمة المرور 6 أحرف على الأقل."; return; }
  $("authSubmit").setAttribute("disabled", "true");
  msg.textContent = "جارٍ...";
  try {
    if (authMode === "login") await login(email, pass);
    else await register(email, pass);
  } catch (e) {
    msg.style.color = "var(--red)";
    msg.textContent = arabicAuthError(e.code);
  } finally {
    $("authSubmit").removeAttribute("disabled");
  }
}
async function doReset() {
  const email = $("authEmail").value.trim();
  const msg = $("authMsg");
  if (!email) { msg.style.color = "var(--red)"; msg.textContent = "اكتب بريدك أولاً ثم اضغط \"نسيت كلمة المرور\"."; return; }
  try {
    await resetPassword(email);
    msg.style.color = "var(--green)";
    msg.textContent = "أرسلنا رابط استعادة كلمة المرور إلى بريدك.";
  } catch (e) {
    msg.style.color = "var(--red)";
    msg.textContent = arabicAuthError(e.code);
  }
}

// =============================================================
//  الاشتراك في البيانات + حالة المزامنة
// =============================================================
function startSubscriptions(uid) {
  stopSubscriptions();
  const cols = ["tx", "budgets", "goals", "debts", "recurring", "cheques", "meta"];
  for (const name of cols) {
    const u = subscribe(uid, name,
      (items, meta) => {
        state.sync[name] = meta;
        if (name === "meta") {
          const s = items.find((x) => x.id === "settings");
          if (s) applySettings(s);
        } else {
          state[name] = items;
        }
        updateSyncBadge();
        render();
        if (name === "recurring") postRecurring();
        if (name === "tx" || name === "budgets") checkBudgetAlerts();
        if (name === "recurring") checkBillReminders();
        if (name === "cheques") checkChequeReminders();
      },
      (err) => {
        console.error(name, err);
        if (err.code === "permission-denied")
          toast("لا تملك صلاحية الوصول. تأكد من نشر قواعد Firestore وأنك مسجّل الدخول.", "err");
        else toast("تعذّر تحميل البيانات: " + (err.message || err.code), "err");
        $("syncBadge").className = "sync err";
        $("syncBadge").textContent = "فشل";
      }
    );
    state.unsub.push(u);
  }
}
function stopSubscriptions() { state.unsub.forEach((u) => { try { u(); } catch {} }); state.unsub = []; }

function updateSyncBadge() {
  const b = $("syncBadge");
  const anyPending = Object.values(state.sync).some((m) => m && m.pending);
  if (!navigator.onLine) { b.className = "sync off"; b.textContent = "دون اتصال"; return; }
  if (anyPending) { b.className = "sync wait"; b.textContent = "بانتظار المزامنة"; return; }
  b.className = "sync ok"; b.textContent = "محفوظ ✓";
}
window.addEventListener("online", updateSyncBadge);
window.addEventListener("offline", updateSyncBadge);

// =============================================================
//  الإعدادات (المظهر، الأرقام، الإشعارات)
// =============================================================
function applySettings(s) {
  if (s.currency) state.currency = s.currency;
  if (s.theme) { state.theme = s.theme; applyTheme(s.theme); }
  if (s.numerals) state.numerals = s.numerals;
  if (typeof s.notify === "boolean") state.notify = s.notify;
  if (typeof s.notifyBudget === "boolean") state.notifyBudget = s.notifyBudget;
  if (typeof s.notifyBills === "boolean") state.notifyBills = s.notifyBills;
  if (typeof s.billsLeadDays === "number") state.billsLeadDays = s.billsLeadDays;
}
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme === "light" ? "light" : "dark");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "light" ? "#f3eee1" : "#17150f");
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
}
async function saveSetting(patch) {
  Object.assign(state, patch);
  try { await writeMeta(state.uid, "settings", patch); render(); }
  catch (e) { showSaveError(e); }
}

// =============================================================
//  الإشعارات
// =============================================================
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}
async function enableNotifications() {
  if (!("Notification" in window)) {
    if (isIOS() && !isStandalone())
      toast("على الآيفون: أضف التطبيق إلى الشاشة الرئيسية ثم افتحه من هناك لتفعيل الإشعارات (iOS 16.4+).", "err");
    else
      toast("متصفحك لا يدعم الإشعارات. افتح الرابط في Chrome أو Safari (وليس داخل تطبيق آخر)، أو ثبّت التطبيق على الشاشة الرئيسية.", "err");
    return false;
  }
  let perm = Notification.permission;
  if (perm === "denied") { toast("الإشعارات محظورة لهذا الموقع. فعّلها من إعدادات المتصفح للموقع ثم أعد المحاولة.", "err"); return false; }
  if (perm === "default") perm = await Notification.requestPermission();
  if (perm !== "granted") { toast("لم تُمنح صلاحية الإشعارات.", "err"); return false; }
  await saveSetting({ notify: true });
  toast("تم تفعيل الإشعارات ✓", "ok");
  return true;
}
// إشعار تجريبي فوري (للتأكد أن الإشعارات تصل على هذا الجهاز)
async function testNotification() {
  if (!("Notification" in window)) {
    if (isIOS() && !isStandalone())
      toast("على الآيفون: ثبّت التطبيق على الشاشة الرئيسية وافتحه من هناك لتعمل الإشعارات (iOS 16.4+).", "err");
    else
      toast("متصفحك لا يدعم الإشعارات. استخدم Chrome أو ثبّت التطبيق على الشاشة الرئيسية.", "err");
    return;
  }
  let perm = Notification.permission;
  if (perm === "default") perm = await Notification.requestPermission();
  if (perm !== "granted") { toast("لم تُمنح صلاحية الإشعارات. فعّلها من إعدادات المتصفح للموقع.", "err"); return; }
  try {
    const reg = await (navigator.serviceWorker && navigator.serviceWorker.ready);
    if (reg && reg.showNotification)
      await reg.showNotification("تجربة إشعار", { body: "الإشعارات تعمل بنجاح ✓", icon: "./icons/icon-192.png", lang: "ar", dir: "rtl" });
    else new Notification("تجربة إشعار", { body: "الإشعارات تعمل بنجاح ✓" });
    toast("أُرسل إشعار تجريبي ✓", "ok");
  } catch (e) { toast("تعذّر إرسال الإشعار: " + (e.message || e), "err"); }
}
async function notifyUser(title, body) {
  if (!state.notify) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const reg = await (navigator.serviceWorker && navigator.serviceWorker.ready);
    if (reg && reg.showNotification) reg.showNotification(title, { body, icon: "./icons/icon-192.png", lang: "ar", dir: "rtl" });
    else new Notification(title, { body });
  } catch { try { new Notification(title, { body }); } catch {} }
}
// تنبيه تجاوز الميزانية كإشعار (مرة واحدة لكل فئة/شهر/مستوى في الجلسة)
function checkBudgetAlerts() {
  if (!state.notify || !state.notifyBudget) return;
  const ym = monthKey(todayStr());
  for (const b of state.budgets) {
    const limit = Number(b.limit) || 0; if (limit <= 0) continue;
    const spent = spentByCategory(ym, b.category);
    const pct = spent / limit;
    const level = pct >= 1 ? "over" : pct >= 0.8 ? "warn" : null;
    if (!level) continue;
    const key = `${b.category}:${ym}:${level}`;
    if (state._notifiedBudget.has(key)) continue;
    state._notifiedBudget.add(key);
    if (level === "over") notifyUser("تجاوزت الميزانية", `فئة «${b.category}»: ${fmtMoney(spent)} من ${fmtMoney(limit)}`);
    else notifyUser("اقتربت من حد الميزانية", `فئة «${b.category}»: ${Math.round(pct * 100)}%`);
  }
}
// تذكير الفواتير/العمليات المتكررة قبل الاستحقاق
function checkBillReminders() {
  if (!state.notify || !state.notifyBills) return;
  const up = recurringUpcoming(state.recurring, todayStr(), state.billsLeadDays);
  for (const u of up) {
    const key = `${u.rec.id}:${u.date}`;
    if (state._notifiedBills.has(key)) continue;
    state._notifiedBills.add(key);
    const when = u.daysLeft === 0 ? "اليوم" : `خلال ${u.daysLeft} يوم`;
    notifyUser("تذكير فاتورة 🗓️", `«${u.rec.category || "عملية متكررة"}» تستحق ${when}: ${fmtMoney(u.rec.amount)}`);
  }
}

// =============================================================
//  العمليات المتكررة — إضافة تلقائية
// =============================================================
async function postRecurring() {
  if (state._postedRecurring || !state.uid) return;
  const due = recurringDue(state.recurring, todayStr());
  if (!due.length) { state._postedRecurring = true; return; }
  state._postedRecurring = true;
  try {
    for (const d of due) {
      await setItem(state.uid, "tx", `rec_${d.recId}_${d.month}`, d.tx);
      await updateItem(state.uid, "recurring", d.recId, { lastPosted: d.month });
    }
    toast(`أُضيفت ${nf(due.length)} عملية متكررة مستحقّة ✓`, "ok");
  } catch (e) { console.error("recurring post failed", e); state._postedRecurring = false; }
}

// =============================================================
//  حسابات الملخص
// =============================================================
function txOfMonth(ym) { return state.tx.filter((t) => monthKey(t.date) === ym); }
function summary(ym) { return summaryOf(txOfMonth(ym)); }
function spentByCategory(ym, cat) { return spentByCategoryOf(txOfMonth(ym), cat); }

// =============================================================
//  الرسم (render)
// =============================================================
const TITLES = { home: "محفظتي", tx: "العمليات", budgets: "الميزانيات", goals: "أهداف وديون", cheques: "الشيكات", reports: "تقارير", settings: "الإعدادات", more: "المزيد" };
const RENDERERS = { home: renderHome, tx: renderTx, budgets: renderBudgets, goals: renderGoals, cheques: renderCheques, reports: renderReports, settings: renderSettings, more: renderMore };
const MORE_TABS = ["budgets", "reports", "settings", "more"]; // تندرج تحت تبويب «المزيد»
function render() {
  if (!state.uid) return;
  if (!RENDERERS[state.tab]) state.tab = "home"; // أمان ضد أي حالة غير معروفة
  $("screenTitle").textContent = TITLES[state.tab];
  $("fab").classList.toggle("hidden", !(state.tab === "home" || state.tab === "tx"));
  const activeTab = MORE_TABS.includes(state.tab) ? "more" : state.tab;
  document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === activeTab));
  document.querySelectorAll(".scr").forEach((s) => s.classList.add("hidden"));
  const scr = $("scr-" + state.tab);
  scr.classList.remove("hidden");
  RENDERERS[state.tab](scr);

  // لافتة تذكير لتفعيل الدخول/القواعد (تظهر فقط إن لا بيانات والحالة فشل)
  $("setupBanner").innerHTML = "";
}

function monthNav() {
  return el("div", { class: "card" }, [
    el("div", { class: "monthnav" }, [
      el("button", { class: "iconbtn", text: "‹", onclick: () => { state.month = addMonth(state.month, -1); render(); } }),
      el("div", { class: "m", text: monthLabel(state.month) }),
      el("button", { class: "iconbtn", text: "›", onclick: () => { state.month = addMonth(state.month, 1); render(); } }),
    ]),
  ]);
}

function renderHome(scr) {
  scr.innerHTML = "";
  scr.append(monthNav());
  const s = summary(state.month);
  const sum = el("div", { class: "card" }, [
    el("div", { class: "summary" }, [
      stat("income", "الدخل", s.income),
      stat("expense", "المصاريف", s.expense),
      stat("saving", "الادخار", s.saving),
      stat("remain", "المتبقي", s.remaining),
    ]),
  ]);
  scr.append(sum);

  // تنبيهات الميزانيات
  const alerts = [];
  for (const b of state.budgets) {
    const spent = spentByCategory(state.month, b.category);
    const limit = Number(b.limit) || 0;
    if (limit <= 0) continue;
    const pct = spent / limit;
    if (pct >= 1) alerts.push(el("div", { class: "alert over", text: `تجاوزت ميزانية «${b.category}»: ${fmtMoney(spent)} من ${fmtMoney(limit)}` }));
    else if (pct >= 0.8) alerts.push(el("div", { class: "alert warn", text: `اقتربت من حد «${b.category}»: ${Math.round(pct * 100)}%` }));
  }
  // تنبيهات الشيكات القريبة
  for (const c of state.cheques) {
    if (c.status !== "pending") continue;
    const dleft = daysUntil(c.due);
    if (dleft < 0) alerts.push(el("div", { class: "alert over", text: `شيك ${c.dir === "in" ? "لك" : "عليك"} متأخّر «${c.party}»: ${fmtMoney(c.amount)}` }));
    else if (dleft <= 7) alerts.push(el("div", { class: "alert warn", text: `شيك ${c.dir === "in" ? "لك" : "عليك"} «${c.party}» ${dleft === 0 ? "يستحق اليوم" : "خلال " + nf(dleft) + " يوم"}: ${fmtMoney(c.amount)}` }));
  }
  if (alerts.length) scr.append(el("div", { class: "card" }, [el("h3", { text: "تنبيهات" }), ...alerts]));

  // آخر العمليات
  const recent = txOfMonth(state.month).slice().sort(sortTx).slice(0, 6);
  const card = el("div", { class: "card" }, [el("div", { class: "row between" }, [
    el("h3", { text: "آخر العمليات" }),
    el("button", { class: "btn sm sec", text: "الكل", onclick: () => { state.tab = "tx"; render(); } }),
  ])]);
  card.append(recent.length ? el("div", { class: "list" }, recent.map(txRow)) : el("div", { class: "empty", text: "لا عمليات في هذا الشهر بعد." }));
  scr.append(card);
}
function stat(cls, lbl, val) {
  return el("div", { class: `stat ${cls}` }, [el("div", { class: "lbl", text: lbl }), el("div", { class: "val", text: fmtMoney(val) })]);
}
function sortTx(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const ta = a.createdAt?.seconds || 0, tb = b.createdAt?.seconds || 0;
  return tb - ta;
}
function txRow(t) {
  const isIncome = t.kind === "income";
  const isSaving = t.kind === "saving";
  const isDebt = t.kind === "debtpay";
  const iconColor = (KIND_ICON[t.kind] || KIND_ICON.expense).color;
  const title = isSaving ? ("إيداع ادخار" + (t.category ? " — " + t.category : ""))
              : isDebt ? ("تسديد دين" + (t.category ? " — " + t.category : ""))
              : (t.category || "بدون فئة");
  const sub = [t.date, t.note].filter(Boolean).join(" · ");
  const amtCls = isIncome ? "plus" : "minus";
  const sign = isIncome ? "+" : "−";
  const row = el("div", { class: "item" }, [
    el("div", { class: "tag", style: `color:${iconColor}` }, [txIcon(t.kind)]),
    el("div", { class: "mid" }, [
      el("div", { class: "t" }, [title,
        t.auto ? el("span", { class: "pill auto", text: "تلقائي", style: "margin-inline-start:6px" }) : null,
        t.recurring ? el("span", { class: "pill rec", text: "متكرر", style: "margin-inline-start:6px" }) : null]),
      sub ? el("div", { class: "s", text: sub }) : null,
    ]),
    el("div", { class: `amt ${amtCls}`, text: `${sign} ${fmtMoney(t.amount).replace(state.currency + " ", "")}` }),
  ]);
  row.addEventListener("click", () => openTxActions(t));
  return row;
}

function filteredTx() {
  let base = state.filter.allMonths ? state.tx.slice() : txOfMonth(state.month);
  const { q, type } = state.filter;
  if (type !== "all") base = base.filter((t) => (t.kind || "expense") === type);
  if (q) {
    const needle = q.trim().toLowerCase();
    base = base.filter((t) => ((t.category || "") + " " + (t.note || "")).toLowerCase().includes(needle));
  }
  return base.slice().sort(sortTx);
}
function renderTx(scr) {
  scr.innerHTML = "";
  if (!state.filter.allMonths) scr.append(monthNav());

  const search = el("input", { class: "search", type: "search", placeholder: "بحث في الفئة أو الملاحظة…", value: state.filter.q });
  search.addEventListener("input", () => { state.filter.q = search.value; rebuild(); });

  const types = [["all", "الكل"], ["income", "دخل"], ["expense", "مصروف"], ["saving", "ادخار"], ["debtpay", "ديون"]];
  const chips = el("div", { class: "chips" }, types.map(([v, l]) =>
    el("button", { class: "chip" + (state.filter.type === v ? " active" : ""), text: l,
      onclick: () => { state.filter.type = v; rebuild(); } })));

  const allm = el("input", { type: "checkbox" }); allm.checked = state.filter.allMonths;
  allm.addEventListener("change", () => { state.filter.allMonths = allm.checked; render(); });
  const allmRow = el("label", { class: "checkrow" }, [allm, "بحث في كل الأشهر"]);

  const filterCard = el("div", { class: "card" }, [search, chips, allmRow]);
  scr.append(filterCard);

  const listCard = el("div", { class: "card" });
  scr.append(listCard);

  function rebuild() {
    // حدّث حالة الشرائح دون إعادة بناء الحقل (للحفاظ على التركيز أثناء الكتابة)
    chips.querySelectorAll(".chip").forEach((c, i) => c.classList.toggle("active", types[i][0] === state.filter.type));
    const list = filteredTx();
    listCard.innerHTML = "";
    listCard.append(el("h3", { text: `النتائج (${nf(list.length)})` }));
    listCard.append(list.length ? el("div", { class: "list" }, list.map(txRow))
      : el("div", { class: "empty", text: "لا نتائج مطابقة." }));
  }
  rebuild();
}

function renderBudgets(scr) {
  scr.innerHTML = "";
  scr.append(moreBack());
  scr.append(monthNav());
  scr.append(el("button", { class: "btn", text: "＋ حد شهري لفئة", onclick: openBudgetForm }));
  if (!state.budgets.length) { scr.append(el("div", { class: "card empty", text: "لا حدود بعد. أضف حداً شهرياً لفئة لتتابع إنفاقك." })); return; }
  for (const b of state.budgets) {
    const spent = spentByCategory(state.month, b.category);
    const limit = Number(b.limit) || 0;
    const pct = limit > 0 ? spent / limit : 0;
    const cls = pct >= 1 ? "over" : pct >= 0.8 ? "warn" : "";
    const card = el("div", { class: "card" }, [
      el("div", { class: "row between" }, [
        el("h3", { text: b.category, style: "margin:0" }),
        el("div", { class: "btns" }, [
          el("button", { class: "btn sm sec", text: "تعديل", onclick: () => openBudgetForm(b) }),
          el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeBudget(b) }),
        ]),
      ]),
      el("div", { class: "row between", style: "margin-top:8px" }, [
        el("span", { class: "muted small", text: `${fmtMoney(spent)} من ${fmtMoney(limit)}` }),
        el("span", { class: "muted small", text: `${Math.round(pct * 100)}%` }),
      ]),
      el("div", { class: `bar ${cls}` }, [el("span", { style: `width:${Math.min(100, pct * 100)}%` })]),
      pct >= 1 ? el("div", { class: "alert over", text: "تجاوزت الحد الشهري" })
        : pct >= 0.8 ? el("div", { class: "alert warn", text: "اقتربت من الحد (80%+)" }) : null,
    ]);
    scr.append(card);
  }
}

function renderGoals(scr) {
  scr.innerHTML = "";
  // الأهداف
  scr.append(el("div", { class: "row between" }, [el("h2", { text: "أهداف الادخار", style: "margin:6px 0" }),
    el("button", { class: "btn sm", text: "＋ هدف", onclick: () => openGoalForm() })]));
  if (!state.goals.length) scr.append(el("div", { class: "card empty", text: "لا أهداف بعد." }));
  for (const g of state.goals) {
    const saved = Number(g.saved) || 0, target = Number(g.target) || 0;
    const pct = target > 0 ? saved / target : 0;
    scr.append(el("div", { class: "card" }, [
      el("div", { class: "row between" }, [el("h3", { text: g.name, style: "margin:0" }),
        el("span", { class: "muted small", text: `${Math.round(pct * 100)}%` })]),
      el("div", { class: "bar" }, [el("span", { style: `width:${Math.min(100, pct * 100)}%` })]),
      el("div", { class: "muted small", style: "margin-top:6px", text: `${fmtMoney(saved)} من ${fmtMoney(target)}` }),
      el("div", { class: "btns", style: "margin-top:10px" }, [
        el("button", { class: "btn sm", text: "＋ إيداع", onclick: () => openDepositForm(g) }),
        el("button", { class: "btn sm sec", text: "تعديل", onclick: () => openGoalForm(g) }),
        el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeGoal(g) }),
      ]),
    ]));
  }
  // الديون
  scr.append(el("div", { class: "row between" }, [el("h2", { text: "الديون", style: "margin:14px 0 6px" }),
    el("button", { class: "btn sm", text: "＋ دين", onclick: () => openDebtForm() })]));
  if (!state.debts.length) scr.append(el("div", { class: "card empty", text: "لا ديون بعد." }));
  else {
    const totDebt = state.debts.reduce((s, d) => s + (Number(d.total) || 0), 0);
    const totPaid = state.debts.reduce((s, d) => s + (Number(d.paid) || 0), 0);
    const totRemain = Math.max(0, totDebt - totPaid);
    const totPct = totDebt > 0 ? totPaid / totDebt : 0;
    scr.append(el("div", { class: "card" }, [
      el("div", { class: "summary" }, [
        el("div", { class: "stat expense" }, [el("div", { class: "lbl", text: "إجمالي الديون" }), el("div", { class: "val", text: fmtMoney(totDebt) })]),
        el("div", { class: "stat remain" }, [el("div", { class: "lbl", text: "المتبقّي عليك" }), el("div", { class: "val", text: fmtMoney(totRemain) })]),
      ]),
      el("div", { class: "row between", style: "margin-top:10px" }, [
        el("span", { class: "muted small", text: `المسدَّد: ${fmtMoney(totPaid)}` }),
        el("span", { class: "muted small", text: `${nf(Math.round(totPct * 100))}%` }),
      ]),
      el("div", { class: "bar" }, [el("span", { style: `width:${Math.min(100, totPct * 100)}%` })]),
    ]));
  }
  for (const d of state.debts) {
    const paid = Number(d.paid) || 0, total = Number(d.total) || 0;
    const pct = total > 0 ? paid / total : 0;
    const remain = Math.max(0, total - paid);
    scr.append(el("div", { class: "card" }, [
      el("div", { class: "row between" }, [el("h3", { text: d.name, style: "margin:0" }),
        el("span", { class: "muted small", text: `${Math.round(pct * 100)}%` })]),
      el("div", { class: "bar" }, [el("span", { style: `width:${Math.min(100, pct * 100)}%` })]),
      el("div", { class: "muted small", style: "margin-top:6px", text: `سُدِّد ${fmtMoney(paid)} من ${fmtMoney(total)} — المتبقي ${fmtMoney(remain)}` }),
      el("div", { class: "btns", style: "margin-top:10px" }, [
        el("button", { class: "btn sm", text: "＋ تسديد", onclick: () => openPayForm(d) }),
        el("button", { class: "btn sm sec", text: "تعديل", onclick: () => openDebtForm(d) }),
        el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeDebt(d) }),
      ]),
    ]));
  }
}

// =============================================================
//  الشيكات
// =============================================================
function daysUntil(dateStr) {
  const d = new Date((dateStr || todayStr()) + "T00:00:00");
  const t = new Date(todayStr() + "T00:00:00");
  return Math.round((d - t) / 86400000);
}
function chequeStatusLabel(c) {
  if (c.status === "bounced") return "مرتجع";
  if (c.status === "cleared") return c.dir === "in" ? "محصّل" : "مدفوع";
  return "معلّق";
}
function renderCheques(scr) {
  scr.innerHTML = "";
  const pend = state.cheques.filter((c) => c.status === "pending");
  const totIn = pend.filter((c) => c.dir === "in").reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const totOut = pend.filter((c) => c.dir === "out").reduce((s, c) => s + (Number(c.amount) || 0), 0);
  scr.append(el("div", { class: "card" }, [el("div", { class: "summary" }, [
    el("div", { class: "stat income" }, [el("div", { class: "lbl", text: "لك (معلّقة)" }), el("div", { class: "val", text: fmtMoney(totIn) })]),
    el("div", { class: "stat expense" }, [el("div", { class: "lbl", text: "عليك (معلّقة)" }), el("div", { class: "val", text: fmtMoney(totOut) })]),
  ])]));
  scr.append(el("button", { class: "btn", text: "＋ شيك جديد", onclick: () => openChequeForm() }));

  const filters = [["all", "الكل"], ["in", "واردة (لك)"], ["out", "صادرة (عليك)"]];
  scr.append(el("div", { class: "chips" }, filters.map(([v, l]) =>
    el("button", { class: "chip" + (state.chequeFilter === v ? " active" : ""), text: l, onclick: () => { state.chequeFilter = v; render(); } }))));

  let list = state.cheques.slice();
  if (state.chequeFilter !== "all") list = list.filter((c) => c.dir === state.chequeFilter);
  const order = { pending: 0, bounced: 1, cleared: 2 };
  list.sort((a, b) => { const o = (order[a.status] ?? 3) - (order[b.status] ?? 3); return o || ((a.due || "") < (b.due || "") ? -1 : 1); });
  if (!list.length) { scr.append(el("div", { class: "card empty", text: "لا شيكات بعد. اضغط «＋ شيك جديد»." })); return; }
  scr.append(el("div", { style: "margin-top:4px" }, list.map(chequeCard)));
}
function chequeCard(c) {
  const isIn = c.dir === "in";
  const dleft = c.status === "pending" ? daysUntil(c.due) : null;
  const dueNote = dleft == null ? "" : dleft < 0 ? `متأخّر ${nf(-dleft)} يوم` : dleft === 0 ? "يستحق اليوم" : `خلال ${nf(dleft)} يوم`;
  const sub = [`استحقاق: ${c.due}`, c.number ? `#${c.number}` : null, c.bank || null].filter(Boolean).join(" · ");
  const actions = [];
  if (c.status === "pending") {
    actions.push(el("button", { class: "btn sm", text: isIn ? "✓ تحصيل" : "✓ دفع", onclick: () => cashCheque(c) }));
    actions.push(el("button", { class: "btn sm sec", text: "مرتجع", onclick: () => bounceCheque(c) }));
    actions.push(el("button", { class: "btn sm sec", text: "تعديل", onclick: () => openChequeForm(c) }));
    actions.push(el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeCheque(c) }));
  } else if (c.status === "cleared") {
    actions.push(el("button", { class: "btn sm sec", text: "تراجع", onclick: () => revertCheque(c) }));
    actions.push(el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeCheque(c) }));
  } else {
    actions.push(el("button", { class: "btn sm sec", text: "إلى معلّق", onclick: () => unbounceCheque(c) }));
    actions.push(el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeCheque(c) }));
  }
  return el("div", { class: "card", style: "margin:10px 0" }, [
    el("div", { class: "row between" }, [
      el("div", { class: "row", style: "gap:7px; min-width:0" }, [
        el("span", { class: `pill ${isIn ? "in" : "out"}`, text: isIn ? "لك" : "عليك" }),
        el("h3", { text: c.party || "بدون اسم", style: "margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap" }),
      ]),
      el("span", { class: `pill st-${c.status}`, text: chequeStatusLabel(c) }),
    ]),
    el("div", { class: "row between", style: "margin-top:8px" }, [
      el("div", { class: `amt ${isIn ? "plus" : "minus"}`, style: "font-size:19px", text: fmtMoney(c.amount) }),
      dueNote ? el("span", { class: "muted small", text: dueNote }) : null,
    ]),
    el("div", { class: "muted small", style: "margin-top:4px", text: sub }),
    c.note ? el("div", { class: "small", style: "margin-top:4px", text: c.note }) : null,
    el("div", { class: "btns", style: "margin-top:10px; flex-wrap:wrap" }, actions),
  ]);
}
function openChequeForm(existing) {
  let dir = existing ? existing.dir : "in";
  const seg = el("div", { class: "seg" }, [
    el("button", { text: "وارد (لك)", dataset: { k: "in" } }),
    el("button", { text: "صادر (عليك)", dataset: { k: "out" } }),
  ]);
  const refresh = () => seg.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.k === dir));
  seg.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { dir = b.dataset.k; refresh(); }));
  refresh();
  const amount = fieldInput("المبلغ", { id: "c_amt", inputmode: "decimal", value: existing ? existing.amount : "", placeholder: "0" });
  const party = fieldInput("الجهة / الاسم", { id: "c_party", value: existing?.party || "", placeholder: "اسم الساحب أو المستفيد" });
  const due = fieldInput("تاريخ الاستحقاق", { id: "c_due", type: "date", value: existing ? existing.due : todayStr() });
  const num = fieldInput("رقم الشيك (اختياري)", { id: "c_num", inputmode: "numeric", value: existing?.number || "" });
  const bank = fieldInput("البنك (اختياري)", { id: "c_bank", value: existing?.bank || "" });
  const note = fieldInput("ملاحظة (اختياري)", { id: "c_note", value: existing?.note || "" });
  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const a = parseAmount($("c_amt").value);
    if (isNaN(a) || a <= 0) return toast("أدخل مبلغاً صحيحاً.", "err");
    const partyVal = $("c_party").value.trim();
    if (!partyVal) return toast("أدخل اسم الجهة.", "err");
    const data = { dir, amount: a, party: partyVal, due: $("c_due").value || todayStr(), number: $("c_num").value.trim(), bank: $("c_bank").value.trim(), note: $("c_note").value.trim() };
    try {
      if (existing) await updateItem(state.uid, "cheques", existing.id, data);
      else await addItem(state.uid, "cheques", { ...data, status: "pending" });
      closeModal(); toast("تم الحفظ ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});
  openSheet(existing ? "تعديل شيك" : "شيك جديد", [seg, amount, party, due, num, bank, note, save]);
}
async function cashCheque(c) {
  try {
    await clearCheque(state.uid, c, { amount: c.amount, date: todayStr(), note: c.party || "" });
    toast(c.dir === "in" ? "تم التحصيل وتسجيل دخل ✓" : "تم الدفع وتسجيل مصروف ✓", "ok");
  } catch (e) { showSaveError(e); }
}
async function revertCheque(c) { try { await unclearCheque(state.uid, c); toast("أُعيد إلى معلّق (وحُذفت العملية) ✓", "ok"); } catch (e) { showSaveError(e); } }
async function bounceCheque(c) { try { await updateItem(state.uid, "cheques", c.id, { status: "bounced" }); toast("حُدِّد كشيك مرتجع", "ok"); } catch (e) { showSaveError(e); } }
async function unbounceCheque(c) { try { await updateItem(state.uid, "cheques", c.id, { status: "pending" }); toast("أُعيد إلى معلّق ✓", "ok"); } catch (e) { showSaveError(e); } }
async function removeCheque(c) {
  const linkedTx = c.txId ? state.tx.find((t) => t.id === c.txId) : null;
  try { await deleteChequeDeep(state.uid, c); toastUndo("تم حذف الشيك", () => restoreCheque(state.uid, c, linkedTx)); }
  catch (e) { showSaveError(e); }
}
function checkChequeReminders() {
  if (!state.notify || !state.notifyBills) return;
  for (const c of state.cheques) {
    if (c.status !== "pending") continue;
    const dleft = daysUntil(c.due);
    if (dleft < 0 || dleft > state.billsLeadDays) continue;
    const key = `${c.id}:${c.due}`;
    if (state._notifiedCheques.has(key)) continue;
    state._notifiedCheques.add(key);
    const when = dleft === 0 ? "اليوم" : `خلال ${dleft} يوم`;
    notifyUser("تذكير شيك", `${c.dir === "in" ? "تحصيل" : "دفع"} شيك «${c.party || ""}» ${when}: ${fmtMoney(c.amount)}`);
  }
}

// =============================================================
//  التقارير والرسوم البيانية (SVG بلا مكتبات)
// =============================================================
const SVGNS = "http://www.w3.org/2000/svg";
const PALETTE = ["#1f6b4a", "#a83a2c", "#3f6692", "#8a6410", "#6b8e23", "#9c5a3c", "#2f7d6b", "#845ec2", "#b7791f", "#4a7c59"];
function svgEl(tag, attrs = {}, children = []) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null) continue; n.setAttribute(k, v); }
  for (const c of [].concat(children)) { if (c == null) continue; n.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return n;
}
function pieChart(data) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const cx = 110, cy = 110, r = 100;
  const svg = svgEl("svg", { viewBox: "0 0 220 220", class: "chart", style: "max-height:240px" });
  if (total <= 0) { svg.append(svgEl("circle", { cx, cy, r, fill: "var(--card2)" })); return { svg, total }; }
  let a0 = -Math.PI / 2;
  data.forEach((d, i) => {
    const a1 = a0 + (d.value / total) * 2 * Math.PI;
    const large = (a1 - a0) > Math.PI ? 1 : 0;
    const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
    svg.append(svgEl("path", { d: `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`, fill: PALETTE[i % PALETTE.length] }));
    a0 = a1;
  });
  svg.append(svgEl("circle", { cx, cy, r: 58, fill: "var(--card)" }));
  return { svg, total };
}
function lineChart(labels, series) {
  const W = 340, H = 180, pad = 30;
  const max = Math.max(1, ...series.flatMap((s) => s.points));
  const n = labels.length;
  const X = (i) => pad + (n <= 1 ? 0 : i * (W - 2 * pad) / (n - 1));
  const Y = (v) => H - pad - (v / max) * (H - 2 * pad);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart" });
  svg.append(svgEl("line", { x1: pad, y1: H - pad, x2: W - pad, y2: H - pad, stroke: "var(--line)", "stroke-width": 1 }));
  for (const s of series) {
    const pts = s.points.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
    svg.append(svgEl("polyline", { points: pts, fill: "none", stroke: s.color, "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    s.points.forEach((v, i) => svg.append(svgEl("circle", { cx: X(i), cy: Y(v), r: 3, fill: s.color })));
  }
  labels.forEach((l, i) => svg.append(svgEl("text", { x: X(i), y: H - pad + 16, "text-anchor": "middle", "font-size": 11, fill: "var(--muted)" }, [l])));
  return svg;
}
function renderReports(scr) {
  scr.innerHTML = "";
  scr.append(moreBack());
  scr.append(monthNav());

  // 1) توزيع المصاريف للشهر الحالي
  const cats = {};
  for (const t of txOfMonth(state.month)) if (t.kind === "expense") cats[t.category || "أخرى"] = (cats[t.category || "أخرى"] || 0) + (Number(t.amount) || 0);
  const pieData = Object.entries(cats).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const { svg: pie, total } = pieChart(pieData);
  const pieCard = el("div", { class: "card" }, [el("h3", { text: "توزيع المصاريف" })]);
  if (total <= 0) pieCard.append(el("div", { class: "empty", text: "لا مصاريف في هذا الشهر." }));
  else {
    pieCard.append(pie);
    pieCard.append(el("div", { class: "legend" }, pieData.map((d, i) => el("div", { class: "lg" }, [
      el("span", { class: "dot", style: `background:${PALETTE[i % PALETTE.length]}` }),
      el("span", { text: d.label }),
      el("span", { class: "v", text: `${fmtMoney(d.value)} · ${nf(Math.round(d.value / total * 100))}%` }),
    ]))));
  }
  scr.append(pieCard);

  // 2) الدخل والمصاريف لآخر 6 أشهر
  const months = []; let m = state.month;
  for (let i = 0; i < 6; i++) { months.unshift(m); m = addMonth(m, -1); }
  const inc = months.map((mm) => summaryOf(state.tx.filter((t) => monthKey(t.date) === mm)).income);
  const exp = months.map((mm) => summaryOf(state.tx.filter((t) => monthKey(t.date) === mm)).expense);
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "الدخل والمصاريف (آخر 6 أشهر)" }),
    lineChart(months.map((mm) => nf(mm.slice(5))), [
      { name: "دخل", color: "#2f9e6a", points: inc },
      { name: "مصاريف", color: "#bb4a39", points: exp },
    ]),
    el("div", { class: "legend" }, [
      el("div", { class: "lg" }, [el("span", { class: "dot", style: "background:#2f9e6a" }), el("span", { text: "الدخل" })]),
      el("div", { class: "lg" }, [el("span", { class: "dot", style: "background:#bb4a39" }), el("span", { text: "المصاريف" })]),
    ]),
  ]));

  // 3) ملخّص سنوي
  scr.append(annualCard());
}
function annualCard() {
  const y = state.reportYear;
  const card = el("div", { class: "card" }, [
    el("h3", { text: "ملخّص سنوي" }),
    el("div", { class: "monthnav" }, [
      el("button", { class: "iconbtn", text: "‹", onclick: () => { state.reportYear--; render(); } }),
      el("div", { class: "m", text: nf(y) }),
      el("button", { class: "iconbtn", text: "›", onclick: () => { state.reportYear++; render(); } }),
    ]),
  ]);
  const yearTx = state.tx.filter((t) => (t.date || "").slice(0, 4) === String(y));
  const rows = [];
  let maxExp = 1, totIncome = 0, totExp = 0;
  for (let mo = 1; mo <= 12; mo++) {
    const key = `${y}-${String(mo).padStart(2, "0")}`;
    const s = summaryOf(yearTx.filter((t) => monthKey(t.date) === key));
    maxExp = Math.max(maxExp, s.expense); totIncome += s.income; totExp += s.expense;
    rows.push({ mo, s });
  }
  for (const { mo, s } of rows) {
    card.append(el("div", { class: "ybar" }, [
      el("span", { class: "nm", text: nf(mo) }),
      el("div", { class: "track" }, [el("div", { class: "exp", style: `width:${(s.expense / maxExp) * 100}%` })]),
      el("span", { class: "net", text: fmtMoney(s.remaining) }),
    ]));
  }
  card.append(el("div", { class: "row between", style: "margin-top:10px" }, [
    el("span", { class: "muted small", text: `دخل: ${fmtMoney(totIncome)}` }),
    el("span", { class: "muted small", text: `مصاريف: ${fmtMoney(totExp)}` }),
  ]));
  // أعلى فئات الإنفاق في السنة
  const cats = {};
  for (const t of yearTx) if (t.kind === "expense") cats[t.category || "أخرى"] = (cats[t.category || "أخرى"] || 0) + (Number(t.amount) || 0);
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (top.length) {
    card.append(el("h3", { text: "أعلى فئات الإنفاق", style: "margin-top:14px" }));
    card.append(el("div", { class: "list" }, top.map(([c, v]) => el("div", { class: "item" }, [
      el("div", { class: "mid" }, [el("div", { class: "t", text: c })]),
      el("div", { class: "amt minus", text: fmtMoney(v) }),
    ]))));
  }
  return card;
}

// =============================================================
//  تبويب «المزيد»
// =============================================================
function moreBack() {
  return el("button", { class: "btn ghost sm", style: "margin:2px 0 8px", text: "‹ المزيد", onclick: () => { state.tab = "more"; render(); } });
}
function moreIcon(paths, extra) {
  const svg = svgEl("svg", { viewBox: "0 0 24 24", width: 24, height: 24, fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round" });
  paths.forEach((p) => svg.append(svgEl("path", { d: p })));
  if (extra) extra(svg);
  return svg;
}
function renderMore(scr) {
  scr.innerHTML = "";
  const items = [
    { tab: "budgets", label: "الميزانيات", desc: "حدود شهرية لكل فئة",
      icon: () => moreIcon(["M4 18a8 8 0 1 1 16 0", "M12 18l4.5-4.5"], (s) => s.append(svgEl("circle", { cx: 12, cy: 18, r: 1.3, fill: "currentColor", stroke: "none" }))) },
    { tab: "reports", label: "التقارير", desc: "رسوم بيانية وملخّص سنوي",
      icon: () => moreIcon(["M4 20h16", "M6.5 20v-6", "M12 20V7", "M17.5 20v-9"]) },
    { tab: "settings", label: "الإعدادات", desc: "المظهر، العملة، الإشعارات، المتكررة، النسخ الاحتياطي",
      icon: () => moreIcon(["M4 7h9", "M17 7h3", "M4 17h3", "M11 17h9"], (s) => { s.append(svgEl("circle", { cx: 15, cy: 7, r: 2.1 })); s.append(svgEl("circle", { cx: 9, cy: 17, r: 2.1 })); }) },
  ];
  const card = el("div", { class: "card", style: "padding:6px 8px" });
  items.forEach((it, i) => {
    card.append(el("button", { class: "more-row", onclick: () => { state.tab = it.tab; render(); } }, [
      el("span", { class: "more-ic" }, [it.icon()]),
      el("span", { class: "more-txt" }, [el("div", { class: "t", text: it.label }), el("div", { class: "s muted", text: it.desc })]),
      el("span", { class: "more-chev", text: "‹" }),
    ]));
    if (i < items.length - 1) card.append(el("div", { class: "more-sep" }));
  });
  scr.append(card);
}

function renderSettings(scr) {
  scr.innerHTML = "";
  scr.append(moreBack());
  // الحساب
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "الحساب" }),
    el("p", { class: "muted small", text: state.user ? state.user.email : "" }),
    el("button", { class: "btn danger", text: "تسجيل الخروج", onclick: async () => { await logout(); } }),
  ]));
  // العملة
  const sel = el("select", {}, CUR_LIST.map(([v, l]) => {
    const o = el("option", { value: v, text: l }); if (v === state.currency) o.selected = true; return o;
  }));
  sel.addEventListener("change", () => changeCurrency(sel.value));
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "العملة" }),
    el("p", { class: "muted small", text: "تغيير العملة يغيّر الرمز فقط ولا يحوّل المبالغ." }),
    el("div", { class: "field" }, [sel]),
  ]));
  // المظهر والأرقام
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "المظهر" }),
    switchRow("الوضع الداكن", state.theme === "dark", (on) => { const theme = on ? "dark" : "light"; applyTheme(theme); saveSetting({ theme }); }),
    switchRow("إظهار الأرقام بالعربية (٠١٢٣)", state.numerals === "ar", (on) => saveSetting({ numerals: on ? "ar" : "en" })),
  ]));

  // الإشعارات
  const notifCard = el("div", { class: "card" }, [el("h3", { text: "الإشعارات" })]);
  if (!state.notify) {
    notifCard.append(el("p", { class: "muted small", text: "تنبيهك عند تجاوز الميزانية وقرب موعد الفواتير والشيكات. تظهر عند فتح التطبيق (الإشعار في الخلفية يحتاج خطة مدفوعة)." }));
    notifCard.append(el("button", { class: "btn", text: "تفعيل الإشعارات", onclick: enableNotifications }));
  } else {
    notifCard.append(switchRow("تنبيه تجاوز الميزانية", state.notifyBudget, (on) => saveSetting({ notifyBudget: on })));
    notifCard.append(switchRow("تذكير الفواتير والشيكات", state.notifyBills, (on) => saveSetting({ notifyBills: on })));
    notifCard.append(el("button", { class: "btn sec", style: "margin-top:8px", text: "إيقاف الإشعارات", onclick: () => saveSetting({ notify: false }) }));
  }
  notifCard.append(el("button", { class: "btn ghost", style: "margin-top:8px", text: "إرسال إشعار تجريبي", onclick: testNotification }));
  scr.append(notifCard);

  // قفل التطبيق
  const lk = getLock();
  const lockCard = el("div", { class: "card" }, [el("h3", { text: "قفل التطبيق" })]);
  if (!lk || !lk.enabled) {
    lockCard.append(el("p", { class: "muted small", text: "اقفل الواجهة برمز سري، مع إمكانية الفتح بالبصمة/الوجه. (قفل على هذا الجهاز)" }));
    lockCard.append(el("button", { class: "btn", text: "تفعيل القفل", onclick: () => setPinFlow(false) }));
  } else {
    lockCard.append(el("button", { class: "btn sec", text: "تغيير الرمز", onclick: () => setPinFlow(true) }));
    if (webauthnSupported()) {
      if (lk.bioCredId) lockCard.append(el("button", { class: "btn sec", style: "margin-top:8px", text: "إلغاء الفتح بالبصمة/الوجه", onclick: disableBio }));
      else lockCard.append(el("button", { class: "btn sec", style: "margin-top:8px", text: "تفعيل الفتح بالبصمة/الوجه", onclick: enableBiometric }));
    }
    lockCard.append(el("button", { class: "btn danger", style: "margin-top:8px", text: "إيقاف القفل", onclick: disableLock }));
  }
  scr.append(lockCard);

  // العمليات المتكررة
  const recCard = el("div", { class: "card" }, [
    el("div", { class: "row between" }, [el("h3", { text: "العمليات المتكررة", style: "margin:0" }),
      el("button", { class: "btn sm", text: "＋ إضافة", onclick: () => openRecurringForm() })]),
    el("p", { class: "muted small", text: "تُضاف تلقائياً كل شهر عند حلول يومها (راتب، إيجار، فواتير…)." }),
  ]);
  if (!state.recurring.length) recCard.append(el("div", { class: "empty", text: "لا عمليات متكررة بعد." }));
  for (const r of state.recurring) {
    recCard.append(el("div", { class: "item" }, [
      el("div", { class: "tag", style: `color:${(KIND_ICON[r.kind] || KIND_ICON.expense).color}` }, [txIcon(r.kind === "income" ? "income" : "expense")]),
      el("div", { class: "mid" }, [
        el("div", { class: "t", text: `${r.category || "عملية"}${r.active === false ? " (متوقفة)" : ""}` }),
        el("div", { class: "s", text: `كل شهر يوم ${nf(r.day)} · ${fmtMoney(r.amount)}` }),
      ]),
      el("div", { class: "btns" }, [
        el("button", { class: "btn sm sec", text: "تعديل", onclick: () => openRecurringForm(r) }),
        el("button", { class: "btn sm danger", text: "حذف", onclick: () => removeRecurring(r) }),
      ]),
    ]));
  }
  scr.append(recCard);

  // النسخ الاحتياطي
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "نسخة احتياطية" }),
    el("div", { class: "btns" }, [
      el("button", { class: "btn sec", text: "تصدير نسخة (JSON)", onclick: exportBackup }),
      el("button", { class: "btn sec", text: "استيراد نسخة", onclick: importBackupPrompt }),
    ]),
  ]));
  // معلومات
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "عن التطبيق" }),
    el("p", { class: "muted small", text: "محفظتي — بياناتك محفوظة في حسابك على Firebase وتعمل دون إنترنت وتتزامن عند عودته." }),
  ]));
}

// =============================================================
//  نماذج الإدخال
// =============================================================
function fieldInput(label, { id, type = "text", value = "", placeholder = "", inputmode } = {}) {
  const inp = el("input", { id, type, value, placeholder });
  if (inputmode) inp.setAttribute("inputmode", inputmode);
  return el("div", { class: "field" }, [el("label", { text: label }), inp]);
}
function catSelect(kind, current) {
  const opts = CATS[kind].map((c) => { const o = el("option", { value: c, text: c }); if (c === current) o.selected = true; return o; });
  return el("select", { id: "f_cat" }, opts);
}
function switchRow(label, checked, onChange) {
  const input = el("input", { type: "checkbox" }); input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  return el("div", { class: "toggle-row" }, [
    el("span", { text: label }),
    el("label", { class: "switch" }, [input, el("span", { class: "sl" })]),
  ]);
}

// --- عملية متكررة ---
function openRecurringForm(existing) {
  let kind = existing ? (existing.kind === "income" ? "income" : "expense") : "expense";
  const seg = el("div", { class: "seg" }, [
    el("button", { text: "مصروف", dataset: { k: "expense" } }),
    el("button", { text: "دخل", dataset: { k: "income" } }),
  ]);
  const catWrap = el("div", { class: "field" }, [el("label", { text: "الفئة" })]);
  function refreshSeg() {
    seg.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.k === kind));
    catWrap.querySelectorAll("select").forEach((x) => x.remove());
    catWrap.append(catSelect(kind, existing?.category));
  }
  seg.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { kind = b.dataset.k; refreshSeg(); }));
  refreshSeg();

  const amount = fieldInput("المبلغ", { id: "r_amt", inputmode: "decimal", value: existing ? existing.amount : "", placeholder: "0" });
  const day = fieldInput("يوم الشهر (1 - 28)", { id: "r_day", type: "number", value: existing ? existing.day : "1" });
  const note = fieldInput("ملاحظة (اختياري)", { id: "r_note", value: existing?.note || "" });
  const activeChk = switchRow("مفعّلة", existing ? existing.active !== false : true, () => {});

  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const a = parseAmount($("r_amt").value);
    if (isNaN(a) || a <= 0) return toast("أدخل مبلغاً صحيحاً.", "err");
    let d = parseInt(parseAmount($("r_day").value), 10) || 1;
    d = Math.min(28, Math.max(1, d));
    const active = activeChk.querySelector("input").checked;
    const data = { kind, amount: a, category: $("f_cat").value, day: d, note: $("r_note").value.trim(), active };
    try {
      if (existing) await updateItem(state.uid, "recurring", existing.id, data);
      else await addItem(state.uid, "recurring", { ...data, startMonth: monthKey(todayStr()) });
      state._postedRecurring = false; // أعد الفحص بعد الإضافة/التعديل
      closeModal(); toast("تم الحفظ ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});

  openSheet(existing ? "تعديل عملية متكررة" : "عملية متكررة جديدة", [seg, amount, catWrap, day, note, activeChk, save]);
}
async function removeRecurring(r) {
  try { await deleteItem(state.uid, "recurring", r.id); toastUndo("حُذفت العملية المتكررة", () => setItem(state.uid, "recurring", r.id, stripMeta(r))); }
  catch (e) { showSaveError(e); }
}

// --- عملية (دخل/مصروف) ---
function openTxForm(existing) {
  let kind = existing ? existing.kind : "expense";
  if (kind !== "income" && kind !== "expense") kind = "expense"; // التلقائي يُعدّل بالحذف فقط

  const seg = el("div", { class: "seg" }, [
    el("button", { text: "مصروف", dataset: { k: "expense" } }),
    el("button", { text: "دخل", dataset: { k: "income" } }),
  ]);
  const catWrap = el("div", { class: "field" }, [el("label", { text: "الفئة" })]);
  function refreshSeg() {
    seg.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.k === kind));
    catWrap.querySelectorAll("select").forEach((x) => x.remove());
    catWrap.append(catSelect(kind, existing?.category));
  }
  seg.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { kind = b.dataset.k; refreshSeg(); }));
  refreshSeg();

  const amount = fieldInput("المبلغ", { id: "f_amt", inputmode: "decimal", value: existing ? existing.amount : "", placeholder: "0" });
  const date = fieldInput("التاريخ", { id: "f_date", type: "date", value: existing ? existing.date : todayStr() });
  const note = fieldInput("ملاحظة (اختياري)", { id: "f_note", value: existing?.note || "" });

  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const a = parseAmount($("f_amt").value);
    if (isNaN(a) || a <= 0) return toast("أدخل مبلغاً صحيحاً.", "err");
    const data = { kind, amount: a, category: $("f_cat").value, date: $("f_date").value || todayStr(), note: $("f_note").value.trim() };
    save.disabled = true;
    try {
      if (existing) await updateItem(state.uid, "tx", existing.id, data);
      else await addItem(state.uid, "tx", data);
      closeModal();
      // انتقل إلى شهر العملية حتى تظهر فوراً بعد الحفظ
      const savedMonth = monthKey(data.date);
      const moved = savedMonth !== state.month;
      state.month = savedMonth;
      render();
      toast(moved ? `تم الحفظ في ${monthLabel(savedMonth)} ✓` : "تم الحفظ ✓", "ok");
    } catch (e) { save.disabled = false; showSaveError(e); }
  }});

  openSheet(existing ? "تعديل عملية" : "عملية جديدة", [seg, amount, catWrap, date, note, save]);
}

function openTxActions(t) {
  const auto = !!t.auto;
  const body = [
    el("p", { class: "muted small", text: auto ? "هذه عملية تلقائية مرتبطة بهدف/دين. حذفها يعيد الرصيد." : "" }),
    el("div", { class: "btns" }, [
      auto ? null : el("button", { class: "btn sec", text: "تعديل", onclick: () => openTxForm(t) }),
      el("button", { class: "btn danger", text: "حذف", onclick: () => removeTx(t) }),
    ].filter(Boolean)),
  ];
  openSheet("عملية", body, { modal: true });
}
function stripMeta(o) { const { id, createdAt, updatedAt, ...rest } = o; return rest; }
async function removeTx(t) {
  closeModal();
  try {
    if (t.auto && t.link) await deleteTxReversing(state.uid, t);
    else await deleteItem(state.uid, "tx", t.id);
    toastUndo("تم حذف العملية", () => restoreTx(state.uid, t));
  } catch (e) { showSaveError(e); }
}

// --- ميزانية ---
function openBudgetForm(existing) {
  const sel = catSelect("expense", existing?.category);
  sel.id = "b_cat";
  const limit = fieldInput("الحد الشهري", { id: "b_lim", inputmode: "decimal", value: existing ? existing.limit : "", placeholder: "0" });
  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const lim = parseAmount($("b_lim").value);
    if (isNaN(lim) || lim <= 0) return toast("أدخل حداً صحيحاً.", "err");
    const data = { category: $("b_cat").value, limit: lim };
    try {
      if (existing) await updateItem(state.uid, "budgets", existing.id, data);
      else await addItem(state.uid, "budgets", data);
      closeModal(); toast("تم الحفظ ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});
  openSheet(existing ? "تعديل حد" : "حد شهري لفئة", [el("div", { class: "field" }, [el("label", { text: "الفئة" }), sel]), limit, save]);
}
async function removeBudget(b) { try { await deleteItem(state.uid, "budgets", b.id); toastUndo(`حُذف حد «${b.category}»`, () => setItem(state.uid, "budgets", b.id, stripMeta(b))); } catch (e) { showSaveError(e); } }

// --- أهداف ---
function openGoalForm(existing) {
  const name = fieldInput("اسم الهدف", { id: "g_name", value: existing?.name || "", placeholder: "مثال: سفر" });
  const target = fieldInput("المبلغ المستهدف", { id: "g_tgt", inputmode: "decimal", value: existing ? existing.target : "", placeholder: "0" });
  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const nm = $("g_name").value.trim(); const tg = parseAmount($("g_tgt").value);
    if (!nm) return toast("أدخل اسم الهدف.", "err");
    if (isNaN(tg) || tg <= 0) return toast("أدخل مبلغاً مستهدفاً صحيحاً.", "err");
    try {
      if (existing) await updateItem(state.uid, "goals", existing.id, { name: nm, target: tg });
      else await addItem(state.uid, "goals", { name: nm, target: tg, saved: 0 });
      closeModal(); toast("تم الحفظ ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});
  openSheet(existing ? "تعديل هدف" : "هدف ادخار جديد", [name, target, save]);
}
async function removeGoal(g) { try { await deleteItem(state.uid, "goals", g.id); toastUndo(`حُذف هدف «${g.name}»`, () => setItem(state.uid, "goals", g.id, stripMeta(g))); } catch (e) { showSaveError(e); } }
function openDepositForm(g) {
  const amount = fieldInput("مبلغ الإيداع", { id: "d_amt", inputmode: "decimal", placeholder: "0" });
  const date = fieldInput("التاريخ", { id: "d_date", type: "date", value: todayStr() });
  const save = el("button", { class: "btn", text: "إيداع", onclick: async () => {
    const a = parseAmount($("d_amt").value);
    if (isNaN(a) || a <= 0) return toast("أدخل مبلغاً صحيحاً.", "err");
    try {
      await depositToGoal(state.uid, g.id, { amount: a, category: g.name, date: $("d_date").value || todayStr(), note: "" });
      closeModal(); toast("تم الإيداع ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});
  openSheet(`إيداع في «${g.name}»`, [amount, date, save]);
}

// --- ديون ---
function openDebtForm(existing) {
  const name = fieldInput("اسم الدين / الجهة", { id: "dt_name", value: existing?.name || "", placeholder: "مثال: قرض" });
  const total = fieldInput("إجمالي الدين", { id: "dt_tot", inputmode: "decimal", value: existing ? existing.total : "", placeholder: "0" });
  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const nm = $("dt_name").value.trim(); const tg = parseAmount($("dt_tot").value);
    if (!nm) return toast("أدخل اسم الدين.", "err");
    if (isNaN(tg) || tg <= 0) return toast("أدخل إجمالي الدين.", "err");
    try {
      if (existing) await updateItem(state.uid, "debts", existing.id, { name: nm, total: tg });
      else await addItem(state.uid, "debts", { name: nm, total: tg, paid: 0 });
      closeModal(); toast("تم الحفظ ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});
  openSheet(existing ? "تعديل دين" : "دين جديد", [name, total, save]);
}
async function removeDebt(d) { try { await deleteItem(state.uid, "debts", d.id); toastUndo(`حُذف دين «${d.name}»`, () => setItem(state.uid, "debts", d.id, stripMeta(d))); } catch (e) { showSaveError(e); } }
function openPayForm(d) {
  const amount = fieldInput("مبلغ التسديد", { id: "p_amt", inputmode: "decimal", placeholder: "0" });
  const date = fieldInput("التاريخ", { id: "p_date", type: "date", value: todayStr() });
  const save = el("button", { class: "btn", text: "تسديد", onclick: async () => {
    const a = parseAmount($("p_amt").value);
    if (isNaN(a) || a <= 0) return toast("أدخل مبلغاً صحيحاً.", "err");
    try {
      await payDebt(state.uid, d.id, { amount: a, category: d.name, date: $("p_date").value || todayStr(), note: "" });
      closeModal(); toast("تم التسديد ✓", "ok");
    } catch (e) { showSaveError(e); }
  }});
  openSheet(`تسديد «${d.name}»`, [amount, date, save]);
}

function showSaveError(e) {
  console.error(e);
  if (e.code === "permission-denied") toast("فشل الحفظ: لا تملك صلاحية. تأكد من نشر قواعد Firestore.", "err");
  else toast("فشل الحفظ: " + (e.message || e.code || "خطأ غير معروف"), "err");
}

// =============================================================
//  العملة
// =============================================================
async function changeCurrency(cur) {
  state.currency = cur;
  try { await writeMeta(state.uid, "settings", { currency: cur }); render(); }
  catch (e) { showSaveError(e); }
}

// =============================================================
//  النسخ الاحتياطي (تصدير/استيراد)
// =============================================================
function cleanForExport(arr) {
  return arr.map((x) => { const { id, createdAt, updatedAt, ...rest } = x; return { id, ...rest }; });
}
function exportBackup() {
  const data = {
    app: "ma7fazti", version: 2, exportedAt: new Date().toISOString(), cur: state.currency,
    tx: cleanForExport(state.tx), budgets: cleanForExport(state.budgets),
    goals: cleanForExport(state.goals), debts: cleanForExport(state.debts),
    recurring: cleanForExport(state.recurring), cheques: cleanForExport(state.cheques),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `mahfazti-backup-${todayStr()}.json` });
  document.body.append(a); a.click(); a.remove();
  toast("تم تصدير النسخة ✓", "ok");
}
function importBackupPrompt() {
  const inp = el("input", { type: "file", accept: "application/json,.json" });
  inp.addEventListener("change", async () => {
    const file = inp.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!(await confirmDialog("سيُدمج محتوى الملف مع بياناتك الحالية (دون حذف الموجود). متابعة؟", { okText: "استيراد", danger: false }))) return;
      await importData(data, "imp");
      toast("تم الاستيراد ✓", "ok");
    } catch (e) { showSaveError(e); toast("ملف غير صالح.", "err"); }
  });
  inp.click();
}

// =============================================================
//  استيراد/نقل البيانات (يقبل الصيغة القديمة والجديدة) — idempotent
// =============================================================
function mapLegacyTx(t, i) {
  let kind = t.kind || t.type || "expense";
  if (kind === "in") kind = "income"; if (kind === "out") kind = "expense";
  if (!["income", "expense", "saving", "debtpay"].includes(kind)) kind = "expense";
  return {
    kind, amount: Number(parseAmount(t.amount ?? t.value ?? t.sum)) || 0,
    category: t.category || t.cat || "", date: (t.date || todayStr()).slice(0, 10),
    note: t.note || t.desc || t.description || "",
    link: t.link || null, auto: !!t.auto,
    _srcId: t.id != null ? String(t.id) : "i" + i,
  };
}
async function importData(data, tag) {
  // استخرج الحقول من أي صيغة
  const tx = data.tx || [];
  const budgets = Array.isArray(data.budgets) ? data.budgets
    : (data.budgets && typeof data.budgets === "object")
      ? Object.entries(data.budgets).map(([category, limit]) => ({ category, limit })) : [];
  const goals = data.goals || [];
  const debts = data.debts || [];
  const cur = data.cur || data.currency;

  if (cur && CUR_LIST.some(([v]) => v === cur)) { state.currency = cur; await writeMeta(state.uid, "settings", { currency: cur }); }

  // معرّفات ثابتة تمنع التكرار عند إعادة النقل
  for (let i = 0; i < tx.length; i++) {
    const m = mapLegacyTx(tx[i], i);
    const id = `${tag}_tx_${m._srcId}`; delete m._srcId;
    await setItem(state.uid, "tx", id, m);
  }
  for (let i = 0; i < budgets.length; i++) {
    const b = budgets[i];
    await setItem(state.uid, "budgets", `${tag}_bud_${b.id ?? b.category ?? i}`, { category: b.category || "أخرى", limit: Number(parseAmount(b.limit)) || 0 });
  }
  for (let i = 0; i < goals.length; i++) {
    const g = goals[i];
    await setItem(state.uid, "goals", `${tag}_goal_${g.id ?? i}`, { name: g.name || "هدف", target: Number(parseAmount(g.target ?? g.goal)) || 0, saved: Number(parseAmount(g.saved ?? g.current)) || 0 });
  }
  for (let i = 0; i < debts.length; i++) {
    const d = debts[i];
    await setItem(state.uid, "debts", `${tag}_debt_${d.id ?? i}`, { name: d.name || "دين", total: Number(parseAmount(d.total ?? d.amount)) || 0, paid: Number(parseAmount(d.paid)) || 0 });
  }
  const recurring = Array.isArray(data.recurring) ? data.recurring : [];
  for (let i = 0; i < recurring.length; i++) {
    const r = recurring[i];
    let day = parseInt(parseAmount(r.day), 10) || 1; day = Math.min(28, Math.max(1, day));
    await setItem(state.uid, "recurring", `${tag}_rec_${r.id ?? i}`, {
      kind: r.kind === "income" ? "income" : "expense",
      amount: Number(parseAmount(r.amount)) || 0, category: r.category || "أخرى",
      day, note: r.note || "", active: r.active !== false, startMonth: r.startMonth || monthKey(todayStr()),
    });
  }
  const cheques = Array.isArray(data.cheques) ? data.cheques : [];
  for (let i = 0; i < cheques.length; i++) {
    const c = cheques[i];
    const status = ["pending", "cleared", "bounced"].includes(c.status) ? c.status : "pending";
    await setItem(state.uid, "cheques", `${tag}_chq_${c.id ?? i}`, {
      dir: c.dir === "out" ? "out" : "in", amount: Number(parseAmount(c.amount)) || 0,
      party: c.party || "", due: (c.due || todayStr()).slice(0, 10), status,
      number: c.number || "", bank: c.bank || "", note: c.note || "",
    });
  }
}

// --- النقل التلقائي مرة واحدة بعد أول دخول ---
async function runMigration(uid) {
  let flag;
  try { flag = await readMeta(uid, "migrated"); } catch (e) { console.warn("migration meta read failed", e); return; }
  if (flag && flag.v2done) return; // تمّ من قبل

  // المصدر المحلي
  let localData = null;
  try { const raw = localStorage.getItem(LEGACY_KEY); if (raw) localData = JSON.parse(raw); } catch {}

  // المصدر السحابي القديم (users/{uid} حقل json نصّي)
  let cloudData = null;
  try {
    const legacy = await readLegacyDoc(uid);
    if (legacy && typeof legacy.json === "string") cloudData = JSON.parse(legacy.json);
    else if (legacy && legacy.json && typeof legacy.json === "object") cloudData = legacy.json;
  } catch (e) { console.warn("legacy cloud read failed", e); }

  if (!localData && !cloudData) {
    try { await writeMeta(uid, "migrated", { v2done: true, at: Date.now(), source: "none" }); } catch {}
    return;
  }

  // تعارض: الجهاز والسحابة مختلفان → اسأل المستخدم
  let chosen = [];
  if (localData && cloudData && JSON.stringify(localData) !== JSON.stringify(cloudData)) {
    const pick = await askMigrationChoice();
    if (pick === "cancel") return; // نسأل لاحقاً، لا نعلّم كمنتهٍ
    if (pick === "local") chosen = [["local", localData]];
    else if (pick === "cloud") chosen = [["cloud", cloudData]];
    else chosen = [["local", localData], ["cloud", cloudData]]; // كلاهما
  } else {
    if (localData) chosen.push(["local", localData]);
    if (cloudData) chosen.push(["cloud", cloudData]);
  }

  try {
    for (const [tag, d] of chosen) await importData(d, "mig_" + tag);
    await writeMeta(uid, "migrated", { v2done: true, at: Date.now(), source: chosen.map((c) => c[0]).join("+") });
    toast("تم نقل بياناتك القديمة بنجاح ✓ (النسخة المحلية لم تُحذف)", "ok");
  } catch (e) {
    console.error("migration failed", e);
    toast("تعذّر نقل البيانات القديمة الآن. لم نحذف الأصل، وسنحاول لاحقاً.", "err");
  }
}
function askMigrationChoice() {
  return new Promise((resolve) => {
    const body = [
      el("p", { class: "muted small", text: "وجدنا بيانات قديمة مختلفة على الجهاز وفي السحابة. أيّها تريد نقلها؟" }),
      el("div", { style: "display:flex;flex-direction:column;gap:8px;margin-top:10px" }, [
        el("button", { class: "btn", text: "بيانات الجهاز", onclick: () => { closeModal(); resolve("local"); } }),
        el("button", { class: "btn sec", text: "بيانات السحابة", onclick: () => { closeModal(); resolve("cloud"); } }),
        el("button", { class: "btn sec", text: "دمج الاثنين", onclick: () => { closeModal(); resolve("both"); } }),
        el("button", { class: "btn ghost", text: "لاحقاً", onclick: () => { closeModal(); resolve("cancel"); } }),
      ]),
    ];
    openSheet("نقل البيانات القديمة", body, { modal: true });
  });
}

// =============================================================
//  قفل التطبيق (PIN + بصمة/وجه) — قفل للواجهة على هذا الجهاز
// =============================================================
function getLock() { try { return JSON.parse(localStorage.getItem(LOCK_KEY) || "null"); } catch { return null; } }
function setLock(obj) { try { obj ? localStorage.setItem(LOCK_KEY, JSON.stringify(obj)) : localStorage.removeItem(LOCK_KEY); } catch {} }
function lockEnabled() { const l = getLock(); return !!(l && l.enabled); }
function pinDigits(s) { return normalizeDigits(s).replace(/\D/g, ""); }
function randomHex(n = 16) { const u = new Uint8Array(n); crypto.getRandomValues(u); return [...u].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64urlFromBuf(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function bufFromB64url(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
function webauthnSupported() { return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create); }

function setPinFlow(isChange) {
  const p1 = fieldInput("رمز القفل (4 إلى 8 أرقام)", { id: "lk1", type: "password", inputmode: "numeric" });
  const p2 = fieldInput("تأكيد الرمز", { id: "lk2", type: "password", inputmode: "numeric" });
  const save = el("button", { class: "btn", text: "حفظ", onclick: async () => {
    const v1 = pinDigits($("lk1").value), v2 = pinDigits($("lk2").value);
    if (!/^\d{4,8}$/.test(v1)) return toast("أدخل من 4 إلى 8 أرقام.", "err");
    if (v1 !== v2) return toast("الرمزان غير متطابقين.", "err");
    const salt = randomHex(); const hash = await sha256Hex(v1 + salt);
    const prev = getLock() || {};
    setLock({ enabled: true, salt, hash, idleMin: prev.idleMin ?? 1, bioCredId: prev.bioCredId || null });
    state.unlocked = true; closeModal(); toast("تم تفعيل القفل ✓", "ok"); render();
  }});
  openSheet(isChange ? "تغيير رمز القفل" : "تعيين رمز القفل", [
    el("p", { class: "muted small", text: "قفل للواجهة على هذا الجهاز فقط. احفظ الرمز جيداً؛ إن نسيته تحتاج لمسح بيانات الموقع لإعادة الضبط (بياناتك تبقى في السحابة)." }),
    p1, p2, save,
  ]);
}
function disableLock() {
  const lk = getLock(); if (!lk) return;
  const pin = fieldInput("أدخل الرمز الحالي", { id: "lkd", type: "password", inputmode: "numeric" });
  const save = el("button", { class: "btn danger", text: "إيقاف القفل", onclick: async () => {
    const h = await sha256Hex(pinDigits($("lkd").value) + lk.salt);
    if (h !== lk.hash) return toast("الرمز غير صحيح.", "err");
    setLock(null); closeModal(); toast("تم إيقاف القفل ✓", "ok"); render();
  }});
  openSheet("إيقاف القفل", [pin, save]);
}
async function enableBiometric() {
  const lk = getLock(); if (!lk || !lk.enabled) return toast("فعّل القفل بالرمز أولاً.", "err");
  if (!webauthnSupported()) return toast("جهازك لا يدعم فتح البصمة عبر المتصفح.", "err");
  try {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "محفظتي", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: (state.user && state.user.email) || "user", displayName: "محفظتي" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
      timeout: 60000, attestation: "none",
    }});
    setLock({ ...lk, bioCredId: b64urlFromBuf(cred.rawId) });
    toast("تم تفعيل الفتح بالبصمة/الوجه ✓", "ok"); render();
  } catch (e) { console.warn(e); toast("تعذّر تفعيل البصمة: " + (e.message || e.name || ""), "err"); }
}
function disableBio() { const lk = getLock(); if (lk) { setLock({ ...lk, bioCredId: null }); toast("أُلغي الفتح بالبصمة", "ok"); render(); } }
async function bioUnlock(ov, cleanup) {
  const lk = getLock(); if (!lk || !lk.bioCredId) return;
  try {
    await navigator.credentials.get({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: bufFromB64url(lk.bioCredId) }],
      userVerification: "required", timeout: 60000, rpId: location.hostname,
    }});
    if (cleanup) cleanup(); state.unlocked = true; ov.remove();
  } catch (e) { console.warn("bio", e); }
}
function showLockOverlay() {
  if ($("lockView")) return;
  const lk = getLock();
  let buf = "";
  const dots = el("div", { class: "pin-dots" });
  const msg = el("p", { class: "lock-msg small" });
  const box = el("div", { class: "lock-box glass" });
  const renderDots = () => {
    dots.innerHTML = "";
    const n = Math.max(4, buf.length);
    for (let i = 0; i < n; i++) dots.append(el("span", { class: "d" + (i < buf.length ? " on" : "") }));
  };
  const press = (d) => { if (buf.length < 8) { buf += d; msg.textContent = ""; renderDots(); } };
  const back = () => { buf = buf.slice(0, -1); renderDots(); };
  const submit = async () => {
    if (buf.length < 4) { msg.textContent = "أدخل الرمز"; return; }
    const h = await sha256Hex(buf + lk.salt);
    if (h === lk.hash) { cleanup(); state.unlocked = true; ov.remove(); }
    else { msg.textContent = "الرمز غير صحيح"; box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake"); buf = ""; renderDots(); }
  };
  const onKey = (e) => {
    if (e.key >= "0" && e.key <= "9") press(e.key);
    else if (e.key === "Backspace") back();
    else if (e.key === "Enter") submit();
  };
  document.addEventListener("keydown", onKey);
  const cleanup = () => document.removeEventListener("keydown", onKey);

  const keypad = el("div", { class: "keypad" });
  for (let i = 1; i <= 9; i++) keypad.append(el("button", { class: "key", text: nf(i), onclick: () => press(String(i)) }));
  keypad.append(lk.bioCredId
    ? el("button", { class: "key fn", onclick: () => bioUnlock(ov, cleanup) }, [fingerprintIcon()])
    : el("span", { class: "key ghostkey" }));
  keypad.append(el("button", { class: "key", text: nf(0), onclick: () => press("0") }));
  keypad.append(el("button", { class: "key fn", onclick: back }, [backspaceIcon()]));

  box.append(
    el("div", { class: "lock-logo" }, [brandMark(46)]),
    el("h2", { class: "lock-title", text: "محفظتي" }),
    el("p", { class: "muted small", style: "text-align:center; margin:0", text: "أدخل رمز القفل" }),
    dots, msg, keypad,
    el("button", { class: "btn", text: "فتح", onclick: submit }),
  );
  renderDots();
  const ov = el("div", { id: "lockView", class: "lock-ov" }, [box]);
  document.body.append(ov);
  if (lk.bioCredId) setTimeout(() => bioUnlock(ov, cleanup), 400);
}
function maybeLock() { if (lockEnabled() && !state.unlocked) showLockOverlay(); }

// =============================================================
//  التنقّل + الإقلاع
// =============================================================
function setupNav() {
  document.querySelectorAll(".tabbar button").forEach((b) =>
    b.addEventListener("click", () => { state.tab = b.dataset.tab; render(); }));
  $("fab").addEventListener("click", () => openTxForm());
}

function showAuth() {
  $("authView").classList.remove("hidden");
  $("appView").classList.add("hidden");
}
function showApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  maybeLock();
}

function boot() {
  // طبّق المظهر فوراً قبل كل شيء (من آخر اختيار محفوظ محلياً)
  try { applyTheme(localStorage.getItem(THEME_KEY) || "light"); } catch {}
  setupAuthUI();
  setupNav();
  // إعادة القفل عند العودة للتطبيق بعد غياب
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { state._lockHiddenAt = Date.now(); return; }
    const lk = getLock();
    if (lk && lk.enabled && state._lockHiddenAt) {
      const idleMs = (lk.idleMin ?? 1) * 60000;
      if (Date.now() - state._lockHiddenAt >= idleMs) { state.unlocked = false; if (state.uid) maybeLock(); }
    }
  });
  if (!isConfigured) { showAuth(); return; }

  watchAuth(async (user) => {
    if (user) {
      state.uid = user.uid; state.user = user; state.month = monthKey();
      state._postedRecurring = false; state._notifiedBudget = new Set(); state._notifiedBills = new Set();
      showApp(); render();
      startSubscriptions(user.uid);
      runMigration(user.uid);
    } else {
      stopSubscriptions();
      state.uid = null; state.user = null;
      state.tx = []; state.budgets = []; state.goals = []; state.debts = []; state.recurring = []; state.cheques = [];
      showAuth();
    }
  });
}

// تسجيل عامل الخدمة (PWA) + تحديث تلقائي عند توفّر نسخة جديدة
if ("serviceWorker" in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return; refreshing = true; location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then((reg) => { try { reg.update(); } catch {} })
      .catch((e) => console.warn("SW failed", e));
  });
}

boot();
