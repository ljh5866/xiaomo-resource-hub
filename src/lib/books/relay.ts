/** 取 wenku8 内容：优先走中继（WENKU8_RELAY），没配则直连（仅本地/能通的网络）。 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const RELAY = (process.env.WENKU8_RELAY || "").replace(/\/+$/, "");
const KEY = process.env.WENKU8_RELAY_KEY || "";

export const relayConfigured = Boolean(RELAY);

function withKey(path: string) {
  if (!KEY) return path;
  return `${path}${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(KEY)}`;
}

/** 拉原始字节（GBK 未解码），带超时与一次重试 */
/** 无中继时的直连地址（路径 → 真实站点 URL） */
function directUrl(path: string): string {
  const q = path.indexOf("?");
  const pname = q >= 0 ? path.slice(0, q) : path;
  const search = q >= 0 ? path.slice(q) : "";
  if (pname.startsWith("/txt/")) {
    const aid = pname.slice(5);
    return `https://dl.wenku8.com/packtxt.php?aid=${aid}${search ? search.replace("?", "&") : "&vid=all"}`;
  }
  if (pname === "/sitemap") return "https://www.wenku8.net/sitemap.xml";
  if (pname.startsWith("/book/")) return `https://www.wenku8.net/book/${pname.slice(6)}.htm`;
  if (pname.startsWith("/toc/")) {
    const aid = pname.slice(5);
    const dir = Number(aid) < 1000 ? "0" : aid[0];
    return `https://www.wenku8.net/novel/${dir}/${aid}/index.htm`;
  }
  if (pname.startsWith("/chapter/")) {
    const [, , aid, cid] = pname.split("/");
    const dir = Number(aid) < 1000 ? "0" : aid[0];
    return `https://www.wenku8.net/novel/${dir}/${aid}/${cid}.htm`;
  }
  return `https://www.wenku8.net${path}`;
}

export async function fetchBytes(path: string, timeoutMs = 90000): Promise<Buffer> {
  const url = RELAY ? `${RELAY}${withKey(path)}` : directUrl(path);
  let last: unknown = null;
  for (let i = 0; i < 2; i += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: RELAY
          ? undefined
          : { "user-agent": UA, referer: "https://www.wenku8.net/", "accept-language": "zh-CN,zh;q=0.9" },
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`中继 HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 800));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/** 整本正文（GBK 编码的 TXT） */
export async function fetchBookTxt(aid: string): Promise<string> {
  const buf = await fetchBytes(`/txt/${aid}?vid=all`, 120000);
  if (buf.length < 500) throw new Error(`正文过短（${buf.length} 字节）`);
  try {
    return new TextDecoder("gbk").decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}

/** 书籍页 HTML（GBK 编码） */
export async function fetchBookHtml(aid: string): Promise<string> {
  const buf = await fetchBytes(RELAY ? `/book/${aid}` : `/book/${aid}.htm`, 30000);
  try {
    return new TextDecoder("gbk").decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}
