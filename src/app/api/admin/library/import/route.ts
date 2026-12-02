import { requireAdmin } from "@/lib/auth";
import { importBook } from "@/lib/books/import";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const list = Array.isArray(body.aids)
    ? body.aids.map((x) => String(x))
    : body.aid
      ? [String(body.aid)]
      : [];
  const aids = [...new Set(list.map((s) => s.trim()).filter((s) => /^\d+$/.test(s)))];
  if (!aids.length) return Response.json({ ok: false, message: "没有有效的作品号" }, { status: 400 });
  if (aids.length > 20) return Response.json({ ok: false, message: "一次最多 20 本" }, { status: 400 });

  const results = [];
  for (const aid of aids) {
    results.push(await importBook(aid));
  }
  revalidatePath("/admin/library");
  const okCount = results.filter((r) => r.ok).length;
  return Response.json({ ok: true, imported: okCount, failed: results.length - okCount, results });
}
