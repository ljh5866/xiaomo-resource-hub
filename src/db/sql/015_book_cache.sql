-- 书库中继缓存：只存元数据（书单 / 详情 / 目录 / 搜索），正文不进库
CREATE TABLE IF NOT EXISTS book_cache (
  key TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'linovelib',
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_book_cache_source ON book_cache (source, updated_at);
