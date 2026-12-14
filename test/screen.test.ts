import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseFormD } from "../src/formd";
import { check, summarize, type Filing } from "../src/screen";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const startup: Filing = { ...parseFormD(fx("formd_startup.xml"), "0009999001-26-000001"), form: "D", filedDate: "2026-12-09" };
const fund: Filing = { ...parseFormD(fx("formd_fund.xml"), "0009999002-26-000003"), form: "D/A", filedDate: "2026-12-09" };

describe("check", () => {
  it("passes a fitting startup and cuts the fund by default", () => {
    expect(check(startup, {}).pass).toBe(true);
    const v = check(fund, {});
    expect(v.pass).toBe(false);
    expect(v.reasons).toEqual(["amendment to an earlier notice", "pooled investment fund, not an operating company"]);
  });

  it("applies a seed-stage thesis", () => {
    const thesis = { states: ["CA", "NY"], industryGroups: ["other technology", "Computers"], minOffering: 1_000_000, maxOffering: 15_000_000, incorporatedWithinYears: 5, equityOnly: true };
    expect(check(startup, thesis)).toEqual({ pass: true, reasons: [] });
    expect(check({ ...startup, state: "TX" }, thesis).reasons).toEqual(["issuer state TX not in CA/NY"]);
    expect(check({ ...startup, totalOffering: 40_000_000 }, thesis).reasons).toEqual(["offering $40,000,000 above $15,000,000"]);
    expect(check({ ...startup, yearOfInc: "2012" }, thesis).reasons).toEqual(["incorporated 2012, older than 5 years"]);
    expect(check({ ...startup, securities: ["debt"] }, thesis).reasons).toEqual(["securities offered: debt (no equity)"]);
  });

  it("keeps indefinite sizes unless told not to", () => {
    const s = { ...startup, totalOffering: null };
    expect(check(s, { minOffering: 1_000_000 }).pass).toBe(true);
    expect(check(s, { minOffering: 1_000_000, includeUnknownSize: false }).reasons).toEqual(["offering size not stated"]);
  });

  it("can include amendments and funds when asked", () => {
    expect(check(fund, { includeAmendments: true, includeFunds: true }).pass).toBe(true);
  });
});

describe("summarize", () => {
  it("lists executives only", () => {
    const s = summarize(startup);
    expect(s.executives).toEqual(["Ada Example"]);
    expect(s.offering_usd).toBe(6_000_000);
    expect(s.first_sale).toBe("2026-11-20");
  });
});
