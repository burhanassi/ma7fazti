// اختبار دوال الحسابات وقراءة الأرقام العربية
import { parseAmount, fmtMoneyS, fmtNumber, summaryOf, spentByCategoryOf, monthKey, addMonth,
  toArabicDigits, recurringDue, recurringUpcoming } from "../js/utils.js";

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`  ${ok ? "✓" : "✗"} ${name}` + (ok ? "" : `  (نتج ${JSON.stringify(got)} ونتوقع ${JSON.stringify(want)})`));
  ok ? pass++ : fail++;
}

console.log("اختبار الأرقام:");
eq("أرقام إنجليزية", parseAmount("1500"), 1500);
eq("أرقام عربية", parseAmount("١٥٠٠"), 1500);
eq("عربي مع كسر", parseAmount("١٢٫٥"), 12.5);
eq("فاصلة عشرية", parseAmount("12,5"), 12.5);
eq("فواصل آلاف", parseAmount("1,234.50"), 1234.5);
eq("رمز عملة وفراغات", parseAmount(" ₪ ٢٥٠ "), 250);
eq("نص غير رقمي", Number.isNaN(parseAmount("abc")), true);

console.log("اختبار التنسيق:");
eq("تنسيق شيكل", fmtMoneyS("₪", 1234.5), "₪ 1,234.50");
eq("رقم بلا رمز", fmtNumber(1234.5), "1,234.50");
eq("رقم بلا رمز (عربي)", fmtNumber(1234.5, "ar"), "١,٢٣٤.٥٠");
eq("رقم صفر/غير صالح", fmtNumber(NaN), "0.00");
eq("تنسيق شيكل يساوي رمز+رقم", fmtMoneyS("₪", 980), "₪ " + fmtNumber(980));

console.log("اختبار الملخص:");
const tx = [
  { kind: "income", amount: 3000, category: "راتب", date: "2026-12-01" },
  { kind: "expense", amount: 500, category: "طعام", date: "2026-12-03" },
  { kind: "expense", amount: 200, category: "طعام", date: "2026-12-10" },
  { kind: "saving", amount: 300, category: "سفر", date: "2026-12-05" },
  { kind: "debtpay", amount: 100, category: "قرض", date: "2026-12-07" },
  { kind: "income", amount: 999, category: "هدية", date: "2026-11-20" }, // شهر آخر
];
const dec = tx.filter((t) => monthKey(t.date) === "2026-12");
eq("الدخل", summaryOf(dec).income, 3000);
eq("المصاريف (مصروف+دين)", summaryOf(dec).expense, 800);
eq("الادخار", summaryOf(dec).saving, 300);
eq("المتبقي", summaryOf(dec).remaining, 1900);
eq("إنفاق فئة طعام", spentByCategoryOf(dec, "طعام"), 700);

console.log("اختبار الأشهر:");
eq("الشهر التالي", addMonth("2026-12", 1), "2027-01");
eq("الشهر السابق", addMonth("2026-01", -1), "2025-12");

console.log("اختبار الأرقام العربية:");
eq("تحويل إلى عربي", toArabicDigits("2026-12"), "٢٠٢٦-١٢");
eq("تنسيق مبلغ عربي (الأرقام فقط تتحول)", fmtMoneyS("₪", 1234.5, "ar"), "₪ ١,٢٣٤.٥٠");

console.log("اختبار العمليات المتكررة:");
const recs = [
  { id: "a", kind: "income", amount: 3000, category: "راتب", day: 1, active: true, startMonth: "2026-10" },
  { id: "b", kind: "expense", amount: 500, category: "إيجار", day: 25, active: true, lastPosted: "2026-11" },
  { id: "c", kind: "expense", amount: 100, category: "نت", day: 20, active: false, startMonth: "2026-01" },
];
// اليوم = 2026-12-26: الراتب يُسجَّل من أكتوبر حتى ديسمبر (3)، الإيجار يوم 25 حان (1)، المتوقفة لا شيء
const due = recurringDue(recs, "2026-12-26");
eq("عدد العمليات المستحقة", due.length, 4);
eq("لا تُسجَّل المتوقفة", due.filter((d) => d.recId === "c").length, 0);
eq("الراتب 3 أشهر", due.filter((d) => d.recId === "a").length, 3);
eq("الإيجار شهر واحد", due.filter((d) => d.recId === "b").length, 1);
// لو اليوم قبل يوم الاستحقاق 25، لا يُسجَّل إيجار ديسمبر
const dueEarly = recurringDue([recs[1]], "2026-12-10");
eq("الإيجار لا يُسجَّل قبل يومه", dueEarly.length, 0);
// التذكير القادم خلال 3 أيام
const up = recurringUpcoming([{ id: "b", kind: "expense", amount: 500, category: "إيجار", day: 25, active: true, lastPosted: "2026-11" }], "2026-12-23", 3);
eq("تذكير فاتورة قادمة", up.length, 1);
eq("أيام متبقية", up[0].daysLeft, 2);

console.log(`\nالنتيجة: ${pass} ناجح، ${fail} فاشل`);
process.exit(fail ? 1 : 0);
