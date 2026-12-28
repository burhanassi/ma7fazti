// =============================================================
//  طبقة الربط مع Firebase  (Auth + Firestore)
//  بدون خطوة build — نستورد مباشرة من روابط Firebase الرسمية.
// =============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  increment,
  serverTimestamp,
  onSnapshotsInSync,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { firebaseConfig } from "./firebase-config.js";

export const isConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.appId && firebaseConfig.messagingSenderId
);

let app = null;
let auth = null;
let db = null;

if (isConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  // نبقي المستخدم مسجّلاً على الجهاز
  setPersistence(auth, browserLocalPersistence).catch(() => {});
  // تفعيل الحفظ المحلي + المزامنة عند عودة الإنترنت (يعمل على عدة تبويبات)
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
}

export { auth, db, increment, serverTimestamp };

// ---------- رسائل الأخطاء بالعربية ----------
export function arabicAuthError(code) {
  const map = {
    "auth/invalid-email": "البريد الإلكتروني غير صحيح.",
    "auth/user-disabled": "هذا الحساب موقوف.",
    "auth/user-not-found": "لا يوجد حساب بهذا البريد.",
    "auth/wrong-password": "كلمة المرور غير صحيحة.",
    "auth/invalid-credential": "البريد أو كلمة المرور غير صحيحة.",
    "auth/email-already-in-use": "هذا البريد مستخدم بالفعل. جرّب تسجيل الدخول.",
    "auth/weak-password": "كلمة المرور ضعيفة (6 أحرف على الأقل).",
    "auth/missing-password": "أدخل كلمة المرور.",
    "auth/too-many-requests": "محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.",
    "auth/network-request-failed": "لا يوجد اتصال بالإنترنت.",
    "auth/configuration-not-found":
      "الدخول بالبريد غير مُفعّل في Firebase بعد. فعّله من: Authentication ⟵ Sign-in method ⟵ Email/Password.",
    "auth/operation-not-allowed":
      "طريقة الدخول هذه غير مُفعّلة في Firebase. فعّل Email/Password من Authentication.",
  };
  return map[code] || "حدث خطأ غير متوقع أثناء الدخول. حاول مرة أخرى.";
}

// ---------- المصادقة ----------
export function watchAuth(cb) {
  if (!auth) return () => {};
  return onAuthStateChanged(auth, cb);
}
export function login(email, password) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}
export function register(email, password) {
  return createUserWithEmailAndPassword(auth, email.trim(), password);
}
export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email.trim());
}
export function logout() {
  return signOut(auth);
}

// ---------- مراجع المسارات ----------
// كل البيانات تحت users/{uid}/{اسم المجموعة}/{id}
function colRef(uid, name) {
  return collection(db, "users", uid, name);
}
function itemRef(uid, name, id) {
  return doc(db, "users", uid, name, id);
}

// ---------- دوال CRUD المطلوبة ----------
export async function addItem(uid, name, data) {
  const ref = await addDoc(colRef(uid, name), {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

// إضافة بمعرّف محدّد (تُستخدم في النقل لمنع التكرار — idempotent)
export async function setItem(uid, name, id, data, { merge = false } = {}) {
  await setDoc(itemRef(uid, name, id), data, { merge });
  return id;
}

export async function listItems(uid, name) {
  const snap = await getDocs(colRef(uid, name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function updateItem(uid, name, id, data) {
  await updateDoc(itemRef(uid, name, id), { ...data, updatedAt: serverTimestamp() });
}

export async function deleteItem(uid, name, id) {
  await deleteDoc(itemRef(uid, name, id));
}

// اشتراك لحظي بمجموعة (للتحديث الفوري للواجهة) مع معلومات المزامنة
export function subscribe(uid, name, onData, onError) {
  return onSnapshot(
    colRef(uid, name),
    { includeMetadataChanges: true },
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(items, { pending: snap.metadata.hasPendingWrites, fromCache: snap.metadata.fromCache });
    },
    (err) => onError && onError(err)
  );
}

// ---------- عمليات ذرّية مرتبطة ----------
// إيداع في هدف: ينشئ عملية ادخار + يزيد رصيد الهدف معاً (يعمل دون إنترنت)
export async function depositToGoal(uid, goalId, tx) {
  const batch = writeBatch(db);
  const txDocRef = doc(colRef(uid, "tx"));
  batch.set(txDocRef, {
    ...tx,
    kind: "saving",
    link: { goalId },
    auto: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(itemRef(uid, "goals", goalId), { saved: increment(tx.amount), updatedAt: serverTimestamp() });
  await batch.commit();
  return txDocRef.id;
}

// تسديد دين: ينشئ عملية تسديد + يزيد المسدَّد من الدين معاً
export async function payDebt(uid, debtId, tx) {
  const batch = writeBatch(db);
  const txDocRef = doc(colRef(uid, "tx"));
  batch.set(txDocRef, {
    ...tx,
    kind: "debtpay",
    link: { debtId },
    auto: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(itemRef(uid, "debts", debtId), { paid: increment(tx.amount), updatedAt: serverTimestamp() });
  await batch.commit();
  return txDocRef.id;
}

// استرجاع عملية محذوفة (للتراجع) بنفس المعرّف؛ يعيد تطبيق أثر الربط ذرّياً
export async function restoreTx(uid, tx) {
  const { id, createdAt, updatedAt, ...fields } = tx;
  const batch = writeBatch(db);
  batch.set(itemRef(uid, "tx", id), { ...fields, updatedAt: serverTimestamp() });
  if (tx.link && tx.link.goalId) {
    batch.update(itemRef(uid, "goals", tx.link.goalId), { saved: increment(tx.amount), updatedAt: serverTimestamp() });
  }
  if (tx.link && tx.link.debtId) {
    batch.update(itemRef(uid, "debts", tx.link.debtId), { paid: increment(tx.amount), updatedAt: serverTimestamp() });
  }
  await batch.commit();
}

// حذف عملية؛ إن كانت مرتبطة بهدف/دين يعيد الرصيد ذرّياً
export async function deleteTxReversing(uid, tx) {
  const batch = writeBatch(db);
  batch.delete(itemRef(uid, "tx", tx.id));
  if (tx.link && tx.link.goalId) {
    batch.update(itemRef(uid, "goals", tx.link.goalId), { saved: increment(-tx.amount), updatedAt: serverTimestamp() });
  }
  if (tx.link && tx.link.debtId) {
    batch.update(itemRef(uid, "debts", tx.link.debtId), { paid: increment(-tx.amount), updatedAt: serverTimestamp() });
  }
  await batch.commit();
}

// ---------- الشيكات ----------
// تحصيل/دفع شيك: ينشئ عملية (دخل للوارد، مصروف للصادر) ويحدّث حالة الشيك معاً
export async function clearCheque(uid, cheque, txData) {
  const batch = writeBatch(db);
  const txRef = doc(colRef(uid, "tx"));
  batch.set(txRef, {
    ...txData,
    kind: cheque.dir === "in" ? "income" : "expense",
    category: "شيك",
    link: { chequeId: cheque.id },
    cheque: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(itemRef(uid, "cheques", cheque.id), { status: "cleared", txId: txRef.id, updatedAt: serverTimestamp() });
  await batch.commit();
}
// التراجع عن التحصيل: يحذف العملية المرتبطة ويعيد الشيك إلى معلّق
export async function unclearCheque(uid, cheque) {
  const batch = writeBatch(db);
  if (cheque.txId) batch.delete(itemRef(uid, "tx", cheque.txId));
  batch.update(itemRef(uid, "cheques", cheque.id), { status: "pending", txId: null, updatedAt: serverTimestamp() });
  await batch.commit();
}
// حذف شيك مع عمليته المرتبطة (إن وُجدت) معاً
export async function deleteChequeDeep(uid, cheque) {
  const batch = writeBatch(db);
  batch.delete(itemRef(uid, "cheques", cheque.id));
  if (cheque.txId) batch.delete(itemRef(uid, "tx", cheque.txId));
  await batch.commit();
}
// استرجاع شيك محذوف (وعمليته إن كانت) — للتراجع
export async function restoreCheque(uid, cheque, linkedTx) {
  const batch = writeBatch(db);
  const { id, createdAt, updatedAt, ...cf } = cheque;
  batch.set(itemRef(uid, "cheques", id), { ...cf, updatedAt: serverTimestamp() });
  if (linkedTx) {
    const { id: tid, createdAt: c1, updatedAt: u1, ...tf } = linkedTx;
    batch.set(itemRef(uid, "tx", tid), { ...tf, updatedAt: serverTimestamp() });
  }
  await batch.commit();
}

// ---------- للنقل من الهيكل القديم في Firestore ----------
export async function readLegacyDoc(uid) {
  // النسخة القديمة كانت تخزّن كل شيء في users/{uid} داخل حقل json كنص
  const snap = await getDoc(doc(db, "users", uid));
  if (snap.exists()) return snap.data();
  return null;
}
export async function readMeta(uid, id) {
  const snap = await getDoc(itemRef(uid, "meta", id));
  return snap.exists() ? snap.data() : null;
}
export async function writeMeta(uid, id, data) {
  await setDoc(itemRef(uid, "meta", id), data, { merge: true });
}

// مزامنة عامة: ينادى onIdle كلما استقرت الكتابات المعلّقة
export function watchSyncIdle(cb) {
  if (!db) return () => {};
  return onSnapshotsInSync(db, cb);
}
