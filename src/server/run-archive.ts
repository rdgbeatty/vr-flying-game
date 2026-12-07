import { mission, type MissionDefinition } from '../shared/missions/catalog.ts';
import { strikeObjectiveGroups } from '../shared/missions/theater/theater-strike.ts';
import { maps } from '../shared/maps.ts';
import type { RunHeader, RunSummary } from '../shared/run-stats.ts';
import { RunStats, type RunBatch } from './run-stats.ts';

export interface SqlDatabase {
  exec(sql: string, ...args: (string | number | null)[]): Record<string, unknown>[];
  transaction<T>(write: () => T): T;
}

const dayMs = 86_400_000;
const listLimit = 50;
const batchPageSize = 12;
const maxActiveRecords = 128;
const cutoff = (now: number) => now - 30 * dayMs;
export const RUN_EXPORT_PATH = '/owner/mission-runs';

function geographyFor(missionId: RunHeader['mission']) {
  const definition = mission(missionId);
  const { sites = {}, airfields = {}, objectives = {}, stages = {} } = definition.theater ?? {};
  const map = maps[definition.map];
  const service = Object.fromEntries(map.servicePoints.map(point => [point.label, {
    label: point.label, position: point.kind === 'runway' ?
      [point.runway.x, point.runway.surface, point.runway.z] : [point.x, map.terrain.heightAt(point.x, point.z), point.z],
    friendly: point.friendly,
  }]));
  return { map: map.label, sites, airfields, service, objectives, stages,
    objectiveGroups: missionId === 'theater-strike' ? strikeObjectiveGroups : {} };
}

interface StoredRun {
  header: RunHeader;
  geography?: ReturnType<typeof geographyFor>;
  summary?: RunSummary;
  status: 'active' | 'finished' | 'interrupted';
  throughMs: number;
}

export class RunStore {
  private readonly db: SqlDatabase;

  constructor(db: SqlDatabase) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS mission_runs (
      id TEXT PRIMARY KEY, mission TEXT NOT NULL, started INTEGER NOT NULL, header TEXT NOT NULL,
      summary TEXT, status TEXT NOT NULL DEFAULT 'active'
    )`);
    db.exec('CREATE INDEX IF NOT EXISTS mission_runs_started ON mission_runs (started DESC, id)');
    db.exec(`CREATE TABLE IF NOT EXISTS mission_run_batches (
      run TEXT NOT NULL REFERENCES mission_runs(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
      through_ms INTEGER NOT NULL, samples TEXT NOT NULL, events TEXT NOT NULL, PRIMARY KEY (run, seq)
    ) WITHOUT ROWID`);
  }

  interrupt() { this.db.exec("UPDATE mission_runs SET status = 'interrupted' WHERE status = 'active'"); }

  save({ header, sequence, throughMs, samples, events, summary }: RunBatch) {
    this.db.transaction(() => {
      if (sequence === 0) {
        this.db.exec('INSERT OR IGNORE INTO mission_runs (id, mission, started, header) VALUES (?, ?, ?, ?)',
          header.id, header.mission, header.startedAt, JSON.stringify({ header, geography: geographyFor(header.mission) }));
      }
      if (samples.length || events.length) {
        this.db.exec('INSERT OR IGNORE INTO mission_run_batches VALUES (?, ?, ?, ?, ?)',
          header.id, sequence, throughMs, JSON.stringify(samples), JSON.stringify(events));
      }
      if (summary) this.db.exec("UPDATE mission_runs SET summary = ?, status = 'finished' WHERE id = ?", JSON.stringify(summary), header.id);
    });
  }

  prune(now: number) {
    this.db.exec(`DELETE FROM mission_runs WHERE id IN (
      SELECT id FROM mission_runs WHERE started < ? AND status <> 'active' ORDER BY started LIMIT 10
    )`, cutoff(now));
  }

  private header(row: Record<string, unknown>): StoredRun {
    const record = JSON.parse(String(row.header)) as StoredRun | RunHeader;
    const stored = 'header' in record ? record : { header: record, geography: undefined };
    return { header: stored.header, status: row.status as StoredRun['status'],
      summary: row.summary ? JSON.parse(String(row.summary)) : undefined, throughMs: Number(row.through_ms ?? 0), geography: stored.geography };
  }

  list(since: number, before: number, activity?: string) {
    const filter = activity ? ' AND mission = ?' : '';
    return this.db.exec(`SELECT header, summary, status, (
        SELECT through_ms FROM mission_run_batches WHERE run = mission_runs.id ORDER BY seq DESC LIMIT 1
      ) AS through_ms FROM mission_runs WHERE started >= ? AND started < ?${filter} ORDER BY started DESC, id LIMIT ${listLimit}`,
    Math.max(since, cutoff(Date.now())), before, ...(activity ? [activity] : [])).map(row => {
      const { header, status, summary, throughMs } = this.header(row);
      return { header, status, summary, throughMs };
    });
  }

  read(id: string, from = 0) {
    const [row] = this.db.exec("SELECT header, summary, status FROM mission_runs WHERE id = ? AND (started >= ? OR status = 'active')",
      id, cutoff(Date.now()));
    if (!row) return undefined;
    const record = this.header(row);
    const chunks = this.db.exec(`SELECT seq, through_ms, samples, events FROM mission_run_batches
      WHERE run = ? AND seq >= ? ORDER BY seq LIMIT ${batchPageSize + 1}`, id, from);
    const batches = chunks.slice(0, batchPageSize).map(chunk => ({
      sequence: Number(chunk.seq), throughMs: Number(chunk.through_ms),
      samples: JSON.parse(String(chunk.samples)) as RunBatch['samples'],
      events: JSON.parse(String(chunk.events)) as RunBatch['events'],
    }));
    return { ...record, throughMs: batches.at(-1)?.throughMs ?? record.summary?.durationMs ?? 0,
      next: chunks.length > batchPageSize ? Number(chunks[batchPageSize].seq) : undefined,
      geography: record.geography ?? geographyFor(record.header.mission), batches };
  }
}

/** Saves one pending attempt per maintenance pass, so a slow write never repeats for every simulation step. */
export class RunArchive {
  private readonly active = new Set<RunStats>();
  private nextPrune = 0;
  private retryAt = 0;

  readonly store: RunStore;
  private readonly emit: (summary: RunSummary) => void;

  constructor(store: RunStore, emit: (summary: RunSummary) => void) {
    this.store = store;
    this.emit = emit;
    store.interrupt();
  }

  create(header: RunHeader, definition: MissionDefinition, now: number, tick: number) {
    if (this.active.size >= maxActiveRecords) return;
    const stats = new RunStats(header, definition, now, tick);
    this.active.add(stats);
    return stats;
  }

  finished(summary: RunSummary) {
    this.emit(summary);
  }

  advance(now: number) {
    if (now < this.retryAt) return;
    try {
      for (const stats of this.active) {
        const batch = stats.batch(now);
        if (!batch) continue;
        this.store.save(batch);
        stats.saved(now);
        if (batch.summary) this.active.delete(stats);
        return;
      }
      if (now >= this.nextPrune) {
        this.store.prune(Date.now());
        this.nextPrune = now + 60 * 60_000;
      }
    } catch (error) {
      this.retryAt = now + 10_000;
      console.warn('Mission run archive temporarily unavailable', error instanceof Error ? error.message : '');
    }
  }

  close(now: number) {
    for (let attempt = this.active.size; attempt > 0 && now >= this.retryAt; attempt--) this.advance(now);
  }
}

export function missionRunLog(summary: RunSummary) {
  return { event: 'mission-run', ...summary };
}

/** This route stays disabled until the owner provisions a Worker secret. */
export async function exportRuns(request: Request, secret: string | undefined, store: RunStore) {
  const headers = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET' || !secret) return new Response(null, { status: 404, headers });
  const authorization = request.headers.get('Authorization') ?? '';
  if (authorization.length > 1_024) return new Response(null, { status: 401, headers });
  const hash = (value: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [given, expected] = await Promise.all([hash(authorization), hash('Bearer ' + secret)]);
  let difference = 0;
  const givenBytes = new Uint8Array(given), expectedBytes = new Uint8Array(expected);
  for (let i = 0; i < expectedBytes.length; i++) difference |= givenBytes[i] ^ expectedBytes[i];
  if (difference) return new Response(null, { status: 401, headers });
  const { pathname, searchParams: query } = new URL(request.url);
  if (pathname === RUN_EXPORT_PATH) {
    const since = query.has('since') ? Date.parse(query.get('since')!) : cutoff(Date.now());
    const before = query.has('before') ? Date.parse(query.get('before')!) : Date.now() + 1;
    if (!Number.isFinite(since) || !Number.isFinite(before)) return new Response('Invalid date', { status: 400, headers });
    return Response.json(store.list(since, before, query.get('mission') ?? undefined), { headers });
  }
  const id = pathname.slice(RUN_EXPORT_PATH.length + 1);
  const from = Number(query.get('from') ?? 0);
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id) || !Number.isSafeInteger(from) || from < 0) {
    return new Response(null, { status: 404, headers });
  }
  const run = store.read(id, from);
  return run ? Response.json(run, { headers }) : new Response(null, { status: 404, headers });
}
