"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { upsertBook, deleteBook } from "@/lib/books/library";
import { splitChapters, decodeText } from "@/lib/books/txt";

export type LibResult = { ok: boolean; message: string; chapters?: number };

/** 后台上传整本 TXT：文件名当书名，正文自动分章 */
export async function uploadBookTxt(formData: FormData): Promise<LibResult> {
  await requireAdmin();

  const file = formData.get("file");
  const aidRaw = String(formData.get("aid") || "").trim();
  const titleRaw = String(formData.get("title") || "").trim();
  const author = String(formData.get("author") || "").trim();
  const press = String(formData.get("press") || "").trim();

  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "请选择一个 TXT 文件" };
  }
  if (file.size > 30 * 1024 * 1024) {
    return { ok: false, message: "文件太大（上限 30MB）" };
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const text = decodeText(buf);
  const chapters = splitChapters(text);
  if (!chapters.length) return { ok: false, message: "没解析出章节内容" };

  const filename = (file.name || "").replace(/\.[^.]+$/, "");
  const aid = aidRaw || `txt-${Date.now().toString(36)}`;
  const title = titleRaw || filename || `作品 ${aid}`;

  const r = upsertBook({
    aid,
    title,
    author,
    press,
    intro: String(formData.get("intro") || ""),
    cover: String(formData.get("cover") || ""),
    chapters: chapters.map((c, i) => ({ cid: String(i + 1), title: c.title, text: c.text })),
  });

  revalidatePath("/admin/library");
  return { ok: true, message: `已导入《${title}》${r.chapters} 章`, chapters: r.chapters };
}

/** 删除一本书 */
export async function removeBook(formData: FormData): Promise<LibResult> {
  await requireAdmin();
  const aid = String(formData.get("aid") || "").trim();
  if (!aid) return { ok: false, message: "缺少 aid" };
  deleteBook(aid);
  revalidatePath("/admin/library");
  return { ok: true, message: "已删除" };
}
