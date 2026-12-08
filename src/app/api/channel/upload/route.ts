import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/channel/upload —— 群聊表情/图片
 * multipart: file=<图片>
 * 限制：jpg/png/gif/webp，单张 ≤ 2MB；存 data/uploads/channel/<yyyyMM>/<hash>.<ext>
 * 返回 { url: "/files/channel/..." }
 */
const ROOT = path.join(process.cwd(), "data", "uploads", "channel");
const MAX = 2 * 1024 * 1024;
const ALLOWED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

export async function POST(req: Request) {
  const viewer = await resolveViewer(req);
  if (!viewer) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ ok: false, error: "没有收到图片" }, { status: 400 });
  }
  if (file.size > MAX) {
    return Response.json({ ok: false, error: "图片最大 2 MB" }, { status: 400 });
  }
  const ext = ALLOWED[file.type];
  if (!ext) {
    return Response.json({ ok: false, error: "只支持 PNG / JPG / GIF / WebP" }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  // 简单魔数校验，防止改扩展名上传别的文件
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
  const isGif = buf.subarray(0, 6).toString("ascii").startsWith("GIF8");
  const isWebp = buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
  if (!(isPng || isJpg || isGif || isWebp)) {
    return Response.json({ ok: false, error: "文件内容不是图片" }, { status: 400 });
  }

  const now = new Date();
  const dir = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const name = `${crypto.randomBytes(8).toString("hex")}.${ext}`;
  const abs = path.join(ROOT, dir);
  await fs.mkdir(abs, { recursive: true });
  await fs.writeFile(path.join(abs, name), buf);

  return Response.json({ ok: true, url: `/files/channel/${dir}/${name}`, size: buf.length, type: file.type });
}
