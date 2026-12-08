import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Github,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import type { ResourceCard, ResourceDetail as Detail, TagItem } from '../types';

const PAGE = 24;

const CATS = [
  { key: 'all', name: '全部', icon: Package },
  { key: 'games', name: '游戏', icon: FileArchive },
  { key: 'mods', name: 'MODS', icon: Cloud },
  { key: 'software', name: '软件', icon: Wrench },
  { key: 'opensource', name: '开源', icon: Github },
];

const PROVIDER_LABEL: Record<string, string> = {
  quark: '夸克网盘',
  baidu: '百度网盘',
  uc: 'UC网盘',
  xunlei: '迅雷网盘',
  c139: '139网盘',
  pan123: '123云盘',
  pan115: '115网盘',
  github: 'GitHub',
  direct: '直链',
  self: '本站',
};

function cover(base: string, raw: string | null | undefined) {
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${base.replace(/\/+$/, '')}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

function platformText(raw: string | null | undefined) {
  if (!raw) return '';
  let list: string[] = [];
  try {
    const v = JSON.parse(raw);
    list = Array.isArray(v) ? v.map(String) : [String(v)];
  } catch {
    list = raw.split(/[,|/]/).map((s) => s.trim()).filter(Boolean);
  }
  const map: Record<string, string> = {
    windows: 'Windows',
    win: 'Windows',
    mac: 'macOS',
    macos: 'macOS',
    linux: 'Linux',
    android: 'Android',
    ios: 'iOS',
    web: 'Web',
  };
  return list.map((x) => map[x.toLowerCase()] || x).join(' / ');
}

/** 页码窗口：1 … cur-1, cur, cur+1 … last（0 表示省略号） */
function pageWindow(cur: number, last: number): number[] {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  const set = new Set<number>([1, last, cur, cur - 1, cur + 1]);
  if (cur <= 3) [2, 3, 4].forEach((n) => set.add(n));
  if (cur >= last - 2) [last - 1, last - 2, last - 3].forEach((n) => set.add(n));
  const nums = [...set].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  const out: number[] = [];
  for (const n of nums) {
    if (out.length && n - (out[out.length - 1] as number) > 1) out.push(0);
    out.push(n);
  }
  return out;
}

export default function LibraryPage({
  siteBase,
  toast,
  onParse,
  onDownload,
  onOpen,
}: {
  siteBase: string;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onParse: (url: string, code: string) => void;
  onDownload: (url: string, name: string) => void;
  onOpen: (slug: string) => void;
}) {
  const [category, setCategory] = useState('all');
  const [tag, setTag] = useState('');
  const [tags, setTags] = useState<TagItem[]>([]);
  const [tagError, setTagError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ResourceCard[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const loadingRef = useRef(false);

  const totalPages = Math.max(1, Math.ceil(total / PAGE));

  const load = useCallback(
    async (opts: { append?: boolean; offset?: number } = {}) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      try {
        const res = await window.beatrice.res.list({
          q: query,
          category,
          tag,
          offset: opts.offset ?? 0,
          limit: PAGE,
        });
        setItems((prev) => (opts.append ? [...prev, ...res.items] : res.items));
        setTotal(res.total);
        setLoadError('');
        if (!opts.append) setPageNo(Math.floor((opts.offset ?? 0) / PAGE) + 1);
      } catch (e) {
        const msg = String((e as Error).message || e);
        setLoadError(msg);
        toast(msg, 'bad');
        if (!opts.append) setItems([]);
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [category, tag, query, toast],
  );

  useEffect(() => {
    load();
  }, [load]);

  // 分类下的子标签（mods→游戏名 / games→类型 / software→软件分类 / opensource→端类型）
  useEffect(() => {
    let alive = true;
    if (!category || category === 'all') {
      setTags([]);
      setTagError('');
      return;
    }
    const api = window.beatrice.res;
    if (!api || typeof api.tags !== 'function') {
      // 老版本 preload 没有这个方法：不要让它把整个界面炸掉
      setTags([]);
      setTagError('');
      return;
    }
    api
      .tags(category)
      .then((r) => {
        if (alive) {
          setTags((r.tags || []).filter((t) => t.count > 0));
          setTagError('');
        }
      })
      .catch((e) => {
        if (alive) {
          setTags([]);
          setTagError(String((e as Error).message || e));
        }
      });
    return () => {
      alive = false;
    };
  }, [category]);

  function scrollTop() {
    const el = document.querySelector('.content') as HTMLElement | null;
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await load({ offset: (pageNo - 1) * PAGE });
      toast('已刷新');
    } finally {
      setRefreshing(false);
    }
  }

  function goPage(p: number) {
    const page = Math.min(Math.max(1, p), totalPages);
    setPageNo(page);
    void load({ offset: (page - 1) * PAGE }).then(() => {
      const el = document.querySelector('.content') as HTMLElement | null;
      if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制');
    } catch {
      toast('复制失败', 'bad');
    }
  }

  const base = siteBase || 'https://ttals.com';
  const catName = useMemo(() => CATS.find((c) => c.key === category)?.name ?? '全部', [category]);

  return (
    <>
      <div className="lib-head">
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="lib-search">
            <Search size={16} />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setQuery(keyword.trim());
              }}
              placeholder="搜索标题 / 编号"
            />
            {keyword ? (
              <button
                className="lib-search-clear"
                onClick={() => {
                  setKeyword('');
                  setQuery('');
                }}
                title="清空"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
          <button className="btn sm" onClick={() => setQuery(keyword.trim())}>
            搜索
          </button>
          <button className="btn sm ghost" onClick={refresh} title="重新拉取当前页">
            <RefreshCw size={14} className={refreshing || loading ? 'spin' : ''} /> 刷新
          </button>
          <div className="grow" />
          <span className="small muted">
            {catName} · 共 <b style={{ color: 'var(--jade)' }}>{total}</b> 条
          </span>
        </div>

        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          {CATS.map((c) => {
            const Icon = c.icon;
            return (
              <button
                key={c.key}
                className={`btn sm${category === c.key ? ' primary' : ' ghost'}`}
                onClick={() => {
                  setCategory(c.key);
                  setTag('');
                }}
              >
                <Icon size={14} /> {c.name}
              </button>
            );
          })}
        </div>

        {tags.length > 0 && (          <div className="tag-row">
            <button className={`tag-chip${tag === '' ? ' on' : ''}`} onClick={() => setTag('')}>
              全部
            </button>
            {tags.map((t) => (
              <button
                key={t.slug}
                className={`tag-chip${tag === t.slug ? ' on' : ''}`}
                onClick={() => setTag(t.slug)}
                title={`${t.name} · ${t.count} 条`}
              >
                {t.name}
                <em>{t.count}</em>
              </button>
            ))}
          </div>
        )}

        {tagError && (
          <div className="small" style={{ marginTop: 8, color: 'var(--muted)' }}>
            子标签读取失败（{tagError}）—— 站点需要部署新版接口 `/api/desktop/tags` 后才会出现子标签。
          </div>
        )}
      </div>

      {loading && items.length === 0 ? (
        <div className="empty">
          <Loader2 size={22} className="spin" />
          <div>正在读取资源库…</div>
        </div>
      ) : items.length === 0 ? (
        <div className="empty">
          <Package size={26} />
          <div>{loadError ? '读取资源库失败' : '没有匹配的资源'}</div>
          <div className="small" style={{ maxWidth: 520, textAlign: 'center', lineHeight: 1.8 }}>
            {loadError
              ? `${loadError} —— 如果站点还没部署资源库接口（/api/desktop/resources），先在服务器跑一次部署再试。`
              : '换个关键词，或切到「全部」看看'}
          </div>
        </div>
      ) : (
        <>
          <div className="lib-grid">
            {items.map((it) => (
              <button key={it.code} className="res-card" onClick={() => onOpen(it.slug)}>
                <div className="res-cover">
                  {it.coverUrl ? (
                    <img src={cover(base, it.coverUrl)} alt="" loading="lazy" />
                  ) : (
                    <div className="res-cover-fallback">{it.title.slice(0, 2)}</div>
                  )}
                </div>
                <div className="res-body">
                  <div className="res-title" title={it.title}>
                    {it.title}
                  </div>
                  <div className="res-sub" title={it.subtitle || ''}>
                    {it.subtitle || it.code}
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 6 }}>
                    {it.categoryName && <span className="tag">{it.categoryName}</span>}
                    {it.sizeLabel && <span className="tag">{it.sizeLabel}</span>}
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="scroll-foot">
            {loading ? (
              <span className="small muted">
                <Loader2 size={14} className="spin" /> 正在加载…
              </span>
            ) : (
              <span className="small muted">
                本页 {items.length} 条 · 共 {total} 条
              </span>
            )}
          </div>

          {totalPages > 1 && (
            <div className="pager">
              <button className="btn sm ghost" disabled={pageNo <= 1 || loading} onClick={() => goPage(pageNo - 1)}>
                <ChevronLeft size={14} /> 上一页
              </button>
              <div className="pager-nums">
                {pageWindow(pageNo, totalPages).map((p, i) =>
                  p === 0 ? (
                    <span key={`gap-${i}`} className="pager-gap">
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      className={`pager-num${p === pageNo ? ' on' : ''}`}
                      disabled={loading}
                      onClick={() => goPage(p)}
                    >
                      {p}
                    </button>
                  ),
                )}
              </div>
              <button
                className="btn sm ghost"
                disabled={pageNo >= totalPages || loading}
                onClick={() => goPage(pageNo + 1)}
              >
                下一页 <ChevronRight size={14} />
              </button>
              <span className="small muted" style={{ marginLeft: 10 }}>
                第 {pageNo} / {totalPages} 页
              </span>
              <div className="grow" />
              <button className="btn sm ghost" onClick={scrollTop} title="回到顶部">
                <ArrowUp size={14} /> 顶部
              </button>
            </div>
          )}
        </>
      )}

    </>
  );
}
