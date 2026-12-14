import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ingest } from "../src/ingest";
import type { Env } from "../src/env";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

// In-memory stand-in for the D1 statements ingest runs.
function fakeDb() {
  const days = new Map<string, { form_d_rows: number; fetched_at: string }>();
  const filings = new Map<string, any>();
  const stmt = (sql: string, a: any[] = []): any => ({
    bind: (...b: any[]) => stmt(sql, b),
    async all() {
      if (sql.startsWith("SELECT day, form_d_rows, fetched_at FROM days")) return { results: [...days].map(([day, v]) => ({ day, ...v })) };
      if (sql.includes("WHERE status = 'queued' AND tries < 3")) {
        const q = [...filings.values()].filter((f) => f.status === "queued").slice(0, a[0]);
        return { results: q };
      }
      throw new Error(`all: ${sql}`);
    },
    async first() {
      if (sql.includes("COUNT(*)")) return { n: [...filings.values()].filter((f) => f.status === "queued").length };
      throw new Error(`first: ${sql}`);
    },
    async run() {
      if (sql.startsWith("INSERT OR REPLACE INTO days")) {
        const rows = sql.includes("-1") ? -1 : a[1];
        days.set(a[0], { form_d_rows: rows, fetched_at: sql.includes("-1") ? a[1] : a[2] });
      } else if (sql.startsWith("INSERT OR IGNORE INTO filings")) {
        if (!filings.has(a[0])) filings.set(a[0], { accession: a[0], cik: a[1], form: a[2], company: a[3], filed_date: a[4], status: "queued" });
      } else if (sql.startsWith("UPDATE filings SET status = 'parsed'")) {
        Object.assign(filings.get(a[2]), { status: "parsed", data: a[0] });
      } else if (sql.startsWith("UPDATE filings SET tries")) {
        Object.assign(filings.get(a[2]), { status: "failed", error: a[0] });
      } else throw new Error(`run: ${sql}`);
      return {};
    },
  });
  return { days, filings, db: { prepare: (s: string) => stmt(s), batch: async (s: any[]) => { for (const x of s) await x.run(); } } };
}

afterEach(() => vi.unstubAllGlobals());

describe("ingest", () => {
  it("falls back to company.idx, records missing days, and moves on to older days", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      seen.push(url);
      if (url.endsWith("company.20261211.idx")) return new Response(fx("company.20261211.idx"));
      if (url.endsWith("form.20261210.idx")) return new Response(fx("form.20261209.idx"));
      if (url.endsWith("primary_doc.xml")) return new Response(url.includes("9999002") ? fx("formd_fund.xml") : fx("formd_startup.xml"));
      return new Response("Not here", { status: 403 });
    });
    const f = fakeDb();
    const env = { DB: f.db, SEC_USER_AGENT: "test test@example.com", BACKFILL_DAYS: "4", PARSE_BATCH: "20" } as unknown as Env;
    const now = new Date("2026-12-14T15:00:00Z"); // Monday 10 AM New York

    const r1 = await ingest(env, now);
    expect(r1.daysMissing).toEqual(["2026-12-14"]); // today, not published yet
    expect(r1.daysRead).toEqual(["2026-12-11"]); // from company.idx
    expect(f.days.get("2026-12-14")?.form_d_rows).toBe(-1);
    expect(r1.parsed).toBe(3);

    const r2 = await ingest(env, now);
    expect(r2.daysRead).toEqual(["2026-12-10"]); // the missing day no longer blocks older ones
    expect(r2.errors).toEqual([]);
    expect(seen.filter((u) => u.includes("20261214")).length).toBe(2); // tried once, both layouts
  });

  it("reports SEC server errors instead of throwing", async () => {
    vi.stubGlobal("fetch", async () => new Response("busy", { status: 503 }));
    const f = fakeDb();
    const env = { DB: f.db, SEC_USER_AGENT: "t t@example.com", BACKFILL_DAYS: "1" } as unknown as Env;
    const r = await ingest(env, new Date("2026-12-14T15:00:00Z"));
    expect(r.errors[0]).toMatch(/HTTP 503/);
    expect(r.daysRead).toEqual([]);
  });
});
