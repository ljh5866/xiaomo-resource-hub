import { desktopUser, unauthorized } from "@/lib/desktop/auth";
import { listBooks, getBook, getChapter, upsertBook } from "@/lib/books/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/desktop/library?offset=&limit=&q=&press= —— 云端书库列表 */
export async function GET(req: Request) {
  const user = desktopUser(req);
  if (!user) return unauthorized();
  const sp = new URL(req.url).searchParams;
  const data = listBooks({
    offset: Number(sp.get("offset") || 0) || 0,
    limit: Number(sp.get("limit") || 24) || 24,
    q: sp.get("q") || "",
    press: sp.get("press") || "",
  });
  return Response.json({ ok: true, ...data });
}

/** POST /api/desktop/library —— 上传一本书（客户端采集后推送） */
export async function POST(req: Request) {
  const user = desktopUser(req);
  if (!user) return unauthorized();

  let body: {
    aid?: string;
    title?: string;
    author?: string;
    press?: string;
    intro?: string;
    cover?: string;
    chapters?: { cid: string; title: string; text: string }[];
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, message: "请求格式不对" }, { status: 400 });
  }
  if (!body?.aid || !Array.isArray(body.chapters) || body.chapters.length === 0) {
    return Response.json({ ok: false, message: "缺少 aid 或正文章节" }, { status: 400 });
  }
  const r = upsertBook({
    aid: String(body.aid),
    title: body.title,
    author: body.author,
    press: body.press,
    intro: body.intro,
    cover: body.cover,
    chapters: body.chapters,
  });
  return Response.json({ ok: true, ...r });
}

