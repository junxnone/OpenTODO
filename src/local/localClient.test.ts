import { describe, expect, it } from "vitest";
import { LOCAL_REPO, LocalClient } from "./localClient";
import { issueToTodo } from "../domain/todo";

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("LocalClient", () => {
  it("creates, updates and lists todos like GitHub would", async () => {
    let t = 0;
    const c = new LocalClient(mem(), () => new Date(Date.UTC(2026, 0, 1, 0, 0, t++)));
    const a = await c.createIssue(LOCAL_REPO, { title: "a", labels: ["p1"] });
    const b = await c.createIssue(LOCAL_REPO, { title: "b", body: "x" });
    expect([a.number, b.number]).toEqual([1, 2]);

    const done = await c.updateIssue(LOCAL_REPO, 1, { state: "closed" });
    expect(done.state).toBe("closed");
    expect(done.state_reason).toBe("completed");
    const reopened = await c.updateIssue(LOCAL_REPO, 1, { state: "open", state_reason: "reopened" });
    expect(reopened.state_reason).toBeNull();

    const { issues } = await c.listIssues();
    expect(issues.map((i) => i.number)).toEqual([1, 2]); // most recently updated first
    expect(issueToTodo(issues[0]).priority).toBe(1);
  });

  it("keeps data between instances", async () => {
    const s = mem();
    await new LocalClient(s).createIssue(LOCAL_REPO, { title: "kept" });
    const { issues } = await new LocalClient(s).listIssues();
    expect(issues.map((i) => i.title)).toEqual(["kept"]);
  });

  it("links sub-issues and reports counts and the parent URL", async () => {
    const c = new LocalClient(mem());
    const p = await c.createIssue(LOCAL_REPO, { title: "parent" });
    const k = await c.createIssue(LOCAL_REPO, { title: "kid" });
    await c.linkSubIssue(LOCAL_REPO, p.number, k.id as number);
    await c.updateIssue(LOCAL_REPO, k.number, { state: "closed" });
    const { issues } = await c.listIssues();
    const parent = issues.find((i) => i.number === p.number)!;
    const kid = issues.find((i) => i.number === k.number)!;
    expect(parent.sub_issues_summary).toEqual({ total: 1, completed: 1 });
    expect(issueToTodo(kid).parent).toEqual({ owner: "local", name: "local", number: p.number });
  });

  it("renames and deletes labels everywhere", async () => {
    const c = new LocalClient(mem());
    await c.createLabel(LOCAL_REPO, { name: "work", color: "ff0000" });
    await c.createIssue(LOCAL_REPO, { title: "t", labels: ["work"] });
    await c.updateLabel(LOCAL_REPO, "work", { new_name: "job" });
    expect((await c.listIssues()).issues[0].labels.map((l) => l.name)).toEqual(["job"]);
    await c.deleteLabel(LOCAL_REPO, "job");
    expect((await c.listIssues()).issues[0].labels).toEqual([]);
    expect(await c.listLabels()).toEqual([]);
  });
});
