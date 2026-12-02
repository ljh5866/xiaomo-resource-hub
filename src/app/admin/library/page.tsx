import Link from "next/link";
import { listBooks } from "@/lib/books/library";
import { uploadBookTxt, removeBook } from "@/lib/admin/library-actions";
import ImportPanel from "./import-panel";

export const dynamic = "force-dynamic";

export default async function AdminLibraryPage() {
  let total = 0;
  let items: Awaited<ReturnType<typeof listBooks>>["items"] = [];
  let presses: Awaited<ReturnType<typeof listBooks>>["presses"] = [];
  let loadError = "";
  try {
    const data = listBooks({ offset: 0, limit: 200 });
    total = data.total;
    items = data.items;
    presses = data.presses;
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">书库</h1>
          <p className="mt-1 text-sm text-neutral-500">
            前台「轻小说」直接读这里的书（<code>/api/library/*</code>，免登录）。上传整本 TXT，服务器自动分章。
          </p>
        </div>
        <div className="text-sm text-neutral-500">
          共 <b className="text-neutral-900">{total}</b> 本 · 文库 {presses.length} 个
        </div>
      </header>

      {loadError && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          读取书库失败：{loadError}
          <div className="mt-1 text-xs text-red-500">
            若提示 no such table，说明迁移没跑：服务器执行 <code>node scripts/migrate.mjs</code>。
          </div>
        </div>
      )}

      <ImportPanel />

      <form
        action={async (fd: FormData) => {
          await uploadBookTxt(fd);
        }}
        className="grid gap-3 rounded-lg border border-neutral-200 bg-white p-4 md:grid-cols-2"
      >
        <div className="md:col-span-2 text-sm font-medium">上传整本 TXT</div>
        <label className="text-sm">
          文件（≤30MB，UTF-8/GBK 都行）
          <input className="mt-1 block w-full" type="file" name="file" accept=".txt" required />
        </label>
        <label className="text-sm">
          书名（留空用文件名）
          <input className="mt-1 block w-full rounded border border-neutral-300 px-2 py-1" name="title" />
        </label>
        <label className="text-sm">
          作者
          <input className="mt-1 block w-full rounded border border-neutral-300 px-2 py-1" name="author" />
        </label>
        <label className="text-sm">
          文库（标签，如 电击文库）
          <input className="mt-1 block w-full rounded border border-neutral-300 px-2 py-1" name="press" />
        </label>
        <label className="text-sm">
          编号 aid（留空自动生成）
          <input className="mt-1 block w-full rounded border border-neutral-300 px-2 py-1" name="aid" />
        </label>
        <label className="text-sm md:col-span-2">
          简介
          <textarea
            className="mt-1 block w-full rounded border border-neutral-300 px-2 py-1"
            name="intro"
            rows={2}
          />
        </label>
        <div className="md:col-span-2">
          <button className="rounded bg-neutral-900 px-4 py-2 text-sm text-white" type="submit">
            导入并分章
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-neutral-50 text-left text-neutral-600">
            <tr>
              <th className="px-3 py-2">书名</th>
              <th className="px-3 py-2">作者</th>
              <th className="px-3 py-2">文库</th>
              <th className="px-3 py-2">章数</th>
              <th className="px-3 py-2">aid</th>
              <th className="px-3 py-2">操作</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td className="px-3 py-6 text-neutral-500" colSpan={6}>
                  书库还是空的，先在上面上传一本 TXT。
                </td>
              </tr>
            ) : (
              items.map((b) => (
                <tr key={b.aid} className="border-t border-neutral-100">
                  <td className="px-3 py-2">
                    <Link className="hover:underline" href={`/api/library/book?aid=${encodeURIComponent(b.aid)}`} target="_blank">
                      {b.title || "(无标题)"}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{b.author || "—"}</td>
                  <td className="px-3 py-2">{b.press || "—"}</td>
                  <td className="px-3 py-2">{b.chapters}</td>
                  <td className="px-3 py-2 mono text-xs">{b.aid}</td>
                  <td className="px-3 py-2">
                    <form
                      action={async (fd: FormData) => {
                        await removeBook(fd);
                      }}
                    >
                      <input type="hidden" name="aid" value={b.aid} />
                      <button className="rounded border border-red-300 px-2 py-1 text-xs text-red-600" type="submit">
                        删除
                      </button>
                    </form>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
