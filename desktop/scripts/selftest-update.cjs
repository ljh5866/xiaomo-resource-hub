// 版本更新功能自测：真实打线上 /api/app/version + /api/app/download
const { update, compareVersions, APP_VERSION } = require('../electron/update.cjs');

const BASE = 'https://ttals.com';

function judge(cur, m) {
  const disabled = Array.isArray(m.disabled) ? m.disabled : [];
  const belowMin = m.min ? compareVersions(cur, m.min) < 0 : false;
  const isDisabled = disabled.some((v) => compareVersions(cur, v) === 0);
  const hasNew = m.latest ? compareVersions(cur, m.latest) < 0 : false;
  return {
    cur,
    latest: m.latest,
    belowMin,
    isDisabled,
    hasNew,
    force: belowMin || isDisabled,
    available: hasNew || belowMin || isDisabled,
  };
}

(async () => {
  console.log('本地打包版本 APP_VERSION =', APP_VERSION);
  console.log('版本比较:', ['0.1.0<0.1.1', '1.0.0>0.1.1', '1.0.0==1.0.0'].join(' | '),
    compareVersions('0.1.0', '0.1.1'), compareVersions('1.0.0', '0.1.1'), compareVersions('1.0.0', '1.0.0'));

  const chk = await update.check();
  console.log('update.check() =>', JSON.stringify({
    current: chk.current, latest: chk.latest, min: chk.min,
    available: chk.available, force: chk.force, sizeLabel: chk.sizeLabel, urls: chk.urls,
  }));

  const m = await (await fetch(`${BASE}/api/app/version`)).json();
  console.log('线上清单 =>', JSON.stringify({ latest: m.latest, min: m.min, source: m.source, notes: (m.notes || []).length }));

  // 模拟「旧客户端」看到的结果
  for (const cur of ['0.1.0', '0.1.1', '1.0.0']) {
    console.log(`  当客户端是 ${cur}:`, JSON.stringify(judge(cur, m)));
  }

  // 下载地址解析 + 可下载性（HEAD + 前 1KB 实际拉取）
  const server = (chk.urls && chk.urls.server) || '/api/app/download';
  const abs = /^https?:\/\//i.test(server) ? server : `${BASE}${server}`;
  const head = await fetch(abs, { method: 'HEAD' });
  console.log('下载 HEAD =>', head.status, 'length=', head.headers.get('content-length'), 'disp=', head.headers.get('content-disposition'));

  const r = await fetch(abs, { headers: { range: 'bytes=0-1023' } });
  const buf = Buffer.from(await r.arrayBuffer());
  console.log('分段拉取 =>', r.status, 'bytes=', buf.length, 'magic=', buf.subarray(0, 2).toString('hex'), '(4d5a = PE 可执行)');
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
