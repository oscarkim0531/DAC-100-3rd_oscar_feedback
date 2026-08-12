export const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS certifications (
    id TEXT PRIMARY KEY,
    mentee_id TEXT NOT NULL,
    mentee_nickname TEXT NOT NULL,
    mentee_role TEXT NOT NULL DEFAULT '',
    mentee_goal TEXT NOT NULL DEFAULT '',
    mentee_concern TEXT NOT NULL DEFAULT '',
    mentee_intro TEXT NOT NULL DEFAULT '',
    certification_date TEXT NOT NULL,
    project TEXT NOT NULL,
    step INTEGER NOT NULL,
    title TEXT NOT NULL,
    source_link TEXT NOT NULL DEFAULT '',
    post_content TEXT NOT NULL DEFAULT '',
    mentee_question TEXT NOT NULL DEFAULT '',
    mentor_direction TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS certification_images (
    id TEXT PRIMARY KEY,
    certification_id TEXT NOT NULL,
    storage_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    caption TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (certification_id) REFERENCES certifications(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS feedbacks (
    id TEXT PRIMARY KEY,
    certification_id TEXT NOT NULL UNIQUE,
    mentee_id TEXT NOT NULL,
    project TEXT NOT NULL,
    step INTEGER NOT NULL,
    praise TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    next_action TEXT NOT NULL DEFAULT '',
    encouragement TEXT NOT NULL DEFAULT '',
    final_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (certification_id) REFERENCES certifications(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_certifications_date_nickname
    ON certifications(certification_date, mentee_nickname)`,
  `CREATE INDEX IF NOT EXISTS idx_certifications_project_step
    ON certifications(project, step)`,
  `CREATE INDEX IF NOT EXISTS idx_certification_images_certification
    ON certification_images(certification_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_feedbacks_certification
    ON feedbacks(certification_id)`,
  `CREATE TABLE IF NOT EXISTS my_certifications (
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
  )`,
  `CREATE TABLE IF NOT EXISTS my_certification_images (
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
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_my_certifications_project_step
    ON my_certifications(project, step)`,
  `CREATE INDEX IF NOT EXISTS idx_my_certification_images_certification
    ON my_certification_images(certification_id, sort_order)`,
] as const;
