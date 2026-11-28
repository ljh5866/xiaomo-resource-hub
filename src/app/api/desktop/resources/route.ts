import { NextResponse } from "next/server";
import { countResources, listResources, searchResources } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 分类 → 标签种类 + 查询参数名的映射（和网站分类页一致） */
const TAG_KIND: Record<string, { kind: string; param: "gameSlug" | "genreSlug" | "ghSlug" | "softSlug" }> = {
  mods: { kind: "game", param: "gameSlug" },
  games: { kind: "genre", param: "genreSlug" },
  software: { kind: "soft", param: "softSlug" },
  opensource: { kind: "gh", param: "ghSlug" },
};

/**
 * GET /api/desktop/resources?category=mods&tag=minecraft&q=&offset=0&limit=24
 * 桌面端「资源库」列表：只返回卡片需要的字段，公开可读（和网页一样）。
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const category = sp.get("category")?.trim() || undefined;
  const tag = sp.get("tag")?.trim() || "";
  const q = sp.get("q")?.trim() || "";
  const offset = Math.max(0, Number(sp.get("offset") ?? 0) || 0);
  const limit = Math.min(48, Math.max(1, Number(sp.get("limit") ?? 24) || 24));

  // 子标签：按分类映射到对应的 SQL 过滤参数
  const tagFilter: Record<string, string> = {};
  const map = category ? TAG_KIND[category] : undefined;
  if (map && tag) tagFilter[map.param] = tag;

  const items = q
    ? await searchResources(q, { categorySlug: category, limit: Math.min(limit, 40) })
    : await listResources({ categorySlug: category, ...tagFilter, limit, offset });

  const total = q ? items.length : await countResources({ categorySlug: category, ...tagFilter });

  return NextResponse.json(
    {
      ok: true,
      total,
      q,
      category: category ?? "all",
      tag,
      nextOffset: q ? null : offset + items.length < total ? offset + items.length : null,
      items,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
