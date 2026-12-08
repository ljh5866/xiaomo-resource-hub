import { get, run } from "@/db/client";
import { checkText } from "@/lib/channel/sensitive";
import { PAGE_POSTS, getPost, listPosts, postView } from "@/lib/channel/store";
import { canModerate, resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/channel/posts?sort=latest|official&cursor= */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sort = url.searchParams.get("sort") === "official" ? "official" : "latest";
  const cursor = Number(url.searchParams.get("cursor") || 0) || 0;
  const limit = Number(url.searchParams.get("limit") || PAGE_POSTS) || PAGE_POSTS;
  const viewer = await resolveViewer(req);
  const data = listPosts({ viewerId: viewer?.id ?? 0, sort, cursor, limit });
  return Response.json({ ok: true, ...data, sort });
}

/** POST /api/channel/posts  {title?, content, coverUrl?} */
export async function POST(req: Request) {
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  let body: { title?: string; content?: string; coverUrl?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }

  const title = String(body.title ?? "").trim();
  if (title.length > 50) return Response.json({ ok: false, error: "标题最多 50 字" }, { status: 400 });
  const c = checkText(String(body.content ?? ""), 1, 2000, "正文");
  if (!c.ok) return Response.json({ ok: false, error: c.reason }, { status: 400 });
  if (title) {
    const t = checkText(title, 0, 50, "标题");
    if (!t.ok) return Response.json({ ok: false, error: t.reason }, { status: 400 });
  }

  const now = Date.now();
  const official = canModerate(viewer) && viewer.official;
  run(
    `INSERT INTO channel_posts (author_id, author_type, title, content, cover_url, is_top, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 'normal', ?, ?)`,
    viewer.id,
    official ? "official" : "user",
    title || null,
    String(body.content).trim(),
    body.coverUrl ? String(body.coverUrl).slice(0, 500) : null,
    now,
    now,
  );
  const created = get<{ id: number }>(
    "SELECT id FROM channel_posts WHERE author_id = ? ORDER BY id DESC LIMIT 1",
    viewer.id,
  );
  const row = created ? getPost(created.id, viewer.id) : null;
  if (row) return Response.json({ ok: true, post: postView(row) });
  return Response.json({ ok: true });
}
