// 下载引擎：Node 原生 http/https（keepAlive + 不限并发），显式带 Cookie 头。
// 为什么不用 Electron 的 net.request：它走 Chromium 的连接池（同 host 6 条 HTTP/1.1 连接），
// 高并发分片会被卡在 4~5 MB/s；换成 Node 传输层后并发连接数由我们决定。
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const { randomUUID } = require('node:crypto');
const { UA, REFERER } = require('./quark.cjs');

// 夸克 CDN 的 IPv6 经常连不通（站点侧也踩过），强制 IPv4 优先
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  /* 老 Node 忽略 */
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const AGENTS = {
  'http:': new http.Agent({ keepAlive: true, maxSockets: Infinity, maxFreeSockets: 1024 }),
  // maxFreeSockets 放大：分片轮次之间复用已完成连接的 socket，少做 TLS 握手
  // maxCachedSessions 放大：新连接也能走 TLS 会话复用（省一个 RTT）
  'https:': new https.Agent({
    keepAlive: true,
    maxSockets: Infinity,
    maxFreeSockets: 1024,
    maxCachedSessions: 4096,
  }),
};

function headersFor(url, extra = {}, cookie = '', referer = '') {
  const h = {
    'User-Agent': UA,
    Referer: referer || REFERER,
    Accept: '*/*',
    'Accept-Encoding': 'identity',
    ...extra,
  };
  // 夸克 CDN 直链必须带登录 cookie（host-only，cookie jar 不会跨子域送，只能显式拼头）
  if (cookie) h.Cookie = cookie;
  return h;
}

/** 发起一次请求（不跟重定向） */
function rawRequest(url, headers, onData, signal) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return done({ status: 0, error: String(e.message || e) });
    }
    const mod = u.protocol === 'https:' ? https : http;
    let aborted = false;

    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        method: 'GET',
        headers,
        agent: AGENTS[u.protocol] || AGENTS['https:'],
      },
      (res) => {
        let bytes = 0;
        // 慢连接看门狗：15 秒没数据就掐断重连，避免一条坏连接拖死整体进度
        let idle = null;
        const arm = () => {
          if (idle) clearTimeout(idle);
          idle = setTimeout(() => {
            try {
              req.destroy();
            } catch {
              /* ignore */
            }
            done({ status: 0, error: 'idle-timeout', stalled: true, bytes });
          }, 15000);
        };
        arm();
        // 3xx 的响应体是跳转说明（可能带换行等杂字符），绝不能写进文件
        const status = Number(res.statusCode);
        const isRedirect = [301, 302, 303, 307, 308].includes(status) && Boolean(res.headers.location);
        res.on('data', (chunk) => {
          if (aborted || isRedirect) return;
          bytes += chunk.length;
          arm();
          try {
            onData(chunk);
          } catch {
            /* 写盘异常由外层处理 */
          }
        });
        res.on('end', () => {
          if (idle) clearTimeout(idle);
          done({ status: res.statusCode, headers: res.headers, bytes });
        });
        res.on('error', (e) => {
          if (idle) clearTimeout(idle);
          done({ status: 0, error: String(e.message || e), aborted, bytes });
        });
      },
    );

    req.setTimeout(20000, () => {
      try {
        req.destroy();
      } catch {
        /* ignore */
      }
      done({ status: 0, error: 'socket-timeout', stalled: true });
    });

    req.on('error', (e) => done({ status: 0, error: String(e.message || e), aborted }));
    if (signal) signal.push(req);
    req.__abortOriginal = req.destroy.bind(req);
    req.destroy = (...args) => {
      aborted = true;
      try {
        req.__abortOriginal(...args);
      } catch {
        /* ignore */
      }
    };
    req.end();
  });
}

/** Range 请求（跟最多 5 次重定向，Cookie/Referer 原样带过去） */
async function requestRange(url, headers, onData, signal, depth = 0) {
  const res = await rawRequest(url, headers, onData, signal);
  const isRedirect = [301, 302, 303, 307, 308].includes(Number(res.status));
  if (isRedirect && res.headers && res.headers.location && depth < 5) {
    let next = '';
    try {
      next = new URL(String(res.headers.location), url).toString();
    } catch {
      return res;
    }
    return requestRange(next, headers, onData, signal, depth + 1);
  }
  return res;
}

/** 用文件头猜扩展名：服务器既不给 Content-Disposition 也不给 Content-Type 时的兜底 */
function sniffExt(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(8);
    fs.readSync(fd, b, 0, 8, 0);
    fs.closeSync(fd);
    const magic4 = b.subarray(0, 4).toString('latin1');
    if (b[0] === 0x50 && b[1] === 0x4b) return '.zip'; // PK..
    if (b[0] === 0x4d && b[1] === 0x5a) return '.exe'; // MZ
    if (magic4 === 'Rar!') return '.rar';
    if (b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc && b[3] === 0xaf) return '.7z';
    if (magic4 === '%PDF') return '.pdf';
    if (b[0] === 0x1f && b[1] === 0x8b) return '.gz';
    if (b[0] === 0x7f && magic4.slice(1) === 'ELF') return '.elf';
    return '';
  } catch {
    return '';
  }
}

function safeName(name) {  return String(name || 'download.bin').replace(/[\\/:*?"<>|]/g, '_').slice(0, 180);
}

function uniquePath(dir, name) {
  const base = safeName(name);
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  let candidate = path.join(dir, base);
  let i = 1;
  while (fs.existsSync(candidate) || fs.existsSync(`${candidate}.part`)) {
    candidate = path.join(dir, `${stem} (${i})${ext}`);
    i += 1;
  }
  return candidate;
}

function requestSlice(url, start, end, onData, signal, cookie = '', referer = '') {
  return requestRange(url, headersFor(url, { Range: `bytes=${start}-${end}` }, cookie, referer), onData, signal);
}

class Downloader {
  constructor({ session, emit, settings, onPersist, cookieHeader, resolveUrl }) {
    this.ses = session;
    this.emit = emit;
    this.settings = settings;
    this.onPersist = onPersist;
    this.cookieHeader = cookieHeader || (async () => '');
    this.resolveUrl = resolveUrl || null;
    this.tasks = new Map();
    this.queue = [];
    this.tickers = new Map();
  }

  list() {
    return [...this.tasks.values()].map((t) => this.view(t));
  }

  /**
   * 从 store.json 恢复任务（下次启动时用）。
   * 上次在下载/排队中的任务恢复成「已暂停」，点 ▶ 就从 .part.json 的断点继续。
   */
  restore(entries) {
    if (!Array.isArray(entries)) return 0;
    let n = 0;
    for (const e of entries) {
      if (!e || !e.id || this.tasks.has(e.id)) continue;
      if (e.status === 'done' || e.status === 'canceled') continue;
      this.tasks.set(e.id, {
        id: e.id,
        name: safeName(e.name),
        url: e.url || '',
        size: Number(e.size || 0),
        dir: e.dir || this.settings().saveDir,
        source: e.source || null,
        received: Number(e.received || 0),
        speed: 0,
        status: 'paused',
        error: '',
        createdAt: Number(e.createdAt || Date.now()),
        file: e.path || '',
        paused: false,
        canceled: false,
        refreshNeeded: false,
        conns: 0,
        reqs: [],
      });
      n += 1;
    }
    return n;
  }

  view(t) {
    return {
      id: t.id,
      name: t.name,
      size: t.size,
      received: t.received,
      speed: t.speed,
      status: t.status,
      conns: t.conns || 0,
      baseConns: t.baseConns || 0,
      throttled: Boolean(t.throttled),
      url: t.url || '',
      source: t.source || null,
      dir: t.dir,
      path: t.file || '',
      error: t.error || '',
      createdAt: t.createdAt,
    };
  }

  push(t) {
    this.emit('task', this.view(t));
    if (this.onPersist) this.onPersist(this.list());
  }

  add({ name, url, size, dir, source, referer }) {
    const settings = this.settings();
    const target = dir || settings.saveDir;
    fs.mkdirSync(target, { recursive: true });
    const task = {
      id: randomUUID(),
      name: safeName(name),
      url,
      size: Number(size || 0),
      dir: target,
      source: source || null,
      referer: referer || '',
      refreshNeeded: false,
      received: 0,
      speed: 0,
      status: 'queued',
      error: '',
      createdAt: Date.now(),
      file: '',
      paused: false,
      canceled: false,
      reqs: [],
    };
    this.tasks.set(task.id, task);
    this.queue.push(task.id);
    this.push(task);
    this.pump();
    return this.view(task);
  }

  pump() {
    const settings = this.settings();
    const running = [...this.tasks.values()].filter((t) => t.running).length;
    if (running >= settings.maxTasks) return;
    const next = this.queue.shift();
    if (!next) return;
    const task = this.tasks.get(next);
    if (!task || task.status === 'canceled' || task.running) return this.pump();
    this.run(task);
    this.pump();
  }

  async run(task) {
    if (task.running) return;
    task.running = true;
    task.status = 'downloading';
    task.paused = false;
    task.error = '';
    task.received = 0;
    task.reqs = [];
    this.push(task);
    this.startTicker(task);

    const settings = this.settings();
    // 目标文件在拿到响应头之后再确定（要用 Content-Disposition / Content-Type 补扩展名）

    // 每个任务开跑前取一次 cookie（夸克 CDN 需要显式 Cookie 头，见 headersFor）
    let cookie = '';
    try {
      cookie = (await this.cookieHeader()) || '';
    } catch {
      cookie = '';
    }

    // 重试时换一条新直链：夸克直链有签名时效，旧链接会 403/412
    if (task.refreshNeeded && this.resolveUrl && task.source) {
      try {
        const fresh = await this.resolveUrl(task);
        if (fresh && fresh.url) {
          task.url = fresh.url;
          if (fresh.size) task.size = fresh.size;
          if (fresh.name) task.name = fresh.name;
          task.refreshNeeded = false;
        }
      } catch (e) {
        task.refreshNeeded = false;
        task.error = `重新取链失败：${String((e && e.message) || e)}`;
      }
    }

    try {
      fs.mkdirSync(task.dir, { recursive: true });

      // 探测是否支持 Range（同时把 412/403 变成可读错误）
      let supportsRange = false;
      let total = task.size;
      const probeOnce = () =>
        requestRange(
          task.url,
          headersFor(task.url, { Range: 'bytes=0-0' }, cookie, task.referer),
          () => {},
          task.reqs,
        );

      let probe = await probeOnce();
      // 直链过期（重启后旧签名失效）时，先自动换一条新链再探一次
      if ((probe.status === 412 || probe.status === 403) && task.source && this.resolveUrl) {
        try {
          const fresh = await this.resolveUrl(task);
          if (fresh && fresh.url) {
            task.url = fresh.url;
            if (fresh.size) total = fresh.size;
            probe = await probeOnce();
          }
        } catch {
          /* 换链失败就按原错误提示 */
        }
      }

      if (probe.status === 206) {
        supportsRange = true;
        const m = String(probe.headers['content-range'] || '').match(/\/(\d+)/);
        if (m) total = Number(m[1]);
      } else if (probe.status === 200) {
        const len = Number(probe.headers['content-length'] || 0);
        if (len) total = len;
      } else if (probe.status === 412) {
        throw new Error('直链被拒绝（412）：链接已过期或签名不匹配，点 ▶ 重试（会自动换一条新直链）');
      } else if (probe.status === 403) {
        throw new Error('直链已过期（403），点 ▶ 重试（会自动换一条新直链）');
      } else if (!probe.status) {
        throw new Error(`连不上直链：${probe.error || '未知网络错误'}`);
      } else {
        throw new Error(`直链返回 ${probe.status}`);
      }

      task.size = total || task.size;

      // 名字/扩展名：URL 里没有后缀时，用响应头补（否则下出来是"无类型文件"，双击打不开）
      if (!task.file && !path.extname(task.name)) {
        const cd = String(probe.headers['content-disposition'] || '');
        const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
        if (m) {
          let fromHeader = m[1].trim();
          try {
            fromHeader = decodeURIComponent(fromHeader);
          } catch {
            /* 保留原样 */
          }
          if (path.extname(fromHeader)) task.name = safeName(fromHeader);
        }
        if (!path.extname(task.name)) {
          const ct = String(probe.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
          const byType = {
            'application/zip': '.zip',
            'application/x-zip-compressed': '.zip',
            'application/x-7z-compressed': '.7z',
            'application/x-rar-compressed': '.rar',
            'application/vnd.rar': '.rar',
            'application/x-msdownload': '.exe',
            'application/x-ms-dos-executable': '.exe',
            'application/vnd.microsoft.portable-executable': '.exe',
            'application/x-msi': '.msi',
            'application/vnd.android.package-archive': '.apk',
            'application/pdf': '.pdf',
            'video/mp4': '.mp4',
            'application/x-tar': '.tar',
          };
          if (byType[ct]) task.name = safeName(`${task.name}${byType[ct]}`);
        }
      }

      // 目标文件只确定一次：重试/续传必须复用同一个 .part，否则侧车对不上就又从头下
      const target = task.file || uniquePath(task.dir, task.name);
      const part = `${target}.part`;
      task.file = target;

      this.push(task);

      // —— 断点续传：1 MB 一片 + 完成位图侧车文件 ——
      const CHUNK = 1024 * 1024;
      const sidecar = `${part}.json`;
      const chunkCount = total > 0 ? Math.ceil(total / CHUNK) : 0;

      let doneSet = new Set();
      if (supportsRange && chunkCount) {
        try {
          const meta = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
          if (meta && meta.total === total && meta.chunk === CHUNK && Array.isArray(meta.done)) {
            doneSet = new Set(meta.done.filter((n) => Number.isInteger(n) && n >= 0 && n < chunkCount));
          }
        } catch {
          doneSet = new Set();
        }
      }

      let metaTimer = null;
      const saveMeta = () => {
        if (!supportsRange || !chunkCount) return;
        if (metaTimer) return;
        metaTimer = setTimeout(() => {
          metaTimer = null;
          try {
            fs.writeFileSync(sidecar, JSON.stringify({ total, chunk: CHUNK, done: [...doneSet] }));
          } catch {
            /* 写不了侧车不影响下载 */
          }
        }, 1200);
      };
      const saveMetaNow = () => {
        if (!supportsRange || !chunkCount) return;
        try {
          fs.writeFileSync(sidecar, JSON.stringify({ total, chunk: CHUNK, done: [...doneSet] }));
        } catch {
          /* ignore */
        }
      };

      const canResume = doneSet.size > 0 && fs.existsSync(part);
      const fd = fs.openSync(part, canResume ? 'r+' : 'w+');
      let writeOffset = 0;
      task.received = Math.min(total || 0, doneSet.size * CHUNK);

      // 同步定位写：libuv 线程池默认只有 4 个线程，异步写在高并发下会排队 → TCP 反压 → 速度塌到 KB
      const write = (chunk, at) => {
        fs.writeSync(fd, chunk, 0, chunk.length, at);
      };

      if (supportsRange && chunkCount) {
        // 工作队列：谁空闲谁领下一片（天然支持断点续传与线程数变化）
        const order = [];
        for (let i = 0; i < chunkCount; i += 1) if (!doneSet.has(i)) order.push(i);

        const base = Math.max(1, Math.min(settings.threads, order.length || 1));
        let limit = base; // 当前允许「同时在飞」的连接数（自适应）
        let active = 0;
        let okStreak = 0;
        const failTimes = [];
        let cursor = 0;
        const limitBps = settings.speedLimitKBps > 0 ? settings.speedLimitKBps * 1024 : 0;

        task.baseConns = base;
        task.conns = limit;
        task.throttled = false;

        // 反压：5 秒内累计 12 次失败 → 并发对半砍（最低 32）
        const noteFail = (why) => {
          const now = Date.now();
          failTimes.push(now);
          while (failTimes.length && now - failTimes[0] > 5000) failTimes.shift();
          if (failTimes.length >= 12 && limit > 32) {
            limit = Math.max(32, Math.floor(limit / 2));
            failTimes.length = 0;
            okStreak = 0;
            task.conns = limit;
            task.throttled = true;
            task.error = `网络反压（${why}），已自动降到 ${limit} 连接`;
            this.push(task);
          }
        };
        // 恢复：稳定成功足够多 → 逐步爬回去
        const noteOk = () => {
          okStreak += 1;
          if (limit < base && okStreak >= Math.max(48, limit * 2)) {
            okStreak = 0;
            limit = Math.min(base, Math.ceil(limit * 1.5));
            task.conns = limit;
            task.throttled = limit < base;
            if (!task.throttled) task.error = '';
            this.push(task);
          }
        };

        const fetchChunk = async (ci) => {
          const start = ci * CHUNK;
          const end = Math.min(total, start + CHUNK) - 1;
          const chunkStartedAt = Date.now();
          let attempt = 0;
          let pos = start; // 记住进度：服务器只给了一部分时，从断点续拉同一片

          for (;;) {
            if (task.canceled || task.paused) return;
            if (pos > end) {
              doneSet.add(ci);
              saveMeta();
              noteOk();
              break;
            }
            const from = pos;
            let wrote = 0;
            const res = await requestSlice(
              task.url,
              from,
              end,
              (chunk) => {
                write(chunk, pos);
                pos += chunk.length;
                wrote += chunk.length;
                task.received += chunk.length;
              },
              task.reqs,
              cookie,
              task.referer,
            );
            if (task.reqs.length > 900) task.reqs = task.reqs.slice(-450);

            if (task.canceled || task.paused) {
              task.received = Math.max(0, task.received - wrote);
              return;
            }
            if (res.aborted) {
              task.received = Math.max(0, task.received - wrote);
              pos = from;
              continue;
            }

            if (res.status === 206) {
              const cr = String((res.headers && res.headers['content-range']) || '');
              const m = cr.match(/bytes\s+(\d+)-/);
              const aligned = !m || Number(m[1]) === from;
              if (aligned && pos > from) {
                // 有进展就算成功（有些 CDN 一次只给一部分，接着拉剩余即可）
                attempt = 0;
                continue;
              }
              task.received = Math.max(0, task.received - wrote);
              pos = from;
              noteFail('分片校验');
              attempt += 1;
              if (attempt > Math.max(settings.retry, 5)) throw new Error('分片校验失败（位置/长度不符）');
              await sleep(Math.min(3000, 250 * attempt));
              continue;
            }

            if (res.status === 200 && start > 0) {
              throw new Error('服务器忽略了 Range（返回 200），请减少线程数后重试');
            }
            if (res.status === 200) {
              // 整个文件都在这一次响应里（只有第 0 片会这样）
              if (pos > end) {
                doneSet.add(ci);
                saveMeta();
                noteOk();
                break;
              }
              if (pos > from) {
                // 只收到一部分：按单流继续
                attempt = 0;
                continue;
              }
              task.received = Math.max(0, task.received - wrote);
              pos = from;
              noteFail('传输中断');
              attempt += 1;
              if (attempt > Math.max(settings.retry, 5)) throw new Error('分片传输中断');
              await sleep(Math.min(3000, 250 * attempt));
              continue;
            }

            task.received = Math.max(0, task.received - wrote);
            noteFail(res.status ? `HTTP ${res.status}` : res.error || '连接重置');
            attempt += 1;
            if (attempt > Math.max(settings.retry, 5)) {
              throw new Error(
                res.status === 412
                  ? '直链被拒绝（412）：链接已过期，点 ▶ 重试（会自动换新直链）'
                  : res.status
                    ? `分片返回 ${res.status}`
                    : `分片网络错误：${res.error || '连接被重置'}`,
              );
            }
            await sleep(Math.min(4000, 300 * attempt) + Math.floor(Math.random() * 250));
          }

          if (limitBps) {
            const shouldMs = ((end - start + 1) / limitBps) * 1000;
            const actual = Date.now() - chunkStartedAt;
            if (shouldMs > actual) await sleep(Math.min(shouldMs - actual, 1000));
          }
        };

        const worker = async () => {
          for (;;) {
            if (task.canceled || task.paused) return;
            const pick = cursor;
            cursor += 1;
            if (pick >= order.length) return;
            // 只在当前允许的并发内领活；被降并发后，超出的 worker 会在这里等
            while (active >= limit) {
              if (task.canceled || task.paused) return;
              await sleep(100);
            }
            active += 1;
            try {
              await fetchChunk(order[pick]);
            } finally {
              active -= 1;
            }
          }
        };

        await Promise.all(Array.from({ length: base }, worker));
      } else {
        // 不支持 Range：单流顺序下（无法断点续传）
        const res = await requestRange(
          task.url,
          headersFor(task.url, {}, cookie, task.referer),
          (chunk) => {
            if (task.canceled) return;
            write(chunk, writeOffset);
            writeOffset += chunk.length;
            task.received += chunk.length;
          },
          task.reqs,
        );
        if (res.status !== 200) throw new Error(`直链返回 ${res.status || res.error}`);
      }

      saveMetaNow();
      fs.closeSync(fd);
      if (metaTimer) {
        clearTimeout(metaTimer);
        metaTimer = null;
      }

      if (task.canceled) {
        for (const p of [part, sidecar]) {
          try {
            fs.unlinkSync(p);
          } catch {
            /* ignore */
          }
        }
        task.status = 'canceled';
      } else if (task.paused) {
        task.status = 'paused';
      } else if (doneSet.size < chunkCount && supportsRange) {
        // 还有片没下完：留在暂停态，用户可以点 ▶ 接着下
        task.status = 'paused';
        task.error = `还有 ${chunkCount - doneSet.size} 片没下完，点 ▶ 继续`;
      } else {
        // 收尾：如果还是没有扩展名，用文件头猜一个（否则下出来是"未知类型文件"，双击打不开）
        let finalTarget = target;
        if (!path.extname(target)) {
          const ext = sniffExt(part);
          if (ext) {
            finalTarget = uniquePath(task.dir, `${path.basename(target)}${ext}`);
            task.name = safeName(`${task.name}${ext}`);
            task.file = finalTarget;
          }
        }
        fs.renameSync(part, finalTarget);
        try {
          fs.unlinkSync(sidecar);
        } catch {
          /* ignore */
        }
        task.status = 'done';
        task.received = task.size || task.received;
      }
    } catch (e) {
      task.status = task.canceled ? 'canceled' : 'error';
      task.error = String((e && e.message) || e);
    } finally {
      task.running = false;
      this.stopTicker(task);
      task.reqs = [];
      this.push(task);
      this.pump();
    }
  }

  /** 网络诊断：对同一条直链分别用 1 条 / 8 条连接拉 1 MB，输出单连与并发吞吐 */
  async diagnose(url, cookie) {
    const ONE = 1024 * 1024;
    const head = await requestRange(url, headersFor(url, { Range: 'bytes=0-0' }, cookie), () => [], []);
    const total = Number((String((head.headers && head.headers['content-range']) || '').match(/\/(\d+)/) || [])[1] || 0);
    const measure = async (conns) => {
      const span = Math.max(ONE, Math.min(4 * ONE, Math.floor((total || 8 * ONE) / conns)));
      const t0 = Date.now();
      await Promise.all(
        Array.from({ length: conns }, (_, i) => {
          const start = i * span;
          const end = start + span - 1;
          if (total && start >= total) return Promise.resolve(0);
          return requestRange(
            url,
            headersFor(url, { Range: `bytes=${start}-${Math.min(end, (total || end + 1) - 1)}` }, cookie),
            () => {},
            [],
          ).then((r) => r.bytes || 0);
        }),
      );
      const sec = Math.max(0.05, (Date.now() - t0) / 1000);
      const bytes = conns * span;
      return { conns, mbps: Number(((bytes / 1048576) / sec).toFixed(2)), seconds: Number(sec.toFixed(2)) };
    };
    const single = await measure(1);
    const multi = await measure(8);
    return {
      status: head.status,
      total,
      single,
      multi,
      verdict:
        single.mbps < 0.6 && multi.mbps < single.mbps * 3
          ? '每条连接都被限速到同一水平：账号侧限速（非会员常见）'
          : multi.mbps >= single.mbps * 3
            ? '并发有效：瓶颈不在客户端，可以继续加线程'
            : '并发收益有限：可能是 CDN 对单账号总带宽限流',
    };
  }

  startTicker(task) {
    this.stopTicker(task);
    let last = task.received;
    // 1 秒窗口 + EMA：避免 500ms 采样导致的「KB 乱跳」
    const timer = setInterval(() => {
      const now = task.received;
      const delta = Math.max(0, now - last);
      last = now;
      task.speed = task.speed ? Math.round(task.speed * 0.55 + delta * 0.45) : delta;
      if (task.status === 'downloading') this.push(task);
    }, 1000);
    this.tickers.set(task.id, timer);
  }

  stopTicker(task) {
    const timer = this.tickers.get(task.id);
    if (timer) {
      clearInterval(timer);
      this.tickers.delete(task.id);
    }
  }

  abort(task) {
    for (const req of task.reqs) {
      try {
        if (typeof req.destroy === 'function') req.destroy();
        else if (typeof req.abort === 'function') req.abort();
      } catch {
        /* ignore */
      }
    }
    task.reqs = [];
  }

  pause(id) {
    const t = this.tasks.get(id);
    if (!t) return null;
    if (t.status === 'downloading') {
      t.paused = true;
      this.abort(t);
      t.status = 'paused';
      this.stopTicker(t);
      this.push(t);
    }
    return this.view(t);
  }

  resume(id) {
    const t = this.tasks.get(id);
    if (!t) return null;
    if (t.status === 'paused' || t.status === 'error') {
      // 出错重试：如果有分享来源，先重新取一条新直链
      if (t.status === 'error' && t.source) {
        t.refreshNeeded = true;
        t.received = 0;
        t.error = '';
      }
      this.queue.push(t.id);
      t.status = 'queued';
      this.push(t);
      this.pump();
    }
    return this.view(t);
  }

  cancel(id) {
    const t = this.tasks.get(id);
    if (!t) return null;
    t.canceled = true;
    t.paused = false;
    this.abort(t);
    if (t.status === 'queued') t.status = 'canceled';
    this.push(t);
    return this.view(t);
  }

  remove(id, { withFile = false } = {}) {
    const t = this.tasks.get(id);
    if (!t) return false;
    this.cancel(id);
    this.stopTicker(t);
    if (withFile && t.path) {
      // 连磁盘上的半成品/成品一起删（侧车位图也清掉）
      for (const p of [t.path, `${t.path}.part.json`]) {
        try {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch {
          /* 文件被占用就跳过，记录照样移除 */
        }
      }
    }
    this.tasks.delete(id);
    this.onPersist && this.onPersist(this.list());
    return true;
  }
}

module.exports = { Downloader, safeName };
