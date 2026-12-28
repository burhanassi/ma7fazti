// معاينة شاشة الرئيسية بعيّنة بيانات (لمراجعة الهوية البصرية). الوسيط: مسار حفظ اللقطة.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";

const out = process.argv[2] || "test/preview.png";
const theme = process.argv[3] || "light";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };
const srv = http.createServer(async (rq, rs) => {
  try { let p = decodeURIComponent(rq.url.split("?")[0]); if (p === "/") p = "/index.html"; const d = await readFile(join(process.cwd(), normalize(p))); rs.writeHead(200, { "content-type": MIME[extname(p)] || "text/plain" }); rs.end(d); }
  catch { rs.writeHead(404); rs.end(); }
});
await new Promise((r) => srv.listen(0, r));
const port = srv.address().port;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.addInitScript((t) => localStorage.setItem("mahfazti-theme", t), theme);
await p.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "networkidle" });
await p.waitForTimeout(1200);
await p.evaluate(() => {
  document.getElementById("authView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");
  document.querySelectorAll(".scr").forEach((s) => s.classList.add("hidden"));
  const home = document.getElementById("scr-home");
  home.classList.remove("hidden");
  home.innerHTML = `
    <div class="card"><div class="monthnav">
      <button class="iconbtn">‹</button><div class="m">كانون الأول ٢٠٢٦</div><button class="iconbtn">›</button>
    </div></div>
    <div class="card"><div class="summary">
      <div class="stat income"><div class="lbl">الدخل</div><div class="val">₪ 3,000.00</div></div>
      <div class="stat expense"><div class="lbl">المصاريف</div><div class="val">₪ 800.00</div></div>
      <div class="stat saving"><div class="lbl">الادخار</div><div class="val">₪ 300.00</div></div>
      <div class="stat remain"><div class="lbl">المتبقي</div><div class="val">₪ 1,900.00</div></div>
    </div></div>
    <div class="card">
      <div class="row between"><h3>آخر العمليات</h3><button class="btn sm sec">الكل</button></div>
      <div class="list">
        <div class="item"><div class="tag" style="color:var(--red)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13V4"/><path d="m8 8 4-4 4 4"/><path d="M5 14v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg></div><div class="mid"><div class="t">طعام</div><div class="s">2026-12-10 · غداء</div></div><div class="amt minus">− 50.00</div></div>
        <div class="item"><div class="tag" style="color:var(--green)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v9"/><path d="m8 9 4 4 4-4"/><path d="M5 14v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg></div><div class="mid"><div class="t">راتب</div><div class="s">2026-12-01</div></div><div class="amt plus">+ 3,000.00</div></div>
        <div class="item"><div class="tag" style="color:var(--saving)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M16.5 12h1.5"/></svg></div><div class="mid"><div class="t">إيداع ادخار — سفر</div><div class="s">2026-12-05</div></div><div class="amt minus">− 300.00</div></div>
      </div>
    </div>`;
});
await p.waitForTimeout(400);
await p.screenshot({ path: out });
await b.close();
srv.close();
console.log("saved " + out);
