import { useSyncExternalStore } from "react";
import { EN } from "./i18n.en";

/**
 * Two languages: Chinese (the source language of the code) and English.
 *
 * The Chinese text itself is the key: `t("添加待办")` returns it as is in Chinese and the entry
 * from `i18n.en.ts` in English (falling back to the Chinese text if an entry is missing). Dynamic
 * parts use `{name}` placeholders: `t("共 {n} 条", { n: 3 })`.
 */
export type Lang = "zh" | "en";

const KEY = "todogh.lang";

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "zh" || saved === "en") return saved;
    // Tests run against the Chinese texts.
    if (import.meta.env?.MODE === "test") return "zh";
    return (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  } catch {
    return "zh";
  }
}

let lang: Lang = detect();
const listeners = new Set<() => void>();

export const getLang = (): Lang => lang;

export function setLang(next: Lang): void {
  lang = next;
  try {
    localStorage.setItem(KEY, next);
    document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
  } catch {
    // not available (tests): the in-memory value is enough
  }
  listeners.forEach((l) => l());
}

/** Re-renders the calling component when the language changes. Call it once near the root. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getLang,
  );
}

export function t(zh: string, params?: Record<string, string | number>): string {
  let s = lang === "zh" ? zh : (EN[zh] ?? zh);
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
  return s;
}
