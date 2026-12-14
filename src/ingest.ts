// Cron ingest: read recent daily indexes, then parse queued filings a batch at a time.
// Batches stay under the Workers subrequest limit; EDGAR is called at most ~8 times a second.

import { dailyIndexUrl, parseDailyIndex, primaryDocUrl, recentBusinessDays, secFetch, type IndexRow } from "./edgar";
import { parseFormD } from "./formd";
import type { Env } from "./env";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface IngestReport {
  daysRead: string[];
  daysMissing: string[];
  parsed: number;
  failed: number;
  queuedLeft: number;
  errors: string[];
}

export async function ingest(env: Env, now = new Date()): Promise<IngestReport> {
  const ua = env.SEC_USER_AGENT;
  if (!ua) throw new Error("SEC_USER_AGENT secret is not set");
  const backfill = Number(env.BACKFILL_DAYS ?? "14");
  const batch = Number(env.PARSE_BATCH ?? "40");
  const report: IngestReport = { daysRead: [], daysMissing: [], parsed: 0, failed: 0, queuedLeft: 0, errors: [] };

  // 1. At most two unread days per run, newest first. A day with no index yet (today, a
  //    holiday) is recorded as missing (form_d_rows = -1) and retried after six hours, so it
  //    never blocks older days. SEC errors are reported, not thrown.
  const known = ((await env.DB.prepare("SELECT day, form_d_rows, fetched_at FROM days").all<{ day: string; form_d_rows: number; fetched_at: string }>()).results ?? []);
  const retryBefore = new Date(now.getTime() - 6 * 3600_000).toISOString();
  const skip = new Set(known.filter((k) => k.form_d_rows >= 0 || k.fetched_at > retryBefore).map((k) => k.day));
  const todo = recentBusinessDays(now, backfill).filter((d) => !skip.has(d)).slice(0, 2);
  let calls = 0;
  for (const day of todo) {
    const ts = now.toISOString();
    let rows: IndexRow[] | null = null;
    for (const layout of ["form", "company"] as const) {
      calls++;
      const res = await secFetch(dailyIndexUrl(day, layout), ua);
      if (res.ok) {
        rows = parseDailyIndex(await res.text(), layout);
        break;
      }
      await res.body?.cancel();
      if (res.status !== 403 && res.status !== 404) {
        report.errors.push(`${layout}.idx ${day}: HTTP ${res.status}`);
        break;
      }
      await sleep(150);
    }
    if (rows === null) {
      if (!report.errors.some((e) => e.includes(day))) report.daysMissing.push(day);
      await env.DB.prepare("INSERT OR REPLACE INTO days (day, form_d_rows, fetched_at) VALUES (?, -1, ?)").bind(day, ts).run();
      continue;
    }
    const stmts = rows.map((r) =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO filings (accession, cik, form, company, filed_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(r.accession, r.cik, r.form, r.company, r.filedDate, ts),
    );
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO days (day, form_d_rows, fetched_at) VALUES (?, ?, ?)").bind(day, rows.length, ts));
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
    report.daysRead.push(day);
    await sleep(150);
  }

  // 2. Parse queued filings, newest first.
  const queued =
    (
      await env.DB.prepare(
        "SELECT accession, cik, form, filed_date FROM filings WHERE status = 'queued' AND tries < 3 ORDER BY filed_date DESC LIMIT ?",
      )
        .bind(Math.max(0, batch - calls))
        .all<{ accession: string; cik: string; form: string; filed_date: string }>()
    ).results ?? [];

  for (const q of queued) {
    const ts = now.toISOString();
    try {
      const res = await secFetch(primaryDocUrl(q.cik, q.accession), ua);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const f = parseFormD(await res.text(), q.accession);
      if (!f.entityName) throw new Error("no issuer name in primary_doc.xml");
      const data = JSON.stringify({ ...f, form: q.form, filedDate: q.filed_date });
      await env.DB.prepare("UPDATE filings SET status = 'parsed', data = ?, error = NULL, tries = tries + 1, updated_at = ? WHERE accession = ?")
        .bind(data, ts, q.accession)
        .run();
      report.parsed++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await env.DB.prepare(
        "UPDATE filings SET tries = tries + 1, error = ?, status = CASE WHEN tries + 1 >= 3 THEN 'failed' ELSE 'queued' END, updated_at = ? WHERE accession = ?",
      )
        .bind(msg, ts, q.accession)
        .run();
      report.failed++;
    }
    await sleep(125);
  }

  const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM filings WHERE status = 'queued'").first<{ n: number }>();
  report.queuedLeft = left?.n ?? 0;
  return report;
}
