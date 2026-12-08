import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2, RefreshCw, Search, X } from 'lucide-react';

const CS = 'https://mangapill.com';
const img = (u: string) => (u ? `bimg://img/?u=${encodeURIComponent(u)}&r=${encodeURIComponent(CS + '/')}` : '');

type Item = { id: string; title: string; cover: string };
type Chapter = { id: string; title: string };
type Detail = Item & { desc: string; chapters: Chapter[] };

export default function PillManga({
  toast,
  openId,
  onExit,
}: {
  toast: (t: string, k?: 'ok' | 'bad') => void;
  openId?: string;
  onExit?: () => void;
}) {
  const [q, setQ] = useState('');
  const [kw, setKw] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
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

  const toggleFav = async (it: { id: string; title: string; cover: string }) => {
    const key = `pill:${it.id}`;
    try {
      const r = await window.beatrice.mangaFav.toggle(key, { source: 'pill', id: it.id, title: it.title, cover: it.cover });
      setFavs((p) => ({ ...p, [key]: r.fav }));
      toast(r.fav ? '已加入漫画收藏' : '已取消漫画收藏');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  };
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [reader, setReader] = useState<{ idx: number; pages: string[] } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const search = async (keyword: string) => {
    if (!keyword.trim()) return;
    setLoading(true);
    setErr('');
    setNote('');
    try {
      let kwUse = keyword.trim();
      let author = '';
      if (/[\u4e00-\u9fff]/.test(kwUse)) {
        let map: Record<string, { ro?: string; en?: string; author?: string }> = {};
        try {
          map = JSON.parse(localStorage.getItem('pill:map') || '{}');
        } catch {
          map = {};
        }
        const hit = map[kwUse];
        if (hit && (hit.ro || hit.en)) {
          kwUse = hit.ro || hit.en || kwUse;
          author = hit.author || '';
          setNote(`已用记住的英文名「${kwUse}」搜索`);
        } else {
          const rv = await window.beatrice.manga.resolve(kwUse).catch(() => null);
          const cand = [rv && rv.ro, rv && rv.en].filter(Boolean) as string[];
          const sug = (rv && (rv as { suggest?: string[] }).suggest) || [];
          if (!cand.length && sug.length) {
            setNote(`目录里最接近的是：${sug.join(' / ')}（换其中一个再搜）`);
          }
          if (cand.length) {
            kwUse = cand[0];
            author = (rv && (rv as { author?: string }).author) || '';
            setNote(`中文名已转成「${kwUse}」再搜（MangaPill 只有英/罗马字）`);
            map[keyword.trim()] = { ro: (rv && rv.ro) || '', en: (rv && rv.en) || '', author };
            try {
              localStorage.setItem('pill:map', JSON.stringify(map));
            } catch {
              /* ignore */
            }
          }
        }
      }
      let r = await window.beatrice.pill.search(kwUse);
      if (!r.items.length && author) {
        const r2 = await window.beatrice.pill.search(author);
        if (r2.items.length) {
          r = r2;
          setNote(`书名没搜到，改用作者「${author}」搜到 ${r2.items.length} 条`);
        }
      }
      setItems(r.items);
    } catch (e) {
      setErr(String((e as Error).message || e));
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (kw) void search(kw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kw]);

  // 由外部（统一搜索）直接打开某本
  useEffect(() => {
    if (!openId) return;
    setDetail({ id: openId, title: '读取中…', cover: '', desc: '', chapters: [] });
    setBusy(true);
    window.beatrice.pill
      .detail(openId)
      .then((d) => setDetail(d as Detail))
      .catch((e) => {
        toast(String((e as Error).message || e), 'bad');
        onExit?.();
      })
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const open = async (it: Item) => {
    setDetail({ ...it, desc: '', chapters: [] });
    setBusy(true);
    try {
      const d = await window.beatrice.pill.detail(it.id);
      setDetail(d as Detail);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
      setDetail(null);
    } finally {
      setBusy(false);
    }
  };

  const openChapter = async (idx: number) => {
    if (!detail) return;
    await window.beatrice.win.openReader('pill', detail.id, idx);
  };

  if (reader && detail) {
    const ch = detail.chapters[reader.idx];
    return (
      <div className="mg-reader">
        <div className="mg-reader-bar">
          <button className="btn ghost small" onClick={() => setReader(null)}>
            <ArrowLeft size={14} /> 退出
          </button>
          <div className="grow">
            <div className="mg-reader-title">{detail.title}</div>
            <div className="small muted">
              {ch?.title} · {reader.pages.length} 页
            </div>
          </div>
          <button className="btn ghost small" disabled={reader.idx === 0} onClick={() => void openChapter(reader.idx - 1)}>
            上一章
          </button>
          <button
            className="btn ghost small"
            disabled={reader.idx >= detail.chapters.length - 1}
            onClick={() => void openChapter(reader.idx + 1)}
          >
            下一章
          </button>
        </div>
        <div className="mg-reader-scroll" ref={scrollRef}>
          {reader.pages.map((u, i) => (
            <img
              key={`${u}-${i}`}
              className="mg-page"
              src={img(u)}
              alt={`第 ${i + 1} 页`}
              loading="lazy"
              onError={(e) => {
                const el = e.currentTarget;
                if (el.dataset.retry !== '1') {
                  el.dataset.retry = '1';
                  el.src = u;
                } else {
                  el.alt = `第 ${i + 1} 页加载失败`;
                }
              }}
            />
          ))}
          <div className="mg-reader-end">用「上一章 / 下一章」翻</div>
        </div>
      </div>
    );
  }

  if (detail) {
    return (
      <div className="mg-detail">
        <div className="mg-bar">
          <button className="btn ghost" onClick={() => (onExit ? onExit() : setDetail(null))}>
            <ArrowLeft size={14} /> 返回
          </button>
          <div className="grow" />
        </div>
        <div className="mg-detail-main">
          <div className="mg-cover">
            {detail.cover ? <img src={img(detail.cover)} alt={detail.title} /> : <div className="bk-cover-fallback"><span>{detail.title.slice(0, 1)}</span></div>}
          </div>
          <div className="mg-info">
            <h2>{detail.title}</h2>
            <button className="btn sm" style={{ marginBottom: 8 }} onClick={() => void toggleFav(detail)}>
              {favs[`pill:${detail.id}`] ? '★ 已收藏' : '☆ 收藏这部'}
            </button>
            <div className="mg-meta">
              <span>{detail.chapters.length} 章</span>
              <span>MangaPill</span>
            </div>
            <p className="mg-desc">{detail.desc || 'MangaPill 没有简介。'}</p>
          </div>
        </div>
        <div className="mg-chapters">
          <div className="mg-chapters-head">
            <span>章节</span>
            <span className="muted small">{busy ? '读取中…' : `${detail.chapters.length} 章`}</span>
          </div>
          {busy && detail.chapters.length === 0 ? (
            <div className="pad small muted">正在读取章节…</div>
          ) : (
            <div className="mg-chapter-list">
              {detail.chapters.map((c, i) => (
                <button key={c.id} className="mg-chapter" onClick={() => void openChapter(i)}>
                  <span className="mg-ch-index">{i + 1}</span>
                  <span className="mg-ch-title">{c.title}</span>
                  <ChevronRight size={13} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="mg-toolbar">
        <label className="bk-search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setKw(q.trim())}
            placeholder="搜 MangaPill（英文书名/罗马字，章节最全）"
            spellCheck={false}
          />
          {q && (
            <button className="bk-search-clear" onClick={() => { setQ(''); setKw(''); setItems([]); }} title="清空">
              <X size={13} />
            </button>
          )}
        </label>
        <button className="btn sm" onClick={() => setKw(q.trim())}>
          搜索
        </button>
        <div className="grow" />
        <span className="muted small">{loading ? '搜索中…' : kw ? `${items.length} 个结果` : '输入书名开始'}</span>
        <button className="btn ghost small" onClick={() => void search(kw)}>
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> 刷新
        </button>
      </div>

      {err && <div className="mg-error">搜索失败：{err}</div>}
      {note && <div className="pad small muted">{note}</div>}

      <div className="bk-grid">
        {items.map((b) => (
          <div key={b.id} className="bk-card" role="button" tabIndex={0} onClick={() => void open(b)} onKeyDown={(e) => e.key === 'Enter' && void open(b)}>
            <div className="bk-cover">
              {b.cover ? <img src={img(b.cover)} alt={b.title} loading="lazy" /> : <div className="bk-cover-fallback"><span>{b.title.slice(0, 1)}</span></div>}
            </div>
            <div className="bk-card-title" title={b.title}>{b.title}</div>
            <div className="bk-card-sub">MangaPill</div>
            <button
              className="btn sm ghost"
              style={{ marginTop: 4 }}
              onClick={(e) => {
                e.stopPropagation();
                void toggleFav(b);
              }}
            >
              {favs[`pill:${b.id}`] ? '★ 已收藏' : '☆ 收藏'}
            </button>
          </div>
        ))}
      </div>

      {loading && items.length === 0 && (
        <div className="bk-grid">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="bk-card"><div className="bk-cover bk-skel" /><div className="bk-card-title bk-skel-line" /></div>
          ))}
        </div>
      )}
      {busy && !detail && <div className="pad small muted"><Loader2 size={14} className="spin" /> 打开中…</div>}
    </>
  );
}
