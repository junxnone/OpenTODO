/**
 * Chinese lunar calendar labels, from the platform's own calendar data (`Intl`), so no table
 * has to be shipped. If the platform can't do it the label is empty and the UI just omits it.
 */
import { getLang } from "../i18n";

const lunarFmt = (() => {
  try {
    return new Intl.DateTimeFormat("zh-u-ca-chinese", { month: "long", day: "numeric" });
  } catch {
    return null;
  }
})();

const DAY_NAMES = [
  "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
];

/** The lunar month name ("腊月", "闰四月") and day number of a date, or null if unsupported. */
export function lunarParts(d: Date): { month: string; day: number } | null {
  try {
    if (!lunarFmt) return null;
    const parts = lunarFmt.formatToParts(d);
    const month = parts.find((p) => p.type === "month")?.value;
    const day = Number(parts.find((p) => p.type === "day")?.value);
    return month && day >= 1 && day <= 30 ? { month, day } : null;
  } catch {
    return null;
  }
}

/**
 * Short lunar label for a calendar cell: the day name ("廿三"), or the month name on the first
 * day of a lunar month ("腊月"). "" when unavailable.
 */
export function lunarLabel(d: Date): string {
  // The Chinese lunar calendar is only shown in the Chinese interface.
  if (getLang() !== "zh") return "";
  const p = lunarParts(d);
  if (!p) return "";
  return p.day === 1 ? p.month : DAY_NAMES[p.day - 1];
}
