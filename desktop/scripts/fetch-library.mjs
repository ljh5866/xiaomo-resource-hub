// 轻小说书库抓取器（构建期使用，不随客户端发布）
// 用法：
//   node scripts/fetch-library.mjs discover [--limit 140]
//   node scripts/fetch-library.mjs fetch --ids 1,2044,2890 [--force]
//
// 数据落盘：desktop/books/<id>/{meta.json,cover.jpg,c0.txt…} + desktop/books/index.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'books');
const SITE = 'https://www.linovelib.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// 全局限速：实测单并发 + 450ms 间隔（≈0.38 req/s）连续 20 次无 429；
// 2 并发 + 90ms 会触发限流。需要更快可以开多个进程分区抓（多出口更稳）。
const CONCURRENCY = Math.max(1, Number(process.env.FETCH_CONCURRENCY || 1));
const GAP_MS = Math.max(0, Number(process.env.FETCH_GAP_MS || 450));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (buf) => {
  const utf8 = buf.toString('utf8');
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad > 3) {
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
};

async function get(url, tries = 6) {
  let last;
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, referer: `${SITE}/`, 'accept-language': 'zh-CN,zh;q=0.9' },
        signal: AbortSignal.timeout(25000),
      });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.status === 200) return { text: decode(buf), buf };
      last = new Error(`HTTP ${res.status}`);
      if (res.status !== 429 && res.status !== 503 && res.status !== 502) break;
      if (res.status === 429) await sleep(3500 + Math.random() * 2500);
    } catch (e) {
      last = e;
    }
    await sleep(600 * (i + 1) + Math.random() * 400);
  }
  throw last;
}

async function pool(items, worker, concurrency = CONCURRENCY) {
  const out = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      try {
        out[i] = await worker(items[i], i);
      } catch (e) {
        out[i] = null;
        console.warn(`[warn] ${String(e.message || e)} @ ${i}`);
      }
      await sleep(GAP_MS + Math.random() * 120);
    }
  });
  await Promise.all(runners);
  return out;
}

const metaOf = (html) => {
  const one = (prop) => {
    const a = html.match(new RegExp(`<meta property="${prop}" content="([^"]*)"`));
    if (a) return a[1];
    const b = html.match(new RegExp(`<meta property="${prop}" content='([^']*)'`));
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
    intro: one('og:description').replace(/^.*?内容简介：/s, '').trim(),
  };
};

/** 目录页：卷 + 章 */
function parseCatalog(html, id) {
  const volumes = [];
  const chunks = html.split(/<div class="volume clearfix"/).slice(1);
  const reChapter = new RegExp(`<a href="/novel/${id}/(\\d+)\\.html"[^>]*>([^<]*)</a>`, 'g');
  for (const chunk of chunks) {
    const vt = chunk.match(/<h2 class="v-line">[\s\S]*?>([^<]*)<\/h2>/);
    const title = vt ? vt[1].trim() : '';
    const chapters = [...chunk.matchAll(reChapter)]
      .map((m) => ({ cid: m[1], title: m[2].trim() }))
      .filter((c) => c.title);
    if (chapters.length) volumes.push({ title, chapters });
  }
  if (!volumes.length) {
    const chapters = [...html.matchAll(reChapter)].map((m) => ({ cid: m[1], title: m[2].trim() })).filter((c) => c.title);
    if (chapters.length) volumes.push({ title: '', chapters });
  }
  return volumes;
}

const NOISE =
  /linovelib|哔哩轻小说|哩哔|bilinovel|readpai|请记住本站|最新网址|最新章节|手机版|本章未完|请收藏|加入书签|投推荐票|上一章|下一章|目录|字体|背景|双击|滚动|快捷键|www\.|http|adsbygoogle|googlesyndication|window\.ads/i;

function htmlToText(html) {
  const start = html.indexOf('id="TextContent"');
  if (start < 0) return '';
  let i = html.indexOf('>', start) + 1;
  let depth = 1;
  const body = [];
  while (i < html.length && depth > 0) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    body.push(html.slice(i, lt));
    if (html.startsWith('<div', lt)) {
      depth += 1;
      i = html.indexOf('>', lt) + 1;
    } else if (html.startsWith('</div', lt)) {
      depth -= 1;
      i = html.indexOf('>', lt) + 1;
    } else if (html.startsWith('<script', lt) || html.startsWith('<style', lt)) {
      // 广告脚本经常被塞在正文容器里：整段跳过，别当正文
      const tag = html.startsWith('<script', lt) ? '</script' : '</style';
      const end = html.indexOf(tag, lt);
      i = end < 0 ? html.length : html.indexOf('>', end) + 1;
    } else if (html.startsWith('<br', lt)) {
      body.push('\n');
      i = html.indexOf('>', lt) + 1;
    } else if (html.startsWith('</p', lt)) {
      body.push('\n');
      i = html.indexOf('>', lt) + 1;
    } else if (html.startsWith('<img', lt)) {
      i = html.indexOf('>', lt) + 1;
    } else {
      i = html.indexOf('>', lt) + 1;
      if (i <= 0) break;
    }
  }
  const text = body
    .join('')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, '')
    .replace(/[ \t\u3000]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !NOISE.test(l))
    .join('\n');
  return text;
}

function readIndex() {
  const p = path.join(OUT, 'index.json');
  if (!fs.existsSync(p)) return { version: 1, books: [] };
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { version: 1, books: [] };
  }
}

function writeIndex(index) {
  index.generatedAt = new Date().toISOString();
  index.books.sort((a, b) => Number(a.id) - Number(b.id));
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2), 'utf8');
}

async function discover(limit) {
  fs.mkdirSync(OUT, { recursive: true });
  const home = await get(`${SITE}/`);
  const ids = [];
  for (const m of home.text.matchAll(/href="\/novel\/(\d+)\.html"[^>]*>([^<]{1,60})</g)) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  const picked = ids.slice(0, limit);
  console.log(`[discover] homepage ids ${ids.length}, probing ${picked.length}`);
  const rows = await pool(picked, async (id) => {
    try {
      const page = await get(`${SITE}/novel/${id}.html`);
      const meta = metaOf(page.text);
      return { id, ...meta };
    } catch (e) {
      return { id, error: String(e.message || e) };
    }
  });
  const good = rows.filter((r) => !r.error && r.title);
  fs.writeFileSync(path.join(OUT, 'candidates.json'), JSON.stringify(good, null, 2), 'utf8');
  for (const r of good) {
    console.log(`${r.id}\t${r.title}\t${r.author}\t${r.tags.join('/')}\t${r.status}`);
  }
  console.log(`[discover] ok ${good.length}`);
}

async function fetchBooks(ids, force) {
  fs.mkdirSync(OUT, { recursive: true });
  const index = readIndex();
  for (const id of ids) {
    try {
    const dir = path.join(OUT, id);
    const metaPath = path.join(dir, 'meta.json');
    if (!force && fs.existsSync(metaPath)) {
      console.log(`[skip] ${id} 已存在`);
      continue;
    }
    const t0 = Date.now();
    const page = await get(`${SITE}/novel/${id}.html`);
    const meta = metaOf(page.text);
    if (!meta.title) {
      console.log(`[fail] ${id} 无书名`);
      continue;
    }
    const cat = await get(`${SITE}/novel/${id}/catalog`);
    const volumes = parseCatalog(cat.text, id);
    const flat = [];
    volumes.forEach((v, vi) => {
      v.chapters.forEach((c) => flat.push({ ...c, vol: vi, volTitle: v.title }));
    });
    console.log(`[book] ${id} ${meta.title} 卷 ${volumes.length} 章 ${flat.length}`);

    const texts = await pool(flat, async (c) => {
      const r = await get(`${SITE}/novel/${id}/${c.cid}.html`);
      return htmlToText(r.text);
    });

    fs.mkdirSync(dir, { recursive: true });
    const chapters = [];
    let chars = 0;
    flat.forEach((c, i) => {
      const text = texts[i] || '';
      if (text.length < 30) return;
      const file = `c${chapters.length}.txt`;
      fs.writeFileSync(path.join(dir, file), text, 'utf8');
      chapters.push({ title: c.title, file, chars: text.length, vol: c.vol });
      chars += text.length;
    });
    if (!chapters.length) {
      console.log(`[fail] ${id} 没有可用章节`);
      continue;
    }
    if (meta.cover) {
      try {
        const cov = await get(meta.cover);
        fs.writeFileSync(path.join(dir, 'cover.jpg'), cov.buf);
      } catch {
        /* 封面失败不影响书架 */
      }
    }
    const bookMeta = {
      id,
      source: 'linovelib',
      url: `${SITE}/novel/${id}.html`,
      title: meta.title,
      author: meta.author,
      tags: meta.tags,
      category: meta.category,
      status: meta.status,
      updated: meta.updated,
      intro: meta.intro,
      cover: fs.existsSync(path.join(dir, 'cover.jpg')) ? 'cover.jpg' : '',
      chapters,
      chars,
    };
    fs.writeFileSync(metaPath, JSON.stringify(bookMeta, null, 2), 'utf8');

    const entry = {
      id,
      source: 'linovelib',
      title: meta.title,
      author: meta.author,
      tags: meta.tags,
      category: meta.category,
      status: meta.status,
      updated: meta.updated,
      cover: bookMeta.cover,
      chapters: chapters.length,
      chars,
    };
    const at = index.books.findIndex((b) => b.id === id);
    if (at >= 0) index.books[at] = entry;
    else index.books.push(entry);
    writeIndex(index);
    console.log(`[done] ${id} ${meta.title} 章 ${chapters.length} 字 ${chars} 用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    } catch (e) {
      console.log(`[book-fail] ${id} ${String(e.message || e)}`);
    }
  }
  writeIndex(index);
  console.log('[index] books=' + index.books.length);
}

async function sizes(ids) {
  for (const id of ids) {
    try {
      const cat = await get(`${SITE}/novel/${id}/catalog`);
      const volumes = parseCatalog(cat.text, id);
      const n = volumes.reduce((s, v) => s + v.chapters.length, 0);
      console.log(`${id}\t卷 ${volumes.length}\t章 ${n}\t${volumes[0] ? volumes[0].title : ''}`);
    } catch (e) {
      console.log(`${id}\tERR ${String(e.message || e)}`);
    }
  }
}

const argv = process.argv.slice(2);
const cmd = argv[0];
if (cmd === 'sizes') {
  const ii = argv.indexOf('--ids');
  const ids = (ii > 0 ? argv[ii + 1] : '').split(',').map((s) => s.trim()).filter(Boolean);
  await sizes(ids);
} else if (cmd === 'discover') {
  const li = argv.indexOf('--limit');
  await discover(li > 0 ? Number(argv[li + 1]) : 140);
} else if (cmd === 'fetch') {
  const ii = argv.indexOf('--ids');
  const ids = (ii > 0 ? argv[ii + 1] : '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!ids.length) {
    console.error('缺少 --ids');
    process.exit(1);
  }
  await fetchBooks(ids, argv.includes('--force'));
} else {
  console.log('用法：discover [--limit N] | fetch --ids 1,2,3 [--force]');
}
