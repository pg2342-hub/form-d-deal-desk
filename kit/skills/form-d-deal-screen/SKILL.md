---
name: form-d-deal-screen
description: Screen new SEC Form D filings (private raises) against the fund's thesis and write the morning deal brief. Use for deal flow, new raises, or the deal brief.
---

When asked for deal flow, new raises, or the morning deal brief:

1. Call `desk_status` on the Form D deal desk connection. If the latest day is older than two business days, say so first.
2. Call `search_raises` with the fund's hard rules:
   states ["CA","NY","WA","MA","TX"], industry_groups ["Other Technology","Computers","Telecommunications","Business Services"],
   min_offering 1000000, max_offering 8000000, incorporated_within_years 3. Use `days` 1 for the morning brief, 5 for the weekly review.
3. For each company that passes, look it up on the web (company site, LinkedIn, press) and fill in:
   what it sells and to whom (one line), whether it is B2B software or applied AI for a specific job, the founders named as executives on the filing and what they did before, and how far along the round is (sold vs total, investors so far).
4. Give each one a fit of strong, maybe or pass with one reason tied to the thesis. When you can't find the company online, say "can't tell" and keep it as maybe. Never guess what a company does from its name alone.
5. Every number must come from the filing (use `get_filing` when you need detail), and every company must carry its EDGAR link.
6. Never contact a founder or anyone outside the firm. You may draft a CRM entry and a note for the partner.

Output for iMessage: at most five companies, strongest first, two lines each ("Name, city, $X of $Y raised, incorporated YYYY" then "what it does; why it fits"), then one line with how many filings were screened and why most were cut.

## The fund's thesis

Northline Seed is a made-up fund used to show the setup. It is not a real firm, and nothing here describes one.

## Who we are
A 12-person seed fund. Three partners, two principals, a platform team. Partners read deal flow on their phones between meetings.

## What we invest in
- B2B software and applied AI for a specific industry or job (vertical AI, workflow tools, developer and data infrastructure).
- First institutional round: pre-seed or seed, total round $1M to $8M.
- Companies incorporated in the last three years.
- US companies, mostly in California, New York, Washington, Massachusetts and Texas.

## What we pass on
- Funds, SPVs and real estate vehicles.
- Consumer apps, crypto tokens, biotech and medical devices, hardware without software.
- Rounds above $8M (too late for us) or below $1M (friends and family).
- Amendments to rounds we already saw.

## Hard rules (applied in code, before any judgment)
| Rule | Value |
|---|---|
| Issuer states | CA, NY, WA, MA, TX |
| Form D industry groups | Other Technology, Computers, Telecommunications, Business Services |
| Total offering | $1,000,000 to $8,000,000 (Indefinite kept for review) |
| Incorporated within | 3 years |
| First notices only | yes |
| Pooled funds | excluded |

## Soft judgment (the assistant's job)
A Form D has no product description. For each company that passes the hard rules, the assistant looks the company up and answers:
1. What does it sell, and to whom? One line.
2. Is it B2B software or applied AI for a specific job? Yes, no, or can't tell.
3. Who are the founders (the executives named on the filing), and what did they do before?
4. How far along is the round (amount sold against the total, investors so far)?
5. Fit: strong, maybe, or pass, with one reason.

It never contacts a founder. It drafts the CRM entry and texts the partner the shortlist.
