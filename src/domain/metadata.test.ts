import { describe, expect, it } from "vitest";
import { parseBody, serializeBody } from "./metadata";

describe("parseBody", () => {
  it("returns no metadata for a plain body", () => {
    const r = parseBody("just notes");
    expect(r).toEqual({ meta: {}, text: "just notes", hasBlock: false });
  });

  it("handles null / undefined / empty", () => {
    expect(parseBody(null).text).toBe("");
    expect(parseBody(undefined).hasBlock).toBe(false);
    expect(parseBody("").meta).toEqual({});
  });

  it("parses a well-formed block", () => {
    const body = "<!--todogh\ndue: 2026-12-31T15:00:00+08:00\norder: 1024\nv: 1\n-->\n\nhello";
    const r = parseBody(body);
    expect(r.hasBlock).toBe(true);
    expect(r.meta).toEqual({ due: "2026-12-31T15:00:00+08:00", order: 1024, v: 1 });
    expect(r.text).toBe("hello");
  });

  it("handles CRLF line endings (GitHub web edits)", () => {
    const body = "<!--todogh\r\ndue: 2026-12-31\r\n-->\r\n\r\nnotes";
    const r = parseBody(body);
    expect(r.meta.due).toBe("2026-12-31");
    expect(r.text).toBe("notes");
  });

  it("ignores malformed lines and invalid values without throwing", () => {
    const body = "<!--todogh\nnot a pair\ndue: tomorrow\norder: abc\n-->\ntext";
    const r = parseBody(body);
    expect(r.meta).toEqual({});
    expect(r.text).toBe("text");
  });

  it("rejects impossible dates", () => {
    expect(parseBody("<!--todogh\ndue: 2026-13-45\n-->\n").meta.due).toBeUndefined();
  });

  it("preserves unknown keys", () => {
    const r = parseBody("<!--todogh\nfoo: bar\n-->\nx");
    expect(r.meta.extra).toEqual({ foo: "bar" });
  });

  it("treats an unterminated block as plain text", () => {
    const body = "<!--todogh\ndue: 2026-12-31\nno end";
    const r = parseBody(body);
    expect(r.hasBlock).toBe(false);
    expect(r.text).toBe(body);
  });

  it("does not treat a block that is not at the top as metadata", () => {
    const body = "intro\n<!--todogh\ndue: 2026-12-31\n-->";
    expect(parseBody(body).hasBlock).toBe(false);
  });
});

describe("serializeBody", () => {
  it("returns the text unchanged when there is no metadata", () => {
    expect(serializeBody({}, "notes")).toBe("notes");
  });

  it("writes a block followed by the text", () => {
    const out = serializeBody({ due: "2026-12-31", order: 5 }, "notes");
    expect(out).toBe("<!--todogh\ndue: 2026-12-31\norder: 5\nv: 1\n-->\n\nnotes");
  });

  it("round-trips, including unknown keys", () => {
    const meta = { due: "2026-12-31T15:00:00+08:00", order: 1.5, extra: { foo: "bar" } };
    const parsed = parseBody(serializeBody(meta, "hello\n\nworld"));
    expect(parsed.meta).toMatchObject(meta);
    expect(parsed.text).toBe("hello\n\nworld");
  });

  it("round-trips an empty text body", () => {
    const parsed = parseBody(serializeBody({ due: "2026-12-31" }, ""));
    expect(parsed.meta.due).toBe("2026-12-31");
    expect(parsed.text).toBe("");
  });
});

describe("start time", () => {
  it("round-trips a start date-time", () => {
    const body = serializeBody({ due: "2026-12-31", start: "2026-12-30T09:00" }, "x");
    expect(parseBody(body).meta.start).toBe("2026-12-30T09:00");
  });
  it("ignores values that are not a date-time", () => {
    expect(parseBody("<!--todogh\nstart: 09:00\n-->\n").meta.start).toBeUndefined();
    expect(parseBody("<!--todogh\nstart: 2026-12-30\n-->\n").meta.start).toBeUndefined();
  });
});
