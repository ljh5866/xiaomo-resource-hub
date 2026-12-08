import { get } from "@/db/client";
import { getSessionUser } from "@/lib/auth";
import { desktopUser } from "@/lib/desktop/auth";

/**
 * 频道模块统一鉴权：先试桌面端 Bearer token，再回落网站 NextAuth 会话。
 * 返回 null 表示未登录。
 */
export type Viewer = {
  id: number;
  name: string;
  role: string;
  avatarUrl: string | null;
  official: boolean;
};

type Row = {
  id: number;
  name: string | null;
  role: string;
  avatar_url: string | null;
  is_official: number | null;
  status: string;
};

function fromRow(id: number): Viewer | null {
  const row = get<Row>("SELECT id, name, role, avatar_url, is_official, status FROM users WHERE id = ?", id);
  if (!row) return null;
  if ((row.status ?? "active") !== "active") return null;
  return {
    id: row.id,
    name: row.name || `用户${row.id}`,
    role: row.role || "user",
    avatarUrl: row.avatar_url || null,
    official: Boolean(row.is_official),
  };
}

export async function resolveViewer(req: Request): Promise<Viewer | null> {
  const d = desktopUser(req);
  if (d) return fromRow(d.id);
  try {
    const u = await getSessionUser();
    if (u) return fromRow(u.id);
  } catch {
    /* 会话不可用时按未登录处理 */
  }
  return null;
}

/** 管理员判定（管理后台 / 审核动作） */
export function isAdmin(v: Viewer | null): boolean {
  return Boolean(v && v.role === "admin");
}

/** 官方或管理员（可置顶 / 删任意内容） */
export function canModerate(v: Viewer | null): boolean {
  return Boolean(v && (v.official || v.role === "admin"));
}
