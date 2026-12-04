export default function ReaderApp() {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        gap: 10,
        fontFamily: 'system-ui, sans-serif',
        color: '#666',
      }}
    >
      <div style={{ fontSize: 16, fontWeight: 600 }}>阅读器重做中</div>
      <div style={{ fontSize: 13 }}>书库模块重新上线后，这里会打开所选书籍。</div>
    </div>
  );
}
