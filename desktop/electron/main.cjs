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
  shell,
  session,
  powerSaveBlocker,
} = require('electron');

const { store } = require('./store.cjs');
const site = require('./site.cjs').site;
const quark = require('./quark.cjs');
const { Downloader } = require('./dl.cjs');
const { update } = require('./update.cjs');
const bookLib = require('./books/local.cjs');

const PARTITION = 'persist:quark';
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

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    center: true,
    title: '碧翠丝资源',
    backgroundColor: '#0e1116',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.BEATRICE_DEV;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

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

  // —— 书库：轻小说书源（隐藏浏览器抓取 + 磁盘缓存） ——

  // —— 书源分派（当前只有 wenku8） —— //
  const srcOf = () => bookLib;
  ipcMain.handle('books:shelf', safe(async () => bookLib.shelf()));
  ipcMain.handle('books:search', safe(async (q) => bookLib.search(q)));
  ipcMain.handle('books:add', safe(async (p) => bookLib.add(p || {})));
  ipcMain.handle('books:remove', safe(async (aid) => bookLib.remove(aid)));
  ipcMain.handle('books:book', safe(async (aid) => bookLib.book(aid)));
  ipcMain.handle('books:chapter', safe(async (p) => bookLib.chapter(p.aid, p.idx)));
  ipcMain.handle('books:config-get', safe(async () => bookLib.getConfig()));
  ipcMain.handle('books:config-set', safe(async (patch) => bookLib.setConfig(patch || {})));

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
  Menu.setApplicationMenu(null);
  if (process.env.BEATRICE_USERDATA) app.setPath('userData', process.env.BEATRICE_USERDATA);
  if (process.env.BEATRICE_SHOT) require('./selftest.cjs').seed(app.getPath('userData'));
  store.init(app.getPath('userData'));
  try {
    bookLib.init(app.getPath('userData'));
  } catch (e) {
    console.error('bookLib init failed', e);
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
  if (process.platform !== 'darwin') app.quit();
});
