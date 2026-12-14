// Hard filters a fund's thesis can state in code. The assistant does the soft judgment
// (is this company actually a fit?) on what passes; these rules only cut what cannot fit.

import type { FormD } from "./formd";

export interface Filing extends FormD {
  form: "D" | "D/A";
  filedDate: string;
}

export interface Screen {
  since?: string; // filed on or after, YYYY-MM-DD
  until?: string; // filed on or before
  states?: string[]; // issuer state codes, e.g. ["CA","NY"]
  industryGroups?: string[]; // Form D industry group names, matched case-insensitively
  minOffering?: number; // total offering amount, USD
  maxOffering?: number;
  minSold?: number;
  includeAmendments?: boolean; // default false: first notices only
  includeFunds?: boolean; // default false: drop pooled investment funds
  includeUnknownSize?: boolean; // default true: keep "Indefinite" offerings
  incorporatedWithinYears?: number; // e.g. 5 -> year of incorporation within 5 years of filing, or "within 5 years"
  equityOnly?: boolean; // drop debt-only rounds
  nameContains?: string;
}

export interface Verdict {
  pass: boolean;
  reasons: string[]; // why it was cut, empty when it passes
}

const FUND_INDUSTRIES = new Set(["pooled investment fund"]);
const lc = (s: string | null | undefined) => (s ?? "").toLowerCase();

export function check(f: Filing, s: Screen): Verdict {
  const r: string[] = [];
  if (s.since && f.filedDate < s.since) r.push(`filed ${f.filedDate}, before ${s.since}`);
  if (s.until && f.filedDate > s.until) r.push(`filed ${f.filedDate}, after ${s.until}`);
  if (!s.includeAmendments && (f.isAmendment || f.form === "D/A")) r.push("amendment to an earlier notice");
  if (!s.includeFunds && (f.securities.includes("pooled_fund") || FUND_INDUSTRIES.has(lc(f.industryGroup))))
    r.push("pooled investment fund, not an operating company");
  if (s.states?.length && !s.states.map((x) => x.toUpperCase()).includes((f.state ?? "").toUpperCase()))
    r.push(`issuer state ${f.state ?? "unknown"} not in ${s.states.join("/")}`);
  if (s.industryGroups?.length && !s.industryGroups.map(lc).includes(lc(f.industryGroup)))
    r.push(`industry "${f.industryGroup ?? "unknown"}" not in thesis`);
  const size = f.totalOffering;
  const keepUnknown = s.includeUnknownSize ?? true;
  if (size === null) {
    if (!keepUnknown && (s.minOffering || s.maxOffering)) r.push("offering size not stated");
  } else {
    if (s.minOffering !== undefined && size < s.minOffering) r.push(`offering $${size.toLocaleString("en-US")} below $${s.minOffering.toLocaleString("en-US")}`);
    if (s.maxOffering !== undefined && size > s.maxOffering) r.push(`offering $${size.toLocaleString("en-US")} above $${s.maxOffering.toLocaleString("en-US")}`);
  }
  if (s.minSold !== undefined && (f.totalSold ?? 0) < s.minSold) r.push(`only $${(f.totalSold ?? 0).toLocaleString("en-US")} sold so far`);
  if (s.incorporatedWithinYears !== undefined) {
    const filedYear = Number(f.filedDate.slice(0, 4));
    const y = f.yearOfInc;
    const young = y === "within 5 years" ? s.incorporatedWithinYears >= 5 : y !== null && /^\d{4}$/.test(y) && filedYear - Number(y) <= s.incorporatedWithinYears;
    if (!young) r.push(`incorporated ${y ?? "year unknown"}, older than ${s.incorporatedWithinYears} years`);
  }
  if (s.equityOnly && !f.securities.some((x) => x === "equity" || x === "option" || x === "security_on_exercise"))
    r.push(`securities offered: ${f.securities.join(", ") || "none listed"} (no equity)`);
  if (s.nameContains && !lc(f.entityName).includes(lc(s.nameContains))) r.push("name does not match");
  return { pass: r.length === 0, reasons: r };
}

/** Compact row the assistant reads: enough to judge fit without opening the filing. */
export function summarize(f: Filing) {
  return {
    accession: f.accession,
    company: f.entityName,
    filed: f.filedDate,
    state: f.state,
    city: f.city,
    industry: f.industryGroup,
    incorporated: f.yearOfInc,
    entity_type: f.entityType,
    offering_usd: f.totalOffering,
    sold_usd: f.totalSold,
    investors_so_far: f.investorsSoFar,
    first_sale: f.yetToOccur ? "yet to occur" : f.dateOfFirstSale,
    securities: f.securities,
    executives: f.relatedPersons.filter((p) => p.relationships.some((x) => /executive/i.test(x))).map((p) => p.name),
    amendment: f.isAmendment || f.form === "D/A",
  };
}
