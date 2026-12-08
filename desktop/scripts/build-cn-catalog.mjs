// 构建国产小说书目（wodushu）：只抓分类列表页（54 本/页），不碰正文。
// 用法：node scripts/build-cn-catalog.mjs [--max-pages 60] [--cats xuanhuan,wuxia]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'catalog');
const FILE = path.join(OUT, 'cn.json');
const BASE = 'https://www.wodushu.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CATS = [
  ['xuanhuan', '玄幻'],
  ['wuxia', '武侠'],
  ['dushi', '都市'],
  ['lishi', '历史'],
  ['kehuan', '科幻'],
  ['youxi', '游戏'],
  ['nvsheng', '女生'],
  ['qita', '其他'],
];

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const MAX_PAGES = Number(arg('max-pages', 80));
const ONLY = arg('cats', '') ? String(arg('cats', '')).split(',') : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 4) {
  let last;
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, referer: `${BASE}/`, 'accept-language': 'zh-CN,zh;q=0.9' },
        signal: AbortSignal.timeout(20000),
      });
      if (res.status === 200) return Buffer.from(await res.arrayBuffer()).toString('utf8');
      last = new Error(`HTTP ${res.status}`);
      if (res.status === 404) break;
      await sleep(1500);
    } catch (e) {
      last = e;
      await sleep(1500);
    }
  }
  throw last;
}

function parse(html, catName) {
  const books = [];
  const seen = new Set();
  const re = /href="\/book\/(\d+)\/"[^>]*>([^<]{1,60})<\/a>/g;
  for (const m of html.matchAll(re)) {
    const id = m[1];
    const title = m[2].trim();
    if (!title || seen.has(id)) continue;
    seen.add(id);
    const at = m.index || 0;
    const back = html.slice(Math.max(0, at - 700), at);
    const fwd = html.slice(at, at + 900);
    const author = (back.match(/href="\/author\/[^"]+"[^>]*>([^<]{1,20})<\/a>/) || [])[1] || '';
    const img = (back.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    const intro = (fwd.match(/<dd>\s*<a[^>]*>([\s\S]{0,240}?)<\/a>/) || [])[1] || '';
    books.push({
      id,
      title,
      author: author.trim(),
      cover: /nocover/i.test(img) ? '' : img,
      intro: intro.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160),
      cat: catName,
    });
  }
  return books;
}

const map = new Map();
let pages = 0;
const t0 = Date.now();

for (const [slug, name] of CATS) {
  if (ONLY && !ONLY.includes(slug)) continue;
  for (const status of ['连载', '完结']) {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const url = status === '完结' ? `${BASE}/quanben/fenlei/${slug}/${page}/` : `${BASE}/fenlei/${slug}/${page}/`;
      let html = '';
      try {
        html = await get(url);
      } catch {
        break;
      }
      const books = parse(html, name);
      if (!books.length) break;
      let added = 0;
      for (const b of books) {
        if (map.has(b.id)) continue;
        map.set(b.id, { ...b, status });
        added += 1;
      }
      pages += 1;
      if (page % 10 === 0) {
        console.log(`[cn] ${name}/${status} 第 ${page} 页，累计 ${map.size} 本 · ${pages} 页 · ${((Date.now() - t0) / 1000 / pages).toFixed(2)}s/页`);
      }
      if (added === 0 && page > 3) break; // 整页都是重复 = 到底了
      await sleep(400 + Math.random() * 200);
    }
  }
  console.log(`[cn] ${name} 完成，累计 ${map.size} 本`);
}

const books = [...map.values()];
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(
  FILE,
  JSON.stringify({ version: 1, updatedAt: Date.now(), count: books.length, books }, null, 0),
  'utf8',
);
console.log(`[cn] done ${books.length} 本 · ${pages} 页 · ${((Date.now() - t0) / 60000).toFixed(1)}min`);
