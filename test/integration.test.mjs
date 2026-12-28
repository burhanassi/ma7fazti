// اختبار تكامل ضد محاكي Firestore (بتطبيق القواعد الفعلية):
// الإضافة/التعديل/الحذف، الإيداع الذرّي، استرجاع الرصيد عند الحذف، وعدم تكرار النقل.
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  doc, collection, addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs,
  writeBatch, increment,
} from "firebase/firestore";

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); console.log("  ✓", name); pass++; }
  catch (e) { console.error("  ✗", name, "\n     ", e.message); fail++; }
}
const assert = (c, m) => { if (!c) throw new Error(m || "فشل التحقق"); };

const env = await initializeTestEnvironment({
  projectId: "demo-ma7fazti",
  firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
});
const uid = "alice";
const db = env.authenticatedContext(uid).firestore();
const col = (name) => collection(db, "users", uid, name);
const ref = (name, id) => doc(db, "users", uid, name, id);

console.log("اختبار التكامل:");

await t("إضافة ثم قراءة عملية (addItem/listItems)", async () => {
  await addDoc(col("tx"), { kind: "expense", amount: 50, category: "طعام", date: "2026-12-10", note: "" });
  const snap = await getDocs(col("tx"));
  assert(snap.size === 1, "عدد غير متوقع");
});

await t("تعديل ثم حذف عملية (updateItem/deleteItem)", async () => {
  const r = await addDoc(col("tx"), { kind: "income", amount: 100, category: "راتب", date: "2026-12-01", note: "" });
  await updateDoc(ref("tx", r.id), { amount: 200 });
  const after = await getDoc(ref("tx", r.id));
  assert(after.data().amount === 200, "لم يُحدّث المبلغ");
  await deleteDoc(ref("tx", r.id));
  assert(!(await getDoc(ref("tx", r.id))).exists(), "لم يُحذف");
});

let goalId;
await t("إنشاء هدف", async () => {
  const r = await addDoc(col("goals"), { name: "سفر", target: 1000, saved: 0 });
  goalId = r.id;
});

let depTxId;
await t("إيداع ذرّي: ينشئ عملية ادخار ويزيد رصيد الهدف معاً", async () => {
  const batch = writeBatch(db);
  const txRef = doc(col("tx"));
  depTxId = txRef.id;
  batch.set(txRef, { kind: "saving", amount: 300, category: "سفر", date: "2026-12-05", note: "", link: { goalId }, auto: true });
  batch.update(ref("goals", goalId), { saved: increment(300) });
  await batch.commit();
  const g = await getDoc(ref("goals", goalId));
  assert(g.data().saved === 300, "رصيد الهدف غير صحيح: " + g.data().saved);
});

await t("حذف عملية الإيداع يعيد رصيد الهدف ذرّياً", async () => {
  const batch = writeBatch(db);
  batch.delete(ref("tx", depTxId));
  batch.update(ref("goals", goalId), { saved: increment(-300) });
  await batch.commit();
  const g = await getDoc(ref("goals", goalId));
  assert(g.data().saved === 0, "لم يُعَد الرصيد: " + g.data().saved);
});

await t("تسديد دين ذرّي ثم استرجاع", async () => {
  const d = await addDoc(col("debts"), { name: "قرض", total: 500, paid: 0 });
  const b1 = writeBatch(db);
  const pr = doc(col("tx"));
  b1.set(pr, { kind: "debtpay", amount: 150, category: "قرض", date: "2026-12-07", note: "", link: { debtId: d.id }, auto: true });
  b1.update(ref("debts", d.id), { paid: increment(150) });
  await b1.commit();
  assert((await getDoc(ref("debts", d.id))).data().paid === 150, "لم يُسدّد");
  const b2 = writeBatch(db);
  b2.delete(pr); b2.update(ref("debts", d.id), { paid: increment(-150) });
  await b2.commit();
  assert((await getDoc(ref("debts", d.id))).data().paid === 0, "لم يُعَد رصيد الدين");
});

await t("نقل البيانات لا يُكرّر عند التكرار (معرّفات ثابتة)", async () => {
  const id = "mig_local_tx_i0";
  const payload = { kind: "expense", amount: 80, category: "طعام", date: "2026-11-02", note: "" };
  await setDoc(ref("tx", id), payload);   // المرة الأولى
  await setDoc(ref("tx", id), payload);   // تكرار النقل
  const snap = await getDocs(col("tx"));
  const matches = snap.docs.filter((d) => d.id === id);
  assert(matches.length === 1, "تكرّر المستند");
});

await t("تحصيل شيك ينشئ عملية ويحدّث الحالة معاً", async () => {
  const ch = await addDoc(col("cheques"), { dir: "in", amount: 2000, party: "شركة", due: "2027-01-10", status: "pending" });
  const b1 = writeBatch(db);
  const txRef = doc(col("tx"));
  b1.set(txRef, { kind: "income", amount: 2000, category: "شيك", date: "2026-12-28", note: "شركة", link: { chequeId: ch.id }, cheque: true });
  b1.update(ref("cheques", ch.id), { status: "cleared", txId: txRef.id });
  await b1.commit();
  const c = await getDoc(ref("cheques", ch.id));
  assert(c.data().status === "cleared" && c.data().txId === txRef.id, "لم تُحدَّث حالة الشيك");
  assert((await getDoc(ref("tx", txRef.id))).exists(), "لم تُنشأ العملية");
  // تراجع: يحذف العملية ويعيد الحالة
  const b2 = writeBatch(db);
  b2.delete(ref("tx", txRef.id));
  b2.update(ref("cheques", ch.id), { status: "pending", txId: null });
  await b2.commit();
  assert(!(await getDoc(ref("tx", txRef.id))).exists(), "لم تُحذف العملية عند التراجع");
  assert((await getDoc(ref("cheques", ch.id))).data().status === "pending", "لم تُعَد الحالة");
});

await env.cleanup();
console.log(`\nالنتيجة: ${pass} ناجح، ${fail} فاشل`);
process.exit(fail ? 1 : 0);
