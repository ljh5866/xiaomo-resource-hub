import { useState } from 'react';
import { AlertTriangle, Info, Megaphone, ShieldAlert, X } from 'lucide-react';
import type { Announcement } from '../types';

const LEVEL: Record<
  string,
  { icon: typeof Info; color: string; label: string }
> = {
  info: { icon: Info, color: 'var(--jade)', label: '公告' },
  warn: { icon: AlertTriangle, color: 'var(--amber, #e9b44c)', label: '注意' },
  important: { icon: ShieldAlert, color: 'var(--danger)', label: '重要' },
};

export default function AnnouncementDialog({
  items,
  onClose,
}: {
  items: Announcement[];
  onClose: (ids: number[]) => void;
}) {
  const [i, setI] = useState(0);
  const cur = items[i];
  if (!cur) return null;

  const meta = LEVEL[cur.level] || LEVEL.info;
  const Icon = meta.icon;

  function done() {
    onClose(items.map((x) => x.id));
  }

  return (
    <div className="modal-mask" style={{ zIndex: 70 }}>
      <div className="modal" style={{ width: 560 }} onClick={(e) => e.stopPropagation()}>
        <button className="detail-close" onClick={done} title="关闭">
          <X size={16} />
        </button>

        <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <Icon size={20} style={{ color: meta.color, marginTop: 2, flex: 'none' }} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8, marginBottom: 2 }}>
              <span
                className="tag"
                style={{ borderColor: meta.color, color: meta.color }}
              >
                {meta.label}
              </span>
              {cur.pinned && <span className="tag">置顶</span>}
              {items.length > 1 && (
                <span className="small muted mono">
                  {i + 1} / {items.length}
                </span>
              )}
            </div>
            <div style={{ fontSize: 17, fontWeight: 600 }}>{cur.title}</div>
          </div>
        </div>

        <div
          className="modal-body"
          style={{
            marginTop: 14,
            maxHeight: 320,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.85,
            fontSize: 13.5,
          }}
        >
          {cur.body}
        </div>

        <div className="modal-foot" style={{ justifyContent: 'space-between', marginTop: 16 }}>
          <span className="small muted mono">
            {new Date(cur.updatedAt * 1000).toLocaleDateString('zh-CN')}
          </span>
          <div className="row" style={{ gap: 8 }}>
            {i > 0 && (
              <button className="btn sm ghost" onClick={() => setI((v) => v - 1)}>
                上一条
              </button>
            )}
            {i < items.length - 1 ? (
              <button className="btn primary" onClick={() => setI((v) => v + 1)}>
                下一条
              </button>
            ) : (
              <button className="btn primary" onClick={done}>
                <Megaphone size={14} /> 我知道了
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
