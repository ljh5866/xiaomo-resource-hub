import { site } from "@/content/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/app/version
 * 桌面端更新用的版本清单。运营侧不发版也能改行为的两个开关：
 *   APP_MIN_VERSION        低于它的版本一律强制更新
 *   APP_DISABLED_VERSIONS  逗号分隔，列进来的版本直接停用（也强制更新）
 * 其余（最新版号、更新说明、下载地址）来自 site.app。
 */
export async function GET() {
  const app = site.app;
  const min = (process.env.APP_MIN_VERSION || app.minVersion || "").trim();
  const disabled = (process.env.APP_DISABLED_VERSIONS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return Response.json(
    {
      ok: true,
      latest: app.version,
      min,
      disabled,
      notes: app.releaseNotes,
      sizeLabel: app.sizeLabel,
      platform: app.platform,
      urls: {
        server: "/api/app/download",
        github: app.githubUrl,
      },
    },
    {
      headers: {
        // 发版后最多 5 分钟生效，避免客户端拿到旧清单
        "cache-control": "public, max-age=300",
      },
    },
  );
}
