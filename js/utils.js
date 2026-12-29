// =============================================================
//  دوال نقية (بلا واجهة) — قابلة للاختبار بمعزل
// =============================================================

// تحويل الأرقام العربية/الفارسية إلى إنجليزية + توحيد الفواصل
export function normalizeDigits(s) {
  if (s == null) return "";
  const ar = "٠١٢٣٤٥٦٧٨٩", fa = "۰۱۲۳۴۵۶۷۸۹";
  return String(s)
    .replace(/[٠-٩]/g, (d) => ar.indexOf(d))
    .replace(/[۰-۹]/g, (d) => fa.indexOf(d))
    .replace(/[٫]/g, ".")
    .replace(/[،]/g, ",");
}

// قراءة مبلغ من نص (يقبل عربي/إنجليزي، فاصلة أو نقطة)
export function parseAmount(raw) {
  let s = normalizeDigits(raw).trim();
  s = s.replace(/[^\d.,-]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.replace(/,/g, "");   // الفاصلة = آلاف
  else if (s.includes(",")) s = s.replace(/,/g, ".");                // الفاصلة = عشري
  const n = parseFloat(s);
  return isNaN(n) ? NaN : n;
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
export function toArabicDigits(s) { return String(s).replace(/[0-9]/g, (d) => AR_DIGITS[+d]); }
export function fmtNum(n, numerals = "en") { const s = String(n); return numerals === "ar" ? toArabicDigits(s) : s; }

// رقم مجمّع بخانتين عشريتين بلا رمز عملة (يحترم الأرقام العربية)
export function fmtNumber(n, numerals = "en") {
  const s = (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return numerals === "ar" ? toArabicDigits(s) : s;
}
export function fmtMoneyS(symbol, n, numerals = "en") {
  return `${symbol} ${fmtNumber(n, numerals)}`;
}

export function todayStr(d = new Date()) {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function monthKey(dateStr) { return (dateStr || todayStr()).slice(0, 7); }
export function addMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("ar", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
}

// حساب ملخص الشهر من قائمة عمليات
export function summaryOf(list) {
  let income = 0, expense = 0, saving = 0;
  for (const t of list) {
    const a = Number(t.amount) || 0;
    if (t.kind === "income") income += a;
    else if (t.kind === "saving") saving += a;
    else expense += a; // expense + debtpay
  }
  return { income, expense, saving, remaining: income - expense - saving };
}
export function spentByCategoryOf(list, cat) {
  return list
    .filter((t) => t.kind === "expense" && t.category === cat)
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);
}

// عدد أيام الشهر ym = "YYYY-MM"
export function daysInMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

// العمليات المتكررة المستحقّة حتى تاريخ اليوم (تعيد قائمة بما يجب إضافته)
// تُضيف الأشهر الفائتة، وتُضيف الشهر الحالي فقط إذا حلّ يوم الاستحقاق.
export function recurringDue(recList, nowDate = todayStr(), maxBackfill = 24) {
  const nowMonth = monthKey(nowDate);
  const out = [];
  for (const r of recList || []) {
    if (r.active === false) continue;
    const kind = r.kind === "income" ? "income" : "expense";
    let m = r.lastPosted ? addMonth(r.lastPosted, 1) : (r.startMonth || nowMonth);
    let count = 0;
    while (m <= nowMonth && count < maxBackfill) {
      const day = Math.min(Math.max(1, Number(r.day) || 1), daysInMonth(m));
      const date = `${m}-${String(day).padStart(2, "0")}`;
      if (date > nowDate) break; // لم يحن موعده بعد في الشهر الحالي
      out.push({ recId: r.id, month: m, date, tx: {
        kind, amount: Number(r.amount) || 0, category: r.category || "",
        date, note: r.note || "", recurring: true,
      }});
      m = addMonth(m, 1); count++;
    }
  }
  return out;
}

// العمليات المتكررة القادمة قريباً (للتذكير قبل الاستحقاق)
export function recurringUpcoming(recList, nowDate = todayStr(), leadDays = 3) {
  const nowMonth = monthKey(nowDate);
  const today = new Date(nowDate + "T00:00:00");
  const out = [];
  for (const r of recList || []) {
    if (r.active === false) continue;
    if (r.lastPosted && r.lastPosted >= nowMonth) continue; // سُجّل هذا الشهر
    const day = Math.min(Math.max(1, Number(r.day) || 1), daysInMonth(nowMonth));
    const date = `${nowMonth}-${String(day).padStart(2, "0")}`;
    if (date < nowDate) continue; // فات ولم يُسجّل (سيُسجّل تلقائياً)
    const diff = Math.round((new Date(date + "T00:00:00") - today) / 86400000);
    if (diff >= 0 && diff <= leadDays) out.push({ rec: r, date, daysLeft: diff });
  }
  return out;
}
