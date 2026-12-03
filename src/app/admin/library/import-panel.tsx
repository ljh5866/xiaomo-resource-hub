"use client";

import { useEffect, useState } from "react";

type Result = { aid: string; ok: boolean; chapters?: number; title?: string; error?: string; ms?: number };

export default function ImportPanel() {
  const [aids, setAids] = useState("");
  const [busy, setBusy] = useState(false);
  const [relay, setRelay] = useState<boolean | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch("/api/admin/library/import")
      .then((r) => r.json())
      .then((j) => setRelay(Boolean(j.relay)))
      .catch(() => setRelay(null));
  }, []);

  const parsed = aids
    .split(/[\s,，]+/)
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));

  async function run(list: string[]) {
    if (!list.length) {
      setMsg("先填作品号，例如 1, 2, 1538");
      return;
    }
    setBusy(true);
    setMsg("");
    setResults([]);
    try {
      const res = await fetch("/api/admin/library/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ aids: list.slice(0, 10) }),
      });
      const json = await res.json();
      if (!json.ok) setMsg(json.message || `失败 HTTP ${res.status}`);
      else {
        setResults(json.results || []);
        setMsg(`导入 ${json.imported} 本，失败 ${json.failed} 本`);
      }
    } catch (e) {
      setMsg(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-sm font-medium">从文库导入（整本）</div>
        <div className="text-xs text-neutral-500">
          中继：{relay === null ? "未知" : relay ? "已配置 ✅" : "未配置（服务器直连，可能 403）"}
        </div>
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        填 wenku8 作品号（书籍页 URL 里 <code>/book/</code> 后面的数字），多个用逗号或空格分隔，一次最多 10 本。
      </p>

      <div className="mt-3 flex flex-wrap items-start gap-2">
        <input
          className="min-w-[320px] flex-1 rounded border border-neutral-300 px-2 py-1 text-sm"
          placeholder="例如：1, 2, 1538"
          value={aids}
          onChange={(e) => setAids(e.target.value)}
          disabled={busy}
        />
        <button
          className="rounded bg-neutral-900 px-4 py-1.5 text-sm text-white disabled:opacity-50"
          onClick={() => void run(parsed)}
          disabled={busy}
        >
          {busy ? "导入中…（每本约 3–20 秒）" : `开始导入${parsed.length ? `（${parsed.length}）` : ""}`}
        </button>
      </div>

      {msg && <div className="mt-2 text-xs text-neutral-600">{msg}</div>}

      {results.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs">
          {results.map((r) => (
            <li key={r.aid} className={r.ok ? "text-emerald-700" : "text-red-600"}>
              #{r.aid} {r.ok ? `✅ ${r.title} · ${r.chapters} 章 · ${((r.ms || 0) / 1000).toFixed(1)}s` : `❌ ${r.error}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
