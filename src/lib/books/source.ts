/** 取书通道：统一走中继（WENKU8_RELAY）。没配就明确报错，不做直连兜底。 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const BASE = (process.env.WENKU8_RELAY || "").replace(/\/+$/, "");
const KEY = process.env.WENKU8_RELAY_KEY || "";

export const relayReady = Boolean(BASE);

function url(path: string) {
  if (!BASE) throw new Error("未配置中继：请在 .env 里设置 WENKU8_RELAY");
  const u = `${BASE}${path}`;
  if (!KEY) return u;
  return `${u}${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(KEY)}`;
}

async function bytes(path: string, timeoutMs = 90000): Promise<Buffer> {
  let last: unknown = null;
  for (let i = 0; i < 2; i += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url(path), { signal: ctrl.signal, cache: "no-store" });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`中继 HTTP ${res.status}${text ? ` · ${text.slice(0, 120)}` : ""}`);
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 700));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function gbk(buf: Buffer): string {
  try {
    return new TextDecoder("gbk").decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}

/** 整本正文（GBK 的 TXT） */
export async function bookTxt(aid: string): Promise<string> {
  const buf = await bytes(`/txt/${aid}?vid=all`, 120000);
  if (buf.length < 500) throw new Error(`正文过短（${buf.length} 字节）`);
  return gbk(buf);
}

/** 书籍页 HTML（GBK） */
export async function bookHtml(aid: string): Promise<string> {
  return gbk(await bytes(`/book/${aid}`, 30000));
}

/** 书目 XML（用于批量导入时挑作品号） */
export async function sitemap(): Promise<string[]> {
  const xml = (await bytes(`/sitemap`, 60000)).toString("utf8");
  const ids = [...xml.matchAll(/<loc>[^<]*\/book\/(\d+)\.htm<\/loc>/g)].map((m) => m[1]);
  return [...new Set(ids)];
}
