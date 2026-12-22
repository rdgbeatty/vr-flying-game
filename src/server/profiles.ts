import { items, type Item, type Profile } from '../shared/progression.ts';
import type { RewardKind } from '../shared/rewards.ts';
import { activities, type Activity } from '../shared/missions/catalog.ts';

/** One payment to one profile. The id is globally unique and pays at most once, ever. */
export interface Award {
  id: string;
  profile: string;
  kind: RewardKind;
  credits: number;
  /** A completed run: records the mission as completed and keeps the best time, whether or not the award pays. */
  cleared?: { mission: Activity; seconds: number };
  /** The challenge this pays for, kept in the profile's list. */
  challenge?: string;
}

interface ProfileDatabase {
  exec(sql: string, ...args: (string | number)[]): Record<string, unknown>[];
  transaction<T>(write: () => T): T;
}

/**
 * Bumping the schema erases every saved profile. Version 2 (ADR 31) started progression over when missions began
 * opening by completion rather than purchase. Version 3 (ADR 64) starts over with the shop's items and prices.
 */
const SCHEMA = 3;

export class Profiles {
  private readonly db: ProfileDatabase;
  private readonly startingCredits: number;

  /** `startingCredits` is for local tests: a hosted profile starts with none. */
  constructor(db: ProfileDatabase, startingCredits = 0) {
    this.db = db;
    this.startingCredits = startingCredits;
    db.transaction(() => {
      db.exec('CREATE TABLE IF NOT EXISTS profile_schema (version INTEGER NOT NULL)');
      const [row] = db.exec('SELECT version FROM profile_schema');
      // Added within version 3, so a profile from before it keeps everything it has.
      db.exec('CREATE TABLE IF NOT EXISTS challenges (profile TEXT NOT NULL, challenge TEXT NOT NULL, PRIMARY KEY (profile, challenge))');
      if (Number(row?.version) === SCHEMA) return;
      for (const table of ['profiles', 'sortie_awards', 'awards', 'cleared']) db.exec(`DROP TABLE IF EXISTS ${table}`);
      db.exec('CREATE TABLE profiles (id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, owned TEXT NOT NULL DEFAULT \'[]\')');
      db.exec('CREATE TABLE awards (id TEXT PRIMARY KEY)');
      db.exec('DELETE FROM challenges');
      db.exec('CREATE TABLE cleared (profile TEXT NOT NULL, mission TEXT NOT NULL, best REAL NOT NULL, PRIMARY KEY (profile, mission))');
      db.exec('DELETE FROM profile_schema');
      db.exec('INSERT INTO profile_schema (version) VALUES (?)', SCHEMA);
    });
  }

  create(id: string): Profile {
    this.db.exec('INSERT INTO profiles (id, balance) VALUES (?, ?)', id, this.startingCredits);
    return { balance: this.startingCredits, owned: [], cleared: {} };
  }

  get(id: string): Profile | undefined {
    const [row] = this.db.exec('SELECT balance, owned FROM profiles WHERE id = ?', id);
    if (!row) return undefined;
    const owned: unknown[] = JSON.parse(String(row.owned));
    const cleared: Profile['cleared'] = {};
    for (const { mission, best } of this.db.exec('SELECT mission, best FROM cleared WHERE profile = ?', id)) {
      if (activities.some((entry) => entry === mission)) cleared[mission as Activity] = Number(best);
    }
    const challenges = this.db.exec('SELECT challenge FROM challenges WHERE profile = ?', id).map((entry) => String(entry.challenge));
    return {
      balance: Number(row.balance),
      owned: owned.filter((value): value is Item => typeof value === 'string' && Object.hasOwn(items, value)),
      cleared,
      ...(challenges.length ? { challenges } : {}),
    };
  }

  purchase(id: string, item: Item): Profile | undefined {
    return this.db.transaction(() => {
      const profile = this.get(id);
      if (!profile || profile.owned.includes(item)) return profile;
      const { cost } = items[item];
      if (profile.balance < cost) return undefined;
      profile.balance -= cost;
      profile.owned.push(item);
      this.db.exec('UPDATE profiles SET balance = ?, owned = ? WHERE id = ?', profile.balance, JSON.stringify(profile.owned), id);
      return profile;
    });
  }

  /** Saves a batch of awards. Returns the awards that paid, and every profile that changed. */
  award(batch: readonly Award[]) {
    const changed = new Set<string>();
    const paid: Award[] = [];
    return this.db.transaction(() => {
      for (const award of batch) {
        const { id, profile, credits, cleared, challenge } = award;
        if (cleared) {
          this.db.exec('INSERT INTO cleared (profile, mission, best) VALUES (?, ?, ?) ' +
            'ON CONFLICT (profile, mission) DO UPDATE SET best = MIN(best, excluded.best)', profile, cleared.mission, cleared.seconds);
          changed.add(profile);
        }
        if (challenge) this.db.exec('INSERT OR IGNORE INTO challenges VALUES (?, ?)', profile, challenge);
        if (!this.db.exec('INSERT OR IGNORE INTO awards VALUES (?) RETURNING id', id).length) continue;
        paid.push(award);
        if (!credits) continue;
        this.db.exec('UPDATE profiles SET balance = balance + ? WHERE id = ?', credits, profile);
        changed.add(profile);
      }
      return { paid, profiles: new Map([...changed].map((id) => [id, this.get(id)!])) };
    });
  }
}

export async function profileId(code: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return Array.from(hash, (value) => value.toString(16).padStart(2, '0')).join('');
}
