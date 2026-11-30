import { all } from "@/db/client";
import {
  deleteAnnouncementForm,
  saveAnnouncementForm,
  toggleAnnouncementForm,
} from "@/lib/admin/announcement-actions";
import { relativeDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const LEVEL_LABEL: Record<string, string> = {
  info: "普通",
  warn: "注意",
  important: "重要",
};

const STATUS_LABEL: Record<string, string> = {
  draft: "草稿",
  active: "上线中",
  archived: "已归档",
};

type Row = {
  id: number;
  title: string;
  body: string;
  level: string;
  status: string;
  pinned: number;
  startsAt: number | null;
  endsAt: number | null;
  updatedAt: number;
};

function dtLocal(sec: number | null) {
  if (!sec) return "";
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const inputCls =
  "mt-1 w-full border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-line-strong";

export default async function AdminAnnouncementsPage() {
  const rows = all<Row>(
    `SELECT id, title, body, level, status, pinned,
            starts_at AS startsAt, ends_at AS endsAt, updated_at AS updatedAt
     FROM announcements
     ORDER BY pinned DESC, created_at DESC
     LIMIT 200`,
  );

  const live = rows.filter((r) => r.status === "active").length;
  const editing = rows.find((r) => r.status === "draft");

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="font-serif text-[24px] font-bold text-ink">公告</h1>
          <p className="mt-1 font-mono text-[11px] text-dim">
            上线中 {live} 条 · 共 {rows.length} 条 · 桌面端启动时弹窗展示
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        {/* 新建 */}
        <section className="border border-line bg-surface p-4">
          <h2 className="font-sans text-[15px] font-semibold text-ink">写一条公告</h2>
          <form action={saveAnnouncementForm} className="mt-3 space-y-3">
            <label className="block text-[12px] text-muted">
              标题
              <input name="title" required maxLength={80} className={inputCls} />
            </label>
            <label className="block text-[12px] text-muted">
              正文（换行会被保留）
              <textarea name="body" required rows={6} className={inputCls} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[12px] text-muted">
                级别
                <select name="level" defaultValue="info" className={inputCls}>
                  <option value="info">普通</option>
                  <option value="warn">注意</option>
                  <option value="important">重要</option>
                </select>
              </label>
              <label className="block text-[12px] text-muted">
                状态
                <select name="status" defaultValue="active" className={inputCls}>
                  <option value="draft">草稿</option>
                  <option value="active">上线</option>
                  <option value="archived">归档</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[12px] text-muted">
                开始（可空）
                <input type="datetime-local" name="startsAt" className={inputCls} />
              </label>
              <label className="block text-[12px] text-muted">
                结束（可空）
                <input type="datetime-local" name="endsAt" className={inputCls} />
              </label>
            </div>
            <label className="flex items-center gap-2 text-[12.5px] text-muted">
              <input type="checkbox" name="pinned" value="1" /> 置顶
            </label>
            <button
              type="submit"
              className="w-full border border-accent bg-accent px-3 py-2 text-[13px] font-medium text-on-accent"
            >
              保存
            </button>
          </form>
          {editing && (
            <p className="mt-3 font-mono text-[11px] text-dim">
              提示：草稿状态的公告不会下发给客户端。
            </p>
          )}
        </section>

        {/* 列表 */}
        <section className="min-w-0">
          {rows.length === 0 ? (
            <p className="border border-dashed border-line p-10 text-center text-[13px] text-muted">
              还没有公告。左边写一条并「上线」，桌面端下次启动就会弹出。
            </p>
          ) : (
            <ul className="divide-y divide-line border border-line">
              {rows.map((r) => (
                <li key={r.id} className="bg-surface p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {r.pinned ? (
                      <span className="border border-accent px-1.5 py-0.5 font-mono text-[10px] text-accent">
                        置顶
                      </span>
                    ) : null}
                    <span className="font-sans text-[14.5px] font-semibold text-ink">{r.title}</span>
                    <span
                      className={
                        "border px-1.5 py-0.5 font-mono text-[10px] " +
                        (r.level === "important"
                          ? "border-danger text-danger"
                          : r.level === "warn"
                            ? "border-accent text-accent"
                            : "border-line-strong text-muted")
                      }
                    >
                      {LEVEL_LABEL[r.level] ?? r.level}
                    </span>
                    <span className="font-mono text-[10px] text-dim">
                      {STATUS_LABEL[r.status] ?? r.status} · {relativeDate(r.updatedAt)}
                    </span>
                    <span className="ml-auto font-mono text-[10px] text-dim">#{r.id}</span>
                  </div>

                  <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-muted">
                    {r.body.length > 240 ? `${r.body.slice(0, 240)}…` : r.body}
                  </p>

                  {(r.startsAt || r.endsAt) && (
                    <p className="mt-1.5 font-mono text-[10.5px] text-dim">
                      生效 {dtLocal(r.startsAt) || "立即"} → {dtLocal(r.endsAt) || "长期"}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <form action={toggleAnnouncementForm}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="border border-line-strong px-3 py-1.5 text-[12px] text-ink hover:border-accent hover:text-accent">
                        {r.status === "active" ? "下线" : "上线"}
                      </button>
                    </form>
                    <form action={deleteAnnouncementForm}>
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
