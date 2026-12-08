// 碧翠丝资源 · 频道模块客户端（社区 + 单公共群聊）
// 所有请求都带站点 Bearer token；SSE 走 fetch 流式读取，断线指数退避重连。
const { call } = require('./site.cjs');
const { store } = require('./store.cjs');

const enc = (s) => encodeURIComponent(s);

function token() {
  return store.token();
}

async function api(pathname, { method = 'GET', body } = {}) {
  const t = token();
  if (!t) {
    const err = new Error('请先登录');
    err.needLogin = true;
    throw err;
  }
  return call(pathname, { method, body, token: t });
}

const channel = {
  // ── 社区 ──
  posts(sort = 'latest', cursor = 0) {
    return api(`/api/channel/posts?sort=${enc(sort)}&cursor=${cursor || 0}`);
  },
  createPost(payload) {
    return api('/api/channel/posts', { method: 'POST', body: payload });
  },
  post(id) {
    return api(`/api/channel/posts/${id}`);
  },
  editPost(id, payload) {
    return api(`/api/channel/posts/${id}`, { method: 'PATCH', body: payload });
  },
  removePost(id) {
    return api(`/api/channel/posts/${id}`, { method: 'DELETE' });
  },
  like(id) {
    return api(`/api/channel/posts/${id}/like`, { method: 'POST' });
  },
  comments(id) {
    return api(`/api/channel/posts/${id}/comments`);
  },
  comment(id, content) {
    return api(`/api/channel/posts/${id}/comments`, { method: 'POST', body: { content } });
  },

  // ── 群聊 ──
  group() {
    return api('/api/channel/group');
  },
  messages(before = 0, limit = 50) {
    return api(`/api/channel/messages?before=${before || 0}&limit=${limit}`);
  },
  send(content) {
    return api('/api/channel/messages', { method: 'POST', body: { content } });
  },

  /** 发图片消息（url 来自 uploadImage） */
  sendImage(payload, caption) {
    return api('/api/channel/messages', {
      method: 'POST',
      body: { type: 'image', payload, content: caption || '' },
    });
  },

  /**
   * 上传图片（multipart），返回 { url, size, type }
   * @param {Buffer} buf
   * @param {string} mime
   */
  async uploadImage(buf, mime) {
    const t = token();
    if (!t) {
      const err = new Error('请先登录');
      err.needLogin = true;
      throw err;
    }
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mime }), `sticker.${mime.split('/')[1] || 'png'}`);
    const res = await fetch(`${base()}/api/channel/upload`, {
      method: 'POST',
      headers: { authorization: `Bearer ${t}` },
      body: form,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || json.message || `上传失败（HTTP ${res.status}）`);
    }
    return { url: json.url, size: json.size, type: json.type };
  },
};

// ── SSE ──
let streamCtl = null;
let lastId = 0;
let retry = 0;

function base() {
  const s = store.settings() || {};
  return (s.siteBase || 'https://ttals.com').replace(/\/+$/, '');
}

function stopStream() {
  if (streamCtl) {
    try {
      streamCtl.abort();
    } catch {
      /* ignore */
    }
    streamCtl = null;
  }
}

/**
 * 开始接收实时消息
 * @param {(evt: {type: string, data?: unknown}) => void} onEvent
 */
function startStream(onEvent) {
  stopStream();
  const ac = new AbortController();
  streamCtl = ac;

  const run = async () => {
    while (streamCtl === ac) {
      try {
        const t = token();
        if (!t) throw new Error('请先登录');
        const res = await fetch(`${base()}/api/channel/stream?since=${lastId}`, {
          headers: { authorization: `Bearer ${t}`, accept: 'text/event-stream' },
          signal: ac.signal,
        });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

        retry = 0;
        onEvent({ type: 'open' });
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const raw = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            if (!raw || raw.startsWith(':')) continue;
            let id = 0;
            let event = 'message';
            const dataLines = [];
            for (const line of raw.split('\n')) {
              if (line.startsWith('id:')) id = Number(line.slice(3).trim()) || 0;
              else if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            if (id) lastId = Math.max(lastId, id);
            let data = null;
            try {
              data = dataLines.length ? JSON.parse(dataLines.join('\n')) : null;
            } catch {
              data = null;
            }
            onEvent({ type: event, data });
          }
        }
      } catch (e) {
        if (ac.signal.aborted) return;
        onEvent({ type: 'error', data: String((e && e.message) || e) });
      }
      if (streamCtl !== ac) return;
      retry = Math.min(retry + 1, 6);
      onEvent({ type: 'reconnect', data: retry });
      await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** retry, 15000)));
    }
  };

  run();
}

function resetCursor() {
  lastId = 0;
}

module.exports = { channel, startStream, stopStream, resetCursor };
