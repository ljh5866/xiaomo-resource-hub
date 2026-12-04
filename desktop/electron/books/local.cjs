// 本地书库：书和正文只在用户电脑上
//   <userData>/books/config.json         { relay }
//   <userData>/books/shelf.json          [{ aid,title,author,chapters,bytes,addedAt,updatedAt }]
//   <userData>/books/<aid>/meta.json     { aid,title,author,chapters:[{idx,title}] }
//   <userData>/books/<aid>/c<idx>.txt    章节正文
const fs = require('node:fs');
const path = require('node:path');
const { splitChapters } = require('./split.cjs');
const { fetchBookTxt } = require('./relay.cjs');

let ROOT = '';

function init(userData) {
  ROOT = path.join(userData, 'books');
  fs.mkdirSync(ROOT, { recursive: true });
}

const cfgFile = () => path.join(ROOT, 'config.json');
const shelfFile = () => path.join(ROOT, 'shelf.json');
const bookDir = (aid) => path.join(ROOT, String(aid));
const metaFile = (aid) => path.join(bookDir(aid), 'meta.json');
const chapterFile = (aid, idx) => path.join(bookDir(aid), `c${idx}.txt`);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function getConfig() {
  return { relay: '', ...readJson(cfgFile(), {}) };
}

function setConfig(patch) {
  const next = { ...getConfig(), ...patch };
  writeJson(cfgFile(), next);
  return next;
}

function shelf() {
  const list = readJson(shelfFile(), []);
  return Array.isArray(list) ? list : [];
}

function saveShelf(list) {
  writeJson(shelfFile(), list);
}

/** 添加/更新一本：拉 TXT → 分章 → 落盘 */
async function add({ aid, title, author }) {
  const id = String(aid || '').trim();
  if (!/^\d+$/.test(id)) throw new Error('作品号必须是数字');
  const { relay } = getConfig();
  if (!relay) throw new Error('先在下方填写取书地址');

  const txt = await fetchBookTxt(relay, id);
  const chapters = splitChapters(txt);
  if (!chapters.length) throw new Error('没有解析出章节');

  const dir = bookDir(id);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('c') && f.endsWith('.txt')) fs.unlinkSync(path.join(dir, f));
  }
  for (const c of chapters) fs.writeFileSync(chapterFile(id, c.idx), c.text, 'utf8');

  const meta = {
    aid: id,
    title: String(title || '').trim() || `作品 ${id}`,
    author: String(author || '').trim(),
    chapters: chapters.map((c) => ({ idx: c.idx, title: c.title })),
    bytes: Buffer.byteLength(txt, 'utf8'),
    updatedAt: Date.now(),
  };
  writeJson(metaFile(id), meta);

  const list = shelf().filter((x) => x.aid !== id);
  list.unshift({
    aid: id,
    title: meta.title,
    author: meta.author,
    chapters: chapters.length,
    bytes: meta.bytes,
    addedAt: Date.now(),
    updatedAt: meta.updatedAt,
  });
  saveShelf(list);

  return { aid: id, title: meta.title, chapters: chapters.length, bytes: meta.bytes };
}

function remove(aid) {
  const id = String(aid);
  saveShelf(shelf().filter((x) => x.aid !== id));
  const dir = bookDir(id);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

function book(aid) {
  const id = String(aid);
  const meta = readJson(metaFile(id), null);
  if (!meta) throw new Error('本地没有这本书');
  return meta;
}

function chapter(aid, idx) {
  const id = String(aid);
  const file = chapterFile(id, Number(idx));
  if (!fs.existsSync(file)) throw new Error('章节不存在');
  return { idx: Number(idx), text: fs.readFileSync(file, 'utf8') };
}

function search(q) {
  const kw = String(q || '').trim().toLowerCase();
  if (!kw) return shelf();
  return shelf().filter((b) => `${b.title} ${b.author} ${b.aid}`.toLowerCase().includes(kw));
}

module.exports = { init, getConfig, setConfig, shelf, add, remove, book, chapter, search };
