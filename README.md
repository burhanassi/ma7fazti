# محفظتي 👛

موقع ويب عربي بسيط لإدارة المال (دخل، مصاريف، ادخار، ديون) — يعمل على الهاتف من المتصفح،
مبني بـ HTML/CSS/JavaScript خالص **دون أي خطوة build**، ويُنشر على GitHub Pages.
البيانات تُحفظ في حساب المستخدم على **Firebase (Auth + Firestore)** مع عمل دون إنترنت ومزامنة عند عودته.

## المزايا
- دخل ومصاريف: إضافة/تعديل/حذف (مبلغ، فئة، تاريخ، ملاحظة).
- تنقّل بين الأشهر وملخص: الدخل، المصاريف، الادخار، المتبقي.
- حد شهري لكل فئة مع تنبيه عند 80% وعند التجاوز.
- أهداف ادخار وديون مع نسبة تقدم؛ الإيداع/التسديد يسجّل عملية تلقائيًا، وحذفها يعيد الرصيد (عملية ذرّية).
- عملات: ₪ (الافتراضية)، JOD، $، € — تغيير العملة يغيّر الرمز فقط.
- يقبل الأرقام العربية والإنجليزية في خانات المبالغ.
- نسخة احتياطية JSON: تصدير واستعادة (يقبل النسخ القديمة).
- نقل بياناتك القديمة تلقائيًا مرة واحدة بعد أول دخول (من `localStorage` ومن الهيكل القديم في Firestore) دون فقد أو تكرار.
- **عمليات متكررة**: الراتب/الإيجار/الفواتير تُضاف تلقائياً كل شهر عند حلول يومها.
- **بحث وفلترة** العمليات حسب النوع والفئة والملاحظة وكل الأشهر.
- **تراجع بعد الحذف** (Undo) لأي عنصر لبضع ثوانٍ.
- **تقارير**: دائرة توزيع المصاريف، خط الدخل/المصاريف لآخر 6 أشهر، وملخّص سنوي مع أعلى الفئات.
- **إشعارات** عند تجاوز الميزانية وقرب موعد الفواتير (تظهر عند فتح التطبيق؛ الإشعار بالخلفية يحتاج خطة مدفوعة).
- **مظهر فاتح/داكن** وخيار إظهار الأرقام بالعربية (٠١٢٣).
- يعمل دون إنترنت ويمكن تثبيته على الشاشة الرئيسية (اختياري).

## البنية في Firestore
كل عنصر مستند مستقل حتى لا يمسح جهازٌ بيانات جهاز آخر:

```
users/{uid}/meta/settings      ← { currency }
users/{uid}/meta/migrated      ← علامة اكتمال النقل
users/{uid}/tx/{id}            ← عملية: { kind, amount, category, date, note, link?, auto? }
users/{uid}/budgets/{id}       ← { category, limit }
users/{uid}/goals/{id}         ← { name, target, saved }
users/{uid}/debts/{id}         ← { name, total, paid }
users/{uid}/recurring/{id}     ← { kind, amount, category, day, active, lastPosted }
```
`kind` ∈ `income | expense | saving | debtpay`.

## الملفات
| الملف | الوظيفة |
|------|---------|
| `index.html` | هيكل الصفحة |
| `css/styles.css` | التصميم (هاتف أولاً، RTL) |
| `js/app.js` | منطق الواجهة والشاشات |
| `js/firebase.js` | الربط مع Firebase (Auth + Firestore + العمليات الذرّية) |
| `js/firebase-config.js` | **قيم firebaseConfig — تُلصق هنا** (عامة وآمنة للنشر) |
| `js/utils.js` | دوال الأرقام والتواريخ والحسابات |
| `firestore.rules` | قواعد الأمان (كل مستخدم بياناته فقط) |
| `manifest.webmanifest`, `sw.js`, `icons/` | دعم العمل دون إنترنت والتثبيت |
| `test/` | اختبارات محلية (قواعد، حسابات، تكامل، متصفح) |

## الإعداد (مرة واحدة)
1. في Firebase Console ← **Authentication ← Sign-in method** فعّل **Email/Password**.
2. انسخ قيم `firebaseConfig` من **إعدادات المشروع ← عام ← تطبيقك على الويب** والصقها في `js/firebase-config.js`.
3. انشر قواعد الأمان (من جهاز مُسجَّل الدخول في Firebase CLI):
   ```
   firebase deploy --only firestore:rules
   ```

## النشر على GitHub Pages
`Settings ← Pages ← Build and deployment ← Source: Deploy from a branch ← Branch: main / root`.
الرابط: `https://<github-username>.github.io/ma7fazti/`.

## الاختبار المحلي (اختياري، للمطوّر)
> الموقع نفسه لا يحتاج npm. هذه الأدوات للاختبار فقط.
```
npm install
npm run test:rules                         # اختبار قواعد الأمان عبر المحاكي
node test/calc.test.mjs                     # اختبار الحسابات وقراءة الأرقام
npx firebase-tools@13 emulators:exec --only firestore --project demo-ma7fazti "node test/integration.test.mjs"
node test/smoke.mjs                         # اختبار المتصفح بعرض 390px
```

## الأمان
- القواعد مغلقة: لا يصل أحد إلا إلى بياناته، مع التحقق من أنواع الحقول. لا يوجد Test mode.
- لا توجد مفاتيح سرية ولا service account في الريبو. قيم `firebaseConfig` عامة وآمنة.
- كل نص يُدخله المستخدم يُعرض عبر `textContent` لمنع XSS.

## التثبيت على الهاتف (اختياري)
افتح الرابط في المتصفح ← قائمة المتصفح ← «إضافة إلى الشاشة الرئيسية».
