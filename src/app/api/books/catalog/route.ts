import { bookCatalog } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/catalog?offset=0&limit=60 —— 全站作品目录（sitemap 5600+ 本，增量补标题） */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const offset = Math.max(0, Number(sp.get("offset") || 0) || 0);
  const limit = Math.max(1, Math.min(120, Number(sp.get("limit") || 60) || 60));
  const data = await bookCatalog(offset, limit);
  if (!data.total) {
    return Response.json({ ok: false, message: "目录暂时取不到" }, { status: 502 });
  }
  return Response.json({ ok: true, source: "linovelib", ...data });
}
