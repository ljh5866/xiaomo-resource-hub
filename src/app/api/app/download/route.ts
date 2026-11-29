import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { site } from "@/content/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/app/download
 * 把服务器 data/downloads/ 里最新的安装包（.exe / .zip）原样流给浏览器。
 * 不放 public/、不进 git：180 MB 的二进制只躺在服务器磁盘上，换版本只需覆盖文件。
 */
const DIR = path.join(process.cwd(), "data", "downloads");

export async function GET() {
  let name = "";
  let size = 0;
  try {
    const files = (await readdir(DIR)).filter((f) => /\.(exe|zip)$/i.test(f));
    if (files.length > 0) {
      // 同目录可能有多版本共存：按修改时间取最新
      const stats = await Promise.all(
        files.map(async (f) => ({ f, s: await stat(path.join(DIR, f)) })),
      );
      stats.sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
      name = stats[0].f;
      size = stats[0].s.size;
    }
  } catch {
    name = "";
  }

  if (!name) {
    // 本地没有包：退到镜像地址（GitHub Release 资产），免得首页按钮直接 404
    const mirror = process.env.APP_DOWNLOAD_URL || site.app.mirrorUrl;
    if (mirror) {
      return Response.redirect(mirror, 302);
    }
    return new Response(
      JSON.stringify({
        ok: false,
        message: "安装包还没上传到服务器（data/downloads/ 为空，也没配镜像地址）",
      }),
      { status: 404, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  const file = path.join(DIR, name);
  // 文件名里可能带中文与空格，按 RFC 5987 编码，浏览器才不会截断
  const ascii = name.replace(/[^\x20-\x7e]/g, "_");
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;

  return new Response(stream, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(size),
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "public, max-age=300",
      "x-accel-buffering": "no",
    },
  });
}
