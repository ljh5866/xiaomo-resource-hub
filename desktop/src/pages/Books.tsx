import { BookOpen } from 'lucide-react';

export default function BooksPage() {
  return (
    <div className="card" style={{ padding: 48, textAlign: 'center' }}>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12, opacity: 0.5 }}>
        <BookOpen size={36} />
      </div>
      <div style={{ fontSize: 16, fontWeight: 600 }}>书库重做中</div>
      <div className="muted" style={{ marginTop: 8 }}>
        旧书库已整体移除，新方案上线后会出现在这里。
      </div>
    </div>
  );
}
