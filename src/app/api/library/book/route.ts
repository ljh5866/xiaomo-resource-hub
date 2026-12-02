import { getBook } from "@/lib/books/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/library/book?aid= —— 公开详情 + 目录（无需登录） */
export async function GET(req: Request) {
  const aid = new URL(req.url).searchParams.get("aid") || "";
  if (!aid) return Response.json({ ok: false, message: "缺少 aid" }, { status: 400 });
  const { book, chapters } = getBook(aid);
  if (!book) return Response.json({ ok: false, message: "书库里没有这本书" }, { status: 404 });
  return Response.json({ ok: true, book, chapters }, { headers: { "cache-control": "public, max-age=300" } });
}
