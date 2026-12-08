// 书库：本地书架（随安装包分发的藏书 + 用户导入的书）
// 目录结构（与构建期抓取脚本一致）：
//   <booksDir>/index.json            { version, books: [card] }
//   <booksDir>/<id>/meta.json        { id, title, author, tags, intro, cover, chapters: [{title,file,chars}] }
//   <booksDir>/<id>/c0.txt …         正文（一段一行）
//   <booksDir>/<id>/cover.jpg
const fs = require('node:fs');
const path = require('node:path');

const RELAY = (process.env.BOOK_RELAY || 'https://wenku-relay-outaeuzmvn.cn-shenzhen.fcapp.run').replace(/\/+$/, '');

let bundledDir = '';
let userDir = '';
let cards = [];
let shelfFile = '';
let shelf = { ids: [], progress: {} };
const metaCache = new Map();
const coverCache = new Map();

const readJson = (p, Fallback) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return Fallback;
  }
};

const writeJson = (p, data) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, p);
};

/** 读一个目录下的 index.json，只认当前格式（books 是数组）；旧版/陌生格式留档后忽略 */
function readIndexBooks(dir) {
  const file = path.join(dir, 'index.json');
  if (!fs.existsSync(file)) return [];
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.books)) return data.books;
  // 旧版书库索引是 { aids, books: { aid: … }, builtAt }，books 是对象 → 直接读会崩
  try {
    const bak = path.join(dir, `index.legacy-${Date.now()}.json`);
    fs.renameSync(file, bak);
    console.warn(`[books] 旧版索引已留档：${path.basename(bak)}`);
  } catch {
    /* 留档失败也不影响启动 */
  }
  return [];
}

function normalizeCard(c, origin) {
  const item = c && typeof c === 'object' ? c : {};
  return {
    id: String(item.id || ''),
    origin, // 'builtin' | 'user'
    source: item.source || 'linovelib',
    title: String(item.title || '未命名'),
    author: String(item.author || ''),
    tags: Array.isArray(item.tags) ? item.tags.filter(Boolean) : [],
    category: String(item.category || ''),
    status: String(item.status || ''),
    updated: String(item.updated || ''),
    chapters: Number(item.chapters || 0),
    chars: Number(item.chars || 0),
    cover: item.cover ? '1' : '',
  };
}

function loadIndexes() {
  try {
    const builtin = readIndexBooks(bundledDir);
    const user = readIndexBooks(userDir);
    const map = new Map();
    for (const b of builtin) {
      const card = normalizeCard(b, 'builtin');
      if (card.id) map.set(card.id, card);
    }
    for (const b of user) {
      const card = normalizeCard(b, 'user');
      if (card.id) map.set(card.id, card);
    }
    cards = [...map.values()];
  } catch (e) {
    console.error(`[books] 读取索引失败：${(e && e.message) || e}`);
    cards = [];
  }
  return cards;
}

function bookDir(id) {
  const key = String(id);
  const userMeta = path.join(userDir, key, 'meta.json');
  if (fs.existsSync(userMeta)) return path.join(userDir, key);
  return path.join(bundledDir, key);
}

function meta(id) {
  const key = String(id);
  if (metaCache.has(key)) return metaCache.get(key);
  const m = readJson(path.join(bookDir(key), 'meta.json'), null);
  if (!m) return null;
  const card = cards.find((c) => c.id === key);
  const out = {
    ...m,
    id: key,
    origin: card ? card.origin : 'user',
    intro: String(m.intro || '').replace(/\r\n/g, '\n').trim(),
    tags: Array.isArray(m.tags) ? m.tags : [],
    chapters: Array.isArray(m.chapters) ? m.chapters : [],
  };
  metaCache.set(key, out);
  return out;
}

function cover(id) {
  const key = String(id);
  if (coverCache.has(key)) return coverCache.get(key);
  const file = path.join(bookDir(key), 'cover.jpg');
  let url = '';
  try {
    url = `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    url = '';
  }
  coverCache.set(key, url);
  return url;
}

function chapter(id, index) {
  const m = meta(id);
  if (!m) throw new Error('这本书不在书架上');
  const i = Math.max(0, Math.min(m.chapters.length - 1, Math.round(Number(index) || 0)));
  const entry = m.chapters[i];
  if (!entry) throw new Error('章节不存在');
  let text = '';
  try {
    text = fs.readFileSync(path.join(bookDir(id), entry.file), 'utf8');
  } catch {
    text = '';
  }
  return { index: i, total: m.chapters.length, title: entry.title, text, chars: entry.chars || text.length };
}

// —— 书架 / 进度 ——
function loadShelf() {
  shelf = readJson(shelfFile, { ids: [], progress: {} });
  if (!Array.isArray(shelf.ids)) shelf.ids = [];
  if (!shelf.progress || typeof shelf.progress !== 'object') shelf.progress = {};
  return shelf;
}

const api = {
  init(userData, bundled) {
    try {
      userDir = path.join(userData, 'books');
      bundledDir = bundled;
      shelfFile = path.join(userDir, 'shelf.json');
      fs.mkdirSync(userDir, { recursive: true });
      loadShelf();
    } catch (e) {
      console.error(`[books] 初始化失败：${(e && e.message) || e}`);
      shelf = { ids: [], progress: {} };
    }
    loadIndexes();
  },

  list() {
    return { books: cards, shelf: shelf.ids, progress: shelf.progress };
  },

  meta(id) {
    const m = meta(id);
    if (!m) throw new Error('这本书不在书架上');
    return {
      id: m.id,
      title: m.title,
      author: m.author,
      tags: m.tags,
      intro: m.intro,
      category: m.category || '',
      status: m.status || '',
      updated: m.updated || '',
      origin: m.origin,
      chapters: m.chapters.map((c, i) => ({ index: i, title: c.title, chars: c.chars || 0 })),
    };
  },

  chapter(id, index) {
    return chapter(id, index);
  },

  cover(id) {
    return cover(id);
  },

  toggleShelf(id) {
    const key = String(id);
    const at = shelf.ids.indexOf(key);
    if (at >= 0) shelf.ids.splice(at, 1);
    else shelf.ids.unshift(key);
    writeJson(shelfFile, shelf);
    return { ids: shelf.ids, added: at < 0 };
  },

  progress(id) {
    return shelf.progress[String(id)] || null;
  },

  setProgress(id, index, ratio) {
    const key = String(id);
    shelf.progress[key] = {
      chapter: Math.max(0, Math.round(Number(index) || 0)),
      ratio: Math.min(1, Math.max(0, Number(ratio) || 0)),
      at: Date.now(),
    };
    writeJson(shelfFile, shelf);
    return shelf.progress[key];
  },

  /** 从 wenku8 中继导入一本（作品号 → 整本 TXT → 自动分章 → 落到用户书库） */
  async importBook(payload) {
    const aid = String((payload && payload.aid) || '').trim();
    if (!/^\d{1,8}$/.test(aid)) throw new Error('作品号应为 1–8 位数字');
    const id = `w${aid}`;
    if (cards.some((c) => c.id === id)) throw new Error(`作品号 ${aid} 已经导入过了`);

    const url = `${RELAY}/txt/${aid}?vid=all`;
    const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(`中继返回 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('中继返回空内容');
    const raw = /^[\x00-\x7f]*$/.test(buf.subarray(0, 64).toString('latin1'))
      ? new TextDecoder('gbk').decode(buf)
      : buf.toString('utf8');

    const title = String((payload && payload.title) || '').trim() || `wenku8 作品 ${aid}`;
    const tags = String((payload && payload.tags) || '')
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);

    const chapters = splitChapters(raw);
    if (!chapters.length) throw new Error('这条 TXT 没切出任何章节');

    const dir = path.join(userDir, id);
    fs.mkdirSync(dir, { recursive: true });
    const entries = [];
    let chars = 0;
    chapters.forEach((c, i) => {
      const file = `c${i}.txt`;
      fs.writeFileSync(path.join(dir, file), c.text, 'utf8');
      entries.push({ title: c.title, file, chars: c.text.length });
      chars += c.text.length;
    });

    const metaObj = {
      id,
      source: 'wenku8',
      url: `https://www.wenku8.net/book/${aid}.htm`,
      title,
      author: String((payload && payload.author) || '').trim(),
      tags,
      category: '轻小说',
      status: '',
      updated: new Date().toISOString().slice(0, 10),
      intro: '',
      cover: '',
      chapters: entries,
      chars,
    };
    writeJson(path.join(dir, 'meta.json'), metaObj);

    const userIndex = readJson(path.join(userDir, 'index.json'), { version: 1, books: [] });
    userIndex.books = Array.isArray(userIndex.books) ? userIndex.books : [];
    userIndex.books.push({
      id,
      source: 'wenku8',
      title,
      author: metaObj.author,
      tags,
      category: '轻小说',
      status: '',
      updated: metaObj.updated,
      cover: '',
      chapters: entries.length,
      chars,
    });
    writeJson(path.join(userDir, 'index.json'), userIndex);
    loadIndexes();
    metaCache.delete(id);
    return cards.find((c) => c.id === id) || null;
  },
};

/** 把整本 TXT 切成章节：优先按「第X章 / 卷 / 话」，否则按长度硬切 */
function splitChapters(raw) {
  const text = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u3000/g, ' ')
    .trim();
  if (!text) return [];

  const junk =
    /wenku8|轻小说文库|www\.|https?:\/\/|录入|扫图|图源|校对|仅供|转载请|下载后|本电子书|版权归|转载请保留|手机版|最新网址/i;
  const head = /^(?:第[0-9零一二三四五六七八九十百千万两]+[章卷回话节部篇集]|序章|序幕|楔子|终章|尾声|后记|番外|外传|特典|插图|间章)/;

  const lines = text.split('\n');
  const chapters = [];
  let current = { title: '', lines: [] };

  const push = () => {
    const body = current.lines.join('\n').trim();
    if (body.length >= 30) chapters.push({ title: current.title || `第 ${chapters.length + 1} 节`, text: body });
    current = { title: '', lines: [] };
  };

  for (const line of lines) {
    const t = line.trim();
    if (t && t.length <= 40 && head.test(t)) {
      push();
      current.title = t;
      continue;
    }
    current.lines.push(line);
  }
  push();

  // 去掉开头的站点声明块（只清掉前 6 行内的垃圾行）
  if (chapters.length) {
    const first = chapters[0];
    const body = first.text
      .split('\n')
      .filter((l, i) => !(i < 6 && junk.test(l)))
      .join('\n')
      .trim();
    chapters[0] = { ...first, text: body };
  }

  if (chapters.length < 3) {
    // 没有章节标记：按 5000 字左右在段落边界硬切
    const out = [];
    let buf = '';
    let n = 1;
    for (const para of text.split('\n')) {
      buf += (buf ? '\n' : '') + para;
      if (buf.length >= 5000) {
        out.push({ title: `第 ${n} 节`, text: buf.trim() });
        n += 1;
        buf = '';
      }
    }
    if (buf.trim().length > 30) out.push({ title: `第 ${n} 节`, text: buf.trim() });
    return out.filter((c) => c.text.length > 30);
  }
  return chapters;
}

module.exports = { books: api, splitChapters, RELAY };
