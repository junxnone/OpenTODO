import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import { buildPatch, isNoop } from "./edit";
import { issueToTodo } from "./todo";

function todo(over: Partial<GhIssue> = {}) {
  return issueToTodo({
    number: 1,
    title: "t",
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

describe("buildPatch", () => {
  it("replaces priority and list labels but keeps unknown labels", () => {
    const t = todo({ labels: [{ name: "bug" }, { name: "p3" }, { name: "list:home" }] });
    const p = buildPatch(t, { title: "t", text: "", priority: 0, lists: ["work"] });
    expect(p.labels.sort()).toEqual(["bug", "list:work", "p0"]);
  });

  it("keeps the trash label", () => {
    const t = todo({ labels: [{ name: "trash" }] });
    expect(buildPatch(t, { title: "t", text: "", lists: [] }).labels).toEqual(["trash"]);
  });

  it("clears priority when none selected", () => {
    const t = todo({ labels: [{ name: "p1" }] });
    expect(buildPatch(t, { title: "t", text: "", lists: [] }).labels).toEqual([]);
  });

  it("writes due into the metadata block and keeps unknown metadata keys", () => {
    const t = todo({ body: "<!--todogh\nfoo: bar\n-->\n\nold" });
    const p = buildPatch(t, { title: "t", text: "new", due: "2027-01-02", lists: [] });
    expect(p.body).toContain("due: 2027-01-02");
    expect(p.body).toContain("foo: bar");
    expect(p.body.endsWith("\n\nnew")).toBe(true);
  });

  it("removes the metadata block when nothing is left", () => {
    const t = todo({ body: "<!--todogh\ndue: 2026-12-31\nv: 1\n-->\n\nnotes" });
    const p = buildPatch(t, { title: "t", text: "notes", lists: [] });
    expect(p.body).toBe("notes");
  });

  it("dedupes and trims lists, trims the title", () => {
    const p = buildPatch(todo(), { title: "  hi  ", text: "", lists: [" a ", "a", ""] });
    expect(p.title).toBe("hi");
    expect(p.labels).toEqual(["list:a"]);
  });
});

describe("isNoop", () => {
  it("detects an unchanged edit", () => {
    const t = todo({
      labels: [{ name: "p1" }, { name: "list:work" }],
      body: "<!--todogh\ndue: 2026-12-31\nv: 1\n-->\n\nnotes",
    });
    const p = buildPatch(t, { title: t.title, text: t.text, priority: t.priority, due: t.due, lists: t.lists });
    expect(isNoop(t, p)).toBe(true);
  });

  it("detects a real change", () => {
    const t = todo();
    expect(isNoop(t, buildPatch(t, { title: "other", text: "", lists: [] }))).toBe(false);
  });
});

describe("reminders and tags", () => {
  it("writes the reminder into the metadata block", () => {
    const t = todo();
    const p = buildPatch(t, { title: "t", text: "", lists: [], remind: "2027-01-05T09:00:00+08:00" });
    expect(p.body).toContain("remind: 2027-01-05T09:00:00+08:00");
  });

  it("clears the reminder and drops an empty metadata block", () => {
    const t = todo({ body: "<!--todogh\nremind: 2027-01-05T09:00:00+08:00\nv: 1\n-->\n\nnotes" });
    const p = buildPatch(t, { title: "t", text: "notes", lists: [] });
    expect(p.body).toBe("notes");
  });

  it("keeps free-form labels when tags are not given", () => {
    const t = todo({ labels: [{ name: "bug" }, { name: "p1" }] });
    expect(buildPatch(t, { title: "t", text: "", priority: 1, lists: [] }).labels.sort()).toEqual(["bug", "p1"]);
  });

  it("replaces free-form labels when tags are given, never touching managed ones", () => {
    const t = todo({ labels: [{ name: "bug" }, { name: "list:work" }, { name: "trash" }] });
    const p = buildPatch(t, {
      title: "t",
      text: "",
      lists: ["work"],
      tags: ["feature", " docs ", "feature", "p0", "list:x", "trash", ""],
    });
    expect(p.labels.sort()).toEqual(["docs", "feature", "list:work", "trash"]);
  });

  it("an unchanged edit with a reminder is a no-op", () => {
    const t = todo({ body: "<!--todogh\nremind: 2027-01-05T09:00:00+08:00\nv: 1\n-->\n\nx" });
    const p = buildPatch(t, { title: t.title, text: t.text, lists: [], remind: t.remind });
    expect(isNoop(t, p)).toBe(true);
  });
});

describe("legacy order key", () => {
  it("an edit drops the old per-todo `order` (the manual order now lives in the index issue)", () => {
    const t = todo({ body: "<!--todogh\norder: 2048\nv: 1\n-->\n\nnotes" });
    const p = buildPatch(t, { title: "t", text: "notes", lists: [] });
    expect(p.body).toBe("notes");
  });

  it("the index label is never treated as a free-form tag", () => {
    const t = todo({ labels: [{ name: "todogh:index" }, { name: "bug" }] });
    const p = buildPatch(t, { title: "t", text: "", lists: [], tags: ["todogh:index", "feature"] });
    expect(p.labels).toEqual(["feature"]);
  });
});
