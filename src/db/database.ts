import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DB_PATH, diffDaysIso } from '../config.js';
import type {
  AggregatedDaySnapshot,
  AiInsightRecord,
  AiPainPoints,
  AppRecord,
  ChartType,
  SnapshotRecord,
  Store,
  SubGenreLabel,
} from '../types.js';

interface RawAppRow {
  store: Store;
  app_id: string;
  title: string;
  developer: string;
  release_date: string | null;
  effective_release_date: string | null;
  release_date_source: string | null;
  version: string | null;
  description: string | null;
  icon_url: string | null;
  url: string;
  bundle_id: string | null;
  matched_keywords: string;
  first_seen_at: string;
  updated_at: string;
}

interface RawAiInsightRow {
  store: Store;
  app_id: string;
  analyzed_date: string;
  sub_genre: SubGenreLabel;
  core_mechanic: string;
  praise_json: string;
  pain_points_json: string;
  opportunity: string;
  reviews_sampled: number;
}

interface RawSnapshotRow {
  snapshot_date: string;
  store: Store;
  country: string;
  app_id: string;
  chart_type: ChartType;
  rank: number | null;
  real_installs: number | null;
  ratings_count: number | null;
  score: number | null;
}

export class MarketDatabase {
  private db: Database.Database;

  constructor(dbPath: string = DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS apps (
        store TEXT NOT NULL,
        app_id TEXT NOT NULL,
        title TEXT NOT NULL,
        developer TEXT NOT NULL,
        release_date TEXT,
        description TEXT,
        icon_url TEXT,
        url TEXT NOT NULL,
        bundle_id TEXT,
        matched_keywords TEXT NOT NULL DEFAULT '[]',
        first_seen_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (store, app_id)
      );

      CREATE TABLE IF NOT EXISTS daily_snapshots (
        snapshot_date TEXT NOT NULL,
        store TEXT NOT NULL,
        country TEXT NOT NULL,
        app_id TEXT NOT NULL,
        chart_type TEXT NOT NULL,
        rank INTEGER,
        real_installs INTEGER,
        ratings_count INTEGER,
        score REAL,
        PRIMARY KEY (snapshot_date, store, country, app_id, chart_type)
      );

      CREATE TABLE IF NOT EXISTS ai_insights (
        store TEXT NOT NULL,
        app_id TEXT NOT NULL,
        analyzed_date TEXT NOT NULL,
        sub_genre TEXT NOT NULL,
        core_mechanic TEXT NOT NULL,
        praise_json TEXT NOT NULL,
        pain_points_json TEXT NOT NULL,
        opportunity TEXT NOT NULL,
        reviews_sampled INTEGER NOT NULL,
        PRIMARY KEY (store, app_id, analyzed_date)
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_lookup
        ON daily_snapshots (store, country, app_id, snapshot_date);

      CREATE INDEX IF NOT EXISTS idx_snapshots_date
        ON daily_snapshots (snapshot_date, store, country);

      CREATE INDEX IF NOT EXISTS idx_ai_insights_lookup
        ON ai_insights (store, app_id, analyzed_date DESC);
    `);

    const cols = this.db.prepare('PRAGMA table_info(apps)').all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('description')) {
      this.db.exec('ALTER TABLE apps ADD COLUMN description TEXT');
    }
    if (!colNames.has('version')) {
      this.db.exec('ALTER TABLE apps ADD COLUMN version TEXT');
    }
    if (!colNames.has('effective_release_date')) {
      this.db.exec('ALTER TABLE apps ADD COLUMN effective_release_date TEXT');
    }
    if (!colNames.has('release_date_source')) {
      this.db.exec('ALTER TABLE apps ADD COLUMN release_date_source TEXT');
    }

    // Repair rows previously polluted by fabricating effective_release_date from first_seen_at when store release_date is missing
    this.db.exec(`
      UPDATE apps
      SET effective_release_date = NULL,
          release_date_source = NULL
      WHERE release_date IS NULL
        AND release_date_source = 'first_seen'
    `);
  }

  upsertApp(app: AppRecord): void {
    const now = new Date().toISOString();
    const existing = this.db
      .prepare(
        'SELECT matched_keywords, release_date, effective_release_date, release_date_source, version, description, icon_url, bundle_id, first_seen_at FROM apps WHERE store = ? AND app_id = ?',
      )
      .get(app.store, app.app_id) as
      | {
          matched_keywords: string;
          release_date: string | null;
          effective_release_date: string | null;
          release_date_source: string | null;
          version: string | null;
          description: string | null;
          icon_url: string | null;
          bundle_id: string | null;
          first_seen_at: string;
        }
      | undefined;

    const mergedKeywords = new Set<string>(app.matched_keywords);
    if (existing?.matched_keywords) {
      try {
        const parsed = JSON.parse(existing.matched_keywords) as string[];
        for (const kw of parsed) mergedKeywords.add(kw);
      } catch {
        // Ignore malformed JSON in existing row
      }
    }

    const releaseDate = app.release_date ?? existing?.release_date ?? null;
    const version = app.version ?? existing?.version ?? null;
    const description = app.description ?? existing?.description ?? null;
    const iconUrl = app.icon_url ?? existing?.icon_url ?? null;
    const bundleId = app.bundle_id ?? existing?.bundle_id ?? null;

    // Keep the earliest known date among store release, incoming effective date, and existing effective date.
    // first_seen_at is only an upper bound and must NEVER fabricate a release date when store release_date is null.
    const firstSeenIso = (existing?.first_seen_at ?? app.first_seen_at ?? now).slice(0, 10);
    const validExistingEffective =
      existing?.release_date_source === 'first_seen' && !releaseDate
        ? null
        : (existing?.effective_release_date ?? null);
    let effectiveDate = validExistingEffective ?? releaseDate;
    let effectiveSource = validExistingEffective
      ? (existing?.release_date_source ?? 'store')
      : releaseDate
        ? 'store'
        : null;

    if (releaseDate && (!effectiveDate || releaseDate < effectiveDate)) {
      effectiveDate = releaseDate;
      effectiveSource = 'store';
    }
    if (app.effective_release_date && (!effectiveDate || app.effective_release_date < effectiveDate)) {
      effectiveDate = app.effective_release_date;
      effectiveSource = app.release_date_source ?? 'store';
    }
    if (effectiveDate && firstSeenIso && firstSeenIso < effectiveDate) {
      effectiveDate = firstSeenIso;
      effectiveSource = 'first_seen';
    }

    this.db
      .prepare(`
        INSERT INTO apps (
          store, app_id, title, developer, release_date, effective_release_date, release_date_source, version, description, icon_url, url, bundle_id, matched_keywords, first_seen_at, updated_at
        ) VALUES (
          @store, @app_id, @title, @developer, @release_date, @effective_release_date, @release_date_source, @version, @description, @icon_url, @url, @bundle_id, @matched_keywords, @first_seen_at, @updated_at
        )
        ON CONFLICT (store, app_id) DO UPDATE SET
          title = excluded.title,
          developer = excluded.developer,
          release_date = COALESCE(excluded.release_date, apps.release_date),
          effective_release_date = excluded.effective_release_date,
          release_date_source = excluded.release_date_source,
          version = COALESCE(excluded.version, apps.version),
          description = COALESCE(excluded.description, apps.description),
          icon_url = COALESCE(excluded.icon_url, apps.icon_url),
          url = excluded.url,
          bundle_id = COALESCE(excluded.bundle_id, apps.bundle_id),
          matched_keywords = excluded.matched_keywords,
          updated_at = excluded.updated_at
      `)
      .run({
        store: app.store,
        app_id: app.app_id,
        title: app.title,
        developer: app.developer,
        release_date: releaseDate,
        effective_release_date: effectiveDate,
        release_date_source: effectiveSource,
        version,
        description,
        icon_url: iconUrl,
        url: app.url,
        bundle_id: bundleId,
        matched_keywords: JSON.stringify(Array.from(mergedKeywords)),
        first_seen_at: app.first_seen_at ?? now,
        updated_at: now,
      });
  }

  updateEffectiveReleaseDate(
    store: Store,
    appId: string,
    effectiveDate: string,
    source: string,
  ): boolean {
    const existing = this.db
      .prepare('SELECT effective_release_date, release_date FROM apps WHERE store = ? AND app_id = ?')
      .get(store, appId) as { effective_release_date: string | null; release_date: string | null } | undefined;
    if (!existing) return false;

    const currentBest = existing.effective_release_date ?? existing.release_date;
    if (source === 'first_seen' && !currentBest) return false;
    if (currentBest && effectiveDate >= currentBest) return false;

    this.db
      .prepare(
        'UPDATE apps SET effective_release_date = ?, release_date_source = ?, updated_at = ? WHERE store = ? AND app_id = ?',
      )
      .run(effectiveDate, source, new Date().toISOString(), store, appId);
    return true;
  }

  updateAppVersion(store: Store, appId: string, version: string): void {
    this.db
      .prepare('UPDATE apps SET version = ? WHERE store = ? AND app_id = ?')
      .run(version, store, appId);
  }

  updateAppDescription(store: Store, appId: string, description: string): void {
    this.db
      .prepare('UPDATE apps SET description = ? WHERE store = ? AND app_id = ?')
      .run(description, store, appId);
  }

  upsertSnapshot(snapshot: SnapshotRecord): void {
    this.db
      .prepare(`
        INSERT INTO daily_snapshots (
          snapshot_date, store, country, app_id, chart_type, rank, real_installs, ratings_count, score
        ) VALUES (
          @snapshot_date, @store, @country, @app_id, @chart_type, @rank, @real_installs, @ratings_count, @score
        )
        ON CONFLICT (snapshot_date, store, country, app_id, chart_type) DO UPDATE SET
          rank = COALESCE(excluded.rank, daily_snapshots.rank),
          real_installs = COALESCE(excluded.real_installs, daily_snapshots.real_installs),
          ratings_count = COALESCE(excluded.ratings_count, daily_snapshots.ratings_count),
          score = COALESCE(excluded.score, daily_snapshots.score)
      `)
      .run({
        snapshot_date: snapshot.snapshot_date,
        store: snapshot.store,
        country: snapshot.country,
        app_id: snapshot.app_id,
        chart_type: snapshot.chart_type,
        rank: snapshot.rank,
        real_installs: snapshot.real_installs,
        ratings_count: snapshot.ratings_count,
        score: snapshot.score,
      });
  }

  upsertBatch(apps: AppRecord[], snapshots: SnapshotRecord[]): void {
    const tx = this.db.transaction(() => {
      for (const app of apps) {
        this.upsertApp(app);
      }
      for (const snap of snapshots) {
        this.upsertSnapshot(snap);
      }
    });
    tx();
  }

  getAvailableDates(): string[] {
    const rows = this.db
      .prepare('SELECT DISTINCT snapshot_date FROM daily_snapshots ORDER BY snapshot_date DESC')
      .all() as Array<{ snapshot_date: string }>;
    return rows.map((r) => r.snapshot_date);
  }

  getAllAppsMap(): Map<string, AppRecord> {
    const rows = this.db.prepare('SELECT * FROM apps').all() as RawAppRow[];
    const map = new Map<string, AppRecord>();
    for (const row of rows) {
      let keywords: string[] = [];
      try {
        keywords = JSON.parse(row.matched_keywords) as string[];
      } catch {
        keywords = [];
      }
      map.set(`${row.store}::${row.app_id}`, {
        store: row.store,
        app_id: row.app_id,
        title: row.title,
        developer: row.developer,
        release_date: row.release_date,
        effective_release_date: row.effective_release_date,
        release_date_source: row.release_date_source,
        version: row.version,
        description: row.description,
        icon_url: row.icon_url,
        url: row.url,
        bundle_id: row.bundle_id,
        matched_keywords: keywords,
        first_seen_at: row.first_seen_at,
        updated_at: row.updated_at,
      });
    }
    return map;
  }

  getSnapshotsByDate(snapshotDate: string, countries?: string[]): AggregatedDaySnapshot[] {
    const hasCountries = countries && countries.length > 0;
    const countryFilter = hasCountries
      ? `AND country IN (${countries.map(() => '?').join(', ')})`
      : '';
    const params = hasCountries ? [snapshotDate, ...countries] : [snapshotDate];

    const rows = this.db
      .prepare(`SELECT * FROM daily_snapshots WHERE snapshot_date = ? ${countryFilter}`)
      .all(...params) as RawSnapshotRow[];

    return aggregateSnapshots(rows);
  }

  /**
   * Returns a map keyed by `${store}::${country}::${app_id}` pointing to the
   * most recent aggregated snapshot strictly before `snapshotDate`.
   */
  getPreviousSnapshotsMap(
    snapshotDate: string,
    countries?: string[],
  ): Map<string, AggregatedDaySnapshot> {
    const hasCountries = countries && countries.length > 0;
    const countryFilter = hasCountries
      ? `AND d.country IN (${countries.map(() => '?').join(', ')})`
      : '';
    const params = hasCountries ? [snapshotDate, ...countries] : [snapshotDate];

    const rows = this.db
      .prepare(`
        SELECT d.*
        FROM daily_snapshots d
        INNER JOIN (
          SELECT store, country, app_id, MAX(snapshot_date) AS prev_date
          FROM daily_snapshots
          WHERE snapshot_date < ?
          GROUP BY store, country, app_id
        ) latest
          ON d.store = latest.store
          AND d.country = latest.country
          AND d.app_id = latest.app_id
          AND d.snapshot_date = latest.prev_date
        WHERE 1=1 ${countryFilter}
      `)
      .all(...params) as RawSnapshotRow[];

    const aggregated = aggregateSnapshots(rows);
    const map = new Map<string, AggregatedDaySnapshot>();
    for (const item of aggregated) {
      map.set(`${item.store}::${item.country}::${item.app_id}`, item);
    }
    return map;
  }

  upsertAiInsight(insight: AiInsightRecord): void {
    this.db
      .prepare(`
        INSERT INTO ai_insights (
          store, app_id, analyzed_date, sub_genre, core_mechanic, praise_json, pain_points_json, opportunity, reviews_sampled
        ) VALUES (
          @store, @app_id, @analyzed_date, @sub_genre, @core_mechanic, @praise_json, @pain_points_json, @opportunity, @reviews_sampled
        )
        ON CONFLICT (store, app_id, analyzed_date) DO UPDATE SET
          sub_genre = excluded.sub_genre,
          core_mechanic = excluded.core_mechanic,
          praise_json = excluded.praise_json,
          pain_points_json = excluded.pain_points_json,
          opportunity = excluded.opportunity,
          reviews_sampled = excluded.reviews_sampled
      `)
      .run({
        store: insight.store,
        app_id: insight.app_id,
        analyzed_date: insight.analyzed_date,
        sub_genre: insight.sub_genre,
        core_mechanic: insight.core_mechanic,
        praise_json: JSON.stringify(insight.top_praise),
        pain_points_json: JSON.stringify(insight.pain_points),
        opportunity: insight.opportunity,
        reviews_sampled: insight.reviews_sampled,
      });
  }

  getRecentAiInsight(
    store: Store,
    appId: string,
    referenceDate: string,
    maxAgeDays = 3,
  ): AiInsightRecord | null {
    const row = this.db
      .prepare(`
        SELECT * FROM ai_insights
        WHERE store = ? AND app_id = ? AND analyzed_date <= ?
        ORDER BY analyzed_date DESC
        LIMIT 1
      `)
      .get(store, appId, referenceDate) as RawAiInsightRow | undefined;

    if (!row) return null;
    const age = diffDaysIso(referenceDate, row.analyzed_date);
    if (age < 0 || age > maxAgeDays) return null;
    return parseAiInsightRow(row);
  }

  getLatestAiInsightsMap(): Map<string, AiInsightRecord> {
    const rows = this.db
      .prepare(`
        SELECT a.*
        FROM ai_insights a
        INNER JOIN (
          SELECT store, app_id, MAX(analyzed_date) AS max_date
          FROM ai_insights
          GROUP BY store, app_id
        ) latest
          ON a.store = latest.store
          AND a.app_id = latest.app_id
          AND a.analyzed_date = latest.max_date
      `)
      .all() as RawAiInsightRow[];

    const map = new Map<string, AiInsightRecord>();
    for (const row of rows) {
      map.set(`${row.store}::${row.app_id}`, parseAiInsightRow(row));
    }
    return map;
  }

  getAiInsightsByDate(analyzedDate: string): AiInsightRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM ai_insights WHERE analyzed_date = ?')
      .all(analyzedDate) as RawAiInsightRow[];
    return rows.map(parseAiInsightRow);
  }

  close(): void {
    this.db.close();
  }
}

function parseAiInsightRow(row: RawAiInsightRow): AiInsightRecord {
  let praise: string[] = [];
  let painPoints: AiPainPoints = {
    ads_monetization: '',
    difficulty_paywall: '',
    bugs_performance: '',
    gameplay_ux: '',
  };
  try {
    praise = JSON.parse(row.praise_json) as string[];
  } catch {
    praise = [];
  }
  try {
    painPoints = JSON.parse(row.pain_points_json) as AiPainPoints;
  } catch {
    // Keep defaults
  }
  return {
    store: row.store,
    app_id: row.app_id,
    analyzed_date: row.analyzed_date,
    sub_genre: row.sub_genre,
    core_mechanic: row.core_mechanic,
    top_praise: praise,
    pain_points: painPoints,
    opportunity: row.opportunity,
    reviews_sampled: row.reviews_sampled,
  };
}

function aggregateSnapshots(rows: RawSnapshotRow[]): AggregatedDaySnapshot[] {
  const grouped = new Map<string, AggregatedDaySnapshot>();

  for (const row of rows) {
    const key = `${row.snapshot_date}::${row.store}::${row.country}::${row.app_id}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        snapshot_date: row.snapshot_date,
        store: row.store,
        country: row.country,
        app_id: row.app_id,
        top_free_rank: null,
        top_grossing_rank: null,
        best_rank: null,
        chart_types: [],
        real_installs: null,
        ratings_count: null,
        score: null,
      };
      grouped.set(key, entry);
    }

    if (!entry.chart_types.includes(row.chart_type)) {
      entry.chart_types.push(row.chart_type);
    }

    if (row.chart_type === 'top_free' && row.rank != null) {
      entry.top_free_rank =
        entry.top_free_rank == null ? row.rank : Math.min(entry.top_free_rank, row.rank);
    }
    if (row.chart_type === 'top_grossing' && row.rank != null) {
      entry.top_grossing_rank =
        entry.top_grossing_rank == null ? row.rank : Math.min(entry.top_grossing_rank, row.rank);
    }

    const candidates = [entry.top_free_rank, entry.top_grossing_rank].filter(
      (v): v is number => v != null,
    );
    entry.best_rank = candidates.length > 0 ? Math.min(...candidates) : null;

    if (row.real_installs != null) {
      entry.real_installs =
        entry.real_installs == null
          ? row.real_installs
          : Math.max(entry.real_installs, row.real_installs);
    }
    if (row.ratings_count != null) {
      entry.ratings_count =
        entry.ratings_count == null
          ? row.ratings_count
          : Math.max(entry.ratings_count, row.ratings_count);
    }
    if (row.score != null) {
      entry.score = row.score;
    }
  }

  return Array.from(grouped.values());
}
