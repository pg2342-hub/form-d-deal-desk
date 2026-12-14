import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseFormD } from "../src/formd";
import { handleRpc } from "../src/mcp";
import type { Env } from "../src/env";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

// Minimal in-memory stand-in for the D1 queries the MCP server runs.
function fakeEnv(): Env {
  const days = [{ day: "2026-12-09", form_d_rows: 3 }, { day: "2026-12-08", form_d_rows: 0 }];
  const rows = [
    { accession: "0009999001-26-000001", cik: "9999001", form: "D", company: "Example Ledger Labs, Inc.", filed_date: "2026-12-09", status: "parsed", error: null,
      data: JSON.stringify({ ...parseFormD(fx("formd_startup.xml"), "0009999001-26-000001"), form: "D", filedDate: "2026-12-09" }) },
    { accession: "0009999002-26-000003", cik: "9999002", form: "D/A", company: "Example Growth Partners II, L.P.", filed_date: "2026-12-09", status: "parsed", error: null,
      data: JSON.stringify({ ...parseFormD(fx("formd_fund.xml"), "0009999002-26-000003"), form: "D/A", filedDate: "2026-12-09" }) },
    { accession: "0009999003-26-000002", cik: "9999003", form: "D", company: "EXAMPLE DOUBLE SPACE CO", filed_date: "2026-12-09", status: "queued", error: null, data: null },
  ];
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    async all() {
      if (sql.startsWith("SELECT day FROM days")) return { results: days.map((d) => ({ day: d.day })) };
      if (sql.startsWith("SELECT day, form_d_rows")) return { results: days };
      if (sql.includes("GROUP BY status")) {
        const m = new Map<string, number>();
        rows.forEach((r) => m.set(r.status, (m.get(r.status) ?? 0) + 1));
        return { results: [...m].map(([status, n]) => ({ status, n })) };
      }
      if (sql.startsWith("SELECT data FROM filings")) {
        const [since, until] = args as string[];
        return { results: rows.filter((r) => r.status === "parsed" && r.filed_date >= since && r.filed_date <= until).map((r) => ({ data: r.data })) };
      }
      throw new Error(`unexpected all(): ${sql}`);
    },
    async first() {
      if (sql.includes("WHERE accession = ?")) return rows.find((r) => r.accession === args[0]) ?? null;
      if (sql.includes("status = 'queued' AND filed_date")) return { n: rows.filter((r) => r.status === "queued").length };
      throw new Error(`unexpected first(): ${sql}`);
    },
  });
  return { DB: { prepare: (sql: string) => stmt(sql) } as unknown as D1Database, SEC_USER_AGENT: "test test@example.com" };
}

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await handleRpc(fakeEnv(), { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  return (r as any).result.structuredContent;
};

describe("MCP protocol", () => {
  it("initializes and lists four read-only tools", async () => {
    const init = (await handleRpc(fakeEnv(), { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as any;
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.capabilities.tools).toBeDefined();
    const list = (await handleRpc(fakeEnv(), { jsonrpc: "2.0", id: 2, method: "tools/list" })) as any;
    expect(list.result.tools.map((t: any) => t.name)).toEqual(["search_raises", "get_filing", "industry_breakdown", "desk_status"]);
    expect(list.result.tools.every((t: any) => t.annotations.readOnlyHint)).toBe(true);
  });

  it("ignores notifications and rejects unknown methods", async () => {
    expect(await handleRpc(fakeEnv(), { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    const r = (await handleRpc(fakeEnv(), { jsonrpc: "2.0", id: 3, method: "resources/list" })) as any;
    expect(r.error.code).toBe(-32601);
  });
});

describe("tools", () => {
  it("search_raises screens the latest day and explains cuts", async () => {
    const out = await call("search_raises", { states: ["CA"], max_offering: 10_000_000 });
    expect(out.window).toEqual({ since: "2026-12-09", until: "2026-12-09" });
    expect(out.scanned).toBe(2);
    expect(out.still_loading).toBe(1);
    expect(out.results.map((r: any) => r.company)).toEqual(["Example Ledger Labs, Inc."]);
    expect(out.cut_reasons).toEqual([{ reason: "amendment to an earlier notice", count: 1 }]);
  });

  it("get_filing returns links back to EDGAR", async () => {
    const out = await call("get_filing", { accession: "0009999001-26-000001" });
    expect(out.filing.entityName).toBe("Example Ledger Labs, Inc.");
    expect(out.links.form_xml).toContain("/9999001/000999900126000001/primary_doc.xml");
    expect((await call("get_filing", { accession: "nope" })).error).toMatch(/No Form D/);
  });

  it("industry_breakdown counts operating-company first notices only", async () => {
    const out = await call("industry_breakdown", { days: 2 });
    expect(out.first_notices_from_operating_companies).toBe(1);
    expect(out.by_industry).toEqual([{ name: "Other Technology", count: 1 }]);
  });

  it("desk_status reports freshness", async () => {
    const out = await call("desk_status");
    expect(out.latest_day).toBe("2026-12-09");
    expect(out.filings).toEqual({ parsed: 2, queued: 1 });
  });
});
