// 夸克网盘接口：全部走 Electron 的 net.request(session)，
// 登录态由 session 的 cookie jar 自动带上 —— 不需要把 httpOnly 的 __pus 读出来。
const { net } = require('electron');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'quark-cloud-drive/3.23.2 Chrome/112.0.5615.165 Electron/24.1.3.8 Safari/537.36';
const REFERER = 'https://pan.quark.cn/';
const API = 'https://drive-pc.quark.cn';
// 网页版 UA：account/info 用它才会返回昵称（用网盘客户端 UA 会返回 data:{}）
const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.0.0 Safari/537.36';

/**
 * 把网盘页面写下的 cookie 复制一份到 `.quark.cn` 域。
 *
 * 为什么必须做：webview 里登录后，夸克把 `__pus` / `__puus` / `b-user-id` 写成
 * **host-only**（domain=pan.quark.cn）。而业务接口在 `drive-pc.quark.cn`，Chromium 的
 * cookie jar 不会把 host-only 的 cookie 发给另一个子域 → 接口一律回 `31001 require login [guest]`，
 * 表现就是「明明登录了却检测不到 / 取链失败」。
 */
async function normalizeCookieDomain(ses) {
  const all = await ses.cookies.get({});
  const quark = all.filter((c) => String(c.domain || '').includes('quark.cn'));
  let added = 0;
  for (const c of quark) {
    if (String(c.domain || '').startsWith('.')) continue; // 已经是全域，跳过
    try {
      await ses.cookies.set({
        url: 'https://pan.quark.cn/',
        name: c.name,
        value: c.value,
        domain: '.quark.cn',
        path: c.path || '/',
        secure: true,
        httpOnly: Boolean(c.httpOnly),
        sameSite: c.sameSite || 'unspecified',
        ...(c.expirationDate ? { expirationDate: c.expirationDate } : {}),
      });
      added += 1;
    } catch {
      /* 单个失败不影响其它 */
    }
  }
  return added;
}

/** 调一次 drive 的 member 接口：31001 = 游客，其它 = cookie 有效 */
async function memberCall(ses, opts = {}) {
  const res = await http(ses, { url: `${API}/1/clouddrive/member?pr=ucpro&fr=pc`, ...opts });
  let json = null;
  try {
    json = JSON.parse(res.text || '{}');
  } catch {
    json = null;
  }
  const code = json && json.code;
  return { status: res.status, code, loggedIn: code !== 31001 && code !== 401 && res.status < 400, text: res.text };
}

/**
 * 把 session 里所有 *.quark.cn 的 cookie 拼成一个 Cookie 头。
 *
 * 为什么需要它：webview 登录后夸克把 __pus/__puus 写成 host-only（domain=pan.quark.cn），
 * Chromium 不会把它们发给 drive-pc.quark.cn；即使按 .quark.cn 复制一份，也受 SameSite 等属性影响。
 * 实测 net.request **允许手动设置 Cookie 头**，所以直接显式带上最稳。
 */
async function cookieHeader(ses) {
  try {
    const all = await ses.cookies.get({});
    const map = new Map();
    for (const c of all) {
      if (!String(c.domain || '').includes('quark.cn')) continue;
      if (!c.name || map.has(c.name)) continue;
      map.set(c.name, c.value);
    }
    return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  } catch {
    return '';
  }
}

async function http(ses, opts) {
  const {
    url,
    method = 'GET',
    headers = {},
    body = null,
    raw = false,
    explicitCookie = false,
    noCookieHeader = false,
  } = opts;

  let jarCookie = '';
  if (!noCookieHeader && !explicitCookie && !Object.keys(headers).some((k) => k.toLowerCase() === 'cookie')) {
    jarCookie = await cookieHeader(ses);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, v) => {
      if (settled) return;
      settled = true;
      fn(v);
    };
    let req;
    try {
      req = net.request({
        method,
        url,
        session: ses,
        headers: {
          'User-Agent': UA,
          Referer: REFERER,
          Accept: 'application/json, text/plain, */*',
          ...(jarCookie ? { Cookie: jarCookie } : {}),
          ...headers,
        },
        redirect: 'follow',
      });
    } catch (e) {
      return reject(e);
    }
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', (e) => done(reject, e));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        done(resolve, {
          status: res.statusCode,
          headers: res.headers,
          text: buf.toString('utf8'),
          buf,
        });
      });
    });
    req.on('error', (e) => done(reject, e));
    if (body != null) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
    void raw;
  });
}

function failOf(code, message) {
  const tips = {
    41004: '分享已失效或被取消',
    41005: '该分享需要提取码',
    41008: '该分享需要提取码',
    41006: '提取码不对',
    41010: '分享已过期',
    50051: '取链令牌失效，请重新解析',
    23018: '该文件超出账号限制（常见于未登录/非会员的 50MB 上限）',
    31001: '没有拿到登录态，请先在「网盘」页登录夸克',
  };
  const tip = tips[code];
  const tail = [message, code ? `[${code}]` : ''].filter(Boolean).join(' ');
  return new Error(tip ? `${tip}（${tail}）` : tail || '夸克接口返回未知错误');
}

async function call(ses, path, { method, query = {}, body = null } = {}) {
  const qs = new URLSearchParams({ pr: 'ucpro', fr: 'pc', ...query }).toString();
  const res = await http(ses, {
    url: `${API}${path}?${qs}`,
    method: method || (body ? 'POST' : 'GET'),
    headers: body ? { 'Content-Type': 'application/json;charset=UTF-8', Origin: 'https://pan.quark.cn' } : {},
    body,
  });
  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new Error(`夸克返回了非 JSON（HTTP ${res.status}）`);
  }
  const code = json.code ?? json.status ?? 0;
  if (code !== 0 && code !== 200) throw failOf(code, json.message);
  return json.data ?? {};
}

function parseShareLink(input) {
  const s = String(input || '').trim();
  if (!s) throw new Error('请粘贴分享链接');
  const lower = s.toLowerCase();
  if (!lower.includes('quark')) {
    if (/^[A-Za-z0-9]{8,}$/.test(s)) return { pwdId: s, passcode: '' };
    throw new Error('当前只支持夸克分享链接（https://pan.quark.cn/s/…）');
  }
  const i = s.indexOf('/s/');
  if (i < 0) throw new Error('链接里找不到 /s/ 段');
  const pwdId = (s.slice(i + 3).match(/^[A-Za-z0-9]+/) || [''])[0];
  if (!pwdId) throw new Error('链接里没解析出分享 id');
  let passcode = '';
  const m = lower.match(/pwd=([a-z0-9]+)/);
  if (m) passcode = m[1];
  return { pwdId, passcode };
}

async function token(ses, pwdId, passcode) {
  const data = await call(ses, '/1/clouddrive/share/sharepage/token', {
    body: { pwd_id: pwdId, passcode: passcode || '' },
  });
  if (!data.stoken) throw new Error('没拿到 stoken（分享多半已失效）');
  return data.stoken;
}

async function detail(ses, pwdId, stoken, pdirFid = '0') {
  const data = await call(ses, '/1/clouddrive/share/sharepage/detail', {
    query: {
      pwd_id: pwdId,
      stoken,
      pdir_fid: pdirFid,
      force: '0',
      _page: '1',
      _size: '200',
      _fetch_banner: '0',
      _fetch_share: '0',
      _fetch_total: '1',
      _sort: 'file_type:asc,updated_at:desc',
    },
  });
  const list = (data.list || []).map((f) => ({
    fid: String(f.fid),
    name: String(f.file_name || '(未命名)'),
    size: Number(f.size || 0),
    isDir: Boolean(f.dir),
    token: f.share_fid_token || '',
    updatedAt: Number(f.updated_at || 0),
  }));
  const meta = data.metadata || {};
  const share = data.share || {};
  return {
    files: list,
    total: Number(meta._total || list.length),
    title: share.title || meta.title || (share.first_file && share.first_file.file_name) || null,
  };
}

/** 免转存：直接用分享凭证取直链（云析同款，账号态才不会被 23018 拦） */
async function directFromShare(ses, pwdId, stoken, file) {
  const data = await call(ses, '/1/clouddrive/file/download', {
    method: 'POST',
    query: { sys: 'win32', ve: '3.23.2' },
    body: {
      fids: [file.fid],
      fids_token: [file.token || ''],
      pwd_id: pwdId,
      stoken,
      speedup_session: '',
      token: '',
    },
  });
  const rows = Array.isArray(data) ? data : data.list || [];
  const row = rows[0];
  if (!row || !row.download_url) throw new Error('夸克没返回下载地址');
  return { url: row.download_url, name: row.file_name || file.name, size: Number(row.size || file.size || 0) };
}

async function saveToMine(ses, pwdId, stoken, file) {
  const task = await call(ses, '/1/clouddrive/share/sharepage/save', {
    body: {
      fid_list: [file.fid],
      fid_token_list: [file.token || ''],
      to_pdir_fid: '0',
      pwd_id: pwdId,
      stoken,
      pdir_fid: '0',
      scene: 'link',
    },
  });
  const taskId = String(task.task_id || '');
  if (!taskId) throw new Error('转存没有拿到 task_id');
  for (let i = 0; i < 15; i += 1) {
    await new Promise((r) => setTimeout(r, 400));
    const t = await call(ses, '/1/clouddrive/task', { query: { task_id: taskId, retry_index: String(i) } });
    if (Number(t.status) === 2) {
      const fid = t.save_as && t.save_as.save_as_top_fids && t.save_as.save_as_top_fids[0];
      if (!fid) throw new Error('转存完成但没返回文件 id');
      return String(fid);
    }
  }
  throw new Error('转存超时（夸克侧排队太久）');
}

async function directByFids(ses, fids) {
  const data = await call(ses, '/1/clouddrive/file/download', {
    method: 'POST',
    query: { sys: 'win32', ve: '3.23.2' },
    body: { fids },
  });
  const rows = Array.isArray(data) ? data : data.list || [];
  const row = rows[0];
  if (!row || !row.download_url) throw new Error('夸克没返回下载地址');
  return { url: row.download_url, name: row.file_name || '', size: Number(row.size || 0) };
}

/** 转存兜底路线 */
async function directAfterSave(ses, pwdId, stoken, file) {
  const savedFid = await saveToMine(ses, pwdId, stoken, file);
  const d = await directByFids(ses, [savedFid]);
  return { url: d.url, name: d.name || file.name, size: d.size || file.size };
}

async function accountInfo(ses) {
  const res = await http(ses, { url: 'https://pan.quark.cn/account/info?fr=pc&platform=pc' });
  try {
    const json = JSON.parse(res.text);
    return { nickname: (json.data && json.data.nickname) || '', raw: json.data || {} };
  } catch {
    return { nickname: '', raw: {} };
  }
}

async function cookieString(ses) {
  const all = await ses.cookies.get({});
  const picked = all.filter((c) => String(c.domain || '').includes('quark'));
  return {
    cookie: picked.map((c) => `${c.name}=${c.value}`).join('; '),
    count: picked.length,
    names: picked.map((c) => c.name),
  };
}

/**
 * 登录态探测。
 *
 * 关键：不能只查 account/info —— 扫码后夸克还需要「访问一次首页」把业务 cookie 补发下来
 * （__puus 等），否则 account/info 会返回 {success:true,data:{}}，表现为「扫码成功但检测不到」。
 * 网站侧也是这么做的（先 GET 首页，再 account/info）。
 *
 * 三条探测按顺序，任一成功即判定已登录，并把每一步的结果放进 attempts 供界面诊断。
 */
async function accountProbe(ses) {
  const attempts = [];

  // 0) 读出 jar 里的 quark cookie，拼成显式 Cookie 头（后面的请求都会带）
  const header = await cookieHeader(ses);
  const names = header
    ? header.split(';').map((s) => s.split('=')[0].trim()).filter(Boolean)
    : [];
  attempts.push({ step: 'jar', count: names.length, hasPus: names.includes('__pus') || names.includes('__puus') });

  // 1) 预热：拿首页，让夸克补发业务 cookie
  try {
    const home = await http(ses, { url: 'https://pan.quark.cn/', headers: { accept: 'text/html' } });
    attempts.push({ step: 'home', status: home.status });
  } catch (e) {
    attempts.push({ step: 'home', error: String((e && e.message) || e) });
  }

  // 2) 昵称：必须用网页 UA，否则服务端返回 data:{}
  let nickname = '';
  let status = 0;
  let bodySnippet = '';
  try {
    const res = await http(ses, {
      url: 'https://pan.quark.cn/account/info?fr=pc&platform=pc',
      headers: { 'User-Agent': WEB_UA },
    });
    status = res.status;
    bodySnippet = String(res.text || '').slice(0, 240);
    let json = null;
    try {
      json = JSON.parse(res.text || '{}');
    } catch {
      json = null;
    }
    nickname = (json && json.data && (json.data.nickname || json.data.name)) || '';
    attempts.push({
      step: 'account/info',
      status,
      dataKeys: Object.keys((json && json.data) || {}),
      code: json && json.code,
    });
  } catch (e) {
    attempts.push({ step: 'account/info', error: String((e && e.message) || e) });
  }

  // 3) 兜底：drive member。31001 = 未登录，其它 = cookie 有效
  let member = null;
  try {
    member = await memberCall(ses);
    attempts.push({ step: 'member', status: member.status, code: member.code });
    if (!nickname && member.loggedIn) {
      try {
        const json = JSON.parse(member.text || '{}');
        const d = (json && json.data) || {};
        nickname = d.nickname || d.member_nickname || d.nick_name || '已登录（未取到昵称）';
      } catch {
        nickname = '已登录（未取到昵称）';
      }
      if (!bodySnippet) bodySnippet = String(member.text || '').slice(0, 240);
      if (!status) status = member.status;
    }
  } catch (e) {
    attempts.push({ step: 'member', error: String((e && e.message) || e) });
  }

  const ck = await cookieString(ses);
  const domains = [...new Set((await ses.cookies.get({})).map((c) => c.domain))];
  return {
    ok: Boolean(nickname),
    nickname,
    status,
    bodySnippet,
    cookieCount: ck.count,
    cookieNames: ck.names,
    hasPus: ck.names.includes('__pus') || ck.names.includes('__puus'),
    domains,
    attempts,
    checkedAt: Date.now(),
  };
}

/** 轻量探测：只问一次 drive 接口，用于登录窗口的 2.5 秒轮询（不拉首页，省流量） */
async function quickState(ses) {
  try {
    const m = await memberCall(ses);
    const header = await cookieHeader(ses);
    return {
      loggedIn: m.loggedIn,
      code: m.code,
      status: m.status,
      cookieCount: header ? header.split(';').length : 0,
    };
  } catch (e) {
    return { loggedIn: false, code: null, status: 0, cookieCount: 0, error: String((e && e.message) || e) };
  }
}

/** 把用户粘贴的 cookie 拆成 name/value 对（容忍 "Cookie:" 前缀和换行） */
function parseCookiePairs(raw) {
  const out = [];
  for (const part of String(raw || '').split(/[;\n]/)) {
    const item = part.trim().replace(/^cookie\s*:/i, '');
    if (!item) continue;
    const eq = item.indexOf('=');
    if (eq <= 0) continue;
    const name = item.slice(0, eq).trim();
    const value = item.slice(eq + 1).trim();
    if (!name || /[\s"']/.test(name)) continue;
    out.push({ name, value });
  }
  return out;
}

/** 把 name/value 写进 session 的 cookie jar（domain=.quark.cn，覆盖 pan / drive-pc） */
async function setCookies(ses, pairs) {
  let n = 0;
  for (const { name, value } of pairs) {
    try {
      await ses.cookies.set({
        url: 'https://pan.quark.cn/',
        name,
        value,
        domain: '.quark.cn',
        path: '/',
        secure: true,
      });
      n += 1;
    } catch {
      /* 单个 cookie 写失败不影响其它 */
    }
  }
  return n;
}

/**
 * 自检：同一套 cookie，分别用「只靠 jar」和「显式 Cookie 头」各问一次 member。
 * 用来确认 31001 到底是 cookie 没送到（header 版应该能过），还是 cookie 本身无效（两个都过不去）。
 */
async function selfCheck(ses) {
  const header = await cookieHeader(ses);
  const names = header ? header.split(';').map((s) => s.split('=')[0].trim()).filter(Boolean) : [];
  const domains = [...new Set((await ses.cookies.get({})).map((c) => String(c.domain)))];

  const jarOnly = await memberCall(ses, { noCookieHeader: true }).catch((e) => ({ error: String(e.message || e) }));
  const withHeader = await memberCall(ses).catch((e) => ({ error: String(e.message || e) }));

  return {
    cookieCount: names.length,
    hasPus: names.includes('__pus'),
    hasPuus: names.includes('__puus'),
    domains,
    jarOnly: { status: jarOnly.status, code: jarOnly.code, loggedIn: Boolean(jarOnly.loggedIn) },
    withHeader: { status: withHeader.status, code: withHeader.code, loggedIn: Boolean(withHeader.loggedIn) },
    verdict: withHeader.loggedIn
      ? 'PASS：显式 Cookie 头可用（登录态有效）'
      : jarOnly.loggedIn
        ? 'PASS：jar 可用（显式头反而多余）'
        : 'FAIL：两种方式都 31001，说明 cookie 本身不被 drive 认可',
    checkedAt: Date.now(),
  };
}

module.exports = {
  UA,
  WEB_UA,
  REFERER,
  http,
  cookieHeader,
  selfCheck,
  normalizeCookieDomain,
  memberCall,
  parseShareLink,
  token,
  detail,
  directFromShare,
  directAfterSave,
  accountInfo,
  accountProbe,
  quickState,
  cookieString,
  parseCookiePairs,
  setCookies,
};
