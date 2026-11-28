import { unlocks, type Profile, type SortieEarnings, type Unlock } from '../shared/progression.ts';

export interface Award {
  id: string;
  profiles: string[];
  earnings: SortieEarnings;
}

interface ProfileDatabase {
  exec(sql: string, ...args: (string | number)[]): Record<string, unknown>[];
  transaction<T>(write: () => T): T;
}

export class Profiles {
  private readonly db: ProfileDatabase;

  constructor(db: ProfileDatabase) {
    this.db = db;
    db.exec('CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, owned TEXT NOT NULL DEFAULT \'[]\')');
    db.exec('CREATE TABLE IF NOT EXISTS sortie_awards (id TEXT PRIMARY KEY)');
  }

  create(id: string): Profile {
    this.db.exec('INSERT INTO profiles (id) VALUES (?)', id);
    return { balance: 0, owned: [] };
  }

  get(id: string): Profile | undefined {
    const [row] = this.db.exec('SELECT balance, owned FROM profiles WHERE id = ?', id);
    if (!row) return undefined;
    const owned: unknown[] = JSON.parse(String(row.owned));
    return {
      balance: Number(row.balance),
      owned: owned.filter((value): value is Unlock => typeof value === 'string' && Object.hasOwn(unlocks, value)),
    };
  }

  purchase(id: string, unlock: Unlock): Profile | undefined {
    return this.db.transaction(() => {
      const profile = this.get(id);
      if (!profile || profile.owned.includes(unlock)) return profile;
      const { cost } = unlocks[unlock];
      if (profile.balance < cost) return undefined;
      profile.balance -= cost;
      profile.owned.push(unlock);
      this.db.exec('UPDATE profiles SET balance = ?, owned = ? WHERE id = ?', profile.balance, JSON.stringify(profile.owned), id);
      return profile;
    });
  }

  award(batch: readonly Award[]) {
    const changed = new Set<string>();
    return this.db.transaction(() => {
      for (const { id, profiles, earnings } of batch) {
        const inserted = this.db.exec('INSERT OR IGNORE INTO sortie_awards VALUES (?) RETURNING id', id);
        if (!inserted.length) continue;
        const amount = earnings.targets + earnings.objectives + earnings.completion;
        for (const profile of profiles) {
          this.db.exec('UPDATE profiles SET balance = balance + ? WHERE id = ?', amount, profile);
          changed.add(profile);
        }
      }
      return new Map([...changed].map((id) => [id, this.get(id)!]));
    });
  }
}

export async function profileId(code: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return Array.from(hash, (value) => value.toString(16).padStart(2, '0')).join('');
}
