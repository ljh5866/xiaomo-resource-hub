import { listBooks } from "@/lib/books/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/library/list?offset=&limit=&q=&press= —— 公开书库（无需登录） */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const data = listBooks({
    offset: Number(sp.get("offset") || 0) || 0,
    limit: Number(sp.get("limit") || 24) || 24,
    q: sp.get("q") || "",
    press: sp.get("press") || "",
  });
  return Response.json({ ok: true, ...data }, { headers: { "cache-control": "public, max-age=60" } });
}
