import { all, get, run } from "@/db/client";

/**
 * 轻小说文库（wenku8.net）源。
 * 匿名可用：sitemap 书目 / book 详情 / index 目录（一次拿全）/ 章节正文。
 * 需要登录的列表、搜索、打包一律不用。
 */
const BASE = "https://www.wenku8.net";
const IMG = "http://img.wenku8.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TTL = {
  list: 24 * 3600,
  detail: 7 * 24 * 3600,
  toc: 7 * 24 * 3600,
  chapter: 30 * 24 * 3600,
};

/* ---------------- 缓存 ---------------- */

type Cached<T> = { payload: T; updatedAt: number } | null;

function readCache<T>(key: string): Cached<T> {
  try {
    const row = get<{ payload: string; updatedAt: number }>(
      "SELECT payload, updated_at AS updatedAt FROM book_cache WHERE key = ?",
      key,
    );
    if (!row) return null;
    return { payload: JSON.parse(row.payload) as T, updatedAt: row.updatedAt };
  } catch {
    return null;
  }
}

function writeCache(key: string, payload: unknown) {
  try {
    run(
      `INSERT INTO book_cache (key, payload, updated_at) VALUES (?, ?, unixepoch())
       ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      key,
      JSON.stringify(payload),
    );
  } catch {
    /* 缓存失败不影响返回 */
  }
}

const now = () => Math.floor(Date.now() / 1000);

/* ---------------- 限速与重试 ---------------- */

let nextSlot = 0;
let blockedUntil = 0;
/** 源站按 IP 拒绝（403）时，10 分钟内不再重试，直接快速失败 */
let siteBlockedUntil = 0;
const MIN_GAP_MS = 900;

async function waitSlot() {
  for (;;) {
    const t = Date.now();
    if (t < blockedUntil) {
      await new Promise((r) => setTimeout(r, Math.min(10000, blockedUntil - t)));
      continue;
    }
    const at = Math.max(t, nextSlot);
    nextSlot = at + MIN_GAP_MS;
    if (at > t) await new Promise((r) => setTimeout(r, at - t));
    return;
  }
}

/** 取 GBK 页面；带重试与冷却 */
async function fetchGbk(path: string, timeoutMs = 15000): Promise<string> {
  if (Date.now() < siteBlockedUntil) {
    throw new Error("源站拒绝服务器 IP（403），改用客户端直连");
  }
  const url = path.startsWith("http") ? path : `${BASE}${path}`;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await waitSlot();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          "user-agent": UA,
          accept: "text/html,application/xhtml+xml",
          "accept-language": "zh-CN,zh;q=0.9",
          referer: `${BASE}/`,
        },
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (res.status === 403) {
        siteBlockedUntil = Date.now() + 10 * 60 * 1000;
        throw new Error("源站拒绝服务器 IP（403）");
      }
      if (res.status === 429) {
        blockedUntil = Date.now() + 60000;
        throw new Error(`源站 HTTP ${res.status}`);
      }
      if (!res.ok) throw new Error(`源站 HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      return new TextDecoder("gbk").decode(buf);
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (/40[13]|429/.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, 700 + attempt * 700));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/* ---------------- 解析工具 ---------------- */

const strip = (s: string) =>
  s
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

const dir = (aid: string) => (Number(aid) < 1000 ? "0" : String(aid)[0]);

export function coverOf(aid: string) {
  return `${IMG}/image/${dir(aid)}/${aid}/${aid}s.jpg`;
}

/* ---------------- 书目 ---------------- */

export type Wk8Item = { aid: string; title: string; author: string; cover: string; url: string };

/** sitemap 里的全部作品 aid（4328 本） */
async function aids(): Promise<string[]> {
  const key = "wk8:aids";
  const hit = readCache<string[]>(key);
  if (hit && now() - hit.updatedAt < TTL.list) return hit.payload;

  const xml = await fetchGbk("/sitemap.xml", 20000);
  const ids: string[] = [];
  const re = /<loc>[^<]*\/book\/(\d+)\.htm<\/loc>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  ids.sort((a, b) => Number(b) - Number(a));
  if (ids.length) writeCache(key, ids);
  return ids;
}

export type Wk8Detail = {
  aid: string;
  title: string;
  author: string;
  status: string;
  intro: string;
  cover: string;
  volumes: { vid: string; name: string; restricted?: boolean }[];
  restricted?: boolean;
};

export async function detail(aid: string): Promise<Wk8Detail | null> {
  const key = `wk8:detail:${aid}`;
  const hit = readCache<Wk8Detail>(key);
  if (hit && now() - hit.updatedAt < TTL.detail) return hit.payload;

  try {
    const html = await fetchGbk(`/book/${aid}.htm`);
    const titleRaw = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
    const parts = titleRaw.split(/\s+-\s+/);
    const title = (parts[0] || `作品 ${aid}`).trim();
    const author = (parts[1] || "").trim();
    const press = (parts[2] || "").trim();

    const introM =
      html.match(/<div[^>]*class="intro"[^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/内容简介[：:]?([\s\S]{0,2000}?)<\/td>/i);
    const intro = introM ? strip(introM[1]).slice(0, 800) : "";

    const status = /已完[结結]/.test(html) ? "完结" : /连载中/.test(html) ? "连载" : "";

    const d: Wk8Detail = {
      aid: String(aid),
      title: title.replace(/\(.*?\)$/, "").trim() || `作品 ${aid}`,
      author: author || press,
      status,
      intro,
      cover: coverOf(String(aid)),
      volumes: [],
    };
    writeCache(key, d);
    return d;
  } catch (e) {
    console.warn("[wk8] detail fail", aid, e instanceof Error ? e.message : String(e));
    return hit ? hit.payload : null;
  }
}

/** 目录：一个 index.htm 里同时含卷名与章节 */
export async function toc(aid: string): Promise<{
  detail: Wk8Detail | null;
  chapters: { cid: string; title: string; vid: string; volName: string }[];
  restricted?: boolean;
} | null> {
  const key = `wk8:toc:${aid}`;
  const hit = readCache<{ detail: Wk8Detail | null; chapters: { cid: string; title: string; vid: string; volName: string }[] }>(key);
  if (hit && now() - hit.updatedAt < TTL.toc && hit.payload.chapters.length) return hit.payload;

  const d = await detail(aid);
  if (!d) return hit ? hit.payload : null;

  try {
    const html = await fetchGbk(`/novel/${dir(aid)}/${aid}/index.htm`);
    const chapters: { cid: string; title: string; vid: string; volName: string }[] = [];
    const volumes: { vid: string; name: string }[] = [];

    // 卷：<td class="vcss" ... vid="1">第一卷 …</td>
    const volRe = /<td[^>]*class="vcss"[^>]*(?:vid="(\d+)")?[^>]*>([\s\S]*?)<\/td>/gi;
    let vm: RegExpExecArray | null;
    while ((vm = volRe.exec(html))) {
      const name = strip(vm[2]);
      if (name && !volumes.some((v) => v.name === name)) {
        volumes.push({ vid: vm[1] || String(volumes.length + 1), name });
      }
    }

    // 章节：<td class="ccss"><a href="2.htm">序章 …</a></td>
    let currentVol = volumes[0]?.name || "";
    const tokenRe = /<td[^>]*class="vcss"[^>]*>([\s\S]*?)<\/td>|<td[^>]*class="ccss"[^>]*>\s*<a[^>]*href="(\d+)\.htm"[^>]*>([\s\S]*?)<\/a>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(html))) {
      if (tm[1] !== undefined) {
        currentVol = strip(tm[1]);
      } else {
        const cid = tm[2];
        const name = strip(tm[3]);
        if (!cid || !name) continue;
        if (chapters.some((c) => c.cid === cid)) continue;
        chapters.push({ cid, title: name, vid: "", volName: currentVol });
      }
    }

    const detailWithVols: Wk8Detail = { ...d, volumes };
    const payload = { detail: detailWithVols, chapters };
    if (chapters.length) writeCache(key, payload);
    if (volumes.length) writeCache(`wk8:detail:${aid}`, detailWithVols);
    return payload;
  } catch (e) {
    console.warn("[wk8] toc fail", aid, e instanceof Error ? e.message : String(e));
    return hit ? hit.payload : null;
  }
}

/** 正文 */
export async function chapter(aid: string, cid: string): Promise<{ title: string; text: string; images: string[] } | null> {
  const key = `wk8:chapter:${aid}:${cid}`;
  const hit = readCache<{ title: string; text: string; images: string[] }>(key);
  if (hit && hit.payload.text && hit.payload.text.length > 20) return hit.payload;

  try {
    const html = await fetchGbk(`/novel/${dir(aid)}/${aid}/${cid}.htm`);
    const bodyM = html.match(/<div[^>]*id="content"[^>]*>([\s\S]*?)<\/div>/i);
    if (!bodyM) return hit ? hit.payload : null;

    const images: string[] = [];
    bodyM[1].replace(/<img[^>]+src="([^"]+)"/gi, (_m, src: string) => {
      images.push(src.startsWith("http") ? src : `${BASE}${src}`);
      return "";
    });

    const text = bodyM[1]
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div)>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/[（(]?\s*轻小说文库[^）)]*[）)]?/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const titleM = html.match(/<title>([^<]*)<\/title>/i);
    const title = (titleM ? strip(titleM[1]).split(/\s+-\s+/)[0] : "").trim();

    const payload = { title, text, images };
    if (text.length > 20) writeCache(key, payload);
    return payload;
  } catch (e) {
    console.warn("[wk8] chapter fail", aid, cid, e instanceof Error ? e.message : String(e));
    return hit ? hit.payload : null;
  }
}

/** 目录分页（书名来自详情缓存，没有就留空由客户端显示代号） */
export async function catalog(offset: number, limit: number): Promise<{
  total: number;
  indexed: number;
  items: Wk8Item[];
}> {
  const ids = await aids();
  const slice = ids.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, Math.min(120, limit)));
  const items: Wk8Item[] = slice.map((aid) => {
    const d = readCache<Wk8Detail>(`wk8:detail:${aid}`);
    return {
      aid,
      title: d ? d.payload.title : "",
      author: d ? d.payload.author : "",
      cover: coverOf(aid),
      url: `${BASE}/book/${aid}.htm`,
    };
  });

  // 顺手补几本没抓过的标题，翻页越用越全
  const unknown = items.filter((x) => !x.title).map((x) => x.aid).slice(0, 4);
  if (unknown.length) {
    const deadline = Date.now() + 4500;
    for (const aid of unknown) {
      if (Date.now() > deadline) break;
      try {
        const d = await detail(aid);
        if (!d) continue;
        const item = items.find((x) => x.aid === aid);
        if (item) {
          item.title = d.title;
          item.author = d.author;
        }
      } catch {
        /* 单本失败不影响整页 */
      }
    }
  }

  const indexedRow = get<{ n: number }>("SELECT COUNT(*) AS n FROM book_cache WHERE key LIKE 'wk8:detail:%'");
  return { total: ids.length, indexed: indexedRow?.n ?? 0, items };
}

/** 本地索引搜索（书名 / 作者） */
export async function search(q: string): Promise<{ indexed: number; items: Wk8Item[] }> {
  const kw = q.trim();
  const indexedRow = get<{ n: number }>("SELECT COUNT(*) AS n FROM book_cache WHERE key LIKE 'wk8:detail:%'");
  const indexed = indexedRow?.n ?? 0;
  if (!kw) return { indexed, items: [] };

  const rows = all<{ payload: string }>(
    `SELECT payload FROM book_cache WHERE key LIKE 'wk8:detail:%' AND payload LIKE ? LIMIT 60`,
    `%${kw}%`,
  );
  const items: Wk8Item[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    try {
      const d = JSON.parse(row.payload) as Wk8Detail;
      if (!d?.aid || seen.has(d.aid)) continue;
      if (!(d.title || "").includes(kw) && !(d.author || "").includes(kw)) continue;
      seen.add(d.aid);
      items.push({ aid: d.aid, title: d.title, author: d.author || "", cover: d.cover || coverOf(d.aid), url: `${BASE}/book/${d.aid}.htm` });
    } catch {
      /* 跳过坏缓存 */
    }
  }
  return { indexed, items };
}

/** 逐批建索引（书名/作者），失败跳过 */
export async function indexBatch(limit = 20): Promise<{ total: number; indexed: number; remaining: number; added: number }> {
  const ids = await aids();
  const missing: string[] = [];
  for (const aid of ids) {
    const d = readCache<Wk8Detail>(`wk8:detail:${aid}`);
    if (!d) missing.push(aid);
  }
  const total = ids.length;
  const before = total - missing.length;
  let added = 0;
  for (const aid of missing.slice(0, Math.max(1, Math.min(60, limit)))) {
    const d = await detail(aid);
    if (d) added += 1;
  }
  return { total, indexed: before + added, remaining: Math.max(0, missing.length - added), added };
}
