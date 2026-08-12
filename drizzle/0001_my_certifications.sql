CREATE TABLE IF NOT EXISTS my_certifications (
  id TEXT PRIMARY KEY,
  certification_date TEXT NOT NULL,
  project TEXT NOT NULL,
  step INTEGER NOT NULL,
  title TEXT NOT NULL,
  post_content TEXT NOT NULL DEFAULT '',
  learning TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS my_certification_images (
  id TEXT PRIMARY KEY,
  certification_id TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  caption TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (certification_id) REFERENCES my_certifications(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_my_certifications_project_step
  ON my_certifications(project, step);
CREATE INDEX IF NOT EXISTS idx_my_certification_images_certification
  ON my_certification_images(certification_id, sort_order);
PRAGMA optimize;
