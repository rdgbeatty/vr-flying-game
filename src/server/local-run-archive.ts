import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RunSummary } from '../shared/run-stats.ts';
import { RunArchive, RunStore } from './run-archive.ts';

export function openLocalRunArchive(path: string, emit: (summary: RunSummary) => void) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 1000');
  const archive = new RunArchive(new RunStore({
    exec: (sql, ...args) => db.prepare(sql).all(...args),
    transaction(write) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = write();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  }), emit);
  return { archive, close: () => db.close() };
}
