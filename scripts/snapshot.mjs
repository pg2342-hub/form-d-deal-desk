// Records one screen from the live MCP server as JSON (used for the results page).
// Usage: node scripts/snapshot.mjs <since> <until> <out.json>
const [since, until, out] = process.argv.slice(2);
const URL_ = process.env.DESK_URL ?? "https://form-d-deal-desk.pg2342.workers.dev/mcp";
const thesis = {
  states: ["CA", "NY", "WA", "MA", "TX"],
  industry_groups: ["Other Technology", "Computers", "Telecommunications", "Business Services"],
  min_offering: 1_000_000,
  max_offering: 8_000_000,
  incorporated_within_years: 3,
};
const call = async (name, args) => {
  const r = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  return (await r.json()).result.structuredContent;
};
const screen = await call("search_raises", { since, until, ...thesis, limit: 200 });
const status = await call("desk_status", {});
const breakdown = await call("industry_breakdown", { days: 5 });
const details = [];
for (const r of screen.results) details.push(await call("get_filing", { accession: r.accession }));
const { writeFileSync } = await import("node:fs");
writeFileSync(out, JSON.stringify({ recorded_at: new Date().toISOString(), thesis, screen, status, breakdown, details }, null, 2));
console.log(`${screen.scanned} scanned, ${screen.passed} passed -> ${out}`);
