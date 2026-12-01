-- 云端书库：客户端采集后上传，服务器存正文并对外提供（所有设备从服务器读）
CREATE TABLE IF NOT EXISTS lib_books (
  aid TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  press TEXT NOT NULL DEFAULT '',
  intro TEXT NOT NULL DEFAULT '',
  cover TEXT NOT NULL DEFAULT '',
  chapters INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS lib_chapters (
  aid TEXT NOT NULL,
  cid TEXT NOT NULL,
  ord INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (aid, cid)
);

CREATE INDEX IF NOT EXISTS idx_lib_books_updated ON lib_books (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_lib_chapters_aid ON lib_chapters (aid, ord);
