import { describe, expect, it, vi } from "vitest";
import { GitHubClient, GitHubError, nextLink, type GhIssue } from "./client";

const repo = { owner: "me", name: "todos" };

function issue(n: number, extra: object = {}): GhIssue {
  return {
    number: n,
    title: `t${n}`,
    body: null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: "2026-12-30T00:00:00Z",
    html_url: "",
    ...extra,
  };
}

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json", ...(init.headers as object) },
    ...init,
  });
}

describe("nextLink", () => {
  it("extracts rel=next", () => {
    const h = '<https://api.github.com/a?page=2>; rel="next", <https://api.github.com/a?page=5>; rel="last"';
    expect(nextLink(h)).toBe("https://api.github.com/a?page=2");
  });
  it("returns null when absent", () => {
    expect(nextLink(null)).toBeNull();
    expect(nextLink('<x>; rel="prev"')).toBeNull();
  });
});

describe("GitHubClient.listIssues", () => {
  it("filters out pull requests and follows pagination", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        json([issue(1), { ...issue(2), pull_request: {} }], {
          headers: { etag: 'W/"abc"', link: '<https://api.github.com/page2>; rel="next"' },
        }),
      )
      .mockResolvedValueOnce(json([issue(3)]));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });

    const r = await c.listIssues(repo);
    expect(r.issues?.map((i) => i.number)).toEqual([1, 3]);
    expect(r.etag).toBe('W/"abc"');
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[1][0]).toBe("https://api.github.com/page2");
  });

  it("sends If-None-Match and returns null issues on 304", async () => {
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 304 }));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });

    const r = await c.listIssues(repo, { etag: 'W/"abc"' });
    expect(r.issues).toBeNull();
    expect(r.etag).toBe('W/"abc"');
    expect(f.mock.calls[0][1].headers["If-None-Match"]).toBe('W/"abc"');
  });

  it("sends the bearer token", async () => {
    const f = vi.fn().mockResolvedValue(json([]));
    const c = new GitHubClient({ token: "secret", fetch: f as unknown as typeof fetch });
    await c.listIssues(repo);
    expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer secret");
  });
});

describe("errors", () => {
  it("surfaces Retry-After as a rate-limit error", async () => {
    const f = vi.fn().mockResolvedValue(
      json({ message: "secondary rate limit" }, { status: 403, headers: { "retry-after": "60" } }),
    );
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });

    const err = await c.createIssue(repo, { title: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.status).toBe(403);
    expect(err.retryAfter).toBe(60);
    expect(err.isRateLimited).toBe(true);
  });

  it("does not mark a plain 403 as rate limited", async () => {
    const f = vi.fn().mockResolvedValue(json({ message: "forbidden" }, { status: 403 }));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    const err = await c.updateIssue(repo, 1, { title: "x" }).catch((e) => e);
    expect(err.isRateLimited).toBe(false);
  });
});

describe("writes", () => {
  it("closes an issue with a state_reason", async () => {
    const f = vi.fn().mockResolvedValue(json(issue(7, { state: "closed" })));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    await c.updateIssue(repo, 7, { state: "closed", state_reason: "completed" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/todos/issues/7");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ state: "closed", state_reason: "completed" });
  });
});

describe("sub-issues", () => {
  it("links a sub-issue by its global id", async () => {
    const f = vi.fn().mockResolvedValue(json(issue(1)));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    await c.linkSubIssue(repo, 1, 7380753709);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/todos/issues/1/sub_issues");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ sub_issue_id: 7380753709 });
  });

  it("unlinks with DELETE on /sub_issue", async () => {
    const f = vi.fn().mockResolvedValue(json(issue(1)));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    await c.unlinkSubIssue(repo, 1, 42);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/todos/issues/1/sub_issue");
    expect(init.method).toBe("DELETE");
    expect(JSON.parse(init.body)).toEqual({ sub_issue_id: 42 });
  });
});

describe("labels", () => {
  it("lists all labels across pages", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        json([{ name: "a", color: "ffffff", description: null }], {
          headers: { link: '<https://api.github.com/labels2>; rel="next"' },
        }),
      )
      .mockResolvedValueOnce(json([{ name: "b", color: "000000", description: "x" }]));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    const labels = await c.listLabels(repo);
    expect(labels.map((l) => l.name)).toEqual(["a", "b"]);
    expect(f.mock.calls[0][0]).toBe("https://api.github.com/repos/me/todos/labels?per_page=100");
    expect(f.mock.calls[1][0]).toBe("https://api.github.com/labels2");
  });

  it("creates a label", async () => {
    const f = vi.fn().mockResolvedValue(json({ name: "bug", color: "d73a4a", description: null }));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    await c.createLabel(repo, { name: "bug", color: "d73a4a" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/todos/labels");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ name: "bug", color: "d73a4a" });
  });

  it("renames with the old name URL-encoded (names like list:work contain a colon)", async () => {
    const f = vi.fn().mockResolvedValue(json({ name: "list:office", color: "ffffff", description: null }));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    await c.updateLabel(repo, "list:work", { new_name: "list:office" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/todos/labels/list%3Awork");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ new_name: "list:office" });
  });

  it("deletes a label without trying to parse the empty 204 response", async () => {
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const c = new GitHubClient({ token: "t", fetch: f as unknown as typeof fetch });
    await expect(c.deleteLabel(repo, "中文 标签")).resolves.toBeUndefined();
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/todos/labels/%E4%B8%AD%E6%96%87%20%E6%A0%87%E7%AD%BE");
    expect(init.method).toBe("DELETE");
  });
});
