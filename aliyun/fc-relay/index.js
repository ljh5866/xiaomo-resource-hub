// 阿里云函数计算中继（兼容两种触发器形态）
//   - 事件函数 + HTTP 触发器：handler(event, context) → {statusCode, headers, body(base64)}
//   - Web 函数（HTTP 函数）：handler(req, resp) → 直接写响应
// 路由：
//   /health · /sitemap · /book/:aid · /toc/:aid · /chapter/:aid/:cid · /txt/:aid?vid=all
const https = require('node:https');

const UP_WWW = 'https://www.wenku8.net';
const UP_DL = 'https://dl.wenku8.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const dirOf = (a) => (Number(a) < 1000 ? '0' : String(a)[0]);
const okAid = (a) => /^\d{1,8}$/.test(a || '');

function fetchBuf(url, referer, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'user-agent': UA,
          accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          'accept-language': 'zh-CN,zh;q=0.9',
          referer: referer || `${UP_WWW}/`,
          'accept-encoding': 'identity',
        },
        timeout: 30000,
      },
      (res) => {
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
          res.resume();
          resolve(fetchBuf(new URL(res.headers.location, url).toString(), referer, redirects - 1));
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('上游超时')));
    req.on('error', reject);
  });
}

async function fetchWithRetry(url, referer) {
  let last;
  for (let i = 0; i < 3; i += 1) {
    try {
      const r = await fetchBuf(url, referer);
      if (r.status === 200) return r;
      last = new Error(`源站 HTTP ${r.status}`);
      if (r.status !== 429 && r.status !== 503) throw last;
    } catch (e) {
      last = e;
    }
    await new Promise((res) => setTimeout(res, 700 * (i + 1)));
  }
  throw last;
}

/** 解析路由 → { contentType, loader } */
function route(pathname, query) {
  const parts = pathname.replace(/^\/+/, '').split('/');
  const [kind, a, b] = parts;

  if (!kind || kind === 'health') {
    return { json: { ok: true, service: 'wenku8-fc-relay', time: new Date().toISOString() } };
  }
  if (kind === 'sitemap') {
    return {
      contentType: 'application/xml; charset=utf-8',
      load: () => fetchWithRetry(`${UP_WWW}/sitemap.xml`, `${UP_WWW}/`),
    };
  }
  if (kind === 'book') {
    if (!okAid(a)) return { status: 400, json: { ok: false, message: 'aid 不合法' } };
    return {
      contentType: 'text/html; charset=gbk',
      load: () => fetchWithRetry(`${UP_WWW}/book/${a}.htm`, `${UP_WWW}/`),
    };
  }
  if (kind === 'toc') {
    if (!okAid(a)) return { status: 400, json: { ok: false, message: 'aid 不合法' } };
    return {
      contentType: 'text/html; charset=gbk',
      load: () => fetchWithRetry(`${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`, `${UP_WWW}/book/${a}.htm`),
    };
  }
  if (kind === 'chapter') {
    if (!okAid(a) || !okAid(b)) return { status: 400, json: { ok: false, message: 'aid/cid 不合法' } };
    return {
      contentType: 'text/html; charset=gbk',
      load: () =>
        fetchWithRetry(`${UP_WWW}/novel/${dirOf(a)}/${a}/${b}.htm`, `${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`),
    };
  }
  if (kind === 'txt') {
    if (!okAid(a)) return { status: 400, json: { ok: false, message: 'aid 不合法' } };
    const vid = (query && query.vid) || 'all';
    if (!/^(all|\d{1,8})$/.test(vid)) return { status: 400, json: { ok: false, message: 'vid 不合法' } };
    return {
      contentType: 'text/plain; charset=gbk',
      load: () => fetchWithRetry(`${UP_DL}/packtxt.php?aid=${a}&vid=${vid}&type=gbk`, `${UP_WWW}/book/${a}.htm`),
    };
  }
  return { status: 404, json: { ok: false, message: '未知接口' } };
}

async function handle(urlStr) {
  const url = new URL(urlStr, 'https://fc.local');
  const expected = process.env.RELAY_KEY;
  if (expected && url.searchParams.get('key') !== expected) {
    return { statusCode: 403, body: 'key mismatch' };
  }
  const r = route(url.pathname, Object.fromEntries(url.searchParams.entries()));
  if (r.json) {
    return {
      statusCode: r.status || 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' },
      body: JSON.stringify(r.json),
    };
  }
  try {
    const up = await r.load();
    return {
      statusCode: 200,
      headers: { 'content-type': r.contentType, 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' },
      body: up.buf.toString('base64'),
      isBase64Encoded: true,
    };
  } catch (e) {
    return {
      statusCode: 502,
      headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' },
      body: JSON.stringify({ ok: false, message: `中继失败：${e.message}` }),
    };
  }
}

/** 事件函数（HTTP 触发器）入口 */
exports.handler = async (event, context) => {
  // Web 函数形态：第二个参数是可写响应
  if (context && typeof context.setHeader === 'function') {
    const req = event;
    const resp = context;
    const out = await handle(req.url || '/');
    resp.setHeader('content-type', out.headers ? out.headers['content-type'] : 'text/plain');
    resp.setHeader('access-control-allow-origin', '*');
    resp.statusCode = out.statusCode;
    resp.end(out.isBase64Encoded ? Buffer.from(out.body, 'base64') : out.body);
    return;
  }

  const origin = event.requestContext?.domainName
    ? `https://${event.requestContext.domainName}`
    : 'https://fc.local';
  const path = event.rawPath || event.path || '/';
  const qs = event.rawQueryString || (event.queryStringParameters ? new URLSearchParams(event.queryStringParameters).toString() : '');
  return handle(`${origin}${path}${qs ? `?${qs}` : ''}`);
};
