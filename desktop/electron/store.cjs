// 本地持久化：会话（站点 token）、设置、网盘登录态、下载任务。
// 账号本身在网站上，这里只缓存 token 和用户信息。
const fs = require('node:fs');
const path = require('node:path');

let file = '';

const DEFAULT_SETTINGS = {
  threads: 512,
  saveDir: '',
  maxTasks: 3,
  speedLimitKBps: 0,
  retry: 3,
  skipTransfer: true,
  preventSleep: true,
  notify: true,
  theme: 'dark',
  autoUpdate: true,
  siteBase: 'https://ttals.com',
};

function defaults() {
  const home = process.env.USERPROFILE || process.env.HOME || '.';
  return {
    version: 2,
    session: null, // { token, user }
    settings: { ...DEFAULT_SETTINGS, saveDir: path.join(home, 'Downloads', '碧翠丝资源') },
    accounts: {},
    tasks: [],
    /** 已读公告 id（桌面端弹窗不再重复打扰） */
    annSeen: [],
    /** 阅读器窗口尺寸记忆 */
    readerSize: { w: 1080, h: 760 },
    /** 书库收藏：key -> { key, source, id, title, author, cover, cat, at } */
    favs: {},
    mangaFavs: {},
    /** 拷贝漫画账号 Token（可选；游客态只能拿列表） */
    copyToken: '',
    /** 拷贝漫画：没有本地代理时走本站服务器中转 */
    comicRelay: true,
  };
}

let data = defaults();

function init(dir) {
  file = path.join(dir, 'store.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = {
      ...defaults(),
      ...parsed,
      settings: { ...defaults().settings, ...(parsed.settings || {}) },
      session: parsed.session && parsed.session.token ? parsed.session : null,
    };
  } catch {
    data = defaults();
    save();
  }
  // 迁移：内置代理已移除，清掉历史遗留的节点链接（含密码），别留在磁盘上
  const s = data.settings || {};
  let dirty = false;
  for (const k of ['ssUrl', 'tunnelOn', 'proxyOn']) {
    if (Object.prototype.hasOwnProperty.call(s, k)) {
      delete s[k];
      dirty = true;
    }
  }
  if (dirty) save();
  return data;
}

function save() {
  if (!file) return;
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  } catch {
    /* 目录已存在 */
  }
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

const store = {
  init,
  save,
  get: () => data,
  settings: () => data.settings,
  setSettings(patch) {
    data.settings = { ...data.settings, ...patch };
    if (typeof data.settings.threads !== 'number') data.settings.threads = 32;
    data.settings.threads = Math.min(1024, Math.max(1, Math.round(data.settings.threads)));
    data.settings.maxTasks = Math.min(10, Math.max(1, Math.round(data.settings.maxTasks || 3)));
    if (typeof data.settings.siteBase !== 'string' || !data.settings.siteBase.trim()) {
      data.settings.siteBase = DEFAULT_SETTINGS.siteBase;
    }
    data.settings.siteBase = data.settings.siteBase.replace(/\/+$/, '');
    save();
    return data.settings;
  },
  session: () => data.session || null,
  token: () => (data.session && data.session.token) || '',
  currentUser: () => (data.session && data.session.user) || null,
  setSession(session) {
    data.session = session && session.token ? session : null;
    save();
    return data.session;
  },
  patchUser(user) {
    if (!data.session || !user) return;
    data.session.user = user;
    save();
  },
  clearSession() {
    data.session = null;
    save();
  },
  /** 公告已读：合并 id，最多留 200 个，避免无限增长 */
  markAnnSeen(ids) {
    const list = Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isFinite(n)) : [];
    data.annSeen = Array.from(new Set([...(data.annSeen || []), ...list])).slice(-200);
    save();
    return data.annSeen;
  },
  annSeen: () => data.annSeen || [],
  readerSize: () => data.readerSize || { w: 1080, h: 760 },
  setReaderSize(w, h) {
    const width = Math.max(640, Math.min(3840, Math.round(Number(w) || 1080)));
    const height = Math.max(420, Math.min(2160, Math.round(Number(h) || 760)));
    data.readerSize = { w: width, h: height };
    save();
    return data.readerSize;
  },
  /** 书库收藏：key = `ln:<id>` 或 `cn:<id>` */
  favs() {
    const map = data.favs || {};
    return Object.values(map).sort((a, b) => (b.at || 0) - (a.at || 0));
  },
  toggleFav(key, book) {
    if (!data.favs) data.favs = {};
    if (data.favs[key]) {
      delete data.favs[key];
    } else if (book && typeof book === 'object') {
      data.favs[key] = {
        key,
        source: book.source === 'wodushu' ? 'wodushu' : 'linovelib',
        id: String(book.id || ''),
        title: String(book.title || '').slice(0, 120),
        author: String(book.author || '').slice(0, 60),
        cover: String(book.cover || '').slice(0, 500),
        cat: String(book.cat || book.category || '').slice(0, 40),
        at: Date.now(),
      };
    }
    save();
    return { fav: Boolean(data.favs[key]), list: this.favs() };
  },
  /** 漫画收藏：key = `mdx:<id>` 或 `pill:<path>` */
  mangaFavs() {
    const map = data.mangaFavs || {};
    return Object.values(map).sort((a, b) => (b.at || 0) - (a.at || 0));
  },
  toggleMangaFav(key, m) {
    if (!data.mangaFavs) data.mangaFavs = {};
    if (data.mangaFavs[key]) {
      delete data.mangaFavs[key];
    } else if (m && typeof m === 'object') {
      data.mangaFavs[key] = {
        key,
        source: m.source === 'pill' ? 'pill' : 'mdx',
        id: String(m.id || ''),
        title: String(m.title || '').slice(0, 160),
        cover: String(m.cover || '').slice(0, 600),
        at: Date.now(),
      };
    }
    save();
    return { fav: Boolean(data.mangaFavs[key]), list: this.mangaFavs() };
  },
  copyToken: () => data.copyToken || '',  setCopyToken(t) {
    data.copyToken = String(t || '').trim();
    save();
    return data.copyToken.length > 0;
  },
  comicProxy: () => data.comicProxy || '',
  setComicProxy(p) {
    data.comicProxy = String(p || '').trim();
    save();
    return data.comicProxy;
  },
  /** 没有本地代理时，走本站服务器中转（香港节点） */
  comicRelay: () => data.comicRelay !== false,
  setComicRelay(on) {
    data.comicRelay = Boolean(on);
    save();
    return data.comicRelay;
  },
  account(provider) {    return data.accounts[provider] || null;
  },
  setAccount(provider, account) {
    if (account) data.accounts[provider] = account;
    else delete data.accounts[provider];
    save();
  },
  tasks: () => data.tasks,
  setTasks(list) {
    data.tasks = list;
    save();
  },
};

module.exports = { store, DEFAULT_SETTINGS };
