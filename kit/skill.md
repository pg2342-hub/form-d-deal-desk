# Skill: Form D deal-flow screen (paste into Sauna as a skill)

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
