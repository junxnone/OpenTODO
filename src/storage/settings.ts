import type { Repo } from "../github/client";

/** Non-secret settings. Never put tokens here. */
const REPO_KEY = "todogh.repo";

export function loadRepo(): Repo | null {
  try {
    const raw = localStorage.getItem(REPO_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Repo;
    return r.owner && r.name ? r : null;
  } catch {
    return null;
  }
}

export function saveRepo(repo: Repo | null): void {
  if (repo) localStorage.setItem(REPO_KEY, JSON.stringify(repo));
  else localStorage.removeItem(REPO_KEY);
}

/**
 * Expiry (epoch ms) of the stored access token. Not secret, so it lives here and
 * not in the keyring. Absent for personal access tokens and non-expiring app tokens.
 */
const EXPIRY_KEY = "todogh.token_expires_at";

export function loadTokenExpiry(): number | null {
  const raw = localStorage.getItem(EXPIRY_KEY);
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function saveTokenExpiry(expiresAtMs: number | null): void {
  if (expiresAtMs === null) localStorage.removeItem(EXPIRY_KEY);
  else localStorage.setItem(EXPIRY_KEY, String(expiresAtMs));
}

export function isTokenExpired(expiresAtMs: number | null, now: number = Date.now()): boolean {
  return expiresAtMs !== null && now >= expiresAtMs;
}

/** How the list is ordered: by priority / due date, or by hand (drag to reorder). */
export type SortMode = "auto" | "manual";
const SORT_KEY = "todogh.sort";

export function loadSortMode(): SortMode {
  return localStorage.getItem(SORT_KEY) === "manual" ? "manual" : "auto";
}

export function saveSortMode(mode: SortMode): void {
  localStorage.setItem(SORT_KEY, mode);
}

export function parseRepo(input: string): Repo | null {
  const m = /^\s*(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?\s*$/.exec(input);
  return m ? { owner: m[1], name: m[2] } : null;
}

/** Whether todos show their issue number ("#12"). Off by default. */
const NUMBER_KEY = "todogh.showNumber";

export function loadShowNumber(): boolean {
  return localStorage.getItem(NUMBER_KEY) === "1";
}

export function saveShowNumber(on: boolean): void {
  localStorage.setItem(NUMBER_KEY, on ? "1" : "0");
}

/**
 * Where the todos live: on this device only ("local", the default) or in a GitHub repository.
 * The repository itself is `loadRepo()`; the token is in the keyring.
 */
export type Source = "local" | "repo";
const SOURCE_KEY = "todogh.source";

export function loadSource(): Source {
  return localStorage.getItem(SOURCE_KEY) === "repo" ? "repo" : "local";
}

export function saveSource(s: Source): void {
  localStorage.setItem(SOURCE_KEY, s);
}

/** Repositories used before, most recent first (for the quick switcher). */
const RECENT_KEY = "todogh.repos";
const MAX_RECENT = 6;

export function loadRecentRepos(): Repo[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as Repo[];
    return Array.isArray(list) ? list.filter((r) => r && r.owner && r.name) : [];
  } catch {
    return [];
  }
}

export function rememberRepo(repo: Repo): void {
  const rest = loadRecentRepos().filter((r) => !(r.owner === repo.owner && r.name === repo.name));
  localStorage.setItem(RECENT_KEY, JSON.stringify([repo, ...rest].slice(0, MAX_RECENT)));
}

/** Calendar navigation row (‹ title › Today) at the bottom, above the view tabs. Off by default. */
const NAV_BOTTOM_KEY = "todogh.navBottom";

export function loadNavBottom(): boolean {
  return localStorage.getItem(NAV_BOTTOM_KEY) === "1";
}

export function saveNavBottom(on: boolean): void {
  localStorage.setItem(NAV_BOTTOM_KEY, on ? "1" : "0");
}
