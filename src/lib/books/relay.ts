import { all, get, run } from "@/db/client";

/**
 * 轻小说元数据中继。
 * 只做四件事：书单 / 详情 / 目录 / 搜索，返回小 JSON，落 book_cache 表。
 * 正文不进这里（客户端直连抓，避免带宽与责任）。
 */
const BASE = "https://www.linovelib.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TTL = {
  list: 10 * 60,
  detail: 24 * 3600,
  toc: 24 * 3600,
  search: 10 * 60,
};

/** 抓取失败的作品，30 分钟内不再重试（否则建索引会卡在同一批） */
const failedAids = new Map<string, number>();
const FAIL_TTL_MS = 30 * 60 * 1000;

function markFailed(aid: string) {
  failedAids.set(aid, Date.now() + FAIL_TTL_MS);
}

function isFailed(aid: string) {
  const until = failedAids.get(aid);
  if (!until) return false;
  if (Date.now() > until) {
    failedAids.delete(aid);
    return false;
  }
  return true;
}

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

function now() {
  return Math.floor(Date.now() / 1000);
}

/* ---------------- 全局限速（源站会返回 429） ---------------- */

let nextSlot = 0; // 下一次允许发起请求的时间
let blockedUntil = 0; // 遇到 429 后的冷却截止
const MIN_GAP_MS = 1200;

async function waitSlot() {
  for (;;) {
    const nowMs = Date.now();
    if (nowMs < blockedUntil) {
      const wait = Math.min(15000, blockedUntil - nowMs);
      if (wait <= 0) continue;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const at = Math.max(nowMs, nextSlot);
    nextSlot = at + MIN_GAP_MS;
    if (at > nowMs) {
      await new Promise((r) => setTimeout(r, at - nowMs));
    }
    return;
  }
}

function noteStatus(status: number) {
  if (status === 429) blockedUntil = Date.now() + 45000;
}

async function fetchHtml(pathOrUrl: string, timeoutMs = 12000): Promise<string> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fetchHtmlOnce(pathOrUrl, timeoutMs);
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (/429/.test(msg)) throw e; // 限流交给上层冷却，不重试
      await new Promise((r) => setTimeout(r, 600 + attempt * 600));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function fetchHtmlOnce(pathOrUrl: string, timeoutMs = 12000): Promise<string> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${BASE}${pathOrUrl}`;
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
    noteStatus(res.status);
    if (!res.ok) throw new Error(`源站 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    // 源站混用编码：正文页常是 GBK，其它页 UTF-8
    const head = buf.subarray(0, 2048).toString("latin1");
    const isGbk = /charset\s*=\s*["']?(gb2312|gbk|gb18030)/i.test(head);
    if (isGbk) {
      try {
        return new TextDecoder("gbk").decode(buf);
      } catch {
        /* 回退 utf-8 */
      }
    }
    return buf.toString("utf8");
  } finally {
    clearTimeout(timer);
  }
}

/** 从 `<div id="TextContent">` 起按 div 配对找到真正的结束位置 */
function sliceContainer(html: string, marker: string): string {
  const start = html.indexOf(marker);
  if (start < 0) return "";
  const open = html.lastIndexOf("<div", start);
  const from = open >= 0 ? open : start;
  let depth = 0;
  const re = /<div\b|<\/div>/gi;
  re.lastIndex = from;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[0].toLowerCase().startsWith("</")) {
      depth -= 1;
      if (depth === 0) return html.slice(from, m.index + m[0].length);
    } else {
      depth += 1;
    }
    if (re.lastIndex > html.length) break;
  }
  return html.slice(from, from + 200000);
}

const strip = (s: string) =>
  s
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

const abs = (u: string) => (u.startsWith("http") ? u : `${BASE}${u.startsWith("/") ? "" : "/"}${u}`);

/** 封面有固定规律：/files/article/image/{首位|0}/{aid}/{aid}s.jpg（aid<1000 用 0 目录） */
function coverOf(aid: string) {
  const dir = Number(aid) < 1000 ? "0" : String(aid)[0];
  return `${BASE}/files/article/image/${dir}/${aid}/${aid}s.jpg`;
}

export type BookItem = { aid: string; title: string; author: string; cover: string; url: string };

/** 首页书单 */
export async function listBooks(): Promise<BookItem[]> {
  const key = "linovelib:list";
  const hit = readCache<BookItem[]>(key);
  if (hit && now() - hit.updatedAt < TTL.list) return hit.payload;

  try {
    const html = await fetchHtml("/");
    const items: BookItem[] = [];
    const seen = new Set<string>();
    const re = /<a[^>]+href="\/novel\/(\d+)\.html"[^>]*>([\s\S]{0,400}?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html))) {
      const aid = m[1];
      if (seen.has(aid)) continue;
      const inner = m[2];
      const img = inner.match(/<img[^>]+src="([^"]+)"/i);
      const alt = inner.match(/alt="([^"]+)"/i);
      const title = (alt ? alt[1] : strip(inner)).trim();
      if (!title || title.length < 2) continue;
      seen.add(aid);
      items.push({
        aid,
        title,
        author: "",
        cover: img ? abs(img[1]) : coverOf(aid),
        url: `${BASE}/novel/${aid}.html`,
      });
      if (items.length >= 60) break;
    }
    if (items.length) writeCache(key, items);
    return items;
  } catch {
    return hit ? hit.payload : [];
  }
}

export type BookDetail = {
  aid: string;
  title: string;
  author: string;
  status: string;
  intro: string;
  cover: string;
  volumes: { vid: string; name: string; restricted?: boolean }[];
  /** 源站标注「没有可阅读的章节」（审核未通过 / 需权限） */
  restricted?: boolean;
};

/** 详情 + 卷列表 */
export async function bookDetail(aid: string): Promise<BookDetail | null> {
  const key = `linovelib:detail:${aid}`;
  const hit = readCache<BookDetail>(key);
  // 老缓存可能是"0 卷"（旧解析规则漏了 javascript: 卷），这种要重抓
  const usable =
    hit &&
    now() - hit.updatedAt < TTL.detail &&
    hit.payload &&
    ((hit.payload.volumes && hit.payload.volumes.length > 0) || hit.payload.restricted);
  if (usable) return hit!.payload;

  try {
    const html = await fetchHtml(`/novel/${aid}.html`);
    const name = html.match(/<h1[^>]*class="book-name"[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<div class="book-name">([\s\S]*?)<\/div>/i);
    const img = html.match(/<div class="book-img[^"]*">[\s\S]{0,300}?<img[^>]+src="([^"]+)"/i);
    const infoBlock = html.match(/<div class="book-info">([\s\S]*?)<\/div>\s*<div class="book-dec/i) || html.match(/<div class="book-info">([\s\S]*?)<\/div>/i);
    const dec = html.match(/<div class="book-dec[^"]*">([\s\S]*?)<\/div>/i);
    const infoText = infoBlock ? strip(infoBlock[1]) : "";
    const stateText = (html.match(/<a[^>]+class="state"[^>]*>([\s\S]*?)<\/a>/i) || [])[1] || "";

    const author =
      (infoText.match(/作\s*者[：:]\s*([^\s|/]+)/) || [])[1] ||
      (infoText.match(/译\s*者[：:]\s*([^\s|/]+)/) || [])[1] ||
      "";
    const status = strip(stateText) || (infoText.match(/(连载中|連載中|已完结|已完結|暂停|暫停)/) || [])[1] || "";

    const volumes: { vid: string; name: string; restricted?: boolean }[] = [];
    const addVol = (vid: string, vname: string, restricted: boolean) => {
      if (!vid || !vname) return;
      if (volumes.some((v) => v.vid === vid)) return;
      volumes.push({ vid, name: vname, restricted });
    };
    // 普通卷：href="/novel/{aid}/vol_{vid}.html"
    const volRe = /href="\/novel\/\d+\/vol_(\d+)\.html"[^>]*?(?:title="([^"]*)")?[^>]*>([\s\S]{0,300}?)<\/a>/gi;
    let vm: RegExpExecArray | null;
    while ((vm = volRe.exec(html))) {
      addVol(vm[1], (vm[2] || "").trim() || strip(vm[3]), false);
    }
    // 受限卷：<a href="javascript:;" aria-disabled="true" data-id="326494" title="…">
    const lockedRe = /<a[^>]*href="javascript:;"[^>]*data-id="(\d+)"[^>]*title="([^"]+)"[^>]*>/gi;
    while ((vm = lockedRe.exec(html))) {
      addVol(vm[1], strip(vm[2]), true);
    }
    const restricted = /沒有可閱讀的章節|没有可阅读的章节|無法閱讀|无法阅读/.test(html);
    volumes.sort((a, b) => {
      const rank = (n: string) => (/番外|特典|短篇|外传|外傳|后记|後記/.test(n) ? 1 : 0);
      return rank(a.name) - rank(b.name);
    });

    const detail: BookDetail = {
      aid: String(aid),
      title: name ? strip(name[1]) : `作品 ${aid}`,
      author,
      status,
      intro: dec ? strip(dec[1]) : "",
      cover: img ? abs(img[1]) : coverOf(String(aid)),
      volumes,
      restricted,
    };
    writeCache(key, detail);
    return detail;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 429 是限流，属于"等一会儿再来"，不能当成这本书不存在
    if (!/429/.test(msg)) markFailed(String(aid));
    console.warn("[books] detail fail", aid, msg);
    return hit ? hit.payload : null;
  }
}

/** 目录：详情 + 各卷章节，卷页并发 3 路 */
export async function bookToc(aid: string): Promise<{
  detail: BookDetail | null;
  chapters: { cid: string; title: string; vid: string; volName: string }[];
  restricted?: boolean;
} | null> {
  const key = `linovelib:toc:${aid}`;
  const hit = readCache<{ detail: BookDetail | null; chapters: { cid: string; title: string; vid: string; volName: string }[]; restricted?: boolean }>(
    key,
  );
  // 只有真的拿到章节（或确认受限）才用缓存，避免"0 章"缓存永久卡住
  if (hit && now() - hit.updatedAt < TTL.toc) {
    const cached = hit.payload;
    if (cached && (cached.chapters.length > 0 || cached.restricted)) return cached;
  }

  const detail = await bookDetail(aid);
  if (!detail) return hit ? hit.payload : null;

  const chapters: { cid: string; title: string; vid: string; volName: string }[] = [];
  const queue = detail.volumes.slice();

  const worker = async () => {
    for (;;) {
      const v = queue.shift();
      if (!v) return;
      try {
        const html = await fetchHtml(`/novel/${aid}/vol_${v.vid}.html`);
        const re = /href="\/novel\/\d+\/(\d+)\.html"[^>]*?(?:title="([^"]*)")?[^>]*>([\s\S]{0,200}?)<\/a>/gi;
        let m: RegExpExecArray | null;
        while ((m = re.exec(html))) {
          const cid = m[1];
          const title = (m[2] || "").trim() || strip(m[3]);
          if (!title) continue;
          if (chapters.some((c) => c.cid === cid)) continue;
          chapters.push({ cid, title, vid: v.vid, volName: v.name });
        }
      } catch {
        /* 单卷失败不影响整体 */
      }
    }
  };

  await Promise.all([worker(), worker(), worker()]);

  const onlyLocked = detail.volumes.length > 0 && detail.volumes.every((v) => v.restricted);
  const payload = {
    detail,
    chapters,
    restricted: chapters.length === 0 && (detail.restricted || onlyLocked),
  };
  if (chapters.length) writeCache(key, payload);
  return payload;
}

/** 正文：源站正文是静态 HTML（实测 1.3s 拿到全文），服务器缓存 30 天 */
export async function bookChapter(
  aid: string,
  cid: string,
): Promise<{ title: string; text: string; images: string[] } | null> {
  const key = `linovelib:chapter:${aid}:${cid}`;
  const hit = readCache<{ title: string; text: string; images: string[] }>(key);
  if (hit && hit.payload.text && hit.payload.text.length > 20) return hit.payload;

  try {
    const html = await fetchHtml(`/novel/${aid}/${cid}.html`, 15000);

    const titleM =
      html.match(/<div id="mlfy_main_text">\s*<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = titleM ? strip(titleM[1]) : "";

    const block = sliceContainer(html, 'id="TextContent"');
    if (!block) return hit ? hit.payload : null;

    const images: string[] = [];
    block.replace(/<img[^>]+src="([^"]+)"/gi, (_m, src) => {
      images.push(abs(src));
      return "";
    });

    let text = block
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h\d)>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\(adsbygoogle[\s\S]*?\);/g, " ")
      .replace(/[（(]\s*本章完\s*[）)]/g, "")
      .replace(/[（(]\s*內容?容?加載失敗[^）)]*[）)]/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const payload = { title, text, images };
    if (text.length > 20) writeCache(key, payload);
    return payload;
  } catch {
    return hit ? hit.payload : null;
  }
}

/** 全站作品目录：sitemap.xml 里有全部作品的 aid（5600+） */
async function siteAids(): Promise<string[]> {
  const key = "linovelib:aidlist";
  const hit = readCache<string[]>(key);
  if (hit && now() - hit.updatedAt < 24 * 3600) return hit.payload;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(`${BASE}/sitemap.xml`, {
      headers: { "user-agent": UA },
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`sitemap HTTP ${res.status}`);
    const xml = await res.text();
    const ids: string[] = [];
    const re = /<loc>[^<]*\/novel\/(\d+)\.html<\/loc>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml))) {
      if (!ids.includes(m[1])) ids.push(m[1]);
    }
    ids.sort((a, b) => Number(b) - Number(a)); // 新号在前，通常也是新书
    if (ids.length) writeCache(key, ids);
    return ids;
  } catch {
    return hit ? hit.payload : [];
  } finally {
    clearTimeout(timer);
  }
}

export type CatalogItem = { aid: string; title: string | null; author: string; cover: string };

/**
 * 目录分页 + 增量补全：
 * 每次请求最多为 12 个还没抓过的作品补标题（并发 4、总预算 7s），结果进缓存，
 * 所以翻几页之后书库会越用越全。
 */
export async function bookCatalog(offset: number, limit: number): Promise<{
  total: number;
  offset: number;
  limit: number;
  indexed: number;
  items: CatalogItem[];
}> {
  const aids = await siteAids();
  const total = aids.length;
  const slice = aids.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, Math.min(120, limit)));

  const items: CatalogItem[] = slice.map((aid) => {
    const d = readCache<BookDetail>(`linovelib:detail:${aid}`);
    return {
      aid,
      title: d ? d.payload.title : null,
      author: d ? d.payload.author : "",
      cover: coverOf(aid),
    };
  });

  const unknown = items.filter((x) => !x.title).map((x) => x.aid).slice(0, 6);
  if (unknown.length) {
    const deadline = Date.now() + 5000;
    const queue = unknown.slice();
    const worker = async () => {
      for (;;) {
        const aid = queue.shift();
        if (!aid || Date.now() > deadline) return;
        try {
          const d = await bookDetail(aid);
          if (d) {
            const item = items.find((x) => x.aid === aid);
            if (item) {
              item.title = d.title;
              item.author = d.author;
            }
          }
        } catch {
          /* 单个失败不影响整页 */
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  }

  const indexed = items.filter((x) => x.title).length;
  return { total, offset, limit, indexed, items };
}

/* ---------------- 本地索引（书名 / 作者可搜） ---------------- */

/** 用 SQL LIKE 在已缓存的详情里做书名 / 作者搜索（5600 行量级，毫秒级） */
export async function searchIndexed(q: string): Promise<{ indexed: number; items: BookItem[] }> {
  const kw = q.trim();
  const totalRow = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM book_cache WHERE key LIKE 'linovelib:detail:%'",
  );
  const indexed = totalRow?.n ?? 0;
  if (!kw) return { indexed, items: [] };

  const rows = all<{ payload: string }>(
    `SELECT payload FROM book_cache
     WHERE key LIKE 'linovelib:detail:%' AND payload LIKE ?
     LIMIT 60`,
    `%${kw}%`,
  );
  const list = rows;
  const items: BookItem[] = [];
  const seen = new Set<string>();
  for (const row of list) {
    try {
      const d = JSON.parse(row.payload) as BookDetail;
      if (!d || !d.aid || seen.has(d.aid)) continue;
      const hitTitle = (d.title || "").includes(kw);
      const hitAuthor = (d.author || "").includes(kw);
      if (!hitTitle && !hitAuthor) continue;
      seen.add(d.aid);
      items.push({
        aid: d.aid,
        title: d.title,
        author: d.author || "",
        cover: d.cover || coverOf(d.aid),
        url: `${BASE}/novel/${d.aid}.html`,
      });
    } catch {
      /* 跳过坏缓存 */
    }
  }
  return { indexed, items };
}

/** 建索引：逐批抓详情页填标题/作者，返回剩余数量 */
export async function indexBatch(limit = 40): Promise<{
  total: number;
  indexed: number;
  remaining: number;
  added: number;
  rateLimited: boolean;
}> {
  const aids = await siteAids();
  const remainingAids: string[] = [];
  for (const aid of aids) {
    if (isFailed(aid)) continue;
    const d = readCache<BookDetail>(`linovelib:detail:${aid}`);
    if (!d) remainingAids.push(aid);
  }
  const total = aids.length;
  const indexedBefore = total - remainingAids.length;
  const batch = remainingAids.slice(0, Math.max(1, Math.min(120, limit)));

  let added = 0;
  let rateLimited = false;
  const queue = batch.slice();
  const worker = async () => {
    for (;;) {
      const aid = queue.shift();
      if (!aid) return;
      try {
        const d = await bookDetail(aid);
        if (d) added += 1;
        else if (Date.now() < blockedUntil) rateLimited = true;
      } catch (e) {
        if (/429/.test(e instanceof Error ? e.message : String(e))) rateLimited = true;
        else markFailed(aid);
      }
    }
  };
  await worker();

  // 失败过的作品不再计入 remaining，避免"永远建不完"
  const stillMissing = remainingAids.filter((aid) => !isFailed(aid)).length - added;
  return {
    total,
    indexed: indexedBefore + added,
    remaining: Math.max(0, stillMissing),
    added,
    rateLimited,
  };
}

/** 搜索：先查本地索引，再试源站（源站要过验证时返回 gated） */
export async function searchBooks(q: string): Promise<{ gated: boolean; items: BookItem[] }> {
  const key = `linovelib:search:${q}`;
  const hit = readCache<{ gated: boolean; items: BookItem[] }>(key);
  if (hit && now() - hit.updatedAt < TTL.search) return hit.payload;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(`${BASE}/S6/`, {
      method: "POST",
      headers: {
        "user-agent": UA,
        "content-type": "application/x-www-form-urlencoded",
        referer: `${BASE}/`,
      },
      body: new URLSearchParams({ searchkey: q }).toString(),
      signal: ctrl.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    const html = await res.text();
    const gated = /搜索验证|verify/i.test(html) && !/\/novel\/\d+\.html/.test(html);
    const items: BookItem[] = [];
    if (!gated) {
      const re = /<a[^>]+href="\/novel\/(\d+)\.html"[^>]*>([\s\S]{0,300}?)<\/a>/gi;
      const seen = new Set<string>();
      let m: RegExpExecArray | null;
      while ((m = re.exec(html))) {
        if (seen.has(m[1])) continue;
        const t = strip(m[2]);
        if (!t) continue;
        seen.add(m[1]);
        items.push({ aid: m[1], title: t, author: "", cover: "", url: `${BASE}/novel/${m[1]}.html` });
        if (items.length >= 30) break;
      }
    }
    const payload = { gated, items };
    writeCache(key, payload);
    return payload;
  } catch {
    return hit ? hit.payload : { gated: false, items: [] };
  }
}
