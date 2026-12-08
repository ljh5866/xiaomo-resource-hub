import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  List,
  Maximize2,
  Minus,
  Plus,
  Square,
  Sun,
  Type,
  X,
} from 'lucide-react';
import type { BookChapter, ReaderPayload } from '../types';

type Theme = 'dark' | 'sepia' | 'paper' | 'clear';
const THEMES: { key: Theme; label: string }[] = [
  { key: 'dark', label: '夜间' },
  { key: 'sepia', label: '护眼' },
  { key: 'paper', label: '纸白' },
  { key: 'clear', label: '透明' },
];

const LS = 'beatrice.reader.v1';

type Look = { theme: Theme; fs: number; lh: number; color: 'auto' | 'black' | 'warm' };
type TocItem = { index: number; title: string; cid?: string };

function loadLook(): Look {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || '{}');
    return {
      theme: THEMES.some((t) => t.key === raw.theme) ? raw.theme : 'dark',
      fs: Math.min(26, Math.max(14, Number(raw.fs) || 17)),
      lh: Math.min(2.4, Math.max(1.5, Number(raw.lh) || 1.9)),
      color: ['auto', 'black', 'warm'].includes(raw.color) ? raw.color : 'auto',
    };
  } catch {
    return { theme: 'dark', fs: 17, lh: 1.9, color: 'auto' };
  }
}

export default function ReaderApp() {
  const [payload, setPayload] = useState<ReaderPayload | null>(null);
  const [bookTitle, setBookTitle] = useState('');
  const [toc, setToc] = useState<TocItem[]>([]);
  const [chapter, setChapter] = useState<BookChapter | null>(null);
  const [idx, setIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [look, setLook] = useState<Look>(loadLook);
  const [immersive, setImmersive] = useState(false);
  const [err, setErr] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  const isCn = payload?.source === 'wodushu';
  const online = Boolean(payload?.source);
  const progressKey = payload ? `${isCn ? 'cn' : 'ln'}:${payload.id}` : '';
  const [tocPage, setTocPage] = useState(1);
  const [tocPages, setTocPages] = useState(1);
  const [tocBusy, setTocBusy] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.readerTheme = look.theme;
    root.dataset.readerColor = look.color;
    root.style.colorScheme = look.theme === 'paper' ? 'light' : 'dark';
    try {
      localStorage.setItem(LS, JSON.stringify(look));
    } catch {
      /* 忽略 */
    }
  }, [look]);

  const loadChapter = useCallback(
    async (p: ReaderPayload, list: TocItem[], next: number) => {
      if (!list.length) return;
      const i = Math.max(0, Math.min(list.length - 1, next));
      setBusy(true);
      setErr('');
      try {
        let text = '';
        let at = i;
        // 插图页只有图片、洗掉后是空的：自动往后跳，最多试 3 章
        for (let attempt = 0; attempt < 3; attempt += 1) {
          at = i + attempt;
          if (at >= list.length) break;
          const cid = list[at].cid || '';
          const r = p.source === 'wodushu'
            ? await window.beatrice.cn.chapter(p.id, cid)
            : await window.beatrice.bs.chapter(p.id, cid);
          text = r.text || '';
          const ahead = list.slice(at + 1, at + 3).map((c) => c.cid || '').filter(Boolean);
          if (ahead.length) {
            const fn = p.source === 'wodushu' ? window.beatrice.cn.prefetch : window.beatrice.bs.prefetch;
            fn(p.id, ahead).catch(() => {});
          }
          // 插图页/扫描页：要么洗出来是空的，要么只剩台版录入信息，都不适合当正文
          const isImagePage = /^插图/.test(list[at].title || '');
          if (!isImagePage && text.trim().length >= 30) break;
        }
        setChapter({ index: at, total: list.length, title: list[at]?.title || list[i].title, text, chars: text.length });
        setIdx(at);
        window.beatrice.books.setProgress(`${p.source === 'wodushu' ? 'cn' : 'ln'}:${p.id}`, at, 0).catch(() => {});
        requestAnimationFrame(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = 0;
        });
      } catch (e) {
        setErr(`这一章没取到：${(e as Error).message || e}`);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const boot = useCallback(async () => {
    try {
      const p = await window.beatrice.reader.get();
      if (!p) {
        setErr('没有拿到要打开的书');
        return;
      }
      setPayload(p);
      if (p.source === 'wodushu') {
        const m = await window.beatrice.cn.meta(p.id);
        setBookTitle(m.title);
        const list: TocItem[] = (m.chapters || []).map((c, i) => ({ index: i, title: c.title, cid: c.cid }));
        setToc(list);
        setTocPage(1);
        setTocPages(m.pageCount || 1);
        const prog = await window.beatrice.books.progress(`cn:${p.id}`).catch(() => null);
        const start = typeof p.chapter === 'number' ? p.chapter : prog ? prog.chapter : 0;
        await loadChapter(p, list, start);
        return;
      }
      const m = await window.beatrice.bs.meta(p.id);
      setBookTitle(m.title);
      const list: TocItem[] = m.chapters.map((c) => ({ index: c.index, title: c.title, cid: c.cid }));
      setToc(list);
      let start = typeof p.chapter === 'number' ? p.chapter : 0;
      if (typeof p.chapter !== 'number') {
        const prog = await window.beatrice.books.progress(`ln:${p.id}`).catch(() => null);
        if (prog) start = prog.chapter;
      }
      await loadChapter(p, list, start);
    } catch (e) {
      setErr(String((e as Error).message || e));
    }
  }, [loadChapter]);

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    const off = window.beatrice.reader.onReload(() => {
      setChapter(null);
      setToc([]);
      void boot();
    });
    return off;
  }, [boot]);

  // 国产网文目录分页：读完当前页的最后一章就自动续下一页
  // 拖动窗口：渲染层只发「开始/移动/结束」，主进程用系统光标位置算位移（透明窗口上最稳）
  const onTopMouseDown = (e: ReactMouseEvent<HTMLElement>) => {
    const t = e.target as HTMLElement;
    if (e.button !== 0 || t.closest('button, input, select, a, .rd-tools')) return;
    void (async () => {
      const canDrag = await window.beatrice.reader.dragStart();
      if (!canDrag) return; // 最大化时这一下只是「还原窗口」，不拖
      let raf = 0;
      const move = () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          void window.beatrice.reader.drag();
        });
      };
      const up = () => {
        if (raf) cancelAnimationFrame(raf);
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        void window.beatrice.reader.dragEnd();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    })();
  };

  const loadNextTocPage = useCallback(async (): Promise<TocItem[] | null> => {
    if (!payload || payload.source !== 'wodushu' || tocBusy || tocPage >= tocPages) return null;
    setTocBusy(true);
    try {
      const next = await window.beatrice.cn.toc(payload.id, tocPage + 1);
      const base = toc.length;
      const more: TocItem[] = next.chapters.map((c, i) => ({ index: base + i, title: c.title, cid: c.cid }));
      const merged = [...toc, ...more];
      setToc(merged);
      setTocPage(next.page);
      return merged;
    } catch {
      return null;
    } finally {
      setTocBusy(false);
    }
  }, [payload, toc, tocBusy, tocPage, tocPages]);

  const go = useCallback(
    async (delta: number) => {
      if (!payload) return;
      let list = toc;
      const next = idx + delta;
      if (delta > 0 && next >= list.length) {
        const merged = await loadNextTocPage();
        if (!merged) return;
        list = merged;
      }
      if (next < 0 || next >= list.length) return;
      void loadChapter(payload, list, next);
    },
    [idx, loadChapter, loadNextTocPage, payload, toc],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        void window.beatrice.reader.win('close');
        return;
      }
      if (e.key === 'Escape') {
        setDrawer(false);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        const el = scrollRef.current;
        if (el && el.scrollTop + el.clientHeight < el.scrollHeight - 4) {
          el.scrollBy({ top: el.clientHeight * 0.86, behavior: 'smooth' });
        } else {
          go(1);
        }
        e.preventDefault();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        const el = scrollRef.current;
        if (el && el.scrollTop > 4) el.scrollBy({ top: -el.clientHeight * 0.86, behavior: 'smooth' });
        else go(-1);
        e.preventDefault();
      } else if (e.key === ']') go(1);
      else if (e.key === '[') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || !payload || !progressKey) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const max = el.scrollHeight - el.clientHeight;
      const ratio = max > 0 ? Math.min(1, el.scrollTop / max) : 0;
      window.beatrice.books.setProgress(progressKey, idx, ratio).catch(() => {});
    }, 900);
  };

  const paragraphs = useMemo(() => {
    const text = chapter?.text || '';
    return text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  }, [chapter]);

  if (err) {
    return (
      <div className="rd">
        <div className="rd-win">
          <button className="close" onClick={() => void window.beatrice.reader.win('close')} title="关闭">
            <X size={14} />
          </button>
        </div>
        <div className="rd-empty" style={{ display: 'grid', gap: 14, placeItems: 'center' }}>
          <div>{err}</div>
          <button
            className="btn"
            onClick={() => {
              setErr('');
              if (payload && toc.length) void loadChapter(payload, toc, idx);
              else void boot();
            }}
          >
            重试这一章
          </button>
        </div>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="rd">
        <div className="rd-empty">正在打开…</div>
      </div>
    );
  }

  const total = toc.length;
  const pct = total ? Math.round(((idx + 1) / total) * 100) : 0;

  return (
    <div className={`rd${look.theme === 'clear' ? ' clear' : ''}${immersive ? ' immersive' : ''}`}>
      <div className="rd-win">
        <button onClick={() => void window.beatrice.reader.win('minimize')} title="最小化">
          <Minus size={14} />
        </button>
        <button onClick={() => void window.beatrice.reader.win('maximize')} title="最大化">
          <Square size={12} />
        </button>
        <button className="close" onClick={() => void window.beatrice.reader.win('close')} title="关闭">
          <X size={14} />
        </button>
      </div>

      <header
        className="rd-top"
        onMouseDown={onTopMouseDown}
        onDoubleClick={() => void window.beatrice.reader.win('maximize')}
      >
        <button className={`rd-icon${drawer ? ' on' : ''}`} onClick={() => setDrawer((v) => !v)} title="目录">
          <List size={16} />
        </button>
        <div className="rd-title">
          <span className="rd-book">{bookTitle || payload.title}</span>
          <span className="rd-chapter">{chapter?.title || toc[idx]?.title || ''}</span>
          {online && <span className="rd-online">在线</span>}
        </div>

        <div className="rd-tools">
          <div className="rd-group">
            <button
              className="rd-icon sm"
              onClick={() => setLook((l) => ({ ...l, fs: Math.max(14, l.fs - 1) }))}
              title="字号 -"
            >
              <Minus size={12} />
            </button>
            <span className="rd-num">{look.fs}</span>
            <button
              className="rd-icon sm"
              onClick={() => setLook((l) => ({ ...l, fs: Math.min(26, l.fs + 1) }))}
              title="字号 +"
            >
              <Plus size={12} />
            </button>
          </div>
          <div className="rd-group">
            <Type size={13} />
            <button
              className="rd-num"
              onClick={() =>
                setLook((l) => ({ ...l, lh: l.lh >= 2.2 ? 1.6 : Math.round((l.lh + 0.15) * 100) / 100 }))
              }
              title="行距"
            >
              {look.lh.toFixed(2)}
            </button>
          </div>
          {THEMES.map((t) => (
            <button
              key={t.key}
              className={`rd-theme${look.theme === t.key ? ' on' : ''}`}
              onClick={() => setLook((l) => ({ ...l, theme: t.key }))}
            >
              {t.label}
            </button>
          ))}
          {look.theme === 'clear' && (
            <div className="rd-group">
              <Sun size={13} />
              {(['auto', 'black', 'warm'] as const).map((c) => (
                <button
                  key={c}
                  className={`rd-theme${look.color === c ? ' on' : ''}`}
                  onClick={() => setLook((l) => ({ ...l, color: c }))}
                >
                  {c === 'auto' ? '白字' : c === 'black' ? '黑字' : '暖字'}
                </button>
              ))}
            </div>
          )}
          <button
            className={`rd-icon${immersive ? ' on' : ''}`}
            onClick={() => setImmersive((v) => !v)}
            title="沉浸模式（只留正文）"
          >
            <Eye size={16} />
          </button>
          <button className="rd-icon" onClick={() => void window.beatrice.reader.win('maximize')} title="放大窗口">
            <Maximize2 size={15} />
          </button>
        </div>
      </header>

      <div className="rd-body">
        {drawer && (
          <aside className="rd-drawer">
            <div className="rd-drawer-head">
              <BookOpen size={14} /> 目录 · {total} 章
            </div>
            <div className="rd-toc">
              {toc.map((c) => (
                <button
                  key={c.index}
                  className={`rd-toc-item${c.index === idx ? ' on' : ''}`}
                  onClick={() => {
                    if (payload) void loadChapter(payload, toc, c.index);
                  }}
                >
                  <span className="rd-toc-no">{c.index + 1}</span>
                  <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.title}
                  </span>
                </button>
              ))}
              {tocPage < tocPages && (
                <button
                  className="rd-toc-item"
                  onClick={() => void loadNextTocPage()}
                  disabled={tocBusy}
                  style={{ justifyContent: 'center', color: 'var(--rd-accent)' }}
                >
                  {tocBusy ? '加载中…' : `加载第 ${tocPage + 1} / ${tocPages} 页目录`}
                </button>
              )}
            </div>
          </aside>
        )}

        <div className="rd-scroll" ref={scrollRef} onScroll={onScroll}>
          <h1 className="rd-h1">{chapter?.title || toc[idx]?.title || ''}</h1>
          <div className="rd-text" style={{ fontSize: look.fs, lineHeight: look.lh }}>
            {busy && !chapter ? (
              <p>正在取正文…</p>
            ) : paragraphs.length === 0 ? (
              <p style={{ opacity: 0.75 }}>这一章在源站没有正文（可能审核未通过或需要权限），点「下一章」继续。</p>
            ) : (
              paragraphs.map((p, i) => (
                <p key={i} style={{ margin: '0 0 0.85em' }}>
                  {p}
                </p>
              ))
            )}
          </div>
          <div className="rd-end">{idx + 1 >= total ? '— 全书完 —' : '— 本章完 —'}</div>
        </div>
      </div>

      <footer className="rd-foot">
        <button className="btn" onClick={() => go(-1)} disabled={idx <= 0 || busy}>
          <ChevronLeft size={14} /> 上一章
        </button>
        <span className="rd-progress">
          {idx + 1} / {total} · {pct}%
        </span>
        <button className="btn" onClick={() => go(1)} disabled={idx + 1 >= total || busy}>
          下一章 <ChevronRight size={14} />
        </button>
      </footer>
    </div>
  );
}
