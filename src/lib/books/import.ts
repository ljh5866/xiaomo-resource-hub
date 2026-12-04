import { upsertBook } from "@/lib/books/library";
import { splitChapters } from "@/lib/books/txt";
import { bookTxt } from "@/lib/books/source";

export type ImportInput = { aid: string; title?: string; author?: string; press?: string };

export type ImportResult = {
  aid: string;
  ok: boolean;
  chapters?: number;
  title?: string;
  error?: string;
  ms?: number;
};

/**
 * 导入一本：正文 → 分章 → 整本替换入库。
 * 说明：源站书籍页（www.wenku8.net）会 403，所以书名/作者由调用方提供，
 * 没提供就用「作品 {aid}」占位，入库后可在后台改。
 */
export async function importBook(input: ImportInput): Promise<ImportResult> {
  const { aid, title, author, press } = input;
  const t0 = Date.now();
  try {
    const txt = await bookTxt(aid);
    const chapters = splitChapters(txt);
    if (!chapters.length) throw new Error("没解析出章节");

    const dir = Number(aid) < 1000 ? "0" : aid[0];
    const r = upsertBook({
      aid,
      title: (title || "").trim() || `作品 ${aid}`,
      author: (author || "").trim(),
      press: (press || "").trim(),
      intro: "",
      cover: `http://img.wenku8.com/image/${dir}/${aid}/${aid}s.jpg`,
      chapters: chapters.map((c, i) => ({ cid: String(i + 1), title: c.title, text: c.text })),
    });

    return { aid, ok: true, chapters: r.chapters, title: (title || "").trim() || `作品 ${aid}`, ms: Date.now() - t0 };
  } catch (e) {
    return { aid, ok: false, error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 };
  }
}
