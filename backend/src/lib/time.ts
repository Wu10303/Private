function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function nowIso(date: Date = new Date()): string {
  return date.toISOString();
}

export function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayLocalDate(now: Date = new Date()): string {
  return formatLocalDate(now);
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeString(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

const TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Accepts ISO8601 with timezone (Z / ±HH:mm / ±HHmm) and local date-time
 * without timezone (interpreted as server local time). Returns UTC ISO string.
 */
export function normalizeTimestamp(value: string): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  const m = TIMESTAMP_PATTERN.exec(raw);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00', ms = '0', tz] = m;
  if (!isValidDateString(`${y}-${mo}-${d}`)) return null;
  if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;

  let tzNorm = '';
  if (tz && tz !== 'Z') {
    const sign = tz[0];
    const digits = tz.slice(1).replace(':', '');
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2, 4));
    if (oh > 23 || om > 59) return null;
    tzNorm = `${sign}${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
  } else if (tz === 'Z') {
    tzNorm = 'Z';
  }

  const msNorm = `${ms}000`.slice(0, 3);
  const candidate = `${y}-${mo}-${d}T${h}:${mi}:${s}.${msNorm}${tzNorm}`;
  const dt = new Date(candidate);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function localDateOfTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return formatLocalDate(dt);
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function diffDaysInclusive(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86400000) + 1;
}

export function startOfWeekMonday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const offset = (day + 6) % 7;
  return addDays(dateStr, -offset);
}

export function formatFileStamp(date: Date): string {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

export function toLocalDateTimeStamp(date: Date, addSeconds = 0): string {
  const adjusted = new Date(date.getTime() + addSeconds * 1000);
  return formatFileStamp(adjusted);
}
