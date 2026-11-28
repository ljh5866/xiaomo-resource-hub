import { NextResponse } from "next/server";
import { getResourceBySlug } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/desktop/resource?slug=xxx → 详情 + 下载链接 + 标签（公开可读） */
export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug")?.trim() ?? "";
  if (!slug) {
    return NextResponse.json({ ok: false, message: "缺 slug" }, { status: 400 });
  }

  const found = await getResourceBySlug(slug);
  if (!found) {
    return NextResponse.json({ ok: false, message: "资源不存在或已下架" }, { status: 404 });
  }

  const { resource, category, links, tags } = found;

  return NextResponse.json(
    {
      ok: true,
      resource: {
        id: resource.id,
        code: resource.code,
        slug: resource.slug,
        title: resource.title,
        subtitle: resource.subtitle,
        summary: resource.summary,
        contentMd: resource.contentMd,
        kind: resource.kind,
        platforms: resource.platforms,
        version: resource.version,
        sizeLabel: resource.sizeLabel,
        language: resource.language,
        licenseLabel: resource.licenseLabel,
        sourceUrl: resource.sourceUrl,
        coverUrl: resource.coverUrl,
        updatedAt: resource.updatedAt,
        publishedAt: resource.publishedAt,
      },
      category,
      links: links.map((l) => ({
        provider: l.provider,
        url: l.url,
        extractCode: l.extractCode,
        label: l.label,
        status: l.status,
      })),
      tags,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
