import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { site } from "@/content/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/app/download
 * 把服务器 data/downloads/ 里最新的安装包（.exe / .zip）原样流给客户端。
 *
 * 支持 Range（断点续传 / 分片下载）：
 *   - 无 Range：200 + 全量
 *   - Range: bytes=start-end / bytes=start-：206 + Content-Range
 *   - HEAD：只回头，不传体
 * 还带 ETag / Last-Modified，便于客户端判断“是不是同一个包”。
 */
const DIR = path.join(process.cwd(), "data", "downloads");

async function pickFile() {
  try {
    const files = (await readdir(DIR)).filter((f) => /\.(exe|zip)$/i.test(f));
    if (files.length === 0) return null;
    const stats = await Promise.all(files.map(async (f) => ({ f, s: await stat(path.join(DIR, f)) })));
    stats.sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
    return { name: stats[0].f, size: stats[0].s.size, mtime: stats[0].s.mtimeMs };
  } catch {
    return null;
  }
}

function parseRange(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m) return "invalid";
  const [, s, e] = m;
  if (s === "" && e === "") return "invalid";
  let start: number;
  let end: number;
  if (s === "") {
    // bytes=-N：最后 N 字节
    const n = Number(e);
    if (!Number.isFinite(n) || n <= 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(s);
    end = e === "" ? size - 1 : Number(e);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return "invalid";
  return { start, end: Math.min(end, size - 1) };
}

export async function GET(req: Request) {
  const picked = await pickFile();

  if (!picked) {
    const mirror = process.env.APP_DOWNLOAD_URL || site.app.mirrorUrl;
    if (mirror) return Response.redirect(mirror, 302);
    return new Response(
      JSON.stringify({
        ok: false,
        message: "安装包还没上传到服务器（data/downloads/ 为空，也没配镜像地址）",
      }),
      { status: 404, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  const { name, size, mtime } = picked;
  const file = path.join(DIR, name);
  const ascii = name.replace(/[^\x20-\x7e]/g, "_");
  const etag = `"${size.toString(16)}-${Math.floor(mtime).toString(16)}"`;

  const common: Record<string, string> = {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "accept-ranges": "bytes",
    etag,
    "last-modified": new Date(mtime).toUTCString(),
    "x-accel-buffering": "no",
  };

  // 客户端已有同一个包 → 304，省流量
  const inm = req.headers.get("if-none-match");
  if (inm && inm === etag) {
    return new Response(null, { status: 304, headers: { ...common, "cache-control": "public, max-age=300" } });
  }

  const range = parseRange(req.headers.get("range"), size);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { ...common, "content-range": `bytes */${size}` },
    });
  }

  if (range) {
    const { start, end } = range;
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;
    return new Response(stream, {
      status: 206,
      headers: {
        ...common,
        "content-length": String(end - start + 1),
        "content-range": `bytes ${start}-${end}/${size}`,
        "cache-control": "no-store",
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
  return new Response(stream, {
    headers: { ...common, "content-length": String(size), "cache-control": "public, max-age=300" },
  });
}

export async function HEAD() {
  const picked = await pickFile();
  if (!picked) return new Response(null, { status: 404 });
  return new Response(null, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(picked.size),
      "accept-ranges": "bytes",
      etag: `"${picked.size.toString(16)}-${Math.floor(picked.mtime).toString(16)}"`,
      "last-modified": new Date(picked.mtime).toUTCString(),
    },
  });
}
