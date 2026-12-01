import { search, indexBatch } from "@/lib/books/wenku8";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/wk8/search?q=… ；带 batch 参数时改为建索引 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const batch = sp.get("batch");
  if (batch) {
    const n = Math.max(1, Math.min(60, Number(batch) || 20));
    const r = await indexBatch(n);
    return Response.json({ ok: true, source: "wenku8", ...r });
  }
  const q = (sp.get("q") || "").trim();
  const r = await search(q);
  return Response.json({ ok: true, source: "wenku8", from: "local", total: r.items.length, ...r });
}
