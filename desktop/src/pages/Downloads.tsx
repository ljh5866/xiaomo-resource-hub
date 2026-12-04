import { useMemo, useState } from 'react';
import {
  Activity,
  Download,
  FolderOpen,
  Loader2,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Settings, TaskView } from '../types';

type Diag = {
  status: number;
  total: number;
  single: { conns: number; mbps: number; seconds: number };
  multi: { conns: number; mbps: number; seconds: number };
  verdict: string;
};

function fmtSize(n: number) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

const STATUS_TEXT: Record<TaskView['status'], string> = {
  queued: '排队中',
  downloading: '下载中',
  paused: '已暂停',
  done: '已完成',
  error: '出错',
  canceled: '已取消',
};

export default function DownloadsPage({
  tasks,
  settings,
  toast,
  onRefresh,
}: {
  tasks: TaskView[];
  settings: Settings;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onRefresh: (list: TaskView[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [diag, setDiag] = useState<Record<string, { loading?: boolean; result?: Diag; error?: string }>>({});

  const active = useMemo(() => tasks.filter((t) => t.status === 'downloading' || t.status === 'queued'), [tasks]);

  async function addDirect() {
    if (!url.trim()) return;
    setBusy(true);
    try {
      await window.beatrice.dl.addDirect({ url: url.trim(), name: name.trim() || 'direct-download.bin' });
      onRefresh(await window.beatrice.dl.list());
      setAdding(false);
      setUrl('');
      setName('');
      toast('已加入下载队列');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      onRefresh(await window.beatrice.dl.list());
      if (done) toast(done);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="grow small muted">
          进行中 <b style={{ color: 'var(--jade)' }}>{active.length}</b> · 保存到{' '}
          <span className="mono">{settings.saveDir}</span>
        </div>
        <button className="btn primary sm" onClick={() => setAdding(true)}>
          <Plus size={15} /> 添加任务
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="empty">
          <Download size={26} />
          <div>还没有下载任务</div>
          <div className="small">去「解析」页选文件，或直接粘贴直链添加</div>
        </div>
      ) : (
        <div className="list">
          {tasks.map((t) => {
            const pct = t.size ? Math.min(100, (t.received / t.size) * 100) : t.status === 'done' ? 100 : 0;
            const cls =
              t.status === 'error' ? 'error' : t.status === 'paused' || t.status === 'canceled' ? 'paused' : '';
            return (
              <div key={t.id} className="item" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 8 }}>
                <div className="row" style={{ width: '100%' }}>
                  <div className="icon-badge dim">
                    <Download size={17} />
                  </div>
                  <div className="grow">
                    <div className="name" title={t.name}>
                      {t.name}
                    </div>
                    <div className="stat">
                      <span>
                        {fmtSize(t.received)} / {t.size ? fmtSize(t.size) : '未知'}
                      </span>
                      {t.status === 'downloading' && <span style={{ color: 'var(--jade)' }}>{fmtSize(t.speed)}/s</span>}
                      {t.status === 'downloading' && t.conns ? (
                        <span style={t.throttled ? { color: 'var(--amber, #e9b44c)' } : undefined}>
                          {t.conns} 连接{t.throttled ? `（原 ${t.baseConns}，已自动降级）` : ''}
                        </span>
                      ) : null}
                      <span>{STATUS_TEXT[t.status]}</span>
                      {t.error && <span style={{ color: 'var(--danger)' }}>{t.error}</span>}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      className="btn sm ghost"
                      title="网络诊断：1 条连接 vs 8 条连接"
                      onClick={async () => {
                        setDiag((s) => ({ ...s, [t.id]: { loading: true } }));
                        try {
                          const r = await window.beatrice.dl.diag(t.id);
                          setDiag((s) => ({ ...s, [t.id]: { result: r } }));
                        } catch (e) {
                          setDiag((s) => ({ ...s, [t.id]: { error: String((e as Error).message || e) } }));
                        }
                      }}
                    >
                      {diag[t.id]?.loading ? <Loader2 size={14} className="spin" /> : <Activity size={14} />}
                    </button>
                    {t.status === 'downloading' && (
                      <button className="btn sm ghost" onClick={() => act(() => window.beatrice.dl.pause(t.id))}>
                        <Pause size={14} />
                      </button>
                    )}
                    {(t.status === 'paused' || t.status === 'error') && (
                      <button
                        className="btn sm ghost"
                        onClick={() => act(() => window.beatrice.dl.resume(t.id), '已重新排队')}
                      >
                        <Play size={14} />
                      </button>
                    )}
                    {(t.status === 'downloading' || t.status === 'queued' || t.status === 'paused') && (
                      <button
                        className="btn sm ghost"
                        onClick={() => act(() => window.beatrice.dl.cancel(t.id), '已取消')}
                      >
                        <X size={14} />
                      </button>
                    )}
                    <button
                      className="btn sm ghost"
                      onClick={() => act(() => window.beatrice.dl.reveal(t.id))}
                      title="打开所在文件夹"
                    >
                      <FolderOpen size={14} />
                    </button>
                    <button
                      className="btn sm ghost"
                      onClick={() => act(() => window.beatrice.dl.remove(t.id))}
                      title="移除任务"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <div className={`progress ${cls}`} style={{ width: '100%' }}>
                  <i style={{ width: `${pct}%` }} />
                </div>
                {diag[t.id]?.error && (
                  <div className="small" style={{ color: 'var(--danger)', marginTop: 6 }}>
                    诊断失败：{diag[t.id].error}
                  </div>
                )}
                {diag[t.id]?.result && (
                  <div className="small" style={{ marginTop: 8, lineHeight: 1.9, color: 'var(--muted)' }}>
                    单连接 <b style={{ color: 'var(--text)' }}>{diag[t.id].result!.single.mbps} MB/s</b> · 8 连接{' '}
                    <b style={{ color: 'var(--text)' }}>{diag[t.id].result!.multi.mbps} MB/s</b>
                    <br />
                    <span style={{ color: 'var(--jade)' }}>{diag[t.id].result!.verdict}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {adding && (
        <div className="modal-mask" onClick={() => setAdding(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>添加下载任务</h3>
            <p className="small muted" style={{ margin: 0 }}>
              保存到 {settings.saveDir}
            </p>
            <div className="modal-body">
              <div className="field">
                <label>文件直链 URL</label>
                <textarea
                  className="input"
                  rows={3}
                  placeholder="https://…（粘贴已取到的直链）"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="field">
                <label>保存文件名（可选）</label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="留空则用 direct-download.bin" />
              </div>
              <div className="small muted">磁力 / ed2k 需要内置 BT 引擎，当前版本暂未接入。</div>
            </div>
            <div className="modal-foot">
              <button className="btn ghost" onClick={() => setAdding(false)}>
                取消
              </button>
              <button className="btn primary" onClick={addDirect} disabled={busy || !url.trim()}>
                {busy ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                开始下载
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
