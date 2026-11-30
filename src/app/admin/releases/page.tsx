import { all, get } from "@/db/client";
import {
  deleteReleaseForm,
  saveReleaseForm,
  saveReleasePolicyForm,
  setLatestReleaseForm,
} from "@/lib/admin/release-actions";
import { relativeDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Release = {
  id: number;
  version: string;
  notes: string;
  sizeLabel: string | null;
  githubUrl: string | null;
  isLatest: number;
  createdAt: number;
};

const inputCls =
  "mt-1 w-full border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-line-strong";

export default async function AdminReleasesPage() {
  const rows = all<Release>(
    `SELECT id, version, notes, size_label AS sizeLabel, github_url AS githubUrl,
            is_latest AS isLatest, created_at AS createdAt
     FROM app_releases ORDER BY created_at DESC LIMIT 100`,
  );
  const cfg =
    get<{ min: string | null; disabled: string }>(
      "SELECT min_version AS min, disabled FROM app_release_config WHERE id = 1",
    ) || { min: null, disabled: "" };

  const latest = rows.find((r) => r.isLatest) || rows[0];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="font-serif text-[24px] font-bold text-ink">版本</h1>
          <p className="mt-1 font-mono text-[11px] text-dim">
            客户端启动时读 /api/app/version · 当前最新 {latest ? `v${latest.version}` : "未设置"}
            {cfg.min ? ` · 最低 v${cfg.min}` : ""}
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="space-y-6">
          {/* 发布一个新版本 */}
          <section className="border border-line bg-surface p-4">
            <h2 className="font-sans text-[15px] font-semibold text-ink">发布 / 编辑版本</h2>
            <form action={saveReleaseForm} className="mt-3 space-y-3">
              <label className="block text-[12px] text-muted">
                版本号
                <input name="version" required placeholder="0.1.1" className={inputCls} />
              </label>
              <label className="block text-[12px] text-muted">
                更新说明（一行一条）
                <textarea name="notes" rows={5} className={inputCls} />
              </label>
              <label className="block text-[12px] text-muted">
                体积文案
                <input name="sizeLabel" placeholder="约 82 MB" className={inputCls} />
              </label>
              <label className="block text-[12px] text-muted">
                GitHub 下载地址
                <input name="githubUrl" placeholder="https://github.com/…/releases/download/…" className={inputCls} />
              </label>
              <button className="w-full border border-accent bg-accent px-3 py-2 text-[13px] font-medium text-on-accent">
                保存
              </button>
              <p className="font-mono text-[10.5px] text-dim">
                同版本号再次保存会覆盖说明与链接；「设为最新」另点右侧按钮。
              </p>
            </form>
          </section>

          {/* 策略 */}
          <section className="border border-line bg-surface p-4">
            <h2 className="font-sans text-[15px] font-semibold text-ink">更新策略</h2>
            <form action={saveReleasePolicyForm} className="mt-3 space-y-3">
              <label className="block text-[12px] text-muted">
                最低支持版本（低于它强制更新）
                <input name="min" defaultValue={cfg.min ?? ""} placeholder="0.1.0" className={inputCls} />
              </label>
              <label className="block text-[12px] text-muted">
                停用版本（逗号分隔，命中即强制更新）
                <input name="disabled" defaultValue={cfg.disabled} placeholder="0.0.9,0.1.0" className={inputCls} />
              </label>
              <button className="w-full border border-line-strong px-3 py-2 text-[13px] text-ink hover:border-accent hover:text-accent">
                保存策略
              </button>
              <p className="font-mono text-[10.5px] text-dim">
                保存后 60 秒内生效（接口缓存）；客户端下次检查即按新策略执行。
              </p>
            </form>
          </section>
        </div>

        {/* 发布记录 */}
        <section className="min-w-0">
          {rows.length === 0 ? (
            <p className="border border-dashed border-line p-10 text-center text-[13px] text-muted">
              还没有发布记录。接口会自动回落到代码里的版本号。
            </p>
          ) : (
            <ul className="divide-y divide-line border border-line">
              {rows.map((r) => (
                <li key={r.id} className="bg-surface p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[14px] font-semibold text-ink">v{r.version}</span>
                    {r.isLatest ? (
                      <span className="border border-accent px-1.5 py-0.5 font-mono text-[10px] text-accent">
                        最新
                      </span>
                    ) : null}
                    <span className="font-mono text-[10px] text-dim">{relativeDate(r.createdAt)}</span>
                    {r.sizeLabel ? (
                      <span className="font-mono text-[10px] text-dim">{r.sizeLabel}</span>
                    ) : null}
                  </div>

                  {r.notes ? (
                    <ul className="mt-2 space-y-1 text-[12.5px] leading-relaxed text-muted">
                      {r.notes
                        .split(/\r?\n/)
                        .filter(Boolean)
                        .slice(0, 6)
                        .map((n) => (
                          <li key={n}>· {n}</li>
                        ))}
                    </ul>
                  ) : null}

                  {r.githubUrl ? (
                    <p className="mt-1.5 truncate font-mono text-[10.5px] text-dim">{r.githubUrl}</p>
                  ) : null}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <form action={setLatestReleaseForm}>
                      <input type="hidden" name="id" value={r.id} />
                      <button
                        disabled={Boolean(r.isLatest)}
                        className="border border-line-strong px-3 py-1.5 text-[12px] text-ink hover:border-accent hover:text-accent disabled:opacity-45"
                      >
                        {r.isLatest ? "已是最新" : "设为最新"}
                      </button>
                    </form>
                    <form action={deleteReleaseForm}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="border border-danger/60 px-3 py-1.5 text-[12px] text-danger hover:bg-danger/10">
                        删除
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
