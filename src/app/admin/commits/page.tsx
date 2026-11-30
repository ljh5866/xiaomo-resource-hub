import { revalidatePath } from "next/cache";
import { listCommits } from "@/lib/github-commits";

export const dynamic = "force-dynamic";

async function refreshCommits() {
  "use server";
  revalidatePath("/admin/commits");
}

export default async function AdminCommitsPage() {
  const { ok, repo, commits, error } = await listCommits(40);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="font-serif text-[24px] font-bold text-ink">提交</h1>
          <p className="mt-1 font-mono text-[11px] text-dim">
            {repo} · 最近 {commits.length} 条 · 5 分钟缓存
          </p>
        </div>
        <form action={refreshCommits}>
          <button className="border border-line-strong px-3 py-1.5 text-[12px] text-ink hover:border-accent hover:text-accent">
            刷新
          </button>
        </form>
      </div>

      {!ok ? (
        <p className="mt-6 border border-dashed border-line p-6 text-[13px] text-muted">
          拉取失败：{error}
          <br />
          公开仓库通常直接可用；频繁刷新会被 GitHub 限速，在服务器 `.env` 里配 `GITHUB_TOKEN` 即可。
        </p>
      ) : commits.length === 0 ? (
        <p className="mt-6 border border-dashed border-line p-6 text-[13px] text-muted">还没有提交。</p>
      ) : (
        <ul className="mt-6 divide-y divide-line border border-line">
          {commits.map((c) => (
            <li key={c.sha} className="bg-surface px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[11px] text-accent hover:underline"
                >
                  {c.short}
                </a>
                <span className="min-w-0 flex-1 text-[13.5px] text-ink">{c.message}</span>
                <span className="font-mono text-[10.5px] text-dim">
                  {c.author} · {c.date ? new Date(c.date).toLocaleString("zh-CN", { hour12: false }) : ""}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
