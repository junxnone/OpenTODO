/**
 * Metadata block stored at the very top of an issue body as an HTML comment:
 *
 *   <!--todogh
 *   due: 2026-12-31T15:00:00+08:00
 *   order: 1024
 *   v: 1
 *   -->
 *
 * Rules (see docs/02-architecture.md):
 * - Parsing never throws; a broken block is treated as "no metadata".
 * - Writing only touches the comment block; the rest of the body is preserved.
 * - Unknown keys are preserved so other/newer clients don't lose data.
 */

export const METADATA_VERSION = 1;

export interface TodoMeta {
  /** ISO 8601 datetime with offset, or a date (YYYY-MM-DD). */
  due?: string;
  /** When to notify (ISO 8601 date-time, normally with an offset). */
  remind?: string;
  /** When the todo starts (local date-time, YYYY-MM-DDTHH:MM). The range runs from here to `due`. */
  start?: string;
  /** Manual sort key; insert between neighbours by taking the midpoint. */
  order?: number;
  /** Metadata schema version. */
  v?: number;
  /** Unknown keys, preserved verbatim. */
  extra?: Record<string, string>;
}

export interface ParsedBody {
  meta: TodoMeta;
  /** Body without the metadata block (leading blank lines trimmed). */
  text: string;
  /** True when a well-formed block was found. */
  hasBlock: boolean;
}

const BLOCK_RE = /^\s*<!--todogh[ \t]*\r?\n([\s\S]*?)-->[ \t]*(?:\r?\n)?/;

export function parseBody(body: string | null | undefined): ParsedBody {
  const raw = body ?? "";
  const m = BLOCK_RE.exec(raw);
  if (!m) return { meta: {}, text: raw, hasBlock: false };

  const meta: TodoMeta = {};
  const extra: Record<string, string> = {};

  for (const line of m[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(":");
    if (idx <= 0) continue; // malformed line: skip, don't fail
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (!value) continue;

    switch (key) {
      case "due":
        if (isValidDue(value)) meta.due = value;
        break;
      case "remind":
        if (isValidRemind(value)) meta.remind = value;
        break;
      case "start":
        if (isValidStart(value)) meta.start = value;
        break;
      case "order": {
        const n = Number(value);
        if (Number.isFinite(n)) meta.order = n;
        break;
      }
      case "v": {
        const n = Number(value);
        if (Number.isInteger(n)) meta.v = n;
        break;
      }
      default:
        extra[key] = value;
    }
  }
  if (Object.keys(extra).length > 0) meta.extra = extra;

  const text = raw.slice(m[0].length).replace(/^(?:[ \t]*\r?\n)+/, "");
  return { meta, text, hasBlock: true };
}

export function serializeBody(meta: TodoMeta, text: string): string {
  const lines: string[] = [];
  if (meta.due) lines.push(`due: ${meta.due}`);
  if (meta.remind) lines.push(`remind: ${meta.remind}`);
  if (meta.start) lines.push(`start: ${meta.start}`);
  if (meta.order !== undefined) lines.push(`order: ${meta.order}`);
  for (const [k, v] of Object.entries(meta.extra ?? {})) lines.push(`${k}: ${v}`);

  if (lines.length === 0) return text;

  lines.push(`v: ${METADATA_VERSION}`);
  const block = `<!--todogh\n${lines.join("\n")}\n-->`;
  return text ? `${block}\n\n${text}` : `${block}\n`;
}

function isValidStart(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) && !Number.isNaN(Date.parse(value));
}

function isValidDue(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function isValidRemind(value: string): boolean {
  // A reminder needs a time of day (unlike `due`, which may be a plain date).
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}
