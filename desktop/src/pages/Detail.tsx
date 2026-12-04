import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Loader2,
} from 'lucide-react';
import type { ResourceDetail as Detail } from '../types';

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
    macos: 'macOS',
    mac: 'macOS',
    linux: 'Linux',
    android: 'Android',
    ios: 'iOS',
    web: 'Web',
  };
  return list.map((s) => map[s.toLowerCase()] || s).join(' / ');
}

export default function DetailPage({
  slug,
  siteBase,
  toast,
  onBack,
  onParse,
  onDownload,
}: {
  slug: string;
  siteBase: string;
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onBack: () => void;
  onParse: (url: string, code: string) => void;
  onDownload: (url: string, name: string) => void;
}) {
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [favId, setFavId] = useState<number | null>(null);
  const [favBusy, setFavBusy] = useState(false);

  const base = siteBase || 'https://ttals.com';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await window.beatrice.res.detail(slug);
      setData(d);
      try {
        const fav = await window.beatrice.fav.list();
        const hit = (fav.items || []).find((x) => x.slug === slug);
        setFavId(hit ? hit.id : null);
      } catch {
        /* 收藏读不到不影响详情 */
      }
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setLoading(false);
    }
  }, [slug, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleFav() {
    if (!data) return;
    setFavBusy(true);
    try {
      const r = await window.beatrice.fav.toggle(data.resource.id);
      setFavId(r.favorited ? data.resource.id : null);
      toast(r.favorited ? '已收藏' : '已取消收藏');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setFavBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制');
    } catch {
      toast('复制失败', 'bad');
    }
  }

  return (
    <div className="detail-page">
      <div className="row" style={{ gap: 10, marginBottom: 14 }}>
        <button className="btn sm ghost" onClick={onBack}>
          <ArrowLeft size={14} /> 返回
        </button>
        {data && (
          <span className="small muted mono">
            {data.resource.code}
          </span>
        )}
        <div className="grow" />
        {data && (
          <button className={`btn sm ${favId ? 'primary' : ''}`} onClick={toggleFav} disabled={favBusy}>
            {favBusy ? <Loader2 size={14} className="spin" /> : <Heart size={14} />}
            {favId ? '已收藏' : '收藏'}
          </button>
        )}
      </div>

      {loading || !data ? (
        <div className="empty" style={{ padding: 60 }}>
          <Loader2 size={22} className="spin" />
          <div>读取详情…</div>
        </div>
      ) : (
        <>
          <div className="card pad" style={{ marginBottom: 16 }}>
            <div className="detail-head">
              <div className="detail-cover detail-cover-lg">
                {data.resource.coverUrl ? (
                  <img src={cover(base, data.resource.coverUrl)} alt="" />
                ) : (
                  <div className="res-cover-fallback">{data.resource.title.slice(0, 2)}</div>
                )}
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8, marginBottom: 6 }}>
                  <span className="tag ok">{data.category.name}</span>
                  <span className="tag">{data.resource.code}</span>
                  {data.resource.kind && <span className="tag">{data.resource.kind}</span>}
                </div>
                <h2 style={{ margin: '2px 0 8px', fontSize: 22 }}>{data.resource.title}</h2>
                {data.resource.subtitle && <div className="small muted">{data.resource.subtitle}</div>}
                <div className="small muted" style={{ lineHeight: 1.9, marginTop: 6 }}>
                  {[
                    data.resource.version && `版本 ${data.resource.version}`,
                    data.resource.sizeLabel,
                    platformText(data.resource.platforms),
                    data.resource.language,
                    data.resource.licenseLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
            </div>

            {data.resource.summary && <p className="detail-summary">{data.resource.summary}</p>}

            {data.tags.length > 0 && (
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {data.tags.map((t) => (
                  <span key={t.slug} className="tag">
                    {t.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
              <Download size={17} style={{ color: 'var(--jade)' }} />
              <div className="grow">
                <div style={{ fontWeight: 600 }}>下载</div>
                <div className="small muted">共 {data.links.length} 条链接</div>
              </div>
            </div>

            {data.links.length === 0 ? (
              <div className="pad small muted">这条资源没有登记下载链接</div>
            ) : (
              <div className="pad" style={{ display: 'grid', gap: 10 }}>
                {data.links.map((l, i) => {
                  const canParse = /pan\.quark\.cn/i.test(l.url);
                  const isFileUrl =
                    l.provider === 'direct' ||
                    /\.(exe|msi|zip|7z|rar|apk|dmg|iso|tgz|tar\.gz|mp4|mkv|pdf|bin)(\?|#|$)/i.test(l.url);
                  const fileName = (() => {
                    try {
                      const u = new URL(l.url);
                      const raw = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
                      if (raw && /\.[a-z0-9]{2,5}$/i.test(raw)) return raw;
                    } catch {
                      /* ignore */
                    }
                    return `${data.resource.title}${isFileUrl ? '' : '.bin'}`;
                  })();
                  return (
                    <div key={`${l.provider}-${i}`} className="link-row">
                      <span className="tag">{PROVIDER_LABEL[l.provider] || l.provider}</span>
                      <span className="link-url mono" title={l.url}>
                        {l.url}
                      </span>
                      {l.extractCode && <span className="tag ok">码 {l.extractCode}</span>}
                      <div className="row" style={{ gap: 6 }}>
                        {canParse ? (
                          <button className="btn sm primary" onClick={() => onParse(l.url, l.extractCode || '')}>
                            <Cloud size={13} /> 用解析打开
                          </button>
                        ) : isFileUrl ? (
                          <button
                            className="btn sm primary"
                            onClick={() => onDownload(l.url, fileName)}
                            title="直接用软件下载，不打开浏览器"
                          >
                            <Download size={13} /> 软件内下载
                          </button>
                        ) : (
                          <button
                            className="btn sm"
                            onClick={() => window.beatrice.openExternal(l.url).catch(() => {})}
                            title="用系统浏览器打开这条链接"
                          >
                            <ExternalLink size={13} /> 打开
                          </button>
                        )}
                        <button className="btn sm ghost" onClick={() => copy(l.url)}>
                          <Copy size={13} /> 复制
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
