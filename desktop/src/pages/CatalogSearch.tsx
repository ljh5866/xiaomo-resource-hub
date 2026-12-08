import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Images, Loader2, Search, X } from 'lucide-react';
import type { C4Item } from '../types';

const PAGE = 24;

/**
 * 拷贝漫画目录搜索（只保留搜索能力）：
 * 它的库最全（56802 部），用来「找书名」，找到后在 MangaDex 里读。
 */
export default function CatalogSearch({
  onPick,
  toast,
}: {
  onPick: (title: string) => void;
  toast: (t: string, k?: 'ok' | 'bad') => void;
}) {
  const [q, setQ] = useState('');
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<C4Item[]>([]);
  const [total, setTotal] = useState(0);
  const [next, setNext] = useState<number | null>(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(
    async (page = 0, kw = keyword) => {
      if (!kw.trim()) return;
      setLoading(true);
      setErr('');
      try {
        const r = await window.beatrice.c4.search(kw.trim(), page);
        setTotal(r.total);
        setNext(r.next);
        setItems((prev) => (page === 0 ? r.items : [...prev, ...r.items]));
      } catch (e) {
        const m = String((e as Error).message || e);
        setErr(m);
        if (page === 0) setItems([]);
      } finally {
        setLoading(false);
      }
    },
    [keyword],
  );

  useEffect(() => {
    if (keyword) void load(0, keyword);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword]);

  return (
    <>
      <div className="mg-toolbar">
        <label className="bk-search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setKeyword(q.trim())}
            placeholder="搜书名 / 作者（拷贝漫画全库 5.6 万部，用来找书）"
            spellCheck={false}
          />
          {q && (
            <button
              className="bk-search-clear"
              onClick={() => {
                setQ('');
                setKeyword('');
                setItems([]);
              }}
              title="清空"
            >
              <X size={13} />
            </button>
          )}
        </label>
        <button className="btn sm" onClick={() => setKeyword(q.trim())}>
          搜索
        </button>
        <div className="grow" />
        <span className="muted small">{loading ? '搜索中…' : keyword ? `「${keyword}」${total} 部` : '输入书名开始'}</span>
      </div>

      {err && <div className="mg-error">搜索失败：{err}</div>}

      {!keyword && items.length === 0 && (
        <div className="bk-empty">
          <div className="bk-empty-title">先搜一本书</div>
          <div className="muted small">这里只做「找书」；找到后点「去 MangaDex 读」，阅读在 MangaDex 标签里完成。</div>
        </div>
      )}

      <div className="bk-grid">
        {items.map((b) => (
          <div key={b.id} className="bk-card" role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onPick(b.title)}>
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
              {b.popular > 0 && <span>{b.popular > 10000 ? `${(b.popular / 10000).toFixed(1)} 万` : b.popular} 人气</span>}
            </div>
            <button
              className="btn sm"
              style={{ marginTop: 6 }}
              onClick={(e) => {
                e.stopPropagation();
                onPick(b.title);
                toast(`去 MangaDex 搜「${b.title}」`);
              }}
            >
              <BookOpen size={13} /> 去 MangaDex 读
            </button>
          </div>
        ))}
      </div>

      {next !== null && items.length > 0 && (
        <div className="bk-more">
          <button className="btn" onClick={() => void load(next)} disabled={loading}>
            {loading ? <Loader2 size={14} className="spin" /> : <Images size={14} />} 再加载 {PAGE} 部
          </button>
        </div>
      )}
    </>
  );
}
