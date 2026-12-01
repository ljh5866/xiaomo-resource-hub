import { bookChapter } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/chapter?aid=5600&cid=350469 —— 章节正文（服务器缓存 30 天） */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const aid = sp.get("aid") || "";
  const cid = sp.get("cid") || "";
  if (!/^\d+$/.test(aid) || !/^\d+$/.test(cid)) {
    return Response.json({ ok: false, message: "参数不合法" }, { status: 400 });
  }
  const c = await bookChapter(aid, cid);
  if (!c || !c.text) {
    return Response.json({ ok: false, message: "源站没返回正文" }, { status: 502 });
  }
  return Response.json({ ok: true, source: "linovelib", ...c });
}
