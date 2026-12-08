import fs from "node:fs";
import path from "node:path";

/**
 * 敏感词过滤（V1.0）
 * - 词库外置：data/sensitive.txt（一行一个，忽略空行与 # 注释）
 * - 没文件时用内置最小词表，保证功能可用
 * - 命中返回命中的词（用于提示），不记录用户内容
 */

const FILE = path.join(process.cwd(), "data", "sensitive.txt");

const FALLBACK = [
  "赌博",
  "博彩",
  "代开发票",
  "办证",
  "裸聊",
  "约炮",
  "毒品",
  "冰毒",
  "枪支",
  "买枪",
  "seo外链",
  "加微信领",
];

let cache: { at: number; words: string[] } | null = null;
const TTL = 60_000;

export function loadWords(): string[] {
  const now = Date.now();
  if (cache && now - cache.at < TTL) return cache.words;
  let words = FALLBACK;
  try {
    const raw = fs.readFileSync(FILE, "utf8");
    const list = raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("#"));
    if (list.length) words = list;
  } catch {
    /* 用内置词表 */
  }
  cache = { at: now, words };
  return words;
}

/** 命中返回第一个敏感词，未命中返回空串 */
export function hitSensitive(text: string): string {
  const s = String(text || "");
  if (!s) return "";
  for (const w of loadWords()) {
    if (w && s.includes(w)) return w;
  }
  return "";
}

export type CheckResult = { ok: true } | { ok: false; reason: string };

export function checkText(text: string, min = 1, max = 2000, label = "内容"): CheckResult {
  const s = String(text ?? "").trim();
  if (s.length < min) return { ok: false, reason: `${label}不能为空` };
  if (s.length > max) return { ok: false, reason: `${label}最多 ${max} 字（当前 ${s.length}）` };
  const hit = hitSensitive(s);
  if (hit) return { ok: false, reason: `${label}包含敏感词（${hit}），请修改后再提交` };
  return { ok: true };
}
