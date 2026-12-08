// MangaDex 源适配器（替代已删除的 copy4000）
// 公开 REST API，无需登录；中文条目用 availableTranslatedLanguage=zh 过滤。
// UA 必须是「非浏览器」标识，否则会被 302 到 bot challenge（官方约定）。
const API = 'https://api.mangadex.org';
const UPLOADS = 'https://uploads.mangadex.org';
const UA = 'BeatriceResource/0.5 (+https://ttals.com)';

async function api(path, { tries = 3 } = {}) {
  const url = path.startsWith('http') ? path : `${API}${path}`;
  let lastErr = null;
  for (let i = 0; i < tries; i += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'application/json' },
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`MangaDex 返回非 JSON（HTTP ${res.status}）`);
      }
      if (res.status >= 400) {
        throw Object.assign(new Error(data && data.message ? String(data.message) : `HTTP ${res.status}`), {
          status: res.status,
        });
      }
      return data;
    } catch (e) {
      lastErr = e;
      if (e && e.status && e.status >= 400 && e.status < 500) break;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 900));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('MangaDex 请求失败');
}

const pickTitle = (t) =>
  (t && (t.zh || t['zh-hk'] || t['zh-hans'] || t.en || t['ja-ro'] || Object.values(t)[0])) || '';

const pickDesc = (d) =>
  (d && (d.zh || d['zh-hk'] || d.en || Object.values(d)[0])) || '';

function rel(m, type) {
  return (m.relationships || []).find((r) => r.type === type);
}

function mapComic(m) {
  const a = m.attributes || {};
  const cover = rel(m, 'cover_art');
  const file = cover && cover.attributes && cover.attributes.fileName;
  return {
    id: m.id,
    source: 'mangadex',
    title: pickTitle(a.title),
    alt: pickTitle(a.altTitles && Object.assign({}, ...(a.altTitles || []))) || '',
    cover: file ? `${UPLOADS}/covers/${m.id}/${file}.256.jpg` : '',
    author: (rel(m, 'author') && rel(m, 'author').attributes && rel(m, 'author').attributes.name) || '',
    status: a.status || '',
    year: a.year || 0,
    updated: (a.updatedAt || '').slice(0, 10),
    tags: (a.tags || [])
      .map((t) => t.attributes && pickTitle(t.attributes.name))
      .filter(Boolean)
      .slice(0, 6),
  };
}

const listCache = new Map();
const TTL = 5 * 60 * 1000;

const source = {
  sourceId: 'mangadex',

  init() {},

  async list({ page = 0, limit = 40, order = 'updated' } = {}) {
    const key = `list:${order}:${page}:${limit}`;
    const hit = listCache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;
    const ord = order === 'popular' ? 'order%5BfollowedCount%5D=desc' : 'order%5BupdatedAt%5D=desc';
    const data = await api(
      `/manga?limit=${limit}&offset=${page * limit}&${ord}&includes%5B%5D=cover_art&includes%5B%5D=author&availableTranslatedLanguage%5B%5D=zh&contentRating%5B%5D=safe&contentRating%5B%5D=suggestive&contentRating%5B%5D=erotica`,
    );
    const out = {
      total: Number(data.total) || 0,
      items: (data.data || []).map(mapComic).filter((x) => x.title),
      next: Number(data.total) > (page + 1) * limit ? page + 1 : null,
    };
    listCache.set(key, { at: Date.now(), data: out });
    return out;
  },

  async search(q, page = 0, limit = 40) {
    const kw = String(q || '').trim();
    if (!kw) return { total: 0, items: [], next: null };
    const data = await api(
      `/manga?title=${encodeURIComponent(kw)}&limit=${limit}&offset=${page * limit}&hasAvailableChapters=true&includes%5B%5D=cover_art&includes%5B%5D=author`,
    );
    return {
      total: Number(data.total) || 0,
      items: (data.data || []).map(mapComic).filter((x) => x.title),
      next: Number(data.total) > (page + 1) * limit ? page + 1 : null,
    };
  },

  /** 中文名 → 英/罗马字（用于跨源搜索） */
  async resolve(q) {
    const kw = String(q || '').trim();
    if (!kw) return { en: '', ro: '', zh: '' };
    const data = await api(`/manga?title=${encodeURIComponent(kw)}&limit=1`);
    const m = (data.data || [])[0];
    if (!m) return { en: '', ro: '', zh: '' };
    const t = m.attributes.title || {};
    const au = (m.relationships || []).find((r) => r.type === 'author');
    return {
      en: t.en || '',
      ro: t['ja-ro'] || '',
      zh: t.zh || t['zh-hk'] || '',
      author: (au && au.attributes && au.attributes.name) || '',
      id: m.id,
    };
  },

  async detail(id) {
    const data = await api(
      `/manga/${encodeURIComponent(id)}?includes%5B%5D=cover_art&includes%5B%5D=author&includes%5B%5D=artist`,
    );
    const m = data.data;
    if (!m) throw new Error('MangaDex 没有这部作品');
    const base = mapComic(m);
    const a = m.attributes || {};
    return {
      ...base,
      desc: String(pickDesc(a.description)).replace(/\[[^\]]*\]\([^)]*\)/g, '').slice(0, 800),
      tags: (a.tags || []).map((t) => pickTitle(t.attributes.name)).filter(Boolean).slice(0, 12),
      langs: a.availableTranslatedLanguages || [],
      chapterCount: 0,
      chapters: [],
    };
  },

  /** 章节：中文优先，没有中文自动退英文/日文（返回实际语言；单个语种报错不影响其它语种） */
  async chapters(id) {
    const order = ['zh', 'zh-hk', 'en', 'ja'];
    let lastErr = null;
    for (const lang of order) {
      try {
        const data = await api(
          `/manga/${encodeURIComponent(id)}/feed?limit=500&translatedLanguage%5B%5D=${encodeURIComponent(lang)}&order%5Bchapter%5D=asc&includeExternalUrl=0&includes%5B%5D=scanlation_group`,
        );
        const list = (data.data || [])
          .filter((c) => c.attributes && c.attributes.pages > 0)
          .map((c) => ({
            id: c.id,
            title: c.attributes.title || '',
            chapter: c.attributes.chapter || '',
            volume: c.attributes.volume || '',
            pages: Number(c.attributes.pages) || 0,
            group:
              (c.relationships || []).find((r) => r.type === 'scanlation_group')?.attributes?.name || '',
          }));
        if (list.length) return { chapters: list, total: list.length, lang };
      } catch (e) {
        lastErr = e;
      }
    }
    if (lastErr && !lastErr.status) throw lastErr;
    // 最后兜底：不限语言，取有图章节最多的语种
    try {
      const data = await api(
        `/manga/${encodeURIComponent(id)}/feed?limit=500&order%5Bchapter%5D=asc&includeExternalUrl=0&includes%5B%5D=scanlation_group`,
      );
      const groups = new Map();
      for (const c of data.data || []) {
        if (!c.attributes || !(c.attributes.pages > 0)) continue;
        const lang = c.attributes.translatedLanguage || '?';
        if (!groups.has(lang)) groups.set(lang, []);
        groups.get(lang).push({
          id: c.id,
          title: c.attributes.title || '',
          chapter: c.attributes.chapter || '',
          volume: c.attributes.volume || '',
          pages: Number(c.attributes.pages) || 0,
          group: (c.relationships || []).find((r) => r.type === 'scanlation_group')?.attributes?.name || '',
        });
      }
      let best = '';
      let bestLen = 0;
      for (const [lang, list] of groups) {
        if (list.length > bestLen) {
          best = lang;
          bestLen = list.length;
        }
      }
      if (bestLen) return { chapters: groups.get(best), total: bestLen, lang: best };
    } catch {
      /* ignore */
    }
    return { chapters: [], total: 0, lang: '' };
  },

  async pages(chapterId) {
    const data = await api(`/at-home/server/${encodeURIComponent(chapterId)}`);
    const base = data.baseUrl;
    const ch = data.chapter || {};
    const files = (ch.data && ch.data.length ? ch.data : ch.dataSaver) || [];
    const mode = ch.data && ch.data.length ? 'data' : 'data-saver';
    return {
      pages: files.map((f) => `${base}/${mode}/${ch.hash}/${f}`),
      hash: ch.hash || '',
    };
  },

  coverOf(id, file) {
    return file ? `${UPLOADS}/covers/${id}/${file}.256.jpg` : '';
  },
};

module.exports = { source, API, UA };
