import { useEffect, useState } from 'react';
import { Download, Loader2, ShieldAlert, X } from 'lucide-react';
import type { UpdateInfo } from '../types';

function fmtSize(n: number) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

export default function UpdateDialog({
  info,
  onClose,
  toast,
}: {
  info: UpdateInfo;
  onClose: () => void;
  toast: (t: string, k?: 'ok' | 'bad') => void;
}) {
  const [stage, setStage] = useState<'idle' | 'downloading' | 'ready'>('idle');
  const [got, setGot] = useState(0);
  const [total, setTotal] = useState(0);
  const [file, setFile] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const off = window.beatrice.update.onProgress((p) => {
      setGot(p.got);
      setTotal(p.total || 0);
    });
    return off;
  }, []);

  async function start() {
    setErr('');
    setStage('downloading');
    setGot(0);
    try {
      const r = await window.beatrice.update.download(info.urls);
      setFile(r.file);
      setStage('ready');
    } catch (e) {
      setStage('idle');
      setErr(String((e as Error).message || e));
    }
  }

  async function install() {
    try {
      await window.beatrice.update.install(file);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  const pct = total > 0 ? Math.min(100, (got / total) * 100) : 0;
  const force = info.force;

  return (
    <div className="modal-mask" style={{ zIndex: 60 }} onClick={force ? undefined : onClose}>
      <div className="modal" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
        {!force && (
          <button className="detail-close" onClick={onClose} title="稍后再说">
            <X size={16} />
          </button>
        )}

        <div className="row" style={{ gap: 10, marginBottom: 4 }}>
          {force ? (
            <ShieldAlert size={20} style={{ color: 'var(--amber, #e9b44c)' }} />
          ) : (
            <Download size={20} style={{ color: 'var(--jade)' }} />
          )}
          <div className="grow">
            <div style={{ fontSize: 17, fontWeight: 600 }}>
              {force ? '必须更新才能继续使用' : `发现新版本 v${info.latest}`}
            </div>
            <div className="small muted">
              当前 v{info.current} → 最新 v{info.latest}
              {info.sizeLabel ? ` · ${info.sizeLabel}` : ''}
            </div>
          </div>
        </div>

        {force && info.reason && (
          <div className="error-box" style={{ marginTop: 10 }}>
            {info.reason}
          </div>
        )}

        {info.notes.length > 0 && (
          <div className="modal-body" style={{ marginTop: 12 }}>
            <div className="small muted">这个版本的变化</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.9 }}>
              {info.notes.slice(0, 8).map((n) => (
                <li key={n} className="small">
                  {n}
                </li>
              ))}
            </ul>
          </div>
        )}

        {err && <div className="error-box" style={{ marginTop: 10 }}>{err}</div>}

        {(stage === 'downloading' || stage === 'ready') && (
          <div style={{ marginTop: 12 }}>
            <div className="progress" style={{ width: '100%' }}>
              <i style={{ width: `${stage === 'ready' ? 100 : pct}%` }} />
            </div>
            <div className="small muted mono" style={{ marginTop: 6 }}>
              {stage === 'ready' ? '下载完成，点「立即安装」' : `${fmtSize(got)} / ${total ? fmtSize(total) : '…'}`}
            </div>
          </div>
        )}

        <div className="modal-foot" style={{ marginTop: 16, justifyContent: 'flex-end', gap: 8 }}>
          {force ? (
            <>
              <button className="btn danger sm" onClick={() => window.beatrice.openExternal(info.urls.server || '').catch(() => {})}>
                手动下载
              </button>
              <button className="btn primary" onClick={install} disabled={stage !== 'ready' && stage === 'idle' ? false : stage !== 'ready'}>
                {stage === 'downloading' ? <Loader2 size={14} className="spin" /> : null}
                {stage === 'ready' ? '立即安装' : stage === 'downloading' ? '下载中…' : '立即更新'}
              </button>
            </>
          ) : (
            <>
              <button className="btn sm ghost" onClick={onClose}>
                稍后
              </button>
              <button
                className="btn primary"
                onClick={stage === 'ready' ? install : start}
                disabled={stage === 'downloading'}
              >
                {stage === 'downloading' ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                {stage === 'ready' ? '立即安装' : stage === 'downloading' ? '下载中…' : '下载并安装'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
