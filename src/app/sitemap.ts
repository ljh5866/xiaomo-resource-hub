import type { MetadataRoute } from "next";

const BASE = process.env.SITE_URL ?? "http://localhost:3100";

/** 站点只剩下载页 + 关于：不再把资源页写进 sitemap（也不查库） */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/about`, changeFrequency: "monthly", priority: 0.3 },
  ];
}
