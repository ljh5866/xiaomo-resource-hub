import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  Cloud,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { Catalog, CatalogBook, FavBook, OnlineBook, OnlineSearch } from '../types';
import CnBooks from './CnBooks';

type Tab = 'ln' | 'cn' | 'fav';
type SortKey = 'updated' | 'title' | 'author';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'updated', label: '最近更新' },
  { key: 'title', label: '书名' },
  { key: 'author', label: '作者' },
];

const PAGE = 60;
const cn = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万` : `${n}`);

export default function BooksPage({ toast }: { toast: (text: string, kind?: 'ok' | 'bad') => void }) {
  const [tab, setTab] = useState<Tab>('ln');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<SortKey>('updated');
  const [visible, setVisible] = useState(PAGE);
  const [detail, setDetail] = useState<OnlineBook | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [cacheStat, setCacheStat] = useState<{ chapters: number; bytes: number } | null>(null);
  const [growBusy, setGrowBusy] = useState(false);

  // 收藏（本地，两个源共用一套）
  const [favs, setFavs] = useState<FavBook[]>([]);
  const favSet = useMemo(() => new Set(favs.map((f) => f.key)), [favs]);
  const keyOf = (source: 'linovelib' | 'wodushu', id: string) => `${source === 'wodushu' ? 'cn' : 'ln'}:${id}`;

  useEffect(() => {
    window.beatrice.bookFav
      .list()
      .then(setFavs)
      .catch(() => {});
  }, []);

  const toggleFav = useCallback(
    async (book: { id: string; title: string; author?: string; cover?: string; cat?: string }, source: 'linovelib' | 'wodushu') => {
      try {
        const r = await window.beatrice.bookFav.toggle(keyOf(source, book.id), { ...book, source });
        setFavs(r.list);
      } catch (e) {
        toast(`收藏失败：${(e as Error).message || e}`, 'bad');
      }
    },
    [toast],
  );

  // 源站搜索（本地索引不够用时才走，需要验证码）
  const [remote, setRemote] = useState<OnlineSearch['results'] | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [verify, setVerify] = useState<{ q: string; challenge: string; img: string } | null>(null);
  const [code, setCode] = useState('');

  const loadCatalog = useCallback(async () => {
    try {
      const data = await window.beatrice.bs.catalog();
      setCatalog(data);
      window.beatrice.bs.stats().then(setCacheStat).catch(() => {});
    } catch (e) {
      toast(`书目加载失败：${(e as Error).message || e}`, 'bad');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const books = catalog?.books ?? [];
  const tags = catalog?.tags ?? [];

  const list = useMemo(() => {
    const kw = q.trim().toLowerCase();
    let out = books.filter((b) => {
      if (tag && !b.tags.includes(tag)) return false;
      if (!kw) return true;
      return (
        b.title.toLowerCase().includes(kw) ||
        b.author.toLowerCase().includes(kw) ||
        b.tags.some((t) => t.toLowerCase().includes(kw))
      );
    });
    out = out.slice().sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh-Hans-CN');
      if (sort === 'author') return a.author.localeCompare(b.author, 'zh-Hans-CN');
      return String(b.updated).localeCompare(String(a.updated));
    });
    return out;
  }, [books, q, tag, sort]);

  useEffect(() => {
    setVisible(PAGE);
  }, [q, tag, sort]);

  const shown = remote && remote.length ? null : list.slice(0, visible);

  const openBook = async (
    b: {
      id: string;
      title: string;
      author?: string;
      cover?: string;
      tags?: string[];
      category?: string;
      status?: string;
      updated?: string;
      intro?: string;
      chapters?: { index: number; cid: string; title: string; vol: string }[];
    },
    force = false,
  ) => {
    // 先用索引里的元数据把详情页画出来（0 等待），目录在后台取
    setDetail({
      id: b.id,
      source: 'linovelib',
      title: b.title,
      author: b.author || '',
      tags: b.tags || [],
      category: b.category || '',
      status: b.status || '',
      updated: b.updated || '',
      intro: b.intro || '',
      cover: b.cover || '',
      chapters: b.chapters || [],
      cached: false,
    });
    setDetailBusy(true);
    try {
      const meta = await window.beatrice.bs.meta(b.id, force);
      setDetail(meta);
      if (meta.catalogError) toast('目录暂时取不到，点「重试」再试一次', 'bad');
      window.beatrice.bs.stats().then(setCacheStat).catch(() => {});
    } catch (e) {
      toast(`取目录失败：${(e as Error).message || e}`, 'bad');
    } finally {
      setDetailBusy(false);
    }
  };

  const read = async (index = 0) => {
    if (!detail) return;
    try {
      await window.beatrice.reader.open({
        id: detail.id,
        title: detail.title,
        chapter: index,
        source: 'linovelib',
      });
      toast('已打开阅读窗口');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  };

  // —— 源站搜索（兜底） ——
  const showVerify = async (kw: string, challenge: string, captchaUrl: string) => {
    try {
      const img = await window.beatrice.bs.captcha(captchaUrl);
      setVerify({ q: kw, challenge, img });
      setCode('');
    } catch (e) {
      toast(`验证码加载失败：${(e as Error).message || e}`, 'bad');
    }
  };

  const remoteSearch = async (kw: string) => {
    if (!kw.trim()) return;
    setRemoteBusy(true);
    try {
      const r = await window.beatrice.bs.search(kw.trim());
      if (r.needCode) await showVerify(kw.trim(), r.challenge || '', r.captchaUrl || '');
      else {
        setRemote(r.results || []);
        if (!(r.results || []).length) toast('源站也没搜到', 'bad');
      }
    } catch (e) {
      toast(`源站搜索失败：${(e as Error).message || e}`, 'bad');
    } finally {
      setRemoteBusy(false);
    }
  };

  const submitCode = async () => {
    if (!verify || !code.trim()) return;
    setRemoteBusy(true);
    try {
      const r = await window.beatrice.bs.searchCode(verify.q, verify.challenge, code.trim());
      if (r.needCode) {
        await showVerify(verify.q, r.challenge || '', r.captchaUrl || '');
        toast('验证码不对，换一张', 'bad');
      } else {
        setVerify(null);
        setRemote(r.results || []);
        toast(`验证通过，30 分钟内免验证（${(r.results || []).length} 个结果）`);
      }
    } catch (e) {
      toast(`搜索失败：${(e as Error).message || e}`, 'bad');
    } finally {
      setRemoteBusy(false);
    }
  };

  if (tab === 'ln' && detail) {
    return (
      <div className="bk-detail">
        <div className="bk-detail-bar">
          <button
            className="btn ghost"
            onClick={() => {
              setDetail(null);
              window.beatrice.bs.stats().then(setCacheStat).catch(() => {});
            }}
          >
            <ChevronLeft size={14} /> 返回书目
          </button>
          <div className="grow" />
          <span className="muted small">
            <Cloud size={13} /> 在线 · 边看边缓存
          </span>
          <button
            className={`btn ghost bk-fav-btn${favSet.has(keyOf('linovelib', detail.id)) ? ' on' : ''}`}
            title={favSet.has(keyOf('linovelib', detail.id)) ? '取消收藏' : '收藏这本书'}
            onClick={() =>
              void toggleFav(
                { id: detail.id, title: detail.title, author: detail.author, cover: detail.cover, cat: detail.category },
                'linovelib',
              )
            }
          >
            <Star size={14} fill={favSet.has(keyOf('linovelib', detail.id)) ? 'currentColor' : 'none'} />
            {favSet.has(keyOf('linovelib', detail.id)) ? '已收藏' : '收藏'}
          </button>
          <button className="btn primary" onClick={() => void read(0)} disabled={!detail.chapters.length}>
            开始阅读
          </button>
        </div>

        <div className="bk-detail-main">
          <div className="bk-detail-cover">
            {detail.cover ? (
              <img src={detail.cover} alt={detail.title} />
            ) : (
              <div className="bk-cover-fallback">
                <span>{detail.title.slice(0, 1)}</span>
              </div>
            )}
          </div>
          <div className="bk-detail-info">
            <h2>{detail.title}</h2>
            <div className="muted small">{detail.author || '佚名'}</div>
            <div className="bk-tags" style={{ marginTop: 10 }}>
              {detail.tags.map((t) => (
                <span key={t} className="bk-tag">
                  {t}
                </span>
              ))}
            </div>
            <div className="bk-meta">
              <span>文库 {detail.category || '—'}</span>
              <span>状态 {detail.status || '—'}</span>
              <span>更新 {detail.updated || '—'}</span>
              <span>{detail.chapters.length} 章</span>
              {detail.cached && <span>目录已缓存</span>}
            </div>
            <p className="bk-intro">{detail.intro || '这本书还没有简介。'}</p>
          </div>
        </div>

        <div className="bk-toc">
          <div className="bk-toc-head">
            <span>目录</span>
            <span className="muted small">
              {detail.chapters.length ? (
                `${detail.chapters.length} 章 · 点哪章读哪章`
              ) : detailBusy ? (
                '正在取目录…'
              ) : (
                <button className="btn ghost" onClick={() => void openBook(detail, true)}>
                  目录取不到，重试
                </button>
              )}
            </span>
          </div>
          <div className="bk-toc-list">
            {detail.chapters.map((c) => (
              <button key={c.cid} className="bk-toc-item" onClick={() => void read(c.index)}>
                <span className="bk-toc-no">{c.index + 1}</span>
                <span className="bk-toc-title">{c.title}</span>
                <span className="muted small">{c.vol}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const cards: CatalogBook[] =
    remote && remote.length
      ? remote.map((r) => ({
          id: r.id,
          title: r.title,
          cover: r.cover,
          author: r.author || '',
          tags: [],
          category: '',
          status: '',
          updated: '',
          intro: '',
        }))
      : shown ?? [];

  return (
    <div className="bk">
      <div className="bk-tabs">
        <button className={`bk-tab${tab === 'ln' ? ' on' : ''}`} onClick={() => setTab('ln')}>
          轻小说
        </button>
        <button className={`bk-tab${tab === 'cn' ? ' on' : ''}`} onClick={() => setTab('cn')}>
          国产小说
        </button>
        <button className={`bk-tab${tab === 'fav' ? ' on' : ''}`} onClick={() => setTab('fav')}>
          <Star size={13} fill={tab === 'fav' ? 'currentColor' : 'none'} /> 收藏 {favs.length ? favs.length : ''}
        </button>
        <div className="grow" />
        {tab === 'ln' && (
          <>
            <span className="muted small">
              {catalog ? `书目 ${catalog.total} 本 · ${tags.length} 个标签` : '书目加载中…'}
            </span>
            <button className="btn ghost" onClick={() => void loadCatalog()} title="重新读书目索引">
              <RefreshCw size={14} /> 刷新
            </button>
            <button
              className="btn ghost"
              disabled={growBusy}
              title="从源站 sitemap 再抓 30 本的书目（只要元数据，不是正文）"
              onClick={async () => {
                setGrowBusy(true);
                try {
                  const r = await window.beatrice.bs.grow(30);
                  await loadCatalog();
                  toast(`补了 ${r.added} 本，书目共 ${r.total} 本`);
                } catch (e) {
                  toast(`补书目失败：${(e as Error).message || e}`, 'bad');
                } finally {
                  setGrowBusy(false);
                }
              }}
            >
              {growBusy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} 补书目
            </button>
          </>
        )}
      </div>

      {tab === 'cn' ? (
        <CnBooks toast={toast} favs={favs} favSet={favSet} onToggleFav={toggleFav} />
      ) : tab === 'fav' ? (
        <div className="bk-favs">
          {favs.length === 0 ? (
            <div className="bk-empty">
              <Star size={30} />
              <div className="bk-empty-title">还没有收藏</div>
              <div className="muted small">在轻小说 / 国产小说的卡片或详情页点「收藏」，就会出现在这里。</div>
            </div>
          ) : (
            <div className="bk-favlist">
              {favs.map((f) => (
                <div key={f.key} className="bk-favrow">
                  <div className="bk-fav-cover">
                    {f.cover ? (
                      <img src={f.cover} alt={f.title} loading="lazy" />
                    ) : (
                      <div className="bk-cover-fallback">
                        <span>{f.title.slice(0, 1)}</span>
                      </div>
                    )}
                  </div>
                  <div className="bk-fav-info">
                    <div className="bk-fav-title" title={f.title}>
                      {f.title}
                    </div>
                    <div className="muted small">
                      {f.author || '佚名'} · {f.source === 'wodushu' ? '国产' : '轻小说'}
                      {f.cat ? ` · ${f.cat}` : ''}
                    </div>
                  </div>
                  <button
                    className="btn small"
                    onClick={() =>
                      void window.beatrice.reader
                        .open({ id: f.id, title: f.title, chapter: 0, source: f.source })
                        .catch((e) => toast(String((e as Error).message || e), 'bad'))
                    }
                  >
                    <BookOpen size={13} /> 继续阅读
                  </button>
                  <button className="btn ghost small" onClick={() => void toggleFav({ id: f.id, title: f.title }, f.source)}>
                    取消收藏
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="bk-toolbar">
            <label className="bk-search">
              <Search size={15} />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setRemote(null);
                }}
                placeholder="搜书名 / 作者 / 标签（本地索引，即时）"
                spellCheck={false}
              />
              {q && (
                <button
                  className="bk-search-clear"
                  onClick={() => {
                    setQ('');
                    setRemote(null);
                  }}
                  title="清空"
                >
                  <X size={13} />
                </button>
              )}
            </label>
            <div className="bk-sorts">
              {SORTS.map((s) => (
                <button key={s.key} className={`bk-sort${sort === s.key ? ' on' : ''}`} onClick={() => setSort(s.key)}>
                  {s.label}
                </button>
              ))}
            </div>
            <button className="btn ghost" onClick={() => void remoteSearch(q)} disabled={remoteBusy || !q.trim()}>
              {remoteBusy ? <Loader2 size={14} className="spin" /> : <Cloud size={14} />} 源站搜索
            </button>
            {cacheStat && (
              <span className="muted small">
                已缓存 {cacheStat.chapters} 章 · {(cacheStat.bytes / 1024 / 1024).toFixed(1)} MB
              </span>
            )}
          </div>

          <div className="bk-tagrow">
            <button className={`bk-tag${tag ? '' : ' on'}`} onClick={() => setTag('')}>
              全部 {books.length}
            </button>
            {tags.slice(0, 40).map((t) => (
              <button
                key={t.name}
                className={`bk-tag${tag === t.name ? ' on' : ''}`}
                onClick={() => setTag(tag === t.name ? '' : t.name)}
              >
                {t.name} {t.count}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="bk-grid">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="bk-card">
                  <div className="bk-cover bk-skel" />
                  <div className="bk-card-title bk-skel-line" />
                </div>
              ))}
            </div>
          ) : cards.length === 0 ? (
            <div className="bk-empty">
              <BookOpen size={30} />
              <div className="bk-empty-title">{remote ? '源站没搜到' : '没有匹配的书'}</div>
              <div className="muted small">
                {q ? `本地书目里没有「${q}」，可以点右上「源站搜索」试一次（要过验证码）。` : '换个标签试试。'}
              </div>
            </div>
          ) : (
            <>
              <div className="bk-grid">
                {cards.map((b) => (
                  <div
                    key={b.id}
                    data-bid={b.id}
                    className="bk-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => void openBook(b)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void openBook(b);
                    }}
                  >
                    <button
                      className={`bk-star${favSet.has(keyOf('linovelib', b.id)) ? ' on' : ''}`}
                      title={favSet.has(keyOf('linovelib', b.id)) ? '取消收藏' : '收藏'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleFav(
                          { id: b.id, title: b.title, author: b.author, cover: b.cover, cat: b.category },
                          'linovelib',
                        );
                      }}
                    >
                      <Star size={14} fill={favSet.has(keyOf('linovelib', b.id)) ? 'currentColor' : 'none'} />
                    </button>
                    <div className="bk-cover">
                      {b.cover ? (
                        <img src={b.cover} alt={b.title} loading="lazy" />
                      ) : (
                        <div className="bk-cover-fallback">
                          <span>{b.title.slice(0, 1)}</span>
                        </div>
                      )}
                    </div>
                    <div className="bk-card-title" title={b.title}>
                      {b.title}
                    </div>
                    <div className="bk-card-sub">{b.author || '佚名'}</div>
                    <div className="bk-card-tags">
                      {(b.tags || []).slice(0, 2).map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                    {b.updated && <div className="bk-card-foot">{String(b.updated).slice(0, 10)}</div>}
                  </div>
                ))}
              </div>
              {!remote && visible < list.length && (
                <div className="bk-more">
                  <button className="btn" onClick={() => setVisible((v) => v + PAGE)}>
                    再加载 {Math.min(PAGE, list.length - visible)} 本（还有 {list.length - visible}）
                  </button>
                  <span className="muted small">
                    已显示 {Math.min(visible, list.length)} / {list.length} · 共 {cn(list.length)} 本
                  </span>
                </div>
              )}
            </>
          )}
        </>
      )}

      {detailBusy && (
        <div className="bk-loading">
          <Loader2 size={18} className="spin" /> 正在取书目…
        </div>
      )}

      {verify && (
        <div className="modal-mask" onClick={() => setVerify(null)}>
          <div className="modal bk-captcha" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>源站搜索验证</h3>
              <button className="modal-x" onClick={() => setVerify(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <p className="muted small" style={{ marginTop: 0 }}>
                源站要求输入一次图形验证码；通过后 30 分钟内再搜不用验证。
              </p>
              <img src={verify.img} alt="验证码" className="bk-captcha-img" />
              <input
                className="bk-captcha-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitCode();
                }}
                maxLength={4}
                placeholder="4 位验证码"
                autoFocus
              />
            </div>
            <div className="modal-foot">
              <button className="btn ghost" onClick={() => setVerify(null)}>
                取消
              </button>
              <button className="btn primary" onClick={() => void submitCode()} disabled={remoteBusy || !code.trim()}>
                {remoteBusy ? <Loader2 size={14} className="spin" /> : null} 验证并搜索
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
