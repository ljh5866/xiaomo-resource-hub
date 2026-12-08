// 书库截图自检：只在 BEATRICE_SHOT_BOOKS 下启用。
// 用本地假站点（127.0.0.1:3211）顶替 ttals.com，避免截图依赖线上账号；
// 书源本身走真实的 linovelib（在线书源）。
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { BrowserWindow } = require('electron');

const PORT = 3211;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const USER = {
  id: 1,
  email: 'shot@local',
  name: '截图账号',
  role: 'admin',
  avatarUrl: null,
  createdAt: 1796300000000,
};

function seed(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const store = {
    version: 2,
    session: { token: 'shot-token', user: USER },
    settings: {
      threads: 32,
      saveDir: path.join(userDataDir, 'downloads'),
      maxTasks: 3,
      speedLimitKBps: 0,
      retry: 3,
      skipTransfer: true,
      preventSleep: true,
      notify: true,
      theme: 'dark',
      autoUpdate: false,
      siteBase: `http://127.0.0.1:${PORT}`,
    },
    accounts: {},
    tasks: [],
    annSeen: [],
    readerSize: { w: 1180, h: 820 },
  };
  fs.writeFileSync(path.join(userDataDir, 'store.json'), JSON.stringify(store, null, 2), 'utf8');
}

function startStub() {
  const srv = http.createServer((req, res) => {
    const url = req.url || '/';
    const send = (obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) });
      res.end(body);
    };
    if (url.startsWith('/api/desktop/me')) return send({ ok: true, user: USER });
    if (url.startsWith('/api/app/announcements')) return send({ ok: true, serverTime: Date.now(), items: [] });
    if (url.startsWith('/api/app/version')) {
      return send({ ok: true, latest: '9.9.9', min: '0.0.1', disabled: [], notes: [], sizeLabel: '—', urls: {}, source: 'stub' });
    }
    if (url.startsWith('/api/desktop/resources')) return send({ ok: true, total: 0, items: [], nextOffset: null });
    if (url.startsWith('/api/desktop/tags')) return send({ ok: true, tags: [] });
    return send({ ok: true });
  });
  srv.on('error', () => {});
  srv.listen(PORT, '127.0.0.1');
  return srv;
}

async function capture(win, file) {
  win.show();
  win.focus();
  await wait(260);
  for (let i = 0; i < 6; i += 1) {
    try {
      const img = await win.webContents.capturePage();
      const png = img.toPNG();
      if (png.length > 4000) {
        fs.writeFileSync(file, png);
        return png.length;
      }
    } catch {
      /* 重试 */
    }
    await wait(320);
  }
  throw new Error('截图失败 ' + file);
}

async function run(win, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const out = { steps: [] };
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (Number(level) >= 2) errors.push(String(message).slice(0, 400));
  });
  win.webContents.on('render-process-gone', (_e, d) => {
    errors.push(`render-process-gone: ${JSON.stringify(d)}`);
  });

  await wait(2200);

  // 0) 资源库分类切换（游戏 / mods）：排查点击分类后白屏
  const lib = { errors: [] };
  await js(`(()=>{const b=[...document.querySelectorAll('.rail-item')].find(x=>x.textContent.includes('资源库')); if(b) b.click(); return !!b})()`);
  await wait(1500);
  lib.before = await js(`({ text: document.body.innerText.length, cards: document.querySelectorAll('.res-card,.lib-card,.card').length })`);
  for (const name of ['游戏', 'MODS', '软件']) {
    const clicked = await js(
      `(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(name)}); if(b){b.click(); return true} return false})()`,
    );
    await wait(1800);
    const state = await js(
      `({ blank: document.body.innerText.trim().length, hasHead: !!document.querySelector('.lib-head'), cards: document.querySelectorAll('.res-card,.lib-card').length })`,
    );
    lib[name] = { clicked, ...state };
    await capture(win, path.join(outDir, `lib-${name}.png`));
  }
  lib.errors = errors.slice(0, 8);
  out.lib = lib;
  out.steps.push({ step: 'library', ...lib });

  // 0.5) 漫画：列表 + 详情
  const mg = {};
  await js(`(()=>{const b=[...document.querySelectorAll('.rail-item')].find(x=>x.textContent.includes('漫画')); if(b) b.click(); return !!b})()`);
  await wait(12000);
  mg.c4Cards = await js(`document.querySelectorAll('.bk-grid .bk-card .bk-card-title:not(.bk-skel-line)').length`);
  mg.c4Line = await js(`(()=>{const e=document.querySelector('.mg-toolbar .muted'); return e?e.textContent:''})()`);
  mg.c4Error = await js(`(()=>{const e=document.querySelector('.mg-error'); return e?e.textContent.slice(0,160):''})()`);
  mg.c4Probe = await js(
    `window.beatrice.c4.list({limit:3}).then(r=>({n:r.items.length,total:r.total})).catch(e=>({err:String((e&&e.message)||e)}))`,
  );
  mg.p1 = await js("window.beatrice.c4.probe('https://www.copy4000.com/comic/zaiyebuaile').then(r=>({href:r.href,title:r.title,text:(r.text||'').slice(0,200),imgs:r.imgs.length,links:r.links.length,classes:r.classes,keys:r.keys}))");
  mg.p2 = await js("window.beatrice.c4.probe('https://www.copy4000.com/comic/zaiyebuaile/chapter/5c495c27-91dd-11f0-8d23-fa163e02432f').then(r=>({href:r.href,title:r.title,text:(r.text||'').slice(0,200),imgs:r.imgs.length,links:r.links.length,classes:r.classes,keys:r.keys}))");
  mg.c4Pages = await js(
    `window.beatrice.c4.pages('zaiyebuaile','5c495c27-91dd-11f0-8d23-fa163e02432f').then(r=>({n:r.pages.length,sample:r.pages.slice(0,2)})).catch(e=>({err:String((e&&e.message)||e)}))`,
  );
  await capture(win, path.join(outDir, 'mg-c4.png'));
  // 切到 MangaDex 列表
  await js(`(()=>{const b=[...document.querySelectorAll('.subtab')].find(x=>x.textContent.includes('MangaDex')); if(b) b.click(); return !!b})()`);
  await wait(600);
  let mgCards = 0;
  const mgT0 = Date.now();
  for (let i = 0; i < 150; i += 1) {
    await wait(300);
    mgCards = await js(`document.querySelectorAll('.bk-grid .bk-card .bk-card-title:not(.bk-skel-line)').length`);
    if (mgCards > 0) break;
  }
  mg.ms = Date.now() - mgT0;
  mg.cards = mgCards;
  mg.line = await js(`(()=>{const e=document.querySelector('.mg-toolbar .muted'); return e?e.textContent:''})()`);
  mg.error = await js(`(()=>{const e=document.querySelector('.mg-error'); return e?e.textContent:''})()`);
  await wait(4500);
  mg.imgOk = await js(
    `(()=>{const im=[...document.querySelectorAll('.bk-grid .bk-card img')].slice(0,8); return im.map(i=>i.complete && i.naturalWidth>0).filter(Boolean).length})()`,
  );
  await capture(win, path.join(outDir, 'mg-list.png'));
  if (mgCards > 0) {
    await js(`(()=>{const c=document.querySelector('.bk-grid .bk-card'); if(c) c.click(); return !!c})()`);
    let mgTitle = '';
    for (let i = 0; i < 40; i += 1) {
      await wait(300);
      mgTitle = await js(`(()=>{const h=document.querySelector('.mg-info h2'); return h?h.textContent:''})()`);
      if (mgTitle) break;
    }
    mg.title = mgTitle;
    for (let i = 0; i < 90; i += 1) {
      await wait(300);
      const st = await js(
        `({ ch: document.querySelectorAll('.mg-chapter').length, hint: !!document.querySelector('.mg-hint'), busy: document.body.innerText.includes('正在读取章节') })`,
      );
      mg.chapters = st.ch;
      if (st.ch > 0 || st.hint || (!st.busy && mg.chapters === 0 && i > 6)) break;
    }
    mg.hint = await js(`(()=>{const e=document.querySelector('.mg-hint'); return e?e.textContent.slice(0,80):''})()`);
    await capture(win, path.join(outDir, 'mg-detail.png'));
  }
  out.manga = mg;
  out.steps.push({ step: 'manga', ...mg });

  // 章节页直读（MangaDex：直接点第一章）
  await js(`(()=>{const c=document.querySelector('.mg-chapter'); if(c) c.click(); return !!c})()`);
  let rd = { pages: 0, loaded: 0 };
  for (let i = 0; i < 60; i += 1) {
    await wait(400);
    rd = await js(
      `({ pages: document.querySelectorAll('.mg-page').length, loaded: [...document.querySelectorAll('.mg-page')].filter(i=>i.complete&&i.naturalWidth>0).length })`,
    );
    if (rd.pages > 0 && rd.loaded >= Math.min(3, rd.pages)) break;
  }
  mg.reader = rd;
  await capture(win, path.join(outDir, 'mg-reader.png'));
  out.steps.push({ step: 'manga-reader', ...rd });

  await js(`(()=>{const b=[...document.querySelectorAll('.rail-item')].find(x=>x.textContent.includes('书库')); if(b) b.click(); return !!b})()`);
  await wait(1200);

  // 1) 书目（内置 catalog + 缓存合并）
  let cards = 0;
  for (let i = 0; i < 30; i += 1) {
    await wait(300);
    cards = await js(`document.querySelectorAll('.bk-grid .bk-card').length`);
    if (cards > 0) break;
  }
  out.catalogCards = cards;
  out.tagChips = await js(`document.querySelectorAll('.bk-tagrow .bk-tag').length`);
  out.catalogLine = await js(`(()=>{const e=document.querySelector('.bk-tabs .muted'); return e?e.textContent:''})()`);
  await wait(2500);
  out.imgProbe = await js(
    `(()=>{const imgs=[...document.querySelectorAll('.bk-grid img')].slice(0,3).map(i=>({c:i.complete,w:i.naturalWidth}));return JSON.stringify(imgs)})()`,
  );
  out.steps.push({ step: 'catalog', cards, chips: out.tagChips, line: out.catalogLine, probe: out.imgProbe });
  await capture(win, path.join(outDir, '01-catalog.png'));

  // 2) 标签筛选
  const tagText = await js(
    `(()=>{const t=[...document.querySelectorAll('.bk-tagrow .bk-tag')].slice(1).find(x=>/\\d/.test(x.textContent)); if(t){t.click(); return t.textContent.trim()} return ''})()`,
  );
  await wait(700);
  out.tag = tagText;
  out.tagFiltered = await js(`document.querySelectorAll('.bk-grid .bk-card').length`);
  out.steps.push({ step: 'tag', tag: tagText, filtered: out.tagFiltered });
  await capture(win, path.join(outDir, '02-tag.png'));
  await js(`(()=>{const t=document.querySelector('.bk-tagrow .bk-tag'); if(t) t.click(); return true})()`);
  await wait(500);

  // 3) 在线详情（书页 + 目录并行）
  const t0 = Date.now();
  await js(`(()=>{const c=document.querySelector('.bk-card[data-bid="91"]')||document.querySelector('.bk-grid .bk-card'); if(c) c.click(); return !!c})()`);
  let title = '';
  for (let i = 0; i < 30; i += 1) {
    await wait(300);
    title = await js(`(()=>{const h=document.querySelector('.bk-detail-info h2'); return h?h.textContent:''})()`);
    if (title) break;
  }
  out.detail = title;
  out.detailMs = Date.now() - t0;
  let toc = 0;
  for (let i = 0; i < 70; i += 1) {
    await wait(250);
    toc = await js(`document.querySelectorAll('.bk-toc-item').length`);
    if (toc > 0) break;
  }
  out.toc = toc;
  out.tocMs = Date.now() - t0;
  out.steps.push({ step: 'detail', title, ms: out.detailMs, toc, tocMs: out.tocMs });
  await capture(win, path.join(outDir, '03-detail.png'));

  // 4) 阅读（正文 1 次请求 + 跳插图页）
  const t1 = Date.now();
  await js(`(()=>{const b=[...document.querySelectorAll('.btn.primary')].find(x=>/阅读/.test(x.textContent)); if(b) b.click(); return !!b})()`);
  await wait(2600);
  const reader = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed());
  if (reader) {
    let chars = 0;
    for (let i = 0; i < 40; i += 1) {
      await wait(350);
      chars = await reader.webContents.executeJavaScript(
        `(()=>{const t=document.querySelector('.rd-text'); return t?t.textContent.length:0})()`,
        true,
      );
      if (chars > 100) break;
    }
    out.readerChars = chars;
    out.readerMs = Date.now() - t1;
    out.readerTitle = await reader.webContents.executeJavaScript(
      `(()=>{const t=document.querySelector('.rd-book'); return t?t.textContent:''})()`,
      true,
    );
    const bodyText = await reader.webContents.executeJavaScript('document.body.innerText.slice(0,300)', true);
    // 顶栏按钮能不能点：切到「纸白」主题看 dataset 变化
    const themeBefore = await reader.webContents.executeJavaScript('document.documentElement.dataset.readerTheme || ""', true);
    await reader.webContents.executeJavaScript(
      `(()=>{const b=[...document.querySelectorAll('.rd-theme')].find(x=>x.textContent.includes('纸白')); if(b) b.click(); return !!b})()`,
      true,
    );
    await wait(300);
    const themeAfter = await reader.webContents.executeJavaScript('document.documentElement.dataset.readerTheme || ""', true);
    // 顶栏拖动：合成 pointer 事件，看窗口位置有没有变
    const posBefore = reader.getPosition();
    await reader.webContents.executeJavaScript(
      `(()=>{const t=document.querySelector('.rd-top'); if(!t) return false; const mk=(type,sx,sy)=>t.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',screenX:sx,screenY:sy})); mk('pointerdown',300,10); mk('pointermove',360,42); mk('pointerup',360,42); return true})()`,
      true,
    );
    await wait(500);
    const posAfter = reader.getPosition();
    out.readerUi = { themeBefore, themeAfter, posBefore, posAfter, moved: posBefore[0] !== posAfter[0] || posBefore[1] !== posAfter[1] };
    try {
      await require('./probe-reader.cjs').probeReader(reader, out, 'inputProbe');
    } catch (e) {
      out.inputProbe = { error: String((e && e.message) || e) };
    }
    out.steps.push({ step: 'reader', chars, ms: out.readerMs, title: out.readerTitle, ui: out.readerUi });
    await capture(reader, path.join(outDir, '04-reader.png'));
    reader.close();
  } else {
    out.steps.push({ step: 'reader', error: '没有打开阅读器窗口' });
  }

  // 5) 国产小说分区（先退回书目列表，详情页没有页签）
  await js(`(()=>{const b=[...document.querySelectorAll('.btn.ghost')].find(x=>x.textContent.includes('返回')); if(b) b.click(); return !!b})()`);
  await wait(700);
  await js(`(()=>{const b=[...document.querySelectorAll('.bk-tab')].find(x=>x.textContent.includes('国产')); if(b) b.click(); return !!b})()`);
  let cn = 0;
  out.cnProbe = await js(`window.beatrice.cn.catalog().then(r=>'ok total='+r.total).catch(e=>'ERR '+(e&&e.message))`);
  for (let i = 0; i < 40; i += 1) {
    await wait(300);
    cn = await js(`document.querySelectorAll('.bk-grid .bk-card').length`);
    if (cn > 0) break;
  }
  out.cnCards = cn;
  out.cnLine = await js(`(()=>{const e=document.querySelector('.bk-toolbar .muted'); return e?e.textContent:''})()`);
  out.steps.push({ step: 'cn', cards: cn, line: out.cnLine });
  await wait(1200);
  await capture(win, path.join(outDir, '05-cn.png'));

  await js(`(()=>{const c=document.querySelector('.bk-grid .bk-card'); if(c) c.click(); return !!c})()`);
  let cnTitle = '';
  for (let i = 0; i < 30; i += 1) {
    await wait(250);
    cnTitle = await js(`(()=>{const h=document.querySelector('.bk-detail-info h2'); return h?h.textContent:''})()`);
    if (cnTitle) break;
  }
  let cnToc = 0;
  for (let i = 0; i < 60; i += 1) {
    await wait(250);
    cnToc = await js(`document.querySelectorAll('.bk-toc-item').length`);
    if (cnToc > 0) break;
  }
  out.cnTitle = cnTitle;
  out.cnToc = cnToc;
  out.cnTocFirst = await js(
    `[...document.querySelectorAll('.bk-toc-title')].slice(0,3).map(e=>e.textContent).join(' | ')`,
  );
  out.steps.push({ step: 'cn-detail', title: cnTitle, toc: cnToc, first: out.cnTocFirst });
  await capture(win, path.join(outDir, '06-cn-detail.png'));

  // 6) 国产阅读器
  await js(`(()=>{const b=[...document.querySelectorAll('.btn.primary')].find(x=>/阅读/.test(x.textContent)); if(b) b.click(); return !!b})()`);
  let cnReader = null;
  for (let i = 0; i < 40; i += 1) {
    await wait(300);
    cnReader = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed());
    if (cnReader) break;
  }
  out.cnReaderOpened = Boolean(cnReader);
  if (cnReader) {
    let cnChars = 0;
    for (let i = 0; i < 40; i += 1) {
      await wait(300);
      cnChars = await cnReader.webContents.executeJavaScript(
        `(()=>{const t=document.querySelector('.rd-text'); return t?t.textContent.length:0})()`,
        true,
      );
      if (cnChars > 100) break;
    }
    out.cnReaderChars = cnChars;
    out.cnReaderTitle = await cnReader.webContents.executeJavaScript(
      `(()=>{const t=document.querySelector('.rd-book'); return t?t.textContent:''})()`,
      true,
    );
    out.steps.push({ step: 'cn-reader', chars: cnChars, title: out.cnReaderTitle });
    try {
      await require('./probe-reader.cjs').probeReader(cnReader, out, 'inputProbe');
      await require('./probe-reader.cjs').osDrag(cnReader, out);
    } catch (e) {
      out.inputProbe = { error: String((e && e.message) || e) };
    }
    await capture(cnReader, path.join(outDir, '07-cn-reader.png'));
    cnReader.close();
  }

  // 7) 收藏：详情页点收藏 → 收藏 tab 里能看到
  await js(`(()=>{const b=document.querySelector('.bk-fav-btn'); if(b) b.click(); return !!b})()`);
  await wait(600);
  out.favCount = require('./store.cjs').store.favs().length;
  await js(`(()=>{const b=[...document.querySelectorAll('.btn.ghost')].find(x=>x.textContent.includes('返回')); if(b) b.click(); return !!b})()`);
  await wait(500);
  await js(`(()=>{const b=[...document.querySelectorAll('.bk-tab')].find(x=>x.textContent.includes('收藏')); if(b) b.click(); return !!b})()`);
  await wait(700);
  out.favRows = await js(`document.querySelectorAll('.bk-favrow').length`);
  out.steps.push({ step: 'fav', count: out.favCount, rows: out.favRows });
  out.favShot = path.join(outDir, '08-fav.png');
  await capture(win, out.favShot);

  // 8) 「我的」页：收藏模块里的书库子区
  await js(`(()=>{const b=[...document.querySelectorAll('.rail-item')].find(x=>x.textContent.includes('我的')); if(b) b.click(); return !!b})()`);
  await wait(900);
  await js(`(()=>{const b=[...document.querySelectorAll('.subtab')].find(x=>x.textContent.includes('收藏')); if(b) b.click(); return !!b})()`);
  await wait(900);
  out.profile = {
    subtab: await js(`(()=>{const b=[...document.querySelectorAll('.subtab')].find(x=>x.textContent.includes('收藏')); return b?b.textContent:''})()`),
    resRows: await js(`document.querySelectorAll('.fav-row').length`),
    hasResTab: await js(`document.body.innerText.includes('资源收藏')`),
  };
  out.profileShot = path.join(outDir, '09-profile-fav.png');
  await capture(win, out.profileShot);

  // 切到「书库收藏」子分页
  await js(`(()=>{const b=[...document.querySelectorAll('.subtab')].find(x=>x.textContent.includes('书库收藏')); if(b) b.click(); return !!b})()`);
  await wait(600);
  out.profile.bookRows = await js(`document.querySelectorAll('.fav-row').length`);
  out.profile.bookTabOn = await js(
    `(()=>{const b=[...document.querySelectorAll('.subtab')].find(x=>x.textContent.includes('书库收藏')); return b?b.classList.contains('on'):false})()`,
  );
  out.profileShot2 = path.join(outDir, '09b-profile-book.png');
  await capture(win, out.profileShot2);
  out.steps.push({ step: 'profile-fav-2', ...out.profile });

  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log('[shot-books]', JSON.stringify(out));
}
module.exports = { seed, run, startStub };
