import { searchBooks, searchIndexed } from "@/lib/books/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/books/search?q=xxx
 * 先查本地索引（书名 / 作者），命中就返回；本地没有再去源站试（源站可能要过验证）。
 */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (!q) {
    return Response.json({ ok: true, gated: false, total: 0, items: [], indexed: 0, from: "local" });
  }

  const local = await searchIndexed(q);
  if (local.items.length) {
    return Response.json({
      ok: true,
      source: "linovelib",
      from: "local",
      gated: false,
      indexed: local.indexed,
      total: local.items.length,
      items: local.items,
    });
  }

  const remote = await searchBooks(q);
  return Response.json({
    ok: true,
    source: "linovelib",
    from: "remote",
    gated: remote.gated,
    indexed: local.indexed,
    total: remote.items.length,
    items: remote.items,
  });
}
