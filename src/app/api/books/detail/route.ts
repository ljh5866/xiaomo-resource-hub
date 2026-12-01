import { bookDetail } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/detail?aid=5600 —— 详情 + 卷（缓存 24h） */
export async function GET(req: Request) {
  const aid = new URL(req.url).searchParams.get("aid") || "";
  if (!/^\d+$/.test(aid)) {
    return Response.json({ ok: false, message: "aid 不合法" }, { status: 400 });
  }
  const detail = await bookDetail(aid);
  if (!detail) {
    return Response.json({ ok: false, message: "源站没返回详情" }, { status: 502 });
  }
  return Response.json({ ok: true, source: "linovelib", detail });
}
