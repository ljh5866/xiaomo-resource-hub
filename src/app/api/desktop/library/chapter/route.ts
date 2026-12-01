import { desktopUser, unauthorized } from "@/lib/desktop/auth";
import { getChapter } from "@/lib/books/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/desktop/library/chapter?aid=4401&cid=1 —— 云端章节正文 */
export async function GET(req: Request) {
  const user = desktopUser(req);
  if (!user) return unauthorized();
  const sp = new URL(req.url).searchParams;
  const aid = sp.get("aid") || "";
  const cid = sp.get("cid") || "";
  if (!aid || !cid) return Response.json({ ok: false, message: "缺少 aid / cid" }, { status: 400 });
  const row = getChapter(aid, cid);
  if (!row) return Response.json({ ok: false, message: "云端没有这一章" }, { status: 404 });
  return Response.json({ ok: true, aid, cid, ...row });
}
