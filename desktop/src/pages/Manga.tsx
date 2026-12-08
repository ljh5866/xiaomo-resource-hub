import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronRight, Images, Loader2, RefreshCw, Search, X } from 'lucide-react';
import PillManga from './PillManga';
import type { MangaChapter, MangaDetail, MangaItem } from '../types';

const PAGE = 40;
const SITE = 'https://mangadex.org';
/** MangaDex 图床对浏览器 UA 会 302，封面统一走主进程代理（非浏览器 UA） */
const img = (url: string) => (url ? `bimg://img/?u=${encodeURIComponent(url)}` : '');

type Order = 'updated' | 'popular';

export default function MangaPage({ toast }: { toast: (text: string, kind?: 'ok' | 'bad') => void }) {
  const [pillOpen, setPillOpen] = useState<string | null>(null);
  const [uni, setUni] = useState<{ source: 'mdx' | 'pill' | 'c4'; id: string; title: string; cover: string; item?: MangaItem }[]>([]);
  const [uniBusy, setUniBusy] = useState(false);
  const [favs, setFavs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    window.beatrice.mangaFav
      .list()
      .then((list) => {
        const m: Record<string, boolean> = {};
        for (const f of list) m[f.key] = true;
        setFavs(m);
      })
      .catch(() => {});
  }, []);

  const toggleFav = async (source: 'mdx' | 'pill', id: string, title: string, cover: string) => {
    const key = `${source}:${id}`;
    try {
      const r = await window.beatrice.mangaFav.toggle(key, { source, id, title, cover });
      setFavs((p) => ({ ...p, [key]: r.fav }));
      toast(r.fav ? '已加入漫画收藏' : '已取消漫画收藏');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  };
  const [items, setItems] = useState<MangaItem[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [order, setOrder] = useState<Order>('updated');
  const [q, setQ] = useState('');
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState('');
  const [page, setPage] = useState(0);

  const [detail, setDetail] = useState<MangaDetail | null>(null);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [chLang, setChLang] = useState('');
  const [chBusy, setChBusy] = useState(false);

  const [reader, setReader] = useState<{ idx: number; pages: string[] } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showCh, setShowCh] = useState(false);
  const [readerBusy, setReaderBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (opts: { reset?: boolean; page?: number } = {}) => {
      const p = opts.reset ? 0 : opts.page ?? 0;
      setLoading(true);
      setErr('');
      try {
        const r = keyword
          ? await window.beatrice.manga.search(keyword, p)
          : await window.beatrice.manga.list({ page: p, order });
        setTotal(r.total);
        setNext(r.next);
        setPage(p);
        setItems((prev) => (opts.reset || p === 0 ? r.items : [...prev, ...r.items]));
      } catch (e) {
        const msg = String((e as Error).message || e);
        setErr(msg);
        if (opts.reset) setItems([]);
      } finally {
        setLoading(false);
      }
    },
    [keyword, order],
  );

  // 统一搜索：一次搜全部源，结果合并
  const uniSearch = useCallback(async (raw: string) => {
    const k = raw.trim();
    if (!k) {
      setUni([]);
      setKeyword('');
      return;
    }
    setUniBusy(true);
    setUni([]);
    const cjk = /[\u4e00-\u9fff]/.test(k);
    const [mdxR, pillR, c4R] = await Promise.allSettled([
      window.beatrice.manga.search(k, 0),
      (async () => {
        let kwUse = k;
        if (cjk) {
          const rv = await window.beatrice.manga.resolve(k).catch(() => null);
          kwUse = (rv && (rv.ro || rv.en)) || k;
        }
        return window.beatrice.pill.search(kwUse);
      })(),
      window.beatrice.c4.search(k, 0),
    ]);
    const out: { source: 'mdx' | 'pill' | 'c4'; id: string; title: string; cover: string; item?: MangaItem }[] = [];
    if (mdxR.status === 'fulfilled') {
      for (const it of mdxR.value.items.slice(0, 24)) out.push({ source: 'mdx', id: it.id, title: it.title, cover: it.cover, item: it });
    }
    if (pillR.status === 'fulfilled') {
      for (const it of pillR.value.items.slice(0, 24)) {
        out.push({
          source: 'pill',
          id: it.id,
          title: it.title,
          cover: it.cover ? `bimg://img/?u=${encodeURIComponent(it.cover)}&r=${encodeURIComponent('https://mangapill.com/')}` : '',
        });
      }
    }
    if (c4R.status === 'fulfilled') {
      for (const it of c4R.value.items.slice(0, 12)) out.push({ source: 'c4', id: it.id, title: it.title, cover: it.cover });
    }
    setUni(out);
    setUniBusy(false);
  }, []);

  useEffect(() => {
    void load({ reset: true });
  }, [load]);

  const openDetail = async (it: MangaItem) => {
    setDetail({ ...it, desc: '', chapterCount: 0, chapters: [] } as MangaDetail);
    setChapters([]);
    setChBusy(true);
    try {
      const d = await window.beatrice.manga.detail(it.id);
      setDetail(d);
      const c = await window.beatrice.manga.chapters(it.id);
      setChapters(c.chapters);
      setChLang((c as any).lang || '');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setChBusy(false);
    }
  };

  const openChapter = async (idx: number) => {
    if (!chapters[idx]) return;
    // 阅读在独立窗口里进行
    await window.beatrice.win.openReader('mdx', detail?.id || '', idx);
    return;
    setReaderBusy(true);
    try {
      const r = await window.beatrice.manga.pages(chapters[idx].id);
      if (!r.pages.length) {
        toast('这一章没有可用图片', 'bad');
        return;
      }
      setReader({ idx, pages: r.pages });
      try {
        localStorage.setItem(`mg:${chapters[idx].id}`, '1');
      } catch {
        /* ignore */
      }
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }));
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setReaderBusy(false);
    }
  };

  useEffect(() => {
    if (!reader) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReader(null);
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)));
      if (e.key === '-') setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)));
      if (e.key.toLowerCase() === 'f') setZoom(1);
      if (e.key === 'ArrowRight' && reader.idx < chapters.length - 1) void openChapter(reader.idx + 1);
      if (e.key === 'ArrowLeft' && reader.idx > 0) void openChapter(reader.idx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, chapters]);

  // ── MangaPill 详情（统一搜索点进来时）──
  if (pillOpen) {
    return <PillManga toast={toast} openId={pillOpen} onExit={() => setPillOpen(null)} />;
  }

  // ── 阅读器 ──
  if (reader) {
    const ch = chapters[reader.idx];
    const zoomPct = Math.round(zoom * 100);
    return (
      <div className="mg-reader2">
        <div className="mg-r2-top">
          <button className="mg-r2-btn" onClick={() => setReader(null)} title="退出">
            <ArrowLeft size={15} />
          </button>
          <div className="mg-r2-title">
            <b>{detail?.title}</b>
            <span className="muted small">
              第 {ch?.chapter || reader.idx + 1} 話 {ch?.title ? `· ${ch.title}` : ''} · {reader.pages.length} 页
            </span>
          </div>
          <div className="grow" />
          <button className="mg-r2-btn" disabled={reader.idx === 0 || readerBusy} onClick={() => void openChapter(reader.idx - 1)}>
            上一話
          </button>
          <button
            className="mg-r2-btn"
            disabled={reader.idx >= chapters.length - 1 || readerBusy}
            onClick={() => void openChapter(reader.idx + 1)}
          >
            下一話
          </button>
          <button className="mg-r2-btn" onClick={() => setShowCh((v) => !v)} title="章节列表">
            <BookOpen size={14} /> 章节
          </button>
        </div>

        <div
          className="mg-r2-scroll"
          ref={scrollRef}
          onWheel={(e) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            setZoom((z) => Math.min(3, Math.max(0.4, +(z + (e.deltaY > 0 ? -0.1 : 0.1)).toFixed(2))));
          }}
        >
          {reader.pages.map((u, i) => (
            <img
              key={`${u}-${i}`}
              className="mg-r2-page"
              style={{ width: `${zoomPct}%` }}
              src={u}
              alt={`第 ${i + 1} 页`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => {
                const el = e.currentTarget;
                if (el.dataset.retry !== '1') {
                  el.dataset.retry = '1';
                  el.src = `bimg://img/?u=${encodeURIComponent(u)}`;
                  return;
                }
                el.alt = `第 ${i + 1} 页加载失败`;
              }}
            />
          ))}
          <div className="mg-r2-end">{reader.idx >= chapters.length - 1 ? '全部读完' : '↓ 下一話在右上角'}</div>
        </div>

        <div className="mg-r2-bottom">
          <button className="mg-r2-btn" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}>
            −
          </button>
          <span className="mg-r2-zoom">{zoomPct}%</span>
          <button className="mg-r2-btn" onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))}>
            ＋
          </button>
          <button className="mg-r2-btn" onClick={() => setZoom(1)} title="适合宽度">
            适合宽度
          </button>
          <div className="grow" />
          <span className="muted small">Ctrl+滚轮缩放 · ← → 翻章 · Esc 退出</span>
        </div>

        {showCh && (
          <div className="mg-r2-drawer">
            <div className="mg-r2-drawer-head">
              <b>章节</b>
              <span className="muted small">{chapters.length} 章</span>
              <div className="grow" />
              <button className="mg-r2-btn" onClick={() => setShowCh(false)}>
                <X size={13} />
              </button>
            </div>
            <div className="mg-r2-drawer-list">
              {chapters.map((c, i) => (
                <button
                  key={c.id}
                  className={`mg-r2-ch${i === reader.idx ? ' on' : ''}`}
                  onClick={() => {
                    void openChapter(i);
                    setShowCh(false);
                  }}
                >
                  <span>{c.chapter || i + 1}</span>
                  <span className="mg-r2-ch-t">{c.title || ''}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── 详情 ──
  if (detail) {
    return (
      <div className="mg-detail">
        <div className="mg-bar">
          <button className="btn ghost" onClick={() => setDetail(null)}>
            <ArrowLeft size={14} /> 返回
          </button>
          <div className="grow" />
        </div>

        <div className="mg-detail-main">
          <div className="mg-cover">
            {detail.cover ? (
              <img src={img(detail.cover)} alt={detail.title} onError={(e) => { const el = e.currentTarget; if (el.dataset.retry !== '1') { el.dataset.retry = '1'; el.src = detail.cover; } }} />
            ) : (
              <div className="bk-cover-fallback">
                <span>{detail.title.slice(0, 1)}</span>
              </div>
            )}
          </div>
          <div className="mg-info">
            <h2>{detail.title}</h2>
            <button
              className="btn sm"
              style={{ marginBottom: 8 }}
              onClick={() => void toggleFav('mdx', detail.id, detail.title, detail.cover)}
            >
              {favs[`mdx:${detail.id}`] ? '★ 已收藏' : '☆ 收藏这部'}
            </button>
            <div className="muted small">
              {detail.author || '佚名'} {detail.year ? `· ${detail.year}` : ''} {detail.status ? `· ${detail.status}` : ''}
            </div>
            <div className="mg-meta">
              <span>
                {chapters.length || detail.chapterCount || 0} 章
                {chLang ? `（${{ zh: '中文', 'zh-hk': '繁中', en: '英文', ja: '日文', ko: '韩文', tr: '土耳其文', vi: '越南文', id: '印尼文', 'pt-br': '葡萄牙文', es: '西班牙文', 'es-la': '西班牙文', ru: '俄文', fr: '法文', ar: '阿拉伯文', it: '意大利文' }[chLang] || chLang}）` : ''}
              </span>
              {detail.alt && <span>{detail.alt}</span>}
            </div>
            <p className="mg-desc">{detail.desc || '没有简介。'}</p>
            {detail.tags.length > 0 && (
              <div className="bk-card-tags" style={{ marginTop: 8 }}>
                {detail.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mg-chapters">
          <div className="mg-chapters-head">
            <span>章节</span>
            <span className="muted small">{chBusy ? '读取中…' : chapters.length ? `${chapters.length} 章` : '没有中文章节'}</span>
          </div>
          {chBusy && chapters.length === 0 ? (
            <div className="pad small muted">正在读取章节…</div>
          ) : chapters.length === 0 ? (
            <div className="pad small muted">MangaDex 上没有这部作品的可读章节（中文/英文都没有）。可以回「搜索目录」换一本。</div>
          ) : (
            <div className="mg-chapter-list">
              {chapters.map((c, i) => (
                <button key={c.id} className="mg-chapter" onClick={() => void openChapter(i)} disabled={readerBusy}>
                  <span className="mg-ch-index">{i + 1}</span>
                  <span className="mg-ch-title">
                    第 {c.chapter || i + 1} 话 {c.title || ''}
                  </span>
                  <span className="small muted">{c.pages} 页</span>
                  <ChevronRight size={13} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── 列表 ──
  return (
    <>
      <div className="mg-toolbar" style={{ marginBottom: 8 }}>
        <span className="muted small">
          一个搜索框搜全部源 · MangaDex（中文优先）+ MangaPill（章节最全）+ 拷贝目录（中文名）
        </span>
      </div>
      <div className="mg-toolbar">
        <label className="bk-search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (!e.target.value.trim()) {
                setUni([]);
                setKeyword('');
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void uniSearch(q);
            }}
            placeholder="搜漫画（MangaDex 全球库，按标题）"
            spellCheck={false}
          />
          {q && (
            <button
              className="bk-search-clear"
              onClick={() => {
                setQ('');
                setKeyword('');
              }}
              title="清空"
            >
              <X size={13} />
            </button>
          )}
        </label>
        <button className="btn sm" onClick={() => void uniSearch(q)}>
          搜索
        </button>
        <div className="bk-sorts">
          <button className={`bk-sort${order === 'updated' ? ' on' : ''}`} onClick={() => setOrder('updated')}>
            最近更新
          </button>
          <button className={`bk-sort${order === 'popular' ? ' on' : ''}`} onClick={() => setOrder('popular')}>
            最多关注
          </button>
        </div>
        <div className="grow" />
        <span className="muted small">
          {loading ? '加载中…' : keyword ? `「${keyword}」${total} 部` : `中文可读 ${total} 部`}
        </span>
        <button className="btn ghost small" onClick={() => void load({ reset: true })} title="重新拉取">
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> 刷新
        </button>
      </div>

      {err && <div className="mg-error">取列表失败：{err}</div>}

      {(uni.length > 0 || uniBusy) && (
        <div className="bk-grid">
          {uniBusy && uni.length === 0 && <div className="pad small muted">正在搜全部源…</div>}
          {uni.map((r) => (
            <div
              key={r.source + r.id}
              className="bk-card"
              role="button"
              tabIndex={0}
              onClick={() => {
                if (r.source === 'mdx' && r.item) void openDetail(r.item);
                else if (r.source === 'pill') setPillOpen(r.id);
                else {
                  setQ(r.title);
                  void uniSearch(r.title);
                }
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                if (r.source === 'mdx' && r.item) void openDetail(r.item);
                else if (r.source === 'pill') setPillOpen(r.id);
              }}
            >
              <div className="bk-cover">
                {r.cover ? (
                  <img src={r.source === 'pill' ? r.cover : img(r.cover)} alt={r.title} loading="lazy" />
                ) : (
                  <div className="bk-cover-fallback">
                    <span>{r.title.slice(0, 1)}</span>
                  </div>
                )}
              </div>
              <div className="bk-card-title" title={r.title}>
                {r.title}
              </div>
              <div className="bk-card-sub">
                {r.source === 'mdx' ? 'MangaDex' : r.source === 'pill' ? 'MangaPill' : '目录（换名再搜）'}
              </div>
              <button
                className="btn sm ghost"
                style={{ marginTop: 4 }}
                title={favs[`${r.source === 'pill' ? 'pill' : 'mdx'}:${r.id}`] ? '取消收藏' : '加入漫画收藏'}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFav(r.source === 'pill' ? 'pill' : 'mdx', r.id, r.title, r.cover);
                }}
              >
                {favs[`${r.source === 'pill' ? 'pill' : 'mdx'}:${r.id}`] ? '★ 已收藏' : '☆ 收藏'}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="bk-grid" hidden={uni.length > 0 || uniBusy}>
        {items.map((b) => (
          <div
            key={b.id}
            className="bk-card"
            role="button"
            tabIndex={0}
            onClick={() => void openDetail(b)}
            onKeyDown={(e) => e.key === 'Enter' && void openDetail(b)}
          >
            <div className="bk-cover">
              {b.cover ? (
                <img src={img(b.cover)} alt={b.title} loading="lazy" onError={(e) => { const el = e.currentTarget; if (el.dataset.retry !== '1') { el.dataset.retry = '1'; el.src = b.cover; } }} />
              ) : (
                <div className="bk-cover-fallback">
                  <span>{b.title.slice(0, 1)}</span>
                </div>
              )}
            </div>
            <div className="bk-card-title" title={b.title}>
              {b.title}
            </div>
            <button
              className="btn sm ghost"
              style={{ marginTop: 4 }}
              title={favs[`mdx:${b.id}`] ? '取消收藏' : '加入漫画收藏'}
              onClick={(e) => {
                e.stopPropagation();
                void toggleFav('mdx', b.id, b.title, b.cover);
              }}
            >
              {favs[`mdx:${b.id}`] ? '★ 已收藏' : '☆ 收藏'}
            </button>
            <div className="bk-card-sub">{b.author || '佚名'}</div>
            <div className="bk-card-tags">
              {b.status && <span>{b.status}</span>}
              {b.updated && <span>{b.updated}</span>}
            </div>
          </div>
        ))}
      </div>

      {loading && items.length === 0 && (
        <div className="bk-grid">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="bk-card">
              <div className="bk-cover bk-skel" />
              <div className="bk-card-title bk-skel-line" />
            </div>
          ))}
        </div>
      )}

      {next !== null && items.length > 0 && (
        <div className="bk-more">
          <button className="btn" onClick={() => void load({ page: next })} disabled={loading}>
            {loading ? <Loader2 size={14} className="spin" /> : <Images size={14} />} 再加载 {PAGE} 部
          </button>
        </div>
      )}
    </>
  );
}
