// 自检：预置配置 → 用站点账号登录 → 逐页截图 → 真实分享解析 → 本机 Range 下载校验。
// 只在设置了 BEATRICE_SHOT 时启用。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SHARE = process.env.BEATRICE_SHARE || 'https://pan.quark.cn/s/ddc63458e1b7';
const TEST_USER = process.env.BEATRICE_TEST_USER || 'desktop-test@beatrice.local';
const TEST_PASS = process.env.BEATRICE_TEST_PASS || 'Test12345';

function seed(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const store = {
    version: 2,
    session: null,
    settings: {
      threads: 32,
      saveDir: path.join(userDataDir, 'downloads'),
      maxTasks: 3,
      speedLimitKBps: 0,
      retry: 3,
      skipTransfer: true,
      preventSleep: true,
      notify: true,
      theme: process.env.BEATRICE_THEME || 'dark',
      siteBase: process.env.BEATRICE_SITE || 'https://ttals.com',
    },
    accounts: {},
    tasks: [],
  };
  fs.writeFileSync(path.join(userDataDir, 'store.json'), JSON.stringify(store, null, 2), 'utf8');
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 本机 Range 服务器：验证分片下载引擎（不依赖外网） */
function startRangeServer(totalBytes) {
  const payload = crypto.randomBytes(totalBytes);
  const server = require('node:http').createServer((req, res) => {
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      const start = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(Number(m[2]), totalBytes - 1) : totalBytes - 1;
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${totalBytes}`,
        'Accept-Ranges': 'bytes',
      });
      res.end(payload.subarray(start, end + 1));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': totalBytes,
      'Accept-Ranges': 'bytes',
    });
    res.end(payload);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        size: totalBytes,
        sha: crypto.createHash('sha256').update(payload).digest('hex'),
      });
    });
  });
}

async function downloadCheck(win, outDir) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const fixture = await startRangeServer(12 * 1024 * 1024);
  const url = `http://127.0.0.1:${fixture.port}/payload.bin`;
  const added = await js(
    `window.beatrice.dl.addDirect({ url: ${JSON.stringify(url)}, name: 'selftest-payload.bin' })
       .then(function(t){ return JSON.stringify({ok:true,id:t.id}) })
       .catch(function(e){ return JSON.stringify({ok:false,error:String(e.message||e)}) })`,
  );
  console.log('[dl] add', added);
  let taskId = '';
  try {
    taskId = JSON.parse(added).id || '';
  } catch {
    taskId = '';
  }
  let last = null;
  for (let i = 0; i < 60; i += 1) {
    await wait(500);
    const list = JSON.parse(await js('window.beatrice.dl.list().then(function(l){return JSON.stringify(l)})'));
    // 按 id 找自己那条：列表里可能还有别的任务（资源库「软件内下载」创建的）
    last = list.find((t) => t.id === taskId) || list[0] || null;
    if (last && ['done', 'error', 'canceled'].includes(last.status)) break;
  }
  fixture.server.close();
  const filePath = last && last.path;
  let digestOk = false;
  let fileSize = 0;
  if (filePath && fs.existsSync(filePath)) {
    const buf = fs.readFileSync(filePath);
    fileSize = buf.length;
    digestOk = crypto.createHash('sha256').update(buf).digest('hex') === fixture.sha;
  }
  const result = { status: last && last.status, fileSize, expectSize: fixture.size, digestOk, error: last && last.error };
  console.log('[dl] result', JSON.stringify(result));
  fs.writeFileSync(path.join(outDir, 'download-check.json'), JSON.stringify(result, null, 2), 'utf8');
  return result;
}

async function run(win, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const shot = async (name) => {
    // capturePage 在窗口隐藏/最小化时会抛 "Current display surface not available"，
    // 先确保窗口可见再截，失败再重试几次
    let img = null;
    let lastErr = null;
    for (let i = 0; i < 6; i += 1) {
      try {
        if (win.isDestroyed()) throw new Error('窗口已关闭');
        if (win.isMinimized()) win.restore();
        if (!win.isVisible()) win.show();
        win.focus();
        await wait(120);
        img = await win.webContents.capturePage();
        break;
      } catch (e) {
        lastErr = e;
        await wait(350);
      }
    }
    if (!img) throw lastErr || new Error('截图失败');
    fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG());
    console.log('[shot]', name, img.getSize());
  };
  const js = (code) => win.webContents.executeJavaScript(code, true);

  // 1) 登录页
  await wait(1500);
  await shot('01-login');

  // 2) 用站点账号登录（走真实 API），再刷新窗口让 React 拿到用户
  const site = require('./site.cjs').site;
  const account = await site.login({ email: TEST_USER, password: TEST_PASS });
  console.log('[login]', JSON.stringify({ ok: Boolean(account.token), user: account.user && account.user.email }));
  win.reload();
  await wait(2200);

  // 公告弹窗会挡住首屏：先关掉（点 × 即记为已读）
  try {
    await js(`(function(){var b=document.querySelector('.modal .detail-close'); if(b) b.click(); return true})()`);
    await wait(600);
  } catch (e) {
    console.log('[ann-dismiss]', String(e.message || e));
  }
  await shot('02-parse-empty');

  // 3) 逐页（先给测试账号塞一条收藏，验证收藏页真实渲染）
  let seededFav = 0;
  try {
    const res = await fetch(`${site.base()}/api/resources?limit=1`);
    const json = await res.json();
    seededFav = (json.items && json.items[0] && json.items[0].id) || 0;
    if (seededFav) await site.toggleFavorite(seededFav);
  } catch (e) {
    console.log('[fav-seed]', String(e.message || e));
  }

  const pages = [[3, '07-profile']];

  // 资源库（首页）
  await js(`document.querySelectorAll('.rail-item')[0].click(), true`);
  await wait(1800);
  await shot('02-library');

  // 书库（假数据）：列表 → 阅读器（详情 → 阅读 → 透明主题）
  try {
    await js(`document.querySelectorAll('.rail-item')[2].click(), true`);
    await wait(1200);
    await shot('02i-books');
    await require('../scripts/reader-shots.cjs')({ win, outDir, wait, js, shot });
  } catch (e) {
    console.log('[books-shot]', String(e.message || e));
  }

  // 详情页（新）：点第一张卡进去，截一张再返回
  try {
    await js(`(function(){var c=document.querySelector('.res-card'); if(c) c.click(); return true})()`);
    await wait(1600);
    await shot('02h-detail');
    await js(`(function(){var b=document.querySelector('.detail-page .btn.ghost'); if(b) b.click(); return true})()`);
    await wait(900);
  } catch (e) {
    console.log('[detail-shot]', String(e.message || e));
  }

  // 滚动续载 + 页码跳转
  const before = await js(`document.querySelectorAll('.res-card').length`);
  await js(`(function(){var c=document.querySelector('.content'); c.scrollTop=c.scrollHeight; return true})()`);
  await wait(1300);
  const scrollInfo = await js(
    `(function(){var c=document.querySelector('.content');var m=document.querySelector('.main');var s=document.querySelector('.shell');
      var cs=c?getComputedStyle(c):null;
      return JSON.stringify({win:window.innerHeight, shell:s?s.clientHeight:0, main:m?m.clientHeight:0,
        content:c?c.clientHeight:0, scrollH:c?c.scrollHeight:0, top:c?c.scrollTop:0,
        overflow:cs?cs.overflowY:'', minH:cs?cs.minHeight:''})})()`,
  );
  await js(`(function(){var c=document.querySelector('.content'); c.scrollTop=c.scrollHeight; return true})()`);
  await wait(1300);
  const after = await js(`document.querySelectorAll('.res-card').length`);
  const pagerText = await js(
    `(function(){var p=document.querySelector('.pager'); return p ? p.textContent.trim().slice(0,60) : '(no pager)'})()`,
  );
  console.log('[scroll] before', before, 'after', after, '| scrollTop/inner/height:', scrollInfo, '| pager:', pagerText);
  await shot('02c-scrolled');
  const jumped = await js(
    `(function(){var b=[].slice.call(document.querySelectorAll('.pager-num')).filter(function(x){return x.textContent.trim()==='3'})[0]; if(b){b.click(); return true} return false})()`,
  );
  await wait(1600);
  const page3 = await js(`document.querySelectorAll('.res-card').length`);
  const pager3 = await js(
    `(function(){var p=document.querySelector('.pager'); return p ? p.textContent.trim().slice(0,60) : '(none)'})()`,
  );
  console.log('[pager] clicked=', jumped, '| page3 cards', page3, '|', pager3);
  await shot('02d-page3');

  // 分类下的子标签：切到「游戏」→ 应出现 Galgame 等类型标签 → 点一个标签筛选
  await js(
    `(function(){var b=[].slice.call(document.querySelectorAll('.lib-head .btn')).filter(function(x){return /游戏/.test(x.textContent)})[0]; if(b){b.click(); return true} return false})()`,
  );
  await wait(1600);
  const tagInfo = await js(
    `(function(){var chips=document.querySelectorAll('.tag-chip');var names=[];chips.forEach(function(c){names.push(c.textContent.trim())});
      return JSON.stringify({chips:chips.length, first:names.slice(0,4)})})()`,
  );
  console.log('[tags]', tagInfo);
  await shot('02e-tags');
  await js(`(function(){var c=document.querySelectorAll('.tag-chip')[1]; if(c){c.click(); return true} return false})()`);
  await wait(1600);
  const filtered = await js(
    `(function(){return JSON.stringify({cards:document.querySelectorAll('.res-card').length, onChips:document.querySelectorAll('.tag-chip.on').length})})()`,
  );
  console.log('[tags] 点标签后', filtered);
  await shot('02f-tag-filtered');

  // 软件内下载：切「软件」→ 找一条带直链的资源 → 点「软件内下载」，应直接进下载队列
  await js(
    `(function(){var b=[].slice.call(document.querySelectorAll('.lib-head .btn')).filter(function(x){return /软件/.test(x.textContent)})[0]; if(b){b.click(); return true} return false})()`,
  );
  await wait(1600);
  let clickedDl = false;
  for (let i = 0; i < 6 && !clickedDl; i += 1) {
    await js(`(function(){var cs=document.querySelectorAll('.res-card'); if(cs[${i}]) cs[${i}].click(); return true})()`);
    await wait(1300);
    const has = await js(
      `(function(){var m=document.querySelector('.detail-modal'); if(!m) return false;
        return [].slice.call(m.querySelectorAll('.link-row button')).some(function(b){return /软件内下载/.test(b.textContent)})})()`,
    );
    if (has) {
      clickedDl = await js(
        `(function(){var m=document.querySelector('.detail-modal');
          var b=[].slice.call(m.querySelectorAll('.link-row button')).filter(function(x){return /软件内下载/.test(x.textContent)})[0];
          if(b){b.click(); return true} return false})()`,
      );
    } else {
      await js(`(function(){var c=document.querySelector('.detail-close'); if(c) c.click(); return true})()`);
      await wait(400);
    }
  }
  await wait(1500);
  const afterDl = await js(
    `(function(){return JSON.stringify({title:(document.querySelector('.topbar h1')||{}).textContent||'',
      sub:(document.querySelector('.topbar p')||{}).textContent||''})})()`,
  );
  console.log('[dl] 软件内下载 clicked=', clickedDl, '| 当前页', afterDl);
  await shot('02g-inapp-download');

  // 回到第 1 页，找一条「有夸克链接」的资源验证解析联动
  await wait(1600);
  let found = false;
  for (let idx = 0; idx < 8 && !found; idx += 1) {
    await js(
      `(function(){var cs=document.querySelectorAll('.res-card'); if(cs[${idx}]) cs[${idx}].click(); return true})()`,
    );
    await wait(1400);
    const info = await js(
      `(function(){var m=document.querySelector('.detail-modal'); if(!m) return 'none';
        var b=[].slice.call(m.querySelectorAll('.link-row button')).filter(function(x){return /用解析打开/.test(x.textContent)});
        return b.length ? 'has-parse' : 'no-parse'})()`,
    );
    if (info === 'has-parse') {
      found = true;
      await shot('02b-detail');
      await js(
        `(function(){var m=document.querySelector('.detail-modal');
          var b=[].slice.call(m.querySelectorAll('.link-row button')).filter(function(x){return /用解析打开/.test(x.textContent)})[0];
          if(b){b.click(); return true} return false})()`,
      );
      await wait(1000);
      const seededUrl = await js(`(function(){var i=document.querySelector('.content input'); return i? i.value : '(no input)'})()`);
      console.log('[seed] cardIndex', idx, '| 解析页输入框 =', seededUrl);
      await shot('02c-parse-seeded');
    } else {
      await js(`(function(){var m=document.querySelector('.detail-close'); if(m) m.click(); return true})()`);
      await wait(500);
    }
  }
  if (!found) console.log('[seed] 前 8 条都没有夸克链接，跳过联动验证');
  const seeded = await js(
    `(function(){var b=[].slice.call(document.querySelectorAll('.detail-modal .link-row button')).filter(function(x){return /用解析打开/.test(x.textContent)})[0]; if(b){b.click(); return true} return false})()`,
  );
  console.log('[seed] clicked 用解析打开 =', seeded);
  await wait(900);
  const seededUrl = await js(`(function(){var i=document.querySelector('.share-input input,.content input'); return i? i.value : '(no input)'})()`);
  console.log('[seed] 解析页输入框 =', seededUrl);
  await shot('03-parse-seeded');

  // 母分页「下载中心」的三个子分页
  await js(`document.querySelectorAll('.rail-item')[1].click(), true`);
  await wait(450);
  const subpages = [
    [0, '03-parse-empty'],
    [1, '04-pan'],
    [2, '06-downloads-inner'],
  ];
  for (const [i, name] of subpages) {
    await js(`document.querySelectorAll('.subtabs .subtab')[${i}].click(), true`);
    await wait(650);
    await shot(name);
  }

  // 设置的两个子分页（导航：0 资源库 / 1 下载中心 / 2 设置 / 3 我的）
  await js(`document.querySelectorAll('.rail-item')[2].click(), true`);
  await wait(600);
  await shot('08-settings-app');
  await js(`document.querySelectorAll('.subtabs .subtab')[1].click(), true`);
  await wait(500);
  await shot('09-settings-parse');
  await js(`document.querySelectorAll('.subtabs .subtab')[0].click(), true`);
  await wait(400);
  await js(
    `(function(){var b=[].slice.call(document.querySelectorAll('.setting button')).filter(function(x){return /线程/.test(x.textContent)})[0]; if(b) b.click(); return true})()`,
  );
  await wait(450);
  await shot('10-thread-picker');
  await js(
    `(function(){var b=[].slice.call(document.querySelectorAll('.modal button')).filter(function(x){return /取消/.test(x.textContent)})[0]; if(b) b.click(); return true})()`,
  );
  await wait(250);

  for (const [i, name] of pages) {
    await js(`document.querySelectorAll('.rail-item')[${i}].click(), true`);
    await wait(name.includes('favorites') ? 1600 : 600);
    if (name.includes('favorites')) {
      const imgInfo = await js(
        `JSON.stringify([].slice.call(document.querySelectorAll('.grid-cards img')).map(function(i){return {src:i.currentSrc||i.src, w:i.naturalWidth}}))`,
      );
      console.log('[img]', imgInfo);
    }
    await shot(name);
  }

  // 4) 收藏：直接从主进程查站点，验证同一份数据
  try {
    const fav = await site.favorites();
    console.log('[fav]', JSON.stringify({ total: fav.total, first: fav.items && fav.items[0] && fav.items[0].title }));
    fs.writeFileSync(path.join(outDir, 'favorites.json'), JSON.stringify(fav, null, 2), 'utf8');
  } catch (e) {
    console.log('[fav-err]', String(e));
  }

  // 5) 解析真实分享（回到母分页的「解析」子分页）
  await js(`document.querySelectorAll('.rail-item')[1].click(), true`);
  await wait(250);
  await js(`document.querySelectorAll('.subtabs .subtab')[0].click(), true`);
  await wait(350);
  await js(`
    (function(){
      var input = document.querySelector('.searchbar input.input');
      if (!input) return 'no-input';
      var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(SHARE)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return input.value;
    })()
  `);
  await wait(250);
  await js(`
    (function(){
      var btn = [].slice.call(document.querySelectorAll('button')).filter(function(b){return b.textContent.indexOf('开始解析') >= 0})[0];
      if (btn) btn.click();
      return !!btn;
    })()
  `);
  await wait(3500);
  await shot('08-parse-result');

  const summary = await js(`
    JSON.stringify({
      items: document.querySelectorAll('.list .item').length,
      error: (document.querySelector('.error-box') || {}).textContent || '',
      first: (document.querySelector('.list .item .name') || {}).textContent || ''
    })
  `);
  console.log('[summary]', summary);
  fs.writeFileSync(path.join(outDir, 'summary.json'), summary, 'utf8');

  // 7) 登录窗口（不打码，只看界面：状态条 + 内嵌网页 + 两个按钮）
  try {
    const { BrowserWindow } = require('electron');
    await js(`window.beatrice.pan.openLogin('quark').then(function(){return 'opened'})`);
    await wait(1200);
    const win = BrowserWindow.getAllWindows().find((w) => /登录/.test(w.getTitle()));
    if (win) {
      await wait(4500);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, '09-quark-login.png'), img.toPNG());
      console.log('[shot] 09-quark-login', img.getSize());
      win.close();
    } else {
      console.log('[shot] 09-quark-login 窗口未找到');
    }
  } catch (e) {
    console.log('[login-shot-err]', String(e));
  }

  // 8) 下载引擎
  try {
    await downloadCheck(win, outDir);
  } catch (e) {
    console.log('[dl-err]', String(e));
  }

  if (seededFav) {
    try {
      await site.toggleFavorite(seededFav);
    } catch {
      /* ignore */
    }
  }
}

module.exports = { seed, run };
