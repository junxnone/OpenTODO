/**
 * Build-time configuration. The GitHub App client ID is public (it is sent in the
 * clear during the device flow), so it is fine to bake into the build, but keep it
 * in `.env.local` (git-ignored) so forks can use their own app. Never put a client
 * *secret* here: this code ships inside the app.
 *
 * Without a client ID the app falls back to personal-access-token login.
 */
export const GITHUB_CLIENT_ID: string | undefined =
  (import.meta.env.VITE_GITHUB_CLIENT_ID as string | undefined)?.trim() || undefined;
