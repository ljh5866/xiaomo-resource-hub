// 阿里云函数计算（FC）中继：与 Cloudflare 版同一套接口，但跑在国内节点，
// 出口能正常访问 wenku8（香港服务器被 403 时可走这里）。
//
// 触发方式：HTTP 触发器（GET），函数入口 index.handler
// 运行时：Node.js 18 / 20
//
// 路由：
//   /health              → {ok:true}
//   /sitemap             → 全站书目 XML
//   /book/:aid           → 书籍页 HTML（GBK）
//   /toc/:aid            → 目录页 HTML（GBK）
//   /chapter/:aid/:cid   → 章节页 HTML（GBK）
//   /txt/:aid?vid=all|N  → 整本/单卷 TXT（GBK）
const http = require('node:http');
const https = require('node:https');

const UP_WWW = 'https://www.wenku8.net';
const UP_DL = 'https://dl.wenku8.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const dirOf = (aid) => (Number(aid) < 1000 ? '0' : String(aid)[0]);
const okAid = (a) => /^\d{1,8}$/.test(a);

/** 取上游字节（不解码），带重试 */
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
          const next = new URL(res.headers.location, url).toString();
          resolve(fetchBuf(next, referer, redirects - 1));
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

function send(res, status, headers, body) {
  res.writeHead(status, {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,HEAD,OPTIONS',
    ...headers,
  });
  res.end(body);
}

const json = (res, obj, status = 200) =>
  send(res, status, { 'content-type': 'application/json; charset=utf-8' }, JSON.stringify(obj));

exports.handler = async (req, resp, context) => {
  const method = (req.method || 'GET').toUpperCase();
  // 可选：环境变量 RELAY_KEY 设置后，请求必须带 ?key=同一个值
  const expected = process.env.RELAY_KEY;
  if (expected) {
    const url0 = new URL(req.url, 'https://fc.local');
    if (url0.searchParams.get('key') !== expected) {
      return json(resp, { ok: false, message: 'key 不匹配' }, 403);
    }
  }
  if (method === 'OPTIONS') return send(resp, 204, {}, '');
  if (method !== 'GET' && method !== 'HEAD') return json(resp, { ok: false, message: '只支持 GET' }, 405);

  const url = new URL(req.url, 'https://fc.local');
  const parts = url.pathname.replace(/^\/+/, '').split('/');
  const [kind, a, b] = parts;

  try {
    if (kind === 'health' || kind === '') return json(resp, { ok: true, service: 'wenku8-fc-relay' });

    if (kind === 'sitemap') {
      const r = await fetchWithRetry(`${UP_WWW}/sitemap.xml`, `${UP_WWW}/`);
      return send(resp, 200, { 'content-type': 'application/xml; charset=utf-8' }, r.buf);
    }
    if (kind === 'book') {
      if (!okAid(a)) return json(resp, { ok: false, message: 'aid 不合法' }, 400);
      const r = await fetchWithRetry(`${UP_WWW}/book/${a}.htm`, `${UP_WWW}/`);
      return send(resp, 200, { 'content-type': 'text/html; charset=gbk' }, r.buf);
    }
    if (kind === 'toc') {
      if (!okAid(a)) return json(resp, { ok: false, message: 'aid 不合法' }, 400);
      const r = await fetchWithRetry(`${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`, `${UP_WWW}/book/${a}.htm`);
      return send(resp, 200, { 'content-type': 'text/html; charset=gbk' }, r.buf);
    }
    if (kind === 'chapter') {
      if (!okAid(a) || !okAid(b)) return json(resp, { ok: false, message: 'aid/cid 不合法' }, 400);
      const r = await fetchWithRetry(
        `${UP_WWW}/novel/${dirOf(a)}/${a}/${b}.htm`,
        `${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`,
      );
      return send(resp, 200, { 'content-type': 'text/html; charset=gbk' }, r.buf);
    }
    if (kind === 'txt') {
      if (!okAid(a)) return json(resp, { ok: false, message: 'aid 不合法' }, 400);
      const vid = url.searchParams.get('vid') || 'all';
      if (!/^(all|\d{1,8})$/.test(vid)) return json(resp, { ok: false, message: 'vid 不合法' }, 400);
      const r = await fetchWithRetry(`${UP_DL}/packtxt.php?aid=${a}&vid=${vid}&type=gbk`, `${UP_WWW}/book/${a}.htm`);
      return send(resp, 200, { 'content-type': 'text/plain; charset=gbk' }, r.buf);
    }
    return json(resp, { ok: false, message: '未知接口' }, 404);
  } catch (e) {
    return json(resp, { ok: false, message: `中继失败：${e.message}` }, 502);
  }
};
