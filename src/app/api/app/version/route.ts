import { all, get } from "@/db/client";
import { site } from "@/content/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/app/version
 * 桌面端更新清单。优先级：后台「版本管理」里的数据 → 代码里的 site.app 兜底。
 */
type Release = { version: string; notes: string; size_label: string | null; github_url: string | null };
type Config = { min_version: string | null; disabled: string };

function parseNotes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const s = raw.trim();
  if (!s) return [];
  // 后台用换行分隔；也兼容直接存 JSON 数组
  if (s.startsWith("[")) {
    try {
      const v = JSON.parse(s);
      if (Array.isArray(v)) return v.map(String);
    } catch {
      /* 当普通文本处理 */
    }
  }
  return s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export async function GET() {
  let latest = "";
  let notes: string[] = [];
  let fromDb = false;
  let sizeLabel: string = site.app.sizeLabel;
  let githubUrl: string = site.app.githubUrl;
  let min: string = site.app.minVersion;
  let disabled: string[] = [];

  try {
    const rel = get<Release>(
      `SELECT version, notes, size_label, github_url FROM app_releases
       ORDER BY is_latest DESC, created_at DESC LIMIT 1`,
    );
    if (rel) {
      fromDb = true;
      latest = rel.version;
      notes = parseNotes(rel.notes);
      if (rel.size_label) sizeLabel = rel.size_label;
      if (rel.github_url) githubUrl = rel.github_url;
    }

    const cfg = get<Config>("SELECT min_version, disabled FROM app_release_config WHERE id = 1");
    if (cfg) {
      if (cfg.min_version) min = cfg.min_version;
      disabled = (cfg.disabled || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  } catch {
    /* 表还没建（首次部署前）就走代码兜底 */
  }

  if (!latest) {
    latest = site.app.version;
    notes = [...site.app.releaseNotes];
  }

  // 环境变量仍可临时压过（应急用）
  const envMin = (process.env.APP_MIN_VERSION || "").trim();
  const envDisabled = (process.env.APP_DISABLED_VERSIONS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (envMin) min = envMin;
  if (envDisabled.length > 0) disabled = envDisabled;

  return Response.json(
    {
      ok: true,
      latest,
      min,
      disabled,
      notes,
      sizeLabel,
      platform: site.app.platform,
      urls: { server: "/api/app/download", github: githubUrl },
      source: fromDb ? "db" : "code",
    },
    { headers: { "cache-control": "public, max-age=60" } },
  );
}
