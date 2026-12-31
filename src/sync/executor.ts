import type { GhIssue, GitHubClient, Repo } from "../github/client";
import type { Op } from "./ops";
import { t } from "../i18n";

export interface ExecDeps {
  client: Pick<GitHubClient, "createIssue" | "updateIssue" | "linkSubIssue">;
  repo: Repo;
  /** Persist progress recorded on the operation (see `Op.created`). */
  checkpoint: () => void;
  /** A placeholder now exists on GitHub. */
  onCreated: (temp: number, issue: GhIssue) => void;
  /**
   * GitHub's version of an existing issue after an update. `last` is true when no
   * other operation is queued behind this one, i.e. the response is safe to show.
   */
  onUpdated: (issue: GhIssue, last: boolean) => void;
  /** Operations not finished yet, the running one included. */
  queueSize: () => number;
}

/** Performs one queued operation against GitHub. Throws on failure (the queue pauses). */
export async function executeOp(op: Op, d: ExecDeps): Promise<void> {
  switch (op.kind) {
    case "create": {
      if (!op.created) {
        op.created = await d.client.createIssue(d.repo, {
          title: op.title,
          body: op.body,
          labels: op.labels?.length ? op.labels : undefined,
        });
        d.checkpoint();
      }
      if (op.closeAfter && op.created.state !== "closed") {
        op.created = await d.client.updateIssue(d.repo, op.created.number, {
          state: "closed",
          state_reason: "completed",
        });
        d.checkpoint();
      }
      d.onCreated(op.temp, op.created);
      return;
    }

    case "update": {
      const updated = await d.client.updateIssue(d.repo, op.number, op.patch);
      d.onUpdated(updated, d.queueSize() <= 1);
      return;
    }

    case "subtask": {
      // Two steps (create, then link). The created issue is remembered on the
      // operation so a retry, or a restart, never creates a second copy.
      if (!op.created) {
        op.created = await d.client.createIssue(d.repo, { title: op.title });
        d.checkpoint();
      }
      const created = op.created;
      if (created.id === undefined) throw new Error(t("GitHub 没有返回 issue id,无法链接为子任务"));
      await d.client.linkSubIssue(d.repo, op.parentNumber, created.id);
      d.onCreated(op.temp, {
        ...created,
        parent_issue_url: `https://api.github.com/repos/${d.repo.owner}/${d.repo.name}/issues/${op.parentNumber}`,
      });
      return;
    }
  }
}
