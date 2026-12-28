// اختبار قواعد Firestore عبر المحاكي (Emulator)
// صاحب البيانات يصل؛ مستخدم آخر وزائر غير مسجّل يُرفضان.
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  doc, setDoc, getDoc, deleteDoc, collection, getDocs,
} from "firebase/firestore";

const PROJECT_ID = "demo-ma7fazti";
let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); console.log("  ✓", name); passed++; }
  catch (e) { console.error("  ✗", name, "\n     ", e.message); failed++; }
}

const env = await initializeTestEnvironment({
  projectId: PROJECT_ID,
  firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
});

const ALICE = "alice";
const BOB = "bob";
const aliceDb = env.authenticatedContext(ALICE).firestore();
const bobDb = env.authenticatedContext(BOB).firestore();
const anonDb = env.unauthenticatedContext().firestore();

const goodTx = { kind: "expense", amount: 50, category: "طعام", date: "2026-12-24", note: "غداء" };

console.log("اختبار القواعد:");

await t("المالك ينشئ عملية صحيحة", () =>
  assertSucceeds(setDoc(doc(aliceDb, "users/alice/tx/t1"), goodTx)));

await t("المالك يقرأ عملياته", () =>
  assertSucceeds(getDocs(collection(aliceDb, "users/alice/tx"))));

await t("المالك يحذف عمليته", () =>
  assertSucceeds(deleteDoc(doc(aliceDb, "users/alice/tx/t1"))));

await t("مستخدم آخر لا يقرأ بيانات غيره (مرفوض)", () =>
  assertFails(getDoc(doc(bobDb, "users/alice/tx/t1"))));

await t("مستخدم آخر لا يكتب في بيانات غيره (مرفوض)", () =>
  assertFails(setDoc(doc(bobDb, "users/alice/tx/t2"), goodTx)));

await t("زائر غير مسجّل لا يقرأ (مرفوض)", () =>
  assertFails(getDoc(doc(anonDb, "users/alice/tx/t1"))));

await t("زائر غير مسجّل لا يكتب (مرفوض)", () =>
  assertFails(setDoc(doc(anonDb, "users/alice/tx/t3"), goodTx)));

await t("رفض عملية بنوع غير صالح", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/tx/bad1"), { ...goodTx, kind: "foo" })));

await t("رفض عملية بمبلغ نصّي", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/tx/bad2"), { ...goodTx, amount: "خمسون" })));

await t("رفض مبلغ سالب", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/tx/bad3"), { ...goodTx, amount: -10 })));

await t("المالك يحفظ العملة في meta/settings", () =>
  assertSucceeds(setDoc(doc(aliceDb, "users/alice/meta/settings"), { currency: "₪" })));

await t("رفض حقل غير معروف في meta", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/meta/settings"), { hacker: true })));

await t("المالك ينشئ هدفاً صحيحاً", () =>
  assertSucceeds(setDoc(doc(aliceDb, "users/alice/goals/g1"), { name: "سفر", target: 1000, saved: 0 })));

await t("رفض هدف بهدف نصّي", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/goals/g2"), { name: "سفر", target: "ألف", saved: 0 })));

await t("رفض الوصول إلى مجموعة غير معرّفة", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/secret/x"), { a: 1 })));

await t("المالك ينشئ عملية متكررة صحيحة", () =>
  assertSucceeds(setDoc(doc(aliceDb, "users/alice/recurring/r1"),
    { kind: "expense", amount: 500, category: "إيجار", day: 25, note: "", active: true })));

await t("رفض عملية متكررة بيوم خارج النطاق", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/recurring/r2"),
    { kind: "expense", amount: 500, category: "إيجار", day: 31, note: "" })));

await t("مستخدم آخر لا يصل للعمليات المتكررة (مرفوض)", () =>
  assertFails(setDoc(doc(bobDb, "users/alice/recurring/r3"),
    { kind: "expense", amount: 500, category: "إيجار", day: 5 })));

await t("المالك يحفظ المظهر والأرقام في meta", () =>
  assertSucceeds(setDoc(doc(aliceDb, "users/alice/meta/settings"),
    { currency: "₪", theme: "light", numerals: "ar", notify: true })));

await t("المالك ينشئ شيكاً صحيحاً", () =>
  assertSucceeds(setDoc(doc(aliceDb, "users/alice/cheques/c1"),
    { dir: "in", amount: 1500, party: "شركة", due: "2027-01-15", status: "pending", number: "123", bank: "بنك" })));

await t("رفض شيك باتجاه غير صالح", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/cheques/c2"),
    { dir: "both", amount: 100, party: "س", due: "2027-01-01", status: "pending" })));

await t("رفض شيك بحالة غير صالحة", () =>
  assertFails(setDoc(doc(aliceDb, "users/alice/cheques/c3"),
    { dir: "out", amount: 100, party: "س", due: "2027-01-01", status: "hacked" })));

await t("مستخدم آخر لا يصل لشيكات غيره (مرفوض)", () =>
  assertFails(setDoc(doc(bobDb, "users/alice/cheques/c4"),
    { dir: "in", amount: 100, party: "س", due: "2027-01-01", status: "pending" })));

await env.cleanup();
console.log(`\nالنتيجة: ${passed} ناجح، ${failed} فاشل`);
process.exit(failed ? 1 : 0);
