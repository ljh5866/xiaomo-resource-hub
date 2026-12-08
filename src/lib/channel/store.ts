import { all, get, run } from "@/db/client";
import type { Viewer } from "./viewer";

/** 频道模块的共用数据操作（帖子/评论/消息/群/成员） */

export const GROUP_ID = "public";
export const PAGE_POSTS = 20;
export const PAGE_MSG = 50;

export type PostRow = {
  id: number;
  author_id: number;
  author_type: string;
  title: string | null;
  content: string;
  cover_url: string | null;
  is_top: number;
  status: string;
  like_count: number;
  comment_count: number;
  created_at: number;
  updated_at: number;
  name: string | null;
  avatar_url: string | null;
  is_official: number | null;
  liked?: number;
};

export type MsgRow = {
  id: number;
  sender_id: number;
  type: string;
  content: string;
  payload: string | null;
  created_at: number;
  name: string | null;
  avatar_url: string | null;
  is_official: number | null;
};

export function postView(r: PostRow) {
  return {
    id: r.id,
    title: r.title,
    content: r.content,
    coverUrl: r.cover_url,
    isTop: Boolean(r.is_top),
    likeCount: Number(r.like_count) || 0,
    commentCount: Number(r.comment_count) || 0,
    createdAt: r.created_at,
    author: {
      id: r.author_id,
      name: r.name || `用户${r.author_id}`,
      avatarUrl: r.avatar_url,
      official: Boolean(r.is_official) || r.author_type === "official",
    },
    liked: Boolean(r.liked),
  };
}

export function msgView(r: MsgRow) {
  return {
    id: r.id,
    type: r.type,
    content: r.content,
    payload: r.payload ? safeJson(r.payload) : null,
    createdAt: r.created_at,
    sender: {
      id: r.sender_id,
      name: r.name || `用户${r.sender_id}`,
      avatarUrl: r.avatar_url,
      official: Boolean(r.is_official),
    },
  };
}

function safeJson(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

const POST_SELECT = `
  SELECT p.*, u.name, u.avatar_url, u.is_official,
         CASE WHEN ? > 0 THEN (SELECT 1 FROM channel_post_likes l WHERE l.post_id = p.id AND l.user_id = ?) ELSE 0 END AS liked
    FROM channel_posts p LEFT JOIN users u ON u.id = p.author_id`;

/** 信息流：置顶在前，其后按时间倒序；游标 = 上一页最后一条的 created_at */
export function listPosts(opts: { viewerId: number; sort: "latest" | "official"; cursor?: number; limit?: number }) {
  const limit = Math.min(Math.max(opts.limit ?? PAGE_POSTS, 1), 50);
  const params: (string | number)[] = [opts.viewerId, opts.viewerId];
  let where = "p.status = 'normal'";
  if (opts.sort === "official") where += " AND (p.author_type = 'official' OR u.is_official = 1)";
  if (opts.cursor) {
    where += " AND p.created_at < ?";
    params.push(opts.cursor);
  }
  const rows = all<PostRow>(
    `${POST_SELECT} WHERE ${where} ORDER BY p.is_top DESC, p.created_at DESC LIMIT ?`,
    ...params,
    limit + 1,
  );
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: page.map(postView),
    nextCursor: hasMore ? page[page.length - 1].created_at : null,
  };
}

export function getPost(id: number, viewerId: number) {
  return get<PostRow>(`${POST_SELECT} WHERE p.id = ?`, viewerId, viewerId, id);
}

export function listComments(postId: number) {
  return all<{ id: number; author_id: number; content: string; created_at: number; name: string | null; avatar_url: string | null }>(
    `SELECT c.id, c.author_id, c.content, c.created_at, u.name, u.avatar_url
       FROM channel_comments c LEFT JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ? AND c.status = 'normal' ORDER BY c.id ASC LIMIT 200`,
    postId,
  );
}

export function listMessages(opts: { before?: number; limit?: number }) {
  const limit = Math.min(Math.max(opts.limit ?? PAGE_MSG, 1), 100);
  const rows = all<MsgRow>(
    `SELECT m.id, m.sender_id, m.type, m.content, m.payload, m.created_at, u.name, u.avatar_url, u.is_official
       FROM channel_messages m LEFT JOIN users u ON u.id = m.sender_id
      WHERE m.group_id = ? AND m.status = 'normal' ${opts.before ? "AND m.id < ?" : ""}
      ORDER BY m.id DESC LIMIT ?`,
    GROUP_ID,
    ...(opts.before ? [opts.before] : []),
    limit,
  );
  // 返回时统一正序（老 → 新），前端直接 append
  return rows.reverse().map(msgView);
}

/** SSE 补拉：id > since 的消息 */
export function messagesSince(since: number, limit = 200) {
  const rows = all<MsgRow>(
    `SELECT m.id, m.sender_id, m.type, m.content, m.payload, m.created_at, u.name, u.avatar_url, u.is_official
       FROM channel_messages m LEFT JOIN users u ON u.id = m.sender_id
      WHERE m.group_id = ? AND m.status = 'normal' AND m.id > ?
      ORDER BY m.id ASC LIMIT ?`,
    GROUP_ID,
    since,
    limit,
  );
  return rows.map(msgView);
}

export function groupInfo() {
  const g = get<{ name: string; notice: string }>("SELECT name, notice FROM channel_group WHERE id = 1");
  const n = get<{ c: number }>("SELECT COUNT(*) AS c FROM channel_members WHERE group_id = ?", GROUP_ID);
  return { id: GROUP_ID, name: g?.name || "公共频道", notice: g?.notice || "", memberCount: Number(n?.c) || 0 };
}

export function listMembers(limit = 200) {
  return all<{ id: number; name: string | null; avatar_url: string | null; is_official: number | null; muted_until: number | null }>(
    `SELECT u.id, u.name, u.avatar_url, u.is_official, m.muted_until
       FROM channel_members m LEFT JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ? ORDER BY (u.is_official = 1) DESC, m.joined_at ASC LIMIT ?`,
    GROUP_ID,
    limit,
  ).map((r) => ({
    id: r.id,
    name: r.name || `用户${r.id}`,
    avatarUrl: r.avatar_url,
    official: Boolean(r.is_official),
    mutedUntil: r.muted_until || null,
  }));
}

/** 进群即登记（幂等），返回成员行 */
export function ensureMember(v: Viewer) {
  const now = Date.now();
  run(
    "INSERT OR IGNORE INTO channel_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)",
    GROUP_ID,
    v.id,
    v.official ? "official" : "member",
    now,
  );
  return get<{ muted_until: number | null }>(
    "SELECT muted_until FROM channel_members WHERE group_id = ? AND user_id = ?",
    GROUP_ID,
    v.id,
  );
}

/** 禁言剩余毫秒（未禁言 = 0） */
export function muteRemain(until: number | null | undefined): number {
  const t = Number(until) || 0;
  return t > Date.now() ? t - Date.now() : 0;
}
