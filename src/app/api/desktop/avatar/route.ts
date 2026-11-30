import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { run } from "@/db/client";
import { desktopUser, unauthorized } from "@/lib/desktop/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/desktop/avatar
 * 桌面端上传头像：Bearer 鉴权 + JSON（renderer 里把文件读成 dataURL）。
 * 和图网页版的 /api/avatar 复用同一份存储（data/uploads/avatars/<uid>.webp），
 * 文件名按 user id 固定，天然覆盖旧图。
 */
const MAX_BYTES = 4 * 1024 * 1024;
const DIR = path.join(process.cwd(), "data", "uploads", "avatars");

export async function POST(req: Request) {
  const user = desktopUser(req);
  if (!user) return unauthorized();

  const body = (await req.json().catch(() => null)) as { dataUrl?: string } | null;
  const dataUrl = String(body?.dataUrl || "");
  const m = /^data:image\/[a-z0-9+.-]+;base64,(.+)$/i.exec(dataUrl);
  if (!m) return NextResponse.json({ ok: false, message: "图片格式不对" }, { status: 400 });

  const input = Buffer.from(m[1], "base64");
  if (input.length === 0) return NextResponse.json({ ok: false, message: "没有收到图片" }, { status: 400 });
  if (input.length > MAX_BYTES) {
    return NextResponse.json({ ok: false, message: "图片不能超过 4MB" }, { status: 413 });
  }

  try {
    await fs.mkdir(DIR, { recursive: true });
    const name = `${user.id}.webp`;
    await sharp(input)
      .rotate()
      .resize(256, 256, { fit: "cover", position: "attention" })
      .webp({ quality: 86 })
      .toFile(path.join(DIR, name));

    const url = `/files/avatars/${name}?v=${Date.now()}`;
    run("UPDATE users SET avatar_url = ? WHERE id = ?", url, user.id);
    return NextResponse.json({ ok: true, avatarUrl: url });
  } catch (err) {
    console.error("[desktop-avatar] failed", err);
    return NextResponse.json({ ok: false, message: "处理失败，换张图试试" }, { status: 500 });
  }
}
