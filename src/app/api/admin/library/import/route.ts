import { requireAdmin } from "@/lib/auth";
import { importBook, type ImportInput } from "@/lib/books/import";
import { relayReady } from "@/lib/books/source";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** GET：中继状态 */
export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ ok: false, message: "需要管理员登录" }, { status: 401 });
  return Response.json({ ok: true, relay: relayReady });
}

/** 一行 = `作品号 [书名] [作者]`，兼容逗号/制表符分隔 */
function parseLines(text: string): ImportInput[] {
  const out: ImportInput[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/[\s,，\t]+/).filter(Boolean);
    const aid = parts[0];
    if (!/^\d+$/.test(aid || "")) continue;
    out.push({ aid, title: parts[1] || "", author: parts[2] || "", press: parts[3] || "" });
  }
  return out;
}

/** POST { text: "1 文学少女 野村美月\n2 龙与虎" } 或 { aids: [...] } */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ ok: false, message: "需要管理员登录" }, { status: 401 });
  if (!relayReady) return Response.json({ ok: false, message: "未配置中继（WENKU8_RELAY）" }, { status: 400 });

  let body: { text?: unknown; aids?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, message: "请求格式不对" }, { status: 400 });
  }

  let items: ImportInput[] = [];
  if (typeof body.text === "string") items = parseLines(body.text);
  else if (Array.isArray(body.aids)) items = body.aids.map((a) => ({ aid: String(a) })).filter((x) => /^\d+$/.test(x.aid));

  const seen = new Set<string>();
  items = items.filter((x) => (seen.has(x.aid) ? false : (seen.add(x.aid), true)));
  if (!items.length) return Response.json({ ok: false, message: "没有有效的作品号（每行：作品号 书名 作者）" }, { status: 400 });
  if (items.length > 10) return Response.json({ ok: false, message: "一次最多 10 本" }, { status: 400 });

  const results = [];
  for (const item of items) results.push(await importBook(item));
  revalidatePath("/admin/library");

  const okCount = results.filter((r) => r.ok).length;
  return Response.json({ ok: true, imported: okCount, failed: results.length - okCount, results });
}
