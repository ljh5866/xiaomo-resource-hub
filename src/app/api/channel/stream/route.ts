import { messagesSince } from "@/lib/channel/store";
import { resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/channel/stream —— SSE 实时消息
 * - Last-Event-ID / ?since= 续传（补拉断线期间的消息）
 * - 每 1s 查一次新消息（SQLite 轮询，简单可靠；量大再换 pub/sub）
 * - 每 15s 心跳注释帧，防反代断开
 */
export async function GET(req: Request) {
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  const url = new URL(req.url);
  const lastId = Number(req.headers.get("last-event-id") || url.searchParams.get("since") || 0) || 0;

  const enc = new TextEncoder();
  let closed = false;
  let cursor = lastId;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown, id?: number) => {
        if (closed) return;
        let chunk = "";
        if (id != null) chunk += `id: ${id}\n`;
        chunk += `event: ${event}\n`;
        chunk += `data: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(enc.encode(chunk));
      };

      send("ready", { viewer: { id: viewer.id, name: viewer.name }, since: cursor });

      const poll = setInterval(() => {
        if (closed) return;
        try {
          const list = messagesSince(cursor);
          for (const m of list) {
            cursor = Math.max(cursor, m.id);
            send("message", m, m.id);
          }
        } catch {
          /* 单次查询失败不影响连接 */
        }
      }, 1000);

      const beat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(": ping\n\n"));
        } catch {
          /* 连接已断 */
        }
      }, 15000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(poll);
        clearInterval(beat);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      req.signal.addEventListener("abort", cleanup);
      setTimeout(cleanup, 30 * 60 * 1000); // 最长 30 分钟，客户端会自动重连
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
