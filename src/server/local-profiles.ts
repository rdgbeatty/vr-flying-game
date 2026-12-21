import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Profiles } from './profiles.ts';

export function openLocalProfiles(path: string, startingCredits = 0) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 2000');
  const profiles = new Profiles({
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
  }, startingCredits);
  return { profiles, close: () => db.close() };
}
