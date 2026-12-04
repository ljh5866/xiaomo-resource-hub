import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Cloud,
  Download,
  FileText,
  Folder,
  Loader2,
  Search,
  Link2,
} from 'lucide-react';
import type { Entry, PanAccount, Provider, Settings, Share } from '../types';

function fmtSize(n: number) {
  if (!n) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export default function ParsePage({
  settings,
  providers,
  accounts,
  toast,
  onGoDownloads,
  onGoPan,
  onTasksRefresh,
  seedUrl,
  seedCode,
  onSeedConsumed,
}: {
  settings: Settings;
  providers: Provider[];
  accounts: Record<string, PanAccount>;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onGoDownloads: () => void;
  onGoPan: () => void;
  onTasksRefresh: () => Promise<void>;
  seedUrl?: string | null;
  seedCode?: string | null;
  onSeedConsumed?: () => void;
}) {
  const [url, setUrl] = useState('');
  const [passcode, setPasscode] = useState('');
  const [share, setShare] = useState<Share | null>(null);
  const [files, setFiles] = useState<Entry[]>([]);
  const [stack, setStack] = useState<{ fid: string; name: string }[]>([{ fid: '0', name: '根目录' }]);
  const [selected, setSelected] = useState<Record<string, Entry>>({});
  const [busy, setBusy] = useState(false);
  const [loadingDir, setLoadingDir] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  // 从「资源库」带过来的分享链接：自动填好，清掉结果方便直接解析
  useEffect(() => {
    if (!seedUrl) return;
    setUrl(seedUrl);
    setPasscode(seedCode || '');
    setShare(null);
    setFiles([]);
    setSelected({});
    setStack([{ fid: '0', name: '根目录' }]);
    setError('');
    if (onSeedConsumed) onSeedConsumed();
  }, [seedUrl, seedCode, onSeedConsumed]);

  const quark = providers.find((p) => p.key === 'quark');
  const logged = Boolean(accounts.quark?.nickname);

  const selectedList = useMemo(() => Object.values(selected), [selected]);
  const selectedSize = useMemo(() => selectedList.reduce((s, f) => s + f.size, 0), [selectedList]);

  async function doParse() {
    if (!url.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await window.beatrice.parse.share({ url, passcode });
      setShare(res);
      setFiles(res.files);
      setStack([{ fid: '0', name: res.title || '根目录' }]);
      setSelected({});
      if (!res.files.length) toast('这个分享里没有文件', 'bad');
      else toast(`解析成功：${res.files.length} 项`);
    } catch (e) {
      setShare(null);
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  async function enterDir(entry: Entry) {
    if (!share) return;
    setLoadingDir(true);
    try {
      const res = await window.beatrice.parse.list({ pwdId: share.pwdId, stoken: share.stoken, pdirFid: entry.fid });
      setFiles(res.files);
      setStack((prev) => [...prev, { fid: entry.fid, name: entry.name }]);
      setSelected({});
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setLoadingDir(false);
    }
  }

  async function gotoCrumb(index: number) {
    if (!share) return;
    if (index === stack.length - 1) return;
    const target = stack[index];
    setLoadingDir(true);
    try {
      const res = await window.beatrice.parse.list({ pwdId: share.pwdId, stoken: share.stoken, pdirFid: target.fid });
      setFiles(res.files);
      setStack((prev) => prev.slice(0, index + 1));
      setSelected({});
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setLoadingDir(false);
    }
  }

  function toggle(entry: Entry) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[entry.fid]) delete next[entry.fid];
      else next[entry.fid] = entry;
      return next;
    });
  }

  function toggleAll() {
    if (!share) return;
    const onlyFiles = files.filter((f) => !f.isDir);
    if (selectedList.length === onlyFiles.length) setSelected({});
    else setSelected(Object.fromEntries(onlyFiles.map((f) => [f.fid, f])));
  }

  async function startDownload() {
    if (!share || !selectedList.length) return;
    if (!logged) {
      toast('请先在「网盘」页登录夸克', 'bad');
      onGoPan();
      return;
    }
    setStarting(true);
    let ok = 0;
    const fails: string[] = [];
    for (const file of selectedList) {
      try {
        await window.beatrice.dl.start({ pwdId: share.pwdId, stoken: share.stoken, file });
        ok += 1;
      } catch (e) {
        fails.push(`${file.name}：${String((e as Error).message || e)}`);
      }
    }
    await onTasksRefresh();
    setStarting(false);
    if (ok) toast(`已加入下载队列：${ok} 个文件`);
    if (fails.length) toast(fails[0], 'bad');
    if (ok) onGoDownloads();
  }

  return (
    <>
      {!logged && (
        <div className="card pad row" style={{ marginBottom: 14, gap: 14 }}>
          <div className="icon-badge">
            <Cloud size={18} />
          </div>
          <div className="grow">
            <div>还没登录{quark?.name ?? '夸克网盘'}</div>
            <div className="small muted">浏览目录不需要登录；取直链和下载需要登录态，本机保存。</div>
          </div>
          <button className="btn primary sm" onClick={onGoPan}>
            去登录
          </button>
        </div>
      )}

      <div className="card pad" style={{ marginBottom: 16 }}>
        <div className="searchbar">
          <div style={{ position: 'relative' }}>
            <Link2
              size={16}
              style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted-2)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="粘贴夸克分享链接，例如 https://pan.quark.cn/s/xxxxxxxx"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && doParse()}
            />
          </div>
          <input
            className="input"
            placeholder="提取码（可选）"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
          <button className="btn primary" disabled={busy || !url.trim()} onClick={doParse}>
            {busy ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
            开始解析
          </button>
        </div>
        {error && <div className="error-box" style={{ marginTop: 12 }}>{error}</div>}
      </div>

      {share && (
        <div className="card">
          <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
            <div className="grow">
              <div style={{ fontWeight: 600 }}>{share.title || '分享内容'}</div>
              <div className="small muted">
                共 {share.total} 项 · 当前目录 {files.length} 项
              </div>
            </div>
            <button className="btn sm ghost" onClick={toggleAll}>
              全选 / 取消
            </button>
          </div>

          <div style={{ padding: '10px 18px 0' }}>
            <div className="crumbs">
              {stack.length > 1 && (
                <button className="btn sm ghost" onClick={() => gotoCrumb(stack.length - 2)}>
                  <ArrowLeft size={14} /> 上一级
                </button>
              )}
              {stack.map((c, i) => (
                <span key={c.fid + i} className="row" style={{ gap: 4 }}>
                  {i > 0 && <ChevronRight size={12} />}
                  <button
                    onClick={() => gotoCrumb(i)}
                    style={{ color: i === stack.length - 1 ? 'var(--text)' : 'var(--jade)' }}
                  >
                    {c.name}
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="pad" style={{ paddingTop: 0 }}>
            {loadingDir ? (
              <div className="empty">
                <Loader2 size={22} className="spin" />
                <div>读取目录…</div>
              </div>
            ) : (
              <div className="list">
                {files.map((f) => {
                  const on = Boolean(selected[f.fid]);
                  return (
                    <div
                      key={f.fid}
                      className="item selectable"
                      onClick={() => (f.isDir ? enterDir(f) : toggle(f))}
                    >
                      {!f.isDir && (
                        <div className={`check${on ? ' on' : ''}`}>
                          {on && <CheckMark />}
                        </div>
                      )}
                      <div className={`icon-badge${f.isDir ? '' : ' dim'}`}>
                        {f.isDir ? <Folder size={18} /> : <FileText size={18} />}
                      </div>
                      <div className="grow">
                        <div className="name">{f.name}</div>
                        <div className="small muted">
                          {f.isDir ? '文件夹' : fmtSize(f.size)}
                        </div>
                      </div>
                      {f.isDir && <ChevronRight size={16} className="muted" />}
                    </div>
                  );
                })}
                {!files.length && (
                  <div className="empty">
                    <Folder size={22} />
                    <div>这个目录是空的</div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div
            className="pad row"
            style={{ borderTop: '1px solid var(--line-soft)', background: 'var(--bg-soft)', borderRadius: '0 0 14px 14px' }}
          >
            <div className="grow small muted">
              已选 <b style={{ color: 'var(--jade)' }}>{selectedList.length}</b> 个 · 合计 {fmtSize(selectedSize)} ·
              保存到 <span className="mono">{settings.saveDir}</span>
            </div>
            <button
              className="btn primary"
              disabled={!selectedList.length || starting}
              onClick={startDownload}
            >
              {starting ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
              下载选中
            </button>
          </div>
        </div>
      )}

      {!share && !error && (
        <div className="empty">
          <Link2 size={26} />
          <div>粘贴一条分享链接开始</div>
          <div className="small">当前版本支持夸克网盘；目录浏览不需要登录</div>
        </div>
      )}
    </>
  );
}

function CheckMark() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
      <path d="M2 6.2l2.6 2.6L10 3.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
