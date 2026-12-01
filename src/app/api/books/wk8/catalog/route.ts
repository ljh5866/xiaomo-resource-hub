import { catalog } from "@/lib/books/wenku8";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/wk8/catalog?offset=0&limit=60 —— 轻小说文库全站目录 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const offset = Math.max(0, Number(sp.get("offset") || 0) || 0);
  const limit = Math.max(1, Math.min(120, Number(sp.get("limit") || 60) || 60));
  const data = await catalog(offset, limit);
  if (!data.total) return Response.json({ ok: false, message: "目录暂时取不到" }, { status: 502 });
  return Response.json({ ok: true, source: "wenku8", ...data });
}
