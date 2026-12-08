import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  Layers,
  Loader2,
  Settings as SettingsIcon,
  User as UserIcon,
  Images,
  MessageSquare,
} from 'lucide-react';
import type { Announcement, Bootstrap, PanAccount, Settings, TaskView, UpdateInfo, User } from './types';
import LoginPage from './pages/Login';
import LibraryPage from './pages/Library';
import WorkPage, { type WorkTab } from './pages/Work';
import DetailPage from './pages/Detail';
import BooksPage from './pages/Books';
import MangaPage from './pages/Manga';
import ChannelPage from './pages/Channel';
import ReaderWin from './pages/ReaderWin';
import SplashCanvas from './splash/SplashCanvas';
import SettingsPage from './pages/Settings';
import ProfilePage from './pages/Profile';
import brandImg from './assets/brand.png';
import { Toasts, type ToastItem } from './components/Toasts';
import UpdateDialog from './components/UpdateDialog';
import AnnouncementDialog from './components/AnnouncementDialog';

type PageKey = 'library' | 'work' | 'books' | 'manga' | 'channel' | 'detail' | 'settings' | 'profile';

const NAV: { key: PageKey; name: string; icon: typeof Download }[] = [
  { key: 'library', name: '资源库', icon: Layers },
  { key: 'work', name: '下载中心', icon: Download },
  { key: 'books', name: '书库', icon: BookOpen },
  { key: 'manga', name: '漫画', icon: Images },
  { key: 'channel', name: '频道', icon: MessageSquare },
  { key: 'settings', name: '设置', icon: SettingsIcon },
];

const WORK_TITLE: Record<WorkTab, { h: string; p: string }> = {
  parse: { h: '下载中心 · 解析', p: '粘贴分享链接，浏览内容，一键下载到本机' },
  pan: { h: '下载中心 · 网盘', p: '登录后即可自动携带凭证解析与下载' },
  downloads: { h: '下载中心 · 下载', p: '分片并发 · 断点重下 · 本机直连' },
};

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [page, setPage] = useState<PageKey>('library');
  const [splashDone, setSplashDone] = useState(false);
  const readerHash = typeof location !== 'undefined' && location.hash.startsWith('#reader') ? location.hash.slice(1) : '';
  if (readerHash) {
    const rp = new URLSearchParams(readerHash.replace(/^reader\??/, ''));
    const rsrc = (rp.get('src') === 'pill' ? 'pill' : 'mdx') as 'mdx' | 'pill';
    return <ReaderWin src={rsrc} mid={rp.get('mid') || ''} ci={Number(rp.get('ci') || 0)} />;
  }
  const [detailSlug, setDetailSlug] = useState('');
  const [detailFrom, setDetailFrom] = useState<PageKey>('library');
  const [workTab, setWorkTab] = useState<WorkTab>('parse');
  const [parseSeed, setParseSeed] = useState<{ url: string; code: string } | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [upd, setUpd] = useState<UpdateInfo | null>(null);
  const [anns, setAnns] = useState<Announcement[]>([]);
  const [accounts, setAccounts] = useState<Record<string, PanAccount>>({});
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const toast = useCallback((text: string, kind: 'ok' | 'bad' = 'ok') => {
    seq.current += 1;
    const id = `t${seq.current}`;
    setToasts((prev) => [...prev, { id, text, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3600);
  }, []);

  const refresh = useCallback(async () => {
    const data = await window.beatrice.bootstrap();
    setBoot(data);
    setUser(data.user);
    setSettings(data.settings);
    setAccounts(data.accounts || {});
    setTasks(data.tasks || []);
  }, []);

  useEffect(() => {
    refresh()
      .catch((e) => toast(String(e.message || e), 'bad'))
      .finally(() => setBooting(false));
  }, [refresh, toast]);

  // 公告：启动后拉一次，只弹没读过的那几条
  useEffect(() => {
    if (booting) return;
    let alive = true;
    (async () => {
      try {
        const [res, seen] = await Promise.all([
          window.beatrice.ann.list(),
          window.beatrice.ann.seenIds(),
        ]);
        if (!alive) return;
        const seenSet = new Set(seen || []);
        setAnns((res.items || []).filter((a) => !seenSet.has(a.id)));
      } catch {
        /* 离线忽略 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [booting]);

  // 更新：启动后按设置自动检测；强制更新时弹窗不可关闭
  useEffect(() => {
    if (booting) return;
    if (settings && settings.autoUpdate === false) return;
    let alive = true;
    window.beatrice.update
      .check()
      .then((info) => {
        if (alive && info && info.available) setUpd(info);
      })
      .catch(() => {
        /* 离线/站点异常时不打扰用户 */
      });
    return () => {
      alive = false;
    };
  }, [booting, settings?.autoUpdate]);

  // 主题：深色 / 浅色 / 跟随系统（system 时监听系统变化）
  useEffect(() => {
    const pref = settings?.theme ?? 'dark';
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = pref === 'system' ? mq.matches : pref === 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    };
    apply();
    if (pref !== 'system') return;
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  useEffect(() => {
    const off = window.beatrice.onTask((t) => {
      setTasks((prev) => {
        const i = prev.findIndex((x) => x.id === t.id);
        if (i < 0) return [t, ...prev];
        const next = prev.slice();
        next[i] = t;
        return next;
      });
    });
    return off;
  }, []);

  // 登录态看护：任何 401 立刻踢回登录页；每 5 分钟 + 窗口聚焦时回表核验
  useEffect(() => {
    const off = window.beatrice.onAuthExpired((p) => {
      setUser(null);
      toast(p?.message || '登录已失效，请重新登录', 'bad');
    });

    const verify = async () => {
      try {
        const u = await window.beatrice.auth.me();
        if (!u) {
          setUser(null);
          toast('登录已失效，请重新登录', 'bad');
        } else {
          setUser((prev) => (prev ? { ...prev, ...u } : prev));
        }
      } catch {
        /* 网络问题时不动登录态 */
      }
    };

    const timer = window.setInterval(verify, 5 * 60 * 1000);
    const onFocus = () => void verify();
    window.addEventListener('focus', onFocus);
    return () => {
      off();
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [toast]);

  const providers = boot?.providers ?? [];

  const title = useMemo(() => {
    if (page === 'library') return { h: '资源库', p: '站点全部资源，点开即可取链下载' };
    if (page === 'work') return WORK_TITLE[workTab];
    if (page === 'books') return { h: '书库', p: '轻小说 · 国产小说 · 在线书源 · 标签 / 搜索 / 点开即读' };
    if (page === 'manga') return { h: '漫画', p: '统一搜索 · MangaDex 首页 · 多源可扩展' };
    if (page === 'channel') return { h: '频道', p: '社区动态 · 公共群聊' };
    if (page === 'settings') return { h: '设置', p: '应用行为与解析下载参数' };
    if (page === 'detail') return { h: '资源详情', p: '查看信息、收藏与下载' };
    return { h: '我的', p: '下载 · 收藏 · 账号' };
  }, [page, workTab]);

  if (booting || !splashDone) {
    // 启动阶段直接播开屏动画（取代原来的转圈）；点一下可跳过
    return (
      <div
        className="splash-overlay"
        onClick={() => setSplashDone(true)}
        title="点击跳过"
      >
        <SplashCanvas onDone={() => setSplashDone(true)} />
        {booting && splashDone && (
          <div className="splash-tip">正在载入资源…</div>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginPage
          onDone={async () => {
            await refresh();
            setPage('work');
            setWorkTab('parse');
          }}
          toast={toast}
          siteBase={boot?.siteBase}
        />
        <Toasts items={toasts} />
      </>
    );
  }

  const activeCount = tasks.filter((t) => t.status === 'downloading').length;

  return (
    <>
      <div className="shell">
        <aside className="rail">
          <div className="rail-brand">
            <img src={brandImg} alt="碧翠丝资源" />
          </div>
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                className={`rail-item${page === item.key ? ' on' : ''}`}
                onClick={() => setPage(item.key)}
              >
                <Icon size={19} strokeWidth={1.8} />
                <span>{item.name}</span>
              </button>
            );
          })}
          <button
            className={`rail-item${page === 'profile' ? ' on' : ''}`}
            onClick={() => setPage('profile')}
            style={{ marginTop: 'auto' }}
          >
            <UserIcon size={19} strokeWidth={1.8} />
            <span>我的</span>
          </button>
          <div className="rail-foot">
            {user.name}
            <br />v{boot?.appVersion ?? '0.1.0'}
          </div>
        </aside>

        <main className="main">
          <header className="topbar">
            <div>
              <h1>{title.h}</h1>
              <p>{title.p}</p>
            </div>
            <div className="row small muted">
              <span>
                线程 <b style={{ color: 'var(--jade)' }}>{settings?.threads ?? 32}</b>
              </span>
              <span>·</span>
              <span>
                任务 <b style={{ color: 'var(--jade)' }}>{activeCount}</b>/{settings?.maxTasks ?? 3}
              </span>
            </div>
          </header>

          <div className="content">
            {page === 'library' && (
              <LibraryPage
                siteBase={settings?.siteBase || 'https://ttals.com'}
                toast={toast}
                onParse={(url, code) => {
                  setParseSeed({ url, code });
                  setWorkTab('parse');
                  setPage('work');
                }}
                onDownload={async (url, name) => {
                  try {
                    await window.beatrice.dl.addDirect({ url, name });
                    setTasks(await window.beatrice.dl.list());
                    setWorkTab('downloads');
                    setPage('work');
                    toast('已加入下载队列，正在软件内下载');
                  } catch (e) {
                    toast(String((e as Error).message || e), 'bad');
                  }
                }}
                onOpen={(slug) => {
                  setDetailFrom('library');
                  setDetailSlug(slug);
                  setPage('detail');
                }}
              />
            )}
            {page === 'books' && <BooksPage toast={toast} />}
            {page === 'manga' && <MangaPage toast={toast} />}
            {page === 'channel' && <ChannelPage toast={toast} />}
            {page === 'work' && (
              <WorkPage
                tab={workTab}
                onTab={setWorkTab}
                settings={settings!}
                providers={providers}
                accounts={accounts}
                tasks={tasks}
                toast={toast}
                onTasksRefresh={setTasks}
                onAccountsChanged={async () => {
                  const data = await window.beatrice.bootstrap();
                  setAccounts(data.accounts || {});
                }}
                parseSeed={parseSeed}
                onSeedConsumed={() => setParseSeed(null)}
              />
            )}
            {page === 'detail' && detailSlug && (
              <DetailPage
                slug={detailSlug}
                siteBase={settings?.siteBase || 'https://ttals.com'}
                toast={toast}
                onBack={() => setPage(detailFrom)}
                onParse={(url, code) => {
                  setParseSeed({ url, code });
                  setWorkTab('parse');
                  setPage('work');
                }}
                onDownload={async (url, name) => {
                  try {
                    await window.beatrice.dl.addDirect({ url, name });
                    setTasks(await window.beatrice.dl.list());
                    setWorkTab('downloads');
                    setPage('work');
                    toast('已加入下载队列，正在软件内下载');
                  } catch (e) {
                    toast(String((e as Error).message || e), 'bad');
                  }
                }}
              />
            )}
            {page === 'settings' && (
              <SettingsPage
                settings={settings!}
                toast={toast}
                onSaved={setSettings}
                appVersion={boot?.appVersion ?? ''}
                userData={boot?.userData ?? ''}
              />
            )}
            {page === 'profile' && (
              <ProfilePage
                user={user}
                siteBase={settings?.siteBase || 'https://ttals.com'}
                toast={toast}
                onUser={(u) => setUser(u)}
                onOpenDetail={(slug: string) => {
                  setDetailFrom('profile');
                  setDetailSlug(slug);
                  setPage('detail');
                }}
                onGoDownloads={() => setPage('work')}
                onLogout={async () => {
                  await window.beatrice.auth.logout();
                  setUser(null);
                }}
              />
            )}
          </div>
        </main>
      </div>
      <Toasts items={toasts} />
      {upd && <UpdateDialog info={upd} onClose={() => setUpd(null)} toast={toast} />}
      {anns.length > 0 && (
        <AnnouncementDialog
          items={anns}
          onClose={(ids) => {
            setAnns([]);
            window.beatrice.ann.seen(ids).catch(() => {});
          }}
        />
      )}
    </>
  );
}
