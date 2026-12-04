// 阿里云函数计算中继（兼容事件函数 / Web 函数 / API 网关事件）
// 路由：/health /sitemap /book/:aid /toc/:aid /chapter/:aid/:cid /txt/:aid?vid=all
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
      if (r.status === 200 && r.buf.length > 0) return r;
      last = new Error(`源站 HTTP ${r.status}（${r.buf.length} 字节）`);
      if (r.status !== 429 && r.status !== 503) throw last;
    } catch (e) {
      last = e;
    }
    await new Promise((res) => setTimeout(res, 700 * (i + 1)));
  }
  throw last;
}

/** 从各种事件形态里抠出 path + query */
function normalizeEvent(event) {
  if (!event) return {};
  if (typeof event === 'string') {
    try {
      return JSON.parse(event);
    } catch {
      return {};
    }
  }
  if (Buffer.isBuffer(event)) {
    try {
      return JSON.parse(event.toString('utf8'));
    } catch {
      return {};
    }
  }
  return event;
}

function extract(event, req) {
  const ev = normalizeEvent(event);
  let path = ev.rawPath || ev.path || ev.url || '';
  let qs = ev.rawQueryString || '';
  const rc = ev.requestContext || {};
  if (!path) path = rc.http?.path || rc.path || '';
  if (!path && ev.headers) path = ev.headers[':path'] || ev.headers['x-forwarded-uri'] || '';
  if (!path && rc.requestPath) path = rc.requestPath;
  if (!qs && rc.http?.queryString) qs = rc.http.queryString;
  if (!qs && ev.queryStringParameters) qs = new URLSearchParams(ev.queryStringParameters).toString();
  if (!qs && ev.queryParameters) qs = new URLSearchParams(ev.queryParameters).toString();
  if (!path && req) {
    path = req.url || '';
    if (req.originalUrl) path = req.originalUrl;
  }
  if (path && path.includes('?')) {
    const [p, q] = path.split('?');
    path = p;
    if (!qs) qs = q;
  }
  if (!path) path = '/';
  return { path, qs };
}

function route(pathname, query) {
  const parts = pathname.replace(/^\/+/, '').split('/');
  const [kind, a, b] = parts;

  if (!kind || kind === 'health') {
    const ev = normalizeEvent(globalThis.__lastEvent);
    let sample = '';
    try {
      sample = JSON.stringify(ev).slice(0, 400);
    } catch {
      sample = String(ev).slice(0, 400);
    }
    return {
      json: {
        ok: true,
        service: 'wenku8-fc-relay',
        path: pathname,
        keys: ev && typeof ev === 'object' ? Object.keys(ev) : [],
        sample,
        time: new Date().toISOString(),
      },
    };
  }
  if (kind === 'sitemap') {
    return { contentType: 'application/xml; charset=utf-8', load: () => fetchWithRetry(`${UP_WWW}/sitemap.xml`, `${UP_WWW}/`) };
  }
  if (kind === 'book') {
    if (!okAid(a)) return { status: 400, json: { ok: false, message: 'aid 不合法' } };
    return { contentType: 'text/html; charset=gbk', load: () => fetchWithRetry(`${UP_WWW}/book/${a}.htm`, `${UP_WWW}/`) };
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
      load: () => fetchWithRetry(`${UP_WWW}/novel/${dirOf(a)}/${a}/${b}.htm`, `${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`),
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
  return { status: 404, json: { ok: false, message: '未知接口', path: pathname } };
}

async function handle(path, qs) {
  const query = Object.fromEntries(new URLSearchParams(qs || '').entries());
  const expected = process.env.RELAY_KEY;
  if (expected && query.key !== expected) return { statusCode: 403, body: 'key mismatch' };

  const r = route(path, query);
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

exports.handler = async (event, context) => {
  globalThis.__lastEvent = event;
  // Web 函数形态：context 是可写响应
  if (context && typeof context.setHeader === 'function') {
    const out = await handle(extract(event, event).path, extract(event, event).qs);
    context.statusCode = out.statusCode;
    if (out.headers) for (const [k, v] of Object.entries(out.headers)) context.setHeader(k, v);
    context.end(out.isBase64Encoded ? Buffer.from(out.body, 'base64') : out.body);
    return;
  }
  const { path, qs } = extract(event, null);
  return handle(path, qs);
};
