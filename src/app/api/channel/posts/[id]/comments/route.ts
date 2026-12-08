import { all, run } from "@/db/client";
import { checkText } from "@/lib/channel/sensitive";
import { getPost } from "@/lib/channel/store";
import { resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** GET /api/channel/posts/:id/comments */
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const rows = all<{ id: number; author_id: number; content: string; created_at: number; name: string | null; avatar_url: string | null }>(
    `SELECT c.id, c.author_id, c.content, c.created_at, u.name, u.avatar_url
       FROM channel_comments c LEFT JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ? AND c.status = 'normal' ORDER BY c.id ASC LIMIT 300`,
    postId,
  );
  return Response.json({
    ok: true,
    items: rows.map((c) => ({
      id: c.id,
      content: c.content,
      createdAt: c.created_at,
      author: { id: c.author_id, name: c.name || `用户${c.author_id}`, avatarUrl: c.avatar_url },
    })),
  });
}

/** POST /api/channel/posts/:id/comments  {content} */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  const post = getPost(postId, viewer.id);
  if (!post || post.status !== "normal") return Response.json({ ok: false, error: "内容不存在" }, { status: 404 });

  let body: { content?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }
  const c = checkText(String(body.content ?? ""), 1, 500, "评论");
  if (!c.ok) return Response.json({ ok: false, error: c.reason }, { status: 400 });

  const now = Date.now();
  run("INSERT INTO channel_comments (post_id, author_id, content, status, created_at) VALUES (?, ?, ?, 'normal', ?)", postId, viewer.id, String(body.content).trim(), now);
  run("UPDATE channel_posts SET comment_count = comment_count + 1 WHERE id = ?", postId);

  return Response.json({ ok: true, comment: { content: String(body.content).trim(), createdAt: now, author: { id: viewer.id, name: viewer.name, avatarUrl: viewer.avatarUrl } } });
}

/** DELETE /api/channel/posts/:id/comments?commentId= —— 删除自己的评论 */
export async function DELETE(req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const cid = Number(new URL(req.url).searchParams.get("commentId") || 0);
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });
  if (!cid) return Response.json({ ok: false, error: "缺少 commentId" }, { status: 400 });

  const row = all<{ author_id: number }>("SELECT author_id FROM channel_comments WHERE id = ? AND post_id = ?", cid, postId)[0];
  if (!row) return Response.json({ ok: false, error: "评论不存在" }, { status: 404 });
  if (row.author_id !== viewer.id && viewer.role !== "admin") {
    return Response.json({ ok: false, error: "没有权限" }, { status: 403 });
  }
  run("UPDATE channel_comments SET status = 'deleted' WHERE id = ?", cid);
  run("UPDATE channel_posts SET comment_count = MAX(0, comment_count - 1) WHERE id = ?", postId);
  return Response.json({ ok: true });
}
