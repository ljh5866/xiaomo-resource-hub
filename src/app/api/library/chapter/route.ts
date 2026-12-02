import { getChapter } from "@/lib/books/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/library/chapter?aid=&cid= —— 公开章节正文（无需登录） */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const aid = sp.get("aid") || "";
  const cid = sp.get("cid") || "";
  if (!aid || !cid) return Response.json({ ok: false, message: "缺少 aid / cid" }, { status: 400 });
  const row = getChapter(aid, cid);
  if (!row) return Response.json({ ok: false, message: "书库里没有这一章" }, { status: 404 });
  return Response.json({ ok: true, aid, cid, ...row }, { headers: { "cache-control": "public, max-age=3600" } });
}
