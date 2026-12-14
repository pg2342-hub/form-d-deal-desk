# Form D Deal Desk

[![CI](https://github.com/pg2342-hub/form-d-deal-desk/actions/workflows/ci.yml/badge.svg)](https://github.com/pg2342-hub/form-d-deal-desk/actions/workflows/ci.yml)

A live, read-only MCP server that reads every new SEC Form D filing (the notice a company files after a private raise) as EDGAR publishes it, and screens each one against a seed fund's rules. Plugged into an AI assistant with a skill, a morning routine and a deal board app, it gives a partner a short list of new raises to look at each morning.

**Results page:** [pranavgudise.dev/form-d-deal-desk](https://pranavgudise.dev/form-d-deal-desk/)
**Server:** `https://form-d-deal-desk.pg2342.workers.dev/mcp` (no key; Streamable HTTP, JSON responses)

## What one real week looked like (Dec 7 to 11, 2026)

| Step | Filings left |
|---|---|
| Form D notices screened | 1,280 |
| First notices, not amendments | 782 |
| Operating companies, not pooled funds | 298 |
| In CA, NY, WA, MA or TX | 139 |
| In the fund's industries | 45 |
| Raising $1M to $8M, or size not stated | 20 |
| Incorporated within 3 years of filing | **13** |

The assistant (Sauna, with this server connected and the skill installed) read the 13, looked each company up and called 2 strong fits and 7 maybes. Every dollar figure, investor count and year in its review matched the server's output. The recorded run is in [`results/`](results/).

## Tools

| Tool | What it does |
|---|---|
| `search_raises` | Applies hard rules in code (states, industry groups, round size, amount sold, years since incorporation, amendments, funds; optionally equity, options or convertibles only) over a window of days. Returns each passing company and counts of why the rest were cut. |
| `get_filing` | The full parsed Form D for one accession number: offering terms, exemptions, sales compensation, every related person and role, the signer, EDGAR links. |
| `industry_breakdown` | First notices from operating companies by industry and by state. |
| `desk_status` | Which EDGAR days are loaded and how many filings are parsed or queued. |

All tools are read-only. The server writes only to its own database and contacts no one except SEC EDGAR.

## How it works

- A Cloudflare Worker with a D1 database. A cron every 5 minutes reads up to two unread EDGAR daily indexes (form index first, company index as the fallback, since EDGAR did not publish a form index for some days in December 2026), queues every Form D and Form D/A, and parses a batch of `primary_doc.xml` files.
- A day EDGAR has not published yet is recorded as missing and retried 6 hours later. SEC errors are reported, never thrown, so one bad day does not stop the rest.
- The rules run in code on parsed fields, so a model only reads the few filings that pass and spends its judgment on fit.

## The kit (for the assistant)

`kit/` holds what a forward deployed engineer would hand a fund on day one:

- `thesis.md`: an example fund ("Northline Seed", invented) with hard rules and the judgment questions.
- `skills/form-d-deal-screen/SKILL.md`: the skill, installable from its URL.
- `routine.md`: the weekday 7:30 AM Pacific brief, with a Friday weekly note.
- `app-prompt.md`: the deal board app (New, Looking, Meeting set, Passed). A read-only copy of the board Sauna built is at https://deal-board-preview-h22b5zg5.sauna.new/.

## Run it yourself

```
npm ci
npm test          # 20 tests on fixture filings
npx wrangler d1 create form-d-deal-desk   # paste the new database_id into wrangler.toml
npx wrangler d1 execute form-d-deal-desk --remote --file schema.sql
npx wrangler secret put SEC_USER_AGENT   # "Your Name you@example.com", required by SEC
npx wrangler secret put ADMIN_TOKEN
npx wrangler deploy
```

Then add `https://<your-worker>/mcp` as a custom MCP server in any MCP client.

## Data

Filings are real and public, from SEC EDGAR. The fund and its rules are invented. Company descriptions and fit calls in `results/` come from the assistant's web lookups and are opinions, not checked facts.
