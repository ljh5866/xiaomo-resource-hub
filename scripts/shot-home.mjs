// 首页（桌面端下载页）视觉验收
import fs from "node:fs";
import { BASE, launch } from "./lib/browser.mjs";

const OUT = ".shots";
fs.mkdirSync(OUT, { recursive: true });

const targets = [
  { name: "home-1440", w: 1440, h: 1000, full: true },
  { name: "home-375", w: 375, h: 812, full: true },
  { name: "home-fold-1440", w: 1440, h: 900, full: false },
];

const browser = await launch({});
const ctx = await browser.newContext({ deviceScaleFactor: 1 });
const report = [];

for (const t of targets) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: t.w, height: t.h });
  const res = await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 45000 });
  await page.waitForTimeout(900);
  const m = await page.evaluate(() => {
    const a = document.querySelector('a[href="/api/app/download"]');
    return {
      status: document.title,
      h1: document.querySelector("h1")?.textContent?.trim() ?? null,
      dlHref: a ? a.getAttribute("href") : null,
      imgs: [...document.images].map((i) => ({ src: i.getAttribute("src"), w: i.naturalWidth, h: i.naturalHeight })),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollW: document.documentElement.scrollWidth,
      sections: document.querySelectorAll("section").length,
    };
  });
  await page.screenshot({ path: `${OUT}/${t.name}.png`, fullPage: t.full });
  report.push({ name: t.name, status: res?.status(), ...m });
  await page.close();
}

console.log(JSON.stringify(report, null, 2));
await browser.close();
