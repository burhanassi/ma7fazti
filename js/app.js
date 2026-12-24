// =============================================================
//  محفظتي — منطق التطبيق
// =============================================================
import {
  isConfigured, watchAuth, login, register, resetPassword, logout, arabicAuthError,
  addItem, updateItem, deleteItem, setItem, subscribe,
  depositToGoal, payDebt, deleteTxReversing,
  readLegacyDoc, readMeta, writeMeta,
} from "./firebase.js";
import {
  parseAmount, fmtMoneyS, todayStr, monthKey, addMonth, monthLabel,
  summaryOf, spentByCategoryOf,
} from "./utils.js";

// ---------- أدوات مساعدة ----------
const $ = (id) => document.getElementById(id);
const LEGACY_KEY = "my-finance-v1";
const fmtMoney = (n) => fmtMoneyS(state.currency, n);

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

// ---------- الحالة ----------
const state = {
  uid: null, user: null, currency: "₪", month: monthKey(),
  tx: [], budgets: [], goals: [], debts: [],
  tab: "home",
  sync: { tx: {}, budgets: {}, goals: {}, debts: {}, meta: {} },
  unsub: [],
};

// =============================================================
//  التنبيهات والنوافذ
// =============================================================
function toast(msg, kind = "") {
  const t = el("div", { class: `toast ${kind}`, text: msg });
  $("toastRoot").append(t);
  setTimeout(() => t.remove(), kind === "err" ? 5000 : 2800);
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
  const cols = ["tx", "budgets", "goals", "debts", "meta"];
  for (const name of cols) {
    const u = subscribe(uid, name,
      (items, meta) => {
        state.sync[name] = meta;
        if (name === "meta") {
          const s = items.find((x) => x.id === "settings");
          if (s && s.currency) state.currency = s.currency;
        } else {
          state[name] = items;
        }
        updateSyncBadge();
        render();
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
//  حسابات الملخص
// =============================================================
function txOfMonth(ym) { return state.tx.filter((t) => monthKey(t.date) === ym); }
function summary(ym) { return summaryOf(txOfMonth(ym)); }
function spentByCategory(ym, cat) { return spentByCategoryOf(txOfMonth(ym), cat); }

// =============================================================
//  الرسم (render)
// =============================================================
const TITLES = { home: "محفظتي", tx: "العمليات", budgets: "الميزانيات", goals: "أهداف وديون", settings: "الإعدادات" };
function render() {
  if (!state.uid) return;
  $("screenTitle").textContent = TITLES[state.tab];
  $("fab").classList.toggle("hidden", !(state.tab === "home" || state.tab === "tx"));
  document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === state.tab));
  document.querySelectorAll(".scr").forEach((s) => s.classList.add("hidden"));
  const scr = $("scr-" + state.tab);
  scr.classList.remove("hidden");
  ({ home: renderHome, tx: renderTx, budgets: renderBudgets, goals: renderGoals, settings: renderSettings }[state.tab])(scr);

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
    if (pct >= 1) alerts.push(el("div", { class: "alert over", text: `⚠️ تجاوزت ميزانية «${b.category}»: ${fmtMoney(spent)} من ${fmtMoney(limit)}` }));
    else if (pct >= 0.8) alerts.push(el("div", { class: "alert warn", text: `🔔 اقتربت من حد «${b.category}»: ${Math.round(pct * 100)}%` }));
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
  const icon = isIncome ? "➕" : isSaving ? "🏦" : isDebt ? "💳" : "➖";
  const title = isSaving ? ("إيداع ادخار" + (t.category ? " — " + t.category : ""))
              : isDebt ? ("تسديد دين" + (t.category ? " — " + t.category : ""))
              : (t.category || "بدون فئة");
  const sub = [t.date, t.note].filter(Boolean).join(" · ");
  const amtCls = isIncome ? "plus" : "minus";
  const sign = isIncome ? "+" : "−";
  const row = el("div", { class: "item" }, [
    el("div", { class: "tag", text: icon }),
    el("div", { class: "mid" }, [
      el("div", { class: "t" }, [title, t.auto ? el("span", { class: "pill auto", text: "تلقائي", style: "margin-inline-start:6px" }) : null]),
      sub ? el("div", { class: "s", text: sub }) : null,
    ]),
    el("div", { class: `amt ${amtCls}`, text: `${sign} ${fmtMoney(t.amount).replace(state.currency + " ", "")}` }),
  ]);
  row.addEventListener("click", () => openTxActions(t));
  return row;
}

function renderTx(scr) {
  scr.innerHTML = "";
  scr.append(monthNav());
  const list = txOfMonth(state.month).slice().sort(sortTx);
  const card = el("div", { class: "card" }, [el("h3", { text: `العمليات (${list.length})` })]);
  card.append(list.length ? el("div", { class: "list" }, list.map(txRow)) : el("div", { class: "empty", text: "لا عمليات في هذا الشهر. اضغط «＋ عملية»." }));
  scr.append(card);
}

function renderBudgets(scr) {
  scr.innerHTML = "";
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
      pct >= 1 ? el("div", { class: "alert over", text: "⚠️ تجاوزت الحد الشهري" })
        : pct >= 0.8 ? el("div", { class: "alert warn", text: "🔔 اقتربت من الحد (80%+)" }) : null,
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

function renderSettings(scr) {
  scr.innerHTML = "";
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
  // النسخ الاحتياطي
  scr.append(el("div", { class: "card" }, [
    el("h3", { text: "نسخة احتياطية" }),
    el("div", { class: "btns" }, [
      el("button", { class: "btn sec", text: "⬇️ تصدير JSON", onclick: exportBackup }),
      el("button", { class: "btn sec", text: "⬆️ استيراد", onclick: importBackupPrompt }),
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
async function removeTx(t) {
  closeModal();
  if (!(await confirmDialog("حذف هذه العملية؟" + (t.auto ? " سيعاد الرصيد المرتبط." : "")))) return;
  try {
    if (t.auto && t.link) await deleteTxReversing(state.uid, t);
    else await deleteItem(state.uid, "tx", t.id);
    toast("تم الحذف ✓", "ok");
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
async function removeBudget(b) { if (await confirmDialog(`حذف حد «${b.category}»؟`)) { try { await deleteItem(state.uid, "budgets", b.id); toast("تم الحذف ✓", "ok"); } catch (e) { showSaveError(e); } } }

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
async function removeGoal(g) { if (await confirmDialog(`حذف هدف «${g.name}»؟ (تبقى عمليات الإيداع مسجّلة)`)) { try { await deleteItem(state.uid, "goals", g.id); toast("تم الحذف ✓", "ok"); } catch (e) { showSaveError(e); } } }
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
async function removeDebt(d) { if (await confirmDialog(`حذف دين «${d.name}»؟`)) { try { await deleteItem(state.uid, "debts", d.id); toast("تم الحذف ✓", "ok"); } catch (e) { showSaveError(e); } } }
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
}

function boot() {
  setupAuthUI();
  setupNav();
  if (!isConfigured) { showAuth(); return; }

  watchAuth(async (user) => {
    if (user) {
      state.uid = user.uid; state.user = user; state.month = monthKey();
      showApp(); render();
      startSubscriptions(user.uid);
      runMigration(user.uid);
    } else {
      stopSubscriptions();
      state.uid = null; state.user = null;
      state.tx = []; state.budgets = []; state.goals = []; state.debts = [];
      showAuth();
    }
  });
}

// تسجيل عامل الخدمة (PWA)
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("SW failed", e));
  });
}

boot();
