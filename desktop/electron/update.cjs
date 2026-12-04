// 碧翠丝资源 · 更新模块（检测 / 下载 / 安装）
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { store } = require('./store.cjs');

const APP_VERSION = require('../package.json').version;

function parse(v) {
  return String(v || '0')
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((x) => parseInt(x, 10) || 0);
}

/** 版本比较：a<b 返回 -1，相等 0，a>b 1 */
function cmp(a, b) {
  const A = parse(a);
  const B = parse(b);
  for (let i = 0; i < Math.max(A.length, B.length); i += 1) {
    const x = A[i] || 0;
    const y = B[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function base() {
  const s = store.settings() || {};
  return (s.siteBase || 'https://ttals.com').replace(/\/+$/, '');
}

function request(url, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const go = (target, hops = 0) => {
      if (hops > 5) return reject(new Error('重定向过多'));
      https
        .get(target, { headers: { 'user-agent': `Beatrice/${APP_VERSION}` } }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            return go(new URL(res.headers.location, target).toString(), hops + 1);
          }
          if (res.statusCode !== 200) {
            res.resume();
            return reject(new Error(`HTTP ${res.statusCode}`));
          }
          const total = Number(res.headers['content-length'] || 0);
          let got = 0;
          const chunks = [];
          res.on('data', (c) => {
            got += c.length;
            chunks.push(c);
            if (onProgress) onProgress(got, total);
          });
          res.on('end', () => resolve({ buf: Buffer.concat(chunks), total: got }));
          res.on('error', reject);
        })
        .on('error', reject);
    };
    go(url);
  });
}

const update = {
  version: APP_VERSION,

  /** 拿版本清单 + 判定当前版本处境 */
  async check() {
    const url = `${base()}/api/app/version`;
    const res = await fetch(url, {
      headers: { 'user-agent': `Beatrice/${APP_VERSION}` },
    });
    if (!res.ok) {
      // 带上地址，方便判断是站点没部署、还是客户端连错了地方
      throw new Error(`版本接口 ${res.status}（${url}）`);
    }
    const m = await res.json();

    const cur = APP_VERSION;
    const disabled = Array.isArray(m.disabled) ? m.disabled : [];
    const belowMin = m.min ? cmp(cur, m.min) < 0 : false;
    const isDisabled = disabled.some((v) => cmp(cur, v) === 0);
    const hasNew = m.latest ? cmp(cur, m.latest) < 0 : false;

    return {
      current: cur,
      latest: m.latest || cur,
      min: m.min || '',
      disabled,
      notes: m.notes || [],
      sizeLabel: m.sizeLabel || '',
      urls: m.urls || {},
      /** 强制更新：低于最低支持版本，或当前版本被停用 */
      force: belowMin || isDisabled,
      /** 可选更新：有新版 */
      available: hasNew || belowMin || isDisabled,
      reason: isDisabled ? '此版本已停用' : belowMin ? `此版本已不再支持（最低 ${m.min}）` : '',
    };
  },

  /** 下载安装包到临时目录，返回本地路径；进度通过 onProgress 回调 */
  async download(urls, onProgress) {
    const dir = path.join(require('node:os').tmpdir(), 'beatrice-update');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'beatrice-setup.exe');

    const candidates = [urls && urls.server, urls && urls.github].filter(Boolean).map((u) => {
      if (/^https?:\/\//i.test(u)) return u;
      return `${base()}${u.startsWith('/') ? '' : '/'}${u}`;
    });

    let lastErr = null;
    for (const u of candidates) {
      try {
        const { buf } = await request(u, { onProgress });
        if (buf.length < 1024 * 1024) throw new Error('安装包过小，可能没上传');
        fs.writeFileSync(file, buf);
        return { file, size: buf.length };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('下载失败');
  },

  /** 启动安装包并退出客户端（安装程序会接替完成升级） */
  install(file) {
    if (!file || !fs.existsSync(file)) throw new Error('安装包不存在');
    spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => require('electron').app.quit(), 400);
    return true;
  },
};

module.exports = { update, compareVersions: cmp, APP_VERSION };
