import { NextResponse } from "next/server";
import { listTagsOfKind } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 分类 → 标签种类（和 /api/desktop/resources 的 tag 参数对应） */
const KIND: Record<string, string> = {
  mods: "game",
  games: "genre",
  software: "soft",
  opensource: "gh",
};

/**
 * GET /api/desktop/tags?category=mods
 * 返回该分类下的子标签（游戏名 / 类型 / 软件分类 / 端类型）及数量。
 */
export async function GET(req: Request) {
  const category = new URL(req.url).searchParams.get("category")?.trim() ?? "";
  const kind = KIND[category];
  if (!kind) {
    return NextResponse.json({ ok: true, category, tags: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const tags = await listTagsOfKind(kind);
  return NextResponse.json(
    { ok: true, category, kind, tags },
    { headers: { "Cache-Control": "no-store" } },
  );
}
