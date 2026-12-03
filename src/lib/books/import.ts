import { upsertBook } from "@/lib/books/library";
import { splitChapters } from "@/lib/books/txt";
import { fetchBookTxt, fetchBookHtml } from "@/lib/books/relay";

export type ImportResult = {
  aid: string;
  ok: boolean;
  chapters?: number;
  title?: string;
  error?: string;
  ms?: number;
};

type Meta = { title: string; author: string; press: string; intro: string; cover: string };

function parseMeta(html: string, aid: string): Meta {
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
  const dir = Number(aid) < 1000 ? "0" : aid[0];
  return {
    title: (parts[0] || "").trim() || `作品 ${aid}`,
    author: (parts[1] || "").trim(),
    press: (parts[2] || "").trim(),
    intro: introM ? strip(introM[1]).slice(0, 900) : "",
    cover: `http://img.wenku8.com/image/${dir}/${aid}/${aid}s.jpg`,
  };
}

/** 导入一本：正文 + 元数据 → 分章 → 入库（整本替换） */
export async function importBook(aid: string): Promise<ImportResult> {
  const t0 = Date.now();
  try {
    const [txt, html] = await Promise.all([
      fetchBookTxt(aid),
      fetchBookHtml(aid).catch(() => ""),
    ]);
    const meta = parseMeta(html, aid);
    const chapters = splitChapters(txt);
    if (!chapters.length) throw new Error("没解析出章节");

    const r = upsertBook({
      aid,
      title: meta.title,
      author: meta.author,
      press: meta.press,
      intro: meta.intro,
      cover: meta.cover,
      chapters: chapters.map((c, i) => ({ cid: String(i + 1), title: c.title, text: c.text })),
    });

    return { aid, ok: true, chapters: r.chapters, title: meta.title, ms: Date.now() - t0 };
  } catch (e) {
    return { aid, ok: false, error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 };
  }
}
