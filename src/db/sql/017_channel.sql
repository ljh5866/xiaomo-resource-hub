-- 频道模块（社区 + 单公共群聊）V1.0
-- 说明：id 自增即顺序号，SSE 用 Last-Event-ID 直接补拉；删除一律软删。

CREATE TABLE IF NOT EXISTS channel_posts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id     INTEGER NOT NULL,
  author_type   TEXT NOT NULL DEFAULT 'user',   -- user | official
  title         TEXT,
  content       TEXT NOT NULL,
  cover_url     TEXT,
  is_top        INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'normal', -- normal | deleted | pending_review
  like_count    INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channel_posts_feed ON channel_posts(status, is_top DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_channel_posts_author ON channel_posts(author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS channel_post_likes (
  post_id    INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS channel_comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id    INTEGER NOT NULL,
  author_id  INTEGER NOT NULL,
  content    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'normal',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channel_comments_post ON channel_comments(post_id, id ASC);

-- 单公共群聊：group_id 固定 'public'
CREATE TABLE IF NOT EXISTS channel_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id   TEXT NOT NULL DEFAULT 'public',
  sender_id  INTEGER NOT NULL,
  type       TEXT NOT NULL DEFAULT 'text',      -- text（image/file/video 预留）
  content    TEXT NOT NULL,
  payload    TEXT,                              -- JSON 预留
  status     TEXT NOT NULL DEFAULT 'normal',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channel_msg_seq ON channel_messages(group_id, id DESC);

CREATE TABLE IF NOT EXISTS channel_members (
  group_id    TEXT NOT NULL,
  user_id     INTEGER NOT NULL,
  role        TEXT NOT NULL DEFAULT 'member',   -- member | official | admin
  muted_until INTEGER,
  joined_at   INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

-- 群配置（单行）
CREATE TABLE IF NOT EXISTS channel_group (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  name       TEXT NOT NULL DEFAULT '碧翠丝公共频道',
  notice     TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO channel_group (id, name, notice, updated_at)
VALUES (1, '碧翠丝公共频道', '欢迎来到公共频道，友善交流。', 0);

-- 官方账号标记（频道里显示「官方」）
ALTER TABLE users ADD COLUMN is_official INTEGER NOT NULL DEFAULT 0;
