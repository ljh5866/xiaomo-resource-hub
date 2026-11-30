-- 桌面端版本管理：发布记录 + 最低/停用策略
CREATE TABLE IF NOT EXISTS app_releases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version TEXT NOT NULL UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  size_label TEXT,
  github_url TEXT,
  is_latest INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_release_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  min_version TEXT,
  disabled TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO app_release_config (id, min_version, disabled, updated_at)
VALUES (1, NULL, '', 0);
