import { requireAdmin } from "@/lib/auth";
import { importBook } from "@/lib/books/import";
import { relayReady, sitemap } from "@/lib/books/source";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** GET：中继状态；带 ?count= 返回 sitemap 里的前 N 个作品号 */
export async function GET(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ ok: false, message: "需要管理员登录" }, { status: 401 });
  if (!relayReady) return Response.json({ ok: true, relay: false });

  const count = Number(new URL(req.url).searchParams.get("count") || 0);
  if (count > 0) {
    try {
      const ids = await sitemap();
      return Response.json({ ok: true, relay: true, total: ids.length, ids: ids.slice(0, Math.min(50, count)) });
    } catch (e) {
      return Response.json({ ok: false, relay: true, message: e instanceof Error ? e.message : String(e) }, { status: 502 });
    }
  }
  return Response.json({ ok: true, relay: true });
}

/** POST { aids: ["1","2"] } —— 从文库整本导入（管理员） */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ ok: false, message: "需要管理员登录" }, { status: 401 });
  if (!relayReady) return Response.json({ ok: false, message: "未配置中继（WENKU8_RELAY）" }, { status: 400 });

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
  for (const aid of aids) results.push(await importBook(aid));
  revalidatePath("/admin/library");

  const okCount = results.filter((r) => r.ok).length;
  return Response.json({ ok: true, imported: okCount, failed: results.length - okCount, results });
}
