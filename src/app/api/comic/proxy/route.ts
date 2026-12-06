import { desktopUser, unauthorized } from "@/lib/desktop/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 漫画中转：桌面端在香港/外网才能访问拷贝漫画，没有本地代理时由本站服务器代取。
 * 只放行拷贝漫画相关域名，避免变成开放代理；需要桌面端 Bearer token。
 */
const HOST_ALLOW = [/(^|\.)copy4000\.com$/i, /(^|\.)mangafunb\.fun$/i, /(^|\.)acimg\.cn$/i];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function GET(req: Request) {
  const user = desktopUser(req);
  if (!user) return unauthorized();

  const raw = new URL(req.url).searchParams.get("u") || "";
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new Response("bad url", { status: 400 });
  }
  if (target.protocol !== "https:" && target.protocol !== "http:") {
    return new Response("bad protocol", { status: 400 });
  }
  if (!HOST_ALLOW.some((re) => re.test(target.hostname))) {
    return new Response("host not allowed", { status: 403 });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const upstream = await fetch(target.toString(), {
      headers: {
        "user-agent": UA,
        referer: "https://www.copy4000.com/",
        origin: "https://www.copy4000.com",
        accept: "*/*",
        // 拷贝漫画的接口靠这三个头区分客户端；缺了会返回 total:0（踩过）
        platform: "3",
        region: "1",
        version: "3.0.0",
      },
      signal: ctrl.signal,
      redirect: "follow",
    });
    const body = await upstream.arrayBuffer();
    return new Response(body, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") || "application/octet-stream",
        "cache-control": "private, max-age=120",
        "x-relay-from": target.hostname,
      },
    });
  } catch {
    return new Response("upstream failed", { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
