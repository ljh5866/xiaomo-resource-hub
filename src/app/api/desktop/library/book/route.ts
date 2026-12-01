import { desktopUser, unauthorized } from "@/lib/desktop/auth";
import { getBook } from "@/lib/books/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/desktop/library/book?aid=4401 —— 云端详情 + 章节列表 */
export async function GET(req: Request) {
  const user = desktopUser(req);
  if (!user) return unauthorized();
  const aid = new URL(req.url).searchParams.get("aid") || "";
  if (!aid) return Response.json({ ok: false, message: "缺少 aid" }, { status: 400 });
  const { book, chapters } = getBook(aid);
  if (!book) return Response.json({ ok: false, message: "云端还没有这本书" }, { status: 404 });
  return Response.json({ ok: true, book, chapters });
}
