import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  Download,
  ExternalLink,
  FolderOpen,
  Heart,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { FavoriteItem, TaskView, User } from '../types';

const ROLE_LABEL: Record<string, string> = { admin: '管理员', user: '普通用户' };

const STATUS_TEXT: Record<TaskView['status'], string> = {
  queued: '排队中',
  downloading: '下载中',
  paused: '已暂停',
  done: '已完成',
  error: '失败',
  canceled: '已取消',
};

type Tab = 'downloads' | 'favorites' | 'account';

function fmtSize(n: number) {
  if (!n || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

export default function ProfilePage({
  user,
  siteBase,
  toast,
  onLogout,
  onUser,
  onOpenDetail,
  onGoDownloads,
}: {
  user: User;
  siteBase: string;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onLogout: () => Promise<void> | void;
  onUser: (u: User) => void;
  onOpenDetail: (slug: string) => void;
  onGoDownloads: () => void;
}) {
  const [tab, setTab] = useState<Tab>('downloads');

  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [tasksBusy, setTasksBusy] = useState(false);
  const [favs, setFavs] = useState<FavoriteItem[]>([]);
  const [favBusy, setFavBusy] = useState(false);

  const initial = (user.name || 'B').trim().charAt(0).toUpperCase();
  const created = new Date(user.createdAt).toLocaleString('zh-CN', { hour12: false });
  const base = siteBase || 'https://ttals.com';
  const avatarSrc = user.avatarUrl
    ? /^https?:/i.test(user.avatarUrl)
      ? user.avatarUrl
      : `${base}${user.avatarUrl}`
    : '';

  const loadTasks = useCallback(async () => {
    setTasksBusy(true);
    try {
      setTasks(await window.beatrice.dl.list());
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setTasksBusy(false);
    }
  }, [toast]);

  const loadFavs = useCallback(async () => {
    setFavBusy(true);
    try {
      const r = await window.beatrice.fav.list();
      setFavs(r.items || []);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setFavBusy(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadTasks();
    void loadFavs();
    const off = window.beatrice.onTask((t) => {
      setTasks((prev) => {
        const i = prev.findIndex((x) => x.id === t.id);
        if (i < 0) return [t, ...prev];
        const next = prev.slice();
        next[i] = { ...next[i], ...t };
        return next;
      });
    });
    return off;
  }, [loadTasks, loadFavs]);

  async function reveal(id: string) {
    try {
      await window.beatrice.dl.reveal(id);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  async function removeTask(t: TaskView) {
    const has = Boolean(t.received);
    if (!window.confirm(`删除「${t.name}」？\n\n${has ? '会同时删除已下载到电脑上的文件。' : '会移除这条下载记录。'}`)) return;
    try {
      await window.beatrice.dl.remove(t.id, true);
      setTasks((prev) => prev.filter((x) => x.id !== t.id));
      toast(has ? '已删除文件与记录' : '已移除记录');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  async function pickAvatar(file: File) {
    if (file.size > 4 * 1024 * 1024) {
      toast('图片不能超过 4MB', 'bad');
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ''));
        fr.onerror = () => reject(new Error('读取图片失败'));
        fr.readAsDataURL(file);
      });
      const r = await window.beatrice.auth.meAvatar(dataUrl);
      if (r && r.avatarUrl) {
        onUser({ ...user, avatarUrl: r.avatarUrl });
        toast('头像已更新');
      }
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setUploading(false);
    }
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await window.beatrice.auth.changePassword({ oldPassword: oldPwd, newPassword: newPwd });
      setOldPwd('');
      setNewPwd('');
      toast(res.message || '密码已更新');
    } catch (err) {
      toast(String((err as Error).message || err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  const doneCount = tasks.filter((t) => t.status === 'done').length;

  return (
    <>
      {/* 账号条 */}
      <div className="card pad" style={{ marginBottom: 16 }}>
        <div className="row" style={{ gap: 16 }}>
          <button
            className="avatar-btn"
            onClick={() => fileRef.current?.click()}
            title="点击更换头像"
            disabled={uploading}
          >
            {avatarSrc ? <img src={avatarSrc} alt="" /> : <span className="avatar-initial">{initial}</span>}
            <span className="avatar-mask">
              {uploading ? <RefreshCw size={16} className="spin" /> : <Camera size={16} />}
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files && e.target.files[0];
              e.target.value = '';
              if (f) void pickAvatar(f);
            }}
          />
          <div className="grow">
            <div className="row" style={{ gap: 8 }}>
              <span style={{ fontSize: 18, fontWeight: 600 }}>{user.name}</span>
              <span className="tag ok">{ROLE_LABEL[user.role] || user.role}</span>
            </div>
            <div className="small muted">注册于 {created}</div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn danger sm" onClick={onLogout}>
              <LogOut size={14} /> 退出登录
            </button>
          </div>
        </div>
      </div>

      {/* 子页签 */}
      <div className="subtabs" style={{ marginBottom: 14 }}>
        <button className={`subtab${tab === 'downloads' ? ' on' : ''}`} onClick={() => setTab('downloads')}>
          <Download size={14} /> 下载区
          <span className="subtab-badge">{tasks.length}</span>
        </button>
        <button className={`subtab${tab === 'favorites' ? ' on' : ''}`} onClick={() => setTab('favorites')}>
          <Heart size={14} /> 收藏
          <span className="subtab-badge">{favs.length}</span>
        </button>
        <button className={`subtab${tab === 'account' ? ' on' : ''}`} onClick={() => setTab('account')}>
          <KeyRound size={14} /> 账号
        </button>
      </div>

      {/* ───────── 下载区 ───────── */}
      {tab === 'downloads' && (
        <div className="card">
          <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
            <Download size={17} style={{ color: 'var(--jade)' }} />
            <div className="grow">
              <div style={{ fontWeight: 600 }}>下载区</div>
              <div className="small muted">
                已下载 <span className="mono">{doneCount}</span> · 记录 <span className="mono">{tasks.length}</span>
              </div>
            </div>
            <button className="btn sm ghost" onClick={loadTasks} disabled={tasksBusy}>
              <RefreshCw size={14} className={tasksBusy ? 'spin' : ''} /> 刷新
            </button>
            <button className="btn sm ghost" onClick={() => reveal('').catch(() => onGoDownloads())}>
              <FolderOpen size={14} /> 下载目录
            </button>
          </div>

          {tasks.length === 0 ? (
            <div className="pad small muted">
              还没有下载记录。去「资源库」打开资源下载，或到「下载中心」粘链接。
              <button className="btn sm" style={{ marginLeft: 10 }} onClick={onGoDownloads}>
                打开下载中心
              </button>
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
                        <div className="name" title={t.path || t.name}>
                          {t.name}
                        </div>
                        <div className="stat">
                          <span>
                            {fmtSize(t.received)}
                            {t.size ? ` / ${fmtSize(t.size)}` : ''}
                          </span>
                          <span>{STATUS_TEXT[t.status]}</span>
                          {t.status === 'done' && <span className="mono">已存到本机</span>}
                          {t.error && <span style={{ color: 'var(--danger)' }}>{t.error}</span>}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn sm ghost" title="打开所在文件夹" onClick={() => reveal(t.id)}>
                          <FolderOpen size={14} />
                        </button>
                        <button className="btn sm ghost" title="删除记录与文件" onClick={() => removeTask(t)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                    <div className={`progress ${cls}`} style={{ width: '100%' }}>
                      <i style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ───────── 收藏 ───────── */}
      {tab === 'favorites' && (
        <div className="card">
          <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
            <Heart size={17} style={{ color: 'var(--jade)' }} />
            <div className="grow">
              <div style={{ fontWeight: 600 }}>
                收藏 <span className="mono" style={{ color: 'var(--jade)' }}>{favs.length}</span>
              </div>
              <div className="small muted">和网站同步；点条目直接进详情页</div>
            </div>
            <button className="btn sm ghost" onClick={loadFavs} disabled={favBusy}>
              <RefreshCw size={14} className={favBusy ? 'spin' : ''} /> 刷新
            </button>
          </div>

          {favs.length === 0 ? (
            <div className="pad small muted">{favBusy ? '读取中…' : '还没有收藏。在资源详情页点「收藏」就会出现在这里。'}</div>
          ) : (
            <div className="list">
              {favs.map((f) => (
                <button
                  key={f.id}
                  className="item fav-row"
                  onClick={() => onOpenDetail(f.slug)}
                  title="打开详情"
                >
                  <span className="mono small muted" style={{ width: 92, flex: 'none' }}>{f.code}</span>
                  <div className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
                    <div className="name" title={f.title}>{f.title}</div>
                    <div className="stat">
                      <span>{f.category || '未分类'}</span>
                      <span>{new Date(f.created_at * 1000).toLocaleDateString('zh-CN')}</span>
                    </div>
                  </div>
                  <span
                    className="btn sm ghost"
                    role="button"
                    title="取消收藏"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await window.beatrice.fav.toggle(f.id);
                        setFavs((prev) => prev.filter((x) => x.id !== f.id));
                        toast('已取消收藏');
                      } catch (err) {
                        toast(String((err as Error).message || err), 'bad');
                      }
                    }}
                  >
                    <Heart size={14} />
                  </span>
                  <ExternalLink size={14} style={{ color: 'var(--muted)' }} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ───────── 账号 ───────── */}
      {tab === 'account' && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
              <KeyRound size={17} style={{ color: 'var(--jade)' }} />
              <div className="grow">
                <div style={{ fontWeight: 600 }}>修改密码</div>
                <div className="small muted">改的是网站账号的密码，网页端同步生效（其它设备会被踢下线）</div>
              </div>
            </div>
            <form className="pad" onSubmit={changePassword} style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
              <div className="field">
                <label>当前密码（验证码注册的账号可留空）</label>
                <input className="input" type="password" value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} />
              </div>
              <div className="field">
                <label>新密码（至少 8 位，含字母与数字）</label>
                <input className="input" type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
              </div>
              <button className="btn primary" type="submit" disabled={busy || !newPwd}>
                {busy && <Loader2 size={14} className="spin" />}
                保存新密码
              </button>
            </form>
          </div>

          <div className="card pad small muted" style={{ lineHeight: 2 }}>
            <div className="row" style={{ gap: 8, color: 'var(--text)', marginBottom: 6 }}>
              <ShieldCheck size={15} style={{ color: 'var(--jade)' }} /> 账号说明
            </div>
            这个账号就是 <span className="mono">{base}</span> 的账号：同一套密码、同一份收藏。
            <br />
            桌面端不保存密码，只保存一个 30 天有效的登录令牌；令牌在你改密码后立刻失效。
            <br />
            <span className="row" style={{ gap: 6, marginTop: 8 }}>
              <ShieldCheck size={14} /> 账号 ID <span className="mono">{user.id}</span>
            </span>
          </div>
        </>
      )}
    </>
  );
}
