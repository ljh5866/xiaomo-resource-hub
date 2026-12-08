import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, RefreshCw, Send, Pin, Heart, Users, ChevronLeft, Trash2, Image as ImageIcon } from 'lucide-react';
import type { ChComment, ChGroup, ChMessage, ChPost } from '../types';

type Props = { toast: (msg: string, kind?: 'ok' | 'bad') => void };

/** 社区暂时下线：改回 true 即恢复「社区 / 群聊」双 Tab */
const COMMUNITY_ENABLED = false;

const fmtTime = (t: number) => {
  const d = new Date(t);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hh = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return sameDay ? hh : `${d.getMonth() + 1}/${d.getDate()} ${hh}`;
};

/** 日期分隔：今天 / 昨天 / MM月DD日 */
const dayLabel = (t: number) => {
  const d = new Date(t);
  const now = new Date();
  const one = 86400000;
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (a === b) return '今天';
  if (b - a === one) return '昨天';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};

export default function ChannelPage({ toast }: Props) {
  return <div className="ch-wrap">{COMMUNITY_ENABLED ? <Community toast={toast} /> : <Chat toast={toast} />}</div>;
}

/* ───────────────────────── 社区 ───────────────────────── */

function Community({ toast }: Props) {
  const [items, setItems] = useState<ChPost[]>([]);
  const [cursor, setCursor] = useState<number | null>(0);
  const [sort, setSort] = useState<'latest' | 'official'>('latest');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);

  const load = useCallback(
    async (reset: boolean, nextSort = sort) => {
      if (loading) return;
      setLoading(true);
      try {
        const r = await window.beatrice.ch.posts({ sort: nextSort, cursor: reset ? 0 : cursor || 0 });
        setItems((prev) => (reset ? r.items : [...prev, ...r.items]));
        setCursor(r.nextCursor);
      } catch (e) {
        toast(String((e as Error).message || e), 'bad');
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cursor, sort, loading],
  );

  useEffect(() => {
    void load(true, sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort]);

  const publish = async () => {
    const body = text.trim();
    if (!body) return toast('正文不能为空', 'bad');
    setBusy(true);
    try {
      await window.beatrice.ch.create({ title: title.trim() || undefined, content: body });
      setText('');
      setTitle('');
      toast('已发布');
      await load(true, sort);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const toggleLike = async (p: ChPost) => {
    try {
      const r = await window.beatrice.ch.like(p.id);
      setItems((prev) => prev.map((x) => (x.id === p.id ? r.post : x)));
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  };

  if (openId) return <PostDetail id={openId} onBack={() => setOpenId(null)} toast={toast} />;

  return (
    <div className="ch-body">
      <div className="ch-editor card">
        <input
          className="ch-input"
          placeholder="标题（可选，50 字以内）"
          value={title}
          maxLength={50}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="ch-textarea"
          placeholder="说点什么…（2000 字以内）"
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="ch-editor-foot">
          <span className="small muted">{text.length}/2000</span>
          <button className="btn" onClick={publish} disabled={busy}>
            {busy ? '发布中…' : '发布'}
          </button>
        </div>
      </div>

      <div className="ch-toolbar">
        <div className="subtabs">
          <button className={`subtab${sort === 'latest' ? ' on' : ''}`} onClick={() => setSort('latest')}>
            最新
          </button>
          <button className={`subtab${sort === 'official' ? ' on' : ''}`} onClick={() => setSort('official')}>
            官方
          </button>
        </div>
        <button className="btn sm ghost" onClick={() => void load(true, sort)} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> 刷新
        </button>
      </div>

      {items.length === 0 && !loading ? (
        <div className="pad small muted">还没有内容，发布第一条吧。</div>
      ) : (
        <div className="ch-list">
          {items.map((p) => (
            <div key={p.id} className="ch-card card" onClick={() => setOpenId(p.id)} role="button">
              <div className="ch-card-head">
                <span className="ch-avatar">{p.author.name.slice(0, 1)}</span>
                <div className="grow">
                  <div className="name">
                    {p.author.name}
                    {p.author.official && <span className="ch-badge">官方</span>}
                    {p.isTop && (
                      <span className="ch-badge top">
                        <Pin size={10} /> 置顶
                      </span>
                    )}
                  </div>
                  <div className="small muted">{fmtTime(p.createdAt)}</div>
                </div>
              </div>
              {p.title && <div className="ch-title">{p.title}</div>}
              <div className="ch-content">{p.content.length > 160 ? `${p.content.slice(0, 160)}…` : p.content}</div>
              <div className="ch-card-foot">
                <button
                  className={`ch-act${p.liked ? ' on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleLike(p);
                  }}
                >
                  <Heart size={13} /> {p.likeCount}
                </button>
                <span className="ch-act">
                  <MessageSquare size={13} /> {p.commentCount}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {cursor && (
        <div className="ch-more">
          <button className="btn sm ghost" onClick={() => void load(false, sort)} disabled={loading}>
            {loading ? '加载中…' : '加载更多'}
          </button>
        </div>
      )}
    </div>
  );
}

function PostDetail({ id, onBack, toast }: { id: number; onBack: () => void; toast: Props['toast'] }) {
  const [post, setPost] = useState<ChPost | null>(null);
  const [comments, setComments] = useState<ChComment[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await window.beatrice.ch.post(id);
      setPost(r.post);
      setComments(r.comments);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await window.beatrice.ch.comment(id, body);
      setText('');
      await load();
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const like = async () => {
    if (!post) return;
    try {
      const r = await window.beatrice.ch.like(post.id);
      setPost(r.post);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  };

  return (
    <div className="ch-body">
      <button className="btn sm ghost ch-back" onClick={onBack}>
        <ChevronLeft size={14} /> 返回
      </button>
      {!post ? (
        <div className="pad small muted">读取中…</div>
      ) : (
        <>
          <div className="card pad">
            <div className="ch-card-head">
              <span className="ch-avatar">{post.author.name.slice(0, 1)}</span>
              <div className="grow">
                <div className="name">
                  {post.author.name}
                  {post.author.official && <span className="ch-badge">官方</span>}
                </div>
                <div className="small muted">{fmtTime(post.createdAt)}</div>
              </div>
              <button className={`ch-act${post.liked ? ' on' : ''}`} onClick={like}>
                <Heart size={13} /> {post.likeCount}
              </button>
            </div>
            {post.title && <h2 className="ch-detail-title">{post.title}</h2>}
            <div className="ch-detail-body">{post.content}</div>
          </div>

          <div className="card">
            <div className="pad row" style={{ borderBottom: '1px solid var(--line-soft)' }}>
              <strong>评论 {comments.length}</strong>
            </div>
            <div className="ch-comments">
              {comments.length === 0 ? (
                <div className="pad small muted">还没有评论。</div>
              ) : (
                comments.map((c, i) => (
                  <div key={c.id ?? i} className="ch-comment">
                    <span className="ch-avatar sm">{c.author.name.slice(0, 1)}</span>
                    <div className="grow">
                      <div className="name small">
                        {c.author.name} <span className="muted">{fmtTime(c.createdAt)}</span>
                      </div>
                      <div className="ch-comment-text">{c.content}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="ch-sendbar">
              <input
                className="ch-input"
                placeholder="写评论…"
                value={text}
                maxLength={500}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void send();
                }}
              />
              <button className="btn" onClick={send} disabled={busy || !text.trim()}>
                <Send size={13} /> 发送
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────────────────────── 群聊（QQ 群风格） ───────────────────────── */

function Chat({ toast }: { toast: Props['toast'] }) {
  const [info, setInfo] = useState<ChGroup | null>(null);
  const [msgs, setMsgs] = useState<ChMessage[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [showSide, setShowSide] = useState(true);
  const [siteBase, setSiteBase] = useState('');
  const [preview, setPreview] = useState('');
  const [imgBusy, setImgBusy] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const scroller = useRef<HTMLDivElement | null>(null);
  const bottom = useRef<HTMLDivElement | null>(null);
  const meId = info?.me?.id ?? 0;

  const loadGroup = useCallback(async () => {
    try {
      setInfo(await window.beatrice.ch.group());
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }, [toast]);

  const loadMsgs = useCallback(async () => {
    try {
      const r = await window.beatrice.ch.messages({ limit: 60 });
      setMsgs(r.items);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }, [toast]);

  useEffect(() => {
    void window.beatrice
      .bootstrap()
      .then((b) => setSiteBase((b.settings && b.settings.siteBase) || ''))
      .catch(() => {});
    void loadGroup();
    void loadMsgs();

    const off = window.beatrice.ch.onEvent((evt) => {
      if (evt.type === 'open') setStatus('online');
      else if (evt.type === 'error' || evt.type === 'reconnect') setStatus('offline');
      else if (evt.type === 'message' && evt.data) {
        const m = evt.data as ChMessage;
        setMsgs((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      }
    });
    void window.beatrice.ch.startStream().catch(() => setStatus('offline'));

    return () => {
      off();
      void window.beatrice.ch.stopStream().catch(() => {});
    };
  }, []);

  // 贴底时才自动滚（避免打断向上翻历史）
  useEffect(() => {
    if (atBottom) bottom.current?.scrollIntoView({ block: 'end' });
  }, [msgs.length, atBottom]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
  };

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await window.beatrice.ch.send(body);
      setText('');
      await loadMsgs();
      setAtBottom(true);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const imgSrc = (m: ChMessage) => {
    const p = m.payload as { url?: string } | null;
    const url = p && p.url ? String(p.url) : '';
    if (!url) return '';
    return /^https?:\/\//i.test(url) ? url : `${siteBase}${url}`;
  };

  const pickImage = async () => {
    setImgBusy(true);
    try {
      const r = await window.beatrice.ch.pickImage();
      if ('canceled' in r) return;
      await loadMsgs();
      setAtBottom(true);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    } finally {
      setImgBusy(false);
    }
  };

  const pasteImage = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    if (file.size > 2 * 1024 * 1024) return toast('图片最大 2 MB', 'bad');
    setImgBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
      await window.beatrice.ch.sendImageData(b64, file.type);
      await loadMsgs();
      setAtBottom(true);
    } catch (err) {
      toast(String((err as Error).message || err), 'bad');
    } finally {
      setImgBusy(false);
    }
  };
  const muted = (info?.me?.mutedMs ?? 0) > 0;
  const mutedMin = muted ? Math.ceil((info?.me?.mutedMs ?? 0) / 60000) : 0;

  // 分组渲染：日期分隔 + 时间气泡
  const rows: React.ReactNode[] = [];
  let lastDay = '';
  let lastTs = 0;
  msgs.forEach((m) => {
    const day = dayLabel(m.createdAt);
    if (day !== lastDay) {
      lastDay = day;
      rows.push(
        <div key={`d-${m.id}`} className="chq-day">
          {day}
        </div>,
      );
    } else if (m.createdAt - lastTs > 5 * 60 * 1000) {
      rows.push(
        <div key={`t-${m.id}`} className="chq-day">
          {fmtTime(m.createdAt)}
        </div>,
      );
    }
    lastTs = m.createdAt;
    const mine = m.sender.id === meId;
    rows.push(
      <div key={m.id} className={`chq-row${mine ? ' mine' : ''}`}>
        <span className="chq-ava" title={m.sender.name}>
          {m.sender.name.slice(0, 1)}
        </span>
        <div className="chq-cols">
          <div className="chq-meta">
            {!mine && <span className="chq-name">{m.sender.name}</span>}
            {m.sender.official && <span className="chq-tag">官方</span>}
            <span className="chq-time">{fmtTime(m.createdAt)}</span>
          </div>
          {m.type === 'image' ? (
            <button className="chq-img" onClick={() => setPreview(imgSrc(m))} title="点击放大">
              <img src={imgSrc(m)} alt="表情" loading="lazy" />
            </button>
          ) : (
            <div className="chq-bub">{m.content}</div>
          )}
        </div>
      </div>,
    );
  });

  return (
    <div className={`chq${showSide ? '' : ' narrow'}`}>
      <section className="chq-main">
        <header className="chq-head">
          <div className="chq-title">
            {info?.group.name || '公共频道'}
            <span className="chq-count">{info?.group.memberCount ?? 0} 人</span>
          </div>
          <div className="chq-notice" title={info?.group.notice || ''}>
            {info?.group.notice || '欢迎交流'}
          </div>
          <div className="chq-tools">
            <span className={`chq-dot ${status}`} title={status === 'online' ? '已连接' : status === 'offline' ? '连接断开，重试中' : '连接中'} />
            <button className="btn sm ghost" onClick={() => setShowSide((v) => !v)} title="成员列表">
              <Users size={13} /> 成员
            </button>
          </div>
        </header>

        <div className="chq-scroll" ref={scroller} onScroll={onScroll}>
          {msgs.length === 0 ? (
            <div className="chq-empty">还没有消息，先打个招呼吧。</div>
          ) : (
            rows
          )}
          <div ref={bottom} />
        </div>

        <div className="chq-input">
          <textarea
            onPaste={pasteImage}
            className="chq-ta"
            placeholder={muted ? `你已被禁言，剩余约 ${mutedMin} 分钟` : '输入消息，回车发送（Shift+回车换行）'}
            value={text}
            maxLength={1000}
            disabled={muted}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="chq-actions">
            <button
              className="btn sm ghost"
              onClick={pickImage}
              disabled={imgBusy || muted}
              title="发送表情包 / 图片（也可直接 Ctrl+V 粘贴）"
            >
              <ImageIcon size={13} /> {imgBusy ? '上传中…' : '表情'}
            </button>
            <span className="chq-hint">{text.length}/1000</span>
            <button className="btn" onClick={send} disabled={busy || muted || !text.trim()}>
              <Send size={13} /> 发送
            </button>
          </div>
        </div>
      </section>

      {showSide && (
        <aside className="chq-side">
          <div className="chq-side-head">
            群成员 <span className="chq-count">{info?.members.length ?? 0}</span>
          </div>
          <div className="chq-side-list">
            {(info?.members || []).map((m) => (
              <div key={m.id} className="chq-side-item">
                <span className="chq-ava sm">{m.name.slice(0, 1)}</span>
                <span className="grow ellipsis">{m.name}</span>
                {m.official && <span className="chq-tag">官方</span>}
                {m.mutedUntil ? <span className="chq-muted">禁言</span> : null}
              </div>
            ))}
          </div>
        </aside>
      )}

      {preview && (
        <div className="chq-light" onClick={() => setPreview('')} role="button" title="点击关闭">
          <img src={preview} alt="预览" onClick={(e) => e.stopPropagation()} />
          <button className="chq-light-x" onClick={() => setPreview('')}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}