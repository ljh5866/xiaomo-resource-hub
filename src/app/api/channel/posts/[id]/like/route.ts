import { get, run } from "@/db/client";
import { getPost, postView } from "@/lib/channel/store";
import { resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST /api/channel/posts/:id/like —— 切换点赞，返回最新计数 */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const postId = Number(id);
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  const post = get<{ id: number; status: string }>("SELECT id, status FROM channel_posts WHERE id = ?", postId);
  if (!post || post.status !== "normal") return Response.json({ ok: false, error: "内容不存在" }, { status: 404 });

  const liked = get<{ post_id: number }>(
    "SELECT post_id FROM channel_post_likes WHERE post_id = ? AND user_id = ?",
    postId,
    viewer.id,
  );

  if (liked) {
    run("DELETE FROM channel_post_likes WHERE post_id = ? AND user_id = ?", postId, viewer.id);
    run("UPDATE channel_posts SET like_count = MAX(0, like_count - 1) WHERE id = ?", postId);
  } else {
    run("INSERT OR IGNORE INTO channel_post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)", postId, viewer.id, Date.now());
    run("UPDATE channel_posts SET like_count = like_count + 1 WHERE id = ?", postId);
  }

  const fresh = getPost(postId, viewer.id);
  return Response.json({ ok: true, liked: !liked, post: fresh ? postView(fresh) : null });
}
