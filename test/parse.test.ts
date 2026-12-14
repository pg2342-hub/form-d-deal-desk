import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseFormD, money } from "../src/formd";
import { parseDailyIndex, dailyIndexUrl, primaryDocUrl, recentBusinessDays } from "../src/edgar";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("parseFormD", () => {
  it("reads an operating company's first notice", () => {
    const f = parseFormD(fx("formd_startup.xml"), "0009999001-26-000001");
    expect(f.cik).toBe("9999001");
    expect(f.entityName).toBe("Example Ledger Labs, Inc.");
    expect(f.state).toBe("CA");
    expect(f.city).toBe("SAN FRANCISCO");
    expect(f.yearOfInc).toBe("2024");
    expect(f.industryGroup).toBe("Other Technology");
    expect(f.isAmendment).toBe(false);
    expect(f.dateOfFirstSale).toBe("2026-11-20");
    expect(f.securities).toEqual(["equity", "option"]);
    expect(f.exemptions).toEqual(["06b"]);
    expect(f.totalOffering).toBe(6_000_000);
    expect(f.totalSold).toBe(5_250_000);
    expect(f.investorsSoFar).toBe(9);
    expect(f.hasBroker).toBe(false);
    expect(f.relatedPersons).toEqual([
      { name: "Ada Example", relationships: ["Executive Officer", "Director"] },
      { name: "Ben Q Sample", relationships: ["Director"] },
    ]);
    expect(f.signedTitle).toBe("Chief Executive Officer");
  });

  it("reads a fund amendment with an indefinite offering and entities", () => {
    const f = parseFormD(fx("formd_fund.xml"), "0009999002-26-000003");
    expect(f.isAmendment).toBe(true);
    expect(f.yetToOccur).toBe(true);
    expect(f.dateOfFirstSale).toBeNull();
    expect(f.totalOffering).toBeNull();
    expect(f.totalSold).toBe(212_000_000);
    expect(f.securities).toEqual(["pooled_fund"]);
    expect(f.investmentFundType).toBe("Private Equity Fund");
    expect(f.exemptions).toEqual(["06c", "3C", "3C.7"]);
    expect(f.salesCommission).toBe(1_500_000);
    expect(f.hasBroker).toBe(true);
    expect(f.yearOfInc).toBe("over 5 years");
    expect(f.signedName).toBe("Cara Example & Co");
  });

  it("treats non-numeric money as unknown", () => {
    expect(money("Indefinite")).toBeNull();
    expect(money(" $1,250,000 ")).toBe(1_250_000);
    expect(money(null)).toBeNull();
  });
});

describe("EDGAR index", () => {
  it("keeps only D and D/A rows, including names with double spaces and padded CIKs", () => {
    const rows = parseDailyIndex(fx("form.20261209.idx"));
    expect(rows.map((r) => [r.form, r.cik, r.accession])).toEqual([
      ["D", "9999001", "0009999001-26-000001"],
      ["D/A", "9999002", "0009999002-26-000003"],
      ["D", "9999003", "0009999003-26-000002"],
    ]);
    expect(rows[2].company).toBe("EXAMPLE  DOUBLE  SPACE  CO");
    expect(rows[0].filedDate).toBe("2026-12-09");
  });

  it("reads the company.idx layout (company name first)", () => {
    const rows = parseDailyIndex(fx("company.20261211.idx"), "company");
    expect(rows.map((r) => [r.company, r.form, r.cik, r.accession])).toEqual([
      ["Example Ledger Labs, Inc.", "D", "9999001", "0009999001-26-000004"],
      ["EXAMPLE  DOUBLE  SPACE  CO", "D/A", "9999003", "0009999003-26-000005"],
      ["EXAMPLE FORM D/A LIKE NAME LLC", "D", "9999004", "0009999004-26-000001"],
    ]);
  });

  it("builds EDGAR URLs", () => {
    expect(dailyIndexUrl("2026-12-11", "company")).toBe("https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/company.20261211.idx");
    expect(dailyIndexUrl("2026-12-09")).toBe("https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/form.20261209.idx");
    expect(dailyIndexUrl("2027-01-04")).toContain("/2027/QTR1/form.20270104.idx");
    expect(primaryDocUrl("9999001", "0009999001-26-000001")).toBe(
      "https://www.sec.gov/Archives/edgar/data/9999001/000999900126000001/primary_doc.xml",
    );
  });

  it("lists weekdays only, newest first, in New York time", () => {
    // Monday 2026-12-14 07:00 UTC is Monday 02:00 in New York.
    expect(recentBusinessDays(new Date("2026-12-14T07:00:00Z"), 4)).toEqual(["2026-12-14", "2026-12-11", "2026-12-10"]);
    // Monday 03:00 UTC is still Sunday night in New York.
    expect(recentBusinessDays(new Date("2026-12-14T03:00:00Z"), 2)).toEqual(["2026-12-11"]);
  });
});
