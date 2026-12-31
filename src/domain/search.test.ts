import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import { searchTodos } from "./search";
import { issueToTodo } from "./todo";

function t(n: number, over: Partial<GhIssue> = {}) {
  return issueToTodo({
    number: n,
    title: `title ${n}`,
    body: null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: `2026-12-30T00:00:0${n}Z`,
    html_url: "",
    ...over,
  });
}

describe("searchTodos", () => {
  it("returns nothing for an empty query", () => {
    expect(searchTodos([t(1)], "")).toEqual([]);
    expect(searchTodos([t(1)], "   ")).toEqual([]);
  });

  it("matches Chinese text as a substring, case-insensitively", () => {
    const todos = [t(1, { title: "买牛奶" }), t(2, { title: "Write Report" }), t(3, { title: "开会" })];
    expect(searchTodos(todos, "牛奶").map((x) => x.number)).toEqual([1]);
    expect(searchTodos(todos, "report").map((x) => x.number)).toEqual([2]);
  });

  it("searches notes, labels, numbers and assignees", () => {
    const todos = [
      t(1, { body: "<!--todogh\ndue: 2026-12-31\n-->\n\nremember the invoice" }),
      t(2, { labels: [{ name: "list:work" }] }),
      t(3, { assignees: [{ login: "alice" }] }),
    ];
    expect(searchTodos(todos, "invoice").map((x) => x.number)).toEqual([1]);
    expect(searchTodos(todos, "list:work").map((x) => x.number)).toEqual([2]);
    expect(searchTodos(todos, "alice").map((x) => x.number)).toEqual([3]);
    expect(searchTodos(todos, "#3").map((x) => x.number)).toEqual([3]);
  });

  it("requires every word to match (AND) across fields", () => {
    const todos = [t(1, { title: "buy milk", labels: [{ name: "home" }] }), t(2, { title: "buy tea" })];
    expect(searchTodos(todos, "buy home").map((x) => x.number)).toEqual([1]);
    expect(searchTodos(todos, "buy").map((x) => x.number).sort()).toEqual([1, 2]);
  });

  it("does not search the metadata block, only the notes", () => {
    const todos = [t(1, { body: "<!--todogh\ndue: 2026-12-31\n-->\n\nnotes" })];
    expect(searchTodos(todos, "todogh")).toEqual([]);
    expect(searchTodos(todos, "notes")).toHaveLength(1);
  });

  it("skips trashed todos", () => {
    expect(searchTodos([t(1, { labels: [{ name: "trash" }] })], "title")).toEqual([]);
  });

  it("ranks title matches first, then open before finished, then newest", () => {
    const todos = [
      t(1, { title: "other", body: "milk in notes" }),
      t(2, { title: "milk done", state: "closed", state_reason: "completed" }),
      t(3, { title: "milk open old", updated_at: "2026-01-01T00:00:00Z" }),
      t(4, { title: "milk open new", updated_at: "2026-12-31T00:00:00Z" }),
    ];
    expect(searchTodos(todos, "milk").map((x) => x.number)).toEqual([4, 3, 2, 1]);
  });
});
