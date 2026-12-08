import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, X } from 'lucide-react';

const imgFor = (src: string, u: string) =>
  src === 'pill'
    ? `bimg://img/?u=${encodeURIComponent(u)}&r=${encodeURIComponent('https://mangapill.com/')}`
    : u;

type Chapter = { id: string; title: string; chapter?: string };

/**
 * 独立阅读窗口：只做「看图」这件事。
 * 参数来自 location.hash：#reader?src=mdx|pill&mid=<id>&ci=<index>
 */
export default function ReaderWin({
  src,
  mid,
  ci,
  onTitle,
}: {
  src: 'mdx' | 'pill';
  mid: string;
  ci: number;
  onTitle?: (t: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [idx, setIdx] = useState(ci);
  const [pages, setPages] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');
  const [zoom, setZoom] = useState(1);
  const [showCh, setShowCh] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (i: number) => {
      setBusy(true);
      setErr('');
      try {
        const chs =
          src === 'pill'
            ? (await window.beatrice.pill.detail(mid)).chapters
            : (await window.beatrice.manga.chapters(mid)).chapters;
        setChapters(chs as Chapter[]);
        const ch = (chs as Chapter[])[i];
        if (!ch) throw new Error('没有这一章');
        const r = src === 'pill' ? await window.beatrice.pill.pages(ch.id) : await window.beatrice.manga.pages(ch.id);
        if (!r.pages.length) throw new Error('这一章没有图片');
        setPages(r.pages);
        setIdx(i);
        requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }));
      } catch (e) {
        setErr(String((e as Error).message || e));
        setPages([]);
      } finally {
        setBusy(false);
      }
    },
    [src, mid],
  );

  useEffect(() => {
    if (src === 'pill') {
      window.beatrice.pill
        .detail(mid)
        .then((d) => setTitle(d.title))
        .catch(() => {});
    } else {
      window.beatrice.manga
        .detail(mid)
        .then((d) => {
          setTitle(d.title);
          onTitle?.(d.title);
        })
        .catch(() => {});
    }
    void load(ci);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, mid, ci]);

  useEffect(() => {
    if (title) document.title = `${title} · 碧翠丝漫画`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') window.close();
      if (e.key === 'ArrowRight' && idx < chapters.length - 1) void load(idx + 1);
      if (e.key === 'ArrowLeft' && idx > 0) void load(idx - 1);
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)));
      if (e.key === '-') setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)));
      if (e.key.toLowerCase() === 'f') setZoom(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idx, chapters.length, load]);

  const ch = chapters[idx];
  const zoomPct = Math.round(zoom * 100);

  return (
    <div className="mg-reader2">
      <div className="mg-r2-top">
        <button className="mg-r2-btn" onClick={() => window.close()} title="关闭">
          <ArrowLeft size={15} />
        </button>
        <div className="mg-r2-title">
          <b>{title || '加载中…'}</b>
          <span className="muted small">
            {ch ? `第 ${ch.chapter || idx + 1} 話 ${ch.title || ''}` : ''} {pages.length ? `· ${pages.length} 页` : ''}
          </span>
        </div>
        <div className="grow" />
        <button className="mg-r2-btn" disabled={idx === 0 || busy} onClick={() => void load(idx - 1)}>
          上一話
        </button>
        <button className="mg-r2-btn" disabled={idx >= chapters.length - 1 || busy} onClick={() => void load(idx + 1)}>
          下一話
        </button>
        <button className="mg-r2-btn" onClick={() => setShowCh((v) => !v)}>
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
        {busy && pages.length === 0 && <div className="mg-r2-end">读取中…</div>}
        {err && <div className="mg-r2-end">加载失败：{err}</div>}
        {pages.map((u, i) => (
          <img
            key={`${u}-${i}`}
            className="mg-r2-page"
            style={{ width: `${zoomPct}%` }}
            src={imgFor(src, u)}
            alt={`第 ${i + 1} 页`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => {
              const el = e.currentTarget;
              if (el.dataset.retry !== '1') {
                el.dataset.retry = '1';
                el.src = `bimg://img/?u=${encodeURIComponent(u)}`;
              }
            }}
          />
        ))}
        {pages.length > 0 && <div className="mg-r2-end">{idx >= chapters.length - 1 ? '全部读完' : '按 → 下一話'}</div>}
      </div>

      <div className="mg-r2-bottom">
        <button className="mg-r2-btn" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}>
          −
        </button>
        <span className="mg-r2-zoom">{zoomPct}%</span>
        <button className="mg-r2-btn" onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))}>
          ＋
        </button>
        <button className="mg-r2-btn" onClick={() => setZoom(1)}>
          适合宽度
        </button>
        <div className="grow" />
        <span className="muted small">Ctrl+滚轮缩放 · ← → 翻章 · Esc 关闭</span>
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
                className={`mg-r2-ch${i === idx ? ' on' : ''}`}
                onClick={() => {
                  void load(i);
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
