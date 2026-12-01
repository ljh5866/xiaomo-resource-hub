import { detail, toc, chapter } from "@/lib/books/wenku8";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/books/wk8/detail?aid=1
 * GET /api/books/wk8/toc?aid=1
 * GET /api/books/wk8/chapter?aid=1&cid=2
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind") || "detail";
  const aid = sp.get("aid") || "";
  const cid = sp.get("cid") || "";
  if (!/^\d+$/.test(aid)) return Response.json({ ok: false, message: "aid 不合法" }, { status: 400 });

  if (kind === "toc") {
    const r = await toc(aid);
    if (!r) return Response.json({ ok: false, message: "源站没返回目录" }, { status: 502 });
    return Response.json({ ok: true, source: "wenku8", detail: r.detail, total: r.chapters.length, chapters: r.chapters });
  }

  if (kind === "chapter") {
    if (!/^\d+$/.test(cid)) return Response.json({ ok: false, message: "cid 不合法" }, { status: 400 });
    const c = await chapter(aid, cid);
    if (!c || !c.text) return Response.json({ ok: false, message: "源站没返回正文" }, { status: 502 });
    return Response.json({ ok: true, source: "wenku8", ...c });
  }

  const d = await detail(aid);
  if (!d) return Response.json({ ok: false, message: "源站没返回详情" }, { status: 502 });
  return Response.json({ ok: true, source: "wenku8", detail: d });
}
