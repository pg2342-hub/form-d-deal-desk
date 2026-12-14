// A small stateless MCP server (Streamable HTTP, JSON responses) over the parsed filings.
// Read-only: no tool writes anywhere or contacts anyone.

import { companyFilingsUrl, filingIndexUrl, primaryDocUrl } from "./edgar";
import { check, summarize, type Filing, type Screen } from "./screen";
import type { Env } from "./env";

export const SERVER_INFO = { name: "form-d-deal-desk", version: "0.1.0" };
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const screenProps = {
  since: { type: "string", description: "Filed on or after this date (YYYY-MM-DD). Defaults to the latest day EDGAR has published." },
  until: { type: "string", description: "Filed on or before this date (YYYY-MM-DD)." },
  days: { type: "integer", minimum: 1, maximum: 30, description: "Instead of since: business days back from the latest published day." },
  states: { type: "array", items: { type: "string" }, description: "Issuer state codes, e.g. [\"CA\",\"NY\"]." },
  industry_groups: {
    type: "array",
    items: { type: "string" },
    description:
      "Form D industry groups, e.g. \"Other Technology\", \"Computers\", \"Telecommunications\", \"Biotechnology\", \"Other Health Care\", \"Business Services\", \"Other Banking and Financial Services\", \"Insurance\", \"Retailing\", \"Other\". Call industry_breakdown to see the names in use.",
  },
  min_offering: { type: "number", description: "Minimum total offering amount, USD." },
  max_offering: { type: "number", description: "Maximum total offering amount, USD." },
  min_sold: { type: "number", description: "Minimum amount already sold, USD." },
  incorporated_within_years: { type: "integer", description: "Keep only issuers incorporated within this many years." },
  equity_only: { type: "boolean", description: "Drop rounds with no equity, option or convertible component." },
  include_amendments: { type: "boolean", description: "Default false: first notices only." },
  include_funds: { type: "boolean", description: "Default false: drop pooled investment funds." },
  include_unknown_size: { type: "boolean", description: "Default true: keep offerings sized as Indefinite." },
  name_contains: { type: "string" },
  limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 50." },
};

export const TOOLS = [
  {
    name: "search_raises",
    title: "Search new private raises (SEC Form D)",
    description:
      "Finds companies that just filed a Form D (notice of a private securities offering) on SEC EDGAR and applies a fund's hard thesis rules in code. Returns each passing company with state, industry, round size, amount sold, investors so far, year of incorporation and named executives, plus counts of why the rest were cut. Use it for a morning deal-flow brief; judge fit on what passes.",
    inputSchema: { type: "object", properties: screenProps, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_filing",
    title: "Get one Form D filing",
    description: "Full parsed Form D for one accession number: issuer, address, offering terms, exemptions, sales compensation, every related person and role, the signer, and links to the filing on EDGAR.",
    inputSchema: {
      type: "object",
      properties: { accession: { type: "string", description: "Accession number, e.g. 0001234567-26-000123." } },
      required: ["accession"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "industry_breakdown",
    title: "Form D activity by industry and state",
    description: "Counts first-time Form D notices from operating companies (no funds, no amendments) by industry group and by state over a window. Use it to learn the industry names and to describe the week's activity.",
    inputSchema: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 30, description: "Business days back from the latest published day. Default 5." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "desk_status",
    title: "Data freshness",
    description: "Which EDGAR days are loaded, the latest published day, and how many filings are parsed, queued or failed. Check it before saying nothing was filed.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

type Json = Record<string, unknown>;

async function loadedDays(env: Env): Promise<string[]> {
  const r = await env.DB.prepare("SELECT day FROM days WHERE form_d_rows >= 0 ORDER BY day DESC").all<{ day: string }>();
  return (r.results ?? []).map((x) => x.day);
}

async function window(env: Env, args: Json): Promise<{ since: string; until: string } | null> {
  const days = await loadedDays(env);
  if (!days.length) return null;
  const until = typeof args.until === "string" ? args.until : days[0];
  let since: string;
  if (typeof args.since === "string") since = args.since;
  else {
    const n = typeof args.days === "number" ? Math.min(30, Math.max(1, Math.floor(args.days))) : 1;
    since = days[Math.min(n, days.length) - 1];
  }
  return { since, until };
}

async function filingsBetween(env: Env, since: string, until: string): Promise<Filing[]> {
  const r = await env.DB.prepare("SELECT data FROM filings WHERE status = 'parsed' AND filed_date >= ? AND filed_date <= ? ORDER BY filed_date DESC")
    .bind(since, until)
    .all<{ data: string }>();
  return (r.results ?? []).map((x) => JSON.parse(x.data) as Filing);
}

export function toScreen(a: Json, w: { since: string; until: string }): Screen {
  return {
    since: w.since,
    until: w.until,
    states: a.states as string[] | undefined,
    industryGroups: a.industry_groups as string[] | undefined,
    minOffering: a.min_offering as number | undefined,
    maxOffering: a.max_offering as number | undefined,
    minSold: a.min_sold as number | undefined,
    incorporatedWithinYears: a.incorporated_within_years as number | undefined,
    equityOnly: a.equity_only as boolean | undefined,
    includeAmendments: a.include_amendments as boolean | undefined,
    includeFunds: a.include_funds as boolean | undefined,
    includeUnknownSize: a.include_unknown_size as boolean | undefined,
    nameContains: a.name_contains as string | undefined,
  };
}

async function callTool(env: Env, name: string, a: Json): Promise<Json> {
  if (name === "desk_status") {
    const days = await env.DB.prepare("SELECT day, form_d_rows FROM days WHERE form_d_rows >= 0 ORDER BY day DESC").all<{ day: string; form_d_rows: number }>();
    const counts = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM filings GROUP BY status").all<{ status: string; n: number }>();
    return {
      latest_day: days.results?.[0]?.day ?? null,
      days_loaded: days.results ?? [],
      filings: Object.fromEntries((counts.results ?? []).map((c) => [c.status, c.n])),
      note: "EDGAR publishes each day's index after the market day ends, so the latest day is usually yesterday.",
    };
  }
  if (name === "get_filing") {
    const acc = String(a.accession ?? "").trim();
    const row = await env.DB.prepare("SELECT cik, form, company, filed_date, status, data, error FROM filings WHERE accession = ?")
      .bind(acc)
      .first<{ cik: string; form: string; company: string; filed_date: string; status: string; data: string | null; error: string | null }>();
    if (!row) return { error: `No Form D with accession ${acc} in the loaded days.` };
    return {
      status: row.status,
      error: row.error,
      filing: row.data ? JSON.parse(row.data) : { company: row.company, form: row.form, filedDate: row.filed_date },
      links: {
        filing_index: filingIndexUrl(row.cik, acc),
        form_xml: primaryDocUrl(row.cik, acc),
        all_form_d_by_issuer: companyFilingsUrl(row.cik),
      },
    };
  }
  const w = await window(env, a);
  if (!w) return { error: "No EDGAR days loaded yet. Try again after the next ingest run." };
  if (name === "industry_breakdown") {
    const n = typeof a.days === "number" ? a.days : 5;
    const ww = await window(env, { days: n });
    const rows = (await filingsBetween(env, ww!.since, ww!.until)).filter((f) => check(f, { }).pass);
    const tally = (key: (f: Filing) => string | null) => {
      const m = new Map<string, number>();
      for (const f of rows) m.set(key(f) ?? "unknown", (m.get(key(f) ?? "unknown") ?? 0) + 1);
      return [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ name: k, count: v }));
    };
    return { window: ww, first_notices_from_operating_companies: rows.length, by_industry: tally((f) => f.industryGroup), by_state: tally((f) => f.state).slice(0, 15) };
  }
  if (name === "search_raises") {
    const all = await filingsBetween(env, w.since, w.until);
    const screen = toScreen(a, w);
    const limit = typeof a.limit === "number" ? Math.min(200, Math.max(1, a.limit)) : 50;
    const passed: Filing[] = [];
    const cut = new Map<string, number>();
    for (const f of all) {
      const v = check(f, screen);
      if (v.pass) passed.push(f);
      else {
        const k = v.reasons[0].replace(/\$[\d,]+/g, "$").replace(/filed \S+/, "filed").replace(/incorporated (over 5 years|within 5 years|year unknown|\S+)/, "incorporated").replace(/state \S+/, "state").replace(/"[^"]*"/, '"..."');
        cut.set(k, (cut.get(k) ?? 0) + 1);
      }
    }
    passed.sort((x, y) => (y.totalOffering ?? 0) - (x.totalOffering ?? 0));
    const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM filings WHERE status = 'queued' AND filed_date >= ? AND filed_date <= ?")
      .bind(w.since, w.until)
      .first<{ n: number }>();
    return {
      window: w,
      scanned: all.length,
      still_loading: pending?.n ?? 0,
      passed: passed.length,
      results: passed.slice(0, limit).map(summarize),
      cut_reasons: [...cut.entries()].sort((x, y) => y[1] - x[1]).map(([reason, count]) => ({ reason, count })),
    };
  }
  throw new RpcError(-32602, `Unknown tool: ${name}`);
}

class RpcError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

export async function handleRpc(env: Env, msg: Json): Promise<Json | null> {
  const id = msg.id ?? null;
  const method = String(msg.method ?? "");
  const params = (msg.params ?? {}) as Json;
  if (id === null || id === undefined) return null; // notification
  try {
    let result: Json;
    if (method === "initialize") {
      const asked = String(params.protocolVersion ?? "");
      result = {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Read-only access to new SEC Form D filings (private raises) parsed from EDGAR. Use search_raises with the fund's thesis rules, then judge fit on what passes. Every result links back to the filing; quote the filing, never guess numbers.",
      };
    } else if (method === "ping") result = {};
    else if (method === "tools/list") result = { tools: TOOLS };
    else if (method === "tools/call") {
      const name = String(params.name ?? "");
      if (!TOOLS.some((t) => t.name === name)) throw new RpcError(-32602, `Unknown tool: ${name}`);
      const out = await callTool(env, name, (params.arguments ?? {}) as Json);
      const isError = typeof out.error === "string";
      result = { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out, isError };
    } else throw new RpcError(-32601, `Method not found: ${method}`);
    return { jsonrpc: "2.0", id, result };
  } catch (e) {
    const code = e instanceof RpcError ? e.code : -32603;
    return { jsonrpc: "2.0", id, error: { code, message: e instanceof Error ? e.message : String(e) } };
  }
}
