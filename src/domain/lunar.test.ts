import { describe, expect, it } from "vitest";
import { lunarLabel, lunarParts } from "./lunar";

describe("lunar", () => {
  it("gives the lunar day name", () => {
    expect(lunarLabel(new Date(2026, 11, 31))).toBe("廿三"); // 十一月廿三
    expect(lunarLabel(new Date(2026, 1, 16))).toBe("廿九"); // 腊月廿九
  });
  it("names the month on its first day", () => {
    expect(lunarLabel(new Date(2026, 1, 17))).toBe("正月"); // 春节 2026-02-17
  });
  it("returns parts", () => {
    expect(lunarParts(new Date(2026, 11, 31))).toEqual({ month: "十一月", day: 23 });
  });
});
