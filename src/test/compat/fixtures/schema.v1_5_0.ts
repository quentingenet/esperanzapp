// Frozen copy of the database schema of v1.5.0 (sqlite_master after runSchema on a fresh
// install), used to test the upgrade of an existing install. Do not edit: it is the past.
export const SCHEMA_V1_5_0: readonly string[] = [
  "CREATE TABLE schema_migrations (\n  name       TEXT PRIMARY KEY,\n  applied_at TEXT NOT NULL\n)",
  "CREATE TABLE onboarding (\n  key   TEXT PRIMARY KEY,\n  value TEXT NOT NULL\n)",
  "CREATE TABLE habits (\n  id         INTEGER PRIMARY KEY AUTOINCREMENT,\n  label      TEXT NOT NULL,\n  icon       TEXT NOT NULL,\n  color      TEXT NOT NULL,\n  bg_color   TEXT NOT NULL,\n  start_date TEXT NOT NULL,\n  created_at TEXT NOT NULL\n, sort_index INTEGER NOT NULL DEFAULT 0, is_custom INTEGER NOT NULL DEFAULT 1)",
  "CREATE TABLE habit_logs (\n  id         INTEGER PRIMARY KEY AUTOINCREMENT,\n  habit_id   INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,\n  event_type TEXT NOT NULL CHECK(event_type IN ('start', 'relapse')),\n  event_date TEXT NOT NULL\n)",
  "CREATE TABLE treatment_logs (\n  id           INTEGER PRIMARY KEY AUTOINCREMENT,\n  treatment_id INTEGER NOT NULL REFERENCES treatments(id) ON DELETE CASCADE,\n  scheduled_at TEXT NOT NULL,\n  status       TEXT NOT NULL CHECK(status IN ('taken', 'missed', 'pending'))\n)",
  "CREATE TABLE positive_habits (\n  id               INTEGER PRIMARY KEY AUTOINCREMENT,\n  label            TEXT NOT NULL,\n  icon             TEXT NOT NULL,\n  color            TEXT NOT NULL,\n  bg_color         TEXT NOT NULL,\n  frequency        TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly')),\n  reminder_time    TEXT NOT NULL DEFAULT '08:00',\n  reminder_enabled INTEGER NOT NULL DEFAULT 1,\n  reminder_day     INTEGER DEFAULT NULL\n    CHECK(\n      (frequency = 'daily'   AND reminder_day IS NULL)\n      OR (frequency = 'weekly'  AND reminder_day BETWEEN 0 AND 6)\n      OR (frequency = 'monthly' AND (reminder_day = 0 OR reminder_day BETWEEN 1 AND 28))\n    ),\n  created_at       TEXT NOT NULL,\n  sort_index       INTEGER NOT NULL DEFAULT 0\n, is_custom INTEGER NOT NULL DEFAULT 1)",
  "CREATE TABLE positive_habit_logs (\n  id                INTEGER PRIMARY KEY AUTOINCREMENT,\n  positive_habit_id INTEGER NOT NULL REFERENCES positive_habits(id) ON DELETE CASCADE,\n  scheduled_at      TEXT NOT NULL,\n  status            TEXT NOT NULL CHECK(status IN ('taken', 'missed', 'pending'))\n)",
  "CREATE TABLE positive_habit_milestone_notifications (\n  positive_habit_id INTEGER NOT NULL REFERENCES positive_habits(id) ON DELETE CASCADE,\n  threshold         INTEGER NOT NULL,\n  PRIMARY KEY (positive_habit_id, threshold)\n)",
  "CREATE UNIQUE INDEX idx_treatment_logs_unique ON treatment_logs(treatment_id, scheduled_at)",
  "CREATE INDEX idx_habit_logs_habit_id ON habit_logs(habit_id)",
  "CREATE INDEX idx_treatment_logs_scheduled_at ON treatment_logs(scheduled_at)",
  "CREATE UNIQUE INDEX idx_positive_habit_logs_unique ON positive_habit_logs(positive_habit_id, scheduled_at)",
  "CREATE INDEX idx_positive_habit_logs_scheduled_at ON positive_habit_logs(scheduled_at)",
  "CREATE TABLE \"treatments\" (\n          id               INTEGER PRIMARY KEY AUTOINCREMENT,\n          label            TEXT NOT NULL,\n          frequency        TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly')),\n          reminder_time    TEXT NOT NULL DEFAULT '08:00',\n          reminder_enabled INTEGER NOT NULL DEFAULT 1,\n          reminder_day     INTEGER DEFAULT NULL\n            CHECK(\n              (frequency = 'daily'   AND reminder_day IS NULL)\n              OR (frequency = 'weekly'  AND reminder_day BETWEEN 0 AND 6)\n              OR (frequency = 'monthly' AND (reminder_day = 0 OR reminder_day BETWEEN 1 AND 28))\n            ),\n          created_at       TEXT NOT NULL,\n          sort_index       INTEGER NOT NULL DEFAULT 0\n        )",
];

export const MIGRATIONS_V1_5_0: readonly string[] = [
  "dedup_treatment_logs_v2",
  "idx_habit_logs_habit_id",
  "idx_positive_habit_logs_scheduled_at",
  "idx_positive_habit_logs_unique",
  "idx_treatment_logs_scheduled_at",
  "is_custom_habits",
  "is_custom_positive_habits",
  "sort_index_habits",
  "sort_index_treatments",
  "treatments_reminder_day_check",
];
