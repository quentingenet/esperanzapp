/**
 * Boots the app's own database stack (client.ts, runSchema, repositories, hooks, services)
 * on a real in-memory SQLite (sql.js): only the native plugin boundary is replaced, so a test
 * exercises the same code paths as the app, through withDb / runInTransaction.
 */
import { vi } from "vitest";
import { Capacitor } from "@capacitor/core";
import { closeDatabase, initDatabase } from "@/db/client";
import { sqliteTestDb } from "@/test/setup";
import { createRealSqliteConnection, type RealSqliteConn } from "./realSqliteConnection";

// Pass an existing connection to start from a given on-disk state (e.g. an older schema).
export async function bootRealDatabase(existing?: RealSqliteConn): Promise<RealSqliteConn> {
  const conn = existing ?? (await createRealSqliteConnection());
  Object.assign(sqliteTestDb, conn);
  vi.mocked(Capacitor.getPlatform).mockReturnValue("android");
  await initDatabase();
  return conn;
}

export async function shutdownRealDatabase(): Promise<void> {
  await closeDatabase();
  vi.mocked(Capacitor.getPlatform).mockReturnValue("web");
}
