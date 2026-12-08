// 构建「书目索引」：只抓书页（标题/作者/标签/简介/封面），不碰正文。
// 用途：让在线书源有几千本的目录 + 标签筛选，体积只有几百 KB。
// 用法：node scripts/build-catalog.mjs [--limit 1200] [--start 1]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'catalog');
const FILE = path.join(OUT, 'catalog.json');
const SITE = 'https://www.linovelib.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? Number(argv[i + 1]) : d;
};
const LIMIT = arg('limit', 1200);
const START = arg('start', 1);
const CONC = Math.max(1, Math.min(8, arg('conc', 1)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let hits429 = 0;
// 客户端在 429 时会写这个标记；抓书脚本看到就让路，别和用户抢额度
const FLAG = path.join(os.tmpdir(), 'beatrice-source-throttle.json');
const ACTIVE = path.join(os.tmpdir(), 'beatrice-source-active.json');
// 自适应间隔：429 多就放慢，连续顺利就慢慢加速
let gap = arg('gap', 1200) || 1200;

async function yieldToClient() {
  // 1) 客户端刚碰到 429：等它 cool down
  try {
    const f = JSON.parse(fs.readFileSync(FLAG, 'utf8'));
    const wait = Number(f.until || 0) - Date.now();
    if (wait > 0 && wait < 120000) {
      console.log(`[catalog] 客户端在用源站，让路 ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  } catch {
    /* 没有标记 */
  }
  // 2) 客户端最近 90 秒内有取书动作：说明人在看书，先别抢
  try {
    const a = JSON.parse(fs.readFileSync(ACTIVE, 'utf8'));
    const idle = Date.now() - Number(a.at || 0);
    if (idle < 90000) {
      console.log(`[catalog] 检测到阅读中（${Math.round(idle / 1000)}s 前有请求），暂停 45s`);
      await sleep(45000);
      return yieldToClient();
    }
  } catch {
    /* 没有心跳 */
  }
}

async function get(url, tries = 5) {
  let last;
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, referer: `${SITE}/`, 'accept-language': 'zh-CN,zh;q=0.9' },
        signal: AbortSignal.timeout(20000),
      });
      if (res.status === 200) return Buffer.from(await res.arrayBuffer()).toString('utf8');
      last = new Error(`HTTP ${res.status}`);
      if (res.status === 429) {
        hits429 += 1;
        await sleep(2000 + Math.random() * 2000);
      } else if (res.status !== 503) break;
      else await sleep(800);
    } catch (e) {
      last = e;
    }
    await sleep(400 * (i + 1));
  }
  throw last;
}

function metaOf(html) {
  const one = (p) => {
    const a = html.match(new RegExp(`<meta property="${p}" content="([^"]*)"`));
    if (a) return a[1];
    const b = html.match(new RegExp(`<meta property="${p}" content='([^']*)'`));
    return b ? b[1] : '';
  };
  return {
    title: one('og:novel:book_name').trim(),
    author: one('og:novel:author').trim(),
    tags: one('og:novel:tags').trim().split(/\s+/).filter(Boolean),
    category: one('og:novel:category').trim(),
    status: one('og:novel:status').trim(),
    updated: one('og:novel:update_time').trim(),
    cover: one('og:image').trim(),
    intro: one('og:description').replace(/^.*?内容简介：/s, '').trim().slice(0, 400),
  };
}

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { version: 1, updatedAt: 0, books: [] };
  }
}

function save(data) {
  fs.mkdirSync(OUT, { recursive: true });
  data.updatedAt = Date.now();
  data.count = data.books.length;
  fs.writeFileSync(FILE, JSON.stringify(data), 'utf8');
}

const data = load();
const seen = new Set(data.books.map((b) => String(b.id)));

console.log(`[catalog] 已有 ${seen.size} 本`);
const xml = await get(`${SITE}/sitemap.xml`);
const ids = [...xml.matchAll(/<loc>[^<]*\/novel\/(\d+)\.html<\/loc>/g)].map((m) => m[1]);
const unique = [...new Set(ids)].map(Number).sort((a, b) => a - b).filter((n) => n >= START);
console.log(`[catalog] sitemap ${unique.length} 个作品号，本次最多抓 ${LIMIT} 本`);

const todo = unique.filter((id) => !seen.has(String(id))).slice(0, LIMIT);
console.log(`[catalog] 待抓 ${todo.length} 本，并发 ${CONC}`);

let added = 0;
let failed = 0;
let cursor = 0;
const t0 = Date.now();

async function worker() {
  for (;;) {
    const i = cursor;
    cursor += 1;
    if (i >= todo.length) return;
    const id = todo[i];
    await yieldToClient();
    const before429 = hits429;
    try {
      const html = await get(`${SITE}/novel/${id}.html`);
      const m = metaOf(html);
      if (!m.title) {
        failed += 1;
      } else {
        data.books.push({
          id: String(id),
          title: m.title,
          author: m.author,
          tags: m.tags,
          category: m.category,
          status: m.status,
          updated: m.updated,
          cover: m.cover,
          intro: m.intro,
        });
        seen.add(String(id));
        added += 1;
        if (added % 25 === 0) {
          save(data);
          const per = (Date.now() - t0) / 1000 / added;
          console.log(
            `[catalog] +${added}/${todo.length} 共 ${data.books.length} 本 · ${per.toFixed(2)}s/本 · 间隔 ${Math.round(gap)}ms · 429×${hits429}`,
          );
        }
      }
    } catch (e) {
      failed += 1;
      if (failed % 10 === 0) console.log(`[catalog] 失败 ${failed}（最近：${e.message}）`);
      await sleep(1500);
    }
    // 自适应：这一本吃到 429 → 放慢；连续 40 本顺畅 → 稍微加速
    if (hits429 > before429) gap = Math.min(6000, Math.round(gap * 1.7));
    else if (added % 40 === 0) gap = Math.max(900, Math.round(gap * 0.9));
    await sleep(gap + Math.random() * 300);
  }
}

await Promise.all(Array.from({ length: CONC }, () => worker()));
save(data);
console.log(
  `[catalog] done +${added} 失败 ${failed} 总 ${data.books.length} 用时 ${((Date.now() - t0) / 60000).toFixed(1)}min 429×${hits429}`,
);
