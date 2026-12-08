// 从 wenku8 中继抓整本 TXT 进书库（构建期用）
// 用法：node scripts/fetch-wenku8.mjs --aid 1 --title 文学少女 --author 野村美月 --tags 校园,悬疑,青春,恋爱
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { splitChapters } = require('../electron/books.cjs');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'books');
const RELAY = (process.env.BOOK_RELAY || 'https://wenku-relay-outaeuzmvn.cn-shenzhen.fcapp.run').replace(/\/+$/, '');

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : '';
};

const aid = arg('aid');
const title = arg('title');
const author = arg('author');
const tags = arg('tags')
  .split(/[,，\s]+/)
  .map((s) => s.trim())
  .filter(Boolean);

if (!/^\d{1,8}$/.test(aid) || !title) {
  console.error('用法：node scripts/fetch-wenku8.mjs --aid 1 --title 书名 [--author 作者] [--tags a,b,c]');
  process.exit(1);
}

const id = `w${aid}`;
const dir = path.join(OUT, id);
if (fs.existsSync(path.join(dir, 'meta.json'))) {
  console.log(`[skip] ${id} 已存在`);
  process.exit(0);
}

const res = await fetch(`${RELAY}/txt/${aid}?vid=all`, { signal: AbortSignal.timeout(180000) });
if (!res.ok) {
  console.error(`[fail] 中继 HTTP ${res.status}`);
  process.exit(1);
}
const buf = Buffer.from(await res.arrayBuffer());
if (!buf.length) {
  console.error('[fail] 中继返回空内容');
  process.exit(1);
}
const raw = new TextDecoder('gbk').decode(buf);
const chapters = splitChapters(raw);
if (!chapters.length) {
  console.error('[fail] 没切出章节');
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });
const entries = [];
let chars = 0;
chapters.forEach((c, i) => {
  const file = `c${i}.txt`;
  fs.writeFileSync(path.join(dir, file), c.text, 'utf8');
  entries.push({ title: c.title, file, chars: c.text.length, vol: 0 });
  chars += c.text.length;
});

const meta = {
  id,
  source: 'wenku8',
  url: `https://www.wenku8.net/book/${aid}.htm`,
  title,
  author,
  tags,
  category: '轻小说',
  status: '',
  updated: new Date().toISOString().slice(0, 10),
  intro: '',
  cover: '',
  chapters: entries,
  chars,
};
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

const indexFile = path.join(OUT, 'index.json');
const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : { version: 1, books: [] };
index.books = Array.isArray(index.books) ? index.books : [];
index.books = index.books.filter((b) => b.id !== id);
index.books.push({
  id,
  source: 'wenku8',
  title,
  author,
  tags,
  category: '轻小说',
  status: '',
  updated: meta.updated,
  cover: '',
  chapters: entries.length,
  chars,
});
index.generatedAt = new Date().toISOString();
fs.writeFileSync(indexFile, JSON.stringify(index, null, 2), 'utf8');

console.log(`[done] ${id} ${title} 章 ${entries.length} 字 ${chars}`);
