export const MEETING_SHEET_RE = /^\d{2}-\d{2}-\d{4}$/;

export function norm(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2019\u2018']/g, "'")
    .replace(/[\u2013\u2014\u2212-]/g, "-")
    .toLowerCase()
    .trim();
}

export function parseDateInput(raw: unknown): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? "").trim());
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
}
