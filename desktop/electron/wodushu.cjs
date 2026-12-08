// 国产小说源：我的书城网（wodushu.com）
// 与 linovelib 同构：目录索引 + 按需取目录/正文 + 磁盘缓存，共用 httpGet（带冷却/让路）。
const fs = require('node:fs');
const path = require('node:path');
const { httpGet, markActive } = require('./booksource.cjs');

const BASE = 'https://www.wodushu.com';
const CATS = [
  { slug: 'xuanhuan', name: '玄幻' },
  { slug: 'wuxia', name: '武侠' },
  { slug: 'dushi', name: '都市' },
  { slug: 'lishi', name: '历史' },
  { slug: 'kehuan', name: '科幻' },
  { slug: 'youxi', name: '游戏' },
  { slug: 'nvsheng', name: '女生' },
  { slug: 'qita', name: '其他' },
];

let cacheDir = '';
let bundledCatalog = '';
let catalogCache = null;

const now = () => Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TTL = { book: 24 * 60 * 60 * 1000, toc: 24 * 60 * 60 * 1000, catalog: 24 * 60 * 60 * 1000 };

const NOISE =
  /请记住本站|手机版阅读网址|最新网址|章节错误|求书|加入书签|投推荐票|上一章|下一章|目录|字体|背景|双击|滚动|笔趣阁|www\.|http|adsbygoogle|googlesyndication|本章未完/i;

function readJson(file, ttl) {
  try {
    const st = fs.statSync(file);
    if (ttl && now() - st.mtimeMs > ttl) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');
  } catch {
    /* 缓存失败不影响功能 */
  }
}

function coverOf(url, id) {
  if (url && !/nocover/i.test(url)) return url;
  return '';
}

function parseList(html, cat) {
  const books = [];
  const re = /<div class="item">([\s\S]{0,1600}?)<\/div>\s*<\/div>/g;
  for (const m of html.matchAll(re)) {
    const block = m[1];
    const link = block.match(/href="\/book\/(\d+)\/"[^>]*>([^<]{1,60})<\/a>/);
    if (!link) continue;
    const id = link[1];
    const title = link[2].trim();
    if (!title) continue;
    const author = (block.match(/href="\/author\/[^"]+"[^>]*>([^<]{1,20})<\/a>/) || [])[1] || '';
    const img = (block.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    const intro = (block.match(/<dd>\s*<a[^>]*>([\s\S]{0,240}?)<\/a>/) || [])[1] || '';
    books.push({
      id,
      title,
      author: author.trim(),
      cover: coverOf(img, id),
      intro: intro.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160),
      cat: cat.name,
      catSlug: cat.slug,
    });
  }
  return books;
}

/** 只取「正文」目录块（id="chapter_list"），避开页面顶部倒序的「最新章节」块 */
function parseChapterList(html, id) {
  const start = html.indexOf('id="chapter_list"');
  const scope = start >= 0 ? html.slice(start, html.indexOf('</ul>', start) + 5) : html;
  const chapters = [];
  const re = new RegExp(`<a href="/read/${id}/(\\d+)\\.html"[^>]*>([^<]{1,60})</a>`, 'g');
  for (const m of scope.matchAll(re)) {
    const title = m[2].trim();
    if (!title || /^开始阅读$/.test(title)) continue;
    chapters.push({ cid: m[1], title });
  }
  // 同一个 cid 只留一条（跨页合并时也安全）
  const seen = new Set();
  return chapters.filter((c) => (seen.has(c.cid) ? false : (seen.add(c.cid), true)));
}

function parseBook(html, id) {
  const one = (re) => {
    const m = html.match(re);
    return m ? m[1].trim() : '';
  };
  const title = one(/<meta property="og:novel:book_name" content="([^"]*)"/) || one(/<title>\s*([^_]{1,40})_/);
  const author = one(/作者[：:]\s*(?:<[^>]+>\s*)?([^<]{1,24})</) || one(/og:novel:author" content="([^"]*)"/);
  const category = one(/类别[：:]\s*(?:<[^>]+>\s*)?([^<]{1,24})</);
  const status = one(/状态[：:]\s*(?:<[^>]+>\s*)?([^<]{1,12})</) || one(/og:novel:status" content="([^"]*)"/);
  const coverRaw = one(/<meta property="og:image" content="([^"]*)"/);
  const introRaw =
    one(/简介[：:]\s*([\s\S]{0,1200}?)(?:《[^》]{1,40}》最新章节|<div|<p class="chapter)/) || '';
  const chapters = parseChapterList(html, id);
  const pages = [...html.matchAll(new RegExp(`href="/book/${id}/(\\d+)/"`, 'g'))].map((m) => Number(m[1]));
  const pageCount = Math.max(1, ...pages.filter((n) => Number.isFinite(n) && n > 0), 1);
  return {
    id: String(id),
    source: 'wodushu',
    title,
    author,
    category,
    status,
    cover: coverOf(coverRaw, id),
    intro: introRaw.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    chapters,
    pageCount,
    at: now(),
  };
}

const source = {
  init(userData, bundled) {
    cacheDir = path.join(userData, 'cache', 'wodushu');
    bundledCatalog = bundled || '';
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
    } catch (e) {
      console.error('[wodushu] mkdir failed:', e.message);
    }
    catalogCache = null;
  },

  cats: () => CATS,

  /** 书目：内置 cn.json + 客户端补的 + 打开过的书 */
  catalog() {
    if (catalogCache) return catalogCache;
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
    } catch {
      /* 目录创建失败也要能返回内置书目 */
    }
    const map = new Map();
    const push = (b, origin) => {
      if (!b || !b.id || !b.title) return;
      const id = String(b.id);
      const prev = map.get(id) || {};
      const tags = new Set([...(prev.tags || []), ...(Array.isArray(b.tags) ? b.tags : [])]);
      if (b.cat) tags.add(b.cat);
      if (b.status) tags.add(b.status);
      map.set(id, {
        id,
        source: 'wodushu',
        title: b.title,
        author: b.author || prev.author || '',
        tags: [...tags].filter(Boolean),
        category: b.category || b.cat || prev.category || '',
        status: b.status || prev.status || '',
        updated: b.updated || prev.updated || '',
        cover: b.cover || prev.cover || '',
        intro: b.intro || prev.intro || '',
        origin: origin || prev.origin || 'bundled',
      });
    };
    try {
      if (bundledCatalog && fs.existsSync(bundledCatalog)) {
        const data = JSON.parse(fs.readFileSync(bundledCatalog, 'utf8'));
        for (const b of data.books || []) push(b, 'bundled');
      }
    } catch {
      /* 内置索引坏了不影响取书 */
    }
    for (const name of fs.readdirSync(cacheDir)) {
      if (!/^book-\d+\.json$/.test(name)) continue;
      push(readJson(path.join(cacheDir, name)) || {}, 'opened');
    }
    try {
      const extra = JSON.parse(fs.readFileSync(path.join(cacheDir, 'catalog-extra.json'), 'utf8'));
      for (const b of extra.books || []) push(b, 'extra');
    } catch {
      /* 无 */
    }
    const books = [...map.values()];
    const counts = new Map();
    for (const b of books) for (const t of b.tags) counts.set(t, (counts.get(t) || 0) + 1);
    const tags = [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    catalogCache = { total: books.length, books, tags, cats: CATS };
    return catalogCache;
  },

  /** 详情 + 目录第一页（缓存 24 小时） */
  async meta(id) {
    if (!/^\d{1,8}$/.test(String(id))) throw new Error('作品号不合法');
    const file = path.join(cacheDir, `book-${id}.json`);
    const hit = readJson(file, TTL.book);
    if (hit && hit.chapters && hit.chapters.length) return { ...hit, cached: true };
    markActive();
    const html = await httpGet(`${BASE}/book/${id}/`, { referer: `${BASE}/` });
    const data = parseBook(html, id);
    if (!data.title) throw new Error('这本书在源站不存在');
    writeJson(file, data);
    catalogCache = null;
    return { ...data, cached: false };
  },

  /** 目录第 N 页（第 1 页随详情返回） */
  async toc(id, page = 1) {
    const p = Math.max(1, Math.min(500, Number(page) || 1));
    if (p === 1) {
      const meta = await source.meta(id);
      return { page: 1, pageCount: meta.pageCount, chapters: meta.chapters, title: meta.title };
    }
    const file = path.join(cacheDir, `toc-${id}-${p}.json`);
    const hit = readJson(file, TTL.toc);
    if (hit) return hit;
    markActive();
    const html = await httpGet(`${BASE}/book/${id}/${p}/`, { referer: `${BASE}/book/${id}/` });
    const chapters = parseChapterList(html, id);
    const pages = [...html.matchAll(new RegExp(`href="/book/${id}/(\\d+)/"`, 'g'))].map((m) => Number(m[1]));
    const data = { page: p, pageCount: Math.max(1, ...pages, 1), chapters };
    writeJson(file, data);
    return data;
  },

  /** 正文（永久缓存） */
  async chapter(id, cid) {
    const file = path.join(cacheDir, 'ch', String(id), `${cid}.txt`);
    try {
      return { text: fs.readFileSync(file, 'utf8'), cached: true };
    } catch {
      /* 未缓存 */
    }
    markActive();
    const html = await httpGet(`${BASE}/read/${id}/${cid}.html`, { referer: `${BASE}/book/${id}/` });
    let text = '';
    const start = html.indexOf('id="content"');
    if (start >= 0) {
      const open = html.indexOf('>', start) + 1;
      const end = html.indexOf('</div>', open);
      const chunk = html.slice(open, end < 0 ? open + 60000 : end);
      text = chunk
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#\d+;/g, '');
      text = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !NOISE.test(l))
        .join('\n');
    }
    if (text) {
      // 源站占位页：正文位置只写着「没有可閱讀的章節」
      if (/没有可[阅閱]讀的章節|没有可[阅閱]读的章节|審核未通過|审核未通过|需要足夠的權限|需要足够的权限/.test(text)) {
        return { text: '', cached: false, empty: true };
      }
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text, 'utf8');
      } catch {
        /* 忽略 */
      }
    }
    return { text, cached: false };
  },

  async prefetch(id, cids = []) {
    let n = 0;
    for (const cid of cids.slice(0, 2)) {
      if (fs.existsSync(path.join(cacheDir, 'ch', String(id), `${cid}.txt`))) continue;
      try {
        await source.chapter(id, cid);
        n += 1;
      } catch {
        break;
      }
      await sleep(300);
    }
    return { fetched: n };
  },

  /** 封面：列表页几乎都是 nocover，只能从书页 og:image 取（走 meta 缓存，不额外请求） */
  async cover(id) {
    try {
      const m = await source.meta(id);
      return m.cover || '';
    } catch {
      return '';
    }
  },

  stats() {
    try {
      const chDir = path.join(cacheDir, 'ch');
      let files = 0;
      let bytes = 0;
      const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, e.name);
          if (e.isDirectory()) walk(p);
          else if (e.name.endsWith('.txt')) {
            files += 1;
            bytes += fs.statSync(p).size;
          }
        }
      };
      if (fs.existsSync(chDir)) walk(chDir);
      return { chapters: files, bytes };
    } catch {
      return { chapters: 0, bytes: 0 };
    }
  },
};

module.exports = { source, CATS, BASE };
