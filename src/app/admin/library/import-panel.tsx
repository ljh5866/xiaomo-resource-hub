"use client";

import { useEffect, useState } from "react";

type Result = { aid: string; ok: boolean; chapters?: number; title?: string; error?: string; ms?: number };

export default function ImportPanel() {
  const [text, setText] = useState("");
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

  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^\d+/.test(s));

  async function run() {
    if (!lines.length) return setMsg("每行填：作品号 书名 作者（后两项可省）");
    setBusy(true);
    setMsg("");
    setResults([]);
    try {
      const res = await fetch("/api/admin/library/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: lines.slice(0, 10).join("\n") }),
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
        <div className="text-sm font-medium">从文库导入（按作品号）</div>
        <div className="text-xs text-neutral-500">
          中继：{relay === null ? "未知" : relay ? "已配置 ✅" : "未配置 ❌（.env 加 WENKU8_RELAY）"}
        </div>
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        每行一条：<code>作品号 书名 作者</code>，后两项可省（省了叫「作品 编号」）。一次最多 10 行。
        正文由服务器经中继拉取，源站书籍页会 403，所以书名请手填。
      </p>

      <textarea
        className="mt-3 h-28 w-full rounded border border-neutral-300 px-2 py-1 font-mono text-sm"
        placeholder={"1 文学少女 野村美月\n2 TIGER×DRAGON！ 竹宫悠由子"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={busy}
      />

      <div className="mt-2 flex items-center gap-2">
        <button
          className="rounded bg-neutral-900 px-4 py-1.5 text-sm text-white disabled:opacity-50"
          onClick={() => void run()}
          disabled={busy || !relay}
        >
          {busy ? "导入中…（每本约 5–20 秒）" : `开始导入${lines.length ? `（${Math.min(lines.length, 10)}）` : ""}`}
        </button>
        <span className="text-xs text-neutral-500">已识别 {lines.length} 行</span>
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
