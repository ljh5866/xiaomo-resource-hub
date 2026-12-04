import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ClipboardPaste, Loader2, RefreshCw, ScanLine, ShieldCheck, Trash2 } from 'lucide-react';

type Probe = {
  ok: boolean;
  nickname: string;
  status: number;
  bodySnippet: string;
  cookieCount: number;
  cookieNames: string[];
  hasPus: boolean;
  checkedAt: number;
  attempts?: { step: string; status?: number; code?: unknown; count?: number; error?: string; dataKeys?: string[] }[];
  error?: string;
};

declare global {
  interface Window {
    netdiskLogin: {
      info(): Promise<{ provider: { key: string; name: string; host: string }; siteBase: string }>;
      probe(): Promise<Probe>;
      poll(): Promise<{ loggedIn: boolean; code: unknown; status: number; cookieCount: number }>;
      selfcheck(): Promise<Record<string, unknown>>;
      save(nickname?: string): Promise<{ nickname: string; cookieHint: string }>;
      paste(cookie: string): Promise<Probe>;
      reload(): Promise<boolean>;
      clear(): Promise<boolean>;
      close(): Promise<boolean>;
    };
  }
}

type Phase = 'idle' | 'checking' | 'ok' | 'fail';

export default function LoginShell() {
  const host = useRef<HTMLDivElement | null>(null);
  const webview = useRef<any>(null);
  const [provider, setProvider] = useState({ key: 'quark', name: '夸克网盘', host: 'https://pan.quark.cn/' });
  const [phase, setPhase] = useState<Phase>('idle');
  const [probe, setProbe] = useState<Probe | null>(null);
  const [message, setMessage] = useState('请在下方网页中登录，登录成功后自动检测');
  const [saved, setSaved] = useState('');
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageName, setPageName] = useState('');
  const [selfcheck, setSelfcheck] = useState<Record<string, unknown> | null>(null);
  const stopPoll = useRef(false);

  /** 从已登录的页面里问一次昵称（同源请求，cookie 一定是全的） */
  const askPageName = useCallback(async () => {
    const wv = webview.current;
    if (!wv || typeof wv.executeJavaScript !== 'function') return '';
    try {
      const raw = await wv.executeJavaScript(
        "fetch('/account/info?fr=pc&platform=pc',{credentials:'include'}).then(function(r){return r.text()}).catch(function(e){return 'ERR '+(e&&e.message||e)})",
      );
      if (typeof raw === 'string' && raw.trim().startsWith('{')) {
        const j = JSON.parse(raw);
        const n = (j && j.data && (j.data.nickname || j.data.name)) || '';
        if (n) {
          setPageName(n);
          return n;
        }
      }
    } catch {
      /* 页面还没就绪就下次再问 */
    }
    return '';
  }, []);

  // 建一个 <webview>，partition 与应用内其它请求共用，登录态才能被 net.request 看到
  useEffect(() => {
    const box = host.current;
    if (!box) return;
    const wv = document.createElement('webview');
    wv.setAttribute('partition', 'persist:quark');
    wv.setAttribute('src', 'https://pan.quark.cn/');
    wv.setAttribute('allowpopups', 'false');
    wv.style.cssText = 'width:100%;height:100%;border:0;';
    box.appendChild(wv);
    webview.current = wv;
    return () => {
      try {
        box.removeChild(wv);
      } catch {
        /* ignore */
      }
    };
  }, []);

  useEffect(() => {
    window.netdiskLogin
      .info()
      .then((r) => setProvider(r.provider))
      .catch(() => {});
  }, []);

  const runProbe = useCallback(
    async (silent = false, fallbackName = '') => {
      if (!silent) setPhase('checking');
      try {
        const p = await window.netdiskLogin.probe();
        setProbe(p);
        if (p.ok || fallbackName) {
          const name = p.nickname || fallbackName || '已登录';
          setPhase('ok');
          setMessage(`已检测到登录态：${name}`);
          stopPoll.current = true;
        } else {
          setPhase((prev) => (prev === 'ok' ? prev : 'idle'));
          if (!silent) setMessage(p.error ? `检测失败：${p.error}` : '还没读到登录态，请先在下方完成扫码');
        }
        return p;
      } catch (e) {
        setPhase('fail');
        setMessage(`检测异常：${String((e as Error).message || e)}`);
        return null;
      }
    },
    [],
  );

  // 打开窗口先探一次（静默），把诊断信息铺出来，之后交给轮询
  useEffect(() => {
    const t = window.setTimeout(() => {
      runProbe(true);
    }, 2500);
    return () => window.clearTimeout(t);
  }, [runProbe]);

  // 自动检测：轮询轻量接口，一旦检测到登录再拉完整信息（省流量、也不刷屏）
  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    const tick = async () => {
      if (stopped || stopPoll.current) return;
      try {
        // 首选：直接在页面里问（同源、cookie 全、UA 是浏览器），最可靠
        const name = await askPageName();
        if (name) {
          await runProbe(true, name);
        } else {
          // 兜底：主进程用显式 Cookie 头问 drive 接口
          const st = await window.netdiskLogin.poll();
          if (st.loggedIn) await runProbe(true);
        }
      } catch {
        /* 轮询失败忽略，下次再试 */
      }
      if (!stopped && !stopPoll.current) timer = window.setTimeout(tick, 2500);
    };
    timer = window.setTimeout(tick, 1800);
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [runProbe, askPageName]);

  async function save() {
    setBusy(true);
    try {
      const name = probe?.nickname || pageName || (await askPageName());
      const r = await window.netdiskLogin.save(name);
      setSaved(r.nickname);
      setMessage(`已保存：${r.nickname}（可以关掉这个窗口了）`);
      setTimeout(() => window.netdiskLogin.close(), 900);
    } catch (e) {
      setPhase('fail');
      setMessage(`保存失败：${String((e as Error).message || e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function submitPaste() {
    const value = pasteText.trim();
    if (!value) {
      setPasteError('请粘贴 cookie');
      return;
    }
    setBusy(true);
    setPasteError('');
    try {
      const p = await window.netdiskLogin.paste(value);
      setProbe(p);
      if (p.ok) {
        setPasting(false);
        setPhase('ok');
        setMessage(`已从粘贴内容读到登录态：${p.nickname}`);
      } else {
        setPasteError(
          `没读到昵称（HTTP ${p.status}）。可能原因：cookie 不完整 / 已过期。原始响应：${p.bodySnippet.slice(0, 120)}`,
        );
      }
    } catch (e) {
      setPasteError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  const bannerClass = phase === 'ok' ? 'ok' : phase === 'fail' ? 'fail' : phase === 'checking' ? 'checking' : 'idle';

  return (
    <div className="lg">
      <header className="lg-head">
        <button className="lg-back" onClick={() => window.netdiskLogin.close()} title="关闭">
          <ArrowLeft size={17} />
        </button>
        <span className="lg-title">{provider.name.replace('网盘', '').toUpperCase()} 登录</span>
        <span className="lg-spacer" />
        <button
          className="lg-mini"
          onClick={() => {
            stopPoll.current = false;
            webview.current?.reload?.();
            setMessage('已重新加载页面');
          }}
        >
          <RefreshCw size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
          刷新页面
        </button>
        <button
          className="lg-mini"
          onClick={async () => {
            await window.netdiskLogin.clear();
            stopPoll.current = false;
            setPhase('idle');
            setProbe(null);
            setMessage('已清空本窗口的登录态，请重新扫码');
            webview.current?.reload?.();
          }}
        >
          <Trash2 size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
          退出/换号
        </button>
      </header>

      <div className={`lg-banner ${bannerClass}`}>
        <span className="dot">{phase === 'ok' ? <Check size={12} /> : null}</span>
        <div className="grow">
          {message}
          {probe && (
            <span className="sub">
              HTTP {probe.status} · cookie {probe.cookieCount} 项
              {probe.hasPus ? ' · 含 __pus' : ' · 无 __pus'}
              {probe.attempts && probe.attempts.length
                ? ' · ' +
                  probe.attempts
                    .map((a) => {
                      if (a.error) return `${a.step}:err`;
                      if (a.step === 'jar') return `jar:${a.count}项`;
                      if (a.step === 'member') return `member:${a.code}`;
                      return `${a.step}:${a.status}`;
                    })
                    .join(' ')
                : ''}
              {probe.ok ? '' : probe.bodySnippet ? ` · ${probe.bodySnippet.slice(0, 70)}` : ''}
            </span>
          )}
        </div>
        <button className="lg-save" disabled={phase !== 'ok' || busy} onClick={save}>
          {busy && phase === 'ok' ? <Loader2 size={14} className="spin" /> : null}
          {saved ? '已保存' : '保存登录'}
        </button>
      </div>

      <div className="lg-frame" ref={host} />

      <div className="lg-foot">
        <button
          className="lg-action primary"
          onClick={() => {
            stopPoll.current = false;
            runProbe(false);
          }}
        >
          <ScanLine size={16} />
          自动读取本窗口登录态
        </button>
        <button className="lg-action" onClick={() => setPasting(true)}>
          <ClipboardPaste size={16} />
          手动粘贴 Cookie
        </button>
      </div>

      <details className="lg-diag">
        <summary>诊断信息（扫码失败时把这里的内容发给我）</summary>
        <pre>{JSON.stringify(selfcheck || probe, null, 2) || '暂无'}</pre>
        <div style={{ padding: '0 16px 12px' }}>
          <button
            className="lg-mini"
            onClick={async () => {
              try {
                setSelfcheck({ 状态: '正在自检…' });
                const r = await window.netdiskLogin.selfcheck();
                setSelfcheck(r);
              } catch (e) {
                setSelfcheck({ error: String((e as Error).message || e) });
              }
            }}
          >
            运行 Cookie 对比自检（jar vs 显式头）
          </button>
        </div>
      </details>

      {pasting && (
        <div className="lg-mask" onClick={() => setPasting(false)}>
          <div className="lg-modal" onClick={(e) => e.stopPropagation()}>
            <h3>手动粘贴 Cookie</h3>
            <p>
              在浏览器里登录 pan.quark.cn → F12 → Network → 任意请求的 Cookie 头，整段粘进来即可。
              只需要包含 <code>__pus</code> / <code>__puus</code> 等字段。
            </p>
            <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="__puus=...; __pus=...; ..." />
            {pasteError && <div className="lg-err">{pasteError}</div>}
            <div className="row">
              <button className="lg-mini" onClick={() => setPasting(false)}>
                取消
              </button>
              <button className="lg-save" disabled={busy} onClick={submitPaste}>
                {busy ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
                校验并保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
