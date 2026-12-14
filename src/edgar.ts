// SEC EDGAR access: the daily form index (which Form D filings arrived on a day)
// and each filing's primary_doc.xml. SEC asks for a descriptive User-Agent with a
// contact address and at most 10 requests a second.

export interface IndexRow {
  form: "D" | "D/A";
  company: string;
  cik: string;
  filedDate: string; // YYYY-MM-DD
  accession: string; // 0001234567-26-000123
}

// form.YYYYMMDD.idx: Form Type, Company Name, CIK, Date Filed, File Name.
const FORM_ROW = /^(D|D\/A)\s+(.+?)\s+(\d{1,10})\s+(\d{8}|\d{4}-\d{2}-\d{2})\s+(edgar\/data\/\S+)\s*$/;
// company.YYYYMMDD.idx: Company Name, Form Type, CIK, Date Filed, File Name (SEC stopped
// publishing form.idx for some days in Dec 2026; company.idx carries the same rows).
const COMPANY_ROW = /^(.*\S)\s+(D|D\/A)\s+(\d{1,10})\s+(\d{8}|\d{4}-\d{2}-\d{2})\s+(edgar\/data\/\S+)\s*$/;

const isoDate = (d: string) => (d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d);

/** Parse an EDGAR daily index (form.idx or company.idx layout), keeping Form D and D/A rows. */
export function parseDailyIndex(idx: string, layout: "form" | "company" = "form"): IndexRow[] {
  const out: IndexRow[] = [];
  for (const line of idx.split(/\r?\n/)) {
    let form: string, company: string, cik: string, date: string, file: string;
    if (layout === "form") {
      const m = line.match(FORM_ROW);
      if (!m) continue;
      [, form, company, cik, date, file] = m;
    } else {
      const m = line.match(COMPANY_ROW);
      if (!m) continue;
      [, company, form, cik, date, file] = m;
    }
    const acc = file.match(/(\d{10}-\d{2}-\d{6})/);
    if (!acc) continue;
    out.push({ form: form as "D" | "D/A", company: company.trim(), cik: String(Number(cik)), filedDate: isoDate(date), accession: acc[1] });
  }
  return out;
}

export function dailyIndexUrl(day: string, layout: "form" | "company" = "form"): string {
  const [y, mo, d] = day.split("-");
  const q = Math.floor((Number(mo) - 1) / 3) + 1;
  return `https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${q}/${layout}.${y}${mo}${d}.idx`;
}

export function primaryDocUrl(cik: string, accession: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}/primary_doc.xml`;
}

export function filingIndexUrl(cik: string, accession: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}/${accession}-index.htm`;
}

export function companyFilingsUrl(cik: string): string {
  return `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=D&dateb=&owner=include&count=40`;
}

export async function secFetch(url: string, userAgent: string): Promise<Response> {
  return fetch(url, { headers: { "User-Agent": userAgent, "Accept-Encoding": "gzip, deflate" } });
}

/** Business days (Mon-Fri) from `days` days ago up to today, newest first, in New York time. */
export function recentBusinessDays(now: Date, days: number): string[] {
  const out: string[] = [];
  const ny = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  for (let i = 0; i <= days; i++) {
    const d = new Date(ny);
    d.setDate(ny.getDate() - i);
    const wd = d.getDay();
    if (wd === 0 || wd === 6) continue;
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  return out;
}
