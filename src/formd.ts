// Parses the primary_doc.xml of an SEC Form D (Notice of Exempt Offering of Securities).
// Workers have no DOMParser, and Form D XML is flat and regular, so this uses small,
// tested tag helpers instead of a full XML parser.

export interface RelatedPerson {
  name: string;
  relationships: string[];
}

export interface FormD {
  accession: string;
  cik: string;
  entityName: string;
  entityType: string | null;
  yearOfInc: string | null;
  state: string | null; // issuer address state or country code
  city: string | null;
  industryGroup: string | null;
  investmentFundType: string | null;
  revenueRange: string | null;
  isAmendment: boolean;
  dateOfFirstSale: string | null; // YYYY-MM-DD, or null when "yet to occur"
  yetToOccur: boolean;
  securities: string[]; // equity, debt, option, pooled_fund, ...
  exemptions: string[]; // 06b, 06c, 3C.1, ...
  totalOffering: number | null; // null when "Indefinite"
  totalSold: number | null;
  totalRemaining: number | null;
  investorsSoFar: number | null;
  hasNonAccredited: boolean;
  minimumInvestment: number | null;
  salesCommission: number | null;
  findersFee: number | null;
  hasBroker: boolean;
  relatedPersons: RelatedPerson[];
  signedName: string | null;
  signedTitle: string | null;
  signedDate: string | null;
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .trim();

/** First <tag>...</tag> block (namespace prefixes ignored). */
export function block(xml: string, tag: string): string | null {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`);
  const m = xml.match(re);
  return m ? m[1] : null;
}

/** Every <tag>...</tag> block. */
export function blocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, "g");
  return [...xml.matchAll(re)].map((m) => m[1]);
}

export function text(xml: string | null, tag: string): string | null {
  if (!xml) return null;
  const b = block(xml, tag);
  if (b === null) return null;
  const v = decode(b.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  return v === "" ? null : v;
}

export function texts(xml: string | null, tag: string): string[] {
  if (!xml) return [];
  return blocks(xml, tag)
    .map((b) => decode(b.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")))
    .filter((v) => v !== "");
}

const truthy = (v: string | null) => v !== null && /^(true|y|yes|1)$/i.test(v);

/** Dollar amounts: plain digits, or "Indefinite" / missing -> null. */
export function money(v: string | null): number | null {
  if (v === null) return null;
  const clean = v.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  return Math.round(Number(clean));
}

const SECURITY_FLAGS: Array<[string, string]> = [
  ["isEquityType", "equity"],
  ["isDebtType", "debt"],
  ["isOptionToAcquireType", "option"],
  ["isSecurityToBeAcquiredType", "security_on_exercise"],
  ["isPooledInvestmentFundType", "pooled_fund"],
  ["isTenantInCommonType", "tenant_in_common"],
  ["isMineralPropertyType", "mineral_property"],
  ["isOtherType", "other"],
];

export function parseFormD(xml: string, accession: string): FormD {
  const issuer = block(xml, "primaryIssuer");
  const addr = issuer ? block(issuer, "issuerAddress") : null;
  const offering = block(xml, "offeringData");
  const industry = offering ? block(offering, "industryGroup") : null;
  const filingType = offering ? block(offering, "typeOfFiling") : null;
  const firstSale = filingType ? block(filingType, "dateOfFirstSale") : null;
  const secs = offering ? block(offering, "typesOfSecuritiesOffered") : null;
  const amounts = offering ? block(offering, "offeringSalesAmounts") : null;
  const investors = offering ? block(offering, "investors") : null;
  const comp = offering ? block(offering, "salesCommissionsFindersFees") : null;
  const sig = block(xml, "signature");

  const yearBlock = issuer ? block(issuer, "yearOfInc") : null;

  const securities: string[] = [];
  if (secs) {
    for (const [tag, label] of SECURITY_FLAGS) if (truthy(text(secs, tag))) securities.push(label);
  }

  const people: RelatedPerson[] = blocks(xml, "relatedPersonInfo").map((p) => {
    const nameB = block(p, "relatedPersonName");
    const name = [text(nameB, "firstName"), text(nameB, "middleName"), text(nameB, "lastName")]
      .filter(Boolean)
      .join(" ");
    const rels = texts(block(p, "relatedPersonRelationshipList"), "relationship");
    return { name, relationships: rels };
  });

  const salesComp = blocks(xml, "recipient");
  const commission = money(text(comp ? block(comp, "salesCommissions") : null, "dollarAmount"));
  const finders = money(text(comp ? block(comp, "findersFees") : null, "dollarAmount"));

  return {
    accession,
    cik: (text(issuer, "cik") ?? "").replace(/^0+/, ""),
    entityName: text(issuer, "entityName") ?? "",
    entityType: text(issuer, "entityType"),
    yearOfInc:
      text(yearBlock, "value") ??
      (yearBlock && truthy(text(yearBlock, "overFiveYears")) ? "over 5 years" : null) ??
      (yearBlock && truthy(text(yearBlock, "withinFiveYears")) ? "within 5 years" : null) ??
      (yearBlock && truthy(text(yearBlock, "yetToBeFormed")) ? "yet to be formed" : null),
    state: text(addr, "stateOrCountry"),
    city: text(addr, "city"),
    industryGroup: text(industry, "industryGroupType"),
    investmentFundType: text(industry ? block(industry, "investmentFundInfo") : null, "investmentFundType"),
    revenueRange: text(offering ? block(offering, "issuerSize") : null, "revenueRange") ??
      text(offering ? block(offering, "issuerSize") : null, "aggregateNetAssetValueRange"),
    isAmendment: truthy(text(filingType, "isAmendment")),
    dateOfFirstSale: text(firstSale, "value"),
    yetToOccur: truthy(text(firstSale, "yetToOccur")),
    securities,
    exemptions: texts(offering ? block(offering, "federalExemptionsExclusions") : null, "item"),
    totalOffering: money(text(amounts, "totalOfferingAmount")),
    totalSold: money(text(amounts, "totalAmountSold")),
    totalRemaining: money(text(amounts, "totalRemaining")),
    investorsSoFar: (() => {
      const v = text(investors, "totalNumberAlreadyInvested");
      return v && /^\d+$/.test(v) ? Number(v) : null;
    })(),
    hasNonAccredited: truthy(text(investors, "hasNonAccreditedInvestors")),
    minimumInvestment: money(text(offering, "minimumInvestmentAccepted")),
    salesCommission: commission,
    findersFee: finders,
    hasBroker: salesComp.length > 0,
    relatedPersons: people,
    signedName: text(sig, "nameOfSigner"),
    signedTitle: text(sig, "signatureTitle"),
    signedDate: text(sig, "signatureDate"),
  };
}
