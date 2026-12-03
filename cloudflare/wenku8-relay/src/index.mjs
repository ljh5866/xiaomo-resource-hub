// wenku8 中继 Worker
// 目标：让被源站按 IP 拒绝的服务器/客户端，通过 Cloudflare 边缘访问 wenku8。
// 只做「转发 + 边缘缓存」，不改内容、不解码（GBK 由调用方处理）。
//
// 路由：
//   GET /wk8/health                    → {ok:true}
//   GET /wk8/sitemap                   → 全站书目 XML
//   GET /wk8/book/:aid                 → 书籍页 HTML（GBK）
//   GET /wk8/toc/:aid                  → 目录页 HTML（GBK）
//   GET /wk8/chapter/:aid/:cid         → 章节页 HTML（GBK）
//   GET /wk8/txt/:aid?vid=all|N        → 整本/单卷 TXT（GBK，text/plain）

const UP_WWW = 'https://www.wenku8.net';
const UP_DL = 'https://dl.wenku8.com';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BROWSER_HEADERS = {
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
};

/** 每类资源的边缘缓存时长（秒） */
const TTL = {
  sitemap: 86400,
  book: 21600,
  toc: 21600,
  chapter: 604800,
  txt: 604800,
};

function cors() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,HEAD,OPTIONS',
    'access-control-allow-headers': 'content-type',
  };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...cors() },
  });
}

const dirOf = (aid) => (Number(aid) < 1000 ? '0' : String(aid)[0]);

function okAid(aid) {
  return /^\d{1,8}$/.test(aid);
}

/** 拉上游并把字节原样返回（不解码） */
async function proxy(url, referer, ttl, contentType) {
  const cache = caches.default;
  const cacheKey = new Request(url, { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) {
    const res = new Response(hit.body, hit);
    for (const [k, v] of Object.entries(cors())) res.headers.set(k, v);
    res.headers.set('x-relay-cache', 'HIT');
    return res;
  }

  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const upstream = await fetch(url, {
        headers: { ...BROWSER_HEADERS, referer: referer || `${UP_WWW}/` },
        redirect: 'follow',
        cf: { cacheTtl: 0 },
      });
      if (upstream.status === 429 || upstream.status === 503) {
        lastErr = new Error(`upstream ${upstream.status}`);
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      if (!upstream.ok) {
        return json({ ok: false, message: `源站 HTTP ${upstream.status}` }, 502);
      }
      const buf = await upstream.arrayBuffer();
      const res = new Response(buf, {
        status: 200,
        headers: {
          'content-type': contentType || upstream.headers.get('content-type') || 'application/octet-stream',
          'cache-control': `public, max-age=${ttl}`,
          'x-relay-cache': 'MISS',
          ...cors(),
        },
      });
      // 只缓存成功结果
      await cache.put(cacheKey, res.clone());
      return res;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  return json({ ok: false, message: `中继失败：${lastErr && lastErr.message}` }, 502);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors() });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ ok: false, message: '只支持 GET' }, 405);
    }

    const parts = url.pathname.replace(/^\/+/, '').split('/');
    if (parts[0] !== 'wk8') {
      return json({ ok: false, message: '未知路径，见 /wk8/health' }, 404);
    }

    const [, kind, a, b] = parts;

    if (kind === 'health') {
      return json({ ok: true, service: 'wenku8-relay', time: new Date().toISOString() });
    }

    if (kind === 'sitemap') {
      return proxy(`${UP_WWW}/sitemap.xml`, `${UP_WWW}/`, TTL.sitemap, 'application/xml; charset=utf-8');
    }

    if (kind === 'book') {
      if (!okAid(a)) return json({ ok: false, message: 'aid 不合法' }, 400);
      return proxy(`${UP_WWW}/book/${a}.htm`, `${UP_WWW}/`, TTL.book);
    }

    if (kind === 'toc') {
      if (!okAid(a)) return json({ ok: false, message: 'aid 不合法' }, 400);
      return proxy(`${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`, `${UP_WWW}/book/${a}.htm`, TTL.toc);
    }

    if (kind === 'chapter') {
      if (!okAid(a) || !okAid(b)) return json({ ok: false, message: 'aid/cid 不合法' }, 400);
      return proxy(
        `${UP_WWW}/novel/${dirOf(a)}/${a}/${b}.htm`,
        `${UP_WWW}/novel/${dirOf(a)}/${a}/index.htm`,
        TTL.chapter,
      );
    }

    if (kind === 'txt') {
      if (!okAid(a)) return json({ ok: false, message: 'aid 不合法' }, 400);
      const vid = url.searchParams.get('vid') || 'all';
      if (!/^(all|\d{1,8})$/.test(vid)) return json({ ok: false, message: 'vid 不合法' }, 400);
      const target = `${UP_DL}/packtxt.php?aid=${a}&vid=${vid}&type=gbk`;
      return proxy(target, `${UP_WWW}/book/${a}.htm`, TTL.txt, 'text/plain; charset=gbk');
    }

    return json({ ok: false, message: '未知接口' }, 404);
  },
};
