// 经中继取书（不经过我们服务器）
const https = require('node:https');
const dns = require('node:dns');

dns.setDefaultResultOrder('ipv4first');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function get(url, timeoutMs = 120000, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'user-agent': UA, 'accept-encoding': 'identity' }, timeout: timeoutMs },
      (res) => {
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
          res.resume();
          resolve(get(new URL(res.headers.location, url).toString(), timeoutMs, redirects - 1));
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, buf: Buffer.concat(chunks) }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
  });
}

function decodeGbk(buf) {
  try {
    return new TextDecoder('gbk').decode(buf);
  } catch {
    return Buffer.from(buf).toString('utf8');
  }
}

/** 拉整本 TXT：base 形如 https://xxx.fcapp.run */
async function fetchBookTxt(base, aid) {
  const root = String(base || '').replace(/\/+$/, '');
  if (!root) throw new Error('未配置取书地址');
  const url = `${root}/txt/${aid}?vid=all`;
  let last;
  for (let i = 0; i < 3; i += 1) {
    try {
      const r = await get(url);
      if (r.status !== 200) throw new Error(`中继 HTTP ${r.status}`);
      if (r.buf.length < 500) throw new Error(`正文过短（${r.buf.length} 字节）`);
      return decodeGbk(r.buf);
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
  throw last;
}

module.exports = { fetchBookTxt };
