// 章节切分（从服务端 txt.ts 移植，规则一致）
const CHAPTER_RE = /^\s*(第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章节卷回话部篇]|序章|序言|楔子|引子|尾声|终章|后记|番外|特典|插图|插画)[^\n]{0,40}$/;

function splitChapters(raw) {
  const text = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u3000/g, ' ')
    .trim();
  if (!text) return [];

  const lines = text.split('\n');
  const chapters = [];
  let current = { title: '开篇', lines: [] };

  for (const line of lines) {
    const t = line.trim();
    if (t && t.length <= 48 && CHAPTER_RE.test(t)) {
      if (current.lines.some((l) => l.trim())) chapters.push(current);
      current = { title: t.slice(0, 60), lines: [] };
      continue;
    }
    current.lines.push(line);
  }
  if (current.lines.some((l) => l.trim())) chapters.push(current);

  const out = chapters
    .map((c, i) => ({
      idx: i,
      title: c.title || `第 ${i + 1} 节`,
      text: c.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    }))
    .filter((c) => c.text.length > 0);

  // 没切出来就整本一章
  if (out.length <= 1 && text.length > 2000) {
    return [{ idx: 0, title: '全文', text }];
  }
  return out;
}

module.exports = { splitChapters };
