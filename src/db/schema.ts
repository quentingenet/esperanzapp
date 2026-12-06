import type { SQLiteDBConnection } from "@capacitor-community/sqlite";
import { logError } from "@/utils/logger";
import { legacyThresholdFromTakenCount } from "@/utils/positiveStreak";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name       TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS onboarding (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habits (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  label      TEXT NOT NULL,
  icon       TEXT NOT NULL,
  color      TEXT NOT NULL,
  bg_color   TEXT NOT NULL,
  start_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  habit_id   INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK(event_type IN ('start', 'relapse')),
  event_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS treatments (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  label            TEXT NOT NULL,
  frequency        TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly')),
  reminder_time    TEXT NOT NULL DEFAULT '08:00',
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_day     INTEGER DEFAULT NULL
    CHECK(
      (frequency = 'daily'   AND reminder_day IS NULL)
      OR (frequency = 'weekly'  AND reminder_day BETWEEN 0 AND 6)
      OR (frequency = 'monthly' AND (reminder_day = 0 OR reminder_day BETWEEN 1 AND 28))
    ),
  created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS treatment_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  treatment_id INTEGER NOT NULL REFERENCES treatments(id) ON DELETE CASCADE,
  scheduled_at TEXT NOT NULL,
  status       TEXT NOT NULL CHECK(status IN ('taken', 'missed', 'pending'))
);

CREATE TABLE IF NOT EXISTS positive_habits (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  label            TEXT NOT NULL,
  icon             TEXT NOT NULL,
  color            TEXT NOT NULL,
  bg_color         TEXT NOT NULL,
  frequency        TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly')),
  reminder_time    TEXT NOT NULL DEFAULT '08:00',
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_day     INTEGER DEFAULT NULL
    CHECK(
      (frequency = 'daily'   AND reminder_day IS NULL)
      OR (frequency = 'weekly'  AND reminder_day BETWEEN 0 AND 6)
      OR (frequency = 'monthly' AND (reminder_day = 0 OR reminder_day BETWEEN 1 AND 28))
    ),
  created_at       TEXT NOT NULL,
  sort_index       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS positive_habit_logs (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  positive_habit_id INTEGER NOT NULL REFERENCES positive_habits(id) ON DELETE CASCADE,
  scheduled_at      TEXT NOT NULL,
  status            TEXT NOT NULL CHECK(status IN ('taken', 'missed', 'pending'))
);

CREATE TABLE IF NOT EXISTS positive_habit_milestone_notifications (
  positive_habit_id INTEGER NOT NULL REFERENCES positive_habits(id) ON DELETE CASCADE,
  threshold         INTEGER NOT NULL,
  PRIMARY KEY (positive_habit_id, threshold)
);

CREATE TABLE IF NOT EXISTS habit_notes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  habit_id   INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  text       TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (habit_id, date)
);

CREATE TABLE IF NOT EXISTS positive_habit_notes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  positive_habit_id INTEGER NOT NULL REFERENCES positive_habits(id) ON DELETE CASCADE,
  date              TEXT NOT NULL,
  text              TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 500),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (positive_habit_id, date)
);

CREATE TABLE IF NOT EXISTS custom_tags (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK(kind IN ('trigger', 'motivation', 'obstacle')),
  label      TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 30),
  label_key  TEXT NOT NULL,
  archived   INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (kind, label_key)
);

CREATE TABLE IF NOT EXISTS relapse_triggers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  relapse_id    INTEGER NOT NULL REFERENCES habit_logs(id) ON DELETE CASCADE,
  preset_code   TEXT,
  custom_tag_id INTEGER REFERENCES custom_tags(id),
  CHECK ((preset_code IS NULL) <> (custom_tag_id IS NULL)),
  UNIQUE (relapse_id, preset_code),
  UNIQUE (relapse_id, custom_tag_id)
);

CREATE TABLE IF NOT EXISTS positive_habit_motivations (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  positive_habit_log_id INTEGER NOT NULL REFERENCES positive_habit_logs(id) ON DELETE CASCADE,
  preset_code           TEXT,
  custom_tag_id         INTEGER REFERENCES custom_tags(id),
  CHECK ((preset_code IS NULL) <> (custom_tag_id IS NULL)),
  UNIQUE (positive_habit_log_id, preset_code),
  UNIQUE (positive_habit_log_id, custom_tag_id)
);

CREATE TABLE IF NOT EXISTS positive_habit_obstacles (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  positive_habit_log_id INTEGER NOT NULL REFERENCES positive_habit_logs(id) ON DELETE CASCADE,
  preset_code           TEXT,
  custom_tag_id         INTEGER REFERENCES custom_tags(id),
  CHECK ((preset_code IS NULL) <> (custom_tag_id IS NULL)),
  UNIQUE (positive_habit_log_id, preset_code),
  UNIQUE (positive_habit_log_id, custom_tag_id)
);
`;

async function isApplied(db: SQLiteDBConnection, name: string): Promise<boolean> {
  const result = await db.query("SELECT 1 FROM schema_migrations WHERE name = ?", [name]);
  return (result.values ?? []).length > 0;
}

async function markApplied(db: SQLiteDBConnection, name: string): Promise<void> {
  await db.run("INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)", [
    name,
    new Date().toISOString(),
  ]);
}

// Guard against SQLCipher versions that throw on CREATE INDEX even with IF NOT EXISTS
// when the index already exists. On pre-C7 installs the index was created by the old
// schema code (which had a catch-all try/catch), so we check sqlite_master first.
async function indexExists(db: SQLiteDBConnection, indexName: string): Promise<boolean> {
  const result = await db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?", [
    indexName,
  ]);
  return (result.values ?? []).length > 0;
}

async function columnExists(
  db: SQLiteDBConnection,
  table: string,
  column: string,
): Promise<boolean> {
  const result = await db.query(`PRAGMA table_info(${table})`);
  return ((result.values ?? []) as { name: string }[]).some((col) => col.name === column);
}

export async function runSchema(db: SQLiteDBConnection): Promise<void> {
  await db.execute(SCHEMA);

  // Deduplicate treatment_logs before enforcing the unique index.
  // Rule: keep the entry with the best status (taken > missed > pending), then the
  // newest row (highest id) when statuses are equal. The imported entry always wins
  // over the existing one because imports use clearAllData first (replace mode).
  if (!(await isApplied(db, "dedup_treatment_logs_v2"))) {
    if (!(await indexExists(db, "idx_treatment_logs_unique"))) {
      // Fresh install or pre-index install: run dedup then create the index.
      // If the index already exists, duplicates were already cleaned by the old schema.
      await db.execute(`
        DELETE FROM treatment_logs
        WHERE id NOT IN (
          SELECT id FROM treatment_logs tl
          WHERE NOT EXISTS (
            SELECT 1 FROM treatment_logs t2
            WHERE t2.treatment_id = tl.treatment_id
              AND t2.scheduled_at = tl.scheduled_at
              AND (
                CASE t2.status WHEN 'taken' THEN 0 WHEN 'missed' THEN 1 ELSE 2 END <
                CASE tl.status WHEN 'taken' THEN 0 WHEN 'missed' THEN 1 ELSE 2 END
                OR (t2.status = tl.status AND t2.id > tl.id)
              )
          )
        )
      `);
      await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_treatment_logs_unique ON treatment_logs(treatment_id, scheduled_at)",
      );
    }
    await markApplied(db, "dedup_treatment_logs_v2");
  }

  if (!(await isApplied(db, "idx_habit_logs_habit_id"))) {
    if (!(await indexExists(db, "idx_habit_logs_habit_id"))) {
      await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_id ON habit_logs(habit_id)",
      );
    }
    await markApplied(db, "idx_habit_logs_habit_id");
  }

  if (!(await isApplied(db, "idx_treatment_logs_scheduled_at"))) {
    if (!(await indexExists(db, "idx_treatment_logs_scheduled_at"))) {
      await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_treatment_logs_scheduled_at ON treatment_logs(scheduled_at)",
      );
    }
    await markApplied(db, "idx_treatment_logs_scheduled_at");
  }

  // Same SQLCipher-quirk guard as the treatment_logs indexes above: these tables are new
  // in this release, but runSchema() re-executes on every app start, so by the second
  // launch the index already exists and must go through the same isApplied/indexExists
  // gate rather than living in the unconditional SCHEMA string.
  if (!(await isApplied(db, "idx_positive_habit_logs_unique"))) {
    if (!(await indexExists(db, "idx_positive_habit_logs_unique"))) {
      await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_positive_habit_logs_unique ON positive_habit_logs(positive_habit_id, scheduled_at)",
      );
    }
    await markApplied(db, "idx_positive_habit_logs_unique");
  }

  if (!(await isApplied(db, "idx_positive_habit_logs_scheduled_at"))) {
    if (!(await indexExists(db, "idx_positive_habit_logs_scheduled_at"))) {
      await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_positive_habit_logs_scheduled_at ON positive_habit_logs(scheduled_at)",
      );
    }
    await markApplied(db, "idx_positive_habit_logs_scheduled_at");
  }

  if (!(await isApplied(db, "sort_index_habits"))) {
    if (!(await columnExists(db, "habits", "sort_index"))) {
      await db.execute("ALTER TABLE habits ADD COLUMN sort_index INTEGER NOT NULL DEFAULT 0");
    }
    await markApplied(db, "sort_index_habits");
  }

  if (!(await isApplied(db, "sort_index_treatments"))) {
    if (!(await columnExists(db, "treatments", "sort_index"))) {
      await db.execute("ALTER TABLE treatments ADD COLUMN sort_index INTEGER NOT NULL DEFAULT 0");
    }
    await markApplied(db, "sort_index_treatments");
  }

  // Distinguishes habits/positive habits created from a preset catalog entry (label is a
  // fixed translation, not renamable) from ones the user typed themselves (renamable).
  // Defaults to 1 (custom) so pre-existing rows — for which we cannot know their origin —
  // stay renamable rather than being retroactively locked.
  if (!(await isApplied(db, "is_custom_habits"))) {
    if (!(await columnExists(db, "habits", "is_custom"))) {
      await db.execute("ALTER TABLE habits ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 1");
    }
    await markApplied(db, "is_custom_habits");
  }

  if (!(await isApplied(db, "is_custom_positive_habits"))) {
    if (!(await columnExists(db, "positive_habits", "is_custom"))) {
      await db.execute(
        "ALTER TABLE positive_habits ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 1",
      );
    }
    await markApplied(db, "is_custom_positive_habits");
  }

  // v1.5.3: positive-habit milestones switched from cumulative completions to consecutive
  // successes. Freeze, once, the level each existing habit had reached under the old rules so
  // an upgrade never takes a badge back. Habits created afterwards keep the default 0.
  if (!(await isApplied(db, "legacy_unlocked_threshold_positive_habits"))) {
    if (!(await columnExists(db, "positive_habits", "legacy_unlocked_threshold"))) {
      await db.execute(
        "ALTER TABLE positive_habits ADD COLUMN legacy_unlocked_threshold INTEGER NOT NULL DEFAULT 0",
      );
    }
    const counts = await db.query(
      "SELECT positive_habit_id AS id, COUNT(*) AS count FROM positive_habit_logs WHERE status = 'taken' GROUP BY positive_habit_id",
    );
    for (const row of (counts.values ?? []) as { id: number; count: number }[]) {
      await db.run(
        "UPDATE positive_habits SET legacy_unlocked_threshold = ? WHERE id = ?",
        [legacyThresholdFromTakenCount(row.count), row.id],
        false,
      );
    }
    await markApplied(db, "legacy_unlocked_threshold_positive_habits");
  }

  if (!(await isApplied(db, "treatments_reminder_day_check"))) {
    // Recovery: if a previous run failed after DROP treatments but rollbackTransaction also failed,
    // treatments was recreated empty by SCHEMA on this startup. Restore from the snapshot.
    const backupExists = await db
      .query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='treatments_backup'")
      .catch(() => ({ values: [] as unknown[] }));
    if ((backupExists.values ?? []).length > 0) {
      const restored = await db
        .execute(
          `
        INSERT OR IGNORE INTO treatments
          (id, label, frequency, reminder_time, reminder_enabled, reminder_day, created_at, sort_index)
        SELECT id, label, frequency, reminder_time, reminder_enabled, reminder_day, created_at, sort_index
        FROM treatments_backup
      `,
        )
        .then(() => true)
        .catch((e: unknown) => {
          logError("schema.migration.treatments_reminder_day_check.restore", e);
          return false;
        });
      // Only discard the snapshot once its data has actually been restored - on failure, keep
      // it around rather than silently destroying the last recoverable copy of the user's data.
      if (restored) {
        await db.execute("DROP TABLE IF EXISTS treatments_backup").catch((e: unknown) => {
          logError("schema.migration.treatments_reminder_day_check.dropBackup", e);
        });
      }
    }

    // Clean up any leftover table from a previous interrupted run before starting.
    await db.execute("DROP TABLE IF EXISTS treatments_new");
    // Snapshot current data so a failed rollback can be recovered on the next startup.
    await db.execute("CREATE TABLE treatments_backup AS SELECT * FROM treatments");
    // PRAGMA foreign_keys must be set outside a transaction in SQLite.
    await db.execute("PRAGMA foreign_keys = OFF");
    await db.beginTransaction();
    try {
      await db.execute(
        `
        CREATE TABLE treatments_new (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          label            TEXT NOT NULL,
          frequency        TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly')),
          reminder_time    TEXT NOT NULL DEFAULT '08:00',
          reminder_enabled INTEGER NOT NULL DEFAULT 1,
          reminder_day     INTEGER DEFAULT NULL
            CHECK(
              (frequency = 'daily'   AND reminder_day IS NULL)
              OR (frequency = 'weekly'  AND reminder_day BETWEEN 0 AND 6)
              OR (frequency = 'monthly' AND (reminder_day = 0 OR reminder_day BETWEEN 1 AND 28))
            ),
          created_at       TEXT NOT NULL,
          sort_index       INTEGER NOT NULL DEFAULT 0
        )
      `,
        false,
      );
      await db.execute(
        `
        INSERT INTO treatments_new (id, label, frequency, reminder_time, reminder_enabled, reminder_day, created_at, sort_index)
        SELECT
          id, label, frequency, reminder_time, reminder_enabled,
          CASE frequency
            WHEN 'daily'   THEN NULL
            WHEN 'weekly'  THEN CASE WHEN reminder_day BETWEEN 0 AND 6 THEN reminder_day ELSE 1 END
            WHEN 'monthly' THEN CASE WHEN reminder_day = 0 OR reminder_day BETWEEN 1 AND 28 THEN reminder_day ELSE 1 END
            ELSE NULL
          END,
          created_at, sort_index
        FROM treatments
      `,
        false,
      );
      await db.execute("DROP TABLE treatments", false);
      await db.execute("ALTER TABLE treatments_new RENAME TO treatments", false);
      await db.run(
        "INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)",
        ["treatments_reminder_day_check", new Date().toISOString()],
        false,
      );
      await db.commitTransaction();
      // Migration succeeded — the snapshot is no longer needed.
      await db.execute("DROP TABLE IF EXISTS treatments_backup").catch(() => {});
    } catch (err) {
      await db.rollbackTransaction().catch((rollbackErr: unknown) => {
        logError("schema.migration.treatments_reminder_day_check.rollback", rollbackErr);
      });
      await db.execute("PRAGMA foreign_keys = ON");
      throw err;
    }
    await db.execute("PRAGMA foreign_keys = ON");
    const fkCheck = await db.query("PRAGMA foreign_key_check").catch(() => ({ values: [] }));
    if ((fkCheck.values ?? []).length > 0) {
      logError(
        "schema.migration.treatments_reminder_day_check.fk_check",
        new Error(
          `${String((fkCheck.values ?? []).length)} foreign key violation(s) detected after migration`,
        ),
      );
    }
  }
}
