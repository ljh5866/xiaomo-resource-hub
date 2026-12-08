// 站点 API 客户端：桌面端的账号、收藏都来自 ttals.com（同一个 users 表）。
// 令牌是 Bearer token（网站 /api/desktop/* 签发），不用 cookie。
// 走 Electron 的 net.request（defaultSession），这样「网络设置 → 走系统代理」对它也生效。
const { net } = require('electron');
const { store } = require('./store.cjs');

function base() {
  const env = process.env.BEATRICE_SITE;
  if (env) return env.replace(/\/+$/, '');
  const v = store.settings().siteBase || 'https://ttals.com';
  return String(v).replace(/\/+$/, '');
}

function request(method, url, headers, payload, timeout) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, v) => {
      if (settled) return;
      settled = true;
      fn(v);
    };
    let req;
    try {
      req = net.request({ method, url, headers, redirect: 'follow' });
    } catch (e) {
      return finish(reject, e);
    }
    const timer = setTimeout(() => {
      try {
        req.abort();
      } catch {
        /* ignore */
      }
      finish(reject, new Error('连接站点超时，请检查网络、站点地址或「网络设置」'));
    }, timeout);
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearTimeout(timer);
        finish(resolve, { status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', (e) => {
        clearTimeout(timer);
        finish(reject, e);
      });
    });
    req.on('error', (e) => {
      clearTimeout(timer);
      finish(reject, e);
    });
    if (payload !== undefined) req.write(JSON.stringify(payload));
    req.end();
  });
}

async function call(pathname, { method = 'GET', body, token, timeout = 15000 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await request(method, base() + pathname, headers, body, timeout);
  let json = {};
  try {
    json = JSON.parse(res.text);
  } catch {
    json = {};
  }
  if (res.status < 200 || res.status >= 300 || json.ok === false) {
    const err = new Error(json.message || `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    err.needLogin = Boolean(json.needLogin) || res.status === 401;
    // 令牌失效（改密码 / 后台吊销 / 过期）：清掉本地会话，广播给渲染层强制回登录页
    if (err.needLogin) {
      try {
        store.clearSession();
      } catch {
        /* ignore */
      }
      if (typeof global.__beatriceAuthExpired === 'function') {
        global.__beatriceAuthExpired(err.message);
      }
    }
    throw err;
  }
  return json;
}

/** 登录/注册成功后统一落盘 */
function remember(payload) {
  if (payload && payload.token && payload.user) {
    store.setSession({ token: payload.token, user: payload.user });
  }
  return payload;
}

const site = {
  base,
  health: () => call('/api/health'),

  sendCode(email, purpose) {
    return call('/api/desktop/code', { method: 'POST', body: { email, purpose } });
  },

  async login({ email, password }) {
    const r = await call('/api/desktop/login', { method: 'POST', body: { email, password } });
    return remember(r);
  },

  async loginCode({ email, code }) {
    const r = await call('/api/desktop/login-code', { method: 'POST', body: { email, code } });
    return remember(r);
  },

  async register({ email, password, code, name }) {
    const r = await call('/api/desktop/register', { method: 'POST', body: { email, password, code, name } });
    return remember(r);
  },

  /** 校验并刷新当前用户；离线时保留缓存 */
  async me() {
    const token = store.token();
    if (!token) return null;
    try {
      const r = await call('/api/desktop/me', { token });
      store.patchUser(r.user);
      return r.user;
    } catch (e) {
      if (e.needLogin) {
        store.clearSession();
        return null;
      }
      // 网络问题：继续用缓存的用户信息
      return store.currentUser();
    }
  },

  /** 上传头像（dataURL）：服务器裁成 256 WebP，返回新地址，同时刷新本地缓存的用户 */
  async uploadAvatar(dataUrl) {
    const r = await call('/api/desktop/avatar', {
      method: 'POST',
      token: store.token(),
      body: { dataUrl },
      timeout: 30000,
    });
    if (r && r.avatarUrl) store.patchUser({ avatarUrl: r.avatarUrl });
    return r;
  },

  /** 公告（公开接口，不需要登录） */
  async announcements() {
    return call('/api/app/announcements', { timeout: 10000 });
  },

  async changePassword({ oldPassword, newPassword }) {
    const r = await call('/api/desktop/password', {
      method: 'POST',
      token: store.token(),
      body: { oldPassword, newPassword },
    });
    if (r.token) {
      store.setSession({ token: r.token, user: store.currentUser() });
    }
    return r;
  },

  async favorites() {
    return call('/api/desktop/favorites', { token: store.token() });
  },

  async toggleFavorite(id) {
    return call('/api/desktop/favorites', { method: 'POST', token: store.token(), body: { id } });
  },

  /** 资源库列表（公开，不需要登录） */
  resources({ q = '', category = 'all', tag = '', offset = 0, limit = 24 } = {}) {
    const sp = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    if (q) sp.set('q', q);
    if (category && category !== 'all') sp.set('category', category);
    if (tag) sp.set('tag', tag);
    return call(`/api/desktop/resources?${sp.toString()}`);
  },

  /** 分类下的子标签（游戏名 / 类型 / 软件分类 / 端类型） */
  tags(category) {
    if (!category || category === 'all') return Promise.resolve({ ok: true, tags: [] });
    return call(`/api/desktop/tags?category=${encodeURIComponent(category)}`);
  },

  /** 资源详情 + 网盘链接（公开） */
  resource(slug) {
    return call(`/api/desktop/resource?slug=${encodeURIComponent(slug)}`);
  },
};

module.exports = { site, call };
