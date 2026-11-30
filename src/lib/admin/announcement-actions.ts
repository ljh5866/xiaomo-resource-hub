"use server";

import { revalidatePath } from "next/cache";
import { get, run } from "@/db/client";

const LEVELS = new Set(["info", "warn", "important"]);
const STATUSES = new Set(["draft", "active", "archived"]);

function num(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  // datetime-local 给的是 "2026-11-30T12:00"
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

export async function saveAnnouncementForm(formData: FormData) {
  const id = Number(formData.get("id") || 0);
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const level = String(formData.get("level") ?? "info");
  const status = String(formData.get("status") ?? "draft");
  const pinned = formData.get("pinned") ? 1 : 0;
  const startsAt = num(formData.get("startsAt"));
  const endsAt = num(formData.get("endsAt"));

  if (!title || !body) return;
  if (!LEVELS.has(level) || !STATUSES.has(status)) return;

  const now = Math.floor(Date.now() / 1000);
  if (id > 0) {
    run(
      `UPDATE announcements
       SET title = ?, body = ?, level = ?, status = ?, pinned = ?,
           starts_at = ?, ends_at = ?, updated_at = ?
       WHERE id = ?`,
      title,
      body,
      level,
      status,
      pinned,
      startsAt,
      endsAt,
      now,
      id,
    );
  } else {
    run(
      `INSERT INTO announcements (title, body, level, status, pinned, starts_at, ends_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      title,
      body,
      level,
      status,
      pinned,
      startsAt,
      endsAt,
      now,
      now,
    );
  }

  revalidatePath("/admin/announcements");
}

export async function toggleAnnouncementForm(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!Number.isFinite(id) || id <= 0) return;
  const now = Math.floor(Date.now() / 1000);
  // 三态轮转：草稿 → 上线 → 归档 → 上线
  const cur = get<{ status: string }>("SELECT status FROM announcements WHERE id = ?", id);
  const next =
    !cur || cur.status === "draft" ? "active" : cur.status === "active" ? "archived" : "active";
  run("UPDATE announcements SET status = ?, updated_at = ? WHERE id = ?", next, now, id);
  revalidatePath("/admin/announcements");
}

export async function deleteAnnouncementForm(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!Number.isFinite(id) || id <= 0) return;
  run("DELETE FROM announcements WHERE id = ?", id);
  revalidatePath("/admin/announcements");
}
