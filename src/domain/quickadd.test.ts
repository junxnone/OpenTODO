import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "./quickadd";

// Wednesday, 2026-12-30 (local).
const NOW = new Date(2026, 11, 30, 10, 0, 0);
const p = (s: string) => parseQuickAdd(s, NOW);

describe("parseQuickAdd", () => {
  it("returns a plain title untouched", () => {
    expect(p("买牛奶")).toEqual({ title: "买牛奶" });
  });

  it("parses relative days", () => {
    expect(p("买牛奶 今天").due).toBe("2026-12-30");
    expect(p("买牛奶 明天").due).toBe("2026-12-31");
    expect(p("买牛奶 后天").due).toBe("2027-01-01");
    expect(p("买牛奶 大后天").due).toBe("2027-01-02");
  });

  it("parses weekdays: upcoming, today, and next week", () => {
    expect(p("开会 周五").due).toBe("2027-01-01");
    expect(p("开会 周三").due).toBe("2026-12-30"); // today is Wednesday
    expect(p("开会 周一").due).toBe("2027-01-04");
    expect(p("开会 星期日").due).toBe("2027-01-03");
    expect(p("开会 下周一").due).toBe("2027-01-04");
    expect(p("开会 下周五").due).toBe("2027-01-08");
  });

  it("parses explicit dates and rolls past ones into next year/month", () => {
    expect(p("x 12月31日").due).toBe("2026-12-31");
    expect(p("x 1月5日").due).toBe("2027-01-05");
    expect(p("x 12月1号").due).toBe("2027-12-01");
    expect(p("x 2027-03-09").due).toBe("2027-03-09");
    expect(p("x 3/9").due).toBe("2027-03-09");
    expect(p("x 31号").due).toBe("2026-12-31");
    expect(p("x 15号").due).toBe("2027-01-15");
  });

  it("ignores impossible dates and keeps them in the title", () => {
    const r = p("x 2月30日");
    expect(r.due).toBeUndefined();
    expect(r.title).toBe("x 2月30日");
  });

  it("parses priority and list", () => {
    expect(p("写报告 !p1 #work")).toEqual({ title: "写报告", priority: 1, list: "work" });
    expect(p("写报告 !0")).toEqual({ title: "写报告", priority: 0 });
  });

  it("combines everything in any order", () => {
    expect(p("#home 明天 买牛奶 !p2")).toEqual({
      title: "买牛奶",
      due: "2026-12-31",
      priority: 2,
      list: "home",
    });
  });

  it("does not mistake words that merely start with a date word", () => {
    expect(p("周一例会").due).toBeUndefined();
    expect(p("周一例会").title).toBe("周一例会");
    expect(p("明天的会议").title).toBe("明天的会议");
  });

  it("uses only the first date token", () => {
    const r = p("x 明天 后天");
    expect(r.due).toBe("2026-12-31");
    expect(r.title).toBe("x 后天");
  });

  it("keeps the input as the title when only metadata was typed", () => {
    expect(p("明天")).toEqual({ title: "明天" });
    expect(p("!p1 #work")).toEqual({ title: "!p1 #work" });
  });

  it("handles month-end and year-end rollovers", () => {
    const jan31 = parseQuickAdd("x 30号", new Date(2027, 0, 31));
    expect(jan31.due).toBe("2027-03-30"); // Feb has no 30th; first month that does
    expect(parseQuickAdd("x 明天", new Date(2026, 11, 31)).due).toBe("2027-01-01");
  });
});

describe("parseQuickAdd (English keywords)", () => {
  it("parses today / tomorrow, case-insensitively", () => {
    expect(p("buy milk today")).toEqual({ title: "buy milk", due: "2026-12-30" });
    expect(p("buy milk Tomorrow").due).toBe("2026-12-31");
    expect(p("buy milk tmr").due).toBe("2026-12-31");
  });

  it("parses weekday names: upcoming, today, and next week", () => {
    expect(p("meeting fri").due).toBe("2027-01-01");
    expect(p("meeting Friday").due).toBe("2027-01-01");
    expect(p("meeting wed").due).toBe("2026-12-30"); // today is Wednesday
    expect(p("meeting mon").due).toBe("2027-01-04");
    expect(p("meeting sunday").due).toBe("2027-01-03");
    expect(p("meeting next-mon").due).toBe("2027-01-04");
    expect(p("meeting next-friday").due).toBe("2027-01-08");
  });

  it("only matches whole tokens", () => {
    expect(p("monday-meeting").due).toBeUndefined();
    expect(p("todays notes").due).toBeUndefined();
  });

  it("combines with priority and list", () => {
    expect(p("report tomorrow !p1 #work")).toEqual({ title: "report", due: "2026-12-31", priority: 1, list: "work" });
  });
});
