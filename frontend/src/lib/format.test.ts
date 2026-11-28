import { describe, expect, it } from "vitest";
import { fmtBaht, fmtDate, fmtMwh, fmtRange, fmtTonnes } from "./format";

describe("fmtRange", () => {
  it("formats a range with grouped values and its unit", () => {
    expect(fmtRange(15_120, 28_080, "฿")).toBe("≈15,100–28,100 ฿");
  });
});

describe("worked example (20 rai sugarcane)", () => {
  it("formats tonnes, energy and baht as the spec shows them", () => {
    expect(fmtTonnes(16.8, 31.2)).toBe("≈17–31 t");
    expect(fmtMwh(25)).toBe("≈25 MWh");
    expect(fmtBaht(15_120, 28_080)).toBe("≈15,100–28,100 ฿");
  });
});

describe("fmtDate", () => {
  it("shows day and month, with the year only when it differs", () => {
    expect(fmtDate("2027-01-15", new Date("2027-01-01"))).toBe("15 Jan");
    expect(fmtDate("2027-01-15", new Date("2026-11-28"))).toBe("15 Jan 2027");
  });
});
