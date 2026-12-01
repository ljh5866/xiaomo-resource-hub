import { indexBatch } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/books/index?batch=40 —— 建书名/作者索引（可反复调用，直到 remaining=0）
 * 例：for i in $(seq 1 200); do curl -s 'https://ttals.com/api/books/index?batch=40'; echo; done
 */
export async function GET(req: Request) {
  const batch = Math.max(1, Math.min(120, Number(new URL(req.url).searchParams.get("batch") || 40) || 40));
  const r = await indexBatch(batch);
  return Response.json({ ok: true, source: "linovelib", ...r });
}
