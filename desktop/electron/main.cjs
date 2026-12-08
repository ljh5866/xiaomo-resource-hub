// 碧翠丝资源 · 主进程
const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  nativeImage,
  net,
  protocol,
  screen,
  shell,
  session,
  powerSaveBlocker,
  Tray,
} = require('electron');

const { store } = require('./store.cjs');
const site = require('./site.cjs').site;
const { channel, startStream: channelStart, stopStream: channelStop, resetCursor: channelReset } = require('./channel.cjs');
const channelStream = { startStream: channelStart, stopStream: channelStop, resetCursor: channelReset };
const quark = require('./quark.cjs');
const { Downloader } = require('./dl.cjs');
const { update } = require('./update.cjs');
const { books } = require('./books.cjs');
const { source } = require('./booksource.cjs');
const { source: cnSource } = require('./wodushu.cjs');
const { source: mangaSource } = require('./mangadex.cjs');
const { source: comicSource } = require('./copy4000.cjs');
const { source: pillSource } = require('./mangapill.cjs');

// 拷贝漫画只对香港/外网开放：单独一个会话，可挂用户自己的本地代理（Clash 之类）
const COMIC_PARTITION = 'persist:comic';
let comicSession = null;

function applyComicProxy(rule) {
  if (!comicSession) return '';
  const r = String(rule || '').trim();
  try {
    if (!r) {
      comicSession.setProxy({ mode: 'direct' });
    } else {
      comicSession.setProxy({ proxyRules: r });
    }
  } catch {
    /* ignore */
  }
  return r;
}

const COMIC_HOSTS = /(^|\.)(copy4000\.com|mangafunb\.fun|acimg\.cn)$/i;

/** 窗口图标：打包后从 resources/icon.png 读（extraResources），开发时读 build/icon.png */
function appIcon() {
  const packed = path.join(process.resourcesPath || '', 'icon.png');
  if (process.resourcesPath && require('node:fs').existsSync(packed)) return packed;
  return path.join(__dirname, '..', 'build', 'icon.png');
}
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * 用隐藏窗口打开拷贝漫画页面，跑完 JS + 滚到底再取 DOM。
 * 站点对机房 IP 会显示「服務器升級中」，只有用户本机 IP 才能拿到真实页面。
 */
/** 章节 JSON：详情页的 XHR 是 /comicdetail/{path}/chapters（DRF，同源带 cookie 才给数据） */
async function fetchInPage(key, apiPath) {
  const w = new BrowserWindow({
    show: false,
    width: 1180,
    height: 900,
    webPreferences: {
      offscreen: true,
      partition: COMIC_PARTITION,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const want = /chapters/i.test(apiPath) ? /comicdetail\/[^/]+\/chapters/i : /comicdetail\/[^/]+\/chapter\//i;
  const ids = new Map();
  let captured = null;
  try {
    // 抓「站点自己」的响应：请求参数/头都由它决定，我们只解密
    try {
      w.webContents.debugger.attach('1.3');
      await w.webContents.debugger.sendCommand('Network.enable');
      w.webContents.debugger.on('message', async (_e, method, params) => {
        try {
          if (method === 'Network.requestWillBeSent' && want.test(params.request.url)) {
            ids.set(params.requestId, params.request.url);
          } else if (method === 'Network.loadingFinished' && ids.has(params.requestId) && !captured) {
            const r = await w.webContents.debugger.sendCommand('Network.getResponseBody', { requestId: params.requestId });
            if (r && r.body) captured = r.body;
          }
        } catch {
          /* ignore */
        }
      });
    } catch {
      /* debugger unavailable */
    }

    await Promise.race([
      w.loadURL(`https://www.copy4000.com/comic/${key}`, { userAgent: CHROME_UA }),
      new Promise((r) => setTimeout(r, 9000)),
    ]);

    for (let i = 0; i < 15 && !captured; i += 1) await new Promise((r) => setTimeout(r, 200));
    if (captured) return String(captured);

    // 兜底：自己发一次（带 dnts）
    const txt = await w.webContents.executeJavaScript(
      `(()=>{const d=document.querySelector('#dnt');const t=d?(d.getAttribute('value')||d.textContent||''):'';
        return fetch(${JSON.stringify(apiPath)},{headers:{accept:'application/json',...(t?{dnts:t}:{})}})
          .then(r=>r.text()).catch(e=>'ERR:'+String(e));})()`,
      true,
    );
    return String(txt || '');
  } catch (e) {
    return `ERR:${(e && e.message) || e}`;
  } finally {
    try {
      w.webContents.debugger.detach();
    } catch {
      /* ignore */
    }
    try {
      w.destroy();
    } catch {
      /* ignore */
    }
  }
}
async function diagnoseComic(key) {
  const w = new BrowserWindow({
    show: false,
    width: 1180,
    height: 900,
    webPreferences: {
      offscreen: true,
      partition: COMIC_PARTITION,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const rep = {};
  const work = (async () => {
    const nav = await Promise.race([
      w.loadURL(`https://www.copy4000.com/comic/${key}`, { userAgent: CHROME_UA }).then(() => "ok"),
      new Promise((r) => setTimeout(() => r("timeout"), 8000)),
    ]);
    rep.nav = nav;
    rep.url = w.webContents.getURL();
    rep.info = await w.webContents.executeJavaScript(
      `(()=>{const d=document.querySelector('#dnt');
        return {title:document.title.slice(0,60),blocked:/服務器升級中|服务器升级中/.test(document.body.innerText||''),
        dnt:d?(d.getAttribute('value')||''):'',links:document.querySelectorAll('a[href*="/chapter/"]').length};})()`,
      true,
    );
    rep.fetch = await w.webContents.executeJavaScript(
      `(async()=>{try{const r=await fetch('/comicdetail/${key}/chapters',{headers:{accept:'application/json'}});
        const t=await r.text();return {status:r.status,len:t.length,head:t.slice(0,50),body:t};}
        catch(e){return {err:String(e)}}})()`,
      true,
    );
    if (rep.fetch && rep.fetch.body) {
      try {
        const d = require('./c4crypto.cjs').decryptResponse(JSON.parse(rep.fetch.body));
        const g = (d && d.groups && d.groups.default) || {};
        rep.decrypted = { count: g.count || 0, chapters: (g.chapters || []).length };
      } catch (e) {
        rep.decrypted = { err: String((e && e.message) || e).slice(0, 80) };
      }
      delete rep.fetch.body;
    }
    return rep;
  })();
  const out = await Promise.race([
    work.catch((e) => Object.assign(rep, { err: String((e && e.message) || e).slice(0, 120) })),
    new Promise((r) => setTimeout(() => r(Object.assign({}, rep, { timeout: true })), 13000)),
  ]);
  try {
    w.destroy();
  } catch {
    /* ignore */
  }
  return out;
}

async function fetchComicChapters(key) {
  return fetchInPage(key, `/comicdetail/${key}/chapters`);
}

async function scrapeComicPage(url) {
  const w = new BrowserWindow({
    show: false,
    width: 1180,
    height: 900,
    webPreferences: {
      offscreen: true,
      partition: COMIC_PARTITION,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const withTimeout = (p, ms) =>
    Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
  try {
    await withTimeout(
      w.loadURL(url, { userAgent: CHROME_UA, extraHeaders: 'referer: https://www.copy4000.com/\n' }),
      15000,
    );
    // 有些页面章节列表默认折叠，先点「全部章節 / 展開」
    await w.webContents
      .executeJavaScript(
        `(()=>{const want=['全部章節','全部章节','展開全部','展开全部','查看全部','目錄','目录','全部話','全部话','章節','章节'];
          let n=0;
          document.querySelectorAll('button,a,span,div,li').forEach((e)=>{
            const s=(e.textContent||'').trim();
            if(s && s.length<=6 && want.includes(s)){ try{ e.click(); n++; }catch{} }
          });
          // tab 切換（Bootstrap）
          document.querySelectorAll('[data-toggle="tab"],a.nav-link').forEach((e)=>{ try{ e.click(); n++; }catch{} });
          return n;})()`,
        true,
      )
      .catch(() => {});
    // 等章节链接出现（最多 8s）
    await w.webContents
      .executeJavaScript(
        `new Promise((r)=>{let n=0;const t=setInterval(()=>{n++;
          if(document.querySelectorAll('a[href*="/chapter/"]').length>3||n>26){clearInterval(t);r(document.querySelectorAll('a[href*="/chapter/"]').length)}},300)})`,
        true,
      )
      .catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    await w.webContents
      .executeJavaScript(
        `new Promise((r)=>{let y=0;const t=setInterval(()=>{window.scrollBy(0,700);y+=700;
          if(y>document.body.scrollHeight+1400){clearInterval(t);r(1)}},120)})`,
        true,
      )
      .catch(() => {});
    const data = await w.webContents.executeJavaScript(
      `(()=>{
        const h=document.querySelector('h1,.comic-title,.detail-title');
        const title=(h&&h.textContent||document.title||'').trim();
        const links=[...document.querySelectorAll('a[href*="/chapter/"]')].map(a=>({h:a.getAttribute('href')||'',t:(a.textContent||'').trim().slice(0,60)}));
        const imgs=[...document.images].map(i=>i.currentSrc||i.src||'').filter(u=>/^https?:/.test(u));
        const hrefs=[...new Set([...document.querySelectorAll('[href]')].map(a=>a.getAttribute('href')||''))].filter(h=>h.includes('/chapter/')).slice(0,6);
        const res=performance.getEntriesByType('resource').map(e=>e.name).filter(u=>/chapter|comic/i.test(u)).slice(-8);
        const classes=[...new Set([...document.querySelectorAll('[class]')].map(e=>e.className).filter(x=>typeof x==='string'&&/chapter|list|comic|img/i.test(x)))].slice(0,12);
        let keys={};
        try {
          keys = {
            ccz: (typeof ccz!=='undefined' ? String(ccz).slice(0,80) : null),
            k1: (typeof _0x44b7f1!=='undefined' ? String(_0x44b7f1).slice(0,80) : null),
            inline:[...document.scripts].filter(s=>!s.src).map(s=>s.textContent.replace(/\\s+/g,' ').slice(0,140)).slice(0,8),
            cjs: (typeof CryptoJS!=='undefined' ? 'yes' : 'no'),
            dnt: (document.querySelector('#dnt') ? document.querySelector('#dnt').outerHTML.slice(0,240) : null),
          };
        } catch(e) { keys={err:String(e)} }
        return {title,links,imgs,href:location.href,text:(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,400),classes,keys,dbg:{n:links.length,hrefs,res}};
      })()`,
      true,
    );
    return data && typeof data === 'object' ? data : { title: '', links: [], imgs: [] };
  } catch {
    return { title: '', links: [], imgs: [] };
  } finally {
    try {
      w.destroy();
    } catch {
      /* ignore */
    }
  }
}

function relayUrl(target) {
  const base = String(store.settings().siteBase || 'https://ttals.com').replace(/\/+$/, '');
  return `${base}/api/comic/proxy?u=${encodeURIComponent(target)}`;
}

/** 拷贝漫画的所有请求出口：本地代理 > 本站服务器中转（失败自动直连）> 直连 */
async function comicFetch(url, init = {}) {
  if (!comicSession) return fetch(url, init);
  if (store.comicProxy()) return comicSession.fetch(url, init);
  if (store.comicRelay()) {
    try {
      const r = await comicSession.fetch(relayUrl(url), {
        ...(init && init.signal ? { signal: init.signal } : {}),
        ...(store.token() ? { headers: { authorization: `Bearer ${store.token()}` } } : {}),
      });
      if (r && r.ok && r.headers.get('x-relay-from')) return r;
    } catch {
      /* 中转不可用就直连 */
    }
  }
  return comicSession.fetch(url, init);
}

const PARTITION = 'persist:quark';

// 漫画图片走自定义协议：主进程带 UA/Referer 取流，绕开渲染层的防盗链与 CORS
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'bimg',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
  },
]);
const PROVIDERS = [
  { key: 'quark', name: '夸克网盘', short: '夸', ready: true, host: 'https://pan.quark.cn/' },
  { key: 'uc', name: 'UC网盘', short: 'UC', ready: false },
  { key: 'xunlei', name: '迅雷网盘', short: '迅', ready: false },
  { key: 'baidu', name: '百度网盘', short: '度', ready: false },
  { key: 'c139', name: '139网盘', short: '139', ready: false },
  { key: 'pan123', name: '123云盘', short: '123', ready: false },
  { key: 'pan115', name: '115网盘', short: '115', ready: false },
];

let mainWindow = null;
let tray = null;
let isQuitting = false;
let trayHinted = false;
let mangaWin = null;
let readerWindow = null;
let readerPayload = null;
let loginWindow = null;
let loginProvider = 'quark';
let downloader = null;
let sleepBlocker = 0;

async function clearQuarkCookies() {
  const ses = quarkSession();
  const cookies = await ses.cookies.get({});
  for (const c of cookies) {
    if (String(c.domain || '').includes('quark')) {
      const url = `https://${String(c.domain).replace(/^\./, '')}${c.path || '/'}`;
      await ses.cookies.remove(url, c.name).catch(() => {});
    }
  }
}

function quarkSession() {
  return session.fromPartition(PARTITION);
}

/** 主题落到系统层：所有窗口的 prefers-color-scheme 跟着变（登录窗也受益） */
function applyTheme(settings) {
  const pref = (settings && settings.theme) || 'dark';
  try {
    nativeTheme.themeSource = pref === 'light' ? 'light' : pref === 'system' ? 'system' : 'dark';
  } catch {
    /* 忽略：nativeTheme 不可用时只影响原生控件 */
  }
  if (process.env.BEATRICE_SHOT) {
    console.log('[theme] pref=', pref, 'themeSource=', nativeTheme.themeSource, 'dark=', nativeTheme.shouldUseDarkColors);
  }
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// site.cjs 里任何一次 401 都会走这里：清会话 + 通知界面弹回登录
global.__beatriceAuthExpired = (msg) => {
  send('auth:expired', { message: msg || '登录已失效，请重新登录' });
};

function createReaderWindow(src, mid, ci) {
  const win = new BrowserWindow({
    width: 1180,
    height: 900,
    minWidth: 640,
    minHeight: 480,
    center: true,
    title: '碧翠丝 · 阅读',
    backgroundColor: '#0d0f13',
    autoHideMenuBar: true,
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });
  const q = `reader?src=${encodeURIComponent(src)}&mid=${encodeURIComponent(mid)}&ci=${Number(ci) || 0}`;
  const devUrl = process.env.BEATRICE_DEV;
  if (devUrl) win.loadURL(`${devUrl}#${q}`);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: q });
  return win;
}

/** 显示主窗口（从托盘恢复） */
function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** 收进托盘（Windows 右下角通知区） */
function hideToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
  if (mainWindow.setSkipTaskbar) mainWindow.setSkipTaskbar(true);
  if (!trayHinted && tray) {
    trayHinted = true;
    try {
      tray.displayBalloon?.({
        title: '碧翠丝资源',
        content: '已最小化到托盘，点右下角图标可以再打开',
      });
    } catch {
      /* 部分系统不支持气泡提示 */
    }
  }
}

/** 托盘图标 + 右键菜单 */
function setupTray() {
  if (tray) return;
  try {
    const img = nativeImage.createFromPath(appIcon());
    tray = new Tray(img.isEmpty() ? appIcon() : img.resize({ width: 16, height: 16 }));
  } catch {
    return;
  }
  tray.setToolTip('碧翠丝资源');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主窗口', click: () => showMain() },
      { label: '最小化到托盘', click: () => hideToTray() },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) hideToTray();
    else showMain();
  });
  tray.on('double-click', () => showMain());
}

function createMainWindow() {  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    center: true,
    title: '碧翠丝资源',
    backgroundColor: '#0e1116',
    autoHideMenuBar: true,
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // 漫画「腾讯动漫」用 <webview> 内嵌，必须开这个
      webviewTag: true,
    },
  });

  const devUrl = process.env.BEATRICE_DEV;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // ── 最小化 / 关闭 → 收进托盘（右下角隐藏栏）──
  mainWindow.on('minimize', (e) => {
    e.preventDefault();
    hideToTray();
  });
  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    hideToTray();
  });

  if (process.env.BEATRICE_SHOT) {
    const dir = process.env.BEATRICE_SHOT;
    let started = false;
    mainWindow.webContents.on('did-finish-load', () => {
      if (started) return;
      started = true;
      require('./selftest.cjs')
        .run(mainWindow, dir)
        .then(() => {
          console.log('[selftest] done');
          app.quit();
        })
        .catch((e) => {
          console.log('[selftest-err]', String(e));
          app.quit();
        });
    });
  }

  if (process.env.BEATRICE_SHOT_BOOKS) {
    const dir = process.env.BEATRICE_SHOT_BOOKS;
    let shotDone = false;
    mainWindow.webContents.on('did-finish-load', () => {
      if (shotDone) return;
      shotDone = true;
      require('./shot-books.cjs')
        .run(mainWindow, dir)
        .then(() => {
          console.log('[shot-books] done');
          app.quit();
        })
        .catch((e) => {
          console.log('[shot-books-err]', String(e));
          app.quit();
        });
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function openLoginWindow(provider = 'quark') {
  const meta = PROVIDERS.find((p) => p.key === provider) || PROVIDERS[0];
  if (!meta.host) throw new Error('该网盘暂未支持登录');
  loginProvider = meta.key;

  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.show();
    loginWindow.focus();
    return { ok: true, reused: true };
  }

  loginWindow = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    center: true,
    title: `${meta.name} · 登录`,
    backgroundColor: '#0d1116',
    autoHideMenuBar: true,
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'login-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });

  const devUrl = process.env.BEATRICE_DEV;
  if (devUrl) loginWindow.loadURL(`${devUrl}/login.html?provider=${meta.key}`);
  else loginWindow.loadFile(path.join(__dirname, '..', 'dist', 'login.html'), { query: { provider: meta.key } });

  loginWindow.on('closed', () => {
    loginWindow = null;
  });
  return { ok: true, reused: false };
}

function registerIpc() {
  const safe = (fn) => async (event, ...args) => {
    try {
      const data = await fn(...args);
      return { ok: true, data };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  };

  // —— 阅读器：独立窗口 ——
  ipcMain.handle(
    'reader:open',
    safe(async (book) => {
      readerPayload = book || null;
      if (readerWindow && !readerWindow.isDestroyed()) {
        readerWindow.focus();
        readerWindow.webContents.send('reader:reload');
        return true;
      }
      const size = store.readerSize();
      const win = new BrowserWindow({
        width: size.w,
        height: size.h,
        minWidth: 520,
        minHeight: 380,
        title: (book && book.title) || '阅读器',
        // 透明窗口 + 无边框：透明主题下只留文字，其余区域真的透出桌面
        transparent: true,
        backgroundColor: '#00000000',
        frame: false,
        hasShadow: false,
        resizable: true,
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
        },
      });
      const devUrl = process.env.BEATRICE_DEV;
      if (devUrl) win.loadURL(`${devUrl}/reader.html`);
      else win.loadFile(path.join(__dirname, '..', 'dist', 'reader.html'));

      // 窗口别开到屏幕外：按工作区收一下尺寸并居中，否则顶栏拖不到、按钮点不着
      try {
        const wa = screen.getPrimaryDisplay().workArea;
        const [w0, h0] = win.getSize();
        const w1 = Math.min(w0, Math.round(wa.width * 0.94));
        const h1 = Math.min(h0, Math.round(wa.height * 0.94));
        if (w1 !== w0 || h1 !== h0) win.setSize(w1, h1);
        win.center();
      } catch {
        /* 忽略 */
      }

      // 记住用户拖出来的尺寸
      const remember = () => {
        if (win.isDestroyed() || win.isMaximized() || win.isMinimized()) return;
        const [w, h] = win.getSize();
        store.setReaderSize(w, h);
      };
      win.on('resize', () => {
        clearTimeout(win.__sizeTimer);
        win.__sizeTimer = setTimeout(remember, 400);
      });
      win.on('closed', () => {
        readerWindow = null;
      });
      readerWindow = win;
      return true;
    }),
  );
  ipcMain.handle('reader:get', safe(async () => readerPayload));

  // 关闭要"必达"：先 close，再兜底 destroy（透明 + 无边框窗口偶发 close 不生效）
  const killReader = () => {
    const w = readerWindow;
    if (!w || w.isDestroyed()) return true;
    try {
      w.close();
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      if (w && !w.isDestroyed()) {
        try {
          w.destroy();
        } catch {
          /* ignore */
        }
      }
    }, 250);
    return true;
  };

  ipcMain.handle(
    'reader:win',
    safe(async (action) => {
      const w = readerWindow;
      if (!w || w.isDestroyed()) return false;
      if (action === 'minimize') w.minimize();
      else if (action === 'maximize') (w.isMaximized() ? w.unmaximize() : w.maximize());
      else if (action === 'close') return killReader();
      return true;
    }),
  );
  ipcMain.handle('reader:close', safe(async () => killReader()));
  // 无边框透明窗口自己实现拖动：用系统光标坐标算增量，不依赖渲染层的 screenX
  let readerDrag = null;
  ipcMain.handle(
    'reader:dragStart',
    safe(async () => {
      const w = readerWindow;
      if (!w || w.isDestroyed()) return false;
      // 最大化/全屏状态下拖窗口：Windows 会顺手把它还原并改尺寸，
      // 看起来就是「越拖越长」。先还原，再锁定尺寸拖动。
      const wasMax = w.isMaximized() || w.getBounds().width >= screen.getPrimaryDisplay().workArea.width - 8;
      if (w.isFullScreen()) w.setFullScreen(false);
      if (wasMax) {
        if (w.isMaximized()) w.unmaximize();
        const saved = store.readerSize();
        const wa = screen.getPrimaryDisplay().workArea;
        const rawW = saved.w && saved.w < wa.width - 40 ? saved.w : 1180;
        const rawH = saved.h && saved.h < wa.height - 40 ? saved.h : 820;
        const width = Math.min(Math.max(520, rawW), Math.round(wa.width * 0.9));
        const height = Math.min(Math.max(380, rawH), Math.round(wa.height * 0.9));
        w.setSize(width, height);
        w.center();
        // 这一下只负责「还原」，不开始拖动：Windows 还原是异步的，
        // 立刻按旧 bounds 拖就会把它越拖越长。松手后再按一次即可拖。
        return false;
      }
      const b = w.getBounds();
      readerDrag = { mouse: screen.getCursorScreenPoint(), bounds: b, w: b.width, h: b.height };
      w.setResizable(false);
      return true;
    }),
  );
  ipcMain.handle(
    'reader:dragMove',
    safe(async () => {
      const w = readerWindow;
      if (!w || w.isDestroyed() || !readerDrag) return false;
      const p = screen.getCursorScreenPoint();
      const wa = screen.getPrimaryDisplay().workArea;
      let x = Math.round(readerDrag.bounds.x + p.x - readerDrag.mouse.x);
      let y = Math.round(readerDrag.bounds.y + p.y - readerDrag.mouse.y);
      const winW = readerDrag.w;
      const winH = readerDrag.h;
      x = Math.max(wa.x - winW + 120, Math.min(wa.x + wa.width - 120, x));
      y = Math.max(wa.y, Math.min(wa.y + wa.height - 60, y));
      // 用 setBounds 固定宽高：位置变、尺寸绝不变
      w.setBounds({ x, y, width: winW, height: winH });
      return true;
    }),
  );
  ipcMain.handle(
    'reader:dragEnd',
    safe(async () => {
      readerDrag = null;
      const w = readerWindow;
      if (w && !w.isDestroyed()) w.setResizable(true);
      return true;
    }),
  );
  ipcMain.handle(
    'reader:resize',
    safe(async (p) => {
      const w = readerWindow;
      if (!w || w.isDestroyed()) return false;
      // 只接受明确宽高或预设名，避免越界
      const presets = {
        s: [760, 560],
        m: [1080, 760],
        l: [1320, 900],
        xl: [1600, 1000],
      };
      let target = null;
      if (p && p.preset && presets[p.preset]) target = presets[p.preset];
      else if (p && p.w && p.h) target = [Number(p.w), Number(p.h)];
      if (!target) return false;
      const w2 = Math.max(520, Math.min(3840, Math.round(target[0])));
      const h2 = Math.max(380, Math.min(2160, Math.round(target[1])));
      if (w.isMaximized()) w.unmaximize();
      w.setSize(w2, h2);
      w.center();
      store.setReaderSize(w2, h2);
      return true;
    }),
  );

  // —— 阅读进度（本地书架已下线，只留进度存储；在线书用 ln:<id> 作键） ——
  ipcMain.handle('books:progress', safe(async (id) => books.progress(id)));
  ipcMain.handle(
    'books:setProgress',
    safe(async (p) => books.setProgress(p && p.id, p && p.index, p && p.ratio)),
  );

  // —— 在线书源：边看边取（书目索引 + 首页/目录/正文缓存 + 预取） ——
  ipcMain.handle('bs:catalog', safe(async () => source.catalog()));
  ipcMain.handle('bs:grow', safe(async (n) => source.grow(n)));
  ipcMain.handle('bs:home', safe(async (force) => source.home(Boolean(force))));
  ipcMain.handle('bs:meta', safe(async (id, force) => source.meta(id, Boolean(force))));
  ipcMain.handle('bs:chapter', safe(async (p) => source.chapter(p && p.id, p && p.cid)));
  ipcMain.handle('bs:prefetch', safe(async (p) => source.prefetch(p && p.id, (p && p.cids) || [])));
  ipcMain.handle('bs:search', safe(async (q) => source.search(q)));
  ipcMain.handle(
    'bs:searchCode',
    safe(async (p) => source.searchCode(p && p.q, p && p.challenge, p && p.code)),
  );
  ipcMain.handle('bs:captcha', safe(async (url) => source.captcha(url)));
  ipcMain.handle('bs:stats', safe(async () => source.stats()));

  // —— 国产小说（wodushu）：同一套「目录索引 + 按需取」 ——
  ipcMain.handle('cn:catalog', safe(async () => cnSource.catalog()));
  ipcMain.handle('cn:meta', safe(async (id) => cnSource.meta(id)));
  ipcMain.handle('cn:toc', safe(async (p) => cnSource.toc(p && p.id, p && p.page)));
  ipcMain.handle('cn:chapter', safe(async (p) => cnSource.chapter(p && p.id, p && p.cid)));
  ipcMain.handle('cn:prefetch', safe(async (p) => cnSource.prefetch(p && p.id, (p && p.cids) || [])));
  ipcMain.handle('cn:stats', safe(async () => cnSource.stats()));
  ipcMain.handle('cn:cover', safe(async (id) => cnSource.cover(id)));

  // —— 书库收藏（本地，跨轻小说/国产两个源；与站点资源收藏 fav:* 无关） ——
  ipcMain.handle('mangaFav:list', safe(async () => store.mangaFavs()));
  ipcMain.handle('mangaFav:toggle', safe(async (p) => store.toggleMangaFav(p && p.key, p && p.item)));
  ipcMain.handle('bookFav:list', safe(async () => store.favs()));
  ipcMain.handle('bookFav:toggle', safe(async (p) => store.toggleFav(p && p.key, p && p.book)));

  // —— 漫画（MangaDex）——
  ipcMain.handle('manga:list', safe(async (p) => mangaSource.list(p || {})));
  ipcMain.handle(
    'win:openReader',
    safe(async (p) => {
      createReaderWindow((p && p.src) || 'mdx', (p && p.mid) || '', (p && p.ci) || 0);
      return { ok: true };
    }),
  );
  ipcMain.handle('manga:search', safe(async (p) => mangaSource.search(p && p.q, (p && p.page) || 0)));

  // ── 频道（社区 + 单公共群聊）──
  ipcMain.handle('ch:posts', safe(async (p) => channel.posts((p && p.sort) || 'latest', (p && p.cursor) || 0)));
  ipcMain.handle('ch:create', safe(async (p) => channel.createPost({ title: p && p.title, content: p && p.content })));
  ipcMain.handle('ch:post', safe(async (p) => channel.post(p && p.id)));
  ipcMain.handle('ch:like', safe(async (p) => channel.like(p && p.id)));
  ipcMain.handle('ch:comment', safe(async (p) => channel.comment(p && p.id, p && p.content)));
  ipcMain.handle('ch:comments', safe(async (p) => channel.comments(p && p.id)));
  ipcMain.handle('ch:remove', safe(async (p) => channel.removePost(p && p.id)));
  ipcMain.handle('ch:group', safe(async () => channel.group()));
  ipcMain.handle('ch:messages', safe(async (p) => channel.messages((p && p.before) || 0, (p && p.limit) || 50)));
  ipcMain.handle('ch:send', safe(async (p) => channel.send(p && p.content)));

  // 选图 / 粘贴图 → 上传 → 发图片消息（一条龙，渲染层只管调用）
  const MIME_BY_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
  async function sendImageBuf(buf, mime) {
    if (buf.length > 2 * 1024 * 1024) throw new Error('图片最大 2 MB');
    const up = await channel.uploadImage(buf, mime);
    const r = await channel.sendImage({ url: up.url, w: 0, h: 0 });
    return r;
  }
  ipcMain.handle('ch:pickImage', safe(async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      title: '选择表情包 / 图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }],
    });
    if (res.canceled || !res.filePaths[0]) return { canceled: true };
    const file = res.filePaths[0];
    const ext = path.extname(file).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) throw new Error('只支持 PNG / JPG / GIF / WebP');
    const buf = fs.readFileSync(file);
    return sendImageBuf(buf, mime);
  }));
  ipcMain.handle('ch:sendImageData', safe(async (p) => {
    const mime = String((p && p.mime) || 'image/png');
    const b64 = String((p && p.base64) || '');
    if (!b64) throw new Error('没有图片数据');
    return sendImageBuf(Buffer.from(b64, 'base64'), mime);
  }));
  ipcMain.handle('ch:stream:start', safe(async () => {
    channelStream.resetCursor();
    channelStream.startStream((evt) => {
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send('ch:event', evt);
      }
    });
    return { started: true };
  }));
  ipcMain.handle('ch:stream:stop', safe(async () => {
    channelStream.stopStream();
    return { stopped: true };
  }));
  ipcMain.handle('manga:detail', safe(async (id) => mangaSource.detail(id)));
  ipcMain.handle('manga:chapters', safe(async (id) => mangaSource.chapters(id)));
  ipcMain.handle('manga:pages', safe(async (id) => mangaSource.pages(id)));
  ipcMain.handle(
    'manga:resolve',
    safe(async (q) => {
      const raw = String(q || '').trim();
      if (!raw) return { en: '', ro: '', zh: '' };
      // 异体字归一（用户常把「轍」打成「澈/彻」）
      const norm = raw.replace(/澈|彻/g, '轍');
      let r = await mangaSource.resolve(norm);
      if (r.ro || r.en) return r;
      if (norm !== raw) {
        r = await mangaSource.resolve(raw);
        if (r.ro || r.en) return r;
      }
      // 退回中文目录：用候选书名/别名再去 MangaDex 解析
      try {
        const cand = await comicSource.search(norm, 0, 10);
        const names = [];
        for (const it of cand.items || []) {
          for (const n of [it.title, ...String(it.alias || '').split(',')]) {
            const v = String(n || '').trim();
            if (v && !names.includes(v)) names.push(v);
          }
        }
        // 只接受「和查询词高度相关」的候选，避免张冠李戴
        const near = names.filter((n) => n.includes(norm) || norm.includes(n));
        for (const n of near.slice(0, 8)) {
          const rr = await mangaSource.resolve(n);
          if (rr.ro || rr.en) return { ...rr, cn: n, via: 'copy4000' };
        }
        if (names.length) return { en: '', ro: '', zh: raw, suggest: names.slice(0, 5) };
      } catch {
        /* ignore */
      }
      return { en: '', ro: '', zh: raw };
    }),
  );

  // —— 拷贝漫画（原生读写，走 persist:comic 会话，可挂代理）——
  ipcMain.handle('c4:list', safe(async (p) => comicSource.list(p || {})));
  ipcMain.handle('c4:search', safe(async (p) => comicSource.search(p && p.q, (p && p.page) || 0)));
  ipcMain.handle('c4:detail', safe(async (p) => comicSource.detail(p && p.id, p && p.fb)));
  // —— MangaPill（英文图源）——
  ipcMain.handle('pill:search', safe(async (q) => pillSource.search(q)));
  ipcMain.handle('pill:detail', safe(async (id) => pillSource.detail(id)));
  ipcMain.handle('pill:chapters', safe(async (id) => pillSource.chapters(id)));
  ipcMain.handle('pill:pages', safe(async (p) => pillSource.pages(p && p.id)));
  ipcMain.handle('c4:probe', safe(async (u) => scrapeComicPage(String(u || ''))));
  ipcMain.handle('c4:diag', safe(async (p) => diagnoseComic(String((p && p.id) || ''))));
  ipcMain.handle('c4:chapters', safe(async (p) => comicSource.chapters(p && p.id, p && p.fb)));
  ipcMain.handle('c4:pages', safe(async (p) => comicSource.pages(p && p.id, p && p.chapter)));
  ipcMain.handle(
    'c4:proxy',
    safe(async (p) => {
      if (p && typeof p.rule === 'string') {
        store.setComicProxy(p.rule);
        applyComicProxy(p.rule);
      }
      if (p && typeof p.relay === 'boolean') store.setComicRelay(p.relay);
      return { rule: store.comicProxy(), relay: store.comicRelay(), loggedIn: Boolean(store.token()) };
    }),
  );
  ipcMain.handle(
    'c4:token',
    safe(async (t) => {
      store.setCopyToken(t);
      comicSource.setToken(t);
      return comicSource.status();
    }),
  );

  // —— 公告：公开接口，已读记录落本地 ——
  ipcMain.handle('ann:list', safe(async () => site.announcements()));
  ipcMain.handle(
    'ann:seen',
    safe(async (ids) => {
      store.markAnnSeen(ids);
      return true;
    }),
  );
  ipcMain.handle('ann:seenIds', safe(async () => store.annSeen()));

  // —— 更新：检测 / 下载 / 安装 ——
  ipcMain.handle('update:check', safe(async () => update.check()));
  ipcMain.handle(
    'update:download',
    safe(async (urls) => {
      const r = await update.download(urls, (got, total) => {
        send('update:progress', { got, total });
      });
      return r;
    }),
  );
  ipcMain.handle('update:install', safe(async (file) => update.install(file)));
  ipcMain.handle('update:version', safe(async () => update.version));

  ipcMain.handle('app:bootstrap',
    safe(async () => {
      const user = await site.me();
      return {
        user,
        settings: store.settings(),
        accounts: store.get().accounts || {},
        providers: PROVIDERS,
        tasks: downloader.list(),
        appVersion: app.getVersion(),
        userData: app.getPath('userData'),
        siteBase: store.settings().siteBase,
      };
    }),
  );

  // —— 账号：全部走站点 /api/desktop/*，与网页共用同一个 users 表 ——
  ipcMain.handle('auth:sendCode', safe(async (p) => site.sendCode(p.email, p.purpose)));
  ipcMain.handle('auth:login', safe(async (p) => site.login(p)));
  ipcMain.handle('auth:loginCode', safe(async (p) => site.loginCode(p)));
  ipcMain.handle('auth:register', safe(async (p) => site.register(p)));
  ipcMain.handle('auth:me', safe(async () => site.me()));
  ipcMain.handle(
    'auth:logout',
    safe(async () => {
      store.clearSession();
      return true;
    }),
  );
  ipcMain.handle('auth:changePassword', safe(async (p) => site.changePassword(p)));

  // —— 收藏：与网站同一张表 ——
  ipcMain.handle('fav:list', safe(async () => site.favorites()));
  ipcMain.handle('fav:toggle', safe(async (id) => site.toggleFavorite(id)));

  // —— 资源库：直接读网站公开接口 ——
  ipcMain.handle('res:list', safe(async (p) => site.resources(p || {})));
  ipcMain.handle('res:detail', safe(async (slug) => site.resource(slug)));
  ipcMain.handle('res:tags', safe(async (category) => site.tags(category)));

  ipcMain.handle(
    'settings:save',
    safe(async (patch) => {
      const next = store.setSettings(patch || {});
      if (next.saveDir) fs.mkdirSync(next.saveDir, { recursive: true });
      // 主题：nativeTheme 会把偏好同步成所有窗口的 prefers-color-scheme
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'theme')) {
        applyTheme(next);
      }
      return next;
    }),
  );

  ipcMain.handle('me:avatar', safe(async (dataUrl) => site.uploadAvatar(dataUrl)));
  ipcMain.handle('pan:openLogin', safe(async (provider) => openLoginWindow(provider)));

  /** 探测 + 保存：网盘页「检测登录态」按钮走这里，返回完整诊断 */
  ipcMain.handle(
    'pan:check',
    safe(async (provider = 'quark') => {
      const probe = await quark.accountProbe(quarkSession());
      if (!probe.ok) {
        return { saved: false, probe };
      }
      const ck = await quark.cookieString(quarkSession());
      const account = {
        provider,
        nickname: probe.nickname,
        cookieHint: `${ck.count} 项 cookie`,
        cookie: ck.cookie,
        updatedAt: Date.now(),
      };
      store.setAccount(provider, account);
      send('evt:pan-account', account);
      return { saved: true, probe, account };
    }),
  );

  // —— 登录窗口（独立窗口，内嵌网页 + 自动检测） ——
  ipcMain.handle(
    'netdisk:info',
    safe(async () => {
      const meta = PROVIDERS.find((p) => p.key === loginProvider) || PROVIDERS[0];
      return {
        provider: { key: meta.key, name: meta.name, host: meta.host || '' },
        siteBase: store.settings().siteBase,
      };
    }),
  );

  ipcMain.handle('netdisk:probe', safe(async () => quark.accountProbe(quarkSession())));
  ipcMain.handle('netdisk:poll', safe(async () => quark.quickState(quarkSession())));
  ipcMain.handle('netdisk:selfcheck', safe(async () => quark.selfCheck(quarkSession())));

  ipcMain.handle(
    'netdisk:save',
    safe(async (nicknameFromPage) => {
      const probe = await quark.accountProbe(quarkSession());
      const ck = await quark.cookieString(quarkSession());
      // 页面里已经确认登录（同源拿到昵称）时，即使 drive 接口暂时不认也允许保存，
      // 否则用户会卡在「页面明明登录了却保存不了」。
      if (!probe.ok && !nicknameFromPage) {
        throw new Error(probe.error || '还没读到登录态，请先在窗口里完成扫码');
      }
      if (!ck.count) throw new Error('没读到任何夸克 cookie：请先在窗口里完成扫码登录');
      const nickname = probe.nickname || (nicknameFromPage ? String(nicknameFromPage) : '') || '已登录';
      const account = {
        provider: loginProvider,
        nickname,
        cookieHint: `${ck.count} 项 cookie`,
        cookie: ck.cookie,
        updatedAt: Date.now(),
      };
      store.setAccount(loginProvider, account);
      send('evt:pan-account', account);
      return { nickname, cookieHint: account.cookieHint, verified: probe.ok };
    }),
  );

  ipcMain.handle(
    'netdisk:paste',
    safe(async (raw) => {
      const pairs = quark.parseCookiePairs(raw);
      if (!pairs.length) throw new Error('没解析出任何 cookie，格式应为 name=value; name2=value2');
      const written = await quark.setCookies(quarkSession(), pairs);
      const probe = await quark.accountProbe(quarkSession());
      return { ...probe, written };
    }),
  );

  ipcMain.handle('netdisk:clear', safe(async () => {
    await clearQuarkCookies();
    store.setAccount(loginProvider, null);
    return true;
  }));

  ipcMain.handle(
    'netdisk:close',
    safe(async () => {
      if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
      return true;
    }),
  );

  ipcMain.handle('netdisk:reload', safe(async () => true));

  ipcMain.handle(
    'pan:cookie',
    safe(async (provider = 'quark') => {
      const acc = store.account(provider);
      if (acc && acc.cookie) return { cookie: acc.cookie, nickname: acc.nickname };
      const ck = await quark.cookieString(quarkSession());
      return { cookie: ck.cookie, nickname: '' };
    }),
  );

  ipcMain.handle(
    'pan:logout',
    safe(async (provider = 'quark') => {
      store.setAccount(provider, null);
      if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
      await clearQuarkCookies();
      return true;
    }),
  );

  ipcMain.handle(
    'parse:share',
    safe(async ({ url, passcode }) => {
      const { pwdId, passcode: fromUrl } = quark.parseShareLink(url);
      const ses = quarkSession();
      const stoken = await quark.token(ses, pwdId, passcode || fromUrl || '');
      const detail = await quark.detail(ses, pwdId, stoken, '0');
      return { pwdId, stoken, ...detail };
    }),
  );

  ipcMain.handle(
    'parse:list',
    safe(async ({ pwdId, stoken, pdirFid }) => {
      const ses = quarkSession();
      return quark.detail(ses, pwdId, stoken, pdirFid || '0');
    }),
  );

  ipcMain.handle(
    'dl:start',
    safe(async ({ pwdId, stoken, file }) => {
      if (!store.currentUser()) throw new Error('请先登录碧翠丝资源账号');
      const ses = quarkSession();
      const settings = store.settings();
      let direct = null;
      try {
        direct = await quark.directFromShare(ses, pwdId, stoken, file);
      } catch (e) {
        if (!settings.skipTransfer) {
          direct = await quark.directAfterSave(ses, pwdId, stoken, file);
        } else {
          const msg = String(e.message || e);
          if (/23018|31001|登录/.test(msg)) {
            throw new Error(`${msg}｜可到「设置」里关掉「免转存下载」再试一次`);
          }
          throw e;
        }
      }
      return downloader.add({
        name: direct.name || file.name,
        url: direct.url,
        size: direct.size || file.size,
        dir: settings.saveDir,
        source: { pwdId, stoken, file },
      });
    }),
  );

  ipcMain.handle(
    'dl:addDirect',
    safe(async ({ name, url, size }) => {
      if (!store.currentUser()) throw new Error('请先登录碧翠丝资源账号');
      if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('请填 http(s) 直链');
      // 直链多半有防盗链：把 Referer 设成文件所在站点的首页，别用夸克那个
      let referer = '';
      try {
        const u = new URL(url);
        referer = `${u.protocol}//${u.host}/`;
      } catch {
        referer = '';
      }
      return downloader.add({
        name: name || 'direct-download.bin',
        url,
        size: Number(size || 0),
        dir: store.settings().saveDir,
        referer,
      });
    }),
  );

  ipcMain.handle(
    'app:chooseDir',
    safe(async () => {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: '选择下载保存目录',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return null;
      return res.filePaths[0];
    }),
  );

  ipcMain.handle('dl:list', safe(async () => downloader.list()));
  ipcMain.handle(
    'dl:diag',
    safe(async (id) => {
      const t = downloader.list().find((x) => x.id === id);
      if (!t) throw new Error('任务不存在');
      const task = downloader.tasks.get(id);
      const cookie = await quark.cookieHeader(quarkSession());
      return downloader.diagnose(task.url, cookie);
    }),
  );
  ipcMain.handle('dl:pause', safe(async (id) => downloader.pause(id)));
  ipcMain.handle('dl:resume', safe(async (id) => downloader.resume(id)));
  ipcMain.handle('dl:cancel', safe(async (id) => downloader.cancel(id)));
  ipcMain.handle(
    'dl:remove',
    safe(async (payload) => {
      // 兼容旧调用：dl:remove(id) 只删记录；{ id, withFile } 连磁盘文件一起删
      if (payload && typeof payload === 'object') {
        return downloader.remove(payload.id, { withFile: Boolean(payload.withFile) });
      }
      return downloader.remove(payload);
    }),
  );
  ipcMain.handle(
    'dl:reveal',
    safe(async (id) => {
      const t = downloader.list().find((x) => x.id === id);
      if (!t) throw new Error('任务不存在');
      if (t.path && fs.existsSync(t.path)) shell.showItemInFolder(t.path);
      else shell.openPath(t.dir);
      return true;
    }),
  );

  ipcMain.handle(
    'app:openExternal',
    safe(async (url) => {
      if (!/^https:\/\//i.test(String(url || ''))) throw new Error('只允许打开 https 链接');
      await shell.openExternal(url);
      return true;
    }),
  );
}

app.whenReady().then(() => {
  // 让任务栏/开始菜单按 exe 的图标与身份分组（否则 Windows 会给个「碧」字默认磁贴）
  try {
    app.setAppUserModelId('com.beatrice.resource');
  } catch {
    /* ignore */
  }
  Menu.setApplicationMenu(null);
  setupTray();
  if (process.env.BEATRICE_USERDATA) app.setPath('userData', process.env.BEATRICE_USERDATA);
  if (process.env.BEATRICE_SHOT) require('./selftest.cjs').seed(app.getPath('userData'));
  if (process.env.BEATRICE_SHOT_BOOKS) {
    const shotBooks = require('./shot-books.cjs');
    shotBooks.seed(app.getPath('userData'));
    shotBooks.startStub();
  }
  store.init(app.getPath('userData'));
  try {
    books.init(
      app.getPath('userData'),
      app.isPackaged ? path.join(process.resourcesPath, 'books') : path.join(__dirname, '..', 'books'),
    );
  } catch (e) {
    // 书库初始化失败不能挡住主窗口：宁可没有书，也不能打不开
    console.error('[books] init failed:', (e && e.message) || e);
  }
  try {
    source.init(
      app.getPath('userData'),
      app.isPackaged
        ? path.join(process.resourcesPath, 'catalog', 'catalog.json')
        : path.join(__dirname, '..', 'catalog', 'catalog.json'),
    );
  } catch (e) {
    console.error('[booksource] init failed:', (e && e.message) || e);
  }
  try {
    cnSource.init(
      app.getPath('userData'),
      app.isPackaged
        ? path.join(process.resourcesPath, 'catalog', 'cn.json')
        : path.join(__dirname, '..', 'catalog', 'cn.json'),
    );
  } catch (e) {
    console.error('[wodushu] init failed:', (e && e.message) || e);
  }

  // —— 漫画：源初始化 + 图片代理协议 ——
  try {
    mangaSource.init();
  } catch (e) {
    console.error('[manga] init failed:', (e && e.message) || e);
  }

  // —— 拷贝漫画：会话 + 代理 + 适配器 ——
  try {
    comicSession = session.fromPartition(COMIC_PARTITION);
    const savedProxy = store.comicProxy();
    applyComicProxy(savedProxy);
    if (store.copyToken()) comicSource.setToken(store.copyToken());
    // 所有请求走这个会话（带上用户设置的代理）
    comicSource.setFetch((url, init) => comicFetch(url, init));
    comicSource.setScraper(scrapeComicPage);
    comicSource.setChapterFetcher(fetchComicChapters);
    comicSource.setPageFetcher(fetchInPage);
  } catch (e) {
    console.error('[comic] init failed:', (e && e.message) || e);
  }
  try {
    protocol.handle('bimg', async (req) => {
      try {
        const u = new URL(req.url);
        const target = u.searchParams.get('u') || '';
        const ref = u.searchParams.get('r') || '';
        if (!/^https?:/i.test(target)) return new Response('', { status: 400 });
        const host = new URL(target).hostname;
        // 图片走直连（图床 CDN 国内可达），中转只承担被地区限制的站点 HTML/接口，省服务器带宽
        const viaRelay = /(^|\.)copy4000\.com$/i.test(host) && !store.comicProxy() && store.comicRelay();
        const res = viaRelay
          ? await comicSession.fetch(relayUrl(target), { headers: { authorization: `Bearer ${store.token()}` } })
          : await net.fetch(target, {
          headers: {
            // MangaDex 的图床对浏览器 UA 会 302 到 bot challenge，必须用非浏览器标识
            'user-agent': /(^|\.)mangadex\.(org|network)$/.test(new URL(target).hostname)
              ? 'BeatriceResource/0.5 (+https://ttals.com)'
              : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            ...(ref ? { referer: ref } : {}),
          },
          });
        return new Response(res.body, {
          status: res.status,
          headers: {
            'content-type': res.headers.get('content-type') || 'image/jpeg',
            'cache-control': 'public, max-age=86400',
          },
        });
      } catch (e) {
        return new Response('', { status: 502 });
      }
    });
  } catch (e) {
    console.error('[manga] image protocol failed:', (e && e.message) || e);
  }
  applyTheme(store.settings());

  downloader = new Downloader({
    session: quarkSession(),
    emit: (channel, payload) => {
      send(`evt:${channel}`, payload);
      const active = downloader.list().some((t) => t.status === 'downloading');
      const want = active && store.settings().preventSleep;
      if (want && !powerSaveBlocker.isStarted(sleepBlocker)) {
        sleepBlocker = powerSaveBlocker.start('prevent-app-suspension');
      } else if (!want && sleepBlocker && powerSaveBlocker.isStarted(sleepBlocker)) {
        powerSaveBlocker.stop(sleepBlocker);
        sleepBlocker = 0;
      }
    },
    settings: () => store.settings(),
    cookieHeader: () => quark.cookieHeader(quarkSession()),
    resolveUrl: async (task) => {
      const s = task.source;
      if (!s) throw new Error('没有分享来源，无法重新取链');
      const d = await quark.directFromShare(quarkSession(), s.pwdId, s.stoken, s.file);
      return { url: d.url, size: d.size, name: d.name };
    },
    onPersist: (list) => {
      store.setTasks(
        list.map((t) => ({
          id: t.id,
          name: t.name,
          size: t.size,
          dir: t.dir,
          path: t.path,
          status: t.status,
          createdAt: t.createdAt,
          received: t.received,
          url: t.url,
          source: t.source,
        })),
      );
    },
  });

  registerIpc();
  // 恢复上次没下完的任务（恢复成「已暂停」，点 ▶ 从断点继续）
  const restored = downloader.restore(store.tasks());
  if (restored) console.log(`[dl] 恢复 ${restored} 个未完成任务`);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  // 有托盘时不要因为关窗就退出（托盘菜单里「退出」才真正退出）
  if (process.platform === 'darwin') return;
  if (tray && !isQuitting) return;
  app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
});
