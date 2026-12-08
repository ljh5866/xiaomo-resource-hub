// MangaPill 源适配器：英文/多语种图源，章节全（One Piece 1217 章）
// 图片在 cdn.readdetectiveconan.com，必须带 Referer: https://mangapill.com/
const BASE = 'https://mangapill.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let fetchImpl = (...a) => fetch(...a);
const cache = new Map();
const TTL = 10 * 60 * 1000;

async function get(url) {
  const res = await fetchImpl(url, {
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', referer: `${BASE}/` },
  });
  if (!res.ok) throw new Error(`MangaPill HTTP ${res.status}`);
  return res.text();
}

const clean = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

function parseSearch(html) {
  const out = [];
  const re = /<a href="(\/manga\/[^"]+)"[^>]*>[\s\S]{0,600}?<img[^>]+data-src="([^"]+)"[^>]*alt="([^"]*)"/g;
  for (const m of html.matchAll(re)) {
    const href = m[1];
    const cover = m[2];
    const alt = clean(m[3]);
    const id = href.replace('/manga/', '');
    let title = alt;
    const dup = alt.match(/^(.+?)\s+\1$/);
    if (dup) title = dup[1].trim();
    out.push({ id, title, cover, author: '', status: '', updated: '' });
  }
  const seen = new Set();
  return out.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
}

const source = {
  sourceId: 'mangapill',
  setFetch(fn) {
    if (typeof fn === 'function') fetchImpl = fn;
  },

  async search(q, page = 1) {
    const kw = String(q || '').trim();
    if (!kw) return { total: 0, items: [], next: null };
    const key = `s:${kw}:${page}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;
    const html = await get(`${BASE}/search?q=${encodeURIComponent(kw)}&type=&status=&page=${page}`);
    const items = parseSearch(html);
    const data = { total: items.length, items, next: items.length >= 20 ? page + 1 : null };
    cache.set(key, { at: Date.now(), data });
    return data;
  },

  async detail(id) {
    const path = String(id || '').replace(/^\/?/, '');
    const html = await get(`${BASE}/manga/${path}`);
    const title = clean((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || path);
    const cover = (html.match(/<img[^>]+data-src="(https:\/\/cdn\.readdetectiveconan\.com[^"]+)"/) || [])[1] || '';
    const desc = clean((html.match(/<p[^>]*class="[^"]*whitespace-pre-line[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '');
    const chapters = [];
    const seen = new Set();
    for (const m of html.matchAll(/<a[^>]+href="(\/chapters\/[^"]+)"[^>]*title="([^"]*)"/g)) {
      const href = m[1];
      if (seen.has(href)) continue;
      seen.add(href);
      const t = clean(m[2]) || href.split('/').pop();
      chapters.push({ id: href, title: t });
    }
    chapters.sort((a, b) => {
      const na = Number((a.title.match(/(\d+(?:\.\d+)?)/) || [])[1] || 0);
      const nb = Number((b.title.match(/(\d+(?:\.\d+)?)/) || [])[1] || 0);
      return na - nb;
    });
    return { id: path, title, cover, author: '', desc, status: '', chapters, chapterCount: chapters.length };
  },

  async chapters(id) {
    const d = await source.detail(id);
    return { chapters: d.chapters, total: d.chapters.length };
  },

  async pages(chapterPath) {
    const path = String(chapterPath || '').replace(/^\/?/, '');
    const html = await get(`${BASE}/${path}`);
    const urls = [];
    for (const m of html.matchAll(/data-src="(https:\/\/cdn\.readdetectiveconan\.com[^"]+)"/g)) {
      if (!urls.includes(m[1])) urls.push(m[1]);
    }
    return { pages: urls, referer: `${BASE}/` };
  },
};

module.exports = { source, BASE };
