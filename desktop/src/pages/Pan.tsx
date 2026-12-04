import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, LogIn, LogOut, RefreshCw, ScanLine } from 'lucide-react';
import type { PanAccount, Provider } from '../types';

export default function PanPage({
  providers,
  accounts,
  toast,
  onChanged,
}: {
  providers: Provider[];
  accounts: Record<string, PanAccount>;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string>('');
  const [openCookie, setOpenCookie] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState('');

  // 登录窗口里保存成功后会广播，这里即时刷新卡片
  useEffect(() => {
    const off = window.beatrice.onPanAccount((acc) => {
      toast(`已连接：${acc.nickname}`);
      onChanged();
    });
    return off;
  }, [toast, onChanged]);

  async function openLogin(key: string) {
    setBusy(`open:${key}`);
    try {
      await window.beatrice.pan.openLogin(key);
      toast('登录窗口已打开：扫码后会自动检测，点「保存登录」即可');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy('');
    }
  }

  async function check(key: string) {
    setBusy(`check:${key}`);
    try {
      const res = await window.beatrice.pan.check(key);
      await onChanged();
      if (res.saved) {
        toast(`已连接：${res.probe.nickname}`);
      } else if (res.probe.error) {
        toast(`检测失败：${res.probe.error}`, 'bad');
      } else {
        toast(`还没读到登录态（HTTP ${res.probe.status}，cookie ${res.probe.cookieCount} 项）`, 'bad');
      }
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy('');
    }
  }

  async function copyCookie(key: string) {
    const acc = accounts[key];
    let value = acc?.cookie || '';
    if (!value) {
      try {
        const res = await window.beatrice.pan.cookie(key);
        value = res.cookie;
      } catch (e) {
        toast(String((e as Error).message || e), 'bad');
        return;
      }
    }
    if (!value) {
      toast('还没有可复制的 cookie，请先登录', 'bad');
      return;
    }
    await navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(''), 1600);
    toast('Cookie 已复制到剪贴板');
  }

  async function logout(key: string) {
    setBusy(`out:${key}`);
    try {
      await window.beatrice.pan.logout(key);
      await onChanged();
      toast('已退出该网盘');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="grid-cards">
      {providers.map((p) => {
        const acc = accounts[p.key];
        const cookie = acc?.cookie || '';
        const expanded = Boolean(openCookie[p.key]);
        return (
          <div key={p.key} className={`pan-card${p.ready ? '' : ' off'}`}>
            <div className="head">
              <div className={`pan-logo${p.ready ? '' : ' dim'}`}>{p.short}</div>
              <div className="grow">
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div className="small muted">
                  {acc?.nickname ? acc.nickname : p.ready ? '点击登录，支持解析下载' : '即将支持'}
                </div>
              </div>
              {acc?.nickname && <span className="tag ok">已登录</span>}
              {!p.ready && <span className="tag">未开放</span>}
            </div>

            {p.ready && acc?.nickname && cookie && (
              <div>
                <div className="small muted" style={{ marginBottom: 6 }}>
                  登录信息
                </div>
                <div className={`cookie-box${expanded ? ' open' : ''}`}>
                  <div className="mono" style={{ lineHeight: 1.5, wordBreak: 'break-all' }}>
                    {cookie.length > 180 && !expanded ? `${cookie.slice(0, 180)}…` : cookie}
                  </div>
                </div>
                <div className="row small" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                  <button className="btn sm ghost" onClick={() => setOpenCookie((s) => ({ ...s, [p.key]: !expanded }))}>
                    {expanded ? '收起' : '展开全部'}
                  </button>
                  <button className="btn sm ghost" onClick={() => copyCookie(p.key)}>
                    {copied === p.key ? <Check size={13} /> : <Copy size={13} />}
                    复制
                  </button>
                </div>
              </div>
            )}

            {p.ready ? (
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <button className="btn sm" onClick={() => openLogin(p.key)} disabled={busy === `open:${p.key}`}>
                  {busy === `open:${p.key}` ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />}
                  打开登录窗口
                </button>
                <button className="btn sm" onClick={() => check(p.key)} disabled={busy === `check:${p.key}`}>
                  {busy === `check:${p.key}` ? <Loader2 size={14} className="spin" /> : <ScanLine size={14} />}
                  检测登录态
                </button>
                {acc?.nickname && (
                  <button className="btn sm ghost" onClick={() => check(p.key)} disabled={busy === `check:${p.key}`}>
                    <RefreshCw size={13} /> 刷新
                  </button>
                )}
                {/* 不管有没有「保存过账号」都留一个出口：cookie 可能还留在浏览器里 */}
                <button className="btn sm danger" onClick={() => logout(p.key)} disabled={busy === `out:${p.key}`}>
                  <LogOut size={13} /> {acc?.nickname ? '退出' : '清除登录态'}
                </button>
              </div>
            ) : (
              <div className="small muted">该网盘接口尚未接入，登录入口暂不可用。</div>
            )}
          </div>
        );
      })}

      <div className="pan-card" style={{ gridColumn: '1 / -1', background: 'var(--bg-soft)' }}>
        <div className="small muted" style={{ lineHeight: 1.8 }}>
          · 登录窗口是本机内嵌浏览器，登录态由系统隔离保存，本应用不会读取或上传你的密码。
          <br />
          · 退出网盘：点卡片上的「退出」（没保存过账号时显示「清除登录态」），会连同内嵌浏览器里的
          cookie 一起清掉；换账号 = 先退出再重新扫码。
          <br />
          · 退出碧翠丝账号：左侧「我的」→ 右上角「退出登录」。
          <br />
          · 取直链和下载都在本机完成，不经过任何中转服务器；下载文件名、保存目录见「设置」。
        </div>
      </div>
    </div>
  );
}
