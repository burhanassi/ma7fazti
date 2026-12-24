// اختبار دوال الحسابات وقراءة الأرقام العربية
import { parseAmount, fmtMoneyS, summaryOf, spentByCategoryOf, monthKey, addMonth } from "../js/utils.js";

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

console.log(`\nالنتيجة: ${pass} ناجح، ${fail} فاشل`);
process.exit(fail ? 1 : 0);
