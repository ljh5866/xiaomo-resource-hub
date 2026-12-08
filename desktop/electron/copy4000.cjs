// 拷贝漫画（copy4000）源适配器 —— 原生列表/详情/章节/阅读（不是内嵌网页）
// 网络：主进程注入 fetch（走 persist:comic 会话，可设代理），适配器本身不认识 Electron。
const { decryptResponse } = require('./c4crypto.cjs');
const SITE = 'https://www.copy4000.com';
const API = 'https://api.copy4000.com/api/v3';

let token = '';
let fetchImpl = (...args) => fetch(...args);
/** 主进程注入：隐藏窗口跑 JS 再取 DOM（用用户本机 IP / cookie，绕开源站对机房的拦截） */
let scraper = null;
/** 主进程注入：取章节 JSON（详情页同源 XHR /comicdetail/{path}/chapters） */
let chapterFetcher = null;
/** 主进程注入：在页面上下文里带 cookie/dnt 发请求（key, apiPath） */
let pageFetcher = null;
const listCache = new Map();
const TTL = 5 * 60 * 1000;

const abs = (u) => {
  if (!u) return '';
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('http')) return u;
  return `${SITE}${u.startsWith('/') ? '' : '/'}${u}`;
};

function headers(extra = {}) {
  return {
    accept: 'application/json, text/plain, */*',
    referer: `${SITE}/`,
    origin: SITE,
    platform: '3',
    region: '1',
    version: '3.0.0',
    ...(token ? { authorization: `Token ${token}` } : {}),
    ...extra,
  };
}

async function api(path, { tries = 3, timeout = 15000 } = {}) {
  const url = path.startsWith('http') ? path : `${API}${path}`;
  let lastErr = null;
  for (let i = 0; i < tries; i += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetchImpl(url, { headers: headers(), signal: ctrl.signal });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        throw Object.assign(new Error(`源站返回非 JSON（HTTP ${res.status}）`), { status: res.status });
      }
      if (data && typeof data.code === 'number' && data.code !== 200) {
        throw Object.assign(new Error(data.message || `接口 ${data.code}`), { code: data.code });
      }
      return data;
    } catch (e) {
      lastErr = e;
      if (e && e.status >= 400 && e.status < 500) break;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 900));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('源站请求失败');
}

async function fetchHtml(url, timeout = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetchImpl(url, {
      headers: { accept: 'text/html,*/*', referer: `${SITE}/` },
      signal: ctrl.signal,
    });
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function mapComic(it) {
  const authors = Array.isArray(it.author) ? it.author.map((a) => a && a.name).filter(Boolean) : [];
  return {
    id: String(it.path_word || it.id || ''),
    source: 'copy4000',
    title: String(it.name || it.title || '').trim(),
    cover: abs(it.cover || ''),
    author: (it.author_alias || authors.join(', ') || '').slice(0, 60),
    alias: String(it.alias || ''),
    updated: String(it.datetime_updated || '').slice(0, 10),
    popular: Number(it.popular) || 0,
    tag: it.theme && it.theme[0] ? it.theme[0].name || '' : '',
  };
}

function sortChapters(list) {
  const num = (t) => {
    const m = String(t || '').match(/(\d{1,5})/);
    return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
  };
  return list
    .map((c, i) => ({ c, i, n: num(c.title) }))
    .sort((a, b) => (a.n === b.n ? a.i - b.i : a.n - b.n))
    .map((x) => x.c);
}

function parseChapters(html, id) {
  const out = [];
  const seen = new Set();
  const re = /href="([^"]*?\/chapter\/[0-9a-zA-Z-]{8,})"[^>]*>([^<]{0,80})</g;
  for (const m of html.matchAll(re)) {
    const t = (m[2] || '').trim();
    if (/^(開始閱讀|开始阅读|首頁|首页|目錄|目录)$/.test(t)) continue;
    const cid = m[1].split('/').filter(Boolean).pop();
    if (!cid || seen.has(cid)) continue;
    seen.add(cid);
    out.push({ id: cid, title: t || `第 ${out.length + 1} 话` });
  }
  return out;
}

function parsePages(html) {
  const urls = [];
  const push = (u) => {
    let v = abs((u || '').replace(/\\\//g, '/'));
    if (!v) return;
    if (!/\.(jpe?g|png|webp|gif)(\?|$)/i.test(v) && !/mangafunb|acimg|cdn/i.test(v)) return;
    if (urls.includes(v)) return;
    urls.push(v);
  };
  for (const m of html.matchAll(/<img[^>]+(?:data-original|data-src|data-lazy-src|src)="([^"]+)"/g)) push(m[1]);
  for (const m of html.matchAll(/srcset="([^"]+)"/g)) push(String(m[1]).split(',')[0].trim().split(/\s+/)[0]);
  for (const m of html.matchAll(/"(https?:\\?\/\\?\/[^"]+?\.(?:jpe?g|png|webp))"/g)) push(m[1]);
  return urls.filter((u) => !/logo|icon|avatar|static\/|\.svg/i.test(u));
}

const source = {
  sourceId: 'copy4000',

  init() {},
  setToken(t) {
    token = String(t || '').trim();
  },
  setFetch(fn) {
    if (typeof fn === 'function') fetchImpl = fn;
  },
  setScraper(fn) {
    scraper = typeof fn === 'function' ? fn : null;
  },
  setChapterFetcher(fn) {
    chapterFetcher = typeof fn === 'function' ? fn : null;
  },
  setPageFetcher(fn) {
    pageFetcher = typeof fn === 'function' ? fn : null;
  },
  status() {
    return { token: Boolean(token) };
  },

  async list({ page = 0, order = 'updated', limit = 40 } = {}) {
    const key = `${order}:${page}:${limit}`;
    const hit = listCache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;
    const ordering = order === 'popular' ? '-popular' : '-datetime_updated';
    const data = await api(`/comics?limit=${limit}&offset=${page * limit}&ordering=${ordering}&free_type=1&locale=zh-Hant`);
    const r = data.results || {};
    const out = {
      total: Number(r.total) || 0,
      items: (r.list || []).map(mapComic).filter((x) => x.id && x.title),
      next: Number(r.total) > (page + 1) * limit ? page + 1 : null,
    };
    listCache.set(key, { at: Date.now(), data: out });
    return out;
  },

  async search(q, page = 0, limit = 40) {
    const kw = String(q || '').trim();
    if (!kw) return { total: 0, items: [], next: null };
    // 搜索接口对 limit 有上限（>30 会报「請確認輸入值介於或等於 30」）
    const lim = Math.min(Number(limit) || 30, 30);
    const data = await api(`/search/comic?q=${encodeURIComponent(kw)}&limit=${lim}&offset=${page * lim}&platform=3`);
    const r = data.results || {};
    return {
      total: Number(r.total) || 0,
      items: (r.list || []).map(mapComic).filter((x) => x.id && x.title),
      next: Number(r.total) > (page + 1) * lim ? page + 1 : null,
    };
  },

  /** 详情：API → HTML */
  /** 详情：列表数据兜底 + API/隐藏窗口补章节（详情页本身对机房 IP 会显示「服務器升級中」） */
  async detail(id, fb) {
    const key = String(id || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,80}$/.test(key)) throw new Error('作品号不合法');
    const fallback = fb && typeof fb === 'object' ? fb : {};
    let base = null;
    try {
      const d = await api(`/comic2/${key}`);
      base = d.results || null;
    } catch {
      /* guest */
    }

    let chapters = [];
    try {
      const c = await api(`/comic/${key}/group/default/chapters?limit=500&offset=0&ordering=asc`);
      chapters = ((c.results && c.results.list) || []).map((x) => ({
        id: String(x.uuid || x.id || ''),
        title: String(x.name || x.title || ''),
      }));
    } catch {
      /* guest */
    }

    // 只补标题/封面，不再为章节开抓取窗口（章节走 chapters()，避免重复等待）
    const seen = new Set(chapters.map((c) => c.id));
    if (!base && !fallback.title && scraper) {
      try {
        const r = await scraper(`${SITE}/comic/${key}`);
        if (!base && r && r.title) base = { name: String(r.title).split(/\s*[-–—]\s*/)[0] };
        // 详情页只给「開始閱讀」一个链接；完整章节来自同源 XHR /comicdetail/{path}/chapters
        if (!chapters.length && chapterFetcher) {
          const txt = await chapterFetcher(key).catch(() => '');
          source.__dbg = Object.assign({}, (r && r.dbg) || {}, { chJson: String(txt || '').slice(0, 220) });
          try {
            const j = JSON.parse(txt);
            const list =
              (j && j.results && (j.results.list || j.results.chapters)) ||
              (j && j.results) ||
              (Array.isArray(j) ? j : []);
            for (const x of Array.isArray(list) ? list : []) {
              const cid = String((x && (x.uuid || x.id || x.chapter_id)) || '');
              if (!cid || seen.has(cid)) continue;
              seen.add(cid);
              const n = x && (x.name || x.title || x.chapter_name);
              chapters.push({ id: cid, title: String(n || `第 ${chapters.length + 1} 话`) });
            }
          } catch {
            /* 非 JSON，保持 0 章 */
          }
        } else {
          source.__dbg = (r && r.dbg) || null;
        }
      } catch {
        /* ignore */
      }
    }

    const title = String((base && (base.name || base.title)) || fallback.title || '').trim();
    return {
      id: key,
      source: 'copy4000',
      title,
      cover: abs((base && base.cover) || fallback.cover || ''),
      author: String((base && (base.author_alias || base.author)) || fallback.author || '').slice(0, 80),
      desc: String((base && (base.brief || base.description)) || '').replace(/<[^>]*>/g, '').slice(0, 600),
      status: String((base && base.status) || ''),
      chapters: sortChapters(chapters),
      blocked: !chapters.length,
      ...(source.__dbg ? { dbg: source.__dbg } : {}),
    };
  },

  async chapters(id, fb) {
    const key = String(id);
    const diag = { stage: '', payload: '', count: -1, err: '' };
    // 优先「页面上下文请求 + 解密」：带 cookie / dnt 令牌，住宅 IP 才拿得到章节
    if (pageFetcher) {
      try {
        const txt = await pageFetcher(key, `/comicdetail/${key}/chapters?limit=100&offset=0&ordering=asc`);
        diag.stage = 'page';
        diag.payload = String(txt).slice(0, 80);
        const d = decryptResponse(JSON.parse(txt));
        const g = (d && d.groups && d.groups.default) || {};
        diag.count = Number(g.count) || 0;
        const chs = g.chapters || [];
        if (chs.length) {
          return {
            chapters: sortChapters(
              chs.map((x) => ({ id: String(x.uuid || x.id || ''), title: String(x.name || x.title || '') })),
            ),
            blocked: false,
            diag,
          };
        }
        } catch (e) {
        diag.stage = 'page';
        diag.err = String((e && e.message) || e).slice(0, 120);
      }
      // 请求成功但站点就是没给章节：直接返回，别再等中转重试
      if (diag.stage === 'page' && !diag.err) {
        return { chapters: [], blocked: true, diag };
      }
    }
    // 其次：直连/中转 + 解密
    try {
      const res = await fetchImpl(`${SITE}/comicdetail/${key}/chapters?limit=500&offset=0&ordering=asc`, {
        headers: headers({ accept: 'application/json' }),
      });
      const d = decryptResponse(JSON.parse(await res.text()));
      const chs = (d && d.groups && d.groups.default && d.groups.default.chapters) || [];
      if (chs.length) {
        return {
          chapters: sortChapters(
            chs.map((x) => ({ id: String(x.uuid || x.id || ''), title: String(x.name || x.title || '') })),
          ),
          blocked: false,
        };
      }
    } catch {
      /* fallthrough */
    }
    const d = await source.detail(id, fb);
    return { chapters: d.chapters, blocked: d.blocked, diag };
  },

  async pages(id, chapterId) {
    const key = String(id);
    const ch = String(chapterId);
    try {
      const d = await api(`/comic/${key}/chapter2/${ch}`);
      const c = (d.results && (d.results.chapter || d.results)) || {};
      const arr = Array.isArray(c.contents) ? c.contents : Array.isArray(d.results) ? d.results : [];
      const urls = arr.map((x) => abs(x && (x.url || x.path))).filter(Boolean);
      if (urls.length) return { pages: urls, fromHtml: false };
    } catch {
      /* fallthrough */
    }
    const url = `${SITE}/comic/${key}/chapter/${ch}`;
    // 加密通道（页面上下文，带 cookie/dnt）：/comicdetail/{path}/chapter/{uuid}
    for (const fetcher of [
      pageFetcher ? () => pageFetcher(key, `/comicdetail/${key}/chapter/${ch}`) : null,
      () =>
        fetchImpl(`${SITE}/comicdetail/${key}/chapter/${ch}`, { headers: headers({ accept: 'application/json' }) }).then(
          (r) => r.text(),
        ),
    ].filter(Boolean)) {
      try {
        const d = decryptResponse(JSON.parse(await fetcher()));
        const c = (d && (d.chapter || d)) || {};
        const arr = Array.isArray(c.contents) ? c.contents : Array.isArray(c.images) ? c.images : [];
        const urls = arr.map((x) => abs((x && (x.url || x.path)) || '')).filter(Boolean);
        if (urls.length) return { pages: urls, fromHtml: false };
      } catch {
        /* next */
      }
    }
    let pages = [];
    try {
      pages = parsePages(await fetchHtml(url));
    } catch {
      /* ignore */
    }
    if (!pages.length && scraper) {
      try {
        const r = await scraper(url);
        pages = (r && r.imgs) || [];
      } catch {
        /* ignore */
      }
    }
    return { pages, fromHtml: true };
  },
};

module.exports = { source, SITE, API };
