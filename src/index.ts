import { handleRpc, SERVER_INFO, TOOLS } from "./mcp";
import { ingest } from "./ingest";
import type { Env } from "./env";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json", ...CORS } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === "/mcp") {
      if (req.method !== "POST") return new Response("Use POST for MCP (Streamable HTTP, JSON responses).", { status: 405, headers: { Allow: "POST", ...CORS } });
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
      }
      if (Array.isArray(body)) {
        const out = (await Promise.all(body.map((m) => handleRpc(env, m)))).filter(Boolean);
        return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
      }
      const out = await handleRpc(env, body as Record<string, unknown>);
      return out ? json(out) : new Response(null, { status: 202, headers: CORS });
    }

    if (url.pathname === "/admin/ingest" && req.method === "POST") {
      if (!env.ADMIN_TOKEN || req.headers.get("Authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "unauthorized" }, 401);
      try {
        return json(await ingest(env));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    }

    if (url.pathname === "/health") {
      const d = await env.DB.prepare("SELECT MAX(day) AS day FROM days WHERE form_d_rows >= 0").first<{ day: string | null }>();
      return json({ ok: true, latest_day: d?.day ?? null });
    }

    if (url.pathname === "/") {
      return json({
        server: SERVER_INFO,
        what: "Read-only MCP server over new SEC Form D filings (private raises), parsed from EDGAR daily.",
        mcp_endpoint: `${url.origin}/mcp`,
        tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
        source: "https://github.com/pg2342-hub/form-d-deal-desk",
      });
    }
    return json({ error: "not found" }, 404);
  },

  async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(ingest(env).then((r) => console.log(JSON.stringify(r))));
  },
};
