// 打包版端到端自测：走 CDP 在渲染进程里直接调 IPC，验证 1.0.0 的主要链路
const port = process.argv[2] || '9335';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  const r = await fetch(`http://127.0.0.1:${port}/json/list`);
  return r.json();
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const ready = new Promise((r) => ws.addEventListener('open', r));
  return {
    ready,
    eval: async (expression) => {
      await ready;
      const mid = ++id;
      ws.send(
        JSON.stringify({
          id: mid,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
      const res = await new Promise((r) => pending.set(mid, r));
      if (res.result && res.result.exceptionDetails) {
        throw new Error(res.result.exceptionDetails.text + ' ' + (res.result.exceptionDetails.exception?.description || ''));
      }
      return res.result && res.result.result ? res.result.result.value : null;
    },
    close: () => ws.close(),
  };
}

(async () => {
  const list = await targets();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('没有页面');
  const c = connect(page.webSocketDebuggerUrl);
  await c.ready;

  const out = await c.eval(`(async () => {
    const r = {};
    try { r.hasIcon = !!document.querySelector('.rail-brand img'); } catch (e) { r.iconErr = String(e); }
    try { r.version = (await window.beatrice.bootstrap()).settings ? 'ok' : 'ok'; } catch (e) { r.bootErr = String(e && e.message); }
    try { const s = await window.beatrice.manga.search('one piece', 0); r.mdxSearch = s.items.length; r.mdxId = s.items[0] && s.items[0].id; } catch (e) { r.mdxErr = String(e && e.message); }
    try { const s = await window.beatrice.pill.search('one piece'); r.pillSearch = s.items.length; r.pillId = s.items[0] && s.items[0].id; } catch (e) { r.pillErr = String(e && e.message); }
    try { const c4 = await window.beatrice.c4.search('海贼王', 0); r.c4Search = c4.items.length; } catch (e) { r.c4Err = String(e && e.message); }
    try { const rv = await window.beatrice.manga.resolve('晚安布布'); r.resolve = rv.ro || rv.en || ''; } catch (e) { r.resolveErr = String(e && e.message); }
    return r;
  })()`);
  console.log('基础链路:', JSON.stringify(out));

  if (out.pillId) {
    const d = await c.eval(`window.beatrice.pill.detail(${JSON.stringify(out.pillId)}).then(d=>({title:d.title,chapters:d.chapters.length}))`);
    console.log('MangaPill 详情:', JSON.stringify(d));
    const pg = await c.eval(`window.beatrice.pill.pages(${JSON.stringify((await c.eval(`window.beatrice.pill.detail(${JSON.stringify(out.pillId)}).then(d=>d.chapters[0].id)`)) )}).then(p=>({pages:p.pages.length}))`);
    console.log('MangaPill 图片:', JSON.stringify(pg));
  }

  const fav = await c.eval(`window.beatrice.mangaFav.toggle('test:selftest', {source:'mdx', id:'selftest', title:'自测条目', cover:''}).then(r=>({fav:r.fav, n:r.list.length}))`);
  console.log('漫画收藏写入:', JSON.stringify(fav));
  const unfav = await c.eval(`window.beatrice.mangaFav.toggle('test:selftest', {source:'mdx', id:'selftest', title:'自测条目', cover:''}).then(r=>({fav:r.fav, n:r.list.length}))`);
  console.log('漫画收藏移除:', JSON.stringify(unfav));

  if (out.pillId) {
    const before = (await targets()).length;
    await c.eval(`window.beatrice.win.openReader('pill', ${JSON.stringify(out.pillId)}, 0)`);
    await sleep(5000);
    const after = await targets();
    console.log('阅读窗口:', before, '->', after.length, after.map((t) => t.url.split('/').pop()).join(' | '));
    const rw = after.find((t) => t.url.includes('#reader'));
    if (rw) {
      const rc = connect(rw.webSocketDebuggerUrl);
      await rc.ready;
      await sleep(2500);
      const info = await rc.eval(`({title: document.title, imgs: document.images.length, text: document.body.innerText.slice(0,80)})`);
      console.log('阅读窗口内容:', JSON.stringify(info));
      rc.close();
    }
  }

  c.close();
  process.exit(0);
})().catch((e) => {
  console.error('SELFTEST FAIL', e.message);
  process.exit(1);
});
