import type { GhIssue, GitHubClient, RepoLabel, Repo } from "../github/client";

/**
 * The part of the GitHub client the app uses. `LocalClient` implements it against the device's
 * own storage, so "local mode" runs through exactly the same code (optimistic updates, queue,
 * views) as syncing with a repository: the app does not need to know which one it is talking to.
 */
export type IssueBackend = Pick<
  GitHubClient,
  | "getViewer"
  | "getRepoVisibility"
  | "listIssues"
  | "createIssue"
  | "updateIssue"
  | "listLabels"
  | "createLabel"
  | "updateLabel"
  | "deleteLabel"
  | "linkSubIssue"
  | "unlinkSubIssue"
>;

/** The pseudo repository local todos live in (only used for the parent-issue URLs). */
export const LOCAL_REPO: Repo = { owner: "local", name: "local" };

interface StoredIssue extends GhIssue {
  id: number;
  parent?: number;
}

interface Data {
  next: number;
  issues: StoredIssue[];
  labels: RepoLabel[];
}

const KEY = "todogh.local.data";

export class LocalClient implements IssueBackend {
  constructor(
    private storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
    private now: () => Date = () => new Date(),
  ) {}

  private load(): Data {
    try {
      const raw = this.storage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw) as Data;
        if (Array.isArray(d.issues) && Array.isArray(d.labels) && typeof d.next === "number") return d;
      }
    } catch {
      // damaged data: start empty rather than crash
    }
    return { next: 1, issues: [], labels: [] };
  }

  private save(d: Data): void {
    this.storage.setItem(KEY, JSON.stringify(d));
  }

  private stamp(): string {
    return this.now().toISOString();
  }

  /** Sub-issue counts and the parent link are derived when reading, as GitHub reports them. */
  private view(d: Data, i: StoredIssue): GhIssue {
    const kids = d.issues.filter((k) => k.parent === i.number);
    const { parent, ...rest } = i;
    return {
      ...rest,
      labels: i.labels.map((l) => ({ ...l })),
      sub_issues_summary: kids.length
        ? { total: kids.length, completed: kids.filter((k) => k.state === "closed" && k.state_reason !== "not_planned").length }
        : undefined,
      parent_issue_url: parent ? `https://api.github.com/repos/${LOCAL_REPO.owner}/${LOCAL_REPO.name}/issues/${parent}` : null,
    };
  }

  async getViewer(): Promise<string> {
    return "local";
  }

  async getRepoVisibility(): Promise<{ private: boolean }> {
    return { private: true };
  }

  async listIssues(): Promise<{ issues: GhIssue[]; etag?: string }> {
    const d = this.load();
    const issues = [...d.issues].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((i) => this.view(d, i));
    return { issues };
  }

  async createIssue(_repo: Repo, input: { title: string; body?: string; labels?: string[] }): Promise<GhIssue> {
    const d = this.load();
    const n = d.next++;
    const issue: StoredIssue = {
      id: n,
      number: n,
      title: input.title,
      body: input.body ?? "",
      state: "open",
      state_reason: null,
      labels: (input.labels ?? []).map((name) => ({ name, color: d.labels.find((l) => l.name === name)?.color })),
      assignees: [],
      updated_at: this.stamp(),
      html_url: "",
    };
    d.issues.push(issue);
    this.save(d);
    return this.view(d, issue);
  }

  async updateIssue(
    _repo: Repo,
    number: number,
    patch: {
      title?: string;
      body?: string;
      labels?: string[];
      state?: "open" | "closed";
      state_reason?: "completed" | "not_planned" | "reopened";
    },
  ): Promise<GhIssue> {
    const d = this.load();
    const issue = d.issues.find((i) => i.number === number);
    if (!issue) throw new Error(`local todo #${number} not found`);
    if (patch.title !== undefined) issue.title = patch.title;
    if (patch.body !== undefined) issue.body = patch.body;
    if (patch.labels) issue.labels = patch.labels.map((name) => ({ name, color: d.labels.find((l) => l.name === name)?.color }));
    if (patch.state) {
      issue.state = patch.state;
      // Like GitHub: reopening clears the reason, closing defaults to "completed".
      issue.state_reason = patch.state === "open" ? null : (patch.state_reason ?? "completed");
    }
    issue.updated_at = this.stamp();
    this.save(d);
    return this.view(d, issue);
  }

  async listLabels(): Promise<RepoLabel[]> {
    return this.load().labels.map((l) => ({ ...l }));
  }

  async createLabel(_repo: Repo, input: { name: string; color: string; description?: string }): Promise<RepoLabel> {
    const d = this.load();
    if (d.labels.some((l) => l.name.toLowerCase() === input.name.toLowerCase())) throw new Error("Validation Failed: already_exists");
    const label: RepoLabel = { name: input.name, color: input.color, description: input.description ?? null };
    d.labels.push(label);
    this.save(d);
    return { ...label };
  }

  async updateLabel(
    _repo: Repo,
    name: string,
    patch: { new_name?: string; color?: string; description?: string },
  ): Promise<RepoLabel> {
    const d = this.load();
    const label = d.labels.find((l) => l.name === name);
    if (!label) throw new Error(`label ${name} not found`);
    const renamed = patch.new_name && patch.new_name !== name ? patch.new_name : undefined;
    if (renamed) {
      label.name = renamed;
      // Renaming also renames it on every todo that carries it, as on GitHub.
      for (const i of d.issues) for (const l of i.labels) if (l.name === name) l.name = renamed;
    }
    if (patch.color) {
      label.color = patch.color;
      for (const i of d.issues) for (const l of i.labels) if (l.name === label.name) l.color = patch.color;
    }
    if (patch.description !== undefined) label.description = patch.description;
    this.save(d);
    return { ...label };
  }

  async deleteLabel(_repo: Repo, name: string): Promise<void> {
    const d = this.load();
    d.labels = d.labels.filter((l) => l.name !== name);
    for (const i of d.issues) i.labels = i.labels.filter((l) => l.name !== name);
    this.save(d);
  }

  async linkSubIssue(_repo: Repo, parentNumber: number, subIssueId: number): Promise<void> {
    const d = this.load();
    const child = d.issues.find((i) => i.id === subIssueId);
    if (!child) throw new Error(`local todo ${subIssueId} not found`);
    child.parent = parentNumber;
    this.save(d);
  }

  async unlinkSubIssue(_repo: Repo, _parentNumber: number, subIssueId: number): Promise<void> {
    const d = this.load();
    const child = d.issues.find((i) => i.id === subIssueId);
    if (child) delete child.parent;
    this.save(d);
  }
}
