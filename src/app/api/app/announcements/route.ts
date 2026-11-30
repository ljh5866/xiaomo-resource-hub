import { all } from "@/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/app/announcements
 * 桌面端公告弹窗数据源：只返回 active 且在有效期内的公告。
 * 公开接口（不含任何用户数据），客户端按 id 记住已读。
 */
export async function GET() {
  const now = Math.floor(Date.now() / 1000);
  const rows = all<{
    id: number;
    title: string;
    body: string;
    level: string;
    pinned: number;
    updatedAt: number;
  }>(
    `SELECT id, title, body, level, pinned, updated_at AS updatedAt
     FROM announcements
     WHERE status = 'active'
       AND (starts_at IS NULL OR starts_at <= ?)
       AND (ends_at IS NULL OR ends_at >= ?)
     ORDER BY pinned DESC, created_at DESC
     LIMIT 20`,
    now,
    now,
  );

  return Response.json(
    {
      ok: true,
      serverTime: now,
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        level: r.level,
        pinned: Boolean(r.pinned),
        updatedAt: r.updatedAt,
      })),
    },
    { headers: { "cache-control": "public, max-age=60" } },
  );
}
