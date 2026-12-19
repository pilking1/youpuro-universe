CREATE TABLE IF NOT EXISTS parati_reactions (
  image_id TEXT NOT NULL,
  reaction TEXT NOT NULL CHECK (reaction IN ('star', 'save')),
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (image_id, reaction, visitor_hash)
);

CREATE INDEX IF NOT EXISTS idx_parati_reactions_image
  ON parati_reactions (image_id, reaction);
