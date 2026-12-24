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

export function fmtMoneyS(symbol, n) {
  const v = Number(n) || 0;
  const s = v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${symbol} ${s}`;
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
