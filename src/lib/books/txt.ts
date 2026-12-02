/** 把整本 TXT 拆成章节（与桌面端采集用的规则一致，改为服务器侧执行） */
export function splitChapters(raw: string): { title: string; text: string }[] {
  const lines = String(raw).replace(/\r\n?/g, "\n").split("\n");
  const head =
    /^\s*(第[一二三四五六七八九十百千零〇0-9]+[章卷回节話话]|序章|序|楔子|尾声|尾聲|后记|後記|番外|特典|插图|插圖)/;
  const out: { title: string; text: string }[] = [];
  let cur: { title: string; text: string } | null = null;

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      if (cur) cur.text += "\n";
      continue;
    }
    if (head.test(t) && t.length <= 40) {
      if (cur) out.push(cur);
      cur = { title: t, text: "" };
    } else if (cur) {
      cur.text += `${t}\n`;
    }
  }
  if (cur) out.push(cur);

  if (!out.length) out.push({ title: "全文", text: raw });
  return out
    .map((c) => ({ title: c.title, text: c.text.replace(/\n{3,}/g, "\n\n").trim() }))
    .filter((c) => c.text.length > 0);
}

/** 解出文本：优先 UTF-8，失败再按 GBK */
export function decodeText(buf: Buffer): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (!utf8.includes("\uFFFD")) return utf8;
  try {
    return new TextDecoder("gbk").decode(buf);
  } catch {
    return utf8;
  }
}
