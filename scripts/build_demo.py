"""Build docs/index.html from a recorded screen and Sauna's labels.

    python3 scripts/build_demo.py results/screen-2026-12-07_to_12-11.json results/sauna-labels.json docs/index.html
    python3 ../build-standards/templates/demo_chrome.py docs/index.html --repo form-d-deal-desk

Every number on the page comes from the recorded server output. Fit labels and the
one-line notes come from Sauna's recorded weekly review.
"""

from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

ENDPOINT = "https://form-d-deal-desk.pg2342.workers.dev/mcp"
STARTER = Path(__file__).resolve().parent / "starter_css.txt"


def esc(s: object) -> str:
    return html.escape(str(s), quote=True)


def money(n: float | None) -> str:
    if n is None:
        return "open-ended"
    if n >= 1_000_000:
        v = n / 1_000_000
        return f"${v:.2f}".rstrip("0").rstrip(".") + "M"
    if n >= 1_000:
        return f"${round(n / 1000):,}K"
    return f"${n:,.0f}"


def title_case(s: str) -> str:
    if s.isupper():
        return " ".join(w.capitalize() for w in s.split())
    return s


def name(s: str) -> str:
    s = title_case(s)
    s = re.sub(r",? (Inc\.?|LLC|INC)$", "", s, flags=re.I)
    return s.replace("Ai", "AI").replace("Alchedata AI", "Alchedata AI")


FIT_LABEL = {"strong": "STRONG", "maybe": "MAYBE", "unknown": "CAN'T TELL", "pass": "PASS"}


def build(snapshot: dict, labels: dict, css: str) -> str:
    sc = snapshot["screen"]
    details = {d["filing"]["accession"]: d for d in snapshot["details"]}
    rows = []
    for r in sc["results"]:
        lab = labels[r["accession"]]
        rows.append({**r, **lab, "links": details[r["accession"]]["links"], "detail": details[r["accession"]]["filing"]})
    rows.sort(key=lambda x: x["rank"])
    strong = sum(1 for r in rows if r["fit"] == "strong")
    maybe = sum(1 for r in rows if r["fit"] in ("maybe", "unknown"))
    passed = len(rows)
    scanned = sc["scanned"]
    w = sc["window"]

    # Funnel: each cut applied in the order the code checks it.
    cuts = sc["cut_reasons"]

    def cut(prefix: str) -> int:
        return sum(c["count"] for c in cuts if c["reason"].startswith(prefix))

    steps = [
        ("Form D notices screened", scanned, None),
        ("First notices, not amendments", None, cut("amendment")),
        ("Operating companies, not pooled funds", None, cut("pooled")),
        ("In CA, NY, WA, MA or TX", None, cut("issuer state")),
        ("In the fund's industries", None, cut("industry")),
        ("Raising $1M to $8M, or size not stated", None, cut("offering")),
        ("Incorporated within 3 years of filing", None, cut("incorporated")),
    ]
    left = scanned
    fun = []
    for label, start, removed in steps:
        if start is None:
            left -= removed
        fun.append((label, left, removed))
    assert left == passed, (left, passed)
    fun.append(("Sauna calls a strong fit", strong, None))

    W, bar_x, bar_w, row_h = 760, 300, 380, 40
    svg = [f'<svg class="funnel" viewBox="0 0 {W} {row_h * len(fun) + 8}" role="img" aria-label="Where the {scanned:,} filings went">']
    for i, (label, n, removed) in enumerate(fun):
        y = i * row_h + 4
        bw = max(2, bar_w * n / scanned)
        cls = "fb last" if i == len(fun) - 1 else ("fb pass" if i == len(fun) - 2 else "fb")
        svg.append(f'<text class="fl" x="{bar_x - 14}" y="{y + 22}" text-anchor="end">{esc(label)}</text>')
        svg.append(f'<rect class="{cls}" x="{bar_x}" y="{y + 6}" width="{bw:.1f}" height="24" rx="4"/>')
        svg.append(f'<text class="fn" x="{bar_x + bw + 8:.1f}" y="{y + 23}">{n:,}</text>')
        if removed:
            svg.append(f'<text class="fc" x="{W - 2}" y="{y + 23}" text-anchor="end">{removed:,} cut</text>')
    svg.append("</svg>")

    tiles = []
    for r in rows:
        amt = f'sold of {money(r["offering_usd"])}' if r["offering_usd"] else "sold, no round size set"
        tiles.append(
            f'<button type="button" class="ddt fit-{r["fit"]}" data-acc="{esc(r["accession"])}" data-fit="{r["fit"]}" data-top="{1 if r["rank"] <= 5 else 0}">'
            f'<span class="badge b-{r["fit"]}">{FIT_LABEL[r["fit"]]}</span>'
            f'<b>{esc(name(r["company"]))}</b>'
            f'<span class="loc">{esc(title_case(r["city"]))}, {esc(r["state"])} · inc. {esc(r["incorporated"])}</span>'
            f'<span class="amt"><em>{money(r["sold_usd"])}</em> {amt}</span>'
            f'<span class="does">{esc(r["does"])}</span>'
            "</button>"
        )
    data = {
        r["accession"]: {
            "name": name(r["company"]),
            "fit": FIT_LABEL[r["fit"]],
            "does": r["does"],
            "why": r["why"],
            "loc": f'{title_case(r["city"])}, {r["state"]}',
            "inc": r["incorporated"],
            "industry": r["industry"],
            "offer": money(r["offering_usd"]) if r["offering_usd"] else "a round with no size set",
            "sold": money(r["sold_usd"]),
            "investors": r["investors_so_far"],
            "first_sale": r["first_sale"] or "yet to occur",
            "filed": r["filed"],
            "execs": len(r["executives"]),
            "securities": ", ".join(r["securities"]) or "not stated",
            "edgar": r["links"]["filing_index"],
        }
        for r in rows
    }

    ind = snapshot["breakdown"]["by_industry"][:6]
    ind_max = ind[0]["count"]
    ind_rows = "".join(
        f'<div class="ib"><span>{esc(x["name"])}</span><i style="width:{100 * x["count"] / ind_max:.1f}%"></i><b>{x["count"]}</b></div>'
        for x in ind
    )

    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Form D Deal Desk</title>
<meta name="description" content="A live MCP server over SEC Form D filings, set up inside Sauna as a seed fund's deal desk. In the week of Dec 7 to 11, 2026 it screened {scanned:,} filings; {passed} passed the fund's rules and Sauna called {strong} strong fits.">
<style>
{css}
/* ---- page-specific rules ---- */
.sumbar{{display:flex;flex-wrap:wrap;gap:10px 36px;padding:18px 24px;border-bottom:1px solid var(--rule)}}
.sumbar div b{{display:block;font:300 40px/1 var(--serif);font-variant-numeric:tabular-nums}}
.sumbar div span{{color:var(--ink-2);font-size:13px}}
.boardwrap{{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:0}}
.board{{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;padding:18px 24px 22px}}
.ddt{{all:unset;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;padding:14px;border:1px solid var(--rule);border-radius:12px;background:var(--paper);cursor:pointer;transition:transform .2s var(--ease),box-shadow .2s}}
.ddt:hover,.ddt:focus-visible,.ddt[aria-current=true]{{transform:translateY(-2px);box-shadow:0 8px 16px -10px rgb(27 26 23/.45)}}
.ddt:focus-visible{{outline:2px solid var(--ink);outline-offset:2px}}
.ddt[aria-current=true]{{border-color:var(--ink)}}
.ddt[hidden]{{display:none}}
.ddt b{{font:300 19px/1.2 var(--serif)}}
.ddt .loc,.ddt .does{{color:var(--ink-2);font-size:13px;line-height:1.35}}
.ddt .amt{{font-size:14px}}.ddt .amt em{{font-style:normal;font-weight:500}}
.badge{{align-self:flex-start;font:500 11px/1 var(--mono);letter-spacing:.06em;padding:5px 8px;border-radius:999px;border:1px solid var(--rule)}}
.b-strong{{background:var(--green-wash);color:var(--green);border-color:var(--green-wash)}}
.b-maybe{{border-color:var(--ink);color:var(--ink)}}
.b-unknown{{border:1px dashed var(--ink);color:var(--ink)}}
.legend .unk{{border:1.5px dashed var(--ink)}}
.b-pass{{background:var(--ink);color:var(--paper);border-color:var(--ink)}}
.ddp{{border-left:1px solid var(--rule);padding:20px 22px;font-size:14px}}
.ddp h3{{margin:8px 0 4px;font:300 24px/1.2 var(--serif)}}
.ddp p{{margin:0 0 10px;color:var(--ink-2)}}
.ddp dl{{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:12px 0}}
.ddp dt{{color:var(--ink-2)}}.ddp dd{{margin:0;font-variant-numeric:tabular-nums}}
.funnel{{width:100%;height:auto;display:block;margin:8px 0 0}}
.funnel .fl{{font:400 14px var(--sans);fill:var(--ink)}}
.funnel .fn{{font:500 14px var(--mono);fill:var(--ink)}}
.funnel .fc{{font:400 13px var(--mono);fill:var(--ink-2)}}
.funnel .fb{{fill:var(--ink-2);opacity:.35}}
.funnel .fb.pass{{fill:var(--ink);opacity:1}}
.funnel .fb.last{{fill:var(--green);opacity:1}}
.pieces{{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:8px}}
.pieces div{{border:1px solid var(--rule);border-radius:16px;background:#f7f7f5;padding:18px 20px}}
.pieces h3{{margin:0 0 6px;font:300 21px/1.2 var(--serif)}}
.pieces p{{margin:0;font-size:15px;color:var(--ink-2)}}
.live{{border:1px solid var(--rule);border-radius:16px;background:#f7f7f5;padding:20px 22px}}
.live .ctl{{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center}}
.live .seg{{margin:0}}
.run{{min-height:38px;padding:0 18px;border:0;border-radius:999px;background:var(--ink);color:var(--paper);font:500 14px/1 var(--sans);cursor:pointer}}
.run[disabled]{{opacity:.5;cursor:wait}}
#live-out{{margin-top:16px;font-size:14px}}
#live-out .lsum{{color:var(--ink-2);margin:0 0 10px}}
#live-out table{{width:100%}}
.endpoint{{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px;font-size:14px;color:var(--ink-2)}}
.endpoint code{{font:400 13px var(--mono);background:var(--paper);border:1px solid var(--rule);border-radius:8px;padding:6px 10px;overflow-wrap:anywhere;color:var(--ink)}}
.copy{{min-height:30px;padding:0 12px;border:1px solid var(--rule);border-radius:999px;background:var(--paper);font:500 13px/1 var(--sans);cursor:pointer}}
.ibars{{display:grid;gap:6px;margin-top:10px;max-width:560px}}
.ib{{display:grid;grid-template-columns:13em minmax(0,1fr) 3em;align-items:center;gap:10px;font-size:14px}}
.ib i{{display:block;height:14px;border-radius:3px;background:var(--ink-2);opacity:.4}}
.ib b{{font:500 13px var(--mono);text-align:right}}
.split{{display:grid;grid-template-columns:1fr 1fr;gap:16px}}
.split div{{border:1px solid var(--rule);border-radius:16px;padding:18px 20px;background:#f7f7f5}}
.split h3{{margin:0 0 6px;font:300 21px/1.2 var(--serif)}}
.split ul{{margin:0;padding-left:18px;font-size:15px}}
@media (max-width:1000px){{.boardwrap{{grid-template-columns:minmax(0,1fr)}}.ddp{{border-left:0;border-top:1px solid var(--rule)}}}}
@media (max-width:640px){{.board{{padding:14px 18px;grid-template-columns:1fr 1fr}}.sumbar{{padding:16px 18px;gap:10px 24px}}.sumbar div b{{font-size:32px}}
 .pieces,.split{{grid-template-columns:1fr}}.ib{{grid-template-columns:8.5em minmax(0,1fr) 2.5em}}
 .funnel .fl{{font-size:17px}}.funnel .fn,.funnel .fc{{font-size:16px}}}}
@media (max-width:420px){{.board{{grid-template-columns:1fr}}}}
@media (prefers-reduced-motion:reduce){{.ddt{{transition:none}}}}
</style></head><body><main>

<div class="head">
<h1>Form D Deal Desk</h1>
<p class="lead">A live MCP server that reads every new private-raise notice (SEC Form D) as EDGAR publishes it and screens each one against a seed fund's rules. Connected to Sauna, an AI teammate, with a skill, a weekday morning routine and a deal board app, it gives a partner a short list of new raises to look at each morning.</p>
</div>

<section class="verdict" aria-labelledby="verdict-h">
  <div class="vhead"><h2 id="verdict-h">One real week: Dec 7 to 11, 2026</h2><p>Example fund rules: <b>CA, NY, WA, MA or TX; $1M to $8M; technology and business services industries; incorporated within 3 years</b></p></div>
  <div class="sumbar">
    <div><b>{scanned:,}</b><span>Form D filings screened</span></div>
    <div><b>{passed}</b><span>passed the fund's rules</span></div>
    <div><b>{strong}</b><span>strong fits, by Sauna</span></div>
    <div><b>{maybe}</b><span>maybes, 1 of them can't tell</span></div>
  </div>
  <div style="padding:16px 24px 0"><div class="seg" role="radiogroup" aria-label="Which companies to show">
    <button type="button" role="radio" aria-checked="true" data-f="top">Sauna's top five&nbsp; <span>5</span></button>
    <button type="button" role="radio" aria-checked="false" data-f="all">Everything that passed&nbsp; <span>{passed}</span></button>
  </div></div>
  <div class="boardwrap">
    <div class="board" id="board">{''.join(tiles)}</div>
    <div class="ddp" id="panel" aria-live="polite"></div>
  </div>
  <div class="legend"><span><i class="pass"></i>Strong</span><span><i class="fail"></i>Maybe</span><span><i class="unk"></i>Can't tell</span><span><i class="crit"></i>Pass</span><span>Each tile is one filing. Select one to read Sauna's reasoning and open it on EDGAR.</span></div>
</section>

<div class="layout">
<div class="content">
  <h2 id="why">Why a deal desk</h2>
  <p class="point">About 250 Form D notices land on EDGAR every business day. A new one is often the first public sign that a startup raised money, and most are noise for any one fund: amendments, pooled funds, real estate, the wrong state. <b>The server applies the fund's hard rules in code, so the model only reads the few that pass</b> and spends its judgment on fit, not on filtering a thousand rows.</p>

  <h2 id="funnel">Where the {scanned:,} filings went</h2>
  <p class="note">Each rule removes filings in the order the code checks it. Bars are to scale.</p>
  {''.join(svg)}

  <h2 id="try">Try the server</h2>
  <div class="live">
    <div class="ctl">
      <div class="seg" role="radiogroup" aria-label="Window">
        <button type="button" role="radio" aria-checked="true" data-days="1">Latest day</button>
        <button type="button" role="radio" aria-checked="false" data-days="5">Last 5 days</button>
      </div>
      <div class="seg" role="radiogroup" aria-label="Rules">
        <button type="button" role="radio" aria-checked="true" data-rules="fund">Example fund rules</button>
        <button type="button" role="radio" aria-checked="false" data-rules="none">Every first notice</button>
      </div>
      <button type="button" class="run" id="run">Run the screen</button>
    </div>
    <div id="live-out"><p class="lsum">This calls the live server's <code>search_raises</code> tool from your browser. Nothing is stored.</p></div>
    <div class="endpoint">Connect it to any MCP client, no key needed: <code id="ep">{ENDPOINT}</code><button type="button" class="copy" id="copy">Copy</button></div>
  </div>

  <h2 id="sauna">Set up inside Sauna</h2>
  <p class="note">Sauna is an AI teammate that works in iMessage, Slack, email and its own app. The desk went in the way a forward deployed engineer would set it up for a fund, using only Sauna's own features.</p>
  <div class="pieces">
    <div><h3>Connection</h3><p>The server added as a custom MCP connection, with four read-only tools: search_raises, get_filing, industry_breakdown, desk_status.</p></div>
    <div><h3>Skill</h3><p>form-d-deal-screen holds the fund's thesis and how to write a brief: up to five companies, a fit call with a reason, never contact a founder.</p></div>
    <div><h3>Morning routine</h3><p>Weekdays at 7:30 AM Pacific it screens the latest published day. On Fridays it adds a weekly note with counts and the busiest industries.</p></div>
    <div><h3>Deal board app</h3><p>A private Sauna app on the same connection: New, Looking, Meeting set and Passed, a reason required for every pass, and a Pull this week button that adds new raises. Its counts come from the server, never typed. <a href="https://deal-board-preview-h22b5zg5.sauna.new/">See a read-only copy</a>.</p></div>
  </div>

  <h2 id="split">Code decides, the model judges</h2>
  <div class="split">
    <div><h3>In code, every time</h3><ul><li>State, industry, round size and age of the company</li><li>Amendments and pooled funds removed</li><li>Every number read straight from the filing</li><li>Counts of why each filing was cut</li></ul></div>
    <div><h3>By Sauna, on what passes</h3><ul><li>What the company does, from the web</li><li>Strong, maybe or pass, with a reason</li><li>What it could not verify, said out loud</li><li>Nothing sent to anyone outside the fund</li></ul></div>
  </div>
  <p class="note">Every dollar figure, investor count and year in Sauna's review of this week was checked against the server's own output: all match. Judgment is less stable than the numbers. When Sauna judged the same 13 again to seed the deal board, both strong fits held and 2 maybes came back strong, so a pilot should have someone mark each pick as useful or not from day one.</p>

  <h2 id="week">The week's first notices, by industry</h2>
  <p class="note">{snapshot['breakdown']['first_notices_from_operating_companies']} first notices from operating companies, Dec 7 to 11, from industry_breakdown. Top six industries:</p>
  <div class="ibars">{ind_rows}</div>
</div>

<aside class="side" aria-label="About this build">
  <nav aria-label="On this page"><a href="#verdict-h">The week's board</a><a href="#why">Why a deal desk</a><a href="#funnel">Where the filings went</a><a href="#try">Try the server</a><a href="#sauna">Set up inside Sauna</a><a href="#split">Code and model</a></nav>
  <div><h3>Data</h3><p>Filings are real and public, from SEC EDGAR (Form D, daily indexes, Dec 7 to 11, 2026). The fund, "Northline Seed", and its rules are invented for the example. Fit calls and what each company does come from Sauna's recorded review, which used web search; they are opinions, not checked facts.</p></div>
  <div><h3>Run it yourself</h3><p>Cloudflare Workers and D1, TypeScript. Tests use fixture filings. The README covers the database and secrets.</p><pre>npm ci
npm test
npx wrangler deploy</pre></div>
  <div><a class="pill" href="https://github.com/pg2342-hub/form-d-deal-desk">Code on GitHub</a></div>
</aside>
</div>
</main>
<script>
const DATA={json.dumps(data)};
const EP={json.dumps(ENDPOINT)};
const RULES={json.dumps(snapshot['thesis'])};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}}[c]));
const panel=document.getElementById('panel');
const tiles=[...document.querySelectorAll('.ddt')];
function show(acc){{
 const d=DATA[acc];if(!d)return;
 tiles.forEach(t=>t.setAttribute('aria-current',String(t.dataset.acc===acc)));
 panel.innerHTML=`<span class="badge b-${{tiles.find(t=>t.dataset.acc===acc).dataset.fit}}">${{esc(d.fit)}}</span><h3>${{esc(d.name)}}</h3><p>${{esc(d.does)}}.${{d.why?' '+esc(d.why):''}}</p>
 <dl><dt>Where</dt><dd>${{esc(d.loc)}}</dd><dt>Industry</dt><dd>${{esc(d.industry)}}</dd><dt>Round</dt><dd>${{esc(d.sold)}} sold of ${{esc(d.offer)}}</dd><dt>Investors</dt><dd>${{d.investors}} so far</dd><dt>Incorporated</dt><dd>${{esc(d.inc)}}</dd><dt>First sale</dt><dd>${{esc(d.first_sale)}}</dd><dt>Filed</dt><dd>${{esc(d.filed)}}</dd><dt>Executives named</dt><dd>${{esc(d.execs)}}</dd></dl>
 <a class="pill" href="${{esc(d.edgar)}}" target="_blank" rel="noopener">Open the filing on EDGAR</a>`;
}}
tiles.forEach(t=>t.addEventListener('click',()=>show(t.dataset.acc)));
function filter(f){{tiles.forEach(t=>t.hidden=f==='top'&&t.dataset.top!=='1');}}
function wire(group,fn){{const bs=[...group.querySelectorAll('button')];bs.forEach(b=>b.addEventListener('click',()=>{{bs.forEach(x=>x.setAttribute('aria-checked',String(x===b)));fn&&fn(b);}}));}}
const segs=document.querySelectorAll('.seg');
wire(segs[0],b=>filter(b.dataset.f));wire(segs[1]);wire(segs[2]);
filter('top');show(tiles[0].dataset.acc);
const out=document.getElementById('live-out'),run=document.getElementById('run');
const money=n=>n==null?'no set size':n>=1e6?'$'+(n/1e6).toFixed(2).replace(/\\.?0+$/,'')+'M':n>=1e3?'$'+Math.round(n/1e3).toLocaleString()+'K':'$'+n;
async function call(name,args){{
 const r=await fetch(EP,{{method:'POST',headers:{{'content-type':'application/json',accept:'application/json, text/event-stream'}},body:JSON.stringify({{jsonrpc:'2.0',id:1,method:'tools/call',params:{{name,arguments:args}}}})}});
 const j=await r.json();if(j.error)throw new Error(j.error.message);if(j.result.isError)throw new Error(j.result.content[0].text);return JSON.parse(j.result.content[0].text);
}}
run.addEventListener('click',async()=>{{
 const days=+document.querySelector('[data-days][aria-checked=true]').dataset.days;
 const fund=document.querySelector('[data-rules][aria-checked=true]').dataset.rules==='fund';
 const args=Object.assign({{days,limit:fund?50:30}},fund?RULES:{{}});
 run.disabled=true;run.textContent='Running';
 try{{
  const s=await call('search_raises',args);
  const rows=(s.results||[]).map(r=>`<tr><td><b>${{esc(r.company)}}</b><div class="ch">${{esc(r.city||'')}}, ${{esc(r.state||'')}} · ${{esc(r.industry||'')}}</div></td><td class="n">${{money(r.sold_usd)}} of ${{money(r.offering_usd)}}</td><td class="n">${{esc(r.incorporated||'')}}</td><td class="n">${{esc(r.filed)}}</td></tr>`).join('');
  const top=(s.cut_reasons||[]).slice(0,3).map(c=>`${{c.count.toLocaleString()}} ${{esc(c.reason.replace(/"\\.\\.\\."/,'').replace(/ ?\\$ ?/g,' ').trim())}}`).join('; ');
  out.innerHTML=`<p class="lsum"><b>${{s.scanned.toLocaleString()}}</b> filings from ${{esc(s.window.since)}} to ${{esc(s.window.until)}}; <b>${{s.passed}}</b> passed${{s.passed>(s.results||[]).length?`, first ${{s.results.length}} shown`:''}}.${{top?' Most cut: '+top+'.':''}}</p>`+(rows?`<div class="scroll"><table class="t"><thead><tr><th>Company</th><th>Sold of round</th><th>Inc.</th><th>Filed</th></tr></thead><tbody>${{rows}}</tbody></table></div>`:'<p>No filing passed these rules in this window.</p>');
 }}catch(e){{out.innerHTML='<p class="lsum">The server did not answer ('+esc(e.message)+'). The recorded week above is unchanged.</p>';}}
 run.disabled=false;run.textContent='Run the screen';
}});
document.getElementById('copy').addEventListener('click',async e=>{{try{{await navigator.clipboard.writeText(EP);e.target.textContent='Copied';}}catch(_){{e.target.textContent='Select and copy';}}}});
</script></body></html>
"""
    return page


def starter_css() -> str:
    starter = Path(__file__).resolve().parents[2] / "build-standards" / "templates" / "starter.html"
    if starter.exists():
        t = starter.read_text(encoding="utf-8")
        m = re.search(r"<style>\n(.*?)/\* ---- page-specific rules go here ---- \*/", t, re.S)
        css = m.group(1)
        STARTER.write_text(css, encoding="utf-8")
        return css
    return STARTER.read_text(encoding="utf-8")


if __name__ == "__main__":
    snap, labs, out = sys.argv[1:4]
    labels = json.loads(Path(labs).read_text())
    labels.pop("_note", None)
    Path(out).write_text(build(json.loads(Path(snap).read_text()), labels, starter_css()), encoding="utf-8")
    print("wrote", out)
