import { listBooks } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/books/list —— 轻小说书单（服务器缓存 10 分钟） */
export async function GET() {
  const items = await listBooks();
  return Response.json({ ok: true, source: "linovelib", total: items.length, items });
}
