import { requireAdmin } from "@/lib/auth";
import { importBook } from "@/lib/books/import";
import { relayConfigured } from "@/lib/books/relay";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** POST /api/admin/library/import  { aids: ["1","2"] } —— 从文库整本导入（管理员） */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ ok: false, message: "需要管理员登录" }, { status: 401 });

  let body: { aids?: unknown; aid?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, message: "请求格式不对" }, { status: 400 });
  }

  const list = Array.isArray(body.aids) ? body.aids.map((x) => String(x)) : body.aid ? [String(body.aid)] : [];
  const aids = [...new Set(list.map((s) => s.trim()).filter((s) => /^\d+$/.test(s)))];
  if (!aids.length) return Response.json({ ok: false, message: "没有有效的作品号" }, { status: 400 });
  if (aids.length > 10) return Response.json({ ok: false, message: "一次最多 10 本" }, { status: 400 });

  const results = [];
  for (const aid of aids) {
    results.push(await importBook(aid));
  }
  revalidatePath("/admin/library");

  const okCount = results.filter((r) => r.ok).length;
  return Response.json({
    ok: true,
    relay: relayConfigured,
    imported: okCount,
    failed: results.length - okCount,
    results,
  });
}

/** GET —— 查看是否已配置中继 */
export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ ok: false, message: "需要管理员登录" }, { status: 401 });
  return Response.json({ ok: true, relay: relayConfigured });
}
