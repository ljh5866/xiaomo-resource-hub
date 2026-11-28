import { NextResponse } from "next/server";
import { countResources, listResources, searchResources } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/desktop/resources?category=games&q=xxx&offset=0&limit=24
 * 桌面端「资源库」列表：只返回卡片需要的字段，公开可读（和网页一样）。
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const category = sp.get("category")?.trim() || undefined;
  const q = sp.get("q")?.trim() || "";
  const offset = Math.max(0, Number(sp.get("offset") ?? 0) || 0);
  const limit = Math.min(48, Math.max(1, Number(sp.get("limit") ?? 24) || 24));

  const items = q
    ? await searchResources(q, { categorySlug: category, limit: Math.min(limit, 40) })
    : await listResources({ categorySlug: category, limit, offset });

  const total = q ? items.length : await countResources({ categorySlug: category });

  return NextResponse.json(
    {
      ok: true,
      total,
      q,
      category: category ?? "all",
      nextOffset: q ? null : offset + items.length < total ? offset + items.length : null,
      items,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
