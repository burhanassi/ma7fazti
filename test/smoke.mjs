// اختبار متصفح سريع: تحميل الصفحة بعرض 390px ورصد أخطاء الكونسول
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };

const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    const file = join(ROOT, normalize(p));
    const data = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end("not found"); }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));

await page.goto(base + "/index.html", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

let pass = 0, fail = 0;
const check = (name, ok) => { console.log(`  ${ok ? "✓" : "✗"} ${name}`); ok ? pass++ : fail++; };

const authVisible = await page.isVisible("#authView");
check("شاشة الدخول ظاهرة", authVisible);
const title = await page.textContent("#authView h1");
check("العنوان «محفظتي»", (title || "").includes("محفظتي"));
const dir = await page.getAttribute("html", "dir");
check("اتجاه الصفحة RTL", dir === "rtl");
// إعدادات Firebase مضبوطة الآن ⇒ لا لافتة إعداد، وزر الدخول مفعّل
const bannerVisible = await page.isVisible(".banner");
check("لا لافتة إعداد (firebaseConfig مضبوط)", !bannerVisible);
const submitDisabled = await page.getAttribute("#authSubmit", "disabled");
check("زر الدخول مفعّل", submitDisabled === null);

// تبويب «حساب جديد» يعمل
await page.click('#authTabs button[data-at="register"]');
const submitText = await page.textContent("#authSubmit");
check("التبديل إلى «حساب جديد»", (submitText || "").includes("إنشاء"));

// أخطاء كونسول غير متوقعة؟ (نتجاهل أخطاء الشبكة الخاصة بـ Firebase لعدم الإعداد)
const unexpected = errors.filter((e) => !/firebase|firestore|gstatic|installations|api-key|apiKey/i.test(e));
check("لا أخطاء JavaScript غير متوقعة", unexpected.length === 0);
if (unexpected.length) console.log("    أخطاء:", unexpected);

await page.screenshot({ path: "test/screenshot-auth-390.png" });
console.log(`\nلقطة الشاشة: test/screenshot-auth-390.png`);
console.log(`النتيجة: ${pass} ناجح، ${fail} فاشل`);

await browser.close();
server.close();
process.exit(fail ? 1 : 0);
