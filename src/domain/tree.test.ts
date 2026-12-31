import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import { buildTree, progressOf } from "./tree";
import { issueToTodo, parseParentUrl, placeholderTodo, todoToIssue } from "./todo";

const repo = { owner: "me", name: "todos" };
const parentUrl = (n: number, o = "me", r = "todos") => `https://api.github.com/repos/${o}/${r}/issues/${n}`;

function todo(n: number, over: Partial<GhIssue> = {}) {
  return issueToTodo({
    id: 1000 + n,
    number: n,
    title: `t${n}`,
    body: null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: "2026-12-30T00:00:00Z",
    html_url: "",
    ...over,
  });
}

describe("parseParentUrl", () => {
  it("parses owner, repo and number", () => {
    expect(parseParentUrl(parentUrl(12))).toEqual({ owner: "me", name: "todos", number: 12 });
  });
  it("returns undefined for null / garbage", () => {
    expect(parseParentUrl(null)).toBeUndefined();
    expect(parseParentUrl("nope")).toBeUndefined();
  });
});

describe("todo model", () => {
  it("keeps id, parent and summary through a round trip", () => {
    const t = todo(5, { parent_issue_url: parentUrl(1), sub_issues_summary: { total: 3, completed: 1 } });
    expect(t.id).toBe(1005);
    expect(t.parent?.number).toBe(1);
    expect(t.subSummary).toEqual({ total: 3, completed: 1 });
    expect(issueToTodo(todoToIssue(t))).toEqual(t);
  });

  it("ignores an empty summary", () => {
    expect(todo(1, { sub_issues_summary: { total: 0, completed: 0 } }).subSummary).toBeUndefined();
  });

  it("placeholders can carry a parent", () => {
    const p = placeholderTodo(-1, "child", [], null, { owner: "me", name: "todos", number: 7 });
    expect(p.parent?.number).toBe(7);
  });
});

describe("buildTree", () => {
  it("nests children under their parent and keeps the rest on top", () => {
    const todos = [
      todo(1),
      todo(2, { parent_issue_url: parentUrl(1) }),
      todo(3, { parent_issue_url: parentUrl(1) }),
      todo(4),
    ];
    const tree = buildTree(todos, repo);
    expect(tree.top.map((t) => t.number)).toEqual([1, 4]);
    expect(tree.childrenOf(1).map((t) => t.number).sort()).toEqual([2, 3]);
    expect(tree.childrenOf(4)).toEqual([]);
  });

  it("promotes a child whose parent is not loaded or lives in another repo", () => {
    const todos = [
      todo(2, { parent_issue_url: parentUrl(99) }),
      todo(3, { parent_issue_url: parentUrl(1, "other", "repo") }),
      todo(1),
    ];
    expect(buildTree(todos, repo).top.map((t) => t.number).sort()).toEqual([1, 2, 3]);
  });

  it("does not hide an issue that is its own parent", () => {
    expect(buildTree([todo(1, { parent_issue_url: parentUrl(1) })], repo).top).toHaveLength(1);
  });
});

describe("progressOf", () => {
  it("counts loaded children, excluding trashed ones", () => {
    const parent = todo(1);
    const kids = [
      todo(2, { state: "closed", state_reason: "completed" }),
      todo(3),
      todo(4, { labels: [{ name: "trash" }], state: "closed", state_reason: "not_planned" }),
    ];
    expect(progressOf(parent, kids)).toEqual({ done: 1, total: 2 });
  });

  it("falls back to the server summary when no children are loaded", () => {
    const parent = todo(1, { sub_issues_summary: { total: 4, completed: 3 } });
    expect(progressOf(parent, [])).toEqual({ done: 3, total: 4 });
  });

  it("is null without any sub-issues", () => {
    expect(progressOf(todo(1), [])).toBeNull();
  });
});
