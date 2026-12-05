const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

// SQLite IDs are INTEGER PRIMARY KEY AUTOINCREMENT — only positive integer strings are valid.
export function isPosIntStr(v: unknown): v is string {
  if (typeof v !== "string" || v.length === 0) return false;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && String(n) === v;
}

export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function isISODateTime(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_DATETIME_RE.test(v)) return false;
  return !isNaN(new Date(v).getTime());
}
