import { searchBooks } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/search?q=xxx —— 源站要过搜索验证时返回 gated:true */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (!q) {
    return Response.json({ ok: true, gated: false, total: 0, items: [] });
  }
  const r = await searchBooks(q);
  return Response.json({ ok: true, source: "linovelib", gated: r.gated, total: r.items.length, items: r.items });
}
