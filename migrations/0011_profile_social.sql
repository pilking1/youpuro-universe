CREATE TABLE yu_profile_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES yu_profile_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_yu_profile_comments_post ON yu_profile_comments(post_id, created_at);
CREATE TABLE yu_profile_stars (
  post_id TEXT NOT NULL REFERENCES yu_profile_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);
