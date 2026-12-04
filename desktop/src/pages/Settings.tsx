import { useState, type ReactNode } from 'react';
import {
  Check,
  ChevronRight,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Moon,
  Palette,
  RefreshCw,
  Save,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import type { Settings, UpdateInfo } from '../types';
import UpdateDialog from '../components/UpdateDialog';

function Row({
  icon,
  title,
  desc,
  children,
}: {
  icon: ReactNode;
  title: string;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <div className="setting">
      <div className="label">
        <span style={{ color: 'var(--jade)' }}>{icon}</span>
        <div>
          <div>{title}</div>
          {desc && <div className="hint">{desc}</div>}
        </div>
      </div>
      <div className="grow" />
      {children}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

type Tab = 'app' | 'parse';

export default function SettingsPage({
  settings,
  toast,
  onSaved,
  appVersion,
  userData,
}: {
  settings: Settings;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onSaved: (s: Settings) => void;
  appVersion: string;
  userData: string;
}) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('app');
  const [threadPick, setThreadPick] = useState(false);
  const [checking, setChecking] = useState(false);
  const [upd, setUpd] = useState<UpdateInfo | null>(null);

  /** 主动更新：手动检查一次，有新版就弹更新窗；没有就提示已是最新 */
  async function checkUpdate() {
    setChecking(true);
    try {
      const info = await window.beatrice.update.check();
      if (info.available) setUpd(info);
      else toast(`已是最新版本 v${info.current}`);
    } catch (e) {
      toast(`检查失败：${String((e as Error).message || e)}`, 'bad');
    } finally {
      setChecking(false);
    }
  }

  // 实测：32≈1 MB/s、512≈5、1024≈8.8；2048 会被 CDN 反压掉到几百 KB，所以封顶 1024
  const THREAD_OPTIONS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];

  async function patch(next: Partial<Settings>) {
    const merged = { ...draft, ...next };
    setDraft(merged);
    setSaving(true);
    try {
      const saved = await window.beatrice.settings.save(next);
      onSaved(saved);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setSaving(false);
    }
  }

  async function chooseDir() {
    const fn = window.beatrice.chooseDir;
    if (!fn) return;
    const dir = await fn();
    if (dir) await patch({ saveDir: dir });
  }

  return (
    <>
      <div className="subtabs">
        <button className={`subtab${tab === 'app' ? ' on' : ''}`} onClick={() => setTab('app')}>
          <Settings2 size={15} strokeWidth={1.9} /> 应用设置
        </button>
        <button className={`subtab${tab === 'parse' ? ' on' : ''}`} onClick={() => setTab('parse')}>
          <SlidersHorizontal size={15} strokeWidth={1.9} /> 解析设置
        </button>
        <div style={{ width: 10 }} />
        {saving && <Loader2 size={14} className="spin" style={{ marginRight: 10 }} />}
        {!saving && (
          <span className="tag ok" style={{ marginRight: 10 }}>
            <Check size={12} /> 已同步
          </span>
        )}
      </div>

      {tab === 'app' && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
              <Settings2 size={17} style={{ color: 'var(--jade)' }} />
              <div className="grow">
                <div style={{ fontWeight: 600 }}>应用</div>
                <div className="small muted">下载目录、系统行为与主题</div>
              </div>
            </div>

            <Row icon={<HardDrive size={17} />} title="储存目录" desc={draft.saveDir}>
              <button className="btn sm" onClick={chooseDir}>
                <FolderOpen size={14} /> 选择目录
              </button>
            </Row>

            <Row icon={<Moon size={17} />} title="下载时阻止电脑休眠" desc="下载期间系统不会自动进入睡眠，任务结束后恢复">
              <Toggle on={draft.preventSleep} onChange={(v) => patch({ preventSleep: v })} />
            </Row>

            <Row icon={<Palette size={17} />} title="主题" desc="深色适合长时间挂着下载；浅色在明亮环境下更清楚">
              <div className="row" style={{ gap: 6 }}>
                {(
                  [
                    ['dark', '深色'],
                    ['light', '浅色'],
                    ['system', '跟随系统'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    className={`btn sm${draft.theme === k ? ' primary' : ' ghost'}`}
                    onClick={() => patch({ theme: k })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Row>

            <Row
              icon={<RefreshCw size={17} />}
              title="更新"
              desc={`当前 v${appVersion || '0.1.0'} · 停用/强制更新由站点版本清单下发`}
            >
              <div className="row" style={{ gap: 8 }}>
                <span className="small muted">自动检查</span>
                <Toggle on={draft.autoUpdate} onChange={(v) => patch({ autoUpdate: v })} />
                <button className="btn sm" onClick={checkUpdate} disabled={checking}>
                  {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} 立即检查
                </button>
              </div>
            </Row>
          </div>

          {upd && <UpdateDialog info={upd} onClose={() => setUpd(null)} toast={toast} />}

          <div className="card pad">
            <div className="row" style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>关于</div>
            </div>
            <div className="small muted" style={{ lineHeight: 2 }}>
              版本 <span className="mono">v{appVersion || '0.1.0'}</span>
              <br />
              数据目录 <span className="mono">{userData || '—'}</span>
              <br />
              账号、收藏与资源库都在 ttals.com 上；本机只保存登录令牌、下载任务与网盘登录态。
            </div>
          </div>
        </>
      )}

      {tab === 'parse' && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
              <SlidersHorizontal size={17} style={{ color: 'var(--jade)' }} />
              <div className="grow">
                <div style={{ fontWeight: 600 }}>解析与下载</div>
                <div className="small muted">参数改动立即生效，无需重启</div>
              </div>
            </div>

            <Row
              icon={<Layers size={17} />}
              title="下载线程数"
              desc="单任务并发连接数。实测：32≈1 MB/s、512≈5、1024≈8.8（上限）；2048 会被 CDN 反压"
            >
              <button className="btn sm" onClick={() => setThreadPick(true)}>
                {draft.threads} 线程 <ChevronRight size={14} />
              </button>
            </Row>

            <Row icon={<Save size={17} />} title="最大同时下载任务数" desc="超出的任务排队等待">
              <div className="stepper">
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={10}
                  value={draft.maxTasks}
                  onChange={(e) => setDraft({ ...draft, maxTasks: Number(e.target.value) })}
                  onBlur={() => patch({ maxTasks: draft.maxTasks })}
                />
              </div>
            </Row>

            <Row icon={<Gauge size={17} />} title="下载速度限制" desc="单位 KB/s，0 表示不限速">
              <div className="stepper">
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={draft.speedLimitKBps}
                  onChange={(e) => setDraft({ ...draft, speedLimitKBps: Number(e.target.value) })}
                  onBlur={() => patch({ speedLimitKBps: draft.speedLimitKBps })}
                />
              </div>
            </Row>

            <Row icon={<RefreshCw size={17} />} title="失败自动重试" desc="单分片失败后的重试次数（并发会自适应降档）">
              <div className="stepper">
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={10}
                  value={draft.retry}
                  onChange={(e) => setDraft({ ...draft, retry: Number(e.target.value) })}
                  onBlur={() => patch({ retry: draft.retry })}
                />
              </div>
            </Row>

            <Row icon={<Gauge size={17} />} title="免转存下载" desc="夸克：解析出直链后直接下载，不把文件转存到自己的网盘">
              <Toggle on={draft.skipTransfer} onChange={(v) => patch({ skipTransfer: v })} />
            </Row>
          </div>
        </>
      )}

      {threadPick && (
        <div className="modal-mask" onClick={() => setThreadPick(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
            <h3>下载线程数</h3>
            <p className="small muted" style={{ margin: 0 }}>
              单任务并发的连接数。实测：32≈1 MB/s、512≈5 MB/s、1024≈8.8 MB/s（上限）；
              2048 会被 CDN 反压掉到几百 KB，所以最高只到 1024。
            </p>
            <div className="pick-grid">
              {THREAD_OPTIONS.map((n) => (
                <button
                  key={n}
                  className={`pick-item${draft.threads === n ? ' on' : ''}`}
                  onClick={async () => {
                    await patch({ threads: n });
                    setThreadPick(false);
                  }}
                >
                  <span className="pick-dot">{draft.threads === n ? <Check size={12} /> : null}</span>
                  {n} 线程
                </button>
              ))}
            </div>
            <div className="modal-foot">
              <button className="btn sm ghost" onClick={() => setThreadPick(false)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
