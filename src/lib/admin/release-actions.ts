"use server";

import { revalidatePath } from "next/cache";
import { get, run } from "@/db/client";

function now() {
  return Math.floor(Date.now() / 1000);
}

/** 新增 / 更新一条发布记录（按 version 去重） */
export async function saveReleaseForm(formData: FormData) {
  const version = String(formData.get("version") ?? "").trim().replace(/^v/i, "");
  const notes = String(formData.get("notes") ?? "").trim();
  const sizeLabel = String(formData.get("sizeLabel") ?? "").trim();
  const githubUrl = String(formData.get("githubUrl") ?? "").trim();
  if (!/^\d+(\.\d+){1,3}$/.test(version)) return;

  const existed = get<{ id: number }>("SELECT id FROM app_releases WHERE version = ?", version);
  if (existed) {
    run(
      "UPDATE app_releases SET notes = ?, size_label = ?, github_url = ? WHERE version = ?",
      notes,
      sizeLabel || null,
      githubUrl || null,
      version,
    );
  } else {
    run(
      `INSERT INTO app_releases (version, notes, size_label, github_url, is_latest, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
      version,
      notes,
      sizeLabel || null,
      githubUrl || null,
      now(),
    );
  }
  revalidatePath("/admin/releases");
}

/** 设为「最新版」：客户端更新提示按它走 */
export async function setLatestReleaseForm(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!Number.isFinite(id) || id <= 0) return;
  run("UPDATE app_releases SET is_latest = 0");
  run("UPDATE app_releases SET is_latest = 1 WHERE id = ?", id);
  revalidatePath("/admin/releases");
}

export async function deleteReleaseForm(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!Number.isFinite(id) || id <= 0) return;
  run("DELETE FROM app_releases WHERE id = ?", id);
  revalidatePath("/admin/releases");
}

/** 最低支持版本 + 停用版本（逗号分隔） */
export async function saveReleasePolicyForm(formData: FormData) {
  const min = String(formData.get("min") ?? "").trim().replace(/^v/i, "");
  const disabled = String(formData.get("disabled") ?? "").trim();
  run(
    `INSERT INTO app_release_config (id, min_version, disabled, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET min_version = excluded.min_version,
       disabled = excluded.disabled, updated_at = excluded.updated_at`,
    min || null,
    disabled,
    now(),
  );
  revalidatePath("/admin/releases");
  revalidatePath("/api/app/version");
}
