import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Loader2, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { BookPayload } from '../types';

type ShelfBook = {
  aid: string;
  title: string;
  author: string;
  chapters: number;
  bytes: number;
  addedAt: number;
  updatedAt?: number;
};

const fmtMB = (b: number) => (b / 1024 / 1024).toFixed(2) + ' MB';

export default function BooksPage({ toast }: { toast: (t: string, k?: 'ok' | 'bad') => void }) {
  const [shelf, setShelf] = useState<ShelfBook[]>([]);
  const [kw, setKw] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const [relay, setRelay] = useState('');
  const [relaySaved, setRelaySaved] = useState('');
  const [aid, setAid] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [adding, setAdding] = useState(false);
  const [addMsg, setAddMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const list = (await window.beatrice.books.shelf()) as ShelfBook[];
      setShelf(Array.isArray(list) ? list : []);
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    window.beatrice.books
      .configGet()
      .then((c: { relay?: string }) => {
        setRelay(c?.relay || '');
        setRelaySaved(c?.relay || '');
      })
      .catch(() => {});
  }, [load]);

  const shown = useMemo(() => {
    const q = kw.trim().toLowerCase();
    if (!q) return shelf;
    return shelf.filter((b) => `${b.title} ${b.author} ${b.aid}`.toLowerCase().includes(q));
  }, [shelf, kw]);

  async function saveRelay() {
    try {
      const c = await window.beatrice.books.configSet({ relay: relay.trim() });
      setRelaySaved(c?.relay || '');
      toast('取书地址已保存');
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  async function addBook() {
    if (!/^\d+$/.test(aid.trim())) return setAddMsg('作品号必须是数字');
    if (!relaySaved) return setAddMsg('先保存取书地址');
    setAdding(true);
    setAddMsg('正在下载并分章…');
    try {
      const r = await window.beatrice.books.add({ aid: aid.trim(), title: title.trim(), author: author.trim() });
      setAddMsg(`已添加：${r.title} · ${r.chapters} 章 · ${fmtMB(r.bytes)}`);
      setAid('');
      setTitle('');
      setAuthor('');
      await load();
    } catch (e) {
      setAddMsg(`失败：${String((e as Error).message || e)}`);
    } finally {
      setAdding(false);
    }
  }

  async function openBook(b: ShelfBook) {
    try {
      const payload: BookPayload = {
        id: b.aid,
        title: b.title,
        author: b.author,
        coverTint: '',
        tags: ['本地'],
        meta: [`作品号 ${b.aid}`, `${b.chapters} 章`],
        intro: '',
        updated: '',
        chapters: [],
        aid: b.aid,
      };
      await window.beatrice.reader.open(payload);
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  async function removeBook(b: ShelfBook) {
    if (!window.confirm(`删除《${b.title}》？本地文件会一并删除。`)) return;
    try {
      await window.beatrice.books.remove(b.aid);
      toast('已删除');
      await load();
    } catch (e) {
      toast(String((e as Error).message || e), 'bad');
    }
  }

  return (
    <>
      <div className="lib-head">
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="h1">
            <BookOpen size={18} /> 书库
          </div>
          <span className="muted">本地 {shelf.length} 本</span>
          <button className="btn sm ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} /> 刷新
          </button>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <div className="input-wrap" style={{ minWidth: 260 }}>
            <Search size={14} />
            <input placeholder="搜书名 / 作者 / 作品号" value={kw} onChange={(e) => setKw(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="muted" style={{ minWidth: 78 }}>
            取书地址
          </span>
          <input
            className="input"
            style={{ flex: 1, minWidth: 320 }}
            placeholder="https://wenku-relay-xxx.cn-shenzhen.fcapp.run"
            value={relay}
            onChange={(e) => setRelay(e.target.value)}
          />
          <button className="btn sm" onClick={() => void saveRelay()}>
            保存
          </button>
          {relaySaved ? <span className="muted">已配置 ✅</span> : <span className="muted">未配置</span>}
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <input
            className="input"
            style={{ width: 120 }}
            placeholder="作品号"
            value={aid}
            onChange={(e) => setAid(e.target.value)}
            disabled={adding}
          />
          <input
            className="input"
            style={{ width: 200 }}
            placeholder="书名"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={adding}
          />
          <input
            className="input"
            style={{ width: 150 }}
            placeholder="作者（可空）"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            disabled={adding}
          />
          <button className="btn sm primary" onClick={() => void addBook()} disabled={adding}>
            {adding ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} 添加
          </button>
          {addMsg && <span className="muted">{addMsg}</span>}
        </div>
      </div>

      {err && <div className="card" style={{ color: '#c00' }}>{err}</div>}

      {shown.length === 0 && !loading && (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <div className="muted">本地还没有书</div>
          <div className="muted" style={{ marginTop: 6 }}>
            填取书地址 + 作品号 + 书名，点「添加」即可下载到本机
          </div>
        </div>
      )}

      <div className="book-grid">
        {shown.map((b) => (
          <div className="card book-card" key={b.aid}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div className="book-title">{b.title}</div>
                <div className="muted" style={{ marginTop: 4 }}>
                  {b.author || '未知作者'}
                </div>
              </div>
              <button className="btn xs ghost" title="删除" onClick={() => void removeBook(b)}>
                <Trash2 size={13} />
              </button>
            </div>
            <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
              #{b.aid} · {b.chapters} 章 · {fmtMB(b.bytes || 0)}
            </div>
            <div style={{ marginTop: 10 }}>
              <button className="btn sm" onClick={() => void openBook(b)}>
                <BookOpen size={14} /> 阅读
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
