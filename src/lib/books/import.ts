import { upsertBook } from "@/lib/books/library";
import { splitChapters, decodeText } from "@/lib/books/txt";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** 从 wenku8 拉整本 TXT（dl.wenku8.com 与 www 不是同一台，可能不被封） */
async function fetchBookTxt(aid: string): Promise<Buffer> {
  const url = `https://dl.wenku8.com/packtxt.php?aid=${aid}&vid=all&type=gbk`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120000);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, referer: `https://www.wenku8.net/book/${aid}.htm` },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`源站 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) throw new Error(`正文过短（${buf.length} 字节）`);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

/** 书页元数据（书名/作者/文库/简介） */
async function fetchMeta(aid: string): Promise<{ title: string; author: string; press: string; intro: string; cover: string }> {
  const dir = Number(aid) < 1000 ? "0" : aid[0];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(`https://www.wenku8.net/book/${aid}.htm`, {
      headers: { "user-agent": UA, referer: "https://www.wenku8.net/" },
      signal: ctrl.signal,
    });
    const html = decodeText(Buffer.from(await res.arrayBuffer()));
    const raw = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
    const parts = raw.split(/\s+-\s+/);
    const strip = (s: string) =>
      s
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const introM =
      html.match(/<div[^>]*class="intro"[^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/内容简介[：:]?([\s\S]{0,1500}?)<\/td>/i);
    return {
      title: (parts[0] || "").trim(),
      author: (parts[1] || "").trim(),
      press: (parts[2] || "").trim(),
      intro: introM ? strip(introM[1]).slice(0, 900) : "",
      cover: `http://img.wenku8.com/image/${dir}/${aid}/${aid}s.jpg`,
    };
  } catch {
    return { title: "", author: "", press: "", intro: "", cover: `http://img.wenku8.com/image/${dir}/${aid}/${aid}s.jpg` };
  } finally {
    clearTimeout(timer);
  }
}

export type ImportResult = { aid: string; ok: boolean; chapters?: number; title?: string; error?: string };

/** 导入一本：拉正文 → 分章 → 入库 */
export async function importBook(aid: string): Promise<ImportResult> {
  try {
    const [buf, meta] = await Promise.all([fetchBookTxt(aid), fetchMeta(aid)]);
    const chapters = splitChapters(decodeText(buf));
    if (!chapters.length) throw new Error("没解析出章节");
    const r = upsertBook({
      aid,
      title: meta.title || `作品 ${aid}`,
      author: meta.author,
      press: meta.press,
      intro: meta.intro,
      cover: meta.cover,
      chapters: chapters.map((c, i) => ({ cid: String(i + 1), title: c.title, text: c.text })),
    });
    return { aid, ok: true, chapters: r.chapters, title: meta.title || `作品 ${aid}` };
  } catch (e) {
    return { aid, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
