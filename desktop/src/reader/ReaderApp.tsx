import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  List,
  Minus,
  Plus,
  Ruler,
  Square,
  Sun,
  Type,
  X,
} from 'lucide-react';

type Chapter = { title: string; text: string; cid?: string };
type Book = {
  id: string;
  title: string;
  author: string;
  coverTint: string;
  cover?: string;
  tags: string[];
  meta: string[];
  intro: string;
  updated: string;
  chapters: Chapter[];
  sourceId?: 'wenku8';
  aid?: string;
};

const THEMES = [
  { key: 'dark', name: '深色' },
  { key: 'sepia', name: '护眼' },
  { key: 'paper', name: '纸白' },
  { key: 'clear', name: '透明' },
] as const;

const COLORS = [
  { key: 'auto', name: '自动反色', hint: '白底变黑、黑底变白（推荐）' },
  { key: 'white', name: '白色', hint: '适合深色壁纸' },
  { key: 'black', name: '黑色', hint: '适合浅色壁纸' },
  { key: 'warm', name: '暖白', hint: '偏奶油色，刺眼更少' },
] as const;

const BACKDROPS = [
  { v: 0, name: '无' },
  { v: 25, name: '轻' },
  { v: 50, name: '中' },
  { v: 70, name: '深' },
] as const;

const SIZES = [
  { key: 's', name: '小 760×560', w: 760, h: 560 },
  { key: 'm', name: '中 1080×760', w: 1080, h: 760 },
  { key: 'l', name: '大 1320×900', w: 1320, h: 900 },
  { key: 'xl', name: '超大 1600×1000', w: 1600, h: 1000 },
] as const;

type ThemeKey = (typeof THEMES)[number]['key'];
type ColorKey = (typeof COLORS)[number]['key'];

export default function ReaderApp() {
  const [book, setBook] = useState<Book | null>(null);
  const [err, setErr] = useState('');
  const [stage, setStage] = useState<'info' | 'read'>('info');
  const [ci, setCi] = useState(0);
  const [font, setFont] = useState(16);
  const [lh, setLh] = useState(1.9);
  const [theme, setTheme] = useState<ThemeKey>('dark');
  const [textColor, setTextColor] = useState<ColorKey>('auto');
  const [backdrop, setBackdrop] = useState<number>(0);
  const [immersive, setImmersive] = useState(false);
  const [drawer, setDrawer] = useState<'toc' | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [cw, setCw] = useState('1080');
  const [ch, setCh] = useState('760');
  // 书源模式：目录与正文都是现取的
  const [tocLoading, setTocLoading] = useState(false);
  const [tocText, setTocText] = useState('');
  const [bodyLoading, setBodyLoading] = useState(false);
  const [bodyText, setBodyText] = useState('');
  const [bodyImages, setBodyImages] = useState<string[]>([]);

  const scroller = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const raw = (await window.beatrice.reader.get()) as Book | null;
      if (!raw) {
        setErr('没有拿到书籍数据');
        return;
      }

      // 本地书：目录来自本地 meta
      if (raw.aid && (!raw.chapters || raw.chapters.length === 0)) {
        setBook({ ...raw, chapters: [] });
        setCi(0);
        setStage('info');
        setTocLoading(true);
        setTocText('正在读取本地目录…');
        try {
          const meta = await window.beatrice.books.book(raw.aid);
          const flat: Chapter[] = (meta.chapters || []).map((c: { idx: number; title: string }) => ({
            cid: String(c.idx),
            title: c.title,
            text: '',
          }));
          setBook((prev) =>
            prev
              ? {
                  ...prev,
                  title: meta.title || prev.title,
                  author: meta.author || prev.author,
                  cover: prev.cover,
                  tags: ['本地'],
                  meta: [`作品号 ${raw.aid}`, `${flat.length} 章`],
                  chapters: flat,
                }
              : prev,
          );
          setTocText(flat.length ? '' : '这本书没有章节');
        } catch (e) {
          setTocText(`目录失败：${String((e as Error).message || e)}`);
        } finally {
          setTocLoading(false);
        }
        return;
      }

      setBook(raw);
      setCi(0);
      setStage('info');
    } catch (e) {
      setErr(String((e as Error).message || e));
    }
  }, []);

  useEffect(() => {
    void load();
    return window.beatrice.reader.onReload(() => void load());
  }, [load]);

  useEffect(() => {
    document.documentElement.dataset.readerTheme = theme;
    document.documentElement.dataset.readerColor = textColor;
    document.body.style.background = theme === 'clear' ? 'transparent' : '';
  }, [theme, textColor]);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const h = el.clientHeight || 1;
    const total = Math.max(1, Math.ceil(el.scrollHeight / h - 0.02));
    setPages(total);
    setPage(Math.min(total, Math.max(1, Math.round(el.scrollTop / h) + 1)));
  }, []);

  useEffect(() => {
    if (stage !== 'read') return;
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = 0;
    setPage(1);
    const id = window.setTimeout(measure, 30);
    return () => window.clearTimeout(id);
  }, [ci, font, lh, stage, measure]);

  useEffect(() => {
    if (stage !== 'read') return;
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => measure();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
    };
  }, [stage, measure]);

  const jump = useCallback(
    (dir: 1 | -1) => {
      const el = scroller.current;
      if (!el) return;
      const h = el.clientHeight;
      const target = el.scrollTop + dir * h;
      if (dir > 0 && target > el.scrollHeight - h - 4) {
        setCi((v) => Math.min((book?.chapters.length || 1) - 1, v + 1));
        return;
      }
      el.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    },
    [book],
  );

  const chapter = useMemo(() => book?.chapters[ci] ?? null, [book, ci]);

  // 本地书：切章直接读磁盘
  useEffect(() => {
    if (!book || !book.aid) return;
    const cid = chapter?.cid;
    if (!cid) return;
    if (chapter?.text) {
      setBodyText(chapter.text);
      setBodyImages([]);
      return;
    }
    let alive = true;
    setBodyLoading(true);
    setBodyText('');
    setBodyImages([]);
    window.beatrice.books
      .chapter(book.aid as string, Number(cid))
      .then((r) => ({ text: r.text, images: [] as string[] }))
      .then((r) => {
        if (!alive) return;
        setBodyText(r.text || '（这一章没取到正文）');
        setBodyImages(r.images || []);
      })
      .catch((e) => {
        if (alive) setBodyText(`正文读取失败：${String((e as Error).message || e)}`);
      })
      .finally(() => {
        if (alive) setBodyLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [book, chapter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 关闭：Ctrl+W / Alt+F4 交给系统，这里补一个 Ctrl+Q
      if (e.ctrlKey && (e.key === 'q' || e.key === 'Q')) {
        e.preventDefault();
        window.beatrice.reader.win('close');
        return;
      }
      if (e.key === 'Escape') {
        if (sizeOpen) setSizeOpen(false);
        else if (drawer) setDrawer(null);
        else if (stage === 'read') setStage('info');
        else window.beatrice.reader.win('close');
        return;
      }
      if (stage !== 'read') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        jump(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        jump(-1);
      } else if (e.key === ']') {
        setCi((v) => Math.min((book?.chapters.length || 1) - 1, v + 1));
      } else if (e.key === '[') {
        setCi((v) => Math.max(0, v - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [jump, book, stage, drawer, sizeOpen]);

  if (err) {
    return (
      <div className="rd-empty">
        <div>{err}</div>
        <button className="btn" style={{ marginTop: 12 }} onClick={() => window.beatrice.reader.win('close')}>
          关闭窗口
        </button>
      </div>
    );
  }
  if (!book) {
    return (
      <div className="rd-empty">
        <div>正在载入…</div>
      </div>
    );
  }

  const clear = theme === 'clear';

  async function applySize(preset?: 's' | 'm' | 'l' | 'xl', w?: number, h?: number) {
    try {
      await window.beatrice.reader.resize({ preset, w, h });
      setSizeOpen(false);
    } catch {
      /* ignore */
    }
  }

  return (
    <div
      className={`rd${clear ? ' clear' : ''}${stage === 'info' ? ' info-stage' : ''}${
        immersive && stage === 'read' ? ' immersive' : ''
      }`}
      style={
        {
          '--rd-chrome': clear
            ? backdrop > 0
              ? `rgba(8, 12, 16, ${Math.min(0.85, backdrop / 100)})`
              : 'transparent'
            : undefined,
        } as React.CSSProperties
      }
    >
      {clear && (
        <div
          className="rd-backdrop"
          style={{ background: `rgba(6, 9, 12, ${backdrop / 100})` }}
          aria-hidden
        />
      )}

      {/* 拖窗口靠这条透明条：详情页和阅读页都有，右侧让出窗口按钮的位置 */}
      <div className="rd-dragbar" />

      {/* 窗口按钮：始终可点，透明主题下也保留（半透明，悬停变亮） */}
      <div className="rd-win">
        <button onClick={() => window.beatrice.reader.win('minimize')} title="最小化">
          <Minus size={13} />
        </button>
        <button onClick={() => window.beatrice.reader.win('maximize')} title="最大化">
          <Square size={12} />
        </button>
        <button className="close" onClick={() => window.beatrice.reader.win('close')} title="关闭 (Ctrl+Q)">
          <X size={14} />
        </button>
      </div>

      {stage === 'info' ? (
        <div className="rd-info-stage">
          <div className="rd-info-card">
            <div className="rd-info-head">
              {book.cover ? (
                <img className="rd-cover lg" src={book.cover} alt="" />
              ) : (
                <div className="rd-cover lg" style={{ background: book.coverTint }}>
                  <span>{book.title.slice(0, 4)}</span>
                </div>
              )}
              <div className="grow">
                <h1 className="rd-info-title">{book.title}</h1>
                <div className="rd-info-author">{book.author}</div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {book.tags.map((t) => (
                    <span key={t} className="tag">
                      {t}
                    </span>
                  ))}
                </div>
                <ul className="rd-meta">
                  {book.meta.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
                <div className="small muted">{book.updated}</div>
              </div>
            </div>

            <p className="rd-intro">{book.intro}</p>

            <div className="rd-info-sub">
              目录{' '}
              <span className="mono small">
                {tocLoading ? '加载中…' : `${book.chapters.length} 章`}
              </span>
            </div>
            <div className="rd-info-toc">
              {tocLoading ? (
                <div className="small muted" style={{ padding: '10px 8px' }}>
                  {tocText || '正在读取目录…'}
                </div>
              ) : book.chapters.length === 0 ? (
                <div className="small muted" style={{ padding: '10px 8px' }}>
                  {tocText || '这个源没返回目录'}
                </div>
              ) : (
                book.chapters.map((c, i) => (
                  <button
                    key={c.cid || `${c.title}-${i}`}
                    className={`rd-toc-item${i === ci ? ' on' : ''}`}
                    onClick={() => setCi(i)}
                    onDoubleClick={() => {
                      setCi(i);
                      setStage('read');
                    }}
                    title="单击选中，双击直接阅读"
                  >
                    <span className="mono rd-toc-no">{String(i + 1).padStart(2, '0')}</span>
                    <span className="grow">{c.title}</span>
                  </button>
                ))
              )}
            </div>

            <div className="rd-info-foot">
              <span className="small muted">
                将从第 {ci + 1} 章开始 · 阅读页按 Esc 回到这里
              </span>
              <button className="btn primary" onClick={() => setStage('read')}>
                <BookOpen size={14} /> 开始阅读
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <header className="rd-top">
            <button className="rd-icon" onClick={() => setStage('info')} title="回到详情 (Esc)">
              <ChevronLeft size={17} />
            </button>
            <button className="rd-icon" onClick={() => setDrawer(drawer === 'toc' ? null : 'toc')} title="目录">
              <List size={17} />
            </button>
            <div className="rd-title">
              <span className="rd-book">{book.title}</span>
              <span className="rd-chapter">{chapter?.title || ''}</span>
            </div>

            <div className="rd-tools">
              <div className="rd-group" title="字号">
                <Type size={14} />
                <button className="rd-icon sm" onClick={() => setFont((v) => Math.max(13, v - 1))}>
                  <Minus size={13} />
                </button>
                <span className="rd-num mono">{font}</span>
                <button className="rd-icon sm" onClick={() => setFont((v) => Math.min(24, v + 1))}>
                  <Plus size={13} />
                </button>
              </div>

              <div className="rd-group" title="行距">
                <button
                  className="rd-icon sm"
                  onClick={() => setLh((v) => Math.max(1.5, Number((v - 0.1).toFixed(1))))}
                >
                  <Minus size={13} />
                </button>
                <span className="rd-num mono">{lh.toFixed(1)}</span>
                <button
                  className="rd-icon sm"
                  onClick={() => setLh((v) => Math.min(2.4, Number((v + 0.1).toFixed(1))))}
                >
                  <Plus size={13} />
                </button>
              </div>

              <div className="rd-group">
                <Sun size={14} />
                {THEMES.map((t) => (
                  <button
                    key={t.key}
                    className={`rd-theme${theme === t.key ? ' on' : ''}`}
                    onClick={() => setTheme(t.key)}
                    title={t.name}
                  >
                    {t.name}
                  </button>
                ))}
              </div>

              <button
                className={`rd-icon${sizeOpen ? ' on' : ''}`}
                onClick={() => setSizeOpen((v) => !v)}
                title="窗口大小"
              >
                <Ruler size={16} />
              </button>
            </div>
          </header>

          {clear && (
            <div className="rd-clear-bar">
              <span className="rd-cb-label">字色</span>
              {COLORS.map((c) => (
                <button
                  key={c.key}
                  className={`rd-chip${textColor === c.key ? ' on' : ''}`}
                  onClick={() => setTextColor(c.key)}
                  title={c.hint}
                >
                  {c.name}
                </button>
              ))}
              <span className="rd-cb-label" style={{ marginLeft: 6 }}>
                底板
              </span>
              {BACKDROPS.map((b) => (
                <button
                  key={b.v}
                  className={`rd-chip${backdrop === b.v ? ' on' : ''}`}
                  onClick={() => setBackdrop(b.v)}
                >
                  {b.name}
                </button>
              ))}
              <button
                className={`rd-chip${immersive ? ' on' : ''}`}
                style={{ marginLeft: 6 }}
                onClick={() => setImmersive((v) => !v)}
                title="隐藏工具条，鼠标移到窗口上才出现（关闭按钮始终可见）"
              >
                沉浸
              </button>
            </div>
          )}

          {sizeOpen && (
            <div className="rd-size-pop">
              <div className="rd-pop-title">窗口大小</div>
              <div className="rd-pop-row">
                {SIZES.map((s) => (
                  <button key={s.key} className="rd-pop-btn" onClick={() => applySize(s.key)}>
                    {s.name}
                  </button>
                ))}
              </div>
              <div className="rd-pop-title" style={{ marginTop: 10 }}>
                自定义
              </div>
              <div className="rd-pop-row">
                <input
                  className="rd-pop-input"
                  value={cw}
                  onChange={(e) => setCw(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="宽"
                />
                <span className="small muted">×</span>
                <input
                  className="rd-pop-input"
                  value={ch}
                  onChange={(e) => setCh(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="高"
                />
                <button className="rd-pop-btn accent" onClick={() => applySize(undefined, Number(cw), Number(ch))}>
                  应用
                </button>
              </div>
              <div className="small muted" style={{ marginTop: 8 }}>
                拖动窗口边缘也会记住尺寸（最小 520×380）
              </div>
            </div>
          )}

          <div className="rd-body">
            {drawer === 'toc' && (
              <aside className="rd-drawer">
                <div className="rd-drawer-head">
                  目录 <span className="mono small">{book.chapters.length}</span>
                </div>
                <div className="rd-toc">
                  {book.chapters.map((c, i) => (
                    <button
                      key={c.title}
                      className={`rd-toc-item${i === ci ? ' on' : ''}`}
                      onClick={() => {
                        setCi(i);
                        setDrawer(null);
                      }}
                    >
                      <span className="mono rd-toc-no">{String(i + 1).padStart(2, '0')}</span>
                      <span className="grow">{c.title}</span>
                    </button>
                  ))}
                </div>
              </aside>
            )}

            <div className="rd-scroll" ref={scroller} style={{ fontSize: font, lineHeight: lh }}>
              <h1 className="rd-h1">{chapter?.title}</h1>
              {book.sourceId ? (
                bodyLoading ? (
                  <div className="small muted">正在取正文…</div>
                ) : (
                  <>
                    <div className="rd-text">{bodyText}</div>
                    {bodyImages.map((src) => (
                      <img key={src} className="rd-img" src={src} alt="" loading="lazy" />
                    ))}
                  </>
                )
              ) : (
                <div className="rd-text">{chapter?.text}</div>
              )}
              <div className="rd-end">
                {ci < book.chapters.length - 1 ? '本章结束 · 点「下一页」继续' : '已经是最后一章'}
              </div>
            </div>
          </div>

          <footer className="rd-foot">
            <button className="btn sm" disabled={ci === 0} onClick={() => setCi((v) => Math.max(0, v - 1))}>
              <ChevronLeft size={14} /> 上一章
            </button>
            <button
              className="btn sm ghost"
              disabled={page <= 1 && ci === 0}
              onClick={() => {
                if (page > 1) jump(-1);
                else if (ci > 0) setCi((v) => Math.max(0, v - 1));
              }}
            >
              上一页
            </button>
            <span className="rd-progress mono">
              {page} / {pages} · 第 {ci + 1} 章
            </span>
            <button
              className="btn sm ghost"
              disabled={page >= pages && ci >= book.chapters.length - 1}
              onClick={() => {
                if (page < pages) jump(1);
                else if (ci < book.chapters.length - 1) setCi((v) => v + 1);
              }}
            >
              下一页
            </button>
            <button
              className="btn sm"
              disabled={ci >= book.chapters.length - 1}
              onClick={() => setCi((v) => Math.min(book.chapters.length - 1, v + 1))}
            >
              下一章 <ChevronRight size={14} />
            </button>
          </footer>
        </>
      )}
    </div>
  );
}
