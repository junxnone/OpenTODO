import { afterEach, describe, expect, it } from "vitest";
import { EN } from "./i18n.en";
import { getLang, setLang, t } from "./i18n";

afterEach(() => setLang("zh"));

describe("t()", () => {
  it("returns the Chinese text in Chinese", () => {
    setLang("zh");
    expect(t("添加")).toBe("添加");
  });

  it("returns the English text in English", () => {
    setLang("en");
    expect(t("添加")).toBe(EN["添加"]);
    expect(t("添加")).toBe("Add");
  });

  it("fills {placeholders} in both languages", () => {
    setLang("zh");
    expect(t("共 {n} 条", { n: 3 })).toBe("共 3 条");
    setLang("en");
    expect(t("共 {n} 条", { n: 3 })).toBe("3 result(s)");
  });

  it("leaves unknown placeholders alone and ignores unused params", () => {
    expect(t("共 {n} 条", { m: 1 })).toBe("共 {n} 条");
    expect(t("添加", { n: 1 })).toBe("添加");
  });

  it("falls back to the Chinese text when there is no English entry", () => {
    setLang("en");
    expect(t("这条没有翻译")).toBe("这条没有翻译");
    expect(t("这条没有翻译 {n}", { n: 2 })).toBe("这条没有翻译 2");
  });

  it("setLang switches getLang and the output", () => {
    setLang("en");
    expect(getLang()).toBe("en");
    setLang("zh");
    expect(getLang()).toBe("zh");
  });

  it("every English entry keeps the placeholders of its key (except the calendar titles)", () => {
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [zh, en] of Object.entries(EN)) {
      if (zh.startsWith("{y}")) continue;
      expect(names(en), zh).toBe(names(zh));
    }
  });
});
