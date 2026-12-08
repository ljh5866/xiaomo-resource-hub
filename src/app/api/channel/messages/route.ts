import { run } from "@/db/client";
import { checkText } from "@/lib/channel/sensitive";
import { GROUP_ID, ensureMember, listMessages, muteRemain, messagesSince } from "@/lib/channel/store";
import { resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/channel/messages?before=<id>&limit=50&since=<id> */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const before = Number(url.searchParams.get("before") || 0) || 0;
  const since = Number(url.searchParams.get("since") || 0) || 0;
  const limit = Number(url.searchParams.get("limit") || 50) || 50;
  if (since > 0) return Response.json({ ok: true, items: messagesSince(since, Math.min(limit, 200)) });
  return Response.json({ ok: true, items: listMessages({ before, limit }) });
}

/** POST /api/channel/messages  {content} 或 {type:'image', payload:{url,w,h}} */
export async function POST(req: Request) {
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  const member = ensureMember(viewer);
  const remain = muteRemain(member?.muted_until);
  if (remain > 0) {
    const min = Math.ceil(remain / 60000);
    return Response.json({ ok: false, error: `你被禁言，剩余约 ${min} 分钟`, mutedMs: remain }, { status: 403 });
  }

  let body: { content?: string; type?: string; payload?: { url?: string; w?: number; h?: number } };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }

  const isImage = body.type === "image";
  let content = String(body.content ?? "").trim();
  let payload: string | null = null;

  if (isImage) {
    const url = String(body.payload?.url ?? "");
    // 只允许本站上传目录或 https 图片，避免被当成任意跳板
    if (!/^\/files\/channel\/[a-zA-Z0-9/_.-]+$/.test(url) && !/^https:\/\//i.test(url)) {
      return Response.json({ ok: false, error: "图片地址不合法" }, { status: 400 });
    }
    payload = JSON.stringify({
      url,
      w: Number(body.payload?.w) || 0,
      h: Number(body.payload?.h) || 0,
    });
    content = content || "[图片]";
  } else {
    const c = checkText(content, 1, 1000, "消息");
    if (!c.ok) return Response.json({ ok: false, error: c.reason }, { status: 400 });
  }

  // 10 秒内最多 5 条，防刷
  const recent = listMessages({ limit: 5 });
  const mine = recent.filter((m) => m.sender.id === viewer.id && Date.now() - m.createdAt < 10_000);
  if (mine.length >= 5) {
    return Response.json({ ok: false, error: "发言太快，请稍后再试" }, { status: 429 });
  }

  const now = Date.now();
  run(
    "INSERT INTO channel_messages (group_id, sender_id, type, content, payload, status, created_at) VALUES (?, ?, ?, ?, ?, 'normal', ?)",
    GROUP_ID,
    viewer.id,
    isImage ? 'image' : 'text',
    content,
    payload,
    now,
  );
  const last = listMessages({ limit: 1 })[0];
  return Response.json({ ok: true, item: last || null });
}
