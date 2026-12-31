/**
 * Thin GitHub REST adapter. The only module that talks to api.github.com.
 * Responsibilities: auth header, pagination, filtering out pull requests,
 * ETag conditional requests, and rate-limit aware errors.
 */

export interface GhLabel {
  name: string;
  color?: string;
}

export interface RepoLabel {
  name: string;
  /** 6-digit hex without `#`. */
  color: string;
  description: string | null;
}

export interface GhUser {
  login: string;
}

export interface GhIssue {
  /** Global issue id (needed to link sub-issues; `number` is per-repo). */
  id?: number;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  state_reason: "completed" | "not_planned" | "reopened" | null;
  labels: GhLabel[];
  assignees: GhUser[];
  updated_at: string;
  html_url: string;
  sub_issues_summary?: { total: number; completed: number; percent_completed?: number };
  parent_issue_url?: string | null;
}

export interface Repo {
  owner: string;
  name: string;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
    /** Seconds to wait before retrying, when the API told us. */
    public retryAfter?: number,
  ) {
    super(message);
    this.name = "GitHubError";
  }

  get isRateLimited(): boolean {
    return this.status === 429 || (this.status === 403 && this.retryAfter !== undefined);
  }
}

export type FetchLike = typeof fetch;

export interface ClientOptions {
  token: string;
  baseUrl?: string;
  fetch?: FetchLike;
}

export interface ListResult {
  /** `null` when the server answered 304 Not Modified. */
  issues: GhIssue[] | null;
  /** ETag of the first page, to pass back next time. */
  etag?: string;
}

export interface ListOptions {
  state?: "open" | "closed" | "all";
  since?: string;
  /** ETag from a previous call for the first page. */
  etag?: string;
  perPage?: number;
}

export class GitHubClient {
  private baseUrl: string;
  private fetchImpl: FetchLike;

  constructor(private opts: ClientOptions) {
    this.baseUrl = opts.baseUrl ?? "https://api.github.com";
    this.fetchImpl = opts.fetch ?? ((...a) => fetch(...a));
  }

  /** Validates the token and returns the authenticated user's login. */
  async getViewer(): Promise<string> {
    const res = await this.request("/user");
    return ((await res.json()) as GhUser).login;
  }

  async getRepoVisibility(repo: Repo): Promise<{ private: boolean }> {
    const res = await this.request(`/repos/${repo.owner}/${repo.name}`);
    const data = (await res.json()) as { private: boolean };
    return { private: data.private };
  }

  /** Lists issues (never pull requests). Follows pagination. */
  async listIssues(repo: Repo, o: ListOptions = {}): Promise<ListResult> {
    const params = new URLSearchParams({
      state: o.state ?? "all",
      per_page: String(o.perPage ?? 100),
      sort: "updated",
      direction: "desc",
    });
    if (o.since) params.set("since", o.since);

    let url: string | null = `/repos/${repo.owner}/${repo.name}/issues?${params}`;
    const issues: GhIssue[] = [];
    let etag: string | undefined;
    let first = true;

    while (url) {
      const res = await this.request(url, {
        headers: first && o.etag ? { "If-None-Match": o.etag } : undefined,
        allow304: first,
      });
      if (res.status === 304) return { issues: null, etag: o.etag };
      if (first) etag = res.headers.get("etag") ?? undefined;
      first = false;

      const page = (await res.json()) as (GhIssue & { pull_request?: unknown })[];
      for (const i of page) if (!i.pull_request) issues.push(i);
      url = nextLink(res.headers.get("link"));
    }
    return { issues, etag };
  }

  async createIssue(
    repo: Repo,
    input: { title: string; body?: string; labels?: string[] },
  ): Promise<GhIssue> {
    return this.json(`/repos/${repo.owner}/${repo.name}/issues`, "POST", input);
  }

  /** All labels of the repository (they exist independently of whether any issue uses them). */
  async listLabels(repo: Repo): Promise<RepoLabel[]> {
    let url: string | null = `/repos/${repo.owner}/${repo.name}/labels?per_page=100`;
    const labels: RepoLabel[] = [];
    while (url) {
      const res = await this.request(url);
      labels.push(...((await res.json()) as RepoLabel[]));
      url = nextLink(res.headers.get("link"));
    }
    return labels;
  }

  /** `color` is a 6-digit hex string without `#`. */
  async createLabel(repo: Repo, input: { name: string; color: string; description?: string }): Promise<RepoLabel> {
    return this.json(`/repos/${repo.owner}/${repo.name}/labels`, "POST", input);
  }

  /** Renaming a label also renames it on every issue that carries it. */
  async updateLabel(
    repo: Repo,
    name: string,
    patch: { new_name?: string; color?: string; description?: string },
  ): Promise<RepoLabel> {
    return this.json(`/repos/${repo.owner}/${repo.name}/labels/${encodeURIComponent(name)}`, "PATCH", patch);
  }

  /** Deleting a label removes it from every issue that carries it. */
  async deleteLabel(repo: Repo, name: string): Promise<void> {
    await this.request(`/repos/${repo.owner}/${repo.name}/labels/${encodeURIComponent(name)}`, { method: "DELETE" });
  }

  /** Makes `subIssueId` (a global issue id, not a number) a sub-issue of `parentNumber`. */
  async linkSubIssue(repo: Repo, parentNumber: number, subIssueId: number): Promise<void> {
    await this.json(`/repos/${repo.owner}/${repo.name}/issues/${parentNumber}/sub_issues`, "POST", {
      sub_issue_id: subIssueId,
    });
  }

  async unlinkSubIssue(repo: Repo, parentNumber: number, subIssueId: number): Promise<void> {
    await this.json(`/repos/${repo.owner}/${repo.name}/issues/${parentNumber}/sub_issue`, "DELETE", {
      sub_issue_id: subIssueId,
    });
  }

  async updateIssue(
    repo: Repo,
    number: number,
    patch: {
      title?: string;
      body?: string;
      labels?: string[];
      state?: "open" | "closed";
      state_reason?: "completed" | "not_planned" | "reopened";
    },
  ): Promise<GhIssue> {
    return this.json(`/repos/${repo.owner}/${repo.name}/issues/${number}`, "PATCH", patch);
  }

  private async json<T>(path: string, method: string, body: unknown): Promise<T> {
    const res = await this.request(path, {
      method,
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    return (await res.json()) as T;
  }

  private async request(
    pathOrUrl: string,
    init: { method?: string; body?: string; headers?: Record<string, string>; allow304?: boolean } = {},
  ): Promise<Response> {
    // Pagination links are absolute URLs: only follow them on our own API host, so the token is never sent elsewhere.
    if (pathOrUrl.startsWith("http") && !pathOrUrl.startsWith(this.baseUrl + "/")) throw new GitHubError("Refusing to follow a link to another host", 0);
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : this.baseUrl + pathOrUrl;
    const res = await this.fetchImpl(url, {
      method: init.method ?? "GET",
      body: init.body,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.opts.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...init.headers,
      },
    });
    if (res.ok || (init.allow304 && res.status === 304)) return res;
    throw await toError(res);
  }
}

/** Extracts the rel="next" URL from a Link header. */
export function nextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
    if (m) return m[1];
  }
  return null;
}

async function toError(res: Response): Promise<GitHubError> {
  let message = res.statusText;
  try {
    const data = (await res.json()) as { message?: string };
    if (data.message) message = data.message;
  } catch {
    /* body was not JSON */
  }

  let retryAfter: number | undefined;
  const ra = res.headers.get("retry-after");
  if (ra && Number.isFinite(Number(ra))) {
    retryAfter = Number(ra);
  } else if (res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    if (Number.isFinite(reset)) retryAfter = Math.max(0, reset - Math.floor(Date.now() / 1000));
  }
  return new GitHubError(`GitHub ${res.status}: ${message}`, res.status, retryAfter);
}
