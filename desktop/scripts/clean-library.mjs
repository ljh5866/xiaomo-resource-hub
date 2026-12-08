// 清洗已抓下来的书：去掉广告/站点噪音行，丢掉纯插图页，重算字数
// 用法：node scripts/clean-library.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'books');

const JUNK = /adsbygoogle|googlesyndication|window\.ad|linovelib|哔哩|哩哔|请记住|最新网址|https?:\/\/|www\.|加入书签|投推荐票|上一章|下一章/i;
const IMAGE_PAGE = /^插图(?:页|$)/;

function cleanText(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !JUNK.test(l))
    .join('\n');
}

const indexFile = path.join(OUT, 'index.json');
const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
const report = [];
const keptBooks = [];

for (const entry of index.books) {
  const dir = path.join(OUT, entry.id);
  const metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaFile)) {
    report.push({ id: entry.id, title: entry.title, dropped: '目录缺失' });
    continue;
  }
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  // 抓取被 429 打断时会得到「章很多、字很少」的残书：整本丢掉，别拿去糊弄用户
  const avg = meta.chapters.length ? (meta.chars || 0) / meta.chapters.length : 0;
  if (meta.chapters.length > 10 && avg < 500) {
    fs.rmSync(dir, { recursive: true, force: true });
    report.push({ id: entry.id, title: entry.title, dropped: `残书（${meta.chapters.length} 章 / ${meta.chars} 字）` });
    continue;
  }
  const kept = [];
  let chars = 0;
  let dropped = 0;

  for (const ch of meta.chapters) {
    const file = path.join(dir, ch.file);
    if (!fs.existsSync(file)) continue;
    const text = cleanText(fs.readFileSync(file, 'utf8'));
    if (IMAGE_PAGE.test(ch.title) || text.length < 100) {
      dropped += 1;
      fs.unlinkSync(file);
      continue;
    }
    const outFile = `c${kept.length}.txt`;
    if (outFile !== ch.file) fs.renameSync(file, path.join(dir, outFile));
    fs.writeFileSync(path.join(dir, outFile), text, 'utf8');
    kept.push({ title: ch.title, file: outFile, chars: text.length, vol: ch.vol || 0 });
    chars += text.length;
  }

  meta.chapters = kept;
  meta.chars = chars;
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2), 'utf8');
  entry.chapters = kept.length;
  entry.chars = chars;
  keptBooks.push(entry);
  report.push({ id: entry.id, title: entry.title, kept: kept.length, dropped, chars });
}

index.books = keptBooks;
index.generatedAt = new Date().toISOString();
fs.writeFileSync(indexFile, JSON.stringify(index, null, 2), 'utf8');
for (const r of report) {
  console.log(
    r.kept != null
      ? `[clean] ${r.id} ${r.title} 章 ${r.kept} 丢弃 ${r.dropped} 字 ${r.chars}`
      : `[drop] ${r.id} ${r.title} → ${r.dropped}`,
  );
}
