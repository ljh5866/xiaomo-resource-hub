import { all, get, run } from "@/db/client";
import { checkText } from "@/lib/channel/sensitive";
import { getPost, postView } from "@/lib/channel/store";
import { canModerate, isAdmin, resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** GET /api/channel/posts/:id —— 详情 + 评论 */
export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const viewer = await resolveViewer(req);
  const row = getPost(postId, viewer?.id ?? 0);
  if (!row || row.status !== "normal") {
    return Response.json({ ok: false, error: "内容不存在或已删除" }, { status: 404 });
  }
  const comments = all<{ id: number; author_id: number; content: string; created_at: number; name: string | null; avatar_url: string | null }>(
    `SELECT c.id, c.author_id, c.content, c.created_at, u.name, u.avatar_url
       FROM channel_comments c LEFT JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ? AND c.status = 'normal' ORDER BY c.id ASC LIMIT 300`,
    postId,
  );
  return Response.json({
    ok: true,
    post: postView(row),
    comments: comments.map((c) => ({
      id: c.id,
      content: c.content,
      createdAt: c.created_at,
      author: { id: c.author_id, name: c.name || `用户${c.author_id}`, avatarUrl: c.avatar_url },
    })),
  });
}

/** PATCH —— 编辑（本人 / 官方 / 管理员） */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  const row = getPost(postId, viewer.id);
  if (!row || row.status !== "normal") return Response.json({ ok: false, error: "内容不存在" }, { status: 404 });
  if (row.author_id !== viewer.id && !canModerate(viewer)) {
    return Response.json({ ok: false, error: "没有权限" }, { status: 403 });
  }

  let body: { title?: string; content?: string; isTop?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }

  if (body.content != null) {
    const c = checkText(String(body.content), 1, 2000, "正文");
    if (!c.ok) return Response.json({ ok: false, error: c.reason }, { status: 400 });
  }
  if (body.title != null) {
    const t = String(body.title).trim();
    if (t.length > 50) return Response.json({ ok: false, error: "标题最多 50 字" }, { status: 400 });
    const tc = checkText(t, 0, 50, "标题");
    if (!tc.ok) return Response.json({ ok: false, error: tc.reason }, { status: 400 });
  }

  const top = body.isTop != null && canModerate(viewer) ? (body.isTop ? 1 : 0) : row.is_top;
  run(
    "UPDATE channel_posts SET title = COALESCE(?, title), content = COALESCE(?, content), is_top = ?, updated_at = ? WHERE id = ?",
    body.title != null ? String(body.title).trim() || null : null,
    body.content != null ? String(body.content).trim() : null,
    top,
    Date.now(),
    postId,
  );
  const fresh = getPost(postId, viewer.id);
  return Response.json({ ok: true, post: fresh ? postView(fresh) : null });
}

/** DELETE —— 软删 */
export async function DELETE(req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  const row = get<{ author_id: number }>("SELECT author_id FROM channel_posts WHERE id = ?", postId);
  if (!row) return Response.json({ ok: false, error: "内容不存在" }, { status: 404 });
  if (row.author_id !== viewer.id && !isAdmin(viewer)) {
    return Response.json({ ok: false, error: "没有权限" }, { status: 403 });
  }
  run("UPDATE channel_posts SET status = 'deleted', updated_at = ? WHERE id = ?", Date.now(), postId);
  return Response.json({ ok: true });
}
