-- 公告：后台维护，桌面端 / 网页弹窗读取
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  -- info | warn | important
  level TEXT NOT NULL DEFAULT 'info',
  -- draft | active | archived
  status TEXT NOT NULL DEFAULT 'draft',
  pinned INTEGER NOT NULL DEFAULT 0,
  starts_at INTEGER,
  ends_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_announcements_feed
  ON announcements (status, pinned DESC, created_at DESC);
