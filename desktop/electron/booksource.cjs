// 在线书源（轻小说）：边看边取 + 磁盘缓存，不预先整本下载。
// 目标：点开就有、翻章秒开 —— 首页缓存 10 分钟、书目/目录缓存 24 小时、正文永久缓存 + 预取下一章。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const SITE = 'https://www.linovelib.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let cacheDir = '';
let bundledCatalog = '';
let catalogCache = null;
let cooldownUntil = 0;
const agent = new https.Agent({ keepAlive: true, maxSockets: 6 });
const jars = new Map(); // host -> Map(name -> value)
const inflight = new Map();

// —— 基础 HTTP（keep-alive + gzip + cookie jar） ——
function jarOf(host) {
  if (!jars.has(host)) jars.set(host, new Map());
  return jars.get(host);
}

function cookieHeader(host) {
  const jar = jarOf(host);
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function storeCookies(host, setCookie) {
  if (!setCookie) return;
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  const jar = jarOf(host);
  for (const raw of list) {
    const [pair] = String(raw).split(';');
    const at = pair.indexOf('=');
    if (at < 1) continue;
    jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
}

/** 碰到 429 就在临时目录留个「源站限流」标记：后台抓书目脚本看到会主动让路 */
const THROTTLE_FLAG = path.join(os.tmpdir(), 'beatrice-source-throttle.json');
/** 客户端每次取书都打个心跳：抓书目脚本看到「有人正在用」就让路 */
const ACTIVE_FLAG = path.join(os.tmpdir(), 'beatrice-source-active.json');
function markThrottle(ms) {
  try {
    fs.writeFileSync(THROTTLE_FLAG, JSON.stringify({ at: Date.now(), until: Date.now() + ms }), 'utf8');
  } catch {
    /* 标记失败不影响功能 */
  }
}
function markActive() {
  try {
    fs.writeFileSync(ACTIVE_FLAG, JSON.stringify({ at: Date.now() }), 'utf8');
  } catch {
    /* 忽略 */
  }
}

function decodeBuf(buf, headers) {
  const enc = String(headers['content-encoding'] || '').toLowerCase();
  try {
    if (enc.includes('gzip')) return zlib.gunzipSync(buf);
    if (enc.includes('deflate')) return zlib.inflateSync(buf);
    if (enc.includes('br')) return zlib.brotliDecompressSync(buf);
  } catch {
    /* 解压失败就按原样用 */
  }
  return buf;
}

function decodeText(buf) {
  const utf8 = buf.toString('utf8');
  if ((utf8.match(/\uFFFD/g) || []).length > 3) {
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function request(url, { method = 'GET', body, referer = `${SITE}/`, timeout = 22000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers = {
      'user-agent': UA,
      accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'accept-language': 'zh-CN,zh;q=0.9',
      'accept-encoding': 'gzip, deflate',
      referer,
    };
    const ck = cookieHeader(u.host);
    if (ck) headers.cookie = ck;
    if (body != null) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      headers['content-length'] = Buffer.byteLength(body);
    }
    const req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, headers, agent }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        storeCookies(u.host, res.headers['set-cookie']);
        resolve({ status: res.statusCode || 0, headers: res.headers, buf: decodeBuf(Buffer.concat(chunks), res.headers) });
      });
    });
    req.setTimeout(timeout, () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

async function getHtml(url, opts) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const wait = cooldownUntil - Date.now();
    if (wait > 0) await sleep(wait);
    markActive();
    let r = null;
    try {
      r = await request(url, opts);
    } catch (e) {
      // 超时 / 连接被掐：源站现在偶发 20s 不响应，重试比直接报错有用
      lastErr = new Error('源站响应慢，稍后重试');
      markThrottle(8000);
      await sleep(1200 + attempt * 2200);
      continue;
    }
    if (r.status === 200) return decodeText(r.buf);
    if (r.status === 429 || r.status === 503) {
      // 源站按 IP 限流：先整体冷却，再退避重试，避免把「429」原样丢给用户
      cooldownUntil = Math.max(cooldownUntil, Date.now() + (attempt === 0 ? 5000 : 15000));
      markThrottle(20000);
      lastErr = new Error('源站正在限流（429），稍等十几秒再试');
      await sleep(1500 + attempt * 3000);
      continue;
    }
    if (r.status === 404) throw new Error('源站没有这一页（404）');
    throw new Error(`源站 HTTP ${r.status}`);
  }
  throw lastErr || new Error('源站请求失败');
}

// —— 解析 ——
function ogMeta(html) {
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
}

function parseCatalog(html, id) {
  const volumes = [];
  const chunks = String(html).split(/<div class="volume clearfix"/).slice(1);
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
    const chapters = [...String(html).matchAll(reChapter)].map((m) => ({ cid: m[1], title: m[2].trim() })).filter((c) => c.title);
    if (chapters.length) volumes.push({ title: '', chapters });
  }
  const flat = [];
  volumes.forEach((v) => v.chapters.forEach((c) => flat.push({ cid: c.cid, title: c.title, vol: v.title })));
  return flat;
}

const NOISE =
  /linovelib|哔哩轻小说|哩哔|bilinovel|readpai|请记住本站|最新网址|最新章节|手机版|本章未完|请收藏|加入书签|投推荐票|上一章|下一章|字体|背景|双击|滚动|快捷键|www\.|adsbygoogle|googlesyndication|window\.ads/i;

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
      const tag = html.startsWith('<script', lt) ? '</script' : '</style';
      const end = html.indexOf(tag, lt);
      i = end < 0 ? html.length : html.indexOf('>', end) + 1;
    } else if (html.startsWith('<br', lt) || html.startsWith('</p', lt)) {
      body.push('\n');
      i = html.indexOf('>', lt) + 1;
    } else {
      i = html.indexOf('>', lt) + 1;
      if (i <= 0) break;
    }
  }
  return body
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
}

function coverOf(id) {
  const n = Number(id);
  const dir = n < 1000 ? '0' : String(id)[0];
  return `${SITE}/files/article/image/${dir}/${id}/${id}s.jpg`;
}

function parseHome(html) {
  const seen = new Map();
  for (const m of html.matchAll(/<a href="\/novel\/(\d+)\.html"[^>]*>\s*(?:<img[^>]*alt="([^"]*)"[^>]*>|([^<]{1,60}))?/g)) {
    const id = m[1];
    const title = (m[2] || m[3] || '').trim();
    if (!seen.has(id)) seen.set(id, { id, title, cover: coverOf(id) });
    else if (title && !seen.get(id).title) seen.get(id).title = title;
  }
  return [...seen.values()].filter((b) => b.title);
}

function parseSearch(html) {
  const out = new Map();
  // 搜索结果一般是「封面 + 书名 + 作者 + 简介」的卡片，抓 /novel/id.html 链接与书名
  for (const m of html.matchAll(/<a href="\/novel\/(\d+)\.html"[^>]*>([^<]{1,60})<\/a>/g)) {
    const id = m[1];
    const title = m[2].trim();
    if (!title || /^<img/.test(title)) continue;
    if (!out.has(id)) out.set(id, { id, title, cover: coverOf(id), author: '', intro: '' });
  }
  for (const card of out.values()) {
    const idx = html.indexOf(`/novel/${card.id}.html`);
    if (idx < 0) continue;
    const slice = html.slice(idx, idx + 1200);
    const au = slice.match(/作者[：:]\s*<[^>]*>([^<]{1,30})</) || slice.match(/作者[：:]\s*([^<]{1,30})/);
    if (au) card.author = au[1].trim();
    const intro = slice.match(/<p[^>]*class="[^"]*intro[^"]*"[^>]*>([\s\S]{0,200}?)<\/p>/);
    if (intro) card.intro = intro[1].replace(/<[^>]*>/g, '').trim();
  }
  return [...out.values()];
}

function parseCaptcha(html) {
  const ch = html.match(/name="search_challenge" value="([^"]+)"/);
  const img = html.match(/id="search-captcha"[^>]*src="([^"]+)"/);
  if (!ch) return null;
  const raw = img ? img[1].replace(/&amp;/g, '&') : '';
  return {
    challenge: ch[1],
    captchaUrl: raw ? new URL(raw, SITE).toString() : '',
    keyword: (html.match(/name="searchkey" value="([^"]*)"/) || [])[1] || '',
  };
}

// —— 缓存 ——
const now = () => Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TTL = { home: 10 * 60 * 1000, meta: 24 * 60 * 60 * 1000, search: 10 * 60 * 1000 };

function cachePath(name) {
  return path.join(cacheDir, name);
}

function readJsonCache(name, ttl) {
  try {
    const p = cachePath(name);
    const st = fs.statSync(p);
    if (ttl && now() - st.mtimeMs > ttl) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonCache(name, data) {
  try {
    fs.mkdirSync(path.dirname(cachePath(name)), { recursive: true });
    fs.writeFileSync(cachePath(name), JSON.stringify(data), 'utf8');
  } catch {
    /* 缓存失败不影响功能 */
  }
}

function once(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// —— 对外能力 ——
const source = {
  init(userData, bundled) {
    cacheDir = path.join(userData, 'cache', 'linovelib');
    fs.mkdirSync(cacheDir, { recursive: true });
    bundledCatalog = bundled || '';
    catalogCache = null;
  },

  /** 书目索引：安装包内置的 catalog.json + 已打开过书的缓存元数据（合并去重） */
  catalog() {
    if (catalogCache) return catalogCache;
    const map = new Map();
    const push = (b, origin) => {
      if (!b || !b.id || !b.title) return;
      const id = String(b.id);
      const prev = map.get(id);
      map.set(id, {
        id,
        title: b.title,
        author: b.author || (prev && prev.author) || '',
        tags: Array.isArray(b.tags) ? b.tags : (prev && prev.tags) || [],
        category: b.category || (prev && prev.category) || '',
        status: b.status || (prev && prev.status) || '',
        updated: b.updated || (prev && prev.updated) || '',
        cover: b.cover || coverOf(id),
        intro: b.intro || (prev && prev.intro) || '',
        origin: origin || (prev && prev.origin) || 'bundled',
      });
    };
    try {
      if (bundledCatalog && fs.existsSync(bundledCatalog)) {
        const data = JSON.parse(fs.readFileSync(bundledCatalog, 'utf8'));
        for (const b of data.books || []) push(b, 'bundled');
      }
    } catch {
      /* 内置索引坏了不影响在线取书 */
    }
    try {
      for (const name of fs.readdirSync(cacheDir)) {
        if (!/^book-\d+\.json$/.test(name)) continue;
        try {
          push(JSON.parse(fs.readFileSync(path.join(cacheDir, name), 'utf8')), 'opened');
        } catch {
          /* 单本坏了跳过 */
        }
      }
    } catch {
      /* 缓存目录不可读 */
    }
    try {
      const extra = JSON.parse(fs.readFileSync(path.join(cacheDir, 'catalog-extra.json'), 'utf8'));
      for (const b of extra.books || []) push(b, 'extra');
    } catch {
      /* 没有补充书目 */
    }
    const books = [...map.values()];
    const counts = new Map();
    for (const b of books) for (const t of b.tags) counts.set(t, (counts.get(t) || 0) + 1);
    const tags = [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    catalogCache = { total: books.length, books, tags, bundledAt: 0 };
    return catalogCache;
  },

  /** 打开一本后把元数据写进缓存，下一次列表就能用上标签/封面 */
  rememberMeta(meta) {
    if (!meta || !meta.id) return;
    try {
      writeJsonCache(`book-${meta.id}.json`, { ...meta, at: now() });
    } catch {
      /* 忽略 */
    }
    catalogCache = null;
  },

  /** 客户端补书目：按 sitemap 顺序抓 N 本的书页（只取元数据），写进 catalog-extra.json */
  async grow(limit = 30) {
    const n = Math.max(1, Math.min(120, Math.round(Number(limit) || 30)));
    const have = new Set(source.catalog().books.map((b) => String(b.id)));
    const xml = await getHtml(`${SITE}/sitemap.xml`);
    const ids = [...xml.matchAll(/<loc>[^<]*\/novel\/(\d+)\.html<\/loc>/g)].map((m) => m[1]);
    const todo = ids.filter((id) => !have.has(id)).slice(0, n);
    const file = path.join(cacheDir, 'catalog-extra.json');
    let data = { books: [] };
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(data.books)) data.books = [];
    } catch {
      data = { books: [] };
    }
    let added = 0;
    for (const id of todo) {
      try {
        const html = await getHtml(`${SITE}/novel/${id}.html`);
        const m = ogMeta(html);
        if (!m.title) continue;
        data.books.push({
          id: String(id),
          title: m.title,
          author: m.author,
          tags: m.tags,
          category: m.category,
          status: m.status,
          updated: m.updated,
          cover: m.cover || coverOf(id),
          intro: m.intro,
        });
        added += 1;
        if (added % 10 === 0) {
          fs.writeFileSync(file, JSON.stringify(data), 'utf8');
          catalogCache = null;
        }
      } catch {
        await new Promise((r) => setTimeout(r, 1200));
      }
      await new Promise((r) => setTimeout(r, 420));
    }
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');
    catalogCache = null;
    return { added, total: source.catalog().total };
  },

  /** 首页发现（1 次请求，缓存 10 分钟） */
  async home(force = false) {
    if (!force) {
      const hit = readJsonCache('home.json', TTL.home);
      if (hit) return { ...hit, cached: true };
    }
    return once('home', async () => {
      const html = await getHtml(`${SITE}/`);
      const all = parseHome(html);
      const big = [];
      const tpic = html.match(/id="index_tpic"[\s\S]{0,6000}?<\/div>/);
      if (tpic) {
        for (const m of tpic[0].matchAll(/<a href="\/novel\/(\d+)\.html"[^>]*>\s*<img[^>]*alt="([^"]*)"/g)) {
          big.push({ id: m[1], title: m[2].trim(), cover: coverOf(m[1]) });
        }
      }
      const data = { at: now(), featured: big.slice(0, 6), items: all.slice(0, 90) };
      writeJsonCache('home.json', data);
      return { ...data, cached: false };
    });
  },

  /** 书目 + 目录（书页与目录页并行，缓存 24 小时；目录失败不缓存，留给重试） */
  async meta(id, force = false) {
    if (!/^\d{1,8}$/.test(String(id))) throw new Error('作品号不合法');
    const key = `book-${id}.json`;
    if (!force) {
      const hit = readJsonCache(key, TTL.meta);
      if (hit && Array.isArray(hit.chapters) && hit.chapters.length) return { ...hit, cached: true };
    }
    return once(`meta-${id}`, async () => {
      const page = await getHtml(`${SITE}/novel/${id}.html`);
      const meta = ogMeta(page);
      if (!meta.title) throw new Error('这本书在源站不存在');

      // 目录页偶尔会 20s 不响应（大书尤其明显）：单独重试两次，失败也不拖垮整页
      let chapters = [];
      let catalogError = false;
      for (let attempt = 0; attempt < 2 && !chapters.length; attempt += 1) {
        try {
          const cat = await getHtml(`${SITE}/novel/${id}/catalog`, {
            referer: `${SITE}/novel/${id}.html`,
            timeout: 12000,
          });
          chapters = parseCatalog(cat, id).map((c, i) => ({ index: i, cid: c.cid, title: c.title, vol: c.vol || '' }));
        } catch {
          if (attempt === 0) await sleep(1200);
          else catalogError = true;
        }
      }

      const data = {
        id,
        source: 'linovelib',
        title: meta.title,
        author: meta.author,
        tags: meta.tags,
        category: meta.category,
        status: meta.status,
        updated: meta.updated,
        intro: meta.intro,
        cover: meta.cover || coverOf(id),
        chapters,
        catalogError,
        at: now(),
      };
      // 只有目录成功才落缓存，否则下次还得重试
      if (chapters.length) {
        writeJsonCache(key, data);
        catalogCache = null;
      }
      return { ...data, cached: false };
    });
  },

  /** 正文（永久缓存，重复打开 0 请求） */
  async chapter(id, cid) {
    const file = path.join(cacheDir, 'ch', String(id), `${cid}.txt`);
    try {
      return { text: fs.readFileSync(file, 'utf8'), cached: true };
    } catch {
      /* 未缓存 */
    }
    return once(`ch-${id}-${cid}`, async () => {
      const html = await getHtml(`${SITE}/novel/${id}/${cid}.html`, { referer: `${SITE}/novel/${id}/catalog` });
      const text = htmlToText(html);
      if (text) {
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, text, 'utf8');
        } catch {
          /* 忽略 */
        }
      }
      return { text, cached: false };
    });
  },

  /** 预取：把接下来几章写到磁盘缓存，翻章就是 0 延迟 */
  async prefetch(id, cids = []) {
    let n = 0;
    for (const cid of cids.slice(0, 3)) {
      const file = path.join(cacheDir, 'ch', String(id), `${cid}.txt`);
      if (fs.existsSync(file)) continue;
      try {
        await source.chapter(id, cid);
        n += 1;
      } catch {
        break;
      }
    }
    return { fetched: n };
  },

  /** 源站搜索（需要过 4 位图形验证码；通过后 30 分钟内免验证） */
  async search(keyword) {
    const q = String(keyword || '').trim();
    if (!q) return { results: [] };
    const key = `search-${crypto.createHash('sha1').update(q).digest('hex').slice(0, 12)}.json`;
    const hit = readJsonCache(key, TTL.search);
    if (hit) return { ...hit, cached: true };
    const body = `searchkey=${encodeURIComponent(q)}&searchtype=all`;
    const html = await getHtml(`${SITE}/S6/`, { method: 'POST', body });
    if (html.includes('搜索验证')) {
      const cap = parseCaptcha(html);
      return { needCode: true, keyword: q, challenge: cap ? cap.challenge : '', captchaUrl: cap ? cap.captchaUrl : '' };
    }
    const results = parseSearch(html);
    const data = { at: now(), keyword: q, results };
    writeJsonCache(key, data);
    return { ...data, cached: false };
  },

  /** 带验证码重试 */
  async searchCode(keyword, challenge, code) {
    const q = String(keyword || '').trim();
    const body = `searchkey=${encodeURIComponent(q)}&searchtype=all&search_challenge=${encodeURIComponent(
      challenge,
    )}&search_code=${encodeURIComponent(String(code || '').trim())}`;
    const html = await getHtml(`${SITE}/S6/`, { method: 'POST', body });
    if (html.includes('搜索验证')) {
      const cap = parseCaptcha(html);
      return { needCode: true, keyword: q, challenge: cap ? cap.challenge : '', captchaUrl: cap ? cap.captchaUrl : '', bad: true };
    }
    const results = parseSearch(html);
    const key = `search-${crypto.createHash('sha1').update(q).digest('hex').slice(0, 12)}.json`;
    const data = { at: now(), keyword: q, results };
    writeJsonCache(key, data);
    return { ...data, cached: false };
  },

  /** 验证码图片 → dataURL（复用 cookie，否则图不对） */
  async captcha(url) {
    const r = await request(url, { referer: `${SITE}/S6/` });
    if (r.status !== 200) throw new Error(`验证码 HTTP ${r.status}`);
    return `data:image/jpeg;base64,${r.buf.toString('base64')}`;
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
          else {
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

module.exports = { source, SITE, httpGet: getHtml, htmlToText, markActive, markThrottle };
