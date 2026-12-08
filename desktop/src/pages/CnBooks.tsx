import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, Cloud, Loader2, RefreshCw, Search, Star, X } from 'lucide-react';
import type { CnBook, CnCatalog, FavBook } from '../types';

type SortKey = 'title' | 'author' | 'status';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'title', label: '书名' },
  { key: 'author', label: '作者' },
  { key: 'status', label: '状态' },
];
const PAGE = 60;
const hue = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
};

export default function CnBooks({
  toast,
  favSet,
  onToggleFav,
}: {
  toast: (text: string, kind?: 'ok' | 'bad') => void;
  favs: FavBook[];
  favSet: Set<string>;
  onToggleFav: (book: { id: string; title: string; author?: string; cover?: string; cat?: string }, source: 'linovelib' | 'wodushu') => Promise<void>;
}) {
  const [catalog, setCatalog] = useState<CnCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<SortKey>('title');
  const [visible, setVisible] = useState(PAGE);
  const [detail, setDetail] = useState<CnBook | null>(null);
  const [busy, setBusy] = useState(false);
  const [tocPages, setTocPages] = useState(1);
  const [tocAll, setTocAll] = useState<{ cid: string; title: string }[]>([]);
  const [stats, setStats] = useState<{ chapters: number; bytes: number } | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const attempted = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const data = await window.beatrice.cn.catalog();
      setCatalog(data);
      window.beatrice.cn.stats().then(setStats).catch(() => {});
    } catch (e) {
      toast(`国产书目加载失败：${(e as Error).message || e}`, 'bad');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const books = catalog?.books ?? [];
  const tags = catalog?.tags ?? [];

  const list = useMemo(() => {
    const kw = q.trim().toLowerCase();
    let out = books.filter((b) => {
      if (tag && !b.tags.includes(tag)) return false;
      if (!kw) return true;
      return b.title.toLowerCase().includes(kw) || b.author.toLowerCase().includes(kw);
    });
    out = out.slice().sort((a, b) => {
      if (sort === 'author') return a.author.localeCompare(b.author, 'zh-Hans-CN');
      if (sort === 'status') return (a.status || '').localeCompare(b.status || '', 'zh-Hans-CN');
      return a.title.localeCompare(b.title, 'zh-Hans-CN');
    });
    return out;
  }, [books, q, tag, sort]);

  useEffect(() => setVisible(PAGE), [q, tag, sort]);

  const shown = useMemo(() => list.slice(0, visible), [list, visible]);

  // 列表页封面几乎都是 nocover：按需从书页取，前 30 张、3 并发，失败就留渐变占位
  useEffect(() => {
    const targets = shown
      .slice(0, 30)
      .map((b) => b.id)
      .filter((id) => !covers[id] && !attempted.current.has(id));
    if (!targets.length) return;
    let cancelled = false;
    (async () => {
      for (let i = 0; i < targets.length; i += 3) {
        if (cancelled) return;
        const batch = targets.slice(i, i + 3);
        batch.forEach((id) => attempted.current.add(id));
        const res = await Promise.all(batch.map((id) => window.beatrice.cn.cover(id).catch(() => '')));
        if (cancelled) return;
        const next: Record<string, string> = {};
        batch.forEach((id, k) => {
          if (res[k]) next[id] = res[k];
        });
        if (Object.keys(next).length) setCovers((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shown, covers]);

  const openBook = async (b: { id: string; title: string; author?: string; cover?: string; intro?: string; category?: string; status?: string }) => {
    setDetail({
      id: b.id,
      source: 'wodushu',
      title: b.title,
      author: b.author || '',
      category: b.category || '',
      status: b.status || '',
      cover: b.cover || '',
      intro: b.intro || '',
      chapters: [],
      pageCount: 1,
    });
    setTocAll([]);
    setTocPages(1);
    setBusy(true);
    try {
      const meta = await window.beatrice.cn.meta(b.id);
      setDetail(meta);
      setTocAll(meta.chapters || []);
    } catch (e) {
      toast(`取目录失败：${(e as Error).message || e}`, 'bad');
    } finally {
      setBusy(false);
    }
  };

  const loadMoreToc = async () => {
    if (!detail || tocPages >= detail.pageCount) return;
    setBusy(true);
    try {
      const next = await window.beatrice.cn.toc(detail.id, tocPages + 1);
      setTocAll((prev) => [...prev, ...next.chapters]);
      setTocPages(next.page);
    } catch (e) {
      toast(`目录第 ${tocPages + 1} 页取不到：${(e as Error).message || e}`, 'bad');
    } finally {
      setBusy(false);
    }
  };

  const read = async (index = 0) => {
    if (!detail) return;
    try {
      await window.beatrice.reader.open({
        id: detail.id,
        title: detail.title,
        chapter: index,
        source: 'wodushu',
      });
      toast('已打开阅读窗口');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  };

  if (detail) {
    return (
      <div className="bk-detail">
        <div className="bk-detail-bar">
          <button className="btn ghost" onClick={() => setDetail(null)}>
            <ChevronLeft size={14} /> 返回书目
          </button>
          <div className="grow" />
          <span className="muted small">
            <Cloud size={13} /> 在线 · 边看边缓存
          </span>
          <button
            className={`btn ghost bk-fav-btn${favSet.has(`cn:${detail.id}`) ? ' on' : ''}`}
            title={favSet.has(`cn:${detail.id}`) ? '取消收藏' : '收藏这本书'}
            onClick={() =>
              void onToggleFav(
                {
                  id: detail.id,
                  title: detail.title,
                  author: detail.author,
                  cover: covers[detail.id] || detail.cover,
                  cat: detail.category,
                },
                'wodushu',
              )
            }
          >
            <Star size={14} fill={favSet.has(`cn:${detail.id}`) ? 'currentColor' : 'none'} />
            {favSet.has(`cn:${detail.id}`) ? '已收藏' : '收藏'}
          </button>
          <button className="btn primary" onClick={() => void read(0)} disabled={!tocAll.length}>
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
              {[detail.category, detail.status].filter(Boolean).map((t) => (
                <span key={t} className="bk-tag">
                  {t}
                </span>
              ))}
            </div>
            <div className="bk-meta">
              <span>类别 {detail.category || '—'}</span>
              <span>状态 {detail.status || '—'}</span>
              <span>
                {tocAll.length} / {detail.pageCount > 1 ? `${detail.pageCount} 页` : '1 页'} 章节已载入
              </span>
            </div>
            <p className="bk-intro">{detail.intro || '这本书还没有简介。'}</p>
          </div>
        </div>

        <div className="bk-toc">
          <div className="bk-toc-head">
            <span>目录</span>
            <span className="muted small">
              {tocAll.length ? `${tocAll.length} 章已载入` : busy ? '正在取目录…' : '目录取不到，重试'}
            </span>
          </div>
          <div className="bk-toc-list">
            {tocAll.map((c, i) => (
              <button key={c.cid} className="bk-toc-item" onClick={() => void read(i)}>
                <span className="bk-toc-no">{i + 1}</span>
                <span className="bk-toc-title">{c.title}</span>
              </button>
            ))}
          </div>
          {tocPages < detail.pageCount && (
            <div className="bk-more">
              <button className="btn" onClick={() => void loadMoreToc()} disabled={busy}>
                {busy ? <Loader2 size={14} className="spin" /> : null} 加载第 {tocPages + 1} 页目录（共 {detail.pageCount} 页）
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="bk-toolbar">
        <label className="bk-search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜书名 / 作者（本地索引，即时）"
            spellCheck={false}
          />
          {q && (
            <button className="bk-search-clear" onClick={() => setQ('')} title="清空">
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
        <span className="muted small">{catalog ? `书目 ${catalog.total} 本 · ${tags.length} 个标签` : '加载中…'}</span>
        <button className="btn ghost" onClick={() => void load()} title="重新读书目">
          <RefreshCw size={14} /> 刷新
        </button>
        {stats && (
          <span className="muted small">
            已缓存 {stats.chapters} 章 · {(stats.bytes / 1024 / 1024).toFixed(1)} MB
          </span>
        )}
      </div>

      <div className="bk-tagrow">
        <button className={`bk-tag${tag ? '' : ' on'}`} onClick={() => setTag('')}>
          全部 {books.length}
        </button>
        {tags.slice(0, 40).map((t) => (
          <button key={t.name} className={`bk-tag${tag === t.name ? ' on' : ''}`} onClick={() => setTag(tag === t.name ? '' : t.name)}>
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
      ) : shown.length === 0 ? (
        <div className="bk-empty">
          <BookOpen size={30} />
          <div className="bk-empty-title">没有匹配的书</div>
          <div className="muted small">换个标签或关键词试试。</div>
        </div>
      ) : (
        <>
          <div className="bk-grid">
            {shown.map((b) => (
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
                  className={`bk-star${favSet.has(`cn:${b.id}`) ? ' on' : ''}`}
                  title={favSet.has(`cn:${b.id}`) ? '取消收藏' : '收藏'}
                  onClick={(e) => {
                    e.stopPropagation();
                    void onToggleFav(
                      { id: b.id, title: b.title, author: b.author, cover: covers[b.id] || b.cover, cat: b.category },
                      'wodushu',
                    );
                  }}
                >
                  <Star size={14} fill={favSet.has(`cn:${b.id}`) ? 'currentColor' : 'none'} />
                </button>
                <div className="bk-cover">
                  <div className="cn-ph" style={{ background: `linear-gradient(155deg, hsl(${hue(b.id)} 34% 24%), hsl(${hue(b.id)} 40% 12%))` }}>
                    <span className="cn-ph-cat">{b.category || '小说'}</span>
                    <span className="cn-ph-title">{b.title}</span>
                    <span className="cn-ph-author">{b.author || ''}</span>
                  </div>
                  {(covers[b.id] || b.cover) && (
                    <img
                      className="cn-cover-img"
                      src={covers[b.id] || b.cover}
                      alt={b.title}
                      loading="lazy"
                      onError={() => {
                        attempted.current.add(b.id);
                        setCovers((prev) => ({ ...prev, [b.id]: '' }));
                      }}
                    />
                  )}
                </div>
                <div className="bk-card-title" title={b.title}>
                  {b.title}
                </div>
                <div className="bk-card-sub">{b.author || '佚名'}</div>
                <div className="bk-card-tags">
                  {b.tags.slice(0, 2).map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {visible < list.length && (
            <div className="bk-more">
              <button className="btn" onClick={() => setVisible((v) => v + PAGE)}>
                再加载 {Math.min(PAGE, list.length - visible)} 本（还有 {list.length - visible}）
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
